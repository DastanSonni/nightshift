import { Group, Mesh, MeshBasicMaterial, PlaneGeometry, Vector3 } from 'three';
import type { BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { splitGeometry, splitLarge } from '../src/track/chunks';

const ground = () => new PlaneGeometry(1000, 1000, 50, 50).rotateX(-Math.PI / 2);
const key = (g: BufferGeometry) => Array.from({ length: g.index!.count / 3 }, (_, t) => [0, 1, 2].map((k) => g.index!.getX(t * 3 + k)).join());

describe('track chunks', () => {
  it('keep every triangle exactly once, inside the bounds of their part', () => {
    const whole = ground(), parts = splitGeometry(whole, 180), p = new Vector3();
    expect(parts.length).toBeGreaterThan(20);
    expect(parts.flatMap(key).sort()).toEqual(key(whole).sort());
    for (const g of parts) for (let i = 0; i < g.index!.count; i++) {
      p.fromBufferAttribute(g.getAttribute('position'), g.index!.getX(i));
      expect(g.boundingSphere!.center.distanceTo(p)).toBeLessThanOrEqual(g.boundingSphere!.radius + 1e-3);
    }
  });
  it('replace a big mesh in place and leave small ones alone', () => {
    const root = new Group(), big = new Mesh(ground(), new MeshBasicMaterial()), small = new Mesh(new PlaneGeometry(900, 900), new MeshBasicMaterial());
    big.layers.set(1); big.receiveShadow = true; root.add(big, small);
    splitLarge(root);
    const parts = root.children.filter((o) => (o as Mesh).material === big.material) as Mesh[];
    expect(parts.length).toBeGreaterThan(20);
    for (const m of parts) { expect(m.layers.mask).toBe(2); expect(m.receiveShadow).toBe(true); }
    expect((small.geometry as PlaneGeometry).index!.count).toBe(6);
  });
});
