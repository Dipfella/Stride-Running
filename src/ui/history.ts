/** Tabla de historial: render y acciones (editar, eliminar, ver ruta) por delegación de eventos. */
import { escapeHtml, fmtKm, formatDuration, formatTime, LOCALE, parseLocalDate } from '../core/format';
import { durationSec, filterRuns, paceSec, type RunRecord } from '../core/runs';

export interface HistoryActions {
  edit(id: string): void;
  remove(id: string): void;
  route(id: string): void;
}

export function bindHistory(body: HTMLElement, actions: HistoryActions): void {
  body.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-action]');
    if (!btn?.dataset.id) return;
    const { action, id } = btn.dataset;
    if (action === 'edit') actions.edit(id);
    else if (action === 'delete') actions.remove(id);
    else if (action === 'route') actions.route(id);
  });
}

export function renderHistory(body: HTMLElement, runs: RunRecord[], query: string): void {
  const data = filterRuns(runs, query);
  if (!data.length) {
    body.innerHTML = `<tr><td colspan="5"><div class="empty"><b>${runs.length ? 'No hay resultados' : 'Aún no hay carreras'}</b>${
      runs.length ? 'Prueba con otra búsqueda' : 'Registra tu primera actividad para empezar a ver tu progreso'
    }</div></td></tr>`;
    return;
  }
  body.innerHTML = data
    .map((r) => {
      const id = escapeHtml(r.id);
      const date = parseLocalDate(r.date).toLocaleDateString(LOCALE, { day: '2-digit', month: 'short', year: 'numeric' });
      const routeBtn = r.hasRoute
        ? `<button class="icon-btn" title="Ver ruta" aria-label="Ver ruta" data-action="route" data-id="${id}">⌖</button>`
        : '';
      return `<tr>
      <td><div class="activity"><div class="activity-mark">${r.source === 'gps' ? '⌖' : '↗'}</div><div>${escapeHtml(r.name || r.type)}<small>${date}</small></div></div></td>
      <td class="distance">${fmtKm(r.distance)} km</td><td>${formatDuration(durationSec(r))}</td><td><span class="tag">${formatTime(paceSec(r))}/km</span></td>
      <td><div class="row-actions">${routeBtn}<button class="icon-btn" title="Editar" aria-label="Editar" data-action="edit" data-id="${id}">✎</button><button class="icon-btn" title="Eliminar" aria-label="Eliminar" data-action="delete" data-id="${id}">×</button></div></td></tr>`;
    })
    .join('');
}
