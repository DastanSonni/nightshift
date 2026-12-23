import { Color, FogExp2, PerspectiveCamera, Quaternion, Scene, Vector3, type DirectionalLight, type HemisphereLight, type Mesh, type ShaderMaterial } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import type { TrackId, WeatherId } from '../src/core/types';
import { CARS } from '../src/data/cars';
import { QUALITY } from '../src/data/quality';
import { TRACK_ORDER, TRACKS } from '../src/data/tracks';
import { WeatherSystem } from '../src/fx/WeatherSystem';
import type { TimeId } from '../src/core/types';
import { DISTANCE, PhotoCamera } from '../src/photo/PhotoCamera';
import { Simulation } from '../src/race/Simulation';
import { initPhysics } from '../src/vehicle/PhysicsWorld';

beforeAll(() => initPhysics());

const open = (track: TrackId, at = 0.2, solids: { x: number; y: number; z: number; hx: number; hy: number; hz: number; yaw: number }[] = []) => {
  const sim = new Simulation({ mode: 'freeroam', track, weather: 'clear', laps: 1, opponents: 0, difficulty: 'pro' }, 'kaze', CARS.kaze.spec, [], { damage: 'off', driftAssist: true });
  const { path, terrain } = sim, s = at * path.length, p = { x: 0, y: 0, z: 0 };
  path.pointAt(s, 0, p);
  sim.world.addSolids(solids.map((b) => ({ ...b, x: p.x + b.x, z: p.z + b.z })));
  const physics = sim.player.physics;
  physics.teleport(p.x, p.y + 0.03, p.z, path.headingAt(s));
  sim.step({ throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false });
  const camera = new PerspectiveCamera(60, 16 / 9), body = { position: physics.position.clone(), rotation: new Quaternion().copy(physics.rotation), width: CARS.kaze.dims.width, length: CARS.kaze.dims.length };
  const back = new Vector3(0, 0, 6).applyQuaternion(body.rotation);
  camera.position.copy(body.position).add(back).setY(body.position.y + 2);
  const ground = (x: number, z: number) => terrain?.heightAt(x, z) ?? 0;
  const photo = new PhotoCamera(camera, { path, ground, clear: (a, d, m) => sim.world.clear(a, d, m), cars: [body] });
  const settle = () => { for (let i = 0; i < 90; i++) photo.update(1 / 60); };
  return { sim, path, camera, body, photo, ground, settle };
};

describe('photo camera', () => {
  it('starts where the race camera was and returns there', () => {
    const { sim, camera, photo, settle } = open('tokyo'), was = camera.position.clone();
    photo.update(1 / 60);
    expect(camera.position.distanceTo(was)).toBeLessThan(0.05);
    photo.orbit(1, 0.4); photo.dolly(2); photo.move(5, 1, 3); photo.tilt = 20;
    settle();
    expect(camera.position.distanceTo(was)).toBeGreaterThan(3);
    photo.reset(); settle();
    expect(camera.position.distanceTo(was)).toBeLessThan(0.05);
    sim.dispose();
  });

  it('starts outside the car when the race was seen from the cockpit', () => {
    const o = open('tokyo');
    o.camera.position.copy(o.body.position).add(new Vector3(0, 1, 0));
    const photo = new PhotoCamera(o.camera, { path: o.path, ground: o.ground, clear: (_a, _d, m) => m, cars: [o.body] });
    photo.update(1 / 60);
    expect(o.camera.position.distanceTo(o.body.position)).toBeGreaterThan(4);
    o.sim.dispose();
  });

  it('never goes under the ground or into the car, whatever it is told', () => {
    for (const track of TRACK_ORDER) for (const at of [0.1, 0.35, 0.7]) {
      const { sim, camera, photo, ground, body, settle } = open(track, at), local = new Vector3();
      for (let i = 0; i < 24; i++) {
        photo.orbit(0.9, i % 2 ? 9 : -9);
        photo.distance = i % 3 ? DISTANCE[1] : DISTANCE[0];
        photo.move(Math.sin(i * 2) * 9, i % 4 ? -3 : 3, Math.cos(i * 3) * 9);
        settle();
        const { x, y, z } = camera.position;
        expect(y).toBeGreaterThan(ground(x, z) + 0.2);
        local.copy(camera.position).sub(body.position).applyQuaternion(body.rotation.clone().invert());
        expect(Math.abs(local.x) < body.width / 2 && Math.abs(local.z) < body.length / 2 && local.y > 0 && local.y < 1.3).toBe(false);
        expect(Number.isFinite(x + y + z + camera.quaternion.w)).toBe(true);
      }
      sim.dispose();
    }
  });

  it('stops short of a building', () => {
    const { sim, camera, photo, body, settle } = open('tokyo', 0.2, [{ x: 0, y: 20, z: 0, hx: 200, hy: 20, hz: 1, yaw: 0 }].map((b) => ({ ...b, z: 14 })));
    let nearest = 0;
    for (let i = 0; i < 12; i++) { photo.orbit(Math.PI / 6, 0); photo.distance = 40; settle(); nearest = Math.max(nearest, camera.position.z - body.position.z); }
    expect(nearest).toBeGreaterThan(8);
    expect(nearest).toBeLessThan(13);
    sim.dispose();
  });

  it('stays inside a tunnel and knows it is sheltered', () => {
    const { sim, camera, photo, path, settle } = open('tokyo', 0.6), probe = { index: 0, s: 0, lat: 0, y: 0 };
    for (let i = 0; i < 12; i++) {
      photo.orbit(0.55, i % 2 ? 1 : -1); photo.distance = 12; settle();
      path.project(camera.position.x, camera.position.z, -1, probe);
      expect(Math.abs(probe.lat)).toBeLessThanOrEqual(path.wall);
      expect(camera.position.y).toBeLessThanOrEqual(probe.y + 5.01);
      expect(photo.sheltered).toBe(true);
    }
    sim.dispose();
    const out = open('tokyo', 0.2);
    out.photo.update(0.1);
    expect(out.photo.sheltered).toBe(false);
    out.sim.dispose();
  });
});

describe('time and weather', () => {
  const read = (scene: Scene, w: WeatherSystem) => {
    const lights = w.group.children as (DirectionalLight & HemisphereLight & Mesh)[], sky = (lights[0].material as ShaderMaterial).uniforms, fog = scene.fog as FogExp2;
    return JSON.stringify([fog.color, fog.density, scene.background, scene.environmentIntensity, w.live.uWet.value, sky, lights.filter((l) => l.isLight).map((l) => [l.color, l.intensity, l.groundColor, l.position]), lights.slice(-1)[0].visible]);
  };
  it('every hour and weather differs, and the race look comes back exactly', () => {
    for (const track of TRACK_ORDER) for (const weather of ['clear', 'rain', 'fog'] as WeatherId[]) {
      const scene = new Scene(), w = new WeatherSystem(scene, track, weather, QUALITY.high), before = read(scene, w), seen = new Set<string>();
      const rain = () => w.group.children.filter((c) => c.visible && c.layers.mask === 2).length;
      for (const time of ['dusk', 'midnight', 'predawn'] as TimeId[]) for (const sky of ['clear', 'rain', 'fog'] as WeatherId[]) {
        w.setLook(sky, time);
        seen.add(read(scene, w));
        expect(rain()).toBe(sky === 'rain' ? 1 : 0);
        expect(w.live.uWet.value === 1).toBe(sky === 'rain');
      }
      expect(seen.size).toBe(9);
      w.setLook(weather, TRACKS[track].hour ?? 'midnight');
      const strip = (t: string) => t.slice(0, t.lastIndexOf(','));
      expect(strip(read(scene, w))).toBe(strip(before));
      expect(rain()).toBe(weather === 'rain' ? 1 : 0);
    }
  });
  it('dusk and dawn are brighter than midnight, and still night', () => {
    const scene = new Scene(), w = new WeatherSystem(scene, 'tokyo', 'clear', QUALITY.high), level = (t: TimeId) => { w.setLook('clear', t); const c = scene.background as Color; return c.r + c.g + c.b; };
    const mid = level('midnight');
    for (const t of ['dusk', 'predawn'] as TimeId[]) { expect(level(t)).toBeGreaterThan(mid * 1.5); expect(level(t)).toBeLessThan(0.6); }
  });
});
