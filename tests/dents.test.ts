import { Mesh, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { CAR_ORDER, CARS } from '../src/data/cars';
import { defaultVisual } from '../src/data/parts';
import { sedanBody } from '../src/vehicle/sedan/cache';
import { VehicleModel } from '../src/vehicle/VehicleModel';

// The glows are painted on a canvas, which Node does not have; nothing here looks at them.
const brush: object = new Proxy(() => brush, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : brush), set: () => true });
vi.stubGlobal('document', { createElement: () => ({ getContext: () => brush }) });

const STEP = 0.03, Z0 = -1, Y0 = 0.3, NZ = 67, NY = 21;

/** How far out the outermost surface of these meshes reaches, at each point of a grid laid over one side of the car. */
function reach(meshes: Mesh[], side: number): Float32Array {
  const out = new Float32Array(NZ * NY).fill(-9), v = [new Vector3(), new Vector3(), new Vector3()];
  for (const m of meshes) {
    const p = m.geometry.getAttribute('position'), idx = m.geometry.index, n = idx?.count ?? p.count;
    for (let i = 0; i < n; i += 3) {
      const [a, b, c] = v.map((q, k) => q.fromBufferAttribute(p, idx ? idx.getX(i + k) : i + k).applyMatrix4(m.matrixWorld));
      const area = (b.z - a.z) * (c.y - a.y) - (c.z - a.z) * (b.y - a.y);
      if (Math.abs(area) < 1e-12) continue;
      const at = (w: number, from: number) => (w - from) / STEP;
      for (let iz = Math.max(0, Math.ceil(at(Math.min(a.z, b.z, c.z), Z0))); iz <= Math.min(NZ - 1, at(Math.max(a.z, b.z, c.z), Z0)); iz++) {
        for (let iy = Math.max(0, Math.ceil(at(Math.min(a.y, b.y, c.y), Y0))); iy <= Math.min(NY - 1, at(Math.max(a.y, b.y, c.y), Y0)); iy++) {
          const z = Z0 + iz * STEP, y = Y0 + iy * STEP;
          const s = ((z - a.z) * (c.y - a.y) - (c.z - a.z) * (y - a.y)) / area, t = ((b.z - a.z) * (y - a.y) - (z - a.z) * (b.y - a.y)) / area;
          if (s < 0 || t < 0 || s + t > 1) continue;
          const k = iz * NY + iy;
          out[k] = Math.max(out[k], side * (a.x + (b.x - a.x) * s + (c.x - a.x) * t));
        }
      }
    }
  }
  return out;
}

/** Places where a cabin part lies outside everything else. */
function poking(model: VehicleModel): string[] {
  const { surface } = sedanBody(model.def.id, model.def.dims, 'player'), { wheelRadius } = model.def.dims, cabin: Mesh[] = [], skin: Mesh[] = [], out: string[] = [];
  model.root.updateMatrixWorld(true);
  model.root.traverse((o) => { if (o instanceof Mesh && !(o.parent instanceof Mesh)) { (o.geometry.name === 'cabin' ? cabin : skin).push(o); } });
  expect(cabin).toHaveLength(2);
  for (const side of [-1, 1]) {
    const inside = reach(cabin, side), outside = reach(skin, side);
    inside.forEach((x, k) => {
      const z = Z0 + Math.floor(k / NY) * STEP, y = Y0 + (k % NY) * STEP;
      // Behind a wheel there is no door to look through.
      if ([surface.zf, surface.zr].some((a) => Math.hypot(z - a, y - wheelRadius) < surface.archR)) return;
      if (x > 0 && outside[k] > 0 && x > outside[k]) out.push(`x ${(side * x).toFixed(2)} y ${y.toFixed(2)} z ${z.toFixed(2)} by ${(x - outside[k]).toFixed(3)}`);
    });
  }
  return out;
}

describe('dented doors', () => {
  it.each(CAR_ORDER)('keep the cabin of %s inside', (id) => {
    const model = VehicleModel.prepare(new VehicleModel(CARS[id], defaultVisual(id), { headlight: false, shadows: false, interior: true }));
    expect(poking(model).join('\n'), 'undamaged').toBe('');
    for (const [blows, strength] of [[1, 16], [3, 24]]) {
      model.repair();
      for (let i = 0; i < blows; i++) model.dent([-1, 1].map((s) => ({ point: new Vector3(s * 0.9, 0.55, -0.3 + i * 0.3), strength })));
      expect(poking(model).join('\n'), `${blows} at ${strength} m/s`).toBe('');
    }
  });
});
