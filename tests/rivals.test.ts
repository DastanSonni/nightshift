import { beforeAll, describe, expect, it } from 'vitest';
import type { CarId, Personality, RaceConfig, TrackId } from '../src/core/types';
import { CARS } from '../src/data/cars';
import { Simulation, type RivalSetup } from '../src/race/Simulation';
import type { Vehicle } from '../src/vehicle/Vehicle';
import { FIXED_DT, initPhysics } from '../src/vehicle/PhysicsWorld';
import { flatCar } from './helpers';

const idle = { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false };
const rival = (car: CarId, personality: Personality): RivalSetup => ({ car, spec: CARS[car].spec, name: personality, personality });
const race = (rivals: RivalSetup[], patch: Partial<RaceConfig> = {}, damage: 'full' | 'off' = 'full') => {
  const sim = new Simulation({ mode: 'circuit', track: 'tokyo', weather: 'clear', laps: 2, opponents: rivals.length, difficulty: 'pro', ...patch }, 'kaze', CARS.kaze.spec, rivals, { damage, driftAssist: true });
  while (sim.race.phase !== 'racing') sim.step(idle);
  return sim;
};
/** Put a car on the road at a distance along the lap, moving. */
const place = (sim: Simulation, i: number, s: number, lat: number, speed: number) => {
  const p = { x: 0, y: 0, z: 0 }, r = sim.race.racers[i], v = r.vehicle;
  sim.path.pointAt(s, lat, p);
  v.physics.teleport(p.x, p.y + 0.03, p.z, sim.path.headingAt(s), speed);
  sim.path.project(p.x, p.z, -1, v.road);
  r.progress = s;
  r.checkpoint = Math.floor(s / (sim.path.length / 12)) + 1;
};
beforeAll(() => initPhysics());

describe('slipstream', () => {
  it('raises top speed', () => {
    const top = (draft: number) => { const { car, run } = flatCar('kaze'); car.mods.draft = draft; run(40, { throttle: 1 }); return car.kmh; };
    expect(top(1)).toBeGreaterThan(top(0) + 6);
  });
  it('works for whoever sits behind another car, player included, and only in line', () => {
    const sim = race([rival('kaze', 'balanced')]);
    place(sim, 1, 60, 0, 40); place(sim, 0, 47, 0, 40); sim.step(idle);
    expect(sim.player.physics.mods.draft).toBeGreaterThan(0.5);
    expect(sim.vehicles[1].physics.mods.draft).toBe(0);
    place(sim, 1, 60, 5, 40); place(sim, 0, 47, 0, 40); sim.step(idle);
    expect(sim.player.physics.mods.draft).toBe(0);
    place(sim, 1, 47, 0, 40); place(sim, 0, 60, 0, 40); sim.step(idle);
    expect(sim.vehicles[1].physics.mods.draft).toBeGreaterThan(0.5);
    sim.dispose();
  });
});

describe('the same rules for rivals', () => {
  it('nitro does not refill on its own', () => {
    const sim = race([rival('kaze', 'balanced')]);
    place(sim, 1, 30, 0, 5);
    const { nitro } = sim.vehicles[1];
    nitro.amount = 0;
    for (let i = 0; i < 240; i++) sim.step(idle);
    expect(nitro.amount).toBe(0);
    sim.dispose();
  });
  it('damage follows the setting and slows a rival down', () => {
    expect(race([rival('kaze', 'balanced')], {}, 'off').vehicles[1].damage.mode).toBe('off');
    const sim = race([rival('kaze', 'balanced')]), car = sim.vehicles[1];
    car.damage.front = 0.8;
    sim.step(idle);
    expect(car.physics.mods.power).toBeLessThan(0.8);
    sim.dispose();
  });
});

describe('racecraft', () => {
  it.each([['tokyo', 'aggressive'], ['touge', 'balanced'], ['industrial', 'drifter'], ['industrial', 'defensive']] as [TrackId, Personality][])('a faster car gets past a slower one without wrecking either (%s, %s)', (track, personality) => {
    const sim = race([rival('hachi', 'balanced'), rival('vanta', personality)], { track });
    place(sim, 0, sim.path.length * 0.5, 0, 0);
    place(sim, 1, 60, 0, 25); place(sim, 2, 30, 0, 25);
    const [, slow, fast] = sim.race.racers;
    let passed = 0;
    for (let t = 0; t < 45 && !passed; t += FIXED_DT) { sim.step(idle); if (fast.progress > slow.progress + 8) passed = t; }
    expect(passed).toBeGreaterThan(0);
    expect(slow.vehicle.damage.total + fast.vehicle.damage.total).toBeLessThan(0.12);
    sim.dispose();
  });

  it('defenders cover the side they are attacked on, others mostly hold their line', () => {
    const cover = (personality: Personality) => {
      const shift = [-4, 4].map((lat) => {
        const sim = race([rival('kaze', personality)]);
        place(sim, 1, 60, 0, 35); place(sim, 0, 48, lat, 36);
        for (let i = 0; i < 150; i++) { sim.step(idle); const v = sim.player.physics, m = sim.vehicles[1]; v.teleport(v.position.x, v.position.y, v.position.z, sim.path.headingAt(sim.player.road.s), m.physics.planarSpeed + 0.5); }
        const { lat: l } = sim.vehicles[1].road;
        sim.dispose();
        return l;
      });
      return shift[1] - shift[0];
    };
    expect(cover('defensive')).toBeGreaterThan(1.5);
    expect(cover('balanced')).toBeLessThan(cover('defensive') * 0.5);
  });

  it('a car on its tail makes a driver nervous, and the feeling fades', () => {
    const sim = race([rival('kaze', 'balanced')]), brain = sim.brainOf(sim.vehicles[1])!;
    const m = sim.vehicles[1];
    place(sim, 1, 60, 0, 30);
    for (let i = 0; i < 360; i++) { place(sim, 0, m.road.s - 9, m.road.lat, m.physics.planarSpeed); sim.step(idle); }
    expect(brain.pressure).toBeGreaterThan(0.6);
    place(sim, 0, sim.path.length * 0.6, 0, 0);
    for (let i = 0; i < 600; i++) sim.step(idle);
    expect(brain.pressure).toBeLessThan(0.1);
    sim.dispose();
  });
});

describe('driving styles', () => {
  const solo = (personality: Personality) => {
    const sim = race([rival('kaze', personality)], { track: 'industrial', laps: 1 }), [me, r] = sim.race.racers, v: Vehicle = r.vehicle;
    let slide = 0, steps = 0;
    while (!r.finishTime && steps < 200 * 120) { sim.step(idle); me.progress = r.progress; steps++; if (v.physics.driftAmount > 0.4) slide++; }
    sim.dispose();
    return { time: r.finishTime, slide: slide / steps };
  };
  it('are told apart by pace and by how sideways they go', () => {
    const s = { aggressive: solo('aggressive'), balanced: solo('balanced'), defensive: solo('defensive'), drifter: solo('drifter') };
    if (process.env.SHOW) console.log(s);
    expect(s.drifter.slide).toBeGreaterThan(0.1);
    expect(s.drifter.slide).toBeGreaterThan(s.balanced.slide * 4);
    expect(s.aggressive.time).toBeLessThan(s.balanced.time);
    expect(s.balanced.time).toBeLessThan(s.defensive.time);
    expect(s.drifter.time).toBeLessThan(s.defensive.time * 1.05);
  });
});
