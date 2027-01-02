// What Blender needs to finish a car: the closed body, the course of its shut lines and the places its fittings stand on.
import type { CarId } from '../../src/core/types';
import { CARS } from '../../src/data/cars';
import { DESIGNS } from '../../src/vehicle/sedan/designs';
import { polygonise, slopes } from '../../src/vehicle/sedan/mesher';
import { SedanBody } from '../../src/vehicle/sedan/SedanBody';

/** Grid size for the shut lines and fittings, m. */
const CELL = 0.042;
/** And for the skin: fine enough to hold a crease; Blender then thins it out where the panel is flat. */
const FINE = 0.019;

export function exportCar(id: CarId): object {
  const { dims } = CARS[id];
  SedanBody.recording = true;
  const b = new SedanBody(DESIGNS[id]!, dims, CELL).finish(), s = b.surface, L = s.L, skin = polygonise(s.field, [s.W + 0.14, 1.56, L / 2 + 0.06], 0.1, FINE);
  const deck = (x: number, z: number) => s.cast('top', x, z).y, low = (x: number) => Math.min(deck(x, zw - 0.095), deck(x, zw + 0.095)), zw = L / 2 - 0.27, half = Math.min(s.cast('top', 9, L / 2 - 0.2).x, s.W * 0.86);
  let foot = half * 0.9;
  while (foot > 0.4 && low(foot + 0.03) < deck(0, zw) - 0.07) foot -= 0.01;
  const across = (x: number) => Array.from({ length: 13 }, (_, i) => { const z = zw - 0.15 + i * 0.025; return [z, deck(x, z)]; });
  return {
    id, p: skin.p, n: slopes(s.field, skin.p, 0.024), idx: skin.idx,
    shuts: b.shuts.map((c) => ({ closed: c.closed, at: c.at.map((v) => v.toArray()), up: c.up.map((v) => v.toArray()) })),
    handles: b.handles.map((v) => ({ at: v.toArray(), up: s.normal(v).toArray() })),
    // Where the kit hangs: half width, axles, arches, undersides, tailpipe bays and lower lamp edges.
    fit: { W: s.W, L, zf: s.zf, zr: s.zr, arch: s.archR, front: b.chinY, rear: b.rearChinY, deck: b.deckY, bay: b.d.bay, sweep: b.d.tail.sweep, half, sill: Array.from({ length: 41 }, (_, i) => { const z = s.zf + ((s.zr - s.zf) * i) / 40; return [z, s.underY(z)]; }) },
    wing: { z: zw, foot, y: deck(0, zw) + 0.15, feet: across(foot), middle: across(0) },
  };
}
