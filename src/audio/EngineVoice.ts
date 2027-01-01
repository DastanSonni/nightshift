import { clamp01, lerp, smoothstep } from '../core/math';
import type { EngineLayout, EngineSound } from '../core/types';
import { Biquad, ease, Noise, Pipe, soft } from './filters';

/**
 * Engine sound from the firing order up, made sample by sample while the car drives: each cylinder lets a pressure
 * pulse into the exhaust of its bank, the pipes ring at their own length, and the silencer colours the sum.
 * Nothing is looped, so nothing repeats, and the pipes stay put while the revs move.
 */

/** When each cylinder fires (0..1 of two crank turns) and into which bank. */
export const FIRING: Record<EngineLayout, { at: number[]; bank: number[] }> = (() => {
  const even = (bank: number[]) => ({ at: bank.map((_, i) => i / bank.length), bank });
  return {
    i4: even([0, 0, 0, 0]),
    i6: even([0, 0, 0, 0, 0, 0]),
    v6: even([0, 1, 0, 1, 0, 1]),
    // A cross-plane crank fires two cylinders of one bank in a row: the burble of an American V8.
    v8cross: even([0, 1, 0, 0, 1, 0, 1, 1]),
    v8flat: even([0, 1, 0, 1, 0, 1, 0, 1]),
    // A 90-degree V10 on shared crankpins: 54 and 90 degrees by turns.
    v10: { at: Array.from({ length: 10 }, (_, i) => (Math.floor(i / 2) * 144 + (i % 2) * 54) / 720), bank: [0, 1, 0, 1, 0, 1, 0, 1, 0, 1] },
  };
})();

/** Share of the two crank turns an exhaust valve is open, and an intake valve after it. */
const OPEN = 0.33;
const SUCK = 0.3;
const SINE = Float32Array.from({ length: 1025 }, (_, i) => Math.sin((Math.PI * i) / 1024));

interface Cylinder {
  at: number; bank: number;
  /** How well it breathes, and how much later than its brothers its pulse arrives, s. */
  trait: number; lag: number;
  /** Strength of the pulse that is out now, samples since it began, and its decay so far. */
  amp: number; t: number; fall: number; age: number; suck: number;
}

/** What the driver and the road ask of the engine right now. */
export interface EngineInput { rpm: number; load: number; nitro: number; /** 1 while the gearbox has cut the ignition. */ cut: number; /** Counts bangs in the exhaust; the fraction is how loud the last one is. */ bangs: number }

export class EngineVoice {
  private readonly cylinders: Cylinder[];
  private readonly noise: Noise;
  private readonly pipes: { header: Pipe; main: Pipe }[];
  private readonly voices: Biquad[];
  private readonly thump: Biquad[];
  private readonly lids: Biquad[];
  private readonly honk: Biquad;
  private readonly breath: Biquad;
  private readonly valve: Biquad;
  private readonly rattle: Biquad;
  private readonly flow = [0, 0];
  /** The street answers a moment later, differently on each side. */
  private readonly echo: Float32Array;
  private readonly taps: number[];
  private echoAt = 0;
  private phase = 0;
  private next = 0;
  private rpm: number;
  private load = 0;
  private nitro = 0;
  private fuel = 1;
  private kick = 0;
  private hunt = 0;
  private huntTo = 0;
  private bangs = 0;
  private bang = 0;
  private bangFall = 0;
  private spool = 0;
  private sigh = 0;
  private sighed = 0;
  private chuff = 0;
  private whistle = 0;
  private belt = 0;
  private tick = 0;
  private count = 0;

  /** @param full the player's own car: intake, blower, turbo and the street around it */
  constructor(private readonly sound: EngineSound, private readonly idle: number, private readonly redline: number, private readonly sr: number, private readonly full = true, seed = 1) {
    const { at, bank } = FIRING[sound.layout], noise = (this.noise = new Noise(seed + 11));
    for (let i = 0; i < 8; i++) noise.next();
    // The cylinders of one car always breathe the same way, whoever drives it.
    const build = new Noise(Math.round(sound.pipe * 1000 + sound.header * 7000));
    for (let i = 0; i < 8; i++) build.next();
    this.cylinders = at.map((a, i) => ({ at: a, bank: bank[i], trait: 1 + build.next() * (0.05 + 0.2 * sound.growl), lag: (0.5 + 0.5 * build.next()) * (0.00022 + 0.0006 * sound.growl), amp: 0, t: 0, fall: 0, age: 9, suck: 9 }));
    this.pipes = [1, 1.09].map((k) => ({ header: new Pipe(sound.header * k, 0.42, sr), main: new Pipe(sound.pipe * k, 0.4, sr) }));
    this.voices = [0, 1].flatMap(() => [new Biquad('peak', sound.voice[0], 0.9, sr, 6), new Biquad('peak', sound.voice[1], 1.1, sr, 5)]);
    this.thump = [0, 1].map(() => new Biquad('high', 34, 0.7, sr));
    this.lids = [0, 1, 2, 3].map(() => new Biquad('low', 900, 0.65, sr));
    this.honk = new Biquad('band', sound.honk, 1.4, sr);
    this.breath = new Biquad('low', 3200, 0.7, sr);
    this.valve = new Biquad('band', 2400, 0.9, sr);
    this.rattle = new Biquad('band', 3900, 1.5, sr);
    this.echo = new Float32Array(2048 * Math.ceil(sr / 48000));
    this.taps = [0.0071, 0.0137, 0.0231, 0.0089, 0.0162, 0.0283].map((s) => Math.round(s * sr));
    this.rpm = idle;
  }

  render(left: Float32Array, right: Float32Array, input: EngineInput): void {
    const { sound, sr, noise, cylinders, pipes, voices, thump, lids, flow, full } = this, twin = this.sound.layout[0] === 'v', n = left.length, { growl, rasp } = sound;
    const quick = ease(0.014, sr), gas = ease(input.load > this.load ? 0.018 : 0.04, sr), spark = ease(0.004, sr);
    this.nitro += (input.nitro - this.nitro) * (1 - Math.exp(-left.length / (0.05 * sr)));
    // Filters follow in steps of one block, far too short to hear.
    const rev = clamp01((this.rpm - this.idle * 0.6) / (this.redline - this.idle * 0.6)), on = this.load * this.fuel, slow = 1 - smoothstep(900, 3000, this.rpm);
    const cycle = 120 / this.rpm, rise = (0.00016 + (0.0085 - 0.003 * on) * cycle) * sr, decay = Math.exp(-1 / rise), hiss = (0.1 + 0.35 * rasp) * (0.35 + 0.65 * on) + 0.5 * slow;
    const shut = sound.lid * (0.26 + 0.06 * rev), open = sound.lid * (0.5 + 0.5 * rev), cut = lerp(shut, open, on ** 0.8) * (1 + 0.35 * this.nitro);
    for (const l of lids) l.tune(cut);
    const edge = ease(1 / (2 * Math.PI * (350 + 700 * on + 300 * rasp)), sr), boom = 0.55 + 0.45 * growl, bright = (0.5 + 0.5 * rasp) * (0.35 + 0.95 * on);
    const drive = 0.5 + on * (0.55 + 0.6 * rasp), makeup = 1 / (0.45 + 0.55 * drive), jet = (0.55 + 1.1 * rasp) * (0.45 + 0.55 * on);
    const loud = sound.level * lerp(lerp(2.5, 1.5, Math.sqrt(rev)), lerp(1.2, 1.25, rev), on) * (1 + 0.15 * this.nitro), blow = 0.45 + 0.75 * on, push = 0.5 - 0.15 * on;
    const wander = ease(0.11, sr), sweepStep = 1024 / OPEN, sucked = 1024 / SUCK, intake = full ? sound.intake * on * (0.25 + 0.75 * rev) : 0, ticking = full ? 0.018 * (1 - 0.6 * on) : 0;
    this.honk.tune(sound.honk * (0.85 + 0.35 * rev));
    const spooling = ease(input.load > 0.5 ? 0.55 : 0.28, sr), wants = input.load * (input.cut ? 0.3 : 1) * smoothstep(0.22, 0.75, rev);
    const { turbo } = sound, charger = sound.charger ?? 0, flutter = sound.valve === 'flutter';
    if (input.bangs !== this.bangs) { if (Math.floor(input.bangs) !== Math.floor(this.bangs)) { this.bang = (input.bangs % 1) * 9; this.bangFall = 1; } this.bangs = input.bangs; }
    // Shut the throttle on a spinning turbo and the air has to go somewhere.
    if (full && turbo > 0 && this.spool > 0.3 && (input.load < 0.35 || input.cut > 0) && this.sigh < 0.02) { this.sigh = this.spool; this.sighed = 0; this.spool *= 0.45; }
    this.valve.tune(flutter ? 1500 + 900 * this.sigh : 1300 + 2600 * this.sigh);
    const sighFall = Math.exp(-1 / ((flutter ? 0.2 : 0.13) * sr)), kickFall = Math.exp(-1 / (0.05 * sr)), bangDecay = Math.exp(-1 / ((0.011 + 0.012 * growl) * sr)), tickFall = Math.exp(-1 / (0.0009 * sr));

    for (let i = 0; i < n; i++) {
      this.rpm += (input.rpm - this.rpm) * quick;
      this.load += (input.load - this.load) * gas;
      const fuel = input.cut ? 0.06 : 1;
      if (this.fuel < 0.3 && fuel === 1 && !this.kick) this.kick = input.load;
      this.fuel += (fuel - this.fuel) * spark;
      this.kick *= kickFall;
      if (this.kick < 0.001) this.kick = 0;
      // At idle the revs never quite stand still.
      if (this.count-- <= 0) { this.count = Math.round(sr * (0.06 + 0.12 * Math.abs(noise.next()))); this.huntTo = noise.next() * (0.005 + 0.04 * slow * (0.5 + growl)); }
      this.hunt += (this.huntTo - this.hunt) * wander;
      const step = (this.rpm * (1 + this.hunt)) / 120 / sr;
      this.phase += step;
      const c = cylinders[this.next], due = c.at;
      if (this.phase >= due) {
        const late = (this.phase - due) / step;
        // Off the gas the mixture burns badly: some strokes barely fire, and now and then one goes off in the pipe.
        const loose = lerp(0.1 + 0.55 * (1 - slow) * sound.pops + slow * (0.16 + 0.3 * growl), 0.09 + 0.12 * growl, this.load);
        c.amp = Math.max(0.1, c.trait * (1 + noise.next() * loose));
        if (this.load < 0.15 && rev > 0.35 && noise.next() > 1 - 0.14 * sound.pops) c.amp *= 2 + 2 * sound.pops;
        c.t = late - c.lag * sr - noise.next() * (0.00006 + 0.0009 * slow) * sr;
        c.fall = 1; c.age = 0;
        this.tick = 1;
        if (++this.next === cylinders.length) { this.next = 0; this.phase -= 1; }
      }
      let a = 0, b = 0, suction = 0;
      for (let k = 0; k < cylinders.length; k++) {
        const y = cylinders[k];
        if (y.age < OPEN) {
          y.t++;
          if (y.t > 0) {
            y.fall *= decay;
            const gasOut = y.amp * ((y.t / rise) * y.fall * 2.718 * blow * (1 + noise.next() * hiss) * (0.4 + 0.6 * this.fuel) + push * SINE[(y.age * sweepStep) | 0]);
            if (y.bank) b += gasOut; else a += gasOut;
          }
          y.age += step;
          if (y.age >= OPEN) y.suck = 0;
        } else if (y.suck < SUCK) { suction += SINE[(y.suck * sucked) | 0] * y.trait; y.suck += step; }
      }
      if (this.bang) {
        this.bangFall *= bangDecay;
        const x = this.bang * this.bangFall * (0.6 + 0.9 * noise.next());
        a += x; b += x * 0.8;
        if (this.bangFall < 0.002) this.bang = 0;
      }
      const hit = loud * (1 + 0.45 * this.kick);
      let l = 0, r = 0;
      for (let p = 0; p < 2; p++) {
        // One bank means one pipe.
        if (p && !twin) break;
        let x = thump[p].run(pipes[p].main.run(pipes[p].header.run(p ? b : a)));
        flow[p] += (x - flow[p]) * edge;
        // What leaves an open pipe is the change of the flow as much as the flow itself: that carries further than the boom.
        x = flow[p] * boom + (x - flow[p]) * bright * 2.2;
        x = soft(x * drive * 0.55) * makeup;
        // Gas tearing out of the pipe hisses in time with the pulses. Without it an engine is an organ.
        x += noise.next() * Math.abs(x) * jet;
        x = lids[p * 2 + 1].run(lids[p * 2].run(voices[p * 2 + 1].run(voices[p * 2].run(x))));
        if (p) { l += x * 0.68; r += x; } else if (twin) { l += x; r += x * 0.68; } else l = r = x * 1.3;
      }
      l *= hit; r *= hit;
      if (full) {
        const { echo } = this, m = echo.length, w = this.echoAt;
        echo[w] = (l + r) * 0.5;
        const [t0, t1, t2, t3, t4, t5] = this.taps;
        l += echo[(w - t0 + m) % m] * 0.26 - echo[(w - t1 + m) % m] * 0.2 + echo[(w - t2 + m) % m] * 0.15;
        r += echo[(w - t3 + m) % m] * 0.26 - echo[(w - t4 + m) % m] * 0.2 + echo[(w - t5 + m) % m] * 0.15;
        this.echoAt = w + 1 === m ? 0 : w + 1;
        const air = this.breath.run(this.honk.run(suction * (1 + 0.5 * noise.next()))) * intake * 0.55;
        this.tick *= tickFall;
        let extra = air + this.rattle.run(noise.next() * this.tick) * ticking;
        if (turbo) {
          this.spool += (wants - this.spool) * spooling;
          this.whistle += (1700 + 3900 * this.spool * (0.5 + 0.5 * rev)) * (1 + 6 * this.hunt + 0.03 * noise.next()) / sr;
          if (this.whistle >= 1) this.whistle -= 1;
          extra += Math.sin(this.whistle * 6.2832) * this.spool * this.spool * turbo * 0.007;
          if (this.sigh > 0.0005) {
            this.sigh *= sighFall; this.sighed += 1 / sr;
            this.chuff += (23 - 22 * Math.min(0.45, this.sighed)) / sr;
            if (this.chuff >= 1) this.chuff -= 1;
            extra += this.valve.run(noise.next()) * this.sigh * turbo * (flutter ? 0.95 * (1 - this.chuff) ** 2 * Math.min(1, this.chuff * 12) : 0.45) * Math.min(1, this.sighed * 90);
          }
        }
        if (charger) {
          this.belt += (this.rpm / 60) * 11.6 * (1 + 0.006 * noise.next()) / sr;
          if (this.belt >= 1) this.belt -= 1;
          const w6 = this.belt * 6.2832;
          extra += (Math.sin(w6) + 0.55 * Math.sin(2 * w6 + 0.4) + 0.3 * Math.sin(3 * w6)) * charger * (0.006 + 0.04 * this.load) * (0.25 + 0.75 * rev);
        }
        l += extra; r += extra;
      }
      left[i] = l; right[i] = r;
    }
  }
}
