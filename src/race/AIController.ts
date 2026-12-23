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
}

export const TRAITS: Record<Personality, Traits> = {
  aggressive: { corner: 0.98, braking: 0.95, passGap: 2.35, block: 0.45, errors: 3, slide: 0.1 },
  balanced: { corner: 0.95, braking: 0.85, passGap: 2.8, block: 0.1, errors: 1.6, slide: 0 },
  defensive: { corner: 0.92, braking: 0.76, passGap: 3.1, block: 0.95, errors: 1, slide: 0 },
  drifter: { corner: 0.95, braking: 0.84, passGap: 2.8, block: 0.1, errors: 2, slide: 0.85 },
};

/** `corner` scales the grip used, `straight` the top speed reached and `gas` how hard the throttle is pressed. */
const SKILL: Record<Difficulty, { corner: number; straight: number; gas: number }> = {
  rookie: { corner: 0.76, straight: 0.88, gas: 0.8 },
  pro: { corner: 0.95, straight: 1, gas: 1 },
  legend: { corner: 1.1, straight: 1, gas: 1 },
};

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
      plan[i] = Math.min(top, Math.sqrt((mu * 0.82 * traits.corner * skill) / k));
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
    const L = path.length, v = Math.max(physics.planarSpeed, 0), half = path.halfWidth - car.def.dims.width / 2 - 0.35;
    this.wobble += dt;

    if (this.mistake > 0) this.mistake -= dt;
    else if (this.random() < (traits.errors / 60) * dt && v > 15) this.mistake = 0.5 + this.random() * 0.7;

    // Traffic: pick a side to pass on, or move over to defend.
    let shift = 0, follow = Infinity;
    const lineLat = path.raceLine[path.indexAt(road.s + v * 0.4)];
    for (const other of others) {
      if (other === car || other.road.index < 0) continue;
      const gap = loopDelta(other.road.s, road.s, L);
      const latGap = other.road.lat - road.lat;
      const closing = v - other.physics.planarSpeed;
      if (gap > 0 && gap < 9 + Math.max(closing, 0) * 1.6 && Math.abs(other.road.lat - (lineLat + this.offset)) < traits.passGap) {
        const roomRight = half - other.road.lat, roomLeft = half + other.road.lat;
        const side = Math.abs(latGap) > 1.1 ? -Math.sign(latGap) : roomRight > roomLeft ? 1 : -1;
        const goal = clamp(other.road.lat + side * traits.passGap, -half, half);
        shift = goal - lineLat;
        if (gap < 7 && Math.abs(latGap) < 1.7) follow = Math.min(follow, other.physics.planarSpeed + (gap - 4.6) * 0.9);
      } else if (Math.abs(gap) < 5 && Math.abs(latGap) < 2.6) {
        shift = clamp(road.lat - Math.sign(latGap || 1) * 1.4, -half, half) - lineLat;
      } else if (gap < -5 && gap > -22 && closing < 4 && shift === 0) {
        shift = (other.road.lat - lineLat) * traits.block * 0.7;
      }
    }
    this.offset = damp(this.offset, shift, shift === 0 ? 0.9 : 2.4, dt);

    // Steering: chase a point ahead on the chosen line.
    const look = clamp(4.5 + v * 0.36, 6, 32);
    const at = path.indexAt(road.s + look);
    const drift = Math.sin(this.wobble * 0.7) * 0.25 + (this.mistake > 0 ? Math.sin(this.wobble * 5) * 1.1 : 0);
    path.pointAt(road.s + look, clamp(path.raceLine[at] + this.offset + drift, -half, half), this.aim);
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
    target = Math.min(target, Math.max(follow, 5));
    if (Math.abs(road.lat) > path.halfWidth) target = Math.min(target, 20);
    const error = target - v;
    controls.throttle = error > 0 ? Math.min(this.gas, 0.35 + error * 0.4) : 0;
    controls.brake = error < -0.8 ? clamp01(-error * 0.28) : 0;

    // Specialists flick the car into medium corners.
    const ahead = path.indexAt(road.s + v * 0.55), k = path.curvature[ahead];
    controls.handbrake = false;
    if (Math.abs(k) > 0.018 && v > 14 && v < 34 && this.cornerSeen < 0) {
      this.cornerSeen = 1.8;
      if (this.random() < traits.slide && physics.mods.surfaceGrip > 0.7) this.slideTimer = 0.28;
    }
    this.cornerSeen -= dt;
    if (this.slideTimer > 0) {
      this.slideTimer -= dt;
      controls.handbrake = true;
      controls.steer = clamp(Math.sign(k), -1, 1);
      controls.throttle = 1;
      controls.brake = 0;
    }
    if (physics.driftAmount > 0.3 && this.slideTimer <= 0) controls.throttle = Math.max(controls.throttle, 0.4);

    // Nitro on anything straight enough.
    const straight = Math.abs(path.lineCurvature[wrap(at + 14, path.count)]) < 0.004 && Math.abs(controls.steer) < 0.35;
    controls.nitro = straight && error > 6 && (car.nitro.active ? car.nitro.level > 0.05 : car.nitro.level > 0.45);
  }
}
