import { clamp, loopDelta } from '../core/math';
import { isOpen, type Personality, type RaceConfig } from '../core/types';
import type { TrackPath } from '../track/TrackPath';
import type { Vehicle } from '../vehicle/Vehicle';

export const CHECKPOINTS = 12;
export const TOUGE_GAP = 90;
export const DRIFT_TIME = 120;

export interface Racer {
  vehicle: Vehicle;
  name: string;
  personality: Personality | null;
  /** Metres covered since the start line; only ever grows through continuous driving. */
  progress: number;
  checkpoint: number;
  lap: number;
  lapStart: number;
  bestLap: number;
  finishTime: number;
  offCourse: number;
  stuck: number;
  position: number;
}

export type RaceEnd = 'finish' | 'dropped' | 'timeout' | 'wrecked';
export type RaceEvent =
  | { type: 'count'; value: number }
  | { type: 'go' }
  | { type: 'checkpoint'; bonus: number }
  | { type: 'lap'; lap: number; time: number; best: boolean }
  | { type: 'reset' }
  | { type: 'end'; reason: RaceEnd };

/** Rules: countdown, checkpoints, laps, order, and how each mode is won or lost. */
export class RaceManager {
  phase: 'countdown' | 'racing' | 'ended' = 'countdown';
  time = 0;
  /** Countdown clock for drift and time attack, seconds left. */
  clock = Infinity;
  end: RaceEnd | null = null;
  readonly events: RaceEvent[] = [];
  readonly racers: Racer[] = [];
  wrongWay = false;
  /** Touge only: won by pulling clear, so the pass was not driven to the end. */
  byGap = false;
  private count = 3.6;
  private lastCount = 4;
  private wrongTime = 0;

  constructor(readonly config: RaceConfig, private readonly path: TrackPath, private readonly checkpointBonus: number) {
    if (config.mode === 'drift') this.clock = DRIFT_TIME;
    if (config.mode === 'timeattack') this.clock = checkpointBonus * 1.7;
  }

  get player(): Racer { return this.racers[0]; }
  /** Metres from the line to the finish when the race is a sprint, not laps. */
  get sprint(): number { return isOpen(this.config.mode) ? 0 : this.path.def.sprint ?? 0; }
  get totalDistance(): number { return this.sprint || this.path.length * this.config.laps; }

  add(vehicle: Vehicle, name: string, personality: Personality | null): Racer {
    const racer: Racer = {
      vehicle, name, personality, progress: 0, checkpoint: 1, lap: 1, lapStart: 0,
      bestLap: Infinity, finishTime: 0, offCourse: 0, stuck: 0, position: this.racers.length + 1,
    };
    this.racers.push(racer);
    return racer;
  }

  /** Line everyone up behind the start. The player takes the given slot. */
  grid(playerSlot: number): void {
    let slot = 0;
    const place = (r: Racer, i: number) => {
      // Side by side on a drag strip, two by two behind each other anywhere else.
      const s = this.sprint ? -2.6 : -(9 + i * 7.5), lat = this.sprint ? (i % 2 ? 1 : -1) * this.path.halfWidth * 0.5 : this.racers.length === 1 ? 0 : (i % 2 ? 1 : -1) * Math.min(2.7, this.path.halfWidth * 0.42);
      const p = { x: 0, y: 0, z: 0 };
      this.path.pointAt(s, lat, p);
      r.vehicle.physics.teleport(p.x, p.y + 0.03, p.z, this.path.headingAt(s));
      this.path.project(p.x, p.z, -1, r.vehicle.road);
      r.progress = s;
      r.vehicle.physics.frozen = true;
    };
    for (let i = 1; i < this.racers.length; i++) {
      if (slot === playerSlot) slot++;
      place(this.racers[i], slot++);
    }
    place(this.player, Math.min(playerSlot, this.racers.length - 1));
    this.rank();
  }

  update(dt: number): void {
    if (this.phase === 'countdown') {
      this.count -= dt;
      const n = Math.ceil(this.count);
      if (n < this.lastCount && n > 0 && n <= 3) { this.lastCount = n; this.events.push({ type: 'count', value: n }); }
      if (this.count <= 0) {
        this.phase = 'racing';
        for (const r of this.racers) r.vehicle.physics.frozen = false;
        this.events.push({ type: 'go' });
      }
      return;
    }
    this.time += dt;
    for (const r of this.racers) this.track(r, dt);
    this.rank();
    if (this.phase === 'racing') this.judge(dt);
  }

  private track(r: Racer, dt: number): void {
    const { road, physics } = r.vehicle, L = this.path.length;
    const ds = loopDelta(road.s, r.progress, L);
    const inBounds = Math.abs(road.lat) < this.path.wall + 9 && Math.abs(physics.position.y - road.y) < 5;
    // A jump along the lap means a cut or a fall: progress waits until the car is put back.
    if (Math.abs(ds) < 45 && inBounds) {
      r.progress += ds;
      r.offCourse = 0;
    } else {
      r.offCourse += dt;
    }

    if (this.sprint) {
      if (r.lap === 1 && r.progress >= this.sprint) this.completeLap(r);
      return;
    }
    const cp = L / CHECKPOINTS;
    if (r.progress >= r.checkpoint * cp) {
      const mainLine = r.checkpoint % CHECKPOINTS === 0;
      r.checkpoint++;
      const isPlayer = r === this.player;
      const bonus = this.config.mode === 'timeattack' && isPlayer && (r.checkpoint - 1) % 3 === 0 ? this.checkpointBonus : 0;
      if (this.phase === 'racing') this.clock += bonus;
      if (isPlayer && this.phase === 'racing') this.events.push({ type: 'checkpoint', bonus });
      r.vehicle.nitro.add(6);
      if (mainLine) this.completeLap(r);
    }
  }

  private completeLap(r: Racer): void {
    const lapTime = this.time - r.lapStart, best = lapTime < r.bestLap;
    r.lapStart = this.time;
    if (best) r.bestLap = lapTime;
    if (r.finishTime === 0 && r.lap >= this.config.laps && !isOpen(this.config.mode) && this.config.mode !== 'drift') r.finishTime = this.time;
    if (r === this.player && this.phase === 'racing') this.events.push({ type: 'lap', lap: r.lap, time: lapTime, best });
    r.lap++;
  }

  private rank(): void {
    const order = [...this.racers].sort((a, b) => {
      if (a.finishTime && b.finishTime) return a.finishTime - b.finishTime;
      if (a.finishTime || b.finishTime) return a.finishTime ? -1 : 1;
      return b.progress - a.progress;
    });
    order.forEach((r, i) => (r.position = i + 1));
  }

  private judge(dt: number): void {
    const { player, config } = this, car = player.vehicle;
    const i = car.road.index, v = car.physics.velocity;
    const along = v.x * this.path.tx[i] + v.z * this.path.tz[i];
    this.wrongTime = along < -4 ? this.wrongTime + dt : 0;
    this.wrongWay = this.wrongTime > 0.8 && !isOpen(config.mode);

    if (config.mode === 'drift' || config.mode === 'timeattack') this.clock -= dt;
    if (car.damage.wrecked && !isOpen(config.mode)) this.finish('wrecked');
    else if (player.finishTime) this.finish('finish');
    else if (this.clock <= 0) {
      this.clock = 0;
      if (config.mode === 'drift') car.drift.bank();
      this.finish(config.mode === 'drift' ? 'finish' : 'timeout');
    } else if (config.mode === 'touge' && this.racers[1]) {
      const gap = player.progress - this.racers[1].progress;
      if (gap > TOUGE_GAP) { this.byGap = true; player.finishTime = this.time; this.rank(); this.finish('finish'); }
      else if (gap < -TOUGE_GAP) this.finish('dropped');
    }
  }

  private finish(reason: RaceEnd): void {
    if (reason === 'finish') this.player.vehicle.drift.bank();
    this.phase = 'ended';
    this.end = reason;
    this.wrongWay = false;
    this.events.push({ type: 'end', reason });
  }

  /** Projected seconds until the player finishes, from their average pace so far. */
  timeToFinish(): number {
    const p = this.player, left = this.totalDistance - p.progress;
    const pace = clamp(this.time > 6 ? p.progress / this.time : 28, 12, 80);
    return Math.max(0, left / pace);
  }
}
