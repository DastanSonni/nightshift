import { beforeAll, expect, it } from 'vitest';
import type { Difficulty } from '../src/core/types';
import { CARS } from '../src/data/cars';
import { Simulation } from '../src/race/Simulation';
import { FIXED_DT, initPhysics } from '../src/vehicle/PhysicsWorld';

const idle = { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false };
beforeAll(() => initPhysics());

/** Lap time of one rival, with the player parked beside it in progress so catch-up stays neutral. */
const lap = (difficulty: Difficulty) => {
  const sim = new Simulation({ mode: 'circuit', track: 'tokyo', weather: 'clear', laps: 1, opponents: 1, difficulty }, 'kaze', CARS.kaze.spec,
    [{ car: 'kaze', spec: CARS.kaze.spec, name: 'Mika', personality: 'balanced' }], { damage: 'off', driftAssist: true });
  const [me, rival] = sim.race.racers;
  for (let t = 0; t < 200 && !rival.finishTime; t += FIXED_DT) { sim.step(idle); me.progress = rival.progress; }
  sim.dispose();
  return rival.finishTime;
};

it('difficulty changes how fast rivals lap', () => {
  const rookie = lap('rookie'), pro = lap('pro'), legend = lap('legend');
  console.log({ rookie, pro, legend });
  expect(rookie / pro).toBeGreaterThan(1.06);
  expect(rookie / pro).toBeLessThan(1.14);
  expect(pro / legend).toBeGreaterThan(1.025);
}, 60000);
