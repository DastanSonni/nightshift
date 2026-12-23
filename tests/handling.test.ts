import { beforeAll, describe, expect, it } from 'vitest';
import { CARS, CAR_ORDER } from '../src/data/cars';
import { Simulation } from '../src/race/Simulation';
import { FIXED_DT, initPhysics } from '../src/vehicle/PhysicsWorld';
import { flatCar } from './helpers';

const deg = (r: number) => Math.abs(r * 57.3);
const idle = { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false };
beforeAll(() => initPhysics());

describe.each(CAR_ORDER)('%s', (id) => {
  it('rests still on its springs', () => {
    const { car, run } = flatCar(id);
    run(1.5);
    expect(Math.abs(car.position.y)).toBeLessThan(0.03);
    expect(Math.abs(car.speed)).toBeLessThan(0.05);
  });

  it('reaches roughly its rated top speed and stops from 100 km/h', () => {
    const { car, run } = flatCar(id);
    run(45, { throttle: 1 });
    expect(car.kmh).toBeGreaterThan(CARS[id].spec.maxSpeed * 0.93);
    expect(car.kmh).toBeLessThan(CARS[id].spec.maxSpeed * 1.05);
    car.teleport(0, 0.02, 0, 0, 28);
    let stopped = 0;
    run(4, { brake: 1 }, (t) => { if (!stopped && car.speed < 0.5) stopped = t; });
    expect(stopped).toBeGreaterThan(1);
    expect(stopped).toBeLessThan(3);
  });

  it('grips under steering alone, slides on the handbrake, and recovers', () => {
    const { car, run } = flatCar(id);
    run(0.5);
    car.teleport(0, 0.02, 0, 0, 24);
    run(2, { throttle: 0.5, steer: 1 });
    expect(deg(car.slipAngle)).toBeLessThan(9);
    car.teleport(0, 0.02, 0, 0, 24);
    run(0.45, { throttle: 1, steer: 1, handbrake: true });
    for (let i = 0; i < 4; i++) {
      run(0.75, { throttle: 1, steer: 0.6 });
      expect(deg(car.slipAngle)).toBeGreaterThan(13);
      expect(deg(car.slipAngle)).toBeLessThan(65);
    }
    run(1.5, { throttle: 0.3 });
    expect(deg(car.slipAngle)).toBeLessThan(5);
  });

  it('does not weave when driven fast in the rain', () => {
    const sim = new Simulation({ mode: 'timeattack', track: 'tokyo', weather: 'rain', laps: 1, opponents: 0, difficulty: 'pro' }, id, CARS[id].spec, [], { damage: 'off', driftAssist: true });
    sim.enableAutopilot();
    let sliding = 0, steps = 0;
    for (let t = 0; t < 25; t += FIXED_DT, steps++) { sim.step(idle); if (Math.abs(sim.player.physics.slipAngle) > 0.17) sliding++; }
    expect(sliding / steps).toBeLessThan(0.08);
    sim.dispose();
  });
});

it('nitro adds speed', () => {
  const plain = flatCar('kaze'), boosted = flatCar('kaze');
  plain.run(5, { throttle: 1 });
  boosted.run(5, { throttle: 1, nitro: true });
  expect(boosted.car.kmh).toBeGreaterThan(plain.car.kmh + 15);
});

it.each(['pitch', 'roll'] as const)('levels itself in the air (%s)', (axis) => {
  for (const sign of [-1, 1]) {
    const { car, run } = flatCar('kaze'), h = Math.sin(0.15) * sign;
    car.teleport(0, 60, 0, 0);
    car.body.setRotation({ x: axis === 'pitch' ? h : 0, y: 0, z: axis === 'roll' ? h : 0, w: Math.cos(0.15) }, true);
    car.sync();
    run(2);
    expect(Math.acos(Math.min(1, car.up.y))).toBeLessThan(0.15);
  }
});
