import { lerp, smoothstep } from '../core/math';
import type { CarDef } from '../core/types';
import { Biquad, ease, Noise, soft } from './filters';

/**
 * Everything of a car that is not the engine: tyres, road, wind, brakes, nitro, a wall along the door, rain on the roof.
 * Made sample by sample, like the engine, so a long slide never comes round to the same sound again.
 */

/** What the tyres are like to listen to. */
export interface TyreSound {
  /** Note the front and the rear tyres sing at, Hz: big and wide is low. */
  front: number; rear: number;
  /** Clear squeal against rough tearing, 0..1. Drag slicks hardly sing. */
  sing: number;
}

export function tyreSound({ cls, spec, dims }: CarDef): TyreSound {
  const note = (width: number) => 760 * (0.25 / width) ** 0.6 * (1350 / spec.mass) ** 0.35;
  return { front: note(dims.frontWheelWidth ?? dims.wheelWidth) * 1.08, rear: note(dims.wheelWidth), sing: { drift: 1, street: 0.75, drag: 0.45 }[cls] };
}

/** Slides are 0..1; slips are how fast the rubber crosses the road, m/s. */
export interface ChassisInput {
  front: number; rear: number; frontSlip: number; rearSlip: number;
  speed: number; /** 0 in the air. */ ground: number; offroad: number; wet: number; nitro: number; brake: number; scrape: number; rain: number;
  /** Goes up by one with every blow; the part after the point is how hard it was. */
  blows: number;
}

/** What in the rubber rings when it is dragged, as multiples of the lowest note, and how easily each is set off. */
const MODES = [[1, 1.5], [1.58, 0.8], [2.37, 0.45]] as const;

/**
 * One tyre, as it happens on the road: the tread is dragged along, catches, bends, lets go and springs back. Friction that
 * falls with speed keeps that going by itself. The squeal, its roughness and the way it breaks up come out of this; no note is played.
 */
class Tyre {
  private readonly x = [0, 0, 0];
  private readonly v = [0, 0, 0];
  private readonly lid: Biquad;
  private readonly tear: Biquad;
  private readonly rumble: Biquad;
  private load = 1;
  private loadTo = 1;
  private bend = 0;
  private bendTo = 0;
  /** Which of the notes is easiest to set off wanders with the way the tread lies. */
  private readonly lean = [1, 1, 1];
  private readonly leanTo = [1, 1, 1];
  private grit = 0;
  private steady = 0;
  private rest = 0;
  private count = 0;
  constructor(private readonly note: number, private readonly sing: number, private readonly sr: number, private readonly noise: Noise) {
    this.lid = new Biquad('low', 2000, 0.6, sr);
    this.tear = new Biquad('band', 480, 0.5, sr);
    this.rumble = new Biquad('low', 170, 0.8, sr);
  }

  /** @param mud 1 on grass and dirt, where the tread digs in instead of catching */
  tune(slip: number, wet: number, mud: number): void { this.lid.tune(lerp(lerp(2600, 4000, wet), 700, mud)); this.tear.tune(lerp(lerp(380 + 18 * slip, 1500, wet * 0.7), 240, mud)); }

  /** @param slide how far it is from gripping, 0..1  @param slip speed of the rubber over the road, m/s */
  next(slide: number, slip: number, wet: number, mud: number, slow: number, grain: number): number {
    const { x, v, noise, sr } = this, white = noise.next();
    if (this.count-- <= 0) { this.count = Math.round(sr * (0.08 + 0.17 * Math.abs(noise.next()))); this.loadTo = 1 + 0.16 * noise.next(); this.bendTo = 0.07 * noise.next(); for (let i = 0; i < 3; i++) this.leanTo[i] = 1 + 0.55 * noise.next(); }
    this.load += (this.loadTo - this.load) * slow;
    this.bend += (this.bendTo - this.bend) * slow;
    // Grains of the asphalt pass under the tread.
    this.grit += (white - this.grit) * grain;
    const press = slide * this.load * (1 + 3.2 * this.grit), drag = 0.3 + 0.05 * Math.min(slip, 16) + 2.5 * wet, moving = v[0] + v[1] + v[2], rub = drag - moving, fast = Math.abs(rub);
    const force = press * (rub / (fast + 0.03)) * (0.35 + 0.65 / (1 + 9 * rub * rub));
    const w = (6.2832 * this.note * (0.66 + 0.014 * Math.min(slip, 20) + 0.12 * (1 - slide) + this.bend)) / sr, loss = 0.05 + 0.05 * (1 - this.sing);
    for (let i = 0; i < 3; i++) {
      const step = w * MODES[i][0];
      this.lean[i] += (this.leanTo[i] - this.lean[i]) * slow;
      v[i] += step * (MODES[i][1] * this.lean[i] * force - loss * v[i] - x[i]);
      x[i] += step * v[i];
    }
    // The road feels the grip jump every time the tread lets go: that is where the overtones are.
    this.steady += (force - this.steady) * grain * 2;
    const snap = (force - this.steady) / Math.max(0.3, press);
    const howl = (v[0] + v[1] * 0.8 + v[2] * 0.6) / drag, strong = 0.45 + 0.55 * Math.min(1, slip / 9);
    // Rubber gives more one way than the other.
    const voice = soft(1.9 * howl + 0.7);
    this.rest += (voice - this.rest) * grain * 0.3;
    // The hiss of torn rubber comes in time with the howl, so the ear takes them for one thing.
    const torn = this.tear.run(white) * (0.55 + 0.45 * Math.min(2, Math.abs(howl))) * (1.15 - 0.35 * this.sing);
    return this.lid.run(((voice - this.rest) * 0.17 + snap * 0.34) * (0.4 + 0.6 * this.sing) * (1 - wet) * (1 - mud) + torn * (0.34 + 0.2 * mud)) * slide * strong + this.rumble.run(white) * slide * strong * (1 - 0.6 * wet) * 0.7;
  }
}

/** Two tyres, one heard more on each side. Their notes lie well apart: close ones beat against each other, and that is a rattle. */
class Axle {
  private readonly tyres: Tyre[];
  private slide = 0;
  private slip = 0;
  private mud = 0;
  constructor(note: number, sing: number, private readonly sr: number, noise: Noise) { this.tyres = [1, 1.19].map((k) => new Tyre(note * k, sing, sr, noise)); }

  /** Adds to the output. */
  render(left: Float32Array, right: Float32Array, slide: number, slip: number, wet: number, mud: number): void {
    const { sr, tyres: [a, b] } = this;
    if (slide < 0.004 && this.slide < 0.002) { this.slide = 0; return; }
    // A slide that flickers for a moment stays one sound.
    const turn = slide > this.slide ? ease(0.07, sr) : ease(0.26, sr), glide = ease(0.14, sr), slow = ease(0.09, sr), grain = ease(1 / (6.2832 * 260), sr);
    a.tune(this.slip, wet, this.mud); b.tune(this.slip, wet, this.mud);
    for (let i = 0; i < left.length; i++) {
      this.slide += (slide - this.slide) * turn;
      this.slip += (slip - this.slip) * glide;
      this.mud += (mud - this.mud) * slow;
      const l = a.next(this.slide, this.slip, wet, this.mud, slow, grain), r = b.next(this.slide, this.slip, wet, this.mud, slow, grain);
      left[i] += l * 0.55 + r * 0.29;
      right[i] += r * 0.55 + l * 0.29;
    }
  }
}

/** Notes of a dented body, Hz: none fits another, and all die at once. */
const PANELS = [74, 131, 207, 338, 512, 790, 1230, 1870];

export class ChassisVoice {
  private readonly noise: Noise;
  private readonly front: Axle;
  private readonly rear: Axle;
  private readonly road: Biquad;
  private readonly patter: Biquad;
  private readonly wind: Biquad[];
  private readonly spray: Biquad;
  private readonly grass: Biquad[];
  private readonly clods: Biquad;
  private readonly jet: Biquad;
  private readonly hiss: Biquad;
  private readonly pads: Biquad;
  private readonly metal: Biquad[];
  /** A door against concrete grinds; what hisses above that sounds like a broken cable. */
  private readonly file: Biquad;
  private readonly roof: Biquad;
  private readonly panels: Biquad[];
  private readonly crunch: Biquad;
  private blows = 0;
  private blow = 0;
  private smash = 0;
  private thud = 0;
  /** The street answers the tyres and the blows a moment later; without that a car sounds like a model of one. */
  private readonly echo: Float32Array;
  private readonly taps: number[];
  private echoAt = 0;
  private far = 0;
  private readonly now = { speed: 0, ground: 0, offroad: 0, nitro: 0, brake: 0, scrape: 0, rain: 0 };
  private gust = 0;
  private gustTo = 0;
  private shriek = 0.5;
  private shriekTo = 0.5;
  private clod = 0;
  private bump = 0;
  private drop = 0;
  private patting = 0;
  private count = 0;

  /** @param full the player's own car; of the others only the tyres are heard */
  constructor(tyres: TyreSound, private readonly sr: number, private readonly full = true, seed = 1) {
    this.noise = new Noise(seed + 101);
    for (let i = 0; i < 8; i++) this.noise.next();
    this.front = new Axle(tyres.front, tyres.sing, sr, this.noise);
    this.rear = new Axle(tyres.rear, tyres.sing, sr, this.noise);
    this.road = new Biquad('low', 160, 0.8, sr);
    this.patter = new Biquad('band', 750, 0.6, sr);
    this.wind = [0, 1].map(() => new Biquad('low', 300, 0.6, sr));
    this.spray = new Biquad('band', 1300, 0.6, sr);
    this.grass = [new Biquad('band', 520, 0.5, sr), new Biquad('low', 1500, 0.6, sr)];
    this.clods = new Biquad('low', 210, 0.9, sr);
    this.jet = new Biquad('band', 780, 0.8, sr);
    this.hiss = new Biquad('high', 3600, 0.7, sr);
    this.pads = new Biquad('band', 1900, 1.1, sr);
    this.metal = [170, 430, 980].map((f) => new Biquad('band', f, 2.2, sr));
    this.file = new Biquad('low', 1500, 0.6, sr);
    this.panels = PANELS.map((f) => new Biquad('band', f, 7, sr));
    this.crunch = new Biquad('low', 2600, 0.6, sr);
    this.echo = new Float32Array(8192 * Math.ceil(sr / 48000));
    this.taps = [0.013, 0.029, 0.053, 0.097, 0.017, 0.037, 0.067, 0.113].map((t) => Math.round(t * sr));
    this.roof = new Biquad('low', 1400, 0.6, sr);
  }

  render(left: Float32Array, right: Float32Array, x: ChassisInput): void {
    left.fill(0); right.fill(0);
    this.front.render(left, right, x.front * 0.75, x.frontSlip, x.wet, x.offroad);
    this.rear.render(left, right, x.rear, x.rearSlip, x.wet, x.offroad);
    if (!this.full) return;
    const { now, noise, sr } = this, glide = ease(0.06, sr), v = now.speed, roll = smoothstep(2, 45, v);
    this.road.tune(110 + v * 3.2);
    this.patter.tune(560 + v * 9);
    for (const w of this.wind) w.tune(170 + v * 11 * (1 + 0.25 * this.gust));
    this.jet.tune(700 + 260 * now.nitro);
    const tarmac = roll * (1 - now.offroad), gravel = now.offroad * smoothstep(1, 22, v), clods = (gravel * (3 + v * 0.5)) / sr, drops = (now.rain * 420) / sr;
    const air = smoothstep(16, 88, v), slow = ease(0.25, sr), calm = ease(0.12, sr), clodFall = Math.exp(-1 / (0.03 * sr)), knock = ease(0.006, sr), scraped = ease(x.scrape > now.scrape ? 0.05 : 0.2, sr), dropFall = Math.exp(-1 / (0.006 * sr)), pat = ease(0.002, sr);
    if (x.blows !== this.blows) {
      const k = x.blows % 1, fresh = this.smash < 0.15 || k > this.blow * this.smash;
      if (Math.floor(x.blows) !== Math.floor(this.blows) && fresh) { this.blow = k; this.smash = this.thud = 1; }
      this.blows = x.blows;
    }
    const smashFall = Math.exp(-1 / ((0.035 + 0.11 * this.blow) * sr)), thudFall = Math.exp(-1 / (0.05 * sr)), { echo, taps } = this, m = echo.length, dull = ease(1 / (6.2832 * 1500), sr);
    for (let i = 0; i < left.length; i++) {
      let near = (left[i] + right[i]) * 0.5;
      now.speed += (x.speed - now.speed) * glide; now.ground += (x.ground - now.ground) * glide; now.offroad += (x.offroad - now.offroad) * calm;
      now.nitro += (x.nitro - now.nitro) * glide; now.brake += (x.brake - now.brake) * glide; now.scrape += (x.scrape - now.scrape) * scraped; now.rain += (x.rain - now.rain) * glide;
      if (this.count-- <= 0) { this.count = Math.round(sr * 0.03); this.shriekTo = Math.abs(noise.next()); if (noise.next() > 0.8) this.gustTo = noise.next(); }
      this.gust += (this.gustTo - this.gust) * slow;
      this.shriek += (this.shriekTo - this.shriek) * calm;
      const a = noise.next(), b = noise.next(), g = now.ground;
      let mid = this.road.run(a) * (tarmac * 0.34 + gravel * 0.8) * g + this.patter.run(b) * tarmac * 0.035 * g;
      if (x.wet) mid += this.spray.run(a) * roll * x.wet * 0.11 * g;
      if (gravel > 0.001) {
        // Grass brushes along the floor; now and then a lump of earth knocks from below.
        if (Math.abs(b) < clods) this.clod = 0.5 + 0.5 * Math.abs(a);
        this.clod *= clodFall;
        this.bump += (this.clod - this.bump) * knock;
        mid += (this.grass[1].run(this.grass[0].run(b)) * gravel * (0.2 + 0.1 * this.shriek) + this.clods.run(a * this.bump) * 1.6) * g;
      }
      if (now.nitro > 0.001) mid += (this.jet.run(b) * 0.34 + this.hiss.run(a) * 0.05) * now.nitro;
      if (now.brake > 0.001) mid += this.pads.run(a) * now.brake * 0.05;
      if (now.scrape > 0.001) { const k = a * now.scrape * (0.7 + 0.5 * this.shriek); mid += this.file.run(this.metal[0].run(k) * 0.6 + this.metal[1].run(k) * 0.4 + this.metal[2].run(k) * 0.2 * this.shriek); }
      if (this.smash > 0.0005) {
        // Bodywork folds: a dull thud first, then the panels, each answering in its own note, and the crackle of what breaks.
        this.smash *= smashFall; this.thud *= thudFall;
        const k = (a * 0.6 + b * Math.abs(b) * 0.8) * this.smash;
        let ring = 0;
        for (let m = 0; m < PANELS.length; m++) ring += this.panels[m].run(k) * (m < 3 ? 1.5 : 1);
        const crash = (ring + this.crunch.run(k) * 0.6 + this.panels[0].run(this.thud * b) * 3) * this.blow;
        mid += crash;
        near += crash * 0.6;
      }
      if (now.rain > 0.001) {
        // A drop swells in a moment instead of starting with a jump: hundreds of jumps a second are a crackle, not rain.
        if (Math.abs(a) < drops) this.drop = 0.3 + 0.7 * Math.abs(b);
        this.drop *= dropFall;
        this.patting += (this.drop - this.patting) * pat;
        mid += this.roof.run(b * (0.3 + 0.5 * this.patting)) * now.rain * 0.17;
      }
      const w = air * 0.33 * (1 + 0.35 * this.gust);
      // Only what is loud and close comes back: slides and blows, not the road or the wind.
      this.far += (near - this.far) * dull;
      const at = this.echoAt;
      echo[at] = this.far;
      const back = (k: number) => echo[(at - taps[k] + m) % m];
      this.echoAt = at + 1 === m ? 0 : at + 1;
      left[i] += mid + this.wind[0].run(a) * w + back(0) * 0.3 - back(1) * 0.24 + back(2) * 0.19 - back(3) * 0.13;
      right[i] += mid + this.wind[1].run(b) * w + back(4) * 0.3 - back(5) * 0.24 + back(6) * 0.19 - back(7) * 0.13;
    }
  }
}
