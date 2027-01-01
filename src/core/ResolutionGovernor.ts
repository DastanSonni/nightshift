import { damp } from './math';

/** Below about three quarters the picture turns to mush; past that point effects have to go instead. */
// The first step has to be big enough to show in the frame time, or it is taken for useless.
const STEPS = [1, 0.87, 0.78];
const SLOW_FRAME = 1 / 54, FAST_FRAME = 1 / 59;
const SLOW_FOR = 1.2, FAST_FOR = 8, JUDGE_AFTER = 1.2, GRACE = 1;

/**
 * Trades sharpness for frame rate, a little at a time and long before whole effects have to go.
 * On screens and in scenes where fewer pixels make no difference it puts the picture back and stays out of the way.
 */
export class ResolutionGovernor {
  private step = 0;
  private grace = GRACE;
  private average = 0;
  private slow = 0;
  private fast = 0;
  private trial: { before: number; time: number } | null = null;
  private futile = false;
  /** Seconds a step up has to wait; doubles each time one had to be taken back. */
  private patience = FAST_FOR;
  private climbed = 0;

  get scale(): number { return STEPS[this.step]; }
  /** Nothing more to win here; the next move belongs to the quality level. */
  get exhausted(): boolean { return this.futile || this.step === STEPS.length - 1; }

  reset(): void {
    this.step = 0;
    this.futile = false;
    this.patience = FAST_FOR;
    this.settle();
  }
  settle(): void {
    this.grace = GRACE;
    this.average = this.slow = this.fast = 0;
    this.trial = null;
  }

  /** Feed one frame. @returns the resolution to draw at, 1 is full */
  frame(raw: number): number {
    if (raw > 0.4) return this.scale;
    if (this.grace > 0) { this.grace -= raw; return this.scale; }
    this.average = this.average ? damp(this.average, raw, 2.5, raw) : raw;
    this.climbed = Math.max(0, this.climbed - raw);
    if (this.trial) {
      if ((this.trial.time += raw) < JUDGE_AFTER) return this.scale;
      const helped = this.average < this.trial.before * 0.965;
      this.trial = null;
      if (!helped) { this.futile = true; return this.move(-1); }
    }
    this.slow = this.average > SLOW_FRAME ? this.slow + raw : 0;
    this.fast = this.average < FAST_FRAME ? this.fast + raw : 0;
    if (this.slow > SLOW_FOR && !this.exhausted) {
      if (this.climbed > 0) this.patience = Math.min(120, this.patience * 2);
      const before = this.average;
      this.move(1);
      this.trial = { before, time: 0 };
    } else if (this.fast > this.patience && this.step > 0) {
      this.climbed = 6;
      this.move(-1);
    }
    return this.scale;
  }

  private move(by: number): number {
    this.step = Math.min(STEPS.length - 1, Math.max(0, this.step + by));
    this.settle();
    return this.scale;
  }
}
