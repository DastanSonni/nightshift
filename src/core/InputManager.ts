import { approach, clamp, damp } from './math';
import { DEFAULT_KEYS, FIXED_KEYS } from './keys';
import type { Controls, GameSettings, KeyAction } from './types';

export type Action = 'camera' | 'reset' | 'pause' | 'music';

/** Actions that happen once per press; the rest are held. */
const ONCE = new Set<KeyAction>(['camera', 'reset', 'music']);
const keyMap = (keys: Record<KeyAction, string>): Record<string, KeyAction> => ({ ...FIXED_KEYS, ...Object.fromEntries((Object.entries(keys) as [KeyAction, string][]).map(([a, code]) => [code, a])) });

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
  private keys = keyMap(DEFAULT_KEYS);
  private sensitivity = 1;
  private padOn = true;
  private vibration = true;
  private rumbleFor = 0;

  constructor() {
    addEventListener('keydown', (e) => {
      if (!this.driving) return;
      const action = e.code === 'Escape' || e.code === 'KeyP' ? 'pause' : this.keys[e.code];
      if (!action) return;
      e.preventDefault();
      if (action === 'pause' || ONCE.has(action)) { if (!e.repeat) this.onAction(action as Action); } else this.held.add(action);
    });
    addEventListener('keyup', (e) => { const action = this.keys[e.code]; if (action) this.held.delete(action); });
    addEventListener('blur', () => { this.held.clear(); this.touch.clear(); });
  }

  configure(s: GameSettings): void {
    this.keys = keyMap(s.keys);
    this.sensitivity = s.steerSensitivity;
    this.padOn = s.gamepad;
    this.vibration = s.vibration;
  }

  /** Shake the gamepad for a moment: `strong` is the heavy motor, `weak` the fine one, both 0..1. */
  rumble(strong: number, weak: number, ms: number): void {
    if (!this.vibration || !this.padOn || (strong < 0.02 && weak < 0.02) || performance.now() < this.rumbleFor) return;
    this.rumbleFor = performance.now() + ms * 0.8;
    void this.pad()?.vibrationActuator?.playEffect('dual-rumble', { duration: ms, strongMagnitude: Math.min(1, strong), weakMagnitude: Math.min(1, weak) }).catch(() => undefined);
  }
  private pad(): Gamepad | undefined { return navigator.getGamepads?.().find((p) => p?.connected && p.mapping === 'standard') ?? undefined; }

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
    const pad = this.padOn ? this.pad() : undefined;
    if (pad) {
      const x = pad.axes[0] ?? 0, dead = 0.12;
      if (Math.abs(x) > dead) { steer = Math.sign(x) * ((Math.abs(x) - dead) / (1 - dead)) ** (1.4 / this.sensitivity); analog = true; }
      gas = Math.max(gas, pad.buttons[7]?.value ?? 0);
      brake = Math.max(brake, pad.buttons[6]?.value ?? 0);
      hand ||= !!pad.buttons[0]?.pressed;
      nitro ||= !!pad.buttons[5]?.pressed || !!pad.buttons[2]?.pressed;
      this.padEdges(pad, dt);
    }
    // Keys are all-or-nothing, so ramp them: quicker back to centre than out, slower at speed.
    const rate = analog ? 14 : steer === 0 ? 7.5 : Math.sign(steer) !== Math.sign(c.steer) ? 9 : 5.4 - clamp(speed / 70, 0, 1) * 2;
    c.steer = analog ? damp(c.steer, steer, rate * this.sensitivity, dt) : approach(c.steer, steer, rate * this.sensitivity * dt);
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
