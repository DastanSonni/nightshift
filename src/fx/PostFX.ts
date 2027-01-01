import {
  HalfFloatType, LinearFilter, Mesh, NoBlending, OrthographicCamera, PlaneGeometry, RGBFormat, Scene as Stage, ShaderMaterial, AdditiveBlending, UnsignedInt101111Type, Vector2, Vector3, WebGLRenderTarget,
} from 'three';
import type { Camera, IUniform, Scene, Texture, WebGLRenderer } from 'three';
import type { QualityProfile } from '../data/quality';

const FULLSCREEN = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';

/** First step of the glow: keep what is brighter than the picture around it, capped so that lamps do not drown the street. */
const BRIGHT = /* glsl */ `
  uniform sampler2D tDiffuse; uniform vec2 uTexel; varying vec2 vUv;
  vec3 pick(vec2 o){
    vec3 c = max(texture2D(tDiffuse, vUv + o * uTexel).rgb, 0.); c *= min(1., 3. / max(max(c.r, c.g), max(c.b, .001)));
    float l = dot(c, vec3(.2126, .7152, .0722)); return c * smoothstep(.72, 1.3, l) / (1. + l * .25);
  }
  void main(){ gl_FragColor = vec4((pick(vec2(-1., -1.)) + pick(vec2(1., -1.)) + pick(vec2(-1., 1.)) + pick(vec2(1., 1.))) * .25, 1.); }`;
/** Halve the picture, five taps. */
const DOWN = /* glsl */ `
  uniform sampler2D tDiffuse; uniform vec2 uTexel; varying vec2 vUv;
  void main(){
    vec3 c = texture2D(tDiffuse, vUv).rgb * 4.;
    c += texture2D(tDiffuse, vUv + uTexel * vec2(-1., -1.)).rgb + texture2D(tDiffuse, vUv + uTexel * vec2(1., -1.)).rgb + texture2D(tDiffuse, vUv + uTexel * vec2(-1., 1.)).rgb + texture2D(tDiffuse, vUv + uTexel).rgb;
    gl_FragColor = vec4(c / 8., 1.);
  }`;
/** Double it again with a round eight-tap tent, added to the level above. */
const UP = /* glsl */ `
  uniform sampler2D tDiffuse; uniform vec2 uTexel; uniform float uGain; varying vec2 vUv;
  void main(){
    vec2 t = uTexel; vec3 c = vec3(0.);
    c += texture2D(tDiffuse, vUv + vec2(-t.x * 2., 0.)).rgb + texture2D(tDiffuse, vUv + vec2(t.x * 2., 0.)).rgb + texture2D(tDiffuse, vUv + vec2(0., t.y * 2.)).rgb + texture2D(tDiffuse, vUv + vec2(0., -t.y * 2.)).rgb;
    c += (texture2D(tDiffuse, vUv + vec2(-t.x, t.y)).rgb + texture2D(tDiffuse, vUv + t).rgb + texture2D(tDiffuse, vUv + vec2(t.x, -t.y)).rgb + texture2D(tDiffuse, vUv - t).rgb) * 2.;
    gl_FragColor = vec4(c / 12. * uGain, 1.);
  }`;
/** Everything else in one pass: speed blur, lens fringe, glow, grading, vignette, grain, tone mapping. */
const FINISH = /* glsl */ `
  uniform sampler2D tDiffuse, tGlow; uniform float uGlow, uFx, uSpeed, uNitro, uHit, uTime, uMono, uStreak, uSharp; uniform vec2 uTexel; uniform vec3 uTint; varying vec2 vUv;
  float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime) * 43758.5453); }
  float luma(vec3 c){ float l = dot(c, vec3(.299, .587, .114)); return l / (1. + l); }
  vec3 tap(vec2 o){ return min(texture2D(tDiffuse, vUv + o * uTexel).rgb, vec3(8.)); }
  void main(){
    vec2 c = vUv - vec2(.5, .47); float r = length(c * vec2(1.25, 1.));
    vec3 col = texture2D(tDiffuse, vUv).rgb;
    bool edge = false;
    #ifdef SMOOTH
      {
        // Blend along an edge, found from the brightness of the four corners (after T. Lottes, FXAA).
        vec3 nw = tap(vec2(-.5, .5)), ne = tap(vec2(.5, .5)), sw = tap(vec2(-.5, -.5)), se = tap(vec2(.5, -.5));
        float a = luma(nw), b = luma(ne), d = luma(sw), e = luma(se), m = luma(col), lo = min(m, min(min(a, b), min(d, e))), hi = max(m, max(max(a, b), max(d, e)));
        if (hi - lo > max(.035, hi * .125)) {
          vec2 dir = vec2(d + e - a - b, a + d - b - e);
          dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + max((a + b + d + e) * .03, .008)), -6., 6.);
          vec3 near = .5 * (tap(dir * (1. / 3. - .5)) + tap(dir * (2. / 3. - .5))), wide = near * .5 + .25 * (tap(dir * -.5) + tap(dir * .5));
          float w = luma(wide);
          col = w < lo || w > hi ? near : wide; edge = true;
        }
      }
    #endif
    #ifdef SCREEN_FX
      // Driving keeps the road and everything worth looking at sharp: only the rim of the picture streaks, and only when really fast.
      float fast = mix(smoothstep(.55, 1., uSpeed) * .022, uSpeed * .045, uStreak);
      float blur = (fast + uNitro * .03) * smoothstep(mix(.58, .22, uStreak), mix(1.05, .85, uStreak), r) * uFx;
      if (blur > .0008) {
        float j = hash(gl_FragCoord.xy) * .16;
        for (int i = 1; i < 6; i++) col += texture2D(tDiffuse, vUv - c * blur * (float(i) / 6. + j)).rgb;
        col /= 6.;
      }
      // A colour fringe is what a blow does to the picture, not what a street looks like.
      float ca = (uHit * .012 + uNitro * .0012) * uFx * r;
      if (blur + ca > .0002) {
      col.r = mix(col.r, texture2D(tDiffuse, vUv - c * (blur * .5 + ca * 2.)).r, .65);
      col.b = mix(col.b, texture2D(tDiffuse, vUv - c * (blur * .5 - ca * 2.)).b, .65);
      }
    #endif
    if (uSharp > 0. && !edge) {
      // Drawn below the screen's own resolution: give the edges back what the enlargement takes, within what the neighbours allow.
      vec3 n = texture2D(tDiffuse, vUv + vec2(0., uTexel.y)).rgb, s = texture2D(tDiffuse, vUv - vec2(0., uTexel.y)).rgb, e = texture2D(tDiffuse, vUv + vec2(uTexel.x, 0.)).rgb, w = texture2D(tDiffuse, vUv - vec2(uTexel.x, 0.)).rgb;
      col = clamp(col + (col - (n + s + e + w) * .25) * uSharp, min(col, min(min(n, s), min(e, w))), max(col, max(max(n, s), max(e, w))));
    }
    #ifdef GLOW
      col += texture2D(tGlow, vUv).rgb * uGlow;
    #endif
    col = mix(col, vec3(dot(col, vec3(.2126, .7152, .0722))), uMono) * uTint;
    #ifdef SCREEN_FX
      col *= 1. - smoothstep(.42, 1.05, r) * (.5 + uSpeed * .18 * uFx);
    #endif
    gl_FragColor = vec4(max(col, 0.), 1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    // Grain goes on last, where it also hides banding in the night sky.
    gl_FragColor.rgb += (hash(gl_FragCoord.xy + 7.) - .5) * .014;
  }`;

/** Whether the scene goes through a buffer of its own; without one it is drawn straight to the screen, and its shaders differ. */
export const needsBuffer = (q: QualityProfile): boolean => q.bloom || q.screenFx || q.msaa > 0;

/** The glow starts at a quarter of the picture's size: it is a blur, nobody sees its pixels. */
const BLOOM = 0.28, LEVELS = 4;

/**
 * The scene is drawn once into a multisampled buffer; the glow is built from small copies of it, and one last pass
 * puts everything on the screen. No full-size intermediate buffers, which is what integrated graphics choke on.
 */
export class PostFX {
  readonly level = { speed: 0, nitro: 0, hit: 0 };
  /** Photo mode's own settings; the defaults leave the picture alone. */
  readonly grade = { glow: 1, mono: 0, tint: new Vector3(1, 1, 1), streak: 0 };
  /** 0 leaves out blur and shake of the picture itself, for players who dislike them. */
  motion = 1;
  /** Strength of the sharpening that makes up for a picture drawn small. */
  sharpen = 0;
  private time = 0;
  private key = '';
  private target: WebGLRenderTarget | null = null;
  private readonly glow: WebGLRenderTarget[] = [];
  private readonly quad = new Mesh(new PlaneGeometry(2, 2));
  private readonly stage = new Stage();
  private readonly eye = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly bright = this.pass(BRIGHT);
  private readonly down = this.pass(DOWN);
  private readonly up = this.pass(UP, { uGain: { value: 1 } });
  private finish: ShaderMaterial | null = null;

  constructor(private readonly renderer: WebGLRenderer) {
    this.up.blending = AdditiveBlending;
    this.up.transparent = true;
    this.quad.frustumCulled = false;
    this.stage.add(this.quad);
    this.stage.matrixWorldAutoUpdate = false;
  }

  private pass(fragmentShader: string, extra: Record<string, IUniform> = {}): ShaderMaterial {
    return new ShaderMaterial({ uniforms: { tDiffuse: { value: null }, uTexel: { value: new Vector2() }, ...extra }, vertexShader: FULLSCREEN, fragmentShader, depthTest: false, depthWrite: false, blending: NoBlending, toneMapped: false });
  }

  configure(q: QualityProfile, width: number, height: number): void {
    const pr = this.renderer.getPixelRatio(), w = Math.max(1, Math.floor(width * pr)), h = Math.max(1, Math.floor(height * pr));
    const key = `${q.bloom}:${q.screenFx}:${q.msaa}`, on = needsBuffer(q);
    if (key !== this.key) {
      this.key = key;
      this.free();
      if (!on) return;
      // Half the memory traffic of a 16-bit float buffer, and still brighter than white.
      const packed = this.renderer.extensions.has('EXT_color_buffer_float');
      this.target = new WebGLRenderTarget(w, h, { type: packed ? UnsignedInt101111Type : HalfFloatType, ...(packed ? { format: RGBFormat } : {}), samples: q.msaa });
      if (q.bloom) for (let i = 0; i < LEVELS; i++) this.glow.push(new WebGLRenderTarget(1, 1, { type: packed ? UnsignedInt101111Type : HalfFloatType, ...(packed ? { format: RGBFormat } : {}), depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter }));
      this.finish = new ShaderMaterial({
        uniforms: { tDiffuse: { value: this.target.texture }, tGlow: { value: this.glow[0]?.texture ?? null }, uGlow: { value: 0 }, uFx: { value: 1 }, uSpeed: { value: 0 }, uNitro: { value: 0 }, uHit: { value: 0 }, uTime: { value: 0 }, uTint: { value: new Vector3(1, 1, 1) }, uMono: { value: 0 }, uStreak: { value: 0 }, uSharp: { value: 0 }, uTexel: { value: new Vector2() } },
        defines: { ...(q.screenFx ? { SCREEN_FX: '' } : {}), ...(q.msaa ? {} : { SMOOTH: '' }), ...(q.bloom ? { GLOW: '' } : {}) },
        vertexShader: FULLSCREEN, fragmentShader: FINISH, depthTest: false, depthWrite: false, blending: NoBlending,
      });
    }
    this.target?.setSize(w, h);
    this.glow.forEach((t, i) => t.setSize(Math.max(1, w >> (i + 2)), Math.max(1, h >> (i + 2))));
  }

  private free(): void {
    this.target?.dispose();
    this.finish?.dispose();
    this.glow.forEach((t) => t.dispose());
    this.glow.length = 0;
    this.target = this.finish = null;
  }

  private draw(m: ShaderMaterial, from: Texture | null, to: WebGLRenderTarget | null, size?: { width: number; height: number }): void {
    if (from) m.uniforms.tDiffuse.value = from;
    if (size) (m.uniforms.uTexel.value as Vector2).set(1 / size.width, 1 / size.height);
    this.quad.material = m;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.stage, this.eye);
  }

  render(dt: number, scene: Scene, camera: Camera): void {
    const { renderer, target, finish, glow } = this;
    this.time = (this.time + dt) % 100;
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    if (!target || !finish) return;

    const clear = renderer.autoClear, shadows = renderer.shadowMap.autoUpdate;
    renderer.autoClear = false;
    renderer.shadowMap.autoUpdate = false;
    if (glow.length) {
      this.draw(this.bright, target.texture, glow[0], target);
      for (let i = 1; i < glow.length; i++) this.draw(this.down, glow[i - 1].texture, glow[i], glow[i - 1]);
      for (let i = glow.length - 1; i > 0; i--) this.draw(this.up, glow[i].texture, glow[i - 1], glow[i]);
    }
    const u = finish.uniforms;
    u.uGlow.value = BLOOM * this.grade.glow;
    u.uFx.value = this.motion;
    u.uSpeed.value = this.level.speed; u.uNitro.value = this.level.nitro; u.uHit.value = this.level.hit; u.uTime.value = this.time;
    u.uStreak.value = this.grade.streak; u.uSharp.value = this.sharpen; (u.uTexel.value as Vector2).set(1 / target.width, 1 / target.height);
    u.uMono.value = this.grade.mono; u.uTint.value.copy(this.grade.tint);
    this.draw(finish, null, null);
    renderer.autoClear = clear;
    renderer.shadowMap.autoUpdate = shadows;
  }
}
