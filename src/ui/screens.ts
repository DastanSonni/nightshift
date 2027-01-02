import { clamp, formatTime } from '../core/math';
import type { CarId, GearTuning, ModeId, PerfPart, RaceConfig, TrackId, VehicleSpec, VisualTuning, WeatherId } from '../core/types';
import { isOpen } from '../core/types';
import type { SaveData } from '../core/SaveManager';
import type { Music } from '../audio/Music';
import { CAR_ORDER, CARS, CLASS_NAMES } from '../data/cars';
import { CAREER, type CareerEvent } from '../data/career';
import { CHALLENGES, describe, payFor, type Challenge } from '../data/challenges';
import { gearTops } from '../vehicle/VehiclePhysics';
import { BODY_COLORS, GEARING, NEON_COLORS, PERF_PARTS, RIM_COLORS, VISUAL_PARTS, type VisualPart } from '../data/parts';
import { TRACK_ORDER, TRACKS } from '../data/tracks';
import { GHOST_MODES } from '../ghost/GhostRun';
import { levelFor, recordKey, xpForLevel, type ProgressionSystem, type RaceResult, type Reward } from '../garage/ProgressionSystem';
import { driftRating, gains, MAX_STAGE, partPrice, rating, tunedSpec } from '../garage/TuningSystem';
import type { Standing } from '../race/standings';
import { h, money } from './dom';
import { icon, iconButton, type IconName } from './icons';
import { musicPlayer } from './musicPlayer';
import { mapShape, trackMap } from './trackMap';
import type { Screen } from './UIManager';

export type ScreenId = 'main' | 'setup' | 'modes' | 'tracks' | 'cars' | 'garage' | 'career' | 'challenges' | 'settings';

/** What screens may ask the game to do. */
export interface GameApi {
  readonly save: SaveData;
  readonly progress: ProgressionSystem;
  go(id: ScreenId): void;
  /** Re-render the current screen after its data changed. */
  redraw(): void;
  persist(): void;
  start(config: RaceConfig): void;
  previewCar(id: CarId, body?: string): void;
  previewVisual(v: VisualTuning | null): void;
  settingsChanged(): void;
  resetProgress(): void;
  /** Quickest ghost for these conditions. */
  ghostOf(track: TrackId, weather: WeatherId): { time: number; car: CarId } | null;
  toast(text: string): void;
  /** The car stereo. */
  readonly music: Music;
  /** Graphics chip the browser runs on. */
  readonly gpu: string;
  /** Point the garage camera at what is being changed. */
  look(at: Bench): void;
  sound(kind: 'pick' | 'deny' | 'buy'): void;
}

/** Work done in the garage, one tab each. */
export type Bench = 'paint' | 'wheels' | 'body' | 'suspension' | 'performance' | 'gearing';

export const MODES: Record<ModeId, { name: string; text: string }> = {
  circuit: { name: 'Circuit race', text: 'Laps against a full grid. First across the line wins.' },
  touge: { name: 'Touge battle', text: 'One rival. Pull 90 m clear or reach the finish first.' },
  drift: { name: 'Drift challenge', text: 'Two minutes to score. Link slides, stay close to the wall, keep it off the wall.' },
  timeattack: { name: 'Time attack', text: 'Alone against a clock that only checkpoints refill.' },
  freeroam: { name: 'Free roam', text: 'No clock, no rivals. In the city and the yard the barriers are gone.' },
  drifttest: { name: 'Drift test', text: 'An empty pad with live tyre data. Drive it yourself, watch thirteen scripted manoeuvres on your own car, or time a standing quarter mile.' },
};
const MODE_ORDER: ModeId[] = ['circuit', 'touge', 'drift', 'timeattack', 'freeroam', 'drifttest'];
const WEATHER = { clear: 'Clear night', rain: 'Rain', fog: 'Fog' } as const;
export const DIFFICULTY = { rookie: 'Rookie', pro: 'Pro', legend: 'Legend' } as const;
const MEDALS = ['None', 'Gold', 'Silver', 'Bronze'];

const wallet = (g: GameApi) => {
  const { save } = g, level = levelFor(save.xp), from = xpForLevel(level), to = xpForLevel(level + 1);
  return h('div', { class: 'wallet' },
    h('div', { class: 'credits' }, money(save.credits)),
    h('div', { class: 'rank' }, h('span', null, `Level ${level}`), h('i', { style: `--p:${((save.xp - from) / (to - from)).toFixed(3)}` }), h('span', null, `${save.rep.toLocaleString('en-US')} rep`)));
};
export const header = (g: GameApi, title: string, back: () => void, note?: string) => h('header', { class: 'bar' },
  iconButton('back', 'Back', () => { g.sound('pick'); back(); }, 'back'), h('div', null, h('h1', null, title), note ? h('p', null, note) : null), wallet(g));

/** A row whose value changes with a click, the arrow keys, or the two side buttons. */
export function stepper<T>(label: string, options: readonly T[], value: T, name: (v: T) => string, set: (v: T) => void, key = label): HTMLElement {
  const move = (d: number) => set(options[(options.indexOf(value) + d + options.length) % options.length]);
  const main = h('button', { class: 'step-value', 'data-step': '', 'data-key': key, onclick: () => move(1), onstep: (e: Event) => move((e as CustomEvent<number>).detail) }, name(value));
  return h('div', { class: 'step' }, h('span', { class: 'label' }, label), h('button', { class: 'nudge', tabindex: -1, 'aria-label': `Previous ${label}`, onclick: () => move(-1) }, '‹'), main, h('button', { class: 'nudge', tabindex: -1, 'aria-label': `Next ${label}`, onclick: () => move(1) }, '›'));
}

export function mainMenu(g: GameApi): Screen {
  const entry = (sign: IconName, label: string, note: string, run: () => void, first = false) => h('button', { class: `menu-item${first ? ' on' : ''}`, 'data-first': first || undefined, onclick: () => { g.sound('pick'); run(); } }, icon(sign), h('span', { class: 'name' }, label), h('span', { class: 'note' }, note));
  const next = CAREER.find((e) => !g.save.career.includes(e.id)), player = musicPlayer(g.music);
  const list = h('nav', { class: 'menu', 'aria-label': 'Main menu' },
    entry('flag', 'Start race', `${modeName(g.save.race)}, ${TRACKS[g.save.race.track].name}`, () => g.go('setup'), true),
    entry('moon', 'Career', next ? `Next: ${next.title}, ${next.time}` : 'Night complete', () => g.go('career')),
    entry('trophy', 'Challenges', `${Object.values(g.save.challenges).filter((c) => c.medal).length} of ${CHALLENGES.length} with a medal`, () => g.go('challenges')),
    entry('modes', 'Race modes', 'Circuit, touge, drift, time attack, free roam, drift test', () => g.go('modes')),
    entry('garage', 'Garage', `Paint, wheels, body kit, suspension, performance`, () => g.go('garage')),
    entry('car', 'Car select', `${g.save.cars.length} of ${CAR_ORDER.length} owned`, () => g.go('cars')),
    entry('track', 'Track select', 'Twelve roads, from Shinjuku to Daytona', () => g.go('tracks')),
    entry('settings', 'Settings', 'Graphics, audio, controls, gameplay', () => g.go('settings')));
  // The marker slides under whichever item is active, like a car changing lanes.
  const marker = h('i', { class: 'marker' });
  const follow = (e: Event) => { const b = (e.target as Element).closest<HTMLElement>('.menu-item'); if (!b) return; marker.style.transform = `translateY(${b.offsetTop}px)`; list.querySelector('.on')?.classList.remove('on'); b.classList.add('on'); };
  list.prepend(marker);
  list.addEventListener('focusin', follow);
  list.addEventListener('pointerover', follow);
  return { song: player.update, el: h('section', { class: 'screen main' }, h('div', { class: 'title' }, h('h1', { class: 'logo' }, 'NIGHTSHIFT'), h('p', null, 'The city clocks out. You clock in.')), list, h('div', { class: 'corner' }, player.el, wallet(g))) };
}

export function modes(g: GameApi): Screen {
  const back = () => g.go('main'), { race } = g.save;
  const facts: Record<ModeId, string> = { circuit: 'Up to five rivals, 1 to 5 laps', touge: 'One against one', drift: `Best score ${(g.save.records[recordKey(race.track, 'drift')] ?? 0).toLocaleString('en-US')} here`, timeattack: 'Medals for a fast lap', freeroam: 'Drive as long as you like', drifttest: 'Keys 1 to 0 run one test, T runs them all, Q starts a quarter mile' };
  return {
    back,
    el: h('section', { class: 'screen modes' }, header(g, 'Race modes', back, `On ${TRACKS[race.track].name}. The track is chosen next.`),
      h('div', { class: 'mode-list scroll' }, MODE_ORDER.map((mode) => h('button', { class: 'mode-row', 'data-key': `mode-${mode}`, 'data-first': race.mode === mode || undefined, onclick: () => { g.sound('pick'); g.save.race = normalise({ ...race, mode, careerEvent: undefined, challenge: undefined }); g.persist(); g.go('setup'); } },
        h('h2', null, MODES[mode].name), h('p', null, MODES[mode].text), h('span', null, facts[mode]))))),
  };
}

/** Keep a race configuration valid when the mode or track changes. */
export function normalise(c: RaceConfig): RaceConfig {
  const n = { ...c };
  if (n.mode === 'touge') { n.opponents = 1; n.laps = 1; }
  if (n.mode === 'drift' || n.mode === 'timeattack' || isOpen(n.mode)) n.opponents = 0;
  if (n.mode === 'drift' || isOpen(n.mode)) n.laps = 1;
  if (n.mode === 'drifttest') n.track = 'pad';
  else if (n.track === 'pad') n.track = TRACK_ORDER[0];
  // A drag strip has one kind of race: two cars, one run.
  if (TRACKS[n.track].sprint && n.mode !== 'circuit' && !isOpen(n.mode)) n.track = TRACK_ORDER[0];
  if (n.mode === 'circuit') n.opponents = clamp(n.opponents || 4, 1, 5);
  if (TRACKS[n.track].sprint && n.mode === 'circuit') { n.opponents = 1; n.laps = 1; }
  return n;
}

/** What a race is called, given where it is held. */
const modeName = (c: RaceConfig, mode = c.mode) => (mode === 'circuit' && TRACKS[c.track].sprint ? 'Drag race' : MODES[mode].name);
/** Choosing a drag strip also chooses the drag race. */
const onTrack = (track: TrackId): Partial<RaceConfig> => ({ track, ...(TRACKS[track].sprint ? { mode: 'circuit' } : {}) });

export function setup(g: GameApi): Screen {
  const c = g.save.race, t = TRACKS[c.track], shape = mapShape(c.track), best = g.save.records[recordKey(c.track, 'lap')], drift = g.save.records[recordKey(c.track, 'drift')];
  const set = (patch: Partial<RaceConfig>) => { g.save.race = normalise({ ...c, ...patch, careerEvent: undefined }); g.persist(); g.sound('pick'); g.redraw(); };
  const back = () => g.go('main'), ghost = g.save.settings.ghost && GHOST_MODES.includes(c.mode) ? g.ghostOf(c.track, c.weather) : null;
  const fact = (k: string, v: string) => h('div', null, h('dt', null, k), h('dd', null, v));
  return {
    back,
    el: h('section', { class: 'screen setup' }, header(g, 'Race setup', back),
      h('div', { class: 'cols' },
        h('div', { class: 'panel scroll' },
          stepper('Mode', MODE_ORDER, c.mode, (m) => modeName(c, m), (mode) => set({ mode })),
          c.mode === 'drifttest' ? null : stepper('Track', TRACK_ORDER, c.track, (id) => TRACKS[id].name, (track) => set(onTrack(track))),
          stepper('Weather', ['clear', 'rain', 'fog'] as const, c.weather, (w) => WEATHER[w], (weather) => set({ weather })),
          !t.sprint && (c.mode === 'circuit' || c.mode === 'timeattack') ? stepper('Laps', [1, 2, 3, 5], c.laps, String, (laps) => set({ laps })) : null,
          c.mode === 'circuit' && !t.sprint ? stepper('Rivals', [1, 2, 3, 4, 5], c.opponents, String, (opponents) => set({ opponents })) : null,
          c.mode === 'circuit' || c.mode === 'touge' ? stepper('Difficulty', ['rookie', 'pro', 'legend'] as const, c.difficulty, (d) => DIFFICULTY[d], (difficulty) => set({ difficulty })) : null,
          stepper('Car', g.save.cars, g.save.car, (id) => CARS[id].name, (id) => { g.save.car = id; g.previewCar(id); g.persist(); g.sound('pick'); g.redraw(); }),
          h('button', { class: 'go', 'data-first': true, 'data-key': 'go', onclick: () => g.start(normalise(c)) }, isOpen(c.mode) ? 'Start driving' : 'Start race')),
        h('div', { class: 'brief' }, trackMap(c.track), h('h2', null, t.name), h('p', { class: 'lead' }, t.blurb),
          h('dl', { class: 'facts' }, fact(t.sprint ? 'Run' : 'Length', t.sprint ? '402 m' : `${(shape.length / 1000).toFixed(2)} km`), fact(t.sprint ? 'Best run' : 'Best lap', formatTime(best)), c.mode === 'drift' ? fact('Best drift', drift ? drift.toLocaleString('en-US') : 'None yet') : fact('Climb', `${Math.round(shape.climb)} m`)),
          h('p', { class: 'hint' }, MODES[c.mode].text),
          ghost ? h('p', { class: 'hint' }, `Your ghost in this weather: ${formatTime(ghost.time)}, ${CARS[ghost.car].name}`) : null,
          c.mode === 'drift' ? h('p', { class: 'hint' }, `Gold ${t.driftTargets[0].toLocaleString('en-US')}, silver ${t.driftTargets[1].toLocaleString('en-US')}, bronze ${t.driftTargets[2].toLocaleString('en-US')}`) : null,
          c.mode === 'timeattack' ? h('p', { class: 'hint' }, `Lap targets: gold ${formatTime(t.medals[0])}, silver ${formatTime(t.medals[1])}, bronze ${formatTime(t.medals[2])}`) : null,
          c.weather === 'rain' ? h('p', { class: 'hint wet' }, 'Wet road: about 20% less grip. Brake earlier. Pays 20% more.') : null))),
  };
}

export function tracks(g: GameApi): Screen {
  const back = () => g.go('main');
  return {
    back,
    el: h('section', { class: 'screen tracks' }, header(g, 'Track select', back),
      h('div', { class: 'track-list' }, TRACK_ORDER.map((id) => {
        const t = TRACKS[id];
        return h('button', { class: 'track-row', 'data-first': g.save.race.track === id || undefined, onclick: () => { g.sound('pick'); g.save.race = normalise({ ...g.save.race, ...onTrack(id), weather: t.defaultWeather, laps: t.laps, careerEvent: undefined }); g.persist(); g.go('setup'); } },
          trackMap(id, 15), h('div', null, h('h2', null, t.name), h('p', { class: 'place-name' }, t.place), h('p', null, t.blurb)),
          h('dl', null, h('div', null, h('dt', null, t.sprint ? 'Run' : 'Length'), h('dd', null, t.sprint ? '402 m' : `${(mapShape(id).length / 1000).toFixed(2)} km`)), h('div', null, h('dt', null, t.sprint ? 'Best run' : 'Best lap'), h('dd', null, formatTime(g.save.records[recordKey(id, 'lap')])))));
      }))),
  };
}

const SPEC_BARS: { name: string; get(s: VehicleSpec): number; max: number; unit?: string }[] = [
  { name: 'Speed', get: (s) => s.maxSpeed, max: 370, unit: 'km/h' },
  { name: 'Acceleration', get: (s) => (s.enginePower * s.acceleration * 500) / s.mass, max: 190 },
  { name: 'Handling', get: (s) => s.steeringSensitivity * 55 + s.suspensionStiffness * 14 + s.drift.countersteer * 10 - s.mass / 60, max: 110 },
  { name: 'Drift', get: driftRating, max: 115 },
  { name: 'Grip', get: (s) => s.grip * 100, max: 165 },
  { name: 'Braking', get: (s) => s.brakePower * 10, max: 170 },
  { name: 'Nitro', get: (s) => s.nitroCapacity * s.nitroPower * 0.6, max: 170 },
];
const engineLine = (s: VehicleSpec) => `${Math.round(s.enginePower * 1.36)} hp, ${Math.round(s.torque)} Nm, ${Math.round(s.mass).toLocaleString('en-US')} kg, ${s.rearDrive === 1 ? 'rear' : 'all'}-wheel drive`;
/** @param base what to compare with: the car now owned, or the car before an upgrade */
function specSheet(s: VehicleSpec, base = s): HTMLElement {
  return h('dl', { class: 'spec' }, SPEC_BARS.map((b) => {
    const v = b.get(s), was = b.get(base), d = Math.round(v) - Math.round(was), tone = !d ? '' : d > 0 ? 'up' : 'down', part = (n: number) => clamp(n / b.max, 0, 1).toFixed(3);
    return h('div', { class: tone }, h('dt', null, b.name), h('i', { style: `--v:${part(Math.min(v, was))};--n:${part(Math.max(v, was))}` }), h('dd', null, `${Math.round(v)}${b.unit ? ` ${b.unit}` : ''}`, d ? h('em', null, ` ${d > 0 ? '+' : '−'}${Math.abs(d)}`) : null));
  }));
}

let browsing: CarId | null = null, tried: { id: CarId; color: string } | null = null;
export function cars(g: GameApi): Screen {
  const id = browsing ?? g.save.car, car = CARS[id], owned = g.progress.owns(id), open = g.progress.carUnlocked(id), i = CAR_ORDER.indexOf(id);
  const mine = tunedSpec(CARS[g.save.car].spec, g.save.setups[g.save.car]), spec = tunedSpec(car.spec, g.save.setups[id]), other = id !== g.save.car, d = rating(spec) - rating(mine), short = car.price - g.save.credits;
  const look = (d: number) => { browsing = CAR_ORDER[(i + d + CAR_ORDER.length) % CAR_ORDER.length]; g.previewCar(browsing); g.sound('pick'); g.redraw(); };
  const back = () => { browsing = null; g.previewCar(g.save.car); g.go('main'); };
  // The colours it leaves the factory in. Trying one on is free; it stays only on a car you own.
  const set = g.save.setups[id], worn = tried?.id === id ? tried.color : set.visual.body;
  const colours = car.palette ? h('div', { class: 'swatches factory', role: 'group', 'aria-label': 'Factory colours' }, car.palette.map((c) => h('button', { class: 'swatch', style: `--c:${c}`, 'aria-label': c, 'aria-pressed': String(worn === c), 'data-key': `col${c}`, onclick: () => {
    if (owned) { set.visual.body = c; g.persist(); } else tried = { id, color: c };
    g.sound('pick'); g.previewCar(id, c); g.redraw();
  } }))) : null;
  const act = owned
    ? h('button', { class: 'go', 'data-first': true, 'data-key': 'act', onclick: () => { g.save.car = id; g.persist(); g.sound('pick'); g.toast(`${car.name} selected`); back(); } }, id === g.save.car ? 'Keep this car' : 'Select this car')
    : open
      ? h('button', { class: 'go', 'data-first': true, 'data-key': 'act', onclick: () => { if (g.progress.buyCar(id)) { if (tried?.id === id) { set.visual.body = tried.color; g.persist(); } g.sound('buy'); g.toast(`${car.name} is yours`); g.redraw(); } else { g.sound('deny'); g.toast(`You need ${money(car.price - g.save.credits)} more`); } } }, `Buy for ${money(car.price)}`)
      : h('button', { class: 'go locked', disabled: true }, `Unlocks at ${car.repRequired.toLocaleString('en-US')} rep`);
  return {
    back,
    el: h('section', { class: 'screen cars' }, header(g, 'Car select', back),
      h('button', { class: 'arrow prev', 'data-key': 'prev', 'aria-label': 'Previous car', onclick: () => look(-1) }, '‹'), h('button', { class: 'arrow next', 'data-key': 'next', 'aria-label': 'Next car', onclick: () => look(1) }, '›'),
      h('div', { class: 'car-sheet' }, h('div', { class: 'car-name' }, h('p', null, h('b', { class: `cls ${car.cls}` }, CLASS_NAMES[car.cls]), ` ${car.kind}`), h('h2', null, car.name), h('p', { class: 'lead' }, car.blurb), h('p', { class: 'engine' }, engineLine(spec)), colours), h('div', { class: 'compare' }, other ? h('p', null, `Compared with your ${CARS[g.save.car].name}`) : null, specSheet(spec, mine)),
        h('div', { class: 'car-act' }, h('div', { class: 'rating' }, String(rating(spec)), h('span', null, 'rating', other && d ? h('em', { class: d > 0 ? '' : 'worse' }, ` ${d > 0 ? '+' : '−'}${Math.abs(d)}`) : null)), act,
          !owned && (!open || short > 0) ? h('p', { class: 'short' }, open ? `${money(short)} short` : `You have ${g.save.rep.toLocaleString('en-US')} rep`) : null))),
  };
}

let tab: Bench = 'paint';
let draft: { visual: VisualTuning; buy: { key: string; name: string; price: number } | null } | null = null;
export function garage(g: GameApi): Screen {
  const id = g.save.car, set = g.save.setups[id], v = draft?.visual ?? set.visual, now = tunedSpec(CARS[id].spec, set);
  g.look(tab);
  const leave = (to: ScreenId) => { draft = null; g.previewVisual(null); g.go(to); };
  const paint = (patch: Partial<VisualTuning>) => { Object.assign(set.visual, patch); if (draft) Object.assign(draft.visual, patch); g.persist(); g.previewVisual(draft?.visual ?? null); };
  const swatches = (label: string, key: 'body' | 'rimColor' | 'neon', colors: string[]) => h('fieldset', null, h('legend', null, label), h('div', { class: 'swatches' },
    colors.map((c) => h('button', { class: `swatch${c ? '' : ' off'}`, style: c ? `--c:${c}` : undefined, 'aria-label': c || 'Off', 'aria-pressed': String(v[key] === c), 'data-key': `${key}${c}`, onclick: () => { paint({ [key]: c }); g.sound('pick'); g.redraw(); } })),
    h('label', { class: 'swatch custom', title: 'Pick any colour' }, h('input', { type: 'color', value: v[key] || '#38d6ff', 'aria-label': `Custom ${label.toLowerCase()}`, onchange: (e: Event) => { paint({ [key]: (e.target as HTMLInputElement).value }); g.redraw(); } }))));
  const slider = (label: string, key: 'lowering' | 'tint', low: string, high: string) => h('fieldset', null, h('legend', null, label), h('div', { class: 'range' }, h('span', null, low), h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: v[key], 'aria-label': label, 'data-key': key, onchange: (e: Event) => paint({ [key]: Number((e.target as HTMLInputElement).value) }) }), h('span', null, high)));
  const parts = (pid: VisualPart) => {
    const part = VISUAL_PARTS.find((p) => p.id === pid)!;
    return h('fieldset', null, h('legend', null, part.name), h('div', { class: 'options' }, part.options.map((o, i) => {
      const key = `${pid}:${i}`, own = set.owned.includes(key) || o.price === 0;
      return h('button', { class: 'option', 'aria-pressed': String(v[pid] === i), 'data-key': key, onclick: () => {
        g.sound('pick');
        if (own) { draft = null; paint({ [pid]: i }); }
        else { draft = { visual: { ...set.visual, [pid]: i }, buy: { key, name: o.name, price: o.price } }; g.previewVisual(draft.visual); }
        g.redraw();
      } }, h('span', null, o.name), h('span', { class: 'cost' }, set.visual[pid] === i ? 'Fitted' : own ? 'Owned' : money(o.price)));
    })));
  };
  const content: Record<Bench, () => HTMLElement[]> = {
    paint: () => [...(CARS[id].palette ? [swatches('Factory colours', 'body', CARS[id].palette!)] : []), swatches('Body colour', 'body', BODY_COLORS), swatches('Underglow', 'neon', NEON_COLORS), slider('Window tint', 'tint', 'Clear', 'Limo')],
    wheels: () => [parts('rim'), swatches('Rim colour', 'rimColor', RIM_COLORS)],
    body: () => (['spoiler', 'frontBumper', 'rearBumper', 'skirts', 'exhaust'] as VisualPart[]).map(parts),
    suspension: () => [slider('Ride height', 'lowering', 'Tall', 'Slammed'), h('p', { class: 'hint' }, 'A lower car rolls less and turns in harder, but feels every bump.'), ...stages(['suspension', 'brakes', 'tires'])],
    performance: () => stages(['engine', 'turbo', 'gearbox', 'nitro']),
    gearing: () => {
      const tops = gearTops(now), kmh = tops.map((t) => Math.round(t * 3.6)), most = kmh[kmh.length - 1];
      const ratio = (label: string, key: keyof GearTuning, low: string, high: string, hint: string) => h('fieldset', null, h('legend', null, label), h('div', { class: 'range' }, h('span', null, low), h('input', { type: 'range', min: GEARING[key][0], max: GEARING[key][1], step: 0.05, value: set.gearing[key], 'aria-label': label, 'data-key': `gear-${key}`, onchange: (e: Event) => { set.gearing[key] = Number((e.target as HTMLInputElement).value); g.persist(); g.redraw(); } }), h('span', null, high)), h('p', { class: 'hint' }, hint));
      return [
        ratio('Final drive', 'final', 'Top speed', 'Pull', 'Shortens or stretches every gear together.'),
        ratio('First gear', 'first', 'Long', 'Short', 'A long first gear spins the tyres less off the line.'),
        ...(CARS[id].spec.traction < 1 ? [ratio('Traction control', 'traction', 'Your foot', 'Electronics', 'Stops wheelspin for you and costs some power. A good right foot is quicker.')] : []),
        h('fieldset', null, h('legend', null, 'Where each gear runs out'), h('ol', { class: 'gears' }, kmh.map((v, i) => h('li', { style: `--v:${(v / most).toFixed(3)}` }, h('span', null, String(i + 1)), h('i', null), h('b', null, `${v} km/h`))))),
        h('button', { class: 'option', 'data-key': 'gear-reset', onclick: () => { Object.assign(set.gearing, { final: 1, first: 1, traction: 0 }); g.persist(); g.sound('pick'); g.redraw(); } }, h('span', null, 'Back to factory gearing')),
      ];
    },
  };
  const stages = (ids: PerfPart[]) => PERF_PARTS.filter((p) => ids.includes(p.id)).map((p) => {
      const stage = set.perf[p.id], price = partPrice(p.id, stage), after = price === null ? now : tunedSpec(CARS[id].spec, { ...set, perf: { ...set.perf, [p.id]: stage + 1 } });
      const sheet = () => el.querySelector('.spec')?.replaceWith(specSheet(after, now)), reset = () => el.querySelector('.spec')?.replaceWith(specSheet(now));
      return h('div', { class: 'perf', onpointerenter: sheet, onpointerleave: reset, onfocusin: sheet, onfocusout: reset }, h('div', null, h('h3', null, p.name), h('p', null, p.detail), price === null ? null : h('p', { class: 'gains' }, gains(now, after).map((s) => s.replaceAll(' ', '\u00a0')).join(', '))), h('div', { class: 'stages', 'aria-label': `Stage ${stage} of ${MAX_STAGE}` }, [1, 2, 3].map((n) => h('i', { class: n <= stage ? 'on' : '' }))),
        price === null ? h('span', { class: 'maxed' }, 'Maxed') : h('button', { class: 'buy', 'data-key': `perf-${p.id}`, onclick: () => { if (g.progress.buyStage(id, p.id)) { g.sound('buy'); g.toast(`${p.name} upgraded to stage ${stage + 1}`); g.redraw(); } else { g.sound('deny'); g.toast(`You need ${money(price - g.save.credits)} more`); } } }, money(price)));
    });
  const names: Record<Bench, string> = { paint: 'Paint', wheels: 'Wheels', body: 'Body', suspension: 'Suspension', performance: 'Performance', gearing: 'Gearing' };
  const buy = draft?.buy;
  const el = h('section', { class: 'screen garage' }, header(g, 'Garage', () => leave('main'), CARS[id].name),
    h('aside', { class: 'bench' },
      h('div', { class: 'tabs', role: 'tablist' }, (Object.keys(names) as Bench[]).map((t) => h('button', { role: 'tab', 'aria-selected': String(t === tab), 'data-key': `tab-${t}`, 'data-first': t === tab || undefined, onclick: () => { tab = t; g.look(t); draft = null; g.previewVisual(null); g.sound('pick'); g.redraw(); } }, names[t]))),
      h('div', { class: 'scroll bench-body' }, content[tab]()),
      buy ? h('div', { class: 'purchase' }, h('span', null, `${buy.name} (preview)`), h('button', { class: 'go', 'data-key': 'buy', onclick: () => {
        if (g.progress.buyVisual(id, buy.key, buy.price)) { Object.assign(set.visual, draft!.visual); draft = null; g.persist(); g.previewVisual(null); g.sound('buy'); g.toast(`${buy.name} fitted`); g.redraw(); }
        else { g.sound('deny'); g.toast(`You need ${money(buy.price - g.save.credits)} more`); }
      } }, `Buy for ${money(buy.price)}`)) : null,
      specSheet(draft ? tunedSpec(CARS[id].spec, { ...set, visual: draft.visual }) : now, now)));
  return { back: () => leave('main'), el };
}

export function career(g: GameApi): Screen {
  const back = () => g.go('main'), done = g.save.career, next = CAREER.findIndex((e) => !done.includes(e.id));
  const row = (e: CareerEvent, i: number) => {
    const state = done.includes(e.id) ? 'done' : i === next ? 'next' : 'locked';
    return h('li', { class: state }, h('time', null, e.time), h('button', { disabled: state === 'locked', 'data-first': state === 'next' || undefined, onclick: () => g.start({ ...e.config, careerEvent: e.id }) },
      h('div', null, h('h2', null, e.title), h('p', null, e.text)),
      h('div', { class: 'terms' }, h('span', null, `${MODES[e.config.mode].name}, ${TRACKS[e.config.track].name}`), h('span', { class: 'goal' }, e.goal.label), h('span', { class: 'pay' }, state === 'done' ? 'Done. Race again for regular pay' : `${money(e.credits)}, ${e.rep} rep`))));
  };
  return { back, el: h('section', { class: 'screen career' }, header(g, 'Career', back, 'One night, then overtime'), h('ol', { class: 'scroll shifts' }, CAREER.map(row))) };
}

export function challenges(g: GameApi): Screen {
  const back = () => g.go('main'), held = g.save.challenges, first = CHALLENGES.find((c) => held[c.id]?.medal !== 1) ?? CHALLENGES[0];
  const row = (c: Challenge) => {
    const mine = held[c.id], medal = mine?.medal ?? 0, owed = payFor(c, medal, 1).credits;
    return h('li', { class: `medal-${medal}` }, h('span', { class: 'medal', 'aria-label': medal ? `${MEDALS[medal]} medal` : 'No medal yet' }, disc(medal, medal > 0)),
      h('button', { 'data-first': c === first || undefined, onclick: () => g.start({ ...c.config, challenge: c.id }) },
        h('div', null, h('h2', null, c.title), h('p', null, c.text), mine ? h('p', { class: 'mine' }, `Your best: ${describe(c.metric, mine.best)}`) : null),
        h('div', { class: 'terms' }, h('span', null, `${MODES[c.config.mode].name}, ${TRACKS[c.config.track].name}, ${WEATHER[c.config.weather].toLowerCase()}`),
          h('ul', { class: 'goals' }, c.goals.map((goal, i) => h('li', { 'aria-label': MEDALS[i + 1] }, disc(i + 1, medal > 0 && medal <= i + 1), describe(c.metric, goal)))),
          c.top ? h('span', null, `Finish in the top ${c.top}`) : null,
          h('span', { class: 'pay' }, owed ? `${medal ? 'Still to earn' : 'Up to'} ${money(owed)}` : 'Done. Race again for regular pay'))));
  };
  return { back, el: h('section', { class: 'screen career challenges' }, header(g, 'Challenges', back, `${CHALLENGES.length} ways to prove it`), h('ol', { class: 'scroll shifts' }, CHALLENGES.map(row))) };
}

export function loading(config: RaceConfig): Screen {
  const tips = ['Hold gas and brake together at a standstill for a burnout. Warm tyres pull away harder; cooked ones do not.', 'On the start line, keep the needle in the green arc with short presses of the gas.', 'Hold the handbrake and steer in to drift. More lock, more angle.', 'Swing the wheel across while sliding to link one corner to the next.', 'Off the gas with the handbrake up, the car spins right round. Useful, once you mean it.', 'Drifting and checkpoints both refill your nitro.', 'Change direction without straightening up to raise the multiplier.', 'Drifting within a metre or so of the wall scores half as much again.', 'A bent front end costs you steering. Lift before you hit things.', 'Slipping past on the inside works best under braking.'];
  return { el: h('section', { class: 'screen loading' }, trackMap(config.track, 9), h('div', null, h('h1', null, TRACKS[config.track].name), h('p', null, `${MODES[config.mode].name}, ${WEATHER[config.weather].toLowerCase()}`)), h('p', { class: 'tip' }, tips[Math.floor(Math.random() * tips.length)])) };
}

export function pause(o: { where: string; music: Music; resume(): void; photo(): void; restart(): void; settings(): void; quit(): void; roaming: boolean }): Screen {
  const b = (sign: IconName, label: string, run: () => void, first = false) => iconButton(sign, label, run, first ? 'main' : '', { 'data-first': first || undefined });
  const player = musicPlayer(o.music);
  return { back: o.resume, song: player.update, el: h('section', { class: 'screen pause' }, h('div', null, h('h1', null, 'Paused'), h('p', null, o.where)), h('nav', { class: 'tiles', 'aria-label': 'Paused' }, b('play', 'Resume', o.resume, true), b('restart', o.roaming ? 'Start again' : 'Restart', o.restart), b('camera', 'Photo mode', o.photo), b('settings', 'Settings', o.settings), b('home', o.roaming ? 'Bank points and leave' : 'Main menu', o.quit)), player.el) };
}

const disc = (medal: number, on = true) => h('i', { class: `disc m${medal}${on ? '' : ' empty'}`, 'aria-hidden': 'true' });

export interface ResultsView {
  save: SaveData;
  /** Finishing order right now. */
  order(): Standing[];
  behind: string | null;
  restart(): void; replay(): void; garage(): void; menu(): void;
}

/** Everyone in the race, in order. Rows change in place while rivals are still out on the road. */
function board(order: () => Standing[], laps: number): { el: HTMLElement; update(): void } {
  const row = (r: Standing) => [String(r.position), r.name, r.car, ...(laps > 1 ? [isFinite(r.best) ? formatTime(r.best) : ''] : []), r.text];
  const names = ['pos', 'who', 'what', ...(laps > 1 ? ['lap'] : []), 'gap'], first = order();
  const cells = first.map((r) => row(r).map((text, i) => h('td', { class: names[i] }, text))), rows = first.map((r, i) => h('tr', { class: r.me ? 'me' : '', style: `--i:${i}` }, cells[i]));
  const head = h('tr', null, ['', 'Driver', 'Car', ...(laps > 1 ? ['Best lap'] : []), 'Time'].map((t, i) => h('th', { scope: 'col', class: names[i] }, t)));
  return {
    el: h('table', { class: 'board' }, h('thead', null, head), h('tbody', null, rows)),
    update: () => order().forEach((r, i) => {
      row(r).forEach((text, k) => { if (cells[i][k].textContent !== text) cells[i][k].textContent = text; });
      rows[i].classList.toggle('me', r.me);
    }),
  };
}

export function results(r: RaceResult, reward: Reward, o: ResultsView): Screen & { update(): void } {
  const { mode, careerEvent } = r.config, event = CAREER.find((e) => e.id === careerEvent), t = TRACKS[r.config.track];
  const challenge = CHALLENGES.find((c) => c.id === r.config.challenge), did = challenge ? reward.challenge : null, solo = mode === 'drift' || mode === 'timeattack';
  const title = r.failed ? 'Game over' : did ? (did.medal ? `${MEDALS[did.medal]} medal` : 'No medal') : solo ? (reward.medal ? `${MEDALS[reward.medal]} medal` : 'No medal') : r.won ? 'You won' : `Finished ${r.position}${['th', 'st', 'nd', 'rd'][r.position] ?? 'th'}`;
  const why = r.failed && { dropped: 'Your rival pulled 90 metres clear.', timeout: 'The clock ran out before the next checkpoint.', wrecked: 'The car took too much damage to go on.' }[r.failed];

  // What was being judged, and the three marks it was judged against.
  const marks = challenge && did ? { goals: challenge.goals.map((g) => describe(challenge.metric, g)), mine: describe(challenge.metric, did.value), medal: did.medal }
    : mode === 'drift' ? { goals: t.driftTargets.map((g) => `${g.toLocaleString('en-US')} points`), mine: `${r.driftScore.toLocaleString('en-US')} points`, medal: reward.medal }
      : mode === 'timeattack' ? { goals: t.medals.map((g) => `${formatTime(g)} lap`), mine: isFinite(r.bestLap) ? `${formatTime(r.bestLap)} lap` : 'No full lap', medal: reward.medal } : null;
  const outOfPlace = challenge?.top && !r.failed && r.position > challenge.top ? `, but only a top ${challenge.top} finish counts` : '';
  const verdict = why || [
    event ? (reward.careerPassed ? `${event.title}: goal met` : `${event.title}: ${event.goal.label.toLowerCase()} to pass`) : challenge ? `${challenge.title}: ${marks!.mine}${outOfPlace}` : marks ? `${t.name}: ${marks.mine}` : t.name,
    !marks && o.behind,
  ].filter(Boolean).join('. ');

  const fact = (k: string, v: string, fresh = false) => h('div', null, h('dt', null, k), h('dd', null, v, fresh ? h('em', null, 'New record') : null));
  const fresh = (name: string) => reward.records.includes(name), table = r.racers > 1 ? board(o.order, r.config.laps) : null;
  const facts = [
    mode === 'drift' ? fact('Best chain', Math.round(r.bestChain ?? 0).toLocaleString('en-US')) : !table || fresh('Battle time') ? fact('Time', formatTime(r.time), fresh('Battle time')) : null,
    isFinite(r.bestLap) && mode !== 'drift' ? fact(TRACKS[r.config.track].sprint ? 'Run' : 'Best lap', formatTime(r.bestLap), fresh('Best lap')) : null,
    r.driftScore && mode !== 'drift' ? fact('Drift points', r.driftScore.toLocaleString('en-US')) : mode === 'drift' ? fact('Score', r.driftScore.toLocaleString('en-US'), fresh('Drift score')) : null,
  ];

  const { xp, rep, credits } = o.save, level = levelFor(xp), from = xpForLevel(level), to = xpForLevel(level + 1), part = (v: number) => clamp((v - from) / (to - from), 0, 1).toFixed(3);
  const ahead = CAR_ORDER.find((id) => !o.save.cars.includes(id) && CARS[id].repRequired > rep);
  const notes = [
    did?.bonus && `Medal reward: ${money(did.bonus)}, included above`,
    did?.improved && 'Your best at this challenge',
    r.ghostLap && `New ghost to beat: ${formatTime(r.ghostLap)}`,
    ...reward.unlocked.map((id) => `${CARS[id].name} is now for sale in Car select`),
  ].filter((n): n is string => !!n);

  // After a passed shift the way on is the next one; otherwise another try.
  const onward = reward.careerPassed, button = (sign: IconName, label: string, run: () => void, main: boolean) => iconButton(sign, label, run, main ? 'main' : '', { 'data-first': main || undefined });
  const again = button('restart', 'Restart', o.restart, !onward), out = button(event ? 'moon' : challenge ? 'trophy' : 'home', event ? 'Career' : challenge ? 'Challenges' : 'Main menu', o.menu, onward);
  const rest = [button('replay', 'Replay', o.replay, false), button('garage', 'Garage', o.garage, false)], medal = did ? did.medal : solo ? reward.medal : 0;
  return {
    back: o.menu,
    update: () => table?.update(),
    el: h('section', { class: `screen results${r.failed ? ' lost' : r.won && !did ? ' won' : medal ? ` medal-${medal}` : ''}` },
      h('div', { class: 'verdict' }, h('h1', null, title), h('p', null, verdict)),
      h('div', { class: 'detail' }, table?.el, h('div', { class: 'counts' },
        marks ? h('ol', { class: 'ladder' }, marks.goals.map((g, i) => { const got = marks.medal > 0 && marks.medal <= i + 1; return h('li', { class: got ? 'got' : '' }, disc(i + 1, got), h('span', null, MEDALS[i + 1]), h('b', null, g)); })) : null,
        facts.some(Boolean) ? h('dl', { class: 'facts' }, facts) : null)),
      h('div', { class: 'gain' },
        h('dl', { class: 'reward' }, fact('Credits', `+${reward.credits.toLocaleString('en-US')}`), fact('Reputation', `+${reward.rep.toLocaleString('en-US')}`), fact('Balance', money(credits))),
        h('div', { class: 'level' }, h('b', null, `Level ${level}`), h('i', { style: `--from:${part(xp - reward.xp)};--p:${part(xp)}` }), h('span', null, reward.levelUp ? `+${reward.xp} xp, new level` : `+${reward.xp} xp, ${Math.ceil(to - xp).toLocaleString('en-US')} to level ${level + 1}`)),
        ahead ? h('p', { class: 'ahead' }, `${CARS[ahead].name} unlocks in ${(CARS[ahead].repRequired - rep).toLocaleString('en-US')} rep`) : null,
        notes.length ? h('ul', { class: 'notes' }, notes.map((n) => h('li', null, n))) : null),
      h('div', { class: 'actions tiles' }, onward ? [out, again, ...rest] : [again, ...rest, out])),
  };
}
