import type { CarId, CarSetup, PerfPart, VisualTuning } from '../core/types';
import { CARS } from './cars';

export interface PartInfo { id: PerfPart; name: string; detail: string; prices: [number, number, number] }

export const PERF_PARTS: PartInfo[] = [
  { id: 'engine', name: 'Engine', detail: 'More power and torque everywhere', prices: [3500, 8000, 16000] },
  { id: 'turbo', name: 'Turbo', detail: 'Power at high rpm and a higher top speed', prices: [3000, 7500, 15000] },
  { id: 'gearbox', name: 'Gearbox', detail: 'Faster shifts and stronger pull', prices: [2000, 5000, 10000] },
  { id: 'suspension', name: 'Suspension', detail: 'Less roll, quicker turn-in', prices: [1800, 4500, 9000] },
  { id: 'brakes', name: 'Brakes', detail: 'Shorter stopping distance', prices: [1500, 4000, 8000] },
  { id: 'tires', name: 'Tyres', detail: 'More grip, wet or dry', prices: [2200, 6000, 12000] },
  { id: 'nitro', name: 'Nitro', detail: 'Bigger bottle, harder kick', prices: [1600, 4200, 8500] },
];

/** Range of each gearing slider. */
export const GEARING = { final: [0.8, 1.3], first: [0.75, 1.35], traction: [0, 1] } as const;

export type VisualPart = 'rim' | 'spoiler' | 'frontBumper' | 'rearBumper' | 'skirts' | 'exhaust';
export interface VisualOptions { id: VisualPart; name: string; options: { name: string; price: number }[] }

export const VISUAL_PARTS: VisualOptions[] = [
  { id: 'rim', name: 'Rims', options: [{ name: 'Six spoke', price: 0 }, { name: 'Mesh', price: 1200 }, { name: 'Split five', price: 1800 }, { name: 'Turbofan', price: 2600 }, { name: 'Tri-blade', price: 3200 }, { name: 'Ten spoke', price: 1500 }, { name: 'Y-spoke', price: 2200 }, { name: 'Deep dish', price: 2900 }, { name: 'Star', price: 2000 }, { name: 'Turbine', price: 3600 }] },
  { id: 'spoiler', name: 'Spoiler', options: [{ name: 'None', price: 0 }, { name: 'Ducktail', price: 800 }, { name: 'Street wing', price: 1500 }, { name: 'GT wing', price: 3000 }, { name: 'High ducktail', price: 1200 }, { name: 'Double deck', price: 2400 }, { name: 'Swan neck', price: 4000 }] },
  { id: 'frontBumper', name: 'Front bumper', options: [{ name: 'Stock', price: 0 }, { name: 'Street lip', price: 900 }, { name: 'Aero splitter', price: 2200 }, { name: 'Drift lip', price: 1500 }, { name: 'Race splitter', price: 2800 }] },
  { id: 'rearBumper', name: 'Rear bumper', options: [{ name: 'Stock', price: 0 }, { name: 'Street valance', price: 900 }, { name: 'Race diffuser', price: 2200 }, { name: 'Drift skirt', price: 1500 }, { name: 'Wide diffuser', price: 2800 }] },
  { id: 'skirts', name: 'Side skirts', options: [{ name: 'None', price: 0 }, { name: 'Street', price: 900 }, { name: 'Drift', price: 1400 }, { name: 'Carbon blades', price: 2400 }] },
  { id: 'exhaust', name: 'Exhaust', options: [{ name: 'Single', price: 0 }, { name: 'Twin', price: 700 }, { name: 'Quad', price: 1600 }, { name: 'Big bore', price: 2100 }] },
];

export const BODY_COLORS = ['#e9ecf2', '#1f4fd8', '#a3161f', '#f08a1c', '#f2c318', '#14704a', '#6b2fb3', '#e0508f', '#2aa6b8', '#5a6472', '#15171c', '#7b4a2a'];
export const RIM_COLORS = ['#c9ced6', '#2b2e34', '#b08a3c', '#f3f4f6', '#a8322d', '#3d6fd1'];
export const NEON_COLORS = ['', '#38d6ff', '#ff3fa4', '#7dff5a', '#ff8a2a', '#9a5bff', '#f4f7ff'];

/** What each car leaves the factory with: rim colour, rim, spoiler, exhaust. */
const STOCK: Record<CarId, [string, number, number, number]> = {
  hachi: ['#2b2e34', 2, 1, 0], kaze: ['#c9ced6', 0, 2, 3], brute: ['#c9ced6', 2, 0, 1], vanta: ['#c9ced6', 1, 0, 2],
  tsuki: ['#c9ced6', 0, 2, 3], haneul: ['#c9ced6', 4, 1, 1], bison: ['#2b2e34', 3, 1, 1], adler: ['#c9ced6', 1, 0, 2], velluto: ['#b08a3c', 2, 1, 2], blitz: ['#c9ced6', 2, 1, 1],
};

export function defaultVisual(id: CarId): VisualTuning {
  const [rimColor, rim, spoiler, exhaust] = STOCK[id];
  return { body: CARS[id].defaultColor, rimColor, rim, spoiler, frontBumper: 0, rearBumper: 0, skirts: 0, exhaust, lowering: 0.3, tint: 0.5, neon: '' };
}

export function defaultSetup(id: CarId): CarSetup {
  const visual = defaultVisual(id);
  return {
    visual,
    perf: { engine: 0, turbo: 0, gearbox: 0, suspension: 0, brakes: 0, tires: 0, nitro: 0 },
    gearing: { final: 1, first: 1, traction: 0 },
    // Whatever the car ships with is owned from the start.
    owned: VISUAL_PARTS.map((p) => `${p.id}:${visual[p.id]}`),
  };
}
