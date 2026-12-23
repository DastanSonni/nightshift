import { describe, expect, it } from 'vitest';
import { DEFAULT_KEYS, FIXED_KEYS, KEY_ORDER, RESERVED } from '../src/core/keys';
import { ResolutionGovernor } from '../src/core/ResolutionGovernor';
import { freshSave, SaveManager } from '../src/core/SaveManager';
import { AUTO_GRAPHICS, profileFor, QUALITY } from '../src/data/quality';
import { SONGS } from '../src/data/songs';

const load = (patch: object) => new SaveManager({ getItem: () => JSON.stringify(patch), setItem: () => undefined, removeItem: () => undefined }).data;

describe('resolution governor', () => {
  /** Run for a while on a machine whose frame time depends on the picture size. */
  const run = (g: ResolutionGovernor, seconds: number, cost: (scale: number) => number) => { for (let t = 0; t < seconds;) { const dt = cost(g.scale); g.frame(dt); t += dt; } return g.scale; };
  it('leaves a fast machine alone', () => expect(run(new ResolutionGovernor(), 30, () => 1 / 60)).toBe(1));
  it('lowers sharpness until the frame rate holds, and brings it back when there is room', () => {
    const g = new ResolutionGovernor(), pixels = (s: number) => Math.max(1 / 60, 0.021 * s * s);
    const low = run(g, 20, pixels);
    expect(low).toBeLessThan(1);
    expect(pixels(low)).toBeLessThan(1 / 54);
    expect(run(g, 60, () => 1 / 60)).toBe(1);
  });
  it('gives sharpness back when fewer pixels do not help', () => {
    const g = new ResolutionGovernor();
    expect(run(g, 20, () => 0.03)).toBe(1);
    expect(g.exhausted).toBe(true);
  });
  it('ignores a single long pause', () => { const g = new ResolutionGovernor(); run(g, 5, () => 1 / 60); g.frame(3); expect(run(g, 5, () => 1 / 60)).toBe(1); });
});

describe('graphics settings', () => {
  it('follow the preset until something is set', () => { for (const q of ['low', 'medium', 'high', 'ultra'] as const) expect(profileFor(q, AUTO_GRAPHICS)).toEqual(QUALITY[q]); });
  it('each one changes the picture on some preset', () => {
    const choices = { shadows: 'off', bloom: 'off', reflections: 'off', ambient: 'off', rain: 'light', particles: 'low', antialias: 'off', motion: 'off' } as const;
    for (const [key, value] of Object.entries(choices)) expect(profileFor('ultra', { ...AUTO_GRAPHICS, [key]: value }), key).not.toEqual(QUALITY.ultra);
  });
});

describe('saved settings', () => {
  it('survive a round trip', () => {
    const good = freshSave();
    Object.assign(good.settings, { mute: true, units: 'mph', song: SONGS[3].id, showFps: true, steerSensitivity: 1.3, keys: { ...DEFAULT_KEYS, nitro: 'KeyN' } });
    good.settings.graphics = { ...AUTO_GRAPHICS, bloom: 'off', resolution: 0.75 };
    expect(load(good).settings).toEqual(good.settings);
  });
  it('fall back when they make no sense', () => {
    const { settings: s } = load({ settings: { units: 'knots', song: 'hit', steerSensitivity: 90, graphics: { bloom: 'huge', resolution: 9 }, keys: { gas: 'Escape' } } });
    expect(s).toMatchObject({ units: 'kmh', keys: DEFAULT_KEYS });
    expect(SONGS.some((x) => x.id === s.song)).toBe(true);
    expect(s.graphics).toMatchObject({ bloom: 'auto', resolution: 1.5 });
    expect(s.steerSensitivity).toBeLessThanOrEqual(1.5);
  });
});

describe('keys', () => {
  it('has one distinct key for every action', () => {
    expect(new Set(Object.values(DEFAULT_KEYS)).size).toBe(KEY_ORDER.length);
    for (const code of Object.values(DEFAULT_KEYS)) expect(RESERVED.has(code)).toBe(false);
    for (const code of Object.keys(FIXED_KEYS)) expect(RESERVED.has(code)).toBe(true);
  });
});

describe('songs', () => {
  it('covers every style asked for', () => expect([...new Set(SONGS.map((s) => s.style))].sort()).toEqual(['90s electronic', 'Arcade racing', 'Eurobeat', 'Eurodance', 'Synthwave', 'Trance']));
  it.each(SONGS)('$name: whole bars, playable notes', (s) => {
    for (const bar of [...s.verse, ...s.chorus]) {
      const steps = bar.trim().split(/\s+/);
      expect(steps, bar).toHaveLength(16);
      for (const n of steps) expect(n, bar).toMatch(/^(\.|-|-?\d+)$/);
    }
    expect(s.chorus.length).toBeGreaterThan(0);
  });
});
