/** Small building blocks of the sound code. Nothing here allocates while it runs: it lives in the audio thread. */

/** White noise that never repeats within a race. */
export class Noise {
  private s: number;
  constructor(seed: number) { this.s = (seed * 2654435761) | 1; }
  /** -1..1 */
  next(): number { let s = this.s; s ^= s << 13; s ^= s >>> 17; s ^= s << 5; this.s = s; return s / 2147483648; }
}

/** Second-order filter, as in the audio cookbook by R. Bristow-Johnson. */
export class Biquad {
  private b0 = 1; private b1 = 0; private b2 = 0; private a1 = 0; private a2 = 0;
  private z1 = 0; private z2 = 0;
  constructor(private readonly type: 'peak' | 'low' | 'high' | 'band', freq: number, private readonly q: number, private readonly sr: number, private readonly db = 0) { this.tune(freq); }
  tune(freq: number): void {
    const w = (2 * Math.PI * Math.min(freq, this.sr * 0.45)) / this.sr, c = Math.cos(w), al = Math.sin(w) / (2 * this.q), A = 10 ** (this.db / 40);
    const a0 = this.type === 'peak' ? 1 + al / A : 1 + al;
    this.a1 = (-2 * c) / a0;
    this.a2 = (this.type === 'peak' ? 1 - al / A : 1 - al) / a0;
    if (this.type === 'peak') { this.b0 = (1 + al * A) / a0; this.b1 = this.a1; this.b2 = (1 - al * A) / a0; }
    else if (this.type === 'low') { this.b0 = this.b2 = (1 - c) / 2 / a0; this.b1 = (1 - c) / a0; }
    else if (this.type === 'high') { this.b0 = this.b2 = (1 + c) / 2 / a0; this.b1 = -(1 + c) / a0; }
    else { this.b0 = al / a0; this.b1 = 0; this.b2 = -al / a0; }
  }
  run(x: number): number {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }
}

/** A pipe open at the far end: the pulse comes back upside down and a little duller. */
export class Pipe {
  private readonly line: Float32Array;
  private i = 0;
  private dull = 0;
  /** @param length metres */
  constructor(length: number, private readonly back: number, sr: number) { this.line = new Float32Array(Math.max(2, Math.round((2 * length * sr) / GAS))); }
  run(x: number): number {
    const { line, i } = this;
    this.dull += (line[i] - this.dull) * 0.45;
    const y = x - this.back * this.dull;
    line[i] = y;
    this.i = i + 1 === line.length ? 0 : i + 1;
    return y;
  }
}
/** Speed of sound in hot exhaust gas, m/s. */
const GAS = 520;

/** How far a one-pole smoother moves per sample to settle in this many seconds. */
export const ease = (seconds: number, sr: number): number => 1 - Math.exp(-1 / (seconds * sr));

/** Close to tanh at a fraction of the cost. */
export const soft = (x: number): number => (x > 3 ? 1 : x < -3 ? -1 : (x * (27 + x * x)) / (27 + 9 * x * x));
