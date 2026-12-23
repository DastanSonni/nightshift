import {
  BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, ExtrudeGeometry, Float32BufferAttribute, LatheGeometry,
  Matrix4, Shape, SphereGeometry, TorusGeometry, Vector2, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clamp, lerp, smoothstep } from '../core/math';
import type { CarDims } from '../core/types';
import type { CarShape, Quad, Station } from './carShapes';

export type Axis = 'front' | 'rear' | 'left' | 'right' | 'top';

/** Keep only what our materials read, so differently built geometries can be merged. */
export function clean(g: BufferGeometry): BufferGeometry {
  const out = g.index ? g : g.clone();
  if (!out.index) out.setIndex(Array.from({ length: out.getAttribute('position').count }, (_, i) => i));
  for (const name of Object.keys(out.attributes)) if (name !== 'position' && name !== 'normal') out.deleteAttribute(name);
  out.clearGroups();
  if (!out.getAttribute('normal')) out.computeVertexNormals();
  return out;
}
export const merge = (list: BufferGeometry[]): BufferGeometry => mergeGeometries(list.map(clean), false)!;
export const place = (g: BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): BufferGeometry => {
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  return g.translate(x, y, z);
};
export const mirrorX = (g: BufferGeometry): BufferGeometry => {
  const m = clean(g.clone()).applyMatrix4(new Matrix4().makeScale(-1, 1, 1)), idx = m.index!;
  const arr = Array.from(idx.array);
  for (let i = 0; i < arr.length; i += 3) [arr[i], arr[i + 1]] = [arr[i + 1], arr[i]];
  m.setIndex(arr);
  return m;
};

function grid(points: Vector3[][], groupOf?: (u: number, v: number) => number): BufferGeometry[] {
  const nu = points.length, nv = points[0].length;
  const pos = new Float32Array(nu * nv * 3);
  points.forEach((row, u) => row.forEach((p, v) => p.toArray(pos, (u * nv + v) * 3)));
  const lists: number[][] = [];
  for (let u = 0; u < nu - 1; u++) {
    for (let v = 0; v < nv - 1; v++) {
      const g = groupOf ? groupOf(u, v) : 0, a = u * nv + v, b = a + nv;
      (lists[g] ??= []).push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const whole = new BufferGeometry();
  whole.setAttribute('position', new BufferAttribute(pos, 3));
  whole.setIndex(lists.flat());
  whole.computeVertexNormals();
  // Split after computing normals so shading stays continuous across paint and glass.
  return lists.map((list) => {
    const g = new BufferGeometry();
    const map = new Map<number, number>(), p: number[] = [], n: number[] = [], idx: number[] = [];
    const wn = whole.getAttribute('normal');
    for (const i of list) {
      let k = map.get(i);
      if (k === undefined) {
        k = map.size;
        map.set(i, k);
        p.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
        n.push(wn.getX(i), wn.getY(i), wn.getZ(i));
      }
      idx.push(k);
    }
    g.setAttribute('position', new Float32BufferAttribute(p, 3));
    g.setAttribute('normal', new Float32BufferAttribute(n, 3));
    g.setIndex(idx);
    return g;
  });
}

const cr = (a: number, b: number, c: number, d: number, t: number) => {
  // Monotone-limited cubic, so the silhouette never bulges past its control sections.
  const m1 = (c - a) / 2, m2 = (d - b) / 2, s = c - b;
  const lim = (m: number) => (s === 0 ? 0 : clamp(m, Math.min(0, 3 * s), Math.max(0, 3 * s)));
  const p = lim(m1), q = lim(m2), t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * b + (t3 - 2 * t2 + t) * p + (-2 * t3 + 3 * t2) * c + (t3 - t2) * q;
};
const station = (list: Station[], z: number): Station => {
  let i = 0;
  while (i < list.length - 2 && z > list[i + 1][0]) i++;
  const a = list[Math.max(0, i - 1)], b = list[i], c = list[i + 1], d = list[Math.min(list.length - 1, i + 2)];
  const t = clamp((z - b[0]) / (c[0] - b[0]), 0, 1);
  return [z, 1, 2, 3, 4].map((k, n) => (n === 0 ? z : cr(a[k], b[k], c[k], d[k], t))) as Station;
};

/** Lofts the shell of a car and projects lights, shut lines and vents onto it. */
export class BodyBuilder {
  readonly shell: BufferGeometry;
  readonly cabinPaint: BufferGeometry;
  readonly cabinGlass: BufferGeometry;
  private readonly tris: Float32Array;

  constructor(readonly shape: CarShape, readonly dims: CarDims) {
    this.shell = this.buildShell();
    [this.cabinPaint, this.cabinGlass] = this.buildCabin();
    const flat = this.shell.toNonIndexed().getAttribute('position').array;
    this.tris = new Float32Array(flat);
  }

  axleZ(front: boolean): number { return (front ? -1 : 1) * (this.dims.wheelbase / 2) + this.dims.axleOffset; }

  /** Half cross-section from bottom centre, round the side, to the crown. */
  private section(s: Station): Vector2[] {
    const { dims, shape } = this, z = s[0] * dims.length;
    const w = (s[1] * dims.width) / 2, [yb, ys, yt] = [s[2], s[3], s[4]], h = ys - yb;
    const key: [number, number][] = [
      [0, yb], [w * 0.55, yb], [w * 0.88, yb + 0.005], [w * 0.965, yb + h * 0.08], [w * 0.985, yb + h * 0.3], [w, yb + h * 0.58],
      [w * 0.985, yb + h * 0.8], [w * 0.95, ys - h * 0.04], [w * 0.885, ys + 0.012], [w * 0.74, lerp(ys, yt, 0.55) + 0.012],
      [w * 0.45, lerp(ys, yt, 0.9) + 0.004], [0, yt],
    ];
    const near = Math.min(Math.abs(z - this.axleZ(true)), Math.abs(z - this.axleZ(false)));
    const flare = shape.flare * Math.exp(-((near / (dims.wheelRadius * 1.35)) ** 2));
    const out: Vector2[] = [];
    for (let i = 0; i < key.length - 1; i++) {
      const a = key[Math.max(0, i - 1)], b = key[i], c = key[i + 1], d = key[Math.min(key.length - 1, i + 2)];
      const steps = i < 2 ? 1 : 3;
      for (let k = 0; k < steps; k++) {
        const t = k / steps;
        const x = cr(a[0], b[0], c[0], d[0], t), y = cr(a[1], b[1], c[1], d[1], t);
        out.push(new Vector2(x + flare * smoothstep(yb, yb + h * 0.4, y) * smoothstep(w * 0.5, w * 0.9, x), y));
      }
    }
    out.push(new Vector2(0, yt));
    return out;
  }

  private buildShell(): BufferGeometry {
    const { shape, dims } = this, rows: Vector3[][] = [];
    const ring = (s: Station, scale: number, z: number) => {
      const half = this.section(s), cy = (s[2] + s[4]) / 2;
      const right = half.map((p) => new Vector3(p.x * scale, cy + (p.y - cy) * scale, z));
      const left = right.slice(1, -1).reverse().map((p) => new Vector3(-p.x, p.y, p.z));
      return [...right, ...left, right[0].clone()];
    };
    const L = dims.length, first = shape.body[0], last = shape.body[shape.body.length - 1];
    const cap = (s: Station, bulge: number, dir: number) => [0.001, 0.3, 0.55, 0.75, 0.88, 0.96, 0.99].map((k) => ring(s, k, s[0] * L + dir * bulge * (Math.sqrt(1 - k * k) - 0) * 0.999 - dir * bulge));
    // The bulge is taken out of the body so overall length stays true to spec.
    const zMin = first[0] * L + shape.noseBulge, zMax = last[0] * L - shape.tailBulge;
    rows.push(...cap(first, shape.noseBulge, -1).map((r) => r));
    const N = 64;
    for (let i = 0; i <= N; i++) {
      const t = i / N, s = station(shape.body, lerp(first[0], last[0], t));
      rows.push(ring(s, 1, lerp(zMin, zMax, t)));
    }
    rows.push(...cap(last, shape.tailBulge, 1).reverse());
    return grid(rows)[0];
  }

  private buildCabin(): [BufferGeometry, BufferGeometry] {
    const { cabin } = this.shape, { dims } = this, L = dims.length, W = dims.width / 2;
    const [z0, z1, z2, z3] = cabin.z;
    const cols: number[] = [];
    const seg = (a: number, b: number, n: number) => { for (let i = 0; i < n; i++) cols.push(lerp(a, b, i / n)); };
    seg(z0, z1, 10); seg(z1, z2, 12); seg(z2, z3, 12); cols.push(z3);
    const sideRows = 6, cornerRows = 3, topRows = 9;
    const rows = cols.map((zf) => {
      const front = clamp((zf - z0) / (z1 - z0), 0, 1), rear = clamp((z3 - zf) / (z3 - z2), 0, 1);
      const rise = Math.min(Math.sin((front * Math.PI) / 2) ** 0.92, Math.sin((rear * Math.PI) / 2) ** 0.95);
      const crown = 1 - 0.025 * ((zf - (z1 + z2) / 2) / (z2 - z1)) ** 2;
      const top = cabin.base + (cabin.top * Math.min(crown, 1) - cabin.base) * rise;
      const taper = 1 - 0.14 * smoothstep(z2, z3, zf) - 0.05 * smoothstep(z1, z0, zf);
      const wb = W * cabin.baseWidth * taper, wt = lerp(W * cabin.baseWidth, W * cabin.topWidth, rise) * taper;
      const half: Vector3[] = [];
      const h = top - cabin.base, corner = Math.min(0.09, h * 0.35), z = zf * L;
      for (let i = 0; i <= sideRows; i++) {
        const t = i / sideRows;
        half.push(new Vector3(lerp(wb, wt + 0.03, t) + Math.sin(t * Math.PI) * 0.018, cabin.base - 0.05 + (h + 0.05 - corner) * t, z));
      }
      for (let i = 1; i <= cornerRows; i++) {
        const a = ((i / cornerRows) * Math.PI) / 2;
        half.push(new Vector3(wt + 0.03 - 0.12 * (1 - Math.cos(a)), top - corner + corner * 0.8 * Math.sin(a), z));
      }
      const last = half[half.length - 1];
      for (let i = 1; i <= topRows; i++) {
        const t = i / topRows;
        half.push(new Vector3(last.x * (1 - t), last.y + corner * 0.2 * Math.sin((t * Math.PI) / 2), z));
      }
      return [...half, ...half.slice(0, -1).reverse().map((p) => new Vector3(-p.x, p.y, p.z))];
    });
    const nv = rows[0].length - 1, pillarCol = cols.findIndex((c) => c >= lerp(z1, z2, cabin.pillar));
    const [paint, glass] = grid(rows, (u, v) => {
      const k = Math.min(v, nv - 1 - v);
      const zone = u < 10 ? 'screen' : u < 22 ? 'roof' : 'rear';
      if (k < sideRows) {
        if (k === 0) return 0;
        if (u === pillarCol || u === pillarCol + 1) return 0;
        if (zone === 'rear') return u < 28 && k < sideRows - 1 ? 1 : 0;
        return 1;
      }
      if (k < sideRows + cornerRows) return 0;
      if (zone === 'screen') return u === 0 || u > 8 ? (u > 8 ? 0 : 1) : 1;
      if (zone === 'rear') return u === 22 || u > 31 ? 0 : 1;
      return 0;
    });
    return [paint, glass];
  }

  /** Distance to the shell along an axis, or null when the ray misses it. */
  private cast(axis: Axis, a: number, b: number): number | null {
    // Reduce to (p, q) in the projection plane and d along the view direction.
    const [ip, iq, id] = axis === 'top' ? [0, 2, 1] : axis === 'left' || axis === 'right' ? [2, 1, 0] : [0, 1, 2];
    const sign = axis === 'front' || axis === 'left' ? 1 : -1, t = this.tris;
    let best = Infinity;
    for (let i = 0; i < t.length; i += 9) {
      const ax = t[i + ip], ay = t[i + iq], bx = t[i + 3 + ip], by = t[i + 3 + iq], cx = t[i + 6 + ip], cy = t[i + 6 + iq];
      if ((a < ax && a < bx && a < cx) || (a > ax && a > bx && a > cx) || (b < ay && b < by && b < cy) || (b > ay && b > by && b > cy)) continue;
      const den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      if (Math.abs(den) < 1e-9) continue;
      const u = ((by - cy) * (a - cx) + (cx - bx) * (b - cy)) / den, v = ((cy - ay) * (a - cx) + (ax - cx) * (b - cy)) / den, w = 1 - u - v;
      if (u < -1e-4 || v < -1e-4 || w < -1e-4) continue;
      best = Math.min(best, sign * (u * t[i + id] + v * t[i + 3 + id] + w * t[i + 6 + id]));
    }
    return best === Infinity ? null : best * sign;
  }

  private surface(axis: Axis, a: number, b: number, lift: number): Vector3 {
    const lat = axis === 'front' || axis === 'rear' || axis === 'top';
    // Walk back toward the middle if a point falls off the edge of the body.
    let d: number | null = null, aa = a;
    for (let k = 0; k < 14 && d === null; k++) { d = this.cast(axis, aa, b); if (d === null) aa *= lat ? 0.985 : 0.99; }
    const v = d ?? 0;
    if (axis === 'front') return new Vector3(aa, b, v - lift);
    if (axis === 'rear') return new Vector3(aa, b, v + lift);
    if (axis === 'top') return new Vector3(aa, v + lift, b);
    return new Vector3(axis === 'right' ? v + lift : v - lift, b, aa);
  }

  /** Lay a quad onto the body, seen along an axis. */
  patch(axis: Axis, q: Quad, lift = 0.006, nu = 10, nv = 4): BufferGeometry {
    const rows: Vector3[][] = [];
    for (let j = 0; j <= nv; j++) {
      const t = j / nv, row: Vector3[] = [];
      for (let i = 0; i <= nu; i++) {
        const s = i / nu;
        const a = lerp(lerp(q[0], q[2], s), lerp(q[6], q[4], s), t), b = lerp(lerp(q[1], q[3], s), lerp(q[7], q[5], s), t);
        row.push(this.surface(axis, a, b, lift));
      }
      rows.push(row);
    }
    return this.faceOut(grid(rows)[0], axis);
  }

  disc(axis: Axis, x: number, y: number, r: number, lift = 0.008, inner = 0): BufferGeometry {
    const rows: Vector3[][] = [];
    for (let j = 0; j <= 3; j++) {
      const rr = lerp(inner, r, j / 3), row: Vector3[] = [];
      for (let i = 0; i <= 20; i++) {
        const a = (i / 20) * Math.PI * 2;
        row.push(this.surface(axis, x + Math.cos(a) * rr, y + Math.sin(a) * rr, lift));
      }
      rows.push(row);
    }
    return this.faceOut(grid(rows)[0], axis);
  }

  /** A thin line drawn on the body: shut lines, trim. */
  line(axis: Axis, pts: [number, number][], width = 0.007, lift = 0.002): BufferGeometry {
    const list: BufferGeometry[] = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[i + 1], len = Math.hypot(bx - ax, by - ay);
      const nx = (-(by - ay) / len) * width / 2, ny = ((bx - ax) / len) * width / 2;
      list.push(this.patch(axis, [ax + nx, ay + ny, bx + nx, by + ny, bx - nx, by - ny, ax - nx, ay - ny], lift, Math.max(2, Math.ceil(len / 0.08)), 1));
    }
    return merge(list);
  }

  private faceOut(g: BufferGeometry, axis: Axis): BufferGeometry {
    const n = g.getAttribute('normal'), dir = { front: [0, 0, -1], rear: [0, 0, 1], top: [0, 1, 0], left: [-1, 0, 0], right: [1, 0, 0] }[axis];
    let dot = 0;
    for (let i = 0; i < n.count; i++) dot += n.getX(i) * dir[0] + n.getY(i) * dir[1] + n.getZ(i) * dir[2];
    if (dot < 0) {
      const idx = Array.from(g.index!.array);
      for (let i = 0; i < idx.length; i += 3) [idx[i], idx[i + 1]] = [idx[i + 1], idx[i]];
      g.setIndex(idx);
      g.computeVertexNormals();
    }
    return g;
  }

  /** Plate that follows the outline of the bumper at a given height: splitters and diffusers. */
  lip(axis: 'front' | 'rear', y: number, halfWidth: number, out: number, thick: number, inset = 0.12): BufferGeometry {
    const dir = axis === 'front' ? -1 : 1, n = 18, top: Vector3[] = [], inner: Vector3[] = [];
    for (let i = 0; i <= n; i++) {
      const x = lerp(-halfWidth, halfWidth, i / n), p = this.surface(axis, x, y + 0.06, 0);
      const edge = 1 - Math.abs(x / halfWidth) ** 6 * 0.5;
      top.push(new Vector3(x, y, p.z + dir * out * edge));
      inner.push(new Vector3(x * 0.97, y, p.z - dir * inset));
    }
    const drop = (r: Vector3[], d: number) => r.map((p) => p.clone().setY(p.y - d));
    const g = grid([inner, top, drop(top, thick), drop(inner, thick)])[0].toNonIndexed();
    g.computeVertexNormals();
    return this.faceOut(clean(g), 'top');
  }
}

/** Aerofoil section swept across the car. */
export function wing(span: number, chord: number, thick: number, sweep = 0): BufferGeometry {
  const s = new Shape();
  s.moveTo(-chord / 2, 0);
  s.quadraticCurveTo(-chord * 0.3, thick * 0.9, chord * 0.1, thick * 0.75);
  s.lineTo(chord / 2, thick * 1.25);
  s.lineTo(chord / 2, thick);
  s.quadraticCurveTo(0, thick * 0.1, -chord / 2, 0);
  const g = new ExtrudeGeometry(s, { depth: span, bevelEnabled: false, steps: 8 });
  g.translate(0, 0, -span / 2).rotateY(-Math.PI / 2);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + sweep * (p.getX(i) / (span / 2)) ** 2);
  g.computeVertexNormals();
  return g;
}

const spokeShape = (r0: number, r1: number, w0: number, w1: number, depth: number): BufferGeometry => {
  const s = new Shape();
  s.moveTo(-w0 / 2, r0); s.lineTo(-w1 / 2, r1); s.lineTo(w1 / 2, r1); s.lineTo(w0 / 2, r0); s.closePath();
  return new ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 1 }).translate(0, 0, -depth / 2);
};

/** Wheel parts facing +X (outer side). */
export function wheelGeometry(radius: number, width: number, style: number): { tyre: BufferGeometry; rim: BufferGeometry; dark: BufferGeometry; disc: BufferGeometry; caliper: BufferGeometry } {
  const rr = radius * 0.73, hw = width / 2;
  const lathe = (pts: [number, number][], seg = 40) => new LatheGeometry(pts.map((p) => new Vector2(p[0], p[1])), seg).rotateZ(-Math.PI / 2);
  const tyre = lathe([[rr, -hw * 0.92], [radius * 0.93, -hw], [radius * 0.985, -hw * 0.86], [radius, -hw * 0.6], [radius, hw * 0.6], [radius * 0.985, hw * 0.86], [radius * 0.93, hw], [rr, hw * 0.92]]);
  const barrel = lathe([[rr * 0.93, -hw * 0.9], [rr * 0.86, 0], [rr * 0.93, hw * 0.86], [rr * 1.02, hw * 0.96], [rr * 1.02, hw * 0.9]]);
  const lipRing = new TorusGeometry(rr * 0.985, 0.0095, 8, 44).rotateY(Math.PI / 2).translate(hw * 0.93, 0, 0);
  const rim: BufferGeometry[] = [lipRing];
  const add = (g: BufferGeometry, angle: number, x: number) => rim.push(g.rotateX(0).rotateY(Math.PI / 2).rotateX(angle).translate(x, 0, 0));
  const face = hw * 0.62;
  const hub = new CylinderGeometry(radius * 0.13, radius * 0.17, 0.045, 20).rotateZ(-Math.PI / 2).translate(face, 0, 0);
  rim.push(hub);
  if (style === 0) for (let i = 0; i < 6; i++) add(spokeShape(radius * 0.1, rr, 0.075, 0.05, 0.032), (i / 6) * Math.PI * 2, face);
  if (style === 1) {
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      for (const k of [-0.16, 0.16]) add(spokeShape(radius * 0.11, rr, 0.02, 0.016, 0.024).rotateZ(k), a, face);
    }
  }
  if (style === 2) for (let i = 0; i < 5; i++) for (const k of [-0.13, 0.13]) add(spokeShape(radius * 0.08, rr, 0.045, 0.034, 0.04).rotateZ(k), (i / 5) * Math.PI * 2, face * 0.8);
  if (style === 3) {
    rim.push(lathe([[radius * 0.12, face * 1.15], [rr * 0.6, face * 1.32], [rr * 0.98, face * 1.12]]));
    for (let i = 0; i < 18; i++) add(new BoxGeometry(0.008, rr * 0.36, 0.018).translate(0, rr * 0.76, 0), (i / 18) * Math.PI * 2, face * 1.32);
  }
  if (style === 4) for (let i = 0; i < 3; i++) add(spokeShape(radius * 0.08, rr, 0.13, 0.1, 0.05), (i / 3) * Math.PI * 2, face);
  const disc = new CylinderGeometry(rr * 0.72, rr * 0.72, 0.024, 32).rotateZ(Math.PI / 2).translate(hw * 0.05, 0, 0);
  const caliper = new TorusGeometry(rr * 0.6, 0.042, 6, 10, 1).rotateY(Math.PI / 2).scale(1.4, 1, 1).rotateX(-0.5).translate(hw * 0.1, 0, 0);
  return { tyre: clean(tyre), rim: merge(rim), dark: clean(barrel), disc: clean(disc), caliper: clean(caliper) };
}

export const rounded = (x: number, y: number, z: number): BufferGeometry => new SphereGeometry(0.5, 18, 12).scale(x, y, z);
