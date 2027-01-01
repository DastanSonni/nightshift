import { h, svg } from './dom';

const ENTER = 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5', LEAVE = 'M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5';
/** Chromium only: lets Esc reach the game in full screen, so it still pauses. Holding Esc leaves. */
type KeyboardLock = { keyboard?: { lock(keys: string[]): Promise<void> } };

/** The button in the corner of every screen, or null where the browser has no full screen, as on an iPhone. */
export function fullscreenButton(): HTMLButtonElement | null {
  if (!document.fullscreenEnabled) return null;
  const icon = svg(`<svg viewBox="0 0 24 24"><path d="${ENTER}"/></svg>`);
  const toggle = async () => {
    // In a race Space is the handbrake: it must not press this button again.
    el.blur();
    try {
      if (document.fullscreenElement) { await document.exitFullscreen(); return; }
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
      await (navigator as KeyboardLock).keyboard?.lock(['Escape']);
    } catch { /* The browser said no: the game goes on as it was. */ }
  };
  // Without the mouse taking focus the menu keeps its place.
  const el = h('button', { class: 'fullscreen-button', onclick: toggle, onmousedown: (e: Event) => e.preventDefault() }, icon as unknown as Node);
  const show = () => {
    const on = !!document.fullscreenElement;
    el.title = on ? 'Leave full screen' : 'Full screen';
    el.setAttribute('aria-label', el.title);
    icon.firstElementChild!.setAttribute('d', on ? LEAVE : ENTER);
  };
  document.addEventListener('fullscreenchange', show);
  show();
  return el;
}
