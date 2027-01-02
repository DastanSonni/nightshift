import { BufferAttribute, BufferGeometry, CylinderGeometry, LatheGeometry, SphereGeometry, TorusGeometry, Vector2 } from 'three';
import { lerp, smoothstep } from '../core/math';
import { clean, merge, place } from './geometry';
import { madeRim } from './made';

export interface WheelParts { tyre: BufferGeometry; rim: BufferGeometry; dark: BufferGeometry; disc: BufferGeometry; caliper: BufferGeometry }

const TAU = Math.PI * 2;
/** Revolve [radius, x] about the axle. */
const lathe = (pts: [number, number][], seg: number) => new LatheGeometry(pts.map((p) => new Vector2(p[0], p[1])), seg).rotateZ(-Math.PI / 2);

/** A cast spoke: rounded across, dished along its length, and free to bend round the wheel. */
function spoke(angle: number, r0: number, r1: number, x: (t: number) => number, width: (t: number) => number, thick: number, bend: (t: number) => number, seg: number): BufferGeometry {
  const pos: number[] = [], idx: number[] = [], prof = [[-1, -1], [-1, 0.25], [-0.72, 0.8], [0, 1], [0.72, 0.8], [1, 0.25], [1, -1]], m = prof.length;
  for (let i = 0; i <= seg; i++) {
    const t = i / seg, r = lerp(r0, r1, t), a = angle + bend(t), c = Math.cos(a), s = Math.sin(a), w = width(t) / 2;
    for (const [u, v] of prof) pos.push(x(t) + (v * thick) / 2, c * r - s * u * w, s * r + c * u * w);
    if (i) for (let k = 0; k < m - 1; k++) { const p = (i - 1) * m + k, q = i * m + k; idx.push(p, q, p + 1, p + 1, q, q + 1); }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Wheel parts facing +X (outer side). */
export function wheelGeometry(radius: number, width: number, style: number, fine = true): WheelParts {
  const rr = radius * 0.745, hw = width / 2, seg = fine ? 52 : 30, n = fine ? 7 : 4;
  // Tyre with a bulging wall, a rim guard and grooves round the tread.
  const tread: [number, number][] = [];
  for (const [a, b] of [[-0.66, -0.4], [-0.34, -0.06], [0.06, 0.34], [0.4, 0.66]]) tread.push([radius - 0.007, hw * (a - 0.02)], [radius, hw * a], [radius, hw * b], [radius - 0.007, hw * (b + 0.02)]);
  const wall = (s: number): [number, number][] => [[rr * 0.99, s * hw * 0.8], [rr * 1.03, s * hw * 0.93], [lerp(rr, radius, 0.35), s * hw * 1.01], [lerp(rr, radius, 0.42), s * hw * 1.0], [lerp(rr, radius, 0.7), s * hw * 0.98], [radius * 0.972, s * hw * 0.9], [radius * 0.993, s * hw * 0.78]];
  const tyre = lathe([...wall(-1), ...tread, ...wall(1).reverse()], seg);
  const barrel = lathe([[rr * 0.95, -hw * 0.85], [rr * 0.9, -hw * 0.3], [rr * 0.9, hw * 0.35], [rr * 0.965, hw * 0.72]], seg);
  const made = fine ? madeRim(style) : undefined;
  const rim: BufferGeometry[] = [lathe([[rr * 0.93, hw * 0.55], [rr * 0.955, hw * 0.84], [rr * 0.985, hw * 0.955], [rr * 1.015, hw * 0.97], [rr * 1.03, hw * 0.9], [rr * 1.02, hw * 0.8]], seg)], dark: BufferGeometry[] = [barrel];
  // Newer styles are only cast in Blender; without them the first five stand in.
  if (!made) style %= 5;
  // The face is dished: hub set back, spokes sweeping out to the lip.
  const face = (deep: number) => (t: number) => hw * lerp(0.62 - deep, 0.8, t ** 1.6);
  const straight = () => 0, r0 = radius * 0.12, end = rr * 0.965;
  let hubX = hw * 0.5;
  if (style === 0) for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU;
    rim.push(spoke(a, r0, end, face(0.16), (t) => lerp(0.07, 0.052, smoothstep(0, 0.6, t)) + 0.03 * smoothstep(0.75, 1, t), 0.03, straight, n));
    dark.push(spoke(a, r0 * 1.9, end * 0.86, (t) => face(0.16)(t) + 0.0135, () => 0.014, 0.006, straight, n));
  }
  if (style === 1) for (let i = 0; i < 12; i++) for (const s of [-1, 1]) rim.push(spoke((i / 12) * TAU, r0 * 1.1, end, face(0.05), (t) => lerp(0.016, 0.02, t), 0.022, (t) => s * 0.26 * smoothstep(0.1, 1, t), n));
  if (style === 2) for (let i = 0; i < 5; i++) for (const s of [-1, 1]) rim.push(spoke((i / 5) * TAU + s * 0.09, r0 * 0.9, end, face(0.24), (t) => lerp(0.046, 0.034, t), 0.034, (t) => s * 0.12 * t, n));
  if (style === 3) {
    hubX = hw * 0.86;
    rim.push(lathe([[radius * 0.1, hw * 0.84], [rr * 0.4, hw * 0.93], [rr * 0.66, hw * 0.9], [rr * 0.7, hw * 0.82]], seg));
    for (let i = 0; i < 20; i++) rim.push(spoke((i / 20) * TAU, rr * 0.66, end, (t) => hw * lerp(0.86, 0.82, t), () => 0.026, 0.02, (t) => 0.1 * t, 3));
  }
  if (style === 4) for (let i = 0; i < 9; i++) rim.push(spoke((i / 9) * TAU, r0 * 0.9, end, face(0.14), (t) => lerp(0.038, 0.062, t), 0.026, (t) => 0.42 * t * t + 0.08 * t, n + 2));
  rim.push(lathe([[0.001, hubX + 0.022], [radius * 0.085, hubX + 0.02], [radius * 0.1, hubX + 0.01], [radius * 0.17, hubX + 0.004], [radius * 0.19, hubX - 0.02]], 26));
  dark.push(place(new TorusGeometry(radius * 0.092, 0.0035, 6, 22), hubX + 0.016, 0, 0, 0, Math.PI / 2));
  if (fine) for (let i = 0; i < 5; i++) { const a = ((i + 0.5) / 5) * TAU; dark.push(place(new CylinderGeometry(0.0085, 0.0085, 0.014, 6), hubX + 0.008, Math.cos(a) * radius * 0.138, Math.sin(a) * radius * 0.138, 0, 0, Math.PI / 2)); }
  // Vented disc with a hat, and a caliper that hugs it.
  // The hat stays behind the hub, however narrow the wheel.
  const at = hw * 0.08, hat = Math.min(0.055, hw * 0.34), disc = [lathe([[rr * 0.38, at - 0.016], [rr * 0.8, at - 0.016], [rr * 0.8, at + 0.014], [rr * 0.42, at + 0.014], [rr * 0.4, at + hat - 0.005], [0.02, at + hat]], seg)];
  if (fine) for (let i = 0; i < 24; i++) { const a = (i / 24) * TAU, r = rr * [0.5, 0.6, 0.7][i % 3]; dark.push(place(new CylinderGeometry(0.0065, 0.0065, 0.002, 6), at + 0.0152, Math.cos(a) * r, Math.sin(a) * r, 0, 0, Math.PI / 2)); }
  const cal = clean(new SphereGeometry(0.5, 16, 12)), p = cal.getAttribute('position'), sq = (v: number, k: number) => Math.sign(v) * Math.abs(v * 2) ** k * 0.5;
  for (let i = 0; i < p.count; i++) {
    const x = sq(p.getX(i), 0.4) * hw * 0.78, across = sq(p.getY(i), 0.4) * rr * 0.36, a = sq(p.getZ(i), 0.5) * 0.95, r = rr * 0.7 + across;
    p.setXYZ(i, at + 0.01 + x, Math.sin(a) * r, -Math.cos(a) * r);
  }
  cal.computeVertexNormals();
  if (made) {
    // Cast for one size of tyre and stretched to fit; the drilled disc behind it is still drawn here.
    const fit = (g: BufferGeometry) => g.clone().scale(hw / 0.13, radius / 0.33, radius / 0.33);
    rim.splice(0, rim.length, fit(made.rim)); dark.splice(0, dark.length, ...dark.slice(-24), fit(made.dark));
  }
  return { tyre: clean(tyre), rim: merge(rim), dark: merge(dark), disc: merge(disc), caliper: clean(cal.rotateX(0.35)) };
}
