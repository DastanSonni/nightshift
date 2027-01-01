import { pressKeys, type Keys } from '../core/pedals';
import type { Controls } from '../core/types';
import type { VehiclePhysics } from '../vehicle/VehiclePhysics';

const DEG = 180 / Math.PI;

/** One moment of a run. Angles in degrees; everything is measured toward the side the car first turns to. */
interface Sample { t: number; /** Seconds since the current stage began. */ into: number; stage: number; angle: number; /** How far the direction of travel has turned. */ course: number; speed: number }

export interface Check { text: string; value: string; ok: boolean }

interface Stage { seconds: number; keys: Keys }
export interface Scenario {
  id: string;
  name: string;
  /** Speed at the start, m/s. */
  speed: number;
  /** Written for the left side. */
  stages: Stage[];
  /** 1 drives it as written, to the left; -1 mirrors it. */
  side: 1 | -1;
  judge(s: Sample[]): Check[];
}

const of = (s: Sample[], stage: number) => s.filter((x) => x.stage === stage);
const last = <T>(a: T[]) => a[a.length - 1];
const deg = (v: number) => `${Math.round(v)}°`;
/** Slowest turning of the path over any 0.3 s, in degrees per second. This is what "it just goes straight" looks like. */
function slowestTurn(s: Sample[]): number {
  let worst = Infinity;
  for (let a = 0, b = 0; b < s.length; b++) {
    while (s[b].t - s[a].t > 0.3) a++;
    if (s[b].t - s[a].t > 0.29) worst = Math.min(worst, (s[b].course - s[a].course) / (s[b].t - s[a].t));
  }
  return worst;
}
const check = (text: string, value: number, ok: boolean, show: (v: number) => string = deg): Check => ({ text, value: show(value), ok });
const rate = (v: number) => `${Math.round(v)}°/s`;

const L = -1, gas = 1, hand = true;
const handbrakeTurn = (min: number) => (s: Sample[]): Check[] => {
  const turned = last(s).course, settled = s.filter((x) => x.t > 0.5), widest = Math.max(...s.map((x) => x.angle));
  return [
    check('Path turns into the corner', turned, turned > min),
    check('Path never stops turning', slowestTurn(settled), slowestTurn(settled) > 8, rate),
    check('Rear steps out', widest, widest > 18),
    check('Does not spin', widest, widest < 70),
  ];
};
const holdIt = (s: Sample[]): Check[] => {
  const held = of(s, 1).filter((x) => x.into > 0.5), a = held.map((x) => x.angle), turned = last(held).course - held[0].course;
  return [
    check('Smallest angle while held', Math.min(...a), Math.min(...a) > 16),
    check('Largest angle while held', Math.max(...a), Math.max(...a) < 62),
    check('Path turned', turned, turned > 80),
    check('Speed kept', last(held).speed, last(held).speed > 11, (v) => `${Math.round(v * 3.6)} km/h`),
  ];
};
const swing = (s: Sample[]): Check[] => {
  const back = of(s, 2), cross = back.find((x) => x.angle <= 0), end = last(back);
  const late = back.filter((x) => x.into > 1), turned = late[0].course - last(late).course;
  return [
    check('Time to swing through straight', cross?.into ?? Infinity, (cross?.into ?? 9) < 0.9, (v) => `${v.toFixed(2)} s`),
    check('Angle on the other side', -end.angle, end.angle < -16),
    check('Does not spin', -Math.min(...back.map((x) => x.angle)), Math.min(...back.map((x) => x.angle)) > -65),
    check('Path follows the new side', turned, turned > 10),
  ];
};
const exit = (s: Sample[]): Check[] => {
  const out = of(s, 2), done = out.find((_, i) => out.slice(i).every((y) => Math.abs(y.angle) < 6)), whip = -Math.min(...out.map((x) => x.angle));
  return [
    check('Was sliding', last(of(s, 1)).angle, last(of(s, 1)).angle > 16),
    check('Time to grip again', done?.into ?? Infinity, (done?.into ?? 9) < 1.4, (v) => `${v.toFixed(2)} s`),
    check('Swing past straight', Math.max(0, whip), whip < 8),
  ];
};
const release = (s: Sample[]): Check[] => {
  const before = last(of(s, 0)).angle, free = of(s, 1), jump = Math.max(...free.filter((x) => x.into < 0.35).map((x) => Math.abs(x.angle - before)));
  const tap = of(s, 2), again = of(s, 3), held = last(free).angle, left = Math.min(...[...tap, ...again].map((x) => x.angle)) / held;
  return [
    check('No jump when it is let go', jump, jump < 14),
    check('Path keeps turning', slowestTurn(free), slowestTurn(free) > 8, rate),
    check('A tap of opposite lock trims the angle', left, left > 0.35 && left < 0.85, (v) => `to ${Math.round(v * 100)}%`),
    check('Steering in opens it again', last(again).angle, last(again).angle > 14),
  ];
};

/** A slide started by weight alone, without the handbrake. */
const thrownIn = (s: Sample[]): Check[] => {
  const widest = Math.max(...s.map((x) => x.angle)), out = s.find((x) => x.angle > 18), end = last(s), late = s.filter((x) => x.t > end.t - 1);
  return [
    check('Time until the rear steps out', out?.t ?? Infinity, out !== undefined && out.t < 2.2, (v) => `${v.toFixed(2)} s`),
    check('Angle held on the throttle', end.angle, end.angle > 18),
    check('Does not spin', widest, widest < 65),
    check('Path turns with it', end.course - late[0].course, end.course - late[0].course > 20),
  ];
};
const sideways: Stage = { seconds: 1.5, keys: { gas, steer: L } };
const stamp: Stage[] = [{ seconds: 0.4, keys: { gas, steer: L } }, { seconds: 1, keys: { brake: 1, steer: L } }, { seconds: 0.8, keys: { gas, steer: L } }];
/** The foot brake in a corner slows the car and keeps it on its line. */
const composed = (s: Sample[]): Check[] => {
  const widest = Math.max(...s.map((x) => Math.abs(x.angle))), braking = of(s, 1);
  return [
    check('Stays out of a slide', widest, widest < 14),
    check('Path keeps turning on the brake', slowestTurn(braking), slowestTurn(braking) > 8, rate),
  ];
};
const feint: Stage[] = [{ seconds: 0.35, keys: { gas, steer: -L } }, { seconds: 0.15, keys: { steer: -L } }, { seconds: 0.25, keys: { steer: L } }, sideways];
const lift: Stage[] = [{ seconds: 0.55, keys: { gas, steer: L } }, { seconds: 0.25, keys: { steer: L } }, sideways];

const turn: Stage[] = [{ seconds: 1.8, keys: { gas, steer: L, hand } }];
const coast: Stage[] = [{ seconds: 1.8, keys: { steer: L, hand } }];
const entry: Stage = { seconds: 0.5, keys: { gas, steer: L, hand } };
const hold: Stage[] = [entry, { seconds: 4, keys: { gas, steer: L } }];
const link: Stage[] = [entry, { seconds: 1, keys: { gas, steer: L } }, { seconds: 1.8, keys: { gas, steer: -L } }];
const leave: Stage[] = [entry, { seconds: 1, keys: { gas, steer: L } }, { seconds: 2, keys: {} }];
const letGo: Stage[] = [{ seconds: 1.1, keys: { gas, steer: L, hand } }, { seconds: 1.2, keys: { gas, steer: L } }, { seconds: 0.2, keys: { gas, steer: -L } }, { seconds: 1.3, keys: { gas, steer: L } }];

export const SCENARIOS: Scenario[] = [
  { id: 'turn-right', name: 'Right turn, handbrake', speed: 23, side: -1, stages: turn, judge: handbrakeTurn(38) },
  { id: 'turn-left', name: 'Left turn, handbrake', speed: 23, side: 1, stages: turn, judge: handbrakeTurn(38) },
  { id: 'hold-right', name: 'Hold a right slide', speed: 23, side: -1, stages: hold, judge: holdIt },
  { id: 'hold-left', name: 'Hold a left slide', speed: 23, side: 1, stages: hold, judge: holdIt },
  { id: 'swing-right-left', name: 'Swing, right to left', speed: 24, side: -1, stages: link, judge: swing },
  { id: 'swing-left-right', name: 'Swing, left to right', speed: 24, side: 1, stages: link, judge: swing },
  { id: 'exit', name: 'Leave the slide', speed: 23, side: 1, stages: leave, judge: exit },
  { id: 'release', name: 'Control after the handbrake', speed: 23, side: 1, stages: letGo, judge: release },
  { id: 'coast-right', name: 'Right, handbrake, no gas', speed: 26, side: -1, stages: coast, judge: handbrakeTurn(32) },
  { id: 'coast-left', name: 'Left, handbrake, no gas', speed: 26, side: 1, stages: coast, judge: handbrakeTurn(32) },
  { id: 'brake', name: 'Brake in a corner', speed: 27, side: 1, stages: stamp, judge: composed },
  { id: 'feint', name: 'Feint', speed: 25, side: -1, stages: feint, judge: thrownIn },
  { id: 'lift', name: 'Lift-off', speed: 27, side: 1, stages: lift, judge: thrownIn },
];

/** Drives one scenario on a car that somebody else steps: call `steer` before every step and `record` after it. */
export class ScenarioRun {
  readonly controls: Controls = { throttle: 1, brake: 0, steer: 0, handbrake: false, nitro: false };
  done = false;
  checks: Check[] = [];
  private stage = 0;
  private into = 0;
  private t = 0;
  private course = 0;
  private heading: number;
  private readonly samples: Sample[] = [];

  constructor(readonly scenario: Scenario, private readonly car: VehiclePhysics) {
    this.controls.throttle = scenario.stages[0].keys.gas ?? 0;
    this.heading = this.travel();
  }

  get passed(): boolean { return this.done && this.checks.every((c) => c.ok); }
  private travel(): number { return Math.atan2(-this.car.velocity.x, -this.car.velocity.z); }

  steer(dt: number): void {
    const { keys } = this.scenario.stages[this.stage];
    pressKeys(this.controls, { ...keys, steer: (keys.steer ?? 0) * this.scenario.side }, this.car.planarSpeed, dt);
  }

  record(dt: number): void {
    if (this.done) return;
    const { car, scenario } = this, now = this.travel(), d = now - this.heading;
    this.course += Math.atan2(Math.sin(d), Math.cos(d)) * DEG;
    this.heading = now;
    this.t += dt;
    this.into += dt;
    const nose = car.speed < 0 ? Math.sign(car.slipAngle) * Math.PI - car.slipAngle : car.slipAngle;
    this.samples.push({ t: this.t, into: this.into, stage: this.stage, angle: nose * DEG * scenario.side, course: this.course * scenario.side, speed: car.planarSpeed });
    if (this.into < scenario.stages[this.stage].seconds) return;
    this.into = 0;
    if (++this.stage < scenario.stages.length) return;
    this.stage = scenario.stages.length - 1;
    this.done = true;
    this.checks = scenario.judge(this.samples);
  }
}
