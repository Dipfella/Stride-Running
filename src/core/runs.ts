/** Modelo de actividad y reglas de negocio (estadísticas, validación, exportación). */
import { formatDuration, formatTime, localDateString, parseLocalDate, weekStart } from './format';

export const RUN_TYPES = ['Carrera libre', 'Entrenamiento', 'Competencia', 'Caminata', 'Trail', 'Intervalos'] as const;
export const GPS_RUN_TYPE = 'Carrera GPS';

export interface RunRecord {
  id: string;
  name: string;
  /** YYYY-MM-DD */
  date: string;
  type: string;
  /** km */
  distance: number;
  minutes: number;
  seconds: number;
  notes: string;
  createdAt: number;
  updatedAt?: number;
  source?: 'manual' | 'gps';
  /** true si la ruta GPS está guardada en el almacenamiento de rutas. */
  hasRoute?: boolean;
}

export interface ManualRunInput {
  name: string;
  date: string;
  type: string;
  distance: number;
  minutes: number;
  seconds: number;
  notes: string;
}

export const durationSec = (r: Pick<RunRecord, 'minutes' | 'seconds'>) => Number(r.minutes) * 60 + Number(r.seconds);
export const paceSec = (r: RunRecord) => (r.distance > 0 ? durationSec(r) / r.distance : 0);

let lastId = 0;
/** Identificador único y ordenable (compatible con los ids numéricos anteriores). */
export function newRunId(now = Date.now()): string {
  lastId = now <= lastId ? lastId + 1 : now;
  return String(lastId);
}

/** Devuelve un mensaje de error o null si los datos son válidos. */
export function validateManualInput(i: Pick<ManualRunInput, 'distance' | 'minutes' | 'seconds' | 'date'>): string | null {
  const { distance, minutes, seconds } = i;
  if (!Number.isFinite(distance) || !Number.isFinite(minutes) || !Number.isFinite(seconds)) return 'Revisa la distancia y duración';
  if (distance <= 0 || distance > 1000 || minutes < 0 || seconds < 0 || seconds > 59 || (!minutes && !seconds)) {
    return 'Revisa la distancia y duración';
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(i.date)) return 'Revisa la fecha';
  return null;
}

/** Normaliza un registro leído del almacenamiento; descarta los irrecuperables. */
export function normalizeRun(raw: unknown): RunRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const distance = Number(r.distance);
  const minutes = Number(r.minutes);
  const seconds = Number(r.seconds);
  const date = typeof r.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.date) ? r.date : null;
  if (!date || !Number.isFinite(distance) || !Number.isFinite(minutes) || !Number.isFinite(seconds)) return null;
  const type = typeof r.type === 'string' && r.type ? r.type : 'Carrera libre';
  const createdAt = Number(r.createdAt) || Number(r.id) || Date.now();
  return {
    id: r.id != null ? String(r.id) : newRunId(),
    name: typeof r.name === 'string' && r.name ? r.name : type,
    date,
    type,
    distance,
    minutes,
    seconds,
    notes: typeof r.notes === 'string' ? r.notes : '',
    createdAt,
    updatedAt: Number(r.updatedAt) || undefined,
    source: r.source === 'gps' || type === GPS_RUN_TYPE ? 'gps' : 'manual',
    hasRoute: r.hasRoute === true,
  };
}

export function normalizeRuns(data: unknown): RunRecord[] {
  if (!Array.isArray(data)) return [];
  return data.map(normalizeRun).filter((r): r is RunRecord => r !== null);
}

export interface Stats {
  totalKm: number;
  monthKm: number;
  count: number;
  /** segundos por km, o null si no hay datos */
  avgPaceSec: number | null;
}

export function computeStats(runs: RunRecord[], now = new Date()): Stats {
  const totalKm = runs.reduce((s, r) => s + Number(r.distance), 0);
  const month = now.getMonth();
  const year = now.getFullYear();
  const monthKm = runs
    .filter((r) => {
      const d = parseLocalDate(r.date);
      return d.getMonth() === month && d.getFullYear() === year;
    })
    .reduce((s, r) => s + Number(r.distance), 0);
  const seconds = runs.reduce((s, r) => s + durationSec(r), 0);
  return { totalKm, monthKm, count: runs.length, avgPaceSec: runs.length ? seconds / (totalKm || 1) : null };
}

/** Kilómetros por semana para las últimas `count` semanas (la última es la actual). */
export function weeklyTotals(runs: RunRecord[], now = new Date(), count = 8): { weeks: Date[]; values: number[] } {
  const current = weekStart(localDateString(now));
  const weeks: Date[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(current);
    d.setDate(d.getDate() - 7 * i);
    weeks.push(d);
  }
  const totals = new Map<string, number>();
  for (const r of runs) {
    const key = localDateString(weekStart(r.date));
    totals.set(key, (totals.get(key) || 0) + Number(r.distance));
  }
  return { weeks, values: weeks.map((d) => totals.get(localDateString(d)) || 0) };
}

/** Historial ordenado (más reciente primero) y filtrado por texto. */
export function filterRuns(runs: RunRecord[], query: string): RunRecord[] {
  const q = query.toLowerCase().trim();
  return [...runs]
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)
    .filter((r) => `${r.name} ${r.type} ${r.date} ${r.notes || ''}`.toLowerCase().includes(q));
}

export function buildRunFromInput(input: ManualRunInput, existing?: RunRecord): RunRecord {
  const now = Date.now();
  return {
    ...(existing ?? {}),
    id: existing?.id ?? newRunId(now),
    name: input.name.trim() || input.type,
    date: input.date,
    type: input.type,
    distance: input.distance,
    minutes: input.minutes,
    seconds: input.seconds,
    notes: input.notes.trim(),
    createdAt: existing?.createdAt ?? now,
    updatedAt: existing ? now : undefined,
    source: existing?.source ?? 'manual',
    hasRoute: existing?.hasRoute ?? false,
  };
}

export function buildGpsRun(distanceKm: number, elapsedSec: number, pointCount: number, finishedAt = new Date()): RunRecord {
  const secs = Math.round(elapsedSec);
  return {
    id: newRunId(finishedAt.getTime()),
    name: GPS_RUN_TYPE,
    date: localDateString(finishedAt),
    type: GPS_RUN_TYPE,
    distance: Number(distanceKm.toFixed(3)),
    minutes: Math.floor(secs / 60),
    seconds: secs % 60,
    notes: `Registrada con GPS · ${pointCount} puntos de recorrido`,
    createdAt: finishedAt.getTime(),
    source: 'gps',
    hasRoute: pointCount > 0,
  };
}

/** Filas para el Excel: hoja de entrenamientos y resumen mensual (mismas columnas que la versión web). */
export function buildExportRows(runs: RunRecord[]) {
  const sorted = [...runs].sort((a, b) => a.date.localeCompare(b.date));
  const rows = sorted.map((r) => ({
    Fecha: r.date,
    Actividad: r.name,
    Tipo: r.type,
    Distancia_km: Number(r.distance),
    Duracion: formatDuration(durationSec(r)),
    Duracion_segundos: durationSec(r),
    Ritmo_min_km: formatTime(paceSec(r)),
    Observaciones: r.notes || '',
  }));
  const monthly: Record<string, { Mes: string; Entrenamientos: number; Kilometros: number; Tiempo_segundos: number }> = {};
  for (const r of sorted) {
    const key = r.date.slice(0, 7);
    monthly[key] ??= { Mes: key, Entrenamientos: 0, Kilometros: 0, Tiempo_segundos: 0 };
    monthly[key].Entrenamientos++;
    monthly[key].Kilometros += Number(r.distance);
    monthly[key].Tiempo_segundos += durationSec(r);
  }
  const summary = Object.values(monthly).map((m) => ({
    ...m,
    Kilometros: Number(m.Kilometros.toFixed(2)),
    Tiempo_total: formatDuration(m.Tiempo_segundos),
    Ritmo_promedio: formatTime(m.Tiempo_segundos / (m.Kilometros || 1)),
  }));
  return { rows, summary };
}
