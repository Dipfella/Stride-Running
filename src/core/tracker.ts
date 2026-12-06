/**
 * Máquina de estados de una carrera GPS. Lógica pura: no conoce el GPS, el DOM ni el almacenamiento.
 * El tiempo se calcula con marcas de reloj (no con temporizadores), así sigue siendo correcto aunque
 * el WebView quede congelado en segundo plano.
 */
import { haversineMeters } from './geo';

export type TrackerState = 'idle' | 'running' | 'paused' | 'finished';

export interface LocationFix {
  lat: number;
  lon: number;
  /** metros (radio de incertidumbre) */
  accuracy: number;
  /** ms epoch */
  time: number;
}

export interface TrackPoint extends LocationFix {
  /** Tramo: cambia al reanudar tras una pausa, para no unir puntos separados. */
  seg: number;
}

export type FixRejection = 'not-running' | 'inaccurate' | 'stale' | 'jitter' | 'jump';
export type FixResult = { accepted: true; meters: number } | { accepted: false; reason: FixRejection };

export const TRACKER_LIMITS = {
  /** Lecturas con peor precisión se descartan (m). */
  maxAccuracy: 45,
  /** Movimientos menores se consideran ruido del GPS (m). */
  minStep: 3,
  /** Velocidad imposible para correr (m/s ≈ 30,6 km/h): salto de GPS. */
  maxSpeed: 8.5,
  /** Distancia mínima para calcular ritmo (m). */
  minPaceDistance: 20,
  /** Distancia mínima para poder guardar la carrera (km). */
  minSaveKm: 0.05,
} as const;

export interface TrackerSnapshot {
  version: 1;
  state: 'running' | 'paused';
  startedAt: number;
  segmentStartedAt: number;
  elapsedBeforeSegment: number;
  distanceMeters: number;
  segment: number;
  points: TrackPoint[];
  lastFixAt: number | null;
  savedAt: number;
}

export interface FinishedRun {
  distanceKm: number;
  elapsedSec: number;
  points: TrackPoint[];
  startedAt: number;
}

export class RunTracker {
  state: TrackerState = 'idle';
  points: TrackPoint[] = [];
  distanceMeters = 0;
  startedAt = 0;
  /** Fix recibido más reciente (aceptado o no), para mostrar el estado de la señal. */
  lastFixAt: number | null = null;
  lastAccuracy: number | null = null;
  private segment = 0;
  private segmentStartedAt = 0;
  private elapsedBeforeSegment = 0;
  private anchor: LocationFix | null = null;

  constructor(private readonly now: () => number = Date.now) {}

  get isActive(): boolean {
    return this.state === 'running' || this.state === 'paused';
  }

  start(): void {
    const t = this.now();
    this.points = [];
    this.distanceMeters = 0;
    this.segment = 0;
    this.elapsedBeforeSegment = 0;
    this.anchor = null;
    this.lastFixAt = null;
    this.lastAccuracy = null;
    this.startedAt = t;
    this.segmentStartedAt = t;
    this.state = 'running';
  }

  pause(): void {
    if (this.state !== 'running') return;
    this.elapsedBeforeSegment += Math.max(0, this.now() - this.segmentStartedAt);
    this.state = 'paused';
  }

  resume(): void {
    if (this.state !== 'paused') return;
    this.segmentStartedAt = this.now();
    // Nuevo tramo: lo recorrido durante la pausa no suma distancia.
    if (this.points.length) this.segment++;
    this.anchor = null;
    this.state = 'running';
  }

  elapsedMs(): number {
    return this.elapsedBeforeSegment + (this.state === 'running' ? Math.max(0, this.now() - this.segmentStartedAt) : 0);
  }

  /** Segundos por km, o 0 si aún no hay distancia suficiente. */
  paceSecPerKm(): number {
    if (this.distanceMeters <= TRACKER_LIMITS.minPaceDistance) return 0;
    return this.elapsedMs() / 1000 / (this.distanceMeters / 1000);
  }

  /** Segundos desde el último fix recibido (o desde el inicio del tramo si aún no llega ninguno). */
  secondsSinceFix(): number {
    const ref = Math.max(this.lastFixAt ?? 0, this.segmentStartedAt);
    return Math.max(0, (this.now() - ref) / 1000);
  }

  addFix(fix: LocationFix): FixResult {
    if (this.state !== 'running') return { accepted: false, reason: 'not-running' };
    const time = Number.isFinite(fix.time) && fix.time > 0 ? fix.time : this.now();
    const accuracy = Number.isFinite(fix.accuracy) ? fix.accuracy : Infinity;
    this.lastFixAt = this.now();
    this.lastAccuracy = accuracy;
    if (accuracy > TRACKER_LIMITS.maxAccuracy) return { accepted: false, reason: 'inaccurate' };
    const point: LocationFix = { lat: fix.lat, lon: fix.lon, accuracy, time };
    // Lecturas repetidas o fuera de orden. (No se compara con el reloj del teléfono: la hora del GPS
    // puede diferir unos segundos y no debe invalidar lecturas buenas.)
    if (this.anchor && time <= this.anchor.time) {
      return { accepted: false, reason: 'stale' };
    }
    let meters = 0;
    if (this.anchor) {
      meters = haversineMeters(this.anchor, point);
      const seconds = Math.max(1, (time - this.anchor.time) / 1000);
      if (meters < TRACKER_LIMITS.minStep) return { accepted: false, reason: 'jitter' };
      if (meters / seconds > TRACKER_LIMITS.maxSpeed) {
        // Salto imposible: se re-ancla sin sumar distancia (mismo criterio que la versión web).
        this.anchor = point;
        return { accepted: false, reason: 'jump' };
      }
      this.distanceMeters += meters;
    }
    this.anchor = point;
    this.points.push({ ...point, seg: this.segment });
    return { accepted: true, meters };
  }

  /** Cierra la carrera. Devuelve null (y vuelve a idle) si es demasiado corta para guardarse. */
  finish(): FinishedRun | null {
    if (!this.isActive) return null;
    this.pause();
    const distanceKm = this.distanceMeters / 1000;
    const result: FinishedRun = {
      distanceKm,
      elapsedSec: Math.round(this.elapsedBeforeSegment / 1000),
      points: this.points,
      startedAt: this.startedAt,
    };
    if (distanceKm < TRACKER_LIMITS.minSaveKm) {
      this.state = 'idle';
      return null;
    }
    this.state = 'finished';
    return result;
  }

  /** Descarta la carrera activa. */
  reset(): void {
    this.state = 'idle';
    this.points = [];
    this.distanceMeters = 0;
    this.elapsedBeforeSegment = 0;
    this.anchor = null;
  }

  snapshot(): TrackerSnapshot | null {
    if (this.state !== 'running' && this.state !== 'paused') return null;
    return {
      version: 1,
      state: this.state,
      startedAt: this.startedAt,
      segmentStartedAt: this.segmentStartedAt,
      elapsedBeforeSegment: this.elapsedBeforeSegment,
      distanceMeters: this.distanceMeters,
      segment: this.segment,
      points: this.points,
      lastFixAt: this.lastFixAt,
      savedAt: this.now(),
    };
  }

  /**
   * Restaura una carrera guardada tras un cierre inesperado. Siempre queda en pausa: el tiempo cuenta
   * hasta el último punto de control guardado, nunca el periodo en el que la app no estaba registrando.
   */
  static restore(snap: unknown, now: () => number = Date.now): RunTracker | null {
    if (!isSnapshot(snap)) return null;
    const t = new RunTracker(now);
    t.startedAt = snap.startedAt;
    t.distanceMeters = snap.distanceMeters;
    t.segment = snap.segment;
    t.points = snap.points.filter(isPoint);
    t.lastFixAt = snap.lastFixAt;
    t.elapsedBeforeSegment =
      snap.elapsedBeforeSegment + (snap.state === 'running' ? Math.max(0, snap.savedAt - snap.segmentStartedAt) : 0);
    t.segmentStartedAt = snap.savedAt;
    t.state = 'paused';
    return t;
  }
}

function isPoint(p: unknown): p is TrackPoint {
  const q = p as TrackPoint;
  return !!q && Number.isFinite(q.lat) && Number.isFinite(q.lon) && Number.isFinite(q.time);
}

function isSnapshot(s: unknown): s is TrackerSnapshot {
  const x = s as TrackerSnapshot;
  return (
    !!x &&
    x.version === 1 &&
    (x.state === 'running' || x.state === 'paused') &&
    [x.startedAt, x.segmentStartedAt, x.elapsedBeforeSegment, x.distanceMeters, x.segment, x.savedAt].every(Number.isFinite) &&
    Array.isArray(x.points)
  );
}
