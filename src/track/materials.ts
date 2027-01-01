import { CanvasTexture, Color, DataTexture, DoubleSide, LinearFilter, LinearMipmapLinearFilter, MeshBasicMaterial, MeshStandardMaterial, RepeatWrapping, RGBAFormat, SRGBColorSpace, Vector2, Vector4 } from 'three';
import { noise2, rng } from '../core/math';
import type { TrackDef } from '../data/tracks';
import { DRY, MIRROR_GLSL, type WetReflection } from '../fx/WetReflection';

let noiseTex: DataTexture | null = null;
/** Tiling noise: r coarse, g grain, b speckle, a cracks-ish. */
export function noiseTexture(): DataTexture {
  if (noiseTex) return noiseTex;
  const n = 256, data = new Uint8Array(n * n * 4), random = rng(5);
  const tile = (x: number, y: number, f: number) => {
    // Blend across the seam so the texture repeats cleanly.
    const u = x / n, v = y / n, s = (a: number, b: number) => noise2(a * f + 31, b * f + 17);
    return s(u, v) * (1 - u) * (1 - v) + s(u - 1, v) * u * (1 - v) + s(u, v - 1) * (1 - u) * v + s(u - 1, v - 1) * u * v;
  };
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = (y * n + x) * 4;
      data[i] = 128 + 110 * (tile(x, y, 6) * 0.65 + tile(x, y, 15) * 0.35);
      data[i + 1] = 128 + 110 * tile(x, y, 60);
      data[i + 2] = random() * 255;
      data[i + 3] = 255 * Math.min(1, Math.abs(tile(x, y, 9)) * 9);
    }
  }
  noiseTex = new DataTexture(data, n, n, RGBAFormat);
  noiseTex.wrapS = noiseTex.wrapT = RepeatWrapping;
  noiseTex.magFilter = LinearFilter;
  noiseTex.minFilter = LinearMipmapLinearFilter;
  noiseTex.generateMipmaps = true;
  noiseTex.anisotropy = 8;
  noiseTex.needsUpdate = true;
  return noiseTex;
}

/** Between the white line and the barrier of a permanent circuit: a tarmac strip, mown grass in bands, then gravel. */
const CIRCUIT = `float off = abs(lat) - uRoad.x, cut = smoothstep(1.55, 1.75, off + (n2.r - .5) * .25);
        vec3 lawn = mix(vec3(.035, .062, .022), vec3(.062, .1, .034), step(.5, fract(along / 11.))) * (.7 + .6 * n2.g) * (.8 + .4 * n1.r);
        vec3 stones = vec3(.17, .155, .13) * (.6 + .7 * n2.b);
        tar = mix(tar, mix(lawn, stones, smoothstep(3.9, 4.2, off + (n1.g - .5) * .5)), cut); paint *= 1. - cut;`;

/** A superspeedway: a double yellow line along the apron and a groove worn by the pack. */
const OVAL = `float yellow = max(band(lat, 1.1 - uRoad.x, .07), band(lat, 1.4 - uRoad.x, .07)); paint = max(paint, yellow); pc = mix(pc, vec3(.75, .5, .05), yellow);
        tar *= 1. - .3 * smoothstep(4.2, .5, abs(lat + uRoad.x * .2));`;
/** Two lanes, each with a band of burnt rubber that fades down the track, and a chequered finish. */
const strip = (def: TrackDef) => `float half1 = uRoad.x * .5, run = along < uRoad.y * .5 ? along : along - uRoad.y, onStrip = step(-60., run) * step(run, ${(def.sprint! + 330).toFixed(1)});
        float rubber = max(smoothstep(.55, .2, abs(abs(abs(lat) - half1) - .78)), smoothstep(1.9, .9, abs(abs(lat) - half1)) * .55) * onStrip * mix(1., .35, smoothstep(0., 300., run)) * (.75 + .4 * n2.r);
        tar = mix(tar, vec3(.012), rubber * .85);
        paint = max(paint, band(lat, 0., .09) * onStrip);
        float mark = max(band(run, ${def.sprint!.toFixed(2)}, .5), max(band(run, 18.29, .08), band(run, 201.17, .08))) * step(abs(lat), uRoad.x - .3);
        paint = max(paint, mark * onStrip); paint *= 1. - rubber * .6;`;

/** Live values every ground shader reads. */
export interface SurfaceUniforms {
  uWet: { value: number };
  uTime: { value: number };
}

/**
 * Tarmac with painted lines, puddles, mirror reflections and pools of street light.
 * `kind` picks how lines are derived: along the track, or on the street grid.
 */
export function roadMaterial(def: TrackDef, length: number, mirror: WetReflection, live: SurfaceUniforms, kind: 'track' | 'grid' | 'yard' | 'grass'): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0 });
  const tunnels = [0, 1].map((i) => (def.tunnels[i] ? new Vector2(def.tunnels[i][0] * length, def.tunnels[i][1] * length) : new Vector2(-1, -1)));
  const start = new Color(def.lampColor);
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, mirror.uniforms, live, {
      tNoise: { value: noiseTexture() }, uLamp: { value: start },
      uRoad: { value: new Vector4(def.halfWidth, length, def.lampSpacing, def.flat ? 1 : 0) },
      uTunnelA: { value: tunnels[0] }, uTunnelB: { value: tunnels[1] },
    });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 road; varying vec2 vRoad; varying vec3 vW;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvW = (modelMatrix * vec4(transformed, 1.)).xyz; vRoad = road;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vRoad; varying vec3 vW; uniform sampler2D tNoise; uniform vec3 uLamp; uniform vec4 uRoad; uniform vec2 uTunnelA, uTunnelB; uniform float uWet, uTime;
        ${MIRROR_GLSL}
        float band(float x, float c, float w){ float e = fwidth(x) * .75 + .004; return smoothstep(w + e, w - e, abs(x - c)); }
        float inside(float s, vec2 r){ return smoothstep(r.x - 2., r.x + 4., s) * smoothstep(r.y + 2., r.y - 4., s); }`)
      .replace('#include <color_fragment>', `
        vec4 n1 = texture2D(tNoise, vW.xz * .021), n2 = texture2D(tNoise, vW.xz * .31), n3 = texture2D(tNoise, vW.xz * .0063);
        // The stones in the tarmac: seen only from close by, gone before they could shimmer.
        vec4 n4 = texture2D(tNoise, vW.xz * 1.37 + n1.rg * .2);
        float near = smoothstep(.045, .009, max(length(dFdx(vW.xz)), length(dFdy(vW.xz))));
        float stone = smoothstep(.25, .9, n4.b * .6 + n4.g * .4);
        float tunnel = max(inside(vRoad.y, uTunnelA), inside(vRoad.y, uTunnelB));
        float grain = mix(.75, 1.25, n2.g) * mix(.85, 1.15, n2.b);
        vec3 tar = mix(vec3(.05, .052, .058), vec3(.085, .086, .09), n1.r) * grain * mix(1., .55 + .95 * stone, near * .8);
        float paint = 0., ambientPool = 0.; vec3 pc = vec3(.62, .63, .6);
        float lat = vRoad.x, along = vRoad.y;
        ${kind === 'track' ? `
        // Two dark tyre lanes polished into each side of the road.
        tar *= 1. - .22 * (smoothstep(1.3, .3, abs(abs(lat) - uRoad.x * .46 - .9)) + smoothstep(1.1, .2, abs(abs(lat) - uRoad.x * .46 + .9))) * .8;
        paint = band(abs(lat), uRoad.x - .32, .075);
        ${def.circuit ? CIRCUIT : def.sprint ? strip(def) : def.banking ? OVAL : def.id === 'arena' ? '' : def.flat
    ? 'paint = max(paint, band(lat, 0., .06) * step(fract(along / 9.), .5)); paint = max(paint, band(abs(lat), uRoad.x * .5, .05) * step(fract(along / 9. + .5), .28));'
    : 'float twin = max(band(lat, .13, .05), band(lat, -.13, .05)); paint = max(paint, twin); pc = mix(pc, vec3(.75, .42, .06), step(abs(lat), .5));'}
        float d0 = min(along, uRoad.y - along);
        float grid = step(abs(lat), uRoad.x - .35) * step(d0, 1.5) * step(.5, fract(floor(lat / .75 + 40.) * .5 + floor(along / .75 + 40.) * .5));
        paint = max(paint, grid); pc = mix(pc, vec3(.8), step(d0, 1.6));
        ` : ''}
        ${kind === 'grid' ? `
        vec2 g = abs(fract(vW.xz / 110. + .5) - .5) * 110.;
        vec2 cell = vW.xz;
        float clear = step(12., g.y), clear2 = step(12., g.x);
        paint = max(band(g.x, 0., .07) * step(fract(cell.y / 8.), .5) * clear, band(g.y, 0., .07) * step(fract(cell.x / 8.), .5) * clear2);
        // Zebra crossings on the approach to each junction.
        float zx = step(13., g.y) * step(g.y, 16.5) * step(g.x, 9.5) * step(.5, fract(cell.x / 1.1));
        float zy = step(13., g.x) * step(g.x, 16.5) * step(g.y, 9.5) * step(.5, fract(cell.y / 1.1));
        paint = max(paint, max(zx, zy) * .85);
        ` : ''}
        ${kind === 'grass' ? 'tar = mix(vec3(.03, .055, .02), vec3(.06, .1, .034), step(.5, fract(vW.z / 14.)) * .5 + n1.r * .5) * (.6 + .5 * n2.g + .3 * n4.g * near);' : ''}
        ${kind === 'yard' ? 'tar *= 1.15; paint = band(abs(fract(vW.x / 24.) - .5) * 24., 0., .06) * step(.55, fract(vW.z / 60.)) * .5;' : ''}
        float wear = smoothstep(.2, .55, n2.r * .5 + n1.g * .35 + .12);
        paint *= wear * .85;
        diffuseColor.rgb = mix(tar, pc, paint);
        float wet = uWet * (1. - tunnel * .85)${kind === 'grass' ? ' * .15' : ''}${def.circuit && kind === 'track' ? ' * (1. - cut * .8)' : ''};
        float puddle = smoothstep(.56 - wet * .16, .66 - wet * .1, n3.r * .55 + n1.r * .45) * smoothstep(.02, .4, wet);
        ${kind === 'track' ? `// Water gathers in the worn tyre lanes and runs along them in broken trails.
        float lane = smoothstep(.75, .1, abs(abs(abs(lat) - uRoad.x * .46) - .9)), trail = texture2D(tNoise, vec2(lat * .16, along * .011)).r * .6 + n1.r * .4;
        puddle = max(puddle, lane * smoothstep(.56, .7, trail) * .62 * smoothstep(.5, 1., wet));` : ''}
        float damp1 = clamp(wet * .75 + puddle, 0., 1.);
        diffuseColor.rgb *= mix(1., .42, damp1);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (near > .01) {
          vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition), rx = cross(py, normal), ry = cross(normal, px);
          float det = dot(px, rx), rise = .0035 * near * (1. - puddle) * (1. - paint * .6);
          normal = normalize(abs(det) * normal - sign(det) * (dFdx(stone) * rx + dFdy(stone) * ry) * rise);
        }`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = mix(mix(.92, .8, paint), .36, damp1 * .85);
        roughnessFactor = mix(roughnessFactor, .09, puddle);`)
      // The mirror already shows the real street; the baked environment would add false colour on top.
      // The same goes for lamp glints: on a smooth puddle a point light is a white disc.
      .replace('#include <lights_fragment_end>', 'radiance *= uMirrorOn > .5 ? .04 : .6;\n#include <lights_fragment_end>\nreflectedLight.directSpecular = min(reflectedLight.directSpecular * (uMirrorOn > .5 ? .08 : .4), vec3(.25));')
      .replace('#include <opaque_fragment>', `
        ${kind === 'track' ? `
        if (uRoad.z > 0.) {
          // Lamps alternate sides, one every uRoad.z metres.
          float seg = floor(along / uRoad.z); vec3 pool = vec3(0.);
          for (int i = -1; i <= 1; i++) {
            float k = seg + float(i) + .5; float side = mod(floor(k), 2.) < .5 ? -1. : 1.;
            vec2 d = vec2(along - k * uRoad.z, lat - side * (uRoad.x - 1.6));
            pool += uLamp / (1. + dot(d, d) * .035 + pow(dot(d, d) * .009, 2.));
          }
          outgoingLight += diffuseColor.rgb * pool * ${def.id === 'industrial' ? '3.4' : def.circuit ? '3.6' : '2.3'} * (1. - tunnel);
        }
        outgoingLight += diffuseColor.rgb * tunnel * vec3(1.1, .84, .53) * (1.05 + .4 * cos(along * .785));
        ` : 'outgoingLight += diffuseColor.rgb * uLamp * .4;'}
        if (uMirrorOn > .5) {
          float dist = length(vViewPosition), facing = clamp(dot(normalize(vViewPosition), normal), 0., 1.);
          float fres = .035 + .965 * pow(1. - facing, 4.2);
          float k = fres * mix(.16 + .46 * wet, .9, puddle) * (damp1 * .9 + .06) * smoothstep(260., 60., dist);
          // Dry tarmac mirrors next to nothing: leave the samples out where nobody could tell.
          k = clamp((k - .012) * 1.37, 0., .9);
          if (k > 0. && uWet > ${DRY}) {
            vec2 bump = (n2.rg - .5) * mix(.05, .006, puddle);
            if (uWet > .7) bump += (texture2D(tNoise, vW.xz * .9 + uTime * .7).rg + texture2D(tNoise, vW.xz * 1.3 - uTime * .55).rg - 1.) * .02 * uWet * puddle;
            outgoingLight = mix(outgoingLight, sampleMirror(vW, bump, mix(.95, .16, puddle)), k);
          }
        }
        outgoingLight = min(outgoingLight, vec3(1.8));
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => `road-${kind}-${def.id}`;
  return m;
}

/** Tunnel lining: panels with joints, a dark base, a reflective stripe and pools of light under the strips. Reads `road`: metres along, metres up. */
export function tunnelMaterial(color: number, strip: number): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color, roughness: 0.62, side: DoubleSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.tNoise = { value: noiseTexture() };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 road; varying vec2 vRoad;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoad = road;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vRoad; uniform sampler2D tNoise;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float along = vRoad.x, up = vRoad.y, wall = smoothstep(4.3, 4.1, up);
        vec2 px = fwidth(vRoad) + 1e-4;
        // Joints fade out before they get thinner than a pixel.
        float jx = abs(fract(along / 3. + .5) - .5) * 3., jy = abs(fract(up / 1.05 + .5) - .5) * 1.05;
        float joint = max(smoothstep(.03 + px.x, .03, jx) * smoothstep(.5, .08, px.x), smoothstep(.02 + px.y, .02, jy) * smoothstep(.3, .05, px.y) * wall);
        float streak = texture2D(tNoise, vec2(along * .21, up * .012)).r;
        diffuseColor.rgb *= mix(.92, .56 + .55 * streak, wall) * (1. - joint * .55);
        diffuseColor.rgb *= mix(.4, 1., smoothstep(.95, 1.02, up)) * mix(.55, 1., wall);
        float stripe = smoothstep(1.28, 1.3, up) * smoothstep(1.46, 1.44, up);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.75, .3, .04), stripe * .85);`)
      .replace('#include <emissivemap_fragment>', `float pool = .5 + .5 * cos((along / ${strip.toFixed(3)} - .3) * 6.2832);
        totalEmissiveRadiance += diffuseColor.rgb * vec3(1., .74, .42) * (.07 + .34 * pool * pool * smoothstep(-1.5, 5., up)) + vec3(1., .42, .06) * stripe * .1;`)
      // The headlights should show the wall, not bleach it.
      .replace('#include <opaque_fragment>', 'outgoingLight = outgoingLight / (1. + .55 * max(outgoingLight.r, max(outgoingLight.g, outgoingLight.b)));\n#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => `tunnel-${strip.toFixed(3)}`;
  return m;
}

/** Vending machine front: rows of lit cans rather than one white sheet. */
export function vendingMaterial(): MeshBasicMaterial {
  const m = new MeshBasicMaterial({ color: 0xeaf3ff });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vU;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvU = uv;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vU;')
      .replace('#include <color_fragment>', `
        vec2 g = vU * vec2(6., 4.), id = floor(g), c = fract(g);
        float can = smoothstep(.16, .22, c.x) * smoothstep(.84, .78, c.x) * smoothstep(.14, .18, c.y) * smoothstep(.86, .8, c.y);
        vec3 tint = .5 + .5 * cos(6.2832 * (fract(sin(dot(id, vec2(12.99, 78.2))) * 43758.5) + vec3(0., .33, .67)));
        float near = smoothstep(.9, .3, fwidth(g.x));
        diffuseColor.rgb *= mix(vec3(.95), mix(vec3(1.15), tint * .8 + .1, can), near) * (.8 + .35 * c.y);`);
  };
  return m;
}

/** Floodlights over a freight yard light everything from above, most of all near the ground where the lamps point. */
export const YARD_LIGHT = 'vec3(1., .74, .46) * mix(.62, .1, smoothstep(0., 15., HEIGHT))';

/** Tower blocks: one unit box, windows and shopfronts drawn per fragment from the instance's real size. */
export function buildingMaterial(style: 'city' | 'shed'): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, metalness: 0.05 });
  m.onBeforeCompile = (s) => {
    s.uniforms.tNoise = { value: noiseTexture() };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 look; flat varying vec4 vLook; varying vec3 vP; varying vec3 vN2; flat varying vec3 vSize; varying vec3 vLine;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vP = position * vSize + vec3(0., vSize.y * .5, 0.); vN2 = normal; vLook = look;
        // Line of sight in the block's own axes, for looking into its rooms.
        vec3 sight = (instanceMatrix * vec4(position, 1.)).xyz - cameraPosition;
        vLine = vec3(dot(sight, instanceMatrix[0].xyz), dot(sight, instanceMatrix[1].xyz), dot(sight, instanceMatrix[2].xyz)) / vSize;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        flat varying vec4 vLook; varying vec3 vP; varying vec3 vN2; flat varying vec3 vSize; varying vec3 vLine; uniform sampler2D tNoise;
        float h2(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        // Where the line of sight ends in a room of this size behind the glass: no geometry, but it moves like some.
        vec3 inside(vec2 at, vec3 size, vec3 d){
          vec3 away = vec3(d.x > 0. ? size.x : 0., d.y > 0. ? size.y : 0., size.z), t = (away - vec3(at, 0.)) / (abs(d) + 1e-4) * vec3(d.x > 0. ? 1. : -1., d.y > 0. ? 1. : -1., 1.);
          return vec3(at, 0.) + d * min(t.x, min(t.y, t.z));
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float wall = step(abs(vN2.y), .5); vec3 lit = vec3(0.);
        vec2 f = vec2(abs(vN2.x) > .5 ? vP.z + vSize.z * .5 : vP.x + vSize.x * .5, vP.y);
        float widthM = abs(vN2.x) > .5 ? vSize.z : vSize.x;
        float grime = texture2D(tNoise, f * .035 + vLook.xy).r, glass = 0.;
        vec3 line = abs(vN2.x) > .5 ? vec3(vLine.z, vLine.y, -vLine.x * sign(vN2.x)) : vec3(vLine.x, vLine.y, -vLine.z * sign(vN2.z));
        line /= max(line.z, .02 * length(line));
        // Rain streaks below, and the darkness that gathers where a wall meets the ground.
        diffuseColor.rgb *= mix(.6, 1.15, grime) * mix(1., .72 + .5 * texture2D(tNoise, vec2(f.x * .19, f.y * .012)).r, wall) * mix(1., mix(.5, 1., smoothstep(0., 5., f.y)), wall);
        ${style === 'city' ? `
        vec2 pitch = vec2(mix(1.5, 3.4, vLook.x), mix(3., 3.7, vLook.y));
        vec2 id = floor(vec2(f.x, f.y - 4.6) / pitch), c = fract(vec2(f.x, f.y - 4.6) / pitch);
        float aa = fwidth(f.y) / pitch.y;
        float frame = vLook.z > .62 ? 1. : smoothstep(.1, .1 + aa, c.x) * smoothstep(.9, .9 - aa, c.x);
        float win = wall * step(4.6, f.y) * step(f.y, vSize.y - 1.2) * frame * smoothstep(.26, .26 + aa, c.y) * smoothstep(.86, .86 - aa, c.y);
        float seed = h2(id + vLook.zw * 91.), floorOn = h2(vec2(id.y, vLook.w * 37.));
        float on = step(mix(.8, .52, step(.7, floorOn)), seed);
        vec3 tone = mix(vec3(1., .72, .42), vec3(.72, .86, 1.), step(.55, h2(vec2(vLook.w * 7., id.y * .37))));
        float far = smoothstep(.45, 1.4, aa), close = smoothstep(.09, .03, aa);
        // The pane sits a hand's breadth behind the wall, so the opening shows its sides.
        vec2 pane = c + line.xy * .2 / pitch;
        float reveal = vLook.z > .62 ? 0. : 1. - step(.1, pane.x) * step(pane.x, .9);
        reveal = max(reveal, 1. - step(.26, pane.y) * step(pane.y, .86)) * close * win;
        float bar = smoothstep(.035, .02, abs(fract(pane.x * (vLook.z > .62 ? 2. : 1.) + .5) - .5)) * close * win;
        glass = win * (1. - max(reveal, bar)) * (1. - far);
        float ledge = wall * step(4.6, f.y) * smoothstep(.06, .03, abs(c.y - .2)) * (1. - far) * .5;
        diffuseColor.rgb *= 1. + ledge; diffuseColor.rgb *= 1. - .45 * wall * smoothstep(.2, .05, c.y) * step(4.6, f.y) * (1. - far);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.015, .02, .03), glass);
        diffuseColor.rgb *= 1. - .45 * max(reveal, bar);
        float taste = h2(id * 1.7 + 3.), bright = .35 + .9 * taste;
        vec3 flatRoom = tone * bright, deep = flatRoom;
        if (close > 0. && glass * on > 0.) {
          vec3 size = vec3(pitch, 3.4 + 2. * taste), e = inside(clamp(pane, 0., 1.) * pitch, size, line), r = e / size;
          float back = step(.995, r.z), lampAt = length((r.xz - vec2(.5, .45)) * vec2(1.4, 1.));
          float furniture = back * step(r.y, .24 + .42 * h2(vec2(floor(r.x * 4.), seed * 57.)));
          vec3 paintwork = mix(vec3(1.), .55 + .6 * cos(6.28 * (seed * 3. + vec3(0., .2, .45))), .35);
          deep = tone * bright * paintwork * mix(1.15 - .5 * r.z, .8, back) * mix(1., .55, step(r.y, .005)) * (1. - .68 * furniture);
          deep += tone * step(.995, r.y) * smoothstep(.34, .2, lampAt) * 1.4;
          // Some have drawn the blinds.
          deep = mix(deep, tone * bright * .55 * (.75 + .25 * step(.35, fract(pane.y * pitch.y * 9.))), step(.68, h2(id * 3.1 + vLook.x)));
        }
        lit += mix(glass * on * mix(flatRoom, deep, close), tone * .16 * wall * step(4.6, f.y), far);
        // Street level: shutters, or a bright shopfront.
        float bay = 5.2, sid = floor(f.x / bay), sx = fract(f.x / bay), open = step(.42, h2(vec2(sid, vLook.w * 53.)));
        float front = wall * step(f.y, 3.3) * step(.35, f.y) * smoothstep(.04, .06, sx) * smoothstep(.96, .94, sx);
        vec3 shop = mix(vec3(1., .78, .5), mix(vec3(.75, .92, 1.), vec3(1., .5, .55), step(.7, h2(vec2(sid + 9., vLook.z)))), step(.45, h2(vec2(sid, 4. + vLook.x))));
        if (front * open > 0.) {
          vec3 size = vec3(bay, 3.2, 5.), e = inside(vec2(sx * bay, f.y - .2), size, line), r = e / size;
          float fine = smoothstep(.5, .15, fwidth(f.x) * 5.);
          vec2 shelfUv = vec2(r.z > .995 ? e.x : e.z + 7., e.y), goods = floor(shelfUv * vec2(4.5, 2.1));
          vec3 wares = mix(vec3(.72, .66, .58), .5 + .5 * cos(6.28 * (h2(goods + sid) + vec3(0., .33, .67))), .42) * (.3 + .75 * h2(goods * 1.9 + 2.));
          float rack = step(.14, fract(shelfUv.y * 2.1)) * step(.07, fract(shelfUv.x * 4.5)) * step(.3, e.y) * step(e.y, 2.5) * step(r.y, .99) * step(.01, r.y);
          vec3 wallTone = shop * (r.z > .995 ? .75 : .5 + .25 * (1. - r.z));
          vec3 view = mix(wallTone, wares * shop * .85, rack * fine);
          view = mix(view, shop * (.32 + .2 * step(.5, fract(e.x * .9) ) ), step(r.y, .005));
          view += shop * step(.99, r.y) * step(.5, fract(e.z * .7)) * step(abs(fract(r.x * 2.) - .5), .12) * 2.2;
          // A counter across the middle and a door to one side.
          float stile = max(smoothstep(.012, .006, abs(sx - .72)), smoothstep(.012, .006, abs(sx - .97))) + smoothstep(.05, .03, abs(f.y - 2.55));
          lit += front * view * 1.25 * (1. - min(stile, 1.) * .85); glass = max(glass, front * .9);
        }
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.09) * (.6 + .4 * step(.5, fract(f.y * 5.))), front * (1. - open));
        float fascia = wall * step(3.4, f.y) * step(f.y, 4.2) * open * smoothstep(.02, .04, sx) * smoothstep(.98, .96, sx);
        lit += fascia * shop.gbr * (.35 + .75 * step(.45, h2(floor(vec2(sx * 11., 3.)) + sid)) * step(.22, fract(sx * 11.)) * step(3.58, f.y) * step(f.y, 4.02) * step(.16, sx) * step(sx, .84));` : `
        // Corrugated sheds with loading doors and a strip of clerestory glass.
        float rib = .5 + .5 * sin(f.x * 9.);
        diffuseColor.rgb *= mix(1., .72 + .28 * rib, wall * smoothstep(1.2, .2, fwidth(f.x) * 9.));
        float bay = 9., sid = floor(f.x / bay), sx = fract(f.x / bay);
        float door = wall * step(f.y, 4.4) * smoothstep(.2, .21, sx) * smoothstep(.8, .79, sx) * step(.45, h2(vec2(sid, vLook.w * 31.)));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.12, .12, .125) * (.6 + .4 * step(.5, fract(f.y * 3.))), door);
        float strip = wall * step(vSize.y - 2.4, f.y) * step(f.y, vSize.y - 1.2) * step(.08, fract(f.x / 1.6));
        lit += strip * vec3(1., .66, .3) * step(.5, vLook.z) * (.25 + .5 * h2(vec2(floor(f.x / 1.6), vLook.x)));
        lit += wall * vec3(1., .6, .25) * .9 * smoothstep(2.6, 0., length(vec2((sx - .5) * bay, f.y - 5.2))) * step(.45, h2(vec2(sid, vLook.w * 31.))) * .35;
        lit += diffuseColor.rgb * ${YARD_LIGHT.replaceAll('HEIGHT', 'f.y')} * 2.;`}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, .42, glass);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += lit * (vLook.y * .55 + .22);');
  };
  m.customProgramCacheKey = () => `building-${style}`;
  return m;
}

export const SIGNS: [string, string][] = [
  ['ラーメン', '#ff5a3c'], ['カラオケ', '#ff3fa4'], ['酒場', '#ffb03a'], ['HOTEL', '#7ad7ff'], ['薬', '#5dff9b'], ['24時間', '#ffe25a'], ['喫茶', '#ff8a5c'], ['ゲーム', '#8f7bff'],
  ['寿司', '#ff4d4d'], ['BAR', '#ff5fd0'], ['駐車場', '#4fb3ff'], ['質', '#ffd23a'], ['焼肉', '#ff6a2a'], ['本', '#6dffd4'], ['夜勤', '#ff9e3d'], ['TAXI', '#f6f1c8'],
];
/** 4x4 atlas of vertical neon signs. */
export function signAtlas(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 2048;
  const g = c.getContext('2d')!;
  g.fillStyle = '#06070b';
  g.fillRect(0, 0, c.width, c.height);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  SIGNS.forEach(([text, color], i) => {
    const x = (i % 4) * 256, y = Math.floor(i / 4) * 512, solid = i % 3 === 0;
    g.save();
    g.translate(x, y);
    // A lit panel is a large area: dimmer than a thin tube, or the letters drown in it.
    if (solid) {
      const lit = g.createLinearGradient(0, 14, 0, 498);
      for (const [at, a] of [[0, 0.62], [0.5, 0.82], [1, 0.62]] as const) lit.addColorStop(at, color + Math.round(a * 255).toString(16).padStart(2, '0'));
      g.fillStyle = lit; g.fillRect(14, 14, 228, 484);
    }
    else { g.strokeStyle = color; g.lineWidth = 9; g.shadowColor = color; g.shadowBlur = 20; g.strokeRect(20, 20, 216, 472); }
    g.fillStyle = solid ? '#140a0c' : color;
    g.shadowBlur = solid ? 0 : 24;
    const chars = [...text], size = Math.min(170, 430 / chars.length);
    g.font = `900 ${size}px "Yu Gothic", "Hiragino Sans", "Noto Sans JP", "Overpass Variable", sans-serif`;
    chars.forEach((ch, k) => g.fillText(ch, 128, 256 + (k - (chars.length - 1) / 2) * size * 1.02 + size * 0.05));
    g.restore();
  });
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
