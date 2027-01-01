import type { TimeId } from '../core/types';
import type { PhotoCamera } from '../photo/PhotoCamera';
import { DISTANCE, FOV, TILT } from '../photo/PhotoCamera';
import type { WeatherId } from '../core/types';
import { h } from './dom';
import { iconButton, type IconName } from './icons';
import type { Screen } from './UIManager';

export type Tone = 'natural' | 'warm' | 'cold' | 'mono';
export interface PhotoLook { time: TimeId; weather: WeatherId; brightness: number; glow: number; speed: number; lights: boolean; tone: Tone }
export const plainLook = (weather: WeatherId, time: TimeId = 'midnight'): PhotoLook => ({ time, weather, brightness: 1, glow: 1, speed: 0, lights: true, tone: 'natural' });

export interface PhotoScreen extends Screen { /** Bring the controls back after hiding them. */ reveal(): void; update(): void }
type Tab = 'camera' | 'scene' | 'light';

export function photoScreen(o: {
  camera: PhotoCamera; look: PhotoLook; touch: boolean;
  /** Bloom, speed blur and colour need buffers that a few old devices lack. */
  effects: boolean;
  changed(): void; save(): void; pick(): void; exit(): void; toast(text: string): void;
}): PhotoScreen {
  const { camera, look } = o, syncs: (() => void)[] = [];
  const sync = () => syncs.forEach((f) => f());
  const act = (run: () => void) => () => { run(); o.pick(); sync(); };

  const slider = (label: string, min: number, max: number, get: () => number, set: (v: number) => void, show: (v: number) => string) => {
    const step = (max - min) / 40, put = (v: number) => { set(Math.min(max, Math.max(min, v))); sync(); };
    const input = h('input', { type: 'range', min, max, step: 'any', 'aria-label': label, 'data-step': '', oninput: () => put(Number(input.value)),
      onkeydown: (e: KeyboardEvent) => { const way = e.code === 'ArrowRight' ? 1 : e.code === 'ArrowLeft' ? -1 : 0; if (way) { e.preventDefault(); put(get() + way * step); } },
      onstep: (e: CustomEvent<number>) => put(get() + e.detail * step) });
    const value = h('output', null);
    syncs.push(() => {
      const v = get(), text = show(v);
      if (Number(input.value) !== v) input.value = String(v);
      if (value.textContent !== text) { value.textContent = text; input.setAttribute('aria-valuetext', text); }
    });
    return h('label', { class: 'photo-slider' }, h('span', null, label), input, value);
  };
  const choice = <T extends string>(label: string, options: [T, string][], get: () => T, set: (v: T) => void) => {
    const buttons = options.map(([id, name]) => h('button', { onclick: act(() => { set(id); o.changed(); }) }, name));
    syncs.push(() => buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(options[i][0] === get()))));
    return h('div', { class: 'photo-choice', role: 'group', 'aria-label': label }, h('span', null, label), h('div', { class: 'replay-views' }, buttons));
  };
  const percent = (v: number) => `${Math.round(v * 100)}%`;
  const live = (key: 'brightness' | 'glow' | 'speed') => (v: number) => { look[key] = v; o.changed(); };

  // Distance runs on a log scale: a step near the car is as noticeable as one far away.
  const span = Math.log(DISTANCE[1] / DISTANCE[0]);
  const groups: Record<Tab, HTMLElement> = {
    camera: h('div', { class: 'photo-group' },
      slider('Distance', 0, 1, () => Math.log(camera.distance / DISTANCE[0]) / span, (v) => { camera.distance = DISTANCE[0] * Math.exp(v * span); }, () => `${camera.distance.toFixed(1)} m`),
      slider('Lens', FOV[0], FOV[1], () => camera.fov, (v) => { camera.fov = v; }, (v) => `${Math.round(v)}°`),
      slider('Tilt', -TILT, TILT, () => camera.tilt, (v) => { camera.tilt = Math.abs(v) < 0.8 ? 0 : v; }, (v) => `${Math.round(v)}°`),
      h('button', { class: 'plain', onclick: act(() => camera.reset()) }, 'Reset view')),
    scene: h('div', { class: 'photo-group' },
      choice('Time', [['dusk', 'Dusk'], ['midnight', 'Midnight'], ['predawn', 'Before dawn']], () => look.time, (v) => { look.time = v; }),
      choice('Weather', [['clear', 'Clear'], ['rain', 'Rain'], ['fog', 'Fog']], () => look.weather, (v) => { look.weather = v; })),
    light: h('div', { class: 'photo-group' },
      slider('Brightness', 0.4, 2, () => look.brightness, live('brightness'), percent),
      o.effects ? slider('Glow', 0, 2.5, () => look.glow, live('glow'), percent) : null,
      o.effects ? slider('Speed blur', 0, 1, () => look.speed, live('speed'), percent) : null,
      choice('Headlights', [['on', 'On'], ['off', 'Off']], () => (look.lights ? 'on' : 'off'), (v) => { look.lights = v === 'on'; }),
      o.effects ? choice('Colour', [['natural', 'Natural'], ['warm', 'Warm'], ['cold', 'Cold'], ['mono', 'Mono']], () => look.tone, (v) => { look.tone = v; }) : null),
  };
  let tab: Tab = 'camera', hidden = false, woke = false;
  const names: [Tab, IconName, string][] = [['camera', 'camera', 'Camera'], ['scene', 'moon', 'Scene'], ['light', 'sun', 'Light']];
  const tabs = names.map(([id, sign, name]) => iconButton(sign, name, act(() => { tab = id; }), '', { 'data-first': id === tab || undefined }));
  syncs.push(() => names.forEach(([id], i) => { tabs[i].setAttribute('aria-pressed', String(id === tab)); groups[id].hidden = id !== tab; }));

  const hide = () => {
    if (hidden) { reveal(); return; }
    hidden = true;
    el.classList.add('bare');
    (document.activeElement as HTMLElement | null)?.blur();
    o.pick();
    o.toast(o.touch ? 'Tap the picture to bring the controls back' : 'Press H or click to bring the controls back');
  };
  const reveal = () => {
    if (!hidden) return;
    hidden = false;
    el.classList.remove('bare');
    tabs[0].focus({ preventScroll: true, focusVisible: false } as FocusOptions);
  };
  const el = h('section', { class: 'screen replay photo' },
    h('p', { class: 'replay-tag' }, 'Photo mode', h('small', null, o.touch ? 'Drag to look around, two fingers to move and zoom' : 'Drag to look around, right-drag or WASD to move, Q and E for height, wheel for distance')),
    h('div', { class: 'replay-bar' }, Object.values(groups),
      h('div', { class: 'replay-row' }, h('div', { class: 'replay-views photo-tabs', role: 'group', 'aria-label': 'Settings' }, tabs),
        iconButton('save', 'Save photo', () => o.save(), 'main'), iconButton('hide', 'Hide controls', hide), iconButton('back', 'Back', o.exit))));
  sync();
  return {
    el, reveal, update: sync,
    // Escape and B first bring hidden controls back; only then do they leave.
    back: () => { if (hidden || woke) reveal(); else o.exit(); },
    wake: () => { if (!hidden) return; reveal(); woke = true; queueMicrotask(() => { woke = false; }); },
    keys: { KeyH: hide, KeyP: () => o.save() },
  };
}
