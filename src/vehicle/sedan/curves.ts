import { clamp, lerp } from '../../core/math';

export type Knots = [number, number][];
export type Pt = [number, number];
/** Corner of an outline: x, y and how far the rounding reaches along each edge, m. */
export type Corner = [number, number, number?];

const SAMPLES = 420;

/** A smooth curve through knots. Sampled once and softened, so that highlights run along it without kinks. */
export class Curve {
  private readonly v: Float64Array;
  private readonly a: number;
  private readonly k: number;

  constructor(knots: Knots, a: number, b: number, soften = 5) {
    this.a = a;
    this.k = (SAMPLES - 1) / (b - a);
    let v = new Float64Array(SAMPLES), i = 0;
    const n = knots.length, slope = (j: number) => {
      if (j <= 0 || j >= n - 1) return 0;
      const d0 = (knots[j][1] - knots[j - 1][1]) / (knots[j][0] - knots[j - 1][0]), d1 = (knots[j + 1][1] - knots[j][1]) / (knots[j + 1][0] - knots[j][0]);
      // Harmonic mean: never overshoots a knot.
      return d0 * d1 <= 0 ? 0 : (2 * d0 * d1) / (d0 + d1);
    };
    for (let s = 0; s < SAMPLES; s++) {
      const x = lerp(a, b, s / (SAMPLES - 1));
      while (i < n - 2 && x > knots[i + 1][0]) i++;
      const [x0, y0] = knots[i], [x1, y1] = knots[Math.min(i + 1, n - 1)], h = x1 - x0 || 1, t = clamp((x - x0) / h, 0, 1), t2 = t * t, t3 = t2 * t;
      const m0 = i === 0 ? (y1 - y0) / h : slope(i), m1 = i === n - 2 ? (y1 - y0) / h : slope(i + 1);
      v[s] = (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * h * m0 + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * h * m1;
    }
    for (let p = 0; p < soften; p++) {
      const w = v.slice();
      for (let s = 1; s < SAMPLES - 1; s++) w[s] = (v[s - 1] + 2 * v[s] + v[s + 1]) / 4;
      v = w;
    }
    this.v = v;
  }

  at(x: number): number {
    const f = clamp((x - this.a) * this.k, 0, SAMPLES - 1.0001), i = Math.floor(f), t = f - i, v = this.v;
    const p0 = v[i > 0 ? i - 1 : 0], p1 = v[i], p2 = v[i + 1], p3 = v[i + 2 < SAMPLES ? i + 2 : SAMPLES - 1];
    return p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
  }
}

/** Closed outline with rounded corners, as a dense polygon. */
export function outline(corners: Corner[], step = 0.02): Pt[] {
  const n = corners.length, raw: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const [x, y, r = 0] = corners[i], a = corners[(i + n - 1) % n], b = corners[(i + 1) % n];
    const la = Math.hypot(a[0] - x, a[1] - y), lb = Math.hypot(b[0] - x, b[1] - y), ra = Math.min(r, la * 0.49), rb = Math.min(r, lb * 0.49);
    if (r <= 0) { raw.push([x, y]); continue; }
    const p: Pt = [x + ((a[0] - x) / la) * ra, y + ((a[1] - y) / la) * ra], q: Pt = [x + ((b[0] - x) / lb) * rb, y + ((b[1] - y) / lb) * rb];
    for (let k = 0; k <= 7; k++) {
      const t = k / 7, u = 1 - t;
      raw.push([u * u * p[0] + 2 * u * t * x + t * t * q[0], u * u * p[1] + 2 * u * t * y + t * t * q[1]]);
    }
  }
  const out: Pt[] = [];
  raw.forEach((p, i) => {
    const q = raw[(i + 1) % raw.length], d = Math.hypot(q[0] - p[0], q[1] - p[1]), k = Math.max(1, Math.ceil(d / step));
    if (d < 1e-5) return;
    for (let j = 0; j < k; j++) out.push([lerp(p[0], q[0], j / k), lerp(p[1], q[1], j / k)]);
  });
  return out;
}

export const ellipse = (x: number, y: number, rx: number, ry = rx, n = 36): Pt[] => Array.from({ length: n }, (_, i) => [x + Math.cos((i / n) * Math.PI * 2) * rx, y + Math.sin((i / n) * Math.PI * 2) * ry]);
export const flip = (pts: Pt[]): Pt[] => pts.map(([x, y]) => [-x, y] as Pt).reverse();

/** The part of a closed outline where `side`, linear in x and y, is negative. */
export function clip(poly: Pt[], side: (x: number, y: number) => number): Pt[] {
  return poly.flatMap((p, i) => {
    const q = poly[(i + 1) % poly.length], a = side(...p), b = side(...q), t = a / (a - b);
    return [...(a < 0 ? [p] : []), ...(a < 0 !== b < 0 ? [[lerp(p[0], q[0], t), lerp(p[1], q[1], t)] as Pt] : [])];
  });
}

/** Smooth open line through points. */
export function through(pts: Pt[], per = 8): Pt[] {
  if (pts.length < 3) return pts;
  const out: Pt[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let k = 0; k < per; k++) {
      const t = k / per;
      out.push([0, 1].map((c) => p1[c] + 0.5 * t * (p2[c] - p0[c] + t * (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c] + t * (3 * (p1[c] - p2[c]) + p3[c] - p0[c])))) as Pt);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** Signed distance to a closed polygon, negative inside. */
export function inside(poly: Pt[]): (x: number, y: number) => number {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of poly) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  return (x, y) => {
    const far = Math.max(x0 - x, x - x1, y0 - y, y - y1);
    if (far > 0.15) return far;
    let d = Infinity, within = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [ax, ay] = poly[i], [bx, by] = poly[j], ex = bx - ax, ey = by - ay, wx = x - ax, wy = y - ay;
      const t = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey || 1), 0, 1), dx = wx - ex * t, dy = wy - ey * t;
      d = Math.min(d, dx * dx + dy * dy);
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) within = !within;
    }
    return within ? -Math.sqrt(d) : Math.sqrt(d);
  };
}

/** Corners of an upright rectangle with rounded corners. */
export const box = (x0: number, y0: number, x1: number, y1: number, r = 0.01): Corner[] => [[x0, y1, r], [x1, y1, r], [x1, y0, r], [x0, y0, r]];
