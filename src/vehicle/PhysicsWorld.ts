import RAPIER from '@dimforge/rapier3d-compat';
import type { Terrain } from '../track/Terrain';
import type { TrackPath } from '../track/TrackPath';

const GROUND = 0x0001, CAR = 0x0002, SOLID = 0x0004;
/** Rapier packs membership in the high 16 bits and the filter in the low 16. */
const groups = (member: number, filter: number) => (member << 16) | filter;
export const GROUPS = {
  ground: groups(GROUND, CAR),
  car: groups(CAR, GROUND | CAR | SOLID),
  solid: groups(SOLID, CAR),
  wheelRay: groups(CAR, GROUND),
  sight: groups(CAR, GROUND | SOLID),
};

export interface SolidBox { x: number; y: number; z: number; hx: number; hy: number; hz: number; yaw: number }

export const FIXED_DT = 1 / 120;

let ready: Promise<void> | null = null;
export const initPhysics = () => (ready ??= RAPIER.init());

/** Owns the Rapier world and the static colliders of the loaded track. */
export class PhysicsWorld {
  readonly world: RAPIER.World;
  readonly events = new RAPIER.EventQueue(true);

  constructor() {
    this.world = new RAPIER.World({ x: 0, y: -11.5, z: 0 });
    this.world.timestep = FIXED_DT;
  }

  addTrack(path: TrackPath, terrain: Terrain | null): void {
    const n = path.count, edge = path.wall + 0.7;
    const verts = new Float32Array(n * 4 * 3), idx: number[] = [];
    for (let i = 0; i < n; i++) {
      const bottom = terrain ? path.py[i] - 2.5 : -0.6;
      [[-edge, bottom], [-edge, path.heightAt(i, -edge)], [edge, path.heightAt(i, edge)], [edge, bottom]].forEach(([lat, y], k) => {
        verts.set([path.px[i] - path.tz[i] * lat, y, path.pz[i] + path.tx[i] * lat], (i * 4 + k) * 3);
      });
      const a = i * 4, b = ((i + 1) % n) * 4;
      for (let k = 0; k < 3; k++) idx.push(a + k, a + k + 1, b + k, a + k + 1, b + k + 1, b + k);
    }
    this.addGround(verts, new Uint32Array(idx));
    if (terrain) {
      const m = terrain.mesh();
      this.addGround(m.positions, m.indices);
    } else {
      this.world.createCollider(
        RAPIER.ColliderDesc.cuboid(1500, 1, 1500).setTranslation(0, -1, 0).setCollisionGroups(GROUPS.ground).setFriction(0.3),
      );
    }
  }

  private addGround(verts: Float32Array, idx: Uint32Array): void {
    this.world.createCollider(
      RAPIER.ColliderDesc.trimesh(verts, idx, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES)
        .setCollisionGroups(GROUPS.ground).setFriction(0.3).setRestitution(0),
    );
  }

  addSolids(boxes: SolidBox[]): void {
    for (const b of boxes) {
      this.world.createCollider(
        RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz)
          .setTranslation(b.x, b.y, b.z)
          .setRotation({ x: 0, y: Math.sin(b.yaw / 2), z: 0, w: Math.cos(b.yaw / 2) })
          .setCollisionGroups(GROUPS.solid).setFriction(0.2).setRestitution(0.2),
      );
    }
  }

  /** Free distance along a unit ray before the ground or a building, up to max. */
  clear(from: RAPIER.Vector, dir: RAPIER.Vector, max: number): number {
    const hit = this.world.castRay(new RAPIER.Ray(from, dir), max, true, undefined, GROUPS.sight);
    return hit ? hit.timeOfImpact : max;
  }

  dispose(): void {
    this.events.free();
    this.world.free();
  }
}
