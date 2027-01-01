import type { GraphicsSettings, Quality } from '../core/types';

export interface QualityProfile {
  /** Hardware samples per pixel; with 0 the last pass smooths edges itself. */
  pixelRatio: number; msaa: number; bloom: boolean; screenFx: boolean;
  shadowSize: number; headlightShadow: boolean;
  /** Resolution scale of the wet-road mirror; 0 turns it off. */
  reflection: number;
  lampLights: number; smoke: number; sparks: number; rain: number;
  /** Fraction of optional scenery that is built. */
  density: number;
  viewDistance: number;
  /** Mist, leaves and other things in the air. */
  ambient: boolean;
}

export const QUALITY: Record<Quality, QualityProfile> = {
  low: { pixelRatio: 0.9, msaa: 0, bloom: false, screenFx: false, shadowSize: 0, headlightShadow: false, reflection: 0, lampLights: 0, smoke: 60, sparks: 60, rain: 450, density: 0.4, viewDistance: 420, ambient: false },
  medium: { pixelRatio: 1.1, msaa: 0, bloom: true, screenFx: true, shadowSize: 1024, headlightShadow: false, reflection: 0, lampLights: 2, smoke: 140, sparks: 120, rain: 1000, density: 0.7, viewDistance: 650, ambient: true },
  high: { pixelRatio: 1.25, msaa: 2, bloom: true, screenFx: true, shadowSize: 2048, headlightShadow: false, reflection: 0.4, lampLights: 4, smoke: 240, sparks: 200, rain: 1700, density: 1, viewDistance: 900, ambient: true },
  ultra: { pixelRatio: 2, msaa: 4, bloom: true, screenFx: true, shadowSize: 2048, headlightShadow: true, reflection: 0.75, lampLights: 5, smoke: 360, sparks: 320, rain: 2600, density: 1, viewDistance: 1300, ambient: true },
};

export const AUTO_GRAPHICS: GraphicsSettings = { shadows: 'auto', bloom: 'auto', reflections: 'auto', ambient: 'auto', rain: 'auto', particles: 'auto', antialias: 'auto', resolution: 1, motion: 'auto' };

/** The preset with the player's own choices laid over it. */
export function profileFor(quality: Quality, g: GraphicsSettings): QualityProfile {
  const p = { ...QUALITY[quality] };
  p.pixelRatio *= g.resolution;
  if (g.shadows !== 'auto') { p.shadowSize = { off: 0, low: 1024, high: 2048 }[g.shadows]; p.headlightShadow &&= g.shadows === 'high'; }
  if (g.bloom !== 'auto') p.bloom = g.bloom === 'on';
  if (g.reflections !== 'auto') p.reflection = { off: 0, low: 0.35, high: 0.75 }[g.reflections];
  if (g.ambient !== 'auto') p.ambient = g.ambient === 'on';
  if (g.rain !== 'auto') p.rain = { light: 600, medium: 1400, dense: 2600 }[g.rain];
  if (g.particles !== 'auto') { p.smoke = { low: 60, medium: 160, high: 340 }[g.particles]; p.sparks = { low: 60, medium: 140, high: 300 }[g.particles]; }
  if (g.antialias !== 'auto') p.msaa = { off: 0, '2x': 2, '4x': 4 }[g.antialias];
  if (g.motion !== 'auto') p.screenFx = g.motion === 'on';
  return p;
}
