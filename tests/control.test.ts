import { beforeAll, describe, expect, it } from 'vitest';
import { pressKeys } from '../src/core/pedals';
import type { CarId } from '../src/core/types';
import { CAR_ORDER } from '../src/data/cars';
import { FIXED_DT, initPhysics } from '../src/vehicle/PhysicsWorld';
import { flatCar } from './helpers';

beforeAll(() => initPhysics());
const DEG = 180 / Math.PI, LOOK = 1, wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * A person at a keyboard: looks at the road a second ahead, steers in if the car is not turning enough to get there
 * and out if it turns too much. Sees everything `reaction` seconds late, changes keys at most ten times a second, and has only on or off.
 * @param bend curvature of the road, 1/m, left positive. On the throttle, easing off only when the car is plainly running wide; handbrake only to start.
 */
function follow(id: CarId, seconds: number, bend: (s: number) => number, reaction: number) {
  const { car, pw, input, run } = flatCar(id);
  car.techniques = true;
  run(0.3);
  car.teleport(0, 0.02, 0, 0, 19);
  input.throttle = 1; input.steer = 0;
  let s = 0, x = 0, z = 0, heading = 0, key = 0, next = 0, last = 0, rate = 0;
  const seen: number[] = [], off: number[] = [], angles: number[] = [];
  for (let t = 0; t < seconds; t += FIXED_DT) {
    const p = car.position, ds = Math.max(0, (p.x - x) * -Math.sin(heading) + (p.z - z) * -Math.cos(heading));
    s += ds; x -= Math.sin(heading) * ds; z -= Math.cos(heading) * ds; heading += bend(s) * ds;
    const v = car.planarSpeed, course = Math.atan2(-car.velocity.x, -car.velocity.z);
    rate += (wrap(course - last) / FIXED_DT - rate) * 0.1; last = course;
    let ax = x, az = z, ah = heading;
    for (let d = 0; d < v * LOOK; d += 1) { ax -= Math.sin(ah); az -= Math.cos(ah); ah += bend(s + d); }
    const dx = ax - p.x, dz = az - p.z;
    // How much harder the path has to turn left to reach that point than it does now, rad/s.
    seen.push((2 * v * Math.sin(wrap(Math.atan2(-dx, -dz) - course))) / Math.hypot(dx, dz) - rate);
    const view = seen[Math.max(0, seen.length - Math.round(reaction / FIXED_DT))];
    if (t >= next) { const press = view > 0.1 ? -1 : view < -0.1 ? 1 : 0; if (press !== key) { key = press; next = t + 0.1; } }
    const lift = t > 1 && v > 15 && view * Math.sign(rate) > 0.35 && key === -Math.sign(rate);
    pressKeys(input, { gas: lift ? 0 : 1, steer: t < 0.45 ? -1 : key, hand: t < 0.45 }, v, FIXED_DT);
    car.step(FIXED_DT, input); pw.world.step(pw.events); car.sync();
    if (t > 1) { off.push(Math.hypot(p.x - x, p.z - z)); angles.push(car.slipAngle * DEG); }
  }
  pw.dispose();
  const wide = angles.map(Math.abs).sort((a, b) => a - b);
  return { off: Math.max(...off), mean: off.reduce((a, b) => a + b, 0) / off.length, sliding: wide.filter((a) => a > 12).length / wide.length, middle: wide[wide.length >> 1], most: wide[wide.length - 1], angles };
}
/** Three people, quick to slow. One run turns on a hair, so the middle result of each measure counts. */
function people(id: CarId, seconds: number, bend: (s: number) => number) {
  const runs = [0.15, 0.18, 0.21].map((reaction) => follow(id, seconds, bend, reaction)), middle = (k: 'off' | 'mean' | 'sliding' | 'middle' | 'most') => runs.map((r) => r[k]).sort((a, b) => a - b)[1];
  return { off: middle('off'), mean: middle('mean'), sliding: middle('sliding'), middle: middle('middle'), most: middle('most') };
}
const show = (id: string, what: string, r: ReturnType<typeof people>) => { if (process.env.REPORT) console.log(`CTRL ${id} ${what}: off max ${r.off.toFixed(1)} mean ${r.mean.toFixed(1)} m, sliding ${Math.round(r.sliding * 100)}%, angle ${Math.round(r.middle)}..${Math.round(r.most)}`); };

describe.each(CAR_ORDER)('%s can be placed in a slide with plain keys', (id) => {
  it.each([24, 32, 42])('round a %d m circle', (radius) => {
    const r = people(id, 9, () => 1 / radius);
    show(id, `R${radius}`, r);
    expect(r.mean).toBeLessThan(radius < 30 ? 5 : 4);
    expect(r.sliding).toBeGreaterThan(0.7);
    expect(r.most).toBeLessThan(70);
  });
  it('through a run of linked corners', () => {
    const r = people(id, 12, (s) => Math.sin(s / 32) / 42);
    show(id, 'S', r);
    expect(r.mean).toBeLessThan(5.5);
    expect(r.sliding).toBeGreaterThan(0.6);
    expect(r.most).toBeLessThan(70);
  });
});

describe.each(CAR_ORDER)('%s keeps the angle it was given', (id) => {
  const held = (after: { gas: number; steer: number }, seconds: number) => {
    const { car, pw, input, run } = flatCar(id), go = (time: number, keys: Parameters<typeof pressKeys>[1]) => { for (let t = 0; t < time; t += FIXED_DT) { pressKeys(input, keys, car.planarSpeed, FIXED_DT); car.step(FIXED_DT, input); pw.world.step(pw.events); car.sync(); } return car.slipAngle * DEG; };
    run(0.3); car.teleport(0, 0.02, 0, 0, 20); input.throttle = 1; input.steer = 0;
    go(0.5, { gas: 1, steer: -1, hand: true });
    const before = go(0.8, { gas: 1, steer: -1 }), now = go(seconds, after);
    pw.dispose();
    return now / before;
  };
  it('through a short pause at the wheel', () => { const left = held({ gas: 1, steer: 0 }, 0.3); expect(left).toBeGreaterThan(0.75); expect(left).toBeLessThan(1.15); });
  it('and drives off straight when the wheel stays centred on the gas', () => expect(Math.abs(held({ gas: 1, steer: 0 }, 1.25))).toBeLessThan(0.15));
  it('and a short correction straightens it without throwing it over', () => {
    const { car, pw, input, run } = flatCar(id), go = (time: number, steer: number, hand = false) => { let least = 90; for (let t = 0; t < time; t += FIXED_DT) { pressKeys(input, { gas: 1, steer, hand }, car.planarSpeed, FIXED_DT); car.step(FIXED_DT, input); pw.world.step(pw.events); car.sync(); least = Math.min(least, car.slipAngle * DEG); } return least; };
    run(0.3); car.teleport(0, 0.02, 0, 0, 20); input.throttle = 1; input.steer = 0;
    go(0.45, -1, true); go(0.3, -1);
    // Tap, let go, tap: what a player does to come out of a corner on the gas.
    const over = Math.min(go(0.25, 1), go(0.35, 0), go(0.25, 1), go(1, 0));
    pw.dispose();
    expect(over).toBeGreaterThan(-8);
  });
  it('until the throttle is let go too', () => expect(held({ gas: 0, steer: 0 }, 1.2)).toBeLessThan(0.15));
});
