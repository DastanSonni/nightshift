import { clamp } from '../core/math';

const DRAIN = 26;
const MIN_TO_START = 6;

export class NitroSystem {
  amount: number;
  active = false;
  /** Nothing refills the tank. */
  sealed = false;
  private locked = false;

  constructor(readonly capacity: number) {
    this.amount = capacity * 0.5;
  }

  get level(): number { return this.amount / this.capacity; }

  add(units: number): void { if (!this.sealed) this.amount = clamp(this.amount + units, 0, this.capacity); }

  /** Returns whether nitro may flow this step. Once empty, the button has to be released first. */
  update(dt: number, wanted: boolean): boolean {
    if (!wanted) this.locked = false;
    this.active = wanted && !this.locked && this.amount > (this.active ? 0 : MIN_TO_START);
    if (this.active) {
      this.amount = Math.max(0, this.amount - DRAIN * dt);
      if (this.amount === 0) { this.active = false; this.locked = true; }
    }
    return this.active;
  }
}
