import { beforeAll, describe, expect, it } from 'vitest';
import { freshSave, SaveManager } from '../src/core/SaveManager';
import type { RaceConfig } from '../src/core/types';
import { CARS } from '../src/data/cars';
import { CHALLENGES, describe as words, medalOf, payFor, type Challenge, type Medal } from '../src/data/challenges';
import { ProgressionSystem, type RaceResult } from '../src/garage/ProgressionSystem';
import { ChallengeTracker, findCorners } from '../src/race/ChallengeTracker';
import { Simulation } from '../src/race/Simulation';
import { normalise } from '../src/ui/screens';
import { FIXED_DT, initPhysics } from '../src/vehicle/PhysicsWorld';

const idle = { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false };
const get = (id: string) => CHALLENGES.find((c) => c.id === id)!;
const begin = (c: Challenge, patch: Partial<RaceConfig> = {}) => {
  const config = { ...c.config, ...patch };
  const sim = new Simulation(config, 'kaze', CARS.kaze.spec, Array.from({ length: config.opponents }, () => ({ car: 'kaze' as const, spec: CARS.kaze.spec, name: 'x', personality: 'balanced' as const })), { damage: 'off', driftAssist: true });
  const tracker = new ChallengeTracker(sim, c), said: string[] = [];
  sim.onStep = () => { tracker.step(); said.push(...tracker.events.map((e) => e.text)); tracker.events.length = 0; };
  while (sim.race.phase !== 'racing') sim.step(idle);
  const run = (t: number, each?: () => void) => { for (let i = 0; i < t / FIXED_DT; i++) { each?.(); sim.step(idle); } };
  const place = (i: number, s: number, lat: number, speed: number) => {
    const p = { x: 0, y: 0, z: 0 }, r = sim.race.racers[i];
    sim.path.pointAt(s, lat, p);
    r.vehicle.physics.teleport(p.x, p.y + 0.03, p.z, sim.path.headingAt(s), speed);
    sim.path.project(p.x, p.z, -1, r.vehicle.road);
    r.progress = s;
  };
  return { sim, tracker, said, run, place };
};
beforeAll(() => initPhysics());

describe('the list', () => {
  it('has unique, startable challenges with goals in order', () => {
    expect(new Set(CHALLENGES.map((c) => c.id)).size).toBe(CHALLENGES.length);
    for (const c of CHALLENGES) {
      expect(normalise(c.config)).toEqual(c.config);
      expect(c.goals.map((g) => medalOf(c, g, 1))).toEqual([1, 2, 3]);
      expect(medalOf(c, c.goals[0], Infinity)).toBe(0);
      if (c.top) expect(medalOf(c, c.goals[0], c.top + 1)).toBe(0);
      if (c.metric === 'corners') { const { sim } = begin(c); expect(findCorners(sim.path).length * c.config.laps).toBeGreaterThan(c.goals[0]); sim.dispose(); }
    }
    expect([words('contacts', 1), words('near', 2), words('lap', Infinity), words('position', 4)]).toEqual(['1 contact', '2 near misses', 'No lap yet', '4th place']);
  });
});

describe('counting', () => {
  it('contacts: one crash is one contact, and a clean run stays at zero', () => {
    const { sim, tracker, run, place } = begin(get('clean'), { opponents: 0 });
    place(0, 100, 0, 20); run(1);
    expect(tracker.value).toBe(0);
    place(0, 100, 5.5, 0);
    const b = sim.player.physics.body, i = sim.path.indexAt(100);
    b.setLinvel({ x: -sim.path.tz[i] * 12, y: 0, z: sim.path.tx[i] * 12 }, true);
    run(1.2);
    expect(tracker.value).toBe(1);
    sim.dispose();
  });

  it('near misses: close and clean counts, far away or touching does not', () => {
    const pass = (lat: number, bump = false) => {
      const { sim, tracker, run, place } = begin(get('near'), { opponents: 1 });
      let n = 0;
      // Both cars are held on rails, so the gap is exactly the one asked for.
      run(1.6, () => { const t = n++ * FIXED_DT; place(1, 150 + 20 * t, 0, 20); place(0, 142 + 32 * t, lat, 32); if (bump && t > 0.8 && t < 0.82) sim.player.knock = 5; });
      const { value } = tracker;
      sim.dispose();
      return value;
    };
    expect(pass(2.5)).toBe(1);
    expect(pass(5)).toBe(0);
    expect(pass(2.5, true)).toBe(0);
  });

  it('corners: a good driver gets them, a crawl and a car off the road do not', () => {
    const drive = (cap: number) => {
      const { sim, tracker, said, run } = begin(get('corners'), { laps: 1 });
      sim.enableAutopilot();
      run(75, () => { sim.race.clock = 99; const p = sim.player.physics, v = p.planarSpeed; if (v > cap) { const l = p.body.linvel(); p.body.setLinvel({ x: (l.x * cap) / v, y: l.y, z: (l.z * cap) / v }, true); } });
      sim.dispose();
      return { value: tracker.value, said };
    };
    expect(drive(99).value).toBeGreaterThanOrEqual(6);
    const slow = drive(9);
    expect(slow.value).toBe(0);
    expect(slow.said.some((s) => s.startsWith('Too slow'))).toBe(true);
  });

  it('places: only those gained on the last lap', () => {
    const { sim, tracker, run } = begin(get('lastlap'), { opponents: 3 }), me = sim.race.player, L = sim.path.length;
    run(0.1);
    expect(tracker.value).toBe(0);
    me.lap = 2;
    const others = sim.race.racers.slice(1);
    others.forEach((r, i) => { r.progress = L + 100 + i * 10; });
    me.progress = L + 5;
    (sim.race as unknown as { rank(): void }).rank();
    tracker.step();
    me.progress = L + 115;
    (sim.race as unknown as { rank(): void }).rank();
    tracker.step();
    expect(tracker.value).toBe(2);
    sim.dispose();
  });

  it('one bottle: starts full and stays empty once spent', () => {
    const { sim, run, place } = begin(get('bottle')), { nitro } = sim.player;
    expect(nitro.level).toBe(1);
    nitro.amount = 0;
    place(1, 220, 0, 35); place(0, 208, 0, 35); run(1);
    nitro.add(50);
    expect(nitro.amount).toBe(0);
    sim.dispose();
  });

  it('slipstream, chain, wall and lap follow what the race itself measures, and stop with it', () => {
    const d = begin(get('draft'), { opponents: 1 });
    d.run(1, () => { d.place(1, 160, 0, 35); d.place(0, 149, 0, 35); });
    expect(d.tracker.value).toBeCloseTo(1, 1);
    d.sim.dispose();
    const w = begin(get('wall')), { drift } = w.sim.player;
    drift.active = drift.nearWall = true;
    for (let i = 0; i < 120; i++) w.tracker.step();
    expect(w.tracker.value).toBeCloseTo(1, 1);
    w.sim.dispose();
    const c = begin(get('chain'));
    c.sim.player.drift.chain = 9000;
    c.sim.race.clock = 0.001;
    c.run(0.2);
    expect(c.tracker.value).toBe(9000);
    c.sim.player.drift.best = 1e6;
    c.run(0.2);
    expect(c.tracker.value).toBe(9000);
    expect(c.said).toContain('Bronze reached');
    c.sim.dispose();
    const l = begin(get('record'));
    expect(l.tracker.value).toBe(Infinity);
    l.sim.race.player.bestLap = 85;
    l.run(0.05);
    expect(l.tracker.value).toBe(85);
    l.sim.dispose();
  });
});

describe('rewards', () => {
  const store = () => { let text: string | null = null; const make = () => new SaveManager({ getItem: () => text, setItem: (_, v) => { text = v; }, removeItem: () => undefined }); return make; };
  const result = (c: Challenge, value: number, patch: Partial<RaceResult> = {}): RaceResult => ({ config: { ...c.config, challenge: c.id }, won: false, failed: null, position: 2, racers: 5, time: 180, bestLap: 85, driftScore: 0, challengeValue: value, ...patch });

  it('pay each medal once and add up to the full sum', () => {
    for (const c of CHALLENGES) {
      const steps: [Medal, Medal][] = [[0, 3], [3, 2], [2, 1]];
      expect(Math.abs(steps.reduce((n, [a, b]) => n + payFor(c, a, b).credits, 0) - c.credits)).toBeLessThanOrEqual(20);
      expect(payFor(c, 0, 1).credits).toBe(c.credits);
      expect([payFor(c, 1, 1), payFor(c, 1, 3), payFor(c, 0, 0), payFor(c, 2, 3)].map((p) => p.credits)).toEqual([0, 0, 0, 0]);
    }
  });

  it('save the best medal and count, and never lose them', () => {
    const make = store(), m = make(), p = new ProgressionSystem(m), c = get('near');
    const plain = p.settle({ ...result(c, 0), config: c.config }).credits;
    expect(p.settle(result(c, 1)).challenge).toMatchObject({ medal: 0, best: 1, bonus: 0 });
    expect(p.settle(result(c, 4)).credits).toBe(plain + payFor(c, 0, 2).credits);
    expect(p.settle(result(c, 3)).challenge).toMatchObject({ medal: 3, best: 4, bonus: 0, improved: false });
    expect(make().data.challenges.near).toEqual({ medal: 2, best: 4 });
    expect(p.settle(result(c, 7)).challenge).toMatchObject({ medal: 1, bonus: payFor(c, 2, 1).credits });
  });

  it('give nothing for losing, or for a clean race at the back', () => {
    const m = store()(), p = new ProgressionSystem(m);
    p.settle(result(get('clean'), 0, { position: 5 }));
    p.settle(result(get('clean'), 0, { failed: 'wrecked' }));
    p.settle(result(get('record'), Infinity, { failed: 'timeout' }));
    expect(m.data.challenges).toEqual({});
  });

  it('survive old and damaged saves', () => {
    const load = (patch: object) => new SaveManager({ getItem: () => JSON.stringify(patch), setItem: () => undefined, removeItem: () => undefined }).data.challenges;
    const { challenges: _, ...old } = freshSave();
    expect(load(old)).toEqual({});
    expect(load({ challenges: { near: { medal: 2, best: 4, x: 1 }, foo: { medal: 1, best: 1 }, wall: { medal: 9, best: 1 }, draft: null, chain: { medal: 1, best: 'a' } } })).toEqual({ near: { medal: 2, best: 4 } });
  });
});
