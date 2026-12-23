import { Matrix4, Quaternion, Vector3, type PerspectiveCamera } from 'three';
import { clamp, damp, smoothstep } from '../core/math';
import type { Projection, TrackPath } from '../track/TrackPath';

export const DISTANCE: [number, number] = [2.6, 40];
/** Vertical angle of view in degrees: a long lens to a wide one. */
export const FOV: [number, number] = [12, 95];
export const TILT = 45;
/** How far the point the camera circles may leave the car, m. */
const REACH = 30;
const RISE = 12;
const PITCH: [number, number] = [-0.45, 1.5];
const TUNNEL_ROOF = 5;
const TUNNEL_TOP = 7.5;

export interface Body { position: Vector3; rotation: Quaternion; width: number; length: number }
export interface PhotoWorld {
  path: TrackPath;
  /** Height of open ground. */
  ground(x: number, z: number): number;
  /** Free distance along a unit ray, up to max: buildings and hills stop it. */
  clear(from: Vector3, dir: Vector3, max: number): number;
  cars: Body[];
}

/** A camera on an invisible tripod: it circles a point that can be walked away from the car. */
export class PhotoCamera {
  distance = 6;
  fov = 50;
  /** Roll in degrees. */
  tilt = 0;
  private yaw = 0;
  private pitch = 0.2;
  private readonly pivot = new Vector3();
  private readonly home = new Vector3();
  private readonly start: { yaw: number; pitch: number; distance: number; fov: number };
  private readonly now = { yaw: 0, pitch: 0, distance: 0, fov: 0, tilt: 0, pivot: new Vector3() };
  private readonly probe: Projection = { index: 0, s: 0, lat: 0, y: 0 };
  private readonly dir = new Vector3();
  private readonly pos = new Vector3();
  private readonly local = new Vector3();
  private readonly turn = new Quaternion();
  private readonly aim = new Matrix4();

  /** Starts from where the race camera is, unless that is inside the car. */
  constructor(private readonly camera: PerspectiveCamera, private readonly world: PhotoWorld) {
    const car = world.cars[0];
    this.home.copy(car.position).setY(car.position.y + 0.6);
    const away = this.dir.copy(camera.position).sub(this.home), far = away.length();
    if (far > DISTANCE[0]) {
      this.start = { yaw: Math.atan2(away.x, away.z), pitch: clamp(Math.asin(away.y / far), ...PITCH), distance: clamp(far, ...DISTANCE), fov: clamp(camera.fov, ...FOV) };
    } else {
      const ahead = new Vector3(0, 0, -1).applyQuaternion(car.rotation);
      this.start = { yaw: Math.atan2(ahead.x, ahead.z) + 0.6, pitch: 0.12, distance: 6, fov: 50 };
    }
    this.reset();
    Object.assign(this.now, { yaw: this.yaw, pitch: this.pitch, distance: this.distance, fov: this.fov, tilt: 0 });
    this.now.pivot.copy(this.pivot);
  }

  reset(): void {
    Object.assign(this, this.start);
    this.tilt = 0;
    this.pivot.copy(this.home);
  }

  /** Radians around and over the point. */
  orbit(around: number, over: number): void {
    this.yaw += around;
    this.pitch = clamp(this.pitch + over, ...PITCH);
  }

  /** Closer below 1, further above it. */
  dolly(factor: number): void { this.distance = clamp(this.distance * factor, ...DISTANCE); }

  /** Walk the point, in metres as seen from the camera. */
  move(right: number, up: number, forward: number): void {
    const { pivot, home } = this, sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    pivot.x += right * cos - forward * sin;
    pivot.z += -right * sin - forward * cos;
    pivot.y += up;
    const dx = pivot.x - home.x, dz = pivot.z - home.z, far = Math.hypot(dx, dz);
    if (far > REACH) { pivot.x = home.x + (dx / far) * REACH; pivot.z = home.z + (dz / far) * REACH; }
    pivot.y = clamp(pivot.y, home.y - RISE, home.y + RISE);
    this.confine(pivot);
  }

  update(dt: number): void {
    const { now, pos, dir, world, camera } = this;
    for (const k of ['yaw', 'pitch', 'distance', 'fov', 'tilt'] as const) now[k] = damp(now[k], this[k], 14, dt);
    now.pivot.lerp(this.pivot, 1 - Math.exp(-14 * dt));
    dir.set(Math.sin(now.yaw) * Math.cos(now.pitch), Math.sin(now.pitch), Math.cos(now.yaw) * Math.cos(now.pitch));
    const room = world.clear(now.pivot, dir, now.distance + 0.4) - 0.4;
    pos.copy(now.pivot).addScaledVector(dir, Math.min(now.distance, Math.max(room, 0.3)));
    this.confine(pos);
    for (const car of world.cars) this.leaveCar(car, pos);

    camera.position.copy(pos);
    camera.up.set(0, 1, 0);
    // Where the camera had to give way it still looks along the same line, or at the point.
    dir.copy(now.pivot).sub(pos);
    if (dir.lengthSq() < 0.25) dir.set(-Math.sin(now.yaw) * Math.cos(now.pitch), -Math.sin(now.pitch), -Math.cos(now.yaw) * Math.cos(now.pitch));
    camera.quaternion.setFromRotationMatrix(this.aim.lookAt(pos, dir.add(pos), camera.up));
    camera.rotateZ((now.tilt * Math.PI) / 180);
    if (Math.abs(camera.fov - now.fov) > 0.005) { camera.fov = now.fov; camera.updateProjectionMatrix(); }
  }

  /** True under a tunnel roof, where it does not rain. */
  get sheltered(): boolean {
    const { path } = this.world, { position } = this.camera;
    path.project(position.x, position.z, -1, this.probe);
    return path.inRange(this.probe.s, path.def.tunnels) && Math.abs(this.probe.lat) < path.wall + 1 && position.y < this.probe.y + TUNNEL_TOP;
  }

  /** Above the ground, over the barrier rather than in it, and inside the tunnel if it is in one. */
  private confine(p: Vector3): void {
    const { path } = this.world, { probe } = this;
    path.project(p.x, p.z, -1, probe);
    const edge = path.wall + 0.7;
    if (path.inRange(probe.s, path.def.tunnels) && Math.abs(probe.lat) < path.wall + 2 && p.y < probe.y + TUNNEL_TOP) {
      const limit = path.wall - 0.5, over = Math.abs(probe.lat) - limit;
      if (over > 0) {
        const shift = -Math.sign(probe.lat) * over;
        p.x -= path.tz[probe.index] * shift;
        p.z += path.tx[probe.index] * shift;
      }
      p.y = clamp(p.y, probe.y + 0.25, probe.y + TUNNEL_ROOF);
      return;
    }
    p.y = Math.max(p.y, this.world.ground(p.x, p.z) + 0.25);
    // Below a bridge is a fair place to stand; just under the tarmac is not.
    if (p.y > probe.y - 1.2) {
      const rail = smoothstep(1.2, 0.5, Math.abs(Math.abs(probe.lat) - path.wall - 0.3));
      if (Math.abs(probe.lat) < edge + 1.2) p.y = Math.max(p.y, probe.y + 0.25 * smoothstep(edge + 1.2, edge, Math.abs(probe.lat)) + 1.05 * rail);
    }
  }

  /** Slide out through the nearest side or the roof. */
  private leaveCar(car: Body, p: Vector3): void {
    const { local, turn } = this, x = car.width / 2 + 0.25, z = car.length / 2 + 0.25, top = 1.6;
    local.copy(p).sub(car.position).applyQuaternion(turn.copy(car.rotation).invert());
    const dx = x - Math.abs(local.x), dz = z - Math.abs(local.z), dy = top - local.y;
    if (dx <= 0 || dz <= 0 || dy <= 0 || local.y < -0.5) return;
    if (dy < dx && dy < dz) local.y = top;
    else if (dx < dz) local.x = (Math.sign(local.x) || 1) * x;
    else local.z = (Math.sign(local.z) || 1) * z;
    p.copy(local.applyQuaternion(car.rotation).add(car.position));
  }
}
