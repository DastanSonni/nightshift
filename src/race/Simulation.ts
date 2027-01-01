import { CARS } from '../data/cars';
import { TRACKS } from '../data/tracks';
import { clamp, clamp01, loopDelta, rng, smoothstep } from '../core/math';
import type { CarId, Controls, Difficulty, GameSettings, Personality, RaceConfig, VehicleSpec, WeatherId } from '../core/types';
import { Terrain } from '../track/Terrain';
import { TrackPath } from '../track/TrackPath';
import { FIXED_DT, PhysicsWorld, type SolidBox } from '../vehicle/PhysicsWorld';
import { Vehicle } from '../vehicle/Vehicle';
import { isOpen } from '../core/types';
import { AIController } from './AIController';
import { CollisionSystem } from './CollisionSystem';
import { RaceManager, type Racer } from './RaceManager';

export const WEATHER_GRIP: Record<WeatherId, number> = { clear: 1, fog: 0.95, rain: 0.8 };

/** How far behind a rival may fall or run ahead of its true pace to keep the race close. */
const CATCH_UP: Record<Difficulty, { ahead: number; behind: number }> = {
  rookie: { ahead: 0.1, behind: 0.02 }, pro: { ahead: 0.07, behind: 0.04 }, legend: { ahead: 0.03, behind: 0.04 },
};
/** Nitro gained per second in a full slipstream. */
const DRAFT_NITRO = 3;

export interface RivalSetup { car: CarId; spec: VehicleSpec; name: string; personality: Personality }

/** Everything that decides a race, without a single pixel. The game renders it; the tests just run it. */
export class Simulation {
  readonly world = new PhysicsWorld();
  readonly path: TrackPath;
  readonly terrain: Terrain | null;
  readonly collisions: CollisionSystem;
  readonly race: RaceManager;
  readonly vehicles: Vehicle[] = [];
  readonly player: Vehicle;
  /** 0..1 position between the last two fixed steps, for smooth rendering. */
  alpha = 0;
  /** Called after every fixed step; the replay recorder listens here. */
  onStep: (() => void) | null = null;
  private readonly brains = new Map<Vehicle, AIController>();
  private accumulator = 0;
  private readonly random: () => number;

  constructor(
    readonly config: RaceConfig, playerCar: CarId, playerSpec: VehicleSpec, rivals: RivalSetup[],
    settings: Pick<GameSettings, 'damage' | 'driftAssist'>, shared?: { path: TrackPath; terrain: Terrain | null; solids: SolidBox[] },
    seed = 7,
  ) {
    const def = TRACKS[config.track];
    this.random = rng(seed);
    this.path = shared?.path ?? new TrackPath(def);
    this.terrain = shared ? shared.terrain : def.flat ? null : new Terrain(this.path);
    this.world.addTrack(this.path, this.terrain);
    if (shared) this.world.addSolids(shared.solids);
    this.collisions = new CollisionSystem(this.world, this.path, isOpen(config.mode) && def.flat);
    this.race = new RaceManager(config, this.path, (def.medals[2] / 4) * 1.06);

    this.player = new Vehicle(this.world, CARS[playerCar], playerSpec, true);
    this.player.damage.mode = settings.damage;
    this.player.physics.driftAssist = settings.driftAssist;
    this.player.physics.techniques = true;
    this.vehicles.push(this.player);
    this.race.add(this.player, 'You', null);
    for (const r of rivals) {
      const v = new Vehicle(this.world, CARS[r.car], r.spec, false);
      v.damage.mode = settings.damage;
      this.vehicles.push(v);
      this.race.add(v, r.name, r.personality);
      this.brains.set(v, new AIController(v, this.path, r.personality, config.difficulty, WEATHER_GRIP[config.weather], this.random));
    }
    this.race.grid(this.race.sprint ? 0 : config.mode === 'touge' ? 1 : Math.min(3, rivals.length));
    if (this.race.sprint) for (const [v, brain] of this.brains) brain.lane = v.road.lat;
    for (const v of this.vehicles) v.physics.mods.surfaceGrip = WEATHER_GRIP[config.weather];
  }

  /** The driver of a rival, or undefined for a car the player controls. */
  brainOf(v: Vehicle): AIController | undefined { return this.brains.get(v); }

  /** Hand the player's car to a driver: used after the finish line and by automated tests. */
  enableAutopilot(): void {
    if (!this.brains.has(this.player)) {
      const brain = new AIController(this.player, this.path, 'balanced', 'pro', WEATHER_GRIP[this.config.weather], this.random);
      if (this.race.sprint) brain.lane = this.player.road.lat;
      this.brains.set(this.player, brain);
    }
  }

  /** Advance by a frame's worth of time in fixed steps. */
  update(dt: number, input: Controls): void {
    this.accumulator = Math.min(this.accumulator + dt, FIXED_DT * 10);
    while (this.accumulator >= FIXED_DT) {
      this.accumulator -= FIXED_DT;
      this.step(input);
    }
    this.alpha = this.accumulator / FIXED_DT;
  }

  step(input: Controls): void {
    const dt = FIXED_DT, { race, path } = this;
    race.update(dt);
    if (!this.brains.has(this.player)) Object.assign(this.player.controls, input);
    for (const racer of race.racers) {
      const v = racer.vehicle, { physics } = v;
      path.project(physics.position.x, physics.position.z, v.road.index, v.road);
      const brain = this.brains.get(v);
      if (brain) {
        if (race.phase === 'countdown') Object.assign(v.controls, { throttle: 0.5 + 0.4 * Math.sin(race.time * 9), brake: 0, steer: 0 });
        else brain.update(dt, this.vehicles, this.pace(racer));
      }
      physics.mods.offroad = !path.def.flat && Math.abs(v.road.lat) > (path.def.circuit ? path.halfWidth + 1.8 : path.wall + 0.7);
      v.damage.apply(physics.mods);
      physics.mods.draft = this.draftFor(v);
      const nitro = v.nitro.update(dt, v.controls.nitro && race.phase !== 'countdown');
      if (race.phase === 'racing') v.nitro.add(DRAFT_NITRO * physics.mods.draft * dt);
      const wantNitro = v.controls.nitro;
      v.controls.nitro = nitro;
      physics.step(dt, v.controls);
      v.controls.nitro = wantNitro;
      this.collisions.solveWalls(v);
      this.watch(racer, dt);
    }
    this.world.world.step(this.world.events);
    for (const v of this.vehicles) v.physics.sync();
    this.collisions.drainEvents(this.vehicles);
    for (const v of this.vehicles) {
      v.scrape = Math.max(0, v.scrape - dt);
      if (v.ghost > 0 && (v.ghost -= dt) <= 0) this.collisions.setGhost(v, false);
      if (race.phase !== 'racing') continue;
      v.drift.update(dt, v.physics, this.collisions.wallGap(v));
      if (v.drift.gained) v.nitro.add(v.drift.gained * 0.018);
      if (!v.isPlayer) v.drift.events.length = 0;
    }
    this.onStep?.();
  }

  /** Rivals ahead ease off a little and rivals behind push, so the pack stays together. */
  private pace(r: Racer): number {
    if (r.vehicle === this.player) return 1;
    const lead = r.progress - this.race.player.progress, { ahead, behind } = CATCH_UP[this.config.difficulty];
    return 1 - clamp(lead / 260, -1, 1) * (lead > 0 ? ahead : behind);
  }

  /** Slipstream: strongest a car length or two behind, gone when out of line or slow. */
  private draftFor(v: Vehicle): number {
    const speed = v.physics.planarSpeed;
    if (speed < 18 || v.road.index < 0) return 0;
    let best = 0;
    for (const other of this.vehicles) {
      if (other === v || other.road.index < 0 || other.physics.planarSpeed < 15) continue;
      const gap = loopDelta(other.road.s, v.road.s, this.path.length);
      if (gap < 4 || gap > 30) continue;
      const inLine = 1 - smoothstep(0.9, 2.1, Math.abs(other.road.lat - v.road.lat));
      best = Math.max(best, inLine * (1 - smoothstep(12, 30, gap)));
    }
    return clamp01(best) * smoothstep(18, 32, speed);
  }

  /** Put cars back on the road when they are lost, flipped, or stuck. */
  private watch(r: Racer, dt: number): void {
    const v = r.vehicle, { physics } = v;
    if (this.race.phase === 'countdown') return;
    const flipped = physics.up.y < 0.35 && physics.velocity.lengthSq() < 9;
    const parked = physics.planarSpeed < 1.6 && !v.isPlayer;
    r.stuck = flipped || parked ? r.stuck + dt : 0;
    const roaming = isOpen(this.config.mode);
    const lost = physics.position.y < v.road.y - 14 || physics.position.y < -30;
    if (lost || r.stuck > 2 || (!roaming && r.offCourse > 1.8)) this.reset(r);
  }

  /** Return a car to the last place it was legitimately on the road. */
  reset(r: Racer): void {
    const v = r.vehicle, p = { x: 0, y: 0, z: 0 };
    if (this.race.phase === 'countdown') return;
    const s = isOpen(this.config.mode) ? v.road.s : r.progress - 3;
    const lat = clamp(v.road.lat, -this.path.halfWidth * 0.3, this.path.halfWidth * 0.3);
    this.path.pointAt(s, lat, p);
    v.physics.teleport(p.x, p.y + 0.15, p.z, this.path.headingAt(s), 4);
    this.path.project(p.x, p.z, -1, v.road);
    v.drift.lose();
    v.ghost = 2;
    this.collisions.setGhost(v, true);
    r.offCourse = 0;
    r.stuck = 0;
    if (v.isPlayer) this.race.events.push({ type: 'reset' });
  }

  dispose(): void { this.world.dispose(); }
}
