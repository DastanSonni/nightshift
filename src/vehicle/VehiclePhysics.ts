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

/** Ways to throw the car sideways with its own weight, without the handbrake. */
export type Technique = 'Feint' | 'Lift-off' | 'Power slide';

const STATIC_SPRING = 0.25;
/** Springs against their nominal rate, anti-roll bars against the springs, and how far up toward the centre of mass tyre forces act. Together: how much the body leans. */
const SPRING_RATE = 0.82;
const ROLL_BAR = 0.15;
const FORCE_LIFT = 0.25;
const RAY_LIFT = 0.5;
/** Slip angle of most grip, and the one past which a tyre is plainly sliding, rad. */
export const PEAK_SLIP = 0.13;
export const LOOSE_SLIP = 0.26;
const MAX_REVERSE = 12;
const GRAVITY = 11.5;
/** Furthest the front wheels turn to hold a slide, rad. */
const DRIFT_LOCK = 0.98;
/** Grip of a sliding tyre on top of the car's own driftGrip. Above 1 so that a slide can follow a real corner. */
const DRIFT_TYRES = 1.5;
/** Share of the swing that stability control supplies when it is on; the front tyres do the rest. */
const TWIST_ASSIST = 0.7;
/** Most it may add, rad/s². */
const TWIST_LIMIT = 10;
/** Widest slide as a multiple of the angle a car is happiest at. */
const WIDEST = 1.35;
/** Opposite lock held this long means the next slide, s. Anything shorter is a correction. */
const COMMIT = 0.28;
/** How fast a correction closes the angle, rad/s. */
const TRIM = 1.2;
/** How fast the foot brake closes the angle, rad/s. */
const GATHER = 0.7;
/** Extra rear side grip meanwhile: the rear catches, and that is what ends the slide. */
const REAR_BITE = 0.9;
/** Seconds without steering into the corner before the car takes it as leaving the slide, and how fast it then straightens, rad/s. */
const LEAVE = 0.3;
const STRAIGHTEN = 1.5;
const LEAVE_BITE = 0.6;
/** Speed of the tread over the road in a full burnout, m/s, and above what walking pace the brakes simply stop the car instead. */
const BURN_SPEED = 17;
const BURN_LIMIT = 5;
/** How fast the steering walks the tail round in a burnout, m/s at the rear axle. */
const BURN_WALK = 2.6;
/** Seconds of full burnout that bring the tyres to temperature, and seconds they take to cool. */
const WARM_UP = 2.4;
const COOL_DOWN = 16;
/** Grip for pulling away: gained by warm tyres, lost again by cooked ones, and lost by spinning ones. */
const HEAT_GRIP = 0.1;
const SPIN_LOSS = 0.3;

/** Lateral grip against slip angle: linear, a peak, then a gentle fall-off so slides stay catchable. */
const tyreCurve = (slip: number) => {
  const x = Math.abs(slip) / PEAK_SLIP;
  return Math.sign(slip) * (x < 1 ? x * (2 - x) : 1 - 0.2 * smoothstep(1, 4.5, x));
};

/** Slip angle at which a tyre gives this share of its grip, the rising side of tyreCurve. */
const slipFor = (share: number) => Math.sign(share) * PEAK_SLIP * (1 - Math.sqrt(1 - Math.min(Math.abs(share), 1)));

/** Speed each gear runs out at, m/s. */
export function gearTops(spec: VehicleSpec): number[] {
  const factory = (spec.maxSpeed / 3.6) * 1.05, top = factory / spec.finalDrive, first = Math.min(15.5, factory * 0.3) / spec.finalDrive / spec.firstGear;
  return Array.from({ length: spec.gears }, (_, i) => first * Math.pow(top / first, (i / (spec.gears - 1)) ** 0.88));
}

/** What one axle is doing, for the drift test screen. */
export interface AxleState {
  /** Angle between where the tyres point and where they travel, rad. */
  slip: number;
  /** Share of the available grip in use, 0..1. */
  use: number;
  /** Load carried, N. */
  load: number;
}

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
  /** Lets weight alone break the rear loose. On for the player; rivals have their own way into a slide. */
  techniques = false;
  /** Technique that has just started a slide. The HUD reads and clears it. */
  thrown: Technique | null = null;
  /** How the last standing start went. The HUD reads and clears it. */
  launched: 'Perfect launch' | 'Too many revs' | 'Bogged down' | null = null;
  /** Front brakes hold the car while the rear tyres spin. */
  burning = false;
  /** How much faster the driven tyres turn than the road passes, m/s. */
  wheelspin = 0;
  /** Temperature of the driven tyres: 0 cold, 1 just right, past 1.2 cooked. */
  tyreHeat = 0;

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
  /** Direction of the last gear change. The sound reads and clears it: a frame may cover several steps, or none. */
  justShifted = 0;
  steer = 0;
  driftAmount = 0;
  /** Sideways speed in the car's frame, m/s, right positive. */
  lateralSpeed = 0;
  readonly front: AxleState = { slip: 0, use: 0, load: 0 };
  readonly rear: AxleState = { slip: 0, use: 0, load: 0 };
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
  /** Drive force asked of the rear tyres against what they can hold, last step. */
  private demand = 0;
  private held = false;
  /** Seconds left of a clean start, and of an engine caught below its power. */
  private clean = 0;
  private bogged = 0;
  /** 0..1, bite of the handbrake: grabs at once, lets the rear grip come back gradually. */
  private hand = 0;
  /** Seconds left of the swing a technique gives the rear, and 0..1, how loose that makes it now. */
  private throwTime = 0;
  private loose = 0;
  /** Full lock: to which side, for how long, and the same for the lock before it. */
  private lockSide = 0;
  private lockTime = 0;
  private before = { side: 0, time: 0, ago: 9 };
  /** Seconds off the throttle, and since it was last off. */
  private liftTime = 0;
  private liftAgo = 9;
  /** Seconds since the foot brake was last on. */
  private brakeAgo = 9;
  /** Seconds in which the last slide can be picked up again, and the steering side that does it. */
  private warm = 0;
  private warmSide = 0;
  /** Seconds opposite lock has been held, and to which side. */
  private opposite = 0;
  private oppositeSide = 0;
  /** Slip angle the driver is holding, rad, left positive, and how fast it is being moved. */
  private aim = 0;
  private aimRate = 0;
  /** Share of the side grip a slide uses to turn. Spinning tyres push where the nose points, so a wider angle turns tighter. */
  private carve = 1;
  /** 0..1, how hard the foot brake is pulling a slide straight. */
  private gather = 0;
  /** Seconds since the wheel was last turned into the slide, and 0..1, how far that makes this the way out of it. */
  private idle = 0;
  private leaving = 0;
  /** Yaw moment of the rear tyres last step, Nm, left positive. The front wheels have to answer it. */
  private rearMoment = 0;
  private readonly inertiaY: number;
  /** Seconds left in which a swing from one side to the other still counts as one slide. */
  private swing = 0;
  /** Rate at which the direction of travel turns, rad/s, left positive. */
  private courseRate = 0;
  private course = 0;

  constructor(private readonly physics: PhysicsWorld, readonly spec: VehicleSpec, readonly dims: CarDims) {
    const { mass } = spec, { length: l, width: w } = dims;
    this.comY = 0.27 + spec.rideHeight;
    const comZ = dims.axleOffset * 0.5;
    const inertia = {
      x: (mass / 12) * (l * l + 1.1), y: (mass / 12) * (l * l + w * w) * 0.92, z: (mass / 12) * (w * w + 1.1) * 1.25,
    };
    this.inertiaY = inertia.y;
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
    const omega = Math.PI * 2 * spec.suspensionStiffness * SPRING_RATE;
    this.spring = (mass / 4) * omega * omega;
    this.damper = 2 * 0.42 * Math.sqrt(this.spring * (mass / 4));
    this.rpm = spec.idleRpm;
    this.gearSpeeds = gearTops(spec);
  }

  get kmh(): number { return Math.abs(this.speed) * 3.6; }
  get grounded(): boolean { return this.wheels.some((w) => w.grounded); }
  get planarSpeed(): number { return Math.hypot(this.velocity.x, this.velocity.z); }

  teleport(x: number, y: number, z: number, yaw: number, speed = 0): void {
    this.body.setTranslation({ x, y, z }, true);
    this.body.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
    this.body.setLinvel({ x: -Math.sin(yaw) * speed, y: 0, z: -Math.cos(yaw) * speed }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.burning = false;
    this.wheelspin = this.tyreHeat = this.demand = this.clean = this.bogged = this.driftAmount = this.idle = this.leaving = this.gather = this.warm = this.throwTime = this.loose = this.aim = this.aimRate = this.hand = this.swing = this.rearMoment = this.opposite = this.courseRate = 0;
    this.course = yaw;
    this.steer = 0;
    this.gear = Math.max(1, this.gearSpeeds.findIndex((top) => top * 0.9 > speed) + 1);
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
    const latV = (this.lateralSpeed = this.velocity.dot(this.right));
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

    this.updateWheelspin(dt, input);
    const mu = spec.grip * mods.grip * mods.surfaceGrip * (mods.offroad ? 0.62 : 1);
    const drive = this.updateDrivetrain(dt, input);
    this.updateTechniques(dt, input);
    this.updateDriftState(dt, input);
    this.updateAim(dt, input);
    this.updateSteering(dt, input, mu);

    // Suspension
    const [origin, down, dir, side, vel, force, at] = this.t;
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
    const wide = Math.abs(this.slipAngle), into = clamp(-input.steer * Math.sign(this.slipAngle), -1, 1);
    // Warm, smoking rubber: how hard the tyres still pull sideways in a slide. Steering in loads them, opposite lock eases the car out wide.
    const hold = lerp(1, DRIFT_TYRES * drift.driftGrip, amount);
    this.carve = lerp(1, lerp(0.1 + 0.5 * Math.max(0, into) + 0.5 * Math.max(this.hand, this.loose), 0.9 + 0.1 * Math.max(0, into, this.hand), clamp01(wide / (drift.angle * WIDEST))) * (1 + 0.55 * Math.min(0, into)), amount);
    // Braking gathers the car up by bending its path round to where the nose points, not by turning the nose away from the corner.
    if (into > -0.1) this.carve = lerp(this.carve, 1.1, this.gather * amount);
    // The handbrake takes side grip from the rear axle only. Past the car's own angle the rear digs in again, so the slide does not become a spin.
    const dig = smoothstep(drift.angle * 1.5, drift.angle * 2.1, wide) * (this.driftAssist ? 1 : 0.7);
    // It breaks the rear loose, then lets go of the job: once the car is sideways the same tyres have to carry it round the corner.
    const snap = Math.max(this.hand, this.loose) * (1 - 0.9 * smoothstep(0.25, 0.85, wide / drift.angle) * amount);
    const rearGrip = (1 + REAR_BITE * this.gather * amount) * lerp(lerp(1, lerp(0.6, 1, drift.rearGrip), amount) * (1 - 0.5 * clamp01(drift.handbrake) * snap), 1.1, dig * amount);
    let rearMoment = 0;
    for (const axle of [this.front, this.rear]) axle.slip = axle.use = axle.load = 0;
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
      const limit = mu * wheel.load * hold * (wheel.front ? lerp(0.93, drift.frontGrip, amount) : 1);

      // The handbrake also declutches: pulled in a straight line it stops the car, whatever the throttle says.
      let fx = (drive.force * (1 - 0.8 * this.hand * (1 - amount)) * driven[wheel.front ? 0 : 1]) / 2;
      const stop = (Math.abs(vLong) * spec.mass) / 4 / dt;
      // Spinning rubber pulls less than rolling rubber; a warm tyre pulls more than a cold one.
      const pull = wheel.front ? 1 : lerp(spec.driveGrip, 1, amount) * (1 - SPIN_LOSS * smoothstep(1.5, 11, this.wheelspin) * (1 - amount)) * (1 + this.heatGrip + (this.clean > 0 ? 0.08 : 0));
      if (!wheel.front) this.demand = Math.max(0, fx) / (limit * pull + 1);
      const brake = drive.brake * spec.brakePower * spec.mass * (wheel.front ? 0.39 : 0.11) * 1.15;
      if (this.frozen) fx = -Math.sign(vLong) * Math.min(stop * 0.5, limit);
      else if (this.burning) fx = wheel.front ? -limit * 0.24 - vLong * spec.mass * 2 : limit * 0.24;
      else if (locked) fx = -Math.sign(vLong) * Math.min(limit * lerp(0.6, 0.3, amount) * drift.handbrake, stop * 0.5) + fx * amount;
      else if (brake > 0) fx -= Math.sign(vLong) * Math.min(brake, stop * 0.6);
      const spinUp = Math.abs(fx) / (limit + 1);
      fx = clamp(fx, -limit * 0.97, limit * 0.97 * pull);

      const slip = Math.atan2(vLat, Math.max(Math.abs(vLong), 3.2));
      let fy = -tyreCurve(slip) * limit;
      // At a crawl, ask only for what stops the sideways creep, otherwise the car jitters when parked.
      const settle = (Math.abs(vLat) * spec.mass) / 4 / dt;
      fy = clamp(fy, -settle * 0.35, settle * 0.35);
      fy *= wheel.front ? this.carve : this.carve * rearGrip;
      // A spinning tyre has no side of its own: the steering walks it round the front wheels.
      if (this.burning && !wheel.front && !this.frozen) fy = clamp((-input.steer * BURN_WALK - vLat) * spec.mass * 2, -limit * 0.4, limit * 0.4);
      const share = clamp01(Math.abs(fx) / (limit + 1));
      fy *= Math.sqrt(1 - share * share * (wheel.front ? 0.45 : 0.62));

      force.copy(dir).multiplyScalar(fx).addScaledVector(side, fy);
      const axle = wheel.front ? this.front : this.rear;
      axle.slip += slip / 2;
      axle.load += wheel.load;
      axle.use += Math.min(1, Math.hypot(fx, fy) / (limit + 1)) / 2;
      if (!wheel.front) rearMoment += fy * wheel.local.z;
      // Lifting the point of action toward the centre of mass keeps body roll visible but stops rollovers.
      at.copy(wheel.contact).addScaledVector(this.up, this.comY * FORCE_LIFT);
      body.addForceAtPoint(force, at, true);

      const lateralSlide = smoothstep(PEAK_SLIP * 1.3, 0.55, Math.abs(slip)) * smoothstep(3, 9, planar);
      const wheelspin = drive.force !== 0 && !wheel.front ? Math.max(smoothstep(1.02, 1.5, spinUp), smoothstep(1, 9, this.wheelspin)) : !wheel.front ? smoothstep(1, 9, this.wheelspin) : 0;
      wheel.slide = Math.max(lateralSlide, locked ? smoothstep(2, 7, planar) : 0, wheelspin);
      const target = locked ? 0 : (vLong / dims.wheelRadius) * (1 + wheelspin * 0.7) + (this.wheelspin > 1 && !wheel.front ? this.wheelspin / dims.wheelRadius : wheelspin * 14);
      wheel.spinRate = damp(wheel.spinRate, target, 25, dt);
      wheel.spin += wheel.spinRate * dt;
    }

    this.rearMoment = rearMoment;

    this.applyAero(contacts, force);
    if (contacts >= 2) this.stabilise(dt, input, mu, planar);
    else this.selfRight(dt);
    if (mods.offroad && contacts > 0 && planar > 9) {
      force.set(-this.velocity.x, 0, -this.velocity.z).multiplyScalar(spec.mass * 0.32);
      body.addForce(force, true);
    }
  }

  /** Extra grip of the driven tyres from heat, as a share. */
  get heatGrip(): number { return HEAT_GRIP * smoothstep(0, 0.8, this.tyreHeat) - 0.16 * smoothstep(1.2, 1.7, this.tyreHeat); }

  /** Burnouts, standing starts, and tyres that turn faster than the road goes by. */
  private updateWheelspin(dt: number, input: Controls): void {
    const { spec } = this, loose = 1 - spec.traction;
    this.burning = input.throttle > 0.4 && input.brake > 0.4 && !input.handbrake && this.gear > 0 && this.planarSpeed < BURN_LIMIT && this.wheels[2].grounded;
    const ask = this.burning ? BURN_SPEED * input.throttle : this.frozen ? 0 : clamp(this.demand - 1, 0, 1.4) * 15 * loose * (this.clean > 0 ? 0.35 : 1) * (1 - this.driftAmount);
    this.wheelspin = damp(this.wheelspin, ask, ask > this.wheelspin ? 5 : 4, dt);
    this.tyreHeat = clamp(this.tyreHeat + (this.burning ? (this.wheelspin / BURN_SPEED / WARM_UP) * dt : -(this.tyreHeat * dt) / COOL_DOWN), 0, 1.8);

    this.clean = Math.max(0, this.clean - dt);
    this.bogged = Math.max(0, this.bogged - dt);
    if (this.held && !this.frozen && this.techniques && input.throttle > 0.3) {
      const off = this.rpm / spec.redline - spec.launchRpm;
      if (Math.abs(off) < 0.09) { this.launched = 'Perfect launch'; this.clean = 1.4; }
      else if (loose > 0.1 && off > 0) { this.launched = 'Too many revs'; this.wheelspin = Math.max(this.wheelspin, off * 36 * loose); }
      else if (loose > 0.1) { this.launched = 'Bogged down'; this.bogged = 0.5; }
    }
    this.held = this.frozen;
  }

  private updateDrivetrain(dt: number, input: Controls): { force: number; brake: number } {
    const { spec, mods } = this;
    this.nitroActive = input.nitro && input.throttle > 0.1 && this.gear > 0 && !this.frozen;
    if (this.frozen) return { force: 0, brake: 1 };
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
    this.rpm = damp(this.rpm, this.burning ? spec.redline * (0.66 + 0.24 * throttle) : Math.min(rpmTarget + (this.wheelspin / gearTop) * spec.redline * 0.6, spec.redline * 1.02), this.shiftTimer > 0 ? 18 : 14, dt);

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
    if (this.bogged > 0) force *= 0.6;
    // Out of revs in the last gear.
    force *= clamp01((gearTop * 1.03 - v) / (gearTop * 0.03));
    // Spinning tyres turn part of the power into smoke, more the faster the slide. On the way out they hook up again.
    const smoke = this.driftAmount * (1 - this.leaving);
    force *= 1 - 0.4 * smoke * smoothstep(16, 30, this.planarSpeed);
    // A wide slide scrubs speed, a flat one carries it: the angle is also the brake.
    force *= 1 - 0.39 * smoke * smoothstep(0.5, 1.05, Math.abs(this.slipAngle) / (spec.drift.angle * WIDEST)) * smoothstep(11, 18, this.planarSpeed);
    // Without electronics the surplus of a slide goes up in smoke as well.
    force *= 1 - 0.45 * smoke * (1 - spec.traction);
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

  /** What throws the weight about: each of these unloads the rear axle while the car is already leaning into a corner. */
  private updateTechniques(dt: number, input: Controls): void {
    const { before, spec } = this, v = this.planarSpeed, side = Math.abs(input.steer) > 0.6 ? Math.sign(input.steer) : 0;
    before.ago += dt;
    if (side !== this.lockSide) {
      if (this.lockSide) Object.assign(before, { side: this.lockSide, time: this.lockTime, ago: 0 });
      this.lockSide = side;
      this.lockTime = 0;
    } else if (side) this.lockTime += dt;
    const off = input.throttle < 0.3, lifted = off ? 0 : this.liftAgo === 0 ? this.liftTime : 0;
    if (off) this.liftTime = this.liftAgo > 0 ? dt : this.liftTime + dt;
    this.liftAgo = off ? 0 : this.liftAgo + dt;
    // The foot brake loads the front tyres and steadies the car: it never starts a slide, and calls off one that is only starting.
    this.brakeAgo = input.brake > 0.2 ? 0 : this.brakeAgo + dt;
    if (this.brakeAgo === 0 || this.leaving > 0.9) this.warm = 0;
    if (this.brakeAgo === 0) this.throwTime = 0;

    let name: Technique | null = null;
    if (this.techniques && !this.frozen && side && this.speed > 0 && this.driftAmount < 0.3 && this.throwTime <= 0 && this.rear.load > 0) {
      const coasting = this.brakeAgo > 0.6;
      if (coasting && before.side === -side && before.time > 0.15 && before.ago < 0.45 && this.liftAgo < 0.5 && v > 12 && v < 50) name = 'Feint';
      else if (coasting && lifted > 0.12 && lifted < 0.55 && this.lockTime > lifted + 0.25 && v > 14 && v < 50) name = 'Lift-off';
      // Brake, turn, gas is how every corner is driven: only full gas kept on well after the brake means a slide is wanted.
      else if (this.brakeAgo > 1.2 && spec.rearDrive >= 0.85 && this.gear <= 2 && input.throttle > 0.9 && Math.min(this.lockTime, this.liftAgo) > 0.45 && v > 6 && v < 17) name = 'Power slide';
    }
    if (name) { this.thrown = name; this.throwTime = 0.5; }
    // A slide that has only just closed is easily picked up again: steer back into the same corner on the gas.
    if (this.driftAmount > 0.5 && Math.abs(this.slipAngle) > 0.2) { this.warm = 0.8; this.warmSide = -Math.sign(this.slipAngle); } else this.warm = Math.max(0, this.warm - dt);
    if (this.techniques && this.warm > 0 && this.driftAmount < 0.45 && side === this.warmSide && this.lockTime > 0.08 && input.throttle > 0.5 && v > 8) this.throwTime = Math.max(this.throwTime, 0.25);
    this.throwTime = side ? Math.max(0, this.throwTime - dt) : 0;
    this.loose = damp(this.loose, this.throwTime > 0 ? 0.9 : 0, this.throwTime > 0 ? 12 : 5, dt);
  }

  private updateDriftState(dt: number, input: Controls): void {
    // Counts from the moment opposite lock goes on until it comes off, also once the car has come through straight.
    const lock = Math.abs(input.steer) > 0.1 ? Math.sign(input.steer) : 0;
    if (!lock || lock !== this.oppositeSide) this.opposite = 0;
    if (lock && (this.opposite > 0 || (this.driftAmount > 0.35 && lock * this.slipAngle > 0.05))) { this.opposite += dt; this.oppositeSide = lock; }
    const { recovery } = this.spec.drift, v = this.planarSpeed, steering = Math.abs(input.steer);
    const pulled = input.handbrake && !this.frozen;
    this.hand = damp(this.hand, pulled ? 1 : 0, pulled ? 14 : recovery * 1.4, dt);
    // A slide under way may be trimmed almost straight before it counts as over.
    const held = this.driftAmount > 0.5 && input.throttle > 0.2, sliding = smoothstep(held ? 0.08 : 0.17, held ? 0.2 : 0.36, Math.abs(this.slipAngle)) * smoothstep(7, 12, v);
    const kicked = (pulled && v > 7 && steering > 0.15) || this.throwTime > 0 ? 1 : 0;
    // Opposite lock carries the car through the straight-ahead point into the next slide.
    // Only when it is held: a short correction straightens the car and leaves it straight.
    const crossed = this.driftAmount > 0.3 && steering > 0.35 && this.opposite > COMMIT && this.opposite < COMMIT + 0.35;
    this.swing = crossed ? 0.7 : Math.max(0, this.swing - dt);
    const linking = this.swing > 0 && steering > 0.35 && v > 8 && (pulled || input.throttle > 0.25) ? 0.9 : 0;
    const keep = pulled || input.throttle > 0.2 ? 1 : 0.35;
    const target = this.speed < 0 ? 0 : Math.max(kicked, linking, sliding * keep);
    this.driftAmount = damp(this.driftAmount, target, target > this.driftAmount ? 9 : recovery, dt);
  }

  /** Widest slide the driver can ask for, rad. Faster roads ask for flatter slides. */
  private get widest(): number { return this.spec.drift.angle * WIDEST * lerp(1, 0.72, smoothstep(20, 46, this.planarSpeed)); }

  /**
   * The slip angle being held. Steering moves it rather than sets it: in widens the slide, opposite lock closes it
   * and carries on into the other side, and with the wheel let go the throttle holds the slide where it is.
   */
  private updateAim(dt: number, input: Controls): void {
    const { slipAngle: slip, widest, spec: { drift } } = this, was = this.aim, kick = Math.max(this.hand, this.loose);
    // Lifting off tucks the nose in before the rear grips. Braking gathers the slide up, unless the throttle is kept on to hold it.
    const gas = smoothstep(0.1, 0.7, input.throttle), gather = this.gather = input.handbrake ? 0 : input.brake * (1 - gas);
    const tuck = this.liftAgo === 0 ? clamp01(1 - this.liftTime / 0.35) * (1 - gather) : 0, power = Math.max(gas, tuck);
    if (this.driftAmount < 0.12 || this.speed < 0) { this.aim = slip; this.aimRate = this.gather = this.idle = 0; this.leaving = damp(this.leaving, 0, 3, dt); return; }
    const ask = -input.steer, side = Math.sign(Math.abs(was) > 0.02 ? was : ask) || 1, into = ask * side, wide = Math.abs(was), quick = 1 / Math.sqrt(drift.rotationResistance);
    let next = wide;
    if (into > 0.08) {
      const goal = widest * lerp(0.35, 1, into) * lerp(0.5, 1, Math.max(power, this.hand * 0.6, this.loose));
      // Falling into the next slide is quick; opening up one that is already held is gradual enough to place.
      const rate = (this.swing > 0 ? 1.7 : lerp(0.6, 1.1, kick) + 1.3 * smoothstep(0.4, 0.1, wide)) * into * quick;
      // Ease up to the widest angle: stopping the turn dead would push the nose, and the car, out of the corner.
      next = wide < goal ? wide + rate * clamp((goal - wide) / 0.35, 0, 1) * dt : damp(wide, goal, 2, dt);
    } else if (into < -0.08) {
      // A tap trims, holding it throws the car over.
      const trim = this.opposite < COMMIT, ease = trim ? clamp(wide / 0.2, 0.1, 1) : 1;
      next = wide + into * lerp(TRIM, 3.4, clamp01((this.opposite - COMMIT) / 0.12)) * ease * drift.countersteer * quick * dt;
      if (trim) next = Math.max(0, next);
    } else if (this.hand > 0.4) next = Math.max(wide, Math.min(drift.angle * 0.6, wide + 1.2 * dt));
    else next = damp(wide, 0, wide < 0.16 ? 3.5 : lerp(drift.recovery, 0.22, power * power), dt);
    if (gather > 0) next = Math.min(next, Math.max(0, wide - GATHER * gather * dt));
    // A short pause at the wheel holds the slide. Not steering back in means the corner is over: the rear hooks up and the car drives off straight.
    this.idle = into > 0.08 || this.hand > 0.4 || this.loose > 0.3 || (this.swing > 0 && Math.abs(input.steer) > 0.35) ? 0 : this.idle + dt;
    this.leaving = smoothstep(LEAVE, LEAVE + 0.25, this.idle);
    if (this.leaving > 0 && into > -0.08) next = Math.min(next, Math.max(0, wide - STRAIGHTEN * this.leaving * clamp(wide / 0.2, 0.25, 1) * dt));
    this.gather = Math.max(gather, this.leaving * LEAVE_BITE);
    this.aim = clamp(next * side, slip - 0.45, slip + 0.45);
    this.aimRate = clamp((this.aim - was) / dt, -3.5, 3.5);
  }

  /** Yaw acceleration that keeps the car on the angle being held, rad/s². */
  private wantedTwist(): number {
    const turn = clamp((this.aim - this.slipAngle) * 5, -2.4, 2.4) + this.aimRate * 0.8 + this.courseRate;
    return ((turn - this.yawRate) * 9) / this.spec.drift.rotationResistance;
  }

  private updateSteering(dt: number, input: Controls, mu: number): void {
    const { spec, mods, dims, driftAmount: amount } = this;
    const v = Math.max(Math.abs(this.speed), 1);
    // Full lock always asks for slightly more than the tyres can give, at any speed.
    const maxAngle = Math.min(0.58, (dims.wheelbase * mu * GRAVITY) / (v * v) + PEAK_SLIP * 0.95);
    let target = clamp(input.steer + mods.pull * smoothstep(3, 20, v), -1, 1) * maxAngle * mods.steering;
    if (amount > 0.01 && this.planarSpeed > 3) {
      // Where the front axle is actually heading, seen from the car. Wheels pointed there roll freely; turned away from it they pull.
      const arm = -this.wheels[0].local.z, heading = Math.atan2(this.lateralSpeed - this.yawRate * arm, Math.max(Math.abs(this.speed), 0.5));
      let pull: number;
      if (this.driftAssist) {
        // A practised driver's hands: turn the wheels just enough for the front tyres to swing the car where the player asks.
        const force = (this.inertiaY * this.wantedTwist() * (1 - TWIST_ASSIST) - this.rearMoment) / (arm * Math.max(0.4, Math.cos(this.steer)));
        pull = slipFor(force / (mu * this.front.load * DRIFT_TYRES * spec.drift.driftGrip * spec.drift.frontGrip * this.carve + 1));
      } else pull = -clamp(input.steer, -1, 1) * PEAK_SLIP * 0.9;
      target = lerp(target, heading - pull * mods.steering + mods.pull * 0.05, amount);
    }
    const rate = lerp(lerp(4.6, 2.3, clamp01(v / 60)), 11, smoothstep(0.1, 0.4, amount)) * spec.steeringSensitivity;
    this.steer = approach(this.steer, clamp(target, -DRIFT_LOCK, DRIFT_LOCK), rate * dt);
  }

  /** Stability control: steadies the car in grip, and lends the front tyres a limited hand in a slide. */
  private stabilise(dt: number, input: Controls, mu: number, planar: number): void {
    const { body, slipAngle: slip, driftAmount: amount } = this, w = body.angvel(), wide = Math.abs(slip), assist = this.driftAssist;
    let dw = 0;
    if (assist && amount > 0.1 && planar > 5 && this.speed > -1) dw += clamp(this.wantedTwist() * TWIST_ASSIST, -TWIST_LIMIT, TWIST_LIMIT) * amount * dt;
    if (!input.handbrake && this.speed > 8) {
      // Outside a slide, damp the yaw toward what the front wheels ask for. Without this a fast car
      // on a wet road swings from side to side like a pendulum.
      const ask = clamp((-this.speed * Math.tan(this.steer - slip * 0.82 * amount * (assist ? 1 : 0))) / this.dims.wheelbase, -1, 1);
      const limit = (mu * GRAVITY) / Math.max(planar, 8);
      dw += (clamp(ask, -limit, limit) - this.yawRate) * (assist ? 5 : 2) * (1 - amount) ** 2 * dt;
      // The front tyres bite before the rears have taken a set; bleed off that first twitch at speed.
      const over = Math.abs(this.yawRate) - limit;
      if (assist && over > 0) dw -= Math.sign(this.yawRate) * over * 18 * smoothstep(18, 38, planar) * (1 - amount) ** 2 * dt;
      dw += slip * -3.2 * (assist ? 1 : 0.4) * (1 - amount) ** 2 * dt;
    }
    // A spin runs out of energy instead of going round for ever.
    if (wide > 1.05 && planar > 5) dw -= this.yawRate * 0.9 * dt;
    if (dw) body.setAngvel({ x: w.x + this.up.x * dw, y: w.y + this.up.y * dw, z: w.z + this.up.z * dw }, true);
  }

  private antiRoll(l: number, r: number): void {
    const a = this.wheels[l], b = this.wheels[r];
    if (!a.grounded || !b.grounded) return;
    const f = (a.travel - b.travel) * this.spring * ROLL_BAR;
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
