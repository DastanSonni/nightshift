import type { Corner, Knots, Pt } from './curves';

/** Something set into the body: an outline, what fills it, and how deep it goes. */
export interface Opening {
  shape: Corner[];
  /** Mirrored to the other side of the car. */
  pair?: boolean;
  /** A 'panel' is not a hole: that part of the skin is black plastic instead of paint. 'amber' is the lens of an indicator. */
  fill: 'mesh' | 'slats' | 'bars' | 'dark' | 'panel' | 'amber';
  /** Distance between slats or bars, m. */
  pitch?: number;
  depth?: number;
  frame?: 'chrome' | 'black';
  /** Width of a chrome frame, m. */
  rim?: number;
}
export interface Lamp {
  shape: Corner[];
  /** How far round the corner the lamp is seen from, rad. */
  angle: number;
  /** Projectors: x, y, radius. */
  round: [number, number, number][];
  /** Light guides: open lines with a width, m. */
  guides: { line: Pt[]; width: number }[];
  /** Solid lit areas. */
  blocks?: Corner[][];
}

/** Flanks drawn as taut panels that meet in lines. */
export interface Form {
  /** Radius of the lines, m. */
  edge: number;
  /** How fast the panel leans in above the shoulder line (`crease`): slope, and how much it gains per metre. */
  above: [number, number];
  /** Lean below the shoulder line. */
  below: number;
  /** Lower line along the doors, and how far the panel kicks out under it. */
  line: Knots; kick: number;
  /** How sharply the sill tucks under. */
  tuck: number;
  /** Reach of the haunches along the car, m. */
  reach: [number, number];
}
/** One sedan. Positions along the car are fractions of its length, -0.5 nose to 0.5 tail; everything else is metres. */
export interface SedanDesign {
  /** Height of the bonnet and boot along the middle. */
  top: Knots;
  /** Half-width seen from above, as a fraction of half the car's width. */
  plan: Knots;
  /** How much lower the edges of the bonnet and boot are than the middle. */
  crown: Knots;
  /** Height of the wings standing proud of the bonnet, and where they peak across the car. */
  ridge: Knots; ridgeAt: number;
  sill: Knots;
  /** Black plastic below this height: bumpers, lower doors and the rims of the arches. */
  cladding?: Knots;
  /** Chrome bars standing 6 cm proud of the nose and tail and running round the corners: lower and upper edge, m. */
  bumper?: { front: [number, number]; rear: [number, number] };
  /** How far the long curves are rounded off: 1 for a soft body, near 0 for one drawn with a ruler. */
  soft?: number;
  belt: Knots;
  haunch: { front: number; rear: number };
  /** Height of the shoulder line. */
  crease: Knots;
  form: Form;
  /** Cut-outs in the rear bumper that the tailpipes sit in: middle and size, m. There is one each side. */
  bay: { x: number; y: number; w: number; h: number };
  arch: { size: number; lip: number; spread: number; lift: number };
  skirt: number;
  bonnet: { bulge: number; width: number };
  /** Setback of the face at each height, and how far the corners sweep back. */
  nose: { profile: Knots; sweep: number };
  tail: { profile: Knots; sweep: number; duck: number };
  round: { shoulder: number; nose: number; tail: number };
  cabin: {
    roof: Knots; width: Knots;
    crown: number; lean: number; curve: number; round: number; fillet: number; bowFront: number; bowRear: number;
  };
  /** Side windows: front corner, rear corner and the shape of the last pillar. A `post` in body colour parts them, leaning forward by `lean` for every metre up. */
  windows: { from: number; to: number; pillar: number; tail: Pt[]; frame: number; trim: 'chrome' | 'black'; post?: { width: number; lean: number } };
  screen: { base: number; top: number; pillar: number };
  backlight: { base: number; top: number; pillar: number };
  openings: Opening[];
  rearOpenings: Opening[];
  head: Lamp; tailLamp: Lamp;
  /** Lit strip across the nose or tail between the lamps. */
  noseBar?: { line: Pt[]; width: number };
  tailBar?: { line: Pt[]; width: number };
  plateY: number;
  /** Corners of the bonnet shut line: half-width at the screen and at the nose, and how close to the nose it ends. */
  hoodLine: { back: number; front: number; end: number };
  badge?: [number, number];
  vents?: Corner[][];
  /** Real openings in the flank: z as a fraction of the length, y in metres. */
  intakes?: Corner[][];
  /** Two for a coupe: one long door each side. */
  doors?: 2;
  /** Two when there is an engine where the back seat would be. */
  seats?: 2;
  /** Shaker scoop standing out of the bonnet. */
  scoop?: boolean;
  /** Openings in the bonnet, seen from above: x and z in metres from the middle of the car. */
  bonnetVents?: Corner[][];
  stripes?: boolean;
  seat: number;
}
