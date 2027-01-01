import type { CarId, CarSetup, GameSettings, GraphicsSettings, Quality, RaceConfig } from './types';
import { CAREER } from '../data/career';
import { CAR_ORDER } from '../data/cars';
import { CHALLENGES } from '../data/challenges';
import { defaultSetup, GEARING, VISUAL_PARTS } from '../data/parts';
import { AUTO_GRAPHICS, QUALITY } from '../data/quality';
import { SONGS } from '../data/songs';
import { TRACK_ORDER } from '../data/tracks';
import { CAMERA_MODES, type CameraMode } from './CameraController';
import { DEFAULT_KEYS, RESERVED } from './keys';
import { clamp, clamp01 } from './math';

export interface SaveData {
  version: 1;
  credits: number;
  rep: number;
  xp: number;
  races: number;
  wins: number;
  car: CarId;
  cars: CarId[];
  setups: Record<CarId, CarSetup>;
  records: Record<string, number>;
  career: string[];
  /** Best medal (1 gold .. 3 bronze, 0 none yet) and best count for each challenge tried. */
  challenges: Record<string, { medal: 0 | 1 | 2 | 3; best: number }>;
  settings: GameSettings;
  camera: CameraMode;
  race: RaceConfig;
}

const KEY = 'nightshift.save';

export function freshSave(touch = false): SaveData {
  const quality: Quality = touch ? 'low' : 'high';
  return {
    version: 1, credits: 6000, rep: 0, xp: 0, races: 0, wins: 0, car: 'kaze', cars: ['hachi', 'kaze'],
    setups: Object.fromEntries(CAR_ORDER.map((id) => [id, defaultSetup(id)])) as Record<CarId, CarSetup>,
    records: {}, career: [], challenges: {}, camera: 'chase',
    settings: { quality, master: 0.8, engine: 0.7, sfx: 0.8, music: 0.5, cameraShake: true, driftAssist: true, damage: 'full', autoQuality: true, ghost: true,
      graphics: { ...AUTO_GRAPHICS }, showFps: false, mute: false, keys: { ...DEFAULT_KEYS }, steerSensitivity: 1, cameraSensitivity: 1, gamepad: true, vibration: true, units: 'kmh', song: SONGS[0].id, musicPaused: false },
    race: { mode: 'circuit', track: 'tokyo', weather: 'rain', laps: 2, opponents: 4, difficulty: 'pro' },
  };
}

/** Fill anything missing or of the wrong type from the defaults, so old or damaged saves still load. */
function repair<T>(base: T, saved: unknown): T {
  if (Array.isArray(base)) return (Array.isArray(saved) ? saved : base) as T;
  if (base && typeof base === 'object') {
    if (!saved || typeof saved !== 'object') return base;
    const out: Record<string, unknown> = { ...(base as object) }, src = saved as Record<string, unknown>;
    for (const k of Object.keys(out)) out[k] = repair(out[k], src[k]);
    if (Object.keys(out).length === 0) return { ...src } as T;
    return out as T;
  }
  return typeof saved === typeof base && !(typeof saved === 'number' && !isFinite(saved)) ? (saved as T) : base;
}

const oneOf = <T>(value: T, allowed: readonly T[], fallback: T): T => (allowed.includes(value) ? value : fallback);
const colour = (value: string, fallback: string) => (/^#[0-9a-f]{6}$/i.test(value) ? value : fallback);

function checkSetup(s: CarSetup, base: CarSetup): void {
  for (const k of Object.keys(base.perf) as (keyof CarSetup['perf'])[]) s.perf[k] = clamp(Math.floor(s.perf[k]), 0, 3);
  for (const k of Object.keys(GEARING) as (keyof typeof GEARING)[]) s.gearing[k] = clamp(s.gearing[k], GEARING[k][0], GEARING[k][1]);
  const v = s.visual, stock = base.visual;
  for (const { id, options } of VISUAL_PARTS) v[id] = oneOf(v[id], options.map((_, i) => i), stock[id]);
  v.body = colour(v.body, stock.body);
  v.rimColor = colour(v.rimColor, stock.rimColor);
  v.neon = v.neon && colour(v.neon, stock.neon);
  v.lowering = clamp01(v.lowering);
  v.tint = clamp01(v.tint);
  s.owned = s.owned.filter((key) => typeof key === 'string');
}

/** `repair` guarantees the types; this guarantees every value is one the game knows. */
function check(d: SaveData, base: SaveData): SaveData {
  for (const k of ['credits', 'rep', 'xp', 'races', 'wins'] as const) d[k] = Math.max(0, d[k]);
  d.cars = [...new Set(d.cars)].filter((id) => CAR_ORDER.includes(id));
  if (!d.cars.length) d.cars = base.cars;
  d.car = oneOf(d.car, d.cars, d.cars.includes(base.car) ? base.car : d.cars[0]);
  for (const id of CAR_ORDER) checkSetup(d.setups[id], base.setups[id]);
  d.records = Object.fromEntries(Object.entries(d.records).filter(([, v]) => typeof v === 'number' && isFinite(v)));
  d.career = d.career.filter((id) => CAREER.some((e) => e.id === id));
  d.challenges = Object.fromEntries(Object.entries(d.challenges).filter(([id, v]) => CHALLENGES.some((c) => c.id === id) && v && [0, 1, 2, 3].includes(v.medal) && typeof v.best === 'number' && isFinite(v.best))
    .map(([id, { medal, best }]) => [id, { medal, best }]));
  d.camera = oneOf(d.camera, CAMERA_MODES, base.camera);
  const s = d.settings, r = d.race;
  s.quality = oneOf(s.quality, Object.keys(QUALITY) as Quality[], base.settings.quality);
  s.damage = oneOf(s.damage, ['full', 'visual', 'off'], base.settings.damage);
  for (const k of ['master', 'engine', 'sfx', 'music'] as const) s[k] = clamp01(s[k]);
  const g = s.graphics, pick = <K extends keyof GraphicsSettings>(k: K, allowed: GraphicsSettings[K][]) => { g[k] = oneOf(g[k], allowed, AUTO_GRAPHICS[k]); };
  pick('shadows', ['auto', 'off', 'low', 'high']); pick('bloom', ['auto', 'off', 'on']); pick('reflections', ['auto', 'off', 'low', 'high']); pick('ambient', ['auto', 'off', 'on']);
  pick('rain', ['auto', 'light', 'medium', 'dense']); pick('particles', ['auto', 'low', 'medium', 'high']); pick('antialias', ['auto', 'off', '2x', '4x']); pick('motion', ['auto', 'off', 'on']);
  g.resolution = clamp(g.resolution, 0.5, 1.5);
  s.steerSensitivity = clamp(s.steerSensitivity, 0.5, 1.5);
  s.cameraSensitivity = clamp(s.cameraSensitivity, 0.5, 1.5);
  s.units = oneOf(s.units, ['kmh', 'mph'], 'kmh');
  s.song = oneOf(s.song, SONGS.map((x) => x.id), SONGS[0].id);
  if (new Set(Object.values(s.keys)).size !== Object.keys(s.keys).length || Object.values(s.keys).some((k) => RESERVED.has(k))) s.keys = { ...DEFAULT_KEYS };
  r.mode = oneOf(r.mode, ['circuit', 'touge', 'drift', 'timeattack', 'freeroam', 'drifttest'], base.race.mode);
  r.track = r.mode === 'drifttest' ? 'pad' : oneOf(r.track, TRACK_ORDER, base.race.track);
  r.weather = oneOf(r.weather, ['clear', 'rain', 'fog'], base.race.weather);
  r.difficulty = oneOf(r.difficulty, ['rookie', 'pro', 'legend'], base.race.difficulty);
  r.laps = clamp(Math.round(r.laps), 1, 5);
  r.opponents = clamp(Math.round(r.opponents), 0, 5);
  return d;
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Reading `localStorage` throws when the browser blocks site data; play on without saving then. */
export function browserStorage(): Store {
  try {
    return localStorage;
  } catch {
    return { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
  }
}

export class SaveManager {
  data: SaveData;

  constructor(private readonly storage: Store, private readonly touch = false) {
    this.data = freshSave(touch);
    try {
      const raw = storage.getItem(KEY);
      if (raw) this.data = check(repair(this.data, JSON.parse(raw)), freshSave(touch));
    } catch {
      // Unreadable save or blocked storage: start fresh rather than refuse to run.
    }
  }

  save(): void {
    try {
      this.storage.setItem(KEY, JSON.stringify(this.data));
    } catch {
      // Private browsing can refuse writes; the session still plays.
    }
  }

  /** Wipe progress but keep the player's settings. */
  reset(): void {
    const { settings } = this.data;
    this.data = { ...freshSave(this.touch), settings };
    this.save();
  }
}
