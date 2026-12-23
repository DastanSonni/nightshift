import { HalfFloatType, Vector2, Vector3, WebGLRenderTarget } from 'three';
import type { Camera, Scene, WebGLRenderer } from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { QualityProfile } from '../data/quality';

const ScreenShader = {
  uniforms: { tDiffuse: { value: null }, uSpeed: { value: 0 }, uNitro: { value: 0 }, uHit: { value: 0 }, uTime: { value: 0 }, uTint: { value: new Vector3(1, 1, 1) }, uMono: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uSpeed, uNitro, uHit, uTime, uMono; uniform vec3 uTint; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime) * 43758.5453); }
    void main(){
      vec2 c = vUv - vec2(.5, .47); float r = length(c * vec2(1.25, 1.));
      float blur = (uSpeed * .045 + uNitro * .05) * smoothstep(.22, .85, r);
      vec3 col = vec3(0.); float j = hash(gl_FragCoord.xy) * .16;
      if (blur > .0008) {
        for (int i = 0; i < 7; i++) col += texture2D(tDiffuse, vUv - c * blur * (float(i) / 7. + j)).rgb;
        col /= 7.;
      } else col = texture2D(tDiffuse, vUv).rgb;
      float ca = (.0012 + uHit * .012 + uNitro * .0016) * r;
      col.r = mix(col.r, texture2D(tDiffuse, vUv - c * (blur * .5 + ca * 2.)).r, .65);
      col.b = mix(col.b, texture2D(tDiffuse, vUv - c * (blur * .5) + c * ca * 2.).b, .65);
      col = mix(col, vec3(dot(col, vec3(.2126, .7152, .0722))), uMono) * uTint;
      col *= 1. - smoothstep(.42, 1.05, r) * (.5 + uSpeed * .18);
      col += (hash(gl_FragCoord.xy + 7.) - .5) * .012;
      gl_FragColor = vec4(max(col, 0.), 1.);
    }`,
};

const BLOOM = 0.42;
/** Brightest light the glow is built from. Lamps and headlights are far above it, and would drown everything near them. */
const BLOOM_CEILING = 3;
/** The glow is blurred anyway, so it is built from a smaller picture. */
const BLOOM_SCALE = 0.8;

/** Bloom, speed blur, vignette and tone mapping. */
export class PostFX {
  private composer: EffectComposer | null = null;
  private screen: ShaderPass | null = null;
  private bloom: UnrealBloomPass | null = null;
  readonly level = { speed: 0, nitro: 0, hit: 0 };
  /** Photo mode's own settings; the defaults leave the picture alone. */
  readonly grade = { glow: 1, mono: 0, tint: new Vector3(1, 1, 1) };
  private time = 0;
  private built: { scene: Scene; camera: Camera; key: string } | null = null;

  constructor(private readonly renderer: WebGLRenderer) {}

  configure(scene: Scene, camera: Camera, q: QualityProfile, width: number, height: number): void {
    const key = `${q.bloom}:${q.screenFx}:${q.msaa}`, { built, composer: old } = this;
    if (old && built?.scene === scene && built.camera === camera && built.key === key) {
      // Only the window changed: resize the buffers instead of building every pass again.
      old.setPixelRatio(this.renderer.getPixelRatio());
      old.setSize(width, height);
      return;
    }
    this.built = { scene, camera, key };
    // The composer frees only its own buffers; each pass has to be freed separately.
    this.composer?.passes.forEach((p) => p.dispose());
    this.composer?.dispose();
    this.composer = null;
    this.screen = null;
    this.bloom = null;
    if (!q.bloom && !q.screenFx) return;
    const pr = this.renderer.getPixelRatio();
    const target = new WebGLRenderTarget(width * pr, height * pr, { type: HalfFloatType, samples: q.msaa });
    const composer = new EffectComposer(this.renderer, target);
    composer.addPass(new RenderPass(scene, camera));
    if (q.bloom) composer.addPass((this.bloom = new UnrealBloomPass(new Vector2(width, height), BLOOM, 0.62, 0.92)));
    if (this.bloom) {
      const { bloom } = this, m = bloom.materialHighPassFilter, resize = bloom.setSize.bind(bloom);
      bloom.setSize = (w, h) => resize(w * BLOOM_SCALE, h * BLOOM_SCALE);
      bloom.setSize(width * pr, height * pr);
      m.fragmentShader = m.fragmentShader.replace('float v = luminance( texel.xyz );', `float v = luminance( texel.xyz );\n texel.rgb *= min( 1.0, ${BLOOM_CEILING.toFixed(1)} / max( max( texel.r, texel.g ), max( texel.b, 0.001 ) ) );`);
    }
    if (q.screenFx) composer.addPass((this.screen = new ShaderPass(ScreenShader)));
    composer.addPass(new OutputPass());
    this.composer = composer;
  }

  render(dt: number, scene: Scene, camera: Camera): void {
    this.time = (this.time + dt) % 100;
    if (this.screen) {
      const u = this.screen.uniforms;
      u.uSpeed.value = this.level.speed; u.uNitro.value = this.level.nitro; u.uHit.value = this.level.hit; u.uTime.value = this.time;
      u.uMono.value = this.grade.mono; u.uTint.value.copy(this.grade.tint);
    }
    if (this.bloom) this.bloom.strength = BLOOM * this.grade.glow;
    if (this.composer) this.composer.render(dt);
    else this.renderer.render(scene, camera);
  }
}
