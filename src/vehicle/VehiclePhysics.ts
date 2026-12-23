import RAPIER from '@dimforge/rapier3d-compat';
import { Quaternion, Vector3 } from 'three';
import { approach, clamp, clamp01, damp, lerp, smoothstep } from '../core/math';
import type { CarDims, Controls, VehicleSpec } from '../core/types';
import { GROUPS, type PhysicsWorld } from './PhysicsWorld';

export interface Wheel {
  local: Vector3;
  front: boolean;
  /** Vertical offset of the wheel from its static position. */
  travel: number;
  steer: number;
  spin: number;
  spinRate: number;
  grounded: boolean;
  load: number;
  /** 0..1, how far past the grip limit this tyre is. Drives smoke, marks and squeal. */
  slide: number;
  contact: Vector3;
  normal: Vector3;
}

/** Things outside the car that change how it behaves this step. */
export interface VehicleModifiers {
  /** Weather and surface friction multiplier. */
  surfaceGrip: number;
  offroad: boolean;
  power: number;
  steering: number;
  grip: number;
  /** Constant steering pull from bent suspension, -1..1. */
  pull: number;
  /** 0..1, how deep the car sits in another car's slipstream. */
  draft: number;
}

export const defaultModifiers = (): VehicleModifiers => ({ surfaceGrip: 1, offroad: false, power: 1, steering: 1, grip: 1, pull: 0, draft: 0 });

const STATIC_SPRING = 0.25;
const RAY_LIFT = 0.5;
const PEAK_SLIP = 0.13;
const MAX_REVERSE = 12;

/** Lateral grip against slip angle: linear, a peak, then a gentle fall-off so slides stay catchable. */
const tyreCurve = (slip: number) => {
  const x = Math.abs(slip) / PEAK_SLIP;
  return Math.sign(slip) * (x < 1 ? x * (2 - x) : 1 - 0.2 * smoothstep(1, 4.5, x));
};

/**
 * A rigid body on four ray-cast springs with a slip-angle tyre model.
 * Weight transfer is not scripted: it falls out of the tyre forces acting below the centre of mass.
 */
export class VehiclePhysics {
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  readonly wheels: Wheel[];
  readonly mods = defaultModifiers();
  driftAssist = true;

  readonly position = new Vector3();
  readonly rotation = new Quaternion();
  readonly prevPosition = new Vector3();
  readonly prevRotation = new Quaternion();
  readonly velocity = new Vector3();
  readonly forward = new Vector3(0, 0, -1);
  readonly right = new Vector3(1, 0, 0);
  readonly up = new Vector3(0, 1, 0);

  /** Signed speed along the car, m/s. */
  speed = 0;
  /** Angle between where the car points and where it travels, rad. Positive when the nose is left of travel. */
  slipAngle = 0;
  yawRate = 0;
  rpm: number;
  /** -1 reverse, 0 neutral, 1.. forward. */
  gear = 1;
  shiftTimer = 0;
  justShifted = 0;
  steer = 0;
  driftAmount = 0;
  nitroActive = false;
  /** Longitudinal acceleration in the car's frame, for the camera. */
  accelG = 0;
  /** Launch hold: engine revs but the car does not move. */
  frozen = false;
  /** Downward speed of a touchdown since the last render frame, m/s. The camera reads and clears it. */
  landing = 0;

  private readonly ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  private readonly gearSpeeds: number[];
  private readonly spring: number;
  private readonly damper: number;
  private readonly comY: number;
  private readonly com = new Vector3();
  private readonly angular = new Vector3();
  private readonly t = Array.from({ length: 8 }, () => new Vector3());
  private lastSpeed = 0;
  private reverseHold = 0;
  private airTime = 0;
  /** 0..1, bite of the handbrake: grabs at once, lets the rear grip come back gradually. */
  private hand = 0;
  /** Seconds left in which a swing from one side to the other still counts as one slide. */
  private swing = 0;
  /** How far past the comfortable angle a held handbrake has pushed the car, as a share of that angle. */
  private excess = 0;
  /** Rate at which the direction of travel turns, rad/s, left positive. */
  private courseRate = 0;
  private course = 0;
  /** Horizontal force of all four tyres this step, N. */
  private readonly tyreForce = new Vector3();

  constructor(private readonly physics: PhysicsWorld, readonly spec: VehicleSpec, readonly dims: CarDims) {
    const { mass } = spec, { length: l, width: w } = dims;
    this.comY = 0.27 + spec.rideHeight;
    const comZ = dims.axleOffset * 0.5;
    const inertia = {
      x: (mass / 12) * (l * l + 1.1), y: (mass / 12) * (l * l + w * w) * 0.92, z: (mass / 12) * (w * w + 1.1) * 1.25,
    };
    this.body = physics.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setAdditionalMassProperties(mass, { x: 0, y: this.comY, z: comZ }, inertia, { x: 0, y: 0, z: 0, w: 1 })
        .setAngularDamping(0.15).setCanSleep(false).setCcdEnabled(true),
    );
    this.collider = physics.world.createCollider(
      RAPIER.ColliderDesc.roundCuboid(w / 2 - 0.12, 0.3, l / 2 - 0.12, 0.1)
        .setTranslation(0, 0.66, 0).setDensity(0).setFriction(0.15).setRestitution(0.15)
        .setCollisionGroups(GROUPS.car).setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
        .setContactForceEventThreshold(mass * 25),
      this.body,
    );
    const zF = -dims.wheelbase / 2 + dims.axleOffset, zR = dims.wheelbase / 2 + dims.axleOffset;
    this.wheels = [[-1, zF], [1, zF], [-1, zR], [1, zR]].map(([side, z], i) => ({
      local: new Vector3((side * dims.trackWidth) / 2, dims.wheelRadius + STATIC_SPRING, z),
      front: i < 2, travel: 0, steer: 0, spin: 0, spinRate: 0, grounded: false, load: 0, slide: 0,
      contact: new Vector3(), normal: new Vector3(0, 1, 0),
    }));
    const omega = Math.PI * 2 * spec.suspensionStiffness;
    this.spring = (mass / 4) * omega * omega;
    this.damper = 2 * 0.42 * Math.sqrt(this.spring * (mass / 4));
    this.rpm = spec.idleRpm;
    const top = (spec.maxSpeed / 3.6) * 1.05, first = Math.min(15.5, top * 0.3);
    this.gearSpeeds = Array.from({ length: spec.gears }, (_, i) => first * Math.pow(top / first, (i / (spec.gears - 1)) ** 0.88));
  }

  get kmh(): number { return Math.abs(this.speed) * 3.6; }
  get grounded(): boolean { return this.wheels.some((w) => w.grounded); }
  get planarSpeed(): number { return Math.hypot(this.velocity.x, this.velocity.z); }

  teleport(x: number, y: number, z: number, yaw: number, speed = 0): void {
    this.body.setTranslation({ x, y, z }, true);
    this.body.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
    this.body.setLinvel({ x: -Math.sin(yaw) * speed, y: 0, z: -Math.cos(yaw) * speed }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.driftAmount = this.hand = this.swing = this.excess = this.courseRate = 0;
    this.course = yaw;
    this.steer = 0;
    this.gear = 1;
    this.sync();
    this.prevPosition.copy(this.position);
    this.prevRotation.copy(this.rotation);
    this.lastSpeed = this.speed;
  }

  /** Read the body state back after the world has stepped. */
  sync(): void {
    const p = this.body.translation(), q = this.body.rotation(), v = this.body.linvel();
    this.prevPosition.copy(this.position);
    this.prevRotation.copy(this.rotation);
    this.position.set(p.x, p.y, p.z);
    this.rotation.set(q.x, q.y, q.z, q.w);
    this.velocity.set(v.x, v.y, v.z);
    this.forward.set(0, 0, -1).applyQuaternion(this.rotation);
    this.right.set(1, 0, 0).applyQuaternion(this.rotation);
    this.up.set(0, 1, 0).applyQuaternion(this.rotation);
    this.speed = this.velocity.dot(this.forward);
  }

  velocityAt(point: Vector3, out: Vector3): Vector3 {
    out.copy(point).sub(this.com);
    return out.crossVectors(this.angular, out).add(this.velocity);
  }

  /** Apply all forces for one fixed step. Call before PhysicsWorld steps. */
  step(dt: number, input: Controls): void {
    const { spec, mods, body, dims } = this;
    body.resetForces(false);
    body.resetTorques(false);
    const w = body.angvel(), c = body.worldCom();
    this.angular.set(w.x, w.y, w.z);
    this.com.set(c.x, c.y, c.z);
    this.yawRate = this.angular.dot(this.up);
    const planar = this.planarSpeed;
    const latV = this.velocity.dot(this.right);
    this.slipAngle = planar > 2.5 ? Math.atan2(latV, Math.abs(this.speed)) : 0;
    this.accelG = damp(this.accelG, (this.speed - this.lastSpeed) / dt / 9.81, 8, dt);
    this.lastSpeed = this.speed;
    if (planar > 2.5) {
      const course = Math.atan2(-this.velocity.x, -this.velocity.z), turned = Math.atan2(Math.sin(course - this.course), Math.cos(course - this.course));
      this.courseRate = damp(this.courseRate, clamp(turned / dt, -3, 3), 18, dt);
      this.course = course;
    } else this.courseRate = 0;

    if (this.frozen) {
      this.rpm = damp(this.rpm, lerp(spec.idleRpm, spec.redline * 0.92, input.throttle), 6, dt);
      this.gear = 1;
    }

    const mu = spec.grip * mods.grip * mods.surfaceGrip * (mods.offroad ? 0.62 : 1);
    const drive = this.updateDrivetrain(dt, input);
    this.updateDriftState(dt, input);
    this.updateSteering(dt, input, mu);

    // Suspension
    const [origin, down, dir, side, vel, force, at, rel] = this.t;
    down.copy(this.up).negate();
    let contacts = 0;
    for (const wheel of this.wheels) {
      origin.copy(wheel.local);
      origin.y += RAY_LIFT;
      origin.applyQuaternion(this.rotation).add(this.position);
      this.ray.origin = origin;
      this.ray.dir = down;
      const sag = (spec.mass * 11.5) / 4 / this.spring;
      const reach = RAY_LIFT + STATIC_SPRING + dims.wheelRadius + Math.min(sag, 0.14);
      const hit = this.physics.world.castRayAndGetNormal(this.ray, reach, false, undefined, GROUPS.wheelRay, undefined, body);
      const wasGrounded = wheel.grounded;
      wheel.grounded = !!hit && hit.normal.y > 0.3;
      if (!hit || !wheel.grounded) {
        wheel.load = 0;
        wheel.slide = 0;
        wheel.travel = damp(wheel.travel, -Math.min(sag, 0.12), 14, dt);
        continue;
      }
      contacts++;
      const compression = RAY_LIFT + STATIC_SPRING + dims.wheelRadius - hit.timeOfImpact;
      wheel.travel = clamp(wasGrounded ? compression : damp(wheel.travel, compression, 40, dt), -0.14, 0.12);
      wheel.contact.copy(down).multiplyScalar(hit.timeOfImpact).add(origin);
      wheel.normal.set(hit.normal.x, hit.normal.y, hit.normal.z);
      this.velocityAt(wheel.contact, vel);
      const rise = vel.dot(wheel.normal);
      // Stiffer on the way out, and bump stops that swallow energy, so a landing ends on the road.
      let load = this.spring * (compression + sag) - this.damper * (rise > 0 ? 1.9 : 1) * rise;
      if (compression > 0.1) load += this.spring * (rise > 0 ? 1 : 5) * (compression - 0.1);
      wheel.load = clamp(load, 0, spec.mass * 40);
      force.copy(wheel.normal).multiplyScalar(wheel.load);
      body.addForceAtPoint(force, wheel.contact, true);
    }
    if (contacts && this.airTime > 0.15) this.landing = Math.max(this.landing, -this.velocity.y);
    this.airTime = contacts ? 0 : this.airTime + dt;
    this.antiRoll(0, 1);
    this.antiRoll(2, 3);

    // Tyres
    const driven = [1 - spec.rearDrive, spec.rearDrive];
    const { drift } = spec, amount = this.driftAmount;
    const rearGrip = lerp(1, drift.rearGrip, amount) * (1 - 0.4 * drift.handbrake * this.hand);
    this.tyreForce.set(0, 0, 0);
    for (const wheel of this.wheels) {
      if (!wheel.grounded) {
        wheel.spinRate = damp(wheel.spinRate, this.speed / dims.wheelRadius, 0.5, dt);
        wheel.spin += wheel.spinRate * dt;
        continue;
      }
      wheel.steer = wheel.front ? this.steer : 0;
      dir.copy(this.forward).applyAxisAngle(this.up, -wheel.steer);
      dir.addScaledVector(wheel.normal, -dir.dot(wheel.normal)).normalize();
      side.crossVectors(dir, wheel.normal);
      this.velocityAt(wheel.contact, vel);
      const vLong = vel.dot(dir), vLat = vel.dot(side);
      const locked = input.handbrake && !wheel.front;
      const limit = mu * wheel.load * (wheel.front ? lerp(0.93, drift.frontGrip, amount) : 1);

      // The handbrake also declutches: pulled in a straight line it stops the car, whatever the throttle says.
      let fx = (drive.force * (1 - 0.8 * this.hand * (1 - amount)) * driven[wheel.front ? 0 : 1]) / 2;
      const stop = (Math.abs(vLong) * spec.mass) / 4 / dt;
      const brake = drive.brake * spec.brakePower * spec.mass * (wheel.front ? 0.35 : 0.15) * 1.15;
      if (this.frozen) fx = -Math.sign(vLong) * Math.min(stop * 0.5, limit);
      else if (locked) fx = -Math.sign(vLong) * Math.min(limit * 0.6 * drift.handbrake * (1 - 0.8 * amount * input.throttle), stop * 0.5);
      else if (brake > 0) fx -= Math.sign(vLong) * Math.min(brake, stop * 0.6);
      const spinUp = Math.abs(fx) / (limit + 1);
      fx = clamp(fx, -limit * 0.97, limit * 0.97);

      const slip = Math.atan2(vLat, Math.max(Math.abs(vLong), 3.2));
      let fy = -tyreCurve(slip) * limit;
      // At a crawl, ask only for what stops the sideways creep, otherwise the car jitters when parked.
      const settle = (Math.abs(vLat) * spec.mass) / 4 / dt;
      fy = clamp(fy, -settle * 0.35, settle * 0.35);
      if (!wheel.front) fy *= rearGrip;
      const share = clamp01(Math.abs(fx) / (limit + 1));
      fy *= Math.sqrt(1 - share * share * (wheel.front ? 0.45 : 0.62));

      force.copy(dir).multiplyScalar(fx).addScaledVector(side, fy);
      this.tyreForce.add(force);
      // Lifting the point of action toward the centre of mass keeps body roll visible but stops rollovers.
      at.copy(wheel.contact).addScaledVector(this.up, this.comY * 0.62);
      body.addForceAtPoint(force, at, true);

      const lateralSlide = smoothstep(PEAK_SLIP * 1.3, 0.55, Math.abs(slip)) * smoothstep(3, 9, planar);
      const wheelspin = drive.force !== 0 && !wheel.front ? smoothstep(1.02, 1.5, spinUp) : 0;
      wheel.slide = Math.max(lateralSlide, locked ? smoothstep(2, 7, planar) : 0, wheelspin);
      const target = locked ? 0 : (vLong / dims.wheelRadius) * (1 + wheelspin * 0.7) + wheelspin * 14;
      wheel.spinRate = damp(wheel.spinRate, target, 25, dt);
      wheel.spin += wheel.spinRate * dt;
    }

    this.applyAero(contacts, force);
    if (contacts >= 2) this.applyDrift(dt, input, mu, planar, rel);
    else this.selfRight(dt);
    if (mods.offroad && contacts > 0 && planar > 9) {
      force.set(-this.velocity.x, 0, -this.velocity.z).multiplyScalar(spec.mass * 0.32);
      body.addForce(force, true);
    }
  }

  private updateDrivetrain(dt: number, input: Controls): { force: number; brake: number } {
    const { spec, mods } = this;
    this.nitroActive = input.nitro && input.throttle > 0.1 && this.gear > 0 && !this.frozen;
    if (this.frozen) return { force: 0, brake: 1 };
    this.justShifted = 0;
    let throttle = input.throttle, brake = input.brake;

    // Holding the brake at a standstill selects reverse, holding throttle selects first again.
    if (this.gear > 0) {
      this.reverseHold = brake > 0.2 && throttle < 0.1 && this.speed < 0.8 ? this.reverseHold + dt : 0;
      if (this.reverseHold > 0.12) this.gear = -1;
    } else if (throttle > 0.1 && this.speed > -1) {
      this.gear = 1;
    }
    if (this.gear < 0) {
      const back = brake;
      brake = throttle;
      throttle = back;
    }

    const v = Math.abs(this.speed);
    const gearTop = this.gear > 0 ? this.gearSpeeds[this.gear - 1] : MAX_REVERSE;
    const slipRev = this.wheels[2].slide * throttle * 0.12 * spec.redline * (this.gear === 1 ? 1.6 : 1);
    const rpmTarget = clamp((v / gearTop) * spec.redline + slipRev, spec.idleRpm + throttle * 900, spec.redline * 1.02);
    this.rpm = damp(this.rpm, rpmTarget, this.shiftTimer > 0 ? 18 : 14, dt);

    if (this.shiftTimer > 0) {
      this.shiftTimer -= dt;
    } else if (this.gear > 0) {
      const ratio = v / gearTop;
      if (ratio > 0.965 && this.gear < spec.gears) this.shift(1);
      else if (this.gear > 1 && v < this.gearSpeeds[this.gear - 2] * (throttle > 0.8 ? 0.8 : 0.62)) this.shift(-1);
    }

    const omegaRed = (spec.redline * Math.PI) / 30, x = clamp(v / gearTop, 0.12, 1);
    const curve = clamp(1.02 - 1.15 * (x - 0.6) ** 2, 0.4, 1);
    const torque = Math.min(spec.torque * curve, (spec.enginePower * 1000) / (x * omegaRed));
    let force = ((torque * omegaRed) / gearTop) * spec.acceleration * throttle * mods.power;
    if (this.shiftTimer > 0) force *= 0.15;
    // A sliding car turns most of its power into smoke.
    force *= 1 - 0.55 * this.driftAmount * smoothstep(12, 26, v);
    if (this.nitroActive) force = force * (1 + 0.45 * spec.nitroPower) + spec.mass * 1.3 * spec.nitroPower;
    const top = this.gear > 0 ? (spec.maxSpeed / 3.6) * (this.nitroActive ? 1 + 0.1 * spec.nitroPower : 1) * (1 + 0.06 * mods.draft) : MAX_REVERSE;
    force *= clamp01((top * 1.02 - v) / (top * 0.06));
    if (throttle < 0.05 && v > 1) force = -Math.sign(this.speed) * spec.mass * 0.75;
    else force *= this.gear > 0 ? 1 : -0.7;
    return { force, brake };
  }

  private shift(dir: 1 | -1): void {
    this.gear += dir;
    this.shiftTimer = this.spec.shiftTime * (dir > 0 ? 1 : 0.6);
    this.justShifted = dir;
  }

  private updateDriftState(dt: number, input: Controls): void {
    const { recovery } = this.spec.drift, v = this.planarSpeed, steering = Math.abs(input.steer);
    const pulled = input.handbrake && !this.frozen;
    this.hand = damp(this.hand, pulled ? 1 : 0, pulled ? 14 : recovery * 1.4, dt);
    const sliding = smoothstep(0.17, 0.36, Math.abs(this.slipAngle)) * smoothstep(7, 12, v);
    const kicked = pulled && v > 7 && steering > 0.15 ? 1 : 0;
    // Opposite lock carries the car through the straight-ahead point into the next slide.
    const crossed = this.driftAmount > 0.35 && steering > 0.35 && input.steer * this.slipAngle > 0 && Math.abs(this.slipAngle) > 0.12;
    this.swing = crossed ? 0.7 : Math.max(0, this.swing - dt);
    const linking = this.swing > 0 && steering > 0.35 && v > 8 && (pulled || input.throttle > 0.25) ? 0.9 : 0;
    const keep = pulled || input.throttle > 0.2 ? 1 : 0.35;
    const target = this.speed < 0 ? 0 : Math.max(kicked, linking, sliding * keep);
    this.driftAmount = damp(this.driftAmount, target, target > this.driftAmount ? 9 : recovery, dt);

    // Full lock on a held handbrake winds the angle up: slowly under power, into a spin without it.
    const winding = pulled && steering > 0.85 && this.driftAmount > 0.6 && input.steer * this.slipAngle <= 0;
    if (winding) this.excess = Math.min(this.excess + dt * lerp(1.5, 0.12, input.throttle), lerp(2, 0.15, input.throttle));
    else this.excess = damp(this.excess, 0, 4, dt);
  }

  private updateSteering(dt: number, input: Controls, mu: number): void {
    const { spec, mods, dims } = this;
    const v = Math.max(Math.abs(this.speed), 1);
    // Full lock always asks for slightly more than the tyres can give, at any speed.
    const maxAngle = Math.min(0.58, (dims.wheelbase * mu * 11.5) / (v * v) + PEAK_SLIP * 0.95);
    let target = clamp(input.steer + mods.pull * smoothstep(3, 20, v), -1, 1) * maxAngle * mods.steering;
    if (this.driftAssist && this.speed > 6) target += this.slipAngle * 0.82 * this.driftAmount;
    const rate = (this.driftAmount > 0.3 ? 6.5 : lerp(4.6, 2.3, clamp01(v / 60))) * spec.steeringSensitivity;
    this.steer = approach(this.steer, clamp(target, -0.72, 0.72), rate * dt);
  }

  /**
   * The slide itself. Steering chooses an angle instead of a wheel position: into the corner widens it, opposite
   * lock closes it and then swings the car to the other side, and hands off lets it straighten. The nose is moved by
   * a limited torque, never set, so every change takes time, and control fades as the angle nears a spin.
   */
  private applyDrift(dt: number, input: Controls, mu: number, planar: number, tmp: Vector3): void {
    const { spec, body, slipAngle: slip, driftAmount: amount } = this, { drift } = spec;
    const w = body.angvel(), wide = Math.abs(slip), steering = Math.abs(input.steer);
    const help = this.driftAssist ? 1 : 0.4;
    let dw = 0;

    if (amount > 0.1 && planar > 5 && this.speed > -1) {
      const power = smoothstep(0.1, 0.7, input.throttle), dir = Math.sign(slip), against = input.steer * slip > 0 && wide > 0.03;
      // Faster roads ask for flatter slides.
      const reach = drift.angle * lerp(0.94, 0.72, smoothstep(18, 45, planar)) * (lerp(lerp(0.3, 1, power), 1.08, this.hand) + this.excess);
      const rest = dir * Math.min(wide / 0.2, 1) * lerp(0.09 * power, drift.angle * 0.55, this.hand);
      const goal = lerp(rest, -Math.sign(input.steer) * reach, against ? smoothstep(0.3, 0.95, steering) : steering);
      const control = 1 - smoothstep(1.05, 1.5, wide);
      const fastest = against ? 2.5 * drift.countersteer : 2.3 + 1.5 * Math.min(this.excess, 1);
      const turn = clamp((goal - slip) * 3.4, -fastest, fastest) + this.courseRate;
      dw += (turn - this.yawRate) * (5.5 / drift.rotationResistance) * lerp(0.7, 1, clamp01(this.mods.surfaceGrip)) * amount * control * help * dt;

      // Sliding tyres pointed across the road mostly brake. Top their cornering up to what this car can carry in a
      // slide, so the path keeps bending toward the nose; opposite lock runs it wide, too much angle ploughs on.
      const bite = against ? lerp(0.72, 0.15, steering) : lerp(0.72, 1, steering), over = smoothstep(drift.angle * 1.4, drift.angle * 2.1, wide);
      const wanted = mu * 11.5 * drift.driftGrip * Math.min(wide / 0.3, 1) * bite * lerp(0.75, 1, power) * (1 - 0.75 * over);
      const leftX = this.velocity.z / planar, leftZ = -this.velocity.x / planar;
      const have = ((this.tyreForce.x * leftX + this.tyreForce.z * leftZ) * dir) / spec.mass;
      const add = clamp(wanted - have, 0, mu * 8) * spec.mass * amount * help * dir;
      tmp.set(leftX * add, 0, leftZ * add);
      if (input.throttle > 0.2) {
        // Sliding also scrubs speed; feed some back so a held throttle carries the drift through the corner.
        const feed = spec.mass * mu * 11.5 * Math.sin(Math.min(wide, 0.8)) * 0.42 * amount * input.throttle * (1 - 0.15 * this.hand) * clamp01((17 + spec.maxSpeed * 0.035 - planar) / 8);
        tmp.x += (this.velocity.x / planar) * feed;
        tmp.z += (this.velocity.z / planar) * feed;
      }
      body.addForce(tmp, true);
    }
    if (!input.handbrake && this.speed > 8) {
      // Outside a slide, damp the yaw toward what the front wheels ask for. Without this a fast car
      // on a wet road swings from side to side like a pendulum.
      const ask = clamp((-this.speed * Math.tan(this.steer - slip * 0.82 * amount * (this.driftAssist ? 1 : 0))) / this.dims.wheelbase, -1, 1);
      const limit = (mu * 11.5) / Math.max(planar, 8);
      dw += (clamp(ask, -limit, limit) - this.yawRate) * (this.driftAssist ? 5 : 2) * (1 - amount) ** 2 * dt;
      // The front tyres bite before the rears have taken a set; bleed off that first twitch at speed.
      const over = Math.abs(this.yawRate) - limit;
      if (this.driftAssist && over > 0) dw -= Math.sign(this.yawRate) * over * 18 * smoothstep(18, 38, planar) * (1 - amount) ** 2 * dt;
      dw += slip * -3.2 * (this.driftAssist ? 1 : 0.4) * (1 - amount) ** 2 * dt;
    }
    // A spin runs out of energy instead of going round for ever.
    if (wide > 1.05 && planar > 5) dw -= this.yawRate * 0.9 * dt;
    if (dw) body.setAngvel({ x: w.x + this.up.x * dw, y: w.y + this.up.y * dw, z: w.z + this.up.z * dw }, true);
  }

  private antiRoll(l: number, r: number): void {
    const a = this.wheels[l], b = this.wheels[r];
    if (!a.grounded || !b.grounded) return;
    const f = (a.travel - b.travel) * this.spring * 0.7;
    const v = this.t[5];
    this.body.addForceAtPoint(v.copy(this.up).multiplyScalar(f), a.contact, true);
    this.body.addForceAtPoint(v.copy(this.up).multiplyScalar(-f), b.contact, true);
  }

  private applyAero(contacts: number, f: Vector3): void {
    const { spec, body } = this, v = this.velocity.length(), top = spec.maxSpeed / 3.6;
    const drag = (spec.enginePower * 1000 * spec.acceleration * 0.8) / (top * top * top);
    f.copy(this.velocity).multiplyScalar(-drag * v * (1 - 0.45 * this.mods.draft));
    if (contacts > 0) f.addScaledVector(this.up, -spec.mass * 3.2 * Math.min(1, (v / 75) ** 2));
    body.addForce(f, true);
  }

  private selfRight(dt: number): void {
    const w = this.body.angvel(), k = Math.exp(-1.2 * dt);
    this.body.setAngvel({ x: w.x * k - this.up.z * 1.6 * dt, y: w.y * k, z: w.z * k + this.up.x * 1.6 * dt }, true);
  }

  dispose(): void {
    this.physics.world.removeRigidBody(this.body);
  }
}
