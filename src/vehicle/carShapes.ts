import type { CarId } from '../core/types';

/** Cross-section of the lower body: [z as fraction of length, half-width fraction, bottom, shoulder, crown]. */
export type Station = [number, number, number, number, number];
/** Quad in projection space, clockwise from top-left. */
export type Quad = [number, number, number, number, number, number, number, number];

export interface CarShape {
  body: Station[];
  cabin: {
    /** z fractions: windscreen base, roof front, roof rear, rear glass base. */
    z: [number, number, number, number];
    base: number; top: number;
    baseWidth: number; topWidth: number;
    pillar: number;
  };
  flare: number;
  noseBulge: number;
  tailBulge: number;
  /** Right-hand side only; mirrored. Coordinates are x, y seen from the front. */
  headlights: Quad[];
  grille: Quad[];
  /** Seen from the rear, right-hand side only. */
  tails: Quad[];
  roundTails?: [number, number, number][];
  tailBar?: Quad;
  doors: [number, number];
  stripes: boolean;
  scoop: boolean;
  /** Side intakes: z from, z to, y from, y to. */
  sideVent?: [number, number, number, number];
  wingHeight: number;
}

export const SHAPES: Record<'hachi' | 'kaze' | 'brute' | 'vanta', CarShape> & Partial<Record<CarId, CarShape>> = {
  hachi: {
    body: [
      [-0.5, 0.9, 0.24, 0.57, 0.62], [-0.45, 0.95, 0.2, 0.64, 0.69], [-0.32, 0.99, 0.18, 0.72, 0.78],
      [-0.17, 1, 0.18, 0.79, 0.86], [0.08, 1, 0.18, 0.84, 0.9], [0.3, 1, 0.18, 0.87, 0.93],
      [0.45, 0.97, 0.22, 0.87, 0.93], [0.5, 0.92, 0.28, 0.83, 0.89],
    ],
    cabin: { z: [-0.17, -0.025, 0.2, 0.43], base: 0.82, top: 1.3, baseWidth: 0.87, topWidth: 0.68, pillar: 0.52 },
    flare: 0.025, noseBulge: 0.06, tailBulge: 0.06,
    headlights: [[0.36, 0.63, 0.73, 0.62, 0.73, 0.5, 0.36, 0.5]],
    grille: [[-0.33, 0.6, 0.33, 0.6, 0.33, 0.52, -0.33, 0.52], [-0.52, 0.4, 0.52, 0.4, 0.46, 0.29, -0.46, 0.29]],
    tails: [[0.34, 0.76, 0.74, 0.76, 0.74, 0.61, 0.34, 0.61]],
    doors: [-0.13, 0.12], stripes: false, scoop: false, wingHeight: 0.95,
  },
  kaze: {
    body: [
      [-0.5, 0.8, 0.2, 0.47, 0.54], [-0.45, 0.91, 0.16, 0.55, 0.62], [-0.36, 0.985, 0.15, 0.715, 0.7], [-0.27, 0.99, 0.15, 0.765, 0.765],
      [-0.19, 0.97, 0.15, 0.75, 0.83], [0.05, 0.965, 0.15, 0.78, 0.88], [0.26, 1, 0.15, 0.86, 0.92],
      [0.42, 0.97, 0.2, 0.87, 0.95], [0.5, 0.88, 0.3, 0.83, 0.92],
    ],
    cabin: { z: [-0.2, -0.03, 0.13, 0.38], base: 0.8, top: 1.24, baseWidth: 0.84, topWidth: 0.6, pillar: 0.62 },
    flare: 0.05, noseBulge: 0.2, tailBulge: 0.1,
    headlights: [[0.42, 0.565, 0.8, 0.64, 0.83, 0.555, 0.46, 0.475]],
    grille: [[-0.4, 0.38, 0.4, 0.38, 0.48, 0.22, -0.48, 0.22], [0.55, 0.38, 0.72, 0.4, 0.73, 0.25, 0.57, 0.23], [-0.72, 0.4, -0.55, 0.38, -0.57, 0.23, -0.73, 0.25]],
    tails: [], roundTails: [[0.63, 0.72, 0.088], [0.4, 0.72, 0.074]],
    doors: [-0.14, 0.14], stripes: false, scoop: false, sideVent: [-0.2, -0.155, 0.42, 0.62], wingHeight: 1.05,
  },
  brute: {
    body: [
      [-0.5, 0.92, 0.26, 0.72, 0.78], [-0.46, 0.96, 0.22, 0.78, 0.83], [-0.3, 1, 0.2, 0.86, 0.9],
      [-0.08, 0.98, 0.2, 0.9, 0.95], [0.1, 0.98, 0.2, 0.92, 0.97], [0.28, 1, 0.2, 0.97, 1.0],
      [0.44, 0.97, 0.24, 0.95, 1.0], [0.5, 0.93, 0.3, 0.9, 0.96],
    ],
    cabin: { z: [-0.09, 0.03, 0.17, 0.37], base: 0.9, top: 1.36, baseWidth: 0.84, topWidth: 0.64, pillar: 0.72 },
    flare: 0.04, noseBulge: 0.04, tailBulge: 0.05,
    headlights: [[0.62, 0.7, 0.82, 0.7, 0.81, 0.56, 0.63, 0.56]],
    grille: [[-0.6, 0.71, 0.6, 0.71, 0.58, 0.54, -0.58, 0.54], [-0.62, 0.4, 0.62, 0.4, 0.56, 0.29, -0.56, 0.29]],
    tails: [[0.32, 0.83, 0.45, 0.83, 0.45, 0.66, 0.32, 0.66], [0.49, 0.83, 0.62, 0.83, 0.62, 0.66, 0.49, 0.66], [0.66, 0.83, 0.79, 0.83, 0.79, 0.66, 0.66, 0.66]],
    doors: [-0.06, 0.19], stripes: true, scoop: true, wingHeight: 1.08,
  },
  vanta: {
    body: [
      [-0.5, 0.82, 0.14, 0.37, 0.42], [-0.44, 0.93, 0.12, 0.49, 0.5], [-0.37, 1, 0.11, 0.7, 0.6], [-0.28, 1, 0.11, 0.8, 0.745],
      [-0.2, 0.96, 0.11, 0.7, 0.75], [0.02, 0.93, 0.11, 0.72, 0.84], [0.22, 0.99, 0.11, 0.85, 0.9],
      [0.4, 1, 0.16, 0.87, 0.91], [0.5, 0.92, 0.3, 0.82, 0.86],
    ],
    cabin: { z: [-0.25, -0.035, 0.08, 0.36], base: 0.7, top: 1.13, baseWidth: 0.8, topWidth: 0.52, pillar: 0.8 },
    flare: 0.055, noseBulge: 0.19, tailBulge: 0.08,
    headlights: [[0.5, 0.455, 0.89, 0.56, 0.9, 0.5, 0.56, 0.4]],
    grille: [[0.3, 0.33, 0.74, 0.36, 0.78, 0.17, 0.36, 0.17], [-0.74, 0.36, -0.3, 0.33, -0.36, 0.17, -0.78, 0.17], [-0.24, 0.23, 0.24, 0.23, 0.22, 0.16, -0.22, 0.16]],
    tails: [[0.42, 0.75, 0.86, 0.77, 0.86, 0.69, 0.44, 0.69]], tailBar: [-0.44, 0.735, 0.44, 0.735, 0.44, 0.71, -0.44, 0.71],
    doors: [-0.17, 0.1], stripes: false, scoop: false, sideVent: [0.1, 0.18, 0.38, 0.72], wingHeight: 1.0,
  },
};
