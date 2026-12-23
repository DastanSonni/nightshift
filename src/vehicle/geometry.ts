import { type BufferGeometry, Matrix4 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Keep only what our materials read, so differently built geometries can be merged. */
export function clean(g: BufferGeometry): BufferGeometry {
  const out = g.index ? g : g.clone();
  if (!out.index) out.setIndex(Array.from({ length: out.getAttribute('position').count }, (_, i) => i));
  for (const name of Object.keys(out.attributes)) if (name !== 'position' && name !== 'normal') out.deleteAttribute(name);
  out.clearGroups();
  if (!out.getAttribute('normal')) out.computeVertexNormals();
  return out;
}
export const merge = (list: BufferGeometry[]): BufferGeometry => mergeGeometries(list.map(clean), false)!;
export const place = (g: BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): BufferGeometry => {
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  return g.translate(x, y, z);
};
export const mirrorX = (g: BufferGeometry): BufferGeometry => {
  const m = clean(g.clone()).applyMatrix4(new Matrix4().makeScale(-1, 1, 1)), idx = m.index!;
  const arr = Array.from(idx.array);
  for (let i = 0; i < arr.length; i += 3) [arr[i], arr[i + 1]] = [arr[i + 1], arr[i]];
  m.setIndex(arr);
  return m;
};
