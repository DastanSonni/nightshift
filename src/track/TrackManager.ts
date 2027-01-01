import { CanvasTexture, Group, InstancedMesh, Light, Matrix4, MeshBasicMaterial, Mesh, Scene } from 'three';
import type { Material, MeshStandardMaterial } from 'three';
import { easeLighting } from '../core/matte';
import type { EnvironmentId, SceneManager } from '../core/SceneManager';
import type { TrackId, WeatherId } from '../core/types';
import type { QualityProfile } from '../data/quality';
import { TRACKS } from '../data/tracks';
import { WeatherSystem } from '../fx/WeatherSystem';
import type { SolidBox } from '../vehicle/PhysicsWorld';
import { industrial, tokyo, touge, type Scenery } from './scenery';
import { pad } from './pad';
import { arena, atlanta, daytona, laguna, longbeach, strip } from './circuits';
import { splitLarge } from './chunks';
import { momiji, shuto, spa } from './worlds';
import { Terrain } from './Terrain';
import { TrackBuilder } from './TrackBuilder';
import { TrackPath } from './TrackPath';

/** What stands around each road, and the light its cars reflect. */
const WORLDS: Record<TrackId, { light: EnvironmentId; build(b: TrackBuilder, terrain: Terrain | null, density: number): Scenery }> = {
  tokyo: { light: 'city', build: (b, _, d) => tokyo(b, d) },
  touge: { light: 'mountain', build: (b, t, d) => touge(b, t!, d) },
  industrial: { light: 'industrial', build: (b, _, d) => industrial(b, d) },
  spa: { light: 'dusk', build: (b, t, d) => spa(b, t!, d) },
  shuto: { light: 'city', build: (b, _, d) => shuto(b, d) },
  pad: { light: 'industrial', build: (b) => pad(b) },
  laguna: { light: 'dusk', build: (b, t, d) => laguna(b, t!, d) },
  atlanta: { light: 'dusk', build: (b, t, d) => atlanta(b, t!, d) },
  daytona: { light: 'dusk', build: (b, _, d) => daytona(b, d) },
  longbeach: { light: 'dusk', build: (b, _, d) => longbeach(b, d) },
  arena: { light: 'city', build: (b) => arena(b) },
  strip: { light: 'industrial', build: (b) => strip(b) },
  momiji: { light: 'mountain', build: (b, t, d) => momiji(b, t!, d) },
};

/** A loaded world: geometry, weather and the data the simulation shares with it. */
export class LoadedTrack {
  readonly scene = new Scene();
  readonly path: TrackPath;
  readonly terrain: Terrain | null;
  readonly weather: WeatherSystem;
  readonly builder: TrackBuilder;
  readonly solids: SolidBox[];
  private readonly scenery: Scenery;
  /** Cells of small street furniture, and how far away each still matters, m. Lights are never dropped. */
  private readonly props: { mesh: InstancedMesh; range: number }[] = [];
  private readonly here = { x: 0, y: 0, z: 0 };

  constructor(readonly id: TrackId, weather: WeatherId, stage: SceneManager) {
    const def = TRACKS[id], q = stage.profile;
    this.path = new TrackPath(def);
    this.terrain = def.flat ? null : new Terrain(this.path);
    this.weather = new WeatherSystem(this.scene, id, weather, q);
    this.scene.environment = stage.environment(WORLDS[id].light);
    this.builder = new TrackBuilder(this.path, stage.mirror, this.weather.live);
    this.scenery = WORLDS[id].build(this.builder, this.terrain, q.density);
    this.builder.createLights(q.lampLights);
    this.solids = this.scenery.solids;
    this.scene.add(this.builder.group, this.scenery.group);
    easeLighting(this.scene);
    splitLarge(this.builder.group); splitLarge(this.scenery.group);
    // Nothing static moves: skip the per-frame matrix work.
    this.scene.updateMatrixWorld(true);
    this.follow(q);
    for (const g of [this.scenery.group, this.builder.raceOnly] as Group[]) g.traverse((o) => { o.matrixAutoUpdate = false; });
    if (def.flat) this.scenery.group.traverse((o) => { if (o instanceof InstancedMesh && !(o.material instanceof MeshBasicMaterial)) this.listProp(o); });
  }

  /** Take over what a change of settings can alter without rebuilding the track. */
  follow(q: QualityProfile): void {
    this.weather.follow(q);
    this.scenery.group.traverse((o) => { if (o.userData.ambient) o.visible = q.ambient; });
  }

  update(time: number, playerS: number): void {
    this.scenery.update(time);
    this.builder.updateLights(playerS);
    this.path.pointAt(playerS, 0, this.here);
    for (const { mesh, range } of this.props) { const { center: c, radius } = mesh.boundingSphere!; mesh.visible = Math.hypot(c.x - this.here.x, c.z - this.here.z) - radius < range; }
  }

  /** Pass the countdown to start lights that stand beside the road. */
  signal(left: number): void { this.scenery.signal?.(left); }

  private listProp(mesh: InstancedMesh): void {
    if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
    const m = new Matrix4();
    let size = 0;
    for (let i = 0; i < mesh.count; i++) { mesh.getMatrixAt(i, m); size = Math.max(size, m.getMaxScaleOnAxis()); }
    size *= mesh.geometry.boundingSphere!.radius;
    if (size < 7) this.props.push({ mesh, range: Math.max(200, size * 65) });
  }

  dispose(): void {
    this.scene.traverse((o) => {
      const m = o as Mesh;
      if (o instanceof InstancedMesh || o instanceof Light) o.dispose();
      if (!m.geometry) return;
      m.geometry.dispose();
      for (const mat of ([] as Material[]).concat(m.material)) {
        const { map, emissiveMap } = mat as MeshStandardMaterial;
        for (const t of [map, emissiveMap]) if (t instanceof CanvasTexture) t.dispose();
        mat.dispose();
      }
    });
    this.weather.dispose();
    this.scene.clear();
  }
}
