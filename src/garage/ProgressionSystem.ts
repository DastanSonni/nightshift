import type { CarId, ModeId, PerfPart, RaceConfig, TrackId } from '../core/types';
import { CARS } from '../data/cars';
import { CAREER } from '../data/career';
import { better, CHALLENGES, medalOf, payFor, type Medal } from '../data/challenges';
import { TRACKS } from '../data/tracks';
import type { SaveData, SaveManager } from '../core/SaveManager';
import { partPrice } from './TuningSystem';

export interface RaceResult {
  config: RaceConfig;
  won: boolean;
  failed: 'dropped' | 'timeout' | 'wrecked' | null;
  position: number;
  racers: number;
  time: number;
  bestLap: number;
  driftScore: number;
  /** Best single drift chain. */
  bestChain?: number;
  /** Touge battle won before the end of the pass; the time is not a record. */
  byGap?: boolean;
  /** Time of a lap from this race that is now the ghost. */
  ghostLap?: number | null;
  /** Final count of the challenge being driven. */
  challengeValue?: number;
}
export interface ChallengeOutcome {
  value: number;
  medal: Medal;
  /** The best count so far, this one included. */
  best: number;
  improved: boolean;
  /** Paid now for a medal not held before. */
  bonus: number;
}
export interface Reward {
  credits: number; rep: number; xp: number;
  medal: 0 | 1 | 2 | 3;
  records: string[];
  careerPassed: boolean;
  challenge: ChallengeOutcome | null;
  levelUp: number | null;
  unlocked: CarId[];
}

export const levelFor = (xp: number) => Math.floor(Math.sqrt(xp / 350)) + 1;
export const xpForLevel = (level: number) => (level - 1) ** 2 * 350;
export const recordKey = (track: TrackId, mode: ModeId | 'lap') => `${track}:${mode}`;
const DIFFICULTY = { rookie: 0.75, pro: 1, legend: 1.5 }, WEATHER = { clear: 1, fog: 1.1, rain: 1.2 };

/** Money, reputation, records, and what they unlock. All spending goes through here. */
export class ProgressionSystem {
  constructor(private readonly store: SaveManager) {}
  private get data(): SaveData { return this.store.data; }

  carUnlocked(id: CarId): boolean { return this.data.rep >= CARS[id].repRequired; }
  owns(id: CarId): boolean { return this.data.cars.includes(id); }

  private spend(cost: number): boolean {
    if (this.data.credits < cost) return false;
    this.data.credits -= cost;
    return true;
  }

  buyCar(id: CarId): boolean {
    if (this.owns(id) || !this.carUnlocked(id) || !this.spend(CARS[id].price)) return false;
    this.data.cars.push(id);
    this.data.car = id;
    this.store.save();
    return true;
  }

  buyStage(id: CarId, part: PerfPart): boolean {
    const setup = this.data.setups[id], price = partPrice(part, setup.perf[part]);
    if (price === null || !this.spend(price)) return false;
    setup.perf[part]++;
    this.store.save();
    return true;
  }

  buyVisual(id: CarId, key: string, price: number): boolean {
    const setup = this.data.setups[id];
    if (setup.owned.includes(key)) return true;
    if (!this.spend(price)) return false;
    setup.owned.push(key);
    this.store.save();
    return true;
  }

  medalFor(r: RaceResult): 0 | 1 | 2 | 3 {
    const t = TRACKS[r.config.track], pick = (n: number) => (n < 0 ? 0 : n + 1) as 0 | 1 | 2 | 3;
    if (r.failed || r.config.mode === 'freeroam') return 0;
    if (r.config.mode === 'drift') return pick(t.driftTargets.findIndex((v) => r.driftScore >= v));
    if (r.config.mode === 'timeattack') return pick(t.medals.findIndex((v) => r.bestLap <= v));
    return r.position <= 3 && r.position < Math.max(2, r.racers) + (r.racers > 3 ? 1 : 0) ? (r.position as 1 | 2 | 3) : 0;
  }

  settle(r: RaceResult): Reward {
    const { mode, track, laps, opponents, difficulty, weather } = r.config, d = this.data, medal = this.medalFor(r);
    const scale = DIFFICULTY[difficulty] * WEATHER[weather];
    let credits = 0, rep = 0;
    if (mode === 'freeroam') {
      credits = Math.round(Math.min(r.driftScore / 60, 1500));
      rep = Math.round(credits / 40);
    } else if (r.failed) {
      credits = 150;
    } else {
      const share = medal ? [0, 1, 0.6, 0.4][medal] : 0.18;
      const base = { circuit: 900 * laps + 420 * opponents, touge: 3400, drift: 2600, timeattack: 1500 + 900 * laps, drifttest: 0 }[mode];
      credits = Math.round((base * share * scale + r.driftScore / 45) / 10) * 10;
      rep = Math.round((base / 26) * share * scale);
    }
    const reward: Reward = { credits, rep, xp: Math.round(rep * 2 + credits / 25), medal, records: [], careerPassed: false, challenge: null, levelUp: null, unlocked: [] };

    const event = CAREER.find((e) => e.id === r.config.careerEvent);
    if (event && !r.failed) {
      const passed = event.goal.type === 'position' ? r.position <= event.goal.value : medal > 0 && medal <= event.goal.value;
      if (passed) {
        reward.careerPassed = true;
        if (!d.career.includes(event.id)) { d.career.push(event.id); reward.credits += event.credits; reward.rep += event.rep; reward.xp += event.rep; }
      }
    }

    const challenge = CHALLENGES.find((c) => c.id === r.config.challenge);
    if (challenge && r.challengeValue !== undefined) {
      const value = r.challengeValue, now = medalOf(challenge, value, r.failed ? Infinity : r.position), old = d.challenges[challenge.id], had = old?.medal ?? 0;
      const pay = payFor(challenge, had, now);
      reward.credits += pay.credits; reward.rep += pay.rep; reward.xp += pay.rep;
      // A count from a race that was lost proves nothing: no contacts are easy when parked.
      const counts = isFinite(value) && !r.failed && r.position <= (challenge.top ?? Infinity), improved = counts && (!old || better(challenge.metric, value, old.best));
      if (improved || (now && (!had || now < had))) d.challenges[challenge.id] = { medal: now && (!had || now < had) ? now : had, best: improved ? value : old!.best };
      reward.challenge = { value, medal: now, best: d.challenges[challenge.id]?.best ?? value, improved, bonus: pay.credits };
    }

    const beat = (key: string, value: number, lower: boolean, label: string) => {
      if (!isFinite(value) || value <= 0) return;
      const old = d.records[key];
      if (old === undefined || (lower ? value < old : value > old)) { d.records[key] = value; reward.records.push(label); }
    };
    if (mode !== 'freeroam') {
      beat(recordKey(track, 'lap'), r.bestLap, true, 'Best lap');
      if (mode === 'drift') beat(recordKey(track, 'drift'), r.driftScore, false, 'Drift score');
      if (!r.failed && !r.byGap && mode === 'touge') beat(recordKey(track, 'touge'), r.time, true, 'Battle time');
    }

    const level = levelFor(d.xp), locked = (Object.keys(CARS) as CarId[]).filter((id) => !this.carUnlocked(id));
    d.credits += reward.credits;
    d.rep += reward.rep;
    d.xp += reward.xp;
    d.races++;
    if (r.won) d.wins++;
    if (levelFor(d.xp) > level) reward.levelUp = levelFor(d.xp);
    reward.unlocked = locked.filter((id) => this.carUnlocked(id));
    this.store.save();
    return reward;
  }
}
