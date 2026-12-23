import { Quaternion, Vector3 } from 'three';
import { clamp, lerp } from '../core/math';
import type { CarId } from '../core/types';
import { CAR_ORDER } from '../data/cars';

export const GHOST_RATE = 15;
/** Laps longer than this are not worth racing against, samples. */
export const MAX_SAMPLES = GHOST_RATE * 300;
/** Values per sample: x, y, z, distance along the lap, and a quaternion. */
const ROW = 8;
const CM = 100;
/** Two samples further apart than this mean the car was put back on the road, m. */
const JUMP = 9;

/** What is written to storage: centimetre steps between samples, so two bytes a value are enough. */
export interface StoredGhost { v: 1; car: CarId; time: number; from: number[]; data: string }

/** One recorded lap. Sample `i` was taken `i / GHOST_RATE` seconds in; the last one is the finish line. */
export class GhostLap {
  readonly count: number;
  /** Furthest distance reached by each sample, so that it never runs backwards. */
  private readonly reached: Float32Array;
  private readonly a = new Vector3();
  private readonly b = new Vector3();
  private readonly va = new Vector3();
  private readonly vb = new Vector3();
  private readonly q = new Quaternion();

  constructor(readonly car: CarId, readonly time: number, private readonly rows: Float32Array) {
    this.count = rows.length / ROW;
    this.reached = new Float32Array(this.count);
    let far = -Infinity;
    for (let i = 0; i < this.count; i++) this.reached[i] = far = Math.max(far, rows[i * ROW + 3]);
  }

  private timeOf(i: number): number { return i >= this.count - 1 ? this.time : i / GHOST_RATE; }
  private at(i: number, out: Vector3): Vector3 { return out.fromArray(this.rows, i * ROW); }
  private apart(i: number, j: number): number {
    const { rows } = this, a = i * ROW, b = j * ROW;
    return Math.hypot(rows[a] - rows[b], rows[a + 1] - rows[b + 1], rows[a + 2] - rows[b + 2]);
  }

  private velocity(i: number, out: Vector3): Vector3 {
    const from = i > 0 && this.apart(i, i - 1) < JUMP ? i - 1 : i, to = i < this.count - 1 && this.apart(i, i + 1) < JUMP ? i + 1 : i;
    if (from === to) return out.set(0, 0, 0);
    this.at(to, out);
    const k = from * ROW, { rows } = this;
    out.x -= rows[k]; out.y -= rows[k + 1]; out.z -= rows[k + 2];
    return out.divideScalar(Math.max(this.timeOf(to) - this.timeOf(from), 1e-3));
  }

  /** Where the car was `t` seconds into the lap. Returns its speed, m/s. */
  pose(t: number, position: Vector3, rotation: Quaternion): number {
    const i = clamp(Math.floor(t * GHOST_RATE), 0, this.count - 2), j = i + 1, t0 = this.timeOf(i), h = Math.max(this.timeOf(j) - t0, 1e-3);
    const jump = this.apart(i, j) >= JUMP, k = jump ? 0 : clamp((t - t0) / h, 0, 1), k2 = k * k, k3 = k2 * k;
    this.at(i, this.a); this.at(j, this.b);
    this.velocity(i, this.va); this.velocity(j, this.vb);
    position.copy(this.a).multiplyScalar(2 * k3 - 3 * k2 + 1).addScaledVector(this.va, (k3 - 2 * k2 + k) * h)
      .addScaledVector(this.b, 3 * k2 - 2 * k3).addScaledVector(this.vb, (k3 - k2) * h);
    rotation.fromArray(this.rows, i * ROW + 4).slerp(this.q.fromArray(this.rows, j * ROW + 4), k);
    return lerp(this.va.length(), this.vb.length(), k);
  }

  /** Seconds into the lap at which this car first got `distance` metres along it. */
  timeAt(distance: number): number {
    const { reached } = this;
    let lo = 0, hi = this.count - 1;
    if (distance <= reached[0]) return 0;
    if (distance >= reached[hi]) return this.time;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (reached[mid] < distance) lo = mid; else hi = mid;
    }
    return lerp(this.timeOf(lo), this.timeOf(hi), clamp((distance - reached[lo]) / Math.max(reached[hi] - reached[lo], 1e-4), 0, 1));
  }

  encode(): StoredGhost {
    const { rows, count } = this, out = new Int16Array(count * ROW), from = [0, 1, 2, 3].map((k) => Math.round(rows[k] * CM)), last = [...from];
    for (let i = 0; i < count; i++) {
      for (let k = 0; k < 4; k++) {
        // Differences of rounded values: the error never adds up.
        const now = Math.round(rows[i * ROW + k] * CM);
        out[i * ROW + k] = clamp(now - last[k], -32767, 32767);
        last[k] = now;
      }
      for (let k = 4; k < ROW; k++) out[i * ROW + k] = Math.round(rows[i * ROW + k] * 32767);
    }
    const bytes = new Uint8Array(out.buffer);
    let text = '';
    for (let i = 0; i < bytes.length; i += 4096) text += String.fromCharCode(...bytes.subarray(i, i + 4096));
    return { v: 1, car: this.car, time: this.time, from, data: btoa(text) };
  }

  /** Returns null for anything that is not a complete, sensible lap. */
  static decode(saved: unknown): GhostLap | null {
    const s = saved as StoredGhost | null;
    if (!s || s.v !== 1 || !CAR_ORDER.includes(s.car) || typeof s.time !== 'number' || !(s.time > 0) || typeof s.data !== 'string') return null;
    if (!Array.isArray(s.from) || s.from.length !== 4 || !s.from.every((n) => Number.isFinite(n))) return null;
    let text: string;
    try { text = atob(s.data); } catch { return null; }
    const count = text.length / (ROW * 2), expected = Math.ceil(s.time * GHOST_RATE - 1e-6) + 1;
    if (!Number.isInteger(count) || count < 2 || count > MAX_SAMPLES + 2 || Math.abs(count - expected) > 1) return null;
    const packed = new Int16Array(Uint8Array.from(text, (c) => c.charCodeAt(0)).buffer), rows = new Float32Array(packed.length), sum = [...s.from], q = new Quaternion();
    for (let i = 0; i < count; i++) {
      for (let k = 0; k < 4; k++) rows[i * ROW + k] = (sum[k] += packed[i * ROW + k]) / CM;
      q.fromArray(packed, i * ROW + 4);
      if (q.lengthSq() === 0) return null;
      q.normalize().toArray(rows, i * ROW + 4);
    }
    return new GhostLap(s.car, s.time, rows);
  }
}
