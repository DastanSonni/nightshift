import type { GameSettings } from '../core/types';
import { Music } from './Music';
import voiceUrl from './voice.worklet.ts?worker&url';

/** The last stage: a straight line up to KNEE, then a round shoulder that never reaches full scale. */
const KNEE = 0.7, REACH = 4;
const shoulder = Float32Array.from({ length: 4097 }, (_, i) => { const x = ((i - 2048) / 2048) * REACH, a = Math.abs(x); return a < KNEE ? x : Math.sign(x) * (KNEE + (0.97 - KNEE) * Math.tanh((a - KNEE) / (0.97 - KNEE))); });

/** Audio graph, volume buses, and every one-shot effect. All sound is synthesised; there are no audio files. */
export class AudioManager {
  readonly ctx: AudioContext;
  readonly engineBus: GainNode;
  readonly sfxBus: GainNode;
  readonly noise: AudioBuffer;
  readonly music: Music;
  /** Settles once the audio thread knows how to play a car. Never fails: without it cars are silent. */
  readonly ready: Promise<void>;
  live = false;
  private readonly master: GainNode;
  private readonly musicBus: GainNode;
  private readonly tunnelSend: GainNode;
  private settings: GameSettings | null = null;

  constructor() {
    const ctx = (this.ctx = new AudioContext());
    const limiter = ctx.createDynamicsCompressor(), intoCurve = ctx.createGain(), curve = ctx.createWaveShaper();
    limiter.threshold.value = -12;
    limiter.knee.value = 10;
    limiter.ratio.value = 5;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.16;
    // A compressor lets the first instant of a hit through. Left alone, that is a click at full scale.
    intoCurve.gain.value = 1 / REACH;
    curve.curve = shoulder;
    limiter.connect(intoCurve).connect(curve).connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.connect(limiter);
    const bus = () => { const g = ctx.createGain(); g.connect(this.master); return g; };
    this.engineBus = bus(); this.sfxBus = bus(); this.musicBus = bus();

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    const verb = ctx.createConvolver(), ir = ctx.createBuffer(2, ctx.sampleRate * 1.3, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const a = ir.getChannelData(c); for (let i = 0; i < a.length; i++) a[i] = (Math.random() * 2 - 1) * (1 - i / a.length) ** 3.2; }
    verb.buffer = ir;
    this.tunnelSend = ctx.createGain();
    this.tunnelSend.gain.value = 0;
    this.engineBus.connect(this.tunnelSend);
    this.sfxBus.connect(this.tunnelSend);
    this.tunnelSend.connect(verb);
    verb.connect(this.master);
    this.music = new Music(ctx, this.musicBus, this.noise);

    // Worklets exist only on secure pages: https, or localhost.
    this.ready = ctx.audioWorklet ? ctx.audioWorklet.addModule(voiceUrl).then(() => { this.live = true; }, (e: unknown) => console.error('Car sound could not be loaded', e)) : Promise.resolve();

    // Browsers keep audio suspended until the first gesture.
    const wake = () => void ctx.resume();
    for (const e of ['pointerdown', 'keydown', 'touchend']) addEventListener(e, wake, { passive: true });
    document.addEventListener('visibilitychange', () => { if (document.hidden) void ctx.suspend(); else void ctx.resume(); });
  }

  apply(s: GameSettings): void {
    this.settings = s;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(s.mute ? 0 : s.master ** 1.5, t, 0.05);
    this.engineBus.gain.setTargetAtTime(s.engine ** 1.5, t, 0.05);
    this.sfxBus.gain.setTargetAtTime(s.sfx ** 1.5, t, 0.05);
    this.musicBus.gain.setTargetAtTime(s.music ** 1.5 * 1.1, t, 0.05);
  }

  /** Pull the world down under the pause menu. */
  duck(on: boolean): void {
    if (!this.settings) return;
    const t = this.ctx.currentTime;
    this.engineBus.gain.setTargetAtTime(on ? 0 : this.settings.engine ** 1.5, t, 0.06);
    this.sfxBus.gain.setTargetAtTime(on ? 0.0001 : this.settings.sfx ** 1.5, t, 0.06);
  }

  setTunnel(on: boolean): void { this.tunnelSend.gain.setTargetAtTime(on ? 0.4 : 0, this.ctx.currentTime, 0.12); }

  private burst(out: AudioNode, o: { type: BiquadFilterType; freq: number; to?: number; q?: number; gain: number; time: number; attack?: number; delay?: number }): void {
    const { ctx } = this, t = ctx.currentTime + (o.delay ?? 0), src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = this.noise;
    src.loop = true;
    f.type = o.type; f.Q.value = o.q ?? 0.8;
    f.frequency.setValueAtTime(o.freq, t);
    if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t + o.time);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(o.gain, t + (o.attack ?? 0.004));
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.time);
    src.connect(f).connect(g).connect(out);
    src.start(t, Math.random() * 1.5);
    src.stop(t + o.time + 0.05);
  }

  private tone(out: AudioNode, type: OscillatorType, freq: number, to: number, gain: number, time: number, delay = 0): void {
    const { ctx } = this, t = ctx.currentTime + delay, osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(to, 1), t + time);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + time);
    osc.connect(g).connect(out);
    osc.start(t);
    osc.stop(t + time + 0.05);
  }

  /** The gearbox itself. @param growl a big engine has a heavier one  @param time a slow lever clunks, a quick paddle only ticks */
  shift(growl: number, time: number): void {
    const k = 1 - growl * 0.35, weight = 0.35 + 0.65 * Math.min(1, time / 0.2);
    this.tone(this.engineBus, 'triangle', 165 * k, 55 * k, (0.16 + growl * 0.12) * weight, 0.09);
    this.burst(this.engineBus, { type: 'bandpass', freq: 1700 * k, to: 500, gain: 0.09 * weight, time: 0.05 });
  }
  handbrake(): void {
    for (let i = 0; i < 3; i++) this.tone(this.sfxBus, 'triangle', 1150 - i * 100, 600, 0.05, 0.02, i * 0.028);
    this.burst(this.sfxBus, { type: 'bandpass', freq: 600, to: 240, q: 1.2, gain: 0.25, time: 0.14 });
  }
  nitroStart(): void {
    this.burst(this.sfxBus, { type: 'highpass', freq: 500, to: 3200, gain: 0.5, time: 0.55, attack: 0.04 });
    this.tone(this.sfxBus, 'sawtooth', 70, 210, 0.22, 0.4);
  }
  checkpoint(): void { this.tone(this.sfxBus, 'sine', 880, 880, 0.12, 0.14); this.tone(this.sfxBus, 'sine', 1320, 1320, 0.12, 0.22, 0.08); }
  count(go: boolean): void {
    const f = go ? 988 : 494;
    this.tone(this.sfxBus, 'square', f, f, 0.16, go ? 0.65 : 0.2);
    this.tone(this.sfxBus, 'sine', f, f, 0.3, go ? 0.75 : 0.25);
  }
  bank(level: number): void { [0, 4, 7].forEach((n, i) => this.tone(this.sfxBus, 'triangle', 523 * 2 ** ((n + level) / 12), 523 * 2 ** ((n + level) / 12), 0.15, 0.22, i * 0.055)); }
  /** A slide linked to the last one; climbs with the multiplier. */
  link(level: number): void { const f = 523 * 2 ** ((level * 2) / 12); this.tone(this.sfxBus, 'triangle', f, f * 1.5, 0.12, 0.14); }
  lost(): void { this.tone(this.sfxBus, 'sawtooth', 260, 90, 0.14, 0.32); }
  win(): void { [0, 4, 7, 12, 16, 19, 24].forEach((n, i) => { this.tone(this.musicBus, 'sawtooth', 261.6 * 2 ** (n / 12), 261.6 * 2 ** (n / 12), 0.12, 0.9, i * 0.105); this.tone(this.musicBus, 'square', 130.8 * 2 ** (n / 12), 130.8 * 2 ** (n / 12), 0.06, 0.7, i * 0.105); }); }
  lose(): void { [7, 3, 0, -5].forEach((n, i) => this.tone(this.musicBus, 'sawtooth', 220 * 2 ** (n / 12), 220 * 2 ** ((n - 0.4) / 12), 0.14, 0.75, i * 0.26)); }
  uiMove(): void { this.tone(this.sfxBus, 'sine', 1250, 1100, 0.035, 0.045); }
  uiPick(): void { this.tone(this.sfxBus, 'triangle', 620, 930, 0.13, 0.1); this.burst(this.sfxBus, { type: 'highpass', freq: 4200, gain: 0.05, time: 0.04 }); }
  uiDeny(): void { this.tone(this.sfxBus, 'square', 190, 150, 0.09, 0.16); }
  purchase(): void { this.burst(this.sfxBus, { type: 'bandpass', freq: 2600, to: 900, q: 3, gain: 0.35, time: 0.16 }); [0, 7, 12].forEach((n, i) => this.tone(this.sfxBus, 'triangle', 660 * 2 ** (n / 12), 660 * 2 ** (n / 12), 0.13, 0.2, 0.06 + i * 0.06)); }
}
