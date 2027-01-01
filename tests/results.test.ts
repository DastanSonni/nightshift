import { describe, expect, it } from 'vitest';
import { CARS } from '../src/data/cars';
import { defaultVisual } from '../src/data/parts';
import { gains, tunedSpec } from '../src/garage/TuningSystem';
import type { Racer } from '../src/race/RaceManager';
import { shortfall, standings } from '../src/race/standings';

const racer = (name: string, position: number, finishTime: number, progress = 4600): Racer =>
  ({ name, position, finishTime, progress, bestLap: Infinity, vehicle: { def: { id: 'kaze' } } }) as unknown as Racer;
const race = (racers: Racer[], byGap = false) => ({ racers, byGap, totalDistance: 4600 });

describe('finishing order', () => {
  it('shows the winner by time, those home by gap, and the rest by distance', () => {
    const r = race([racer('me', 2, 90.5), racer('Goro', 1, 89), racer('Yui', 3, 0, 4300.4)]);
    expect(standings(r, null).map((x) => [x.position, x.name, x.text])).toEqual([[1, 'Goro', '1:29.000'], [2, 'You', '+1.50'], [3, 'Yui', '300 m to go']]);
    expect(shortfall(r)).toBe('1.50 s behind Goro');
  });
  it('puts a player who did not finish last, whatever place they held', () => {
    const rows = standings(race([racer('me', 1, 0, 3000), racer('Goro', 2, 0, 2900)]), 'wrecked');
    expect(rows.map((x) => [x.position, x.name, x.text])).toEqual([[1, 'Goro', '1,700 m to go'], [2, 'You', 'Wrecked']]);
  });
  it('a rival beaten by the gap was dropped, and a winner is behind nobody', () => {
    const r = race([racer('me', 1, 60), racer('Mika', 2, 0, 2000)], true);
    expect(standings(r, null)[1].text).toBe('Dropped');
    expect(shortfall(r)).toBeNull();
  });
});

describe('upgrade gains', () => {
  const perf = { engine: 0, turbo: 0, gearbox: 0, suspension: 0, brakes: 0, tires: 0, nitro: 0 }, spec = (p: Partial<typeof perf>) => tunedSpec(CARS.kaze.spec, { visual: defaultVisual('kaze'), perf: { ...perf, ...p }, gearing: { final: 1, first: 1, traction: 0 }, owned: [] });
  it('every part says what it does at every stage', () => {
    for (const part of Object.keys(perf) as (keyof typeof perf)[]) for (const stage of [0, 1, 2]) expect(gains(spec({ [part]: stage }), spec({ [part]: stage + 1 })).length, part).toBeGreaterThan(0);
    expect(gains(spec({}), spec({ nitro: 1 }))).toEqual(['+20% nitro', '+12% nitro kick']);
    expect(gains(spec({}), spec({}))).toEqual([]);
  });
});
