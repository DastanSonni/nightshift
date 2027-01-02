import { beforeAll, describe, expect, it } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import { ChassisVoice, tyreSound, type ChassisInput } from '../src/audio/ChassisVoice';
import { EngineVoice, FIRING, type EngineInput } from '../src/audio/EngineVoice';
import type { CarId } from '../src/core/types';
import { CAR_ORDER, CARS } from '../src/data/cars';
import { FIXED_DT, GROUPS, initPhysics, PhysicsWorld } from '../src/vehicle/PhysicsWorld';
import { Vehicle } from '../src/vehicle/Vehicle';

const SR = 48000, BLOCK = 128;
type Render<T> = { render(left: Float32Array, right: Float32Array, x: T): void };
/** Play a voice as the audio thread does, block by block, and skip the first moments. */
function play<T>(voice: Render<T>, seconds: number, at: (t: number) => T, skip = 0): Float32Array {
  const out = new Float32Array(Math.round((seconds * SR) / BLOCK) * BLOCK), r = new Float32Array(BLOCK);
  for (let i = 0; i < out.length; i += BLOCK) voice.render(out.subarray(i, i + BLOCK), r, at(i / SR));
  return out.subarray(Math.round(skip * SR));
}
const IDLE = { load: 0, nitro: 0, cut: 0, bangs: 0 };
const engine = (id: CarId) => new EngineVoice(CARS[id].sound, CARS[id].spec.idleRpm, CARS[id].spec.redline, SR);
const held = (id: CarId, rpm: number, load: number, seconds = 1.1) => play<EngineInput>(engine(id), seconds + 0.4, () => ({ ...IDLE, rpm, load }), 0.4);
const STILL: ChassisInput = { blows: 0, front: 0, rear: 0, frontSlip: 0, rearSlip: 0, speed: 0, ground: 1, offroad: 0, wet: 0, nitro: 0, brake: 0, scrape: 0, rain: 0 };
const slide = (id: CarId, k: number, slip: number, wet = 0) => play<ChassisInput>(new ChassisVoice(tyreSound(CARS[id]), SR, false), 1.5, () => ({ ...STILL, rear: k, front: k * 0.5, rearSlip: slip, frontSlip: slip * 0.5, speed: 20, wet }), 0.4);

/** Strength of one frequency. */
function tone(x: Float32Array, f: number): number {
  const c = 2 * Math.cos((2 * Math.PI * f) / SR);
  let a = 0, b = 0;
  x.forEach((v, i) => { const y = v * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / x.length)) + c * a - b; b = a; a = y; });
  return Math.sqrt(Math.max(0, a * a + b * b - c * a * b)) / x.length;
}
/** Energy in third-octave steps from 40 Hz to 10 kHz, in parts of the whole. */
function spectrum(x: Float32Array): number[] {
  const n = 32768, re = new Float64Array(n), im = new Float64Array(n);
  for (let i = 0, j = 0; i < n; i++) {
    re[j] = x[i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
    for (let b = n >> 1; (j ^= b) < b; b >>= 1) if (!b) break;
  }
  for (let size = 2; size <= n; size *= 2) for (let k = 0; k < size / 2; k++) {
    const c = Math.cos((-2 * Math.PI * k) / size), s = Math.sin((-2 * Math.PI * k) / size);
    for (let a = k; a < n; a += size) { const b = a + size / 2, r = re[b] * c - im[b] * s, q = re[b] * s + im[b] * c; re[b] = re[a] - r; im[b] = im[a] - q; re[a] += r; im[a] += q; }
  }
  const out = Array<number>(24).fill(0);
  for (let i = 1; i < n / 2; i++) { const band = Math.floor(3 * Math.log2((i * SR) / n / 40)); if (band >= 0 && band < 24) out[band] += re[i] ** 2 + im[i] ** 2; }
  const sum = out.reduce((a, b) => a + b, 0);
  return out.map((v) => v / sum);
}
/** 0 for the same colour, 1 for nothing in common. */
const apart = (a: number[], b: number[]) => a.reduce((d, v, i) => d + Math.abs(v - b[i]), 0) / 2;
const centre = (s: number[]) => s.reduce((a, v, i) => a + (v * i) / 3, 0);
const db = (x: Float32Array) => 10 * Math.log10(x.reduce((a, v) => a + v * v, 0) / x.length + 1e-12);
/** Loudness as the ear weighs it: the deep bass counts for little. */
const loudness = (x: Float32Array) => { let low = 0; return db(x.map((v) => v - (low += (v - low) * 0.026))); };
const peak = (x: Float32Array) => x.reduce((a, v) => Math.max(a, Math.abs(v)), 0);
/** Moments where the wave breaks: a jump far above everything around it. */
function clicks(x: Float32Array): number[] {
  const W = 480, d = x.map((v, i) => (i < 3 ? 0 : Math.abs(v - 3 * x[i - 1] + 3 * x[i - 2] - x[i - 3]))), at: number[] = [];
  for (let s = W; s + 2 * W < x.length; s += W) {
    let top = s, sum = 0;
    for (let i = s; i < s + W; i++) if (d[i] > d[top]) top = i;
    for (let i = s - W; i < s + 2 * W; i++) if (Math.abs(i - top) > 20) sum += d[i];
    if (d[top] > 0.1 && d[top] > (25 * sum) / (3 * W)) at.push(top / SR);
  }
  return at;
}
const rpmAt = (id: CarId, k: number) => CARS[id].spec.idleRpm + (CARS[id].spec.redline - CARS[id].spec.idleRpm) * k;

it('the click detector itself works', () => {
  const x = held('haneul', 3000, 0.5);
  expect(clicks(x)).toEqual([]);
  expect(clicks(x.map((v, i) => v + (i > SR / 2 ? 0.05 : 0)))).toHaveLength(1);
});

describe.each(CAR_ORDER)('%s engine', (id) => {
  const { sound, spec } = CARS[id];
  it('fires at the right rate for its cylinders and revs', () => {
    for (const k of [0.3, 0.7]) {
      const rpm = rpmAt(id, k), turn = rpm / 120, fire = turn * FIRING[sound.layout].at.length, x = held(id, rpm, 1);
      const sum = (shift: number) => [1, 2, 3].reduce((a, h) => a + tone(x, fire * h + shift), 0);
      expect(sum(0)).toBeGreaterThan(sum(turn * 0.5) * 3);
    }
  });
  it('opens up on the gas and calms down off it', () => {
    for (const k of [0.3, 0.7]) {
      const on = held(id, rpmAt(id, k), 1), off = held(id, rpmAt(id, k), 0);
      expect(centre(spectrum(on))).toBeGreaterThan(centre(spectrum(off)) + 0.15);
      expect(loudness(on)).toBeGreaterThan(loudness(off) + 3);
    }
  });
  it('stays whole through a pull, a gear change, a bang and a closed throttle', () => {
    const x = play<EngineInput>(engine(id), 4, (t) => ({
      rpm: t < 1 ? spec.idleRpm : t < 2.2 ? rpmAt(id, t - 1) : t < 3 ? rpmAt(id, 0.7 + (t - 2.2) * 0.3) : rpmAt(id, 0.94 - (t - 3) * 0.5),
      load: t > 1 && t < 3 ? 1 : 0, nitro: t > 2.5 && t < 3 ? 1 : 0, cut: t > 2.1 && t < 2.2 ? 1 : 0, bangs: t > 3.3 ? 1.5 : 0,
    }));
    expect(x.every(Number.isFinite)).toBe(true);
    expect(peak(x)).toBeLessThan(1);
    expect(clicks(x.subarray(0, 3.2 * SR))).toEqual([]);
  });
});

it('no two engines sound the same at idle, on the gas or off it', () => {
  for (const [name, k, load, least] of [['idle', 0, 0, 0.2], ['gas', 0.6, 1, 0.2], ['lift', 0.6, 0, 0.15]] as const) {
    const voices = CAR_ORDER.map((id) => spectrum(held(id, rpmAt(id, k), load)));
    voices.forEach((v, a) => voices.slice(0, a).forEach((w, b) => expect(apart(v, w), `${CAR_ORDER[a]} and ${CAR_ORDER[b]}, ${name}`).toBeGreaterThan(least)));
  }
});
it('no engine drowns out another', () => {
  const loud = CAR_ORDER.map((id) => [0.35, 0.6, 0.9].reduce((a, k) => a + loudness(held(id, rpmAt(id, k), 1)) / 3, 0));
  expect(Math.max(...loud) - Math.min(...loud)).toBeLessThan(5);
});

describe('tyres', () => {
  it('grow with the slide, without a step or a click', () => {
    const loud = [0, 0.1, 0.17, 0.25, 0.37, 0.5, 0.75, 1].map((k) => db(slide('hachi', k, 2 + 10 * k)));
    expect(loud[0]).toBeLessThan(-80);
    for (let i = 2; i < loud.length; i++) { expect(loud[i]).toBeGreaterThan(loud[i - 1] - 0.5); expect(loud[i] - loud[i - 1]).toBeLessThan(14); }
    const x = play<ChassisInput>(new ChassisVoice(tyreSound(CARS.hachi), SR), 3, (t) => { const on = t > 0.8 && t < 2 ? 1 : 0; return { ...STILL, rear: on, front: on, rearSlip: 12 * on, frontSlip: 6 * on, speed: 25, nitro: on, scrape: t > 1.2 && t < 1.6 ? 1 : 0, offroad: t > 2.3 ? 1 : 0 }; });
    expect(x.every(Number.isFinite)).toBe(true); expect(peak(x)).toBeLessThan(1); expect(clicks(x.subarray(0, 2.2 * SR))).toEqual([]);
  });
  it('are easy on the ears: little of a dry slide lies above 2.5 kHz', () => {
    for (const id of CAR_ORDER) expect(spectrum(slide(id, 1, 14)).slice(18).reduce((a, b) => a + b, 0), id).toBeLessThan(0.1);
  });
  it('do not chop when the grip comes and goes for a moment', () => {
    const x = play<ChassisInput>(new ChassisVoice(tyreSound(CARS.kaze), SR, false), 3, (t) => ({ ...STILL, rear: t % 0.4 < 0.28 ? 1 : 0, rearSlip: 12, speed: 20 }), 1);
    const level = Array.from({ length: 100 }, (_, i) => db(x.subarray(i * 960, (i + 1) * 960)));
    expect(Math.max(...level) - Math.min(...level)).toBeLessThan(9);
  });
  it('hiss on a wet road instead of squealing', () => {
    const note = (x: Float32Array) => Math.max(...spectrum(x));
    expect(note(slide('kaze', 0.7, 10, 1))).toBeLessThan(note(slide('kaze', 0.7, 10)) * 0.8);
  });
  it('sing by the car: wide and heavy is low, slicks are rough', () => {
    expect(tyreSound(CARS.hachi).rear).toBeGreaterThan(tyreSound(CARS.bison).rear * 1.15);
    expect(apart(spectrum(slide('hachi', 0.8, 10)), spectrum(slide('bison', 0.8, 10)))).toBeGreaterThan(0.2);
  });
});

it('a crash leaves room for the rest, and a harder one is louder', () => {
  const crash = (k: number) => play<ChassisInput>(new ChassisVoice(tyreSound(CARS.kaze), SR), 1.5, (t) => ({ ...STILL, blows: t > 0.5 ? 1 + k : 0 }), 0.4);
  const loud = [0.15, 0.5, 0.99].map((k) => db(crash(k).subarray(0, SR / 2)));
  expect(loud[1]).toBeGreaterThan(loud[0] + 4); expect(loud[2]).toBeGreaterThan(loud[1] + 2);
  expect(peak(crash(0.99))).toBeLessThan(0.8);
  // Blow after blow does not pile up.
  expect(peak(play<ChassisInput>(new ChassisVoice(tyreSound(CARS.kaze), SR), 1.5, (t) => ({ ...STILL, scrape: 1, blows: Math.floor(t * 30) + 0.99 })))).toBeLessThan(1);
});

describe('off the asphalt and along a wall', () => {
  const ride = (x: Partial<ChassisInput>) => play<ChassisInput>(new ChassisVoice(tyreSound(CARS.kaze), SR), 2, () => ({ ...STILL, speed: 20, ...x }), 0.8);
  const above = (x: Float32Array, from: number) => spectrum(x).reduce((a, v, i) => a + (40 * 2 ** (i / 3) >= from ? v : 0), 0);
  const spin = { rear: 1, rearSlip: 8 };
  it('tyres dig into grass and do not squeal on it', () => {
    const grass = ride({ ...spin, offroad: 1 });
    expect(above(grass, 600)).toBeLessThan(above(ride(spin), 600) * 0.5);
    expect(above(grass, 2500)).toBeLessThan(0.02);
    expect(clicks(grass)).toEqual([]);
  });
  it('a wall grinds low and does not hiss', () => { expect(above(ride({ scrape: 1 }), 2500)).toBeLessThan(0.05); });
  it('comes and goes without a break, however often the car touches', () => {
    const x = play<ChassisInput>(new ChassisVoice(tyreSound(CARS.kaze), SR), 3, (t) => ({ ...STILL, ...spin, speed: 20, scrape: Math.floor(t * 9) % 2, offroad: Math.floor(t * 5) % 2 }));
    expect(clicks(x)).toEqual([]); expect(peak(x)).toBeLessThan(0.8);
  });
});

it('rain patters softly: no crackle, no sharp hiss', () => {
  for (const speed of [0, 30]) {
    const x = play<ChassisInput>(new ChassisVoice(tyreSound(CARS.kaze), SR), 4, () => ({ ...STILL, speed, wet: 1, rain: 1 }), 1);
    // Even noise scores 3 here; separate clicks score far more.
    let low = 0, m2 = 0, m4 = 0;
    for (const v of x) { low += (v - low) * 0.25; const h = (v - low) ** 2; m2 += h; m4 += h * h; }
    expect((m4 * x.length) / m2 ** 2, `${speed} m/s`).toBeLessThan(3.6);
    expect(spectrum(x).slice(18).reduce((a, b) => a + b, 0), `${speed} m/s`).toBeLessThan(0.25);
    expect(loudness(x)).toBeGreaterThan(-45);
  }
});

describe('in the car', () => {
  beforeAll(initPhysics);
  it('a gear change waits for the next picture, however many physics steps that takes', () => {
    const pw = new PhysicsWorld(), car = new Vehicle(pw, CARS.kaze, CARS.kaze.spec, true), p = car.physics;
    pw.world.createCollider(RAPIER.ColliderDesc.cuboid(4000, 1, 4000).setTranslation(0, -1, 0).setCollisionGroups(GROUPS.ground));
    p.teleport(0, 0.02, 0, 0);
    car.controls.throttle = 1;
    const step = () => { p.step(FIXED_DT, car.controls); pw.world.step(pw.events); p.sync(); };
    for (let i = 0; i < 1200 && !p.justShifted; i++) step();
    expect(p.justShifted).not.toBe(0);
    for (let i = 0; i < 5; i++) step();
    expect(p.justShifted).not.toBe(0);
  });
});
