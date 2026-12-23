import {
  BoxGeometry, CanvasTexture, Color, CylinderGeometry, Fog, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PerspectiveCamera, PlaneGeometry,
  RepeatWrapping, RingGeometry, Scene, SpotLight, SRGBColorSpace, Vector3,
} from 'three';
import { clamp, damp, rng } from '../core/math';
import type { SceneManager } from '../core/SceneManager';
import type { CarId, VisualTuning } from '../core/types';
import { CARS } from '../data/cars';
import { MIRROR_GLSL } from '../fx/WetReflection';
import { merge, place } from '../vehicle/BodyBuilder';
import { VehicleModel } from '../vehicle/VehicleModel';

/** Lamp power for a mid-grey car. */
const KEY = 50, RIM = 42, FILL = 9;

export type GarageView = 'menu' | 'tune' | 'select';

/** The workshop: a turntable, light tubes and a polished floor. Used by the menu, car select and garage. */
export class GarageScene {
  readonly scene = new Scene();
  private model: VehicleModel | null = null;
  private readonly table = new Group();
  private angle = 0.7;
  private readonly orbit = { azimuth: 0.7, height: 1.25, radius: 6.4, shiftX: 0 };
  private view: GarageView = 'menu';
  private drag = 0;
  private dragY = 0;
  private time = 0;
  private readonly key: SpotLight;
  private readonly rim: SpotLight;
  private readonly fill = new SpotLight(0xdfe8ff, FILL, 18, 0.75, 1, 1.4);
  private reveal = 0;

  constructor(private readonly stage: SceneManager) {
    const s = this.scene;
    s.background = new Color(0x05070d);
    s.fog = new Fog(0x05070d, 14, 34);
    s.environment = stage.environment('garage');
    s.environmentIntensity = 1.05;
    this.buildRoom();
    s.add(this.table);
    const key = this.key = new SpotLight(0xfff0dc, KEY, 20, 0.62, 0.8, 1.7);
    key.position.set(3.2, 6.4, -3.4);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.bias = -0.0004;
    const rim = this.rim = new SpotLight(0x86a6ff, RIM, 20, 0.7, 0.9, 1.7);
    rim.position.set(-4.4, 4.6, 4.6);
    // A wide soft fill from the viewer's side keeps the lines of the near flank readable.
    this.fill.position.set(0, 3.4, 6);
    s.add(key, key.target, rim, rim.target, this.fill, this.fill.target);
  }

  private buildRoom(): void {
    const s = this.scene, random = rng(21);
    const floor = new MeshStandardMaterial({ color: 0x17191f, roughness: 0.5, metalness: 0.1 });
    floor.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.stage.mirror.uniforms);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <project_vertex>', '#include <project_vertex>\nvW = (modelMatrix * vec4(transformed, 1.)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vW;\n${MIRROR_GLSL}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec2 tile = abs(fract(vW.xz / 2.4) - .5); float seam = smoothstep(.494, .498, max(tile.x, tile.y));
          diffuseColor.rgb *= 1. - seam * .6;`)
        .replace('#include <opaque_fragment>', `
          if (uMirrorOn > .5) { float f = .16 + .5 * pow(1. - clamp(dot(normalize(vViewPosition), normal), 0., 1.), 3.); outgoingLight += sampleMirror(vW, vec2(0.), .35) * f * (1. - seam * .7); }
          #include <opaque_fragment>`);
    };
    const f = new Mesh(new PlaneGeometry(60, 60).rotateX(-Math.PI / 2), floor);
    f.receiveShadow = true;
    f.layers.set(1);
    s.add(f);

    const wall = new MeshStandardMaterial({ color: 0x1c212c, roughness: 0.85 }), dark = new MeshStandardMaterial({ color: 0x0e1016, roughness: 0.6, metalness: 0.4 });
    const parts = [place(new BoxGeometry(26, 7, 0.3), 0, 3.5, 10), place(new BoxGeometry(26, 7, 0.3), 0, 3.5, -11), place(new BoxGeometry(0.3, 7, 22), -12, 3.5, 0), place(new BoxGeometry(0.3, 7, 22), 12, 3.5, 0)];
    s.add(new Mesh(merge(parts), wall));
    const frame = [];
    for (let i = -2; i <= 2; i++) { frame.push(place(new BoxGeometry(25, 0.28, 0.22), 0, 6.2, i * 4.2)); }
    for (const x of [-11.6, 11.6]) for (let i = -2; i <= 2; i++) frame.push(place(new BoxGeometry(0.4, 7, 0.4), x, 3.5, i * 4.2));
    // Roller door ribs on the back wall.
    for (let i = 0; i < 17; i++) frame.push(place(new BoxGeometry(7.6, 0.05, 0.07), 0, 0.3 + i * 0.26, 9.8));
    s.add(new Mesh(merge(frame), dark));

    const tube = (color: number, power: number, list: [number, number, number, number, number, number][]) =>
      s.add(new Mesh(merge(list.map(([x, y, z, a, b, c]) => place(new BoxGeometry(a, b, c), x, y, z))), new MeshBasicMaterial({ color: new Color(color).multiplyScalar(power) })));
    tube(0xeaf1ff, 2.6, [-6.3, -2.1, 2.1, 6.3].flatMap((z) => [[-3.4, 5.6, z, 4.6, 0.05, 0.09], [3.4, 5.6, z, 4.6, 0.05, 0.09]] as [number, number, number, number, number, number][]));
    tube(0xff9e3d, 2.2, [[-11.78, 1.1, 0, 0.05, 0.05, 19], [-4.2, 4.75, 9.8, 0.06, 0.06, 0.06], [0, 4.85, 9.76, 8, 0.05, 0.05]]);
    tube(0x6f8dff, 2, [[11.78, 1.1, 0, 0.05, 0.05, 19]]);

    // Tool chests, tyre stacks and shelving along the walls.
    const chest = new MeshStandardMaterial({ color: 0x7c1f24, roughness: 0.4, metalness: 0.3 }), metal = new MeshStandardMaterial({ color: 0x59606c, roughness: 0.5, metalness: 0.7 });
    s.add(new Mesh(merge([-7, -5.4, 6.2].map((z) => place(new BoxGeometry(0.75, 1.15, 1.3), -11.2, 0.6, z))), chest));
    const lines = [-7, -5.4, 6.2].flatMap((z) => [0.3, 0.55, 0.8, 1.02].map((y) => place(new BoxGeometry(0.02, 0.02, 1.1), -10.81, y, z)));
    const shelf = [0.5, 1.4, 2.3].map((y) => place(new BoxGeometry(0.7, 0.05, 6), 11.3, y, -4));
    s.add(new Mesh(merge([...lines, ...shelf]), metal));
    const tyres = [], boxes = [];
    for (const [x, z] of [[-10.6, 2.2], [-10.3, 3.3], [10.4, 5.2], [10.7, 6.5], [10.2, 7.7]]) {
      const n = 2 + Math.floor(random() * 3);
      for (let i = 0; i < n; i++) tyres.push(place(new CylinderGeometry(0.33, 0.33, 0.23, 24), x + random() * 0.06, 0.13 + i * 0.245, z));
    }
    for (let i = 0; i < 13; i++) { const h = 0.2 + random() * 0.4; boxes.push(place(new BoxGeometry(0.45, h, 0.3 + random() * 0.4), 11.3, [0.53, 1.43, 2.33][i % 3] + h / 2, -6.7 + (i * 5.4) / 13 + random() * 0.2)); }
    s.add(new Mesh(merge(tyres), new MeshStandardMaterial({ color: 0x0c0c0d, roughness: 0.9 })));
    s.add(new Mesh(merge(boxes), new MeshStandardMaterial({ color: 0x4d443a, roughness: 0.9 })));
    this.buildSign();

    const deck = new Mesh(new CylinderGeometry(3.15, 3.25, 0.1, 80), new MeshStandardMaterial({ color: 0x14161c, roughness: 0.32, metalness: 0.75 }));
    deck.position.y = 0.05;
    deck.receiveShadow = true;
    const ring = new Mesh(new RingGeometry(3.05, 3.1, 90).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: new Color(0xff9e3d).multiplyScalar(2) }));
    ring.position.y = 0.104;
    this.table.add(deck, ring);
  }

  private buildSign(): void {
    const c = document.createElement('canvas');
    c.width = 1024; c.height = 256;
    const g = c.getContext('2d')!;
    g.font = '900 150px "Yu Gothic", "Hiragino Sans", "Noto Sans JP", sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.shadowColor = '#ff7a2e'; g.shadowBlur = 34;
    g.fillStyle = '#ffd9a8';
    g.fillText('夜勤ガレージ', 512, 132);
    const t = new CanvasTexture(c);
    t.colorSpace = SRGBColorSpace;
    t.wrapS = RepeatWrapping;
    const m = new Mesh(new PlaneGeometry(5.6, 1.4), new MeshBasicMaterial({ map: t, transparent: true, color: new Color(1.7, 1.7, 1.7) }));
    m.position.set(0, 5.55, 9.6);
    m.rotation.y = Math.PI;
    this.scene.add(m);
  }

  show(id: CarId, visual: VisualTuning): void {
    const spin = this.model?.root.rotation.y ?? 0, changed = this.model?.def.id !== id;
    this.model?.dispose();
    this.model = VehicleModel.prepare(new VehicleModel(CARS[id], visual, { headlight: false, shadows: true, interior: true }));
    // On the platform there is no road for headlight pools to land on.
    this.model.root.position.y = 0.1;
    this.model.root.rotation.y = spin;
    this.table.add(this.model.root);
    // Expose for the paint, as a photographer would: white cars need far less light than black ones.
    const c = new Color(visual.body), light = 1.25 - 0.95 * Math.sqrt(0.3 * c.r + 0.6 * c.g + 0.1 * c.b);
    this.key.intensity = KEY * light; this.rim.intensity = RIM * light; this.fill.intensity = FILL * light;
    this.scene.environmentIntensity = 0.75 + 0.35 * light;
    if (changed) this.reveal = 1;
  }

  setView(view: GarageView): void { this.view = view; }
  rotate(dx: number, dy: number): void { this.drag += dx * 0.006; this.dragY = clamp(this.dragY + dy * 0.008, -0.85, 3.6); }

  update(dt: number, camera: PerspectiveCamera): void {
    this.time += dt;
    this.angle += dt * (this.view === 'menu' ? 0.09 : 0.16) + this.drag;
    this.drag *= Math.exp(-6 * dt);
    this.reveal = damp(this.reveal, 0, 5, dt);
    this.model?.pulseNeon(this.time);
    // On a phone held sideways the panels take more of the picture, so the car moves further out of their way.
    const portrait = camera.aspect < 1, wide = camera.aspect > 1.95, goal = { menu: { r: 6.3, h: 1.15, x: -1.35 }, tune: { r: wide ? 8 : 7.1, h: 1.6, x: wide ? 3 : 1.75 }, select: { r: wide ? 7.6 : 6.3, h: 1.35, x: 0 } }[this.view];
    const o = this.orbit;
    o.radius = damp(o.radius, goal.r * (portrait ? 1.75 : 1), 3, dt);
    o.height = damp(o.height, goal.h + this.dragY, 4, dt);
    o.shiftX = damp(o.shiftX, portrait ? 0 : goal.x, 3, dt);
    o.azimuth = this.angle;
    // Raising the view swings it over the car instead of backing away from it.
    const lift = Math.max(0, o.height - 1.6), r = Math.sqrt(Math.max(o.radius ** 2 - lift ** 2 * 1.6, 9)) + this.reveal * 1.6, sway = this.view === 'menu' ? Math.sin(this.time * 0.17) * 0.35 : 0;
    camera.position.set(Math.sin(o.azimuth) * r, o.height + sway, Math.cos(o.azimuth) * r);
    this.fill.position.set(Math.sin(o.azimuth + 0.5) * 6, 3.4, Math.cos(o.azimuth + 0.5) * 6);
    camera.up.set(0, 1, 0);
    // Slide the car sideways in frame to leave room for the interface.
    const right = new Vector3(Math.cos(o.azimuth), 0, -Math.sin(o.azimuth));
    camera.lookAt(right.multiplyScalar(o.shiftX).setY(portrait ? (this.view === 'select' ? -0.9 : -1.5) : wide && this.view === 'select' ? 0 : 0.62));
    // Upright phones: a wider lens fits the whole car, held above the panels.
    const fov = portrait ? 56 : 42;
    if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
    this.stage.setMirrorPlane(new Vector3(0, 0, 0), new Vector3(0, 1, 0));
    this.stage.useMirror = true;
  }
}
