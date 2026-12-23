import { approach, clamp, damp } from './math';
import type { Controls } from './types';

export type Action = 'camera' | 'reset' | 'pause';

const KEYS: Record<string, string> = {
  KeyW: 'gas', ArrowUp: 'gas', KeyS: 'brake', ArrowDown: 'brake', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  Space: 'hand', ShiftLeft: 'nitro', ShiftRight: 'nitro',
};
const ACTIONS: Record<string, Action> = { KeyC: 'camera', KeyR: 'reset', Escape: 'pause', KeyP: 'pause' };

/** Keyboard, gamepad and touch, merged into one smoothed set of controls. */
export class InputManager {
  readonly controls: Controls = { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false };
  /** Set while a race is running; otherwise keys belong to the menus. */
  driving = false;
  onAction: (a: Action) => void = () => undefined;
  /** Menu navigation from a gamepad. */
  onMenu: (m: 'up' | 'down' | 'left' | 'right' | 'accept' | 'back') => void = () => undefined;
  readonly touchDevice = matchMedia('(pointer: coarse)').matches;
  private readonly held = new Set<string>();
  private readonly touch = new Set<string>();
  private readonly padWas = new Map<number, boolean>();
  private navCooldown = 0;

  constructor() {
    addEventListener('keydown', (e) => {
      if (!this.driving) return;
      if (KEYS[e.code]) { this.held.add(KEYS[e.code]); e.preventDefault(); }
      if (ACTIONS[e.code] && !e.repeat) { e.preventDefault(); this.onAction(ACTIONS[e.code]); }
    });
    addEventListener('keyup', (e) => { if (KEYS[e.code]) this.held.delete(KEYS[e.code]); });
    addEventListener('blur', () => { this.held.clear(); this.touch.clear(); });
  }

  /** Bind an on-screen button. */
  bindTouch(el: HTMLElement, name: string): void {
    const set = (on: boolean) => (e: PointerEvent) => {
      e.preventDefault();
      if (on) { el.setPointerCapture(e.pointerId); this.touch.add(name); } else this.touch.delete(name);
      el.classList.toggle('held', on);
    };
    el.addEventListener('pointerdown', set(true));
    el.addEventListener('pointerup', set(false));
    el.addEventListener('pointercancel', set(false));
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  release(): void {
    this.held.clear();
    this.touch.clear();
    Object.assign(this.controls, { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false });
  }

  update(dt: number, speed: number): void {
    const on = (k: string) => this.held.has(k) || this.touch.has(k), c = this.controls;
    let gas = on('gas') ? 1 : 0, brake = on('brake') ? 1 : 0, steer = (on('right') ? 1 : 0) - (on('left') ? 1 : 0), analog = false;
    let hand = on('hand'), nitro = on('nitro');
    const pad = navigator.getGamepads?.().find((p) => p?.connected && p.mapping === 'standard');
    if (pad) {
      const x = pad.axes[0] ?? 0, dead = 0.12;
      if (Math.abs(x) > dead) { steer = Math.sign(x) * ((Math.abs(x) - dead) / (1 - dead)) ** 1.4; analog = true; }
      gas = Math.max(gas, pad.buttons[7]?.value ?? 0);
      brake = Math.max(brake, pad.buttons[6]?.value ?? 0);
      hand ||= !!pad.buttons[0]?.pressed;
      nitro ||= !!pad.buttons[5]?.pressed || !!pad.buttons[2]?.pressed;
      this.padEdges(pad, dt);
    }
    // Keys are all-or-nothing, so ramp them: quicker back to centre than out, slower at speed.
    const rate = analog ? 14 : steer === 0 ? 7.5 : Math.sign(steer) !== Math.sign(c.steer) ? 9 : 5.4 - clamp(speed / 70, 0, 1) * 2;
    c.steer = analog ? damp(c.steer, steer, rate, dt) : approach(c.steer, steer, rate * dt);
    c.throttle = approach(c.throttle, gas, (gas > c.throttle ? 6 : 10) * dt);
    c.brake = approach(c.brake, brake, (brake > c.brake ? 6 : 12) * dt);
    c.handbrake = hand;
    c.nitro = nitro;
  }

  private padEdges(pad: Gamepad, dt: number): void {
    const edge = (i: number) => {
      const now = !!pad.buttons[i]?.pressed, was = this.padWas.get(i) ?? false;
      this.padWas.set(i, now);
      return now && !was;
    };
    const [a, b, y, back, start] = [edge(0), edge(1), edge(3), edge(8), edge(9)];
    this.navCooldown -= dt;
    if (this.driving) {
      if (y) this.onAction('camera');
      if (back) this.onAction('reset');
      if (start) this.onAction('pause');
      return;
    }
    if (a) this.onMenu('accept');
    if (b || start) this.onMenu('back');
    if (this.navCooldown > 0) return;
    const ax = pad.axes[0] ?? 0, ay = pad.axes[1] ?? 0, d = (i: number) => !!pad.buttons[i]?.pressed;
    const move = d(12) || ay < -0.6 ? 'up' : d(13) || ay > 0.6 ? 'down' : d(14) || ax < -0.6 ? 'left' : d(15) || ax > 0.6 ? 'right' : null;
    if (move) { this.onMenu(move); this.navCooldown = 0.18; }
  }
}
