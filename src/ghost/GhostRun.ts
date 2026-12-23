import { Quaternion, Vector3 } from 'three';
import type { ModeId } from '../core/types';
import type { Simulation } from '../race/Simulation';
import { FIXED_DT } from '../vehicle/PhysicsWorld';
import { GHOST_RATE, GhostLap, MAX_SAMPLES } from './GhostLap';
import type { GhostStore, LapKind } from './GhostStore';

const STEPS = Math.round(1 / GHOST_RATE / FIXED_DT);
/** Modes in which a lap time means something. */
export const GHOST_MODES: ModeId[] = ['circuit', 'touge', 'timeattack'];

/** Records the player's laps and runs the best earlier one alongside. */
export class GhostRun {
  /** The setting. Laps are recorded even when the ghost is hidden. */
  shown = true;
  /** The lap being raced against, or null when there is none yet. */
  rival: GhostLap | null = null;
  /** Quickest lap of this race that became a ghost, s. */
  saved: number | null = null;
  readonly position = new Vector3();
  readonly rotation = new Quaternion();
  private lap = 0;
  private started = 0;
  private steps = 0;
  private rows: number[] = [];

  constructor(private readonly sim: Simulation, private readonly store: GhostStore) {
    this.rival = this.stored('standing');
  }

  private stored(kind: LapKind): GhostLap | null { return this.store.get(this.sim.config.track, this.sim.config.weather, kind); }

  get elapsed(): number { return this.sim.race.time - this.started; }
  get running(): boolean { return this.sim.race.phase !== 'ended'; }

  /** Call after every fixed simulation step. */
  step(): void {
    const { race } = this.sim, me = race.player;
    if (race.phase === 'countdown' || this.lap < 0) return;
    if (me.lap !== this.lap) {
      if (this.lap > 0) this.finish(me.lapStart - this.started);
      // A finished race leaves nothing more to record.
      if (race.phase === 'ended') { this.lap = -1; return; }
      this.lap = me.lap;
      this.started = me.lapStart;
      this.steps = 0;
      this.rows = [];
      if (me.lap > 1) this.rival = this.stored('flying');
    } else if (race.phase === 'ended') { this.lap = -1; return; }
    if (this.steps++ % STEPS === 0 && this.rows.length / 8 <= MAX_SAMPLES) this.sample();
  }

  private sample(): void {
    const { position: p, rotation: q } = this.sim.player.physics;
    this.rows.push(p.x, p.y, p.z, this.distance, q.x, q.y, q.z, q.w);
  }

  /** Metres along the lap being recorded; negative on the grid. */
  private get distance(): number { return this.sim.race.player.progress - (this.lap - 1) * this.sim.path.length; }

  private finish(time: number): void {
    const { config, player } = this.sim;
    if (this.rows.length / 8 > MAX_SAMPLES) return;
    // The line itself, unless a regular sample would have landed on it.
    this.sample();
    const lap = new GhostLap(player.def.id, time, Float32Array.from(this.rows));
    if (this.store.offer(config.track, config.weather, this.lap === 1 ? 'standing' : 'flying', lap)) this.saved = Math.min(this.saved ?? Infinity, time);
  }

  /** Seconds behind the ghost at this point of the lap; negative when ahead. Null when there is nothing to compare. */
  get delta(): number | null {
    if (!this.shown || !this.rival || !this.running || this.lap < 1) return null;
    return this.elapsed - this.rival.timeAt(this.distance);
  }

  /** Update `position` and `rotation` for this frame. False when no ghost is on the road. */
  pose(alpha: number): boolean {
    if (!this.shown || !this.rival || !this.running) return false;
    const t = this.lap < 1 ? 0 : Math.max(0, this.elapsed - (1 - alpha) * FIXED_DT);
    if (t > this.rival.time) return false;
    this.rival.pose(t, this.position, this.rotation);
    return true;
  }
}
