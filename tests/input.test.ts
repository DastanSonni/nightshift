import { expect, it } from 'vitest';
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
