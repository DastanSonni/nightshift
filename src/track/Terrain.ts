import { clamp, lerp, noise2, smoothstep } from '../core/math';
import type { TrackPath } from './TrackPath';

/** Height grid for the mountain. The road is cut into it, so the hillside always agrees with the tarmac. */
export class Terrain {
  readonly cell = 6;
  readonly size: number;
  readonly originX: number;
  readonly originZ: number;
  readonly heights: Float32Array;
  /** Distance to the nearest road centre at each vertex; used to place trees and rock. */
  readonly roadDist: Float32Array;

  constructor(path: TrackPath) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < path.count; i++) {
      x0 = Math.min(x0, path.px[i]); x1 = Math.max(x1, path.px[i]);
      z0 = Math.min(z0, path.pz[i]); z1 = Math.max(z1, path.pz[i]);
    }
    const margin = 190, span = Math.max(x1 - x0, z1 - z0) + margin * 2;
    this.size = Math.ceil(span / this.cell) + 1;
    this.originX = (x0 + x1) / 2 - span / 2;
    this.originZ = (z0 + z1) / 2 - span / 2;
    this.heights = new Float32Array(this.size * this.size);
    this.roadDist = new Float32Array(this.size * this.size);
    const flat = path.halfWidth + 1.6 + this.cell * 0.85;
    for (let iz = 0; iz < this.size; iz++) {
      for (let ix = 0; ix < this.size; ix++) {
        const x = this.originX + ix * this.cell, z = this.originZ + iz * this.cell;
        let near = Infinity, nearY = 0, w = 0, wy = 0;
        for (let i = 0; i < path.count; i += 4) {
          const d2 = (x - path.px[i]) ** 2 + (z - path.pz[i]) ** 2;
          if (d2 < near) { near = d2; nearY = path.py[i]; }
          const k = 1 / (d2 + 400); const kk = k * k;
          w += kk; wy += kk * path.py[i];
        }
        // Refine the nearest point at full resolution so steep road never pokes through.
        if (near < 900) {
          for (let i = 0; i < path.count; i++) {
            const d2 = (x - path.px[i]) ** 2 + (z - path.pz[i]) ** 2;
            if (d2 < near) { near = d2; nearY = path.py[i]; }
          }
        }
        const d = Math.sqrt(near);
        const away = Math.max(0, d - flat);
        const n = noise2(x / 82 + 7, z / 82 - 3);
        const lowFreq = Math.sign(n) * Math.abs(n) ** 0.62;
        const rough = noise2(x / 24, z / 24) * 0.5 + noise2(x / 11, z / 11) * 0.22;
        let h = wy / w;
        h += lowFreq * clamp(away * 1.05, 0, 40) + rough * clamp(away * 0.3, 0, 7);
        h -= smoothstep(20, 170, away) * 26;
        const cut = smoothstep(0, 13, away);
        const i = iz * this.size + ix;
        this.heights[i] = lerp(nearY - 0.3, h, cut);
        this.roadDist[i] = d;
      }
    }
  }

  heightAt(x: number, z: number): number {
    const fx = clamp((x - this.originX) / this.cell, 0, this.size - 1.001);
    const fz = clamp((z - this.originZ) / this.cell, 0, this.size - 1.001);
    const ix = Math.floor(fx), iz = Math.floor(fz), u = fx - ix, v = fz - iz, i = iz * this.size + ix, h = this.heights;
    return lerp(lerp(h[i], h[i + 1], u), lerp(h[i + this.size], h[i + this.size + 1], u), v);
  }

  roadDistAt(x: number, z: number): number {
    const ix = clamp(Math.round((x - this.originX) / this.cell), 0, this.size - 1);
    const iz = clamp(Math.round((z - this.originZ) / this.cell), 0, this.size - 1);
    return this.roadDist[iz * this.size + ix];
  }

  /** Vertices and indices shared by the visual mesh and the collider. */
  mesh(): { positions: Float32Array; indices: Uint32Array } {
    const n = this.size;
    const positions = new Float32Array(n * n * 3);
    for (let i = 0; i < n * n; i++) {
      positions[i * 3] = this.originX + (i % n) * this.cell;
      positions[i * 3 + 1] = this.heights[i];
      positions[i * 3 + 2] = this.originZ + Math.floor(i / n) * this.cell;
    }
    const indices = new Uint32Array((n - 1) * (n - 1) * 6);
    let k = 0;
    for (let z = 0; z < n - 1; z++) {
      for (let x = 0; x < n - 1; x++) {
        const a = z * n + x;
        indices.set([a, a + n, a + 1, a + 1, a + n, a + n + 1], k);
        k += 6;
      }
    }
    return { positions, indices };
  }
}
