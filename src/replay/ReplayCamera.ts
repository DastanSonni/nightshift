import { PerspectiveCamera, Vector3 } from 'three';
import { keepInTunnel } from '../core/CameraController';
import { clamp, damp, lerp, wrap } from '../core/math';
import type { Projection, TrackPath } from '../track/TrackPath';
import type { Vehicle } from '../vehicle/Vehicle';

export type ReplayView = 'cinematic' | 'chase' | 'side' | 'top';
export const REPLAY_VIEWS: ReplayView[] = ['cinematic', 'chase', 'side', 'top'];
export const REPLAY_VIEW_NAMES: Record<ReplayView, string> = { cinematic: 'Cinematic', chase: 'Rear', side: 'Side', top: 'Top' };

type Shot = 'trackside' | 'chase' | 'side' | 'top' | 'front';
/** Order of shots along the lap; each covers one stretch of road. */
const SHOTS: Shot[] = ['trackside', 'side', 'trackside', 'front', 'trackside', 'top'];
const STRETCH = 120;
const TOP_HEIGHT = 24;

/** Cameras for watching a recording. Shots depend on where the car is, so seeking always finds the same ones. */
export class ReplayCamera {
  view: ReplayView = 'cinematic';
  /** The shot on screen, for tests and for noticing cuts. */
  shot = '';
  private yaw = 0;
  private fov = 50;
  private height = TOP_HEIGHT;
  private sideOf = 1;
  private readonly pos = new Vector3();
  private readonly target = new Vector3();
  private readonly probe: Projection = { index: 0, s: 0, lat: 0, y: 0 };
  private readonly point = new Vector3();

  constructor(private readonly camera: PerspectiveCamera, private readonly path: TrackPath) {}

  cycle(): ReplayView {
    this.view = REPLAY_VIEWS[(REPLAY_VIEWS.indexOf(this.view) + 1) % REPLAY_VIEWS.length];
    return this.view;
  }

  /** @param dt replay time that passed  @param snap the car jumped: do not glide */
  update(dt: number, car: Vehicle, snap: boolean): void {
    const { path, pos, target } = this, { physics: p, road } = car;
    const count = Math.max(1, Math.round(path.length / STRETCH)), stretch = Math.floor((wrap(road.s, path.length) / path.length) * count) % count;
    let shot: Shot = this.view === 'cinematic' ? SHOTS[stretch % SHOTS.length] : this.view;
    if (shot === 'trackside' && !this.standAt(stretch, count, p.position)) shot = 'chase';
    const key = shot === 'trackside' ? `${shot}${stretch}` : shot, cut = snap || key !== this.shot;
    this.shot = key;

    target.copy(p.position);
    target.y += 0.6;
    const heading = Math.atan2(-p.forward.x, -p.forward.z);
    let fov = 50;
    if (shot === 'trackside') {
      fov = clamp((2 * Math.atan(2.7 / pos.distanceTo(target)) * 180) / Math.PI, 11, 62);
    } else if (shot === 'side') {
      this.sideOn(car, cut);
    } else if (shot === 'top') {
      this.above(car, dt, cut);
      fov = 46;
    } else {
      const front = shot === 'front', want = heading + (front ? Math.PI + 0.35 : 0), d = want - this.yaw;
      this.yaw = cut ? want : this.yaw + Math.atan2(Math.sin(d), Math.cos(d)) * (1 - Math.exp(-6 * dt));
      const dist = front ? 5.4 : 6.2;
      pos.set(p.position.x + Math.sin(this.yaw) * dist, p.position.y + (front ? 0.85 : 1.9), p.position.z + Math.cos(this.yaw) * dist);
      if (front) target.y -= 0.05; else target.addScaledVector(p.forward, 2.5);
      this.keepOnRoad(road.index);
      fov = front ? 52 : 60;
    }
    keepInTunnel(path, road.s, pos);

    this.fov = cut ? fov : damp(this.fov, fov, 7, dt);
    this.camera.position.copy(pos);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(target);
    // Portrait screens need a wider view, as in the race.
    const { aspect } = this.camera, whole = shot === 'side' ? (2 * Math.atan(0.46 / aspect) * 180) / Math.PI : 0;
    const wide = aspect < 1 ? Math.min(100, Math.max(whole, this.fov * lerp(1.45, 1, aspect))) : this.fov;
    if (Math.abs(wide - this.camera.fov) > 0.01) { this.camera.fov = wide; this.camera.updateProjectionMatrix(); }
  }

  /** Stand by the barrier on the outside of the bend. False when the road between hides the car. */
  private standAt(stretch: number, count: number, car: Vector3): boolean {
    const { path, pos } = this, s = ((stretch + 0.62) / count) * path.length, k = path.curvature[path.indexAt(s)];
    const side = Math.abs(k) > 0.002 ? -Math.sign(k) : stretch % 4 < 2 ? 1 : -1;
    path.pointAt(s, side * (path.wall - 0.7), pos);
    pos.y += 0.9 + (stretch % 3) * 0.7;
    for (let i = 1; i < 10; i++) {
      this.point.lerpVectors(pos, car, i / 10);
      path.project(this.point.x, this.point.z, -1, this.probe);
      if (Math.abs(this.probe.lat) > path.wall - 0.1 || this.probe.y > this.point.y + 0.6) return false;
    }
    return true;
  }

  /** Alongside, on whichever side has the road to stand on. */
  private sideOn(car: Vehicle, cut: boolean): void {
    const { path, pos } = this, { road } = car;
    if (cut) this.sideOf = road.lat > 0 ? -1 : 1;
    else if (road.lat * this.sideOf > path.wall * 0.3) this.sideOf *= -1;
    const limit = path.wall - 0.6;
    path.pointAt(road.s + 1, clamp(road.lat + this.sideOf * 6, -limit, limit), pos);
    pos.y = car.physics.position.y + 1.05;
  }

  private above(car: Vehicle, dt: number, cut: boolean): void {
    const { path, pos } = this, { position } = car.physics, { s, index } = car.road;
    // Come down before the tunnel mouth, not through its roof.
    const covered = path.inRange(s, path.def.tunnels) || path.inRange(wrap(s + 45, path.length), path.def.tunnels) || path.inRange(wrap(s - 12, path.length), path.def.tunnels);
    const want = covered ? 4.2 : TOP_HEIGHT, yaw = path.headingAt(s), d = yaw - this.yaw;
    this.height = cut ? want : damp(this.height, want, 2.5, dt);
    this.yaw = cut ? yaw : this.yaw + Math.atan2(Math.sin(d), Math.cos(d)) * (1 - Math.exp(-3 * dt));
    const back = 3 + this.height * 0.28;
    pos.set(position.x + Math.sin(this.yaw) * back, position.y + this.height, position.z + Math.cos(this.yaw) * back);
    if (this.height < 8) this.keepOnRoad(index);
  }

  private keepOnRoad(hint: number): void {
    const { path, pos, probe } = this;
    path.project(pos.x, pos.z, hint, probe);
    const limit = path.wall - 0.5;
    if (Math.abs(probe.lat) > limit) {
      const y = pos.y;
      path.pointAt(probe.s, clamp(probe.lat, -limit, limit), pos);
      pos.y = y;
    }
    pos.y = Math.max(pos.y, probe.y + 0.5);
  }
}
