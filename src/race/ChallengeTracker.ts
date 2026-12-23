import { loopDelta } from '../core/math';
import { better, type Challenge } from '../data/challenges';
import type { TrackPath } from '../track/TrackPath';
import type { Vehicle } from '../vehicle/Vehicle';
import { FIXED_DT } from '../vehicle/PhysicsWorld';
import type { Simulation } from './Simulation';

export type ChallengeEvent = { text: string; tone: 'good' | 'bad' };

interface Corner { from: number; to: number; /** Tightest curvature of the racing line, 1/m. */ bend: number }

const CORNER = 0.014;
/** Share of the speed the tyres allow that a perfect corner needs. */
const PACE = 0.9;
const HIT = 0.6;
/** Contacts closer together than this are one and the same, s. */
const SAME_HIT = 1;
const NEAR_GAP = 1;
const NEAR_CLOSING = 2;
/** The pass has to stay clean for this long, s. */
const NEAR_CONFIRM = 0.5;

/** Stretches of road that count as corners, in sample numbers. They never span the start line. */
export function findCorners(path: TrackPath): Corner[] {
  const out: Corner[] = [], gap = Math.ceil(12 / path.step);
  let last: Corner | null = null, sign = 0;
  for (let i = 0; i < path.count; i++) {
    const k = path.curvature[i];
    if (Math.abs(k) < CORNER) continue;
    if (last && Math.sign(k) === sign && i - last.to <= gap) last.to = i;
    else { out.push((last = { from: i, to: i, bend: 0 })); sign = Math.sign(k); }
    last.bend = Math.max(last.bend, Math.abs(path.lineCurvature[i]));
  }
  return out.filter((c) => (c.to - c.from) * path.step > 12);
}

/** Watches the player for one challenge and keeps its count. */
export class ChallengeTracker {
  value: number;
  readonly events: ChallengeEvent[] = [];
  readonly corners: Corner[];
  private readonly cornerAt: Int16Array;
  private time = 0;
  private lastHit = -Infinity;
  private done = false;
  private taking: { id: number; min: number; steps: number; fault: string } | null = null;
  private placeAtBell = 0;
  private readonly gaps = new Map<Vehicle, number>();
  private readonly passes: { car: Vehicle; at: number }[] = [];

  constructor(private readonly sim: Simulation, readonly challenge: Challenge) {
    const { path, player, race } = sim, { metric } = challenge;
    this.value = metric === 'lap' ? Infinity : metric === 'position' ? race.player.position : 0;
    this.corners = metric === 'corners' ? findCorners(path) : [];
    this.cornerAt = new Int16Array(path.count).fill(-1);
    this.corners.forEach((c, id) => this.cornerAt.fill(id, c.from, c.to + 1));
    if (challenge.id === 'bottle') { player.nitro.amount = player.nitro.capacity; player.nitro.sealed = true; }
  }

  /** Call after every fixed simulation step. */
  step(): void {
    const { race, player } = this.sim, knock = player.knock;
    player.knock = 0;
    if (race.phase === 'countdown' || this.done) return;
    // One look after the flag: the finishing order and the last chain are settled by then.
    this.done = race.phase === 'ended';
    this.time += FIXED_DT;
    const hit = knock > HIT && this.time - this.lastHit > SAME_HIT;
    if (knock > HIT) this.lastHit = this.time;
    const me = race.player;
    switch (this.challenge.metric) {
      case 'contacts': if (hit) this.count(1, 'Contact', 'bad'); break;
      case 'chain': this.reach(player.drift.best); break;
      case 'lap': this.reach(me.bestLap); break;
      case 'position': this.value = me.position; break;
      case 'draft': if (player.physics.mods.draft > 0.35) this.reach(this.value + FIXED_DT); break;
      case 'wall': if (player.drift.active && player.drift.nearWall) this.reach(this.value + FIXED_DT); break;
      case 'places':
        if (!this.placeAtBell && me.lap >= this.sim.config.laps) { this.placeAtBell = me.position; this.events.push({ text: 'Last lap: go', tone: 'good' }); }
        this.value = this.placeAtBell ? Math.max(0, this.placeAtBell - me.position) : 0;
        break;
      case 'corners': this.corner(knock > HIT); break;
      case 'near': this.near(knock > HIT); break;
    }
  }

  private count(n: number, text: string, tone: 'good' | 'bad'): void {
    this.reach(this.value + n);
    this.events.push({ text: `${text} ${this.value}`, tone });
  }

  /** Take a new value and say so when it reaches a medal. */
  private reach(value: number): void {
    const { metric, goals } = this.challenge, had = this.value;
    this.value = value;
    if (metric === 'contacts' || value === had) return;
    const i = goals.findIndex((g) => value === g || better(metric, value, g));
    if (i >= 0 && !(had === goals[i] || better(metric, had, goals[i]))) this.events.push({ text: `${['Gold', 'Silver', 'Bronze'][i]} reached`, tone: 'good' });
  }

  private corner(touched: boolean): void {
    const { player, path } = this.sim, { road, physics } = player, id = this.cornerAt[Math.max(0, road.index)];
    if (this.taking && this.taking.id !== id) {
      const t = this.taking, c = this.corners[t.id];
      this.taking = null;
      // Leaving by the entrance, or joining halfway after a reset, is not taking the corner.
      if (road.index > c.to && road.index < c.to + 40) this.judge(t, c);
    }
    if (id >= 0 && !this.taking && road.index - this.corners[id].from < 6) this.taking = { id, min: Infinity, steps: 0, fault: '' };
    const t = this.taking;
    if (!t) return;
    t.min = Math.min(t.min, physics.planarSpeed);
    t.steps++;
    if (touched) t.fault ||= 'Contact';
    if (Math.abs(road.lat) > path.halfWidth) t.fault ||= 'Too wide';
    if (player.ghost > 0) t.fault ||= 'Reset';
  }

  private judge(t: { min: number; fault: string }, c: Corner): void {
    const { player } = this.sim, mu = player.spec.grip * player.physics.mods.surfaceGrip * 11.5;
    const limit = Math.min(Math.sqrt((mu * 0.82) / Math.max(c.bend, 1e-4)), player.spec.maxSpeed / 3.6);
    if (!t.fault && t.min < limit * PACE) t.fault = `Too slow, ${Math.ceil((limit * PACE - t.min) * 3.6)} km/h short`;
    if (t.fault) this.events.push({ text: t.fault, tone: 'bad' });
    else this.count(1, 'Perfect corner', 'good');
  }

  private near(touched: boolean): void {
    const { player, path, vehicles } = this.sim;
    if (touched) this.passes.length = 0;
    for (const other of vehicles) {
      if (other === player || other.road.index < 0 || player.road.index < 0) continue;
      const gap = loopDelta(other.road.s, player.road.s, path.length), was = this.gaps.get(other);
      this.gaps.set(other, gap);
      if (was === undefined || was <= 0 || gap > 0 || was - gap > 5) continue;
      const room = Math.abs(other.road.lat - player.road.lat) - (other.def.dims.width + player.def.dims.width) / 2;
      const closing = player.physics.planarSpeed - other.physics.planarSpeed, solid = player.ghost <= 0 && other.ghost <= 0;
      if (solid && room > 0 && room < NEAR_GAP && closing > NEAR_CLOSING && this.time - this.lastHit > NEAR_CONFIRM && !this.passes.some((p) => p.car === other)) this.passes.push({ car: other, at: this.time });
    }
    while (this.passes.length && this.time - this.passes[0].at > NEAR_CONFIRM) { this.passes.shift(); this.count(1, 'Near miss', 'good'); }
  }
}
