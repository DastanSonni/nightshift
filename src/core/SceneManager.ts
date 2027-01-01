import {
  ACESFilmicToneMapping, BackSide, BoxGeometry, Color, Mesh, MeshBasicMaterial, PCFShadowMap, PerspectiveCamera, PMREMGenerator, Scene,
  ShaderMaterial, SphereGeometry, Vector3, WebGLRenderer, WebGLRenderTarget,
} from 'three';
import type { Texture } from 'three';
import { AUTO_GRAPHICS, profileFor, type QualityProfile } from '../data/quality';
import { needsBuffer, PostFX } from '../fx/PostFX';
import { DRY, WetReflection } from '../fx/WetReflection';
import { renderScale } from './renderScale';
import type { GraphicsSettings, Quality } from './types';

const EXPOSURE = 1.12;
/** Longest wait for shaders to compile in the background, ms. After that the next frame compiles the rest. */
const COMPILE_LIMIT = 8000;
/** Stands in for the real buffer while compiling: a shader only cares whether there is one. */
const SOME_BUFFER = new WebGLRenderTarget(1, 1);

export type EnvironmentId = 'city' | 'mountain' | 'industrial' | 'dusk' | 'garage';

/** Owns the renderer, the camera, quality settings and the baked reflection environments. */
export class SceneManager {
  readonly renderer: WebGLRenderer;
  readonly camera = new PerspectiveCamera(62, 1, 0.08, 1500);
  readonly mirror = new WetReflection();
  readonly post: PostFX;
  scene = new Scene();
  quality: Quality = 'high';
  private current = profileFor('high', AUTO_GRAPHICS);
  private graphics = AUTO_GRAPHICS;
  /** 0.5..1, lowered while the frame rate is short; see ResolutionGovernor. */
  private squeeze = 1;
  private readonly envs = new Map<EnvironmentId, Texture>();
  private readonly mirrorPoint = new Vector3();
  private readonly mirrorNormal = new Vector3(0, 1, 0);
  useMirror = false;
  /** How wet the ground is, 0..1. */
  wet = 1;
  /** Photo mode: a still picture can afford every effect, whatever the quality level. */
  private studio = false;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = EXPOSURE;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.info.autoReset = false;
    this.camera.layers.enable(1);
    this.post = new PostFX(this.renderer);
    addEventListener('resize', () => this.applyQuality(this.quality));
  }

  get profile(): QualityProfile { return this.current; }
  get resolution(): number { return this.squeeze; }

  /** Take over the player's own graphics choices. Things built with a track, such as scenery, follow with the next race. */
  setGraphics(g: GraphicsSettings): void {
    this.graphics = { ...g };
    this.applyQuality(this.quality);
  }
  setResolution(scale: number): void {
    if (scale === this.squeeze) return;
    this.squeeze = scale;
    this.applyQuality(this.quality);
  }
  /** Name of the graphics chip, as far as the browser tells. */
  get gpu(): string {
    const gl = this.renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info'), name = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    return (/ANGLE \([^,]+, ([^,(]+(?:\([^)]*\)[^,(]*)?)/.exec(name)?.[1] ?? name).replace(/ Direct3D.*$/, '').trim();
  }

  setScene(scene: Scene): void {
    this.scene = scene;
    this.applyQuality(this.quality);
  }

  applyQuality(q: Quality): void {
    this.quality = q;
    const p = (this.current = profileFor(q, this.graphics)), w = Math.max(1, innerWidth), h = Math.max(1, innerHeight);
    this.renderer.setPixelRatio(renderScale(p.pixelRatio, w, h, devicePixelRatio) * this.squeeze);
    this.renderer.setSize(w, h, false);
    this.renderer.shadowMap.enabled = p.shadowSize > 0;
    this.camera.aspect = w / h;
    this.camera.far = p.viewDistance + 700;
    this.camera.updateProjectionMatrix();
    const pr = this.renderer.getPixelRatio(), short = 1 - pr / Math.max(1, devicePixelRatio);
    this.post.sharpen = Math.min(0.6, Math.max(0, short) * 2);
    this.mirror.configure(p.reflection, w * pr, h * pr);
    this.post.configure(this.studio && this.canGrade ? { ...p, bloom: true, screenFx: true, msaa: Math.max(p.msaa, 2) } : p, w, h);
  }

  /** Get the scene's shaders ready for a quality level, in the background. The picture goes on meanwhile. */
  async compile(q = this.quality): Promise<void> {
    const { renderer } = this, p = profileFor(q, this.graphics), target = renderer.getRenderTarget(), shadows = renderer.shadowMap.enabled;
    renderer.shadowMap.enabled = p.shadowSize > 0;
    renderer.setRenderTarget(needsBuffer(p) ? SOME_BUFFER : null);
    renderer.compile(this.scene, this.camera);
    renderer.setRenderTarget(target);
    renderer.shadowMap.enabled = shadows;
    const end = performance.now() + COMPILE_LIMIT;
    while (performance.now() < end && !renderer.info.programs!.every((x) => (x as unknown as { isReady(): boolean }).isReady())) await new Promise((r) => setTimeout(r, 20));
  }

  /** Whether the effects have the buffers they draw into. */
  get canGrade(): boolean { return this.renderer.extensions.has('EXT_color_buffer_float') || this.renderer.extensions.has('EXT_color_buffer_half_float'); }

  setStudio(on: boolean): void {
    if (this.studio === on) return;
    this.studio = on;
    const { bloom, screenFx } = this.profile;
    if (!bloom || !screenFx) this.applyQuality(this.quality);
  }

  set brightness(v: number) { this.renderer.toneMappingExposure = EXPOSURE * v; }

  /** The picture alone, without any interface over it. */
  capture(): Promise<Blob | null> {
    this.render(0);
    // Read in the same task: the browser clears the canvas once the frame is shown.
    return new Promise((done) => this.renderer.domElement.toBlob(done, 'image/png'));
  }

  setMirrorPlane(point: Vector3, normal: Vector3): void {
    this.mirrorPoint.copy(point);
    this.mirrorNormal.copy(normal);
  }

  render(dt: number): void {
    this.renderer.info.reset();
    if (this.useMirror && this.mirror.enabled && this.wet > DRY) this.mirror.render(this.renderer, this.scene, this.camera, this.mirrorPoint, this.mirrorNormal);
    this.post.render(dt, this.scene, this.camera);
  }

  /** Small light rigs baked to cube maps; this is what the paintwork reflects. */
  environment(id: EnvironmentId): Texture {
    const cached = this.envs.get(id);
    if (cached) return cached;
    const s = new Scene();
    const sky = { city: ['#0c1330', '#3a2550', '#07080e'], mountain: ['#0a1530', '#25365c', '#04060a'], industrial: ['#10131f', '#5c3a1c', '#08070a'], dusk: ['#1c2850', '#8a4c46', '#0a0c0a'], garage: ['#0b0d12', '#14181f', '#050608'] }[id];
    s.add(new Mesh(new SphereGeometry(50, 32, 16), new ShaderMaterial({
      side: BackSide, uniforms: { a: { value: new Color(sky[0]) }, b: { value: new Color(sky[1]) }, c: { value: new Color(sky[2]) } },
      vertexShader: 'varying vec3 p; void main(){ p = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
      fragmentShader: 'uniform vec3 a,b,c; varying vec3 p; void main(){ vec3 k = p.y > 0. ? mix(b, a, pow(p.y, .45)) : mix(b * .5, c, pow(-p.y, .3)); gl_FragColor = vec4(k, 1.); }',
    })));
    const panel = (color: string, power: number, x: number, y: number, z: number, sx: number, sy: number, sz: number) => {
      const m = new Mesh(new BoxGeometry(sx, sy, sz), new MeshBasicMaterial({ color: new Color(color).multiplyScalar(power) }));
      m.position.set(x, y, z);
      s.add(m);
    };
    if (id === 'garage') {
      for (const z of [-7, 0, 7]) panel('#f4f7ff', 9, 0, 9, z, 14, 0.2, 1.1);
      panel('#ffb066', 5, -15, 4, 0, 0.2, 2.4, 22);
      panel('#7fa4ff', 5, 15, 4, 0, 0.2, 2.4, 22);
      panel('#dfe8ff', 3, 0, 5, 18, 16, 1, 0.2);
    } else if (id === 'city') {
      for (const z of [-24, -8, 8, 24]) { panel('#dfe9ff', 16, -9, 11, z, 1.6, 0.3, 2.4); panel('#dfe9ff', 16, 9, 11, z, 1.6, 0.3, 2.4); }
      panel('#ff3f9c', 4, -20, 6, -10, 0.3, 6, 5); panel('#33d0ff', 4, 20, 7, 6, 0.3, 8, 4); panel('#ffc27a', 3, -20, 2, 12, 0.3, 2.4, 14); panel('#ffc27a', 3, 20, 2, -14, 0.3, 2.4, 12);
      panel('#ff5a3c', 4, 6, 8, 30, 5, 3, 0.3);
    } else if (id === 'dusk') {
      for (const z of [-22, 0, 22]) { panel('#eef3ff', 15, -13, 14, z, 2.2, 0.3, 2.4); panel('#eef3ff', 11, 13, 14, z, 2.2, 0.3, 2.4); }
      panel('#ff8a50', 3.2, -26, 3, -26, 22, 2.6, 0.3);
    } else if (id === 'industrial') {
      for (const z of [-26, 0, 26]) { panel('#ffab52', 18, -11, 12, z, 2, 0.3, 2.4); panel('#ffab52', 14, 11, 12, z, 2, 0.3, 2.4); }
      panel('#cfe4ff', 3, 24, 5, 0, 0.3, 1, 26);
    } else {
      panel('#cddcff', 26, 14, 24, -18, 4, 4, 0.4);
      panel('#ffb66a', 5, -12, 9, 14, 1.4, 0.3, 1.4);
      panel('#5b7cc0', 1.1, 0, 14, 0, 30, 0.2, 30);
    }
    const gen = new PMREMGenerator(this.renderer), tex = gen.fromScene(s, 0.02).texture;
    gen.dispose();
    this.envs.set(id, tex);
    return tex;
  }
}
