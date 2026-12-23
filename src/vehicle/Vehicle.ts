import type { CarDef, Controls, VehicleSpec } from '../core/types';
import { DamageSystem } from '../race/DamageSystem';
import { DriftSystem } from '../race/DriftSystem';
import { NitroSystem } from '../race/NitroSystem';
import type { Projection } from '../track/TrackPath';
import type { PhysicsWorld } from './PhysicsWorld';
import { VehiclePhysics } from './VehiclePhysics';

/** One car in the simulation: physics plus the systems attached to it. No rendering. */
export class Vehicle {
  readonly physics: VehiclePhysics;
  readonly controls: Controls = { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false };
  readonly damage: DamageSystem;
  readonly nitro: NitroSystem;
  readonly drift = new DriftSystem();
  readonly road: Projection = { index: -1, s: 0, lat: 0, y: 0 };
  /** Strongest impact since the last frame, m/s. Read by camera and audio, then cleared. */
  impact = 0;
  /** Strongest contact since a challenge last looked, m/s. */
  knock = 0;
  /** Seconds of scraping along something, for sparks and sound. */
  scrape = 0;
  /** Seconds left of collision-free time after a reset. */
  ghost = 0;

  constructor(world: PhysicsWorld, readonly def: CarDef, readonly spec: VehicleSpec, readonly isPlayer: boolean) {
    this.physics = new VehiclePhysics(world, spec, def.dims);
    this.damage = new DamageSystem(def.dims.length / 2, def.dims.width / 2);
    this.nitro = new NitroSystem(spec.nitroCapacity);
  }
}
