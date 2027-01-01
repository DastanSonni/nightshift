import { rng } from '../core/math';
import { SONGS, type Song } from '../data/songs';

export type Place = 'garage' | 'road';
const midi = (n: number) => 440 * 2 ** ((n - 69) / 12);
const MINOR = [0, 2, 3, 5, 7, 8, 10];
/** What happens in each four-bar block. Songs run through this once and hand over to the next one. */
const FORM = ['intro', 'verse', 'verse', 'build', 'chorus', 'chorus', 'break', 'verse', 'verse', 'build', 'chorus', 'chorus', 'chorus', 'chorus', 'outro'] as const;
type Part = (typeof FORM)[number];
const FADE = 2.6;
/** Seconds of notes kept ready: a busy moment shorter than this is not heard. */
const AHEAD = 0.6;

interface Note { step: number; length: number }
function parse(bars: string[]): Map<number, Note>[] {
  return bars.map((bar) => {
    const at = new Map<number, Note>(), t = bar.split(' ');
    for (let i = 0; i < t.length; i++) if (/\d/.test(t[i])) { let n = 1; while (t[i + n] === '-') n++; at.set(i, { step: Number(t[i]), length: n }); }
    return at;
  });
}

/** One song being played: its own sequencer and its own fader, so that two can overlap in a crossfade. */
class Deck {
  readonly fader: GainNode;
  private readonly drums: GainNode;
  private readonly tuned: GainNode;
  private readonly room: GainNode;
  private readonly verse: Map<number, Note>[];
  private readonly chorus: Map<number, Note>[];
  private readonly random = rng(77);
  private step = 0;
  private next: number;

  constructor(private readonly ctx: AudioContext, readonly song: Song, out: AudioNode, room: AudioNode, private readonly noise: AudioBuffer, at: number) {
    this.fader = ctx.createGain();
    this.drums = ctx.createGain();
    this.tuned = ctx.createGain();
    this.room = ctx.createGain();
    this.drums.connect(this.fader);
    this.tuned.connect(this.fader);
    this.fader.connect(out);
    // The echo and hall send goes through the same fader, or an old song would ring on in the new one.
    this.room.connect(room);
    this.verse = parse(song.verse);
    this.chorus = parse(song.chorus);
    this.next = at;
  }

  get finished(): boolean { return this.step >= FORM.length * 64; }
  get nearEnd(): boolean { return this.step >= FORM.length * 64 - 32; }

  fade(to: number, seconds: number): void {
    const t = this.ctx.currentTime;
    for (const g of [this.fader.gain, this.room.gain]) { g.cancelScheduledValues(t); g.setValueAtTime(to ? 0.0001 : Math.max(g.value, 0.0001), t); g.linearRampToValueAtTime(to || 0.0001, t + seconds); }
  }

  schedule(until: number): void {
    const len = 15 / this.song.bpm;
    // After a stall, skip ahead in time with the beat instead of playing the backlog at once.
    while (this.next < this.ctx.currentTime - 0.02) { this.next += len; this.step++; }
    while (this.next < until && !this.finished) {
      this.play(this.next, len);
      this.next += len;
      this.step++;
    }
  }
  stop(): void { this.fader.disconnect(); this.room.disconnect(); }

  private note(degree: number, octave = 0): number { return this.song.key + MINOR[((degree % 7) + 7) % 7] + 12 * (Math.floor(degree / 7) + octave); }

  private play(t: number, len: number): void {
    const { song } = this, s = this.step % 16, bar = Math.floor(this.step / 16), part: Part = FORM[Math.floor(bar / 4)], inPart = bar % 4;
    const root = song.chords[bar % song.chords.length], chord = [root, root + 2, root + 4];
    const full = part === 'chorus', drive = full || part === 'verse' || part === 'build', quiet = part === 'break';
    this.beat(t, len, s, inPart, part);

    if (part !== 'intro' || inPart > 1) if (!quiet || song.calm) this.bassline(t, len, s, root, part === 'build' && inPart === 3);
    if (s === 0) this.pad(t, chord, len * 15.5, full ? 1700 : quiet ? 1300 : 800, full ? 0.028 : quiet ? 0.05 : 0.034);
    if (full || (quiet && inPart > 1)) this.accompany(t, len, s, chord, full ? 1 : 0.6);

    const tune = full || part === 'build' && song.style === 'Trance' ? this.chorus : part === 'verse' || quiet || part === 'intro' && inPart > 1 ? this.verse : null;
    const n = tune?.[bar % tune.length].get(s);
    if (n) this.lead(t, this.note(n.step, 2), len * n.length * 0.94, full ? 1 : quiet ? 0.6 : 0.68, drive);
    if (part === 'build' && inPart === 2 && s === 0) this.riser(t, len * 32);
    if (full && bar % 8 === 0 && s === 0) this.crash(t);
  }

  private beat(t: number, len: number, s: number, bar: number, part: Part): void {
    const { drums } = this.song, last = bar === 3;
    if (part === 'break' && drums !== 'soft') { if (last && s >= 8) this.snare(t, 0.08 + (s - 8) * 0.02); return; }
    if (part === 'intro' && bar < 1 && drums !== 'soft') { if (s % 4 === 2) this.hat(t, 0.05, 0.05); return; }
    if (part === 'build' && bar >= 2) {
      // Snare roll that doubles its speed into the chorus.
      if (bar === 2 ? s % 4 === 0 : s < 8 ? s % 2 === 0 : true) this.snare(t, 0.1 + ((bar - 2) * 16 + s) * 0.005);
      if (last && s >= 12) return;
      if (s % 4 === 0) this.kick(t, 0.75);
      return;
    }
    const fill = last && s >= 12 && part !== 'intro';
    switch (drums) {
      case 'floor':
        if (s % 4 === 0) { this.kick(t, 0.85); this.pump(t, len * 4); }
        if (s === 4 || s === 12) this.clap(t, 0.24);
        if (s % 4 === 2) this.hat(t, 0.13, 0.11);
        if (s % 2 === 1 && part === 'chorus') this.hat(t, 0.035, 0.03);
        if (fill) this.snare(t, 0.16 + (s - 12) * 0.03);
        break;
      case 'dance':
        if (s % 4 === 0) { this.kick(t, 0.9); this.pump(t, len * 4); }
        if (s === 4 || s === 12) { this.clap(t, 0.2); this.snare(t, 0.14); }
        if (s % 4 === 2) this.hat(t, 0.15, 0.13);
        if (s % 4 === 3) this.hat(t, 0.05, 0.03);
        if (fill && s !== 13) this.tom(t, 130 - (s - 12) * 16);
        break;
      case 'break':
        if (s === 0 || s === 10 || (s === 7 && bar % 2 === 1) || (part === 'chorus' && s % 4 === 0)) { this.kick(t, 0.85); this.pump(t, len * 3); }
        if (s === 4 || s === 12) this.snare(t, 0.3);
        if (s === 9 || s === 15) this.snare(t, 0.07);
        this.hat(t, s % 4 === 2 ? 0.12 : 0.045 + this.random() * 0.02, s % 4 === 2 ? 0.09 : 0.03);
        break;
      case 'retro':
        if (s === 0 || s === 8 || (s === 6 && bar % 2 === 1)) { this.kick(t, 0.8); this.pump(t, len * 4); }
        if (s === 4 || s === 12) this.gated(t, 0.27);
        if (s % 2 === 0) this.hat(t, 0.055, 0.04);
        if (fill) this.tom(t, 150 - (s - 12) * 20);
        break;
      default:
        if (s === 0 || s === 10) this.kick(t, 0.5);
        if (s === 4 || s === 12) this.snare(t, 0.11);
        if (s % 4 === 2) this.hat(t, 0.03, 0.05);
    }
  }

  private bassline(t: number, len: number, s: number, root: number, thin: boolean): void {
    const low = this.note(root, 0) - (this.note(root, 0) > 50 ? 12 : 0), beat = s % 4;
    if (thin) return;
    switch (this.song.bass) {
      case 'offbeat': if (beat === 2) this.bass(t, low, len * 1.7, 1200, 0.3); else if (s === 15 || s === 7) this.bass(t, low + 12, len * 0.8, 900, 0.16); break;
      // Octaves at a gallop: the engine room of eurobeat.
      case 'gallop': if (beat !== 0) this.bass(t, low + (beat === 2 ? 12 : 0), len * 0.85, 1500, beat === 2 ? 0.26 : 0.2); break;
      case 'rolling': if (beat !== 0) this.bass(t, low, len * 0.9, 620 + beat * 160, 0.25); break;
      case 'steady': if (s % 2 === 0) this.bass(t, low + (s === 14 ? 12 : 0), len * 1.8, 780, 0.24); break;
      case 'chip': if (s % 2 === 0) this.voice('square', low + (s % 4 === 2 ? 12 : 0), t, len * 1.6, 0.075, 1400); break;
      case 'sub': if (s === 0 || s === 10) this.bass(t, low, len * 6, 300, 0.24);
    }
  }

  private accompany(t: number, len: number, s: number, chord: number[], v: number): void {
    const { comp } = this.song;
    if (comp === 'stabs' && [0, 3, 6, 10, 12].includes(s)) for (const n of chord) this.saw(t, this.note(n, 1), len * 1.3, 0.026 * v, 2600, 2);
    else if (comp === 'gate' && s % 4 !== 0) for (const n of chord) this.saw(t, this.note(n, 1), len * 0.7, 0.026 * v, 2100, 2);
    else if (comp === 'arp') this.voice('square', this.note(chord[s % 3] + (s % 6 > 2 ? 7 : 0), 2), t, len * 0.9, 0.022 * v, 3200, true);
  }

  private lead(t: number, n: number, time: number, v: number, dry: boolean): void {
    switch (this.song.lead) {
      case 'saw': this.saw(t, n, time, 0.062 * v, 4200, 3, true); break;
      case 'brass': this.saw(t, n, time, 0.06 * v, 5200, 2, true); this.saw(t, n + 12, time * 0.6, 0.018 * v, 6000, 1); break;
      case 'pluck': this.saw(t, n, Math.max(0.16, time), 0.05 * v, dry ? 3600 : 2400, 3, true); break;
      case 'chip': this.voice('square', n, t, time, 0.048 * v, 6500, true); break;
      case 'piano': for (const [k, g] of [[0, 1], [12, 0.35], [19, 0.12]]) this.voice('triangle', n + k, t, Math.max(0.32, time), 0.11 * g * v, 5200, true); this.voice('square', n, t, 0.12, 0.02 * v, 3800); break;
      case 'bell': for (const [k, g] of [[0, 1], [12, 0.4], [28, 0.14]]) this.voice('sine', n + k, t, 1.4 / (1 + k / 14), 0.085 * g * v, 9000, true);
    }
  }

  // --- Instruments ------------------------------------------------------------------------------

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
  private filter(cut: number, q = 0.7, type: BiquadFilterType = 'lowpass'): BiquadFilterNode { const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.value = cut; f.Q.value = q; return f; }
  /** Plays while held, then lets go: melodies need notes that last. */
  private held(t: number, peak: number, time: number): GainNode {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.008);
    g.gain.setTargetAtTime(peak * 0.62, t + 0.02, 0.12);
    g.gain.setTargetAtTime(0.0001, t + Math.max(0.04, time - 0.05), 0.028);
    return g;
  }
  private saw(t: number, n: number, time: number, v: number, cut: number, width: number, wet = false): void {
    const f = this.filter(cut, 1.2), g = this.held(t, v, time);
    f.frequency.setValueAtTime(cut * 1.5, t); f.frequency.exponentialRampToValueAtTime(cut * 0.55, t + Math.max(0.12, time));
    f.connect(g).connect(this.tuned);
    if (wet) g.connect(this.room);
    for (let i = 0; i < width; i++) this.osc('sawtooth', midi(n), t, time + 0.12, f, (i - (width - 1) / 2) * 13);
  }
  private voice(type: OscillatorType, n: number, t: number, time: number, v: number, cut: number, wet = false): void {
    const g = this.env(t, v, time + 0.05), f = this.filter(cut);
    f.connect(g).connect(this.tuned);
    if (wet) g.connect(this.room);
    this.osc(type, midi(n), t, time + 0.05, f);
  }
  private bass(t: number, n: number, time: number, cut: number, v: number): void {
    const f = this.filter(cut, 5), g = this.held(t, v, time);
    f.frequency.setValueAtTime(cut, t); f.frequency.exponentialRampToValueAtTime(140, t + time);
    f.connect(g).connect(this.tuned);
    this.osc('sawtooth', midi(n), t, time + 0.1, f);
    this.osc('triangle', midi(n - 12), t, time + 0.1, g);
  }
  private pad(t: number, notes: number[], time: number, cut: number, v: number): void {
    const f = this.filter(cut * 0.6), g = this.ctx.createGain();
    f.frequency.linearRampToValueAtTime(cut, t + time * 0.6);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + time * 0.2); g.gain.linearRampToValueAtTime(0.0001, t + time + 0.25);
    f.connect(g).connect(this.tuned); g.connect(this.room);
    for (const n of notes) for (const d of [-8, 8]) this.osc('sawtooth', midi(this.note(n, 1)), t, time + 0.25, f, d);
  }
  private hiss(t: number, time: number, type: BiquadFilterType, freq: number, gain: number, q = 0.7): void {
    const src = this.ctx.createBufferSource(), g = this.env(t, gain, time);
    src.buffer = this.noise;
    src.connect(this.filter(freq, q, type)).connect(g).connect(this.drums);
    src.start(t, this.random()); src.stop(t + time + 0.02);
  }
  private pump(t: number, time: number): void {
    this.tuned.gain.setValueAtTime(0.5, t);
    this.tuned.gain.linearRampToValueAtTime(1, t + time * 0.7);
  }
  private kick(t: number, v: number): void {
    const g = this.env(t, v, 0.28);
    g.connect(this.drums);
    this.osc('sine', 165, t, 0.28, g).frequency.exponentialRampToValueAtTime(44, t + 0.1);
    this.hiss(t, 0.02, 'highpass', 2500, v * 0.12);
  }
  private snare(t: number, v: number): void { this.hiss(t, 0.16, 'highpass', 1700, v); const g = this.env(t, v * 0.7, 0.1); g.connect(this.drums); this.osc('triangle', 195, t, 0.1, g); }
  private clap(t: number, v: number): void { for (const d of [0, 0.011, 0.023]) this.hiss(t + d, d === 0.023 ? 0.16 : 0.02, 'bandpass', 1500, v * 1.5, 1.1); }
  /** The big snare of the eighties: a long burst, cut off rather than faded. */
  private gated(t: number, v: number): void {
    this.snare(t, v);
    const src = this.ctx.createBufferSource(), g = this.ctx.createGain();
    src.buffer = this.noise;
    g.gain.setValueAtTime(v * 0.42, t); g.gain.setValueAtTime(v * 0.34, t + 0.17); g.gain.linearRampToValueAtTime(0.0001, t + 0.2);
    src.connect(this.filter(1300, 0.6, 'bandpass')).connect(g).connect(this.drums);
    src.start(t, this.random()); src.stop(t + 0.22);
  }
  private tom(t: number, f: number): void { const g = this.env(t, 0.34, 0.22); g.connect(this.drums); this.osc('sine', f * 1.6, t, 0.22, g).frequency.exponentialRampToValueAtTime(f, t + 0.12); }
  private hat(t: number, v: number, time: number): void { this.hiss(t, time, 'highpass', 7800, v); }
  private crash(t: number): void { this.hiss(t, 1.5, 'highpass', 5200, 0.13); }
  private riser(t: number, time: number): void {
    const src = this.ctx.createBufferSource(), f = this.filter(400, 1.4, 'bandpass'), g = this.ctx.createGain();
    src.buffer = this.noise; src.loop = true;
    f.frequency.setValueAtTime(400, t); f.frequency.exponentialRampToValueAtTime(7500, t + time);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.13, t + time); g.gain.linearRampToValueAtTime(0.0001, t + time + 0.06);
    src.connect(f).connect(g).connect(this.drums);
    src.start(t); src.stop(t + time + 0.1);
  }
}

/** The car stereo: a playlist, two decks and a crossfade. The garage hears it through the wall. */
export class Music {
  private readonly tone: BiquadFilterNode;
  private readonly hall: DelayNode;
  private deck: Deck | null = null;
  private leaving: { deck: Deck; until: number }[] = [];
  private place: Place = 'garage';
  /** The player picked this song; do not swap it for one that suits the place better. */
  private chosen = false;
  private readonly order: Song[] = SONGS;
  private paused = false;
  private horizon = 0;
  song: Song = SONGS[0];
  onChange: () => void = () => undefined;

  constructor(private readonly ctx: AudioContext, out: AudioNode, private readonly noise: AudioBuffer) {
    this.tone = ctx.createBiquadFilter();
    this.tone.type = 'lowpass';
    this.tone.frequency.value = 6500;
    this.tone.connect(out);
    this.hall = ctx.createDelay(1);
    this.hall.delayTime.value = 0.29;
    const fb = ctx.createGain(), wet = ctx.createGain(), dull = ctx.createBiquadFilter();
    fb.gain.value = 0.36; wet.gain.value = 0.3; dull.type = 'lowpass'; dull.frequency.value = 2600;
    this.hall.connect(dull).connect(fb).connect(this.hall);
    dull.connect(wet).connect(this.tone);
    setInterval(() => this.tick(), 60);
  }

  get playing(): boolean { return !this.paused; }

  /** Put the saved song on without starting a fade. */
  restore(id: string, paused: boolean): void {
    this.song = SONGS.find((s) => s.id === id) ?? SONGS[0];
    this.paused = paused;
  }

  /** Moving between garage and road changes the sound, and swaps a song that belongs to the other place. */
  enter(place: Place): void {
    if (place !== this.place) {
      this.place = place;
      this.tone.frequency.setTargetAtTime(place === 'garage' ? 6500 : 17000, this.ctx.currentTime, 0.8);
      if (!this.chosen && !!this.song.calm !== (place === 'garage')) {
        const suits = this.order.filter((s) => !!s.calm === (place === 'garage')), i = this.order.indexOf(this.song);
        this.cue(suits.find((s) => this.order.indexOf(s) > i) ?? suits[0]);
      }
    }
  }
  /** Schedule well ahead before work that blocks the page, such as building a track. */
  bridge(seconds: number): void { this.horizon = this.ctx.currentTime + seconds; this.tick(); }

  skip(by: 1 | -1): void {
    this.chosen = true;
    this.paused = false;
    this.cue(this.order[(this.order.indexOf(this.song) + by + this.order.length) % this.order.length]);
  }
  pick(id: string): void {
    const song = this.order.find((s) => s.id === id);
    if (!song || (song === this.song && !this.paused)) return;
    this.chosen = true;
    this.paused = false;
    this.cue(song);
  }
  toggle(): void {
    this.paused = !this.paused;
    if (this.paused) this.drop(0.5);
    else this.cue(this.song);
    this.onChange();
  }

  private cue(song: Song): void {
    this.song = song;
    const fresh = !this.deck;
    this.drop(FADE);
    if (!this.paused) this.load(fresh ? 0.6 : FADE);
    this.onChange();
  }
  private load(fade: number): void {
    this.deck = new Deck(this.ctx, this.song, this.tone, this.hall, this.noise, this.ctx.currentTime + 0.1);
    this.deck.fade(1, fade);
    // The echo keeps time with the song.
    this.hall.delayTime.setTargetAtTime(45 / this.song.bpm, this.ctx.currentTime, 0.3);
  }
  private drop(fade: number): void {
    if (!this.deck) return;
    this.deck.fade(0, fade);
    this.leaving.push({ deck: this.deck, until: this.ctx.currentTime + fade });
    this.deck = null;
  }

  private tick(): void {
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime, until = Math.max(now + AHEAD, this.horizon);
    if (!this.deck && !this.paused) this.load(1.2);
    for (const l of this.leaving) if (now < l.until) l.deck.schedule(Math.min(until, l.until)); else l.deck.stop();
    if (this.leaving.length) this.leaving = this.leaving.filter((l) => now < l.until);
    if (!this.deck) return;
    this.deck.schedule(until);
    if (this.deck.nearEnd) {
      const like = this.chosen ? this.order : this.order.filter((s) => !!s.calm === (this.place === 'garage'));
      this.cue(like[(like.indexOf(this.song) + 1) % like.length]);
    }
  }
}
