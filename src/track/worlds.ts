import {
  AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group, LineBasicMaterial, LineSegments,
  Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, ShaderMaterial, SphereGeometry, SRGBColorSpace, TorusGeometry, Vector3,
} from 'three';
import type { Material, Texture } from 'three';
import { clamp, lerp, rng, smoothstep, TAU } from '../core/math';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { merge, place } from '../vehicle/geometry';

import { noiseTexture } from './materials';
import { blockMesh, glow, hairpinLamps, hills, nearest, ranges, tokyo, torii, type Block, type Scenery } from './scenery';
import type { Terrain } from './Terrain';
import { instances, sweep, type InstanceSpec, type TrackBuilder } from './TrackBuilder';
import type { TrackPath } from './TrackPath';

export function painted(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
export const FONT = '"Overpass Variable", Arial, sans-serif', KANJI = '"Yu Gothic", "Hiragino Sans", "Noto Sans JP", sans-serif';

/** A group standing on the road: x to the right, −z ahead, y up from the tarmac. */
export function standing(path: TrackPath, s: number, parent: Group): Group {
  const g = new Group(), p = { x: 0, y: 0, z: 0 };
  path.pointAt(s, 0, p);
  g.position.set(p.x, p.y, p.z);
  g.rotation.y = path.headingAt(s);
  parent.add(g);
  return g;
}
export const box = (w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => place(new BoxGeometry(w, h, d), x, y, z, rx, ry, rz);
export const matte = (color: number, roughness = 0.85, metalness = 0) => new MeshStandardMaterial({ color, roughness, metalness });
export const lit = (map: Texture, power: number, side: typeof DoubleSide | undefined = undefined) => new MeshBasicMaterial({ map, color: new Color(power, power, power), ...(side ? { side } : {}) });

// --- Spa-Francorchamps ------------------------------------------------------------------------------

/** Red and white kerbs with the green band behind them, wherever the road bends. */
export function kerbs(path: TrackPath, group: Group): void {
  const n = path.count, h = path.halfWidth, pos: number[] = [], col: number[] = [], red = new Color(0xb3141a), white = new Color(0xd8d8d2), green = new Color(0x14663a), nor: number[] = [];
  const bends = Array.from({ length: n }, (_, i) => { let k = 0; for (let j = -5; j <= 5; j++) k = Math.max(k, Math.abs(path.curvature[(i + j + n) % n])); return k > 0.0052; });
  const at = (i: number, t: number, lat: number, y: number): number[] => {
    const a = i % n, b = (i + 1) % n, tx = lerp(path.tx[a], path.tx[b], t), tz = lerp(path.tz[a], path.tz[b], t);
    return [lerp(path.px[a], path.px[b], t) - tz * lat, lerp(path.heightAt(a, lat), path.heightAt(b, lat), t) + y, lerp(path.pz[a], path.pz[b], t) + tx * lat];
  };
  for (let i = 0; i < n; i++) {
    if (!bends[i]) continue;
    for (const side of [-1, 1]) for (let half = 0; half < 2; half++) {
      const strips: [number, number, number, number, Color][] = [[h - 0.12, 0.012, h + 0.5, 0.05, half ? white : red], [h + 0.5, 0.05, h + 0.95, 0.06, half ? white : red], [h + 0.95, 0.06, h + 1.75, 0.02, green]];
      for (const [l0, y0, l1, y1, c] of strips) {
        const q = [at(i, half / 2, l0 * side, y0), at(i, half / 2, l1 * side, y1), at(i, (half + 1) / 2, l0 * side, y0), at(i, (half + 1) / 2, l1 * side, y1)];
        for (const k of side > 0 ? [0, 1, 2, 1, 3, 2] : [0, 2, 1, 1, 2, 3]) { pos.push(...q[k]); col.push(c.r, c.g, c.b); nor.push(0, 1, 0); }
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  const m = new MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: DoubleSide });
  // Rubber and dust.
  m.onBeforeCompile = (s) => {
    s.uniforms.tNoise = { value: noiseTexture() };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; uniform sampler2D tNoise;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= .45 + .7 * texture2D(tNoise, vW.xz * .14).r;');
  };
  const mesh = new Mesh(g, m);
  mesh.receiveShadow = true;
  mesh.layers.set(1);
  group.add(mesh);
}

/** Made-up sponsors: none of these companies exist. */
const SPONSORS: [string, string, string][] = [
  ['NIGHTSHIFT', '#0d1020', '#ffb45c'], ['KUROSHIO OIL', '#b5121b', '#fff4e4'], ['ARDEN TYRES', '#f2c21a', '#14151a'], ['VOLTA', '#0f5fb8', '#ffffff'],
  ['MERIDIAN', '#e9e6dc', '#17304f'], ['GRAND BOIS', '#17603a', '#f3efdf'], ['HALCYON', '#5b2a86', '#f5e9ff'], ['PIER 9', '#15171c', '#38d6ff'],
];
const sponsorAtlas = () => painted(1024, 1024, (g) => {
  g.textAlign = 'center'; g.textBaseline = 'middle';
  SPONSORS.forEach(([text, back, ink], i) => {
    g.fillStyle = back; g.fillRect(0, i * 128, 1024, 128);
    g.fillStyle = ink; g.font = `italic 900 92px ${FONT}`; g.fillText(text, 512, i * 128 + 70, 900);
    g.fillRect(0, i * 128, 26, 128); g.fillRect(998, i * 128, 26, 128);
  });
});

/** Boards on the barrier: [from, to] in metres and which side. */
export function banners(path: TrackPath, group: Group, runs: [number, number, -1 | 1][], random: () => number): void {
  const specs: InstanceSpec[] = [], rows: number[] = [], p = { x: 0, y: 0, z: 0 };
  for (const [a, b, side] of runs) for (let s = a; s < b; s += 6.6) {
    path.pointAt(s, side * (path.wall + 0.32), p);
    specs.push({ x: p.x, y: p.y + 1.12, z: p.z, yaw: path.headingAt(s) - (side * Math.PI) / 2 });
    rows.push(Math.floor(random() * SPONSORS.length));
  }
  const m = new MeshStandardMaterial({ map: sponsorAtlas(), roughness: 0.6, side: DoubleSide });
  m.emissiveMap = m.map; m.emissive = new Color(0.22, 0.22, 0.22);
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float row;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = vEmissiveMapUv = vec2(uv.x, (7. - row + uv.y) / 8.);');
    // The back of a board is bare plywood, not the sponsor in mirror writing.
    s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\nif (!gl_FrontFacing) diffuseColor.rgb = vec3(.05, .047, .042);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nif (!gl_FrontFacing) totalEmissiveRadiance = vec3(0.);');
  };
  group.add(instances(new PlaneGeometry(6.4, 0.8), m, specs, { attribute: { name: 'row', size: 1, values: (i) => [rows[i]] } }));
}

/** A roofed stand full of people: 30 m long, front row at x = 0, rising away from the road. */
export function grandstands(path: TrackPath, group: Group, spots: [number, -1 | 1][], random: () => number): void {
  const frame: BufferGeometry[] = [], rows = 12, crowd: BufferGeometry[] = [];
  for (let r = 0; r < rows; r++) frame.push(box(0.85, 0.5 + r * 0.46, 30, 0.42 + r * 0.85, 1.4 + (r * 0.46) / 2 - 0.25, 0));
  frame.push(box(12, 9, 30.4, 6, -4, 0), box(0.35, 11, 30.4, rows * 0.85 + 0.2, 5.5, 0), box(0.1, 1, 30, -0.1, 2.1, 0));
  for (const z of [-14.6, -5, 5, 14.6]) frame.push(box(0.28, 11.5, 0.28, rows * 0.85 - 0.3, 5.7, z), box(11.5, 0.24, 0.24, 5, 10.7, z, 0, 0, -0.09));
  frame.push(box(12.4, 0.16, 31, 4.9, 10.95, 0, 0, 0, -0.09));
  const seats = new PlaneGeometry(30, 1.15, 1, 1);
  for (let r = 0; r < rows; r++) {
    const g = place(seats.clone(), 0.3 + r * 0.85, 2.05 + r * 0.46, 0, 0, -Math.PI / 2), uv = g.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setY(i, (r + uv.getY(i)) / rows);
    crowd.push(g);
  }
  const people = painted(1024, 1024, (g) => {
    const coats = ['#c33a2f', '#2f5fa8', '#e0ddd2', '#d8a520', '#3b3f47', '#4c7a4f', '#8a4a7a', '#1d1f26', '#c9713a'], skin = ['#e2b48f', '#b98362', '#f0c9a6', '#7a5138'];
    for (let r = 0; r < rows; r++) for (let i = 0; i < 64; i++) {
      if (random() < 0.13) continue;
      const x = i * 16 + 8 + (random() - 0.5) * 5, y = ((r + 1) * 1024) / rows, h = 44 + random() * 16;
      g.fillStyle = coats[Math.floor(random() * coats.length)]; g.beginPath(); g.roundRect(x - 6.5, y - h, 13, h, 6); g.fill();
      g.fillStyle = skin[Math.floor(random() * skin.length)]; g.beginPath(); g.arc(x, y - h - 6, 6, 0, TAU); g.fill();
      if (random() < 0.05) { g.fillStyle = ['#ffd23a', '#e33', '#fff'][Math.floor(random() * 3)]; g.fillRect(x, y - h - 26, 15, 11); }
    }
  });
  const fans = new MeshStandardMaterial({ map: people, alphaTest: 0.5, roughness: 1, side: DoubleSide });
  fans.emissiveMap = people; fans.emissive = new Color(0.2, 0.19, 0.17);
  const list: InstanceSpec[] = [], p = { x: 0, y: 0, z: 0 };
  for (const [s, side] of spots) {
    path.pointAt(s, side * (path.wall + 5), p);
    list.push({ x: p.x, y: p.y, z: p.z, yaw: path.headingAt(s) + (side < 0 ? Math.PI : 0) });
  }
  group.add(instances(merge(frame), matte(0x7c828c, 0.7, 0.2), list, { shadow: true }), instances(mergeGeometries(crowd)!, fans, list));
  group.add(instances(merge([-10, 0, 10].map((z) => box(0.5, 0.08, 5, 3, 10.55, z))), glow(0xfff0d8, 3.4), list));
}

/** Pit wall, lane and garages beside the start line. Local frame of the line: the lane is on the right. */
export function pits(path: TrackPath, group: Group): (time: number) => void {
  const g = standing(path, 0, group), w = path.wall, z0 = -34, z1 = 168, mid = (z0 + z1) / 2, long = z1 - z0;
  g.rotation.y = path.headingAt(path.length - 60);
  // The lane slopes with the straight.
  g.rotation.order = 'YXZ';
  const rise = { x: 0, y: 0, z: 0 };
  path.pointAt(-120, 0, rise);
  g.rotation.x = -Math.atan2(g.position.y - rise.y, 120) * -1;
  const lane = new Mesh(box(9, 0.3, long + 50, w + 6, -0.1, mid), matte(0x26282d, 0.92));
  lane.receiveShadow = true;
  const white: BufferGeometry[] = [], blue: BufferGeometry[] = [];
  for (const x of [w + 1.9, w + 6.4, w + 10.2]) white.push(box(0.14, 0.02, long + 40, x, 0.06, mid));
  const dark: BufferGeometry[] = [box(0.4, 1.1, long, w + 1.1, 0.5, mid)], pale: BufferGeometry[] = [], glass: BufferGeometry[] = [], inside: BufferGeometry[] = [], bay = 8.4, n = Math.floor(long / bay);
  const x0 = w + 11.2, deep = 12;
  for (let i = 0; i < n; i++) {
    const z = z0 + (i + 0.5) * bay;
    pale.push(box(deep, 4.6, 0.45, x0 + deep / 2, 2.3, z - bay / 2));
    inside.push(box(0.1, 3.7, bay - 0.5, x0 + deep - 0.6, 1.9, z), box(deep - 1, 0.06, bay - 0.5, x0 + deep / 2, 4.42, z));
    blue.push(box(3.2, 0.025, 0.16, w + 8.4, 0.065, z - 2.9), box(3.2, 0.025, 0.16, w + 8.4, 0.065, z + 2.9), box(0.16, 0.025, 5.8, w + 6.9, 0.065, z));
    // Pit-wall stands and tyre stacks.
    if (i % 2) dark.push(box(0.9, 0.12, 3, w + 1.6, 2.5, z), box(0.08, 1.5, 0.08, w + 1.9, 1.8, z - 1.3), box(0.08, 1.5, 0.08, w + 1.9, 1.8, z + 1.3));
    dark.push(place(new CylinderGeometry(0.34, 0.34, 1.1, 14), x0 + 0.7, 0.6, z + bay / 2 - 0.9));
  }
  pale.push(box(deep + 1.4, 0.7, long + 1, x0 + deep / 2 - 0.5, 4.95, mid), box(deep, 0.5, long + 1, x0 + deep / 2, 9.1, mid), box(deep - 3, 3.6, long, x0 + deep / 2 + 1.5, 7, mid), box(0.4, 8, long, x0 + deep, 4, mid));
  glass.push(box(0.12, 2.5, long - 2, x0 + 2.9, 7.1, mid));
  dark.push(box(0.08, 0.08, long, x0 - 1, 6.2, mid), box(0.05, 0.05, long, x0 - 1, 5.8, mid));
  for (let z = z0; z <= z1; z += 4.2) dark.push(box(0.06, 0.95, 0.06, x0 - 1, 5.75, z));
  // Race control tower at the head of the lane.
  pale.push(box(8, 19, 8, x0 + 6, 9.5, z0 - 7)); glass.push(box(9, 2.6, 9, x0 + 6, 16.4, z0 - 7)); pale.push(box(10, 0.5, 10, x0 + 6, 19.2, z0 - 7));
  const add = (list: BufferGeometry[], m: Material, shadow = false) => { const mesh = new Mesh(merge(list), m); mesh.receiveShadow = shadow; g.add(mesh); };
  g.add(lane);
  add(white, matte(0xd9d9d2)); add(blue, matte(0xe2b21c)); add(dark, matte(0x1b1e25, 0.6, 0.3)); add(pale, matte(0xc4c6c8, 0.8), true);
  add(glass, new MeshStandardMaterial({ color: 0x18222e, roughness: 0.08, metalness: 0.6, emissive: 0xffc987, emissiveIntensity: 0.32 }));
  add(inside, glow(0xffedd2, 0.95));
  const names = painted(2048, 64, (c) => {
    c.fillStyle = '#11131b'; c.fillRect(0, 0, 2048, 64);
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `italic 900 42px ${FONT}`;
    SPONSORS.forEach(([t, b, i], k) => { c.fillStyle = b; c.fillRect(k * 256 + 3, 5, 250, 54); c.fillStyle = i; c.fillText(t, k * 256 + 128, 35, 220); });
  });
  for (let k = 0; k < 3; k++) { const m = new Mesh(new PlaneGeometry(long / 3 - 1, 0.95), lit(names, 0.9)); m.position.set(x0 - 1.23, 4.95, z0 + (k + 0.5) * (long / 3)); m.rotation.y = -Math.PI / 2; g.add(m); }
  // Five red lights over the grid.
  return () => undefined;
}

/** A leaderboard the size of a house. */
export function scoreboard(path: TrackPath, group: Group, s: number, side: -1 | 1, off: number, title: string): void {
  const g = standing(path, s, group), x = side * (path.wall + off);
  const names = ['RIN', 'GORO', 'MAKO', 'DIETER', 'LUCA', 'SEO-YUN'];
  const board = painted(1024, 640, (c) => {
    c.fillStyle = '#070a10'; c.fillRect(0, 0, 1024, 640);
    c.fillStyle = '#ffb45c'; c.fillRect(0, 0, 1024, 92); c.fillStyle = '#14100a'; c.font = `italic 900 62px ${FONT}`; c.textBaseline = 'middle'; c.fillText(title, 28, 50, 960);
    names.forEach((n, i) => {
      const y = 140 + i * 84;
      c.fillStyle = i ? '#e9edf5' : '#7dff9f'; c.font = `800 58px ${FONT}`; c.fillText(String(i + 1), 34, y); c.fillText(n, 130, y, 420);
      c.textAlign = 'right'; c.fillText(i ? `+${(i * 1.37 + i * i * 0.21).toFixed(3)}` : 'LEADER', 986, y); c.textAlign = 'left';
    });
    // LED grid
    c.fillStyle = 'rgba(0,0,0,.28)';
    for (let i = 0; i < 1024; i += 6) c.fillRect(i, 0, 2, 640);
    for (let i = 0; i < 640; i += 6) c.fillRect(0, i, 1024, 2);
  });
  const screen = new Mesh(new PlaneGeometry(12, 7.5), lit(board, 1.35));
  // Turned to meet the cars coming towards it.
  const turn = new Group();
  turn.position.set(x, 0, 0); turn.rotation.y = -side * 0.5;
  screen.position.set(0, 10, 0.32);
  turn.add(screen, new Mesh(merge([box(12.8, 8.3, 0.5, 0, 10, 0), box(0.6, 16, 0.6, -4.4, 0, -0.3), box(0.6, 16, 0.6, 4.4, 0, -0.3), box(12.8, 0.2, 1.4, 0, 5.7, 0.4)]), matte(0x20242c, 0.6, 0.5)));
  g.add(turn);
}

/** Footbridge across the road with a banner on both faces. */
export function footbridge(path: TrackPath, group: Group, s: number, sponsor: number): void {
  const g = standing(path, s, group), w = path.wall + 1.8, [text, back, ink] = SPONSORS[sponsor];
  g.add(new Mesh(merge([box(w * 2 + 3, 0.5, 3, 0, 7.2, 0), ...[-1, 1].flatMap((e) => [box(1.2, 11, 2.6, e * (w + 0.6), 1.8, 0), box(w * 2 + 3, 0.1, 0.1, 0, 10, e * 1.4)])]), matte(0x3a4048, 0.6, 0.4)));
  const face = painted(1024, 96, (c) => { c.fillStyle = back; c.fillRect(0, 0, 1024, 96); c.fillStyle = ink; c.font = `italic 900 76px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; for (const x of [200, 512, 824]) c.fillText(text, x, 53, 290); });
  for (const e of [-1, 1]) { const m = new Mesh(new PlaneGeometry(w * 2 + 2.6, 2.4), lit(face, 1.05)); m.position.set(0, 8.6, e * 1.52); m.rotation.y = e < 0 ? Math.PI : 0; g.add(m); }
}

/** Corner names on boards at the entry: [fraction of the lap, name]. */
export function cornerBoards(path: TrackPath, group: Group, corners: [number, string][]): void {
  for (const [f, name] of corners) {
    const g = standing(path, f * path.length, group), x = path.wall + 1.7;
    const sign = new Mesh(new PlaneGeometry(4.6, 0.95), lit(painted(512, 106, (c) => { c.fillStyle = '#f3efe2'; c.fillRect(0, 0, 512, 106); c.fillStyle = '#b3141a'; c.fillRect(0, 0, 14, 106); c.fillStyle = '#14161c'; c.font = `800 70px ${FONT}`; c.textBaseline = 'middle'; c.textAlign = 'center'; c.fillText(name, 262, 58, 470); }), 0.8));
    sign.position.set(x + 1.6, 2.6, 0); sign.rotation.y = -0.25;
    g.add(sign, new Mesh(merge([box(0.1, 3.2, 0.1, x - 0.1, 1.2, -0.45), box(0.1, 3.2, 0.1, x + 3.3, 1.2, 0.4)]), matte(0x30343c)));
  }
}

/** Tyre walls in front of the barrier on the outside of the slower corners. */
export function tyreWalls(path: TrackPath, group: Group): void {
  const tyres: InstanceSpec[] = [], white = new Color(0xc9c9c2), red = new Color(0xa3161b), black = new Color(0x15161a), p = { x: 0, y: 0, z: 0 };
  for (let s = 0; s < path.length; s += 0.72) {
    const k = path.curvature[path.indexAt(s)];
    if (Math.abs(k) < 0.02) continue;
    path.pointAt(s, (k > 0 ? -1 : 1) * (path.wall + 0.25), p);
    tyres.push({ x: p.x, y: p.y, z: p.z, color: [white, black, red, black][Math.floor(s / 0.72 / 4) % 4] });
  }
  group.add(instances(merge([0.15, 0.45, 0.75, 1.05].map((y) => place(new TorusGeometry(0.25, 0.12, 6, 12), 0, y, 0, Math.PI / 2))), new MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }), tyres));
}

/** Posts and cables above the barrier: [from, to] in metres and which side. */
export function catchFence(path: TrackPath, group: Group, runs: [number, number, -1 | 1][]): void {
  const posts: InstanceSpec[] = [], wire: number[] = [], p = { x: 0, y: 0, z: 0 }, q = { x: 0, y: 0, z: 0 };
  for (const [a, e, side] of runs) for (let s = a; s < e; s += 4) {
    path.pointAt(s, side * (path.wall + 0.55), p); path.pointAt(s + 4, side * (path.wall + 0.55), q);
    posts.push({ x: p.x, y: p.y, z: p.z });
    for (let h = 1.8; h < 4; h += 0.3) wire.push(p.x, p.y + h, p.z, q.x, q.y + h, q.z);
  }
  group.add(instances(new CylinderGeometry(0.05, 0.05, 4, 6).translate(0, 2, 0), matte(0x7b828c, 0.5, 0.6), posts));
  const lines = new BufferGeometry();
  lines.setAttribute('position', new Float32BufferAttribute(wire, 3));
  group.add(new LineSegments(lines, new LineBasicMaterial({ color: 0x8b919b, transparent: true, opacity: 0.35 })));
}

/** Stadium masts along the lap, on alternate sides unless one is given. */
export function floodMasts(path: TrackPath, group: Group, count: number, ground: (x: number, z: number) => number, only?: -1 | 1): void {
  const masts: InstanceSpec[] = [], p = { x: 0, y: 0, z: 0 };
  for (let k = 0; k < count; k++) {
    const s = ((k + 0.3) / count) * path.length, side = only ?? (k % 2 ? 1 : -1);
    path.pointAt(s, side * (path.wall + 7), p);
    if (nearest(path, p.x, p.z).d < path.wall + 5) continue;
    masts.push({ x: p.x, y: Math.min(p.y, ground(p.x, p.z)) - 0.5, z: p.z, yaw: path.headingAt(s) + (side > 0 ? Math.PI : 0) });
  }
  group.add(instances(merge([new CylinderGeometry(0.18, 0.4, 24, 10).translate(0, 12, 0), box(0.4, 2.6, 5, 0, 24.5, 0)]), matte(0x565d68, 0.5, 0.6), masts));
  group.add(instances(merge([-1.8, -0.6, 0.6, 1.8].flatMap((z) => [-0.7, 0.5].map((y) => box(0.12, 0.8, 0.9, 0.28, 24.5 + y, z)))), glow(0xeaf2ff, 5), masts));
}

export function spa(b: TrackBuilder, terrain: Terrain, density: number): Scenery {
  const { path } = b, group = new Group(), random = rng(1925), L = path.length;
  b.road(); b.barriers('rail'); b.streetLamps('yard'); b.startGantry();
  kerbs(path, group);
  const aprons = path.def.aprons!;
  hills(b, terrain, density, group, random, {
    grass: ['vec3(.03, .05, .02)', 'vec3(.062, .09, .032)'], trees: 26000, rocks: 60, gap: 9, pines: 0.8, cell: 230,
    leaf: (r, pine) => new Color().setHSL(pine ? 0.33 + r() * 0.06 : 0.22 + r() * 0.08, 0.36, 0.08 + r() * 0.07),
    keepOut: (x, z) => {
      const { d, i } = nearest(path, x, z), t = i / path.count, side = (z - path.pz[i]) * path.tx[i] - (x - path.px[i]) * path.tz[i];
      return aprons.some(([a, e, k, width]) => t >= a - 0.004 && t <= e + 0.004 && side * k > 0 && d < path.wall + width + 5);
    },
  });
  pits(path, group);
  grandstands(path, group, [
    // The main straight, La Source, Eau Rouge, the crest of Raidillon, Les Combes, Pouhon and the Bus Stop.
    ...[-150, -116, -82, -48, -14, 20, 54].map((s) => [s, -1] as [number, -1]), [0.044 * L, 1], [0.108 * L, -1], [0.117 * L, -1], [0.16 * L, -1], [0.168 * L, -1], [0.176 * L, -1], [0.326 * L, 1], [0.536 * L, -1], [0.543 * L, -1], [0.93 * L, -1], [0.938 * L, -1],
  ], random);
  banners(path, group, [[-190, 90, -1], [0.05 * L, 0.1 * L, 1], [0.105 * L, 0.15 * L, 1], [0.2 * L, 0.3 * L, -1], [0.33 * L, 0.36 * L, -1], [0.42 * L, 0.445 * L, 1], [0.5 * L, 0.56 * L, 1], [0.68 * L, 0.72 * L, -1], [0.8 * L, 0.85 * L, 1], [0.92 * L, 0.955 * L, 1]], random);
  scoreboard(path, group, 150, -1, 9, 'SPA-FRANCORCHAMPS');
  scoreboard(path, group, 0.1 * L, 1, 8, 'EAU ROUGE');
  scoreboard(path, group, 0.3 * L, -1, 8, 'LES COMBES');
  footbridge(path, group, 0.235 * L, 2); footbridge(path, group, 0.62 * L, 1); footbridge(path, group, 0.87 * L, 3);

  // Corner names on boards at the entry, as marshals call them.
  const corners: [number, string][] = [[0.018, 'La Source'], [0.112, 'Eau Rouge'], [0.14, 'Raidillon'], [0.2, 'Kemmel'], [0.312, 'Les Combes'], [0.4, 'Bruxelles'], [0.505, 'Pouhon'], [0.8, 'Blanchimont'], [0.925, 'Bus Stop']];
  cornerBoards(path, group, corners);
  tyreWalls(path, group);
  catchFence(path, group, [[-200, 110, -1], [0.1 * L, 0.18 * L, -1], [0.1 * L, 0.18 * L, 1], [0.92 * L, 0.955 * L, -1]]);
  floodMasts(path, group, 26, (x, z) => terrain.heightAt(x, z));
  ranges(group, [[1080, 150, 0x1a1c30, 3], [1330, 215, 0x2a2740, 11]], 190, 620);
  return { group, solids: [], update: () => undefined };
}

// --- Tokyo Night Circuit ----------------------------------------------------------------------------

/** Black water that stretches the city lights towards the viewer. */
export function water(time: { value: number }): ShaderMaterial {
  return new ShaderMaterial({
    fog: false, uniforms: { tNoise: { value: noiseTexture() }, uTime: time },
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: /* glsl */ `
      uniform sampler2D tNoise; uniform float uTime; varying vec3 vW;
      void main(){
        vec3 v = normalize(vW - cameraPosition); float dist = length(vW - cameraPosition);
        vec2 r = texture2D(tNoise, vW.xz * .021 + uTime * .006).rg + texture2D(tNoise, vW.xz * .043 - uTime * .009).rg - 1.;
        float fres = pow(1. - clamp(-v.y, 0., 1.), 3.);
        vec3 c = mix(vec3(.004, .008, .018), vec3(.03, .06, .11), fres);
        // Every lit tower on the far shore leaves a trembling column of its own colour.
        float a = atan(v.x, v.z) * 46. + r.x * mix(.5, 2.4, smoothstep(500., 40., dist)), id = floor(a);
        float h = fract(sin(id * 12.9898) * 43758.5453), column = smoothstep(.5, .05, abs(fract(a) - .5)) * step(.42, h);
        vec3 tint = h > .86 ? vec3(1., .25, .55) : h > .74 ? vec3(.2, .8, 1.) : h > .56 ? vec3(1., .66, .32) : vec3(.6, .75, 1.);
        float broken = smoothstep(.02, .3, r.y + .16 + .1 * sin(vW.x * .5 + vW.z * .7 + uTime));
        c += tint * column * broken * fres * .55 * smoothstep(0., .12, -v.y + .06);
        c += vec3(.25, .33, .45) * smoothstep(.62, .8, r.x + r.y + .4) * fres * .12;
        gl_FragColor = vec4(mix(c, vec3(.012, .026, .05), smoothstep(260., 900., dist) * .7), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

export function shuto(b: TrackBuilder, density: number): Scenery {
  const { path } = b, L = path.length, time = { value: 0 };
  const SHORE = -26, CANAL: [number, number, number] = [-396, 6, 150], TOWER: [number, number] = [-560, 300];
  const city = tokyo(b, density, {
    seed: 2077, gx: [-13, 9], gz: [-1, 10], centre: [-120, 440, 760], decks: [0.36, 0.655, 0.94], skyline: false,
    keepOut: (x, z, hx, hz) => z - hz < SHORE + 12 || (x + hx > CANAL[0] - 8 && x - hx < CANAL[1] + 8 && z - hz < CANAL[2] + 8) || Math.hypot(x - TOWER[0], z - TOWER[1]) < 48 + Math.max(hx, hz),
  });
  const { group, solids } = city, random = rng(35), p = { x: 0, y: 0, z: 0 };

  // The bay and the canal that the bridge crosses.
  const wet = water(time), sea = new Mesh(new PlaneGeometry(4200, 1500).rotateX(-Math.PI / 2).translate(-110, 0, SHORE - 750), wet);
  const inlet = new Mesh(new PlaneGeometry(CANAL[1] - CANAL[0], CANAL[2] - SHORE).rotateX(-Math.PI / 2).translate((CANAL[0] + CANAL[1]) / 2, 0, (CANAL[2] + SHORE) / 2), wet);
  for (const m of [sea, inlet]) { m.position.y = -0.02; m.layers.set(1); m.renderOrder = 1; group.add(m); }
  const quay: BufferGeometry[] = [], edge: BufferGeometry[] = [];
  const bank = (x: number, z: number, hx: number, hz: number) => {
    quay.push(box(hx * 2, 1, hz * 2, x, 0.45, z)); edge.push(box(Math.max(hx * 2 - 0.4, 0.1), 0.06, Math.max(hz * 2 - 0.4, 0.1), x, 0.99, z));
    solids.push({ x, y: 0.5, z, hx, hy: 0.6, hz, yaw: 0 });
  };
  bank((-1500 + CANAL[0]) / 2, SHORE, (CANAL[0] + 1500) / 2, 0.35); bank((1200 + CANAL[1]) / 2, SHORE, (1200 - CANAL[1]) / 2, 0.35);
  for (const x of CANAL.slice(0, 2)) bank(x, (SHORE + CANAL[2]) / 2, 0.35, (CANAL[2] - SHORE) / 2);
  bank((CANAL[0] + CANAL[1]) / 2, CANAL[2], (CANAL[1] - CANAL[0]) / 2, 0.35);
  group.add(new Mesh(merge(quay), matte(0x4d525c)), new Mesh(merge(edge), glow(0x3fc4ff, 0.9)));

  // Towers across the water, close enough to read through the haze.
  const far: Block[] = [];
  for (let i = 0; i < 150 * (0.5 + density * 0.5); i++) {
    const x = -1500 + random() * 2700, z = -330 - random() * 330, h = 34 + random() ** 2 * 190;
    far.push({ x, y: h / 2, z, hx: 11 + random() * 15, hy: h / 2, hz: 11 + random() * 12, yaw: 0, look: [random(), random() * 0.7 + 0.3, random(), random()], color: new Color(0x2c3448), near: { d: 999, i: 0 } });
  }
  group.add(blockMesh(far, 'city'));
  group.add(instances(new BoxGeometry(1.3, 1.3, 1.3), glow(0xff2a20, 4), far.filter((f) => f.hy > 50).map((f) => ({ x: f.x, y: f.hy * 2 + 2, z: f.z }))));

  // Cable-stayed bridge.
  const [from, to] = path.def.bridges![0], i0 = Math.round(from * path.count), i1 = Math.round(to * path.count), w = path.wall + 0.7;
  group.add(new Mesh(sweep(path, [[-w, -0.05], [-w - 0.5, -0.7], [-w * 0.6, -2.1], [w * 0.6, -2.1], [w + 0.5, -0.7], [w, -0.05]], i0, i1, 1, (i) => path.py[i] < 0.4)!, new MeshStandardMaterial({ color: 0x4b515c, roughness: 0.8, side: DoubleSide })));
  group.add(new Mesh(merge([-1, 1].map((e) => sweep(path, [[e * (w + 0.52), -0.62], [e * (w + 0.52), -0.45]], i0, i1, 1, (i) => path.py[i] < 1)!)), new MeshBasicMaterial({ color: new Color(0x36c8ff).multiplyScalar(2.6), side: DoubleSide })));
  const tower: BufferGeometry[] = [], cable: BufferGeometry[] = [], lamp: InstanceSpec[] = [], a = new Vector3(), c = new Vector3();
  for (const x of [CANAL[0] + 92, CANAL[1] - 92]) {
    const deck = 15, top = 78;
    for (const e of [-1, 1]) {
      // Legs lean together above the road.
      const foot = e * (w + 3.4), head = e * 2.6, bend = deck + 14;
      tower.push(box(3, bend + 1, 3.4, x, bend / 2, foot));
      const len = Math.hypot(top - bend, foot - head), tilt = Math.atan2(foot - head, top - bend);
      tower.push(place(new BoxGeometry(2.6, len, 2.8), x, (top + bend) / 2, (foot + head) / 2, -tilt));
      solids.push({ x, y: bend / 2, z: foot, hx: 1.5, hy: bend / 2, hz: 1.7, yaw: 0 });
      for (let k = 1; k <= 11; k++) for (const dir of [-1, 1]) {
        a.set(x, top - 3 - k * 2.1, head * 1.25); c.set(x + dir * (k * 8 + 4), deck - 0.4, e * (w + 0.35));
        const span = a.distanceTo(c), g = new CylinderGeometry(0.075, 0.075, span, 5).translate(0, span / 2, 0).rotateX(Math.PI / 2);
        g.lookAt(a.clone().sub(c)); cable.push(g.translate(c.x, c.y, c.z));
      }
    }
    tower.push(box(3, 3, w * 2 + 8, x, deck - 3.4, 0), box(2.4, 2.4, w * 1.5, x, deck + 16, 0), box(3.4, 5, 7, x, top + 1, 0));
    for (const y of [30, 52, top + 4]) lamp.push({ x, y, z: 0 });
  }
  const glowing = new MeshStandardMaterial({ color: 0xb9c2ce, roughness: 0.55, emissive: 0x2b6fc0, emissiveIntensity: 0.42 });
  group.add(new Mesh(merge(tower), glowing), new Mesh(merge(cable), new MeshStandardMaterial({ color: 0xdfe8f4, roughness: 0.5, emissive: 0x6fb4ff, emissiveIntensity: 0.5 })), instances(new BoxGeometry(1.4, 1.4, 1.4), glow(0xff3020, 4), lamp));

  // The city runs on over the tunnels, so that the road goes under it.
  const above: Block[] = [];
  for (const [f0, f1] of path.def.tunnels) {
    const s0 = f0 * L, s1 = f1 * L, n = Math.max(1, Math.floor((s1 - s0) / 30));
    for (let k = 0; k < n; k++) {
      const s = lerp(s0, s1, (k + 0.5) / n), i = path.indexAt(s), along = Math.abs(path.tx[i]) > 0.7, half = (s1 - s0) / n / 2 - 0.6, h = 16 + random() * 44;
      path.pointAt(s, 0, p);
      above.push({ x: p.x, y: 7.8 + h / 2, z: p.z, hx: along ? half : 13, hy: h / 2, hz: along ? 13 : half, yaw: 0, look: [random(), random(), random(), random()], color: new Color(0x5a6272).multiplyScalar(0.8), near: { d: 0, i } });
    }
    for (const s of [s0, s1]) {
      const g = standing(path, s, group), out = s === s0 ? 1 : -1, ww = path.wall + 2.4;
      g.add(new Mesh(merge([box(ww * 2 + 24, 2.2, 1.4, 0, 8.6, out * 0.5), box(12, 9.6, 1.4, ww + 6, 4.8, out * 0.5), box(12, 9.6, 1.4, -ww - 6, 4.8, out * 0.5)]), matte(0x3b414c)));
      g.add(new Mesh(merge([box(ww * 2 + 1, 0.14, 0.1, 0, 7.45, out * 1.26), box(0.14, 7.4, 0.1, ww, 3.7, out * 1.26), box(0.14, 7.4, 0.1, -ww, 3.7, out * 1.26)]), glow(0xff3fa0, 3)));
    }
  }
  group.add(blockMesh(above, 'city'));
  solids.push(...above);

  // Light arches over the shopping street, each a step further round the colour wheel.
  const arch = (r: number) => { const g = new TorusGeometry(r, 0.09, 6, 40, Math.PI); return g; }, arches: InstanceSpec[] = [], R = path.wall + 1;
  for (const [f0, f1, hue] of [[0.375, 0.41, 0.52], [0.445, 0.48, 0.88], [0.685, 0.73, 0.75], [0.915, 0.975, 0.5]] as const) for (let s = f0 * L; s < f1 * L; s += 15) {
    path.pointAt(s, 0, p);
    arches.push({ x: p.x, y: 0, z: p.z, yaw: path.headingAt(s), color: new Color().setHSL((hue + (s / L) * 2.4) % 1, 0.95, 0.56) });
  }
  const neon = new MeshBasicMaterial({ color: new Color(1.7, 1.7, 1.7) });
  neon.onBeforeCompile = (s) => {
    s.uniforms.uTime = time;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vPulse; uniform float uTime;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPulse = .72 + .28 * sin(uTime * 2.4 - (instanceMatrix[3].x + instanceMatrix[3].z) * .06);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vPulse;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vPulse;');
  };
  group.add(instances(merge([arch(R), arch(R + 0.45)]), neon, arches), instances(arch(R + 0.22).scale(1, 1, 2), matte(0x1d2129, 0.6, 0.5), arches.map((q) => ({ ...q, color: undefined }))));

  // Green direction boards on gantries.
  const roads: [number, string, string][] = [[0.03, '湾岸線 橋', 'Bay Bridge'], [0.27, '有明 銀座', 'Ariake  Ginza'], [0.49, 'トンネル', 'Tunnel 300 m'], [0.735, '赤い塔', 'Red Tower'], [0.9, '湾岸線', 'Bayshore']];
  for (const [f, kanji, latin] of roads) {
    const g = standing(path, f * L, group), ww = path.wall + 0.9;
    const board = painted(768, 256, (k) => {
      k.fillStyle = '#0c6b45'; k.fillRect(0, 0, 768, 256); k.strokeStyle = '#eafff4'; k.lineWidth = 8; k.strokeRect(12, 12, 744, 232);
      k.fillStyle = '#f2fff8'; k.textAlign = 'center'; k.textBaseline = 'middle'; k.font = `800 96px ${KANJI}`; k.fillText(kanji, 350, 96, 600); k.font = `700 58px ${FONT}`; k.fillText(latin, 350, 192, 600);
      k.lineWidth = 16; k.beginPath(); k.moveTo(690, 200); k.lineTo(690, 70); k.moveTo(656, 108); k.lineTo(690, 62); k.lineTo(724, 108); k.stroke();
    });
    const sign = new Mesh(new PlaneGeometry(8.4, 2.8), lit(board, 1.15));
    sign.position.set(-2.4, 7.1, 0.32);
    g.add(sign, new Mesh(merge([box(0.35, 8.4, 0.35, -ww, 4.2, 0), box(0.35, 8.4, 0.35, ww, 4.2, 0), box(ww * 2, 0.24, 0.24, 0, 8.2, 0), box(ww * 2, 0.24, 0.24, 0, 6.2, 0), box(8.7, 3.1, 0.1, -2.4, 7.1, 0.2)]), matte(0x59616d, 0.5, 0.6)));
  }
  landmark(group, TOWER[0], TOWER[1]);
  solids.push({ x: TOWER[0], y: 10, z: TOWER[1], hx: 26, hy: 10, hz: 26, yaw: 0 });
  return { group, solids, update: (t) => { city.update(t); time.value = t; } };
}

/** The red tower: four lattice legs that sweep up into a mast. */
function landmark(group: Group, x: number, z: number): void {
  const beams: BufferGeometry[] = [], lamps: InstanceSpec[] = [], a = new Vector3(), b = new Vector3(), H = 210;
  const spread = (y: number) => 25 * (1 - y / H) ** 2.1 + 1.1, corner = (k: number, y: number, out: Vector3) => out.set((k & 1 ? 1 : -1) * spread(y), y, (k & 2 ? 1 : -1) * spread(y));
  const beam = (p: Vector3, q: Vector3, r: number) => { const len = p.distanceTo(q), g = new BoxGeometry(r, r, len).translate(0, 0, len / 2); g.lookAt(q.clone().sub(p)); beams.push(g.translate(p.x, p.y, p.z)); };
  const levels = Array.from({ length: 19 }, (_, i) => H * (i / 18) ** 1.15);
  for (let l = 0; l < 18; l++) for (let k = 0; k < 4; k++) {
    const next = [1, 3, 0, 2][k], r = lerp(1.7, 0.5, l / 18);
    beam(corner(k, levels[l], a).clone(), corner(k, levels[l + 1], b).clone(), r);
    beam(corner(k, levels[l], a).clone(), corner(next, levels[l + 1], b).clone(), r * 0.4);
    beam(corner(next, levels[l], a).clone(), corner(k, levels[l + 1], b).clone(), r * 0.4);
    if (l) beam(corner(k, levels[l], a).clone(), corner(next, levels[l], b).clone(), r * 0.5);
    if (l % 2 === 0) { corner(k, levels[l], a); lamps.push({ x: a.x, y: a.y, z: a.z }); }
  }
  beams.push(place(new CylinderGeometry(0.4, 0.8, 34, 8), 0, H + 16, 0));
  const g = new Group();
  const deck = merge([box(19, 7, 19, 0, 96, 0), box(8, 5, 8, 0, 158, 0)]);
  g.add(new Mesh(merge(beams), new MeshStandardMaterial({ color: 0xd0401c, roughness: 0.6, emissive: 0xff5a1c, emissiveIntensity: 0.75 })), new Mesh(deck, new MeshStandardMaterial({ color: 0xe6e2da, roughness: 0.5, emissive: 0xffd9a0, emissiveIntensity: 0.7 })));
  g.add(instances(new BoxGeometry(1.1, 1.1, 1.1), glow(0xffd08a, 4), lamps), new Mesh(box(1.6, 1.6, 1.6, 0, H + 34, 0), glow(0xff2a1c, 5)));
  g.position.set(x, 0, z);
  group.add(g);
}

// --- Momiji Touge -----------------------------------------------------------------------------------

export function momiji(b: TrackBuilder, terrain: Terrain, density: number): Scenery {
  const { path } = b, group = new Group(), random = rng(1101), L = path.length, p = { x: 0, y: 0, z: 0 };
  b.road(); b.barriers('rail'); b.startGantry();
  hills(b, terrain, density, group, random, {
    grass: ['vec3(.05, .036, .018)', 'vec3(.15, .07, .026)'], trees: 14000, rocks: 1000, gap: 4.6, pines: 0.2,
    // Maples from gold to deep red, with a few cedars between them.
    leaf: (r, pine) => { const k = r(); return pine ? new Color().setHSL(0.36, 0.3, 0.07 + r() * 0.05) : new Color().setHSL(k < 0.2 ? 0.11 : k < 0.55 ? 0.055 : 0.005 + r() * 0.02, 0.78, 0.15 + r() * 0.13); },
  });
  hairpinLamps(b, group, 0xffc37a);
  torii(path, group, [0.055, 0.5]);

  // Stone lanterns along the climb.
  const lanterns: InstanceSpec[] = [];
  for (let s = 40; s < L; s += 46) {
    const i = path.indexAt(s), side: -1 | 1 = path.curvature[i] > 0 ? 1 : -1;
    if (!path.hasWall(i, side)) continue;
    path.pointAt(s, side * (path.wall + 1.5), p);
    if (nearest(path, p.x, p.z).d < path.wall + 0.9) continue;
    lanterns.push({ x: p.x, y: Math.max(terrain.heightAt(p.x, p.z), p.y - 0.8) - 0.1, z: p.z, yaw: path.headingAt(s) });
  }
  const stone = merge([place(new CylinderGeometry(0.3, 0.36, 0.25, 6), 0, 0.12, 0), place(new CylinderGeometry(0.13, 0.17, 0.9, 8), 0, 0.65, 0), place(new CylinderGeometry(0.33, 0.2, 0.18, 6), 0, 1.18, 0), place(new CylinderGeometry(0.1, 0.5, 0.3, 6), 0, 1.74, 0), place(new SphereGeometry(0.09, 8, 6), 0, 1.95, 0)]);
  group.add(instances(stone, matte(0x77756e, 0.95), lanterns), instances(place(new CylinderGeometry(0.22, 0.22, 0.34, 6), 0, 1.43, 0), glow(0xffa64a, 2.6), lanterns));

  // A shrine with a sweeping roof on the summit.
  const s0 = 0.585 * L, g = standing(path, s0, group), side = -1, base = new Group();
  path.pointAt(s0, side * 19, p);
  const drop = terrain.heightAt(p.x, p.z) - g.position.y;
  base.position.set(side * 19, drop, 0); base.rotation.y = Math.PI / 2;
  const roof = (w: number, d: number, y: number) => {
    const m = new PlaneGeometry(w, d, 14, 10).rotateX(-Math.PI / 2), q = m.getAttribute('position');
    for (let i = 0; i < q.count; i++) { const u = Math.abs(q.getX(i)) / (w / 2), v = Math.abs(q.getZ(i)) / (d / 2); q.setY(i, y + 2.6 * Math.max(0, 1 - v) ** 1.5 + 0.9 * u ** 4 * v); }
    m.computeVertexNormals();
    return m;
  };
  base.add(new Mesh(merge([box(11, 3.4, 8, 0, -1, 0), box(8.4, 0.3, 6, 0, 0.9, 0), ...[-3.6, -1.2, 1.2, 3.6].flatMap((x) => [-2.6, 2.6].map((z) => place(new CylinderGeometry(0.17, 0.19, 3.6, 10), x, 2.7, z)))]), new MeshStandardMaterial({ color: 0xa5321f, roughness: 0.65 })));
  base.add(new Mesh(box(7, 3, 4.6, 0, 2.5, 0), new MeshStandardMaterial({ color: 0xe8d9b8, roughness: 0.8, emissive: 0xffa850, emissiveIntensity: 0.45 })));
  base.add(new Mesh(merge([roof(12.4, 9.4, 4.3), roof(7, 5.4, 6.6)]), new MeshStandardMaterial({ color: 0x27343a, roughness: 0.7, side: DoubleSide })));
  g.add(base);

  // Leaves drifting across the road, around whoever is looking.
  const time = { value: 0 }, count = Math.round(700 * density), seeds = new Float32Array(count * 6 * 4), quad = new Float32Array(count * 6 * 3), corners = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]];
  for (let i = 0; i < count; i++) { const s = [random(), random(), random(), random()]; corners.forEach(([x, y], k) => { quad.set([x, y, 0], (i * 6 + k) * 3); seeds.set(s, (i * 6 + k) * 4); }); }
  const lg = new BufferGeometry();
  lg.setAttribute('position', new BufferAttribute(quad, 3)); lg.setAttribute('seed', new BufferAttribute(seeds, 4));
  const leaves = new Mesh(lg, new ShaderMaterial({
    side: DoubleSide, transparent: true, uniforms: { uTime: time },
    vertexShader: /* glsl */ `
      attribute vec4 seed; uniform float uTime; varying vec2 vU; varying vec3 vC; varying float vA;
      void main(){
        vec3 size = vec3(44., 16., 44.), drift = vec3(1.1, -.9 - seed.w * .7, .5) * uTime + vec3(sin(uTime * .9 + seed.x * 40.), 0., cos(uTime * .7 + seed.z * 40.)) * .8;
        vec3 p = mod(seed.xyz * size + drift - cameraPosition, size) - size * .5 + cameraPosition;
        float t = uTime * (1.5 + seed.w * 2.) + seed.x * 60.; vec3 u = vec3(cos(t), sin(t * .7) * .6, sin(t)), v = vec3(-sin(t) * .5, cos(t * .8), .4);
        float d = length(p - cameraPosition);
        vU = position.xy; vA = smoothstep(1.5, 3.5, d) * smoothstep(22., 15., d);
        vC = mix(vec3(.62, .07, .03), vec3(.85, .4, .06), seed.y * seed.y);
        gl_Position = projectionMatrix * viewMatrix * vec4(p + (u * position.x + v * position.y) * .055, 1.);
      }`,
    fragmentShader: `varying vec2 vU; varying vec3 vC; varying float vA; void main(){ float a = atan(vU.y, vU.x), r = length(vU); if (r > .45 + .5 * pow(abs(cos(a * 2.5)), .8)) discard; gl_FragColor = vec4(vC * .55, vA);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  }));
  leaves.userData.ambient = true;
  leaves.frustumCulled = false; leaves.layers.set(1); leaves.renderOrder = 4;
  group.add(leaves);

  // Banks of mist lying in the valley, and a snow-capped cone behind the ranges.
  const mist: InstanceSpec[] = [];
  for (let k = 0; k < 44; k++) { const a = random() * TAU, r = 300 + random() * 330; mist.push({ x: -80 + Math.cos(a) * r, y: -22 + random() * 34, z: 20 + Math.sin(a) * r, yaw: random() * TAU, sx: 130 + random() * 150, sz: 70 + random() * 80 }); }
  const haze = new MeshBasicMaterial({ color: 0x9aa6cc, transparent: true, opacity: 0.2, depthWrite: false, blending: AdditiveBlending, fog: false, side: DoubleSide, map: painted(128, 128, (c) => { const r = c.createRadialGradient(64, 64, 0, 64, 64, 64); r.addColorStop(0, '#ffffff'); r.addColorStop(1, '#000000'); c.fillStyle = r; c.fillRect(0, 0, 128, 128); }) });
  const fogbank = instances(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), haze, mist, { cell: 2000 });
  fogbank.traverse((o) => { o.userData.ambient = true; });
  group.add(fogbank);
  const cone: number[] = [], tint: number[] = [], idx: number[] = [], seg = 72, rings = 12, snow = new Color(0xb9c3e4), rock = new Color(0x3b4470), col = new Color();
  for (let r = 0; r <= rings; r++) for (let k = 0; k <= seg; k++) {
    const t = r / rings, a = (k / seg) * TAU, y = 520 * (1 - t) ** 1.7 + (r ? 0 : -14), rad = 40 + t * 820;
    cone.push(Math.cos(a) * rad, y - 70, Math.sin(a) * rad);
    const line = 0.24 + 0.09 * Math.sin(a * 11) + 0.05 * Math.sin(a * 27 + 1); col.copy(rock).lerp(snow, clamp(smoothstep(line + 0.05, line - 0.05, t), 0, 1)).multiplyScalar(0.72 + 0.28 * Math.cos(a - 2.6));
    tint.push(col.r, col.g, col.b);
    if (r && k) { const q = r * (seg + 1) + k; idx.push(q, q - 1, q - seg - 2, q, q - seg - 2, q - seg - 1); }
  }
  const fuji = new BufferGeometry();
  fuji.setAttribute('position', new Float32BufferAttribute(cone, 3)); fuji.setAttribute('color', new Float32BufferAttribute(tint, 3)); fuji.setIndex(idx);
  const peak = new Mesh(fuji, new MeshBasicMaterial({ vertexColors: true, fog: false, side: DoubleSide }));
  peak.position.set(760, -30, -1010); peak.scale.setScalar(0.72);
  group.add(peak);
  ranges(group, [[700, 120, 0x2a2f4e, 5], [960, 200, 0x3b4166, 17]]);
  return { group, solids: [], update: (t) => { time.value = t; } };
}
