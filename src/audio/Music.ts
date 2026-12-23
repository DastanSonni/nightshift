import { rng } from '../core/math';

export type Mood = 'menu' | 'race' | 'drift' | 'off';
const midi = (n: number) => 440 * 2 ** ((n - 69) / 12);

/** A small step sequencer. Slow and roomy in the garage, driving four-on-the-floor in a race. */
export class Music {
  private mood: Mood = 'off';
  private step = 0;
  private nextTime = 0;
  private readonly duck: GainNode;
  private readonly echo: DelayNode;
  private readonly random = rng(77);
  // F# minor: i, VI, III, VII
  private readonly chords = [[42, 54, 57, 61], [38, 54, 57, 62], [45, 57, 61, 64], [40, 56, 59, 64]];
  private readonly bell = [61, -1, 61, 64, -1, 61, 59, -1, 57, -1, 59, 61, -1, 57, 56, -1];

  constructor(private readonly ctx: AudioContext, out: AudioNode, private readonly noise: AudioBuffer) {
    this.duck = ctx.createGain();
    this.duck.connect(out);
    this.echo = ctx.createDelay(1);
    this.echo.delayTime.value = 0.36;
    const fb = ctx.createGain(), wet = ctx.createGain(), tone = ctx.createBiquadFilter();
    fb.gain.value = 0.42; wet.gain.value = 0.35; tone.type = 'lowpass'; tone.frequency.value = 2600;
    this.echo.connect(tone).connect(fb).connect(this.echo);
    tone.connect(wet).connect(out);
    setInterval(() => this.schedule(), 45);
  }

  play(mood: Mood): void {
    if (mood === this.mood) return;
    this.mood = mood;
    this.step = 0;
    this.nextTime = this.ctx.currentTime + 0.12;
  }

  private get bpm(): number { return { menu: 88, race: 132, drift: 118, off: 100 }[this.mood]; }

  private schedule(): void {
    if (this.mood === 'off' || this.ctx.state !== 'running') return;
    const len = 60 / this.bpm / 4;
    // After a stall, skip ahead instead of playing the backlog at once.
    if (this.nextTime < this.ctx.currentTime - 0.2) this.nextTime = this.ctx.currentTime + 0.05;
    while (this.nextTime < this.ctx.currentTime + 0.16) {
      this.play16(this.nextTime, len);
      this.nextTime += len;
      this.step++;
    }
  }

  private play16(t: number, len: number): void {
    const s = this.step % 16, bar = Math.floor(this.step / 16), chord = this.chords[Math.floor(bar / 2) % 4], section = Math.floor(bar / 8) % 4;
    if (this.mood === 'menu') {
      if (s === 0 && bar % 2 === 0) this.pad(t, chord, len * 31, 700, 0.055);
      if (s === 0 || s === 10) this.kick(t, 0.55);
      if (s === 4 || s === 12) this.snare(t, 0.16);
      if (s % 2 === 0) this.hat(t, 0.035, 0.04);
      if (s === 0 || s === 6 || s === 10) this.bass(t, chord[0] - 12 + 12, len * 3, 320, 0.2);
      if (section > 0 && s % 4 === 2) this.pluck(t, chord[1 + ((this.step >> 2) % 3)] + 12, 0.05);
      return;
    }
    const drop = section !== 0 || bar > 3;
    if (s % 4 === 0) { this.kick(t, 0.8); this.pump(t, len * 4); }
    if (s === 4 || s === 12) this.snare(t, 0.26);
    if (s % 4 === 2) this.hat(t, 0.1, 0.09);
    if (drop) this.hat(t, 0.035 + this.random() * 0.02, 0.03);
    if (s % 4 !== 0) this.bass(t, chord[0] + (s === 14 ? 12 : 0), len * 0.9, this.mood === 'race' ? 900 : 620, 0.2);
    if (s === 0 && bar % 2 === 0) this.pad(t, chord, len * 31, 1300, 0.04);
    if (section % 2 === 1) { const n = this.bell[(s + (bar % 2) * 3) % 16]; if (n > 0) this.cowbell(t, n + 12, 0.075); }
    if (section >= 2) this.pluck(t, chord[1 + (this.step % 3)] + (this.step % 6 < 3 ? 12 : 24), 0.035);
  }

  private env(t: number, peak: number, time: number, attack = 0.004): GainNode {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + time);
    return g;
  }
  private osc(type: OscillatorType, f: number, t: number, time: number, to: AudioNode, detune = 0): OscillatorNode {
    const o = this.ctx.createOscillator();
    o.type = type; o.frequency.setValueAtTime(f, t); o.detune.value = detune;
    o.connect(to); o.start(t); o.stop(t + time + 0.03);
    return o;
  }
  private hiss(t: number, time: number, type: BiquadFilterType, freq: number, gain: number): void {
    const src = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.env(t, gain, time);
    src.buffer = this.noise; f.type = type; f.frequency.value = freq;
    src.connect(f).connect(g).connect(this.duck);
    src.start(t, this.random()); src.stop(t + time + 0.02);
  }
  private pump(t: number, time: number): void {
    this.duck.gain.cancelScheduledValues(t);
    this.duck.gain.setValueAtTime(0.45, t);
    this.duck.gain.linearRampToValueAtTime(1, t + time * 0.75);
  }
  private kick(t: number, v: number): void {
    const g = this.env(t, v, 0.26);
    g.connect(this.duck);
    const o = this.osc('sine', 150, t, 0.26, g);
    o.frequency.exponentialRampToValueAtTime(43, t + 0.09);
  }
  private snare(t: number, v: number): void { this.hiss(t, 0.17, 'highpass', 1500, v); const g = this.env(t, v * 0.7, 0.1); g.connect(this.duck); this.osc('triangle', 190, t, 0.1, g); }
  private hat(t: number, v: number, time: number): void { this.hiss(t, time, 'highpass', 7800, v); }
  private bass(t: number, n: number, time: number, cut: number, v: number): void {
    const f = this.ctx.createBiquadFilter(), g = this.env(t, v, time);
    f.type = 'lowpass'; f.Q.value = 7;
    f.frequency.setValueAtTime(cut, t); f.frequency.exponentialRampToValueAtTime(120, t + time);
    f.connect(g).connect(this.duck);
    this.osc('sawtooth', midi(n), t, time, f); this.osc('square', midi(n - 12), t, time, f, 6);
  }
  private pad(t: number, notes: number[], time: number, cut: number, v: number): void {
    const f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    f.type = 'lowpass'; f.frequency.setValueAtTime(cut * 0.5, t); f.frequency.linearRampToValueAtTime(cut, t + time * 0.6);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + time * 0.25); g.gain.linearRampToValueAtTime(0.0001, t + time);
    f.connect(g).connect(this.duck);
    for (const n of notes.slice(1)) for (const d of [-9, 8]) this.osc('sawtooth', midi(n), t, time, f, d);
  }
  private pluck(t: number, n: number, v: number): void { const g = this.env(t, v, 0.22); g.connect(this.duck); g.connect(this.echo); this.osc('square', midi(n), t, 0.22, g); }
  private cowbell(t: number, n: number, v: number): void {
    const f = this.ctx.createBiquadFilter(), g = this.env(t, v, 0.24);
    f.type = 'bandpass'; f.frequency.value = midi(n) * 2.2; f.Q.value = 1.1;
    f.connect(g); g.connect(this.duck); g.connect(this.echo);
    this.osc('square', midi(n), t, 0.24, f); this.osc('square', midi(n) * 1.504, t, 0.24, f);
  }
}
