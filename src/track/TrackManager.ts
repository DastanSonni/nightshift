import { CanvasTexture, Group, InstancedMesh, Light, Mesh, Scene } from 'three';
import type { Material, MeshStandardMaterial } from 'three';
import type { SceneManager } from '../core/SceneManager';
import type { TrackId, WeatherId } from '../core/types';
import { TRACKS } from '../data/tracks';
import { WeatherSystem } from '../fx/WeatherSystem';
import type { SolidBox } from '../vehicle/PhysicsWorld';
import { industrial, tokyo, touge, type Scenery } from './scenery';
import { Terrain } from './Terrain';
import { TrackBuilder } from './TrackBuilder';
import { TrackPath } from './TrackPath';

/** A loaded world: geometry, weather and the data the simulation shares with it. */
export class LoadedTrack {
  readonly scene = new Scene();
  readonly path: TrackPath;
  readonly terrain: Terrain | null;
  readonly weather: WeatherSystem;
  readonly builder: TrackBuilder;
  readonly solids: SolidBox[];
  private readonly scenery: Scenery;

  constructor(readonly id: TrackId, weather: WeatherId, stage: SceneManager) {
    const def = TRACKS[id], q = stage.profile;
    this.path = new TrackPath(def);
    this.terrain = def.flat ? null : new Terrain(this.path);
    this.weather = new WeatherSystem(this.scene, id, weather, q);
    this.scene.environment = stage.environment(id === 'tokyo' ? 'city' : id === 'touge' ? 'mountain' : 'industrial');
    this.builder = new TrackBuilder(this.path, stage.mirror, this.weather.live);
    this.scenery = id === 'tokyo' ? tokyo(this.builder, q.density) : id === 'touge' ? touge(this.builder, this.terrain!, q.density) : industrial(this.builder, q.density);
    this.builder.createLights(q.lampLights);
    this.solids = this.scenery.solids;
    this.scene.add(this.builder.group, this.scenery.group);
    // Nothing static moves: skip the per-frame matrix work.
    this.scene.updateMatrixWorld(true);
    for (const g of [this.scenery.group, this.builder.raceOnly] as Group[]) g.traverse((o) => { o.matrixAutoUpdate = false; });
  }

  update(time: number, playerS: number): void {
    this.scenery.update(time);
    this.builder.updateLights(playerS);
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
