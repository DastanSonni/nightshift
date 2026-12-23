// Development only: a contact sheet of one track. /dev/track.html?track=spa&at=0,0.02,0.12&view=chase&car=tsuki
import { Vector3 } from 'three';
import { SceneManager } from '../src/core/SceneManager';
import type { CarId, Quality, TrackId, WeatherId } from '../src/core/types';
import { CARS } from '../src/data/cars';
import { defaultVisual } from '../src/data/parts';
import { TRACKS } from '../src/data/tracks';
import { LoadedTrack } from '../src/track/TrackManager';
import { VehicleModel } from '../src/vehicle/VehicleModel';

const q = new URLSearchParams(location.search), id = (q.get('track') ?? 'spa') as TrackId, at = (q.get('at') ?? '0,0.03,0.12,0.15,0.2,0.32').split(','), cols = Number(q.get('cols') ?? 3), W = 620, H = 380;
const stage = new SceneManager(document.getElementById('gl') as HTMLCanvasElement), sheet = document.getElementById('sheet') as HTMLCanvasElement;
Object.defineProperty(window, 'innerWidth', { value: W * 1.5 }); Object.defineProperty(window, 'innerHeight', { value: H * 1.5 });
stage.quality = (q.get('quality') ?? 'high') as Quality;
const t0 = performance.now(), world = new LoadedTrack(id, (q.get('weather') ?? TRACKS[id].defaultWeather) as WeatherId, stage);
console.log(id, 'built in', Math.round(performance.now() - t0), 'ms');
stage.setScene(world.scene);
const car = (q.get('car') ?? 'tsuki') as CarId, m = VehicleModel.prepare(new VehicleModel(CARS[car], defaultVisual(car), { headlight: true, shadows: true, interior: true }));
world.scene.add(m.root);
sheet.width = W * cols; sheet.height = H * Math.ceil(at.length / cols);
const g = sheet.getContext('2d')!, p = new Vector3(), cam = stage.camera, { path } = world, up = new Vector3(0, 1, 0);
at.forEach((item, k) => {
  const [f, own] = item.split(':'), view = own ?? q.get('view') ?? 'chase', s = Number(f) * path.length;
  path.pointAt(s, 1.5, p); m.root.position.copy(p); m.root.rotation.set(Math.atan(path.slope[path.indexAt(s)]), path.headingAt(s), 0, 'YXZ');
  const put = (x: number, y: number, z: number) => cam.position.copy(new Vector3(x, y, z).applyAxisAngle(up, path.headingAt(s)).add(p)), look = (x: number, y: number, z: number) => cam.lookAt(new Vector3(x, y, z).applyAxisAngle(up, path.headingAt(s)).add(p));
  const ahead = path.slope[path.indexAt(s)] * 18;
  if (view === 'chase') { put(0, 2.3, 6.2); look(0, 1.2 + ahead * 0.7, -12); } else if (view === 'high') { put(-26, 34, 50); look(0, 0, -50); } else if (view === 'hero') { put(-3.4, 0.9, -5.4); look(0, 0.7, 0); } else if (view === 'left') { put(5, 2.5, 5); look(-20, 4, -8); } else if (view === 'right') { put(-5, 2.5, 5); look(20, 4, -8); } else { put(0, 260, 200); look(0, 0, -60); }
  cam.updateMatrixWorld();
  for (let i = 0; i < 2; i++) {
    world.update(3 + i / 60, s);
    world.weather.update(1 / 60, p, new Vector3(0, 0, -1).applyQuaternion(m.root.quaternion), p, up, cam.position, new Vector3(), false);
    stage.useMirror = true; stage.setMirrorPlane(p, new Vector3(0, 1, 0));
    stage.render(1 / 60);
  }
  if (k === 0 || q.has('stats')) console.log(item, 'calls', stage.renderer.info.render.calls, 'triangles', stage.renderer.info.render.triangles);
  g.drawImage(stage.renderer.domElement, (k % cols) * W, Math.floor(k / cols) * H, W, H);
});
document.title = 'ready';
