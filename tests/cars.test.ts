import { describe, expect, it } from 'vitest';
import type { BufferGeometry } from 'three';
import type { CarId } from '../src/core/types';
import { CAR_ORDER, CARS } from '../src/data/cars';
import { sedanBody } from '../src/vehicle/sedan/cache';
import { inside, outline } from '../src/vehicle/sedan/curves';
import { DESIGNS } from '../src/vehicle/sedan/designs';

const count = (g: BufferGeometry) => (g.index?.count ?? g.getAttribute('position').count) / 3;
const finite = (g: BufferGeometry) => g.getAttribute('position').array.every((v) => Number.isFinite(v));

describe('car bodies', () => {
  it('has a design for every car', () => { for (const id of CAR_ORDER) expect(DESIGNS[id], id).toBeDefined(); });
  it.each(CAR_ORDER.flatMap((id) => (['rival', 'far'] as const).map((level) => [id, level] as [CarId, 'rival' | 'far'])))('%s, %s: closed, in size and within budget', (id, level) => {
    const { dims } = CARS[id], b = sedanBody(id, dims, level), total = Object.values(b.parts).reduce((n, g) => n + (g ? count(g) : 0), 0);
    for (const [name, g] of Object.entries(b.parts)) if (g) expect(finite(g), `${id} ${name}`).toBe(true);
    b.parts.paint.computeBoundingBox();
    const box = b.parts.paint.boundingBox!;
    expect(box.max.z - box.min.z).toBeGreaterThan(dims.length * 0.95);
    expect(box.max.z - box.min.z).toBeLessThan(dims.length * 1.04);
    expect(box.max.x).toBeLessThan(dims.width / 2 + 0.1);
    // The skin clears the tyres.
    expect(b.surface.topY(b.axleZ(true)), 'front wing height').toBeGreaterThan(dims.wheelRadius * 1.9);
    expect(total, `${id} ${level} ${Math.round(total)} triangles`).toBeLessThan(level === 'far' ? 16000 : 60000);
  });
});

describe('fitted parts', () => {
  const at = (g: BufferGeometry, each: (x: number, y: number, z: number) => void) => { const p = g.getAttribute('position'); for (let i = 0; i < p.count; i++) each(p.getX(i), p.getY(i), p.getZ(i)); };
  const lampOf = (b: ReturnType<typeof sedanBody>, end: 'front' | 'rear') => {
    const l = end === 'front' ? b.d.head : b.d.tailLamp, within = inside(outline(l.shape, 0.03)), { L } = b.surface;
    return (x: number, y: number, z: number) => (end === 'front' ? z > -L * 0.22 : z < L * 0.22) ? 1 : within(...b.surface.toView({ from: end, angle: l.angle }, x, y, z));
  };
  it.each(CAR_ORDER)('%s: nothing is drawn or bolted over the lamps', (id) => {
    const b = sedanBody(id, CARS[id].dims, 'rival'), head = lampOf(b, 'front'), tail = lampOf(b, 'rear');
    let seams = 1, wing = 1;
    at(b.parts.seams, (x, y, z) => { seams = Math.min(seams, head(x, y, z), tail(x, y, z)); });
    expect(seams, 'shut lines').toBeGreaterThan(-0.005);
    // The part of the wing outside the body, seen from straight behind.
    at(b.spoiler(2).paint, (x, y, z) => { if (b.surface.field(x, y, z) > 0.005) wing = Math.min(wing, inside(outline(b.d.tailLamp.shape, 0.03))(Math.abs(x), y)); });
    expect(wing, 'street wing').toBeGreaterThan(0);
  });
  it.each(CAR_ORDER)('%s: the filler cap clears the wheel arch', (id) => {
    const b = sedanBody(id, CARS[id].dims, 'rival'), s = b.surface, near = s.zr + 0.16, far = s.zr + 0.32;
    let gap = 1;
    at(b.parts.seams, (x, y, z) => { if (x > 0 && z > near && z < far && y < s.beltY(z) - 0.02) gap = Math.min(gap, s.wheelDistance(y, z) - s.archR); });
    expect(gap).toBeGreaterThan(0.02);
  });
});
