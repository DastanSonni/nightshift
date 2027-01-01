import { clamp01, smoothstep } from '../core/math';
import type { EngineLayout, EngineSound } from '../core/types';

/**
 * Engine sound from the firing order up: each cylinder lets a pressure pulse into the exhaust of its bank,
 * the pipes ring at their own length, and the silencer colours the sum. Pipes do not change with revs, so a
 * loop is made for several engine speeds and the player crossfades between them. One loop stretched over
 * the whole range would drag the pipes along with the pitch and sound like a toy.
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

/** Speed of sound in hot exhaust gas, m/s. */
const GAS = 520;
const LOUD = { on: 0.21, off: 0.13 };

/** Second-order filter, as in the audio cookbook by R. Bristow-Johnson. */
function biquad(type: 'peak' | 'low' | 'high', freq: number, q: number, sr: number, db = 0): (x: number) => number {
  const w = (2 * Math.PI * Math.min(freq, sr * 0.45)) / sr, c = Math.cos(w), al = Math.sin(w) / (2 * q), A = 10 ** (db / 40);
  const [b0, b1, b2, a0, a1, a2] = type === 'peak' ? [1 + al * A, -2 * c, 1 - al * A, 1 + al / A, -2 * c, 1 - al / A]
    : type === 'low' ? [(1 - c) / 2, 1 - c, (1 - c) / 2, 1 + al, -2 * c, 1 - al] : [(1 + c) / 2, -1 - c, (1 + c) / 2, 1 + al, -2 * c, 1 - al];
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return (x) => { const y = (b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0; x2 = x1; x1 = x; y2 = y1; y1 = y; return y; };
}

/** A pipe open at the far end: the pulse comes back upside down and a little duller. */
function pipe(length: number, back: number, sr: number): (x: number) => number {
  const line = new Float32Array(Math.max(2, Math.round((2 * length * sr) / GAS)));
  let i = 0, dull = 0;
  return (x) => { dull += (line[i] - dull) * 0.55; const y = x - back * dull; line[i] = y; i = (i + 1) % line.length; return y; };
}

/** One seamless loop at a fixed engine speed. @param load true with the throttle open */
export function engineLoop(sound: EngineSound, rpm: number, load: boolean, sr: number): Float32Array<ArrayBuffer> {
  const { at, bank } = FIRING[sound.layout], cycle = 120 / rpm, cycles = Math.max(6, Math.ceil(0.75 / cycle)), n = Math.round(cycles * cycle * sr), step = n / cycles;
  let seed = 7 + sound.layout.length * 131 + Math.round(sound.pipe * 1000);
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }, noise = () => rand() * 2 - 1;
  const banks = [new Float32Array(n), new Float32Array(n)], intake = new Float32Array(n), slow = 1 - smoothstep(900, 3200, rpm), rev = smoothstep(1500, 7500, rpm);
  // No two cylinders breathe alike, and least of all at idle.
  const trait = at.map(() => 1 + noise() * (0.08 + 0.16 * sound.growl * (0.4 + slow)));
  const rise = (0.011 * cycle + 0.00022) * sr, push = 0.2 * step, hiss = (load ? 0.55 : 0.2) * (0.35 + 0.65 * sound.rasp), suck = 0.24 * step;
  for (let c = 0; c < cycles; c++) {
    for (let k = 0; k < at.length; k++) {
      const start = (c + at[k]) * step + noise() * step * 0.0015, amp = trait[k] * (1 + noise() * (0.05 + 0.12 * slow)), out = banks[bank[k]], first = Math.ceil(start);
      for (let i = 0; i < push; i++) {
        const s = first + i - start, blow = (s / rise) * Math.exp(1 - s / rise), sweep = Math.sin((Math.PI * s) / push);
        out[(first + i) % n] += amp * ((load ? 1 : 0.5) * blow * (1 + noise() * hiss) + (load ? 0.16 : 0.24) * Math.max(0, sweep));
      }
      const open = Math.round(start + step * 0.47);
      for (let i = 0; i < suck; i++) intake[(open + i) % n] += noise() * Math.sin((Math.PI * i) / suck);
    }
  }
  const pipes = [1, 1.11].map((k) => ({ main: pipe(sound.pipe * k, load ? 0.62 : 0.5, sr), header: pipe(sound.header * k, 0.58, sr) }));
  const [f1, f2] = sound.voice, low = biquad('peak', f1, 1.5, sr, 7), high = biquad('peak', f2, 1.8, sr, load ? 8 : 3), thump = biquad('high', 32, 0.7, sr);
  const lid = biquad('low', load ? 3200 + 4200 * sound.rasp + 1800 * rev : 1300 + 1500 * sound.rasp, 0.7, sr), breath = biquad('peak', 620 + 500 * rev, 1.2, sr, 12), breathLow = biquad('low', 2400, 0.7, sr);
  const drive = load ? 0.9 + 0.9 * sound.rasp + 0.5 * sound.growl : 0.5, wet = load ? 0.05 + 0.13 * rev : 0.015, out = new Float32Array(n);
  // What leaves an open pipe is the change of the flow, not the flow: the top end carries much further than the boom.
  const edge = 1 - Math.exp((-2 * Math.PI * (load ? 1500 : 800)) / sr), boom = load ? 0.1 + 0.16 * sound.growl : 0.3 + 0.2 * sound.growl, bright = load ? 2.2 + 2.2 * sound.rasp : 1.3;
  let flow = 0, level = 0;
  for (const b of banks) for (const v of b) level += v * v;
  const unit = 1 / Math.sqrt(level / n);
  // The first pass only fills the pipes, so that the end of the loop runs into its start.
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < n; i++) {
      let x = 0;
      for (let b = 0; b < 2; b++) x += pipes[b].main(pipes[b].header(banks[b][i] * unit)) * (b ? 0.68 : 1);
      x = thump(x);
      flow += (x - flow) * edge;
      x = x * boom + (x - flow) * bright;
      const y = lid(high(low(Math.tanh(x * drive * 0.6)))) + breathLow(breath(intake[i])) * wet;
      if (pass) out[i] = y;
    }
  }
  let sum = 0;
  for (const v of out) sum += v * v;
  const gain = (load ? LOUD.on : LOUD.off) / Math.sqrt(sum / n);
  // Round off the rare peak instead of clipping it.
  for (let i = 0; i < n; i++) { const v = out[i] * gain, a = Math.abs(v); out[i] = a < 0.6 ? v : Math.sign(v) * (0.6 + 0.38 * Math.tanh((a - 0.6) / 0.38)); }
  return out;
}

/** Engine speeds that get a loop of their own. Rivals, heard from afar, make do with three. */
export const loopSpeeds = (idle: number, redline: number, full: boolean): number[] => (full ? [idle, redline * 0.3, redline * 0.5, redline * 0.73, redline * 0.97] : [redline * 0.25, redline * 0.55, redline * 0.9]).map(Math.round);

/** How loud each loop plays at an engine speed: the two nearest share it. */
export function loopShares(speeds: number[], rpm: number, out: number[]): number[] {
  const last = speeds.length - 1;
  for (let i = 0; i <= last; i++) out[i] = 0;
  if (rpm <= speeds[0]) { out[0] = 1; return out; }
  if (rpm >= speeds[last]) { out[last] = 1; return out; }
  let i = 0;
  while (rpm > speeds[i + 1]) i++;
  // By ratio, as the ear hears pitch. The loops run in step but not in phase: between equal gain and equal power.
  const k = clamp01(Math.log(rpm / speeds[i]) / Math.log(speeds[i + 1] / speeds[i]));
  out[i] = (1 - k) ** 0.7; out[i + 1] = k ** 0.7;
  return out;
}

/** Rubber that sticks and lets go hundreds of times a second: three unsteady tones with a rough edge. Two seconds, seamless. */
export function squealLoop(sr: number): Float32Array<ArrayBuffer> {
  const n = sr * 2, lap = Math.round(sr * 0.12), raw = new Float32Array(n + lap), out = new Float32Array(n), air = biquad('peak', 1500, 1.2, sr, 10), low = biquad('low', 5200, 0.7, sr);
  let seed = 4711;
  const noise = () => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647) * 2 - 1; };
  const voices = [[830, 1], [912, 0.7], [1240, 0.42]].map(([f, a]) => ({ f, a, phase: 0, drift: 0, swell: 1, aim: 1, pull: 0 }));
  for (let i = 0; i < n + lap; i++) {
    let x = 0;
    for (const v of voices) {
      if (i % 480 === 0) { v.aim = 0.45 + 0.55 * Math.abs(noise()); v.pull = noise() * 0.045; }
      v.drift += (v.pull - v.drift) * 0.0012; v.swell += (v.aim - v.swell) * 0.0016;
      v.phase += (2 * Math.PI * v.f * (1 + v.drift + noise() * 0.05)) / sr;
      x += Math.tanh(2.6 * Math.sin(v.phase) + 0.7 * Math.sin(2 * v.phase + 0.6)) * v.a * v.swell;
    }
    raw[i] = low(x * 0.3 + air(noise()) * 0.045);
  }
  for (let i = 0; i < n; i++) { const k = Math.min(1, i / lap); out[i] = k === 1 ? raw[i] : raw[i] * Math.sqrt(k) + raw[n + i] * Math.sqrt(1 - k); }
  return out;
}
