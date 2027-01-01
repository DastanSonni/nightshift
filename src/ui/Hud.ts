import { Vector3 } from 'three';
import { clamp, clamp01, damp, formatTime, loopDelta, smoothstep, TAU } from '../core/math';
import { isOpen, type RaceConfig, type TrackId } from '../core/types';
import type { InputManager } from '../core/InputManager';
import { describe, medalOf } from '../data/challenges';
import type { GhostRun } from '../ghost/GhostRun';
import type { ChallengeTracker } from '../race/ChallengeTracker';
import { TOUGE_GAP } from '../race/RaceManager';
import type { Simulation } from '../race/Simulation';
import type { Vehicle } from '../vehicle/Vehicle';
import { h, svg } from './dom';
import { icon, iconPath, type IconName } from './icons';
import { mapShape } from './trackMap';

const MEDAL_NAMES = ['', 'Gold', 'Silver', 'Bronze'];
const ARC = { nitro: 101, rpm: 86, from: 150, sweep: 240 };
/** The map shows this much road around the player, and holds cars further off at `RIM`, m. */
const RANGE = 150, RIM = 118;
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
  private readonly bottle: SVGPathElement;
  private readonly launchArc: SVGPathElement;
  private readonly dots = new Map<Vehicle, SVGCircleElement>();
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
    const spec = sim.player.spec, topRpm = Math.ceil((spec.redline * 1.08) / 1000) * 1000, hotRpm = spec.redline * 0.93;
    this.redline = topRpm;
    const at = (rpm: number) => ARC.from + (rpm / topRpm) * ARC.sweep, end = ARC.from + ARC.sweep;
    const ticks = Array.from({ length: topRpm / 1000 + 1 }, (_, i) => {
      const a = at(i * 1000), [x0, y0] = polar(77, a), [x1, y1] = polar(82, a), [tx, ty] = polar(66, a), hot = i * 1000 >= hotRpm ? ' hot' : '';
      return `<line x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}" class="tick${hot}"/><text x="${tx}" y="${ty + 3.5}" class="num${hot}">${i}</text>`;
    }).join('');
    const dial = svg(`<svg viewBox="0 0 220 220" class="dial" aria-hidden="true">
      <path d="${arc(ARC.nitro, ARC.from, end)}" class="nos-bg"/><path d="${arc(ARC.nitro, ARC.from, end)}" class="nos" pathLength="100"/>
      <path d="${arc(ARC.rpm, ARC.from, end)}" class="track"/><path d="${arc(ARC.rpm, at(hotRpm), end)}" class="red"/>
      <path d="${arc(ARC.rpm, at((spec.launchRpm - 0.09) * spec.redline), at((spec.launchRpm + 0.09) * spec.redline))}" class="launch"/>
      <path d="${arc(ARC.rpm, ARC.from, end)}" class="rpm" pathLength="100"/>${ticks}
      <line x1="${110 + 60}" y1="110" x2="${110 + 88}" y2="110" class="needle"/>
      <text x="110" y="74" class="scale">RPM ×1000</text><path d="${iconPath('nitro')}" transform="translate(93.2 174) scale(1.4)" class="bottle"/></svg>`);
    this.needle = dial.querySelector('.needle')!;
    this.rpmArc = dial.querySelector('.rpm')!;
    this.nitroArc = dial.querySelector('.nos')!;
    this.bottle = dial.querySelector('.bottle')!;
    this.launchArc = dial.querySelector('.launch')!;

    const t = (name: string, cls = '') => { const e = h('span', { class: cls, 'data-name': name }); this.text.set(name, e); return e; };
    const row = (sign: IconName, label: string, name: string) => h('div', { class: 'pair', role: 'group', 'aria-label': label }, icon(sign), t(name, 'value'));
    const { mode } = config, race = !isOpen(mode);
    const left = h('div', { class: 'hud-left' });
    if (mode === 'circuit' || mode === 'touge') left.append(h('div', { class: 'place' }, t('position', 'big'), t('field', 'of')));
    if ((mode === 'circuit' || mode === 'timeattack') && !sim.race.sprint) left.append(row('flag', 'Lap', 'lap'));
    if (mode === 'touge') left.append(h('div', { class: 'gap' }, h('div', { class: 'gap-bar' }, (this.gapMark = h('i', null))), t('gap', 'value')));

    if (challenge) left.append(h('div', { class: 'objective' }, h('span', { class: 'label' }, challenge.challenge.title), t('objective', 'value'), t('target', 'label')));

    const right = h('div', { class: 'hud-right' });
    if (mode === 'drift' || mode === 'timeattack') right.append(h('div', { class: 'clock' }, t('clock', 'big')));
    if (race) right.append(row('clock', 'Time', 'time'));
    if (race && mode !== 'drift' && !sim.race.sprint) right.append((this.bestRow = row('trophy', 'Best lap', 'best')));
    if (ghost) right.append((this.ghostRow = row('ghost', 'Ghost', 'ghost')));
    if (mode === 'drift') right.append(row('drift', 'Score', 'total'));
    else right.append((this.driftRow = row('drift', 'Drift', 'total')));

    this.drift = h('div', { class: 'drift' }, h('div', { class: 'chain' }, t('chain', 'points'), t('mult', 'mult')), h('div', { class: 'link' }, (this.linkBar = h('i', null))), t('driftNote', 'note'));
    this.center = h('div', { class: 'center', 'aria-live': 'assertive' });
    this.toast = h('div', { class: 'hud-toast' });
    const speed = h('div', { class: 'speed' }, t('speed', 'digits'), t('unit', 'unit'));
    const gauge = h('div', { class: 'gauge' }, dial, t('gear', 'gear'), speed);

    const map = this.buildMap(config.track);
    const damage = svg(`<svg viewBox="0 0 40 72" class="damage" aria-hidden="true"><path class="front" d="M8 18Q9 5 20 5T32 18Z"/><path class="rear" d="M8 55H32Q32 67 20 67T8 55Z"/><rect class="left" x="7" y="21" width="9" height="31"/><rect class="right" x="24" y="21" width="9" height="31"/></svg>`);
    this.damage = damage;
    for (const z of ['front', 'rear', 'left', 'right']) this.zones[z] = damage.querySelector(`.${z}`)!;
    this.el = h('div', { class: `hud mode-${mode}` }, left, right, this.drift, this.center, this.toast, h('div', { class: 'hud-map' }, map, damage), gauge, t('warning', 'warning'), t('draft', 'draft'));
    if (input.touchDevice) this.el.append(this.touchPad(input));
    this.el.append(h('button', { class: 'pause-button', 'aria-label': 'Pause', onclick: onPause }, icon('pause')));
  }

  private gapMark: HTMLElement | null = null;
  private ghostRow: HTMLElement | null = null;
  private bestRow: HTMLElement | null = null;
  private driftRow: HTMLElement | null = null;
  private ghostDot: SVGCircleElement | null = null;
  private linkBar: HTMLElement;
  private damage: SVGElement;
  private world!: SVGElement;
  private mapYaw: number | null = null;
  private readonly seen = new Vector3();

  private buildMap(id: TrackId): SVGElement {
    const s = mapShape(id), [a, b, c, e] = s.start;
    const el = svg(`<svg viewBox="${-RANGE} ${-RANGE} ${RANGE * 2} ${RANGE * 2}" aria-hidden="true"><g><path d="${s.d}" class="edge"/><path d="${s.d}" class="line"/><line x1="${a}" y1="${b}" x2="${c}" y2="${e}" class="start"/></g><circle r="9" class="me"/></svg>`);
    this.world = el.querySelector('g')!;
    for (const v of this.sim.vehicles) {
      if (v.isPlayer) continue;
      const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      dot.setAttribute('r', '8');
      dot.setAttribute('class', 'them');
      this.dots.set(v, dot);
    }
    if (this.ghost) {
      this.ghostDot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      this.ghostDot.setAttribute('r', '8');
      this.ghostDot.setAttribute('class', 'ghost');
      this.world.append(this.ghostDot);
    }
    this.world.append(...this.dots.values());
    return el;
  }

  private touchPad(input: InputManager): HTMLElement {
    const b = (name: 'left' | 'right' | 'nitro' | 'hand' | 'brake' | 'gas', label: string) => {
      const el = h('button', { class: `pad ${name}`, 'aria-label': label }, icon(name));
      input.bindTouch(el, name);
      return el;
    };
    const tap = (sign: IconName, label: string, action: 'camera' | 'reset') => h('button', { class: 'pad small', 'aria-label': label, onclick: () => input.onAction(action) }, icon(sign));
    return h('div', { class: 'touch' }, h('div', { class: 'steer' }, b('left', 'Left'), b('right', 'Right')), h('div', { class: 'pedals' }, b('nitro', 'Nitro'), b('hand', 'Handbrake'), b('brake', 'Brake'), b('gas', 'Gas')), h('div', { class: 'extras' }, tap('camera', 'Change camera', 'camera'), tap('road', 'Back to the road', 'reset')));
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
    this.set('unit', mph ? 'mph' : 'km/h');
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
    this.nitroArc.style.strokeDasharray = `${(player.nitro.level * 100).toFixed(1)} 200`;
    for (const el of [this.nitroArc, this.bottle]) this.toggle(el, 'on', player.nitro.active);
    this.toggle(this.bottle, 'empty', player.nitro.level < 0.05);

    this.set('position', String(me.position));
    this.set('field', `/${race.racers.length}`);
    this.set('lap', `${Math.min(me.lap, config.laps)} / ${config.laps}`);
    this.set('time', formatTime(race.time).slice(0, -1));
    this.set('best', formatTime(me.bestLap));
    // Rows appear once they have something to say.
    if (this.bestRow) this.toggle(this.bestRow, 'off', !isFinite(me.bestLap));
    if (this.driftRow) this.toggle(this.driftRow, 'off', player.drift.total < 1);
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

    // The world turns and slides under the player's dot, in step with the picture on the road.
    const { x, z } = this.seen.lerpVectors(p.prevPosition, p.position, sim.alpha), yaw = Math.atan2(-p.forward.x, -p.forward.z);
    this.mapYaw = this.mapYaw === null ? yaw : this.mapYaw + loopDelta(yaw, this.mapYaw, TAU) * (1 - Math.exp(-10 * dt));
    this.world.setAttribute('transform', `rotate(${(this.mapYaw * 57.2958).toFixed(2)}) translate(${(-x).toFixed(2)} ${(-z).toFixed(2)})`);
    const put = (dot: SVGCircleElement, to: { x: number; z: number }) => {
      const dx = to.x - x, dz = to.z - z, k = Math.min(1, RIM / (Math.hypot(dx, dz) || 1));
      dot.setAttribute('cx', (x + dx * k).toFixed(1));
      dot.setAttribute('cy', (z + dz * k).toFixed(1));
    };
    for (const [v, dot] of this.dots) put(dot, v.physics.position);
    if (this.ghost && this.ghostRow && this.ghostDot) {
      const { delta, position } = this.ghost, on = this.ghost.pose(sim.alpha);
      this.toggle(this.ghostRow, 'off', delta === null);
      this.toggle(this.ghostDot, 'off', !on);
      if (delta !== null) {
        this.set('ghost', `${delta < 0 ? '−' : '+'}${Math.min(Math.abs(delta), 99.99).toFixed(2)}`);
        this.toggle(this.ghostRow, 'ahead', delta < 0);
      }
      if (on) put(this.ghostDot, position);
    }
    let hurt = false;
    for (const z of ['front', 'rear', 'left', 'right'] as const) {
      const k = player.damage[z];
      hurt ||= k >= 0.05;
      this.zones[z].style.fill = k < 0.05 ? '' : `rgb(255 ${Math.round(190 - 150 * smoothstep(0.1, 0.8, k))} 70)`;
    }
    this.toggle(this.damage, 'hurt', hurt);
    this.set('warning', race.wrongWay ? 'Wrong way' : me.offCourse > 0.6 && !isOpen(config.mode) ? 'Off the course' : '');
    this.toggle(this.launchArc, 'on', p.frozen && p.techniques);
    // Worth knowing only while the tyres are being warmed or the car waits to go.
    const heat = p.tyreHeat, tyres = p.burning || (heat > 0.15 && p.planarSpeed < 4) ? (heat < 0.7 ? 'Tyres warming' : heat < 1.2 ? 'Tyres ready' : 'Tyres overheating') : '';
    this.set('draft', p.mods.draft > 0.35 ? 'Slipstream' : tyres);
    this.toggle(this.text.get('draft')!, 'hot', heat >= 1.2 && !!tyres);
    if (this.toastTimer > 0 && (this.toastTimer -= dt) <= 0) this.toast.classList.remove('show');
  }
}
