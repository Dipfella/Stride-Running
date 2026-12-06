import { describe, expect, it, vi } from 'vitest';
import { MemoryFileStore } from '../src/services/fileStore';
import { LEGACY_STORAGE_KEY, RunRepository, type KeyValue } from '../src/services/runRepository';
import { ActivityStore } from '../src/app/activityStore';
import { TrackingController } from '../src/app/trackingController';
import type { LocationError, LocationService } from '../src/services/location';
import type { LocationFix } from '../src/core/tracker';

class MemoryKV implements KeyValue {
  data = new Map<string, string>();
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
}

class FakeLocation implements LocationService {
  readonly supportsBackground = true;
  onFix: ((f: LocationFix) => void) | null = null;
  onError: ((e: LocationError) => void) | null = null;
  starts = 0;
  get active() {
    return this.onFix !== null;
  }
  async start(onFix: (f: LocationFix) => void, onError: (e: LocationError) => void) {
    this.starts++;
    this.onFix = onFix;
    this.onError = onError;
  }
  async stop() {
    this.onFix = null;
  }
  async openSettings() {}
}

const legacyRun = { id: '1700000000000', name: 'Fondo', date: '2026-11-01', type: 'Carrera libre', distance: 12, minutes: 70, seconds: 0, notes: '', createdAt: 1700000000000 };

describe('RunRepository', () => {
  it('migra el historial de la versión web (localStorage) a archivos', async () => {
    const files = new MemoryFileStore();
    const kv = new MemoryKV();
    kv.setItem(LEGACY_STORAGE_KEY, JSON.stringify([legacyRun]));
    const repo = new RunRepository(files, kv);
    const runs = await repo.loadRuns();
    expect(runs).toHaveLength(1);
    expect(runs[0].name).toBe('Fondo');
    expect(files.files.has('runs.json')).toBe(true);
  });

  it('usa el respaldo si el archivo principal está corrupto', async () => {
    const files = new MemoryFileStore();
    const kv = new MemoryKV();
    const repo = new RunRepository(files, kv);
    await repo.saveRuns([legacyRun as never]);
    files.files.set('runs.json', '{corrupto');
    expect(await repo.loadRuns()).toHaveLength(1);
  });

  it('guarda y lee rutas y la carrera activa', async () => {
    const repo = new RunRepository(new MemoryFileStore(), new MemoryKV());
    await repo.saveRoute('a/b', [{ lat: 1, lon: 2, accuracy: 3, time: 4, seg: 0 }]);
    expect(await repo.loadRoute('a/b')).toHaveLength(1);
    await repo.deleteRoute('a/b');
    expect(await repo.loadRoute('a/b')).toEqual([]);
    expect(await repo.loadActive()).toBeNull();
  });
});

describe('TrackingController', () => {
  function setup() {
    let t = 1_000_000;
    const now = () => t;
    const advance = (ms: number) => (t += ms);
    const files = new MemoryFileStore();
    const repo = new RunRepository(files, new MemoryKV());
    const store = new ActivityStore(repo);
    const location = new FakeLocation();
    const beforeStart = vi.fn(async () => true);
    const ctrl = new TrackingController(location, repo, store, beforeStart, now);
    const feed = (steps: number) => location.onFix!({ lat: 4.6 + steps * 0.0001, lon: -74.08, accuracy: 5, time: now() });
    return { ctrl, store, repo, files, location, advance, feed, now, beforeStart };
  }

  it('flujo completo: iniciar, pausar, reanudar, finalizar y guardar con ruta', async () => {
    const { ctrl, store, location, advance, feed, files, beforeStart } = setup();
    await ctrl.start();
    expect(beforeStart).toHaveBeenCalled();
    expect(location.active).toBe(true);
    expect(files.files.has('active-run.json')).toBe(true);
    feed(0);
    for (let i = 1; i <= 8; i++) {
      advance(4000);
      feed(i);
    }
    await ctrl.pause();
    expect(location.active).toBe(true); // el GPS sigue activo en pausa
    advance(30_000);
    await ctrl.resume();
    advance(1000);
    feed(8);
    await ctrl.flush();
    const saved = await ctrl.finish();
    expect(saved).not.toBeNull();
    expect(saved!.record.distance).toBeGreaterThan(0.08);
    expect(saved!.record.minutes * 60 + saved!.record.seconds).toBe(33);
    expect(store.runs).toHaveLength(1);
    expect(store.runs[0].hasRoute).toBe(true);
    expect((await store.loadRoute(saved!.record.id)).length).toBe(10);
    expect(files.files.has('active-run.json')).toBe(false);
    expect(location.active).toBe(false);
  });

  it('recupera una carrera tras un cierre inesperado y permite reanudarla', async () => {
    const a = setup();
    await a.ctrl.start();
    a.feed(0);
    for (let i = 1; i <= 6; i++) {
      a.advance(4000);
      a.feed(i);
    }
    await a.ctrl.flush();
    // "Muere" el proceso: nueva instancia con los mismos archivos.
    const store2 = new ActivityStore(a.repo);
    const loc2 = new FakeLocation();
    const ctrl2 = new TrackingController(loc2, a.repo, store2, async () => true, a.now);
    a.advance(120_000);
    expect(await ctrl2.recover()).toBe(true);
    expect(ctrl2.recovered).toBe(true);
    expect(ctrl2.tracker.state).toBe('paused');
    expect(ctrl2.tracker.elapsedMs()).toBe(24_000);
    await ctrl2.resume();
    expect(loc2.starts).toBe(1);
    expect(ctrl2.tracker.state).toBe('running');
    const saved = await ctrl2.finish();
    expect(saved).not.toBeNull();
    expect(store2.runs).toHaveLength(1);
  });

  it('pausa la carrera si se revoca el permiso de ubicación', async () => {
    const { ctrl, location } = setup();
    const errors: string[] = [];
    ctrl.on({ error: (e) => errors.push(e.kind) });
    await ctrl.start();
    location.onError!({ kind: 'denied', message: 'x' });
    expect(ctrl.tracker.state).toBe('paused');
    expect(errors).toEqual(['denied']);
  });

  it('si el GPS no puede iniciar, vuelve a idle', async () => {
    const { ctrl, location } = setup();
    location.start = async () => {
      throw new Error('boom');
    };
    await expect(ctrl.start()).rejects.toThrow('boom');
    expect(ctrl.tracker.state).toBe('idle');
  });

  it('descartar elimina la carrera activa', async () => {
    const { ctrl, files } = setup();
    await ctrl.start();
    await ctrl.pause();
    await ctrl.discard();
    expect(ctrl.tracker.state).toBe('idle');
    expect(files.files.has('active-run.json')).toBe(false);
  });
});
