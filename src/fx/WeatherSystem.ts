import {
  AmbientLight, BackSide, Color, DoubleSide, DirectionalLight, FogExp2, Group, HemisphereLight, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, NormalBlending,
  PlaneGeometry, ShaderMaterial, SphereGeometry, Vector3,
} from 'three';
import type { Scene } from 'three';
import { rng } from '../core/math';
import type { TimeId, TrackId, WeatherId } from '../core/types';
import { TRACKS } from '../data/tracks';
import type { QualityProfile } from '../data/quality';
import type { SurfaceUniforms } from '../track/materials';

/** Drops kept ready for the densest setting. */
const MOST_RAIN = 2640;

interface Mood { zenith: string; horizon: string; fog: string; density: number; moon: string; moonPower: number; hemi: [string, string, number]; env: number; damp: number;
  /** How strongly an hour colours this place, 1 by default. */
  hourPull?: number }
const MOODS: Record<TrackId, Mood> = {
  tokyo: { zenith: '#050a1f', horizon: '#3a2347', fog: '#1a1530', density: 0.0021, moon: '#8fa6e0', moonPower: 0.35, hemi: ['#5a659a', '#2b2030', 0.75], env: 0.55, damp: 0.42 },
  touge: { zenith: '#040a1c', horizon: '#1d3158', fog: '#121d36', density: 0.0024, moon: '#a9c1ff', moonPower: 1.7, hemi: ['#5f79b8', '#1c2226', 1.25], env: 0.6, damp: 0.1 },
  industrial: { zenith: '#070c1a', horizon: '#40363c', fog: '#1e1e26', density: 0.0022, moon: '#9aa8cc', moonPower: 0.5, hemi: ['#77809a', '#3a3028', 1.25], env: 0.6, damp: 0.22 },
  spa: { zenith: '#10204e', horizon: '#54608c', fog: '#363f5c', density: 0.0011, moon: '#a9b8e8', moonPower: 0.6, hemi: ['#7480a8', '#2a2f22', 1.0], env: 0.65, damp: 0.12, hourPull: 0.5 },
  shuto: { zenith: '#04081c', horizon: '#1f3a5e', fog: '#0f1c33', density: 0.0017, moon: '#8fb4e8', moonPower: 0.4, hemi: ['#4d6aa0', '#1c2030', 0.8], env: 0.6, damp: 0.5 },
  pad: { zenith: '#060a18', horizon: '#26345a', fog: '#141c30', density: 0.0013, moon: '#a9bce8', moonPower: 0.7, hemi: ['#6f80ac', '#2a2c34', 1.0], env: 0.6, damp: 0.1 },
  laguna: { zenith: '#16264e', horizon: '#8a6058', fog: '#4f4550', density: 0.0010, moon: '#c0b8d8', moonPower: 0.6, hemi: ['#b0a294', '#5c4526', 1.15], env: 0.7, damp: 0.08, hourPull: 0.45 },
  atlanta: { zenith: '#0e1c42', horizon: '#56648e', fog: '#333e58', density: 0.0014, moon: '#b4c4ee', moonPower: 0.8, hemi: ['#7886b0', '#38281e', 1.0], env: 0.65, damp: 0.12, hourPull: 0.8 },
  daytona: { zenith: '#050a1c', horizon: '#26406a', fog: '#16223a', density: 0.0009, moon: '#a8c0f0', moonPower: 0.6, hemi: ['#7488b8', '#2a3028', 1.15], env: 0.7, damp: 0.1 },
  longbeach: { zenith: '#152a58', horizon: '#9a5a5c', fog: '#4e4058', density: 0.0012, moon: '#c4b4d8', moonPower: 0.5, hemi: ['#8c84b0', '#40342e', 0.95], env: 0.7, damp: 0.14, hourPull: 0.6 },
  arena: { zenith: '#070a1c', horizon: '#3a2c58', fog: '#1c1a30', density: 0.0012, moon: '#b0b8f0', moonPower: 0.6, hemi: ['#8088b8', '#30303a', 1.25], env: 0.75, damp: 0.14 },
  strip: { zenith: '#060b1e', horizon: '#3c3e66', fog: '#1e2238', density: 0.0011, moon: '#b0c2f0', moonPower: 0.7, hemi: ['#7c8ab8', '#30302c', 1.1], env: 0.7, damp: 0.08 },
  momiji: { zenith: '#0a1433', horizon: '#4a4a72', fog: '#2c3350', density: 0.0026, moon: '#b9c6f2', moonPower: 1.2, hemi: ['#7480b4', '#33241c', 1.1], env: 0.6, damp: 0.14 },
};

/** How an hour pulls the track's own midnight mood toward itself. */
interface Hour {
  zenith: string; horizon: string; fog: string; sky: string; sun: string;
  /** How far the colours above replace the mood's, 0..1. */
  pull: number; hemi: number; env: number; sunPower: number; stars: number; moon: number;
  /** Light left on the horizon, and where the sun or moon stands. */
  glow: string; glowPower: number; from: [number, number, number];
}
const HOURS: Record<TimeId, Hour> = {
  midnight: { zenith: '#000000', horizon: '#000000', fog: '#000000', sky: '#000000', sun: '#000000', pull: 0, hemi: 1, env: 1, sunPower: 0, stars: 1, moon: 1, glow: '#000000', glowPower: 0, from: [-24, 40, -28] },
  dusk: { zenith: '#1a2352', horizon: '#a5503f', fog: '#54384f', sky: '#8f7fb4', sun: '#ff9d6b', pull: 0.8, hemi: 1.9, env: 1.8, sunPower: 1.5, stars: 0.2, moon: 0, glow: '#ff7436', glowPower: 0.85, from: [-34, 17, -36] },
  predawn: { zenith: '#122450', horizon: '#6a7ba6', fog: '#3a4966', sky: '#86a0d2', sun: '#b7ccf6', pull: 0.75, hemi: 1.6, env: 1.5, sunPower: 0.8, stars: 0.45, moon: 0.5, glow: '#f0a78c', glowPower: 0.3, from: [32, 22, -34] },
};

/** Sky, fog, moonlight and rain. Grip is handled by the simulation; this makes it visible. */
export class WeatherSystem {
  readonly group = new Group();
  readonly live: SurfaceUniforms = { uWet: { value: 0 }, uTime: { value: 0 } };
  private readonly sky: Mesh;
  private readonly sun: DirectionalLight;
  private readonly hemi: HemisphereLight;
  private readonly sunOffset = new Vector3();
  private readonly fog = new FogExp2(0);
  private readonly skyUniforms = {
    a: { value: new Color() }, b: { value: new Color() }, uCover: { value: 0 }, uMoon: { value: new Vector3(-0.5, 0.42, -0.76).normalize() },
    uStars: { value: 1 }, uMoonOn: { value: 1 }, uGlow: { value: new Color() }, uFrom: { value: new Vector3() },
  };
  private rain: Mesh | null = null;
  private splashes: Mesh | null = null;
  private readonly rainUniforms = { uTime: { value: 0 }, uCam: { value: new Vector3() }, uVel: { value: new Vector3() }, uShelter: { value: 0 }, uCar: { value: new Vector3() }, uAhead: { value: new Vector3(0, 0, -1) }, uUp: { value: new Vector3(0, 1, 0) }, uTone: { value: new Color() } };

  constructor(private readonly scene: Scene, private readonly track: TrackId, readonly weather: WeatherId, private q: QualityProfile) {
    scene.fog = this.fog;
    scene.background = this.fog.color;
    this.sky = new Mesh(new SphereGeometry(1, 40, 20), new ShaderMaterial({
      side: BackSide, depthWrite: false, fog: false,
      uniforms: this.skyUniforms,
      vertexShader: 'varying vec3 d; void main(){ d = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.); gl_Position = p.xyww; }',
      fragmentShader: /* glsl */ `
        uniform vec3 a, b, uMoon, uGlow, uFrom; uniform float uCover, uStars, uMoonOn; varying vec3 d;
        float h(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        void main(){
          vec3 n = normalize(d); float y = max(n.y, 0.);
          vec3 c = mix(b, a, pow(y, .42));
          vec3 g = n * 210.; vec3 id = floor(g); float s = h(id);
          float star = step(.9965, s) * smoothstep(.55, .1, length(fract(g) - .5)) * smoothstep(.03, .25, y);
          c += star * (.4 + 1.6 * h(id + 3.)) * (1. - uCover) * uStars;
          float side = max(dot(n.xz, uFrom.xz) / max(length(n.xz) * length(uFrom.xz), 1e-4), 0.);
          c += uGlow * (.25 + .75 * side * side) * exp(-y * 5.5) * (1. - uCover * .8);
          float m = dot(n, uMoon);
          c += vec3(.9, .94, 1.) * (smoothstep(.99955, .9997, m) * 2.4 + pow(max(m, 0.), 220.) * .22 + pow(max(m, 0.), 14.) * .05) * (1. - uCover * .93) * uMoonOn;
          gl_FragColor = vec4(c, 1.);
        }`,
    }));
    this.sky.frustumCulled = false;
    // Last of the solid things, so that only the sky in sight is worked out.
    this.sky.renderOrder = 10;
    this.group.add(this.sky);

    this.hemi = new HemisphereLight();
    this.group.add(this.hemi, new AmbientLight(0x3a4260, 0.25));
    this.sun = new DirectionalLight();
    if (q.shadowSize) {
      this.sun.castShadow = true;
      this.sun.shadow.mapSize.set(q.shadowSize, q.shadowSize);
      const c = this.sun.shadow.camera;
      c.left = c.bottom = -26; c.right = c.top = 26; c.near = 1; c.far = 120;
      this.sun.shadow.bias = -0.0006;
      this.sun.shadow.normalBias = 0.03;
      // Soft rim: the moon is no spotlight.
      this.sun.shadow.radius = q.shadowSize > 1024 ? 3 : 2;
    }
    this.group.add(this.sun, this.sun.target);
    this.setLook(weather, TRACKS[track].hour ?? 'midnight');
    scene.add(this.group);
  }

  /** Change the sky, light, fog and wet road at once. Races run at the track's own hour; photo mode borrows the others. */
  setLook(weather: WeatherId, time: TimeId): void {
    const m = MOODS[this.track], hour = HOURS[time], t = time === (TRACKS[this.track].hour ?? 'midnight') && m.hourPull !== undefined ? { ...hour, pull: hour.pull * m.hourPull, glowPower: hour.glowPower * m.hourPull } : hour, fogScale = weather === 'fog' ? 6.5 : weather === 'rain' ? 1.55 : 1;
    const cover = weather === 'clear' ? 0 : weather === 'rain' ? 0.85 : 0.95, u = this.skyUniforms, toward = (c: Color, to: string) => c.lerp(new Color(to), t.pull);
    const fog = toward(this.fog.color.set(m.fog), t.fog);
    if (weather === 'fog') fog.lerp(new Color('#4a5574'), 0.5 * (1 - t.pull * 0.6));
    this.fog.density = m.density * fogScale;
    this.scene.environmentIntensity = m.env * t.env;
    this.live.uWet.value = weather === 'rain' ? 1 : weather === 'fog' ? Math.max(m.damp, 0.3) : m.damp;
    toward(u.a.value.set(m.zenith), t.zenith);
    toward(u.b.value.set(m.horizon), t.horizon).lerp(fog, cover * 0.7);
    u.uCover.value = cover;
    u.uStars.value = t.stars;
    u.uMoonOn.value = t.moon;
    u.uGlow.value.set(t.glow).multiplyScalar(t.glowPower);
    this.sunOffset.set(...t.from);
    u.uFrom.value.copy(this.sunOffset);
    toward(this.hemi.color.set(m.hemi[0]), t.sky);
    this.hemi.groundColor.set(m.hemi[1]);
    this.hemi.intensity = m.hemi[2] * (weather === 'fog' ? 1.3 : 1) * t.hemi;
    toward(this.sun.color.set(m.moon), t.sun);
    // Behind cloud the low sun only tints the sky.
    this.sun.intensity = Math.max(m.moonPower * (weather === 'clear' ? 1 : 0.55), t.sunPower * (weather === 'clear' ? 1 : 0.12));
    this.sun.position.copy(this.sun.target.position).add(this.sunOffset);
    if (weather === 'rain' && !this.rain) this.buildRain();
    for (const m of [this.rain, this.splashes]) if (m) m.visible = weather === 'rain';
    // Rain takes its colour from the sky it falls out of.
    this.rainUniforms.uTone.value.copy(this.hemi.color).lerp(fog, 0.35).multiplyScalar(0.55);
  }

  /** Rain around a camera that moves while time stands still. */
  still(camera: Vector3, sheltered: boolean): void {
    this.rainUniforms.uCam.value.copy(camera);
    this.rainUniforms.uVel.value.set(0, 0, 0);
    this.rainUniforms.uShelter.value = sheltered ? 1 : 0;
  }

  private buildRain(): void {
    const quad = new PlaneGeometry(1, 1), random = rng(3);
    const sheet = (count: number, material: ShaderMaterial) => {
      const g = new InstancedBufferGeometry(), seeds = new Float32Array(count * 4);
      for (let i = 0; i < seeds.length; i++) seeds[i] = random();
      g.index = quad.index;
      g.setAttribute('position', quad.getAttribute('position'));
      g.setAttribute('seed', new InstancedBufferAttribute(seeds, 4));
      const m = new Mesh(g, material);
      m.frustumCulled = false;
      m.layers.set(1);
      this.group.add(m);
      return m;
    };
    // Rain is mostly seen where light catches it: dim streaks in the dark, a little brighter in the headlights.
    this.rain = sheet(MOST_RAIN, new ShaderMaterial({
      transparent: true, depthWrite: false, blending: NormalBlending, side: DoubleSide, uniforms: this.rainUniforms,
      vertexShader: /* glsl */ `
        attribute vec4 seed; uniform float uTime; uniform vec3 uCam, uVel, uCar, uAhead; varying float vA; varying float vLit; varying float vX;
        void main(){
          // A small box just ahead of the camera: it rains only where the player looks, so few drops make a downpour.
          vec3 box = vec3(16., 9., 16.), fall = vec3(1.2, -13. - seed.w * 5., .5);
          vec3 mid = uCam - vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]) * 6.;
          vec3 p = mod(seed.xyz * box + fall * uTime - mid, box) - box * .5 + mid;
          // Streak along the drop's motion as seen from the moving camera.
          vec3 rel = fall - uVel * .55; vec3 dir = normalize(rel); vec3 view = normalize(p - uCam);
          vec3 side = normalize(cross(dir, view));
          float d = length(p - uCam), len = clamp(length(rel) * .026, .3, 1.1) * (.6 + .7 * seed.w);
          // Never thinner than a pixel, or it crawls; fade it instead.
          float width = max(.009, d * .0016);
          vec3 w = p + side * position.x * width + dir * position.y * len;
          vX = position.y;
          vec3 rim = abs(p - mid) / (box * .5);
          vA = smoothstep(1., 2.5, d) * smoothstep(1., .75, max(rim.x, max(rim.y, rim.z))) * (.5 + .5 * seed.w) * (.009 / width);
          vec3 out1 = p - uCar; float ahead = dot(out1, uAhead);
          vLit = smoothstep(.8, .96, ahead / max(length(out1), .1)) * smoothstep(22., 4., ahead);
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
        }`,
      fragmentShader: 'varying float vA, vLit, vX; uniform float uShelter; uniform vec3 uTone; void main(){ float ends = smoothstep(.5, .1, abs(vX)); gl_FragColor = vec4(uTone * (3.2 + vLit * 3.), (.62 + .2 * vLit) * ends * vA * (1. - uShelter)); }',
    }));
    // Drops landing: small rings that open and vanish on the road around the camera.
    this.splashes = sheet(MOST_RAIN / 4, new ShaderMaterial({
      transparent: true, depthWrite: false, side: DoubleSide, uniforms: this.rainUniforms, polygonOffset: true, polygonOffsetFactor: -2,
      vertexShader: /* glsl */ `
        attribute vec4 seed; uniform float uTime; uniform vec3 uCam, uCar, uUp; varying vec2 vU; varying float vT; varying float vA;
        void main(){
          float clock = uTime * (2.2 + seed.w) + seed.y * 7., life = fract(clock), turn = floor(clock);
          vec2 mid = uCam.xz - vec2(viewMatrix[0][2], viewMatrix[2][2]) * 6.;
          vec2 at = fract(seed.xz + turn * vec2(.7548, .5698)) * 16.;
          vec2 p = mod(at - mid, 16.) - 8. + mid;
          float y = uCar.y - (dot(p - uCar.xz, uUp.xz)) / uUp.y + .02, d = distance(p, mid);
          vU = position.xy * 2.; vT = life; vA = smoothstep(8., 5., d);
          float size = (.02 + .07 * sqrt(life)) * (.7 + .6 * seed.w);
          gl_Position = projectionMatrix * viewMatrix * vec4(p.x + position.x * size * 2., y, p.y + position.y * size * 2., 1.);
        }`,
      fragmentShader: 'varying vec2 vU; varying float vT, vA; uniform float uShelter; uniform vec3 uTone; void main(){ float r = length(vU), ring = smoothstep(.22, .0, abs(r - .74)); gl_FragColor = vec4(uTone * 1.5, ring * (1. - vT) * (1. - vT) * .5 * vA * (1. - uShelter)); }',
    }));
    this.splashes.renderOrder = 2;
    this.follow(this.q);
  }

  /** Amount of rain for a quality level; nothing is rebuilt. */
  follow(q: QualityProfile): void {
    this.q = q;
    if (this.rain) (this.rain.geometry as InstancedBufferGeometry).instanceCount = Math.min(MOST_RAIN, q.rain);
    if (this.splashes) { (this.splashes.geometry as InstancedBufferGeometry).instanceCount = Math.floor(Math.min(MOST_RAIN, q.rain) / 4); }
  }

  /** @param car the car in the picture: rain lights up in front of it and lands on the road under it */
  update(dt: number, car: Vector3, ahead: Vector3, ground: Vector3, up: Vector3, camera: Vector3, velocity: Vector3, sheltered: boolean): void {
    this.live.uTime.value += dt;
    this.sun.position.copy(car).add(this.sunOffset);
    this.sun.target.position.copy(car);
    const u = this.rainUniforms;
    u.uTime.value += dt;
    u.uCam.value.copy(camera);
    u.uCar.value.copy(car).setY(ground.y);
    u.uAhead.value.copy(ahead);
    u.uUp.value.copy(up);
    u.uVel.value.lerp(velocity, Math.min(1, dt * 8));
    u.uShelter.value += ((sheltered ? 1 : 0) - u.uShelter.value) * Math.min(1, dt * 9);
  }

  dispose(): void { this.group.removeFromParent(); this.scene.fog = null; }
}
