import { beforeAll, describe, expect, it } from 'vitest';
import type { CarId, VehicleSpec } from '../src/core/types';
import { CAR_ORDER, CARS } from '../src/data/cars';
import { defaultSetup } from '../src/data/parts';
import { QUARTER_MILE, QuarterMile } from '../src/drift/QuarterMile';
import { tunedSpec } from '../src/garage/TuningSystem';
import { Simulation } from '../src/race/Simulation';
import { FIXED_DT, initPhysics } from '../src/vehicle/PhysicsWorld';
import { gearTops, type VehiclePhysics } from '../src/vehicle/VehiclePhysics';
import { flatCar } from './helpers';

beforeAll(() => initPhysics());
const DRAG = CAR_ORDER.filter((id) => CARS[id].cls === 'drag'), floor = () => 1, careful = (c: VehiclePhysics) => (c.wheelspin > 2 ? 0.5 : 1);
const burnout = { throttle: 1, brake: 1 };

/** Seconds over a quarter mile from rest. */
function quarter(id: CarId, foot: (c: VehiclePhysics) => number, warm = 0, spec: Partial<VehicleSpec> = {}): number {
  const { car, run, input, pw } = flatCar(id, spec);
  run(0.5);
  if (warm) run(warm, burnout);
  const from = car.position.z;
  let time = Infinity;
  run(16, { throttle: 1 }, (t) => { input.throttle = foot(car); if (time === Infinity && from - car.position.z > QUARTER_MILE) time = t; });
  pw.dispose();
  return time;
}

describe.each(CAR_ORDER)('%s burnout', (id) => {
  it('spins the rear tyres on the spot and warms them', () => {
    const { car, run } = flatCar(id);
    run(0.5); run(2, burnout);
    expect(car.burning).toBe(true);
    expect(Math.hypot(car.position.x, car.position.z)).toBeLessThan(0.3);
    expect(car.wheels[2].slide).toBeGreaterThan(0.9); expect(car.wheels[0].slide).toBeLessThan(0.1);
    expect(car.tyreHeat).toBeGreaterThan(0.6); expect(car.heatGrip).toBeGreaterThan(0.06);
  });
  it('walks the tail round with the steering, and stays near the spot', () => {
    for (const steer of [-1, 1]) {
      const { car, run } = flatCar(id);
      let turned = 0;
      run(0.5); run(2.5, { ...burnout, steer }, () => { turned -= car.yawRate * FIXED_DT; });
      expect(turned * steer).toBeGreaterThan(0.6); expect(turned * steer).toBeLessThan(3);
      expect(Math.hypot(car.position.x, car.position.z)).toBeLessThan(5);
    }
  });
  it('ends with the brake let go: the car pulls away straight', () => {
    const { car, run } = flatCar(id);
    run(0.5); run(1.5, burnout); run(2, { throttle: 1 });
    expect(car.burning).toBe(false); expect(car.speed).toBeGreaterThan(9); expect(Math.abs(car.position.x)).toBeLessThan(0.5);
  });
  it('does not start at speed, where gas and brake together mean something else', () => {
    const { car, run } = flatCar(id);
    run(0.3); car.teleport(0, 0.02, 0, 0, 20); run(0.5, burnout);
    expect(car.burning).toBe(false);
  });
});

it('cooked tyres grip worse than cold ones', () => { const { car, run } = flatCar('blitz'); run(0.5); run(5.5, burnout); expect(car.heatGrip).toBeLessThan(0); });

describe.each(DRAG)('%s on the strip', (id) => {
  it('rewards a careful foot over the floor, and electronics sit between', () => {
    const flat = quarter(id, floor), good = quarter(id, careful), safe = quarter(id, floor, 0, tunedSpec(CARS[id].spec, { ...defaultSetup(id), gearing: { final: 1, first: 1, traction: 1 } }));
    expect(good).toBeLessThan(flat - 0.1); expect(safe).toBeLessThan(flat); expect(safe).toBeGreaterThan(good);
  });
});
it('the strip car is the quickest of all over a quarter mile, done right', () => {
  const best = quarter('blitz', careful, 2.4);
  for (const id of CAR_ORDER) if (id !== 'blitz') expect(quarter(id, careful), id).toBeGreaterThan(best + 0.2);
});

describe('standing start', () => {
  const go = (id: CarId, rpm: number) => { const { car, run, input } = flatCar(id); car.techniques = true; run(0.5); car.frozen = true; run(2, { throttle: (rpm * car.spec.redline - car.spec.idleRpm) / (car.spec.redline * 0.92 - car.spec.idleRpm) }); car.frozen = false; input.throttle = 1; run(0.1, { throttle: 1 }); return car; };
  it('calls the revs', () => {
    const { launchRpm } = CARS.blitz.spec;
    expect(go('blitz', launchRpm).launched).toBe('Perfect launch'); expect(go('blitz', 0.9).launched).toBe('Too many revs'); expect(go('blitz', 0.3).launched).toBe('Bogged down');
  });
  it('asks nothing of a car with full traction control', () => { expect(go('vanta', 0.9).launched).toBeNull(); expect(go('vanta', 0.3).launched).toBeNull(); });
});

describe('gearing', () => {
  it('moves the top of every gear, and first on its own', () => {
    const { spec } = CARS.brute, plain = gearTops(spec), short = gearTops({ ...spec, finalDrive: 1.2 }), first = gearTops({ ...spec, firstGear: 1.25 });
    short.forEach((v, i) => expect(v).toBeCloseTo(plain[i] / 1.2, 5));
    expect(first[0]).toBeCloseTo(plain[0] / 1.25, 5); expect(first.at(-1)).toBeCloseTo(plain.at(-1)!, 5);
  });
  it('a short final drive runs out of revs before the rated top speed', () => {
    const { car, run } = flatCar('bison', { finalDrive: 1.3 });
    run(40, { throttle: 1 });
    expect(car.kmh).toBeLessThan(CARS.bison.spec.maxSpeed * 0.86); expect(car.rpm).toBeLessThan(car.spec.redline * 1.03);
  });
});

it('times a quarter mile on the pad from the green light', () => {
  const sim = new Simulation({ mode: 'drifttest', track: 'pad', weather: 'clear', laps: 1, opponents: 0, difficulty: 'pro' }, 'blitz', CARS.blitz.spec, [], { damage: 'off', driftAssist: true }), mile = new QuarterMile(sim), lights: number[] = [];
  const input = { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false };
  while (sim.race.phase !== 'racing') sim.step(input);
  mile.onLight = (n) => lights.push(n);
  mile.start();
  const z = sim.player.physics.position.z;
  for (let t = 0; t < 25 && mile.state !== 'done'; t += FIXED_DT) { Object.assign(input, mile.state === 'lights' ? { throttle: mile.clock > 3 ? 1 : 0.5, brake: mile.clock > 3 ? 1 : 0 } : { throttle: careful(sim.player.physics), brake: 0 }); if (mile.state === 'lights') expect(Math.abs(sim.player.physics.position.z - z)).toBeLessThan(0.2); sim.step(input); mile.step(); }
  expect(lights).toEqual([3, 2, 1, 0]);
  expect(mile.state).toBe('done');
  expect(mile.slip.sixty).toBeLessThan(mile.slip.hundred + 1); expect(mile.slip.time).toBeGreaterThan(7); expect(mile.slip.time).toBeLessThan(11); expect(mile.slip.speed * 3.6).toBeGreaterThan(200);
  sim.dispose();
});
