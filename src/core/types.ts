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

/** How a car behaves once its rear has let go. */
export interface DriftProfile {
  /** Cornering force left in a slide, as a share of the tyres' full grip. Bends the path. */
  driftGrip: number;
  /** Side grip the rear axle keeps while sliding, 0..1. */
  rearGrip: number;
  /** Side grip of the front axle while sliding. */
  frontGrip: number;
  /** How hard the handbrake breaks the rear loose, and how much it slows the car. */
  handbrake: number;
  /** Angle held at full lock on the throttle, rad. */
  angle: number;
  /** How fast opposite lock closes the slide or swings it to the other side. */
  countersteer: number;
  /** Heaviness of the swing: high is slow to start and slow to stop. */
  rotationResistance: number;
  /** How fast grip returns after the handbrake is let go, 1/s. */
  recovery: number;
}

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
  drift: DriftProfile;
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

/** Player's own choice for one effect; 'auto' follows the quality preset. */
export interface GraphicsSettings {
  shadows: 'auto' | 'off' | 'low' | 'high';
  bloom: 'auto' | 'off' | 'on';
  reflections: 'auto' | 'off' | 'low' | 'high';
  /** Falling leaves, mist, steam and other things in the air. */
  ambient: 'auto' | 'off' | 'on';
  rain: 'auto' | 'light' | 'medium' | 'dense';
  particles: 'auto' | 'low' | 'medium' | 'high';
  antialias: 'auto' | 'off' | '2x' | '4x';
  /** Multiplies the preset's resolution. */
  resolution: number;
  /** Speed blur and lens effects. */
  motion: 'auto' | 'off' | 'on';
}

export type KeyAction = 'gas' | 'brake' | 'left' | 'right' | 'hand' | 'nitro' | 'camera' | 'reset' | 'music';

export interface GameSettings {
  quality: Quality;
  graphics: GraphicsSettings;
  showFps: boolean;
  mute: boolean;
  /** Key codes, one per action; the arrow keys always steer as well. */
  keys: Record<KeyAction, string>;
  steerSensitivity: number;
  cameraSensitivity: number;
  gamepad: boolean;
  vibration: boolean;
  units: 'kmh' | 'mph';
  /** Track last played in the music player. */
  song: string;
  /** Music paused by the player. */
  musicPaused: boolean;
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
