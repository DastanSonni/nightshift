import type { TrackId, WeatherId } from '../core/types';

/** Corner of a filleted polyline: [x, z, corner radius]. */
export type Corner = [number, number, number];
/** Range along the lap as fractions [from, to]. */
export type Range = [number, number];

export interface TrackDef {
  id: TrackId;
  name: string;
  place: string;
  blurb: string;
  /** Street circuits: straight streets joined by constant-radius corners. */
  corners?: Corner[];
  /** Mountain roads: free Catmull-Rom control points [x, y, z]. */
  spline?: [number, number, number][];
  halfWidth: number;
  /** Distance from the road edge to the barrier. */
  shoulder: number;
  /** Raised sections: [from, to, height, ramp fraction]. */
  raised: [number, number, number, number][];
  tunnels: Range[];
  /** Stretches with no guard rail: [from, to, side], side -1 left, 1 right. */
  openEdges: [number, number, -1 | 1][];
  lampSpacing: number;
  lampColor: string;
  startAt: number;
  defaultWeather: WeatherId;
  laps: number;
  /** Three-star lap times in seconds: gold, silver, bronze. */
  medals: [number, number, number];
  driftTargets: [number, number, number];
  flat: boolean;
}

export const TRACKS: Record<TrackId, TrackDef> = {
  tokyo: {
    id: 'tokyo', name: 'Tokyo Night', place: 'Shinjuku backstreets',
    blurb: 'Wet neon streets, a canal bridge and a short tunnel. Square corners reward late braking.',
    corners: [
      [-330, 0, 42], [330, 0, 34], [330, 220, 30], [110, 220, 24], [110, 440, 34],
      [-110, 440, 30], [-110, 250, 26], [-440, 330, 44], [-440, 110, 40],
    ],
    halfWidth: 8, shoulder: 1.1,
    raised: [[0.285, 0.375, 6.5, 0.03]],
    tunnels: [[0.555, 0.635]],
    openEdges: [], lampSpacing: 32, lampColor: '#cfe0ff', startAt: 0.06,
    defaultWeather: 'rain', laps: 2, medals: [80, 88, 101], driftTargets: [60000, 30000, 12000], flat: true,
  },
  touge: {
    id: 'touge', name: 'Mountain Touge', place: 'Akuma Pass',
    blurb: 'Hairpins up, a blind plunge down. Some of the guard rail is missing, and it is a long way to the bottom.',
    spline: [
      [-200, 0, 300], [-80, 0, 312], [50, 1, 300], [170, 4, 296], [262, 9, 250], [284, 16, 170],
      [222, 24, 104], [110, 30, 112], [0, 35, 92], [-92, 41, 70], [-118, 46, 16], [-52, 50, -14],
      [60, 54, 4], [160, 59, -8], [214, 64, -62], [160, 68, -112], [50, 72, -100], [-60, 75, -124],
      [-160, 77, -184], [-262, 73, -186], [-322, 65, -112], [-296, 54, -20], [-346, 42, 56],
      [-304, 29, 134], [-352, 16, 206], [-306, 5, 278],
    ],
    halfWidth: 5.4, shoulder: 1.1, raised: [], tunnels: [[0.665, 0.7]],
    openEdges: [[0.16, 0.2, 1], [0.33, 0.37, -1], [0.5, 0.54, 1], [0.6, 0.64, 1], [0.775, 0.8, 1], [0.86, 0.885, 1]],
    lampSpacing: 0, lampColor: '#ffb25e', startAt: 0.03,
    defaultWeather: 'fog', laps: 1, medals: [88, 98, 114], driftTargets: [80000, 40000, 15000], flat: false,
  },
  industrial: {
    id: 'industrial', name: 'Industrial District', place: 'Pier 9 freight yard',
    blurb: 'Flat-out past the container stacks, then a tight run between the sheds. Mind the rail crossings.',
    corners: [
      [-460, -20, 60], [380, -20, 48], [440, 150, 40], [250, 190, 26], [230, 300, 24], [60, 300, 22],
      [40, 170, 22], [-90, 150, 26], [-130, 330, 34], [-420, 300, 60],
    ],
    halfWidth: 7.5, shoulder: 1.2, raised: [[0.68, 0.755, 5, 0.03]], tunnels: [[0.455, 0.5]],
    openEdges: [], lampSpacing: 38, lampColor: '#ffa64d', startAt: 0.05,
    defaultWeather: 'clear', laps: 2, medals: [82, 92, 106], driftTargets: [60000, 30000, 12000], flat: true,
  },
};

export const TRACK_ORDER: TrackId[] = ['tokyo', 'touge', 'industrial'];
