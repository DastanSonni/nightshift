import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { BufferGeometry } from 'three';
import type { CarId } from '../src/core/types';
import { CAR_ORDER, CARS } from '../src/data/cars';
import { sedanBody } from '../src/vehicle/sedan/cache';
import { inside, outline } from '../src/vehicle/sedan/curves';
import { DESIGNS } from '../src/vehicle/sedan/designs';
import { carve } from '../src/vehicle/sedan/mesher';
import { SedanBody } from '../src/vehicle/sedan/SedanBody';
import { SedanSurface } from '../src/vehicle/sedan/surface';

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
  it.each(CAR_ORDER)('%s: lips, canards and fins grow out of the bumper', (id) => {
    const b = sedanBody(id, CARS[id].dims, 'rival'), { field, W } = b.surface, y = b.chinY, r = b.rearChinY;
    // The first corners of every cross-section are the ones that must be hidden in the body.
    const depth = (g: BufferGeometry) => { const p = g.getAttribute('position'); let deepest = 1, out = -1; for (let i = 0; i < p.count; i++) { const f = field(p.getX(i), p.getY(i), p.getZ(i)); deepest = Math.min(deepest, f); out = Math.max(out, f); } return { deepest, out }; };
    for (const g of [b.lip('front', y + 0.07, y - 0.025, W * 0.9, 0.045, 0.03), b.lip('rear', r + 0.035, r - 0.03, W * 0.86, 0.04, 0.03), b.canard(y + 0.17), b.fin(0, r + 0.03, r - 0.07)]) {
      const { deepest, out } = depth(g);
      expect(deepest).toBeLessThan(-0.005);
      expect(out).toBeLessThan(0.14);
    }
  });
  it('keeps the tailpipe bays on the bumper, under the lamps', () => {
    for (const id of CAR_ORDER) {
      const { bay, tailLamp } = DESIGNS[id]!, s = sedanBody(id, CARS[id].dims, 'rival').surface;
      expect(bay.y + bay.h / 2, id).toBeLessThan(Math.min(...tailLamp.shape.map((c) => c[1])));
      for (const e of [-1, 1]) expect(s.cast('rear', bay.x + (e * bay.w) / 2, bay.y).z, id).toBeGreaterThan(s.L / 2 - 0.25);
    }
  });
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
  it.each(CAR_ORDER)('%s: no shut line turns back on itself', (id) => {
    SedanBody.recording = true;
    const { shuts } = new SedanBody(DESIGNS[id]!, CARS[id].dims, 0.105).finish();
    SedanBody.recording = false;
    expect(shuts.length).toBeGreaterThan(0);
    for (const { at: p } of shuts) for (let i = 2; i < p.length; i++) expect(p[i].clone().sub(p[i - 1]).angleTo(p[i - 1].clone().sub(p[i - 2])), `${p[i].toArray()}`).toBeLessThan(0.8);
  });
  it.each(CAR_ORDER)('%s: no shut line runs through a vent in the flank', (id) => {
    const b = sedanBody(id, CARS[id].dims, 'rival'), vents = (b.d.vents ?? []).map((v) => inside(outline(v.map(([z, y, k]) => [z * b.surface.L, y, k] as [number, number, number]))));
    at(b.parts.seams, (x, y, z) => { if (Math.abs(x) > b.surface.W * 0.8) for (const v of vents) expect(v(z, y)).toBeGreaterThan(0.01); });
  });
  it.each(CAR_ORDER)('%s: the filler cap clears the wheel arch', (id) => {
    const b = sedanBody(id, CARS[id].dims, 'rival'), s = b.surface, near = s.zr + 0.16, far = s.zr + 0.32;
    let gap = 1;
    at(b.parts.seams, (x, y, z) => { if (x > 0 && z > near && z < far && y < s.beltY(z) - 0.02) gap = Math.min(gap, s.wheelDistance(y, z) - s.archR); });
    expect(gap).toBeGreaterThan(0.02);
  });
});

describe('models from Blender', () => {
  it.each([...CAR_ORDER.map((id) => [id, ['skin', 'gaps', 'handles', 'wing']] as [string, string[]]), ['wheels', [0, 1, 2, 3, 4].flatMap((i) => [`rim${i}`, `dark${i}`])] as [string, string[]]])('%s has every part', (name, parts) => {
    const file = readFileSync(`public/models/${name}.glb`), { nodes } = JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12))) as { nodes: { name: string }[] };
    expect(nodes.map((n) => n.name).sort()).toEqual([...parts].sort());
  });
});

it('still finds the line of three.js that the headlights rewrite', async () => {
  const { ShaderChunk } = await import('three');
  await import('../src/vehicle/VehicleModel');
  expect(ShaderChunk.lights_fragment_begin).toContain('spotColor.a * smoothstep');
});

it('cuts a small hole out of the middle of a big flat panel and leaves no open joints', () => {
  const soup = { p: [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], n: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], idx: [0, 1, 2, 0, 2, 3] };
  const hole = carve(soup, (x, y) => Math.max(Math.abs(x - 0.7), Math.abs(y - 0.3)) - 0.05, 0.02), uses = new Map<string, number>();
  const area = (idx: number[]) => { let a = 0; for (let i = 0; i < idx.length; i += 3) { const [u, v, w] = [idx[i], idx[i + 1], idx[i + 2]].map((k) => [soup.p[k * 3], soup.p[k * 3 + 1]]); a += ((v[0] - u[0]) * (w[1] - u[1]) - (w[0] - u[0]) * (v[1] - u[1])) / 2; } return a; };
  // Splitting stops after five steps, so the corners of the hole are trimmed a little.
  expect(Math.abs(area(hole.idx) - 0.01)).toBeLessThan(0.001);
  expect(area(soup.idx) + area(hole.idx)).toBeCloseTo(1, 6);
  const all = [...soup.idx, ...hole.idx];
  for (let i = 0; i < all.length; i += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { const k = [all[i + a], all[i + b]].sort((x, y) => x - y).join(); uses.set(k, (uses.get(k) ?? 0) + 1); }
  // Only the outer border may have a triangle on one side alone.
  for (const [k, n] of uses) if (n === 1) { const [a, b] = k.split(',').map((i) => [soup.p[+i * 3], soup.p[+i * 3 + 1]]); expect([0, 1].some((c) => a[c] === b[c] && (a[c] === 0 || a[c] === 1)), k).toBe(true); }
});

it.each(Object.keys(DESIGNS) as CarId[])('%s: the bonnet stays under the windscreen and the boot under the rear one, or the glass is cut out of them', (id) => {
  const d = DESIGNS[id]!, { length: L } = CARS[id].dims, s = new SedanSurface(d, CARS[id].dims), r = d.cabin.roof, high = (a: number, b: number) => { let y = 0; for (let z = a; z < b; z += 0.03) for (const x of [0, 0.25, 0.5]) y = Math.max(y, s.cast('top', x, z).y); return y; };
  expect(high(-L / 2 + 0.3, r[1][0] * L - 0.12)).toBeLessThan(d.screen.base - 0.008);
  expect(high(r[r.length - 2][0] * L + 0.12, L / 2 - 0.1)).toBeLessThan(d.backlight.base - 0.008);
});
