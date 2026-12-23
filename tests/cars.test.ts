import { describe, expect, it } from 'vitest';
import type { BufferGeometry } from 'three';
import type { CarId } from '../src/core/types';
import { CAR_ORDER, CARS } from '../src/data/cars';
import { sedanBody } from '../src/vehicle/sedan/cache';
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
