import { describe, expect, it } from 'vitest';
import { closest } from '../src/ui/UIManager';

const at = (left: number, top: number, width: number, height: number) => ({ getBoundingClientRect: () => ({ left, top, width, height }) }) as unknown as HTMLElement;

/** The photo mode panel: sliders in a row, with tabs and buttons far apart below them. */
describe('moving between controls', () => {
  const lens = at(460, 1320, 210, 26), light = at(210, 1370, 50, 40), save = at(930, 1360, 120, 44), hide = at(1070, 1360, 60, 44), items = [lens, light, save, hide];
  it('keeps to the line even when something above is closer', () => {
    expect(closest(light, items, false, 1, true)).toBe(save);
    expect(closest(save, items, false, 1, true)).toBe(hide);
    expect(closest(save, items, false, -1, true)).toBe(light);
  });
  it('has nothing past the end of the line', () => expect(closest(hide, items, false, 1, true)).toBeNull());
  it('goes up to the nearest control', () => expect(closest(light, items, true, -1, false)).toBe(lens));
});
