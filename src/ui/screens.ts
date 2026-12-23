import { clamp, formatTime } from '../core/math';
import type { CarId, GameSettings, ModeId, RaceConfig, TrackId, VisualTuning, WeatherId } from '../core/types';
import type { SaveData } from '../core/SaveManager';
import { CAR_ORDER, CARS } from '../data/cars';
import { CAREER, type CareerEvent } from '../data/career';
import { CHALLENGES, describe, payFor, type Challenge } from '../data/challenges';
import { BODY_COLORS, NEON_COLORS, PERF_PARTS, RIM_COLORS, VISUAL_PARTS, type VisualPart } from '../data/parts';
import { TRACK_ORDER, TRACKS } from '../data/tracks';
import { GHOST_MODES } from '../ghost/GhostRun';
import { levelFor, recordKey, xpForLevel, type ProgressionSystem, type RaceResult, type Reward } from '../garage/ProgressionSystem';
import { MAX_STAGE, partPrice, rating, tunedSpec } from '../garage/TuningSystem';
import { h, money } from './dom';
import { mapShape, trackMap } from './trackMap';
import type { Screen } from './UIManager';

export type ScreenId = 'main' | 'setup' | 'tracks' | 'cars' | 'garage' | 'career' | 'challenges' | 'settings';

/** What screens may ask the game to do. */
export interface GameApi {
  readonly save: SaveData;
  readonly progress: ProgressionSystem;
  go(id: ScreenId): void;
  /** Re-render the current screen after its data changed. */
  redraw(): void;
  persist(): void;
  start(config: RaceConfig): void;
  previewCar(id: CarId): void;
  previewVisual(v: VisualTuning | null): void;
  settingsChanged(): void;
  resetProgress(): void;
  /** Quickest ghost for these conditions. */
  ghostOf(track: TrackId, weather: WeatherId): { time: number; car: CarId } | null;
  toast(text: string): void;
  sound(kind: 'pick' | 'deny' | 'buy'): void;
}

export const MODES: Record<ModeId, { name: string; text: string }> = {
  circuit: { name: 'Circuit race', text: 'Laps against a full grid. First across the line wins.' },
  touge: { name: 'Touge battle', text: 'One rival. Pull 90 m clear or reach the finish first.' },
  drift: { name: 'Drift challenge', text: 'Two minutes to score. Link slides, stay close to the wall, keep it off the wall.' },
  timeattack: { name: 'Time attack', text: 'Alone against a clock that only checkpoints refill.' },
  freeroam: { name: 'Free roam', text: 'No clock, no rivals. In the city and the yard the barriers are gone.' },
};
const MODE_ORDER: ModeId[] = ['circuit', 'touge', 'drift', 'timeattack', 'freeroam'];
const WEATHER = { clear: 'Clear night', rain: 'Rain', fog: 'Fog' } as const, DIFFICULTY = { rookie: 'Rookie', pro: 'Pro', legend: 'Legend' } as const;
const MEDALS = ['None', 'Gold', 'Silver', 'Bronze'];

const wallet = (g: GameApi) => {
  const { save } = g, level = levelFor(save.xp), from = xpForLevel(level), to = xpForLevel(level + 1);
  return h('div', { class: 'wallet' },
    h('div', { class: 'credits' }, money(save.credits)),
    h('div', { class: 'rank' }, h('span', null, `Level ${level}`), h('i', { style: `--p:${((save.xp - from) / (to - from)).toFixed(3)}` }), h('span', null, `${save.rep.toLocaleString('en-US')} rep`)));
};
const header = (g: GameApi, title: string, back: () => void, note?: string) => h('header', { class: 'bar' },
  h('button', { class: 'back', onclick: () => { g.sound('pick'); back(); } }, 'Back'), h('div', null, h('h1', null, title), note ? h('p', null, note) : null), wallet(g));

/** A row whose value changes with a click, the arrow keys, or the two side buttons. */
function stepper<T>(label: string, options: readonly T[], value: T, name: (v: T) => string, set: (v: T) => void, key = label): HTMLElement {
  const move = (d: number) => set(options[(options.indexOf(value) + d + options.length) % options.length]);
  const main = h('button', { class: 'step-value', 'data-step': '', 'data-key': key, onclick: () => move(1), onstep: (e: Event) => move((e as CustomEvent<number>).detail) }, name(value));
  return h('div', { class: 'step' }, h('span', { class: 'label' }, label), h('button', { class: 'nudge', tabindex: -1, 'aria-label': `Previous ${label}`, onclick: () => move(-1) }, '‹'), main, h('button', { class: 'nudge', tabindex: -1, 'aria-label': `Next ${label}`, onclick: () => move(1) }, '›'));
}

export function mainMenu(g: GameApi): Screen {
  const entry = (label: string, note: string, run: () => void, first = false) => h('button', { class: 'menu-item', 'data-first': first || undefined, onclick: () => { g.sound('pick'); run(); } }, h('span', { class: 'name' }, label), h('span', { class: 'note' }, note));
  const next = CAREER.find((e) => !g.save.career.includes(e.id)), setMode = (mode: ModeId) => { g.save.race = normalise({ ...g.save.race, mode, careerEvent: undefined }); g.go('setup'); };
  const list = h('nav', { class: 'menu', 'aria-label': 'Main menu' },
    entry('START RACE', `${MODES[g.save.race.mode === 'drift' ? 'circuit' : g.save.race.mode].name}, ${TRACKS[g.save.race.track].name}`, () => (g.save.race.mode === 'drift' ? setMode('circuit') : g.go('setup')), true),
    entry('CAREER', next ? `Next: ${next.title}, ${next.time}` : 'Night complete', () => g.go('career')),
    entry('CHALLENGES', `${Object.values(g.save.challenges).filter((c) => c.medal).length} of ${CHALLENGES.length} with a medal`, () => g.go('challenges')),
    entry('DRIFT MODE', 'Two minutes, as sideways as you dare', () => setMode('drift')),
    entry('GARAGE', `Tune the ${CARS[g.save.car].name}`, () => g.go('garage')),
    entry('CAR SELECT', `${g.save.cars.length} of ${CAR_ORDER.length} owned`, () => g.go('cars')),
    entry('TRACK SELECT', 'Tokyo, the pass, the docks', () => g.go('tracks')),
    entry('SETTINGS', 'Graphics, sound, driving', () => g.go('settings')));
  // The lane marker slides to whichever item is active, like a car changing lanes.
  const marker = h('i', { class: 'marker' });
  const follow = (e: Event) => { const b = (e.target as Element).closest<HTMLElement>('.menu-item'); if (b) marker.style.transform = `translateY(${b.offsetTop}px)`; };
  list.prepend(marker);
  list.addEventListener('focusin', follow);
  list.addEventListener('pointerover', follow);
  return { el: h('section', { class: 'screen main' }, h('div', { class: 'title' }, h('h1', { class: 'logo' }, 'NIGHTSHIFT'), h('p', null, 'The city clocks out. You clock in.')), list, wallet(g)) };
}

/** Keep a race configuration valid when the mode or track changes. */
export function normalise(c: RaceConfig): RaceConfig {
  const n = { ...c };
  if (n.mode === 'touge') { n.opponents = 1; n.laps = 1; }
  if (n.mode === 'drift' || n.mode === 'timeattack' || n.mode === 'freeroam') n.opponents = 0;
  if (n.mode === 'drift' || n.mode === 'freeroam') n.laps = 1;
  if (n.mode === 'circuit') n.opponents = clamp(n.opponents || 4, 1, 5);
  return n;
}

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
          stepper('Mode', MODE_ORDER, c.mode, (m) => MODES[m].name, (mode) => set({ mode })),
          stepper('Track', TRACK_ORDER, c.track, (id) => TRACKS[id].name, (track) => set({ track })),
          stepper('Weather', ['clear', 'rain', 'fog'] as const, c.weather, (w) => WEATHER[w], (weather) => set({ weather })),
          c.mode === 'circuit' || c.mode === 'timeattack' ? stepper('Laps', [1, 2, 3, 5], c.laps, String, (laps) => set({ laps })) : null,
          c.mode === 'circuit' ? stepper('Rivals', [1, 2, 3, 4, 5], c.opponents, String, (opponents) => set({ opponents })) : null,
          c.mode === 'circuit' || c.mode === 'touge' ? stepper('Difficulty', ['rookie', 'pro', 'legend'] as const, c.difficulty, (d) => DIFFICULTY[d], (difficulty) => set({ difficulty })) : null,
          stepper('Car', g.save.cars, g.save.car, (id) => CARS[id].name, (id) => { g.save.car = id; g.previewCar(id); g.persist(); g.sound('pick'); g.redraw(); }),
          h('button', { class: 'go', 'data-first': true, 'data-key': 'go', onclick: () => g.start(normalise(c)) }, c.mode === 'freeroam' ? 'Start driving' : 'Start race')),
        h('div', { class: 'brief' }, trackMap(c.track), h('h2', null, t.name), h('p', { class: 'lead' }, t.blurb),
          h('dl', { class: 'facts' }, fact('Length', `${(shape.length / 1000).toFixed(2)} km`), fact('Best lap', formatTime(best)), c.mode === 'drift' ? fact('Best drift', drift ? drift.toLocaleString('en-US') : 'None yet') : fact('Climb', `${Math.round(shape.climb)} m`)),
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
        return h('button', { class: 'track-row', 'data-first': g.save.race.track === id || undefined, onclick: () => { g.sound('pick'); g.save.race = normalise({ ...g.save.race, track: id, weather: t.defaultWeather, laps: t.laps, careerEvent: undefined }); g.persist(); g.go('setup'); } },
          trackMap(id, 15), h('div', null, h('h2', null, t.name), h('p', { class: 'place-name' }, t.place), h('p', null, t.blurb)),
          h('dl', null, h('div', null, h('dt', null, 'Length'), h('dd', null, `${(mapShape(id).length / 1000).toFixed(2)} km`)), h('div', null, h('dt', null, 'Best lap'), h('dd', null, formatTime(g.save.records[recordKey(id, 'lap')])))));
      }))),
  };
}

const SPEC_BARS = [
  { name: 'Power', get: (s: ReturnType<typeof tunedSpec>) => s.enginePower * 1.36, max: 1000, unit: 'hp' },
  { name: 'Torque', get: (s: ReturnType<typeof tunedSpec>) => s.torque, max: 1000, unit: 'Nm' },
  { name: 'Top speed', get: (s: ReturnType<typeof tunedSpec>) => s.maxSpeed, max: 370, unit: 'km/h' },
  { name: 'Grip', get: (s: ReturnType<typeof tunedSpec>) => s.grip * 100, max: 165, unit: '' },
  { name: 'Braking', get: (s: ReturnType<typeof tunedSpec>) => s.brakePower * 10, max: 170, unit: '' },
  { name: 'Drift', get: (s: ReturnType<typeof tunedSpec>) => s.driftFactor * 100, max: 130, unit: '' },
  { name: 'Weight', get: (s: ReturnType<typeof tunedSpec>) => s.mass, max: 1900, unit: 'kg' },
];
function specSheet(g: GameApi, id: CarId, against?: ReturnType<typeof tunedSpec>): HTMLElement {
  const s = tunedSpec(CARS[id].spec, g.save.setups[id]);
  return h('dl', { class: 'spec' }, SPEC_BARS.map((b) => {
    const v = b.get(s), next = against ? b.get(against) : v, up = Math.round(next) - Math.round(v);
    return h('div', null, h('dt', null, b.name), h('i', { style: `--v:${clamp(v / b.max, 0, 1).toFixed(3)};--n:${clamp(Math.max(next, v) / b.max, 0, 1).toFixed(3)}` }), h('dd', null, `${Math.round(v)}${b.unit ? ` ${b.unit}` : ''}`, up ? h('em', null, ` ${up > 0 ? '+' : ''}${up}`) : null));
  }));
}

let browsing: CarId | null = null;
export function cars(g: GameApi): Screen {
  const id = browsing ?? g.save.car, car = CARS[id], owned = g.progress.owns(id), open = g.progress.carUnlocked(id), i = CAR_ORDER.indexOf(id);
  const look = (d: number) => { browsing = CAR_ORDER[(i + d + CAR_ORDER.length) % CAR_ORDER.length]; g.previewCar(browsing); g.sound('pick'); g.redraw(); };
  const back = () => { browsing = null; g.previewCar(g.save.car); g.go('main'); };
  const act = owned
    ? h('button', { class: 'go', 'data-first': true, 'data-key': 'act', onclick: () => { g.save.car = id; g.persist(); g.sound('pick'); g.toast(`${car.name} selected`); back(); } }, id === g.save.car ? 'Keep this car' : 'Select this car')
    : open
      ? h('button', { class: 'go', 'data-first': true, 'data-key': 'act', onclick: () => { if (g.progress.buyCar(id)) { g.sound('buy'); g.toast(`${car.name} is yours`); g.redraw(); } else { g.sound('deny'); g.toast(`You need ${money(car.price - g.save.credits)} more`); } } }, `Buy for ${money(car.price)}`)
      : h('button', { class: 'go locked', disabled: true }, `Unlocks at ${car.repRequired.toLocaleString('en-US')} rep`);
  return {
    back,
    el: h('section', { class: 'screen cars' }, header(g, 'Car select', back),
      h('button', { class: 'arrow prev', 'data-key': 'prev', 'aria-label': 'Previous car', onclick: () => look(-1) }, '‹'), h('button', { class: 'arrow next', 'data-key': 'next', 'aria-label': 'Next car', onclick: () => look(1) }, '›'),
      h('div', { class: 'car-sheet' }, h('div', { class: 'car-name' }, h('p', null, car.kind), h('h2', null, car.name), h('p', { class: 'lead' }, car.blurb)), specSheet(g, id),
        h('div', { class: 'car-act' }, h('div', { class: 'rating' }, String(rating(tunedSpec(car.spec, g.save.setups[id]))), h('span', null, 'rating')), act))),
  };
}

type Tab = 'paint' | 'body' | 'stance' | 'performance';
let tab: Tab = 'paint';
let draft: { visual: VisualTuning; buy: { key: string; name: string; price: number } | null } | null = null;
export function garage(g: GameApi): Screen {
  const id = g.save.car, set = g.save.setups[id], v = draft?.visual ?? set.visual;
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
  const content: Record<Tab, () => HTMLElement[]> = {
    paint: () => [swatches('Body colour', 'body', BODY_COLORS), swatches('Rim colour', 'rimColor', RIM_COLORS), swatches('Underglow', 'neon', NEON_COLORS)],
    body: () => (['rim', 'spoiler', 'frontBumper', 'rearBumper', 'exhaust'] as VisualPart[]).map(parts),
    stance: () => [slider('Ride height', 'lowering', 'Tall', 'Slammed'), slider('Window tint', 'tint', 'Clear', 'Limo'), h('p', { class: 'hint' }, 'A lower car rolls less and turns in harder, but feels every bump.')],
    performance: () => PERF_PARTS.map((p) => {
      const stage = set.perf[p.id], price = partPrice(p.id, stage), after = price === null ? undefined : tunedSpec(CARS[id].spec, { ...set, perf: { ...set.perf, [p.id]: stage + 1 } });
      const sheet = () => el.querySelector('.spec')?.replaceWith(specSheet(g, id, after)), reset = () => el.querySelector('.spec')?.replaceWith(specSheet(g, id));
      return h('div', { class: 'perf', onpointerenter: sheet, onpointerleave: reset, onfocusin: sheet, onfocusout: reset }, h('div', null, h('h3', null, p.name), h('p', null, p.detail)), h('div', { class: 'stages', 'aria-label': `Stage ${stage} of ${MAX_STAGE}` }, [1, 2, 3].map((n) => h('i', { class: n <= stage ? 'on' : '' }))),
        price === null ? h('span', { class: 'maxed' }, 'Maxed') : h('button', { class: 'buy', 'data-key': `perf-${p.id}`, onclick: () => { if (g.progress.buyStage(id, p.id)) { g.sound('buy'); g.toast(`${p.name} upgraded to stage ${stage + 1}`); g.redraw(); } else { g.sound('deny'); g.toast(`You need ${money(price - g.save.credits)} more`); } } }, money(price)));
    }),
  };
  const names: Record<Tab, string> = { paint: 'Paint', body: 'Body kit', stance: 'Stance', performance: 'Performance' };
  const buy = draft?.buy;
  const el = h('section', { class: 'screen garage' }, header(g, 'Garage', () => leave('main'), CARS[id].name),
    h('aside', { class: 'bench' },
      h('div', { class: 'tabs', role: 'tablist' }, (Object.keys(names) as Tab[]).map((t) => h('button', { role: 'tab', 'aria-selected': String(t === tab), 'data-key': `tab-${t}`, 'data-first': t === tab || undefined, onclick: () => { tab = t; draft = null; g.previewVisual(null); g.sound('pick'); g.redraw(); } }, names[t]))),
      h('div', { class: 'scroll bench-body' }, content[tab]()),
      buy ? h('div', { class: 'purchase' }, h('span', null, `${buy.name} (preview)`), h('button', { class: 'go', 'data-key': 'buy', onclick: () => {
        if (g.progress.buyVisual(id, buy.key, buy.price)) { Object.assign(set.visual, draft!.visual); draft = null; g.persist(); g.previewVisual(null); g.sound('buy'); g.toast(`${buy.name} fitted`); g.redraw(); }
        else { g.sound('deny'); g.toast(`You need ${money(buy.price - g.save.credits)} more`); }
      } }, `Buy for ${money(buy.price)}`)) : null,
      specSheet(g, id, draft ? tunedSpec(CARS[id].spec, { ...set, visual: draft.visual }) : undefined)));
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
  return { back, el: h('section', { class: 'screen career' }, header(g, 'Career', back, 'One night, nine shifts'), h('ol', { class: 'scroll shifts' }, CAREER.map(row))) };
}

export function challenges(g: GameApi): Screen {
  const back = () => g.go('main'), held = g.save.challenges, first = CHALLENGES.find((c) => held[c.id]?.medal !== 1) ?? CHALLENGES[0];
  const row = (c: Challenge) => {
    const mine = held[c.id], medal = mine?.medal ?? 0, owed = payFor(c, medal, 1).credits;
    return h('li', { class: `medal-${medal}` }, h('span', { class: 'medal' }, medal ? MEDALS[medal] : ''),
      h('button', { 'data-first': c === first || undefined, onclick: () => g.start({ ...c.config, challenge: c.id }) },
        h('div', null, h('h2', null, c.title), h('p', null, c.text), mine ? h('p', { class: 'mine' }, `Your best: ${describe(c.metric, mine.best)}`) : null),
        h('div', { class: 'terms' }, h('span', null, `${MODES[c.config.mode].name}, ${TRACKS[c.config.track].name}, ${WEATHER[c.config.weather].toLowerCase()}`),
          c.goals.map((goal, i) => h('span', { class: medal && medal <= i + 1 ? 'goal got' : 'goal' }, `${MEDALS[i + 1]}: ${describe(c.metric, goal)}`)),
          c.top ? h('span', null, `Finish in the top ${c.top}`) : null,
          h('span', { class: 'pay' }, owed ? `${medal ? 'Still to earn' : 'Up to'} ${money(owed)}` : 'Done. Race again for regular pay'))));
  };
  return { back, el: h('section', { class: 'screen career challenges' }, header(g, 'Challenges', back, 'Nine ways to prove it'), h('ol', { class: 'scroll shifts' }, CHALLENGES.map(row))) };
}

export function settings(g: GameApi, back: () => void, inRace = false): Screen {
  const s = g.save.settings;
  const set = (patch: Partial<GameSettings>) => { Object.assign(s, patch); g.persist(); g.settingsChanged(); g.sound('pick'); g.redraw(); };
  const volume = (label: string, key: 'master' | 'engine' | 'sfx' | 'music') => h('div', { class: 'step' }, h('span', { class: 'label' }, label), h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: s[key], 'aria-label': `${label} volume`, 'data-key': key, oninput: (e: Event) => { s[key] = Number((e.target as HTMLInputElement).value); g.settingsChanged(); }, onchange: () => { g.persist(); g.sound('pick'); } }));
  const onOff = (v: boolean) => (v ? 'On' : 'Off'), bool = [true, false] as const;
  const keys: [string, string][] = [['W / S', 'Gas / brake and reverse'], ['A / D', 'Steer'], ['Space', 'Handbrake'], ['Shift', 'Nitro'], ['C', 'Change camera'], ['R', 'Back to the road'], ['Esc', 'Pause']];
  let armed = false;
  const wipe = h('button', { class: 'plain danger', onclick: () => { if (armed) { g.resetProgress(); return; } armed = true; wipe.textContent = 'Press again to erase cars, credits and records'; } }, 'Reset progress');
  return {
    back,
    el: h('section', { class: 'screen settings' }, header(g, 'Settings', back),
      h('div', { class: 'cols' }, h('div', { class: 'panel scroll' },
        h('h2', null, 'Graphics'), stepper('Quality', ['low', 'medium', 'high', 'ultra'] as const, s.quality, (q) => q[0].toUpperCase() + q.slice(1), (quality) => set({ quality })),
        stepper('Auto-adjust', bool, s.autoQuality, onOff, (autoQuality) => set({ autoQuality })),
        h('p', { class: 'hint' }, inRace ? 'Scenery density and lamp lights change with the next race.' : 'Auto-adjust lowers quality while the frame rate is low, never above your choice.'),
        h('h2', null, 'Sound'), volume('Master', 'master'), volume('Engine', 'engine'), volume('Effects', 'sfx'), volume('Music', 'music'),
        h('h2', null, 'Driving'), stepper('Drift assist', bool, s.driftAssist, onOff, (driftAssist) => set({ driftAssist })),
        stepper('Damage', ['full', 'visual', 'off'] as const, s.damage, (d) => ({ full: 'Affects handling', visual: 'Looks only', off: 'Off' })[d], (damage) => set({ damage })),
        stepper('Best-lap ghost', bool, s.ghost, onOff, (ghost) => set({ ghost })),
        stepper('Camera shake', bool, s.cameraShake, onOff, (cameraShake) => set({ cameraShake })), inRace ? null : wipe),
      h('div', { class: 'brief' }, h('h2', null, 'Controls'), h('dl', { class: 'keys' }, keys.map(([k, t]) => h('div', null, h('dt', null, k), h('dd', null, t)))),
        h('p', { class: 'hint' }, 'Gamepad: triggers for gas and brake, A handbrake, RB nitro, Y camera, Back reset.')))),
  };
}

export function loading(config: RaceConfig): Screen {
  const tips = ['Tap the handbrake while turning to start a drift, then steer to choose the angle.', 'Drifting and checkpoints both refill your nitro.', 'Change direction without straightening up to raise the multiplier.', 'Drifting within a metre or so of the wall scores half as much again.', 'A bent front end costs you steering. Lift before you hit things.', 'Slipping past on the inside works best under braking.'];
  return { el: h('section', { class: 'screen loading' }, trackMap(config.track, 9), h('div', null, h('h1', null, TRACKS[config.track].name), h('p', null, `${MODES[config.mode].name}, ${WEATHER[config.weather].toLowerCase()}`)), h('p', { class: 'tip' }, tips[Math.floor(Math.random() * tips.length)])) };
}

export function pause(o: { resume(): void; photo(): void; restart(): void; settings(): void; quit(): void; roaming: boolean }): Screen {
  const b = (label: string, run: () => void, first = false) => h('button', { class: 'menu-item', 'data-first': first || undefined, onclick: run }, h('span', { class: 'name' }, label));
  return { back: o.resume, el: h('section', { class: 'screen pause' }, h('h1', null, 'Paused'), h('nav', { class: 'menu' }, b('RESUME', o.resume, true), b(o.roaming ? 'START AGAIN' : 'RESTART', o.restart), b('PHOTO MODE', o.photo), b('SETTINGS', o.settings), b(o.roaming ? 'BANK POINTS AND LEAVE' : 'MAIN MENU', o.quit))) };
}

export function results(r: RaceResult, reward: Reward, o: { restart(): void; replay(): void; garage(): void; menu(): void }): Screen {
  const { mode, careerEvent } = r.config, event = CAREER.find((e) => e.id === careerEvent);
  const challenge = CHALLENGES.find((c) => c.id === r.config.challenge), did = challenge ? reward.challenge : null;
  const title = r.failed ? 'Game over' : did ? (did.medal ? `${MEDALS[did.medal]} medal` : 'No medal') : mode === 'drift' || mode === 'timeattack' ? (reward.medal ? `${MEDALS[reward.medal]} medal` : 'Shift complete') : r.won ? 'You won' : `Finished ${r.position}${['th', 'st', 'nd', 'rd'][r.position] ?? 'th'}`;
  const why = r.failed && { dropped: 'Your rival pulled 90 metres clear.', timeout: 'The clock ran out before the next checkpoint.', wrecked: 'The car took too much damage to go on.' }[r.failed];
  const judged = challenge && did ? `${challenge.title}: ${describe(challenge.metric, did.value)}${challenge.top && r.position > challenge.top ? `, but only a top ${challenge.top} finish counts` : did.medal === 1 ? '' : `. ${MEDALS[(did.medal || 4) - 1]} needs ${describe(challenge.metric, challenge.goals[(did.medal || 4) - 2])}`}` : null;
  const fact = (k: string, v: string, fresh = false) => h('div', { class: fresh ? 'fresh' : '' }, h('dt', null, k), h('dd', null, v, fresh ? h('em', null, 'New record') : null));
  return {
    back: o.menu,
    el: h('section', { class: `screen results ${r.failed ? 'lost' : (did ? did.medal === 1 : r.won || reward.medal === 1) ? 'won' : ''}` },
      h('div', { class: 'verdict' }, h('h1', null, title), h('p', null, why || judged || (event ? (reward.careerPassed ? `${event.title}: goal met` : `${event.title}: ${event.goal.label.toLowerCase()} to pass`) : TRACKS[r.config.track].name))),
      h('dl', { class: 'facts' },
        r.racers > 1 ? fact('Position', `${r.position} of ${r.racers}`) : null, fact('Time', formatTime(r.time)),
        fact('Best lap', isFinite(r.bestLap) ? formatTime(r.bestLap) : 'No full lap', reward.records.includes('Best lap')), fact('Drift points', r.driftScore.toLocaleString('en-US'), reward.records.includes('Drift score'))),
      h('dl', { class: 'reward' }, fact('Credits', `+${reward.credits.toLocaleString('en-US')}`), fact('Reputation', `+${reward.rep}`), fact('Experience', `+${reward.xp}`)),
      did?.bonus ? h('p', { class: 'note' }, `Medal reward: ${money(did.bonus)}, included above`) : null,
      did?.improved ? h('p', { class: 'note' }, `Your best at this challenge: ${describe(challenge!.metric, did.best)}`) : null,
      r.ghostLap ? h('p', { class: 'note' }, `New ghost to beat: ${formatTime(r.ghostLap)}`) : null,
      reward.levelUp ? h('p', { class: 'note' }, `Level ${reward.levelUp} reached`) : null,
      reward.unlocked.map((id) => h('p', { class: 'note' }, `${CARS[id].name} is now for sale in Car select`)),
      h('div', { class: 'actions' }, h('button', { class: 'go', 'data-first': true, onclick: o.restart }, 'RESTART'), h('button', { class: 'plain', onclick: o.replay }, 'REPLAY'), h('button', { class: 'plain', onclick: o.garage }, 'GARAGE'), h('button', { class: 'plain', onclick: o.menu }, event ? 'CAREER' : challenge ? 'CHALLENGES' : 'MAIN MENU'))),
  };
}
