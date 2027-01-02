// Development only: a contact sheet of one car. /dev/studio.html?car=tsuki&views=q1,side,q2,front,rear,top
import { Color, DirectionalLight, HemisphereLight, Mesh, MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, Scene, Vector3 } from 'three';
import { SceneManager } from '../src/core/SceneManager';
import type { CarId } from '../src/core/types';
import { CARS } from '../src/data/cars';
import { defaultVisual } from '../src/data/parts';
import { loadBody, loadWheels } from '../src/vehicle/made';
import { VehicleModel } from '../src/vehicle/VehicleModel';

const q = new URLSearchParams(location.search), ids = (q.get('car') ?? 'tsuki').split(',') as CarId[], views = (q.get('views') ?? 'q1,side,q2,front,rear,top').split(',');
if (q.get('made') !== '0') await Promise.all([loadWheels(), ...ids.map(loadBody)]);
const cols = Number(q.get('cols') ?? 3), w = Number(q.get('w') ?? 620), h = Number(q.get('h') ?? 400), bg = q.get('bg') ?? '#8d939c';
const canvas = document.getElementById('view') as HTMLCanvasElement, stage = new SceneManager(canvas), r = stage.renderer;
const cells = ids.length * views.length, rows = Math.ceil(cells / cols);
r.setPixelRatio(1);
r.setSize(w * cols * 1.5, h * rows * 1.5, true);
canvas.style.width = `${w * cols}px`; canvas.style.height = `${h * rows}px`;
r.shadowMap.enabled = true;
const POSES: Record<string, [Vector3, Vector3, number]> = {
  q1: [new Vector3(3.9, 1.5, -5), new Vector3(0, 0.62, 0), 34], q2: [new Vector3(3.9, 1.6, 5), new Vector3(0, 0.62, 0), 34], side: [new Vector3(11, 0.95, 0), new Vector3(0, 0.68, 0), 26],
  front: [new Vector3(0, 0.95, -9), new Vector3(0, 0.66, 0), 19], rear: [new Vector3(0, 1.05, 9), new Vector3(0, 0.66, 0), 19], top: [new Vector3(0.01, 11, 0), new Vector3(0, 0, 0), 27],
  high: [new Vector3(-3.4, 3.2, -4.6), new Vector3(0, 0.5, 0), 36], face: [new Vector3(1.5, 0.95, -3.9), new Vector3(0.25, 0.6, -1.6), 30], tail: [new Vector3(1.5, 1, 3.9), new Vector3(0.25, 0.65, 1.6), 30],
  wheel: [new Vector3(2.7, 0.7, -2.4), new Vector3(0.8, 0.45, -1.1), 30], cabin: [new Vector3(2.4, 1.7, -0.6), new Vector3(0, 0.9, 0.1), 40], low: [new Vector3(-3, 0.35, -4.2), new Vector3(0, 0.6, 0), 40],
};
// A close-up of one place: &at=camera x,y,z,target x,y,z,lens&views=at
if (q.get('at')) { const [a, b, c, d, e, f, lens] = q.get('at')!.split(',').map(Number); POSES.at = [new Vector3(a, b, c), new Vector3(d, e, f), lens]; }
r.setScissorTest(true);
const t0 = performance.now(), scenes = ids.map((id) => {
  const s = new Scene(), v = defaultVisual(id);
  if (q.get('body')) v.body = q.get('body')!;
  if (q.get('tint')) v.tint = Number(q.get('tint'));
  for (const k of ['rim', 'spoiler', 'exhaust', 'rearBumper', 'frontBumper', 'skirts'] as const) if (q.get(k)) v[k] = Number(q.get(k));
  s.background = new Color(bg);
  s.environment = stage.environment('garage');
  const sun = new DirectionalLight(0xffffff, 2.4);
  sun.position.set(5, 8, -3); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.02;
  Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4 });
  s.add(sun, new HemisphereLight(0xdfe8ff, 0x6a6a70, 1.4));
  const floor = new Mesh(new PlaneGeometry(200, 200).rotateX(-Math.PI / 2), new MeshStandardMaterial({ color: bg, roughness: 1 }));
  floor.receiveShadow = true;
  const m = VehicleModel.prepare(new VehicleModel(CARS[id], v, { headlight: false, shadows: true, interior: q.get('coarse') === null }));
  if (q.get('dent')) m.dent([[0.9, -0.3], [0.5, -2.1]].map(([x, z]) => ({ point: new Vector3(x, 0.55, z), strength: Number(q.get('dent')) })));
  m.setLights(q.get('lights') !== '0');
  if (q.get('ink') === '0') m.root.traverse((o) => { if (o.parent instanceof Mesh) o.visible = false; });
  s.add(floor, m.root);
  let tris = 0;
  m.root.traverse((o) => { const g = (o as Mesh).geometry; if (g) tris += (g.index?.count ?? g.getAttribute('position').count) / 3; });
  console.log(id, 'triangles', Math.round(tris));
  return s;
});
console.log('built in', Math.round(performance.now() - t0), 'ms');
// Drawn every frame: a canvas shown once is blank by the time a screenshot is taken.
const draw = () => {
let k = 0;
for (const s of scenes) for (const name of views) {
  const [from, to, fov] = POSES[name], c = new PerspectiveCamera(fov, w / h, 0.05, 100), x = (k % cols) * w * 1.5, y = (rows - 1 - Math.floor(k / cols)) * h * 1.5;
  c.position.copy(from); c.lookAt(to); c.layers.enable(1);
  r.setViewport(x, y, w * 1.5, h * 1.5); r.setScissor(x, y, w * 1.5, h * 1.5);
  r.render(s, c);
  k++;
}
requestAnimationFrame(draw);
};
draw();
document.title = 'ready';
