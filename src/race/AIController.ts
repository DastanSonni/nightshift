import { clamp, clamp01, damp, loopDelta, wrap } from '../core/math';
import type { Difficulty, Personality } from '../core/types';
import type { TrackPath } from '../track/TrackPath';
import type { Vehicle } from '../vehicle/Vehicle';

interface Traits {
  /** Fraction of the available cornering grip used. */
  corner: number;
  /** Fraction of the available braking used when planning. */
  braking: number;
  /** Lateral gap wanted when passing, m. */
  passGap: number;
  /** How strongly the car moves over to block. */
  block: number;
  /** Mistakes per minute. */
  errors: number;
  /** Chance of sliding a suitable corner. */
  slide: number;
  /** Seconds a slide is held once started. */
  hold: number;
  /** How much a car on its tail adds to the mistakes, 0 is unshakeable. */
  nerves: number;
  /** Extra corner speed dared while attacking the car ahead. */
  dive: number;
  /** Willingness to sit in a slipstream before pulling out. */
  tow: number;
  /** Nitro level above which it is spent on a straight. */
  save: number;
}

export const TRAITS: Record<Personality, Traits> = {
  aggressive: { corner: 0.98, braking: 0.95, passGap: 2.35, block: 0.45, errors: 2.6, slide: 0.1, hold: 0.28, nerves: 0.8, dive: 0.035, tow: 0.5, save: 0.25 },
  balanced: { corner: 0.95, braking: 0.85, passGap: 2.8, block: 0.1, errors: 1.4, slide: 0, hold: 0, nerves: 1.2, dive: 0.01, tow: 1, save: 0.45 },
  defensive: { corner: 0.92, braking: 0.76, passGap: 3.1, block: 0.95, errors: 0.9, slide: 0, hold: 0, nerves: 0.4, dive: 0, tow: 0.7, save: 0.6 },
  drifter: { corner: 0.96, braking: 0.86, passGap: 2.8, block: 0.1, errors: 1.8, slide: 0.95, hold: 0.95, nerves: 1, dive: 0.015, tow: 0.4, save: 0.3 },
};

/** `corner` scales the grip used, `straight` the top speed reached and `gas` how hard the throttle is pressed. */
const SKILL: Record<Difficulty, { corner: number; straight: number; gas: number }> = {
  rookie: { corner: 0.76, straight: 0.88, gas: 0.8 },
  pro: { corner: 0.95, straight: 1, gas: 1 },
  legend: { corner: 1.1, straight: 1, gas: 1 },
};

/** Distance kept between the centres of two cars side by side, m. */
const SIDE_ROOM = 2.6;

/** Drives through the same Controls the player uses; it gets no physics of its own. */
export class AIController {
  private readonly speedPlan: Float32Array;
  private readonly traits: Traits;
  private readonly skill: number;
  private readonly straight: number;
  private readonly gas: number;
  private offset = 0;
  private mistake = 0;
  private wobble = 0;
  private slideTimer = 0;
  private cornerSeen = -1;
  private slideSide = 0;
  /** 0..1, builds while someone sits on the rear bumper. */
  pressure = 0;
  /** The car this one is trying to get past, if it is close enough to matter. */
  private attacking = false;
  /** Lateral room left by the cars alongside, m. */
  private left = -Infinity;
  private right = Infinity;
  /** Someone is close enough that a slide would collect them. */
  private crowded = false;
  /** Drag racing: the lateral position to hold from start to finish, instead of the racing line. */
  lane: number | null = null;
  private readonly aim = { x: 0, y: 0, z: 0 };

  constructor(
    private readonly car: Vehicle, private readonly path: TrackPath, personality: Personality,
    difficulty: Difficulty, surfaceGrip: number, private readonly random: () => number,
  ) {
    this.traits = TRAITS[personality];
    const { corner, straight, gas } = SKILL[difficulty];
    this.skill = corner * (0.985 + random() * 0.03);
    this.straight = straight;
    this.gas = gas;
    this.speedPlan = this.planSpeeds(surfaceGrip);
    this.wobble = random() * 10;
  }

  /** Fastest speed at every point such that the next corner can still be made. */
  private planSpeeds(surfaceGrip: number): Float32Array {
    const { path, traits, skill } = this, { spec } = this.car, n = path.count;
    const mu = spec.grip * surfaceGrip * 11.5;
    const plan = new Float32Array(n), top = (spec.maxSpeed / 3.6) * this.straight;
    for (let i = 0; i < n; i++) {
      const k = Math.max(Math.abs(path.lineCurvature[i]), 1e-4);
      // A road that leans into the corner lets gravity do part of the turning.
      const lean = 9.81 * Math.max(0, -path.bank[i] * Math.sign(path.curvature[i]));
      plan[i] = Math.min(top, Math.sqrt((mu * 0.82 * traits.corner * skill + lean * 0.9) / k));
    }
    const brake = Math.min(spec.brakePower, mu) * 0.72 * traits.braking * Math.min(skill, 1);
    for (let i = n * 2 - 1; i >= 0; i--) {
      const a = i % n, b = (i + 1) % n;
      plan[a] = Math.min(plan[a], Math.sqrt(plan[b] ** 2 + 2 * brake * path.step));
    }
    return plan;
  }

  /**
   * @param pace  catch-up factor from the race, around 1
   */
  update(dt: number, others: Vehicle[], pace: number): void {
    const { car, path, traits } = this, { physics, controls, road } = car;
    const v = Math.max(physics.planarSpeed, 0), half = path.halfWidth - car.def.dims.width / 2 - 0.35;
    this.wobble += dt;

    if (this.mistake > 0) this.mistake -= dt;
    else if (this.random() < (traits.errors / 60) * (1 + 2.5 * this.pressure * traits.nerves) * dt && v > 15) this.mistake = 0.5 + this.random() * 0.7;

    const { shift, follow, chased } = this.lane === null ? this.readTraffic(v, half, others) : { shift: 0, follow: Infinity, chased: false };
    this.pressure = damp(this.pressure, chased ? 1 : 0, chased ? 0.5 : 0.8, dt);
    this.offset = damp(this.offset, shift, shift === 0 ? 0.9 : 2.4, dt);

    // Steering: chase a point ahead on the chosen line.
    const look = clamp(4.5 + v * 0.36, 6, 32);
    const at = path.indexAt(road.s + look);
    const drift = this.lane !== null ? 0 : Math.sin(this.wobble * 0.7) * 0.25 + (this.mistake > 0 ? Math.sin(this.wobble * 5) * 1.1 : 0);
    path.pointAt(road.s + look, this.lane ?? this.inRoom(path.raceLine[at] + this.offset + drift, half), this.aim);
    const dx = this.aim.x - physics.position.x, dz = this.aim.z - physics.position.z;
    const f = dx * physics.forward.x + dz * physics.forward.z, r = dx * physics.right.x + dz * physics.right.z;
    // While sliding, aim with the direction of travel, not the nose.
    const angle = Math.atan2(r, Math.max(f, 0.01)) - physics.slipAngle * 0.8;
    const bend = (2 * Math.sin(clamp(angle, -1.4, 1.4))) / Math.max(Math.hypot(dx, dz), 3);
    const mu = car.spec.grip * 11.5 * physics.mods.surfaceGrip;
    const wanted = Math.atan(bend * car.def.dims.wheelbase) + clamp((bend * v * v) / mu, -1, 1) * 0.055;
    const lock = Math.min(0.58, (car.def.dims.wheelbase * mu) / Math.max(v * v, 1) + 0.12);
    controls.steer = clamp((wanted / lock) * 1.12, -1, 1);

    // Speed
    let target = this.speedPlan[path.indexAt(road.s + 1 + v * 0.14)] * pace;
    if (this.mistake > 0) target *= 1.07;
    if (Math.abs(this.offset) > 2) target *= 0.97;
    if (this.attacking) target *= 1 + traits.dive;
    target = Math.min(target, Math.max(follow, 5));
    if (Math.abs(road.lat) > path.halfWidth) target = Math.min(target, 20);
    const error = target - v;
    controls.throttle = error > 0 ? Math.min(this.gas, 0.35 + error * 0.4) : 0;
    controls.brake = error < -0.8 ? clamp01(-error * 0.28) : 0;

    // Specialists flick the car into medium corners and hold the angle on the throttle.
    const ahead = path.indexAt(road.s + v * 0.55), k = path.curvature[ahead];
    controls.handbrake = false;
    this.cornerSeen -= dt;
    if (Math.abs(k) > 0.016 && v > 13 && v < 36 && this.cornerSeen < 0) {
      this.cornerSeen = 1.8;
      const room = Math.abs(road.lat) < half - 0.6;
      if (room && !this.crowded && this.random() < traits.slide && physics.mods.surfaceGrip > 0.7) {
        this.slideTimer = traits.hold;
        this.slideSide = Math.sign(k);
      }
    }
    if (this.slideTimer > 0) {
      this.slideTimer -= dt;
      const kick = this.slideTimer > traits.hold - 0.26;
      // Out of road on the outside, or the corner is over: straighten up.
      const outward = -(road.lat + (physics.velocity.x * -path.tz[road.index] + physics.velocity.z * path.tx[road.index]) * 0.35) * this.slideSide;
      const running = this.crowded || !kick && (outward > half - 2 || path.curvature[path.indexAt(road.s + v * 0.4)] * this.slideSide < 0.006);
      if (running) this.slideTimer = 0;
      else {
        controls.handbrake = kick;
        controls.steer = kick ? this.slideSide : clamp(controls.steer + this.slideSide * 0.3, -1, 1);
        controls.throttle = 1;
        controls.brake = 0;
      }
    }
    if (physics.driftAmount > 0.3 && this.slideTimer <= 0) controls.throttle = Math.max(controls.throttle, 0.4);

    // Nitro on anything straight enough.
    const straight = Math.abs(path.lineCurvature[wrap(at + 14, path.count)]) < 0.004 && Math.abs(controls.steer) < 0.35;
    const useful = error > (this.attacking || this.pressure > 0.5 ? 2 : 6), save = this.attacking || this.pressure > 0.5 ? traits.save * 0.6 : traits.save;
    controls.nitro = straight && useful && (car.nitro.active ? car.nitro.level > 0.05 : car.nitro.level > save);
  }

  /** Clamp a lateral position to the road and to the gap between the cars alongside. */
  private inRoom(lat: number, half: number): number {
    const { left, right } = this;
    return clamp(left > right ? (left + right) / 2 : clamp(lat, left, right), -half, half);
  }

  /**
   * Look at the cars around and decide where to be on the road.
   * `shift` is the offset from the racing line, `follow` a speed limit from the car right ahead.
   */
  private readTraffic(v: number, half: number, others: Vehicle[]): { shift: number; follow: number; chased: boolean } {
    const { car, path, traits } = this, { road } = car, L = path.length;
    const lineLat = path.raceLine[path.indexAt(road.s + v * 0.4)];
    const onStraight = Math.abs(path.curvature[path.indexAt(road.s + v * 0.8)]) < 0.004;
    let shift = 0, follow = Infinity, chased = false, nearest = Infinity;
    this.attacking = this.crowded = false;
    this.left = -Infinity;
    this.right = Infinity;
    for (const other of others) {
      if (other === car || other.road.index < 0) continue;
      const gap = loopDelta(other.road.s, road.s, L), latGap = other.road.lat - road.lat, closing = v - other.physics.planarSpeed;
      if (gap > 4 && gap < 22 && closing > -3 && Math.abs(latGap) > 1.6) this.attacking = true;
      if (gap < -3.5 && gap > -14 && closing < 3) chased = true;
      const reach = 9 + Math.max(closing, 0) * 1.6;
      if (Math.abs(gap) < 9) this.crowded = true;
      if (Math.abs(gap) < 5.5 && Math.abs(latGap) < 5) {
        // Side by side: the space beyond this car is taken, whatever the plan was.
        if (latGap > 0) this.right = Math.min(this.right, other.road.lat - SIDE_ROOM);
        else this.left = Math.max(this.left, other.road.lat + SIDE_ROOM);
      } else if (gap > 0 && gap < reach && gap < nearest && Math.abs(other.road.lat - (lineLat + this.offset)) < traits.passGap) {
        nearest = gap;
        const roomRight = half - other.road.lat, roomLeft = half + other.road.lat;
        const side = Math.abs(latGap) > 1.1 ? -Math.sign(latGap) : roomRight > roomLeft ? 1 : -1;
        shift = clamp(other.road.lat + side * traits.passGap, -half, half) - lineLat;
      } else if (onStraight && gap >= reach && gap < 26 && gap < nearest && closing > -4 && closing < 5) {
        // Tuck in behind for the tow; the branch above pulls out once it has closed up.
        nearest = gap;
        shift = (other.road.lat - lineLat) * traits.tow;
      } else if (gap < -7 && gap > -22 && Math.abs(closing) < 4 && nearest === Infinity && shift === 0) {
        shift = (other.road.lat - lineLat) * traits.block * 0.7;
      }
      // Never close in faster than the gap allows, or the car ahead braking means a shunt.
      if (gap > 0 && gap < 28 && Math.abs(latGap) < 2) follow = Math.min(follow, other.physics.planarSpeed + (gap - 6.5) * (gap < 6.5 ? 1.6 : 0.75));
    }
    return { shift, follow, chased };
  }
}
