import { BufferAttribute, BufferGeometry, InstancedMesh, Mesh, Sphere, Vector3 } from 'three';
import type { Object3D } from 'three';

/** Meshes smaller than this, in triangles, are not worth more draw calls. */
const WORTH = 3000;

/** The triangles of an indexed mesh sorted into ground cells. The parts share its vertices; each knows its own bounds. */
export function splitGeometry(g: BufferGeometry, cell: number): BufferGeometry[] {
  const index = g.index!, pos = g.getAttribute('position'), cells = new Map<string, number[]>();
  for (let t = 0; t < index.count; t += 3) {
    const a = index.getX(t), b = index.getX(t + 1), c = index.getX(t + 2);
    const key = `${Math.floor((pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3 / cell)}:${Math.floor((pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3 / cell)}`;
    (cells.get(key) ?? cells.set(key, []).get(key)!).push(a, b, c);
  }
  const p = new Vector3();
  return [...cells.values()].map((ids) => {
    const part = new BufferGeometry();
    for (const name of Object.keys(g.attributes)) part.setAttribute(name, g.attributes[name]);
    part.setIndex(new BufferAttribute(pos.count > 65535 ? new Uint32Array(ids) : new Uint16Array(ids), 1));
    const lo = new Vector3(Infinity, Infinity, Infinity), hi = new Vector3(-Infinity, -Infinity, -Infinity);
    for (const i of ids) { p.fromBufferAttribute(pos, i); lo.min(p); hi.max(p); }
    part.boundingSphere = new Sphere(lo.clone().add(hi).multiplyScalar(0.5), lo.distanceTo(hi) / 2);
    return part;
  });
}

/** Cut the big one-piece meshes of a track up, so that what lies behind the camera is not drawn. */
export function splitLarge(root: Object3D, cell = 180): void {
  const big: Mesh[] = [];
  root.traverse((o) => {
    if (!(o instanceof Mesh) || o instanceof InstancedMesh || Array.isArray(o.material) || !o.frustumCulled || o.children.length) return;
    const g = o.geometry as BufferGeometry;
    if (!g.index || g.index.count / 3 < WORTH) return;
    if (!g.boundingSphere) g.computeBoundingSphere();
    if (g.boundingSphere!.radius > cell) big.push(o);
  });
  for (const mesh of big) {
    const [first, ...rest] = splitGeometry(mesh.geometry, cell);
    mesh.geometry = first;
    for (const part of rest) { const m = mesh.clone(); m.geometry = part; mesh.parent!.add(m); }
  }
}
