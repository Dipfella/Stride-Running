import { describe, expect, it } from 'vitest';
import { RunTracker } from '../src/core/tracker';

/** Reloj controlable. */
function clock(start = 1_000_000) {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

// ~11,1 m por cada 0,0001° de latitud
const fix = (latSteps: number, time: number, accuracy = 5) => ({ lat: 4.6 + latSteps * 0.0001, lon: -74.08, accuracy, time });

describe('RunTracker', () => {
  it('acumula distancia y tiempo', () => {
    const c = clock();
    const t = new RunTracker(c.now);
    t.start();
    expect(t.addFix(fix(0, c.now())).accepted).toBe(true);
    for (let i = 1; i <= 10; i++) {
      c.advance(4000);
      expect(t.addFix(fix(i, c.now())).accepted).toBe(true);
    }
    expect(t.distanceMeters).toBeGreaterThan(105);
    expect(t.distanceMeters).toBeLessThan(118);
    expect(t.elapsedMs()).toBe(40000);
    expect(t.paceSecPerKm()).toBeCloseTo(40 / (t.distanceMeters / 1000), 5);
  });

  it('descarta lecturas imprecisas, ruido y saltos imposibles', () => {
    const c = clock();
    const t = new RunTracker(c.now);
    t.start();
    t.addFix(fix(0, c.now()));
    c.advance(1000);
    expect(t.addFix(fix(5, c.now(), 80))).toEqual({ accepted: false, reason: 'inaccurate' });
    expect(t.addFix({ ...fix(0, c.now()), lat: 4.60001 })).toEqual({ accepted: false, reason: 'jitter' });
    c.advance(1000);
    expect(t.addFix(fix(100, c.now()))).toEqual({ accepted: false, reason: 'jump' }); // 1,1 km en 2 s
    expect(t.distanceMeters).toBe(0);
    c.advance(1000);
    expect(t.addFix(fix(100, c.now()))).toEqual({ accepted: false, reason: 'jitter' }); // re-anclado
  });

  it('no suma lo recorrido durante la pausa y no cuenta el tiempo de pausa', () => {
    const c = clock();
    const t = new RunTracker(c.now);
    t.start();
    t.addFix(fix(0, c.now()));
    c.advance(5000);
    t.addFix(fix(2, c.now()));
    const before = t.distanceMeters;
    t.pause();
    c.advance(60_000);
    expect(t.addFix(fix(50, c.now())).accepted).toBe(false);
    t.resume();
    c.advance(1000);
    t.addFix(fix(50, c.now())); // primer punto del nuevo tramo
    c.advance(4000);
    t.addFix(fix(52, c.now()));
    expect(t.distanceMeters).toBeCloseTo(before * 2, 0);
    expect(t.elapsedMs()).toBe(10_000);
    expect(new Set(t.points.map((p) => p.seg))).toEqual(new Set([0, 1]));
  });

  it('no invalida lecturas si el reloj del GPS difiere del teléfono', () => {
    const c = clock();
    const t = new RunTracker(c.now);
    t.start();
    expect(t.addFix(fix(0, c.now() - 30_000)).accepted).toBe(true);
    c.advance(4000);
    expect(t.addFix(fix(2, c.now() - 30_000)).accepted).toBe(true);
  });

  it('finaliza: guarda si supera 50 m, descarta si es menor', () => {
    const c = clock();
    const short = new RunTracker(c.now);
    short.start();
    short.addFix(fix(0, c.now()));
    c.advance(5000);
    short.addFix(fix(2, c.now()));
    expect(short.finish()).toBeNull();
    expect(short.state).toBe('idle');

    const t = new RunTracker(c.now);
    t.start();
    t.addFix(fix(0, c.now()));
    for (let i = 1; i <= 6; i++) {
      c.advance(4000);
      t.addFix(fix(i, c.now()));
    }
    const res = t.finish();
    expect(res).not.toBeNull();
    expect(res!.elapsedSec).toBe(24);
    expect(res!.distanceKm).toBeGreaterThan(0.05);
    expect(t.state).toBe('finished');
  });

  it('snapshot/restore recupera la carrera en pausa sin contar el tiempo caído', () => {
    const c = clock();
    const t = new RunTracker(c.now);
    t.start();
    t.addFix(fix(0, c.now()));
    c.advance(30_000);
    t.addFix(fix(5, c.now()));
    const snap = JSON.parse(JSON.stringify(t.snapshot()));
    c.advance(10 * 60_000); // la app estuvo cerrada 10 minutos
    const r = RunTracker.restore(snap, c.now)!;
    expect(r.state).toBe('paused');
    expect(r.elapsedMs()).toBe(30_000);
    expect(r.distanceMeters).toBeCloseTo(t.distanceMeters, 6);
    expect(r.points).toHaveLength(2);
    r.resume();
    c.advance(5000);
    expect(r.elapsedMs()).toBe(35_000);
    // El primer punto tras reanudar no suma el desplazamiento desde el último punto guardado.
    r.addFix(fix(40, c.now()));
    expect(r.distanceMeters).toBeCloseTo(t.distanceMeters, 6);
  });

  it('restore rechaza datos inválidos', () => {
    expect(RunTracker.restore(null)).toBeNull();
    expect(RunTracker.restore({ version: 2 })).toBeNull();
    expect(RunTracker.restore('x')).toBeNull();
  });
});
