import { clamp01, damp } from '../core/math';
import type { DriftTest } from '../drift/DriftTest';
import { SCENARIOS } from '../drift/scenarios';
import type { Simulation } from '../race/Simulation';
import { LOOSE_SLIP, PEAK_SLIP, type AxleState } from '../vehicle/VehiclePhysics';
import type { QuarterMile } from '../drift/QuarterMile';
import { h } from './dom';

const DEG = 180 / Math.PI;
/** Digit that starts each scenario: 1 to 9, then 0. */
const keyFor = (i: number) => (i < 10 ? String((i + 1) % 10) : '•');
const side = (v: number, unit: string, digits = 0) => (Math.abs(v) < 0.5 * 10 ** -digits ? `0${unit}` : `${Math.abs(v).toFixed(digits)}${unit} ${v > 0 ? 'L' : 'R'}`);
const stateOf = (a: AxleState) => (a.load < 1 ? 'In the air' : Math.abs(a.slip) > LOOSE_SLIP ? 'Sliding' : Math.abs(a.slip) > PEAK_SLIP * 0.8 || a.use > 0.97 ? 'At the limit' : 'Gripping');

/** Live tyre data and the list of scripted manoeuvres, shown over the drift pad. */
export class DriftPanel {
  readonly el: HTMLElement;
  private readonly cells = new Map<string, HTMLElement>();
  private readonly bars = new Map<string, HTMLElement>();
  private readonly rows: HTMLElement[];
  private readonly detail: HTMLElement;
  private readonly smooth: Record<string, number> = {};
  private live = false;
  private race: () => void;
  private script: (list: number[]) => void;
  private shown = '';

  private readonly mileText: HTMLElement;

  /** @param best quickest quarter mile of this car so far, s */
  constructor(private readonly test: DriftTest, private readonly sim: Simulation, private readonly mile: QuarterMile, private readonly best: () => number | undefined) {
    const line = (label: string, key: string) => { const dd = h('dd', null); this.cells.set(key, dd); return [h('dt', null, label), dd]; };
    const grip = (label: string, key: string) => { const bar = h('i', null), text = h('span', null); this.bars.set(key, bar); this.cells.set(key, text); return h('div', { class: 'axle' }, h('span', null, label), text, h('div', { class: 'use' }, bar)); };
    const all = SCENARIOS.map((_, i) => i);
    const button = (label: string, run: () => void, cls = '') => h('button', { class: cls, tabindex: -1, onclick: (e: MouseEvent) => { (e.currentTarget as HTMLElement).blur(); run(); } }, label);
    this.rows = SCENARIOS.map((s, i) => h('li', null, button(`${keyFor(i)}  ${s.name}`, () => this.script([i])), h('b', null)));
    this.detail = h('ul', { class: 'checks' });
    this.mileText = h('p', { class: 'mile' });
    const race = () => { test.stop(); mile.start(); }, script = (list: number[]) => { mile.stop(); test.start(list); };
    this.race = race; this.script = script;
    this.el = h('div', { class: 'lab' },
      h('dl', null, line('Speed', 'speed'), line('Drift angle', 'angle'), line('Front slip angle', 'front'), line('Rear slip angle', 'rear'), line('Yaw rate', 'yaw'), line('Sideways speed', 'lateral')),
      grip('Front axle', 'frontGrip'), grip('Rear axle', 'rearGrip'),
      h('ol', null, this.rows), h('div', { class: 'lab-act' }, button('T  Run all', () => this.script(all), 'all'), button('Stop', () => { test.stop(); mile.stop(); })), this.detail,
      h('div', { class: 'lab-act' }, button('Q  Quarter mile', () => this.race(), 'all')), this.mileText);
    addEventListener('keydown', this.key);
  }

  private readonly key = (e: KeyboardEvent) => {
    if (!this.live || e.repeat) return;
    if (e.code === 'KeyT') this.script(SCENARIOS.map((_, i) => i));
    else if (e.code === 'KeyQ') this.race();
    else if (/^Digit\d$/.test(e.code)) this.script([(Number(e.code[5]) + 9) % 10]);
  };

  private put(key: string, text: string): void { const c = this.cells.get(key)!; if (c.textContent !== text) c.textContent = text; }
  private ease(key: string, v: number, dt: number): number { return (this.smooth[key] = damp(this.smooth[key] ?? v, v, 14, dt)); }

  update(dt: number, racing: boolean): void {
    this.live = racing;
    const p = this.sim.player.physics, { test } = this;
    this.put('speed', `${Math.round(this.ease('speed', p.planarSpeed * 3.6, dt))} km/h`);
    this.put('angle', side(this.ease('angle', p.slipAngle * DEG, dt), '°'));
    this.put('front', side(this.ease('front', p.front.slip * DEG, dt), '°', 1));
    this.put('rear', side(this.ease('rear', p.rear.slip * DEG, dt), '°', 1));
    this.put('yaw', side(this.ease('yaw', p.yawRate * DEG, dt), '°/s'));
    this.put('lateral', `${Math.abs(this.ease('lateral', p.lateralSpeed, dt)).toFixed(1)} m/s`);
    for (const [key, axle] of [['frontGrip', p.front], ['rearGrip', p.rear]] as const) {
      const state = stateOf(axle), bar = this.bars.get(key)!;
      this.put(key, state);
      bar.style.transform = `scaleX(${clamp01(this.ease(key, axle.use, dt)).toFixed(3)})`;
      bar.className = state === 'Gripping' ? 'ok' : state === 'At the limit' ? 'limit' : 'loose';
    }

    const m = this.mile, t = (s: number) => `${s.toFixed(2)} s`, best = this.best();
    const text = m.state === 'lights' ? 'Gas and brake together warm the tyres. Then hold the needle in the green.' : m.state === 'run' ? t(m.clock)
      : m.state === 'done' ? `${t(m.slip.time)} at ${Math.round(m.slip.speed * 3.6)} km/h. 60 ft ${t(m.slip.sixty)}, 0 to 100 ${t(m.slip.hundred)}.${best ? ` Best ${t(best)}` : ''}` : best ? `Best ${t(best)}` : '';
    if (this.mileText.textContent !== text) this.mileText.textContent = text;

    const active = test.run?.scenario.id ?? '', key = `${active}:${test.run?.done}:${[...test.results].map(([id, r]) => id + r.passed).join()}`;
    if (key === this.shown) return;
    this.shown = key;
    SCENARIOS.forEach((s, i) => {
      const r = test.results.get(s.id), row = this.rows[i];
      row.className = r ? (r.passed ? 'pass' : 'fail') : s.id === active ? 'run' : '';
      row.lastElementChild!.textContent = r ? (r.passed ? 'Pass' : 'Fail') : s.id === active ? 'Running' : '';
    });
    const last = [...test.results].at(-1)?.[1];
    if (last) this.detail.replaceChildren(...last.checks.map((c) => h('li', { class: c.ok ? 'pass' : 'fail' }, h('span', null, c.text), h('b', null, c.value))));
  }

  dispose(): void { removeEventListener('keydown', this.key); }
}
