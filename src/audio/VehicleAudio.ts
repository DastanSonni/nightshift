import { clamp, clamp01, lerp, smoothstep } from '../core/math';
import type { Vehicle } from '../vehicle/Vehicle';
import type { AudioManager } from './AudioManager';
import type { VoiceOptions } from './voiceParams';

let seeds = 0;
/** Past this a rival is 45 dB down, m: not worth the audio thread's time. */
const EARSHOT = 120;

/** Continuous sound of one car. The audio thread makes it; this tells it, every frame, what the car is doing. */
export class VehicleAudio {
  /** Missing where the browser has no audio worklets: the car is silent, the game goes on. */
  private readonly voice: AudioWorkletNode | null = null;
  private readonly out: GainNode;
  private readonly pan: StereoPannerNode;
  private readonly tyres: GainNode;
  private readonly tyrePan: StereoPannerNode;
  private readonly filter: BiquadFilterNode;
  private far = -1;
  private doppler = 1;
  /** Crackles still to come after a lift, and the time to the next, s. */
  private crackles = 0;
  private nextCrackle = 0;
  private bangs = 0;
  private blows = 0;
  /** Seconds left of the gear change that is going on, and its direction. */
  private shifting = 0;
  private up = true;
  private wasNitro = false;
  private wasHand = false;
  private wasThrottle = 0;
  /** Set for one frame when the exhaust pops; the model shows a flash. */
  popped = false;

  constructor(private readonly audio: AudioManager, private readonly car: Vehicle, private readonly raining: boolean) {
    const { ctx } = audio, { def, spec, isPlayer } = car;
    this.out = ctx.createGain();
    this.tyres = ctx.createGain();
    this.out.gain.value = this.tyres.gain.value = 0;
    this.pan = ctx.createStereoPanner();
    this.tyrePan = ctx.createStereoPanner();
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.Q.value = -3;
    this.filter.connect(this.out).connect(this.pan).connect(audio.engineBus);
    this.tyres.connect(this.tyrePan).connect(audio.sfxBus);
    if (!audio.live) return;
    const processorOptions: VoiceOptions = { car: def.id, idle: spec.idleRpm, redline: spec.redline, full: isPlayer, seed: ++seeds };
    this.voice = new AudioWorkletNode(ctx, 'car', { numberOfInputs: 0, numberOfOutputs: 2, outputChannelCount: [2, 2], processorOptions });
    this.set('rpm', spec.idleRpm);
    this.voice.onprocessorerror = (e) => console.error('Car sound stopped', e);
    this.voice.connect(this.filter, 0);
    this.voice.connect(this.tyres, 1);
  }

  private set(name: string, value: number): void { if (this.voice) this.voice.parameters.get(name)!.value = value; }

  private bang(k: number): void { this.bangs = Math.floor(this.bangs) + 1 + Math.min(0.99, k); this.set('bangs', this.bangs); this.popped = true; }

  /** @param distance to the listener  @param side -1 left .. 1 right */
  update(dt: number, distance: number, side: number, sheltered: boolean): void {
    const { car, audio } = this, { physics: p, controls } = car, t = audio.ctx.currentTime, def = car.def.sound;
    const throttle = p.gear < 0 ? controls.brake : controls.throttle, rev = clamp01(p.rpm / car.spec.redline), boost = car.nitro.active ? 1 : 0;
    this.popped = false;

    const shifted = p.justShifted;
    p.justShifted = 0;
    if (shifted) { this.up = shifted > 0; this.shifting = car.spec.shiftTime * (this.up ? 1 : 0.6); } else this.shifting -= dt;
    const changing = this.shifting > 0;
    // Up: the ignition is cut. Down: a dab of gas brings the revs up to the lower gear.
    const load = changing && !this.up ? Math.max(throttle, 0.6) : throttle;

    // A rival that closes in sounds higher than one that leaves. A jump is the camera cutting, not the car.
    const closing = this.far < 0 || dt <= 0 ? 0 : (this.far - distance) / dt;
    this.far = distance;
    if (!car.isPlayer && Math.abs(closing) < 120) this.doppler += (343 / (343 - closing) - this.doppler) * Math.min(1, dt * 8);
    this.set('rpm', Math.max(500, p.rpm) * this.doppler);
    this.set('load', load);
    this.set('cut', changing && this.up ? 1 : 0);
    this.set('nitro', boost);

    // Air takes the top off a distant engine; the player's own is always close.
    this.filter.frequency.setTargetAtTime(car.isPlayer ? 16000 : 900 + 11000 / (1 + (distance / 30) ** 1.5), t, 0.05);
    const near = car.isPlayer ? 1 / (1 + (Math.max(0, distance - 9) / 14) ** 2) : 1 / (1 + (distance / 9) ** 2);
    this.set('far', !car.isPlayer && distance > EARSHOT ? 1 : 0);
    this.out.gain.setTargetAtTime(near, t, 0.05);
    this.tyres.gain.setTargetAtTime(near, t, 0.05);
    this.pan.pan.setTargetAtTime(clamp(side, -0.85, 0.85), t, 0.06);
    this.tyrePan.pan.setTargetAtTime(clamp(side, -0.85, 0.85), t, 0.06);

    const v = p.planarSpeed, w = p.wheels, grounded = p.grounded ? 1 : 0;
    // The springs tell how much weight a tyre carries: a pressed one is louder.
    const press = (i: number) => w[i].slide * clamp(1 + w[i].travel * 5, 0.5, 1.4), rear = clamp01(Math.max(press(2), press(3))), front = clamp01(Math.max(press(0), press(1)));
    const cross = v * Math.sin(Math.min(Math.abs(p.slipAngle), 1.5));
    this.set('rear', rear * grounded);
    this.set('front', front * grounded);
    this.set('rearSlip', Math.hypot(cross, Math.max(p.wheelspin, controls.handbrake ? v * 0.7 : 0, w[2].slide * throttle * 6)));
    this.set('frontSlip', v * Math.abs(Math.sin(p.slipAngle - p.steer)));
    this.set('wet', this.raining ? 1 : 0);
    this.set('offroad', p.mods.offroad ? 1 : 0);
    if (!car.isPlayer) { if (shifted > 0 && rev > 0.6 && Math.random() < def.pops * 0.7) this.bang(0.5); return; }

    this.set('speed', v);
    this.set('ground', grounded);
    this.set('brake', controls.brake > 0.3 && p.speed > 4 ? controls.brake * smoothstep(4, 25, p.speed) : 0);
    this.set('scrape', car.scrape > 0 ? smoothstep(1, 25, v) : 0);
    this.set('rain', this.raining ? (sheltered ? 0.05 : 1) : 0);

    if (shifted) audio.shift(def.growl, car.spec.shiftTime);
    const lifted = this.wasThrottle > 0.7 && controls.throttle < 0.4 && rev > 0.6;
    if (shifted > 0 && rev > 0.75 && Math.random() < 0.15 + def.pops * 0.7) this.bang(0.35 + 0.5 * def.pops);
    if (lifted) { this.crackles = Math.round(def.pops * (2 + Math.random() * 5)); this.nextCrackle = 0.06; }
    if (controls.throttle > 0.5 || rev < 0.3) this.crackles = 0;
    if (this.crackles > 0 && (this.nextCrackle -= dt) <= 0) { this.bang(0.2 + Math.random() * 0.6); this.crackles--; this.nextCrackle = 0.05 + Math.random() * 0.17; }
    if (lifted) this.wasThrottle = 0; else this.wasThrottle = lerp(this.wasThrottle, controls.throttle, Math.min(1, dt * 12));
    if (car.nitro.active && !this.wasNitro) audio.nitroStart();
    if (controls.handbrake && !this.wasHand && v > 2) audio.handbrake();
    this.wasNitro = car.nitro.active;
    this.wasHand = controls.handbrake;
    // Grinding along a wall reports a touch in every step; only what the driver would feel is a blow.
    if (car.impact > 1.2) { this.blows = Math.floor(this.blows) + 1 + Math.min(0.99, (car.impact / 14) ** 0.7); this.set('blows', this.blows); }
  }

  dispose(): void {
    const t = this.audio.ctx.currentTime;
    this.out.gain.setTargetAtTime(0, t, 0.03);
    this.tyres.gain.setTargetAtTime(0, t, 0.03);
    // 'gone' lets the audio thread drop the car; the nodes are free once it does.
    this.voice?.parameters.get('gone')!.setValueAtTime(1, t + 0.25);
    setTimeout(() => { this.voice?.disconnect(); this.pan.disconnect(); this.tyrePan.disconnect(); }, 400);
  }
}
