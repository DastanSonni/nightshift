import type { Controls } from '../core/types';
import type { Simulation } from '../race/Simulation';
import { FIXED_DT } from '../vehicle/PhysicsWorld';
import { SCENARIOS, ScenarioRun, type Check } from './scenarios';

export interface Verdict { passed: boolean; checks: Check[] }
/** Time to settle on the springs before a run, and to look at the result after it, s. */
const SETTLE = 0.35, PAUSE = 0.9;

/** Drift Test Mode: runs the scripted scenarios on the player's own car, in the same simulation they drive. */
export class DriftTest {
  readonly results = new Map<string, Verdict>();
  run: ScenarioRun | null = null;
  /** Called when the car is put back to the start, so the camera can follow. */
  onPlace: (yaw: number) => void = () => undefined;
  private queue: number[] = [];
  private wait = 0;
  private settling = false;

  constructor(private readonly sim: Simulation) {}

  get busy(): boolean { return this.run !== null || this.queue.length > 0; }
  /** The script's hands while a scenario runs, otherwise the player's. */
  controls(player: Controls): Controls { return this.run ? this.run.controls : player; }

  start(indices: number[]): void {
    if (this.sim.race.phase !== 'racing') return;
    this.stop();
    for (const i of indices) this.results.delete(SCENARIOS[i].id);
    this.queue = [...indices];
    this.next();
  }
  stop(): void { this.run = null; this.queue = []; this.wait = 0; this.settling = false; }

  private next(): void {
    const i = this.queue.shift();
    if (i === undefined) { this.run = null; return; }
    const scenario = SCENARIOS[i], car = this.sim.player.physics;
    car.teleport(0, 0.02, 120, 0, scenario.speed);
    this.sim.player.damage.repair();
    this.run = new ScenarioRun(scenario, car);
    this.settling = true;
    this.wait = SETTLE;
    this.onPlace(0);
  }

  /** After every fixed step. */
  step(): void {
    const { run } = this;
    if (!run) return;
    if (this.wait > 0) {
      this.wait -= FIXED_DT;
      if (this.wait > 0) return;
      if (this.settling) this.settling = false;
      else { this.next(); return; }
    }
    if (run.done) return;
    run.record(FIXED_DT);
    run.steer(FIXED_DT);
    if (!run.done) return;
    this.results.set(run.scenario.id, { passed: run.passed, checks: run.checks });
    this.wait = PAUSE;
  }
}
