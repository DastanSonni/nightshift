import type { browserStorage } from '../core/SaveManager';
import type { TrackId, WeatherId } from '../core/types';
import { TRACK_ORDER } from '../data/tracks';
import { GhostLap } from './GhostLap';

/** The first lap starts from a standstill, so it only races other first laps. */
export type LapKind = 'standing' | 'flying';
const KINDS: LapKind[] = ['standing', 'flying'], WEATHERS: WeatherId[] = ['clear', 'rain', 'fog'];
const keyOf = (track: TrackId, weather: WeatherId, kind: LapKind) => `nightshift.ghost.${track}.${weather}.${kind}`;

/** Best laps by track, weather and kind of start. Kept apart from the main save: they are large and can be lost safely. */
export class GhostStore {
  private readonly cache = new Map<string, GhostLap | null>();

  constructor(private readonly storage: ReturnType<typeof browserStorage>) {}

  get(track: TrackId, weather: WeatherId, kind: LapKind): GhostLap | null {
    const key = keyOf(track, weather, kind);
    let lap = this.cache.get(key);
    if (lap === undefined) {
      try { lap = GhostLap.decode(JSON.parse(this.storage.getItem(key) ?? 'null')); } catch { lap = null; }
      this.cache.set(key, lap);
    }
    return lap;
  }

  /** Keep a lap if it beats the one held. Returns whether it did. */
  offer(track: TrackId, weather: WeatherId, kind: LapKind, lap: GhostLap): boolean {
    const old = this.get(track, weather, kind), key = keyOf(track, weather, kind);
    if (old && old.time <= lap.time) return false;
    this.cache.set(key, lap);
    try {
      this.storage.setItem(key, JSON.stringify(lap.encode()));
    } catch {
      // Storage is full or blocked: the ghost still works until the page closes.
    }
    return true;
  }

  /** The quickest lap held for these conditions. */
  best(track: TrackId, weather: WeatherId): GhostLap | null {
    const laps = KINDS.map((k) => this.get(track, weather, k)).filter((l) => l !== null);
    return laps.length ? laps.reduce((a, b) => (b.time < a.time ? b : a)) : null;
  }

  clear(): void {
    this.cache.clear();
    for (const t of TRACK_ORDER) for (const w of WEATHERS) for (const k of KINDS) {
      try { this.storage.removeItem(keyOf(t, w, k)); } catch { /* Blocked storage holds nothing to remove. */ }
    }
  }
}
