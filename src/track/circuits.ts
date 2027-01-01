import { BoxGeometry, Color, CylinderGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, SphereGeometry, TorusGeometry } from 'three';
import type { BufferGeometry } from 'three';
import { clamp, rng, TAU } from '../core/math';
import { merge, place } from '../vehicle/geometry';
import type { SolidBox } from '../vehicle/PhysicsWorld';
import { broadTree, farTree, firTree, foliageAtlas, foliageMaterial, palm } from './foliage';
import { blockMesh, glow, hills, nearest, ranges, rectClearance, type Block, type HillLook, type Scenery } from './scenery';
import type { Terrain } from './Terrain';
import { instances, type InstanceSpec, type TrackBuilder } from './TrackBuilder';
import type { TrackPath } from './TrackPath';
import { banners, box, catchFence, cornerBoards, floodMasts, FONT, footbridge, grandstands, kerbs, lit, matte, painted, pits, scoreboard, standing, tyreWalls, water } from './worlds';

type Side = -1 | 1;
const level = () => 0;

/** Places for 30 m grandstands between two points of the lap, leaving out those that would stand on another piece of road. */
function standRow(path: TrackPath, from: number, to: number, side: Side): [number, Side][] {
  const out: [number, Side][] = [], p = { x: 0, y: 0, z: 0 };
  for (let s = from; s <= to; s += 32.5) {
    const clear = [-15, 0, 15].every((d) => [5, 18].every((off) => { path.pointAt(s + d, side * (path.wall + off), p); return nearest(path, p.x, p.z).d > path.wall + off - 2.6; }));
    if (clear) out.push([s, side]);
  }
  return out;
}

// --- Road courses in the hills ----------------------------------------------------------------------

interface HillCircuit {
  seed: number; look: HillLook; names: [number, string][];
  /** Everything below is measured in fractions of the lap. */
  stands: [number, number, Side][]; boards: [number, number, Side][]; screens: [number, Side, string][]; bridges: [number, number][]; fences: [number, number, Side][];
  skyline: [number, number, number, number][];
}

function hillCircuit(b: TrackBuilder, terrain: Terrain, density: number, c: HillCircuit): Scenery {
  const { path } = b, group = new Group(), random = rng(c.seed), L = path.length, aprons = path.def.aprons!;
  b.road(); b.barriers('rail'); b.streetLamps('yard'); b.startGantry();
  kerbs(path, group);
  hills(b, terrain, density, group, random, {
    ...c.look,
    keepOut: (x, z) => {
      const { d, i } = nearest(path, x, z), t = i / path.count, side = (z - path.pz[i]) * path.tx[i] - (x - path.px[i]) * path.tz[i];
      return aprons.some(([a, e, k, width]) => t >= a - 0.004 && t <= e + 0.004 && side * k > 0 && d < path.wall + width + 5);
    },
  });
  pits(path, group);
  grandstands(path, group, c.stands.flatMap(([a, e, side]) => standRow(path, a * L, e * L, side)), random);
  banners(path, group, c.boards.map(([a, e, side]) => [a * L, e * L, side]), random);
  for (const [f, side, title] of c.screens) scoreboard(path, group, f * L, side, 8, title);
  for (const [f, sponsor] of c.bridges) footbridge(path, group, f * L, sponsor);
  cornerBoards(path, group, c.names);
  tyreWalls(path, group);
  catchFence(path, group, c.fences.map(([a, e, side]) => [a * L, e * L, side]));
  floodMasts(path, group, Math.round(L / 170), (x, z) => terrain.heightAt(x, z));
  let x = 0, z = 0;
  for (let i = 0; i < path.count; i++) { x += path.px[i] / path.count; z += path.pz[i] / path.count; }
  ranges(group, c.skyline, x, z);
  return { group, solids: [], update: () => undefined };
}

export function laguna(b: TrackBuilder, terrain: Terrain, density: number): Scenery {
  return hillCircuit(b, terrain, density, {
    seed: 1957,
    // Dry summer grass with live oaks scattered over it.
    look: { grass: ['vec3(.085, .062, .024)', 'vec3(.175, .128, .05)'], trees: 5200, rocks: 260, gap: 10, pines: 0.06, cell: 230, leaf: (r, pine) => new Color().setHSL(pine ? 0.3 : 0.2 + r() * 0.06, 0.34, 0.06 + r() * 0.05) },
    names: [[0.075, 'Andretti Hairpin'], [0.18, 'Turn 3'], [0.245, 'Turn 4'], [0.385, 'Turn 5'], [0.48, 'Turn 6'], [0.56, 'Rahal Straight'], [0.645, 'The Corkscrew'], [0.695, 'Rainey Curve'], [0.8, 'Turn 10'], [0.9, 'Turn 11']],
    stands: [[-0.055, 0.03, -1], [0.092, 0.128, -1], [0.655, 0.69, 1]],
    boards: [[-0.06, 0.06, -1], [0.14, 0.19, 1], [0.26, 0.34, 1], [0.38, 0.45, -1], [0.5, 0.58, 1], [0.6, 0.66, -1], [0.7, 0.78, 1], [0.82, 0.9, -1]],
    screens: [[0.045, -1, 'LAGUNA SECA'], [0.37, 1, 'TURN 5'], [0.63, 1, 'CORKSCREW']], bridges: [[0.03, 1], [0.34, 3], [0.55, 2]],
    fences: [[-0.06, 0.04, -1], [0.65, 0.69, 1]], skyline: [[1000, 130, 0x3a2e3c, 3], [1280, 210, 0x54404c, 11]],
  });
}

export function atlanta(b: TrackBuilder, terrain: Terrain, density: number): Scenery {
  return hillCircuit(b, terrain, density, {
    seed: 1970,
    // Red clay shows through the grass; the pines stand close and tall.
    look: { grass: ['vec3(.095, .04, .02)', 'vec3(.055, .085, .03)'], trees: 24000, rocks: 60, gap: 8, pines: 0.86, cell: 230, leaf: (r, pine) => new Color().setHSL(pine ? 0.31 + r() * 0.05 : 0.22 + r() * 0.07, 0.38, 0.08 + r() * 0.06) },
    names: [[0.07, 'Turn 1'], [0.155, 'The Esses'], [0.285, 'Turn 5'], [0.36, 'Turn 6'], [0.42, 'Turn 7'], [0.5, 'Back Straight'], [0.72, 'Turn 10a'], [0.835, 'Turn 11'], [0.86, 'Turn 12']],
    stands: [[-0.055, 0.03, -1], [0.105, 0.14, -1], [0.745, 0.8, -1]],
    boards: [[-0.06, 0.07, -1], [0.13, 0.17, 1], [0.24, 0.3, -1], [0.35, 0.39, 1], [0.46, 0.56, -1], [0.62, 0.72, 1], [0.8, 0.86, 1]],
    screens: [[0.05, -1, 'ROAD ATLANTA'], [0.27, 1, 'THE ESSES'], [0.71, 1, 'TURN 10']], bridges: [[0.055, 4], [0.47, 0], [0.815, 5]],
    fences: [[-0.06, 0.05, -1], [0.74, 0.8, -1]], skyline: [[1000, 90, 0x1e2a40, 7], [1280, 130, 0x2c3a58, 19]],
  });
}

// --- Daytona ----------------------------------------------------------------------------------------

/** A belt of trees round a flat site. */
function treeBelt(b: TrackBuilder, group: Group, random: () => number, count: number, gap: number, palms: number): void {
  const { path } = b, pine: InstanceSpec[] = [], round: InstanceSpec[] = [], fronds: InstanceSpec[] = [], far: InstanceSpec[] = [];
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (let i = 0; i < path.count; i++) { x0 = Math.min(x0, path.px[i]); x1 = Math.max(x1, path.px[i]); z0 = Math.min(z0, path.pz[i]); z1 = Math.max(z1, path.pz[i]); }
  for (let k = 0; k < count; k++) {
    const x = x0 - 240 + random() * (x1 - x0 + 480), z = z0 - 240 + random() * (z1 - z0 + 480);
    if (x > x0 - gap && x < x1 + gap && z > z0 - gap && z < z1 + gap) continue;
    const d = nearest(path, x, z).d, s = 0.85 + random() * 0.6, at = { x, y: -0.1, z, yaw: random() * TAU, sx: s, sy: s * (0.9 + random() * 0.3), sz: s, color: new Color().setHSL(0.25 + random() * 0.09, 0.36, 0.07 + random() * 0.06) };
    if (d < 90 && random() < palms) fronds.push(at); else (d > 110 ? far : random() < 0.5 ? pine : round).push(at);
  }
  const leaf = foliageMaterial(foliageAtlas(), b.live.uTime);
  group.add(instances(firTree(7, 4), leaf, pine), instances(broadTree(3, 2.5), leaf, round), instances(farTree('fir'), leaf, far), instances(palm(), leaf, fronds));
}

export function daytona(b: TrackBuilder, density: number): Scenery {
  const { path } = b, group = new Group(), random = rng(1959), L = path.length, solids: SolidBox[] = [], time = { value: 0 };
  b.road(); b.ground('grass', 3200); b.barriers('concrete'); b.viaduct(); b.streetLamps('yard'); b.startGantry();
  // The crowd sits along the whole front stretch, on the outside.
  grandstands(path, group, standRow(path, -300, 300, 1), random);
  grandstands(path, group, standRow(path, 0.46 * L, 0.6 * L, 1), random);
  banners(path, group, [[0, L, 1]], random);
  catchFence(path, group, [[0, L, 1]]);
  floodMasts(path, group, 30, level, 1);
  for (const [f, side, title] of [[0.1, -1, 'DAYTONA'], [0.5, -1, 'BACK STRETCH'], [0.93, -1, 'LEADERBOARD']] as const) scoreboard(path, group, f * L, side, 16, title);
  treeBelt(b, group, random, 5200 * density, 70, 0.35);

  // The lake inside the track, with lit water.
  const lake = new Mesh(new PlaneGeometry(420, 120).rotateX(-Math.PI / 2), water(time));
  lake.position.set(0, -0.02, -50); lake.layers.set(1); group.add(lake);
  const shore: BufferGeometry[] = [];
  for (const [x, z, hx, hz] of [[0, -110.5, 212, 1], [0, 10.5, 212, 1], [-211, -50, 1, 60], [211, -50, 1, 60]]) { shore.push(box(hx * 2, 0.5, hz * 2, x, 0.2, z)); solids.push({ x, y: 0.3, z, hx, hy: 0.4, hz, yaw: 0 }); }
  group.add(new Mesh(merge(shore), matte(0x7b776a)));

  // Pit road and garages in the infield, motorhomes round the lake.
  const tarmac = new Mesh(box(620, 0.06, 84, 0, -0.02, 205), matte(0x24262b, 0.95)); tarmac.receiveShadow = true;
  const pale: BufferGeometry[] = [], inside: BufferGeometry[] = [], roof: BufferGeometry[] = [];
  for (let k = 0; k < 4; k++) {
    const x = -225 + k * 150;
    pale.push(box(112, 0.5, 16, x, 5.4, 205), box(112, 5, 0.4, x, 2.6, 205), ...Array.from({ length: 15 }, (_, i) => box(0.35, 5, 16, x - 56 + i * 8, 2.6, 205)));
    inside.push(box(110, 0.08, 14, x, 5.1, 205)); roof.push(box(114, 0.35, 18, x, 5.85, 205));
    solids.push({ x, y: 3, z: 205, hx: 56, hy: 3, hz: 8, yaw: 0 });
  }
  pale.push(box(9, 34, 9, 0, 17, 160)); inside.push(box(10.2, 2.4, 10.2, 0, 31, 160), box(10.2, 1, 10.2, 0, 24, 160)); roof.push(box(12, 0.6, 12, 0, 34.4, 160));
  solids.push({ x: 0, y: 10, z: 160, hx: 4.5, hy: 10, hz: 4.5, yaw: 0 });
  group.add(tarmac, new Mesh(merge(pale), matte(0xb9bdc4, 0.8)), new Mesh(merge(inside), glow(0xfff0d8, 1.4)), new Mesh(merge(roof), matte(0x9c1f24, 0.6, 0.2)));
  const homes: InstanceSpec[] = [], tones = [0xd8d6cf, 0xbfc7cf, 0xcdbf9f, 0x8fa4b4].map((c) => new Color(c));
  for (let k = 0; k < 700 && homes.length < 130 * density; k++) {
    const x = -470 + random() * 940, z = -125 + random() * 290;
    if (nearest(path, x, z).d < path.wall + 14 || (Math.abs(x) < 222 && z < 20) || (Math.abs(x) < 20 && z > 140) || homes.some((h) => Math.hypot(h.x - x, h.z - z) < 11)) continue;
    homes.push({ x, y: 0, z, yaw: random() * TAU, color: tones[Math.floor(random() * 4)] });
    solids.push({ x, y: 1.5, z, hx: 1.2, hy: 1.5, hz: 3.6, yaw: homes.at(-1)!.yaw! });
  }
  group.add(instances(merge([box(2.4, 2.5, 7.4, 0, 1.75, 0), box(2.2, 0.5, 6.6, 0, 0.35, 0)]), matte(0xffffff, 0.6), homes), instances(merge([box(2.46, 0.7, 1.2, 0, 2.1, 1.4), box(2.46, 0.7, 1.4, 0, 2.1, -1.2)]), glow(0xffca86, 1.3), homes));
  return { group, solids, update: (t) => { time.value = t; } };
}

// --- Long Beach -------------------------------------------------------------------------------------

export function longbeach(b: TrackBuilder, density: number): Scenery {
  const { path } = b, group = new Group(), random = rng(1975), solids: SolidBox[] = [], L = path.length, time = { value: 0 }, p = { x: 0, y: 0, z: 0 }, SHORE = 152;
  b.road(); b.ground('yard', 3200); b.barriers('concrete'); b.streetLamps('yard'); b.startGantry();
  grandstands(path, group, [...standRow(path, 20, 330, -1), ...standRow(path, 0.55 * L, 0.66 * L, -1)], random);
  banners(path, group, [[-60, 820, -1], [0.44 * L, 0.7 * L, 1]], random);
  catchFence(path, group, [[0, L, -1], [0, L, 1]]);
  tyreWalls(path, group);
  cornerBoards(path, group, [[0.27, 'Turn 1'], [0.32, 'The Fountain'], [0.385, 'Turn 5'], [0.5, 'Seaside Way'], [0.755, 'Turn 8'], [0.83, 'Turn 9'], [0.91, 'The Hairpin']]);
  scoreboard(path, group, 0.235 * L, 1, 7, 'LONG BEACH'); scoreboard(path, group, 0.62 * L, -1, 20, 'SEASIDE WAY');
  footbridge(path, group, 0.14 * L, 1); footbridge(path, group, 0.56 * L, 6);

  // Hotels and offices inland, nothing between the road and the water.
  const blocks: Block[] = [];
  for (let gx = -9; gx <= 10; gx++) for (let gz = -8; gz <= 1; gz++) {
    const x = gx * 74 + (random() - 0.5) * 12, z = gz * 62 - 10 + (random() - 0.5) * 8, hx = 15 + random() * 14, hz = 13 + random() * 11;
    const d = nearest(path, x, z);
    if (z + hz > 90 || d.d > 430 || rectClearance(path, x, z, hx, hz) < path.wall + 9) continue;
    const tall = random() ** 2, h = clamp(9 + tall * 88 * (gz < -3 ? 1.1 : 0.6), 8, 110);
    blocks.push({ x, y: h / 2, z, hx, hy: h / 2, hz, yaw: 0, look: [random(), random(), random(), random()], color: new Color([0xb3a48e, 0x9a9ca4, 0xa88c7c, 0x7f8894][Math.floor(random() * 4)]).multiplyScalar(0.5 + random() * 0.35), near: d });
  }
  group.add(blockMesh(blocks, 'city'));
  solids.push(...blocks);

  // Palms along every straight.
  const palms: InstanceSpec[] = [];
  for (let s = 0; s < L; s += 15) for (const side of [-1, 1]) {
    path.pointAt(s + (side > 0 ? 7 : 0), side * (path.wall + 2.9), p);
    if (nearest(path, p.x, p.z).d < path.wall + 2.4 || random() > 0.5 + density * 0.5) continue;
    const size = 0.85 + random() * 0.35;
    palms.push({ x: p.x, y: -0.1, z: p.z, yaw: random() * TAU, sx: size, sy: size * (0.9 + random() * 0.25), sz: size, color: new Color().setHSL(0.24 + random() * 0.05, 0.4, 0.1 + random() * 0.05) });
    solids.push({ x: p.x, y: 4, z: p.z, hx: 0.2, hy: 4, hz: 0.2, yaw: 0 });
  }
  for (let k = 0; k < 160 * density; k++) { const x = -640 + random() * 1380, z = 62 + random() * 82, d = nearest(path, x, z).d; if (d > path.wall + 22) palms.push({ x, y: -0.1, z, yaw: random() * TAU, sx: 1, sy: 0.8 + random() * 0.5, sz: 1, color: new Color().setHSL(0.25, 0.4, 0.11) }); }
  group.add(instances(palm(), foliageMaterial(foliageAtlas(), b.live.uTime), palms));

  // The harbour: water, a quay, a marina and an old liner with three red funnels.
  const sea = new Mesh(new PlaneGeometry(4200, 1500).rotateX(-Math.PI / 2).translate(0, 0, SHORE + 750), water(time));
  sea.position.y = -0.02; sea.layers.set(1); sea.renderOrder = 1; group.add(sea);
  group.add(new Mesh(box(3000, 1, 0.8, 0, 0.45, SHORE), matte(0x6a675f)), new Mesh(box(3000, 0.06, 0.5, 0, 0.98, SHORE), glow(0xffd9a0, 0.8)));
  solids.push({ x: 0, y: 0.5, z: SHORE, hx: 1500, hy: 0.6, hz: 0.4, yaw: 0 });
  const boats: InstanceSpec[] = [];
  for (let k = 0; k < 90 * density; k++) boats.push({ x: -560 + (k % 30) * 19 + random() * 3, y: 0, z: SHORE + 16 + Math.floor(k / 30) * 22, yaw: random() * 0.1, sx: 1, sy: 0.8 + random() * 0.5, sz: 1 });
  group.add(instances(merge([place(new SphereGeometry(1, 10, 6), 0, 0, 0).scale(1.3, 0.9, 4.2), place(new CylinderGeometry(0.06, 0.09, 12, 5), 0, 6, 0), box(0.06, 0.06, 4, 0, 1.9, 1.8), box(1.3, 0.6, 2, 0, 1, 0.4)]), matte(0xe6e4dc, 0.5), boats), instances(new BoxGeometry(0.14, 0.14, 0.14), glow(0xfff2cf, 4), boats.map((q) => ({ ...q, y: 12.1 * q.sy!, sy: 1 }))));
  const ship = new Group(), lights: BufferGeometry[] = [];
  for (let d = 0; d < 3; d++) for (let x = -118; x <= 118; x += 4) lights.push(box(1, 0.7, 0.2, x, 15 + d * 3.2, -15.1));
  const funnels = [-46, 0, 44].map((x) => place(new CylinderGeometry(5, 5.4, 17, 22), x, 33, 0, 0, 0, -0.14));
  ship.add(new Mesh(merge([box(270, 13, 30, 0, 5.5, 0), place(new CylinderGeometry(15, 15, 13, 20), 135, 5.5, 0), place(new CylinderGeometry(15, 15, 13, 20), -135, 5.5, 0)]), matte(0x14161b, 0.6, 0.2)));
  ship.add(new Mesh(merge([box(240, 10, 26, -4, 17, 0), box(150, 5, 18, -4, 24, 0)]), new MeshStandardMaterial({ color: 0xded9cc, roughness: 0.7, emissive: 0xffe2b4, emissiveIntensity: 0.16 })));
  ship.add(new Mesh(merge(funnels), new MeshStandardMaterial({ color: 0xa42a1a, roughness: 0.6, emissive: 0xa42a1a, emissiveIntensity: 0.3 })), new Mesh(merge(lights), glow(0xffdfa8, 2.2)));
  ship.position.set(330, 0, SHORE + 150); group.add(ship);

  // The big wheel on the promenade.
  const wheel = new Group(), R = 25, rim: BufferGeometry[] = [new TorusGeometry(R, 0.22, 6, 72), new TorusGeometry(R * 0.72, 0.14, 6, 60)], cabins: BufferGeometry[] = [];
  for (let k = 0; k < 20; k++) { const a = (k / 20) * TAU; rim.push(place(new BoxGeometry(0.16, R, 0.16).translate(0, R / 2, 0), 0, 0, 0, 0, 0, a)); cabins.push(new BoxGeometry(2, 2.2, 1.8).translate(Math.cos(a) * (R + 0.6), Math.sin(a) * (R + 0.6), 0)); }
  wheel.add(new Mesh(merge(rim), glow(0xff6a9a, 1.7)), new Mesh(merge(cabins), glow(0xffd48a, 1)));
  wheel.position.set(60, R + 5, 112); group.add(wheel);
  group.add(new Mesh(merge([-1, 1].flatMap((e) => [-1, 1].map((f) => place(new BoxGeometry(0.9, R + 8, 0.9), 60 + f * 8, (R + 5) / 2, 112 + e * 3, 0, 0, f * 0.28)))), matte(0xd9dce2, 0.5, 0.3)));
  solids.push({ x: 60, y: 5, z: 112, hx: 14, hy: 5, hz: 4, yaw: 0 });
  wheel.matrixAutoUpdate = true;
  ranges(group, [[1250, 90, 0x3a3048, 9]], 60, 0);
  return { group, solids, update: (t) => { time.value = t; wheel.rotation.z = t * 0.06; wheel.updateMatrix(); wheel.updateMatrixWorld(true); } };
}

// --- Drift arena ------------------------------------------------------------------------------------

export function arena(b: TrackBuilder): Scenery {
  const { path } = b, group = new Group(), random = rng(2001), solids: SolidBox[] = [], L = path.length, p = { x: 0, y: 0, z: 0 };
  b.road(); b.ground('yard', 2400); b.barriers('concrete'); b.streetLamps('yard'); b.startGantry();
  kerbs(path, group);
  grandstands(path, group, standRow(path, 0, L - 20, -1), random);
  banners(path, group, [[0, L, -1], [0, L, 1]], random);
  floodMasts(path, group, 16, level);
  for (const [f, side, title] of [[0.06, 1, 'DRIFT ARENA'], [0.34, 1, 'JUDGES'], [0.72, 1, 'TOP 16']] as const) scoreboard(path, group, f * L, side, 6, title);

  // Clipping points: striped poles at each apex, where a judge looks first.
  const poles: InstanceSpec[] = [];
  for (let i = 0; i < path.count; i++) {
    const k = Math.abs(path.curvature[i]);
    if (k < 0.015 || [-1, 1, -4, 4].some((o) => Math.abs(path.curvature[(i + o + path.count) % path.count]) > k + 1e-6) || poles.some((q) => Math.hypot(q.x - path.px[i], q.z - path.pz[i]) < 30)) continue;
    path.pointAt(i * path.step, Math.sign(path.curvature[i]) * (path.halfWidth + 0.75), p);
    poles.push({ x: p.x, y: p.y, z: p.z });
  }
  group.add(instances(merge([0.15, 0.75, 1.35].map((y) => new CylinderGeometry(0.07, 0.07, 0.3, 10).translate(0, y, 0))), glow(0xff5a1e, 1.5), poles), instances(merge([0.45, 1.05].map((y) => new CylinderGeometry(0.07, 0.07, 0.3, 10).translate(0, y, 0))), matte(0xf2f2ee), poles));

  // A ring of light over the infield and the towers of the bay behind the stands.
  const truss: BufferGeometry[] = [], lamps: BufferGeometry[] = [];
  for (const [x, z] of [[-142, 20], [-25, -60], [118, 0]]) {
    for (const [dx, dz] of [[-9, -9], [9, -9], [9, 9], [-9, 9]]) truss.push(box(0.5, 20, 0.5, x + dx, 10, z + dz));
    for (const e of [-9, 9]) truss.push(box(18.5, 0.7, 0.5, x, 20, z + e), box(0.5, 0.7, 18.5, x + e, 20, z));
    for (let k = -3; k <= 3; k++) lamps.push(box(1.1, 0.25, 0.7, x + k * 2.4, 19.5, z - 9), box(1.1, 0.25, 0.7, x + k * 2.4, 19.5, z + 9));
  }
  const footprint = [[-142, 20], [-25, -60], [118, 0]].filter(([x, z]) => rectClearance(path, x, z, 9.5, 9.5) > path.wall + 1.5);
  if (footprint.length === 3) group.add(new Mesh(merge(truss), matte(0x3b414c, 0.5, 0.6)), new Mesh(merge(lamps), glow(0xe8efff, 6)));
  const far: Block[] = [];
  for (let k = 0; k < 90; k++) { const a = random() * TAU, r = 430 + random() * 300, h = 24 + random() ** 2 * 120; far.push({ x: Math.cos(a) * r, y: h / 2, z: Math.sin(a) * r, hx: 12 + random() * 14, hy: h / 2, hz: 12 + random() * 12, yaw: 0, look: [random(), random(), random(), random()], color: new Color(0x3a4256), near: { d: 999, i: 0 } }); }
  group.add(blockMesh(far, 'city'));
  solids.push(...far);
  return { group, solids, update: () => undefined };
}

// --- Drag strip -------------------------------------------------------------------------------------

export function strip(b: TrackBuilder): Scenery {
  const { path } = b, group = new Group(), random = rng(402), solids: SolidBox[] = [], run = path.def.sprint!;
  b.road(); b.ground('grass', 3600); b.barriers('concrete'); b.streetLamps('yard');
  grandstands(path, group, [...standRow(path, 4, 300, -1), ...standRow(path, 4, 300, 1)], random);
  banners(path, group, [[-90, run + 160, -1], [-90, run + 160, 1]], random);
  catchFence(path, group, [[-20, run + 60, -1], [-20, run + 60, 1]]);
  floodMasts(path, group, 24, level);

  // The tree: three ambers and a green for each lane, between the lanes and just past the line.
  const tree = standing(path, 7, group), bulbs = [0xffa21e, 0xffa21e, 0xffa21e, 0x38ff6a].map((c) => ({ on: new Color(c).multiplyScalar(4), off: new Color(c).multiplyScalar(0.07), m: new MeshBasicMaterial({ color: new Color(c).multiplyScalar(0.07) }) }));
  tree.add(new Mesh(merge([box(0.22, 3.1, 0.22, 0, 1.55, 0), box(0.9, 0.16, 0.9, 0, 0.08, 0), box(1.05, 1.9, 0.14, 0, 2.3, 0)]), matte(0x14161b, 0.5, 0.4)));
  bulbs.forEach(({ m }, k) => tree.add(new Mesh(merge([-0.32, 0.32].flatMap((x) => [-1, 1].map((e) => place(new CylinderGeometry(0.17, 0.17, 0.08, 18), x, 3 - k * 0.44, e * 0.1, Math.PI / 2)))), m)));
  const light = (left: number) => bulbs.forEach(({ m, on, off }, k) => m.color.copy((left === 0 ? k === 3 : k <= 3 - left && k < 3) ? on : off));

  // Gantries: lane names over the start, the finish 402 m on.
  const over = (s: number, text: string, back: string, ink: string) => {
    const g = standing(path, s, group), w = path.wall + 0.9;
    g.add(new Mesh(merge([box(0.5, 7.6, 0.5, -w, 3.8, 0), box(0.5, 7.6, 0.5, w, 3.8, 0), box(w * 2 + 0.5, 0.3, 0.3, 0, 7.5, 0), box(w * 2 + 0.5, 0.3, 0.3, 0, 5.9, 0)]), matte(0x262b34, 0.5, 0.5)));
    const face = new Mesh(new PlaneGeometry(w * 2 - 0.4, 1.35), lit(painted(1024, 88, (c) => { c.fillStyle = back; c.fillRect(0, 0, 1024, 88); c.fillStyle = ink; c.font = `italic 900 68px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, 512, 48, 980); }), 1.4));
    face.position.set(0, 6.7, 0.2); g.add(face);
  };
  over(0.5, 'NIGHTSHIFT QUARTER MILE', '#0a0d18', '#ffb45c'); over(run, 'FINISH  402 M', '#f3efe2', '#b3141a');
  for (const side of [-1, 1] as Side[]) scoreboard(path, group, run + 24, side, 5, side < 0 ? 'LEFT LANE' : 'RIGHT LANE');
  for (const [s, label] of [[18.29, '60 FT'], [100.58, '330 FT'], [201.17, '1/8 MILE'], [304.8, '1000 FT'], [560, 'BRAKE']] as const) for (const side of [-1, 1]) {
    const g = standing(path, s, group), sign = new Mesh(new PlaneGeometry(2.6, 0.8), lit(painted(256, 80, (c) => { c.fillStyle = '#11151f'; c.fillRect(0, 0, 256, 80); c.fillStyle = '#ffd9a0'; c.font = `800 54px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(label, 128, 44, 244); }), 1.1));
    sign.position.set(side * (path.wall + 0.55), 1.75, 0); g.add(sign, new Mesh(box(0.1, 1.5, 0.1, side * (path.wall + 0.55), 0.7, -0.06), matte(0x30343c)));
  }
  // Blue edge lights: the strip was a runway once.
  const edge: InstanceSpec[] = [], p = { x: 0, y: 0, z: 0 };
  for (let s = -100; s < run + 560; s += 20) for (const side of [-1, 1]) { path.pointAt(s, side * (path.wall + 1.1), p); edge.push({ x: p.x, y: 0.95, z: p.z }); }
  group.add(instances(new BoxGeometry(0.16, 0.16, 0.16), glow(0x3f7dff, 5), edge));

  // Hangars, a control tower and a dark line of trees.
  const sheds: Block[] = [];
  for (let k = 0; k < 9; k++) for (const x of [-120 - random() * 20, 250 + random() * 30]) {
    const z = 420 - k * 92, hx = 24 + random() * 10, h = 11 + random() * 5;
    if (rectClearance(path, x, z, hx, 30) < path.wall + 24) continue;
    sheds.push({ x, y: h / 2, z, hx, hy: h / 2, hz: 30, yaw: 0, look: [random(), random(), random(), random()], color: new Color([0x8a9094, 0x6f7a80, 0x8f8472][k % 3]).multiplyScalar(0.7), near: { d: 99, i: 0 } });
  }
  group.add(blockMesh(sheds, 'shed')); solids.push(...sheds);
  group.add(new Mesh(merge([box(8, 24, 8, 65, 12, 250), box(12, 0.6, 12, 65, 28, 250)]), matte(0xaeb2b8)), new Mesh(box(10.5, 3.2, 10.5, 65, 25.8, 250), new MeshStandardMaterial({ color: 0x1b2836, roughness: 0.15, metalness: 0.4, emissive: 0x7fc8ff, emissiveIntensity: 0.35 })));
  solids.push({ x: 65, y: 10, z: 250, hx: 4, hy: 10, hz: 4, yaw: 0 });
  treeBelt(b, group, random, 2600, 150, 0);
  return { group, solids, update: () => undefined, signal: light };
}
