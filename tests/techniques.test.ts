import { beforeAll, describe, expect, it } from 'vitest';
import { pressKeys, type Keys } from '../src/core/pedals';
import type { CarId } from '../src/core/types';
import { CARS, CAR_ORDER } from '../src/data/cars';
import { FIXED_DT, initPhysics } from '../src/vehicle/PhysicsWorld';
import { flatCar } from './helpers';

beforeAll(() => initPhysics());
const DEG = 180 / Math.PI;
function drive(id: CarId, speed: number, steps: [number, Keys][], techniques = true) {
  const { car, pw, input, run } = flatCar(id);
  car.techniques = techniques;
  run(0.3); car.teleport(0, 0.02, 0, 0, speed); input.throttle = 1; input.steer = 0;
  let widest = 0, roll = 0, pitch = 0;
  for (const [time, keys] of steps) for (let t = 0; t < time; t += FIXED_DT) {
    pressKeys(input, keys, car.planarSpeed, FIXED_DT); car.step(FIXED_DT, input); pw.world.step(pw.events); car.sync();
    widest = Math.max(widest, Math.abs(car.slipAngle) * DEG); roll = Math.max(roll, Math.abs(Math.asin(car.right.y)) * DEG); pitch = Math.max(pitch, Math.abs(Math.asin(car.forward.y)) * DEG);
  }
  const out = { widest, roll, pitch, thrown: car.thrown, speed: car.planarSpeed, angle: Math.abs(car.slipAngle) * DEG };
  pw.dispose();
  return out;
}
const L = -1, R = 1;

describe.each(CAR_ORDER)('%s', (id) => {
  it('leans into a corner and dives under braking, without tipping', () => {
    const { roll } = drive(id, 26, [[1.5, { gas: 1, steer: L }]]), { pitch } = drive(id, 30, [[1, { brake: 1 }]]);
    expect(roll).toBeGreaterThan(1.2); expect(roll).toBeLessThan(6);
    expect(pitch).toBeGreaterThan(0.6); expect(pitch).toBeLessThan(4);
  });
  it('is left alone by ordinary driving', () => {
    const calm: [string, number, [number, Keys][]][] = [
      ['brake, then turn', 38, [[0.5, { brake: 1 }], [0.4, { brake: 1, steer: L }], [0.8, { steer: L }], [0.8, { gas: 1, steer: L }]]],
      ['slalom on the gas', 30, [[0.5, { gas: 1, steer: L }], [0.5, { gas: 1, steer: R }], [0.5, { gas: 1, steer: L }], [0.5, { gas: 1, steer: R }]]],
      ['small lifts in a fast corner', 30, [[0.6, { gas: 1, steer: L }], [0.08, { steer: L }], [0.4, { gas: 1, steer: L }], [0.08, { steer: L }], [0.5, { gas: 1, steer: L }]]],
      ['steady lock at speed', 30, [[2, { gas: 1, steer: R }]]],
    ];
    for (const [what, speed, steps] of calm) { const r = drive(id, speed, steps); expect(r.thrown, what).toBeNull(); expect(r.widest, what).toBeLessThan(16); }
  });
  it('only slows and turns when the brake goes on in a corner', () => {
    const cases: [string, number, [number, Keys][]][] = [
      ['stamp on the brake at full lock', 28, [[0.35, { gas: 1, steer: L }], [1, { brake: 1, steer: L }]]],
      ['brake and steering together', 28, [[1, { brake: 1, steer: L }]]],
      ['tap the brake, then gas', 28, [[0.4, { gas: 1, steer: L }], [0.3, { brake: 1, steer: L }], [1.2, { gas: 1, steer: L }]]],
      ['brake to a slow corner, then gas', 28, [[0.4, { gas: 1, steer: L }], [1, { brake: 1, steer: L }], [0.9, { gas: 1, steer: L }]]],
      ['change direction on the brake', 30, [[0.5, { gas: 1, steer: R }], [0.8, { brake: 1, steer: L }], [1, { gas: 1, steer: L }]]],
    ];
    for (const [what, speed, steps] of cases) { const r = drive(id, speed, steps); expect(r.thrown, what).toBeNull(); expect(r.widest, what).toBeLessThan(14); }
  });
  it('comes out of a slide on the brake, and holds it with the gas kept on', () => {
    const slide: [number, Keys][] = [[0.45, { gas: 1, steer: L, hand: true }], [0.4, { gas: 1, steer: L }]];
    expect(drive(id, 26, [...slide, [1.3, { brake: 1, steer: L }]]).angle).toBeLessThan(18);
    const both = drive(id, 26, [...slide, [0.9, { gas: 1, brake: 1, steer: L }]]);
    expect(both.angle).toBeGreaterThan(25); expect(both.angle).toBeLessThan(65); expect(both.speed).toBeLessThan(22);
  });
  it('pulls away out of a slide once the wheel is let go', () => {
    const slide: [number, Keys][] = [[0.5, { gas: 1, steer: L, hand: true }], [1, { gas: 1, steer: L }]], before = drive(id, 23, slide);
    for (const way of [[[2.5, { gas: 1 }]], [[0.2, { gas: 1, steer: R }], [2.3, { gas: 1 }]], [[0.4, { gas: 1, steer: R }], [2.1, { gas: 1 }]]] as [number, Keys][][]) {
      const after = drive(id, 23, [...slide, ...way]);
      expect(after.angle).toBeLessThan(3); expect(after.speed - before.speed).toBeGreaterThan(0.5 * (drive(id, before.speed, [[2.5, { gas: 1 }]]).speed - before.speed));
    }
  });
  it('power-slides out of a slow corner only when the rear wheels drive it', () => {
    expect(drive(id, 9, [[1.2, { gas: 1, steer: L }]]).thrown).toBe(CARS[id].spec.rearDrive >= 0.85 ? 'Power slide' : null);
  });
});
it('rivals are not thrown about by their own pedals', () => expect(drive('kaze', 28, [[0.6, { gas: 1, steer: L }], [0.25, { steer: L }], [0.5, { gas: 1, steer: L }]], false).thrown).toBeNull());
