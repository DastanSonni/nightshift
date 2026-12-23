import { BackSide, Color, ShaderMaterial, UniformsLib, UniformsUtils } from 'three';
import { noiseTexture } from '../track/materials';

/**
 * The look of the game's cars: a designer's marker rendering that happens to be solid.
 * Three ingredients, all in object space so nothing swims when the car moves:
 * a crisp horizon line reflected in the panels, light that falls in soft steps, and pencil strokes in the shade.
 */
export const SKETCH_GLSL = /* glsl */ `
  uniform sampler2D tNoise;
  /** Pencil strokes over a plane: rows of slightly wandering, broken lines. Fades out before the rows get thinner than a pixel. */
  float strokes(vec2 p, float rows){
    p = mat2(.86, -.51, .51, .86) * p;
    vec4 n = texture2D(tNoise, p * vec2(.3, .55));
    float v = p.y * rows + (n.r - .5) * 5., w = fwidth(v), id = floor(v);
    // Every stroke has its own weight, starts and stops where the hand lifted.
    float seed = fract(sin(id * 12.989) * 43758.545), press = texture2D(tNoise, vec2(p.x * .55 + seed * 7., seed)).r;
    float line = smoothstep(.34, .06, abs(fract(v) - .5 + (seed - .5) * .3)) * smoothstep(.36, .62, press + seed * .14);
    return line * mix(.65, 1., texture2D(tNoise, p * 6.).g) * smoothstep(.6, .2, w);
  }
  float hatch(vec3 p, vec3 n, float rows){
    vec3 a = pow(abs(n), vec3(5.)); a /= a.x + a.y + a.z;
    return a.x * strokes(p.zy, rows) + a.y * strokes(p.xz, rows) + a.z * strokes(p.xy, rows);
  }
  /** Light in soft steps, without touching the hue. */
  vec3 steps(vec3 c, float n, float amount){
    float l = max(dot(c, vec3(.3, .59, .11)), 1e-4), g = pow(l, .45) * n, s = floor(g) + smoothstep(.28, .72, fract(g));
    return c * mix(1., pow(s / n, 2.222) / l, amount);
  }`;

/** Ink round the silhouette: the body's own back faces, pushed out a little further where a hand would press harder. */
export function inkMaterial(body: string, weight = 1): ShaderMaterial {
  const m = new ShaderMaterial({
    side: BackSide, fog: true,
    uniforms: UniformsUtils.merge([UniformsLib.fog, { uInk: { value: inkOf(body) }, uWeight: { value: weight } }]),
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      uniform float uWeight;
      void main(){
        vec4 at = modelViewMatrix * vec4(position, 1.);
        float hand = .75 + .3 * sin(position.z * 5.1 + position.y * 3.) + .22 * sin(position.z * 13.7 + position.x * 9.);
        // About two pixels wide up close, never thicker than a pencil line would be from far away.
        float w = clamp(-at.z * .0021, .003, .02) * hand * uWeight;
        vec4 mvPosition = modelViewMatrix * vec4(position + normal * w, 1.);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      uniform vec3 uInk;
      void main(){ gl_FragColor = vec4(uInk, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  return m;
}

/** A dark relative of the paint: softer on the eye than black. */
export function inkOf(body: string): Color {
  const c = new Color(body), hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  return c.setHSL(hsl.h, Math.min(0.5, hsl.s * 0.8 + 0.08), 0.045 + hsl.l * 0.05);
}

export const sketchUniforms = () => ({ tNoise: { value: noiseTexture() } });
