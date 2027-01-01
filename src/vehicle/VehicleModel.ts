import {
  AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CapsuleGeometry, Color, ConeGeometry, CylinderGeometry, DoubleSide,
  Group, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, PlaneGeometry, ShaderChunk, ShaderMaterial, SpotLight, Object3D, TorusGeometry, Vector2, Vector3,
} from 'three';
import type { Material } from 'three';
import { clamp01, damp, lerp, noise2, smoothstep } from '../core/math';
import type { CarDef, VisualTuning } from '../core/types';
import type { Hit } from '../race/DamageSystem';
import { merge, mirrorX, place } from './geometry';
import { inkMaterial, SKETCH_GLSL, sketchUniforms } from './sketch';
import { wheelGeometry } from './wheels';
import { noiseTexture } from '../track/materials';
import { sedanBody } from './sedan/cache';
import type { SedanBody } from './sedan/SedanBody';
import { sedanInterior } from './sedan/interior';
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
const shadeMat = new MeshBasicMaterial();
const simpleDark = new MeshStandardMaterial({ color: 0x0b0d11, roughness: 0.35, side: DoubleSide }), simpleRim = new MeshStandardMaterial({ color: 0x8d949d, roughness: 0.4, metalness: 0.6 });
const wellMat = new MeshBasicMaterial({ color: 0x020203, side: DoubleSide });
/** Size of the picture being drawn, px. */
const picture = { value: new Vector2(1, 1) };
/**
 * The panels are flat triangles a few centimetres wide, and where the body is hollow they stand up to a centimetre proud of
 * the true surface that lines are laid on. Drawing those lines a little nearer, along the line of sight, keeps them in view.
 */
const NEARER = 'mvPosition.xyz *= 1. - min(.02 / length(mvPosition.xyz), .2);\ngl_Position = projectionMatrix * mvPosition;';
const onPanel = <T extends Material>(m: T): T => {
  m.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>\n${NEARER}`); };
  return m;
};
/** Shut lines. One thinner than a pixel would break up into dashes, so it stays a pixel wide and turns fainter instead. */
const seamMaterial = (width: number, cut: boolean): MeshBasicMaterial => {
const m = new MeshBasicMaterial({ color: 0x0a0a0e, transparent: true, depthWrite: false });
m.customProgramCacheKey = () => `seam ${width} ${cut}`;
m.onBeforeCompile = (s) => {
  s.uniforms.uPicture = picture;
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform vec2 uPicture; varying float vInk;')
    .replace('#include <project_vertex>', `#include <project_vertex>
      ${NEARER}
      vInk = 1.;
      vec4 mid = projectionMatrix * (mvPosition - vec4(mat3(modelViewMatrix) * normal * ${(width / 2).toFixed(5)}, 0.));
      vec2 across = (gl_Position.xy / gl_Position.w - mid.xy / mid.w) * uPicture * .5;
      float half_ = length(across);
      if (dot(normal, normal) > .5 && half_ > 1e-5 && half_ < .75) {
        gl_Position.xy += across * (.75 / half_ - 1.) / (uPicture * .5) * gl_Position.w;
        vInk = pow(half_ / .75, .6);
      }
      // Close by, a gap that is really cut into the panel shows itself.
      ${cut ? 'vInk *= 1. - smoothstep(1.5, 3., half_);' : ''}`);
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vInk;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vInk;');
};
return m;
};
const seamMat = seamMaterial(0.0065, false), cutSeamMat = seamMaterial(0.0045, true);
const interiorMat = new MeshStandardMaterial({ color: 0x15161b, roughness: 0.85, side: DoubleSide });
const glossMat = new MeshPhysicalMaterial({ color: 0x07080a, roughness: 0.16, clearcoat: 0.6, side: DoubleSide });
const cavityMat = new MeshStandardMaterial({ color: 0x08090b, roughness: 1, metalness: 0, envMapIntensity: 0.3, side: DoubleSide });
const pipeInner = new MeshBasicMaterial({ color: 0x050302 });
const shared = new Set<Material>([trim, tyreMat, chrome, discMat, wellMat, seamMat, cutSeamMat, interiorMat, pipeInner, glossMat, cavityMat, simpleDark, simpleRim]);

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

export interface ModelOptions { headlight: boolean; shadows: boolean; interior: boolean;
  /** Race traffic: also build a simple body, for the wet mirror and for when the car is far away. */
  lod?: boolean;
  /** Rain on the paint: smoother and shinier, the same colour. */
  wet?: boolean }
/** Simple bodies are drawn on this layer when only the mirror should see them. */
export const MIRROR_ONLY = 2;
/** What the tuning parts and cameras need to know about a body, whichever way it was built. */
interface Kit {
  paint: Material;
  chinY: number; rearChinY: number;
  eye: Vector3; hood: Vector3;
  spoiler(kind: number): { paint: BufferGeometry; dark: BufferGeometry | null };
  tailZ(x: number, y: number): number;
  port(x: number, y: number, r: number): BufferGeometry;
  axleZ(front: boolean): number;
  lip(axis: 'front' | 'rear', y: number, halfWidth: number, out: number, thick: number, inset?: number): BufferGeometry;
}
const steeringWheelGeometry = () => merge([new TorusGeometry(0.165, 0.015, 10, 36), place(new BoxGeometry(0.3, 0.03, 0.012), 0, 0, 0), place(new BoxGeometry(0.03, 0.16, 0.012), 0, -0.08, 0), new CylinderGeometry(0.04, 0.04, 0.02, 16).rotateX(Math.PI / 2)]);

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
  private readonly detail: Mesh[] = [];
  private readonly simple: Mesh[] = [];
  private far: boolean | null = null;
  private readonly loose: { obj: Group; zone: 'front' | 'rear'; seed: number }[] = [];
  private readonly dentable: BufferGeometry[] = [];
  /** Its normals say which way a line is wide, so a dent must not work them out again. */
  private seams: BufferGeometry | null = null;
  private readonly flames: Mesh[] = [];
  private readonly tail: MeshStandardMaterial;
  private readonly head: MeshStandardMaterial;
  private readonly reverse: MeshStandardMaterial;
  private neonMat: ShaderMaterial | null = null;
  private readonly flameMat: ShaderMaterial;
  private paint!: Material;
  private readonly ink: ShaderMaterial;
  /** Light the tail throws on the road: red, brighter under braking, blue with nitro. */
  private rearGlow!: MeshBasicMaterial;
  private readonly steeringWheel = new Group();
  private wet = false;
  private flame = 0;
  private brakeGlow = 0;
  private dentCount = 0;
  /** Shape of the panels before the first dent. */
  private readonly straight = new Map<BufferGeometry, { position: Float32Array; normal: Float32Array }>();
  readonly spot: SpotLight | null = null;
  /** Painted light on the road, for cars without a real headlight. */
  private beam: Mesh | null = null;

  constructor(readonly def: CarDef, visual: VisualTuning, options: ModelOptions) {
    const { dims } = def, W = dims.width / 2, L = dims.length;
    this.wet = !!options.wet;
    this.flameMat = this.mat(flameMaterial());
    this.ink = this.mat(inkMaterial(visual.body));
    const drop = (visual.lowering - 0.3) * 0.075;
    this.chassis.position.y = -drop;
    this.root.add(this.chassis);

    const glass = this.mat(new MeshPhysicalMaterial({
      color: new Color(0x0a0f16).lerp(new Color(0x020203), visual.tint), roughness: 0.04, metalness: 0.1, transparent: true,
      opacity: lerp(0.42, 0.97, visual.tint), envMapIntensity: 1.5, side: DoubleSide, depthWrite: visual.tint > 0.9,
    }));
    this.head = this.mat(new MeshStandardMaterial({ color: 0xffffff, emissive: 0xdfeaff, emissiveIntensity: 5, roughness: 0.2 }));
    this.tail = this.mat(new MeshStandardMaterial({ color: 0x3a0206, emissive: 0xff1420, emissiveIntensity: 1.4, roughness: 0.25 }));
    this.reverse = this.mat(new MeshStandardMaterial({ color: 0x9a9da3, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.3 }));

    const kit = this.buildBody(visual, glass, options);
    this.buildSpoiler(kit, visual, options.shadows);
    this.buildWheels(kit, visual, options.shadows, options.interior);
    this.buildGlow(visual.neon, options.headlight, L, W);
    if (options.headlight) {
      // Just ahead of the nose, so that it never lights the car's own bonnet.
      this.spot = new SpotLight(0xe6eeff, HEADLIGHT, 130, 0.52, 0.8, HEADLIGHT_DECAY);
      this.spot.position.set(0, 0.72, -L / 2 - 0.08);
      const target = new Object3D();
      target.position.set(0, -0.25, -L / 2 - 16);
      this.chassis.add(this.spot, target);
      this.spot.target = target;
    }
    if (options.lod) { this.buildSimple(kit, options.shadows); this.setDistance(0); }
    this.eye = kit.eye;
    this.hood = kit.hood;
  }

  /** One carved surface with its openings filled, see `sedan/`. */
  private buildBody(visual: VisualTuning, glass: Material, options: ModelOptions): Kit {
    const { dims } = this.def, body = sedanBody(this.def.id, dims, options.interior ? 'player' : 'rival'), { parts, d } = body, L = dims.length, W = dims.width / 2;
    const paint = (this.paint = this.paintMaterial(visual.body)), copy = (g: BufferGeometry) => g.clone();
    const clear = this.mat(new MeshPhysicalMaterial({ color: 0xdfe8f2, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.2, envMapIntensity: 1.8, depthWrite: false }));
    const ruby = this.mat(new MeshPhysicalMaterial({ color: 0x7a0a12, roughness: 0.08, transparent: true, opacity: 0.55, envMapIntensity: 1.4, depthWrite: false }));
    this.add(this.chassis, copy(parts.paint), paint, options.shadows, true);
    this.add(this.chassis, copy(body.painted), paint, false, true);
    this.add(this.chassis, copy(parts.glass), glass, false, true);
    this.add(this.chassis, copy(parts.cavity), cavityMat, false, true);
    this.add(this.chassis, copy(parts.lens), clear, false, true).renderOrder = 1;
    this.add(this.chassis, copy(parts.tailLens), ruby, false, true).renderOrder = 1;
    this.add(this.chassis, copy(parts.head), this.head, false, true);
    this.add(this.chassis, copy(parts.tail), this.tail, false, true);
    this.add(this.chassis, copy(parts.reverse), this.reverse, false, true);
    const seams = this.add(this.chassis, (this.seams = copy(parts.seams)), body.cut ? cutSeamMat : seamMat, false, true);
    seams.onBeforeRender = (r) => { const t = r.getRenderTarget(); if (t) picture.value.set(t.width, t.height); else r.getDrawingBufferSize(picture.value); };
    this.add(this.chassis, copy(parts.gloss), glossMat, false, true);
    this.add(this.chassis, copy(parts.chrome), chrome, false, true);
    if (parts.stripes) this.add(this.chassis, copy(parts.stripes), this.mat(onPanel(new MeshStandardMaterial({ color: 0xf1efe8, roughness: 0.3 }))), false, true);
    this.add(this.chassis, copy(parts.plate), this.mat(new MeshStandardMaterial({ color: 0xe8e6da, emissive: 0xb9c4c0, emissiveIntensity: 0.25, roughness: 0.5 })), false, true);
    const cowl = d.cabin.roof[1][0] * L, belt = body.surface.beltY(0), roofY = d.cabin.roof[3][1];
    const kit: Kit = {
      paint, chinY: body.chinY, rearChinY: body.rearChinY, axleZ: (f) => body.axleZ(f), lip: (...a) => body.lip(...a), spoiler: (k) => body.spoiler(k), tailZ: (x, y) => body.tailZ(x, y), port: (...a) => body.port(...a),
      eye: new Vector3(-W * 0.38, roofY - 0.21, d.windows.from * L + 0.62), hood: new Vector3(0, belt + 0.2, cowl - 0.05),
    };
    this.add(this.chassis, copy(parts.trim), trim, false, true);
    this.buildFrontKit(kit, visual);
    this.buildRearKit(kit, visual, options.shadows);
    if (this.def.stripped) this.buildStripKit(body, options.shadows);
    if (options.interior) {
      const room = sedanInterior(body);
      // The cabin dents with the doors, or the metal would be pushed in past it.
      room.dark.name = room.seats.name = 'cabin';
      this.add(this.chassis, room.dark, interiorMat, false, true);
      this.add(this.chassis, room.seats, this.mat(new MeshStandardMaterial({ color: d.seat, roughness: 0.75, side: DoubleSide })), false, true);
      this.add(this.chassis, room.dials, this.mat(new MeshBasicMaterial({ color: new Color(0xff9a3c).multiplyScalar(1.6) })), false);
      this.add(this.steeringWheel, steeringWheelGeometry(), trim, false);
      this.steeringWheel.position.copy(room.wheel);
      this.steeringWheel.rotation.x = -0.35;
      this.chassis.add(this.steeringWheel);
    }
    return kit;
  }

  private buildWheels(b: Kit, visual: VisualTuning, shadows: boolean, fine: boolean): void {
    const { dims } = this.def, W = dims.width / 2;
    const sizes = [dims.frontWheelWidth ?? dims.wheelWidth, dims.wheelWidth], sets = sizes.map((w, i) => (i && w === sizes[0] ? null : wheelGeometry(dims.wheelRadius, w, visual.rim, fine)));
    const rimMat = this.mat(new MeshStandardMaterial({ color: visual.rimColor, roughness: 0.24, metalness: 0.9 }));
    const caliperMat = this.mat(new MeshStandardMaterial({ color: 0xd8232a, roughness: 0.4 }));
    for (const front of [true, false]) {
      const width = sizes[front ? 0 : 1], parts = (!front && sets[1]) || sets[0]!;
      for (const s of [-1, 1]) {
        const hub = new Group(), spin = new Group();
        const flip = (g: BufferGeometry) => (s < 0 ? mirrorX(g) : g);
        this.add(spin, flip(parts.tyre), tyreMat, shadows);
        this.add(spin, flip(parts.rim), rimMat, false);
        this.add(spin, flip(parts.dark), trim, false);
        this.add(spin, flip(parts.disc), discMat, false);
        this.add(hub, flip(parts.caliper), caliperMat, false);
        hub.add(spin);
        hub.position.set(s * (W - width / 2 - 0.012 - (front && dims.frontWheelWidth ? 0.05 : 0)), dims.wheelRadius, b.axleZ(front));
        // Camber follows ride height, as it does on a real lowered car.
        hub.rotation.z = s * lerp(0.0, 0.055, visual.lowering);
        this.root.add(hub);
        this.wheels.push({ hub, spin, baseY: dims.wheelRadius });
      }
    }
  }

  /** A few thousand triangles with the same silhouette, paint and lamps. */
  private buildSimple(kit: Kit, shadows: boolean): void {
    const { dims } = this.def, W = dims.width / 2, wheels: BufferGeometry[] = [], rims: BufferGeometry[] = [], dark: BufferGeometry[] = [];
    const { parts, painted } = sedanBody(this.def.id, dims, 'far');
    dark.push(parts.glass, parts.trim, parts.gloss, parts.cavity);
    for (const front of [true, false]) for (const s of [-1, 1]) {
      const width = (front && dims.frontWheelWidth) || dims.wheelWidth;
      const at = (r: number, w: number, out: number) => place(new CylinderGeometry(r, r, w, 18), s * (W - width / 2 - 0.012 + out), dims.wheelRadius - this.chassis.position.y, kit.axleZ(front), 0, 0, Math.PI / 2);
      wheels.push(at(dims.wheelRadius, width * 0.94, 0)); rims.push(at(dims.wheelRadius * 0.66, width, 0));
    }
    if (shadows) this.buildShade([parts.paint, painted, parts.glass, ...wheels]);
    const from = this.detail.length;
    this.add(this.chassis, merge([parts.paint, painted]), this.paint, false);
    this.add(this.chassis, merge([...dark, ...wheels]), simpleDark, false); this.add(this.chassis, merge(rims), simpleRim, false);
    this.add(this.chassis, parts.head.clone(), this.head, false); this.add(this.chassis, parts.tail.clone(), this.tail, false);
    this.simple.push(...this.detail.splice(from).filter((m) => { if (m.material !== this.ink) return true; m.removeFromParent(); return false; }));
  }

  /** One plain shape casts the shadow for the whole car: its outline is the same, for a tenth of the triangles. */
  private buildShade(parts: BufferGeometry[]): void {
    const g = merge(parts), mesh = new Mesh(g, shadeMat);
    // Spoilers and other light parts go on casting their own.
    for (const m of this.detail) if ((m.geometry.index ?? m.geometry.getAttribute('position')).count > 6000) m.castShadow = false;
    // Empty except while the shadow map is being drawn.
    g.setDrawRange(0, 0);
    mesh.onBeforeShadow = () => g.setDrawRange(0, Infinity);
    mesh.onAfterShadow = () => g.setDrawRange(0, 0);
    mesh.castShadow = true;
    this.chassis.add(mesh);
    this.geometries.push(g);
  }

  /** Swap to the simple body a little way off. The mirror always gets the simple one. */
  setDistance(metres: number): void {
    if (!this.simple.length) return;
    const far = metres > (this.far ? 20 : 24);
    if (far === this.far) return;
    this.far = far;
    for (const m of this.detail) if (far) m.layers.disableAll(); else m.layers.set(1);
    for (const m of this.simple) m.layers.set(far ? 0 : MIRROR_ONLY);
  }

  private mat<T extends Material>(m: T): T { this.own.push(m); return m; }

  private add(parent: Object3D, g: BufferGeometry, m: Material, shadow: boolean, dent = false): Mesh {
    const mesh = new Mesh(g, m);
    mesh.castShadow = shadow;
    mesh.receiveShadow = false;
    parent.add(mesh);
    this.detail.push(mesh);
    this.geometries.push(g);
    if (dent) this.dentable.push(g);
    if (this.ink && m === this.paint) {
      const line = new Mesh(g, this.ink);
      line.castShadow = line.receiveShadow = false;
      mesh.add(line);
      this.detail.push(line);
    }
    return mesh;
  }

  private paintMaterial(color: string): MeshPhysicalMaterial {
    const m = this.mat(new MeshPhysicalMaterial({
      color, metalness: 0.22, roughness: this.wet ? 0.34 : 0.42, clearcoat: 1, clearcoatRoughness: this.wet ? 0.045 : 0.09, envMapIntensity: this.wet ? 1.6 : 1.35, side: DoubleSide,
    }));
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, sketchUniforms());
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float dent;\nvarying vec3 vObj;\nvarying vec3 vObjN;\nvarying vec3 vWorldN;\nvarying vec3 vWorldV;\nvarying float vDent;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = position;\nvObjN = normal;\nvDent = dent;')
        .replace('#include <fog_vertex>', '#include <fog_vertex>\nvWorldN = mat3(modelMatrix) * objectNormal;\nvWorldV = (modelMatrix * vec4(transformed, 1.)).xyz - cameraPosition;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vObj; varying float vDent; varying vec3 vObjN, vWorldN, vWorldV;
        ${SKETCH_GLSL}
        float h31(vec3 p){ p = fract(p * vec3(.1031,.1030,.0973)); p += dot(p, p.yzx + 33.33); return fract((p.x+p.y)*p.z); }
        float scratch(vec3 p){ vec3 q = vec3(p.x*9., p.y*70. + p.z*14., p.z*5.); return step(.72, h31(floor(q))) ; }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
        float worn = clamp(vDent * 1.3, 0., 1.) * scratch(vObj);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.19,.185,.18), worn * .85);
        diffuseColor.rgb *= 1. - clamp(vDent, 0., 1.) * .35;
        vec3 wn = normalize(vWorldN), wv = normalize(vWorldV);
        float turn = clamp(-dot(wn, wv), 0., 1.), wob = texture2D(tNoise, vObj.zy * vec2(.35, .8) + vObj.x * .2).r - .5;
        // Marker rendering: the ground is reflected dark up to a crisp horizon, the sky pale above it.
        float up = reflect(wv, wn).y + wob * .07, horizon = smoothstep(-.035, .03, up);
        float marker = mix(.72 + .16 * smoothstep(-.1, -.9, up), 1.08 + .2 * smoothstep(.5, 0., up), horizon);
        // Strokes of the marker itself, laid along the panel.
        marker *= 1. + (texture2D(tNoise, vec2(vObj.z * .22 + vObj.x * .1, vObj.y * 1.9 + vObj.x * 1.3)).r - .5) * .16;
        diffuseColor.rgb = pow(diffuseColor.rgb, vec3(mix(1.12, .94, horizon))) * marker;
        // Pencil in the shade and where the panel turns away.
        float shade = clamp(.62 - wn.y * .55 - turn * .25, 0., 1.);
        float pencil = hatch(vObj, vObjN, 34.) * smoothstep(.12, .75, shade);
        diffuseColor.rgb *= 1. - .3 * pencil;
        diffuseColor.rgb *= mix(.55, 1., smoothstep(.02, .3, turn));
        if (!gl_FrontFacing) diffuseColor.rgb = vec3(.018, .018, .022);`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .8, max(worn, vDent * .4));\nif (!gl_FrontFacing) roughnessFactor = 1.;')
        .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat *= (1. - max(worn, vDent * .5)) * (gl_FrontFacing ? 1. : 0.);')
        // Lamp glints on clearcoat are near-infinite; cap them so bloom stays a glow, not a flash.
        .replace('#include <opaque_fragment>', 'outgoingLight = steps(min(outgoingLight, vec3(1.6)), 7., .7) * (1. - .16 * pencil);\n#include <opaque_fragment>');
    };
    return m;
  }

  private buildFrontKit(b: Kit, v: VisualTuning): void {
    const W = this.def.dims.width / 2, y = b.chinY, kit = new Group();
    if (v.frontBumper === 0) return;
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

  private buildRearKit(b: Kit, v: VisualTuning, shadows: boolean): void {
    const { width, length: L } = this.def.dims, W = width / 2, y = b.rearChinY, kit = new Group(), { paint } = b;
    const dark: BufferGeometry[] = [];
    if (v.rearBumper === 1) this.add(kit, b.lip('rear', y + 0.02, W * 0.84, 0.05, 0.07), paint, shadows, true);
    if (v.rearBumper === 2) {
      dark.push(b.lip('rear', y - 0.02, W * 0.74, 0.12, 0.02, 0.3));
      for (let i = -3; i <= 3; i++) dark.push(place(new BoxGeometry(0.012, 0.12, 0.34), i * W * 0.2, y - 0.02, L / 2 - 0.02, 0.12));
    }
    const tips: [number, number][] = ([[[0.52, 0.045]], [[-0.52, 0.045], [0.52, 0.045]], [[-0.6, 0.038], [-0.48, 0.038], [0.48, 0.038], [0.6, 0.038]], [[0.5, 0.075]]] as [number, number][][])[v.exhaust];
    const pipes: BufferGeometry[] = [], inner: BufferGeometry[] = [], ports: BufferGeometry[] = [];
    for (const [fx, r] of tips) {
      const x = fx * W, port = r * 1.28, py = y + port + 0.02, z = b.tailZ(x, py) - 0.05;
      ports.push(b.port(x, py, port));
      pipes.push(place(new CylinderGeometry(r, r * 0.94, 0.2, 22, 1, true), x, py, z, Math.PI / 2));
      pipes.push(place(new TorusGeometry(r * 0.96, r * 0.1, 8, 24), x, py, z + 0.1));
      inner.push(place(new CylinderGeometry(r * 0.9, r * 0.9, 0.01, 18), x, py, z + 0.05, Math.PI / 2));
      this.exhausts.push(new Vector3(x, py, z + 0.12));
    }
    this.add(kit, merge(pipes), chrome, false);
    this.add(kit, merge(inner), pipeInner, false);
    this.add(kit, merge(ports), glossMat, false, true);
    if (dark.length) this.add(kit, merge(dark), trim, false, true);
    this.chassis.add(kit);
    this.loose.push({ obj: kit, zone: 'rear', seed: 2 });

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

  /** What a strip car wears: supercharger with its intake hat, parachute pack and wheelie bars. */
  private buildStripKit(body: SedanBody, shadows: boolean): void {
    const L = this.def.dims.length, z = -0.235 * L, y = body.surface.topY(z) - 0.03, metal: BufferGeometry[] = [], dark: BufferGeometry[] = [], red: BufferGeometry[] = [];
    // Rotor case, ribbed across, with the drive pulleys and belt in front of it.
    dark.push(place(new BoxGeometry(0.44, 0.06, 0.62), 0, y + 0.02, z));
    metal.push(place(new BoxGeometry(0.3, 0.15, 0.48), 0, y + 0.115, z));
    for (let i = 0; i < 9; i++) metal.push(place(new BoxGeometry(0.325, 0.13, 0.014), 0, y + 0.118, z - 0.2 + i * 0.05));
    for (const [py, r] of [[0.1, 0.07], [-0.02, 0.05]]) metal.push(place(new CylinderGeometry(r, r, 0.07, 24), 0, y + py, z - 0.3, Math.PI / 2));
    dark.push(place(new BoxGeometry(0.135, 0.15, 0.05), 0, y + 0.045, z - 0.3));
    // Intake hat: a wedge with three round butterflies facing the wind.
    metal.push(place(new BoxGeometry(0.34, 0.03, 0.42), 0, y + 0.205, z), place(new CylinderGeometry(0.17, 0.2, 0.36, 4, 1).rotateY(Math.PI / 4).rotateX(-Math.PI / 2).scale(1.25, 0.5, 1), 0, y + 0.285, z));
    for (const x of [-0.115, 0, 0.115]) {
      metal.push(place(new TorusGeometry(0.05, 0.009, 8, 22), x, y + 0.285, z - 0.19));
      red.push(place(new CylinderGeometry(0.047, 0.047, 0.006, 20), x, y + 0.285, z - 0.186, Math.PI / 2 - 0.25));
    }
    // Parachute in its bag, hung on the tail, and the release cable.
    // Outboard of the plate and under the lamp, so that it hides neither.
    const tx = 0.62, ty = 0.61, tz = body.tailZ(tx, ty);
    red.push(place(new CapsuleGeometry(0.068, 0.1, 6, 16), tx, ty, tz + 0.1, Math.PI / 2));
    dark.push(place(new BoxGeometry(0.16, 0.16, 0.06), tx, ty, tz), place(new TorusGeometry(0.07, 0.007, 6, 20), tx, ty, tz + 0.08), place(new TorusGeometry(0.07, 0.007, 6, 20), tx, ty, tz + 0.135));
    // Wheelie bars: two long struts each side, meeting at the axle that carries the small wheels.
    const back = L / 2, low = 0.12;
    for (const s of [-1, 1]) {
      const strut = (y0: number, y1: number) => { const len = Math.hypot(0.95, y1 - y0); return place(new CylinderGeometry(0.014, 0.014, len, 10), s * 0.27, (y0 + y1) / 2, back + 0.225, Math.PI / 2 + Math.atan2(y0 - y1, 0.95)); };
      metal.push(strut(0.27, low), strut(0.42, low));
      dark.push(place(new CylinderGeometry(0.06, 0.06, 0.035, 20), s * 0.305, low, back + 0.7, 0, 0, Math.PI / 2));
      metal.push(place(new CylinderGeometry(0.026, 0.026, 0.045, 16), s * 0.305, low, back + 0.7, 0, 0, Math.PI / 2));
    }
    metal.push(place(new CylinderGeometry(0.012, 0.012, 0.66, 10), 0, low, back + 0.7, 0, 0, Math.PI / 2));
    this.add(this.chassis, merge(metal), chrome, shadows);
    this.add(this.chassis, merge(dark), trim, shadows);
    this.add(this.chassis, merge(red), this.mat(new MeshStandardMaterial({ color: 0xb3161c, roughness: 0.6 })), shadows);
  }

  private buildSpoiler(b: Kit, v: VisualTuning, shadows: boolean): void {
    if (v.spoiler === 0) return;
    const kit = new Group(), own = b.spoiler(v.spoiler);
    this.add(kit, own.paint, b.paint, shadows, true);
    if (own.dark) this.add(kit, own.dark, trim, shadows, true);
    this.chassis.add(kit);
    this.loose.push({ obj: kit, zone: 'rear', seed: 3 });
  }

  /** Contact shadow, underglow and cheap light pools; these are what sell the car at night on low settings. */
  private buildGlow(neon: string, headlight: boolean, L: number, W: number): void {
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

  /** Turn the wheels as if the car had moved this far, m. */
  roll(distance: number): void { for (const w of this.wheels) w.spin.rotation.x = distance / this.def.dims.wheelRadius; }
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
          const f = smoothstep(radius, 0, dist), n = 0.65 + 0.5 * (g.name === 'cabin' ? 1 : noise2(x * 9 + this.dentCount, z * 9 + y * 7)), k = depth * f * n;
          // The cabin gives way as far as the deepest crease, so that none reaches it. Metal can only fold so far before it would pass through the engine.
          const spent = d ? d.getX(i) : 0, room = 1 - clamp01(spent * 0.75);
          p.setXYZ(i, x + inward.x * k * room, y - k * 0.12 * room, z + inward.z * k * room);
          d?.setX(i, Math.min(1.3, spent + f * (0.25 + depth * 4)));
          touched = true;
        }
        if (touched) {
          p.needsUpdate = true;
          if (d) d.needsUpdate = true;
          if (g !== this.seams) g.computeVertexNormals();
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
