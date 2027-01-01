import { beforeAll, describe, expect, it } from 'vitest';
import type { CarId, Controls } from '../src/core/types';
import { CARS, CAR_ORDER } from '../src/data/cars';
import { driftRating } from '../src/garage/TuningSystem';
import { initPhysics } from '../src/vehicle/PhysicsWorld';
import { flatCar } from './helpers';

beforeAll(() => initPhysics());
const DEG = 180 / Math.PI;

/** Drives a flat surface and reports the slide in degrees: positive angles and turns are to the left. */
function skid(id: CarId, speed: number, grip = 1) {
  const { car, run } = flatCar(id);
  car.mods.surfaceGrip = grip;
  run(0.4);
  car.teleport(0, 0.02, 0, 0, speed);
  const course = () => Math.atan2(-car.velocity.x, -car.velocity.z);
  return {
    car, angle: () => car.slipAngle * DEG,
    /** Seconds of input. @returns degrees the direction of travel turned, and the largest change of it in one step */
    drive(seconds: number, set: Partial<Controls>) {
      let last = course(), turned = 0, jerk = 0;
      run(seconds, set, () => {
        const now = course(), d = Math.atan2(Math.sin(now - last), Math.cos(now - last)) * DEG;
        last = now; turned += d; jerk = Math.max(jerk, Math.abs(d));
      });
      return { turned, jerk };
    },
  };
}
const gas = { throttle: 1 }, hand = { throttle: 1, handbrake: true };

describe.each(CAR_ORDER)('%s in a slide', (id) => {
  it('keeps turning into the corner while the handbrake is held', () => {
    const s = skid(id, 24);
    s.drive(0.7, { ...hand, steer: -1 });
    const { turned, jerk } = s.drive(2, { ...hand, steer: -1 });
    expect(turned).toBeGreaterThan(50);
    expect(s.angle()).toBeGreaterThan(20);
    expect(s.angle()).toBeLessThan(65);
    expect(s.car.planarSpeed).toBeGreaterThan(13);
    // The path bends; it never snaps.
    expect(jerk).toBeLessThan(1.2);
  });

  it('answers more steering with more angle, handbrake or not', () => {
    for (const set of [hand, gas]) {
      const [half, full] = [-0.4, -1].map((steer) => {
        const s = skid(id, 24);
        s.drive(0.6, { ...hand, steer: -1 });
        s.drive(1.5, { ...set, steer });
        return s.angle();
      });
      expect(full).toBeGreaterThan(half + 5);
    }
  });

  it('swings from one side to the other without letting go of the handbrake, and without a jump', () => {
    const s = skid(id, 26);
    s.drive(1.2, { ...hand, steer: -1 });
    const before = s.angle();
    s.drive(0.1, { ...hand, steer: 1 });
    expect(s.angle()).toBeGreaterThan(before - 15);
    s.drive(1.3, { ...hand, steer: 1 });
    expect(s.angle()).toBeLessThan(-20);
    expect(s.drive(1, { ...hand, steer: 1 }).turned).toBeLessThan(-20);
  });

  it('links two slides on the throttle alone', () => {
    const s = skid(id, 26);
    s.drive(0.5, { ...hand, steer: -1 });
    s.drive(0.8, { ...gas, steer: -1 });
    expect(s.angle()).toBeGreaterThan(20);
    s.drive(1.3, { ...gas, steer: 1 });
    expect(s.angle()).toBeLessThan(-18);
  });

  it('gets its grip back gradually and runs straight again', () => {
    const s = skid(id, 24);
    s.drive(1, { ...hand, steer: -1 });
    s.drive(0.15, { throttle: 0.4 });
    expect(s.angle()).toBeGreaterThan(10);
    s.drive(1.6, { throttle: 0.4 });
    expect(Math.abs(s.angle())).toBeLessThan(5);
  });

  it('never just slides straight on: handbrake held, full lock, no throttle', () => {
    const s = skid(id, 28);
    s.drive(0.7, { steer: -1, handbrake: true });
    for (let i = 0; i < 4; i++) {
      expect(s.drive(0.3, { steer: -1, handbrake: true }).turned / 0.3).toBeGreaterThan(14);
      expect(s.angle()).toBeLessThan(65);
    }
  });

  it('bends its path only with its tyres', () => {
    const s = skid(id, 24), body = s.car.body as unknown as { addForce(f: { x: number; z: number }, wake: boolean): void }, add = body.addForce.bind(body);
    let sideways = 0;
    body.addForce = (f, wake) => { const v = s.car.velocity, p = s.car.planarSpeed || 1; sideways = Math.max(sideways, Math.abs(f.x * v.z - f.z * v.x) / p / s.car.spec.mass); add(f, wake); };
    s.drive(1.5, { ...hand, steer: -1 });
    s.drive(1.5, { ...gas, steer: 1 });
    expect(sideways).toBeLessThan(0.3);
  });

  it('answers the steering with assistance switched off as well', () => {
    const s = skid(id, 23);
    s.car.driftAssist = false;
    s.drive(0.4, { ...hand, steer: -1 });
    for (let i = 0; i < 3; i++) expect(s.drive(0.3, { ...hand, steer: -1 }).turned / 0.3).toBeGreaterThan(12);
  });

  it('can still be steered at speed in the rain', () => {
    const s = skid(id, 38, 0.8);
    s.drive(0.7, { ...hand, steer: -1 });
    expect(s.drive(2, { ...hand, steer: -1 }).turned).toBeGreaterThan(24);
    expect(s.angle()).toBeLessThan(65);
  });
});

it('the throttle changes both the angle and the speed of a slide', () => {
  const [light, full] = [0.35, 1].map((throttle) => {
    const s = skid('kaze', 24);
    s.drive(0.5, { ...hand, steer: -1 });
    s.drive(2, { throttle, steer: -0.8 });
    return { angle: s.angle(), speed: s.car.planarSpeed };
  });
  expect(full.angle).toBeGreaterThan(light.angle + 4);
  expect(full.speed).toBeGreaterThan(light.speed + 1);
});

it('every car slides in its own way', () => {
  const held = Object.fromEntries(CAR_ORDER.map((id) => {
    const s = skid(id, 24);
    s.drive(0.5, { ...hand, steer: -1 });
    const { turned } = s.drive(1.5, { ...gas, steer: -1 }), angle = s.angle();
    let swing = 0;
    while (s.angle() > 0 && swing < 3) { s.drive(1 / 60, { ...gas, steer: 1 }); swing += 1 / 60; }
    return [id, { angle, turned, swing }];
  })) as Record<CarId, { angle: number; turned: number; swing: number }>;
  expect(held.tsuki.angle).toBeGreaterThan(held.adler.angle + 6);
  expect(held.hachi.angle).toBeGreaterThan(held.vanta.angle + 6);
  // The big sedan takes longer to change its mind than the small coupe.
  expect(held.bison.swing).toBeGreaterThan(held.hachi.swing * 1.2);
  expect(held.vanta.turned).toBeGreaterThan(held.brute.turned);
  expect(new Set(CAR_ORDER.map((id) => Math.round(driftRating(CARS[id].spec)))).size).toBeGreaterThan(6);
});
