import { beforeAll, describe, expect, it } from 'vitest';
import { CARS } from '../src/data/cars';
import type { RaceConfig, TrackId } from '../src/core/types';
import { Simulation, type RivalSetup } from '../src/race/Simulation';
import { FIXED_DT, initPhysics } from '../src/vehicle/PhysicsWorld';

const idle = { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false };
const rivals: RivalSetup[] = [
  { car: 'kaze', spec: CARS.kaze.spec, name: 'Aggro', personality: 'aggressive' },
  { car: 'hachi', spec: CARS.hachi.spec, name: 'Drift', personality: 'drifter' },
  { car: 'brute', spec: CARS.brute.spec, name: 'Def', personality: 'defensive' },
  { car: 'vanta', spec: CARS.vanta.spec, name: 'Bal', personality: 'balanced' },
];
const base: RaceConfig = { mode: 'circuit', track: 'tokyo', weather: 'clear', laps: 1, opponents: 4, difficulty: 'pro' };

/** One file per track so vitest runs them in parallel workers. */
export const aiSuite = (track: TrackId) => describe(`AI on ${track}`, () => {
  beforeAll(() => initPhysics());
  it.each(['clear', 'rain'] as const)('everyone finishes a lap (%s)', (weather) => {
    const sim = new Simulation({ ...base, track, weather }, 'kaze', CARS.kaze.spec, rivals, { damage: 'full', driftAssist: true });
    sim.enableAutopilot();
    let resets = 0;
    const orig = sim.reset.bind(sim);
    const why: string[] = [];
    sim.reset = (r) => { if (sim.race.phase !== 'countdown') { resets++; why.push(`${r.name}@${r.progress.toFixed(0)} off${r.offCourse.toFixed(1)} st${r.stuck.toFixed(1)}`); } orig(r); };
    let t = 0;
    while (t < 200 && sim.race.racers.some((r) => !r.finishTime)) { sim.step(idle); t += FIXED_DT; }
    console.log(track, weather, sim.race.racers.map((r) => `${r.name} ${r.finishTime.toFixed(1)}`).join(' | '), 'resets', resets, why.join('; '), 'player dmg', sim.player.damage.total.toFixed(2));
    expect(sim.race.racers.every((r) => r.finishTime > 0)).toBe(true);
    sim.dispose();
  }, 60000);
});
