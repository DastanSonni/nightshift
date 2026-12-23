import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ModeId, RaceConfig } from '../src/core/types';
import { SaveManager } from '../src/core/SaveManager';
import { CARS } from '../src/data/cars';
import { CAREER } from '../src/data/career';
import { defaultSetup } from '../src/data/parts';
import { ProgressionSystem, type RaceResult } from '../src/garage/ProgressionSystem';
import { rating, tunedSpec } from '../src/garage/TuningSystem';
import { DamageSystem } from '../src/race/DamageSystem';
import { DriftSystem } from '../src/race/DriftSystem';
import { NitroSystem } from '../src/race/NitroSystem';
import { CHECKPOINTS, TOUGE_GAP } from '../src/race/RaceManager';
import { Simulation, type RivalSetup } from '../src/race/Simulation';
import type { VehiclePhysics } from '../src/vehicle/VehiclePhysics';
import { FIXED_DT, initPhysics } from '../src/vehicle/PhysicsWorld';

const idle = { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false };
const config = (patch: Partial<RaceConfig> = {}): RaceConfig => ({ mode: 'circuit', track: 'tokyo', weather: 'clear', laps: 1, opponents: 0, difficulty: 'pro', ...patch });
const rival: RivalSetup = { car: 'kaze', spec: CARS.kaze.spec, name: 'Ren', personality: 'balanced' };
const storage = (seed?: string) => {
  const m = new Map<string, string>(seed ? [['nightshift.save', seed]] : []);
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};
const run = (sim: Simulation, seconds: number, until?: () => boolean) => { for (let t = 0; t < seconds && !until?.(); t += FIXED_DT) sim.step(idle); };
const place = (sim: Simulation, s: number) => {
  const p = { x: 0, y: 0, z: 0 };
  sim.path.pointAt(s, 0, p);
  sim.player.physics.teleport(p.x, p.y + 0.03, p.z, sim.path.headingAt(s));
};
beforeAll(() => initPhysics());

describe('race rules', () => {
  const start = (patch: Partial<RaceConfig> = {}, rivals: RivalSetup[] = []) => {
    const sim = new Simulation(config(patch), 'kaze', CARS.kaze.spec, rivals, { damage: 'full', driftAssist: true });
    run(sim, 6, () => sim.race.phase === 'racing');
    return sim;
  };

  it('counts down 3, 2, 1 and holds the cars until GO', () => {
    const sim = new Simulation(config(), 'kaze', CARS.kaze.spec, [], { damage: 'full', driftAssist: true });
    for (let t = 0; t < 2; t += FIXED_DT) sim.step({ ...idle, throttle: 1 });
    expect(sim.player.physics.planarSpeed).toBeLessThan(0.1);
    run(sim, 3, () => sim.race.phase === 'racing');
    expect(sim.race.events.map((e) => (e.type === 'count' ? e.value : e.type))).toEqual([3, 2, 1, 'go']);
  });

  it('gives nothing for jumping ahead: the car is put back where it left the lap', () => {
    const sim = start();
    run(sim, 0.5);
    const before = sim.race.player.progress;
    place(sim, sim.path.length * 0.9);
    run(sim, 2.5);
    expect(sim.race.player.lap).toBe(1);
    expect(sim.race.player.progress).toBeLessThan(before + 20);
    expect(sim.race.events.some((e) => e.type === 'reset')).toBe(true);
  });

  it('does not count a lap for reversing over the line and crossing it again', () => {
    const sim = start();
    place(sim, sim.path.length - 5);
    run(sim, 0.2);
    place(sim, 5);
    run(sim, 0.2);
    expect(sim.race.player.lap).toBe(1);
    expect(sim.race.player.finishTime).toBe(0);
  });

  it('time attack ends when the clock runs out, and checkpoints extend it', () => {
    const slow = start({ mode: 'timeattack' }), limit = slow.race.clock;
    slow.race.clock = 0.1;
    run(slow, 0.3);
    expect(slow.race.end).toBe('timeout');
    const fast = start({ mode: 'timeattack' }), { race } = fast;
    for (let s = 0; race.player.checkpoint <= 3 && s < fast.path.length / 2; s += 20) { place(fast, s); fast.step(idle); }
    expect(race.clock).toBeGreaterThan(limit);
    expect(CHECKPOINTS % 3).toBe(0);
  });

  it('drift challenge ends at zero and keeps the chain in progress', () => {
    const sim = start({ mode: 'drift' });
    sim.player.drift.chain = 1000;
    sim.player.drift.linkTimer = 1;
    sim.race.clock = 0.05;
    run(sim, 0.2);
    expect(sim.race.end).toBe('finish');
    expect(sim.player.drift.total).toBe(1000);
  });

  it('touge battle is lost when the rival gets away', () => {
    const sim = start({ mode: 'touge', track: 'touge', opponents: 1 }, [rival]);
    sim.race.racers[1].progress = sim.race.player.progress + TOUGE_GAP + 5;
    sim.race.update(FIXED_DT);
    expect(sim.race.end).toBe('dropped');
  });

  it('touge battle won by a gap is marked as such', () => {
    const sim = start({ mode: 'touge', track: 'touge', opponents: 1 }, [rival]);
    sim.race.racers[1].progress = sim.race.player.progress - TOUGE_GAP - 5;
    sim.race.update(FIXED_DT);
    expect(sim.race.end).toBe('finish');
    expect(sim.race.byGap).toBe(true);
  });

  it('a wreck ends the race, except in free roam', () => {
    for (const [mode, end] of [['circuit', 'wrecked'], ['freeroam', null]] as [ModeId, string | null][]) {
      const sim = start({ mode });
      Object.assign(sim.player.damage, { front: 1, rear: 1, left: 1 });
      run(sim, 0.1);
      expect(sim.race.end).toBe(end);
    }
  });
});

describe('drift scoring', () => {
  const car = (slip: number, v = 22) => ({ planarSpeed: v, speed: v * Math.cos(slip), slipAngle: slip, grounded: true }) as unknown as VehiclePhysics;
  const slide = (d: DriftSystem, slip: number, t: number, gap = 5) => { for (let i = 0; i < t * 120; i++) d.update(1 / 120, car(slip), gap); };

  it('scores a slide, links the next one, and banks when straight', () => {
    const d = new DriftSystem();
    slide(d, 0.5, 1.5); expect(d.chain).toBeGreaterThan(200); expect(d.total).toBe(0);
    slide(d, 0, 0.6); slide(d, -0.5, 1);
    expect(d.multiplier).toBe(2);
    slide(d, 0, 2);
    expect(d.total).toBeGreaterThan(500);
  });
  it('does not build a combo from sawing at the wheel', () => {
    const d = new DriftSystem();
    for (let i = 0; i < 12; i++) slide(d, i % 2 ? 0.4 : -0.4, 0.3);
    expect(d.multiplier).toBe(1);
  });
  it('pays more for angle and for walls, and loses the chain in a spin', () => {
    const score = (slip: number, gap?: number) => { const d = new DriftSystem(); slide(d, slip, 2, gap); return d.chain; };
    expect(score(0.7)).toBeGreaterThan(score(0.35));
    expect(score(0.5, 1)).toBeGreaterThan(score(0.5) * 1.3);
    const d = new DriftSystem();
    slide(d, 0.5, 2); slide(d, 1.6, 0.1);
    expect(d.chain).toBe(0); expect(d.total).toBe(0);
  });
});

it('nitro drains, runs dry, and needs the button released', () => {
  const n = new NitroSystem(100);
  let t = 0;
  while (n.update(0.05, true)) t += 0.05;
  expect(t).toBeGreaterThan(1.5);
  n.add(50);
  expect(n.update(0.05, true)).toBe(false);
  n.update(0.05, false);
  expect(n.update(0.05, true)).toBe(true);
});

it('damage lands on the side that was hit and weakens the car', () => {
  const d = new DamageSystem(2.2, 0.9), mods = { power: 1, steering: 1, grip: 1, pull: 0, draft: 0, surfaceGrip: 1, offroad: false };
  d.hit(new Vector3(0, 0.4, -2.2), 18);
  expect(d.front).toBeGreaterThan(0.2); expect(d.rear).toBe(0);
  d.hit(new Vector3(0.9, 0.4, 0), 18);
  d.apply(mods);
  expect(mods.power).toBeLessThan(1); expect(mods.steering).toBeLessThan(1); expect(mods.pull).toBeGreaterThan(0);
  d.mode = 'visual'; d.apply(mods);
  expect(mods).toMatchObject({ power: 1, steering: 1, grip: 1 });
});

describe('progression', () => {
  const result = (patch: Partial<RaceResult> = {}): RaceResult => ({ config: config({ opponents: 4 }), won: true, failed: null, position: 1, racers: 5, time: 90, bestLap: 90, driftScore: 0, ...patch });

  it('pays for a win, keeps records, and survives a reload', () => {
    const s = storage(), store = new SaveManager(s), p = new ProgressionSystem(store);
    const r = p.settle(result());
    expect(r.credits).toBeGreaterThan(1000);
    expect(r.records).toContain('Best lap');
    expect(p.settle(result({ bestLap: 95 })).records).not.toContain('Best lap');
    const again = new SaveManager(s);
    expect(again.data).toEqual(store.data);
    expect(again.data.wins).toBe(2);
  });
  it('keeps a touge record only for a full run of the pass', () => {
    const p = new ProgressionSystem(new SaveManager(storage())), touge = config({ mode: 'touge', track: 'touge', opponents: 1 });
    expect(p.settle(result({ config: touge, racers: 2, time: 30, byGap: true })).records).not.toContain('Battle time');
    expect(p.settle(result({ config: touge, racers: 2, time: 95 })).records).toContain('Battle time');
  });
  it('pays less for a loss', () => {
    const p = new ProgressionSystem(new SaveManager(storage()));
    expect(p.settle(result({ won: false, failed: 'wrecked', position: 5 })).credits).toBeLessThan(p.settle(result()).credits / 5);
  });
  it('sells cars only with enough reputation and money', () => {
    const store = new SaveManager(storage()), p = new ProgressionSystem(store);
    store.data.credits = 1e6;
    expect(p.buyCar('vanta')).toBe(false);
    store.data.rep = 2000;
    expect(p.buyCar('vanta')).toBe(true);
    expect(store.data.credits).toBe(1e6 - CARS.vanta.price);
    expect(p.buyCar('vanta')).toBe(false);
  });
  it('every upgrade can be bought to the last stage and changes the car', () => {
    const store = new SaveManager(storage()), p = new ProgressionSystem(store);
    store.data.credits = 1e6;
    const setup = store.data.setups.kaze;
    for (const part of Object.keys(setup.perf) as (keyof typeof setup.perf)[]) {
      const before = JSON.stringify(tunedSpec(CARS.kaze.spec, setup));
      expect(p.buyStage('kaze', part)).toBe(true);
      expect(JSON.stringify(tunedSpec(CARS.kaze.spec, setup)), part).not.toBe(before);
      p.buyStage('kaze', part); p.buyStage('kaze', part);
      expect(p.buyStage('kaze', part), part).toBe(false);
    }
    expect(rating(tunedSpec(CARS.kaze.spec, setup))).toBeGreaterThan(rating(tunedSpec(CARS.kaze.spec, defaultSetup('kaze'))));
  });
  it('pays a career event once, and the whole ladder earns the last car', () => {
    const store = new SaveManager(storage()), p = new ProgressionSystem(store);
    for (const e of CAREER) p.settle(result({ config: { ...e.config, careerEvent: e.id }, driftScore: 1e6, bestLap: 1 }));
    expect(store.data.career).toHaveLength(CAREER.length);
    expect(store.data.rep).toBeGreaterThanOrEqual(CARS.vanta.repRequired);
    expect(store.data.credits).toBeGreaterThan(CARS.vanta.price);
    p.settle(result({ config: { ...CAREER[0].config, careerEvent: 'c1' } }));
    expect(store.data.career).toHaveLength(CAREER.length);
  });
  it('loads damaged or partial saves', () => {
    expect(new SaveManager(storage('{oops')).data.credits).toBe(6000);
    const d = new SaveManager(storage('{"credits":123,"settings":{"music":"loud"},"cars":["hachi"]}')).data;
    expect(d.credits).toBe(123); expect(d.settings.music).toBe(0.5); expect(d.car).toBe('hachi');
  });
});
