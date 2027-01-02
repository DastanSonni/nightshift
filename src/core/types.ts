export type CarId = 'kaze' | 'hachi' | 'brute' | 'vanta' | 'tsuki' | 'adler' | 'bison' | 'velluto' | 'haneul' | 'blitz';
export type TrackId = 'tokyo' | 'touge' | 'industrial' | 'spa' | 'shuto' | 'momiji' | 'laguna' | 'atlanta' | 'daytona' | 'longbeach' | 'arena' | 'strip' | 'pad';
/** Hour a track is lit for. */
export type TimeId = 'dusk' | 'midnight' | 'predawn';
export type ModeId = 'circuit' | 'touge' | 'drift' | 'timeattack' | 'freeroam' | 'drifttest';
/** Modes without a route to follow, laps or a result. */
export const isOpen = (mode: ModeId): boolean => mode === 'freeroam' || mode === 'drifttest';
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
  /** Shortens every gear: above 1 pulls harder and tops out sooner. */
  finalDrive: number;
  /** Shortens first gear alone; the gears above close up toward it. */
  firstGear: number;
  /** 0..1, how well electronics stop the driven tyres from spinning. At 1 full throttle is always the quickest. */
  traction: number;
  /** Pull the driven tyres can put down against their side grip: soft, wide drag tyres hold far more in a straight line. */
  driveGrip: number;
  /** Share of the redline that gives the cleanest start. */
  launchRpm: number;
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
  /** Width of the front wheels where it differs. */
  frontWheelWidth?: number;
}

/** What a car is built for. */
export type CarClass = 'drift' | 'street' | 'drag';

export type EngineLayout = 'i4' | 'i6' | 'v6' | 'v8cross' | 'v8flat' | 'v10';

export interface EngineSound {
  layout: EngineLayout;
  /** Length of the exhaust and of the headers, m: where the pipes ring. */
  pipe: number;
  header: number;
  /** Two notes the silencer lets through best, Hz. */
  voice: [number, number];
  /** Uneven, rough running, 0..1. */
  growl: number;
  /** Sharp edge of a free exhaust, 0..1. */
  rasp: number;
  /** What the silencer lets through at full throttle, Hz: low is muffled, high is an open pipe. */
  lid: number;
  /** Roar of the intake, 0..1, and the note its trumpets are tuned to, Hz. */
  intake: number;
  honk: number;
  /** Whistle and blow-off of the turbo, 0..1, and how the air escapes: in chuffs or in one soft sigh. */
  turbo: number;
  valve?: 'flutter' | 'sigh';
  /** Brings every car to the same loudness; measured, see tests/audio.test.ts. */
  level: number;
  /** Whine of a belt-driven supercharger, 0..1. */
  charger?: number;
  /** How readily it crackles when the gas is lifted, 0..1. */
  pops: number;
}

export interface CarDef {
  id: CarId;
  name: string;
  cls: CarClass;
  kind: string;
  blurb: string;
  price: number;
  repRequired: number;
  spec: VehicleSpec;
  dims: CarDims;
  sound: EngineSound;
  defaultColor: string;
  /** Paints this car was drawn in; offered first in the garage. */
  palette?: string[];
  /** Built for the strip: blower through the bonnet, parachute and wheelie bars. */
  stripped?: boolean;
}

export interface VisualTuning {
  body: string;
  rimColor: string;
  rim: number;
  spoiler: number;
  frontBumper: number;
  rearBumper: number;
  skirts: number;
  exhaust: number;
  /** 0..1, 1 is slammed. */
  lowering: number;
  /** 0..1 */
  tint: number;
  /** Hex colour, or '' for off. */
  neon: string;
}

export type PerfTuning = Record<PerfPart, number>;

/** Free to change at any time. Each is a multiplier on the factory ratio, except traction, 0..1. */
export interface GearTuning {
  final: number;
  first: number;
  /** How far the car's own traction control is turned up toward full. */
  traction: number;
}

export interface CarSetup {
  visual: VisualTuning;
  perf: PerfTuning;
  gearing: GearTuning;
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
