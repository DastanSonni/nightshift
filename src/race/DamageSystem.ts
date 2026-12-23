import { Vector3 } from 'three';
import { clamp01 } from '../core/math';
import type { GameSettings } from '../core/types';
import type { VehicleModifiers } from '../vehicle/VehiclePhysics';

export interface Hit {
  /** Contact point in the car's own frame. */
  point: Vector3;
  /** Change of speed caused by the impact, m/s. */
  strength: number;
}

/** Accumulates impacts per side of the car and turns them into worse handling. */
export class DamageSystem {
  front = 0; rear = 0; left = 0; right = 0;
  mode: GameSettings['damage'] = 'full';
  /** Impacts since the last render frame; the model consumes these to dent itself. */
  readonly pending: Hit[] = [];

  constructor(private readonly halfLength: number, private readonly halfWidth: number) {}

  get total(): number { return clamp01((this.front + this.rear + this.left + this.right) / 2.6); }
  get wrecked(): boolean { return this.mode === 'full' && this.total >= 1; }

  hit(point: Vector3, strength: number): void {
    if (this.mode === 'off' || strength < 2.2) return;
    const amount = Math.min(0.4, ((strength - 1.8) / 34) ** 1.15);
    const z = point.z / this.halfLength, x = point.x / this.halfWidth;
    if (Math.abs(z) > Math.abs(x) * 0.9) {
      if (z < 0) this.front = clamp01(this.front + amount); else this.rear = clamp01(this.rear + amount);
    } else if (x < 0) this.left = clamp01(this.left + amount);
    else this.right = clamp01(this.right + amount);
    if (this.pending.length < 8) this.pending.push({ point: point.clone(), strength });
  }

  apply(mods: VehicleModifiers): void {
    const on = this.mode === 'full' ? 1 : 0;
    mods.power = 1 - 0.3 * this.front * on - 0.08 * this.rear * on;
    mods.steering = 1 - 0.28 * Math.max(this.front, this.left, this.right) * on;
    mods.grip = 1 - 0.12 * this.total * on;
    mods.pull = (this.right - this.left) * 0.16 * on;
  }

  repair(): void {
    this.front = this.rear = this.left = this.right = 0;
    this.pending.length = 0;
  }
}
