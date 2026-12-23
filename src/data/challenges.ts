import { formatTime } from '../core/math';
import type { RaceConfig } from '../core/types';

/** What a challenge counts. */
export type Metric = 'contacts' | 'chain' | 'corners' | 'lap' | 'places' | 'near' | 'position' | 'draft' | 'wall';
export type Medal = 0 | 1 | 2 | 3;

export interface Challenge {
  id: string;
  title: string;
  text: string;
  config: RaceConfig;
  metric: Metric;
  /** Gold, silver, bronze. */
  goals: [number, number, number];
  /** Finishing lower than this earns nothing, however good the count. */
  top?: number;
  /** Paid in full for gold; bronze and silver pay their share the first time. */
  credits: number;
  rep: number;
}

const LOWER: Metric[] = ['contacts', 'lap', 'position'];
/** Share of the reward unlocked by gold, silver and bronze. */
const SHARE = [0.35, 0.3, 0.35];

export const CHALLENGES: Challenge[] = [
  { id: 'clean', title: 'Clean sheet', text: 'Race the pack without touching a wall or another car. Contact counts whoever caused it.', config: { mode: 'circuit', track: 'tokyo', weather: 'clear', laps: 2, opponents: 4, difficulty: 'pro' }, metric: 'contacts', goals: [0, 2, 5], top: 3, credits: 9000, rep: 260 },
  { id: 'chain', title: 'One breath', text: 'A single drift chain is all that counts. Keep linking, then let it bank.', config: { mode: 'drift', track: 'industrial', weather: 'clear', laps: 1, opponents: 0, difficulty: 'pro' }, metric: 'chain', goals: [30000, 15000, 6000], credits: 8000, rep: 240 },
  { id: 'corners', title: 'Textbook', text: 'Take corners quickly, on the road and without contact. Each one is judged as you leave it.', config: { mode: 'timeattack', track: 'tokyo', weather: 'clear', laps: 2, opponents: 0, difficulty: 'pro' }, metric: 'corners', goals: [16, 12, 7], credits: 8000, rep: 240 },
  { id: 'record', title: 'The house record', text: 'Goro has held the best lap of the yard for six years. Take it from him.', config: { mode: 'timeattack', track: 'industrial', weather: 'clear', laps: 3, opponents: 0, difficulty: 'pro' }, metric: 'lap', goals: [80, 86, 94], credits: 10000, rep: 280 },
  { id: 'lastlap', title: 'Last lap lunge', text: 'Only places gained after the bell count, and you still have to reach the podium.', config: { mode: 'circuit', track: 'industrial', weather: 'clear', laps: 2, opponents: 5, difficulty: 'pro' }, metric: 'places', goals: [3, 2, 1], top: 3, credits: 11000, rep: 300 },
  { id: 'near', title: 'Paint thickness', text: 'Pass cars with less than a metre to spare. Touch one and the pass does not count.', config: { mode: 'circuit', track: 'tokyo', weather: 'clear', laps: 3, opponents: 5, difficulty: 'rookie' }, metric: 'near', goals: [6, 4, 2], credits: 9000, rep: 260 },
  { id: 'bottle', title: 'One bottle', text: 'A full tank of nitro at the start and nothing refills it. Spend it where it hurts them.', config: { mode: 'circuit', track: 'industrial', weather: 'rain', laps: 2, opponents: 4, difficulty: 'pro' }, metric: 'position', goals: [1, 2, 3], credits: 10000, rep: 280 },
  { id: 'draft', title: 'Shadow', text: 'Sit in the slipstream of the cars ahead for as long as you can.', config: { mode: 'circuit', track: 'tokyo', weather: 'rain', laps: 2, opponents: 5, difficulty: 'legend' }, metric: 'draft', goals: [45, 30, 15], credits: 9000, rep: 260 },
  { id: 'leaves', title: 'Leaf blower', text: 'One unbroken chain through the maples. The road is narrow and the rail is close.', config: { mode: 'drift', track: 'momiji', weather: 'clear', laps: 1, opponents: 0, difficulty: 'pro' }, metric: 'chain', goals: [24000, 12000, 5000], credits: 10000, rep: 280 },
  { id: 'steward', title: 'Track limits', text: 'Take the corners of Spa quickly, on the road and without contact.', config: { mode: 'timeattack', track: 'spa', weather: 'clear', laps: 1, opponents: 0, difficulty: 'pro' }, metric: 'corners', goals: [10, 7, 4], credits: 11000, rep: 300 },
  { id: 'wall', title: 'Wall reader', text: 'Drift close enough to the barrier to read the bolts. Only seconds beside it count.', config: { mode: 'drift', track: 'tokyo', weather: 'clear', laps: 1, opponents: 0, difficulty: 'pro' }, metric: 'wall', goals: [12, 7, 3], credits: 9000, rep: 260 },
];

const many = (n: number, one: string, more: string) => `${n.toLocaleString('en-US')} ${n === 1 ? one : more}`;
const ORDINAL = ['', '1st', '2nd', '3rd'];

/** A count in words, for the HUD, the list and the results. */
export function describe(metric: Metric, v: number): string {
  switch (metric) {
    case 'contacts': return many(v, 'contact', 'contacts');
    case 'chain': return `${Math.round(v).toLocaleString('en-US')} points`;
    case 'corners': return many(v, 'perfect corner', 'perfect corners');
    case 'lap': return isFinite(v) ? formatTime(v) : 'No lap yet';
    case 'places': return `${many(v, 'place', 'places')} gained`;
    case 'near': return many(v, 'near miss', 'near misses');
    case 'position': return `${ORDINAL[v] ?? `${v}th`} place`;
    case 'draft': return `${v.toFixed(1)} s in the slipstream`;
    case 'wall': return `${v.toFixed(1)} s by the wall`;
  }
}

export const better = (metric: Metric, a: number, b: number) => (LOWER.includes(metric) ? a < b : a > b);

/** @param position finishing place, or Infinity when the race was lost */
export function medalOf(c: Challenge, value: number, position: number): Medal {
  if (!isFinite(position) || position > (c.top ?? Infinity)) return 0;
  return (c.goals.findIndex((goal) => value === goal || better(c.metric, value, goal)) + 1) as Medal;
}

/** Credits and reputation still owed for moving from one medal to a better one. */
export function payFor(c: Challenge, had: Medal, now: Medal): { credits: number; rep: number } {
  const share = SHARE.reduce((n, s, i) => (now && i + 1 >= now && (!had || i + 1 < had) ? n + s : n), 0);
  return { credits: Math.round((c.credits * share) / 10) * 10, rep: Math.round(c.rep * share) };
}
