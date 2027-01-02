import { Vector3 } from 'three';
import { clamp, lerp, smoothstep } from '../../core/math';
import type { CarDims } from '../../core/types';
import { Curve, type Pt } from './curves';
import type { Form, SedanDesign } from './design';

/** Smooth maximum: joins two surfaces with a round edge about `k` wide and no jump in curvature, so that a reflection runs over the joint unbroken. */
const blend = (a: number, b: number, k: number) => { const r = k * 1.5, h = Math.max(r - Math.abs(a - b), 0) / r; return Math.max(a, b) + (h * h * h * r) / 6; };
/** Zero below nothing, x above it, with a corner of radius r. */
const ramp = (x: number, r: number) => (x + Math.sqrt(x * x + r * r)) / 2;
/** A long swelling without an edge. */
const swell = (x: number, reach: number) => { const u = 1 - (x / reach) ** 2; return u > 0 ? u * u * u : 0; };
const bell = (v: number) => Math.exp(-v * v);

/** How an outline is thrown onto the body: straight along an axis, or at an angle round a corner. */
export type View = 'side' | 'front' | 'rear' | 'top' | { from: 'front' | 'rear'; angle: number };

/**
 * The body as one implicit surface. Bonnet, wings, flanks, pillars and roof are blended into each other
 * instead of being separate boxes, which is what keeps every edge soft.
 */
export class SedanSurface {
  readonly L: number;
  readonly W: number;
  readonly zf: number;
  readonly zr: number;
  readonly archR: number;
  /** Upper edge of the black plastic, when there is any. */
  readonly cladY: Curve | null;
  private readonly cabinFrom: number; private readonly cabinTo: number;
  private readonly top: Curve; private readonly plan: Curve; private readonly crown: Curve; private readonly ridge: Curve;
  private readonly sill: Curve; private readonly line: Curve; private readonly nose: Curve; private readonly tail: Curve;
  private readonly roof: Curve; private readonly roofSlope: Curve; private readonly glassW: Curve; private readonly belt: Curve; private readonly low: Curve;

  constructor(readonly d: SedanDesign, readonly dims: CarDims) {
    const L = (this.L = dims.length), a = -L / 2 - 0.3, b = L / 2 + 0.3;
    const soft = d.soft ?? 1, along = (k: [number, number][]) => new Curve(k.map(([z, v]) => [z * L, v]), a, b, Math.round(70 * soft));
    this.low = along(d.form.line);
    this.cladY = d.cladding ? along(d.cladding) : null;
    this.W = dims.width / 2;
    this.zf = -dims.wheelbase / 2 + dims.axleOffset;
    this.zr = dims.wheelbase / 2 + dims.axleOffset;
    this.archR = dims.wheelRadius * d.arch.size;
    this.top = along(d.top);
    this.plan = along(d.plan.map(([z, v]) => [z, v * this.W]));
    this.crown = along(d.crown); this.ridge = along(d.ridge); this.sill = along(d.sill); this.line = along(d.crease);
    this.belt = along(d.belt); this.glassW = along(d.cabin.width.map(([z, v]) => [z, v * this.W]));
    this.roof = new Curve(d.cabin.roof.map(([z, v]) => [z * L, v]), a, b, Math.round(34 * soft));
    this.cabinFrom = d.cabin.roof[0][0] * L;
    this.cabinTo = d.cabin.roof[d.cabin.roof.length - 1][0] * L;
    const h = 0.01, slope: [number, number][] = [];
    for (let z = a; z <= b; z += 0.02) slope.push([z, (this.roof.at(z + h) - this.roof.at(z - h)) / (2 * h)]);
    this.roofSlope = new Curve(slope, a, b, 3);
    this.nose = new Curve(d.nose.profile, 0, 1.2, 8);
    this.tail = new Curve(d.tail.profile, 0, 1.3, 8);
  }

  axleZ(front: boolean): number { return front ? this.zf : this.zr; }
  beltY(z: number): number { return this.belt.at(z); }
  creaseY(z: number): number { return this.line.at(z); }
  underY(z: number): number { return this.sill.at(z); }
  topY(z: number): number { return this.top.at(z); }

  /** Distance from the nearest wheel centre, seen from the side. */
  wheelDistance(y: number, z: number): number {
    const r = this.dims.wheelRadius + this.d.arch.lift;
    return Math.hypot(z - (z < (this.zf + this.zr) / 2 ? this.zf : this.zr), y - r);
  }

  private lower(ax: number, y: number, z: number): number {
    const { d, zf, zr } = this, hw = this.plan.at(z), top = this.top.at(z);
    let side = this.panel(hw, y, z, d.form);
    // Rolled lip round each arch.
    const wd = this.wheelDistance(y, z);
    if (wd < this.archR + 0.3) side += d.arch.lip * bell((wd - this.archR - 0.012) / (wd > this.archR ? d.arch.spread : 0.05)) * smoothstep(0.12, 0.34, y);
    side += d.skirt * smoothstep(0.3, 0.2, y) * bell((z - (zf + zr) / 2) / 1.05);
    const f = ax / Math.max(hw, 0.3), f2 = f * f;
    let yt = top - this.crown.at(z) * f2 * f2 - 0.012 * f2;
    yt += this.ridge.at(z) * bell((ax - hw * d.ridgeAt) / 0.17);
    yt += d.bonnet.bulge * smoothstep(d.bonnet.width + 0.12, d.bonnet.width - 0.06, ax + (z + this.L / 2) * -0.06) * smoothstep(-0.47 * this.L, -0.36 * this.L, z) * smoothstep(-0.1 * this.L, -0.2 * this.L, z);
    yt += d.tail.duck * smoothstep(this.L / 2 - 0.34, this.L / 2 - 0.05, z) * (1 - 0.5 * f2);
    const front = this.nose.at(y) + d.nose.sweep * f2 * (0.45 + 0.55 * f2) - this.L / 2 - z;
    const rear = z - this.L / 2 + this.tail.at(y) + d.tail.sweep * f2 * (0.4 + 0.6 * f2);
    let v = blend(y - yt, ax - side, d.round.shoulder);
    v = blend(v, front, d.round.nose);
    v = blend(v, rear, d.round.tail);
    return blend(v, this.sill.at(z) - y, 0.07);
  }

  /** Half-width of the flank: a panel leaning in over the shoulder line, one under it, and a kick out towards the sill. */
  private panel(hw: number, y: number, z: number, f: Form): number {
    const { d, zf, zr } = this, line = this.line.at(z), up = ramp(y - line, f.edge), down = ramp(line - y, f.edge), low = this.low.at(z);
    const doors = smoothstep(zf + this.archR * 0.7, zf + this.archR + 0.45, z) * smoothstep(zr - this.archR * 0.7, zr - this.archR - 0.45, z);
    const over = 1 / (1 + Math.exp((y - line - 0.07) / 0.045));
    return hw - f.above[0] * up - f.above[1] * up * up - f.below * down + f.kick * doors * ramp(low - y, f.edge) - f.tuck * ramp(0.3 - y, 0.05) ** 2
      + (d.haunch.front * swell(z - zf, f.reach[0]) + d.haunch.rear * swell(z - zr, f.reach[1])) * over;
  }

  private cabin(ax: number, y: number, z: number): number {
    const { cabin } = this.d, mid = smoothstep(-0.02 * this.L, 0.14 * this.L, z), ax2 = ax * ax;
    // The screens are bowed: their edges sit further back (front) or further forward (rear) than the middle.
    const zz = z + lerp(-cabin.bowFront, cabin.bowRear, mid) * ax2, s = this.roofSlope.at(zz);
    const roof = (y - this.roof.at(zz) + cabin.crown * ax2) / Math.sqrt(1 + s * s);
    const up = Math.max(0, y - this.belt.at(z)), w = this.glassW.at(z) - cabin.lean * up - cabin.curve * up * up;
    // The roof line only means something between its ends.
    return Math.max(blend(roof, (ax - w) * 0.93, cabin.round), this.cabinFrom - z, z - this.cabinTo);
  }

  field = (x: number, y: number, z: number): number => {
    const ax = Math.abs(x), a = this.lower(ax, y, z);
    if (y < 0.5) return a;
    const b = this.cabin(ax, y, z);
    return -blend(-a, -b, this.d.cabin.fillet);
  };

  /** Height of the roof rail: where the roof turns into the side glass. */
  railY(z: number): number {
    const { cabin } = this.d, w = this.glassW.at(z) - cabin.lean * 0.36, mid = smoothstep(-0.02 * this.L, 0.14 * this.L, z);
    return this.roof.at(z + lerp(-cabin.bowFront, cabin.bowRear, mid) * w * w) - cabin.crown * w * w - cabin.round * 0.25;
  }

  /** Where the windscreen reaches a height, in the middle of the car. */
  screenZ(y: number): number {
    let z = this.d.cabin.roof[2][0] * this.L;
    while (z > this.cabinFrom && this.roof.at(z) > y) z -= 0.005;
    return z;
  }

  /** Half-width of the front or rear screen opening between the pillars at a height. */
  screenHalf(y: number, end: 'front' | 'rear'): number {
    const r = this.d.cabin.roof, mid = ((r[2][0] + r[r.length - 3][0]) / 2) * this.L, dir = end === 'front' ? -1 : 1;
    let z = mid;
    while (Math.abs(z) < this.L / 2 && this.roof.at(z) > y) z += dir * 0.01;
    const { cabin } = this.d, at = (q: number) => this.glassW.at(q) - cabin.lean * (y - this.belt.at(q)) - cabin.curve * Math.max(0, y - this.belt.at(q)) ** 2;
    const w = at(z);
    return at(z + (end === 'front' ? cabin.bowFront : -cabin.bowRear) * w * w);
  }

  /** Where a ray enters the body, or null when it goes past. */
  private march(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, far: number): Vector3 | null {
    let t = 0, prev = 0;
    for (let i = 0; i < 90 && t < far; i++) {
      const f = this.field(ox + dx * t, oy + dy * t, oz + dz * t);
      if (f < 0.0002) {
        let a = prev, b = t;
        for (let k = 0; k < 14; k++) { const m = (a + b) / 2; if (this.field(ox + dx * m, oy + dy * m, oz + dz * m) < 0) b = m; else a = m; }
        return new Vector3(ox + dx * b, oy + dy * b, oz + dz * b);
      }
      prev = t;
      t += clamp(f * 0.8, 0.0008, 0.3);
    }
    return null;
  }

  /** Direction a view looks in, for the right-hand side of the car. */
  static direction(view: View): Vector3 {
    if (view === 'side') return new Vector3(-1, 0, 0);
    if (view === 'top') return new Vector3(0, -1, 0);
    if (view === 'front') return new Vector3(0, 0, 1);
    if (view === 'rear') return new Vector3(0, 0, -1);
    return new Vector3(-Math.sin(view.angle), 0, (view.from === 'front' ? 1 : -1) * Math.cos(view.angle));
  }

  /** Coordinates of a point of the body in a view. The inverse of `cast`. */
  toView(view: View, x: number, y: number, z: number): Pt {
    if (view === 'side') return [z, y];
    if (view === 'top') return [x, z];
    if (typeof view === 'string') return [x, y];
    // Slide along the ray until it meets the plane of the nose or tail.
    const depth = view.from === 'front' ? z + this.L / 2 : this.L / 2 - z;
    return [Math.abs(x) + Math.tan(view.angle) * depth, y];
  }

  /** The point of the body under (a, b) in a view, or the closest one towards the middle. */
  cast(view: View, a: number, b: number): Vector3 {
    const dir = SedanSurface.direction(view), H = 1.7;
    for (let k = 0, s = a; k < 40; k++, s *= 0.985) {
      const o = view === 'side' ? [this.W + 0.12, b, a] : view === 'top' ? [s, H, b] : view === 'front' ? [s, b, -this.L / 2 - 0.1] : view === 'rear' ? [s, b, this.L / 2 + 0.1]
        : [s, b, view.from === 'front' ? -this.L / 2 : this.L / 2];
      // An angled ray starts outside the car, back along its own direction.
      if (typeof view !== 'string') { o[0] -= dir.x * 0.4; o[2] -= dir.z * 0.4; }
      const p = this.march(o[0], o[1], o[2], dir.x, dir.y, dir.z, view === 'top' ? H : view === 'side' ? this.W : this.L * 0.62);
      if (p) return p;
      if (view === 'side') break;
    }
    return new Vector3(view === 'side' ? this.W * 0.5 : a, view === 'top' ? 0.7 : b, view === 'side' ? a : view === 'top' ? b : 0);
  }

  normal(p: Vector3): Vector3 {
    const e = 0.003, f = this.field;
    return new Vector3(f(p.x + e, p.y, p.z) - f(p.x - e, p.y, p.z), f(p.x, p.y + e, p.z) - f(p.x, p.y - e, p.z), f(p.x, p.y, p.z + e) - f(p.x, p.y, p.z - e)).normalize();
  }
}
