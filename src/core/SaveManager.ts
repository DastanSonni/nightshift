import type { CarId, CarSetup, GameSettings, Quality, RaceConfig } from './types';
import { CAR_ORDER } from '../data/cars';
import { defaultSetup } from '../data/parts';
import type { CameraMode } from './CameraController';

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
    records: {}, career: [], camera: 'chase',
    settings: { quality, master: 0.8, engine: 0.7, sfx: 0.8, music: 0.5, cameraShake: true, driftAssist: true, damage: 'full', autoQuality: true },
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

export class SaveManager {
  data: SaveData;

  constructor(private readonly storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>, private readonly touch = false) {
    this.data = freshSave(touch);
    try {
      const raw = storage.getItem(KEY);
      if (raw) this.data = repair(this.data, JSON.parse(raw));
    } catch {
      // Unreadable save or blocked storage: start fresh rather than refuse to run.
    }
    if (!this.data.cars.includes(this.data.car)) this.data.car = this.data.cars[0] ?? 'kaze';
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
