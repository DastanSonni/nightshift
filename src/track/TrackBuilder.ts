import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, DoubleSide, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, PlaneGeometry, PointLight, Quaternion, Vector3, CanvasTexture, SRGBColorSpace,
} from 'three';
import type { Material } from 'three';
import { loopDelta } from '../core/math';
import { merge, place } from '../vehicle/geometry';
import type { WetReflection } from '../fx/WetReflection';
import { noiseTexture, roadMaterial, tunnelMaterial, type SurfaceUniforms } from './materials';
import type { TrackPath } from './TrackPath';

/** Extrude a cross-section [lateral, height] along part of the road. */
export function sweep(path: TrackPath, profile: [number, number][], from: number, to: number, stride = 1, skip?: (i: number) => boolean): BufferGeometry | null {
  const pos: number[] = [], idx: number[] = [], m = profile.length;
  let prev = -1;
  for (let k = from; k <= to; k += stride) {
    const i = ((k % path.count) + path.count) % path.count;
    if (skip?.(i)) { prev = -1; continue; }
    const base = pos.length / 3;
    for (const [lat, y] of profile) pos.push(path.px[i] - path.tz[i] * lat, path.heightAt(i, lat) + y, path.pz[i] + path.tx[i] * lat);
    if (prev >= 0) for (let j = 0; j < m - 1; j++) idx.push(prev + j, prev + j + 1, base + j, prev + j + 1, base + j + 1, base + j);
    prev = base;
  }
  if (!idx.length) return null;
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export interface InstanceSpec { x: number; y: number; z: number; yaw?: number; sx?: number; sy?: number; sz?: number; color?: Color }

/** One InstancedMesh per spatial cell, so distant blocks are culled as a unit. */
export function instances(geometry: BufferGeometry, material: Material, list: InstanceSpec[], opts: { shadow?: boolean; cell?: number; attribute?: { name: string; size: number; values: (i: number) => number[] } } = {}): Group {
  const group = new Group(), cells = new Map<string, number[]>();
  // Detailed things in smaller groups: more draw calls, but far fewer triangles behind the camera.
  const weight = ((geometry.index ?? geometry.getAttribute('position')).count / 3) * list.length, size = opts.cell ?? (weight > 15000 ? 100 : 260);
  list.forEach((s, i) => {
    const key = `${Math.floor(s.x / size)}:${Math.floor(s.z / size)}`;
    (cells.get(key) ?? cells.set(key, []).get(key)!).push(i);
  });
  const m = new Matrix4(), q = new Quaternion(), p = new Vector3(), sc = new Vector3(), up = new Vector3(0, 1, 0);
  for (const ids of cells.values()) {
    const g = opts.attribute ? geometry.clone() : geometry;
    const mesh = new InstancedMesh(g, material, ids.length);
    ids.forEach((id, k) => {
      const s = list[id];
      m.compose(p.set(s.x, s.y, s.z), q.setFromAxisAngle(up, s.yaw ?? 0), sc.set(s.sx ?? 1, s.sy ?? 1, s.sz ?? 1));
      mesh.setMatrixAt(k, m);
      if (s.color) mesh.setColorAt(k, s.color);
    });
    if (opts.attribute) {
      const { name, size: n, values } = opts.attribute;
      g.setAttribute(name, new InstancedBufferAttribute(new Float32Array(ids.flatMap(values)), n));
    }
    mesh.castShadow = false;
    mesh.receiveShadow = !!opts.shadow;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
  return group;
}

export interface Lamp { x: number; y: number; z: number; s: number }

/** Builds what every track shares: tarmac, barriers, lamps, tunnels, gantry. Scenery is added by theme. */
export class TrackBuilder {
  readonly group = new Group();
  readonly lamps: Lamp[] = [];
  /** Barriers that are only there on race nights. */
  readonly raceOnly = new Group();
  private readonly lights: PointLight[] = [];

  constructor(readonly path: TrackPath, private readonly mirror: WetReflection, readonly live: SurfaceUniforms) {
    this.group.add(this.raceOnly);
  }

  road(): void {
    const { path } = this, n = path.count, half = path.wall + 0.7, cols = [-half, -path.halfWidth * 0.5, 0, path.halfWidth * 0.5, half];
    const pos = new Float32Array((n + 1) * cols.length * 3), road = new Float32Array((n + 1) * cols.length * 2), idx: number[] = [];
    for (let k = 0; k <= n; k++) {
      const i = k % n;
      cols.forEach((lat, c) => {
        const v = k * cols.length + c;
        pos.set([path.px[i] - path.tz[i] * lat, path.heightAt(i, lat), path.pz[i] + path.tx[i] * lat], v * 3);
        road.set([lat, k * path.step], v * 2);
        if (k < n && c < cols.length - 1) idx.push(v, v + 1, v + cols.length, v + 1, v + cols.length + 1, v + cols.length);
      });
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('road', new BufferAttribute(road, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const mesh = new Mesh(g, roadMaterial(path.def, path.length, this.mirror, this.live, 'track'));
    mesh.receiveShadow = true;
    mesh.layers.set(1);
    this.group.add(mesh);
  }

  /** Flat ground for the street circuits, drivable in free roam. */
  ground(kind: 'grid' | 'yard' | 'grass', size: number): void {
    const g = new PlaneGeometry(size, size, 1, 1).rotateX(-Math.PI / 2);
    g.setAttribute('road', new BufferAttribute(new Float32Array(g.getAttribute('position').count * 2).fill(-999), 2));
    const mesh = new Mesh(g, roadMaterial(this.path.def, this.path.length, this.mirror, this.live, kind));
    mesh.position.y = -0.05;
    mesh.layers.set(1);
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  private isRaised = (i: number) => this.path.def.flat && this.path.py[i] > 0.8;
  private inTunnel = (i: number) => this.path.inRange(i * this.path.step, this.path.def.tunnels);

  barriers(kind: 'concrete' | 'rail'): void {
    const { path } = this, n = path.count, w = path.wall;
    const concrete = new MeshStandardMaterial({ color: 0x8b8f96, roughness: 0.88, side: DoubleSide });
    concrete.onBeforeCompile = (s) => {
      s.uniforms.tNoise = { value: noiseTexture() };
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <project_vertex>', '#include <project_vertex>\nvW = transformed;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; uniform sampler2D tNoise;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= .35 + .75 * texture2D(tNoise, vec2(vW.x + vW.z, vW.y * 3.) * .06).r;');
    };
    const steel = new MeshStandardMaterial({ color: 0xb4bcc8, roughness: 0.42, metalness: 0.75, side: DoubleSide });
    const red = new MeshBasicMaterial({ color: new Color(0xff3020).multiplyScalar(1.8) }), amber = new MeshBasicMaterial({ color: new Color(0xffa02c).multiplyScalar(1.7) });
    const keep: BufferGeometry[] = [], race: BufferGeometry[] = [], posts: InstanceSpec[] = [], dotsL: InstanceSpec[] = [], dotsR: InstanceSpec[] = [];
    for (const side of [-1, 1] as const) {
      const profile: [number, number][] = kind === 'concrete'
        ? [[w, 0], [w + 0.02, 0.18], [w + 0.17, 0.42], [w + 0.2, 0.86], [w + 0.38, 0.86], [w + 0.42, 0]]
        : [[w + 0.04, 0.36], [w, 0.42], [w + 0.06, 0.52], [w, 0.62], [w + 0.06, 0.72], [w + 0.1, 0.72], [w + 0.1, 0.36]];
      const shape = profile.map(([l, y]) => [l * side, y] as [number, number]);
      const open = (i: number) => !path.hasWall(i, side);
      const a = sweep(path, shape, 0, n, 1, (i) => open(i) || !(this.isRaised(i) || this.inTunnel(i) || !path.def.flat));
      const b = path.def.flat ? sweep(path, shape, 0, n, 1, (i) => open(i) || this.isRaised(i) || this.inTunnel(i)) : null;
      if (a) keep.push(a);
      if (b) race.push(b);
      for (let i = 0; i < n; i += 4) {
        if (open(i)) continue;
        const lat = (w + (kind === 'rail' ? 0.16 : 0.29)) * side;
        const p = { x: path.px[i] - path.tz[i] * lat, y: path.heightAt(i, lat), z: path.pz[i] + path.tx[i] * lat, yaw: Math.atan2(path.tx[i], path.tz[i]) };
        if (kind === 'rail') posts.push(p);
        if (i % 8 === 0) (side < 0 ? dotsL : dotsR).push({ ...p, y: p.y + (kind === 'rail' ? 0.8 : 0.94) });
      }
    }
    const mat = kind === 'concrete' ? concrete : steel;
    for (const [list, parent] of [[keep, this.group], [race, this.raceOnly]] as const) {
      if (!list.length) continue;
      const mesh = new Mesh(merge(list), mat);
      mesh.receiveShadow = true;
      parent.add(mesh);
    }
    if (posts.length) this.group.add(instances(new BoxGeometry(0.12, 0.8, 0.1).translate(0, 0.38, 0), steel, posts));
    const dot = new BoxGeometry(0.09, 0.09, 0.14), dots = path.def.flat ? this.raceOnly : this.group;
    dots.add(instances(dot, red, dotsL), instances(dot, amber, dotsR));
    this.arrows();
  }

  /** Chevron boards on the outside of tight corners. */
  private arrows(): void {
    const { path } = this, c = document.createElement('canvas');
    c.width = 256; c.height = 128;
    const g = c.getContext('2d')!;
    g.fillStyle = '#11131a'; g.fillRect(0, 0, 256, 128);
    g.strokeStyle = '#ffb347'; g.lineWidth = 26; g.lineJoin = 'miter';
    for (const x of [40, 118, 196]) { g.beginPath(); g.moveTo(x, 14); g.lineTo(x + 38, 64); g.lineTo(x, 114); g.stroke(); }
    const tex = new CanvasTexture(c);
    tex.colorSpace = SRGBColorSpace;
    const mat = new MeshBasicMaterial({ map: tex, color: new Color(1.35, 1.35, 1.35), side: DoubleSide });
    const right: InstanceSpec[] = [], left: InstanceSpec[] = [];
    for (let i = 0; i < path.count; i += 4) {
      const k = path.curvature[i];
      if (Math.abs(k) < 0.018) continue;
      const side = k > 0 ? -1 : 1;
      if (!path.hasWall(i, side)) continue;
      const lat = (path.wall + 0.75) * side;
      (k > 0 ? right : left).push({ x: path.px[i] - path.tz[i] * lat, y: path.heightAt(i, lat) + 1.35, z: path.pz[i] + path.tx[i] * lat, yaw: Math.atan2(path.tx[i], path.tz[i]) + (side * -Math.PI) / 2 });
    }
    const board = new PlaneGeometry(1.7, 0.85), flip = new PlaneGeometry(1.7, 0.85), uv = flip.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
    const parent = path.def.flat ? this.raceOnly : this.group;
    if (right.length) parent.add(instances(board, mat, right));
    if (left.length) parent.add(instances(flip, mat, left));
  }

  streetLamps(style: 'city' | 'yard'): void {
    const { path } = this, { lampSpacing: gap, lampColor } = path.def, poles: InstanceSpec[] = [], p = { x: 0, y: 0, z: 0 };
    const reach = path.wall + 0.9, arm = 2.4, height = style === 'city' ? 7.6 : 9.4;
    for (let k = 0; (k + 0.5) * gap < path.length; k++) {
      const s = (k + 0.5) * gap, side = k % 2 ? 1 : -1;
      if (path.inRange(s, path.def.tunnels)) continue;
      path.pointAt(s, reach * side, p);
      const i = path.indexAt(s);
      poles.push({ x: p.x, y: p.y, z: p.z, yaw: Math.atan2(-path.tz[i] * -side, path.tx[i] * -side) - Math.PI / 2 });
      path.pointAt(s, (reach - arm) * side, p);
      this.lamps.push({ x: p.x, y: p.y + height - 0.2, z: p.z, s });
    }
    const steel = new MeshStandardMaterial({ color: 0x3b4048, roughness: 0.5, metalness: 0.6 });
    const post = merge([
      new CylinderGeometry(0.07, 0.12, height, 8).translate(0, height / 2, 0),
      place(new CylinderGeometry(0.045, 0.06, arm, 6), arm / 2, height + 0.05, 0, 0, 0, Math.PI / 2 - 0.06),
      place(new BoxGeometry(0.85, 0.1, 0.3), arm, height + 0.08, 0),
    ]);
    const head = place(new BoxGeometry(0.74, 0.03, 0.24), arm, height + 0.02, 0);
    this.group.add(instances(post, steel, poles), instances(head, new MeshBasicMaterial({ color: new Color(lampColor).multiplyScalar(5) }), poles));
  }

  tunnels(color = 0x9a9388): void {
    const { path } = this;
    for (const [a, b] of path.def.tunnels) {
      const i0 = Math.round(a * path.count), i1 = Math.round(b * path.count), w = path.wall + 0.44, h = 6.2;
      const arch: [number, number][] = [[-w, 0], [-w - 0.1, 2.2], [-w + 0.25, 4], [-w * 0.72, 5.4], [-w * 0.35, h], [w * 0.35, h], [w * 0.72, 5.4], [w - 0.25, 4], [w + 0.1, 2.2], [w, 0]];
      const inner = sweep(path, arch, i0, i1)!;
      // Metres along and up for each vertex; the ceiling carries on past the walls.
      const lining = new Float32Array((i1 - i0 + 1) * arch.length * 2);
      for (let k = i0; k <= i1; k++) arch.forEach(([, y], j) => lining.set([(k - i0) * path.step, y], ((k - i0) * arch.length + j) * 2));
      inner.setAttribute('road', new BufferAttribute(lining, 2));
      const tile = tunnelMaterial(color, path.step * 5);
      this.group.add(new Mesh(inner, tile));
      const shell = sweep(path, [[-w - 1.6, -0.3], [-w - 1.6, h + 1.4], [w + 1.6, h + 1.4], [w + 1.6, -0.3]], i0, i1)!;
      const conc = new MeshStandardMaterial({ color: 0x4a4d54, roughness: 0.9, side: DoubleSide });
      this.group.add(new Mesh(shell, conc));
      const strips: BufferGeometry[] = [];
      for (const s of [-1, 1]) strips.push(sweep(path, [[s * w * 0.5 - 0.14, 5.72], [s * w * 0.5 + 0.14, 5.72]], i0, i1, 1, (i) => i % 5 > 2)!);
      this.group.add(new Mesh(merge(strips), new MeshBasicMaterial({ color: new Color(0xffc27a).multiplyScalar(2.6), side: DoubleSide })));
      for (const i of [i0, i1]) {
        // Portal ring between inner arch and outer shell.
        const outer: [number, number][] = arch.map(([x, y]) => [Math.sign(x) * Math.max(Math.abs(x), y > 5 ? Math.abs(x) : w + 1.6), y > 3.9 ? h + 1.4 : y]);
        const g = new BufferGeometry(), pos: number[] = [], idx: number[] = [], k = i % path.count;
        arch.forEach((p, j) => { for (const [x, y] of [p, outer[j]]) pos.push(path.px[k] - path.tz[k] * x, path.py[k] + y, path.pz[k] + path.tx[k] * x); if (j) idx.push(j * 2 - 2, j * 2 - 1, j * 2, j * 2 - 1, j * 2 + 1, j * 2); });
        g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
        g.setIndex(idx);
        g.computeVertexNormals();
        this.group.add(new Mesh(g, conc));
      }
      for (let k = i0 + 4; k < i1; k += 9) this.lamps.push({ x: path.px[k], y: path.py[k] + 5.4, z: path.pz[k], s: k * path.step });
    }
  }

  /** Walls and piers under the raised stretches. */
  viaduct(): void {
    const { path } = this, w = path.wall + 0.7, mat = new MeshStandardMaterial({ color: 0x565a63, roughness: 0.9, side: DoubleSide });
    const pos: number[] = [], idx: number[] = [];
    let prev = -1;
    for (let k = 0; k <= path.count; k++) {
      const i = k % path.count;
      if (path.py[i] < 0.05 || path.inRange(i * path.step, path.def.bridges ?? [])) { prev = -1; continue; }
      const base = pos.length / 3;
      for (const [lat, y] of [[-w, -0.1], [-w, path.heightAt(i, -w) - 0.02], [w, path.heightAt(i, w) - 0.02], [w, -0.1]]) pos.push(path.px[i] - path.tz[i] * lat, y, path.pz[i] + path.tx[i] * lat);
      if (prev >= 0) for (const j of [0, 2]) idx.push(prev + j, prev + j + 1, base + j, prev + j + 1, base + j + 1, base + j);
      prev = base;
    }
    if (!idx.length) return;
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    this.group.add(new Mesh(g, mat));
  }

  startGantry(): void {
    const { path } = this, w = path.wall + 0.9, y = path.py[0], yaw = Math.atan2(-path.tx[0], -path.tz[0]);
    const g = new Group(), dark = new MeshStandardMaterial({ color: 0x23272f, roughness: 0.5, metalness: 0.6 });
    const parts = [-1, 1].flatMap((s) => [place(new BoxGeometry(0.4, 6.4, 0.4), s * w, 3.2, 0), place(new BoxGeometry(0.9, 0.3, 0.9), s * w, 0.15, 0)]);
    parts.push(place(new BoxGeometry(w * 2 + 0.4, 0.22, 0.22), 0, 6.3, 0), place(new BoxGeometry(w * 2 + 0.4, 0.22, 0.22), 0, 4.95, 0));
    g.add(new Mesh(merge(parts), dark));
    const c = document.createElement('canvas');
    c.width = 1024; c.height = 96;
    const k = c.getContext('2d')!;
    k.fillStyle = '#0a0d18'; k.fillRect(0, 0, 1024, 96);
    k.fillStyle = '#ffb45c'; k.font = 'italic 900 74px "Overpass Variable", Arial, sans-serif'; k.textAlign = 'center'; k.textBaseline = 'middle';
    k.fillText('NIGHTSHIFT', 512, 54);
    for (let i = 0; i < 9; i++) for (let j = 0; j < 3; j++) if ((i + j) % 2) { k.fillRect(i * 28, j * 32, 28, 32); k.fillRect(1024 - 28 - i * 28, j * 32, 28, 32); }
    const tex = new CanvasTexture(c);
    tex.colorSpace = SRGBColorSpace;
    const m = new MeshBasicMaterial({ map: tex, color: new Color(1.6, 1.6, 1.6) });
    for (const s of [0, Math.PI]) {
      const b = new Mesh(new PlaneGeometry(w * 2 - 0.2, 1.1), m);
      b.position.set(0, 5.62, s ? -0.13 : 0.13);
      b.rotation.y = s;
      g.add(b);
    }
    g.position.set(path.px[0], y, path.pz[0]);
    g.rotation.y = yaw;
    this.raceOnly.add(g);
  }

  /** A few real point lights that hop between the nearest lamps, so passing cars are lit properly. */
  createLights(count: number): void {
    this.lights.forEach((l) => { l.removeFromParent(); l.dispose(); });
    this.lights.length = 0;
    const tunnelColor = new Color(0xffb56a), color = new Color(this.path.def.lampColor);
    for (let i = 0; i < count; i++) {
      const l = new PointLight(color, 0, 26, 1.5);
      l.userData = { color, tunnelColor };
      this.lights.push(l);
      this.group.add(l);
    }
  }

  private nearest: { l: TrackBuilder['lamps'][number]; d: number }[] | null = null;
  updateLights(s: number): void {
    if (!this.lights.length || !this.lamps.length) return;
    const L = this.path.length;
    // Runs every frame: one list is kept and sorted in place.
    const near = (this.nearest ??= this.lamps.map((l) => ({ l, d: 0 })));
    for (const n of near) n.d = Math.abs(loopDelta(n.l.s, s + 7, L));
    near.sort((a, b) => a.d - b.d);
    this.lights.forEach((light, i) => {
      const n = near[i];
      if (!n) { light.intensity = 0; return; }
      light.position.set(n.l.x, n.l.y - 0.3, n.l.z);
      light.color = this.path.inRange(n.l.s, this.path.def.tunnels) ? light.userData.tunnelColor : light.userData.color;
      // Fade with distance so a light never pops when it moves to another lamp.
      light.intensity = 95 * Math.max(0, 1 - n.d / (this.lights.length * 15));
    });
  }
}
