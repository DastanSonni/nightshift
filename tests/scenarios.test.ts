import { beforeAll, describe, expect, it } from 'vitest';
import type { CarId } from '../src/core/types';
import { CAR_ORDER } from '../src/data/cars';
import { SCENARIOS, ScenarioRun, type Scenario } from '../src/drift/scenarios';
import { FIXED_DT, initPhysics } from '../src/vehicle/PhysicsWorld';
import { flatCar } from './helpers';

beforeAll(() => initPhysics());

/** The same script the Drift Test Mode drives in the game, with the same keyboard ramps. */
function drive(id: CarId, scenario: Scenario, grip = 1) {
  const { car, pw, run: settle } = flatCar(id);
  car.mods.surfaceGrip = grip;
  car.techniques = true;
  settle(0.3);
  car.teleport(0, 0.02, 0, 0, scenario.speed);
  const run = new ScenarioRun(scenario, car);
  while (!run.done) {
    run.steer(FIXED_DT);
    car.step(FIXED_DT, run.controls);
    pw.world.step(pw.events);
    car.sync();
    run.record(FIXED_DT);
  }
  pw.dispose();
  return run.checks.map((c) => `${c.ok ? 'ok  ' : 'FAIL'} ${c.text}: ${c.value}`);
}

describe.each(CAR_ORDER)('%s on the drift pad', (id) => {
  it.each(SCENARIOS)('$name', (scenario) => {
    const report = drive(id, scenario);
    if (process.env.REPORT) console.log(id, scenario.id, '|', report.join(' | '));
    expect(report.filter((r) => r.startsWith('FAIL'))).toEqual([]);
  });
});
