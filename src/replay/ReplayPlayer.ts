import { Quaternion, Vector3 } from 'three';
import { clamp, lerp } from '../core/math';
import type { Contact } from '../race/CollisionSystem';
import type { TrackPath } from '../track/TrackPath';
import type { Vehicle } from '../vehicle/Vehicle';
import type { VehicleModel } from '../vehicle/VehicleModel';
import { AUX, FLAG, REPLAY_RATE, RPM_UNIT, TRAVEL_UNIT, type ReplayRecorder } from './ReplayRecorder';

export const SPEEDS = [1, 0.5, 0.25] as const;

/**
 * Plays a recording back through the race's own vehicles, so models, smoke, marks and sound all work
 * as they do live. The physics world is not stepped meanwhile.
 */
export class ReplayPlayer {
  time = 0;
  playing = true;
  speed: number = SPEEDS[0];
  /** True until the next `advance` after a jump: cameras and effects must not carry over. */
  jumped = true;
  private readonly nextDent: number[];
  private readonly gears: number[];
  private readonly a = new Vector3();
  private readonly b = new Vector3();
  private readonly va = new Vector3();
  private readonly vb = new Vector3();
  private readonly q = new Quaternion();

  constructor(readonly tape: ReplayRecorder, private readonly vehicles: readonly Vehicle[], private readonly path: TrackPath) {
    this.nextDent = vehicles.map(() => 0);
    this.gears = vehicles.map(() => 1);
  }

  get duration(): number { return this.tape.duration; }
  get finished(): boolean { return this.time >= this.duration; }

  toggle(): void {
    if (!this.playing && this.finished) this.seek(0);
    this.playing = !this.playing;
  }

  seek(time: number): void {
    this.time = clamp(time, 0, this.duration);
    this.jumped = true;
  }

  /** Move on by a frame of real time and pose the cars. Returns the replay time that passed. */
  advance(dt: number, contacts: Contact[]): number {
    const from = this.time, jumped = this.jumped;
    if (this.playing && !jumped) this.time = Math.min(this.duration, from + dt * this.speed);
    if (this.finished) this.playing = false;
    const passed = this.time - from;
    this.vehicles.forEach((v, i) => this.pose(v, i, passed, jumped));
    if (passed > 0) this.replayContacts(from, contacts, passed);
    this.jumped = false;
    return passed;
  }

  private position(frame: number, car: number, out: Vector3): Vector3 {
    const { block, slot } = this.tape.locate(frame, car);
    return out.fromArray(block.pos, slot * 3);
  }
  private rotation(frame: number, car: number, out: Quaternion): Quaternion {
    const { block: { rot }, slot } = this.tape.locate(frame, car), i = slot * 4;
    return out.set(rot[i], rot[i + 1], rot[i + 2], rot[i + 3]).normalize();
  }
  private flags(frame: number, car: number): number {
    const { block, slot } = this.tape.locate(frame, car);
    return block.aux[slot * AUX + 13];
  }

  /** Velocity at a frame from its neighbours, never measured across a reset. */
  private velocity(frame: number, car: number, out: Vector3): Vector3 {
    const { first, end } = this.tape;
    const from = frame > first && !(this.flags(frame, car) & FLAG.cut) ? frame - 1 : frame;
    const to = frame < end - 1 && !(this.flags(frame + 1, car) & FLAG.cut) ? frame + 1 : frame;
    if (from === to) return out.set(0, 0, 0);
    this.position(to, car, out);
    const { block, slot } = this.tape.locate(from, car), i = slot * 3;
    out.x -= block.pos[i]; out.y -= block.pos[i + 1]; out.z -= block.pos[i + 2];
    return out.multiplyScalar(REPLAY_RATE / (to - from));
  }

  private pose(v: Vehicle, car: number, passed: number, jumped: boolean): void {
    const { tape } = this, { physics: p, controls: c } = v;
    const at = tape.first + this.time * REPLAY_RATE, f0 = Math.min(Math.floor(at + 1e-6), tape.end - 1), f1 = Math.min(f0 + 1, tape.end - 1);
    const cut = (this.flags(f1, car) & FLAG.cut) !== 0, t = cut || f0 === f1 ? 0 : clamp(at - f0, 0, 1);

    // Cubic between samples: slow motion would show the corners of straight segments.
    this.position(f0, car, this.a); this.position(f1, car, this.b);
    this.velocity(f0, car, this.va); this.velocity(f1, car, this.vb);
    const t2 = t * t, t3 = t2 * t, h = 1 / REPLAY_RATE;
    p.position.copy(this.a).multiplyScalar(2 * t3 - 3 * t2 + 1).addScaledVector(this.va, (t3 - 2 * t2 + t) * h)
      .addScaledVector(this.b, 3 * t2 - 2 * t3).addScaledVector(this.vb, (t3 - t2) * h);
    p.velocity.lerpVectors(this.va, this.vb, t);
    this.rotation(f0, car, p.rotation).slerp(this.rotation(f1, car, this.q), t);
    p.prevPosition.copy(p.position);
    p.prevRotation.copy(p.rotation);
    p.forward.set(0, 0, -1).applyQuaternion(p.rotation);
    p.right.set(1, 0, 0).applyQuaternion(p.rotation);
    p.up.set(0, 1, 0).applyQuaternion(p.rotation);
    p.speed = p.velocity.dot(p.forward);
    p.slipAngle = p.planarSpeed > 2.5 ? Math.atan2(p.velocity.dot(p.right), Math.abs(p.speed)) : 0;
    p.frozen = false;

    const s0 = tape.locate(f0, car), s1 = tape.locate(f1, car), A = s0.block.aux, B = s1.block.aux, a = s0.slot * AUX, b = s1.slot * AUX;
    const mix = (k: number) => lerp(A[a + k], B[b + k], t), flags = A[a + 13];
    p.steer = (mix(0) - 128) / 160;
    // Slowed-down film drops in pitch as well.
    p.rpm = mix(1) * RPM_UNIT * Math.sqrt(this.speed);
    p.gear = A[a + 2] - 1;
    p.justShifted = jumped || passed <= 0 ? 0 : Math.sign(p.gear - this.gears[car]);
    this.gears[car] = p.gear;
    p.shiftTimer = 0;
    c.throttle = mix(3) / 255;
    c.brake = mix(4) / 255;
    c.handbrake = (flags & FLAG.hand) !== 0;
    v.nitro.active = (flags & FLAG.boost) !== 0;
    p.mods.offroad = (flags & FLAG.offroad) !== 0;
    p.wheels.forEach((w, i) => {
      w.slide = mix(5 + i) / 255;
      w.travel = (mix(9 + i) - 128) * TRAVEL_UNIT;
      w.grounded = (flags & (1 << i)) !== 0;
      if (w.front || !c.handbrake) w.spin += (p.speed / p.dims.wheelRadius) * passed;
      w.normal.copy(p.up);
      w.contact.set(w.local.x, w.travel, w.local.z).applyQuaternion(p.rotation).add(p.position);
    });
    this.path.project(p.position.x, p.position.z, jumped || cut ? -1 : v.road.index, v.road);
    v.impact = 0;
    v.scrape = Math.max(0, v.scrape - passed);
  }

  private replayContacts(from: number, out: Contact[], passed: number): void {
    const { first, contacts } = this.tape, a = first + from * REPLAY_RATE, b = a + passed * REPLAY_RATE;
    for (const c of contacts) {
      if (c.frame <= a) continue;
      if (c.frame > b) break;
      const vehicle = this.vehicles[c.car];
      vehicle.impact = Math.max(vehicle.impact, c.strength);
      vehicle.scrape = 0.08;
      out.push({ point: c.point, strength: c.strength, vehicle });
    }
  }

  /** Bend each car exactly as far as it was at this moment; going back starts from straight metal. */
  dress(models: readonly VehicleModel[], all = false): void {
    const now = all ? Infinity : this.tape.first + this.time * REPLAY_RATE, { dents } = this.tape;
    models.forEach((model, car) => {
      let n = this.nextDent[car];
      if (n > 0 && dents[n - 1].frame > now) { model.repair(); n = 0; }
      for (; n < dents.length && dents[n].frame <= now; n++) {
        const d = dents[n];
        if (d.car !== car) continue;
        model.dent([d.hit]);
        model.setLooseness(d.front, d.rear);
      }
      this.nextDent[car] = n;
    });
  }

  /** Hand the cars back to the physics, which has stood still in the meantime. */
  release(): void {
    for (const v of this.vehicles) {
      v.physics.sync();
      v.physics.sync();
      v.impact = v.scrape = 0;
      v.nitro.active = false;
      this.path.project(v.physics.position.x, v.physics.position.z, -1, v.road);
    }
  }
}
