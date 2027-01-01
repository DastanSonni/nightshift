import { describe, expect, it } from 'vitest';
import { FramePacer } from '../src/core/FramePacer';

/** A screen of `hz` and a machine that needs `cost` seconds a picture. @returns the gaps between pictures, in ticks */
function drive(hz: number, cost: number, seconds: number): { gaps: number[]; pacer: FramePacer } {
  const pacer = new FramePacer(), gaps: number[] = [];
  let free = 0, last = 0;
  for (let k = 1; k < seconds * hz; k++) {
    // The browser gives no tick while two pictures are still waiting.
    if (free > (k + 1) / hz || pacer.skip(k / hz)) continue;
    free = Math.max(free, k / hz) + cost;
    gaps.push(k - last); last = k;
  }
  return { gaps, pacer };
}

describe('frame pacer', () => {
  it('settles on every second tick of a 144 Hz screen when the machine cannot fill them all', () => {
    const { gaps, pacer } = drive(144, 0.0125, 8);
    expect(pacer.halved).toBe(true);
    expect(gaps.slice(-300).every((g) => g === 2)).toBe(true);
  });
  it('leaves a machine that keeps up alone', () => {
    const { gaps, pacer } = drive(144, 0.005, 8);
    expect(pacer.halved).toBe(false);
    expect(gaps.slice(5).every((g) => g === 1)).toBe(true);
  });
  it('never halves a 60 Hz screen', () => {
    expect(drive(60, 0.02, 10).pacer.halved).toBe(false);
  });
  it('tries full speed again, less and less often', () => {
    const pacer = new FramePacer(); let tries = 0, was = false;
    for (let k = 1, now = 0; k < 144 * 200; k++) { now += pacer.halved ? 1 / 144 : k % 2 ? 1 / 144 : 3 / 144; pacer.skip(now); if (was && !pacer.halved) tries++; was = pacer.halved; }
    expect(tries).toBeGreaterThan(1); expect(tries).toBeLessThan(6);
  });
});
