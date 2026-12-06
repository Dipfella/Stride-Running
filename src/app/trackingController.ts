/**
 * Orquesta una carrera GPS: RunTracker (lógica) + LocationService (GPS nativo) + puntos de control en disco.
 * La carrera activa se guarda cada pocos segundos y al pasar a segundo plano; si el sistema mata la app
 * o el teléfono se reinicia, se recupera en pausa al volver a abrirla.
 */
import { buildGpsRun, type RunRecord } from '../core/runs';
import { RunTracker, TRACKER_LIMITS, type FinishedRun, type LocationFix } from '../core/tracker';
import type { LocationError, LocationService } from '../services/location';
import type { RunRepository } from '../services/runRepository';
import type { ActivityStore } from './activityStore';

export const CHECKPOINT_INTERVAL_MS = 5000;
export const SIGNAL_LOST_AFTER_S = 15;

export type SignalStatus =
  | { kind: 'idle' }
  | { kind: 'searching' }
  | { kind: 'lost'; seconds: number }
  | { kind: 'weak'; accuracy: number }
  | { kind: 'ok'; accuracy: number };

export interface TrackingEvents {
  change(): void;
  error(err: LocationError): void;
}

export class TrackingController {
  tracker: RunTracker;
  /** true si la carrera actual se recuperó tras un cierre inesperado. */
  recovered = false;
  private tick: ReturnType<typeof setInterval> | null = null;
  private lastCheckpoint = 0;
  private dirty = false;
  private writeChain: Promise<unknown> = Promise.resolve();
  private listeners: Partial<TrackingEvents>[] = [];

  constructor(
    private readonly location: LocationService,
    private readonly repo: RunRepository,
    private readonly store: ActivityStore,
    private readonly beforeStart: () => Promise<unknown> = async () => undefined,
    private readonly now: () => number = Date.now,
  ) {
    this.tracker = new RunTracker(now);
  }

  get supportsBackground() {
    return this.location.supportsBackground;
  }

  on(l: Partial<TrackingEvents>) {
    this.listeners.push(l);
  }

  /** Recupera una carrera interrumpida, si existe. */
  async recover(): Promise<boolean> {
    const snap = await this.repo.loadActive().catch(() => null);
    const restored = snap ? RunTracker.restore(snap, this.now) : null;
    if (!restored) {
      if (snap) await this.repo.clearActive().catch(() => undefined);
      return false;
    }
    this.tracker = restored;
    this.recovered = true;
    this.startTick();
    this.emitChange();
    return true;
  }

  async start(): Promise<void> {
    if (this.tracker.state === 'paused') return this.resume();
    if (this.tracker.state === 'running') return;
    await this.beforeStart();
    this.recovered = false;
    this.tracker.start();
    try {
      await this.startLocation();
    } catch (e) {
      this.tracker.reset();
      this.emitChange();
      throw e;
    }
    this.startTick();
    await this.checkpoint(true);
    this.emitChange();
  }

  async pause(): Promise<void> {
    if (this.tracker.state !== 'running') return;
    this.tracker.pause();
    // El GPS sigue activo durante la pausa (los puntos se ignoran): así el servicio en primer plano
    // mantiene viva la app y reanudar es inmediato.
    await this.checkpoint(true);
    this.emitChange();
  }

  async resume(): Promise<void> {
    if (this.tracker.state !== 'paused') return;
    if (!this.location.active) {
      await this.beforeStart();
      await this.startLocation();
    }
    this.recovered = false;
    this.tracker.resume();
    this.startTick();
    await this.checkpoint(true);
    this.emitChange();
  }

  /**
   * Finaliza la carrera. Devuelve el registro guardado, o null si era demasiado corta
   * (en ese caso la carrera se descarta, igual que en la versión web).
   */
  async finish(): Promise<{ record: RunRecord; run: FinishedRun } | null> {
    if (!this.tracker.isActive) return null;
    const run = this.tracker.finish();
    await this.stopAll();
    if (!run) {
      await this.clearActive();
      this.emitChange();
      return null;
    }
    const record = buildGpsRun(run.distanceKm, run.elapsedSec, run.points.length, new Date(this.now()));
    // Si falla el guardado, la carrera sigue en active-run.json y no se pierde.
    await this.store.addGpsRun(record, run.points);
    await this.clearActive();
    this.recovered = false;
    this.emitChange();
    return { record, run };
  }

  async discard(): Promise<void> {
    this.tracker.reset();
    this.recovered = false;
    await this.stopAll();
    await this.clearActive();
    this.emitChange();
  }

  /** Guarda el punto de control inmediatamente (al pasar a segundo plano). */
  flush(): Promise<void> {
    return this.checkpoint(true);
  }

  signal(): SignalStatus {
    const t = this.tracker;
    if (t.state !== 'running') return { kind: 'idle' };
    const since = t.secondsSinceFix();
    if (t.lastFixAt === null) return since > SIGNAL_LOST_AFTER_S ? { kind: 'lost', seconds: Math.round(since) } : { kind: 'searching' };
    if (since > SIGNAL_LOST_AFTER_S) return { kind: 'lost', seconds: Math.round(since) };
    const acc = t.lastAccuracy ?? Infinity;
    return acc > TRACKER_LIMITS.maxAccuracy ? { kind: 'weak', accuracy: acc } : { kind: 'ok', accuracy: acc };
  }

  private async startLocation() {
    await this.location.start(
      (fix) => this.onFix(fix),
      (err) => this.onError(err),
    );
  }

  private onFix(fix: LocationFix) {
    const res = this.tracker.addFix(fix);
    if (res.accepted) {
      this.dirty = true;
      if (this.now() - this.lastCheckpoint >= CHECKPOINT_INTERVAL_MS) void this.checkpoint();
    }
    this.emitChange();
  }

  private onError(err: LocationError) {
    if (err.kind === 'denied' || err.kind === 'disabled') {
      // Sin permiso no llegan más puntos: se pausa para no inflar el tiempo; "Reanudar" lo reintenta.
      this.tracker.pause();
      void this.location.stop().catch(() => undefined);
      void this.checkpoint(true);
    }
    this.listeners.forEach((l) => l.error?.(err));
    this.emitChange();
  }

  private startTick() {
    if (this.tick) return;
    this.tick = setInterval(() => {
      if (this.dirty && this.now() - this.lastCheckpoint >= CHECKPOINT_INTERVAL_MS) void this.checkpoint();
      this.emitChange();
    }, 1000);
  }

  private async stopAll() {
    if (this.tick) clearInterval(this.tick);
    this.tick = null;
    await this.location.stop().catch(() => undefined);
  }

  private checkpoint(force = false): Promise<void> {
    if (!force && !this.dirty) return Promise.resolve();
    const snap = this.tracker.snapshot();
    if (!snap) return Promise.resolve();
    this.dirty = false;
    this.lastCheckpoint = this.now();
    const job = this.writeChain.then(() => this.repo.saveActive(snap)).catch(() => {
      this.dirty = true;
    });
    this.writeChain = job;
    return job;
  }

  private clearActive(): Promise<void> {
    const job = this.writeChain.then(() => this.repo.clearActive()).catch(() => undefined);
    this.writeChain = job;
    return job;
  }

  private emitChange() {
    this.listeners.forEach((l) => l.change?.());
  }
}
