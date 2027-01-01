import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group, IcosahedronGeometry,
  LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, Points, PointsMaterial,
  SphereGeometry, Vector3,
} from 'three';
import { clamp, clamp01, noise2, rng, smoothstep, TAU } from '../core/math';
import type { SolidBox } from '../vehicle/PhysicsWorld';
import { merge, place } from '../vehicle/geometry';
import { sedanBody } from '../vehicle/sedan/cache';
import { CARS } from '../data/cars';
import { buildingMaterial, noiseTexture, signAtlas, SIGNS, vendingMaterial, YARD_LIGHT } from './materials';
import { broadTree, farTree, firTree, foliageAtlas, foliageMaterial, grassTuft, shrub } from './foliage';
import type { Terrain } from './Terrain';
import { instances, type InstanceSpec, type TrackBuilder } from './TrackBuilder';
import type { TrackPath } from './TrackPath';

export interface Scenery { group: Group; solids: SolidBox[]; update(time: number): void;
  /** Start lights: 3, 2, 1, then 0 for green. */
  signal?(left: number): void }

interface Near { d: number; i: number }
export const nearest = (path: TrackPath, x: number, z: number): Near => {
  let best = Infinity, bi = 0;
  for (let i = 0; i < path.count; i += 2) {
    const d = (x - path.px[i]) ** 2 + (z - path.pz[i]) ** 2;
    if (d < best) { best = d; bi = i; }
  }
  return { d: Math.sqrt(best), i: bi };
};
/** Smallest distance from the road centre to an axis-aligned rectangle. */
export const rectClearance = (path: TrackPath, x: number, z: number, hx: number, hz: number): number => {
  let best = Infinity;
  for (let i = 0; i < path.count; i++) {
    const dx = Math.max(Math.abs(path.px[i] - x) - hx, 0), dz = Math.max(Math.abs(path.pz[i] - z) - hz, 0);
    best = Math.min(best, dx * dx + dz * dz);
  }
  return Math.sqrt(best);
};
export const glow = (color: number | string, power: number) => new MeshBasicMaterial({ color: new Color(color).multiplyScalar(power) });

export interface Block extends SolidBox { look: number[]; color: Color; near: Near }
const unitBox = () => new BoxGeometry(1, 1, 1);
export const blockMesh = (list: Block[], style: 'city' | 'shed'): Group =>
  instances(unitBox(), buildingMaterial(style), list.map((b) => ({ x: b.x, y: b.y, z: b.z, yaw: b.yaw, sx: b.hx * 2, sy: b.hy * 2, sz: b.hz * 2, color: b.color })), {
    attribute: { name: 'look', size: 4, values: (i) => list[i].look },
  });

/** Low-detail parked cars, reusing the real body shells. */
function parkedCars(spots: InstanceSpec[]): Group {
  const group = new Group();
  if (!spots.length) return group;
  const def = CARS.hachi, b = sedanBody('hachi', def.dims, 'far'), { parts } = b, r = def.dims.wheelRadius;
  const wheels = [-1, 1].flatMap((s) => [true, false].map((f) => place(new CylinderGeometry(r, r, 0.2, 14), s * 0.76, r, b.axleZ(f), 0, 0, Math.PI / 2)));
  group.add(
    instances(parts.paint.clone(), new MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.4 }), spots),
    instances(merge([parts.glass, parts.trim, parts.gloss, parts.cavity, parts.head, ...wheels]), new MeshStandardMaterial({ color: 0x07080a, roughness: 0.3 }), spots.map((s) => ({ ...s, color: undefined }))),
    instances(parts.tail.clone(), glow(0xff2020, 0.5), spots.map((s) => ({ ...s, color: undefined }))),
  );
  // Behind the barrier: their reflections would never be seen.
  group.traverse((o) => o.layers.set(1));
  return group;
}

/** Where a city stands. The defaults are Shinjuku. */
export interface CityPlan {
  seed: number; gx: [number, number]; gz: [number, number];
  /** Downtown, where the towers are tallest, and how far its pull reaches. */
  centre: [number, number, number];
  /** Expressway decks overhead, as fractions of the lap. */
  decks: number[]; skyline: boolean;
  /** Ground that must stay clear. */
  keepOut?(x: number, z: number, hx: number, hz: number): boolean;
}
const SHINJUKU: CityPlan = { seed: 1986, gx: [-8, 6], gz: [-4, 7], centre: [-40, 200, 620], decks: [0.13, 0.46, 0.83], skyline: true };

export function tokyo(b: TrackBuilder, density: number, plan = SHINJUKU): Scenery {
  const { path } = b, group = new Group(), random = rng(plan.seed), solids: SolidBox[] = [], blocks: Block[] = [];
  b.road(); b.ground('grid', 3200); b.barriers('concrete'); b.streetLamps('city'); b.tunnels(); b.viaduct(); b.startGantry();
  const G = 110, clear = path.wall + 3.2;
  const lot = (x: number, z: number, hx: number, hz: number, depth: number): void => {
    if (rectClearance(path, x, z, hx, hz) < clear || plan.keepOut?.(x, z, hx, hz)) {
      if (depth > 0) for (const sx of [-0.5, 0.5]) for (const sz of [-0.5, 0.5]) lot(x + sx * hx, z + sz * hz, hx / 2 - 0.3, hz / 2 - 0.3, depth - 1);
      return;
    }
    if (hx < 4 || hz < 4) return;
    const centre = 1 - clamp01(Math.hypot(x - plan.centre[0], z - plan.centre[1]) / plan.centre[2]), r = random();
    const h = clamp((r < 0.22 ? 6 + random() * 9 : 14 + random() * 26 + centre * random() * 62) * (Math.min(hx, hz) < 7 ? 0.55 : 1), 6, 104);
    const tint = [0x5d6370, 0x73695f, 0x4c5462, 0x806f64, 0x565b57][Math.floor(random() * 5)];
    blocks.push({ x, y: h / 2, z, hx: hx - 0.4, hy: h / 2, hz: hz - 0.4, yaw: 0, look: [random(), random(), random(), random()], color: new Color(tint).multiplyScalar(0.55 + random() * 0.5), near: nearest(path, x, z) });
  };
  for (let gx = plan.gx[0]; gx <= plan.gx[1]; gx++) {
    for (let gz = plan.gz[0]; gz <= plan.gz[1]; gz++) {
      const cx = (gx + 0.5) * G, cz = (gz + 0.5) * G;
      if (nearest(path, cx, cz).d > 330) continue;
      const nx = 2 + Math.floor(random() * 2), nz = 2 + Math.floor(random() * 2), hx = 41 / nx, hz = 41 / nz;
      for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) lot(cx - 41 + hx * (2 * i + 1), cz - 41 + hz * (2 * j + 1), hx, hz, 2);
    }
  }
  group.add(blockMesh(blocks, 'city'));
  solids.push(...blocks);

  // Skyline beyond the playable blocks.
  const far: Block[] = [];
  for (let i = 0; i < (plan.skyline ? 130 * density : 0); i++) {
    const a = random() * TAU, r = 640 + random() * 380, h = 40 + random() * 130;
    far.push({ x: Math.cos(a) * r - 50, y: h / 2, z: Math.sin(a) * r + 180, hx: 12 + random() * 14, hy: h / 2, hz: 12 + random() * 14, yaw: 0, look: [random(), random() * 0.6, random(), random()], color: new Color(0x2a3040), near: { d: 999, i: 0 } });
  }
  if (far.length) group.add(blockMesh(far.filter((f) => nearest(path, f.x, f.z).d > 340), 'city'));

  // Rooftop beacons and plant.
  const tall = blocks.filter((k) => k.hy > 24);
  group.add(instances(new BoxGeometry(0.5, 0.5, 0.5), glow(0xff2a20, 4), tall.map((k) => ({ x: k.x + k.hx - 1, y: k.hy * 2 + 1.4, z: k.z + k.hz - 1 }))));
  group.add(instances(unitBox().translate(0, 0.5, 0), new MeshStandardMaterial({ color: 0x23262e, roughness: 0.9 }), blocks.filter((k) => k.near.d < 160).flatMap((k) => [
    { x: k.x - k.hx * 0.3, y: k.hy * 2, z: k.z, sx: k.hx * 0.6, sy: 2.4, sz: k.hz * 0.5 }, { x: k.x + k.hx * 0.4, y: k.hy * 2, z: k.z - k.hz * 0.4, sx: 1.6, sy: 1.4, sz: 1.6 }])));

  // Neon: blade signs hang off facades that face the road.
  const signs: { spec: InstanceSpec; cell: number }[] = [], screens: InstanceSpec[] = [];
  for (const k of blocks) {
    if (k.near.d > 34 + Math.max(k.hx, k.hz)) continue;
    const dx = path.px[k.near.i] - k.x, dz = path.pz[k.near.i] - k.z, alongX = Math.abs(dx) / k.hx > Math.abs(dz) / k.hz;
    const nx = alongX ? Math.sign(dx) : 0, nz = alongX ? 0 : Math.sign(dz), half = alongX ? k.hz : k.hx;
    const count = Math.min(3, Math.floor(half / 3.4));
    for (let n = 0; n < count; n++) {
      if (random() > 0.72 * (0.4 + density)) continue;
      const along = ((n + 0.5) / count - 0.5) * 2 * (half - 1.5), h = 3.6 + random() * 3.4, w = h / 2, y = 5.4 + h / 2 + random() * Math.max(0, Math.min(k.hy * 2 - 12 - h, 9));
      const x = k.x + nx * (k.hx + w / 2 + 0.25) + nz * along, z = k.z + nz * (k.hz + w / 2 + 0.25) + nx * along, yaw = alongX ? 0 : Math.PI / 2, cell = Math.floor(random() * SIGNS.length);
      if (nearest(path, x, z).d < path.wall + 0.6 + w / 2) continue;
      signs.push({ spec: { x, y, z, yaw, sx: w, sy: h }, cell }, { spec: { x, y, z, yaw: yaw + Math.PI, sx: w, sy: h }, cell });
    }
    if (k.hy > 17 && random() < 0.2) {
      const s = Math.min(half * 1.5, 13);
      screens.push({ x: k.x + nx * (k.hx + 0.15), y: Math.min(k.hy * 1.45, 26), z: k.z + nz * (k.hz + 0.15), yaw: Math.atan2(nx, nz), sx: s, sy: s * 0.62 });
    }
  }
  const signMat = new MeshBasicMaterial({ map: signAtlas(), color: new Color(1.8, 1.8, 1.8) });
  signMat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float cell;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = (vec2(mod(cell, 4.), 3. - floor(cell / 4.)) + uv) * .25;');
  };
  if (signs.length) group.add(instances(new PlaneGeometry(1, 1), signMat, signs.map((s) => s.spec), { attribute: { name: 'cell', size: 1, values: (i) => [signs[i].cell] } }));

  const time = { value: 0 };
  const screenMat = new MeshBasicMaterial({ color: 0xffffff });
  screenMat.onBeforeCompile = (s) => {
    s.uniforms.uTime = time;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vU; varying float vI;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvU = uv; vI = instanceMatrix[3].x * .13 + instanceMatrix[3].z * .07;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vU; varying float vI; uniform float uTime;')
      .replace('#include <color_fragment>', `
        float t = uTime * .35 + vI, scene = mod(floor(t), 3.);
        vec3 a = .5 + .5 * cos(vI + floor(t) * 1.7 + vec3(0., 2.1, 4.2)), c = .5 + .5 * cos(vI * 2. + floor(t) + vec3(3.4, 1.1, 5.));
        vec2 p = vU * vec2(1.6, 1.);
        float k = scene < .5 ? smoothstep(.3, .29, length(p - vec2(.8 + .35 * sin(uTime * .8), .5))) : scene < 1.5 ? step(.5, fract((p.x + p.y) * 3. - uTime * .6)) : smoothstep(0., 1., p.y + .25 * sin(p.x * 5. + uTime));
        vec2 led = abs(fract(vU * vec2(150., 92.)) - .5);
        diffuseColor.rgb = mix(a * .35, c * 1.6, k) * (1.15 - .5 * smoothstep(.25, .5, max(led.x, led.y)) * smoothstep(1., .2, fwidth(vU.x) * 150.)) * smoothstep(0., .08, fract(t));`);
  };
  if (screens.length) group.add(instances(new PlaneGeometry(1, 1), screenMat, screens));

  // Pavement clutter: vending machines, poles with sagging cable, parked cars.
  const vend: InstanceSpec[] = [], poles: InstanceSpec[] = [], cars: InstanceSpec[] = [], wires: number[] = [], p = { x: 0, y: 0, z: 0 };
  let last: Vector3 | null = null;
  const paints = [0x9aa3ad, 0x23262c, 0x6a1c20, 0x25405f, 0xc9c6bb, 0x3d4a3d];
  for (let s = 10; s < path.length; s += 27) {
    if (path.inRange(s, path.def.tunnels) || path.py[path.indexAt(s)] > 0.5) { last = null; continue; }
    const i = path.indexAt(s), side = -1, tight = Math.abs(path.curvature[i]) > 0.01;
    path.pointAt(s, side * (path.wall + 2.1), p);
    if (nearest(path, p.x, p.z).d < path.wall + 1.4) { last = null; continue; }
    poles.push({ x: p.x, y: 0, z: p.z, yaw: path.headingAt(s) });
    const top = new Vector3(p.x, 9.2, p.z);
    if (last && last.distanceTo(top) < 36) {
      for (const h of [0, -0.5, -1.4]) {
        for (let k = 0; k < 6; k++) for (const e of [k, k + 1]) { const t = e / 6; wires.push(last.x + (top.x - last.x) * t, 9.2 + h - Math.sin(t * Math.PI) * 0.7, last.z + (top.z - last.z) * t); }
      }
    }
    last = top;
    if (!tight && random() < 0.6 * density) { path.pointAt(s + 9, path.wall + 2.3, p); if (nearest(path, p.x, p.z).d > path.wall + 1.8) vend.push({ x: p.x, y: 0, z: p.z, yaw: path.headingAt(s) - Math.PI / 2, color: new Color([0xf4f7ff, 0xff4b3c, 0x4fa8ff][Math.floor(random() * 3)]) }); }
    if (!tight && random() < 0.55 * density) { path.pointAt(s + 17, path.wall + 2.1, p); if (nearest(path, p.x, p.z).d > path.wall + 1.8) cars.push({ x: p.x, y: 0, z: p.z, yaw: path.headingAt(s) + (random() < 0.5 ? Math.PI : 0), color: new Color(paints[Math.floor(random() * paints.length)]) }); }
  }
  const pole = merge([new CylinderGeometry(0.11, 0.15, 9.6, 8).translate(0, 4.8, 0), place(new BoxGeometry(1.7, 0.09, 0.09), 0, 9.1, 0), place(new BoxGeometry(1.3, 0.08, 0.08), 0, 8.2, 0), place(new CylinderGeometry(0.24, 0.24, 0.8, 10), 0.35, 7.3, 0)]);
  group.add(instances(pole, new MeshStandardMaterial({ color: 0x4d4b48, roughness: 0.95 }), poles));
  const wire = new BufferGeometry();
  wire.setAttribute('position', new Float32BufferAttribute(wires, 3));
  group.add(new LineSegments(wire, new LineBasicMaterial({ color: 0x0a0b10 })));
  group.add(instances(new BoxGeometry(1.05, 1.85, 0.72).translate(0, 0.93, 0), new MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 }), vend));
  group.add(instances(new PlaneGeometry(0.88, 1.15).translate(0, 1.18, 0.37), vendingMaterial(), vend.map((v) => ({ ...v, color: undefined }))));
  group.add(parkedCars(cars));

  // Expressway decks crossing overhead.
  const deck: BufferGeometry[] = [], rail: BufferGeometry[] = [];
  for (const f of plan.decks) {
    const s = f * path.length, i = path.indexAt(s), yaw = path.headingAt(s), y = path.py[i] + 8.4;
    path.pointAt(s, 0, p);
    deck.push(place(new BoxGeometry(150, 1.5, 12), 0, y, 0, 0, yaw).translate(p.x, 0, p.z));
    for (const e of [-6, 6]) {
      deck.push(place(new BoxGeometry(150, 0.9, 0.3), 0, y + 1.2, e, 0, yaw).translate(p.x, 0, p.z));
      rail.push(place(new BoxGeometry(150, 0.07, 0.05), 0, y - 0.55, e * 1.01, 0, yaw).translate(p.x, 0, p.z));
    }
    for (const lat of [-1, 1]) {
      const at = new Vector3((path.wall + 2.8) * lat, 0, 0).applyAxisAngle(new Vector3(0, 1, 0), yaw);
      deck.push(place(new BoxGeometry(1.8, y, 3), 0, y / 2, 0, 0, yaw).translate(p.x + at.x, 0, p.z + at.z));
      solids.push({ x: p.x + at.x, y: y / 2, z: p.z + at.z, hx: 0.9, hy: y / 2, hz: 1.5, yaw });
    }
  }
  group.add(new Mesh(merge(deck), new MeshStandardMaterial({ color: 0x5a5e68, roughness: 0.85 })), new Mesh(merge(rail), glow(0x46c8ff, 2.4)));
  return { group, solids, update: (t) => { time.value = t; } };
}

/** Ground and forest of a mountain road. The defaults are Akuma Pass. */
export interface HillLook {
  grass: [string, string]; trees: number; rocks: number;
  /** Nearest tree to the barrier, m, and the share of conifers. */
  gap: number; pines: number;
  /** Size of the blocks that are culled together, m. */
  cell?: number;
  leaf(random: () => number, pine: boolean): Color;
  keepOut?(x: number, z: number): boolean;
}
const AKUMA: HillLook = { grass: ['vec3(.028, .042, .022)', 'vec3(.07, .075, .035)'], trees: 15000, rocks: 900, gap: 5.5, pines: 0.7, leaf: (random) => new Color().setHSL(0.29 + random() * 0.09, 0.3, 0.07 + random() * 0.07) };

export function hills(b: TrackBuilder, terrain: Terrain, density: number, group: Group, random: () => number, look = AKUMA): void {
  const { path } = b, verge = path.wall + 0.7;

  const { positions, indices } = terrain.mesh(), g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(positions, 3));
  g.setAttribute('far', new BufferAttribute(terrain.roadDist, 1));
  g.setIndex(new BufferAttribute(indices, 1));
  g.computeVertexNormals();
  const mat = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.97 });
  mat.onBeforeCompile = (s) => {
    s.uniforms.tNoise = { value: noiseTexture() };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float far; varying float vFar; varying vec3 vW; varying float vUp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFar = far; vW = position; vUp = normal.y;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vFar; varying vec3 vW; varying float vUp; uniform sampler2D tNoise;')
      .replace('#include <color_fragment>', `
        vec4 a = texture2D(tNoise, vW.xz * .02), c = texture2D(tNoise, vW.xz * .13), r = texture2D(tNoise, (vW.xy + vW.zy) * vec2(.05, .13));
        vec3 grass = mix(${look.grass[0]}, ${look.grass[1]}, a.r * .6 + c.r * .5), rock = mix(vec3(.06, .058, .055), vec3(.15, .14, .13), r.r * r.a);
        vec3 gravel = vec3(.12, .112, .1) * (.6 + .6 * c.b);
        float steep = smoothstep(.86, .7, vUp + (c.r - .5) * .12);
        // Blades and stones, seen only from close by.
        vec4 fine = texture2D(tNoise, vW.xz * .83 + a.rg);
        float near = smoothstep(.07, .012, max(length(dFdx(vW.xz)), length(dFdy(vW.xz)))), bump = fine.g * .6 + fine.b * .4;
        grass *= mix(1., .5 + bump, near) * (.72 + .56 * c.g); rock *= mix(1., .55 + .9 * r.b, near);
        diffuseColor.rgb = mix(mix(grass, rock, steep), gravel, smoothstep(${(verge + 2.3).toFixed(2)}, ${verge.toFixed(2)}, vFar + (c.g - .5) * 2.));`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          // Folds of the slope everywhere, clods and stones up close.
          float high = c.r * .5 * (1. + steep) + r.r * steep * .9 + bump * near * .06;
          vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition), rx = cross(py, normal), ry = cross(normal, px);
          float det = dot(px, rx);
          normal = normalize(abs(det) * normal - sign(det) * (dFdx(high) * rx + dFdy(high) * ry) * .9);
        }`);
  };
  mat.customProgramCacheKey = () => `hills-${look.grass.join()}-${verge}`;
  const ground = new Mesh(g, mat);
  ground.receiveShadow = true;
  group.add(ground);

  // Forest
  const pine: InstanceSpec[] = [], round: InstanceSpec[] = [], rocks: InstanceSpec[] = [], span = (terrain.size - 1) * terrain.cell;
  for (let k = 0; k < look.trees * density; k++) {
    const x = terrain.originX + random() * span, z = terrain.originZ + random() * span, d = terrain.roadDistAt(x, z);
    if (d < path.wall + look.gap || noise2(x / 55, z / 55) < -0.58 || (d > 130 && random() < 0.55) || look.keepOut?.(x, z)) continue;
    const s = 0.75 + random() * 0.75, isPine = random() < look.pines, c = look.leaf(random, isPine);
    (isPine ? pine : round).push({ x, y: terrain.heightAt(x, z) - 0.3, z, yaw: random() * TAU, sx: s, sy: s * (0.85 + random() * 0.4), sz: s, color: c });
  }
  for (let k = 0; k < look.rocks * density; k++) {
    const x = terrain.originX + random() * span, z = terrain.originZ + random() * span, d = terrain.roadDistAt(x, z);
    if (d < path.wall + 4 || d > 70 || look.keepOut?.(x, z)) continue;
    const s = 0.5 + random() ** 3 * 3.4;
    rocks.push({ x, y: terrain.heightAt(x, z), z, yaw: random() * TAU, sx: s * 1.3, sy: s, sz: s, color: new Color(0x5b5a58).multiplyScalar(0.5 + random() * 0.4) });
  }
  const leaf = foliageMaterial(foliageAtlas(), b.live.uTime), cell = look.cell ?? 130;
  // Three grades of each tree: full crowns by the road, lighter ones behind, and pictures where only the outline shows.
  for (const [from, to, fir, broad] of [[0, 30, firTree(12, 6), broadTree(9, 1.75)], [30, 62, firTree(7, 4), broadTree(3, 2.5)], [62, 1e9, farTree('fir'), farTree('broad')]] as const) {
    const near = (t: InstanceSpec) => { const d = terrain.roadDist[Math.round((t.z - terrain.originZ) / terrain.cell) * terrain.size + Math.round((t.x - terrain.originX) / terrain.cell)] ?? 999; return d >= from && d < to; };
    group.add(instances(fir, leaf, pine.filter(near), { cell }), instances(broad, leaf, round.filter(near), { cell }));
  }
  // Undergrowth along the road, where the headlights find it.
  const tufts: InstanceSpec[] = [], shrubs: InstanceSpec[] = [], blade = new Color(...(look.grass[1].match(/\.\d+/g)!.map(Number) as [number, number, number])), q = { x: 0, y: 0, z: 0 };
  for (let k = 0; k < path.length * 5 * density; k++) {
    const s = random() * path.length, side = random() < 0.5 ? -1 : 1, off = 0.9 + random() ** 1.5 * 15;
    path.pointAt(s, side * (path.wall + off), q);
    if (noise2(q.x / 9, q.z / 9) < -0.12 || terrain.roadDistAt(q.x, q.z) < path.wall + 0.2 || nearest(path, q.x, q.z).d < path.wall + 0.8 || look.keepOut?.(q.x, q.z)) continue;
    const size = 0.8 + random() * 0.8, at = { x: q.x, y: terrain.heightAt(q.x, q.z), z: q.z, yaw: random() * TAU, sx: size, sy: size, sz: size };
    if (off > 2.6 && random() < 0.09) shrubs.push({ ...at, color: look.leaf(random, false).multiplyScalar(0.8) });
    else tufts.push({ ...at, color: blade.clone().multiplyScalar(0.75 + random() * 0.6) });
  }
  // Things this low stand behind the barrier: a wet road never reflects them, so keep them out of the mirror.
  const low = new Group();
  low.add(instances(grassTuft(), leaf, tufts, { cell: 110 }), instances(shrub(), leaf, shrubs, { cell }));
  const stone = new IcosahedronGeometry(1, 1), sp = stone.getAttribute('position');
  for (let i = 0; i < sp.count; i++) { const n = 0.8 + 0.35 * noise2(sp.getX(i) * 2.1 + 4, sp.getY(i) * 2.1 + sp.getZ(i) * 1.7); sp.setXYZ(i, sp.getX(i) * n, sp.getY(i) * n, sp.getZ(i) * n); }
  stone.computeVertexNormals();
  low.add(instances(stone, new MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true }), rocks, { cell: 130 }));
  low.traverse((o) => o.layers.set(1));
  group.add(low);
}

export function touge(b: TrackBuilder, terrain: Terrain, density: number): Scenery {
  const { path } = b, group = new Group(), random = rng(86);
  b.road(); b.barriers('rail'); b.tunnels(0x7c776e); b.startGantry();
  hills(b, terrain, density, group, random);
  hairpinLamps(b, group, 0xffa552);
  torii(path, group, [0.095, 0.44]);
  ranges(group, [[760, 190, 0x0d1424, 3], [1050, 330, 0x131c33, 11]]);
  town(group, random);
  return { group, solids: [], update: () => undefined };
}

/** Lone lamps at the hairpins. */
export function hairpinLamps(b: TrackBuilder, group: Group, color: number): void {
  const { path } = b;

  const lampSpecs: InstanceSpec[] = [], p = { x: 0, y: 0, z: 0 };
  let lastS = -99;
  for (let i = 0; i < path.count; i++) {
    const s = i * path.step, k = path.curvature[i];
    if ((Math.abs(k) < 0.026 && s > 30) || s - lastS < 62 || path.inRange(s, path.def.tunnels)) continue;
    const side = k > 0 ? -1 : 1;
    lastS = s;
    path.pointAt(s, side * (path.wall + 1.3), p);
    lampSpecs.push({ x: p.x, y: p.y - 0.4, z: p.z, yaw: Math.atan2(-path.tz[i] * -side, path.tx[i] * -side) - Math.PI / 2 });
    path.pointAt(s, side * (path.wall - 0.9), p);
    b.lamps.push({ x: p.x, y: p.y + 6.6, z: p.z, s });
  }
  group.add(instances(merge([new CylinderGeometry(0.08, 0.13, 7.2, 8).translate(0, 3.6, 0), place(new CylinderGeometry(0.05, 0.05, 2.2, 6), 1.1, 7.15, 0, 0, 0, Math.PI / 2)]), new MeshStandardMaterial({ color: 0x4a4f55, roughness: 0.7 }), lampSpecs));
  group.add(instances(place(new BoxGeometry(0.7, 0.07, 0.26), 2.1, 7.05, 0), glow(color, 5), lampSpecs));
}

/** Torii gates over the road, with lanterns. */
export function torii(path: TrackPath, group: Group, at: number[]): void {
  const p = { x: 0, y: 0, z: 0 };
  const wood: BufferGeometry[] = [], lantern: BufferGeometry[] = [];
  for (const f of at) {
    const s = f * path.length, yaw = path.headingAt(s), w = path.wall + 1.2;
    path.pointAt(s, 0, p);
    const put = (geo: BufferGeometry, list: BufferGeometry[]) => list.push(geo.rotateY(yaw).translate(p.x, p.y, p.z));
    for (const e of [-1, 1]) {
      put(new CylinderGeometry(0.28, 0.36, 8.4, 14).translate(e * w, 3.4, 0), wood);
      put(new SphereGeometry(0.3, 12, 10).scale(1, 1.25, 1).translate(e * (w - 1.6), 5.1, 0), lantern);
    }
    put(new BoxGeometry(w * 2 + 3.4, 0.5, 0.6).translate(0, 7.8, 0), wood);
    put(new BoxGeometry(w * 2 + 4, 0.26, 0.8).translate(0, 8.15, 0), wood);
    put(new BoxGeometry(w * 2 + 0.8, 0.36, 0.34).translate(0, 6.4, 0), wood);
  }
  group.add(new Mesh(merge(wood), new MeshStandardMaterial({ color: 0xb23422, roughness: 0.6, emissive: 0x3a0a04, emissiveIntensity: 0.5 })), new Mesh(merge(lantern), glow(0xffb060, 3)));
}

/** Mountain ranges on the horizon: [radius, height, colour, seed]. */
export function ranges(group: Group, list: [number, number, number, number][], x0 = 0, z0 = 0): void {
  for (const [radius, height, color, seed] of list) {
    const pos: number[] = [], idx: number[] = [], n = 160;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * TAU, x = Math.cos(a), z = Math.sin(a);
      const h = height * (0.42 + 0.4 * noise2(x * 3 + seed, z * 3) + 0.2 * noise2(x * 9, z * 9 + seed) + 0.09 * noise2(x * 27, z * 27));
      pos.push(x * radius, -60, z * radius, x * (radius + 60), Math.max(h, 20), z * (radius + 60));
      if (i) { const k = i * 2; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); }
    }
    const range = new BufferGeometry();
    range.setAttribute('position', new Float32BufferAttribute(pos, 3));
    range.setIndex(idx);
    range.translate(x0, 0, z0);
    group.add(new Mesh(range, new MeshBasicMaterial({ color, side: DoubleSide, fog: false })));
  }
}

/** Lights of a town far below. */
export function town(group: Group, random: () => number): void {
  const town: number[] = [], tint: number[] = [];
  for (let i = 0; i < 700; i++) {
    const a = 2.1 + random() * 1.5, r = 560 + random() * 190;
    town.push(Math.cos(a) * r, -16 + random() * 7, Math.sin(a) * r);
    const c = new Color(random() < 0.7 ? 0xffb56a : 0xcfe4ff).multiplyScalar(0.5 + random());
    tint.push(c.r, c.g, c.b);
  }
  const tg = new BufferGeometry();
  tg.setAttribute('position', new Float32BufferAttribute(town, 3));
  tg.setAttribute('color', new Float32BufferAttribute(tint, 3));
  group.add(new Points(tg, new PointsMaterial({ size: 2.1, sizeAttenuation: false, vertexColors: true, fog: false })));
}

/** What keeps a port busy at night: lorries waiting, pallets and drums, floodlight masts, pipe bridges, fences, and a ship at the quay. */
function yardLife(path: TrackPath, group: Group, solids: SolidBox[], random: () => number, density: number, free: (x: number, z: number, hx: number, hz: number, gap: number) => boolean, claim: (x: number, z: number, hx: number, hz: number) => void): void {
  const box = (w: number, h: number, d: number, x: number, y: number, z: number) => place(new BoxGeometry(w, h, d), x, y, z), p = { x: 0, y: 0, z: 0 };
  // Everything here stands under the same floodlights.
  const lit = (color: number, rough = 0.75, metal = 0.15, power = 0.34) => {
    const m = new MeshStandardMaterial({ color, roughness: rough, metalness: metal });
    m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', `totalEmissiveRadiance += diffuseColor.rgb * vec3(1., .74, .46) * ${power.toFixed(3)};`); };
    m.customProgramCacheKey = () => `yard-${power}`;
    return m;
  };
  const spot = (from: number, to: number, half: number, gap: number): InstanceSpec | null => {
    const s = random() * path.length, side = random() < 0.5 ? -1 : 1;
    if (path.inRange(s, path.def.tunnels) || path.py[path.indexAt(s)] > 0.4) return null;
    path.pointAt(s, side * (path.wall + from + random() * (to - from)), p);
    if (!free(p.x, p.z, half, half, gap)) return null;
    return { x: p.x, y: 0, z: p.z, yaw: path.headingAt(s) };
  };
  const scatter = (count: number, from: number, to: number, half: number, gap: number): InstanceSpec[] => { const list: InstanceSpec[] = []; for (let k = 0; k < count * 9 && list.length < count; k++) { const at = spot(from, to, half, gap); if (at) { claim(at.x, at.z, half * 0.7, half * 0.7); list.push(at); } } return list; };
  const wall = (list: InstanceSpec[], hx: number, hy: number, hz: number) => { for (const a of list) solids.push({ x: a.x, y: hy, z: a.z, hx, hy, hz, yaw: a.yaw ?? 0 }); };

  const wheel = (x: number, z: number) => place(new CylinderGeometry(0.52, 0.52, 0.34, 14), x, 0.52, z, 0, 0, Math.PI / 2);
  const lorries = scatter(Math.round(22 * density), 4, 15, 6.5, 3.2), cabs = [0xb9c0c6, 0x8f2f24, 0x2b5278, 0xc08a1d, 0x2f4a3a].map((c) => new Color(c));
  for (const l of lorries) l.color = cabs[Math.floor(random() * cabs.length)];
  group.add(
    instances(merge([box(2.5, 2.7, 9.4, 0, 2.55, 2.2)]), lit(0xa9adb0, 0.55, 0.3), lorries),
    instances(merge([box(2.45, 2.3, 2, 0, 2.05, -4.5), box(2.3, 0.6, 1.9, 0, 3.4, -4.3), box(2.45, 0.7, 1, 0, 1, -5.3)]), lit(0xffffff, 0.4, 0.2, 0.3), lorries),
    instances(merge([box(2.2, 0.95, 0.06, 0, 2.55, -5.52), box(0.05, 0.8, 1, 1.24, 2.5, -4.7), box(0.05, 0.8, 1, -1.24, 2.5, -4.7)]), new MeshStandardMaterial({ color: 0x0b1016, roughness: 0.1, metalness: 0.5 }), lorries),
    instances(merge([box(1.1, 0.3, 11.4, 0, 0.95, 1), ...[-1.05, 1.05].flatMap((x) => [-4.5, 3.9, 5.1, -2.2].map((z) => wheel(x, z)))]), lit(0x1a1c20, 0.9, 0, 0.3), lorries),
    instances(merge([-1, 1].map((x) => box(0.34, 0.16, 0.05, x, 1.1, 6.93))), glow(0xff2418, 2.2), lorries),
    instances(merge([-0.9, 0.9, -0.3, 0.3].map((x) => box(0.16, 0.06, 0.05, x, 3.72, -5.26))), glow(0xffb04a, 2.5), lorries),
  );
  wall(lorries, 1.3, 1.9, 6.2);

  const pallets = scatter(Math.round(80 * density), 2.4, 16, 1.4, 1.4), goods = [0x8a6a45, 0xa58458, 0x55707f, 0xb7b2a4].map((c) => new Color(c));
  for (const a of pallets) { a.sy = 0.6 + random() * 1.1; a.yaw! += (random() - 0.5) * 0.5; a.color = goods[Math.floor(random() * goods.length)]; }
  group.add(instances(merge([box(1.2, 1.15, 1, 0, 0.72, 0), box(1.25, 0.14, 1.05, 0, 0.07, 0), box(1.2, 0.9, 1, 1.4, 0.6, 0.1), box(1.25, 0.14, 1.05, 1.4, 0.07, 0.1)]), lit(0xffffff, 0.95, 0), pallets));
  const drums = scatter(Math.round(36 * density), 2.4, 14, 1.3, 1.4), hues = [0x2b5f8f, 0xa63b25, 0x3f6b46, 0xc49a2c].map((c) => new Color(c));
  for (const a of drums) a.color = hues[Math.floor(random() * hues.length)];
  const drum = (x: number, z: number, y = 0) => [place(new CylinderGeometry(0.3, 0.3, 0.88, 14), x, y + 0.44, z), place(new CylinderGeometry(0.315, 0.315, 0.04, 14), x, y + 0.3, z), place(new CylinderGeometry(0.315, 0.315, 0.04, 14), x, y + 0.6, z)];
  group.add(instances(merge([...drum(0, 0), ...drum(0.66, 0.05), ...drum(0.3, 0.6), ...drum(-0.5, 0.55), ...drum(0.3, 0.25, 0.9)]), lit(0xffffff, 0.5, 0.35), drums));

  const masts = scatter(24, 2.6, 5, 0.8, 1.6);
  for (const m of masts) { const n = nearest(path, m.x, m.z).i; m.yaw = Math.atan2(path.px[n] - m.x, path.pz[n] - m.z); }
  group.add(
    instances(merge([new CylinderGeometry(0.16, 0.32, 21, 10).translate(0, 10.5, 0), box(4.4, 0.22, 0.22, 0, 21, 0), box(4.4, 0.22, 0.22, 0, 20, 0), box(1.3, 0.7, 1.3, 0, 0.35, 0)]), lit(0x6c7178, 0.5, 0.5, 0.15), masts),
    instances(merge([-1.7, -0.6, 0.6, 1.7].flatMap((x) => [20, 21].map((y) => place(new BoxGeometry(0.8, 0.5, 0.12), x, y, 0.3, 0.5)))), glow(0xffd29a, 7), masts),
  );
  wall(masts, 0.5, 10, 0.5);

  // Pipe bridges over the road: a landmark for the next corner.
  const frame: BufferGeometry[] = [], pipes: BufferGeometry[] = [], marks: BufferGeometry[] = [];
  for (const f of [0.17, 0.37, 0.6, 0.86]) {
    const s = f * path.length, yaw = path.headingAt(s), i = path.indexAt(s), y = path.py[i];
    if (path.inRange(s, path.def.tunnels) || Math.abs(path.curvature[i]) > 0.004) continue;
    path.pointAt(s, 0, p);
    const put = (g: BufferGeometry, list: BufferGeometry[]) => list.push(g.rotateY(yaw).translate(p.x, 0, p.z)), w = path.wall + 2.2, h = y + 7.4;
    for (const e of [-1, 1]) {
      for (const z of [-1.3, 1.3]) put(box(0.4, h + 2.2, 0.4, e * w, (h + 2.2) / 2, z), frame);
      put(box(0.3, 0.3, 2.6, e * w, h, 0), frame);
      const at = new Vector3(e * w, 0, 0).applyAxisAngle(new Vector3(0, 1, 0), yaw);
      solids.push({ x: p.x + at.x, y: h / 2, z: p.z + at.z, hx: 0.3, hy: h / 2, hz: 1.6, yaw });
    }
    for (const z of [-1.3, 1.3]) { put(box(w * 2 + 9, 0.35, 0.3, 0, h, z), frame); put(box(w * 2 + 9, 0.25, 0.25, 0, h + 2.1, z), frame); for (let x = -w; x < w; x += 2.6) put(place(new BoxGeometry(0.14, 2.9, 0.14), x + 1.3, h + 1.05, z, 0, 0, (Math.round(x) % 2 ? 1 : -1) * 0.75), frame); }
    for (const [z, r, q] of [[-0.8, 0.36, 0.55], [0, 0.26, 0.45], [0.7, 0.42, 0.62], [-0.3, 0.2, 1.3]]) put(place(new CylinderGeometry(r, r, w * 2 + 26, 14), 0, h + q, z, 0, 0, Math.PI / 2), pipes);
    for (let x = -w + 2; x < w; x += 4) put(box(0.5, 0.12, 0.12, x, h - 0.24, 1.48), marks);
  }
  if (frame.length) group.add(new Mesh(merge(frame), lit(0x7a5a2a, 0.7, 0.3, 0.4)), new Mesh(merge(pipes), lit(0x9aa0a4, 0.35, 0.6, 0.25)), new Mesh(merge(marks), glow(0xffb55a, 4)));

  // A container ship alongside, south of the long straight.
  const hull: BufferGeometry[] = [box(250, 15, 32, 0, 5, 0), box(18, 11, 26, 130, 7, 0), box(16, 32, 29, -92, 27, 0), box(9, 5, 36, -92, 42, 0), box(1, 14, 1, -92, 51, 0)], windows: BufferGeometry[] = [], cargo: InstanceSpec[] = [], colours = [0x8a3422, 0x28567a, 0x2f6648, 0x9a7028, 0x6c7074, 0x6f2a30].map((c) => new Color(c));
  const sx = -40, sz = -250;
  for (let d = 0; d < 7; d++) for (let x = -7; x <= 7; x += 2) windows.push(box(1.1, 0.9, 0.2, -92 + x, 17 + d * 3.6, 14.6));
  windows.push(box(15, 1.6, 0.2, -92, 42.4, 18.1));
  for (let x = -68; x < 112; x += 13) for (let z = -12; z <= 12; z += 2.6) { const n = 2 + Math.floor(random() * 4); for (let l = 0; l < n; l++) cargo.push({ x: sx + x, y: 13.8 + l * 2.6, z: sz + z, yaw: Math.PI / 2, color: colours[Math.floor(random() * colours.length)] }); }
  const at = (list: BufferGeometry[]) => merge(list).translate(sx, 0, sz);
  group.add(new Mesh(at(hull), lit(0x39454f, 0.7, 0.2, 0.3)), new Mesh(at(windows), glow(0xffdfae, 2.4)), instances(new BoxGeometry(2.44, 2.59, 12.19), lit(0xffffff, 0.7, 0.2, 0.3), cargo, { cell: 400 }));
}

export function industrial(b: TrackBuilder, density: number): Scenery {
  const { path } = b, group = new Group(), random = rng(909), solids: SolidBox[] = [], sheds: Block[] = [];
  b.road(); b.ground('yard', 2600); b.barriers('concrete'); b.streetLamps('yard'); b.tunnels(0x86806f); b.viaduct(); b.startGantry();
  const taken: { x: number; z: number; r: number }[] = [];
  const free = (x: number, z: number, hx: number, hz: number, gap: number) => rectClearance(path, x, z, hx, hz) > path.wall + gap && !taken.some((t) => Math.hypot(t.x - x, t.z - z) < t.r + Math.hypot(hx, hz));
  const claim = (x: number, z: number, hx: number, hz: number) => taken.push({ x, z, r: Math.hypot(hx, hz) });

  for (let k = 0; k < 900; k++) {
    const x = -760 + random() * 1480, z = -330 + random() * 960, hx = 13 + random() * 20, hz = 11 + random() * 13, h = 8 + random() * 11;
    const near = nearest(path, x, z);
    if (near.d > 250 || !free(x, z, hx, hz, 4.5)) continue;
    claim(x, z, hx * 0.86, hz * 0.86);
    sheds.push({ x, y: h / 2, z, hx, hy: h / 2, hz, yaw: 0, look: [random(), random(), random(), random()], color: new Color([0x6b6f70, 0x7a5f4a, 0x4f5f66, 0x71705f][Math.floor(random() * 4)]).multiplyScalar(0.7), near });
    if (sheds.length > 80) break;
  }
  group.add(blockMesh(sheds, 'shed'));
  solids.push(...sheds);

  // Container stacks along the main straight and wherever there is room.
  const boxes: InstanceSpec[] = [], paint = [0x9c3a24, 0x24557d, 0x2d6a4a, 0xa9772a, 0x6e7278, 0x7c2630, 0x3b4f8a];
  for (let k = 0; k < 5200 * density && boxes.length < 820; k++) {
    const i = Math.floor(random() * path.count), side = random() < 0.5 ? -1 : 1, off = path.wall + 4.4 + random() ** 1.6 * 34, turn = Math.round(Math.atan2(path.tx[i], path.tz[i]) / (Math.PI / 2)) % 2 !== 0;
    const x = path.px[i] - path.tz[i] * off * side, z = path.pz[i] + path.tx[i] * off * side, hx = turn ? 6.1 : 1.25, hz = turn ? 1.25 : 6.1;
    if (rectClearance(path, x, z, hx, hz) < path.wall + 2.6 || taken.some((t) => Math.hypot(t.x - x, t.z - z) < t.r + (t.r < 7 ? 2.4 : 6.3))) continue;
    claim(x, z, hx * 0.55, hz * 0.55);
    const levels = 1 + Math.floor(random() ** 1.4 * 4.2);
    for (let l = 0; l < levels; l++) boxes.push({ x: x + (random() - 0.5) * 0.2, y: 1.3 + l * 2.6, z: z + (random() - 0.5) * 0.2, yaw: turn ? Math.PI / 2 : 0, color: new Color(paint[Math.floor(random() * paint.length)]).multiplyScalar(0.75) });
    solids.push({ x, y: levels * 1.3, z, hx, hy: levels * 1.3, hz, yaw: 0 });
  }
  const steel = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.25 });
  steel.onBeforeCompile = (s) => {
    s.uniforms.tNoise = { value: noiseTexture() };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vP; varying vec3 vNo; varying float vHigh;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = position; vNo = normal; vHigh = instanceMatrix[3].y + position.y;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vP; varying vec3 vNo; varying float vHigh; uniform sampler2D tNoise;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * (.55 + .45 * abs(vNo.x)) * ${YARD_LIGHT.replaceAll('HEIGHT', 'vHigh')};`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        // Rust runs down from the top rail; the lowest box stands in its own shadow.
        float rust = smoothstep(.5, .78, texture2D(tNoise, vec2((vP.z + vP.x) * .11 + vHigh, vP.y * .05)).r * .7 + texture2D(tNoise, vP.zy * .4).g * .35);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.13, .055, .025), rust * .6) * mix(.45, 1., smoothstep(0., 1.1, vHigh));
        float u = abs(vNo.x) > .5 ? vP.z : vP.x; float fade = smoothstep(.9, .2, fwidth(u) * 7.);
        diffuseColor.rgb *= mix(.8, .55 + .55 * smoothstep(-.4, .4, sin(u * 22.)), fade * step(abs(vNo.y), .5));
        diffuseColor.rgb *= 1. - .5 * step(1.18, abs(vP.y));
        diffuseColor.rgb *= 1. - .55 * step(.5, abs(vNo.z)) * step(abs(fract(vP.x / 1.2 + .5) - .5) * 1.2, .03);`);
  };
  group.add(instances(new BoxGeometry(2.44, 2.59, 12.19), steel, boxes));

  // Gantry cranes straddling the yard, stacks and tanks.
  const crane: BufferGeometry[] = [], beacons: InstanceSpec[] = [], floods: BufferGeometry[] = [];
  const addCrane = (x: number, z: number, yaw: number, span: number, h: number) => {
    const list = [-1, 1].flatMap((e) => [
      ...[-1, 1].map((f) => place(new BoxGeometry(1.1, h, 1.1), (e * span) / 2, h / 2, f * 6)),
      place(new BoxGeometry(1.2, 1.2, 14), (e * span) / 2, 1.4, 0), place(new BoxGeometry(0.9, 0.9, 12), (e * span) / 2, h * 0.62, 0),
    ]);
    list.push(place(new BoxGeometry(span * 1.45, 1.8, 1.1), 0, h, -2.4), place(new BoxGeometry(span * 1.45, 1.8, 1.1), 0, h, 2.4), place(new BoxGeometry(4.4, 2.6, 6.4), span * 0.18, h - 1.8, 0), place(new BoxGeometry(0.1, 8, 0.1), span * 0.18, h - 6.6, 0), place(new BoxGeometry(7, 0.4, 2.4), span * 0.18, h - 10.6, 0));
    const f = [-0.3, 0.1, 0.45].map((k) => place(new BoxGeometry(1.2, 0.16, 0.6), span * k, h - 1, -3.1));
    for (const q of list) crane.push(q.rotateY(yaw).translate(x, 0, z));
    for (const q of f) floods.push(q.rotateY(yaw).translate(x, 0, z));
    for (const e of [-1, 1]) {
      const at = new Vector3((e * span) / 2, 0, 0).applyAxisAngle(new Vector3(0, 1, 0), yaw);
      solids.push({ x: x + at.x, y: h / 2, z: z + at.z, hx: 0.8, hy: h / 2, hz: 7, yaw });
      beacons.push({ x: x + at.x, y: h + 1.6, z: z + at.z });
    }
  };
  addCrane(-190, -20, Math.PI / 2, path.wall * 2 + 22, 25);
  addCrane(130, -20, Math.PI / 2, path.wall * 2 + 26, 29);
  addCrane(-330, 312, Math.PI / 2, path.wall * 2 + 24, 24);
  group.add(new Mesh(merge(crane), new MeshStandardMaterial({ color: 0xb98a1e, roughness: 0.6, metalness: 0.3 })), new Mesh(merge(floods), glow(0xffe0b0, 7)));

  const stacks: InstanceSpec[] = [], tanks: InstanceSpec[] = [];
  for (let k = 0; k < 400 && (stacks.length < 9 || tanks.length < 16); k++) {
    const x = -720 + random() * 1400, z = -300 + random() * 900, r = 7 + random() * 5, stack = stacks.length < 9 && random() < 0.4;
    if (nearest(path, x, z).d > 230 || !free(x, z, r, r, 5)) continue;
    claim(x, z, r, r);
    if (stack) { const h = 44 + random() * 34; stacks.push({ x, y: 0, z, sx: 1, sy: h / 50, sz: 1 }); for (const e of [0.5, 0.75, 1]) beacons.push({ x: x + 2.4, y: h * e, z }); solids.push({ x, y: 20, z, hx: 2.6, hy: 20, hz: 2.6, yaw: 0 }); }
    else if (tanks.length < 16) { tanks.push({ x, y: 0, z, sx: r / 8, sy: 0.7 + random() * 0.6, sz: r / 8 }); solids.push({ x, y: 5, z, hx: r * 0.8, hy: 5, hz: r * 0.8, yaw: 0 }); }
  }
  group.add(instances(new CylinderGeometry(1.9, 3, 50, 18).translate(0, 25, 0), new MeshStandardMaterial({ color: 0x6d6660, roughness: 0.9 }), stacks));
  group.add(instances(merge([new CylinderGeometry(8, 8, 11, 28).translate(0, 5.5, 0), new CylinderGeometry(1, 8, 1.6, 28).translate(0, 11.8, 0), new CylinderGeometry(8.15, 8.15, 0.3, 28).translate(0, 7.4, 0)]), new MeshStandardMaterial({ color: 0x9ba0a2, roughness: 0.45, metalness: 0.4 }), tanks));
  const red = glow(0xff2a1c, 5);
  group.add(instances(new BoxGeometry(0.8, 0.8, 0.8), red, beacons));

  yardLife(path, group, solids, random, density, free, claim);

  // Freight lines crossing the circuit.
  const rails: BufferGeometry[] = [], sleepers: InstanceSpec[] = [], signals: BufferGeometry[] = [];
  for (const x of [-60, 300]) {
    for (const o of [0, 4.6]) {
      for (const e of [-0.72, 0.72]) rails.push(place(new BoxGeometry(0.09, 0.05, 900), x + o + e, 0.012, 100));
      for (let z = -340; z < 540; z += 1.5) if (nearest(path, x + o, z).d > path.wall + 0.6) sleepers.push({ x: x + o, y: -0.02, z });
    }
    for (const side of [-1, 1]) {
      signals.push(place(new BoxGeometry(0.28, 0.28, 0.1), x - 4, 2.7, -20 + side * (path.wall + 1.7)), place(new BoxGeometry(0.28, 0.28, 0.1), x - 3.4, 2.7, -20 + side * (path.wall + 1.7)));
      rails.push(place(new CylinderGeometry(0.07, 0.07, 3.2, 8), x - 3.7, 1.6, -20 + side * (path.wall + 1.8)));
    }
  }
  const railMesh = new Mesh(merge(rails), new MeshStandardMaterial({ color: 0xa9adb3, roughness: 0.3, metalness: 0.9 }));
  railMesh.layers.set(1);
  const blink = glow(0xff2a1c, 5);
  group.add(railMesh, instances(new BoxGeometry(2.5, 0.06, 0.24), new MeshStandardMaterial({ color: 0x2b241e, roughness: 1 }), sleepers), new Mesh(merge(signals), blink));

  return {
    group, solids,
    update: (t) => {
      red.color.set(0xff2a1c).multiplyScalar(1.2 + 4 * smoothstep(0.1, 0.9, Math.sin(t * 2.2)));
      blink.color.set(0xff2a1c).multiplyScalar(Math.sin(t * 7) > 0 ? 5 : 0.4);
    },
  };
}
