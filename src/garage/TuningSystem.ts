import type { CarSetup, PerfPart, VehicleSpec } from '../core/types';
import { PERF_PARTS } from '../data/parts';

export const MAX_STAGE = 3;

/** Applies a setup to a car's factory numbers. The result is what the physics engine receives. */
export function tunedSpec(base: VehicleSpec, setup: CarSetup): VehicleSpec {
  const p = setup.perf, v = setup.visual, s = { ...base };
  s.enginePower *= (1 + 0.09 * p.engine) * (1 + 0.07 * p.turbo);
  s.torque *= (1 + 0.08 * p.engine) * (1 + 0.04 * p.turbo);
  s.maxSpeed *= 1 + 0.032 * p.turbo + 0.012 * p.engine;
  s.shiftTime *= 0.76 ** p.gearbox;
  s.acceleration *= 1 + 0.035 * p.gearbox;
  s.suspensionStiffness *= 1 + 0.09 * p.suspension;
  s.steeringSensitivity *= 1 + 0.05 * p.suspension;
  s.brakePower *= 1 + 0.09 * p.brakes;
  s.grip *= 1 + 0.042 * p.tires;
  s.nitroCapacity *= 1 + 0.2 * p.nitro;
  s.nitroPower *= 1 + 0.12 * p.nitro;
  // Body parts matter too: aero adds grip, a lower car rolls less but rides harder.
  s.grip *= 1 + [0, 0.002, 0.005, 0.014][v.spoiler] + [0, 0.004, 0.01][v.frontBumper] + [0, 0.003, 0.009][v.rearBumper];
  s.enginePower *= 1 + [0, 0.006, 0.012, 0.016][v.exhaust];
  s.rideHeight -= (v.lowering - 0.3) * 0.045;
  s.suspensionStiffness *= 1 + (v.lowering - 0.3) * 0.14;
  return s;
}

export function partPrice(part: PerfPart, currentStage: number): number | null {
  return currentStage >= MAX_STAGE ? null : PERF_PARTS.find((p) => p.id === part)!.prices[currentStage];
}

/** One number for comparing cars, on the same scale for every setup. */
export function rating(s: VehicleSpec): number {
  const powerToWeight = (s.enginePower * s.acceleration * 1000) / s.mass;
  return Math.round(powerToWeight * 1.1 + s.grip * 170 + s.maxSpeed * 0.55 + s.brakePower * 6 - 60);
}
