import { BoxGeometry, BufferAttribute, BufferGeometry, CapsuleGeometry, CylinderGeometry, ExtrudeGeometry, Shape, ShapeUtils, SphereGeometry, TorusGeometry, Vector2, Vector3 } from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { lerp } from '../../core/math';
import type { CarDims } from '../../core/types';
import { clean, merge, mirrorX, place } from '../geometry';
import { clip, ellipse, inside, outline, through, type Corner, type Pt } from './curves';
import type { Lamp, Opening, SedanDesign } from './design';
import { carve, fromGeometry, polygonise, slopes, toGeometry, type Field, type Soup } from './mesher';
import { SedanSurface, type View } from './surface';

/** Geometry of a finished body, one entry per material. */
export interface SedanParts {
  paint: BufferGeometry; glass: BufferGeometry; lens: BufferGeometry; tailLens: BufferGeometry;
  trim: BufferGeometry; gloss: BufferGeometry; chrome: BufferGeometry; seams: BufferGeometry; cavity: BufferGeometry;
  head: BufferGeometry; tail: BufferGeometry; reverse: BufferGeometry; plate: BufferGeometry;
  stripes: BufferGeometry | null; amber: BufferGeometry | null;
}
/** A body finished in Blender, see `tools/cars`: shut lines are real gaps in `skin`, and the finer fittings come ready made. */
export interface MadeBody { skin: BufferGeometry; gaps: BufferGeometry; handles: BufferGeometry; wing: BufferGeometry;
  /** Tuning parts fitted in Blender, e.g. `skirts2_paint` and `skirts2_dark`. */
  kit: Map<string, BufferGeometry> }
type Bins = Record<Exclude<keyof SedanParts, 'paint' | 'stripes'>, BufferGeometry[]>;

/** Depth of the cut-outs the tailpipes sit in, m. */
export const BAY_DEPTH = 0.16;
const both = (g: BufferGeometry): BufferGeometry[] => [g, mirrorX(clean(g))];

/** Builds a sedan from its design: carves the openings out of the surface and fills them with lamps, grilles and glass. */
export class SedanBody {
  readonly surface: SedanSurface;
  parts!: SedanParts;
  /** Boot height at the trailing edge, and the undersides of both bumpers; the tuning parts are hung from these. */
  private readonly fine: number;
  /** Seen only from far off or in a puddle: openings stay dark holes, and nothing thinner than a hand is built. */
  private readonly plain: boolean;
  readonly deckY: number;
  readonly chinY: number;
  /** Set by the export tool only. */
  static recording = false;
  readonly rearChinY: number;

  /** Course of every shut line and the middle of every door handle, for cutting them in Blender. */
  readonly shuts: { at: Vector3[]; up: Vector3[]; closed: boolean }[] = [];
  readonly handles: Vector3[] = [];

  /** The carving, a few milliseconds at a time. The parts are there once it has run to the end. */
  readonly work: Generator<void, void>;

  constructor(readonly d: SedanDesign, readonly dims: CarDims, cell: number, private readonly made?: MadeBody) {
    this.fine = cell / 2.2;
    this.plain = cell > 0.15;
    const s = (this.surface = new SedanSurface(d, dims));
    this.deckY = s.cast('top', 0, s.L / 2 - 0.16).y;
    this.chinY = s.cast('front', 0, 0.3).y > 0 ? this.under('front') : 0.2;
    this.rearChinY = this.under('rear');
    this.work = this.carve(cell);
  }

  /** Do whatever work is left now. */
  finish(): this { while (!this.work.next().done); return this; }

  private *carve(cell: number): Generator<void, void> {
    const { d, made, surface: s } = this;
    const soup = made ? fromGeometry(made.skin) : polygonise(s.field, [s.W + 0.14, 1.56, s.L / 2 + 0.06], 0.1, cell);
    // An edge tighter than the grid would catch the light in steps.
    if (!made) soup.n = slopes(s.field, soup.p, cell * 0.7);
    const bins: Bins = { glass: [], lens: [], tailLens: [], trim: [], gloss: [], chrome: [], seams: [], cavity: [], head: [], tail: [], reverse: [], plate: [], amber: [] };
    const arch = carve(soup, (x, y, z) => (Math.abs(x) > s.W - 0.46 && y < 1 ? s.wheelDistance(y, z) - s.archR : 1), this.fine);
    // The cut runs along flat facets: put its points back on the curved body, or the arch has a ragged edge.
    for (const i of arch.rim ?? []) {
      const x = soup.p[i * 3], real = s.cast('side', soup.p[i * 3 + 2], Math.max(soup.p[i * 3 + 1], 0.14)).x;
      if (Math.abs(real - Math.abs(x)) < 0.03) soup.p[i * 3] = Math.sign(x) * real;
    }
    this.archLips(bins);
    yield;
    yield* this.windows(soup, bins);
    // Lamps before panels: one may be set into the other.
    this.lamp(soup, bins, d.head, 'front');
    yield;
    this.lamp(soup, bins, d.tailLamp, 'rear');
    for (const o of d.openings) { yield; this.opening(soup, bins, o, 'front'); }
    // The bays come out of whatever lies there, paint or panel, so they are cut first.
    yield; this.opening(soup, bins, this.bay(d.bay), 'rear');
    for (const o of d.rearOpenings) { yield; this.opening(soup, bins, o, 'rear'); }
    for (const v of d.intakes ?? []) { yield; this.intake(soup, bins, v); }
    if (s.cladY) { const edge = s.cladY; yield; bins.trim.push(toGeometry(this.take(soup, (x, y, z) => Math.min(y - edge.at(z), Math.abs(x) > s.W - 0.3 && y < 0.95 ? s.wheelDistance(y, z) - s.archR - 0.045 : 1)))); }
    if (!this.plain) for (const v of d.bonnetVents ?? []) { yield; this.bonnetVent(soup, bins, v); }
    yield;
    this.panels(bins);
    this.fittings(bins);
    if (d.bumper) bins.chrome.push(this.bumper('front', d.bumper.front), this.bumper('rear', d.bumper.rear));
    if (made) { bins.cavity.push(made.gaps.clone()); bins.chrome.push(made.handles.clone()); }
    this.parts = {
      paint: toGeometry(soup), stripes: d.stripes ? this.stripes() : null,
      ...(Object.fromEntries(Object.entries(bins).map(([k, list]) => [k, list.length ? merge(list) : new BoxGeometry(0.001, 0.001, 0.001).translate(0, 0.4, 0)])) as Omit<SedanParts, 'paint' | 'stripes' | 'amber'>),
      amber: bins.amber.length ? merge(bins.amber) : null,
    };
  }

  /** Whether the shut lines are real gaps. */
  get cut(): boolean { return !!this.made; }
  axleZ(front: boolean): number { return this.surface.axleZ(front); }

  private under(end: 'front' | 'rear'): number {
    const s = this.surface, z = end === 'front' ? -s.L / 2 + 0.22 : s.L / 2 - 0.22;
    for (let y = 0.05; y < 0.6; y += 0.01) if (s.field(0, y, z) < 0) return y;
    return 0.2;
  }

  // --- Laying things on the surface --------------------------------------------------------------

  /** A strip along a line of the body. `raise` lifts its middle so that it catches light like a moulding. */
  private ribbon(view: View, pts: Pt[], width: number, lift = 0.0026, raise = 0, sink = 0, closed = false): BufferGeometry {
    const s = this.surface, dir = SedanSurface.direction(view), line = pts.map(([a, b]) => s.cast(view, a, b)), pos: number[] = [], nor: number[] = [], idx: number[] = [], n = line.length;
    const t = new Vector3(), side = new Vector3(), q = new Vector3();
    line.forEach((p, i) => {
      const up = s.normal(p), a = line[closed ? (i + n - 1) % n : Math.max(0, i - 1)], b = line[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
      side.crossVectors(up, t.subVectors(b, a)).normalize();
      for (const k of raise ? [-1, 0, 1] : [-1, 1]) {
        q.copy(p).addScaledVector(side, (k * width) / 2).addScaledVector(up, lift + (k ? 0 : raise)).addScaledVector(dir, sink);
        pos.push(q.x, q.y, q.z);
        q.copy(up).addScaledVector(side, raise ? k * 1.1 : 0).normalize();
        nor.push(q.x, q.y, q.z);
      }
    });
    const m = raise ? 3 : 2;
    for (let i = 0; i < (closed ? n : n - 1); i++) for (let k = 0; k < m - 1; k++) { const a = i * m + k, b = ((i + 1) % n) * m + k; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
    g.setIndex(idx);
    return this.outward(g);
  }

  /** A shut line. Its normals point across it instead of up, so that the shader can keep it from getting thinner than a pixel. */
  private seam(view: View, pts: Pt[]): BufferGeometry {
    const s = this.surface, closed = pts.length > 3 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 1e-3, at: Vector3[] = [];
    if (SedanBody.recording) {
      pts.forEach(([a, b], i) => { const [c, d] = pts[i + 1] ?? [a, b], n = Math.max(1, Math.ceil(Math.hypot(c - a, d - b) / 0.016)); if (i < pts.length - 1) for (let k = 0; k < n; k++) at.push(s.cast(view, lerp(a, c, k / n), lerp(b, d, k / n))); else if (!closed) at.push(s.cast(view, a, b)); });
      this.shuts.push({ at, up: at.map((p) => s.normal(p)), closed });
    }
    const g = this.ribbon(view, pts, this.made ? 0.0045 : 0.0065), p = g.getAttribute('position'), n = g.getAttribute('normal'), a = new Vector3(), b = new Vector3();
    for (let i = 0; i < p.count; i += 2) {
      b.fromBufferAttribute(p, i + 1).sub(a.fromBufferAttribute(p, i)).normalize();
      n.setXYZ(i, -b.x, -b.y, -b.z); n.setXYZ(i + 1, b.x, b.y, b.z);
    }
    return g;
  }

  /** Wind every triangle to agree with its normals. */
  private outward(g: BufferGeometry): BufferGeometry {
    const p = g.getAttribute('position'), n = g.getAttribute('normal'), idx = g.index!, a = new Vector3(), b = new Vector3(), c = new Vector3(), m = new Vector3();
    for (let i = 0; i < idx.count; i += 3) {
      const [i0, i1, i2] = [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)];
      a.fromBufferAttribute(p, i0); b.fromBufferAttribute(p, i1).sub(a); c.fromBufferAttribute(p, i2).sub(a);
      if (b.cross(c).dot(m.fromBufferAttribute(n, i0)) < 0) { idx.setX(i + 1, i2); idx.setX(i + 2, i1); }
    }
    return g;
  }

  /** Fill an outline with a skin that follows the body, optionally pushed in along the view. */
  private skin(view: View, poly: Pt[], lift: number, sink = 0, h = 0.07): BufferGeometry {
    const s = this.surface, v = poly.map(([x, y]) => new Vector2(x, y)), pts = v.slice(), dir = SedanSurface.direction(view);
    let tris = ShapeUtils.triangulateShape(v, []);
    for (let r = 0; r < 6; r++) {
      const mids = new Map<string, number>(), next: number[][] = [];
      let split = false;
      const mid = (a: number, b: number) => {
        if (pts[a].distanceTo(pts[b]) <= h) return -1;
        const key = a < b ? `${a}:${b}` : `${b}:${a}`;
        if (!mids.has(key)) { mids.set(key, pts.length); pts.push(pts[a].clone().lerp(pts[b], 0.5)); }
        split = true;
        return mids.get(key)!;
      };
      for (const [a, b, c] of tris) {
        const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a), n = [ab, bc, ca].filter((k) => k >= 0).length;
        if (n === 0) next.push([a, b, c]);
        else if (n === 3) next.push([a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]);
        else {
          // Turn the triangle so that its first edge is the one to split (or, with two, the one to keep).
          const [x, y, z, m0, m1] = n === 1 ? (ab >= 0 ? [a, b, c, ab, -1] : bc >= 0 ? [b, c, a, bc, -1] : [c, a, b, ca, -1]) : ab < 0 ? [a, b, c, bc, ca] : bc < 0 ? [b, c, a, ca, ab] : [c, a, b, ab, bc];
          if (n === 1) next.push([x, m0, z], [m0, y, z]);
          else next.push([x, y, m0], [x, m0, m1], [m1, m0, z]);
        }
      }
      tris = next;
      if (!split) break;
    }
    const pos: number[] = [], nor: number[] = [];
    for (const q of pts) {
      const p = s.cast(view, q.x, q.y), n = s.normal(p);
      p.addScaledVector(n, lift).addScaledVector(dir, sink);
      pos.push(p.x, p.y, p.z); nor.push(n.x, n.y, n.z);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
    g.setIndex(tris.flat());
    return this.outward(g);
  }

  /** Cut an area out of the body and return it. */
  private take(soup: Soup, d: Field): Soup { return carve(soup, d, this.fine); }

  /** The recess behind an opening: its floor, pushed in, and the walls back to the surface. */
  private cavity(s: Soup, dir: Vector3, depth: number, mirror: boolean): BufferGeometry {
    const shift = (x: number) => (mirror && x < 0 ? -dir.x : dir.x) * depth, pos: number[] = [], idx: number[] = [], ends = new Map<string, [number, number]>();
    const put = (i: number, k: number) => pos.push(s.p[i * 3] + shift(s.p[i * 3]) * k, s.p[i * 3 + 1] + dir.y * depth * k, s.p[i * 3 + 2] + dir.z * depth * k) / 3 - 1;
    const floor = new Map<number, number>(), at = (i: number) => { let k = floor.get(i); if (k === undefined) floor.set(i, (k = put(i, 1))); return k; };
    for (let i = 0; i < s.idx.length; i += 3) {
      const t = [s.idx[i], s.idx[i + 1], s.idx[i + 2]];
      idx.push(...t.map(at));
      for (let e = 0; e < 3; e++) { const a = t[e], b = t[(e + 1) % 3], back = `${b}:${a}`; if (!s.rim!.has(a) || !s.rim!.has(b)) continue; if (!ends.delete(back)) ends.set(`${a}:${b}`, [a, b]); }
    }
    for (const [a, b] of ends.values()) { const k = put(a, 0); put(b, 0); put(a, 1); put(b, 1); idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  // --- Parts of the car ---------------------------------------------------------------------------

  private archLips(bins: Bins): void {
    const s = this.surface, r = this.dims.wheelRadius + this.d.arch.lift, edge: BufferGeometry[] = [];
    for (const zc of [s.zf, s.zr]) {
      const a0 = -0.28, n = this.plain ? 14 : 40, pos: number[] = [], idx: number[] = [];
      for (let i = 0; i <= n; i++) {
        const a = lerp(a0, Math.PI - a0, i / n), z = zc + Math.cos(a) * s.archR, y = r + Math.sin(a) * s.archR, p = s.cast('side', z, Math.max(y, 0.14));
        // Rolled edge going in, then the liner.
        for (const [dx, k] of [[0.001, 1], [-0.012, 0.985], [-0.05, 0.98], [-0.4, 0.98]] as const) pos.push(p.x + dx, r + (y - r) * k, zc + (z - zc) * k);
        if (i) for (let k = 0; k < 3; k++) { const b = i * 4 + k; idx.push(b - 4, b, b - 3, b - 3, b, b + 1); }
      }
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      edge.push(g);
    }
    for (const g of edge) bins.cavity.push(...both(g));
  }

  private *windows(soup: Soup, bins: Bins): Generator<void, void> {
    const s = this.surface, { d } = this, { windows: w, cabin } = d, L = s.L;
    // Side glass follows the roof rail above and the belt below.
    const from = w.from * L, to = w.to * L, low = (z: number) => s.beltY(z) + 0.018, high = (z: number) => s.railY(z) - w.frame;
    const top: Pt[] = [], start = w.tail[0][0] * L;
    for (let z = from; z < start - 0.05; z += 0.05) if (high(z) > low(z) + 0.035) top.push([z, high(z)]);
    const corners: Corner[] = [[from - 0.02, low(from), 0.03], ...top.map(([z, y], i) => [z, y, i ? 0.02 : 0.05] as Corner), ...w.tail.map(([z, y]) => [z * L, Math.min(y, high(z * L)), 0.05] as Corner), [to, low(to), 0.05]];
    for (let z = to - 0.2; z > from + 0.1; z -= 0.2) corners.push([z, low(z), 0.05]);
    const whole = outline(corners, 0.03), { post } = w, off = (z: number, y: number) => z - w.pillar * L + post!.lean * (y - s.beltY(w.pillar * L));
    for (const pane of post ? [clip(whole, (z, y) => off(z, y) + post.width / 2), clip(whole, (z, y) => post.width / 2 - off(z, y))] : [whole]) {
      const din = inside(pane);
      bins.glass.push(toGeometry(this.take(soup, (x, y, z) => (Math.abs(x) > 0.35 && y > 0.6 ? din(z, y) : 1))));
      const edge = this.plain ? null : this.ribbon('side', pane, 0.016, 0.001, 0.005, 0, true);
      if (edge) bins[w.trim === 'chrome' ? 'chrome' : 'gloss'].push(...both(edge));
    }
    for (const [z, wide] of post ? [] : d.doors ? [[w.pillar * L, 0.06]] : [[w.pillar * L, 0.075], [lerp(w.pillar * L, to, 0.74), 0.03]]) {
      const y0 = low(z) + 0.004, y1 = Math.min(high(z + 0.03), high(z)) - 0.004;
      if (y1 > y0 + 0.05 && w.pillar < w.tail[0][0]) bins.gloss.push(...both(this.ribbon('side', Array.from({ length: 9 }, (_, i) => [z + 0.02 * (i / 8), lerp(y0, y1, i / 8)] as Pt), wide, 0.003)));
    }
    // Screens, seen from the front and the back.
    for (const end of ['front', 'rear'] as const) {
      yield;
      const g = end === 'front' ? d.screen : d.backlight, mid = lerp(cabin.roof[2][0], cabin.roof[cabin.roof.length - 3][0], 0.5) * L, y1 = g.top, y0 = g.base;
      const half = (y: number) => s.screenHalf(y, end) - g.pillar;
      const right: Corner[] = [0, 0.25, 0.5, 0.75, 1].map((t) => [half(lerp(y0, y1, t)), lerp(y0, y1, t) - (t === 1 ? 0.012 : 0), t === 0 || t === 1 ? 0.09 : 0.02] as Corner);
      const poly = outline([...right, [0, y1 + 0.004, 0.2], ...right.map(([x, y, r]) => [-x, y, r] as Corner).reverse(), [0, y0 - 0.012, 0.2]], 0.04), din2 = inside(poly);
      bins.glass.push(toGeometry(this.take(soup, (x, y, z) => (end === 'front' ? z < mid : z > mid) && y > 0.7 ? din2(x, y) : 1)));
      if (!this.plain) bins.gloss.push(this.ribbon(end, poly, 0.03, 0.002, 0, 0, true));
    }
  }

  private region(view: View, end: 'front' | 'rear', poly: Pt[], pair: boolean): Field {
    const s = this.surface, din = inside(poly);
    return (x, y, z) => {
      if (end === 'front' ? z > -s.L * 0.22 : z < s.L * 0.22) return 1;
      const [a, b] = s.toView(view, pair ? Math.abs(x) : x, y, z);
      return din(a, b);
    };
  }

  private opening(soup: Soup, bins: Bins, o: Opening, end: 'front' | 'rear'): void {
    const poly = outline(o.shape), depth = o.depth ?? 0.06, din = inside(poly), dir = SedanSurface.direction(end);
    const inner = this.take(soup, this.region(end, end, poly, !!o.pair));
    if (o.fill === 'amber') {
      bins.amber.push(toGeometry(inner));
      if (!this.plain) bins.gloss.push(...both(this.ribbon(end, poly, 0.01, 0.001, 0.003, 0, true)));
      return;
    }
    if (o.fill === 'panel') bins.trim.push(toGeometry(inner)); else bins.cavity.push(this.cavity(inner, dir, depth, false));
    const add = (bin: BufferGeometry[], g: BufferGeometry) => bin.push(...(o.pair ? both(g) : [g]));
    if (this.plain) return;
    if (o.frame) add(o.frame === 'chrome' ? bins.chrome : bins.gloss, this.ribbon(end, poly, o.frame === 'chrome' ? o.rim ?? 0.02 : 0.014, 0.001, o.frame === 'chrome' ? 0.009 : 0.004, 0, true));
    if (o.fill === 'dark' || o.fill === 'panel') return;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [x, y] of poly) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const pitch = o.pitch ?? 0.035, lines: [Pt, Pt][] = [];
    if (o.fill === 'slats') for (let y = y1 - pitch * 0.7; y > y0; y -= pitch) lines.push([[x0, y], [x1, y]]);
    if (o.fill === 'bars') { const n = Math.round((x1 - x0) / pitch); for (let i = 0; i < n; i++) { const x = x0 + ((i + 0.5) / n) * (x1 - x0); lines.push([[x, y0], [x, y1]]); } }
    if (o.fill === 'mesh') for (let c = x0 - (y1 - y0); c < x1; c += pitch) { lines.push([[c, y0], [c + (y1 - y0), y1]], [[c + (y1 - y0), y0], [c, y1]]); }
    const bin = o.frame === 'chrome' && o.fill !== 'mesh' ? bins.chrome : bins.gloss;
    for (const [a, b] of lines) {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(6, Math.ceil(len / 0.012));
      let run: Pt[] = [];
      const flush = () => { if (run.length > 1) add(bin, this.ribbon(end, run.filter((_, i) => i % 5 === 0 || i === run.length - 1), o.fill === 'mesh' ? 0.007 : 0.012, 0, o.fill === 'mesh' ? 0 : 0.004, depth * 0.3)); run = []; };
      for (let i = 0; i <= n; i++) { const p: Pt = [lerp(a[0], b[0], i / n), lerp(a[1], b[1], i / n)]; if (din(p[0], p[1]) < 0) run.push(p); else flush(); }
      flush();
    }
  }

  private bay({ x, y, w, h }: NonNullable<SedanDesign['bay']>): Opening {
    return { shape: [[x - w / 2, y + h / 2, 0.035], [x + w / 2, y + h / 2, 0.035], [x + w / 2, y - h / 2, 0.035], [x - w / 2, y - h / 2, 0.035]], pair: true, fill: 'dark', depth: BAY_DEPTH, frame: 'black' };
  }

  /** An opening in the flank with blades across it. */
  private intake(soup: Soup, bins: Bins, shape: Corner[]): void {
    const L = this.surface.L, poly = outline(shape.map(([z, y, r]) => [z * L, y, r] as Corner)), din = inside(poly), ys = poly.map((p) => p[1]), zs = poly.map((p) => p[0]);
    bins.cavity.push(this.cavity(this.take(soup, (x, y, z) => (Math.abs(x) > 0.5 ? din(z, y) : 1)), SedanSurface.direction('side'), 0.1, true));
    if (this.plain) return;
    bins.gloss.push(...both(this.ribbon('side', poly, 0.014, 0.001, 0.004, 0, true)));
    const y0 = Math.min(...ys), y1 = Math.max(...ys), z0 = Math.min(...zs), z1 = Math.max(...zs);
    for (let y = y0 + 0.05; y < y1 - 0.03; y += 0.06) {
      const run = Array.from({ length: 25 }, (_, i) => [lerp(z0, z1, i / 24), y] as Pt).filter(([z]) => din(z, y) < 0.002);
      if (run.length > 3) bins.gloss.push(...both(this.ribbon('side', run, 0.014, 0, 0.004, 0.03)));
    }
  }

  /** An opening in the bonnet or engine cover; the wide ones have blades across them. */
  private bonnetVent(soup: Soup, bins: Bins, shape: Corner[]): void {
    const s = this.surface, poly = outline(shape), din = inside(poly), xs = poly.map((p) => p[0]), zs = poly.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    bins.cavity.push(this.cavity(this.take(soup, (x, y, z) => (y > s.topY(z) - 0.16 ? din(Math.abs(x), z) : 1)), SedanSurface.direction('top'), 0.045, false));
    bins.gloss.push(...both(this.ribbon('top', poly, 0.012, 0.001, 0.003, 0, true)));
    for (let z = z0 + 0.045; z < z1 - 0.025; z += 0.045) {
      const run = Array.from({ length: 25 }, (_, i) => [lerp(x0, x1, i / 24), z] as Pt).filter(([x]) => din(x, z) < 0.002);
      if (z1 - z0 > 0.12 && run.length > 3) bins.gloss.push(...both(this.ribbon('top', run, 0.016, 0, 0.004, 0.012)));
    }
  }

  private lamp(soup: Soup, bins: Bins, l: Lamp, end: 'front' | 'rear'): void {
    const view: View = { from: end, angle: l.angle }, poly = outline(l.shape, 0.015), dir = SedanSurface.direction(view), s = this.surface, front = end === 'front', depth = front ? 0.07 : 0.045;
    const inner = this.take(soup, this.region(view, end, poly, true)), lit = front ? bins.head : bins.tail;
    bins.cavity.push(this.cavity(inner, dir, depth, true));
    (front ? bins.lens : bins.tailLens).push(toGeometry(inner));
    if (!this.plain) bins.gloss.push(...both(this.ribbon(view, poly, 0.011, 0.001, 0.003, 0, true)));
    for (const [x, y, r] of l.round) {
      const p = s.cast(view, x, y).addScaledVector(dir, depth * 0.55), z = front ? -1 : 1;
      if (this.plain) { lit.push(...both(clean(place(new SphereGeometry(r * 0.8, 8, 5).scale(1, 1, 0.45), p.x, p.y, p.z)))); continue; }
      if (front) {
        // Projector: bright bezel, dark barrel and a domed lens.
        bins.chrome.push(...both(place(new TorusGeometry(r, r * 0.13, 8, 30), p.x, p.y, p.z)));
        bins.cavity.push(...both(place(new CylinderGeometry(r, r * 0.8, 0.05, 24, 1, true), p.x, p.y, p.z - z * 0.02, Math.PI / 2)));
        lit.push(...both(clean(place(new SphereGeometry(r * 0.66, 18, 10).scale(1, 1, 0.45), p.x, p.y, p.z - z * 0.004))));
      } else {
        lit.push(...both(place(new TorusGeometry(r * 0.78, r * 0.2, 8, 30).scale(1, 1, 0.5), p.x, p.y, p.z)), ...both(clean(place(new SphereGeometry(r * 0.3, 12, 8).scale(1, 1, 0.5), p.x, p.y, p.z))));
      }
    }
    for (const g of l.guides) lit.push(...both(this.ribbon(view, through(g.line), g.width, 0, 0.003, depth * 0.22)));
    for (const b of l.blocks ?? []) lit.push(...both(this.skin(view, outline(b, 0.03), 0, depth * 0.4)));
  }

  private panels(bins: Bins): void {
    if (this.plain) { this.lightBars(bins); return; }
    const s = this.surface, { d } = this, L = s.L, line = (view: View, pts: Pt[], pair = true) => bins.seams.push(...(pair ? both(this.seam(view, through(pts, 6))) : [this.seam(view, through(pts, 6))]));
    const w = d.windows, zb = w.pillar * L, sill = Math.max(d.sill[1][1] + 0.115, 0.27), belt = (z: number) => s.beltY(z) + 0.006, r = s.archR + 0.035;
    // Doors: the front one runs from the wing to the middle pillar, the rear one wraps round the back wheel.
    // The leading edge stays behind the vents in the front wing.
    const gill = Math.max(-9, ...(d.vents ?? []).flat().map(([z]) => z * L + 0.035));
    const coupe = d.doors === 2, front = w.from * L + 0.06, foot = Math.max(s.zf + r + 0.07, gill, coupe ? front - 0.16 : -9), rear = lerp(zb, w.to * L, 0.8), wheelY = this.dims.wheelRadius;
    // Even steps along the sill: a long one next to a short one makes the curve loop back on itself.
    const along = (a: number, b: number): Pt[] => { const n = Math.ceil((b - a) / 0.2); return Array.from({ length: n + 1 }, (_, i) => [lerp(a, b, i / n), sill]); };
    const leading: Pt[] = [[front, belt(front)], [lerp(front, foot, 0.35), 0.66], [foot, 0.45], [foot + 0.01, sill + 0.05], [foot + 0.07, sill]];
    if (coupe) {
      const end = Math.min(zb + 0.02, s.zr - r - 0.06);
      line('side', [...leading, ...along(foot + 0.16, end - 0.18), [end - 0.09, sill], [end - 0.03, sill + 0.025], [end - 0.005, sill + 0.09], [end + 0.015, 0.62], [zb + 0.012, belt(zb)]]);
    } else {
      line('side', [[zb + 0.012, belt(zb)], [zb + 0.02, 0.6], [zb + 0.012, sill + 0.004]]);
    }
    const round: Pt[] = [];
    // Join the arch above the corner of the sill.
    const join = Math.PI - Math.asin((sill + 0.06 - wheelY) / r);
    // A window that ends ahead of the wheel: the door does too, and its edge runs straight up.
    if (rear < s.zr - r * 0.85) round.push([s.zr - r - 0.02, 0.42], [lerp(s.zr - r - 0.02, rear, 0.3), 0.64]);
    else for (let i = 0; i <= 8; i++) { const a = lerp(join, Math.PI * 0.66, i / 8); round.push([s.zr + Math.cos(a) * r, wheelY + Math.sin(a) * r]); }
    if (!coupe) line('side', [...leading, ...along(foot + 0.16, s.zr - r - 0.2), [s.zr - r - 0.1, sill], [s.zr - r - 0.03, sill + 0.016], ...round, [rear, belt(rear)]]);
    // Where the bumpers meet the wings: from the arch to the outer corner of the lamp.
    // A black or chrome bumper needs no line: it ends where the paint starts.
    if (!s.cladY && !d.bumper) for (const [end, lamp, zc, dir] of [['front', d.head, s.zf, -1], ['rear', d.tailLamp, s.zr, 1]] as const) {
      const view: View = { from: end, angle: lamp.angle }, [lx, ly] = lamp.shape.reduce((a, c) => (c[0] - c[1] > a[0] - a[1] ? c : a)), tip = s.cast(view, lx, ly), rise = Math.asin(0.16 / r);
      const a: Pt = [zc + dir * Math.cos(rise) * r, wheelY + Math.sin(rise) * r], b: Pt = [tip.z - dir * 0.012, tip.y - 0.016];
      line('side', [a, [lerp(a[0], b[0], 0.45), lerp(a[1], b[1], 0.3)], [lerp(a[0], b[0], 0.8), lerp(a[1], b[1], 0.68)], b]);
    }
    // Filler cap, drawn like everything else.
    // High enough to clear the rolled lip of the arch.
    const capZ = 0.24, capY = Math.max(s.creaseY(s.zr) - 0.05, wheelY + this.d.arch.lift + Math.sqrt((s.archR + (s.cladY ? 0.145 : 0.115)) ** 2 - capZ ** 2));
    line('side', ellipse(s.zr + capZ, capY, 0.075, 0.062, 26).concat([[s.zr + capZ + 0.075, capY]]), false);
    // Bonnet and boot.
    const cowl = d.cabin.roof[1][0] * L - 0.03, h = d.hoodLine, tip = -L / 2 + h.end;
    // Where the line meets a headlamp, the edge of the lamp takes its place.
    const headlamp = this.region({ from: 'front', angle: d.head.angle }, 'front', outline(d.head.shape, 0.03), true);
    let part: Pt[] = [];
    const draw = () => { if (part.length > 1) bins.seams.push(...both(this.seam('top', part))); part = []; };
    for (const q of through([[h.back, cowl], [lerp(h.back, h.front, 0.4), lerp(cowl, tip, 0.45)], [h.front, tip + 0.16], [h.front * 0.86, tip + 0.045], [h.front * 0.5, tip + 0.006], [0, tip]], 24)) {
      const at = s.cast('top', q[0], q[1]);
      if (headlamp(at.x, at.y, at.z) > 0.004) part.push(q); else draw();
    }
    draw();
    const deck = d.cabin.roof[d.cabin.roof.length - 2][0] * L + 0.02, back = L / 2 - 0.1, bw = d.hoodLine.back * 0.97;
    // The boot line stops short of the lamps.
    const lit = this.region({ from: 'rear', angle: d.tailLamp.angle }, 'rear', outline(d.tailLamp.shape, 0.03), true), p = new Vector3();
    let run = through([[bw, deck], [bw * 1.02, lerp(deck, back, 0.5)], [bw * 0.99, back - 0.05]], 6);
    const stop = run.findIndex(([x, z]) => lit(...p.copy(s.cast('top', x, z)).toArray()) < 0.012);
    if (stop > 1) run = run.slice(0, stop);
    bins.seams.push(...both(this.seam('top', run)));
    const lamp = Math.min(...d.tailLamp.shape.map((c) => c[1])), cut = lamp - 0.015;
    // Nor does it run across a grille.
    if (!d.rearOpenings.some((o) => inside(outline(o.shape))(0, cut) < 0)) line('rear', [[-bw * 0.92, cut], [0, cut], [bw * 0.92, cut]], false);
    this.lightBars(bins);
    for (const [bar, end] of [[d.noseBar, 'front'], [d.tailBar, 'rear']] as const) if (bar) bins.gloss.push(this.ribbon(end, through(bar.line), bar.width * 3, 0.002));
    for (const v of d.vents ?? []) bins.gloss.push(...both(this.skin('side', outline(v.map(([z, y, k]) => [z * L, y, k] as Corner)), 0.002)));
    // Rubbing strips: where paint meets plastic, and along both bumpers.
    if (s.cladY) for (const end of ['front', 'rear'] as const) {
      // Seen from the corner, so that it runs round to the arch in one piece.
      const angle = 0.75, side = (end === 'front' ? s.zf + L / 2 : L / 2 - s.zr) - s.archR - 0.09, far = s.W * 0.97 + Math.tan(angle) * side;
      bins.gloss.push(...both(this.ribbon({ from: end, angle }, Array.from({ length: 61 }, (_, i) => [(far * i) / 60, 0.415] as Pt), 0.022, 0.001, 0.006)));
    }
    if (s.cladY) bins.gloss.push(...both(this.ribbon('side', Array.from({ length: 24 }, (_, i) => { const z = lerp(s.zf + s.archR + 0.06, s.zr - s.archR - 0.06, i / 23); return [z, s.cladY!.at(z)] as Pt; }), 0.034, 0.002, 0.007)));
    // Black sill under the doors.
    bins.trim.push(...both(this.ribbon('side', Array.from({ length: 12 }, (_, i) => [lerp(s.zf + s.archR + 0.03, s.zr - s.archR - 0.03, i / 11), d.sill[1][1] + 0.045] as Pt), 0.055, 0.004, 0.006)));
  }

  private lightBars(bins: Bins): void {
    const { noseBar, tailBar } = this.d;
    if (noseBar) bins.head.push(this.ribbon('front', through(noseBar.line), noseBar.width, 0.005, 0.002));
    if (tailBar) bins.tail.push(this.ribbon('rear', through(tailBar.line), tailBar.width, 0.005, 0.002));
  }

  private fittings(bins: Bins): void {
    const s = this.surface, { d } = this, L = s.L, w = d.windows;
    // Mirrors: a rounded shell on a slim foot.
    const mz = w.from * L + 0.13, my = s.beltY(mz) + 0.085, root = s.cast('side', mz, my - 0.05).x, mx = root + 0.135;
    const shell = clean(this.plain ? new SphereGeometry(0.5, 8, 6) : new SphereGeometry(0.5, 22, 14)), sp = shell.getAttribute('position');
    for (let i = 0; i < sp.count; i++) {
      const x = sp.getX(i) * 2, y = sp.getY(i) * 2, z = sp.getZ(i) * 2, sq = (v: number, k: number) => Math.sign(v) * Math.abs(v) ** k;
      sp.setXYZ(i, sq(x, d.cladding ? 0.45 : 0.75) * 0.105 - Math.max(z, 0) * 0.012, sq(y, d.cladding ? 0.5 : 0.8) * 0.062 * (1 + 0.16 * x), z > 0 ? sq(z, 0.35) * 0.035 : z * 0.085);
    }
    shell.computeVertexNormals();
    const shells = both(shell.translate(mx, my, mz));
    // Black with the rest of the plastic; what is painted must not be left empty.
    if (d.cladding) bins.trim.push(...shells);
    this.painted = merge([...(d.cladding ? [clean(new BoxGeometry(0.001, 0.001, 0.001).translate(0, 0.4, 0))] : shells), ...(d.scoop ? [this.scoop(bins)] : [])]);
    if (this.plain) return;
    bins.chrome.push(...both(clean(place(new SphereGeometry(0.5, 16, 10).scale(0.165, 0.088, 0.012), mx, my, mz + 0.034))));
    bins.gloss.push(...both(place(new CapsuleGeometry(0.014, 0.1, 4, 8), root + 0.045, my - 0.05, mz, 0, 0, Math.PI / 2 - 0.35)));
    // Handles sit on the crease.
    for (const z of [w.pillar * L - 0.17, ...(d.doors ? [] : [lerp(w.pillar * L, w.to * L, 0.8) - 0.15])]) {
      const y = s.creaseY(z) + 0.002, p = s.cast('side', z, y);
      this.handles.push(p.clone());
      if (this.made) continue;
      bins.chrome.push(...both(place(new CapsuleGeometry(0.0105, 0.15, 4, 10).rotateX(Math.PI / 2), p.x + 0.012, p.y, p.z)));
      const hollow = this.skin('side', ellipse(z, y - 0.004, 0.06, 0.02, 20), 0.0015);
      // An area, not a line: nothing for the shader to widen.
      (hollow.getAttribute('normal').array as Float32Array).fill(0);
      bins.seams.push(...both(hollow));
    }
    // Plate, reversing lamps, badge.
    const py = d.plateY, back = Math.max(...[-0.05, 0, 0.05].map((h) => s.cast('rear', 0, py + h).z));
    bins.plate.push(clean(place(new BoxGeometry(0.36, 0.105, 0.012), 0, py, back + 0.008)));
    bins.reverse.push(this.skin('rear', outline([[-0.075, 0.365, 0.01], [0.075, 0.365, 0.01], [0.065, 0.325, 0.01], [-0.065, 0.325, 0.01]]), 0.004));
    if (d.badge) for (const [view, y] of [['front', d.badge[0]], ['rear', d.badge[1]]] as const) {
      const b = s.cast(view, 0, y), n = s.normal(b);
      bins.chrome.push(clean(new TorusGeometry(0.033, 0.0055, 8, 28).lookAt(n).translate(b.x + n.x * 0.004, b.y + n.y * 0.004, b.z + n.z * 0.004)));
      bins.chrome.push(clean(new CylinderGeometry(0.014, 0.014, 0.008, 6).rotateX(Math.PI / 2).lookAt(n).translate(b.x + n.x * 0.004, b.y + n.y * 0.004, b.z + n.z * 0.004)));
    }
    // Third brake lamp along the top of the rear screen.
    bins.tail.push(this.ribbon('rear', Array.from({ length: 9 }, (_, i) => [lerp(-0.17, 0.17, i / 8), d.backlight.top - 0.045] as Pt), 0.014, 0.004, 0.003));
    // Wipers.
    for (const x of [-0.42, 0.18]) {
      const y0 = d.screen.base + 0.012;
      bins.trim.push(this.ribbon('front', [[x, y0], [x + 0.2, y0 + 0.018], [x + 0.44, y0 + 0.026]], 0.014, 0.012, 0.006));
    }
    // Cowl under the screen. Laid from above: seen from the front this part of the body is almost edge on.
    const foot = s.screenZ(d.screen.base - 0.012), half = s.screenHalf(d.screen.base, 'front') - 0.13;
    bins.trim.push(this.ribbon('top', Array.from({ length: 25 }, (_, i) => { const x = lerp(-1, 1, i / 24) * half; return [x, foot - 0.012 + d.cabin.bowFront * x * x] as Pt; }), 0.036, 0.006));
  }
  /** Mirror shells and bonnet scoop, painted with the body. */
  painted!: BufferGeometry;

  /** A long low hump that starts as a raised mouth and sinks into the bonnet towards the screen. */
  private scoop(bins: Bins): BufferGeometry {
    const s = this.surface, z1 = this.d.cabin.roof[1][0] * s.L - 0.1, z0 = z1 - 0.86, n = 22, m = 18, pos: number[] = [], idx: number[] = [], half = 0.25;
    const height = (u: number, v: number) => (0.105 - 0.09 * v ** 1.6) * (1 - Math.abs(u) ** 5) ** 0.6;
    for (let i = 0; i <= n; i++) for (let k = 0; k <= m; k++) {
      const v = i / n, u = lerp(-1, 1, k / m), x = u * half * (1 - 0.14 * v), z = lerp(z0, z1, v) + 0.03 * u * u * (1 - v);
      pos.push(x, s.cast('top', x, z).y - 0.006 + height(u, v), z);
      if (i && k) { const a = (i - 1) * (m + 1) + k - 1; idx.push(a, a + m + 1, a + 1, a + 1, a + m + 1, a + m + 2); }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    // The mouth: a dark face just inside the leading edge, split by two blades.
    const face: Pt[] = Array.from({ length: m + 1 }, (_, k) => { const u = lerp(-1, 1, k / m); return [u * half * 0.985, height(u, 0) - 0.008]; }), fp: number[] = [], fi: number[] = [];
    face.forEach(([x, h], k) => { const y = s.cast('top', x, z0).y - 0.01, z = z0 + 0.012 + 0.03 * (x / half) ** 2; fp.push(x, y, z, x, y + Math.max(h, 0), z); if (k) { const a = (k - 1) * 2; fi.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); } });
    const mouth = new BufferGeometry();
    mouth.setAttribute('position', new BufferAttribute(new Float32Array(fp), 3));
    mouth.setIndex(fi);
    mouth.computeVertexNormals();
    bins.cavity.push(mouth);
    for (const h of [0.035, 0.068]) bins.chrome.push(clean(place(new BoxGeometry(half * 1.72, 0.006, 0.012), 0, s.cast('top', 0, z0).y + h, z0 + 0.004)));
    return clean(g);
  }

  private stripes(): BufferGeometry {
    const s = this.surface, { d } = this, L = s.L, r = d.cabin.roof, list: BufferGeometry[] = [];
    for (const [a, b] of [[-L / 2 + d.hoodLine.end + 0.02, r[1][0] * L - 0.05], [r[r.length - 2][0] * L + 0.04, L / 2 - 0.1], [r[2][0] * L + 0.12, r[r.length - 3][0] * L - 0.06]]) {
      for (const x of [-0.17, 0.17]) list.push(this.ribbon('top', Array.from({ length: 22 }, (_, i) => [x, lerp(a, b, i / 21)] as Pt), 0.2, 0.0022));
    }
    return merge(list);
  }

  /** Trailing face of the rear bumper at a height. */
  tailZ(x: number, y: number): number { return this.surface.cast('rear', x, y).z; }

  /**
   * Boot spoilers drawn for the sedans: a lip that grows out of the panel, a low bridge whose ends curve down
   * into the boot, and a taller race wing.
   */
  spoiler(kind: number): { paint: BufferGeometry; dark: BufferGeometry | null } {
    const s = this.surface, L = s.L, half = Math.min(s.cast('top', 9, L / 2 - 0.2).x, s.W * 0.86), list: BufferGeometry[] = [];
    /** Aerofoil swept through points across the car. */
    const blade = (path: [number, number, number][], chord: number, thick: number, pitch: number) => {
      const prof: Pt[] = [];
      for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2, c = Math.cos(a), w = Math.sin(a); prof.push([(c * chord) / 2, w * thick * (w > 0 ? 0.75 : 0.35) * (0.65 - 0.35 * c) + (c * c * chord * pitch) / 2 * Math.sign(c) ]); }
      const pos: number[] = [], idx: number[] = [], n = prof.length, a = new Vector3(), b = new Vector3();
      path.forEach((p, i) => {
        a.set(...path[Math.max(0, i - 1)]); b.set(...path[Math.min(path.length - 1, i + 1)]).sub(a).normalize();
        // The section leans with the path, so the ends can turn down.
        for (const [z, y] of prof) pos.push(p[0] - b.y * y, p[1] + b.x * y, p[2] + z);
        if (i) for (let k = 0; k < n; k++) { const q = (i - 1) * n + k, r = (i - 1) * n + ((k + 1) % n); idx.push(q, q + n, r, r, q + n, r + n); }
      });
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      return g;
    };
    const row = (n: number, f: (u: number) => [number, number, number]) => Array.from({ length: n + 1 }, (_, i) => f(lerp(-1, 1, i / n)));
    const deck = (x: number, z: number) => s.cast('top', x, z).y;
    if (kind === 1) {
      const z = Math.min(L / 2 - 0.115 - this.d.tail.sweep * 0.1, this.tailZ(0, this.deckY - 0.03) - 0.055);
      list.push(blade(row(28, (u) => { const x = u * half * 0.94, zz = z - this.d.tail.sweep * 0.8 * u * u * u * u; return [x, deck(x, zz) + 0.008 - 0.014 * u ** 8 - 0.05 * u ** 24, zz]; }), 0.17, 0.05, 0.22));
      return { paint: merge(list), dark: null };
    }
    if (kind === 2 && this.made) return { paint: this.made.wing.clone(), dark: null };
    if (kind === 2) {
      // The feet stand on the flat of the boot: further out it rolls down into the lamps.
      const z = L / 2 - 0.27, chord = 0.19, y = deck(0, z) + 0.135, low = (x: number) => Math.min(deck(x, z - chord / 2), deck(x, z + chord / 2));
      let foot = half * 0.9;
      while (foot > 0.4 && low(foot + 0.03) < deck(0, z) - 0.07) foot -= 0.01;
      list.push(blade(row(44, (u) => { const k = Math.min(1, Math.max(0, (Math.abs(u) - 0.8) / 0.2)), x = Math.sign(u) * (Math.min(Math.abs(u), 0.8) / 0.8 * (foot - 0.07) + 0.075 * Math.sin((k * Math.PI) / 2)); return [x, lerp(y, low(x) - 0.015, 1 - Math.cos((k * Math.PI) / 2)) - 0.012 * u * u, z - 0.03 * u * u]; }), chord, 0.034, 0.1));
      list.push(place(new CapsuleGeometry(0.014, 0.1, 4, 8).scale(0.8, 1, 4), 0, (y + deck(0, z)) / 2, z));
      return { paint: merge(list), dark: null };
    }
    const z = L / 2 - 0.14, y = deck(0, z) + 0.29, span = s.W * 0.92, dark: BufferGeometry[] = [];
    list.push(blade(row(24, (u) => [u * span, y - 0.02 * u * u, z + 0.03 * u * u]), 0.27, 0.036, 0.14));
    for (const e of [-1, 1]) {
      const plate = new ExtrudeGeometry(new Shape([[-0.17, 0.045], [0.16, 0.075], [0.175, 0.06], [0.16, -0.085], [0.14, -0.1], [-0.02, -0.1], [-0.16, -0.035]].map(([a, h]) => new Vector2(a, h))), { depth: 0.012, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(0.006, 0, 0);
      dark.push(place(plate, e * span, y - 0.02, z + 0.02), place(new BoxGeometry(0.014, y - deck(e * 0.42, z) + 0.02, 0.09), e * 0.42, (y + deck(e * 0.42, z)) / 2 - 0.012, z, 0.12));
    }
    return { paint: merge(list), dark: merge(dark) };
  }

  /** A tuning part that only exists in the Blender model; null without one. */
  kit(name: string): { paint?: BufferGeometry; dark?: BufferGeometry } | null {
    const [paint, dark] = ['paint', 'dark'].map((k) => this.made?.kit.get(`${name}_${k}`)?.clone());
    return paint || dark ? { paint, dark } : null;
  }

  // --- What the tuning parts need -----------------------------------------------------------------

  /** Skin stretched over cross-sections with the same number of corners, crisp where they turn sharply. The ends are left open: they belong inside the body. */
  private loft(rings: Vector3[][]): BufferGeometry {
    const n = rings[0].length, idx: number[] = [], g = new BufferGeometry().setFromPoints(rings.flat());
    for (let i = 1; i < rings.length; i++) for (let k = 0; k < n; k++) { const a = (i - 1) * n + k, b = (i - 1) * n + ((k + 1) % n); idx.push(a, b, a + n, b, b + n, a + n); }
    // Outward whichever way round the sections were given.
    const m = rings[rings.length >> 1], next = rings[(rings.length >> 1) + 1], mid = m.reduce((c, p) => c.add(p), new Vector3()).divideScalar(n), v = new Vector3().subVectors(m[1], m[0]).cross(new Vector3().subVectors(next[0], m[0]));
    g.setIndex(v.dot(new Vector3().subVectors(m[0], mid).add(m[1]).sub(mid)) > 0 ? idx : idx.reverse());
    return clean(toCreasedNormals(g, 0.6));
  }

  /** Chrome bar across one end of the car: it follows the body round both corners and sinks into the flank ahead of the wheel. */
  private bumper(end: 'front' | 'rear', [lo, hi]: [number, number]): BufferGeometry {
    const s = this.surface, angle = 0.75, over = s.L / 2 - Math.abs(s.axleZ(end === 'front')) - s.archR, far = s.W * 0.97 + Math.tan(angle) * over * 0.72, n = this.plain ? 8 : 40;
    const half = Array.from({ length: n + 1 }, (_, i) => { const t = i / n, p = s.cast({ from: end, angle }, far * t, (lo + hi) / 2); return { p, dir: s.normal(p).setY(0).normalize(), sink: 0.075 * Math.max(0, (t - 0.9) / 0.1) ** 2 }; });
    half[0].dir.setX(0).normalize();
    const all = [...half.slice(1).reverse().map(({ p, dir, sink }) => ({ p: p.clone().setX(-p.x), dir: dir.clone().setX(-dir.x), sink })), ...half];
    // Upper and lower edges rolled, the face slightly domed.
    const section: Pt[] = [[-0.05, 1], [0.03, 1], [0.045, 0.97], [0.055, 0.9], [0.06, 0.78], [0.063, 0.5], [0.059, 0.24], [0.052, 0.1], [0.04, 0.025], [0.026, 0], [-0.05, 0]];
    return this.loft(all.map(({ p, dir, sink }) => section.map(([k, t]) => p.clone().addScaledVector(dir, k - sink).setY(lerp(lo, hi, t)))));
  }

  /**
   * Lip that grows out of a bumper: it leaves the body at `top`, runs out to an edge `out` ahead of it at `bottom` and
   * goes back underneath. Towards its ends it sinks into the body.
   */
  lip(axis: 'front' | 'rear', top: number, bottom: number, halfWidth: number, out: number, thick: number): BufferGeometry {
    const s = this.surface, n = 48, reach = Math.min(halfWidth, s.W * 0.9);
    return this.loft(Array.from({ length: n + 1 }, (_, i) => {
      const u = lerp(-1, 1, i / n), p = s.cast(axis, Math.sin((u * Math.PI) / 2) * reach, top), dir = s.normal(p).setY(0).normalize(), e = (out + 0.03) * (1 - u ** 8) - 0.03, low = lerp(bottom, top - thick - 0.004, u ** 10);
      return ([[-0.06, top], [0.002, top], [e * 0.45, lerp(top, low + thick, 0.72)], [e * 0.93, low + thick], [e, low + thick * 0.72], [e, low + thick * 0.28], [e * 0.96, low], [-0.22, low]] as Pt[]).map(([k, y]) => p.clone().addScaledVector(dir, Math.min(k, Math.max(e, 0.002))).setY(y));
    }));
  }

  /** Small wing on the corner of the front bumper: it follows the body, rises to the rear and sinks back in at both ends. */
  canard(y: number): BufferGeometry {
    const s = this.surface, z = -s.L / 2 + 0.3, n = 14;
    return this.loft(Array.from({ length: n + 1 }, (_, i) => {
      const t = i / n, h = y + 0.05 * t * t, p = s.cast('side', z + 0.26 * t, h), dir = s.normal(p).setY(0).normalize(), e = 0.075 * Math.sin(Math.PI * t ** 0.7) ** 0.7 - 0.01;
      return ([[-0.04, 0.005], [e, 0.005], [e + 0.003, 0], [e, -0.005], [-0.04, -0.005]] as Pt[]).map(([k, d]) => p.clone().addScaledVector(dir, k).setY(h + d + Math.max(k, 0) * 0.12));
    }));
  }

  /** Upright blade under the rear bumper, its top and front inside the body. */
  fin(x: number, top: number, bottom: number): BufferGeometry {
    const z = this.surface.cast('rear', x, top).z, side = ([[z - 0.34, top], [z - 0.34, bottom + 0.05], [z - 0.24, bottom], [z + 0.012, bottom + 0.012], [z + 0.03, bottom + 0.03], [z - 0.01, top]] as Pt[]);
    return clean(new ExtrudeGeometry(new Shape(side.map(([a, b]) => new Vector2(a, b))), { depth: 0.012, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(x + 0.006, 0, 0));
  }
}
