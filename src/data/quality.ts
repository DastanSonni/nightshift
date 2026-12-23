import type { Quality } from '../core/types';

export interface QualityProfile {
  pixelRatio: number; msaa: number; bloom: boolean; screenFx: boolean;
  shadowSize: number; headlightShadow: boolean;
  /** Resolution scale of the wet-road mirror; 0 turns it off. */
  reflection: number;
  lampLights: number; smoke: number; sparks: number; rain: number;
  /** Fraction of optional scenery that is built. */
  density: number;
  viewDistance: number;
}

export const QUALITY: Record<Quality, QualityProfile> = {
  low: { pixelRatio: 0.8, msaa: 0, bloom: false, screenFx: false, shadowSize: 0, headlightShadow: false, reflection: 0, lampLights: 0, smoke: 60, sparks: 60, rain: 500, density: 0.4, viewDistance: 420 },
  medium: { pixelRatio: 1, msaa: 2, bloom: true, screenFx: true, shadowSize: 1024, headlightShadow: false, reflection: 0, lampLights: 2, smoke: 140, sparks: 120, rain: 1400, density: 0.7, viewDistance: 650 },
  high: { pixelRatio: 1.25, msaa: 4, bloom: true, screenFx: true, shadowSize: 2048, headlightShadow: false, reflection: 0.5, lampLights: 4, smoke: 240, sparks: 200, rain: 2600, density: 1, viewDistance: 900 },
  ultra: { pixelRatio: 2, msaa: 4, bloom: true, screenFx: true, shadowSize: 2048, headlightShadow: true, reflection: 0.75, lampLights: 5, smoke: 360, sparks: 320, rain: 4200, density: 1, viewDistance: 1300 },
};
