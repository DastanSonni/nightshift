import { Vector3 } from 'three';
import type { Projection, TrackPath } from '../track/TrackPath';
import { FIXED_DT, GROUPS, type PhysicsWorld } from '../vehicle/PhysicsWorld';
import type { Vehicle } from '../vehicle/Vehicle';

/** Fastest a barrier may turn a car, rad/s. Enough to line it up with the road, not enough to disorient. */
const MAX_WALL_YAW = 2.4;

export interface Contact { point: Vector3; strength: number; vehicle: Vehicle }

/**
 * Barriers are solved against the track curve rather than as mesh colliders: a car sliding along a
 * curved wall never catches on a seam. Cars and buildings collide through Rapier.
 */
export class CollisionSystem {
  /** Contacts since the last render frame, for sparks. */
  readonly contacts: Contact[] = [];
  private readonly corner = new Vector3();
  private readonly normal = new Vector3();
  private readonly vel = new Vector3();
  private readonly local = new Vector3();
  private readonly probe: Projection = { index: 0, s: 0, lat: 0, y: 0 };

  constructor(private readonly world: PhysicsWorld, private readonly path: TrackPath, private readonly openWorld: boolean) {}

  private wallAt(index: number, side: -1 | 1): boolean {
    if (this.openWorld && this.path.py[index] < 0.8 && !this.path.inRange(index * this.path.step, this.path.def.tunnels)) return false;
    return this.path.hasWall(index, side);
  }

  /** Gap between the car body and the nearest barrier. */
  wallGap(v: Vehicle): number {
    const side = v.road.lat < 0 ? -1 : 1;
    if (v.road.index < 0 || !this.wallAt(v.road.index, side)) return 99;
    return this.path.wall - Math.abs(v.road.lat) - v.def.dims.width / 2;
  }

  solveWalls(v: Vehicle): void {
    const { path } = this, { physics } = v, { dims } = v.def;
    if (v.road.index < 0 || path.wall - Math.abs(v.road.lat) > dims.length * 0.62) return;
    if (Math.abs(physics.position.y - v.road.y) > 1.6) return;
    const mass = v.spec.mass, spin = Math.abs(physics.body.angvel().y);
    let touched = false;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        this.local.set(sx * (dims.width / 2 - 0.04), 0.45, sz * (dims.length / 2 - 0.1));
        this.corner.copy(this.local).applyQuaternion(physics.rotation).add(physics.position);
        path.project(this.corner.x, this.corner.z, v.road.index, this.probe, 4);
        const side = this.probe.lat < 0 ? -1 : 1;
        const depth = Math.abs(this.probe.lat) - path.wall;
        if (depth <= 0 || depth > 1.8 || !this.wallAt(this.probe.index, side)) continue;
        const i = this.probe.index;
        // Points back toward the road.
        this.normal.set(path.tz[i] * side, 0, -path.tx[i] * side);
        physics.velocityAt(this.corner, this.vel);
        const vn = this.vel.dot(this.normal);
        const r = this.corner.clone().sub(physics.position), arm = r.x * this.normal.z - r.z * this.normal.x;
        const invMass = 1 / mass + (arm * arm) / (mass * (dims.length ** 2 + dims.width ** 2) / 12);
        const push = Math.max(0, -vn * (vn < -3 ? 1.18 : 1)) + Math.min(depth * 5, 2.5);
        const j = push / invMass;
        const tangent = this.vel.x * path.tx[i] + this.vel.z * path.tz[i];
        const jt = -Math.sign(tangent) * Math.min(j * 0.1, Math.abs(tangent) * mass * 0.1);
        physics.body.applyImpulseAtPoint(
          { x: this.normal.x * j + path.tx[i] * jt, y: 0, z: this.normal.z * j + path.tz[i] * jt }, this.corner, true,
        );
        touched = true;
        this.report(v, this.corner, -vn);
      }
    }
    if (touched) {
      const w = physics.body.angvel(), most = Math.max(MAX_WALL_YAW, spin);
      if (Math.abs(w.y) > most) physics.body.setAngvel({ x: w.x, y: Math.sign(w.y) * most, z: w.z }, true);
    }
  }

  /** Impacts that Rapier found: car to car and car to building. */
  drainEvents(vehicles: Vehicle[]): void {
    this.world.events.drainContactForceEvents((e: { collider1(): number; collider2(): number; totalForceMagnitude(): number }) => {
      const dv = (e.totalForceMagnitude() * FIXED_DT);
      for (const [mine, other] of [[e.collider1(), e.collider2()], [e.collider2(), e.collider1()]]) {
        const v = vehicles.find((c) => c.physics.collider.handle === mine);
        if (!v) continue;
        const target = this.world.world.getCollider(other);
        const p = target?.translation() ?? v.physics.position;
        const rival = vehicles.find((c) => c.physics.collider.handle === other);
        const from = v.physics.position;
        if (rival) this.corner.set((p.x + from.x) / 2, from.y + 0.5, (p.z + from.z) / 2);
        else {
          const speedDir = this.vel.copy(v.physics.velocity).setY(0).normalize();
          this.corner.copy(from).addScaledVector(speedDir, v.def.dims.length / 2);
          this.corner.y += 0.5;
        }
        this.report(v, this.corner, dv / v.spec.mass);
      }
    });
  }

  private report(v: Vehicle, point: Vector3, strength: number): void {
    v.scrape = 0.08;
    if (strength > 0.6 && this.contacts.length < 24) this.contacts.push({ point: point.clone(), strength, vehicle: v });
    if (v.ghost > 0) return;
    v.impact = Math.max(v.impact, strength);
    v.knock = Math.max(v.knock, strength);
    if (strength > 5.5) v.drift.lose();
    this.local.copy(point).sub(v.physics.position).applyQuaternion(v.physics.rotation.clone().invert());
    v.damage.hit(this.local, strength);
  }

  setGhost(v: Vehicle, on: boolean): void {
    v.physics.collider.setCollisionGroups(on ? GROUPS.wheelRay : GROUPS.car);
  }
}
