import type { TimeId, TrackId, WeatherId } from '../core/types';
import { ATLANTA_LINE, LAGUNA_LINE } from './lines';
import { SPA_LINE } from './spa';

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
  /** Permanent circuit: kerbs, no centre line, and grass between the white line and the barrier. */
  circuit?: boolean;
  /** Races start at midnight unless the place is known for another hour. */
  hour?: TimeId;
  /** Raised stretches carried by an open bridge instead of a walled viaduct. */
  bridges?: Range[];
  /** Level ground beside the road for pits and stands: [from, to, side, width beyond the barrier]. */
  aprons?: [number, number, -1 | 1, number][];
  /** How far the road leans in its tightest corner, degrees. Only for flat tracks. */
  banking?: number;
  /** Drag strip: the race ends this many metres after the line instead of after a lap. */
  sprint?: number;
  /** Height of the hills around a mountain road, 1 by default. */
  relief?: number;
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
    openEdges: [], lampSpacing: 38, lampColor: '#ffb876', startAt: 0.05,
    defaultWeather: 'clear', laps: 2, medals: [82, 92, 106], driftTargets: [60000, 30000, 12000], flat: true,
  },
  spa: {
    id: 'spa', name: 'Spa-Francorchamps', place: 'The Ardennes, Belgium',
    blurb: 'Down to Eau Rouge, up through Raidillon, and flat out along Kemmel. The great forest circuit under floodlights.',
    spline: SPA_LINE,
    halfWidth: 7, shoulder: 5, raised: [], tunnels: [], openEdges: [],
    lampSpacing: 52, lampColor: '#e4ecff', startAt: 0,
    defaultWeather: 'clear', laps: 1, medals: [146, 159, 180], driftTargets: [90000, 45000, 18000], flat: false,
    circuit: true, hour: 'dusk', relief: 0.5,
    aprons: [[0.95, 1, 1, 40], [0, 0.012, 1, 40], [0.962, 1, -1, 24], [0, 0.02, -1, 24], [0.036, 0.052, 1, 24], [0.104, 0.122, -1, 24], [0.155, 0.185, -1, 24], [0.318, 0.334, 1, 24], [0.53, 0.55, -1, 24], [0.925, 0.945, -1, 24]],
  },
  shuto: {
    id: 'shuto', name: 'Tokyo Night Circuit', place: 'Bayfront expressway',
    blurb: 'A bridge over the black bay, two tunnels under the towers, and rain on every neon sign. Fast, until it is not.',
    corners: [
      [-880, 0, 60], [660, 0, 48], [660, 330, 32], [440, 330, 24], [440, 550, 30], [0, 550, 30], [0, 330, 22],
      [-220, 330, 24], [-220, 660, 38], [-660, 660, 60], [-880, 440, 70],
    ],
    halfWidth: 8.5, shoulder: 1.2, raised: [[0.09, 0.2, 15, 0.035]], tunnels: [[0.505, 0.575], [0.755, 0.83]], bridges: [[0.055, 0.235]],
    openEdges: [], lampSpacing: 34, lampColor: '#cfe6ff', startAt: 0.012,
    defaultWeather: 'rain', laps: 1, medals: [127, 141, 161], driftTargets: [70000, 35000, 14000], flat: true,
  },
  momiji: {
    id: 'momiji', name: 'Momiji Touge', place: 'Red maple road, before dawn',
    blurb: 'A narrow road stacked up a wall of autumn leaves. Hairpin, short burst, hairpin. The valley is full of mist.',
    spline: [
      [-300, 0, 262], [-180, 2, 284], [-60, 6, 270], [60, 11, 286], [180, 17, 266], [258, 23, 226], [204, 29, 186],
      [90, 36, 200], [0, 42, 186], [-48, 47, 148], [6, 52, 116], [110, 58, 130], [204, 64, 114], [256, 69, 72],
      [194, 74, 38], [90, 80, 50], [18, 85, 28], [-28, 90, -12], [38, 95, -46], [140, 101, -32], [244, 107, -58],
      [322, 110, -130], [292, 107, -214], [196, 101, -232], [112, 95, -184], [20, 89, -192], [-62, 83, -252],
      [-164, 75, -242], [-204, 67, -160], [-152, 59, -92], [-192, 51, -22], [-284, 43, -4], [-336, 35, -70],
      [-424, 26, -48], [-436, 17, 42], [-366, 10, 112], [-394, 4, 196],
    ],
    halfWidth: 4.7, shoulder: 1, raised: [], tunnels: [],
    openEdges: [[0.2, 0.225, 1], [0.44, 0.46, -1], [0.62, 0.65, 1], [0.86, 0.885, 1]],
    lampSpacing: 0, lampColor: '#ffc98a', startAt: 0.02,
    defaultWeather: 'clear', laps: 1, medals: [122, 134, 152], driftTargets: [90000, 45000, 16000], flat: false, hour: 'predawn', relief: 1.1,
  },
  laguna: {
    id: 'laguna', name: 'Laguna Seca', place: 'Monterey hills, California',
    blurb: 'Golden hills at sundown. A long climb, then the Corkscrew: you turn in before you can see where the road went.',
    spline: LAGUNA_LINE,
    halfWidth: 6.6, shoulder: 4.6, raised: [], tunnels: [], openEdges: [],
    lampSpacing: 56, lampColor: '#ffe7c4', startAt: 0.045,
    defaultWeather: 'clear', laps: 2, medals: [99, 109, 124], driftTargets: [80000, 40000, 16000], flat: false,
    circuit: true, hour: 'dusk', relief: 0.75,
    aprons: [[0.93, 1, 1, 40], [0, 0.02, 1, 40], [0.94, 1, -1, 24], [0, 0.03, -1, 24], [0.09, 0.13, -1, 20], [0.655, 0.69, 1, 22]],
  },
  atlanta: {
    id: 'atlanta', name: 'Road Atlanta', place: 'Braselton, Georgia',
    blurb: 'Red clay and tall pines. Thread the Esses flat, brake hard at the bottom of the hill, and trust the blind crest.',
    spline: ATLANTA_LINE,
    halfWidth: 6.6, shoulder: 4.6, raised: [], tunnels: [], openEdges: [],
    lampSpacing: 54, lampColor: '#eef2ff', startAt: 0.02,
    defaultWeather: 'clear', laps: 2, medals: [89, 98, 111], driftTargets: [80000, 40000, 16000], flat: false,
    circuit: true, hour: 'predawn', relief: 0.45,
    aprons: [[0.92, 1, 1, 40], [0, 0.02, 1, 40], [0.94, 1, -1, 24], [0, 0.04, -1, 24], [0.1, 0.14, -1, 22], [0.74, 0.8, -1, 22]],
  },
  daytona: {
    id: 'daytona', name: 'Daytona', place: 'Daytona Beach, Florida',
    blurb: 'Two walls of tarmac and a front stretch that never quite goes straight. Hold it flat, and find a tow.',
    corners: [[0, 330, 900], [560, 230, 185], [560, -150, 185], [-560, -150, 185], [-560, 230, 185]],
    halfWidth: 9, shoulder: 1.2, raised: [], tunnels: [], openEdges: [], banking: 24,
    lampSpacing: 44, lampColor: '#eaf1ff', startAt: 0.02,
    defaultWeather: 'clear', laps: 3, medals: [53, 58, 66], driftTargets: [50000, 25000, 10000], flat: true,
  },
  longbeach: {
    id: 'longbeach', name: 'Long Beach', place: 'Shoreline Drive, California',
    blurb: 'Palm trees, concrete and the harbour. A flat-out curve along the water, and a hairpin nobody leaves quickly.',
    corners: [[600, 0, 28], [150, 30, 700], [-300, 0, 24], [-300, 110, 20], [-420, 110, 22], [-420, -140, 34], [300, -140, 26], [300, -70, 20], [600, -70, 28]],
    halfWidth: 7, shoulder: 1.1, raised: [], tunnels: [], openEdges: [],
    lampSpacing: 36, lampColor: '#ffe3bd', startAt: 0.06,
    defaultWeather: 'clear', laps: 2, medals: [76, 84, 96], driftTargets: [70000, 35000, 14000], flat: true, hour: 'dusk',
  },
  arena: {
    id: 'arena', name: 'Drift Arena', place: 'Bayside stadium',
    blurb: 'Eight linked sweepers under full floodlights with a crowd on every side. Nothing here was built for going straight.',
    corners: [[-200, 110, 45], [-200, -110, 45], [-85, -110, 42], [-85, 25, 42], [35, 25, 42], [35, -110, 42], [200, -110, 48], [200, 110, 48]],
    halfWidth: 9, shoulder: 1.6, raised: [], tunnels: [], openEdges: [],
    lampSpacing: 34, lampColor: '#f0f4ff', startAt: 0.965,
    defaultWeather: 'clear', laps: 2, medals: [51, 56, 64], driftTargets: [90000, 45000, 18000], flat: true,
  },
  strip: {
    id: 'strip', name: 'Drag Strip', place: 'Airfield quarter mile',
    blurb: 'Two lanes, one set of lights, 402 metres. Warm the tyres, hold the revs in the green, and do not blink.',
    corners: [[0, 700, 60], [0, -700, 60], [130, -700, 60], [130, 700, 60]],
    halfWidth: 7.6, shoulder: 1.2, raised: [], tunnels: [], openEdges: [], sprint: 402.336,
    lampSpacing: 42, lampColor: '#f2f5ff', startAt: 0.13,
    defaultWeather: 'clear', laps: 1, medals: [11, 12.5, 14.5], driftTargets: [60000, 30000, 12000], flat: true,
  },
  pad: {
    id: 'pad', name: 'Drift pad', place: 'Test ground',
    blurb: 'A square kilometre of flat tarmac with nothing to hit.',
    corners: [[-420, -420, 90], [420, -420, 90], [420, 420, 90], [-420, 420, 90]],
    halfWidth: 7, shoulder: 1.2, raised: [], tunnels: [], openEdges: [], lampSpacing: 40, lampColor: '#dbe6ff', startAt: 0.06,
    defaultWeather: 'clear', laps: 1, medals: [90, 100, 115], driftTargets: [60000, 30000, 12000], flat: true,
  },
};

/** Tracks offered for racing. The drift pad is reached through its own mode. */
export const TRACK_ORDER: TrackId[] = ['tokyo', 'shuto', 'longbeach', 'spa', 'laguna', 'atlanta', 'daytona', 'touge', 'momiji', 'industrial', 'arena', 'strip'];
