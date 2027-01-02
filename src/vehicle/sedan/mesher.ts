import { BufferAttribute, BufferGeometry } from 'three';

export type Field = (x: number, y: number, z: number) => number;
/** `rim` holds the vertices that lie exactly on the line of a cut. */
export interface Soup { p: number[]; n: number[]; idx: number[]; rim?: Set<number> }

const EPS = 0.0022;
const grad = [0, 0, 0];
function gradient(f: Field, x: number, y: number, z: number): number {
  grad[0] = f(x + EPS, y, z) - f(x - EPS, y, z);
  grad[1] = f(x, y + EPS, z) - f(x, y - EPS, z);
  grad[2] = f(x, y, z + EPS) - f(x, y, z - EPS);
  const l = Math.hypot(grad[0], grad[1], grad[2]) || 1;
  grad[0] /= l; grad[1] /= l; grad[2] /= l;
  return l / (2 * EPS);
}

/**
 * Surface nets over a field that is symmetric in x. Every vertex is then pulled onto the true surface and takes its
 * normal from the field, so shading stays smooth however coarse the grid is.
 */
export function polygonise(f: Field, half: [number, number, number], bottom: number, h: number): Soup {
  const nx = Math.ceil(half[0] / h) + 2, ny = Math.ceil((half[1] - bottom) / h) + 3, nz = Math.ceil((half[2] * 2) / h) + 4, sx = nx * 2 + 1;
  const y0 = bottom - h, z0 = -(nz * h) / 2, at = (i: number, j: number, k: number) => i + sx * (j + (ny + 1) * k);
  const v = new Float32Array(sx * (ny + 1) * (nz + 1)).fill(1), B = 4, reach = h * B * 1.25;
  // Whole blocks far from the surface are skipped; only the band around it is evaluated.
  for (let bk = 0; bk <= nz; bk += B) for (let bj = 0; bj <= ny; bj += B) for (let bi = 0; bi <= nx; bi += B) {
    const c = f((bi + 1.5) * h, y0 + (bj + 1.5) * h, z0 + (bk + 1.5) * h), far = Math.abs(c) > reach * 1.35;
    for (let k = bk; k < Math.min(bk + B, nz + 1); k++) for (let j = bj; j < Math.min(bj + B, ny + 1); j++) for (let i = bi; i < Math.min(bi + B, nx + 1); i++) {
      const d = far ? c : f(i * h, y0 + j * h, z0 + k * h);
      v[at(nx + i, j, k)] = d;
      v[at(nx - i, j, k)] = d;
    }
  }
  const ids = new Int32Array(v.length).fill(-1), p: number[] = [], n: number[] = [], idx: number[] = [];
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = nx; i < sx - 1; i++) {
    let mask = 0;
    for (let c = 0; c < 8; c++) if (v[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))] < 0) mask |= 1 << c;
    if (mask === 0 || mask === 255) continue;
    let x = 0, y = 0, z = 0, count = 0;
    for (let c = 0; c < 8; c++) for (const b of [1, 2, 4]) {
      if (c & b) continue;
      const e = c | b;
      if (((mask >> c) & 1) === ((mask >> e) & 1)) continue;
      const a0 = v[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))], a1 = v[at(i + (e & 1), j + ((e >> 1) & 1), k + (e >> 2))], t = a0 / (a0 - a1);
      x += (c & 1) + (b === 1 ? t : 0); y += ((c >> 1) & 1) + (b === 2 ? t : 0); z += (c >> 2) + (b === 4 ? t : 0);
      count++;
    }
    let px = (i - nx + x / count) * h, py = y0 + (j + y / count) * h, pz = z0 + (k + z / count) * h;
    for (let s = 0; s < 2; s++) {
      const d = f(px, py, pz), g = gradient(f, px, py, pz), step = Math.max(-h, Math.min(h, d / g));
      px -= grad[0] * step; py -= grad[1] * step; pz -= grad[2] * step;
    }
    gradient(f, px, py, pz);
    // The other half is a mirror image.
    ids[at(i, j, k)] = p.length / 3;
    p.push(px, py, pz);
    n.push(grad[0], grad[1], grad[2]);
    ids[at(nx * 2 - 1 - i, j, k)] = p.length / 3;
    p.push(-px, py, pz);
    n.push(-grad[0], grad[1], grad[2]);
  }
  const quad = (a: number, b: number, c: number, d: number, turn: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    // Cut along the shorter diagonal.
    const l = (s: number, e: number) => (p[s * 3] - p[e * 3]) ** 2 + (p[s * 3 + 1] - p[e * 3 + 1]) ** 2 + (p[s * 3 + 2] - p[e * 3 + 2]) ** 2;
    const t = l(a, c) < l(b, d) ? [a, b, c, a, c, d] : [b, c, d, b, d, a];
    if (turn) for (let i = 0; i < 6; i += 3) [t[i], t[i + 1]] = [t[i + 1], t[i]];
    idx.push(...t);
  };
  for (let k = 1; k < nz; k++) for (let j = 1; j < ny; j++) for (let i = 1; i < sx - 1; i++) {
    const o = v[at(i, j, k)] < 0;
    if (o !== v[at(i + 1, j, k)] < 0) quad(ids[at(i, j - 1, k - 1)], ids[at(i, j, k - 1)], ids[at(i, j, k)], ids[at(i, j - 1, k)], !o);
    if (o !== v[at(i, j + 1, k)] < 0) quad(ids[at(i - 1, j, k - 1)], ids[at(i - 1, j, k)], ids[at(i, j, k)], ids[at(i, j, k - 1)], !o);
    if (o !== v[at(i, j, k + 1)] < 0) quad(ids[at(i - 1, j - 1, k)], ids[at(i, j - 1, k)], ids[at(i, j, k)], ids[at(i - 1, j, k)], !o);
  }
  return { p, n, idx };
}

/**
 * Cut an opening: everything where `d` is negative leaves the mesh and is returned. Only triangles on the edge are
 * split, down to `fine` metres, so the edge is crisp and the rest of the panel keeps its size.
 */
export function carve(s: Soup, d: Field, fine: number): Soup {
  const { p, n } = s, val: number[] = [], keep: number[] = [], gone: number[] = [];
  const value = (i: number) => (val[i] ??= d(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]));
  const shared = [new Map<number, number>(), new Map<number, number>()];
  const between = (a: number, b: number, t: number, kind: 0 | 1): number => {
    const key = a < b ? a * 4194304 + b : b * 4194304 + a, old = shared[kind].get(key);
    if (old !== undefined) return old;
    for (const arr of [p, n]) for (let c = 0; c < 3; c++) arr.push(arr[a * 3 + c] + (arr[b * 3 + c] - arr[a * 3 + c]) * t);
    const m = p.length / 3 - 1;
    shared[kind].set(key, m);
    return m;
  };
  const size = (a: number, b: number) => Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2]);
  const part = (a: number, b: number, c: number, depth: number): void => {
    const va = value(a), vb = value(b), vc = value(c);
    const low = Math.min(Math.abs(va), Math.abs(vb), Math.abs(vc)), mixed = va < 0 !== vb < 0 || vb < 0 !== vc < 0;
    if (depth) {
      // No point of a triangle is further from its nearest corner than 0.58 of its longest side: on the big ones that Blender
      // leaves on flat panels, the cut may run through the middle and miss all three.
      const big = Math.max(size(a, b), size(b, c), size(c, a));
      if (big > fine && (mixed || low < (big > fine * 4.4 ? big * 0.58 : Math.min(0.02, big * 0.4)))) {
        const ab = between(a, b, 0.5, 0), bc = between(b, c, 0.5, 0), ca = between(c, a, 0.5, 0);
        part(a, ab, ca, depth - 1); part(ab, b, bc, depth - 1); part(ca, bc, c, depth - 1); part(ab, bc, ca, depth - 1);
        return;
      }
    }
    if (!mixed) { (va >= 0 ? keep : gone).push(a, b, c); return; }
    // One corner is on its own side: cut it off and square up the rest.
    const [x, y, z] = va < 0 === vb < 0 ? [c, a, b] : vb < 0 === vc < 0 ? [a, b, c] : [b, c, a];
    const xy = between(x, y, value(x) / (value(x) - value(y)), 1), xz = between(x, z, value(x) / (value(x) - value(z)), 1), solo = value(x) >= 0;
    (solo ? keep : gone).push(x, xy, xz);
    (solo ? gone : keep).push(xy, y, z, xy, z, xz);
  };
  for (let i = 0; i < s.idx.length; i += 3) part(s.idx[i], s.idx[i + 1], s.idx[i + 2], 5);
  // Where a neighbour was split and this triangle was not, take over the new corner: otherwise light shows through the joint.
  // On the coarsest meshes, drawn only far away, that could not be seen.
  const stitch = (list: number[]): number[] => {
    if (fine > 0.06) return list;
    const out: number[] = [], add = (a: number, b: number, c: number): void => {
      for (const [x, y, z] of [[a, b, c], [b, c, a], [c, a, b]]) {
        const m = shared[0].get(x < y ? x * 4194304 + y : y * 4194304 + x);
        if (m !== undefined) { add(x, m, z); add(m, y, z); return; }
      }
      out.push(a, b, c);
    };
    for (let i = 0; i < list.length; i += 3) add(list[i], list[i + 1], list[i + 2]);
    return out;
  };
  s.idx = stitch(keep);
  return { p, n, idx: stitch(gone), rim: new Set(shared[1].values()) };
}

/** The other way round: a finished mesh, ready to be carved. */
export const fromGeometry = (g: BufferGeometry): Soup => ({ p: Array.from(g.getAttribute('position').array), n: Array.from(g.getAttribute('normal').array), idx: Array.from(g.index!.array) });

/** Drop unused vertices and hand the mesh to three.js. */
export function toGeometry(s: Soup): BufferGeometry {
  const map = new Int32Array(s.p.length / 3).fill(-1), p: number[] = [], n: number[] = [], idx = new Uint32Array(s.idx.length);
  s.idx.forEach((i, k) => {
    if (map[i] < 0) { map[i] = p.length / 3; for (let c = 0; c < 3; c++) { p.push(s.p[i * 3 + c]); n.push(s.n[i * 3 + c]); } }
    idx[k] = map[i];
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(n), 3));
  g.setIndex(new BufferAttribute(idx, 1));
  return g;
}

/** Slope of the body over the width of a grid cell. Taken at a point, it would jump from side to side along a crease and leave teeth in the reflections. */
export function slopes(f: Field, p: number[], h: number): number[] {
  const n: number[] = [];
  for (let i = 0; i < p.length; i += 3) {
    const [x, y, z] = [p[i], p[i + 1], p[i + 2]], g = [0, 0, 0];
    for (const k of [h, h * 0.6]) {
      g[0] += (f(x + k, y, z) - f(x - k, y, z)) / k;
      g[1] += (f(x, y + k, z) - f(x, y - k, z)) / k;
      g[2] += (f(x, y, z + k) - f(x, y, z - k)) / k;
    }
    const l = Math.hypot(...g) || 1;
    n.push(g[0] / l, g[1] / l, g[2] / l);
  }
  return n;
}
