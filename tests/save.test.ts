import { describe, expect, it } from 'vitest';
import { freshSave, SaveManager } from '../src/core/SaveManager';
import type { VisualTuning } from '../src/core/types';

const load = (patch: object) => new SaveManager({ getItem: () => JSON.stringify(patch), setItem: () => undefined, removeItem: () => undefined }).data;

describe('saves with values the game does not know', () => {
  it('drops unknown cars and always leaves a drivable one', () => {
    expect(load({ cars: ['foo'], car: 'foo' })).toMatchObject({ cars: freshSave().cars, car: 'kaze' });
    expect(load({ cars: ['hachi', 'foo', 'hachi', 7], car: 'foo' })).toMatchObject({ cars: ['hachi'], car: 'hachi' });
  });
  it('falls back on unknown settings and race options', () => {
    const d = load({ settings: { quality: 'max', damage: 'none', music: 40 }, camera: 'drone', race: { mode: 'x', track: 'mars', weather: 'snow', difficulty: 'god', laps: -3, opponents: 99 } }), base = freshSave();
    expect(d.settings).toMatchObject({ quality: 'high', damage: 'full', music: 1 });
    expect(d.camera).toBe('chase');
    expect(d.race).toMatchObject({ mode: base.race.mode, track: base.race.track, weather: base.race.weather, difficulty: base.race.difficulty, laps: 1, opponents: 5 });
  });
  it('keeps tuning inside what the shop sells', () => {
    const d = load({ setups: { kaze: { perf: { engine: 9, turbo: 1.5, brakes: -1 }, visual: { spoiler: 12, body: 'red;', neon: '', lowering: 4 }, owned: ['rim:1', 5] } } }).setups.kaze;
    expect(d.perf).toMatchObject({ engine: 3, turbo: 1, brakes: 0 });
    expect(d.visual).toMatchObject({ spoiler: 2, body: '#1f4fd8', neon: '', lowering: 1 });
    expect(d.owned).toEqual(['rim:1']);
  });
  it('keeps the parts of a save made before side skirts existed', () => {
    const old = freshSave().setups.kaze as { visual: Partial<VisualTuning>; owned: string[] };
    delete old.visual.skirts; old.visual.spoiler = 3; old.owned = ['spoiler:3'];
    expect(load({ setups: { kaze: old } }).setups.kaze).toMatchObject({ visual: { spoiler: 3, skirts: 0 }, owned: ['spoiler:3'] });
  });
  it('drops broken records and leaves a healthy save alone', () => {
    expect(load({ records: { 'tokyo:lap': 80.5, 'touge:lap': 'fast', 'x:lap': null }, career: ['c1', 'c99', 3] })).toMatchObject({ records: { 'tokyo:lap': 80.5 }, career: ['c1'] });
    const good = freshSave();
    good.records = { 'tokyo:lap': 81 }; good.setups.hachi.perf.engine = 2; good.settings.quality = 'ultra'; good.race.laps = 5;
    expect(load(good)).toEqual(good);
  });
});
