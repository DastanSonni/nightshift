import type { CarSetup, PerfPart, VehicleSpec } from '../core/types';
import { PERF_PARTS } from '../data/parts';

export const MAX_STAGE = 3;

/** Applies a setup to a car's factory numbers. The result is what the physics engine receives. */
export function tunedSpec(base: VehicleSpec, setup: CarSetup): VehicleSpec {
  const p = setup.perf, v = setup.visual, s = { ...base, drift: { ...base.drift } };
  s.enginePower *= (1 + 0.09 * p.engine) * (1 + 0.07 * p.turbo);
  s.torque *= (1 + 0.08 * p.engine) * (1 + 0.04 * p.turbo);
  s.maxSpeed *= 1 + 0.032 * p.turbo + 0.012 * p.engine;
  s.finalDrive *= setup.gearing.final;
  s.firstGear *= setup.gearing.first;
  // Electronics never let the tyres work right at their best, so they cost some of the launch.
  const more = (1 - s.traction) * setup.gearing.traction;
  s.traction += more;
  s.driveGrip *= 1 - 0.16 * more;
  s.shiftTime *= 0.76 ** p.gearbox;
  s.acceleration *= 1 + 0.035 * p.gearbox;
  s.suspensionStiffness *= 1 + 0.09 * p.suspension;
  s.steeringSensitivity *= 1 + 0.05 * p.suspension;
  s.drift.countersteer *= 1 + 0.05 * p.suspension;
  s.drift.rotationResistance *= 1 - 0.03 * p.suspension;
  s.brakePower *= 1 + 0.09 * p.brakes;
  s.drift.handbrake *= 1 + 0.03 * p.brakes;
  s.grip *= 1 + 0.042 * p.tires;
  s.nitroCapacity *= 1 + 0.2 * p.nitro;
  s.nitroPower *= 1 + 0.12 * p.nitro;
  // Body parts matter too: aero adds grip, a lower car rolls less but rides harder.
  s.grip *= 1 + [0, 0.002, 0.005, 0.014, 0.003, 0.009, 0.014][v.spoiler] + [0, 0.004, 0.01, 0.005, 0.01][v.frontBumper] + [0, 0.003, 0.009, 0.004, 0.009][v.rearBumper] + [0, 0.001, 0.001, 0.002][v.skirts];
  s.enginePower *= 1 + [0, 0.006, 0.012, 0.016][v.exhaust];
  s.rideHeight -= (v.lowering - 0.3) * 0.045;
  s.suspensionStiffness *= 1 + (v.lowering - 0.3) * 0.14;
  return s;
}

export function partPrice(part: PerfPart, currentStage: number): number | null {
  return currentStage >= MAX_STAGE ? null : PERF_PARTS.find((p) => p.id === part)!.prices[currentStage];
}

/** What changes between two specs, in words, biggest first as the player feels it. */
export function gains(a: VehicleSpec, b: VehicleSpec): string[] {
  const out: string[] = [], n = (from: number, to: number, unit: string) => { const d = Math.round(to) - Math.round(from); if (d) out.push(`${d > 0 ? '+' : '−'}${Math.abs(d)} ${unit}`); };
  const pct = (from: number, to: number, what: string) => n(100, (to / from) * 100, what);
  n(a.enginePower * 1.36, b.enginePower * 1.36, 'hp');
  n(a.torque, b.torque, 'Nm');
  n(a.maxSpeed, b.maxSpeed, 'km/h');
  n(a.grip * 100, b.grip * 100, 'grip');
  n(a.brakePower * 10, b.brakePower * 10, 'braking');
  if (b.shiftTime < a.shiftTime) out.push(`shifts ${Math.round((a.shiftTime - b.shiftTime) * 1000)} ms quicker`);
  pct(a.acceleration, b.acceleration, '% pull');
  pct(a.steeringSensitivity, b.steeringSensitivity, '% steering response');
  n(driftRating(a), driftRating(b), 'drift');
  pct(a.nitroCapacity, b.nitroCapacity, '% nitro');
  pct(a.nitroPower, b.nitroPower, '% nitro kick');
  return out.map((s) => s.replace(' %', '%'));
}

/** How far, how freely and how cheaply a car slides, on a scale where 100 is a very willing one. */
export const driftRating = ({ drift: d }: VehicleSpec): number => d.angle * 85 + d.countersteer * 25 + (1 - d.rearGrip) * 35 - (d.rotationResistance - 1) * 25;

/** One number for comparing cars, on the same scale for every setup. */
export function rating(s: VehicleSpec): number {
  const powerToWeight = (s.enginePower * s.acceleration * 1000) / s.mass;
  return Math.round(powerToWeight * 1.1 + s.grip * 170 + s.maxSpeed * 0.55 + s.brakePower * 6 - 60);
}
