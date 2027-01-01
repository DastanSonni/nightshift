import { beforeAll, describe, expect, it } from 'vitest';
import type { RaceConfig } from '../src/core/types';
import { CARS } from '../src/data/cars';
import { TRACKS } from '../src/data/tracks';
import { Simulation } from '../src/race/Simulation';
import { TrackPath } from '../src/track/TrackPath';
import { normalise } from '../src/ui/screens';
import { FIXED_DT, initPhysics } from '../src/vehicle/PhysicsWorld';

const idle = { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false };
const config = (patch: Partial<RaceConfig>): RaceConfig => ({ mode: 'circuit', track: 'strip', weather: 'clear', laps: 1, opponents: 1, difficulty: 'pro', ...patch });
const settings = { damage: 'full', driftAssist: true } as const;
beforeAll(() => initPhysics());

describe('banked corners', () => {
  const path = new TrackPath(TRACKS.daytona), edge = path.wall + 0.7;
  const steepest = path.bank.reduce((best, v, i) => (Math.abs(v) > Math.abs(path.bank[best]) ? i : best), 0);

  it('lean into the corner, level out on the straight and never dig below the ground', () => {
    expect(Math.atan(Math.abs(path.bank[steepest])) * 57.3).toBeGreaterThan(20);
    expect(Math.sign(path.bank[steepest])).toBe(-Math.sign(path.curvature[steepest]));
    expect(Math.min(...path.bank.map(Math.abs))).toBeLessThan(0.02);
    for (let i = 0; i < path.count; i++) {
      for (const lat of [-edge, edge]) expect(path.heightAt(i, lat)).toBeGreaterThan(-0.06);
      expect(Math.abs(path.bank[i] - path.bank[(i + 1) % path.count])).toBeLessThan(0.035);
    }
  });

  it('give the same height to a point and to its projection', () => {
    const p = { x: 0, y: 0, z: 0 }, out = { index: 0, s: 0, lat: 0, y: 0 };
    for (const lat of [-7, 0, 7]) { path.pointAt(steepest * path.step, lat, p); path.project(p.x, p.z, -1, out); expect(Math.abs(out.y - p.y)).toBeLessThan(0.1); }
  });

  it('hold a car that stops on them', () => {
    const sim = new Simulation(config({ track: 'daytona', mode: 'freeroam', opponents: 0 }), 'kaze', CARS.kaze.spec, [], settings), { physics, road } = sim.player, p = { x: 0, y: 0, z: 0 };
    for (let t = 0; t < 5; t += FIXED_DT) sim.step(idle);
    const s = steepest * sim.path.step;
    sim.path.pointAt(s, 0, p); physics.teleport(p.x, p.y + 0.2, p.z, sim.path.headingAt(s)); sim.path.project(p.x, p.z, -1, road);
    for (let t = 0; t < 4; t += FIXED_DT) sim.step({ ...idle, handbrake: true });
    expect(Math.abs(road.lat)).toBeLessThan(2.5);
    expect(Math.abs(physics.position.y - road.y)).toBeLessThan(0.5);
    sim.dispose();
  });
});

describe('drag race', () => {
  it('starts side by side, keeps each car in its lane and ends after 402 m', () => {
    const sim = new Simulation(config({}), 'brute', CARS.brute.spec, [{ car: 'brute', spec: CARS.brute.spec, name: 'Rival', personality: 'balanced' }], settings);
    sim.enableAutopilot();
    const [me, rival] = sim.race.racers;
    expect(Math.abs(me.progress - rival.progress)).toBeLessThan(0.1);
    expect(me.vehicle.road.lat * rival.vehicle.road.lat).toBeLessThan(0);
    let t = 0;
    while (t < 40 && sim.race.racers.some((r) => !r.finishTime)) {
      sim.step(idle); t += FIXED_DT;
      for (const r of sim.race.racers) { expect(Math.abs(r.vehicle.road.lat)).toBeGreaterThan(1.6); expect(Math.abs(r.vehicle.road.lat)).toBeLessThan(6.4); }
    }
    console.log('quarter mile', me.finishTime.toFixed(2), rival.finishTime.toFixed(2), 'speed', (me.vehicle.physics.planarSpeed * 3.6).toFixed(0));
    expect(me.finishTime).toBeGreaterThan(8); expect(me.finishTime).toBeLessThan(18);
    expect(me.lap).toBe(2);
    expect(sim.race.end).toBe('finish');
    // There is room to stop.
    for (let k = 0; k < 12; k += FIXED_DT) sim.step(idle);
    expect(me.vehicle.damage.total).toBeLessThan(0.05);
    sim.dispose();
  }, 30000);

  it('is the only race the strip offers', () => {
    expect(normalise(config({ opponents: 5, laps: 3 }))).toMatchObject({ track: 'strip', opponents: 1, laps: 1 });
    expect(normalise(config({ mode: 'drift' })).track).not.toBe('strip');
    expect(normalise(config({ mode: 'freeroam' })).track).toBe('strip');
  });
});
