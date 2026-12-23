import { describe, expect, it } from 'vitest';
import { QualityGovernor } from '../src/core/QualityGovernor';
import { renderScale } from '../src/core/renderScale';
import type { Quality } from '../src/core/types';

/** Run for a while with a frame time that depends on the quality in use. */
const play = (g: QualityGovernor, start: Quality, chosen: Quality, seconds: number, cost: (q: Quality) => number) => {
  let q = start;
  const seen: Quality[] = [q];
  for (let t = 0; t < seconds;) { const dt = cost(q); t += dt; const next = g.frame(dt, q, chosen); if (next) seen.push((q = next)); }
  return { q, seen };
};

describe('auto quality', () => {
  it('steps down until the game runs well, and settles there after one retry', () => {
    expect(play(new QualityGovernor(), 'ultra', 'ultra', 120, (q) => ({ low: 0.008, medium: 0.015, high: 0.034, ultra: 0.05 })[q]).q).toBe('medium');
  });
  it('gives the picture back when lowering it does not help, as on a 30 Hz screen', () => {
    const { q, seen } = play(new QualityGovernor(), 'high', 'high', 90, () => 1 / 30);
    expect(q).toBe('high');
    expect(seen.length).toBeLessThanOrEqual(3);
  });
  it('climbs back to the chosen level after a temporary slowdown, never above it', () => {
    const g = new QualityGovernor();
    expect(play(g, 'high', 'high', 12, (q) => (q === 'high' ? 0.045 : 0.016)).q).toBe('medium');
    expect(play(g, 'medium', 'high', 90, () => 0.012).q).toBe('high');
  });
  it('does not bounce between two levels', () => {
    expect(play(new QualityGovernor(), 'high', 'high', 400, (q) => (q === 'high' ? 0.045 : 0.016)).seen.length).toBeLessThanOrEqual(4);
  });
});

describe('render scale', () => {
  it('keeps desktop sizes as they were', () => {
    expect(renderScale(0.8, 1280, 720, 1)).toBeCloseTo(0.8);
    expect(renderScale(0.8, 1920, 1080, 2)).toBeCloseTo(0.8);
    expect(renderScale(1.25, 1280, 720, 2)).toBe(1.25);
  });
  it('sharpens small dense screens without exceeding the cost of 720p', () => {
    const s = renderScale(0.8, 844, 390, 3);
    expect(s).toBeGreaterThan(1.2);
    expect(844 * 390 * s * s).toBeLessThanOrEqual(1280 * 720 * 0.64 + 1);
    expect(renderScale(0.8, 844, 390, 1)).toBeLessThanOrEqual(1);
  });
});
