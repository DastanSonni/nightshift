import type { AudioManager } from '../audio/AudioManager';
import { h } from './dom';
import { HeldKeys } from './HeldKeys';

export interface Screen { el: HTMLElement; /** Escape or gamepad B. */ back?: () => void; dispose?: () => void; /** Shortcuts by key code. */ keys?: Record<string, () => void>; /** Any gamepad input. */ wake?: () => void; /** The music player moved on. */ song?: () => void }

const ARROWS: Record<string, 'up' | 'down' | 'left' | 'right' | undefined> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };

/** Steppers and sliders use left and right for their own value. */
const takes = (e: HTMLElement) => e.dataset.step !== undefined || (e instanceof HTMLInputElement && e.type === 'range');

/** @param level only what stands on the same line; otherwise a row above can lie closer than the next button along */
export function closest(from: HTMLElement, items: HTMLElement[], vertical: boolean, sign: number, level: boolean): HTMLElement | null {
  const a = from.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2;
  let best: HTMLElement | null = null, score = Infinity;
  for (const el of items) {
    if (el === from) continue;
    const b = el.getBoundingClientRect(), dx = b.left + b.width / 2 - ax, dy = b.top + b.height / 2 - ay, main = (vertical ? dy : dx) * sign, off = Math.abs(vertical ? dx : dy);
    if (main < 4 || (level && off > Math.min(a.height, b.height) / 2)) continue;
    const s = main + off * (vertical ? 1.4 : 3);
    if (s < score) { score = s; best = el; }
  }
  return best;
}

/** Shows one screen at a time, cross-fades between them, and handles focus for keys and gamepads. */
export class UIManager {
  private current: Screen | null = null;
  private readonly layer: HTMLElement;
  private readonly toastEl: HTMLElement;
  private toastTimer = 0;
  private readonly held = new HeldKeys();

  constructor(readonly root: HTMLElement, private readonly audio: AudioManager) {
    this.layer = h('div', { class: 'layer' });
    this.toastEl = h('div', { class: 'toast', role: 'status' });
    root.append(this.layer, this.toastEl);
    // Capture phase: decide before any button sees the key.
    addEventListener('keydown', (e) => { if (this.held.down(e.code)) e.preventDefault(); }, true);
    addEventListener('keyup', (e) => { if (this.held.up(e.code)) e.preventDefault(); }, true);
    addEventListener('blur', () => this.held.clear());
    addEventListener('keydown', (e) => {
      // A key the game already used, such as Escape to pause, is not also a menu command.
      if (!this.current || e.defaultPrevented) return;
      const dir = ARROWS[e.code];
      const shortcut = this.current.keys?.[e.code];
      if (shortcut && !e.repeat) { e.preventDefault(); shortcut(); return; }
      const typing = e.target instanceof HTMLInputElement;
      if (dir && !(typing && (dir === 'left' || dir === 'right'))) { e.preventDefault(); this.navigate(dir); }
      else if (e.code === 'Escape' && !e.repeat && this.current.back) { e.preventDefault(); e.stopImmediatePropagation(); this.back(); }
    });
    root.addEventListener('pointerover', (e) => {
      const b = (e.target as Element).closest('button');
      if (b && e.pointerType === 'mouse' && !b.contains(e.relatedTarget as Node)) this.audio.uiMove();
    });
  }

  show(screen: Screen | null, focus = true): void {
    const old = this.current;
    this.current = screen;
    this.held.screenChanged();
    if (old) {
      old.dispose?.();
      old.el.classList.add('leaving');
      old.el.inert = true;
      setTimeout(() => old.el.remove(), 260);
    }
    if (screen) {
      this.layer.append(screen.el);
      if (focus) requestAnimationFrame(() => (screen.el.querySelector<HTMLElement>('[data-first]') ?? this.items()[0])?.focus({ preventScroll: true, focusVisible: false } as FocusOptions));
    }
  }

  /** Swap content without a transition, keeping focus on the same control. */
  refresh(screen: Screen): void {
    const old = this.current, key = (document.activeElement as HTMLElement | null)?.dataset.key, scroll = old?.el.querySelector('.scroll')?.scrollTop ?? 0;
    old?.dispose?.();
    old?.el.remove();
    this.current = screen;
    screen.el.classList.add('still');
    this.layer.append(screen.el);
    const s = screen.el.querySelector('.scroll');
    if (s) s.scrollTop = scroll;
    if (key) screen.el.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
  }

  /** The music player on the current screen follows the song that plays. */
  songChanged(): void { this.current?.song?.(); }

  back(): void { this.current?.wake?.(); if (this.current?.back) { this.audio.uiPick(); this.current.back(); } }
  accept(): void { this.current?.wake?.(); (document.activeElement as HTMLElement | null)?.click(); }

  private items(): HTMLElement[] {
    return this.current ? [...this.current.el.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)')].filter((e) => e.offsetParent !== null) : [];
  }

  /** Move focus to the closest control in a direction. Sliders side by side are reached with up and down, since left and right are theirs. */
  navigate(dir: 'up' | 'down' | 'left' | 'right'): void {
    this.current?.wake?.();
    const items = this.items(), from = document.activeElement as HTMLElement;
    if (!items.includes(from)) { items[0]?.focus(); return; }
    if ((dir === 'left' || dir === 'right') && from.dataset.step !== undefined) {
      from.dispatchEvent(new CustomEvent('step', { detail: dir === 'right' ? 1 : -1 }));
      return;
    }
    if ((dir === 'left' || dir === 'right') && from instanceof HTMLInputElement && takes(from)) {
      // A plain slider answers the keyboard by itself; this is for gamepads.
      if (dir === 'right') from.stepUp(); else from.stepDown();
      for (const type of ['input', 'change']) from.dispatchEvent(new Event(type, { bubbles: true }));
      return;
    }
    const vertical = dir === 'up' || dir === 'down', sign = dir === 'down' || dir === 'right' ? 1 : -1;
    const best = (vertical && takes(from) ? closest(from, items.filter(takes), false, sign, true) : null) ?? (vertical ? null : closest(from, items, false, sign, true)) ?? closest(from, items, vertical, sign, false);
    if (best) { best.focus(); best.scrollIntoView({ block: 'nearest' }); this.audio.uiMove(); }
  }

  toast(text: string): void {
    this.toastEl.textContent = text;
    this.toastEl.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('show'), 2600);
  }
}
