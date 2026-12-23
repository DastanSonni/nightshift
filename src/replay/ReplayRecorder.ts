import { Vector3 } from 'three';
import { clamp } from '../core/math';
import type { Contact } from '../race/CollisionSystem';
import type { Hit } from '../race/DamageSystem';
import type { Vehicle } from '../vehicle/Vehicle';
import { FIXED_DT } from '../vehicle/PhysicsWorld';

export const REPLAY_RATE = 30;
/** Frames per block of memory: ten seconds. */
const BLOCK = REPLAY_RATE * 10;
/** Longest replay kept, in blocks. Beyond ten minutes the oldest part is dropped. */
const MAX_BLOCKS = 60;
const MAX_CONTACTS = 4000;
const STEPS = Math.round(1 / REPLAY_RATE / FIXED_DT);
export const AUX = 14;
export const RPM_UNIT = 45;
export const TRAVEL_UNIT = 0.0025;
export const FLAG = { boost: 16, hand: 32, offroad: 64, cut: 128 } as const;

export interface Block { pos: Float32Array; rot: Int16Array; aux: Uint8Array }
export interface RecordedDent { frame: number; car: number; hit: Hit; front: number; rear: number }
export interface RecordedContact { frame: number; car: number; point: Vector3; strength: number }

/** Stores what every car did, 30 times a second and packed to 34 bytes a car, in blocks that are never resized. */
export class ReplayRecorder {
  readonly blocks: Block[] = [];
  readonly dents: RecordedDent[] = [];
  readonly contacts: RecordedContact[] = [];
  /** Number of the oldest frame still held, and one past the newest. */
  first = 0;
  end = 0;
  private stopped = false;
  private steps = 0;
  private readonly ghost: number[];

  constructor(private readonly vehicles: readonly Vehicle[], private readonly maxBlocks = MAX_BLOCKS) {
    this.ghost = vehicles.map(() => 0);
  }

  get cars(): number { return this.vehicles.length; }
  get duration(): number { return Math.max(0, this.end - this.first - 1) / REPLAY_RATE; }
  get bytes(): number { return this.blocks.reduce((n, b) => n + b.pos.byteLength + b.rot.byteLength + b.aux.byteLength, 0); }

  /** Call after every fixed simulation step. */
  step(): void {
    if (this.stopped || this.steps++ % STEPS) return;
    const at = (this.end - this.first) % BLOCK, n = this.cars;
    if (at === 0) {
      if (this.blocks.length === this.maxBlocks) this.dropOldest();
      this.blocks.push({ pos: new Float32Array(BLOCK * n * 3), rot: new Int16Array(BLOCK * n * 4), aux: new Uint8Array(BLOCK * n * AUX) });
    }
    const block = this.blocks[this.blocks.length - 1];
    this.vehicles.forEach((v, i) => this.write(block, at * n + i, v, i));
    this.end++;
  }

  private dropOldest(): void {
    this.blocks.shift();
    this.first += BLOCK;
    while (this.contacts.length && this.contacts[0].frame < this.first) this.contacts.shift();
  }

  private write({ pos, rot, aux }: Block, slot: number, v: Vehicle, car: number): void {
    const { physics: p, controls: c } = v, a = slot * AUX, byte = (x: number) => Math.round(clamp(x, 0, 255));
    p.position.toArray(pos, slot * 3);
    rot.set([p.rotation.x, p.rotation.y, p.rotation.z, p.rotation.w].map((q) => Math.round(q * 32767)), slot * 4);
    aux[a] = byte(128 + p.steer * 160);
    aux[a + 1] = byte(p.rpm / RPM_UNIT);
    aux[a + 2] = p.gear + 1;
    aux[a + 3] = byte(c.throttle * 255);
    aux[a + 4] = p.frozen ? 255 : byte(c.brake * 255);
    let flags = 0;
    p.wheels.forEach((w, i) => {
      aux[a + 5 + i] = byte(w.slide * 255);
      aux[a + 9 + i] = byte(128 + w.travel / TRAVEL_UNIT);
      if (w.grounded) flags |= 1 << i;
    });
    if (v.nitro.active) flags |= FLAG.boost;
    if (c.handbrake) flags |= FLAG.hand;
    if (p.mods.offroad) flags |= FLAG.offroad;
    // Ghost time only ever jumps up when the car is put back on the road.
    if (v.ghost > this.ghost[car]) flags |= FLAG.cut;
    this.ghost[car] = v.ghost;
    aux[a + 13] = flags;
  }

  /** Damage keeps being noted after the end, so the cars can be put back exactly as they were. */
  dent(car: number, hits: readonly Hit[], front: number, rear: number): void {
    for (const hit of hits) this.dents.push({ frame: this.stopped ? Infinity : this.end, car, hit: { point: hit.point.clone(), strength: hit.strength }, front, rear });
  }

  /** Keeps the hardest contact of each car per frame: enough for sparks and sound. */
  touch(contacts: readonly Contact[]): void {
    if (this.stopped) return;
    for (const c of contacts) {
      const car = this.vehicles.indexOf(c.vehicle);
      let same: RecordedContact | undefined;
      for (let i = this.contacts.length - 1; i >= 0 && this.contacts[i].frame === this.end; i--) if (this.contacts[i].car === car) same = this.contacts[i];
      if (same) {
        if (c.strength > same.strength) { same.strength = c.strength; same.point.copy(c.point); }
      } else {
        if (this.contacts.length >= MAX_CONTACTS) this.contacts.shift();
        this.contacts.push({ frame: this.end, car, point: c.point.clone(), strength: c.strength });
      }
    }
  }

  stop(): void { this.stopped = true; }

  /** Block and slot of one car in one frame. */
  locate(frame: number, car: number): { block: Block; slot: number } {
    const f = clamp(frame, this.first, this.end - 1) - this.first;
    return { block: this.blocks[Math.floor(f / BLOCK)], slot: (f % BLOCK) * this.cars + car };
  }
}
