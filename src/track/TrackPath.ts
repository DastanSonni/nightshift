import { CatmullRomCurve3, Vector3 } from 'three';
import { clamp, lerp, smoothstep, wrap } from '../core/math';
import type { Corner, TrackDef } from '../data/tracks';

export interface Projection {
  index: number;
  /** Distance along the lap, m. */
  s: number;
  /** Signed distance from the centre line, right is positive. */
  lat: number;
  /** Road height at that point. */
  y: number;
}

/** Straight streets joined by circular fillets, as a dense point list. */
function filletPolyline(corners: Corner[]): Vector3[] {
  const out: Vector3[] = [];
  const n = corners.length;
  for (let i = 0; i < n; i++) {
    const p = new Vector3(corners[i][0], 0, corners[i][1]);
    const a = new Vector3(corners[(i + n - 1) % n][0], 0, corners[(i + n - 1) % n][1]).sub(p).normalize();
    const b = new Vector3(corners[(i + 1) % n][0], 0, corners[(i + 1) % n][1]).sub(p).normalize();
    const half = Math.acos(clamp(a.dot(b), -1, 1)) / 2;
    const r = corners[i][2];
    const cut = r / Math.tan(half);
    const centre = p.clone().add(a.clone().add(b).normalize().multiplyScalar(r / Math.sin(half)));
    const from = p.clone().addScaledVector(a, cut).sub(centre);
    const to = p.clone().addScaledVector(b, cut).sub(centre);
    const sweep = Math.acos(clamp(from.dot(to) / (r * r), -1, 1));
    const steps = Math.max(4, Math.ceil((sweep * r) / 5));
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const w1 = Math.sin((1 - t) * sweep) / Math.sin(sweep), w2 = Math.sin(t * sweep) / Math.sin(sweep);
      out.push(centre.clone().addScaledVector(from, w1).addScaledVector(to, w2));
    }
  }
  // Fill the straights so Catmull-Rom has nothing to overshoot on.
  const dense: Vector3[] = [];
  for (let i = 0; i < out.length; i++) {
    const a = out[i], b = out[(i + 1) % out.length];
    const d = a.distanceTo(b), k = Math.max(1, Math.round(d / 12));
    for (let j = 0; j < k; j++) dense.push(a.clone().lerp(b, j / k));
  }
  return dense;
}

/** The sampled centre line: positions, frames, curvature, racing line, and projection onto it. */
export class TrackPath {
  readonly count: number;
  readonly length: number;
  readonly step: number;
  readonly px: Float32Array; readonly py: Float32Array; readonly pz: Float32Array;
  /** Horizontal unit tangent. */
  readonly tx: Float32Array; readonly tz: Float32Array;
  /** Rise per metre. */
  readonly slope: Float32Array;
  /** Signed curvature, positive turns right. */
  readonly curvature: Float32Array;
  /** Rise per metre towards the right edge: how far the road is banked. */
  readonly bank: Float32Array;
  readonly raceLine: Float32Array;
  readonly lineCurvature: Float32Array;
  readonly halfWidth: number;
  readonly wall: number;

  constructor(readonly def: TrackDef) {
    this.halfWidth = def.halfWidth;
    this.wall = def.halfWidth + def.shoulder;
    const pts = def.corners ? filletPolyline(def.corners) : def.spline!.map((p) => new Vector3(...p));
    const curve = new CatmullRomCurve3(pts, true, 'centripetal');
    curve.arcLengthDivisions = 4000;
    const total = curve.getLength();
    const n = (this.count = Math.round(total / 3));
    const f = () => new Float32Array(n);
    this.px = f(); this.py = f(); this.pz = f(); this.tx = f(); this.tz = f();
    this.slope = f(); this.curvature = f(); this.bank = f(); this.raceLine = f(); this.lineCurvature = f();
    const v = new Vector3();
    for (let i = 0; i < n; i++) {
      curve.getPointAt(wrap(i / n + def.startAt, 1), v);
      this.px[i] = v.x; this.pz[i] = v.z; this.py[i] = v.y + this.raisedHeight(i / n);
    }
    this.smooth(this.py, def.flat ? 2 : 8);
    let len = 0;
    for (let i = 0; i < n; i++) len += Math.hypot(this.px[(i + 1) % n] - this.px[i], this.pz[(i + 1) % n] - this.pz[i]);
    this.length = len;
    this.step = len / n;
    for (let i = 0; i < n; i++) {
      const a = (i + n - 1) % n, b = (i + 1) % n;
      const dx = this.px[b] - this.px[a], dz = this.pz[b] - this.pz[a], d = Math.hypot(dx, dz);
      this.tx[i] = dx / d; this.tz[i] = dz / d;
      this.slope[i] = (this.py[b] - this.py[a]) / d;
    }
    for (let i = 0; i < n; i++) {
      const a = (i + n - 1) % n, b = (i + 1) % n;
      this.curvature[i] = (this.tx[a] * this.tz[b] - this.tz[a] * this.tx[b]) / (2 * this.step);
    }
    this.smooth(this.curvature, 2);
    if (def.banking) this.tilt(def.banking);
    this.buildRaceLine();
  }

  /** Height of the road surface at a sample, `lat` metres right of the centre line. */
  heightAt(i: number, lat: number): number { return this.py[i] + this.bank[i] * lat; }

  /** Lean the road into its corners, steepest where it turns hardest. The inner edge stays on the ground. */
  private tilt(degrees: number): void {
    const n = this.count, reach = 14;
    let most = 0;
    for (let i = 0; i < n; i++) most = Math.max(most, Math.abs(this.curvature[i]));
    for (let i = 0; i < n; i++) this.bank[i] = -Math.sign(this.curvature[i]) * Math.tan((degrees * Math.PI) / 180) * Math.sqrt(Math.abs(this.curvature[i]) / most);
    // The lean comes in over some eighty metres, or the road would have a step in it.
    for (let pass = 0; pass < 3; pass++) {
      const src = this.bank.slice();
      for (let i = 0; i < n; i++) { let sum = 0; for (let k = -reach; k <= reach; k++) sum += src[wrap(i + k, n)]; this.bank[i] = sum / (reach * 2 + 1); }
    }
    for (let i = 0; i < n; i++) this.py[i] += Math.abs(this.bank[i]) * (this.wall + 0.7);
  }

  private raisedHeight(t: number): number {
    let h = 0;
    for (const [a, b, height, ramp] of this.def.raised) {
      h = Math.max(h, height * Math.min(smoothstep(a - ramp, a + ramp * 0.4, t), 1 - smoothstep(b - ramp * 0.4, b + ramp, t)));
    }
    return h;
  }

  private smooth(arr: Float32Array, passes: number): void {
    const n = arr.length;
    for (let p = 0; p < passes; p++) {
      const src = arr.slice();
      for (let i = 0; i < n; i++) arr[i] = (src[(i + n - 1) % n] + src[i] * 2 + src[(i + 1) % n]) / 4;
    }
  }

  /** Relax a line inside the road edges until it is as straight as it can be. */
  private buildRaceLine(): void {
    const n = this.count, limit = this.halfWidth - 1.9, o = this.raceLine;
    const X = (i: number) => this.px[i] - this.tz[i] * o[i];
    const Z = (i: number) => this.pz[i] + this.tx[i] * o[i];
    for (const k of [10, 6, 3, 1]) {
      for (let it = 0; it < 90; it++) {
        for (let i = 0; i < n; i++) {
          const a = (i + n - k) % n, b = (i + k) % n;
          const mx = (X(a) + X(b)) / 2 - this.px[i], mz = (Z(a) + Z(b)) / 2 - this.pz[i];
          o[i] = clamp(lerp(o[i], -mx * this.tz[i] + mz * this.tx[i], 0.6), -limit, limit);
        }
      }
    }
    this.smooth(o, 4);
    const k = 3;
    for (let i = 0; i < n; i++) {
      const a = (i + n - k) % n, b = (i + k) % n;
      const ax = X(i) - X(a), az = Z(i) - Z(a), bx = X(b) - X(i), bz = Z(b) - Z(i);
      const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
      this.lineCurvature[i] = (ax * bz - az * bx) / (la * lb * ((la + lb) / 2));
    }
    this.smooth(this.lineCurvature, 3);
  }

  indexAt(s: number): number {
    return Math.floor(wrap(s, this.length) / this.step) % this.count;
  }

  /** World position at a distance along the lap and a lateral offset. */
  pointAt(s: number, lat: number, out: { x: number; y: number; z: number }): void {
    const f = wrap(s, this.length) / this.step;
    const i = Math.floor(f) % this.count, j = (i + 1) % this.count, t = f - Math.floor(f);
    const tx = lerp(this.tx[i], this.tx[j], t), tz = lerp(this.tz[i], this.tz[j], t);
    out.x = lerp(this.px[i], this.px[j], t) - tz * lat;
    out.y = lerp(this.heightAt(i, lat), this.heightAt(j, lat), t);
    out.z = lerp(this.pz[i], this.pz[j], t) + tx * lat;
  }

  /** Yaw (about +Y, forward is -Z) that points along the road. */
  headingAt(s: number): number {
    const i = this.indexAt(s);
    return Math.atan2(-this.tx[i], -this.tz[i]);
  }

  inRange(s: number, ranges: [number, number, ...number[]][]): boolean {
    const t = wrap(s, this.length) / this.length;
    return ranges.some((r) => t >= r[0] && t <= r[1]);
  }

  hasWall(index: number, side: -1 | 1): boolean {
    const t = index / this.count;
    return !this.def.openEdges.some((r) => r[2] === side && t >= r[0] && t <= r[1]);
  }

  /** Project onto the road. Pass the last index to search locally; a negative hint searches everywhere. */
  project(x: number, z: number, hint: number, out: Projection, window = 14): Projection {
    const n = this.count;
    let best = Infinity, bi = 0;
    const scan = (from: number, to: number, stride: number) => {
      for (let k = from; k <= to; k += stride) {
        const i = wrap(k, n), dx = x - this.px[i], dz = z - this.pz[i], d = dx * dx + dz * dz;
        if (d < best) { best = d; bi = i; }
      }
    };
    if (hint >= 0) scan(hint - window, hint + window, 1);
    if (hint < 0 || best > 45 * 45) scan(0, n - 1, 1);
    const dx = x - this.px[bi], dz = z - this.pz[bi];
    const along = dx * this.tx[bi] + dz * this.tz[bi];
    const j = along >= 0 ? (bi + 1) % n : (bi + n - 1) % n;
    const t = clamp(Math.abs(along) / this.step, 0, 1);
    const tx = lerp(this.tx[bi], this.tx[j], t), tz = lerp(this.tz[bi], this.tz[j], t);
    const cx = lerp(this.px[bi], this.px[j], t), cz = lerp(this.pz[bi], this.pz[j], t);
    out.index = bi;
    out.s = wrap(bi * this.step + clamp(along, -this.step, this.step), this.length);
    out.lat = -(x - cx) * tz + (z - cz) * tx;
    out.y = lerp(this.heightAt(bi, out.lat), this.heightAt(j, out.lat), t);
    return out;
  }
}
