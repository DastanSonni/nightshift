import { PerspectiveCamera, Vector3 } from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { TrackId } from '../src/core/types';
import { CARS } from '../src/data/cars';
import { Simulation } from '../src/race/Simulation';
import { ReplayCamera, REPLAY_VIEWS } from '../src/replay/ReplayCamera';
import { ReplayPlayer } from '../src/replay/ReplayPlayer';
import { REPLAY_RATE, ReplayRecorder } from '../src/replay/ReplayRecorder';
import type { VehicleModel } from '../src/vehicle/VehicleModel';
import { FIXED_DT, initPhysics } from '../src/vehicle/PhysicsWorld';

const idle = { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false };
const film = (track: TrackId, seconds: number, opponents = 2, blocks?: number, each?: (sim: Simulation, step: number) => void) => {
  const rivals = (['drifter', 'aggressive', 'balanced', 'defensive', 'balanced'] as const).slice(0, opponents).map((personality) => ({ car: 'kaze' as const, spec: CARS.kaze.spec, name: personality, personality }));
  const sim = new Simulation({ mode: 'circuit', track, weather: 'clear', laps: 3, opponents, difficulty: 'pro' }, 'kaze', CARS.kaze.spec, rivals, { damage: 'full', driftAssist: true });
  const tape = new ReplayRecorder(sim.vehicles, blocks);
  sim.onStep = () => tape.step();
  sim.enableAutopilot();
  for (let i = 0; i < seconds / FIXED_DT; i++) { sim.step(idle); each?.(sim, i); }
  return { sim, tape };
};
beforeAll(() => initPhysics());

describe('recording', () => {
  it('replays every car where it really was, between samples too', () => {
    const truth: { t: number; at: Vector3[]; gear: number }[] = [];
    const { sim, tape } = film('tokyo', 25, 2, undefined, (s, i) => { if (i % 37 === 0) truth.push({ t: i * FIXED_DT, at: s.vehicles.map((v) => v.physics.position.clone()), gear: s.player.physics.gear }); });
    const player = new ReplayPlayer(tape, sim.vehicles, sim.path);
    let worst = 0;
    for (const { t, at } of truth) {
      if (t > player.duration) continue;
      player.seek(t);
      player.advance(0.016, []);
      sim.vehicles.forEach((v, i) => { worst = Math.max(worst, v.physics.position.distanceTo(at[i])); });
    }
    expect(worst).toBeLessThan(0.03);
    sim.dispose();
  });

  it('stays small and stops growing', () => {
    const { sim, tape } = film('tokyo', 1, 5);
    for (let i = 0; i < 300 / FIXED_DT; i++) tape.step();
    expect(tape.bytes).toBeLessThan(2.1e6);
    sim.dispose();
    const short = film('tokyo', 45, 0, 3);
    expect(short.tape.blocks.length).toBe(3);
    expect(short.tape.duration).toBeGreaterThan(20);
    expect(short.tape.duration).toBeLessThanOrEqual(30);
    // The end is what is kept.
    const end = short.sim.player.physics.position.clone(), player = new ReplayPlayer(short.tape, short.sim.vehicles, short.sim.path);
    player.seek(1e9);
    player.advance(0.016, []);
    expect(short.sim.player.physics.position.distanceTo(end)).toBeLessThan(2);
    short.sim.dispose();
  });

  it('cuts instead of gliding when a car is put back on the road', () => {
    const { sim, tape } = film('tokyo', 14, 0, undefined, (s, i) => {
      if (i === 1200) { const p = { x: 0, y: 0, z: 0 }; s.path.pointAt(s.race.player.progress - 60, 0, p); s.race.player.progress -= 60; s.reset(s.race.player); }
    });
    const player = new ReplayPlayer(tape, sim.vehicles, sim.path), last = new Vector3();
    let jumps = 0;
    player.seek(9);
    player.advance(0.004, []);
    last.copy(sim.player.physics.position);
    for (let i = 0; i < 700; i++) {
      player.advance(0.004, []);
      if (sim.player.physics.position.distanceTo(last) > 1) jumps++;
      expect(sim.player.physics.planarSpeed).toBeLessThan(100);
      last.copy(sim.player.physics.position);
    }
    expect(jumps).toBe(1);
    sim.dispose();
  });
});

describe('playback', () => {
  it('runs in slow motion, pauses, stops at the end and starts over', () => {
    const { sim, tape } = film('tokyo', 6, 0), player = new ReplayPlayer(tape, sim.vehicles, sim.path);
    player.advance(0.1, []);
    expect(player.time).toBe(0);
    player.speed = 0.25;
    expect(player.advance(1, [])).toBeCloseTo(0.25);
    player.toggle();
    expect(player.advance(1, [])).toBe(0);
    player.toggle();
    player.speed = 1;
    player.advance(60, []);
    expect([player.finished, player.playing]).toEqual([true, false]);
    player.toggle();
    expect([player.time, player.playing]).toEqual([0, true]);
    sim.dispose();
  });

  it('repeats sparks once and bends the metal only as far as it was bent', () => {
    const { sim, tape } = film('tokyo', 2, 0);
    tape.dents.length = 0;
    const hit = { point: new Vector3(0, 0, -2), strength: 9 };
    tape.dent(0, [hit], 0.2, 0);
    tape.touch([{ point: new Vector3(), strength: 3, vehicle: sim.player }, { point: new Vector3(), strength: 8, vehicle: sim.player }]);
    for (let i = 0; i < 2 / FIXED_DT; i++) sim.step(idle);
    tape.stop();
    tape.dent(0, [hit], 0.3, 0);
    const player = new ReplayPlayer(tape, sim.vehicles, sim.path), sparks: never[] = [];
    const model = { dent: vi.fn(), repair: vi.fn(), setLooseness: vi.fn() }, models = [model as unknown as VehicleModel];
    const run = (t: number) => { for (let i = 0; i < t * 60; i++) { player.advance(1 / 60, sparks); player.dress(models); } };
    run(1);
    expect(model.dent).toHaveBeenCalledTimes(0);
    run(2);
    expect(model.dent).toHaveBeenCalledTimes(1);
    expect((sparks as { strength: number }[]).filter((s) => s.strength === 8)).toHaveLength(1);
    player.seek(0);
    run(0.1);
    expect(model.repair).toHaveBeenCalledTimes(1);
    // Leaving puts back everything, including what happened after the recording.
    player.dress(models, true);
    expect(model.dent).toHaveBeenCalledTimes(3);
    sim.dispose();
  });

  it('hands the cars back to the physics unharmed', () => {
    const { sim, tape } = film('touge', 12, 1), was = sim.vehicles.map((v) => v.physics.position.clone());
    tape.stop();
    const player = new ReplayPlayer(tape, sim.vehicles, sim.path);
    player.seek(3);
    player.advance(0.016, []);
    expect(sim.player.physics.position.distanceTo(was[0])).toBeGreaterThan(10);
    player.release();
    sim.vehicles.forEach((v, i) => expect(v.physics.position.distanceTo(was[i])).toBeLessThan(1e-4));
    for (let i = 0; i < 240; i++) sim.step(idle);
    expect(sim.player.physics.planarSpeed).toBeGreaterThan(5);
    sim.dispose();
  });
});

describe.each(['tokyo', 'touge', 'industrial', 'spa', 'shuto', 'momiji'] as TrackId[])('replay cameras on %s', (track) => {
  it('keep the car in the picture and themselves out of the walls', () => {
    const { sim, tape } = film(track, 100, 1), { path } = sim, player = new ReplayPlayer(tape, sim.vehicles, path);
    const cam = new PerspectiveCamera(50, 16 / 9, 0.08, 1500), view = new ReplayCamera(cam, path), ndc = new Vector3(), r = { index: 0, s: 0, lat: 0, y: 0 };
    const shots = new Set<string>();
    for (const mode of REPLAY_VIEWS) {
      view.view = mode;
      player.seek(0);
      player.playing = true;
      let lost = 0, buried = 0, n = 0;
      while (!player.finished) {
        const jumped = player.jumped, dt = player.advance(1 / REPLAY_RATE, []);
        view.update(dt, sim.player, jumped);
        cam.updateMatrixWorld();
        ndc.copy(sim.player.physics.position).setY(sim.player.physics.position.y + 0.5).project(cam);
        path.project(cam.position.x, cam.position.z, -1, r);
        n++;
        if (Math.abs(ndc.x) > 0.95 || Math.abs(ndc.y) > 0.95 || ndc.z > 1) lost++;
        const height = cam.position.y - r.y, tunnel = path.inRange(r.s, path.def.tunnels);
        if (height < 0.3 || (Math.abs(r.lat) > path.wall && height < 12) || (tunnel && height > 5.4)) buried++;
        if (mode === 'cinematic') shots.add(view.shot.replace(/\d+/, ''));
      }
      expect([mode, lost / n < 0.005, buried / n < 0.005], `${mode}: lost ${lost}, buried ${buried} of ${n}`).toEqual([mode, true, true]);
    }
    expect(shots.size).toBeGreaterThanOrEqual(4);
    sim.dispose();
  });
});
