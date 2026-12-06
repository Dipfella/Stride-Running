import { describe, expect, it } from 'vitest';
import { formatTime, localDateString, weekStart, escapeHtml } from '../src/core/format';
import { haversineMeters } from '../src/core/geo';
import {
  buildExportRows,
  buildGpsRun,
  buildRunFromInput,
  computeStats,
  filterRuns,
  normalizeRuns,
  paceSec,
  validateManualInput,
  weeklyTotals,
  type RunRecord,
} from '../src/core/runs';

const run = (p: Partial<RunRecord>): RunRecord => ({
  id: '1', name: 'Test', date: '2026-12-01', type: 'Carrera libre', distance: 5, minutes: 25, seconds: 0, notes: '', createdAt: 1, ...p,
});

describe('format', () => {
  it('formatea tiempos', () => {
    expect(formatTime(0)).toBe('0:00');
    expect(formatTime(65)).toBe('1:05');
    expect(formatTime(3725)).toBe('1:02:05');
    expect(formatTime(NaN)).toBe('--:--');
    expect(formatTime(-1)).toBe('--:--');
  });
  it('semana inicia el lunes', () => {
    expect(localDateString(weekStart('2026-12-06'))).toBe('2026-11-30'); // domingo → lunes anterior
    expect(localDateString(weekStart('2026-11-30'))).toBe('2026-11-30');
  });
  it('escapa HTML', () => {
    expect(escapeHtml('<b>"x"&\'')).toBe('&lt;b&gt;&quot;x&quot;&amp;&#39;');
  });
});

describe('geo', () => {
  it('haversine ≈ 111 km por grado de latitud', () => {
    expect(haversineMeters({ lat: 0, lon: 0 }, { lat: 1, lon: 0 })).toBeCloseTo(111195, -2);
    expect(haversineMeters({ lat: 4.6, lon: -74.08 }, { lat: 4.6, lon: -74.08 })).toBe(0);
  });
});

describe('runs', () => {
  it('ritmo por km', () => {
    expect(paceSec(run({ distance: 5, minutes: 25, seconds: 0 }))).toBe(300);
  });
  it('valida la entrada manual igual que la versión web', () => {
    const ok = { distance: 5, minutes: 25, seconds: 0, date: '2026-12-01' };
    expect(validateManualInput(ok)).toBeNull();
    expect(validateManualInput({ ...ok, distance: 0 })).not.toBeNull();
    expect(validateManualInput({ ...ok, seconds: 60 })).not.toBeNull();
    expect(validateManualInput({ ...ok, minutes: 0, seconds: 0 })).not.toBeNull();
    expect(validateManualInput({ ...ok, distance: NaN })).not.toBeNull();
    expect(validateManualInput({ ...ok, date: '' })).not.toBeNull();
  });
  it('estadísticas', () => {
    const runs = [run({ distance: 5, minutes: 25, date: '2026-12-02' }), run({ id: '2', distance: 10, minutes: 55, date: '2026-11-15' })];
    const s = computeStats(runs, new Date('2026-12-06T10:00:00'));
    expect(s.totalKm).toBe(15);
    expect(s.monthKm).toBe(5);
    expect(s.count).toBe(2);
    expect(s.avgPaceSec).toBe((80 * 60) / 15);
    expect(computeStats([]).avgPaceSec).toBeNull();
  });
  it('totales semanales (8 semanas, la última es la actual)', () => {
    const runs = [run({ date: '2026-12-01', distance: 3 }), run({ id: '2', date: '2026-12-06', distance: 2 }), run({ id: '3', date: '2026-11-24', distance: 7 })];
    const { weeks, values } = weeklyTotals(runs, new Date('2026-12-06T10:00:00'));
    expect(weeks).toHaveLength(8);
    expect(values[7]).toBe(5);
    expect(values[6]).toBe(7);
  });
  it('historial ordenado y búsqueda', () => {
    const runs = [run({ id: 'a', date: '2026-11-01', name: 'Fondo' }), run({ id: 'b', date: '2026-12-01', name: 'Series', notes: 'lluvia' })];
    expect(filterRuns(runs, '').map((r) => r.id)).toEqual(['b', 'a']);
    expect(filterRuns(runs, 'LLUVIA').map((r) => r.id)).toEqual(['b']);
  });
  it('normaliza datos antiguos y descarta registros corruptos', () => {
    const legacy = [
      { id: '170', name: 'Carrera GPS', date: '2026-01-01', type: 'Carrera GPS', distance: 3.2, minutes: 20, seconds: 5, notes: 'x', createdAt: 170 },
      { id: 'bad', date: 'ayer', distance: 'x' },
      null,
    ];
    const out = normalizeRuns(legacy);
    expect(out).toHaveLength(1);
    expect(out[0].source).toBe('gps');
    expect(normalizeRuns('nope')).toEqual([]);
  });
  it('edición conserva id y fecha de creación', () => {
    const original = run({ id: 'x1', createdAt: 42 });
    const edited = buildRunFromInput({ name: '', date: '2026-12-03', type: 'Trail', distance: 8, minutes: 50, seconds: 10, notes: ' ok ' }, original);
    expect(edited.id).toBe('x1');
    expect(edited.createdAt).toBe(42);
    expect(edited.name).toBe('Trail');
    expect(edited.notes).toBe('ok');
  });
  it('registro GPS', () => {
    const r = buildGpsRun(5.12345, 1805.4, 300, new Date('2026-12-06T08:00:00'));
    expect(r.distance).toBe(5.123);
    expect(r.minutes).toBe(30);
    expect(r.seconds).toBe(5);
    expect(r.hasRoute).toBe(true);
    expect(r.type).toBe('Carrera GPS');
  });
  it('filas de exportación', () => {
    const { rows, summary } = buildExportRows([run({ date: '2026-12-01' }), run({ id: '2', date: '2026-12-03', distance: 10, minutes: 50 })]);
    expect(rows[0]).toMatchObject({ Fecha: '2026-12-01', Distancia_km: 5, Duracion: '25:00', Ritmo_min_km: '5:00' });
    expect(summary).toHaveLength(1);
    expect(summary[0]).toMatchObject({ Mes: '2026-12', Entrenamientos: 2, Kilometros: 15, Tiempo_total: '1:15:00' });
  });
});
