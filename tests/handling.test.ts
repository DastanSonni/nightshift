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

describe.each(CAR_ORDER)('%s stays composed', (id) => {
  it('turns in at speed without a twitch', () => {
    const { car, run } = flatCar(id), yaw: number[] = [];
    run(0.5);
    car.teleport(0, 0.02, 0, 0, 45);
    run(1.6, { throttle: 0.6, steer: 1 }, () => yaw.push(deg(car.yawRate)));
    const steady = yaw.slice(-40).reduce((a, b) => a + b, 0) / 40;
    expect(steady).toBeGreaterThan(14);
    expect(Math.max(...yaw)).toBeLessThan(steady * 1.5);
    // Calm must not mean lazy.
    expect(yaw.findIndex((y) => y > steady * 0.63) * FIXED_DT).toBeLessThan(0.12);
  });

  it('lands without bouncing back into the air', () => {
    const { car, run } = flatCar(id);
    run(0.3);
    car.teleport(0, 1.2, 0, 0, 30);
    let landed = -1, rebound = 0, air = 0, hit = 0;
    run(2, { throttle: 0.6 }, (t) => {
      hit = Math.max(hit, car.landing);
      if (landed < 0) { if (car.grounded) landed = t; return; }
      if (t > landed + 0.12) rebound = Math.max(rebound, car.position.y);
      if (!car.grounded) air += FIXED_DT;
    });
    expect(hit).toBeGreaterThan(3);
    expect(rebound).toBeLessThan(0.08);
    expect(air).toBeLessThan(0.12);
  });

  it('can brake hard in a turn without spinning round', () => {
    const { car, run } = flatCar(id);
    run(0.3);
    car.teleport(0, 0.02, 0, 0, 35);
    run(0.6, { throttle: 0.7, steer: 0.7 });
    let slip = 0;
    run(1.5, { brake: 1, steer: 0.7 }, () => { slip = Math.max(slip, deg(car.slipAngle)); });
    expect(slip).toBeLessThan(16);
  });
});

it.each([8, 20, 40])('a wall hit at %i degrees turns the car along the road without a violent spin', (angle) => {
  const sim = new Simulation({ mode: 'timeattack', track: 'industrial', weather: 'clear', laps: 1, opponents: 0, difficulty: 'pro' }, 'kaze', CARS.kaze.spec, [], { damage: 'full', driftAssist: true });
  while (sim.race.phase !== 'racing') sim.step(idle);
  const p = { x: 0, y: 0, z: 0 }, s = 120, road = sim.path.headingAt(s), car = sim.player.physics;
  sim.path.pointAt(s, 3, p);
  car.teleport(p.x, p.y + 0.03, p.z, road - angle / 57.3, 35);
  sim.player.road.index = -1;
  sim.race.player.progress = s;
  let yaw = 0;
  for (let i = 0; i < 240; i++) { sim.step({ ...idle, throttle: 1 }); yaw = Math.max(yaw, deg(car.yawRate)); }
  const off = Math.atan2(-car.forward.x, -car.forward.z) - road;
  expect(yaw).toBeLessThan(170);
  expect(deg(Math.atan2(Math.sin(off), Math.cos(off)))).toBeLessThan(6);
  expect(sim.player.damage.total).toBeGreaterThan(0.03);
  sim.dispose();
});
