import { damp } from './math';
import type { Quality } from './types';

export const QUALITY_ORDER: Quality[] = ['low', 'medium', 'high', 'ultra'];

const SLOW_FRAME = 1 / 36, FAST_FRAME = 1 / 50;
/** Seconds to ignore after loading or a change, while shaders and buffers settle. */
const GRACE = 3;
const SLOW_FOR = 3, FAST_FOR = 20, JUDGE_AFTER = 2;

/** Picks a quality level the machine can hold, between low and what the player chose. */
export class QualityGovernor {
  private grace = GRACE;
  private average = 0;
  private slow = 0;
  private fast = 0;
  /** A step down that still has to prove it helped. */
  private trial: { from: Quality; before: number; time: number } | null = null;
  /** Lower quality made no difference, so graphics are not what limits the frame rate. */
  private futile = false;
  private climbedTo: Quality | null = null;
  private tooHeavy: Quality | null = null;
  private chosen: Quality | null = null;

  /** Call when a race starts: the first seconds say nothing about the frame rate. */
  settle(): void {
    this.grace = GRACE;
    this.average = this.slow = this.fast = 0;
    this.trial = null;
  }

  /** Feed one frame. Returns the level to switch to, or null to stay. */
  frame(raw: number, current: Quality, chosen: Quality): Quality | null {
    if (chosen !== this.chosen) {
      this.chosen = chosen;
      this.futile = false;
      this.climbedTo = this.tooHeavy = null;
      this.settle();
    }
    // A single huge gap is a tab switch or a debugger, not a slow GPU.
    if (raw > 0.4) return null;
    if (this.grace > 0) { this.grace -= raw; return null; }
    this.average = this.average ? damp(this.average, raw, 1.5, raw) : raw;

    if (this.trial && (this.trial.time += raw) >= JUDGE_AFTER) {
      const { from, before } = this.trial, helped = this.average < before * 0.9;
      this.trial = null;
      if (!helped) {
        this.futile = true;
        return this.change(from);
      }
    }
    if (this.trial) return null;

    const i = QUALITY_ORDER.indexOf(current);
    this.slow = Math.max(0, this.slow + (raw > SLOW_FRAME ? raw : -raw * 0.7));
    if (this.slow >= SLOW_FOR && i > 0 && !this.futile) {
      if (this.climbedTo === current) this.tooHeavy = current;
      const before = this.average, next = this.change(QUALITY_ORDER[i - 1]);
      this.trial = { from: current, before, time: 0 };
      return next;
    }
    this.fast = this.average < FAST_FRAME ? this.fast + raw : 0;
    if (this.fast >= FAST_FOR && i < QUALITY_ORDER.indexOf(chosen) && QUALITY_ORDER[i + 1] !== this.tooHeavy) {
      this.climbedTo = QUALITY_ORDER[i + 1];
      return this.change(this.climbedTo);
    }
    return null;
  }

  private change(to: Quality): Quality {
    this.settle();
    return to;
  }
}
