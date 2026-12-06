/** Persistencia local de actividades, rutas GPS y de la carrera en curso. Nada sale del dispositivo. */
import { normalizeRuns, type RunRecord } from '../core/runs';
import type { TrackPoint, TrackerSnapshot } from '../core/tracker';
import type { FileStore } from './fileStore';

/** Clave usada por la versión web original: se migra automáticamente. */
export const LEGACY_STORAGE_KEY = 'stride_running_records_v1';
const RUNS_FILE = 'runs.json';
const ACTIVE_FILE = 'active-run.json';
const routeFile = (id: string) => `route-${id.replace(/[^\w-]/g, '_')}.json`;

export interface KeyValue {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export class RunRepository {
  constructor(
    private readonly files: FileStore,
    /** localStorage: origen de la migración y copia de respaldo del historial. */
    private readonly legacy: KeyValue | null = typeof localStorage !== 'undefined' ? localStorage : null,
  ) {}

  async loadRuns(): Promise<RunRecord[]> {
    const raw = await this.files.read(RUNS_FILE);
    if (raw !== null) {
      try {
        return normalizeRuns(JSON.parse(raw));
      } catch {
        /* se intenta el respaldo */
      }
    }
    // Primera ejecución tras actualizar desde la versión web, o archivo ilegible: usar localStorage.
    const legacyRaw = this.safeGet(LEGACY_STORAGE_KEY);
    if (!legacyRaw) return [];
    let runs: RunRecord[] = [];
    try {
      runs = normalizeRuns(JSON.parse(legacyRaw));
    } catch {
      return [];
    }
    if (runs.length) await this.saveRuns(runs);
    return runs;
  }

  async saveRuns(runs: RunRecord[]): Promise<void> {
    const json = JSON.stringify(runs);
    await this.files.write(RUNS_FILE, json);
    // Copia de respaldo en el formato original (compatible con la versión web).
    try {
      this.legacy?.setItem(LEGACY_STORAGE_KEY, json);
    } catch {
      /* cuota llena: el archivo principal ya está guardado */
    }
  }

  async saveRoute(id: string, points: TrackPoint[]): Promise<void> {
    await this.files.write(routeFile(id), JSON.stringify(points));
  }

  async loadRoute(id: string): Promise<TrackPoint[]> {
    const raw = await this.files.read(routeFile(id));
    if (!raw) return [];
    try {
      const data = JSON.parse(raw);
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  }

  async deleteRoute(id: string): Promise<void> {
    await this.files.remove(routeFile(id));
  }

  async saveActive(snapshot: TrackerSnapshot): Promise<void> {
    await this.files.write(ACTIVE_FILE, JSON.stringify(snapshot));
  }

  async loadActive(): Promise<unknown | null> {
    const raw = await this.files.read(ACTIVE_FILE);
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  async clearActive(): Promise<void> {
    await this.files.remove(ACTIVE_FILE);
  }

  private safeGet(key: string): string | null {
    try {
      return this.legacy?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }
}
