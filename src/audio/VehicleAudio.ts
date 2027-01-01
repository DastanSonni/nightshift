import { clamp, clamp01, lerp, smoothstep } from '../core/math';
import type { Vehicle } from '../vehicle/Vehicle';
import type { AudioManager } from './AudioManager';
import { engineLoop, loopShares, loopSpeeds, squealLoop } from './EngineSynth';

const cache = new Map<string, AudioBuffer>();

function buffer(ctx: AudioContext, key: string, make: () => Float32Array<ArrayBuffer>): AudioBuffer {
  let hit = cache.get(key);
  if (!hit) {
    const data = make();
    hit = ctx.createBuffer(1, data.length, ctx.sampleRate);
    hit.copyToChannel(data, 0);
    cache.set(key, hit);
  }
  return hit;
}

/** Continuous sound of one car: engine, turbo, tyres, wind, nitro. Rivals get a lighter version. */
export class VehicleAudio {
  private readonly out: GainNode;
  private readonly pan: StereoPannerNode;
  private readonly sources: AudioScheduledSourceNode[] = [];
  /** Loops of the engine at several speeds, each with the throttle open and shut. They run in step. */
  private readonly bands: { rpm: number; src: AudioBufferSourceNode; gain: GainNode; load: boolean }[] = [];
  private readonly speeds: number[];
  private readonly shares: number[] = [];
  private readonly onBus: GainNode;
  private readonly offBus: GainNode;
  private readonly filter: BiquadFilterNode;
  private readonly turbo?: { osc: OscillatorNode; gain: GainNode };
  private readonly charger?: { oscs: OscillatorNode[]; gain: GainNode };
  private readonly squeal?: AudioBufferSourceNode;
  private far = -1;
  private doppler = 1;
  /** Crackles still to come after a lift, and the time to the next, s. */
  private crackles = 0;
  private nextCrackle = 0;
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
    this.onBus = ctx.createGain(); this.offBus = ctx.createGain();
    for (const bus of [this.onBus, this.offBus]) { bus.gain.value = 0; bus.connect(this.filter); }
    const { def, spec } = car, { idleRpm, redline } = def.spec, t = ctx.currentTime + 0.02;
    this.speeds = loopSpeeds(idleRpm, redline, car.isPlayer);
    for (const load of [true, false]) {
      for (const rpm of this.speeds) {
        const src = ctx.createBufferSource(), gain = ctx.createGain();
        src.buffer = buffer(ctx, `${def.id}:${rpm}:${load}`, () => engineLoop(def.sound, rpm, load, ctx.sampleRate));
        src.loop = true;
        src.playbackRate.value = spec.idleRpm / rpm;
        gain.gain.value = 0;
        src.connect(gain).connect(load ? this.onBus : this.offBus);
        src.start(t);
        this.sources.push(src);
        this.bands.push({ rpm, src, gain, load });
      }
    }
    if (!car.isPlayer) return;
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.type = 'sine';
    gain.gain.value = 0;
    osc.connect(gain).connect(audio.engineBus);
    osc.start();
    this.sources.push(osc);
    this.turbo = { osc, gain };
    if (def.sound.charger) {
      const whine = ctx.createGain(), oscs = [1, 2.01].map((_, i) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = i ? 'sine' : 'triangle'; g.gain.value = i ? 0.35 : 1; o.connect(g).connect(whine); o.start(); this.sources.push(o); return o; });
      whine.gain.value = 0;
      whine.connect(audio.engineBus);
      this.charger = { oscs, gain: whine };
    }
    this.squeal = this.noiseLoop('squeal', 'lowpass', 4200, 0.5, buffer(ctx, 'squeal', () => squealLoop(ctx.sampleRate)));
    this.noiseLoop('scrub', 'bandpass', 520, 1.1);
    this.noiseLoop('wind', 'lowpass', 500, 0.4);
    this.noiseLoop('road', 'lowpass', 180, 0.6);
    this.noiseLoop('nitro', 'bandpass', 2100, 0.7);
    this.noiseLoop('brake', 'bandpass', 2900, 16);
    this.noiseLoop('scrape', 'bandpass', 2300, 3);
    if (raining) this.noiseLoop('rain', 'bandpass', 3400, 0.35);
  }

  private noiseLoop(name: string, type: BiquadFilterType, freq: number, q: number, sound = this.audio.noise): AudioBufferSourceNode {
    const { ctx, sfxBus } = this.audio, src = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
    src.buffer = sound; src.loop = true;
    filter.type = type; filter.frequency.value = freq; filter.Q.value = q;
    gain.gain.value = 0;
    src.connect(filter).connect(gain).connect(sfxBus);
    src.start(0, Math.random());
    this.sources.push(src);
    this.loops[name] = { gain, filter };
    return src;
  }

  private level(name: string, v: number, freq?: number): void {
    const l = this.loops[name], t = this.audio.ctx.currentTime;
    l.gain.gain.setTargetAtTime(v, t, 0.045);
    if (freq) l.filter.frequency.setTargetAtTime(freq, t, 0.06);
  }

  /** @param distance to the listener  @param side -1 left .. 1 right */
  update(dt: number, distance: number, side: number, sheltered: boolean): void {
    const { car, audio } = this, { physics: p, controls } = car, t = audio.ctx.currentTime, def = car.def.sound;
    const throttle = p.gear < 0 ? controls.brake : controls.throttle, rev = clamp01(p.rpm / car.spec.redline);
    const load = p.shiftTimer > 0 ? 0.15 : throttle, boost = car.nitro.active ? 1 : 0;
    // A rival that closes in sounds higher than one that leaves. A jump is the camera cutting, not the car.
    const closing = this.far < 0 || dt <= 0 ? 0 : (this.far - distance) / dt;
    this.far = distance;
    if (!car.isPlayer && Math.abs(closing) < 120) this.doppler += (343 / (343 - closing) - this.doppler) * Math.min(1, dt * 8);
    // A little pitch flutter at idle keeps the loop from sounding like a loop.
    const flutter = 1 + (Math.sin(t * 31) * 0.005 + Math.sin(t * 7.3) * 0.007) * (1 - rev), rpm = Math.max(500, p.rpm) * flutter * this.doppler;
    loopShares(this.speeds, p.rpm, this.shares);
    this.bands.forEach((b, i) => {
      // The same curve for every loop keeps them in step.
      b.src.playbackRate.setTargetAtTime(rpm / b.rpm, t, 0.02);
      b.gain.gain.setTargetAtTime(this.shares[i % this.speeds.length], t, 0.03);
    });
    this.onBus.gain.setTargetAtTime(load ** 0.7 * (0.62 + rev * 0.5), t, 0.035);
    this.offBus.gain.setTargetAtTime((1 - load * 0.85) * (0.8 + rev * 0.35), t, 0.05);
    this.filter.frequency.setTargetAtTime((car.isPlayer ? 3200 + rev * 6000 + load * 5000 : 1200 + 9000 / (1 + distance / 25)) + boost * 3000, t, 0.05);
    const near = car.isPlayer ? 0.5 / (1 + (Math.max(0, distance - 9) / 14) ** 2) : 0.6 / (1 + (distance / 9) ** 2);
    this.out.gain.setTargetAtTime(near * (1 + boost * 0.35), t, 0.05);
    this.pan.pan.setTargetAtTime(clamp(side, -0.85, 0.85), t, 0.06);
    this.popped = false;
    if (!car.isPlayer) { this.popped = p.justShifted > 0 && Math.random() < 0.5; return; }

    this.spool += (load * smoothstep(0.3, 0.85, rev) - this.spool) * Math.min(1, dt * 2.6);
    this.turbo!.osc.frequency.setTargetAtTime(2200 + this.spool * 6200, t, 0.05);
    this.turbo!.gain.gain.setTargetAtTime(this.spool * def.turbo * 0.022, t, 0.05);

    if (this.charger) {
      this.charger.oscs.forEach((o, i) => o.frequency.setTargetAtTime((p.rpm / 60) * 13.4 * (i ? 2.01 : 1), t, 0.02));
      this.charger.gain.gain.setTargetAtTime(def.charger! * (0.012 + 0.05 * load) * smoothstep(0.15, 0.8, rev), t, 0.05);
    }

    const slide = Math.max(...p.wheels.map((w) => w.slide)), v = p.planarSpeed, grounded = p.grounded ? 1 : 0;
    // The rear axle sings, higher the faster the rubber crosses the road; a wide angle adds a rough tear underneath.
    const cross = v * Math.sin(Math.min(Math.abs(p.slipAngle), 1.5)), rear = Math.max(p.wheels[2].slide, p.wheels[3].slide), warble = Math.sin(t * 23) * 18 + Math.sin(t * 61) * 9;
    const burn = rear * grounded * (1 - smoothstep(4, 10, v));
    this.level('squeal', burn * (this.raining ? 0.07 : 0.3) + slide * grounded * (this.raining ? 0.08 : 0.22 + 0.3 * smoothstep(1, 11, cross)) * smoothstep(3, 10, v));
    // Front tyres pushed wide squeal higher than a rear axle in a slide.
    this.squeal!.playbackRate.setTargetAtTime(0.74 + cross * 0.016 + v * 0.002 + 0.16 * Math.max(0, slide - rear) + burn * (0.16 + 0.07 * Math.sin(t * 5.3)) + warble * 0.0012, t, 0.06);
    this.level('scrub', burn * 0.5 + grounded * (this.raining ? 0.5 * slide : 0.16 * slide + 0.3 * rear * smoothstep(0.3, 0.9, Math.abs(p.slipAngle))), 420 + cross * 16);
    this.deep = Math.max(this.deep, p.driftAmount * smoothstep(3, 10, cross));
    if (this.deep > 0.35 && p.driftAmount < 0.4 && Math.abs(p.slipAngle) < 0.12) { if (grounded && !this.raining && v > 8) audio.bite(this.deep); this.deep = 0; }
    this.level('wind', smoothstep(14, 85, v) * 0.42, 320 + v * 13);
    this.level('road', smoothstep(2, 40, v) * grounded * (p.mods.offroad ? 1.5 : 0.5), 130 + v * 4);
    this.level('nitro', boost * 0.42);
    this.level('brake', controls.brake > 0.5 && p.speed > 7 ? 0.16 * smoothstep(7, 25, p.speed) : 0, 2500 + v * 14);
    this.level('scrape', car.scrape > 0 && v > 3 ? 0.55 * clamp01(v / 25) : 0, 1500 + v * 30);
    if (this.raining) this.level('rain', sheltered ? 0.01 : 0.085);

    if (p.justShifted) audio.shift(p.justShifted > 0, def.turbo, def.growl);
    const lifted = this.wasThrottle > 0.7 && controls.throttle < 0.4 && rev > 0.66;
    const bang = (k: number) => { audio.backfire(k, def.growl); this.popped = true; };
    if (p.justShifted > 0 && rev > 0.75 && Math.random() < 0.25 + def.pops * 0.6) bang(1);
    if (lifted) { this.crackles = Math.round(def.pops * (2 + Math.random() * 5)); this.nextCrackle = 0.05; }
    if (controls.throttle > 0.5 || rev < 0.35) this.crackles = 0;
    if (this.crackles > 0 && (this.nextCrackle -= dt) <= 0) { bang(0.3 + Math.random() * 0.6); this.crackles--; this.nextCrackle = 0.05 + Math.random() * 0.17; }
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
    this.charger?.gain.gain.setTargetAtTime(0, t, 0.03);
    for (const l of Object.values(this.loops)) l.gain.gain.setTargetAtTime(0, t, 0.03);
    this.sources.forEach((s) => s.stop(t + 0.2));
    setTimeout(() => this.pan.disconnect(), 400);
  }
}
