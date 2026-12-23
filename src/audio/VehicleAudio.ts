import { clamp, clamp01, lerp, smoothstep } from '../core/math';
import type { CarDef } from '../core/types';
import type { Vehicle } from '../vehicle/Vehicle';
import type { AudioManager } from './AudioManager';

const REF_RPM = 3000;
const cache = new Map<string, AudioBuffer>();

/**
 * One loop of an engine at 3000 rpm, built from individual firing pulses. Each cylinder is slightly
 * different, which is what gives an engine its lumpy character once it is pitched by rpm.
 */
function engineLoop(ctx: AudioContext, def: CarDef, load: boolean): AudioBuffer {
  const key = `${def.id}:${load}`, hit = cache.get(key);
  if (hit) return hit;
  const { cylinders, growl } = def.sound, sr = ctx.sampleRate, cycle = 120 / REF_RPM, cycles = 12, n = Math.round(sr * cycle * cycles);
  const buf = ctx.createBuffer(1, n, sr), out = buf.getChannelData(0), gap = (cycle * sr) / cylinders;
  let seed = 99;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const trait = Array.from({ length: cylinders }, (_, i) => ({ a: 1 + (rand() - 0.5) * (0.35 + growl * 0.5), t: (growl > 0.8 ? [0, 0.16, -0.1, 0.05][i % 4] : (rand() - 0.5) * 0.05) * gap }));
  const body = 95 + (1 - growl) * 90, bite = load ? 640 + (1 - growl) * 700 : 330, pulse = Math.round(sr * 0.022);
  for (let c = 0; c < cycles; c++) {
    for (let k = 0; k < cylinders; k++) {
      const at = Math.round(c * cycle * sr + k * gap + trait[k].t), amp = trait[k].a * (0.94 + rand() * 0.12);
      for (let i = 0; i < pulse; i++) {
        const s = i / sr, e = Math.exp(-s * (load ? 150 : 210));
        const v = Math.sin(2 * Math.PI * body * s) * e * 1.1 + Math.sin(2 * Math.PI * bite * s) * Math.exp(-s * 420) * (load ? 0.75 : 0.25) + (rand() - 0.5) * Math.exp(-s * 520) * (load ? 0.7 : 0.25);
        out[(at + i + n) % n] += v * amp;
      }
    }
  }
  let peak = 0;
  for (let i = 0; i < n; i++) { out[i] = Math.tanh(out[i] * (load ? 1.5 : 1)); peak = Math.max(peak, Math.abs(out[i])); }
  for (let i = 0; i < n; i++) out[i] *= 0.8 / peak;
  cache.set(key, buf);
  return buf;
}

/** Continuous sound of one car: engine, turbo, tyres, wind, nitro. Rivals get a lighter version. */
export class VehicleAudio {
  private readonly out: GainNode;
  private readonly pan: StereoPannerNode;
  private readonly sources: AudioScheduledSourceNode[] = [];
  private readonly on: { src: AudioBufferSourceNode; gain: GainNode };
  private readonly off: { src: AudioBufferSourceNode; gain: GainNode };
  private readonly filter: BiquadFilterNode;
  private readonly turbo?: { osc: OscillatorNode; gain: GainNode };
  private readonly loops: Record<string, { gain: GainNode; filter: BiquadFilterNode }> = {};
  private spool = 0;
  private wasNitro = false;
  private wasHand = false;
  private wasThrottle = 0;
  /** Deepest slide of the drift that is going on, 0..1. */
  private deep = 0;
  /** Set for one frame when the exhaust pops; the model shows a flash. */
  popped = false;

  constructor(private readonly audio: AudioManager, private readonly car: Vehicle, private readonly raining: boolean) {
    const { ctx } = audio;
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.pan = ctx.createStereoPanner();
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.connect(this.out).connect(this.pan).connect(audio.engineBus);
    const loop = (load: boolean) => {
      const src = ctx.createBufferSource(), gain = ctx.createGain();
      src.buffer = engineLoop(ctx, car.def, load);
      src.loop = true;
      gain.gain.value = 0;
      src.connect(gain).connect(this.filter);
      src.start();
      this.sources.push(src);
      return { src, gain };
    };
    this.on = loop(true);
    this.off = loop(false);
    if (!car.isPlayer) return;
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.type = 'sine';
    gain.gain.value = 0;
    osc.connect(gain).connect(audio.engineBus);
    osc.start();
    this.sources.push(osc);
    this.turbo = { osc, gain };
    this.noiseLoop('squeal', 'bandpass', 1150, 5);
    this.noiseLoop('scrub', 'bandpass', 520, 1.1);
    this.noiseLoop('wind', 'lowpass', 500, 0.4);
    this.noiseLoop('road', 'lowpass', 180, 0.6);
    this.noiseLoop('nitro', 'bandpass', 2100, 0.7);
    this.noiseLoop('brake', 'bandpass', 2900, 16);
    this.noiseLoop('scrape', 'bandpass', 2300, 3);
    if (raining) this.noiseLoop('rain', 'bandpass', 3400, 0.35);
  }

  private noiseLoop(name: string, type: BiquadFilterType, freq: number, q: number): void {
    const { ctx, noise, sfxBus } = this.audio, src = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
    src.buffer = noise; src.loop = true;
    filter.type = type; filter.frequency.value = freq; filter.Q.value = q;
    gain.gain.value = 0;
    src.connect(filter).connect(gain).connect(sfxBus);
    src.start(0, Math.random());
    this.sources.push(src);
    this.loops[name] = { gain, filter };
  }

  private level(name: string, v: number, freq?: number): void {
    const l = this.loops[name], t = this.audio.ctx.currentTime;
    l.gain.gain.setTargetAtTime(v, t, 0.045);
    if (freq) l.filter.frequency.setTargetAtTime(freq, t, 0.06);
  }

  /** @param distance to the listener  @param side -1 left .. 1 right */
  update(dt: number, distance: number, side: number, sheltered: boolean): void {
    const { car, audio } = this, { physics: p, controls } = car, t = audio.ctx.currentTime, def = car.def.sound;
    const throttle = p.gear < 0 ? controls.brake : controls.throttle, rev = clamp01(p.rpm / car.spec.redline), rate = clamp(p.rpm / REF_RPM, 0.22, 3.6);
    const load = p.shiftTimer > 0 ? 0.15 : throttle, boost = car.nitro.active ? 1 : 0;
    // A little pitch flutter at idle keeps the loop from sounding like a loop.
    const flutter = 1 + Math.sin(t * 31) * 0.006 * (1 - rev);
    this.on.src.playbackRate.setTargetAtTime(rate * flutter, t, 0.02);
    this.off.src.playbackRate.setTargetAtTime(rate * flutter * 0.997, t, 0.02);
    this.on.gain.gain.setTargetAtTime(load * (0.55 + rev * 0.45), t, 0.035);
    this.off.gain.gain.setTargetAtTime((1 - load * 0.75) * 0.5, t, 0.05);
    this.filter.frequency.setTargetAtTime(600 + rev * 3600 + load * 2600 + boost * 3000, t, 0.05);
    const near = car.isPlayer ? 0.5 / (1 + (Math.max(0, distance - 9) / 14) ** 2) : 0.6 / (1 + (distance / 9) ** 2);
    this.out.gain.setTargetAtTime(near * (1 + boost * 0.35), t, 0.05);
    this.pan.pan.setTargetAtTime(clamp(side, -0.85, 0.85), t, 0.06);
    this.popped = false;
    if (!car.isPlayer) { this.popped = p.justShifted > 0 && Math.random() < 0.5; return; }

    this.spool += (load * smoothstep(0.3, 0.85, rev) - this.spool) * Math.min(1, dt * 2.6);
    this.turbo!.osc.frequency.setTargetAtTime(2200 + this.spool * 6200, t, 0.05);
    this.turbo!.gain.gain.setTargetAtTime(this.spool * def.turbo * 0.022, t, 0.05);

    const slide = Math.max(...p.wheels.map((w) => w.slide)), v = p.planarSpeed, grounded = p.grounded ? 1 : 0;
    // The rear axle sings, higher the faster the rubber crosses the road; a wide angle adds a rough tear underneath.
    const cross = v * Math.sin(Math.min(Math.abs(p.slipAngle), 1.5)), rear = Math.max(p.wheels[2].slide, p.wheels[3].slide), warble = Math.sin(t * 23) * 18 + Math.sin(t * 61) * 9;
    this.level('squeal', slide * grounded * (this.raining ? 0.12 : 0.34 + 0.42 * smoothstep(1, 11, cross)) * smoothstep(3, 10, v), 760 + v * 6 + cross * 26 + warble);
    this.level('scrub', grounded * (this.raining ? 0.5 * slide : 0.16 * slide + 0.3 * rear * smoothstep(0.3, 0.9, Math.abs(p.slipAngle))), 420 + cross * 16);
    this.deep = Math.max(this.deep, p.driftAmount * smoothstep(3, 10, cross));
    if (this.deep > 0.35 && p.driftAmount < 0.4 && Math.abs(p.slipAngle) < 0.12) { if (grounded && !this.raining && v > 8) audio.bite(this.deep); this.deep = 0; }
    this.level('wind', smoothstep(14, 85, v) * 0.42, 320 + v * 13);
    this.level('road', smoothstep(2, 40, v) * grounded * (p.mods.offroad ? 1.5 : 0.5), 130 + v * 4);
    this.level('nitro', boost * 0.42);
    this.level('brake', controls.brake > 0.5 && p.speed > 7 ? 0.16 * smoothstep(7, 25, p.speed) : 0, 2500 + v * 14);
    this.level('scrape', car.scrape > 0 && v > 3 ? 0.55 * clamp01(v / 25) : 0, 1500 + v * 30);
    if (this.raining) this.level('rain', sheltered ? 0.01 : 0.085);

    if (p.justShifted) audio.shift(p.justShifted > 0, def.turbo);
    const lifted = this.wasThrottle > 0.7 && controls.throttle < 0.4 && rev > 0.66;
    if ((p.justShifted > 0 && rev > 0.75 && Math.random() < 0.65) || (lifted && Math.random() < 0.8)) { audio.backfire(); this.popped = true; }
    if (lifted) this.wasThrottle = 0; else this.wasThrottle = lerp(this.wasThrottle, controls.throttle, Math.min(1, dt * 12));
    if (car.nitro.active && !this.wasNitro) audio.nitroStart();
    if (controls.handbrake && !this.wasHand && v > 2) audio.handbrake();
    this.wasNitro = car.nitro.active;
    this.wasHand = controls.handbrake;
    if (car.impact > 0) audio.hit(car.impact);
  }

  dispose(): void {
    const t = this.audio.ctx.currentTime;
    this.out.gain.setTargetAtTime(0, t, 0.03);
    this.turbo?.gain.gain.setTargetAtTime(0, t, 0.03);
    for (const l of Object.values(this.loops)) l.gain.gain.setTargetAtTime(0, t, 0.03);
    this.sources.forEach((s) => s.stop(t + 0.2));
    setTimeout(() => this.pan.disconnect(), 400);
  }
}
