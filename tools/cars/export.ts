// What Blender needs to finish a car: the closed body, the course of its shut lines and the places its fittings stand on.
import type { CarId } from '../../src/core/types';
import { CARS } from '../../src/data/cars';
import { DESIGNS } from '../../src/vehicle/sedan/designs';
import { polygonise, type Field } from '../../src/vehicle/sedan/mesher';
import { SedanBody } from '../../src/vehicle/sedan/SedanBody';

/** Grid size of the exported body, m. */
const CELL = 0.042;

/** Slope of the body over the width of a grid cell. Taken at a point, it would jump from side to side along a crease and leave teeth in the reflections. */
function slopes(f: Field, p: number[]): number[] {
  const n: number[] = [], h = CELL;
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

export function exportCar(id: CarId): object {
  const { dims } = CARS[id];
  SedanBody.recording = true;
  const b = new SedanBody(DESIGNS[id]!, dims, CELL).finish(), s = b.surface, L = s.L, skin = polygonise(s.field, [s.W + 0.14, 1.56, L / 2 + 0.06], 0.1, CELL);
  const deck = (x: number, z: number) => s.cast('top', x, z).y, low = (x: number) => Math.min(deck(x, zw - 0.095), deck(x, zw + 0.095)), zw = L / 2 - 0.27, half = Math.min(s.cast('top', 9, L / 2 - 0.2).x, s.W * 0.86);
  let foot = half * 0.9;
  while (foot > 0.4 && low(foot + 0.03) < deck(0, zw) - 0.07) foot -= 0.01;
  const across = (x: number) => Array.from({ length: 13 }, (_, i) => { const z = zw - 0.15 + i * 0.025; return [z, deck(x, z)]; });
  return {
    id, p: skin.p, n: slopes(s.field, skin.p), idx: skin.idx,
    shuts: b.shuts.map((c) => ({ closed: c.closed, at: c.at.map((v) => v.toArray()), up: c.up.map((v) => v.toArray()) })),
    handles: b.handles.map((v) => ({ at: v.toArray(), up: s.normal(v).toArray() })),
    wing: { z: zw, foot, y: deck(0, zw) + 0.15, feet: across(foot), middle: across(0) },
  };
}
