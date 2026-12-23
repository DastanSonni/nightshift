import {
  AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, ConeGeometry, CylinderGeometry, DoubleSide,
  Group, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, PlaneGeometry, ShaderChunk, ShaderMaterial, SpotLight, Object3D, TorusGeometry, Vector2, Vector3, Vector4,
} from 'three';
import type { Material } from 'three';
import { clamp01, damp, lerp, noise2, smoothstep } from '../core/math';
import type { CarDef, VisualTuning } from '../core/types';
import type { Hit } from '../race/DamageSystem';
import { BodyBuilder, clean, merge, mirrorX, place, rounded, wheelGeometry, wing } from './BodyBuilder';
import { SHAPES, type Quad } from './carShapes';
import { noiseTexture } from '../track/materials';
import type { VehiclePhysics } from './VehiclePhysics';

const HEADLIGHT = 340, HEADLIGHT_DECAY = 1.05;
/**
 * Two lamps a metre and a half apart are drawn as one point. Close to it the formula blows up and bleaches walls and
 * other cars, so lights with the headlights' decay start gently instead.
 */
ShaderChunk.lights_pars_begin = ShaderChunk.lights_pars_begin.replace(
  'float distanceFalloff = 1.0 / max( pow( lightDistance, decayExponent ), 0.01 );',
  `float distanceFalloff = 1.0 / max( pow( lightDistance, decayExponent ), 0.01 );
  if ( decayExponent < 1.1 ) distanceFalloff = lightDistance * lightDistance / ( ( pow( lightDistance, decayExponent ) + 7.0 ) * ( lightDistance * lightDistance + 5.0 ) );`,
);

const trim = new MeshStandardMaterial({ color: 0x0b0c0f, roughness: 0.62, metalness: 0.2 });
const tyreMat = new MeshStandardMaterial({ color: 0x0c0c0d, roughness: 0.92 });
const chrome = new MeshStandardMaterial({ color: 0xb9bdc4, roughness: 0.28, metalness: 1 });
const discMat = new MeshStandardMaterial({ color: 0x8d9096, roughness: 0.38, metalness: 0.95 });
const wellMat = new MeshBasicMaterial({ color: 0x020203, side: DoubleSide });
const seamMat = new MeshBasicMaterial({ color: 0x040406 });
const interiorMat = new MeshStandardMaterial({ color: 0x15161b, roughness: 0.85, side: DoubleSide });
const pipeInner = new MeshBasicMaterial({ color: 0x050302 });
const shared = new Set<Material>([trim, tyreMat, chrome, discMat, wellMat, seamMat, interiorMat, pipeInner]);

function radialTexture(draw: (g: CanvasRenderingContext2D, s: number) => void, s = 128): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = s;
  draw(c.getContext('2d')!, s);
  return new CanvasTexture(c);
}
let glowTex: CanvasTexture | null = null, shadowTex: CanvasTexture | null = null, beamTex: CanvasTexture | null = null;
const getGlow = () => (glowTex ??= radialTexture((g, s) => {
  const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  r.addColorStop(0, 'rgba(255,255,255,0.95)'); r.addColorStop(0.45, 'rgba(255,255,255,0.45)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, s, s);
}));
const getShadow = () => (shadowTex ??= radialTexture((g, s) => {
  g.filter = `blur(${s * 0.07}px)`; g.fillStyle = '#000'; g.fillRect(s * 0.17, s * 0.12, s * 0.66, s * 0.76);
}));
const getBeam = () => (beamTex ??= radialTexture((g, s) => {
  g.filter = `blur(${s * 0.05}px)`;
  const r = g.createLinearGradient(0, s, 0, 0);
  r.addColorStop(0, 'rgba(255,255,255,0.85)'); r.addColorStop(0.35, 'rgba(255,255,255,0.35)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.beginPath(); g.moveTo(s * 0.38, s * 0.98); g.lineTo(s * 0.06, s * 0.05); g.lineTo(s * 0.94, s * 0.05); g.lineTo(s * 0.62, s * 0.98); g.fill();
}));

/** How far the underglow spills past the car, m. */
const NEON_REACH = 1.5;
/** Light from tubes under the sills: strongest beside the car, and gone by the edge of its plane without a visible rim. */
function neonMaterial(color: string, halfWidth: number, halfLength: number): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    uniforms: { uColor: { value: new Color(color) }, uPower: { value: 1 }, uHalf: { value: new Vector2(halfWidth - 0.35, halfLength - 0.45) }, tNoise: { value: noiseTexture() } },
    vertexShader: 'varying vec2 vP; varying vec2 vW; void main(){ vP = position.xz; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uPower; uniform vec2 uHalf; uniform sampler2D tNoise; varying vec2 vP; varying vec2 vW;
      void main(){
        vec2 q = abs(vP) - uHalf;
        float d = length(max(q, 0.)) / ${(NEON_REACH + 0.35).toFixed(2)};
        float k = max(1. - d, 0.); k = k * k * k * (.3 + .7 * k);
        // The road's own grain shows in the light.
        k *= .7 + .6 * texture2D(tNoise, vW * .31).g;
        gl_FragColor = vec4(uColor * k * uPower * .8, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
/** Exhaust flame: a pale core, shock rings and a tail that thins out to nothing. */
function flameMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
    uniforms: { uColor: { value: new Color(0x2f7dff) }, uPhase: { value: 0 } },
    vertexShader: 'varying float vT; varying vec3 vN, vV; void main(){ vT = position.z; vec4 m = modelViewMatrix * vec4(position, 1.); vN = normalize(normalMatrix * normal); vV = normalize(-m.xyz); gl_Position = projectionMatrix * m; }',
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uPhase; varying float vT; varying vec3 vN, vV;
      void main(){
        float body = max(pow(abs(dot(normalize(vN), normalize(vV))), 1.3), .4), fade = pow(1. - vT, 1.7);
        float rings = .65 + .35 * cos(vT * 26. - uPhase * 1.2);
        vec3 c = mix(vec3(.85, .93, 1.), uColor, smoothstep(0., .4, vT + (1. - body) * .35));
        gl_FragColor = vec4(c * body * fade * mix(1., rings, smoothstep(.02, .2, vT)) * 2.8, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/** The visible car. Rebuilt when the tuning changes; posed every frame from the physics state. */
export class VehicleModel {
  readonly root = new Group();
  readonly chassis = new Group();
  readonly exhausts: Vector3[] = [];
  /** Driver's eye and bonnet positions in car space, for the cameras. */
  readonly eye: Vector3;
  readonly hood: Vector3;
  private readonly wheels: { hub: Group; spin: Group; baseY: number }[] = [];
  private readonly own: Material[] = [];
  private readonly geometries: BufferGeometry[] = [];
  private readonly loose: { obj: Group; zone: 'front' | 'rear'; seed: number }[] = [];
  private readonly dentable: BufferGeometry[] = [];
  private readonly flames: Mesh[] = [];
  private readonly tail: MeshStandardMaterial;
  private readonly head: MeshStandardMaterial;
  private readonly reverse: MeshStandardMaterial;
  private neonMat: ShaderMaterial | null = null;
  private readonly flameMat: ShaderMaterial;
  /** Light the tail throws on the road: red, brighter under braking, blue with nitro. */
  private rearGlow!: MeshBasicMaterial;
  private readonly steeringWheel = new Group();
  private flame = 0;
  private brakeGlow = 0;
  private dentCount = 0;
  /** Shape of the panels before the first dent. */
  private readonly straight = new Map<BufferGeometry, { position: Float32Array; normal: Float32Array }>();
  readonly spot: SpotLight | null = null;
  /** Painted light on the road, for cars without a real headlight. */
  private beam: Mesh | null = null;

  constructor(readonly def: CarDef, visual: VisualTuning, options: { headlight: boolean; shadows: boolean; interior: boolean }) {
    const shape = SHAPES[def.id], { dims } = def, W = dims.width / 2, L = dims.length;
    const b = new BodyBuilder(shape, dims);
    this.flameMat = this.mat(flameMaterial());
    const drop = (visual.lowering - 0.3) * 0.075;
    this.chassis.position.y = -drop;
    this.root.add(this.chassis);

    const paint = this.paintMaterial(visual.body, b);
    const glass = this.mat(new MeshPhysicalMaterial({
      color: new Color(0x0a0f16).lerp(new Color(0x020203), visual.tint), roughness: 0.04, metalness: 0.1, transparent: true,
      opacity: lerp(0.42, 0.97, visual.tint), envMapIntensity: 1.5, side: DoubleSide, depthWrite: visual.tint > 0.9,
    }));
    this.head = this.mat(new MeshStandardMaterial({ color: 0xffffff, emissive: 0xdfeaff, emissiveIntensity: 5, roughness: 0.2 }));
    this.tail = this.mat(new MeshStandardMaterial({ color: 0x3a0206, emissive: 0xff1420, emissiveIntensity: 1.4, roughness: 0.25 }));
    this.reverse = this.mat(new MeshStandardMaterial({ color: 0x9a9da3, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.3 }));
    const lens = this.mat(new MeshPhysicalMaterial({ color: 0x0c0f14, roughness: 0.08, metalness: 0.4 }));

    // Shell
    this.add(this.chassis, b.shell, paint, options.shadows, true);
    this.add(this.chassis, b.cabinPaint, paint, options.shadows, true);
    this.add(this.chassis, b.cabinGlass, glass, false, true);

    // Lights
    const both = (q: Quad): Quad[] => [q, [-q[2], q[3], -q[0], q[1], -q[6], q[7], -q[4], q[5]]];
    const inset = (q: Quad, k: number): Quad => {
      const cx = (q[0] + q[2] + q[4] + q[6]) / 4, cy = (q[1] + q[3] + q[5] + q[7]) / 4;
      return q.map((v, i) => (i % 2 ? cy + (v - cy) * k : cx + (v - cx) * k)) as Quad;
    };
    const lensParts: BufferGeometry[] = [], headParts: BufferGeometry[] = [], tailParts: BufferGeometry[] = [], darkParts: BufferGeometry[] = [], seams: BufferGeometry[] = [];
    for (const h of shape.headlights.flatMap(both)) {
      lensParts.push(b.patch('front', h, 0.006));
      const cx = (h[0] + h[2] + h[4] + h[6]) / 4, cy = (h[1] + h[3] + h[5] + h[7]) / 4, tall = Math.abs(h[1] - h[7]);
      const wide = Math.abs(h[2] - h[0]);
      for (const k of [-0.24, 0.2]) headParts.push(b.disc('front', cx + k * wide, cy + k * (h[3] - h[1]) * 0.5, Math.min(tall, wide) * 0.3, 0.012));
      const low = inset(h, 0.94);
      headParts.push(b.patch('front', [lerp(low[6], low[0], 0.12), lerp(low[7], low[1], 0.12), lerp(low[4], low[2], 0.12), lerp(low[5], low[3], 0.12), low[4], low[5], low[6], low[7]], 0.013, 10, 1));
    }
    for (const g of shape.grille) darkParts.push(b.patch('front', g, 0.005, 14, 4));
    for (const t of shape.tails.flatMap(both)) {
      lensParts.push(b.patch('rear', t, 0.005));
      tailParts.push(b.patch('rear', inset(t, 0.8), 0.01));
    }
    for (const [x, y, r] of shape.roundTails ?? []) {
      for (const s of [-1, 1]) {
        lensParts.push(b.disc('rear', x * s, y, r * 1.18, 0.006));
        tailParts.push(b.disc('rear', x * s, y, r, 0.012, r * 0.45));
      }
    }
    if (shape.tailBar) tailParts.push(b.patch('rear', shape.tailBar, 0.01, 20, 1));
    const tailY = shape.body[shape.body.length - 1][3];
    const reverseParts = [-1, 1].map((s) => b.patch('rear', [s * 0.3 - 0.05, 0.5, s * 0.3 + 0.05, 0.5, s * 0.3 + 0.05, 0.465, s * 0.3 - 0.05, 0.465], 0.01, 3, 1));

    // Shut lines, trim, handles
    const [d0, d1] = shape.doors.map((d) => d * L), baseY = shape.cabin.base - 0.03, sill = shape.body[3][2] + 0.09;
    for (const side of ['left', 'right'] as const) {
      const curve = 0.03;
      seams.push(b.line(side, [[d0, baseY], [d0 - curve * 0.4, lerp(baseY, sill, 0.5)], [d0 + curve, sill], [d1 - curve * 2, sill], [d1, lerp(baseY, sill, 0.55)], [d1 + curve, baseY]]));
      darkParts.push(b.patch(side, [b.axleZ(true) + dims.wheelRadius * 1.25, sill - 0.045, b.axleZ(false) - dims.wheelRadius * 1.25, sill - 0.045, b.axleZ(false) - dims.wheelRadius * 1.2, sill - 0.1, b.axleZ(true) + dims.wheelRadius * 1.2, sill - 0.1], 0.012, 12, 1));
      darkParts.push(b.patch(side, [d1 - 0.24, baseY - 0.1, d1 - 0.09, baseY - 0.1, d1 - 0.09, baseY - 0.125, d1 - 0.24, baseY - 0.125], 0.01, 3, 1));
      if (shape.sideVent) {
        const [z0, z1, y0, y1] = shape.sideVent;
        darkParts.push(b.patch(side, [z0 * L, y1, z1 * L, y1 - 0.03, z1 * L - 0.02, y0, z0 * L + 0.06, y0 + 0.05], 0.005, 6, 5));
      }
    }
    const cowl = shape.cabin.z[0] * L, nose = -L / 2, hw = W * 0.72;
    seams.push(b.line('top', [[-hw, cowl - 0.02], [-hw * 1.04, lerp(cowl, nose, 0.5)], [-hw * 0.93, nose + 0.3], [0, nose + 0.24], [hw * 0.93, nose + 0.3], [hw * 1.04, lerp(cowl, nose, 0.5)], [hw, cowl - 0.02]]));
    const deck = shape.cabin.z[3] * L;
    if (L / 2 - deck > 0.3) seams.push(b.line('top', [[-hw, deck - 0.05], [-hw, L / 2 - 0.16], [hw, L / 2 - 0.16], [hw, deck - 0.05]]));
    if (shape.stripes) {
      const stripe = this.mat(new MeshStandardMaterial({ color: 0xf1efe8, roughness: 0.3 }));
      const list: BufferGeometry[] = [];
      for (const s of [-1, 1]) {
        list.push(b.patch('top', [s * 0.2 - 0.11, nose + 0.12, s * 0.2 + 0.11, nose + 0.12, s * 0.2 + 0.11, cowl, s * 0.2 - 0.11, cowl], 0.004, 3, 24));
        list.push(b.patch('top', [s * 0.2 - 0.11, deck, s * 0.2 + 0.11, deck, s * 0.2 + 0.11, L / 2 - 0.1, s * 0.2 - 0.11, L / 2 - 0.1], 0.004, 3, 10));
      }
      this.add(this.chassis, merge(list), stripe, false, true);
    }
    if (shape.scoop) {
      const g = rounded(0.52, 0.17, 0.72).translate(0, shape.body[3][4] + 0.015, cowl - 0.62);
      this.add(this.chassis, clean(g), paint, false, true);
      darkParts.push(clean(place(new BoxGeometry(0.36, 0.055, 0.05), 0, shape.body[3][4] + 0.05, cowl - 0.955)));
    } else if (def.id !== 'hachi') {
      for (const s of [-1, 1]) darkParts.push(b.patch('top', [s * 0.36 - 0.1, lerp(cowl, nose, 0.42), s * 0.36 + 0.1, lerp(cowl, nose, 0.42), s * 0.36 + 0.08, lerp(cowl, nose, 0.3), s * 0.36 - 0.08, lerp(cowl, nose, 0.3)], 0.004, 4, 3));
    }
    this.add(this.chassis, merge(lensParts), lens, false, true);
    this.add(this.chassis, merge(headParts), this.head, false, true);
    this.add(this.chassis, merge(tailParts), this.tail, false, true);
    this.add(this.chassis, merge(reverseParts), this.reverse, false, true);
    this.add(this.chassis, merge(seams), seamMat, false, true);

    // Mirrors
    const mz = (shape.cabin.z[0] + 0.055) * L, my = shape.cabin.base + 0.09, mx = W * shape.cabin.baseWidth + 0.09;
    const cap = rounded(0.2, 0.125, 0.11).translate(mx, my, mz), mirrorFace = place(new BoxGeometry(0.155, 0.088, 0.01), mx, my, mz + 0.05);
    this.add(this.chassis, merge([cap, mirrorX(clean(cap))]), paint, false, true);
    this.add(this.chassis, merge([mirrorFace, mirrorX(clean(mirrorFace))]), chrome, false, true);
    const stalk = place(new BoxGeometry(0.12, 0.025, 0.05), mx - 0.1, my - 0.045, mz);
    darkParts.push(stalk, mirrorX(clean(stalk)));

    // Number plate
    const plate = this.mat(new MeshStandardMaterial({ color: 0xe8e6da, emissive: 0xb9c4c0, emissiveIntensity: 0.25, roughness: 0.5 }));
    this.add(this.chassis, b.patch('rear', [-0.17, 0.555, 0.17, 0.555, 0.17, 0.455, -0.17, 0.455], 0.012, 4, 2), plate, false, true);

    // Underbody and wheel wells
    const floorY = shape.body[3][2] + 0.03;
    this.add(this.chassis, place(new BoxGeometry(W * 1.7, 0.05, L * 0.86), 0, floorY, 0), trim, false);
    const wells: BufferGeometry[] = [];
    for (const front of [true, false]) {
      for (const s of [-1, 1]) {
        const r = dims.wheelRadius * 1.1, z = b.axleZ(front);
        wells.push(place(new CylinderGeometry(r, r, 0.42, 24, 1, true), s * (W - 0.245), dims.wheelRadius + 0.02, z, 0, 0, Math.PI / 2));
        wells.push(place(new CylinderGeometry(r, r, 0.01, 24), s * (W - 0.45), dims.wheelRadius + 0.02, z, 0, 0, Math.PI / 2));
      }
    }
    this.add(this.chassis, merge(wells), wellMat, false);

    this.buildFrontKit(b, visual, darkParts);
    this.buildRearKit(b, visual, options.shadows, paint, tailY);
    this.buildSpoiler(b, visual, shape.wingHeight, paint, options.shadows);
    this.add(this.chassis, merge(darkParts), trim, false, true);
    if (options.interior) this.buildInterior(shape.cabin, L, W);

    // Wheels
    const parts = wheelGeometry(dims.wheelRadius, dims.wheelWidth, visual.rim);
    const rimMat = this.mat(new MeshStandardMaterial({ color: visual.rimColor, roughness: 0.24, metalness: 0.9 }));
    const caliperMat = this.mat(new MeshStandardMaterial({ color: 0xd8232a, roughness: 0.4 }));
    for (const front of [true, false]) {
      for (const s of [-1, 1]) {
        const hub = new Group(), spin = new Group();
        const flip = (g: BufferGeometry) => (s < 0 ? mirrorX(g) : g);
        this.add(spin, flip(parts.tyre), tyreMat, options.shadows);
        this.add(spin, flip(parts.rim), rimMat, false);
        this.add(spin, flip(parts.dark), trim, false);
        this.add(spin, flip(parts.disc), discMat, false);
        this.add(hub, flip(parts.caliper), caliperMat, false);
        hub.add(spin);
        hub.position.set(s * (W - dims.wheelWidth / 2 - 0.012), dims.wheelRadius, b.axleZ(front));
        // Camber follows ride height, as it does on a real lowered car.
        hub.rotation.z = s * lerp(0.0, 0.055, visual.lowering);
        this.root.add(hub);
        this.wheels.push({ hub, spin, baseY: dims.wheelRadius });
      }
    }

    this.buildGlow(visual.neon, options.headlight, L, W, shape.headlights[0]);
    if (options.headlight) {
      // Just ahead of the nose, so that it never lights the car's own bonnet.
      this.spot = new SpotLight(0xe6eeff, HEADLIGHT, 130, 0.52, 0.8, HEADLIGHT_DECAY);
      this.spot.position.set(0, 0.72, -L / 2 - 0.08);
      const target = new Object3D();
      target.position.set(0, -0.25, -L / 2 - 16);
      this.chassis.add(this.spot, target);
      this.spot.target = target;
    }
    this.eye = new Vector3(-W * 0.36, shape.cabin.top - 0.2, lerp(shape.cabin.z[1], shape.cabin.z[2], 0.3) * L);
    this.hood = new Vector3(0, shape.cabin.base + 0.24, cowl - 0.12);
  }

  private mat<T extends Material>(m: T): T { this.own.push(m); return m; }

  private add(parent: Object3D, g: BufferGeometry, m: Material, shadow: boolean, dent = false): Mesh {
    const mesh = new Mesh(g, m);
    mesh.castShadow = shadow;
    mesh.receiveShadow = false;
    parent.add(mesh);
    this.geometries.push(g);
    if (dent) this.dentable.push(g);
    return mesh;
  }

  private paintMaterial(color: string, b: BodyBuilder): MeshPhysicalMaterial {
    const { dims } = b, m = this.mat(new MeshPhysicalMaterial({
      color, metalness: 0.58, roughness: 0.36, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.5, side: DoubleSide,
    }));
    const arch = { value: new Vector3(b.axleZ(true), b.axleZ(false), dims.wheelRadius * 1.11) };
    const extra = { value: new Vector3(dims.wheelRadius + 0.02, dims.width / 2 - 0.46, 0) };
    const { cabin } = b.shape, L = dims.length;
    const room = { value: new Vector4((dims.width / 2) * cabin.baseWidth * 0.84, cabin.z[0] * L + 0.24, (cabin.z[2] * 0.45 + cabin.z[3] * 0.55) * L, cabin.base - 0.22) };
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { uArch: arch, uArch2: extra, uRoom: room });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float dent;\nvarying vec3 vObj;\nvarying float vDent;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = position;\nvDent = dent;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        uniform vec3 uArch; uniform vec3 uArch2;  varying vec3 vObj; varying float vDent; uniform vec4 uRoom; 
        float h31(vec3 p){ p = fract(p * vec3(.1031,.1030,.0973)); p += dot(p, p.yzx + 33.33); return fract((p.x+p.y)*p.z); }
        float scratch(vec3 p){ vec3 q = vec3(p.x*9., p.y*70. + p.z*14., p.z*5.); return step(.72, h31(floor(q))) ; }`)
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        if (abs(vObj.x) > uArch2.y && vObj.y < 0.95) {
          vec2 a = vec2(vObj.z - uArch.x, vObj.y - uArch2.x), c = vec2(vObj.z - uArch.y, vObj.y - uArch2.x);
          if (min(dot(a,a), dot(c,c)) < uArch.z * uArch.z) discard;
        }
        // Open the shell under the greenhouse so there is a real interior.
        if (abs(vObj.x) < uRoom.x && vObj.z > uRoom.y && vObj.z < uRoom.z && vObj.y > uRoom.w && vObj.y < uRoom.w + .36) discard;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
        float worn = clamp(vDent * 1.3, 0., 1.) * scratch(vObj);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.19,.185,.18), worn * .85);
        diffuseColor.rgb *= 1. - clamp(vDent, 0., 1.) * .35;
        // Metallic flake, faded out before the grains get smaller than a pixel.
        float grain = length(fwidth(vObj)) * 190.;
        float flake = grain < 1. ? h31(floor(vObj * 190.)) * smoothstep(1., .35, grain) : 0.;
        // The base coat darkens where the panel turns away, which is what gives metallic paint its depth.
        float turn = clamp(dot(normalize(vNormal), normalize(vViewPosition)), 0., 1.);
        diffuseColor.rgb *= mix(.5, 1.08, sqrt(turn)) * (1. + (flake - .3 * step(.001, flake)) * .7);
        if (!gl_FrontFacing) diffuseColor.rgb = vec3(.018, .018, .022);`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .8, max(worn, vDent * .4));\nif (!gl_FrontFacing) roughnessFactor = 1.;')
        .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat *= (1. - max(worn, vDent * .5)) * (gl_FrontFacing ? 1. : 0.);')
        // Lamp glints on clearcoat are near-infinite; cap them so bloom stays a glow, not a flash.
        .replace('#include <opaque_fragment>', 'outgoingLight = min(outgoingLight, vec3(1.6));\n#include <opaque_fragment>');
    };
    return m;
  }

  private buildFrontKit(b: BodyBuilder, v: VisualTuning, dark: BufferGeometry[]): void {
    const W = this.def.dims.width / 2, y = b.shape.body[1][2] + 0.03, kit = new Group();
    if (v.frontBumper === 0) { dark.push(b.lip('front', y + 0.01, W * 0.8, 0.012, 0.03)); return; }
    const list = [b.lip('front', y - 0.015, W * 0.88, v.frontBumper === 1 ? 0.05 : 0.105, v.frontBumper === 1 ? 0.045 : 0.022)];
    if (v.frontBumper === 2) {
      for (const s of [-1, 1]) {
        for (const h of [0.12, 0.24]) list.push(place(new BoxGeometry(0.17, 0.012, 0.2), s * (W * 0.93), y + h, -this.def.dims.length / 2 + 0.4 + h * 0.3, 0.18, 0, s * 0.12));
        list.push(place(new CylinderGeometry(0.006, 0.006, 0.16, 6), s * 0.34, y + 0.06, -this.def.dims.length / 2 - 0.02, -0.35));
      }
    }
    this.add(kit, merge(list), trim, false, true);
    this.chassis.add(kit);
    this.loose.push({ obj: kit, zone: 'front', seed: 1 });
  }

  private buildRearKit(b: BodyBuilder, v: VisualTuning, shadows: boolean, paint: Material, tailY: number): void {
    const { width, length: L } = this.def.dims, W = width / 2, y = b.shape.body[b.shape.body.length - 1][2] + 0.01, kit = new Group();
    const dark: BufferGeometry[] = [b.patch('rear', [-W * 0.62, y + 0.13, W * 0.62, y + 0.13, W * 0.55, y + 0.015, -W * 0.55, y + 0.015], 0.008, 12, 3)];
    if (v.rearBumper === 1) this.add(kit, b.lip('rear', y + 0.02, W * 0.84, 0.05, 0.07), paint, shadows, true);
    if (v.rearBumper === 2) {
      dark.push(b.lip('rear', y - 0.02, W * 0.74, 0.12, 0.02, 0.3));
      for (let i = -3; i <= 3; i++) dark.push(place(new BoxGeometry(0.012, 0.12, 0.34), i * W * 0.2, y - 0.02, L / 2 - 0.02, 0.12));
    }
    const tips: [number, number][] = ([[[0.52, 0.045]], [[-0.52, 0.045], [0.52, 0.045]], [[-0.6, 0.038], [-0.48, 0.038], [0.48, 0.038], [0.6, 0.038]], [[0.5, 0.075]]] as [number, number][][])[v.exhaust];
    const pipes: BufferGeometry[] = [], inner: BufferGeometry[] = [];
    for (const [fx, r] of tips) {
      const x = fx * W, z = L / 2 - 0.02, py = y + 0.055 + (v.exhaust === 3 ? 0.015 : 0);
      pipes.push(place(new CylinderGeometry(r, r * 0.94, 0.2, 22, 1, true), x, py, z, Math.PI / 2));
      pipes.push(place(new TorusGeometry(r * 0.96, r * 0.1, 8, 24), x, py, z + 0.1));
      inner.push(place(new CylinderGeometry(r * 0.9, r * 0.9, 0.01, 18), x, py, z + 0.05, Math.PI / 2));
      this.exhausts.push(new Vector3(x, py, z + 0.12));
    }
    this.add(kit, merge(pipes), chrome, false);
    this.add(kit, merge(inner), pipeInner, false);
    this.add(kit, merge(dark), trim, false, true);
    this.chassis.add(kit);
    this.loose.push({ obj: kit, zone: 'rear', seed: 2 });
    void tailY;

    const g = new ConeGeometry(0.062, 1, 16, 6, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);
    this.geometries.push(g);
    for (const p of this.exhausts) {
      const f = new Mesh(g, this.flameMat);
      f.position.copy(p);
      f.visible = false;
      f.layers.set(1);
      this.chassis.add(f);
      this.flames.push(f);
    }
  }

  private buildSpoiler(b: BodyBuilder, v: VisualTuning, height: number, paint: Material, shadows: boolean): void {
    if (v.spoiler === 0) return;
    const { length: L, width } = this.def.dims, W = width / 2, last = b.shape.body[b.shape.body.length - 1], deck = last[4], kit = new Group();
    const dark: BufferGeometry[] = [];
    if (v.spoiler === 1) {
      this.add(kit, place(wing(W * 1.72, 0.24, 0.05, -0.07), 0, deck + 0.012, L / 2 - 0.13, 0.12), paint, shadows, true);
    } else {
      const high = v.spoiler === 3, y = high ? Math.max(height + 0.32, deck + 0.4) : deck + 0.17, z = L / 2 - (high ? 0.1 : 0.2), span = W * (high ? 1.92 : 1.62);
      this.add(kit, place(wing(span, high ? 0.32 : 0.24, 0.035, high ? 0 : -0.05), 0, y, z, 0.1), paint, shadows, true);
      for (const s of [-1, 1]) {
        dark.push(place(new BoxGeometry(0.018, y - deck + 0.06, high ? 0.13 : 0.1), s * span * (high ? 0.27 : 0.4), (y + deck) / 2 - 0.02, z + 0.01, 0.08));
        if (high) dark.push(place(new BoxGeometry(0.012, 0.2, 0.38), (s * span) / 2, y + 0.01, z));
      }
      this.add(kit, merge(dark), trim, shadows, true);
    }
    this.chassis.add(kit);
    this.loose.push({ obj: kit, zone: 'rear', seed: 3 });
  }

  private buildInterior(cabin: { z: number[]; base: number; top: number }, L: number, W: number): void {
    const z = cabin.z[0] * L, list: BufferGeometry[] = [];
    list.push(place(new BoxGeometry(W * 1.52, 0.16, 0.42), 0, cabin.base - 0.05, z + 0.42));
    list.push(clean(place(rounded(0.42, 0.13, 0.3), -W * 0.36, cabin.base + 0.05, z + 0.44)));
    list.push(place(new BoxGeometry(W * 1.6, 0.03, (cabin.z[3] - cabin.z[0]) * L * 0.8), 0, cabin.base - 0.42, ((cabin.z[0] + cabin.z[3]) / 2) * L));
    list.push(place(new BoxGeometry(0.22, 0.3, 0.8), 0, cabin.base - 0.3, z + 0.85));
    for (const s of [-1, 1]) {
      const sz = lerp(cabin.z[1], cabin.z[2], 0.62) * L;
      list.push(clean(place(rounded(0.5, 0.75, 0.16), s * W * 0.36, cabin.base - 0.04, sz, 0.2)));
      list.push(clean(place(rounded(0.26, 0.2, 0.1), s * W * 0.36, cabin.base + 0.3, sz + 0.08)));
    }
    this.add(this.chassis, merge(list), interiorMat, false);
    const dash = this.mat(new MeshBasicMaterial({ color: new Color(0xff9a3c).multiplyScalar(1.6) }));
    const gauges = [-0.09, 0, 0.09].map((x, i) => place(new TorusGeometry(i === 1 ? 0.045 : 0.032, 0.0028, 6, 24, Math.PI * 1.5), -W * 0.36 + x, cabin.base + 0.085, z + 0.585, -0.25, 0, -Math.PI / 4));
    this.add(this.chassis, merge(gauges), dash, false);
    const wheel = merge([new TorusGeometry(0.165, 0.015, 10, 36), place(new BoxGeometry(0.3, 0.03, 0.012), 0, 0, 0), place(new BoxGeometry(0.03, 0.16, 0.012), 0, -0.08, 0), new CylinderGeometry(0.04, 0.04, 0.02, 16).rotateX(Math.PI / 2)]);
    this.add(this.steeringWheel, wheel, trim, false);
    this.steeringWheel.position.set(-W * 0.36, cabin.base - 0.03, z + 0.74);
    this.steeringWheel.rotation.x = -0.35;
    this.chassis.add(this.steeringWheel);
  }

  /** Contact shadow, underglow and cheap light pools; these are what sell the car at night on low settings. */
  private buildGlow(neon: string, headlight: boolean, L: number, W: number, lamp: Quad): void {
    const flat = (w: number, l: number, mat: Material, y: number, z: number) => {
      const m = this.add(this.root, new PlaneGeometry(w, l).rotateX(-Math.PI / 2), this.mat(mat), false);
      m.position.set(0, y, z);
      m.layers.set(1);
      m.renderOrder = 2;
      return m;
    };
    const base = { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
    flat(W * 2.75, L * 1.24, new MeshBasicMaterial({ ...base, map: getShadow(), opacity: 0.85 }), 0.022, 0);
    if (neon) {
      this.neonMat = neonMaterial(neon, W, L / 2);
      flat(W * 2 + NEON_REACH * 2, L + NEON_REACH * 2, this.neonMat, 0.03, 0).renderOrder = 3;
      const tube = this.mat(new MeshBasicMaterial({ color: new Color(neon).multiplyScalar(2.5) }));
      for (const s of [-1, 1]) this.add(this.chassis, place(new CylinderGeometry(0.012, 0.012, L * 0.42, 6), s * (W - 0.16), 0.15, 0, Math.PI / 2), tube, false);
    }
    flat(W * 3, 2.4, (this.rearGlow = new MeshBasicMaterial({ ...base, map: getGlow(), color: 0x2c0406, blending: AdditiveBlending })), 0.026, L / 2 + 0.7).renderOrder = 3;
    if (!headlight) this.beam = flat(7, 15, new MeshBasicMaterial({ ...base, map: getBeam(), color: 0x4a5160, blending: AdditiveBlending }), 0.035, -L / 2 - 7.2);
    if (this.beam) this.beam.renderOrder = 3;
    void lamp;
  }

  /** Copy the interpolated physics pose. */
  pose(p: VehiclePhysics, alpha: number): void {
    this.root.position.lerpVectors(p.prevPosition, p.position, alpha);
    this.root.quaternion.slerpQuaternions(p.prevRotation, p.rotation, alpha);
  }

  update(dt: number, p: VehiclePhysics, braking: boolean, boost: boolean, backfire: boolean): void {
    this.wheels.forEach((w, i) => {
      const s = p.wheels[i];
      w.hub.position.y = damp(w.hub.position.y, w.baseY + s.travel, 30, dt);
      w.hub.rotation.y = i < 2 ? -p.steer : 0;
      w.spin.rotation.x = -s.spin;
    });
    this.steeringWheel.rotation.z = -p.steer * 3.2;
    this.brakeGlow = damp(this.brakeGlow, braking ? 1 : 0, 22, dt);
    this.tail.emissiveIntensity = lerp(1.4, 5.2, this.brakeGlow);
    this.reverse.emissiveIntensity = p.gear < 0 ? 3 : 0;
    this.flame = damp(this.flame, boost ? 1 : 0, boost ? 14 : 9, dt);
    if (backfire) this.flame = Math.max(this.flame, 0.6);
    for (const f of this.flames) {
      f.visible = this.flame > 0.04;
      const k = this.flame * (0.8 + Math.random() * 0.4);
      f.scale.set(0.8 + k * 0.6, 0.8 + k * 0.6, k * 1.05);
    }
    if (this.flame > 0.04) {
      const u = this.flameMat.uniforms;
      u.uColor.value.set(boost ? 0x2f7dff : 0xff7a22);
      u.uPhase.value = Math.random();
    }
    this.rearGlow.color.setRGB(0.025 + this.brakeGlow * 0.075, 0.0012, 0.0018);
    if (boost) { this.rearGlow.color.g += this.flame * 0.05; this.rearGlow.color.b += this.flame * 0.2; }
  }

  setLights(on: boolean): void {
    this.head.emissiveIntensity = on ? 5 : 0.6;
    if (this.spot) this.spot.intensity = on ? HEADLIGHT : 0;
    if (this.beam) this.beam.visible = on;
  }

  pulseNeon(t: number): void {
    if (this.neonMat) this.neonMat.uniforms.uPower.value = 0.85 + Math.sin(t * 2.2) * 0.15;
  }

  /** Push metal in around each impact and mark the paint there. */
  dent(hits: Hit[]): void {
    for (const hit of hits) {
      if (this.dentCount > 60) return;
      this.dentCount++;
      const radius = 0.45 + smoothstep(3, 20, hit.strength) * 0.65, depth = smoothstep(2, 24, hit.strength) * 0.17;
      const c = hit.point.clone();
      c.y = 0.55;
      const inward = new Vector3(-c.x, 0, -c.z).normalize();
      for (const g of this.dentable) {
        const p = g.getAttribute('position') as BufferAttribute, d = g.getAttribute('dent') as BufferAttribute | undefined;
        let touched = false;
        if (!this.straight.has(g)) this.straight.set(g, { position: (p.array as Float32Array).slice(), normal: (g.getAttribute('normal').array as Float32Array).slice() });
        for (let i = 0; i < p.count; i++) {
          const x = p.getX(i), y = p.getY(i), z = p.getZ(i), dist = Math.hypot(x - c.x, (y - c.y) * 0.8, z - c.z);
          if (dist > radius) continue;
          const f = smoothstep(radius, 0, dist), n = 0.65 + 0.5 * noise2(x * 9 + this.dentCount, z * 9 + y * 7), k = depth * f * n;
          // Metal can only fold so far before it would pass through the engine.
          const spent = d ? d.getX(i) : 0, room = 1 - clamp01(spent * 0.75);
          p.setXYZ(i, x + inward.x * k * room, y - k * 0.12 * room, z + inward.z * k * room);
          d?.setX(i, Math.min(1.3, spent + f * (0.25 + depth * 4)));
          touched = true;
        }
        if (touched) {
          p.needsUpdate = true;
          if (d) d.needsUpdate = true;
          g.computeVertexNormals();
        }
      }
    }
  }

  /** Undo every dent. */
  repair(): void {
    for (const [g, was] of this.straight) {
      for (const name of ['position', 'normal'] as const) {
        const a = g.getAttribute(name) as BufferAttribute;
        (a.array as Float32Array).set(was[name]);
        a.needsUpdate = true;
      }
      const d = g.getAttribute('dent') as BufferAttribute | undefined;
      if (d) { (d.array as Float32Array).fill(0); d.needsUpdate = true; }
    }
    this.dentCount = 0;
    this.setLooseness(0, 0);
  }

  /** Let bumpers and wings sag as their end of the car takes damage. */
  setLooseness(front: number, rear: number): void {
    for (const l of this.loose) {
      const k = smoothstep(0.3, 1, l.zone === 'front' ? front : rear), z = (l.zone === 'front' ? -1 : 1) * this.def.dims.length * 0.42;
      const side = l.seed % 2 ? 1 : -1;
      l.obj.rotation.z = k * 0.09 * side;
      l.obj.position.y = -k * 0.035 - Math.sin(l.obj.rotation.z) * 0.2;
      l.obj.rotation.x = 0;
      l.obj.position.z = k * 0.02 * Math.sign(z);
    }
  }

  /** The dent attribute is only allocated for meshes that use the paint shader. */
  static prepare(model: VehicleModel): VehicleModel {
    for (const g of model.dentable) g.setAttribute('dent', new BufferAttribute(new Float32Array(g.getAttribute('position').count), 1));
    return model;
  }

  dispose(): void {
    this.root.removeFromParent();
    this.geometries.forEach((g) => g.dispose());
    this.own.forEach((m) => { if (!shared.has(m)) m.dispose(); });
    this.spot?.dispose();
  }
}
