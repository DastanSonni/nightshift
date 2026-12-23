import type { GameSettings, GraphicsSettings, KeyAction } from '../core/types';
import { CAMERA_MODES, CAMERA_NAMES } from '../core/CameraController';
import { DEFAULT_KEYS, keyName, KEY_ORDER, RESERVED } from '../core/keys';
import { AUTO_GRAPHICS } from '../data/quality';
import { h } from './dom';
import { musicPlayer } from './musicPlayer';
import { DIFFICULTY, header, stepper, type GameApi } from './screens';
import type { Screen } from './UIManager';

type Tab = 'graphics' | 'audio' | 'controls' | 'gameplay';
const TABS: Record<Tab, string> = { graphics: 'Graphics', audio: 'Audio', controls: 'Controls', gameplay: 'Gameplay' };
let tab: Tab = 'graphics';

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const yes = [true, false] as const, onOff = (v: boolean) => (v ? 'On' : 'Off');

export function settings(g: GameApi, back: () => void, inRace = false): Screen {
  const s = g.save.settings;
  let stop = () => {};
  const changed = () => { g.persist(); g.settingsChanged(); g.sound('pick'); g.redraw(); };
  const set = (patch: Partial<GameSettings>) => { Object.assign(s, patch); changed(); };
  const effect = <K extends keyof GraphicsSettings>(label: string, key: K, options: readonly GraphicsSettings[K][]) => stepper(label, options, s.graphics[key], (v) => (v === 'auto' ? 'As preset' : cap(String(v))), (v) => set({ graphics: { ...s.graphics, [key]: v } }));
  const slider = (label: string, value: number, [min, max, step]: [number, number, number], put: (v: number) => void, name: (v: number) => string, live = true) => {
    const out = h('span', { class: 'amount' }, name(value));
    return h('div', { class: 'step slide' }, h('span', { class: 'label' }, label), h('input', { type: 'range', min, max, step, value, 'aria-label': label, 'data-key': label,
      oninput: (e: Event) => { const v = Number((e.target as HTMLInputElement).value); out.textContent = name(v); if (live) { put(v); g.settingsChanged(); } },
      onchange: (e: Event) => { put(Number((e.target as HTMLInputElement).value)); g.persist(); g.settingsChanged(); g.sound('pick'); } }), out);
  };
  const percent = (v: number) => `${Math.round(v * 100)}%`;
  const volume = (label: string, key: 'master' | 'engine' | 'sfx' | 'music') => slider(label, s[key], [0, 1, 0.05], (v) => { s[key] = v; }, percent);

  const player = tab === 'audio' ? musicPlayer(g.music, true) : null;
  const custom = JSON.stringify(s.graphics) !== JSON.stringify(AUTO_GRAPHICS);

  /** Wait for one key press and give it to an action; whoever had that key takes the old one. */
  const bind = (id: KeyAction, button: HTMLElement) => {
    stop();
    const was = button.textContent;
    button.textContent = 'Press a key';
    button.classList.add('waiting');
    const listen = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      stop();
      if (e.code === 'Escape') return;
      if (RESERVED.has(e.code)) { g.sound('deny'); g.toast(`${keyName(e.code)} is always taken`); return; }
      const keys = { ...s.keys }, other = KEY_ORDER.find((k) => k.id !== id && keys[k.id] === e.code);
      if (other) keys[other.id] = keys[id];
      keys[id] = e.code;
      set({ keys });
    };
    addEventListener('keydown', listen, true);
    stop = () => { removeEventListener('keydown', listen, true); button.textContent = was; button.classList.remove('waiting'); stop = () => {}; };
  };

  let armed = false;
  const wipe = h('button', { class: 'plain danger', 'data-key': 'wipe', onclick: () => { if (armed) { g.resetProgress(); return; } armed = true; wipe.textContent = 'Press again to erase cars, credits and records'; } }, 'Reset progress');

  const content: Record<Tab, () => { left: (HTMLElement | null)[]; right: (HTMLElement | null)[] }> = {
    graphics: () => ({
      left: [
        stepper('Quality preset', ['low', 'medium', 'high', 'ultra'] as const, s.quality, cap, (quality) => set({ quality })),
        stepper('Adapt to frame rate', yes, s.autoQuality, onOff, (autoQuality) => set({ autoQuality })),
        slider('Resolution scale', s.graphics.resolution, [0.5, 1.5, 0.05], (resolution) => { s.graphics = { ...s.graphics, resolution }; }, percent, false),
        effect('Shadows', 'shadows', ['auto', 'off', 'low', 'high']), effect('Bloom', 'bloom', ['auto', 'off', 'on']), effect('Reflections', 'reflections', ['auto', 'off', 'low', 'high']),
        effect('Rain', 'rain', ['auto', 'light', 'medium', 'dense']), effect('Particles', 'particles', ['auto', 'low', 'medium', 'high']), effect('Ambient effects', 'ambient', ['auto', 'off', 'on']),
        effect('Anti-aliasing', 'antialias', ['auto', 'off', '2x', '4x']), effect('Motion effects', 'motion', ['auto', 'off', 'on']),
        stepper('Show frame rate', yes, s.showFps, onOff, (showFps) => set({ showFps })),
        custom ? h('button', { class: 'plain', 'data-key': 'as-preset', onclick: () => set({ graphics: { ...AUTO_GRAPHICS } }) }, 'Everything as preset') : null,
      ],
      right: [
        h('h2', null, 'Your graphics card'), h('p', { class: 'lead' }, g.gpu),
        /intel|uhd|iris|radeon\(tm\) graphics/i.test(g.gpu) ? h('p', { class: 'hint' }, 'This is the chip built into the processor. If the computer also has a separate card, open Windows Settings, System, Display, Graphics, and set your browser to High performance. Restart the browser after that.') : null,
        h('p', { class: 'hint' }, 'Adapt to frame rate first lowers sharpness in small steps, then the preset, and brings both back when there is room. It never goes above your choice.'),
        inRace ? h('p', { class: 'hint' }, 'Shadows, particles and scenery density change with the next race.') : null,
      ],
    }),
    audio: () => ({
      left: [
        volume('Master', 'master'), volume('Music', 'music'), volume('Engine', 'engine'), volume('Effects', 'sfx'),
        stepper('Mute everything', yes, s.mute, onOff, (mute) => set({ mute })),
      ],
      right: [player!.el, h('p', { class: 'hint' }, 'All songs were written for this game and are played live by its own synthesiser. Next song on the road: ', h('b', null, keyName(s.keys.music)), '.')],
    }),
    controls: () => ({
      left: [
        slider('Steering sensitivity', s.steerSensitivity, [0.5, 1.5, 0.05], (v) => { s.steerSensitivity = v; }, percent), slider('Camera sensitivity', s.cameraSensitivity, [0.5, 1.5, 0.05], (v) => { s.cameraSensitivity = v; }, percent),
        stepper('Gamepad', yes, s.gamepad, onOff, (gamepad) => set({ gamepad })), s.gamepad ? stepper('Vibration', yes, s.vibration, onOff, (vibration) => set({ vibration })) : null,
        h('p', { class: 'hint' }, 'Gamepad: triggers for gas and brake, A handbrake, RB nitro, Y camera, Back returns to the road, Start pauses.'),
        h('p', { class: 'hint' }, 'Drifting: hold the handbrake and steer in. More lock, more angle. Steer the other way to swing across; let go to grip again. Handbrake without gas spins the car round.'),
      ],
      right: [
        h('h2', null, 'Keyboard'),
        h('div', { class: 'binds' }, KEY_ORDER.map(({ id, name }) => h('div', null, h('span', null, name), h('button', { class: 'bind', 'data-key': `key-${id}`, 'aria-label': `${name}: ${keyName(s.keys[id])}. Change`, onclick: (e: MouseEvent) => bind(id, e.currentTarget as HTMLElement) }, keyName(s.keys[id]))))),
        h('p', { class: 'hint' }, 'Arrow keys always drive as well. Esc and P pause.'),
        JSON.stringify(s.keys) !== JSON.stringify(DEFAULT_KEYS) ? h('button', { class: 'plain', 'data-key': 'keys-default', onclick: () => set({ keys: { ...DEFAULT_KEYS } }) }, 'Standard keys') : null,
      ],
    }),
    gameplay: () => ({
      left: [
        stepper('Camera', CAMERA_MODES, g.save.camera, (c) => CAMERA_NAMES[c], (c) => { g.save.camera = c; changed(); }),
        stepper('Units', ['kmh', 'mph'] as const, s.units, (u) => (u === 'kmh' ? 'km/h' : 'mph'), (units) => set({ units })),
        inRace ? null : stepper('Difficulty', ['rookie', 'pro', 'legend'] as const, g.save.race.difficulty, (d) => DIFFICULTY[d], (difficulty) => { g.save.race = { ...g.save.race, difficulty }; changed(); }),
        stepper('Drift assist', yes, s.driftAssist, onOff, (driftAssist) => set({ driftAssist })),
        stepper('Damage', ['full', 'visual', 'off'] as const, s.damage, (d) => ({ full: 'Affects handling', visual: 'Looks only', off: 'Off' })[d], (damage) => set({ damage })),
        stepper('Best-lap ghost', yes, s.ghost, onOff, (ghost) => set({ ghost })),
        stepper('Camera shake', yes, s.cameraShake, onOff, (cameraShake) => set({ cameraShake })), inRace ? null : wipe,
      ],
      right: [h('p', { class: 'hint' }, 'Difficulty sets how close to the limit your rivals drive.'), h('p', { class: 'hint' }, 'Drift assist holds the angle your steering asks for. Without it you catch every slide yourself.')],
    }),
  };
  const { left, right } = content[tab]();
  return {
    back, dispose: () => stop(), song: () => player?.update(),
    el: h('section', { class: 'screen settings' }, header(g, 'Settings', back),
      h('div', { class: 'tabs', role: 'tablist' }, (Object.keys(TABS) as Tab[]).map((t) => h('button', { role: 'tab', 'aria-selected': String(t === tab), 'data-key': `tab-${t}`, 'data-first': t === tab || undefined, onclick: () => { tab = t; g.sound('pick'); g.redraw(); } }, TABS[t]))),
      h('div', { class: 'cols' }, h('div', { class: 'panel scroll' }, left), h('div', { class: 'brief' }, right))),
  };
}
