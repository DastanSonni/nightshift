import { BufferAttribute, BufferGeometry, Color, Group, Mesh, MeshBasicMaterial, Quaternion, Scene, ShaderMaterial, UniformsLib, UniformsUtils, Vector3 } from 'three';
import { damp, smoothstep } from '../core/math';
import type { CarId } from '../core/types';
import { CARS } from '../data/cars';
import { defaultVisual } from '../data/parts';
import { VehicleModel } from '../vehicle/VehicleModel';

const COLOR = new Color(0x8fe9ff);

/** The whole car as one mesh: a ghost needs neither paint nor moving parts. */
function silhouette(car: CarId): BufferGeometry {
  const model = new VehicleModel(CARS[car], defaultVisual(car), { headlight: false, shadows: false, interior: false }), parts: BufferGeometry[] = [];
  model.root.updateMatrixWorld(true);
  model.root.traverse((o) => {
    const m = o as Mesh;
    // Layer 1 holds light pools and shadows; flames are hidden until nitro flows.
    if (!m.isMesh || !m.visible || !m.layers.isEnabled(0)) return;
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    parts.push(g.applyMatrix4(m.matrixWorld));
  });
  const count = parts.reduce((n, g) => n + g.getAttribute('position').count, 0), out = new BufferGeometry();
  for (const name of ['position', 'normal']) {
    const all = new Float32Array(count * 3);
    let at = 0;
    for (const g of parts) { const a = g.getAttribute(name).array as Float32Array; all.set(a, at); at += a.length; }
    out.setAttribute(name, new BufferAttribute(all, 3));
  }
  parts.forEach((g) => g.dispose());
  model.dispose();
  return out;
}

/** Translucent cars, built once per model and shown one at a time. */
export class GhostModel {
  private readonly group = new Group();
  private readonly shells = new Map<CarId, BufferGeometry>();
  private readonly look = new ShaderMaterial({
    transparent: true, depthWrite: false, fog: true,
    uniforms: UniformsUtils.merge([UniformsLib.fog, { uColor: { value: COLOR }, uAlpha: { value: 0 } }]),
    vertexShader: /* glsl */ `
      #include <fog_pars_vertex>
      varying vec3 vN, vV;
      void main(){ vec4 mvPosition = modelViewMatrix * vec4(position, 1.); vN = normalMatrix * normal; vV = -mvPosition.xyz; gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      uniform vec3 uColor; uniform float uAlpha; varying vec3 vN, vV;
      void main(){ float rim = pow(1. - abs(dot(normalize(vN), normalize(vV))), 1.6); gl_FragColor = vec4(uColor * (.35 + rim * .75), uAlpha * (.3 + .6 * rim));
        #include <fog_fragment>
      }`,
  });
  /** Fills depth first, so the far side and the inside of the car do not show through. */
  private readonly mask = new MeshBasicMaterial({ colorWrite: false, transparent: true });
  private readonly solid = new Mesh(new BufferGeometry(), this.mask);
  private readonly glass = new Mesh(new BufferGeometry(), this.look);
  private alpha = 0;

  constructor(scene: Scene) {
    this.solid.renderOrder = 6;
    this.glass.renderOrder = 7;
    this.group.add(this.solid, this.glass);
    // Layer 1 keeps it out of the wet-road mirror.
    for (const m of [this.solid, this.glass]) m.layers.set(1);
    this.group.visible = false;
    scene.add(this.group);
  }

  /** Build a car ahead of time, so that it does not cost a frame during the race. */
  prepare(car: CarId): BufferGeometry {
    let g = this.shells.get(car);
    if (!g) this.shells.set(car, (g = silhouette(car)));
    if (!this.solid.geometry.getAttribute('position')) this.solid.geometry = this.glass.geometry = g;
    return g;
  }

  /** @param on whether the ghost is on the road  @param player it fades where it would cover the player's car */
  update(dt: number, on: boolean, car: CarId | null, position: Vector3, rotation: Quaternion, player: Vector3): void {
    const near = on ? smoothstep(2.5, 8, position.distanceTo(player)) : 0;
    this.alpha = near === 0 && !this.group.visible ? 0 : damp(this.alpha, near, 8, dt);
    this.group.visible = this.alpha > 0.02;
    this.look.uniforms.uAlpha.value = this.alpha;
    if (!on || !car) return;
    this.solid.geometry = this.glass.geometry = this.prepare(car);
    this.group.position.copy(position);
    this.group.quaternion.copy(rotation);
  }

  hide(): void { this.alpha = 0; this.group.visible = false; }

  dispose(): void {
    this.group.removeFromParent();
    this.shells.forEach((g) => g.dispose());
    this.look.dispose();
    this.mask.dispose();
  }
}
