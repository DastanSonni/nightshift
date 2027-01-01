import { REPLAY_VIEW_NAMES, REPLAY_VIEWS, type ReplayCamera, type ReplayView } from '../replay/ReplayCamera';
import { SPEEDS, type ReplayPlayer } from '../replay/ReplayPlayer';
import { h } from './dom';
import { iconButton, relabel, type IconName } from './icons';
import type { Screen } from './UIManager';

export interface ReplayScreen extends Screen { update(dt: number): void }
/** Seconds without input before the controls fade from the picture. */
const IDLE = 3;
const JUMP = 5;
const VIEW_ICONS: Record<ReplayView, IconName> = { cinematic: 'film', chase: 'car', side: 'side', top: 'top' };
const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

export function replayScreen(o: {
  player: ReplayPlayer; camera: ReplayCamera; names: string[];
  watching(): number; watch(car: number): void; pick(): void; exit(): void;
}): ReplayScreen {
  const { player, camera } = o;
  let idle = 0;
  const act = (run: () => void) => () => { run(); o.pick(); sync(); };
  const toggle = act(() => player.toggle());
  const nextSpeed = act(() => { player.speed = SPEEDS[(SPEEDS.indexOf(player.speed as 1) + 1) % SPEEDS.length]; });
  const nextCar = act(() => o.watch((o.watching() + 1) % o.names.length));
  const nextView = act(() => { camera.cycle(); });

  const play = iconButton('pause', 'Pause', toggle, 'main', { 'data-first': true });
  const slow = iconButton('clock', 'Normal speed', nextSpeed);
  const car = iconButton('flag', '', nextCar);
  const views = REPLAY_VIEWS.map((v) => iconButton(VIEW_ICONS[v], REPLAY_VIEW_NAMES[v], act(() => { camera.view = v; })));
  const time = h('output', { class: 'replay-time' });
  const seek = h('input', {
    type: 'range', min: 0, max: player.duration, step: 0.01, 'aria-label': 'Replay position', 'data-step': '',
    oninput: () => { player.seek(Number(seek.value)); sync(); },
    onkeydown: (e: KeyboardEvent) => {
      const way = e.code === 'ArrowRight' ? 1 : e.code === 'ArrowLeft' ? -1 : 0;
      if (way) { e.preventDefault(); jump(way); }
    },
    onstep: (e: CustomEvent<number>) => jump(e.detail),
  });
  const jump = (way: number) => { player.seek(player.time + way * JUMP); sync(); };

  const text = (el: HTMLElement, s: string) => { if (el.textContent !== s) el.textContent = s; };
  function sync(): void {
    if (player.playing) relabel(play, 'pause', 'Pause'); else relabel(play, 'play', 'Play');
    relabel(slow, 'clock', player.speed === 1 ? 'Normal speed' : `Slow motion ${player.speed}x`);
    slow.setAttribute('aria-pressed', String(player.speed !== 1));
    relabel(car, 'flag', `Watching ${o.names[o.watching()]}`);
    views.forEach((b, i) => b.setAttribute('aria-pressed', String(REPLAY_VIEWS[i] === camera.view)));
    seek.value = String(player.time);
    seek.setAttribute('aria-valuetext', clock(player.time));
    text(time, `${clock(player.time)} / ${clock(player.duration)}`);
  }

  const el = h('section', { class: 'screen replay' },
    h('p', { class: 'replay-tag' }, 'Replay'),
    h('div', { class: 'replay-bar' },
      h('div', { class: 'replay-seek' }, seek, time),
      h('div', { class: 'replay-row' }, play, slow, h('div', { class: 'replay-views', role: 'group', 'aria-label': 'Camera' }, views),
        o.names.length > 1 ? car : null, iconButton('back', 'Back', o.exit))));
  // A tap that brings the controls back must not also press whatever was hidden under the finger.
  let swallow = false;
  const wake = (e?: Event) => {
    if (e?.type === 'pointerdown') swallow = el.classList.contains('idle');
    idle = 0;
    el.classList.remove('idle');
  };
  el.addEventListener('click', (e) => { if (swallow && e.detail > 0) { e.preventDefault(); e.stopPropagation(); } swallow = false; }, true);
  const WAKE = ['pointermove', 'pointerdown', 'keydown'] as const;
  for (const type of WAKE) addEventListener(type, wake, true);
  sync();
  return {
    el, back: o.exit,
    keys: { KeyC: nextView, KeyX: nextSpeed, ...(o.names.length > 1 ? { KeyV: nextCar } : {}) },
    wake,
    dispose: () => { for (const type of WAKE) removeEventListener(type, wake, true); },
    update(dt) {
      idle = player.playing ? idle + dt : 0;
      el.classList.toggle('idle', idle > IDLE);
      sync();
    },
  };
}
