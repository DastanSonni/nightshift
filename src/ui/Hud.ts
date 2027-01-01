import { clamp, clamp01, damp, formatTime, smoothstep } from '../core/math';
import { isOpen, type RaceConfig, type TrackId } from '../core/types';
import type { InputManager } from '../core/InputManager';
import { describe, medalOf } from '../data/challenges';
import type { GhostRun } from '../ghost/GhostRun';
import type { ChallengeTracker } from '../race/ChallengeTracker';
import { TOUGE_GAP } from '../race/RaceManager';
import type { Simulation } from '../race/Simulation';
import { h, svg } from './dom';
import { mapShape } from './trackMap';

const MEDAL_NAMES = ['', 'Gold', 'Silver', 'Bronze'];
const ARC = { r: 92, from: 135, sweep: 270 };
const polar = (r: number, deg: number) => { const a = (deg * Math.PI) / 180; return [110 + r * Math.cos(a), 110 + r * Math.sin(a)]; };
const arc = (r: number, a: number, b: number) => { const [x0, y0] = polar(r, a), [x1, y1] = polar(r, b); return `M${x0} ${y0}A${r} ${r} 0 ${b - a > 180 ? 1 : 0} 1 ${x1} ${y1}`; };

/** Race instruments. Elements are built once per race and only touched when a value changes. */
export class Hud {
  readonly el: HTMLElement;
  private readonly text = new Map<string, HTMLElement>();
  private readonly cache = new Map<string, string>();
  private readonly needle: SVGElement;
  private readonly rpmArc: SVGPathElement;
  private readonly nitroArc: SVGPathElement;
  private readonly launchArc: SVGPathElement;
  private readonly dots: SVGCircleElement[] = [];
  private readonly zones: Record<string, SVGElement> = {};
  private readonly center: HTMLElement;
  private readonly drift: HTMLElement;
  private readonly toast: HTMLElement;
  units: 'kmh' | 'mph' = 'kmh';
  private shownSpeed = 0;
  private rpm = 0;
  private toastTimer = 0;
  private readonly redline: number;

  constructor(private readonly config: RaceConfig, private readonly sim: Simulation, input: InputManager, onPause: () => void, private readonly ghost: GhostRun | null = null, private readonly challenge: ChallengeTracker | null = null) {
    const spec = sim.player.spec, topRpm = Math.ceil((spec.redline * 1.08) / 1000) * 1000;
    this.redline = topRpm;
    const ticks = Array.from({ length: topRpm / 1000 + 1 }, (_, i) => {
      const a = ARC.from + (i * 1000 / topRpm) * ARC.sweep, [x0, y0] = polar(98, a), [x1, y1] = polar(104, a), [tx, ty] = polar(80, a), hot = i * 1000 >= spec.redline * 0.93;
      return `<line x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}" class="tick${hot ? ' hot' : ''}"/><text x="${tx}" y="${ty + 4}" class="num${hot ? ' hot' : ''}">${i}</text>`;
    }).join('');
    const red0 = ARC.from + (spec.redline * 0.93 / topRpm) * ARC.sweep;
    const dial = svg(`<svg viewBox="0 0 220 220" class="dial" aria-hidden="true">
      <circle cx="110" cy="110" r="108" class="face"/><path d="${arc(ARC.r, ARC.from, ARC.from + ARC.sweep)}" class="track"/><path d="${arc(ARC.r, red0, ARC.from + ARC.sweep)}" class="red"/>
      <path d="${arc(ARC.r, ARC.from + ((spec.launchRpm - 0.09) * spec.redline / topRpm) * ARC.sweep, ARC.from + ((spec.launchRpm + 0.09) * spec.redline / topRpm) * ARC.sweep)}" class="launch"/>
      <path d="${arc(ARC.r, ARC.from, ARC.from + ARC.sweep)}" class="rpm" pathLength="100"/>${ticks}
      <g class="needle"><line x1="110" y1="110" x2="${110 + 90}" y2="110"/></g>
      <path d="${arc(104, 60, 120)}" class="nos-bg"/><path d="${arc(104, 60, 120)}" class="nos" pathLength="100"/></svg>`);
    this.needle = dial.querySelector('.needle')!;
    this.rpmArc = dial.querySelector('.rpm')!;
    this.nitroArc = dial.querySelector('.nos')!;
    this.launchArc = dial.querySelector('.launch')!;

    const t = (name: string, cls = '') => { const e = h('span', { class: cls, 'data-name': name }); this.text.set(name, e); return e; };
    const row = (label: string, name: string) => h('div', { class: 'pair' }, h('span', { class: 'label' }, label), t(name, 'value'));
    const { mode } = config, race = !isOpen(mode);
    const left = h('div', { class: 'hud-left' });
    if (mode === 'circuit' || mode === 'touge') left.append(h('div', { class: 'place' }, t('position', 'big'), t('field', 'of')));
    if ((mode === 'circuit' || mode === 'timeattack') && !sim.race.sprint) left.append(h('div', { class: 'laps' }, h('span', { class: 'label' }, 'Lap'), t('lap', 'value')));
    if (mode === 'touge') left.append(h('div', { class: 'gap' }, h('div', { class: 'gap-bar' }, (this.gapMark = h('i', null))), t('gap', 'value')));

    if (challenge) left.append(h('div', { class: 'objective' }, h('span', { class: 'label' }, challenge.challenge.title), t('objective', 'value'), t('target', 'label')));

    const right = h('div', { class: 'hud-right' });
    if (mode === 'drift' || mode === 'timeattack') right.append(h('div', { class: 'clock' }, t('clock', 'big')));
    if (race) right.append(row('Time', 'time'));
    if (race && mode !== 'drift' && !sim.race.sprint) right.append((this.bestRow = row('Best lap', 'best')));
    if (ghost) right.append((this.ghostRow = row('Ghost', 'ghost')));
    if (race && mode !== 'drift') right.append(row('To finish', 'eta'));
    if (mode === 'drift') right.append(row('Score', 'total'));
    else right.append((this.driftRow = row('Drift', 'total')));

    this.drift = h('div', { class: 'drift' }, h('div', { class: 'chain' }, t('chain', 'points'), t('mult', 'mult')), h('div', { class: 'link' }, (this.linkBar = h('i', null))), t('driftNote', 'note'));
    this.center = h('div', { class: 'center', 'aria-live': 'assertive' });
    this.toast = h('div', { class: 'hud-toast' });
    const speed = h('div', { class: 'speed' }, t('speed', 'digits'), t('unit', 'unit'));
    const gauge = h('div', { class: 'gauge' }, dial, t('gear', 'gear'), speed);

    const map = this.buildMap(config.track);
    const damage = svg(`<svg viewBox="0 0 40 72" class="damage" aria-hidden="true"><path class="front" d="M8 18Q9 5 20 5T32 18Z"/><path class="rear" d="M8 55H32Q32 67 20 67T8 55Z"/><rect class="left" x="7" y="21" width="9" height="31"/><rect class="right" x="24" y="21" width="9" height="31"/></svg>`);
    for (const z of ['front', 'rear', 'left', 'right']) this.zones[z] = damage.querySelector(`.${z}`)!;
    this.el = h('div', { class: `hud mode-${mode}` }, left, right, this.drift, this.center, this.toast, h('div', { class: 'hud-map' }, map, damage), gauge, t('warning', 'warning'), t('draft', 'draft'));
    if (input.touchDevice) this.el.append(this.touchPad(input, onPause));
    this.el.append(h('button', { class: 'pause-button', 'aria-label': 'Pause', onclick: onPause }, svg('<svg viewBox="0 0 24 24"><path d="M7 5v14M17 5v14"/></svg>') as unknown as Node));
  }

  private gapMark: HTMLElement | null = null;
  private ghostRow: HTMLElement | null = null;
  private bestRow: HTMLElement | null = null;
  private driftRow: HTMLElement | null = null;
  private ghostDot: SVGCircleElement | null = null;
  private linkBar: HTMLElement;

  private buildMap(id: TrackId): SVGElement {
    const s = mapShape(id), [a, b, c, e] = s.start;
    const el = svg(`<svg viewBox="${s.box.join(' ')}" aria-hidden="true"><path d="${s.d}" class="edge"/><path d="${s.d}" class="line"/><line x1="${a}" y1="${b}" x2="${c}" y2="${e}" class="start"/></svg>`);
    this.sim.vehicles.forEach((v) => {
      const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      dot.setAttribute('r', v.isPlayer ? '19' : '14');
      dot.setAttribute('class', v.isPlayer ? 'me' : 'them');
      this.dots.push(dot);
    });
    if (this.ghost) {
      this.ghostDot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      this.ghostDot.setAttribute('r', '15');
      this.ghostDot.setAttribute('class', 'ghost');
      el.append(this.ghostDot);
    }
    // The player's dot goes last so it is never covered.
    el.append(...this.dots.slice(1), this.dots[0]);
    return el;
  }

  private touchPad(input: InputManager, onPause: () => void): HTMLElement {
    void onPause;
    const icon: Record<string, string> = { left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7' };
    const b = (name: string, label: string) => {
      const el = h('button', { class: `pad ${name}`, 'aria-label': label }, icon[name] ? (svg(`<svg viewBox="0 0 24 24"><path d="${icon[name]}"/></svg>`) as unknown as Node) : label);
      input.bindTouch(el, name);
      return el;
    };
    const tap = (label: string, action: 'camera' | 'reset') => h('button', { class: 'pad small', onclick: () => input.onAction(action) }, label);
    return h('div', { class: 'touch' }, h('div', { class: 'steer' }, b('left', 'Left'), b('right', 'Right')), h('div', { class: 'pedals' }, b('nitro', 'NOS'), b('hand', 'Drift'), b('brake', 'Brake'), b('gas', 'Gas')), h('div', { class: 'extras' }, tap('Camera', 'camera'), tap('Reset', 'reset')));
  }

  private set(name: string, value: string): boolean {
    if (this.cache.get(name) === value) return false;
    this.cache.set(name, value);
    const el = this.text.get(name);
    if (el) el.textContent = value;
    return true;
  }
  private toggle(el: Element, cls: string, on: boolean): void { if (el.classList.contains(cls) !== on) el.classList.toggle(cls, on); }

  message(text: string, cls = ''): void {
    this.center.innerHTML = '';
    if (text) this.center.append(h('div', { class: `flash ${cls}` }, text));
  }
  notify(text: string, tone: 'good' | 'bad' | 'plain' = 'plain'): void {
    this.toast.textContent = text;
    this.toast.className = `hud-toast show ${tone}`;
    this.toastTimer = 2;
  }

  /** The multiplier went up. */
  link(): void {
    const m = this.text.get('mult')!;
    m.classList.remove('bump');
    void m.offsetWidth;
    m.classList.add('bump');
  }

  update(dt: number): void {
    const { sim, config } = this, { race, player } = sim, me = race.player, p = player.physics;
    this.shownSpeed = damp(this.shownSpeed, p.planarSpeed * 3.6, 14, dt);
    this.rpm = damp(this.rpm, p.rpm, 22, dt);
    const mph = this.units === 'mph';
    this.set('speed', String(Math.round(this.shownSpeed * (mph ? 0.6214 : 1))));
    this.set('unit', mph ? 'MPH' : 'KM/H');
    if (this.set('gear', p.gear < 0 ? 'R' : race.phase === 'countdown' ? 'N' : String(p.gear))) {
      const g = this.text.get('gear')!;
      g.classList.remove('bump');
      void g.offsetWidth;
      g.classList.add('bump');
    }
    const f = clamp01(this.rpm / this.redline);
    this.needle.setAttribute('transform', `rotate(${(ARC.from + f * ARC.sweep).toFixed(1)} 110 110)`);
    this.rpmArc.style.strokeDasharray = `${(f * 100).toFixed(1)} 200`;
    this.toggle(this.rpmArc, 'hot', p.rpm > player.spec.redline * 0.93);
    // The nitro arc is drawn right to left, so fill it from the far end.
    this.nitroArc.style.strokeDasharray = `${(player.nitro.level * 100).toFixed(1)} 200`;
    this.toggle(this.nitroArc, 'on', player.nitro.active);

    this.set('position', String(me.position));
    this.set('field', `/${race.racers.length}`);
    this.set('lap', `${Math.min(me.lap, config.laps)} / ${config.laps}`);
    this.set('time', formatTime(race.time).slice(0, -1));
    this.set('best', formatTime(me.bestLap));
    // Rows appear once they have something to say.
    if (this.bestRow) this.toggle(this.bestRow, 'off', !isFinite(me.bestLap));
    if (this.driftRow) this.toggle(this.driftRow, 'off', player.drift.total < 1);
    this.set('eta', race.phase === 'countdown' ? '--' : formatTime(race.timeToFinish()).slice(0, -4));
    if (isFinite(race.clock)) {
      this.set('clock', race.clock.toFixed(1));
      this.toggle(this.text.get('clock')!, 'low', race.clock < 10);
    }
    if (this.challenge) {
      const { value, challenge: c } = this.challenge, next = medalOf(c, value, 1);
      this.set('objective', describe(c.metric, value));
      // Counts that can only get worse show what is still held; the others what comes next.
      const falling = c.metric === 'contacts', tier = falling ? next - 1 : (next || 4) - 2;
      this.set('target', falling ? (next ? `${MEDAL_NAMES[next]} still on` : 'Out of the medals') : tier < 0 ? 'Gold held' : `${MEDAL_NAMES[tier + 1]}: ${describe(c.metric, c.goals[tier])}`);
    }
    if (this.gapMark && race.racers[1]) {
      const gap = me.progress - race.racers[1].progress;
      this.gapMark.style.left = `${50 + clamp(gap / TOUGE_GAP, -1, 1) * 50}%`;
      this.set('gap', `${gap >= 0 ? '+' : '−'}${Math.abs(gap).toFixed(0)} m`);
    }

    const d = player.drift, live = d.chain > 60;
    this.set('total', Math.round(d.total).toLocaleString('en-US'));
    this.toggle(this.drift, 'show', live);
    if (live) {
      this.set('chain', Math.round(d.chain).toLocaleString('en-US'));
      this.set('mult', `×${d.multiplier}`);
      this.set('driftNote', d.nearWall ? 'Wall tap range ×1.5' : d.active ? `${Math.round(d.angle * 57.3)}°` : 'Link the next slide');
      this.linkBar.style.transform = `scaleX(${d.active ? 1 : clamp01(d.linkTimer / 1.6)})`;
      this.toggle(this.drift, 'wall', d.nearWall);
    }

    sim.vehicles.forEach((v, i) => {
      this.dots[i].setAttribute('cx', v.physics.position.x.toFixed(0));
      this.dots[i].setAttribute('cy', v.physics.position.z.toFixed(0));
    });
    if (this.ghost && this.ghostRow && this.ghostDot) {
      const { delta, position } = this.ghost, on = this.ghost.pose(sim.alpha);
      this.toggle(this.ghostRow, 'off', delta === null);
      this.toggle(this.ghostDot, 'off', !on);
      if (delta !== null) {
        this.set('ghost', `${delta < 0 ? '−' : '+'}${Math.min(Math.abs(delta), 99.99).toFixed(2)}`);
        this.toggle(this.ghostRow, 'ahead', delta < 0);
      }
      if (on) { this.ghostDot.setAttribute('cx', position.x.toFixed(0)); this.ghostDot.setAttribute('cy', position.z.toFixed(0)); }
    }
    for (const z of ['front', 'rear', 'left', 'right'] as const) {
      const k = player.damage[z];
      this.zones[z].style.fill = k < 0.05 ? '' : `rgb(255 ${Math.round(190 - 150 * smoothstep(0.1, 0.8, k))} 70)`;
    }
    this.set('warning', race.wrongWay ? 'Wrong way' : me.offCourse > 0.6 && !isOpen(config.mode) ? 'Off the course' : '');
    this.toggle(this.launchArc, 'on', p.frozen && p.techniques);
    // Worth knowing only while the tyres are being warmed or the car waits to go.
    const heat = p.tyreHeat, tyres = p.burning || (heat > 0.15 && p.planarSpeed < 4) ? (heat < 0.7 ? 'Tyres warming' : heat < 1.2 ? 'Tyres ready' : 'Tyres overheating') : '';
    this.set('draft', p.mods.draft > 0.35 ? 'Slipstream' : tyres);
    this.toggle(this.text.get('draft')!, 'hot', heat >= 1.2 && !!tyres);
    if (this.toastTimer > 0 && (this.toastTimer -= dt) <= 0) this.toast.classList.remove('show');
  }
}
