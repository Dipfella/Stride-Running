/** Formulario de registro manual / edición de carreras. */
import { formatTime, localDateString } from '../core/format';
import { buildRunFromInput, validateManualInput, type ManualRunInput, type RunRecord } from '../core/runs';
import { $ } from './dom';

export class RunForm {
  private form = $<HTMLFormElement>('runForm');
  private editingId = '';

  constructor(
    private readonly lookup: (id: string) => RunRecord | undefined,
    private readonly onSubmit: (record: RunRecord, isEdit: boolean) => Promise<void>,
    private readonly onInvalid: (message: string) => void,
  ) {
    $<HTMLInputElement>('runDate').value = localDateString(new Date());
    ['distance', 'minutes', 'seconds'].forEach((id) => $(id).addEventListener('input', () => this.updatePace()));
    $('cancelEditBtn').addEventListener('click', () => this.reset());
    this.form.addEventListener('submit', (e) => {
      e.preventDefault();
      void this.submit();
    });
  }

  get editId() {
    return this.editingId;
  }

  private read(): ManualRunInput {
    const v = (id: string) => $<HTMLInputElement>(id).value;
    return {
      name: v('runName'),
      date: v('runDate'),
      type: $<HTMLSelectElement>('runType').value,
      distance: Number(v('distance')),
      minutes: Number(v('minutes')),
      seconds: Number(v('seconds')),
      notes: $<HTMLTextAreaElement>('notes').value,
    };
  }

  private async submit() {
    const input = this.read();
    const error = validateManualInput(input);
    if (error) return this.onInvalid(error);
    const existing = this.editingId ? this.lookup(this.editingId) : undefined;
    const record = buildRunFromInput(input, existing);
    const saveBtn = $<HTMLButtonElement>('saveBtn');
    saveBtn.disabled = true;
    try {
      await this.onSubmit(record, !!existing);
      this.reset(false);
    } finally {
      saveBtn.disabled = false;
    }
  }

  updatePace() {
    const d = Number($<HTMLInputElement>('distance').value);
    const m = Number($<HTMLInputElement>('minutes').value);
    const s = Number($<HTMLInputElement>('seconds').value);
    $('pacePreview').textContent = d > 0 && Number.isFinite(m) && Number.isFinite(s) ? `${formatTime((m * 60 + s) / d)} min/km` : '--:-- min/km';
  }

  reset(focus = true) {
    this.form.reset();
    this.editingId = '';
    $<HTMLInputElement>('runDate').value = localDateString(new Date());
    $('formTitle').textContent = 'Registrar carrera';
    $('saveBtn').textContent = 'Guardar carrera';
    $('cancelEditBtn').style.display = 'none';
    // En móvil no se fuerza el foco para no abrir el teclado sin que el usuario lo pida.
    if (focus && window.matchMedia('(hover: hover)').matches) $('runDate').focus();
    this.updatePace();
  }

  edit(id: string) {
    const r = this.lookup(id);
    if (!r) return;
    this.editingId = r.id;
    $<HTMLInputElement>('runName').value = r.name;
    $<HTMLInputElement>('runDate').value = r.date;
    const type = $<HTMLSelectElement>('runType');
    if (![...type.options].some((o) => o.value === r.type)) type.add(new Option(r.type, r.type));
    type.value = r.type;
    $<HTMLInputElement>('distance').value = String(r.distance);
    $<HTMLInputElement>('minutes').value = String(r.minutes);
    $<HTMLInputElement>('seconds').value = String(r.seconds);
    $<HTMLTextAreaElement>('notes').value = r.notes || '';
    $('formTitle').textContent = 'Editar carrera';
    $('saveBtn').textContent = 'Guardar cambios';
    $('cancelEditBtn').style.display = 'block';
    this.updatePace();
    this.scrollIntoView();
  }

  scrollIntoView() {
    $('formPanel').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}
