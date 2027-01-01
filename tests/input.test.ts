import { expect, it } from 'vitest';
import { pressKeys, type Keys } from '../src/core/pedals';
import { HeldKeys } from '../src/ui/HeldKeys';

it('a key held while a screen appears does nothing there until it is pressed again', () => {
  const k = new HeldKeys();
  k.down('Space');
  k.screenChanged();
  expect(k.down('Space')).toBe(true);
  expect(k.up('Space')).toBe(true);
  expect(k.down('Space')).toBe(false);
  expect(k.up('Space')).toBe(false);
});
it('leaves other keys alone, and forgets everything when focus is lost', () => {
  const k = new HeldKeys();
  k.down('Space');
  k.screenChanged();
  expect(k.down('Enter')).toBe(false);
  k.clear();
  expect(k.down('Space')).toBe(false);
});

it('nitro alone also presses the gas, but never against the brake', () => {
  const hold = (keys: Keys) => {
    const c = { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false };
    for (let i = 0; i < 60; i++) pressKeys(c, keys, 20, 1 / 60);
    return c;
  };
  expect(hold({ nitro: true })).toMatchObject({ throttle: 1, nitro: true });
  expect(hold({ nitro: true, brake: 1 })).toMatchObject({ throttle: 0, brake: 1 });
  expect(hold({})).toMatchObject({ throttle: 0, nitro: false });
});
