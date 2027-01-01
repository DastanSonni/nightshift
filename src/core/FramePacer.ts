/** Half of this is still at least 59 pictures a second. */
const QUICKEST_TICK = 1 / 118, LOOK_AT = 90, HOLD = 10;

/**
 * Keeps an even rhythm on fast screens. At 144 Hz a picture that takes 14 ms comes now after 5 ms, now after 28: the
 * average is fine and the motion still stutters. Every second tick of the screen, 72 a second, looks smoother than that.
 * Screens of 60 to 100 Hz are left alone, half of those would be too few.
 */
export class FramePacer {
  private tick = 0;
  private gaps: number[] = [];
  private even = false;
  private odd = false;
  private since = 0;
  private hold = HOLD;

  get halved(): boolean { return this.even; }

  /** Call on every tick of the screen, seconds. @returns whether to let this one pass without drawing */
  skip(now: number): boolean {
    const gap = now - this.tick;
    this.tick = now;
    if (gap <= 0 || gap > 0.4) { this.gaps.length = 0; return false; }
    this.since += gap;
    if (this.even) {
      // Look now and then whether the machine has room for every tick after all.
      if (this.since > this.hold) { this.even = false; this.since = 0; this.hold = Math.min(160, this.hold * 2); this.gaps.length = 0; return false; }
      // A late tick has already used up the pause.
      this.odd = gap < QUICKEST_TICK * 1.5 && !this.odd;
      return this.odd;
    }
    this.gaps.push(gap);
    if (this.gaps.length < LOOK_AT) return false;
    const sorted = [...this.gaps].sort((a, b) => a - b), screen = sorted[Math.floor(LOOK_AT * 0.1)], mean = sorted.reduce((a, b) => a + b, 0) / LOOK_AT;
    this.gaps.length = 0;
    if (screen < QUICKEST_TICK && mean > screen * 1.35) { this.even = true; this.odd = false; this.since = 0; } else if (this.since > 30) this.hold = HOLD;
    return false;
  }
}
