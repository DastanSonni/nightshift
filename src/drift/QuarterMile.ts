import type { Simulation } from '../race/Simulation';
import { FIXED_DT } from '../vehicle/PhysicsWorld';

export const QUARTER_MILE = 402.336;
const SIXTY_FEET = 18.288;
/** Where the run starts on the pad, and how long the lights hold the car: long enough for a burnout, s. */
const LINE = { x: 15, z: 330 }, LIGHTS = 6;

export interface Slip { sixty: number; hundred: number; time: number; /** m/s */ speed: number }

/** A standing quarter mile on the pad, with start lights. The player drives; this holds the car and keeps the clock. */
export class QuarterMile {
  state: 'off' | 'lights' | 'run' | 'done' = 'off';
  /** Seconds until green, then seconds since. */
  clock = 0;
  slip: Slip = { sixty: 0, hundred: 0, time: 0, speed: 0 };
  onPlace: (yaw: number) => void = () => undefined;
  /** Called once a second in the last three, then with 0 for green. */
  onLight: (left: number) => void = () => undefined;
  onDone: (slip: Slip) => void = () => undefined;

  constructor(private readonly sim: Simulation) {}

  start(): void {
    if (this.sim.race.phase !== 'racing') return;
    const { player } = this.sim;
    player.physics.teleport(LINE.x, 0.02, LINE.z, 0);
    player.physics.frozen = true;
    player.damage.repair();
    this.slip = { sixty: 0, hundred: 0, time: 0, speed: 0 };
    this.clock = LIGHTS;
    this.state = 'lights';
    this.onPlace(0);
  }

  stop(): void {
    if (this.state === 'lights') this.sim.player.physics.frozen = false;
    if (this.state !== 'done') this.state = 'off';
  }

  /** After every fixed step. */
  step(): void {
    const car = this.sim.player.physics, { slip } = this;
    if (this.state === 'lights') {
      const before = Math.ceil(this.clock);
      this.clock -= FIXED_DT;
      const left = Math.max(0, Math.ceil(this.clock - 1e-6));
      if (left < before && left <= 3) this.onLight(left);
      if (left === 0) { car.frozen = false; this.clock = 0; this.state = 'run'; }
    } else if (this.state === 'run') {
      this.clock += FIXED_DT;
      const gone = Math.hypot(car.position.x - LINE.x, car.position.z - LINE.z);
      if (!slip.sixty && gone >= SIXTY_FEET) slip.sixty = this.clock;
      if (!slip.hundred && car.planarSpeed * 3.6 >= 100) slip.hundred = this.clock;
      if (gone >= QUARTER_MILE) { slip.time = this.clock; slip.speed = car.planarSpeed; this.state = 'done'; this.onDone(slip); }
      else if (this.clock > 40) this.state = 'off';
    }
  }
}
