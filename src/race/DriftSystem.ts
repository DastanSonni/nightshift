import { clamp, clamp01, damp } from '../core/math';
import type { VehiclePhysics } from '../vehicle/VehiclePhysics';

const LINK_TIME = 1.6;
const MAX_MULTIPLIER = 8;

export type DriftEvent = { type: 'bank'; points: number; multiplier: number } | { type: 'lost'; points: number } | { type: 'link'; multiplier: number };

/** Scores slides. Points stay unbanked, and at risk, until the car runs straight again. */
export class DriftSystem {
  /** Points already safe. */
  total = 0;
  best = 0;
  /** Points in the current chain, before the multiplier. */
  chain = 0;
  multiplier = 1;
  active = false;
  angle = 0;
  duration = 0;
  nearWall = false;
  /** Seconds left to link the next slide. */
  linkTimer = 0;
  /** 0..1, drops when the angle is sawing back and forth. */
  stability = 1;
  /** Points earned this step, before the multiplier; nitro feeds on this. */
  gained = 0;
  readonly events: DriftEvent[] = [];
  private lastAngle = 0;
  private direction = 0;
  /** Seconds spent sliding in the current direction. */
  private held = 0;

  update(dt: number, car: VehiclePhysics, wallGap: number): void {
    const v = car.planarSpeed, angle = Math.abs(car.slipAngle);
    this.gained = 0;
    this.angle = angle;
    const sliding = v > 8.5 && car.speed > 0 && angle > (this.active ? 0.17 : 0.24) && angle < 1.35 && car.grounded;
    const wobble = Math.abs(car.slipAngle - this.lastAngle) / dt;
    this.lastAngle = car.slipAngle;
    this.stability = damp(this.stability, clamp01(1.15 - wobble * 0.35), 3, dt);

    if (angle > 1.5 && v > 6) { this.lose(); return; }

    if (sliding) {
      const dir = Math.sign(car.slipAngle);
      if (!this.active) {
        this.active = true;
        this.duration = 0;
        if (this.linkTimer > 0 && this.held > 0.7) this.link();
        this.held = 0;
      } else if (dir !== this.direction && this.direction !== 0) {
        // Only a committed slide counts as a transition; sawing at the wheel does not.
        if (this.held > 0.7) this.link();
        this.held = 0;
      }
      this.direction = dir;
      this.held += dt;
      this.duration += dt;
      this.linkTimer = LINK_TIME;
      this.nearWall = wallGap < 1.7;
      const pts = 520 * clamp(angle / 0.6, 0.25, 1.5) * clamp(v / 20, 0.4, 2.2)
        * (0.55 + 0.45 * this.stability) * (1 + Math.min(this.duration, 5) * 0.12) * (this.nearWall ? 1.5 : 1);
      this.gained = pts * dt;
      this.chain += this.gained;
    } else {
      this.active = false;
      this.nearWall = false;
      if (this.linkTimer > 0) {
        this.linkTimer -= dt;
        if (this.linkTimer <= 0) this.bank();
      }
    }
  }

  private link(): void {
    if (this.chain < 150) return;
    this.multiplier = Math.min(MAX_MULTIPLIER, this.multiplier + 1);
    this.events.push({ type: 'link', multiplier: this.multiplier });
  }

  bank(): void {
    const points = Math.round(this.chain * this.multiplier);
    if (points >= 100) {
      this.total += points;
      this.best = Math.max(this.best, points);
      this.events.push({ type: 'bank', points, multiplier: this.multiplier });
    }
    this.reset();
  }

  /** A hard hit or a spin throws the chain away. */
  lose(): void {
    const points = Math.round(this.chain * this.multiplier);
    if (points >= 100) this.events.push({ type: 'lost', points });
    this.reset();
  }

  private reset(): void {
    this.chain = 0;
    this.multiplier = 1;
    this.active = false;
    this.linkTimer = 0;
    this.duration = 0;
    this.direction = 0;
    this.held = 0;
    this.nearWall = false;
  }
}
