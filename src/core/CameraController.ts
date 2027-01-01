import { PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { clamp, clamp01, damp, lerp, smoothstep } from './math';
import type { Projection, TrackPath } from '../track/TrackPath';
import type { Vehicle } from '../vehicle/Vehicle';
import type { VehicleModel } from '../vehicle/VehicleModel';

export type CameraMode = 'chase' | 'close' | 'hood' | 'cockpit' | 'drift';
export const CAMERA_MODES: CameraMode[] = ['chase', 'close', 'hood', 'cockpit', 'drift'];
export const CAMERA_NAMES: Record<CameraMode, string> = { chase: 'Chase', close: 'Close chase', hood: 'Hood', cockpit: 'Cockpit', drift: 'Drift' };

interface Rig { distance: number; height: number; look: number; ahead: number; fov: number; follow: number; swing: number }
const RIGS: Record<'chase' | 'close' | 'drift', Rig> = {
  chase: { distance: 5.9, height: 2.05, look: 0.95, ahead: 5, fov: 62, follow: 7.5, swing: 0.8 },
  close: { distance: 4.35, height: 1.3, look: 0.8, ahead: 4, fov: 66, follow: 10, swing: 0.6 },
  drift: { distance: 6.3, height: 1.75, look: 0.85, ahead: 3, fov: 68, follow: 5.5, swing: 0.95 },
};

/** Length of the sweep round the car during the countdown, s. It ends before the lights do. */
const INTRO = 2.5;
const TUNNEL_ROOF = 5, probe: Projection = { index: 0, s: 0, lat: 0, y: 0 };
/** Pull a camera that swung through a tunnel wall or roof back inside. `s` is where the car is on the lap. */
export function keepInTunnel(path: TrackPath, s: number, pos: Vector3): void {
  if (!path.inRange(s, path.def.tunnels)) return;
  path.project(pos.x, pos.z, path.indexAt(s), probe);
  const limit = path.wall - 0.5, over = Math.abs(probe.lat) - limit;
  if (over > 0) {
    const shift = -Math.sign(probe.lat) * over, i = probe.index;
    pos.x -= path.tz[i] * shift;
    pos.z += path.tx[i] * shift;
  }
  pos.y = Math.min(pos.y, probe.y + TUNNEL_ROOF);
}

/** Spring-arm cameras outside the car, rigid ones inside, and a blend whenever the mode changes. */
export class CameraController {
  mode: CameraMode = 'chase';
  shakeEnabled = true;
  /** How quickly the view follows the car, 1 is normal. */
  sensitivity = 1;
  /** 0..1, settles in and out with the slide. */
  private slide = 0;
  private yaw = 0;
  private roll = 0;
  private surge = 0;
  private shake = 0;
  private lift = 0;
  private blend = 1;
  private time = 0;
  private fov = 62;
  private readonly fromPos = new Vector3();
  private readonly fromQuat = new Quaternion();
  private readonly pos = new Vector3();
  private readonly target = new Vector3();
  private readonly quat = new Quaternion();
  private readonly rig: Rig = { ...RIGS.chase };
  private orbit = 0;
  private intro = 0;
  private introSide = 1;
  /** Vertical spring that dips the view when the car lands. */
  private dip = 0;
  private dipSpeed = 0;

  constructor(private readonly camera: PerspectiveCamera) {}

  cycle(): CameraMode {
    this.setMode(CAMERA_MODES[(CAMERA_MODES.indexOf(this.mode) + 1) % CAMERA_MODES.length]);
    return this.mode;
  }

  setMode(mode: CameraMode): void {
    this.fromPos.copy(this.camera.position);
    this.fromQuat.copy(this.camera.quaternion);
    this.blend = 0;
    this.intro = 0;
    this.mode = mode;
  }

  /** Jump straight behind the car, for race start and resets. */
  snap(yaw: number): void {
    this.yaw = yaw;
    this.blend = 1;
    this.surge = this.roll = this.shake = 0;
    this.orbit = this.dip = this.dipSpeed = this.intro = 0;
    if (this.mode !== 'hood' && this.mode !== 'cockpit') Object.assign(this.rig, RIGS[this.mode]);
  }

  /** Open the race from the front of the car. @param lat where the car stands; the camera keeps to the open side */
  present(lat: number): void { this.intro = INTRO; this.introSide = lat > 0 ? -1 : 1; }

  hit(strength: number): void {
    if (this.shakeEnabled) this.shake = Math.min(1.2, this.shake + strength * 0.055);
  }

  update(dt: number, car: Vehicle, model: VehicleModel, groundY: number, finished: boolean, path: TrackPath): void {
    this.time += dt;
    const { physics } = car, root = model.root, speed = physics.planarSpeed, top = car.spec.maxSpeed / 3.6, k = clamp01(speed / top);
    const heading = Math.atan2(-physics.forward.x, -physics.forward.z), turn = (d: number) => Math.atan2(Math.sin(d), Math.cos(d));
    const boost = car.nitro.active ? 1 : 0;
    // A slide scrubs off speed; that must not pull the camera in while it is meant to open up.
    this.surge = damp(this.surge, clamp(physics.accelG, -1.3, 1.2) * 0.42 * (1 - this.slide * 0.8) + boost * 0.55, 4.5, dt);
    this.shake = damp(this.shake, 0, 5, dt);
    this.slide = damp(this.slide, physics.grounded ? physics.driftAmount * smoothstep(6, 14, speed) : 0, 3.5, dt);
    // Lean into the corner, and a little further into a slide.
    this.roll = damp(this.roll, clamp(physics.yawRate * speed * 0.0021, -0.075, 0.075) + clamp(physics.slipAngle, -0.8, 0.8) * 0.055 * this.slide, 4, dt);

    if (car.physics.landing > 1.5) this.dipSpeed -= Math.min(car.physics.landing, 9) * 0.32;
    car.physics.landing = 0;
    this.dipSpeed += (-this.dip * 130 - this.dipSpeed * 15) * dt;
    this.dip += this.dipSpeed * dt;

    const inside = this.mode === 'hood' || this.mode === 'cockpit';
    if (finished) {
      // Slow orbit once the race is over.
      this.orbit += dt * 0.35;
      const a = this.yaw + this.orbit + 0.6;
      this.pos.set(root.position.x + Math.sin(a) * 6.6, root.position.y + 1.5, root.position.z + Math.cos(a) * 6.6);
      this.target.copy(root.position).setY(root.position.y + 0.7);
      this.camera.up.set(0, 1, 0);
      keepInTunnel(path, car.road.s, this.pos);
      this.lookAt(this.pos, this.target);
      // Leave the left of a wide screen to the results.
      if (this.camera.aspect > 1.2) this.helper.rotateY(0.26);
      this.quat.copy(this.helper.quaternion);
    } else if (this.intro > 0) {
      const t = 1 - this.intro / INTRO, e = t * t * (3 - 2 * t), a = this.yaw + this.introSide * lerp(2.55, 0.3, e), r = lerp(4.5, 5.6, e);
      this.pos.set(root.position.x + Math.sin(a) * r, root.position.y + lerp(0.6, 1.9, e), root.position.z + Math.cos(a) * r);
      this.target.copy(root.position).addScaledVector(physics.forward, e * 2);
      this.target.y += lerp(0.55, 0.9, e);
      this.quat.copy(this.lookAt(this.pos, this.target));
      // From here the usual blend carries the view into whichever camera is chosen.
      if ((this.intro -= dt) <= 0) { this.camera.position.copy(this.pos); this.camera.quaternion.copy(this.quat); this.setMode(this.mode); }
    } else if (inside) {
      const local = this.mode === 'hood' ? model.hood : model.eye;
      this.pos.copy(local).applyQuaternion(root.quaternion).add(root.position);
      const glance = clamp(-physics.slipAngle * 0.35 + physics.steer * 0.18, -0.35, 0.35);
      this.target.set(Math.sin(glance), -0.045, -Math.cos(glance)).applyQuaternion(root.quaternion).multiplyScalar(10).add(this.pos);
      this.quat.copy(this.lookAt(this.pos, this.target, root.quaternion));
      this.yaw = heading;
    } else {
      const goal = RIGS[this.mode as 'chase' | 'close' | 'drift'], r = this.rig;
      for (const key of Object.keys(goal) as (keyof Rig)[]) r[key] = damp(r[key], goal[key], 4, dt);
      // Follow the heading, leaning toward the direction of travel when the car is sideways.
      const travel = speed > 4 && physics.speed > 0 ? physics.slipAngle : 0;
      const want = heading - travel * r.swing * smoothstep(4, 12, speed);
      this.yaw += turn(want - this.yaw) * (1 - Math.exp(-r.follow * this.sensitivity * dt));
      const dist = r.distance + this.surge * 1.15 + k * 0.7 + this.slide * 0.45;
      this.pos.set(root.position.x + Math.sin(this.yaw) * dist, root.position.y + r.height - k * 0.28, root.position.z + Math.cos(this.yaw) * dist);
      this.lift = damp(this.lift, Math.max(0, groundY + 0.7 - this.pos.y), 9, dt);
      this.pos.y += this.lift + this.dip;
      keepInTunnel(path, car.road.s, this.pos);
      // In a slide look where the car is going, not where its nose points: that is the road the driver has to read.
      const reach = r.ahead * (0.5 + k * 0.5), look = heading - travel * this.slide * r.swing;
      this.target.copy(root.position);
      this.target.x -= Math.sin(look) * reach;
      this.target.z -= Math.cos(look) * reach;
      this.target.y += r.look;
      this.quat.copy(this.lookAt(this.pos, this.target));
    }

    this.blend = Math.min(1, this.blend + dt * 2.2);
    if (this.blend < 1) {
      const e = this.blend * this.blend * (3 - 2 * this.blend);
      this.camera.position.lerpVectors(this.fromPos, this.pos, e);
      this.camera.quaternion.slerpQuaternions(this.fromQuat, this.quat, e);
      this.fromPos.addScaledVector(physics.velocity, dt);
    } else {
      this.camera.position.copy(this.pos);
      this.camera.quaternion.copy(this.quat);
    }
    if (!finished) this.camera.rotateZ(this.roll * (inside ? 0.4 : 1));

    if (this.shakeEnabled && !finished) {
      const buzz = (0.0012 + boost * 0.003 + smoothstep(0.55, 1, k) * 0.0022 + this.slide * 0.0008) * (speed > 5 ? 1 : 0) + this.shake * 0.028, t = this.time;
      this.camera.rotateX((Math.sin(t * 47) + Math.sin(t * 71.3)) * buzz);
      this.camera.rotateY((Math.sin(t * 53.7 + 1) + Math.sin(t * 83.1)) * buzz);
      this.camera.position.y += Math.sin(t * 61) * this.shake * 0.05;
    }

    const base = finished ? 45 : inside ? (this.mode === 'cockpit' ? 72 : 70) : this.rig.fov;
    this.fov = damp(this.fov, base + k * 15 + this.surge * 4 + boost * 6 + this.slide * 3.5, 5, dt);
    // Portrait screens need a wider view to see the road at all.
    const fov = this.camera.aspect < 1 ? Math.min(100, this.fov * lerp(1.45, 1, this.camera.aspect)) : this.fov;
    if (Math.abs(fov - this.camera.fov) > 0.01) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
  }

  private readonly helper = new PerspectiveCamera();
  private lookAt(from: Vector3, to: Vector3, frame?: Quaternion): Quaternion {
    this.helper.up.set(0, 1, 0);
    if (frame) this.helper.up.applyQuaternion(frame);
    this.helper.position.copy(from);
    this.helper.lookAt(to);
    return this.helper.quaternion;
  }
}
