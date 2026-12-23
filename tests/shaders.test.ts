import { ShaderChunk, ShaderLib } from 'three';
import { LuminosityHighPassShader } from 'three/examples/jsm/shaders/LuminosityHighPassShader.js';
import { describe, expect, it } from 'vitest';
import { CARS } from '../src/data/cars';
import { TRACKS } from '../src/data/tracks';
import { WetReflection } from '../src/fx/WetReflection';
import { buildingMaterial, roadMaterial, tunnelMaterial, vendingMaterial } from '../src/track/materials';
import '../src/vehicle/VehicleModel';

/** Effects are patched into three's own shaders by text. An update of three that renames a line would drop them without an error. */
describe('shader patches', () => {
  it('softens headlights up close', () => {
    expect(ShaderChunk.lights_pars_begin).toContain('decayExponent < 1.1');
    expect(Object.keys(CARS).length).toBe(4);
  });
  it('finds the line that limits the glow', () => {
    expect(LuminosityHighPassShader.fragmentShader).toContain('float v = luminance( texel.xyz );');
  });
  it('every surface material finds each place it patches', () => {
    const live = { uWet: { value: 0 }, uTime: { value: 0 } }, mirror = new WetReflection();
    const all = [
      ...Object.values(TRACKS).flatMap((t) => (['track', 'grid', 'yard'] as const).map((k) => roadMaterial(t, 1000, mirror, live, k))),
      buildingMaterial('city'), buildingMaterial('shed'), tunnelMaterial(0x888888, 5), vendingMaterial(),
    ];
    for (const m of all) {
      const lib = ShaderLib[m.type === 'MeshBasicMaterial' ? 'basic' : 'physical'], missing: string[] = [];
      const watched = (text: string) => ({ replace(a: string, b: string) { if (!text.includes(a)) missing.push(a); return watched(text.replace(a, b)); } });
      m.onBeforeCompile({ uniforms: {}, vertexShader: watched(lib.vertexShader), fragmentShader: watched(lib.fragmentShader) } as never, null as never);
      expect(missing).toEqual([]);
    }
  });
});
