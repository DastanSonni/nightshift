export type CarId = 'kaze' | 'hachi' | 'brute' | 'vanta' | 'tsuki' | 'adler' | 'bison' | 'velluto' | 'haneul';
export type TrackId = 'tokyo' | 'touge' | 'industrial' | 'spa' | 'shuto' | 'momiji';
/** Hour a track is lit for. */
export type TimeId = 'dusk' | 'midnight' | 'predawn';
export type ModeId = 'circuit' | 'touge' | 'drift' | 'timeattack' | 'freeroam';
export type WeatherId = 'clear' | 'rain' | 'fog';
export type Personality = 'aggressive' | 'balanced' | 'defensive' | 'drifter';
export type Difficulty = 'rookie' | 'pro' | 'legend';
export type Quality = 'low' | 'medium' | 'high' | 'ultra';
export type PerfPart = 'engine' | 'turbo' | 'gearbox' | 'suspension' | 'brakes' | 'tires' | 'nitro';

/** Physics profile. Every number here is read by VehiclePhysics. */
export interface VehicleSpec {
  mass: number;
  /** Peak power, kW. */
  enginePower: number;
  /** Peak torque, Nm. */
  torque: number;
  /** km/h */
  maxSpeed: number;
  /** Scales drive force at the wheels. */
  acceleration: number;
  /** Braking deceleration, m/s². */
  brakePower: number;
  steeringSensitivity: number;
  /** Tyre friction coefficient on dry tarmac. */
  grip: number;
  /** How willingly the rear lets go and how wide the held angle gets. */
  driftFactor: number;
  /** Natural frequency of the springs, Hz. */
  suspensionStiffness: number;
  rideHeight: number;
  /** Share of drive sent to the rear axle, 0..1. */
  rearDrive: number;
  gears: number;
  shiftTime: number;
  idleRpm: number;
  redline: number;
  nitroCapacity: number;
  nitroPower: number;
}

export interface CarDims {
  length: number;
  width: number;
  wheelbase: number;
  /** Shift of the wheelbase centre toward the rear, m. */
  axleOffset: number;
  trackWidth: number;
  wheelRadius: number;
  wheelWidth: number;
}

export interface CarDef {
  id: CarId;
  name: string;
  kind: string;
  blurb: string;
  price: number;
  repRequired: number;
  spec: VehicleSpec;
  dims: CarDims;
  sound: { cylinders: number; growl: number; turbo: number };
  defaultColor: string;
  /** Paints this car was drawn in; offered first in the garage. */
  palette?: string[];
}

export interface VisualTuning {
  body: string;
  rimColor: string;
  rim: number;
  spoiler: number;
  frontBumper: number;
  rearBumper: number;
  exhaust: number;
  /** 0..1, 1 is slammed. */
  lowering: number;
  /** 0..1 */
  tint: number;
  /** Hex colour, or '' for off. */
  neon: string;
}

export type PerfTuning = Record<PerfPart, number>;

export interface CarSetup {
  visual: VisualTuning;
  perf: PerfTuning;
  /** Visual options that have been paid for, e.g. "spoiler:2". */
  owned: string[];
}

export interface Controls {
  throttle: number;
  brake: number;
  /** -1 left .. +1 right */
  steer: number;
  handbrake: boolean;
  nitro: boolean;
}

export interface RaceConfig {
  mode: ModeId;
  track: TrackId;
  weather: WeatherId;
  laps: number;
  opponents: number;
  difficulty: Difficulty;
  /** Set when launched from the career ladder. */
  careerEvent?: string;
  /** Set when launched from the challenges list. */
  challenge?: string;
}

export interface GameSettings {
  quality: Quality;
  master: number;
  engine: number;
  sfx: number;
  music: number;
  cameraShake: boolean;
  driftAssist: boolean;
  damage: 'full' | 'visual' | 'off';
  autoQuality: boolean;
  /** Show the best earlier lap as a translucent car. */
  ghost: boolean;
}
