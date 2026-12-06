/** Gestión de actividades: estado en memoria + persistencia. La UI se suscribe a los cambios. */
import type { RunRecord } from '../core/runs';
import type { TrackPoint } from '../core/tracker';
import type { RunRepository } from '../services/runRepository';

export class ActivityStore {
  runs: RunRecord[] = [];
  private listeners = new Set<() => void>();

  constructor(private readonly repo: RunRepository) {}

  async load(): Promise<void> {
    this.runs = await this.repo.loadRuns();
    this.emit();
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  get(id: string): RunRecord | undefined {
    return this.runs.find((r) => r.id === id);
  }

  async upsert(record: RunRecord): Promise<void> {
    const next = this.runs.some((r) => r.id === record.id)
      ? this.runs.map((r) => (r.id === record.id ? record : r))
      : [...this.runs, record];
    await this.commit(next);
  }

  /** Guarda una carrera GPS con su ruta (la ruta primero, para no dejar referencias huérfanas). */
  async addGpsRun(record: RunRecord, points: TrackPoint[]): Promise<void> {
    if (points.length) {
      try {
        await this.repo.saveRoute(record.id, points);
      } catch {
        record = { ...record, hasRoute: false };
      }
    }
    await this.commit([...this.runs, record]);
  }

  async remove(id: string): Promise<void> {
    const run = this.get(id);
    await this.commit(this.runs.filter((r) => r.id !== id));
    if (run?.hasRoute) await this.repo.deleteRoute(id).catch(() => undefined);
  }

  loadRoute(id: string): Promise<TrackPoint[]> {
    return this.repo.loadRoute(id);
  }

  private async commit(next: RunRecord[]): Promise<void> {
    await this.repo.saveRuns(next);
    this.runs = next;
    this.emit();
  }

  private emit() {
    this.listeners.forEach((fn) => fn());
  }
}
