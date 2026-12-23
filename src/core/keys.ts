import type { KeyAction } from './types';

export const DEFAULT_KEYS: Record<KeyAction, string> = { gas: 'KeyW', brake: 'KeyS', left: 'KeyA', right: 'KeyD', hand: 'Space', nitro: 'ShiftLeft', camera: 'KeyC', reset: 'KeyR', music: 'KeyM' };
export const KEY_ORDER: { id: KeyAction; name: string }[] = [
  { id: 'gas', name: 'Gas' }, { id: 'brake', name: 'Brake and reverse' }, { id: 'left', name: 'Steer left' }, { id: 'right', name: 'Steer right' }, { id: 'hand', name: 'Handbrake, drift' },
  { id: 'nitro', name: 'Nitro' }, { id: 'camera', name: 'Change camera' }, { id: 'reset', name: 'Back to the road' }, { id: 'music', name: 'Next song' },
];
/** Keys that always work, whatever the player binds. Escape and P always pause. */
export const FIXED_KEYS: Record<string, KeyAction> = { ArrowUp: 'gas', ArrowDown: 'brake', ArrowLeft: 'left', ArrowRight: 'right', ShiftRight: 'nitro' };
export const RESERVED = new Set(['Escape', 'KeyP', 'Tab', 'Enter', ...Object.keys(FIXED_KEYS)]);

export const keyName = (code: string): string =>
  code.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'Num ').replace(/^(Shift|Control|Alt|Meta)(Left|Right)$/, '$2 $1').replace('Space', 'Space bar');
