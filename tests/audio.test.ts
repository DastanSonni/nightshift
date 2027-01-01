import { describe, expect, it } from 'vitest';
import { engineLoop, FIRING, loopShares, loopSpeeds, squealLoop } from '../src/audio/EngineSynth';
import { CAR_ORDER, CARS } from '../src/data/cars';

const SR = 24000;
/** Strength of one frequency. */
function tone(x: Float32Array, f: number): number {
  const c = 2 * Math.cos((2 * Math.PI * f) / SR);
  let a = 0, b = 0;
  for (const v of x) { const y = v + c * a - b; b = a; a = y; }
  return Math.sqrt(Math.max(0, a * a + b * b - c * a * b)) / x.length;
}
/** Energy in third-octave steps from 50 Hz to 8 kHz, in parts of the whole. */
function spectrum(x: Float32Array): number[] {
  const n = 16384, re = new Float64Array(n), im = new Float64Array(n);
  for (let i = 0, j = 0; i < n; i++) {
    re[j] = x[i % x.length] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
    for (let b = n >> 1; (j ^= b) < b; b >>= 1) if (!b) break;
  }
  for (let size = 2; size <= n; size *= 2) for (let k = 0; k < size / 2; k++) {
    const c = Math.cos((-2 * Math.PI * k) / size), s = Math.sin((-2 * Math.PI * k) / size);
    for (let a = k; a < n; a += size) { const b = a + size / 2, r = re[b] * c - im[b] * s, q = re[b] * s + im[b] * c; re[b] = re[a] - r; im[b] = im[a] - q; re[a] += r; im[a] += q; }
  }
  const out = Array<number>(22).fill(0);
  for (let i = 1; i < n / 2; i++) { const band = Math.floor(3 * Math.log2((i * SR) / n / 50)); if (band >= 0 && band < 22) out[band] += re[i] ** 2 + im[i] ** 2; }
  const sum = out.reduce((a, b) => a + b, 0);
  return out.map((v) => v / sum);
}
const pitch = (s: number[]) => s.reduce((a, v, i) => a + (v * i) / 3, 0);
const rms = (x: Float32Array) => Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length);
const loops = new Map<string, Float32Array>();
const loop = (id: (typeof CAR_ORDER)[number], k: number, load: boolean) => {
  const { sound, spec } = CARS[id], key = `${id}${k}${load}`;
  if (!loops.has(key)) loops.set(key, engineLoop(sound, loopSpeeds(spec.idleRpm, spec.redline, true)[k], load, SR));
  return loops.get(key)!;
};

describe.each(CAR_ORDER)('%s engine', (id) => {
  const { sound, spec } = CARS[id], speeds = loopSpeeds(spec.idleRpm, spec.redline, true);
  it('is clean: even loudness, no clipping, no click where the loop closes', () => {
    speeds.forEach((_, k) => {
      for (const load of [true, false]) {
        const x = loop(id, k, load);
        let jump = 0, peak = 0;
        for (let i = 1; i < x.length; i++) { jump = Math.max(jump, Math.abs(x[i] - x[i - 1])); peak = Math.max(peak, Math.abs(x[i])); }
        expect(peak).toBeLessThan(0.99); expect(rms(x)).toBeGreaterThan(load ? 0.17 : 0.1); expect(rms(x)).toBeLessThan(0.24);
        expect(Math.abs(x[0] - x[x.length - 1])).toBeLessThanOrEqual(jump);
      }
    });
  });
  it('fires at the right rate for its cylinders and revs', () => {
    speeds.forEach((rpm, k) => {
      const fire = (rpm / 120) * FIRING[sound.layout].at.length, x = loop(id, k, true), strong = [1, 2, 3].reduce((a, h) => a + tone(x, fire * h), 0), between = [1, 2, 3].reduce((a, h) => a + tone(x, fire * h + (rpm / 120) * 0.5), 0);
      expect(strong).toBeGreaterThan(between * 4);
    });
  });
  it('opens up on the gas at every engine speed', () => {
    for (const k of [0, 1, 2, 3, 4]) expect(pitch(spectrum(loop(id, k, true)))).toBeGreaterThan(pitch(spectrum(loop(id, k, false))) + 0.15);
  });
});

it('keeps the colour of the pipes as the revs climb, where one stretched loop would carry it along', () => {
  const moved = CAR_ORDER.map((id) => pitch(spectrum(loop(id, 4, true))) - pitch(spectrum(loop(id, 1, true)))), stretched = Math.log2(0.97 / 0.3);
  expect(moved.reduce((a, b) => a + b, 0) / moved.length).toBeLessThan(stretched * 0.6);
});

it('no two cars sound the same', () => {
  const voices = CAR_ORDER.map((id) => [1, 3].map((k) => spectrum(loop(id, k, true))));
  for (let a = 0; a < voices.length; a++) for (let b = a + 1; b < voices.length; b++) {
    const apart = voices[a].reduce((sum, s, k) => sum + s.reduce((d, v, i) => d + Math.abs(v - voices[b][k][i]), 0) / 2, 0) / 2;
    expect(apart, `${CAR_ORDER[a]} and ${CAR_ORDER[b]}`).toBeGreaterThan(0.15);
  }
});

it('passes from loop to loop without a hole or a jump', () => {
  const speeds = loopSpeeds(900, 7600, true);
  let last = loopShares(speeds, 400, []).slice();
  for (let rpm = 410; rpm < 8600; rpm += 10) {
    const now = loopShares(speeds, rpm, []), power = Math.hypot(...now);
    expect(now.filter((v) => v > 0).length).toBeLessThanOrEqual(2);
    expect(power).toBeGreaterThan(0.85); expect(power).toBeLessThan(1.01);
    now.forEach((v, i) => expect(Math.abs(v - last[i])).toBeLessThan(0.09));
    last = now;
  }
});

it('tyres squeal without a click', () => {
  const x = squealLoop(SR);
  let jump = 0;
  for (let i = 1; i < x.length; i++) jump = Math.max(jump, Math.abs(x[i] - x[i - 1]));
  expect(Math.abs(x[0] - x[x.length - 1])).toBeLessThanOrEqual(jump); expect(rms(x)).toBeGreaterThan(0.1); expect(Math.max(...x)).toBeLessThan(1);
});

it.runIf(process.env.REPORT)('report', () => {
  for (const id of CAR_ORDER) console.log('SND', id.padEnd(8), [0, 1, 2, 3, 4].map((k) => `${pitch(spectrum(loop(id, k, true))).toFixed(2)}/${pitch(spectrum(loop(id, k, false))).toFixed(2)}`).join('  '));
  for (const id of CAR_ORDER) console.log('NEAR', id.padEnd(8), CAR_ORDER.map((o) => ([1, 3].reduce((a, k) => a + spectrum(loop(id, k, true)).reduce((d, v, i) => d + Math.abs(v - spectrum(loop(o, k, true))[i]), 0) / 4, 0)).toFixed(2)).join(' '));
  for (const id of CAR_ORDER) { const s = CARS[id], a = performance.now(); for (const r of loopSpeeds(s.spec.idleRpm, s.spec.redline, true)) for (const l of [true, false]) engineLoop(s.sound, r, l, 48000); console.log('COST', id, (performance.now() - a).toFixed(0), 'ms'); }
});
