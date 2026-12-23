import {
  AmbientLight, BackSide, Color, DoubleSide, DirectionalLight, FogExp2, Group, HemisphereLight, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, NormalBlending,
  PlaneGeometry, ShaderMaterial, SphereGeometry, Vector3,
} from 'three';
import type { Scene } from 'three';
import { rng } from '../core/math';
import type { TrackId, WeatherId } from '../core/types';
import type { QualityProfile } from '../data/quality';
import type { SurfaceUniforms } from '../track/materials';

interface Mood { zenith: string; horizon: string; fog: string; density: number; moon: string; moonPower: number; hemi: [string, string, number]; env: number; damp: number }
const MOODS: Record<TrackId, Mood> = {
  tokyo: { zenith: '#050a1f', horizon: '#3a2347', fog: '#1a1530', density: 0.0021, moon: '#8fa6e0', moonPower: 0.35, hemi: ['#5a659a', '#2b2030', 0.75], env: 0.55, damp: 0.42 },
  touge: { zenith: '#040a1c', horizon: '#1d3158', fog: '#121d36', density: 0.0024, moon: '#a9c1ff', moonPower: 1.15, hemi: ['#4b64a6', '#101418', 0.7], env: 0.6, damp: 0.1 },
  industrial: { zenith: '#080a14', horizon: '#54341a', fog: '#2a1d15', density: 0.0027, moon: '#9aa8cc', moonPower: 0.3, hemi: ['#8a7868', '#3a2a1c', 1.15], env: 0.6, damp: 0.22 },
};

/** Sky, fog, moonlight and rain. Grip is handled by the simulation; this makes it visible. */
export class WeatherSystem {
  readonly group = new Group();
  readonly live: SurfaceUniforms = { uWet: { value: 0 }, uTime: { value: 0 } };
  private readonly sky: Mesh;
  private readonly sun: DirectionalLight;
  private rain: Mesh | null = null;
  private readonly rainUniforms = { uTime: { value: 0 }, uCam: { value: new Vector3() }, uVel: { value: new Vector3() }, uShelter: { value: 0 } };

  constructor(private readonly scene: Scene, track: TrackId, readonly weather: WeatherId, q: QualityProfile) {
    const m = MOODS[track], fogScale = weather === 'fog' ? 6.5 : weather === 'rain' ? 1.9 : 1;
    const fog = new Color(m.fog);
    if (weather === 'fog') fog.lerp(new Color('#4a5574'), 0.5);
    scene.fog = new FogExp2(fog, m.density * fogScale);
    scene.background = fog;
    scene.environmentIntensity = m.env;
    this.live.uWet.value = weather === 'rain' ? 1 : weather === 'fog' ? Math.max(m.damp, 0.3) : m.damp;

    const cover = weather === 'clear' ? 0 : weather === 'rain' ? 0.85 : 0.95;
    this.sky = new Mesh(new SphereGeometry(1, 40, 20), new ShaderMaterial({
      side: BackSide, depthWrite: false, depthTest: false, fog: false,
      uniforms: { a: { value: new Color(m.zenith) }, b: { value: new Color(m.horizon).lerp(fog, cover * 0.7) }, uCover: { value: cover }, uMoon: { value: new Vector3(-0.5, 0.42, -0.76).normalize() } },
      vertexShader: 'varying vec3 d; void main(){ d = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.); gl_Position = p.xyww; }',
      fragmentShader: /* glsl */ `
        uniform vec3 a, b, uMoon; uniform float uCover; varying vec3 d;
        float h(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        void main(){
          vec3 n = normalize(d); float y = max(n.y, 0.);
          vec3 c = mix(b, a, pow(y, .42));
          vec3 g = n * 210.; vec3 id = floor(g); float s = h(id);
          float star = step(.9965, s) * smoothstep(.55, .1, length(fract(g) - .5)) * smoothstep(.03, .25, y);
          c += star * (.4 + 1.6 * h(id + 3.)) * (1. - uCover);
          float m = dot(n, uMoon);
          c += vec3(.9, .94, 1.) * (smoothstep(.99955, .9997, m) * 2.4 + pow(max(m, 0.), 220.) * .22 + pow(max(m, 0.), 14.) * .05) * (1. - uCover * .93);
          gl_FragColor = vec4(c, 1.);
        }`,
    }));
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    this.group.add(this.sky);

    this.group.add(new HemisphereLight(m.hemi[0], m.hemi[1], m.hemi[2] * (weather === 'fog' ? 1.3 : 1)), new AmbientLight(0x3a4260, 0.25));
    this.sun = new DirectionalLight(m.moon, m.moonPower * (weather === 'clear' ? 1 : 0.55));
    if (q.shadowSize) {
      this.sun.castShadow = true;
      this.sun.shadow.mapSize.set(q.shadowSize, q.shadowSize);
      const c = this.sun.shadow.camera;
      c.left = c.bottom = -26; c.right = c.top = 26; c.near = 1; c.far = 120;
      this.sun.shadow.bias = -0.0006;
      this.sun.shadow.normalBias = 0.03;
    }
    this.group.add(this.sun, this.sun.target);
    if (weather === 'rain') this.buildRain(q.rain);
    scene.add(this.group);
  }

  private buildRain(count: number): void {
    const g = new InstancedBufferGeometry(), quad = new PlaneGeometry(1, 1), random = rng(3);
    g.index = quad.index;
    g.setAttribute('position', quad.getAttribute('position'));
    const seeds = new Float32Array(count * 4);
    for (let i = 0; i < seeds.length; i++) seeds[i] = random();
    g.setAttribute('seed', new InstancedBufferAttribute(seeds, 4));
    g.instanceCount = count;
    this.rain = new Mesh(g, new ShaderMaterial({
      transparent: true, depthWrite: false, blending: NormalBlending, side: DoubleSide, uniforms: this.rainUniforms,
      vertexShader: /* glsl */ `
        attribute vec4 seed; uniform float uTime; uniform vec3 uCam, uVel; varying float vA;
        void main(){
          vec3 box = vec3(34., 18., 34.), fall = vec3(1.4, -19. - seed.w * 6., .6);
          vec3 p = mod(seed.xyz * box + fall * uTime - uCam, box) - box * .5 + uCam;
          // Streak along the drop's motion as seen from the moving camera.
          vec3 rel = fall - uVel; vec3 dir = normalize(rel); vec3 view = normalize(p - uCam);
          vec3 side = normalize(cross(dir, view));
          float len = clamp(length(rel) * .017, .3, 1.25);
          vec3 w = p + side * position.x * .014 + dir * position.y * len;
          float d = length(p - uCam);
          vA = smoothstep(1., 3., d) * smoothstep(17., 9., d);
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
        }`,
      fragmentShader: 'varying float vA; uniform float uShelter; void main(){ gl_FragColor = vec4(.62, .7, .86, .42 * vA * (1. - uShelter)); }',
    }));
    this.rain.frustumCulled = false;
    this.rain.layers.set(1);
    this.group.add(this.rain);
  }

  update(dt: number, focus: Vector3, camera: Vector3, velocity: Vector3, sheltered: boolean): void {
    this.live.uTime.value += dt;
    this.sun.position.copy(focus).add(new Vector3(-24, 40, -28));
    this.sun.target.position.copy(focus);
    const u = this.rainUniforms;
    u.uTime.value += dt;
    u.uCam.value.copy(camera);
    u.uVel.value.lerp(velocity, Math.min(1, dt * 8));
    u.uShelter.value += ((sheltered ? 1 : 0) - u.uShelter.value) * Math.min(1, dt * 9);
  }

  dispose(): void { this.group.removeFromParent(); this.scene.fog = null; }
}
