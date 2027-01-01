import { approach, clamp } from './math';
import type { Controls } from './types';

/** What the fingers ask for: pedals 0..1, steer -1..1. */
export interface Keys { gas?: number; brake?: number; steer?: number; hand?: boolean; nitro?: boolean }

/** Keys are all-or-nothing, so ramp them: quicker back to centre than out, slower at speed. */
export function rampSteer(from: number, to: number, speed: number, sensitivity: number, dt: number): number {
  const rate = to === 0 ? 7.5 : Math.sign(to) !== Math.sign(from) ? 16 : 5.4 - clamp(speed / 70, 0, 1) * 2;
  return approach(from, to, rate * sensitivity * dt);
}

/** Nitro presses the gas as well, unless the driver is braking. */
export function rampPedals(c: Controls, gas: number, brake: number, nitro: boolean, dt: number): void {
  if (nitro && brake < 0.1) gas = 1;
  c.nitro = nitro;
  c.throttle = approach(c.throttle, gas, (gas > c.throttle ? 6 : 10) * dt);
  c.brake = approach(c.brake, brake, (brake > c.brake ? 6 : 12) * dt);
}

/** One step of a driver on a keyboard, exactly as the game feels it. */
export function pressKeys(c: Controls, keys: Keys, speed: number, dt: number): void {
  c.steer = rampSteer(c.steer, keys.steer ?? 0, speed, 1, dt);
  rampPedals(c, keys.gas ?? 0, keys.brake ?? 0, !!keys.nitro, dt);
  c.handbrake = !!keys.hand;
}
