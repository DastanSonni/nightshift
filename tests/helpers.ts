import { CARS } from '../src/data/cars';
import type { CarId, Controls, VehicleSpec } from '../src/core/types';
import { FIXED_DT, PhysicsWorld } from '../src/vehicle/PhysicsWorld';
import { VehiclePhysics } from '../src/vehicle/VehiclePhysics';
import RAPIER from '@dimforge/rapier3d-compat';
import { GROUPS } from '../src/vehicle/PhysicsWorld';

export function flatCar(id: CarId, patch: Partial<VehicleSpec> = {}) {
  const pw = new PhysicsWorld();
  pw.world.createCollider(RAPIER.ColliderDesc.cuboid(4000, 1, 4000).setTranslation(0, -1, 0).setCollisionGroups(GROUPS.ground));
  const car = new VehiclePhysics(pw, { ...CARS[id].spec, ...patch }, CARS[id].dims);
  car.teleport(0, 0.02, 0, 0);
  const input: Controls = { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false };
  const run = (seconds: number, set: Partial<Controls> = {}, each?: (t: number) => void) => {
    Object.assign(input, { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false }, set);
    for (let t = 0; t < seconds; t += FIXED_DT) {
      car.step(FIXED_DT, input);
      pw.world.step(pw.events);
      car.sync();
      each?.(t);
    }
  };
  return { pw, car, input, run };
}
