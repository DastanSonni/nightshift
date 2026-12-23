import { Quaternion, Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import type { RaceConfig } from '../src/core/types';
import { CARS } from '../src/data/cars';
import { GhostLap } from '../src/ghost/GhostLap';
import { GhostRun } from '../src/ghost/GhostRun';
import { GhostStore } from '../src/ghost/GhostStore';
import { Simulation } from '../src/race/Simulation';
import { FIXED_DT, initPhysics } from '../src/vehicle/PhysicsWorld';

const idle = { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false };
const memory = () => {
  const data = new Map<string, string>();
  return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); }, removeItem: (k: string) => { data.delete(k); } };
};
const race = (store: GhostStore, patch: Partial<RaceConfig> = {}, each?: (sim: Simulation, run: GhostRun) => void) => {
  const sim = new Simulation({ mode: 'timeattack', track: 'tokyo', weather: 'clear', laps: 3, opponents: 0, difficulty: 'pro', ...patch }, 'kaze', CARS.kaze.spec, [], { damage: 'off', driftAssist: true });
  const run = new GhostRun(sim, store);
  sim.onStep = () => run.step();
  sim.enableAutopilot();
  for (let i = 0; i < 400 / FIXED_DT && sim.race.phase !== 'ended'; i++) { sim.race.clock = 999; sim.step(idle); each?.(sim, run); }
  for (let i = 0; i < 120; i++) sim.step(idle);
  return { sim, run };
};
beforeAll(() => initPhysics());

describe('ghost laps', () => {
  it('keep the best standing and the best flying lap, true to the drive', () => {
    const disk = memory(), store = new GhostStore(disk), truth: { lap: number; t: number; at: Vector3; v: number }[] = [], times: number[] = [];
    let n = 0;
    const { sim, run } = race(store, {}, (s, r) => {
      const me = s.race.player;
      for (const e of s.race.events) if (e.type === 'lap') times.push(e.time);
      s.race.events.length = 0;
      if (n++ % 53 === 0 && s.race.phase === 'racing') truth.push({ lap: me.lap, t: r.elapsed, at: s.player.physics.position.clone(), v: s.player.physics.velocity.length() });
    });
    expect(times).toHaveLength(3);
    const flying = Math.min(times[1], times[2]), fastest = times.indexOf(flying) + 1;
    // Read back from storage, not from memory.
    const fresh = new GhostStore(disk);
    expect(fresh.get('tokyo', 'clear', 'standing')!.time).toBeCloseTo(times[0], 6);
    expect(fresh.get('tokyo', 'clear', 'flying')!.time).toBeCloseTo(flying, 6);
    expect(fresh.best('tokyo', 'clear')!.time).toBeCloseTo(flying, 6);
    expect(fresh.best('tokyo', 'rain')).toBeNull();
    expect(run.saved).toBeCloseTo(flying, 6);
    for (const [lap, kind] of [[1, 'standing'], [fastest, 'flying']] as const) {
      const ghost = fresh.get('tokyo', 'clear', kind)!, p = new Vector3(), q = new Quaternion();
      let off = 0, speed = 0;
      for (const s of truth) if (s.lap === lap && s.t > 0) { const v = ghost.pose(s.t, p, q); off = Math.max(off, p.distanceTo(s.at)); speed = Math.max(speed, Math.abs(v - s.v)); }
      expect(off).toBeLessThan(0.12);
      expect(speed).toBeLessThan(2.5);
    }
    // All eighteen slots together must fit easily into the browser's five megabytes.
    expect(Math.max(...[...disk.data.values()].map((s) => s.length)) * 18).toBeLessThan(1e6);
    sim.dispose();
  });

  it('show zero against an identical lap, and the gap when slower', () => {
    const store = new GhostStore(memory());
    race(store, { laps: 1 }).sim.dispose();
    const same: number[] = [];
    race(store, { laps: 1 }, (_, r) => { if (r.delta !== null) same.push(Math.abs(r.delta)); }).sim.dispose();
    expect(same.length).toBeGreaterThan(5000);
    expect(Math.max(...same)).toBeLessThan(0.12);
    // Hold the car on the grid for two seconds: it must read two seconds behind from then on.
    const late: number[] = [];
    const { sim, run } = race(store, { laps: 1 }, (s, r) => {
      if (s.race.time < 2) s.player.physics.frozen = s.race.time < 1.99;
      if (r.delta !== null && s.race.time > 20) late.push(r.delta);
    });
    expect(Math.min(...late)).toBeGreaterThan(1.2);
    expect(Math.max(...late)).toBeLessThan(2.8);
    // The slower lap must not replace the ghost.
    expect(run.saved).toBeNull();
    sim.dispose();
  });

  it('can be hidden without losing the recording', () => {
    const store = new GhostStore(memory());
    race(store, { laps: 1 }).sim.dispose();
    let seen = 0, visible = 0;
    const { sim } = race(store, { laps: 1, weather: 'rain' }, (_, r) => { r.shown = false; if (r.delta !== null || r.pose(1)) seen++; });
    expect(seen).toBe(0);
    expect(store.get('tokyo', 'rain', 'standing')).not.toBeNull();
    sim.dispose();
    race(store, { laps: 1 }, (_, r) => { if (r.pose(1)) visible++; }).sim.dispose();
    expect(visible).toBeGreaterThan(5000);
  });
});

describe('ghost storage', () => {
  const rows = Float32Array.from({ length: 31 * 8 }, (_, i) => [Math.floor(i / 8) * 2, 0, 0, Math.floor(i / 8) * 2, 0, 0, 0, 1][i % 8]);
  const lap = (time: number) => new GhostLap('kaze', time, rows);

  it('ignores damaged, foreign and truncated data', () => {
    const good = lap(2).encode();
    expect(GhostLap.decode(good)).not.toBeNull();
    for (const bad of [null, 5, {}, { ...good, car: 'foo' }, { ...good, v: 2 }, { ...good, time: -1 }, { ...good, time: 90 }, { ...good, data: '***' }, { ...good, data: good.data.slice(0, 40) }, { ...good, from: [1, 2] }]) expect(GhostLap.decode(bad)).toBeNull();
    const disk = memory();
    disk.data.set('nightshift.ghost.tokyo.clear.flying', '{broken');
    expect(new GhostStore(disk).get('tokyo', 'clear', 'flying')).toBeNull();
  });

  it('keeps working when storage is full, and forgets everything on request', () => {
    const full = { ...memory(), setItem: () => { throw new Error('quota'); } }, store = new GhostStore(full);
    expect(store.offer('tokyo', 'clear', 'flying', lap(2))).toBe(true);
    expect(store.offer('tokyo', 'clear', 'flying', lap(2.01))).toBe(false);
    expect(store.get('tokyo', 'clear', 'flying')!.time).toBe(2);
    const disk = memory(), kept = new GhostStore(disk);
    disk.data.set('nightshift.save', 'x');
    kept.offer('touge', 'fog', 'standing', lap(2));
    kept.clear();
    expect([...disk.data.keys()]).toEqual(['nightshift.save']);
    expect(kept.get('touge', 'fog', 'standing')).toBeNull();
  });
});
