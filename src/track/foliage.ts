import { BufferAttribute, BufferGeometry, DataTexture, DoubleSide, LinearFilter, LinearMipmapLinearFilter, MeshStandardMaterial, RGBAFormat, SRGBColorSpace, Vector3 } from 'three';
import type { Texture } from 'three';
import { rng, TAU } from '../core/math';

/** Pictures in the atlas, two to a row: [column, row]. */
const CLUMP = [0, 0], BRANCH = [1, 0], BROAD = [0, 1], FIR = [1, 1], GRASS = [0, 2], FROND = [1, 2];
const CELL = 512, COLS = 2, ROWS = 3;

type Pen = CanvasRenderingContext2D;
const grey = (v: number, warm = 0) => `rgb(${Math.round(v + warm)},${Math.round(v)},${Math.round(v - warm)})`;

function leaves(g: Pen, random: () => number, x: number, y: number, r: number, count: number, size: number): void {
  for (let k = 0; k < count; k++) {
    // From the shaded inside out to the lit tips, more light towards the top.
    const t = k / count, a = random() * TAU, d = r * Math.sqrt(random()) * (0.62 + 0.38 * t), px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
    g.fillStyle = grey(70 + t * 105 + random() * 40 - (Math.sin(a) * d * 34) / r, random() * 16 - 6);
    g.beginPath(); g.ellipse(px, py, size * (0.7 + random() * 0.6), size * 0.42, random() * TAU, 0, TAU); g.fill();
  }
}

function needles(g: Pen, random: () => number, x: number, y: number, a: number, length: number, width: number, light: number): void {
  const dx = Math.cos(a), dy = Math.sin(a);
  for (let t = 0; t < length; t += 2.6) {
    const w = width * (1 - t / length) ** 0.7 + 3;
    for (const side of [-1, 1]) {
      const b = a + side * (0.85 + random() * 0.35), l = w * (0.7 + random() * 0.5);
      g.strokeStyle = grey(light * (0.6 + random() * 0.55)); g.lineWidth = 2.4;
      g.beginPath(); g.moveTo(x + dx * t, y + dy * t); g.lineTo(x + dx * t + Math.cos(b) * l, y + dy * t + Math.sin(b) * l); g.stroke();
    }
  }
}

let atlas: Texture | null = null;
/** Leaves, fir branches, whole trees seen from afar, and grass, drawn once in neutral tones; each plant brings its own colour. */
export function foliageAtlas(): Texture {
  if (atlas) return atlas;
  const c = document.createElement('canvas'), random = rng(77);
  c.width = CELL * COLS; c.height = CELL * ROWS;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  const inCell = ([col, row]: number[], draw: () => void) => { g.save(); g.beginPath(); g.rect(col * CELL + 2, row * CELL + 2, CELL - 4, CELL - 4); g.clip(); g.translate(col * CELL, row * CELL); draw(); g.restore(); };
  inCell(CLUMP, () => {
    g.strokeStyle = grey(60, 8); g.lineWidth = 5;
    for (let k = 0; k < 9; k++) { const a = random() * TAU; g.beginPath(); g.moveTo(256, 256); g.lineTo(256 + Math.cos(a) * 190, 256 + Math.sin(a) * 190); g.stroke(); }
    for (let k = 0; k < 13; k++) { const a = (k / 13) * TAU + random(), d = k ? 90 + random() * 85 : 0; leaves(g, random, 256 + Math.cos(a) * d, 256 + Math.sin(a) * d, 74, 52, 17); }
  });
  inCell(BRANCH, () => {
    g.strokeStyle = grey(60, 12); g.lineWidth = 8; g.beginPath(); g.moveTo(256, 508); g.lineTo(256, 30); g.stroke();
    for (let k = 0; k < 17; k++) { const y = 480 - k * 27, l = 205 * (1 - k / 19) ** 0.8 + 18; for (const s of [-1, 1]) needles(g, random, 256, y, -Math.PI / 2 + s * (1.02 - k * 0.014), l, 24, 150 + random() * 60); }
    needles(g, random, 256, 110, -Math.PI / 2, 95, 24, 190);
  });
  inCell(BROAD, () => {
    g.fillStyle = grey(50, 8); g.beginPath(); g.moveTo(238, 512); g.lineTo(248, 250); g.lineTo(264, 250); g.lineTo(276, 512); g.fill();
    for (const [x, y, r, n] of [[256, 290, 130, 380], [150, 280, 95, 260], [362, 290, 95, 260], [200, 175, 110, 330], [318, 165, 105, 320], [256, 110, 90, 280]]) leaves(g, random, x, y, r, n, 12);
  });
  inCell(FIR, () => {
    g.fillStyle = grey(50, 8); g.fillRect(249, 60, 14, 452);
    for (let k = 0; k < 24; k++) { const y = 455 - k * 18, l = 175 * (1 - k / 25) + 14; for (let j = 0; j < 7; j++) needles(g, random, 256, y, (j < 4 ? 0 : Math.PI) + (random() - 0.5) * 0.5 + (j < 4 ? 0.28 : -0.28), l * (0.6 + random() * 0.4), 13, 95 + k * 4 + random() * 50); }
  });
  inCell(GRASS, () => {
    for (let k = 0; k < 190; k++) {
      const x = 256 + (random() - 0.5) * 400, h = (130 + random() * 330) * (1 - (Math.abs(x - 256) / 256) ** 2 * 0.6), lean = (random() - 0.5) * 150, t = k / 190;
      g.fillStyle = grey(75 + t * 120 + random() * 30, 8);
      g.beginPath(); g.moveTo(x - 5, 512); g.quadraticCurveTo(x + lean * 0.2, 512 - h * 0.6, x + lean, 512 - h); g.quadraticCurveTo(x + lean * 0.3 + 7, 512 - h * 0.55, x + 6, 512); g.fill();
    }
  });
  inCell(FROND, () => {
    g.strokeStyle = grey(110, 14); g.lineWidth = 9; g.beginPath(); g.moveTo(256, 512); g.lineTo(256, 20); g.stroke();
    for (let k = 0; k < 92; k++) {
      const y = 500 - k * 5.2, l = 215 * Math.sin(Math.min(1, (k + 8) / 46) * Math.PI / 2) * (1 - Math.max(0, k - 50) / 60) + 14;
      for (const s of [-1, 1]) { const tip = l * (0.86 + random() * 0.2); g.fillStyle = grey(95 + random() * 85); g.beginPath(); g.moveTo(256, y + 4); g.lineTo(256 + s * tip, y - tip * 0.42 - random() * 12); g.lineTo(256, y - 4); g.fill(); }
    }
  });
  // Empty pixels take the average tone: black ones would rim every leaf with a dark line once the picture shrinks.
  const data = new Uint8Array(g.getImageData(0, 0, c.width, c.height).data.buffer);
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] < 8) { data[i] = data[i + 1] = data[i + 2] = 122; data[i + 3] = 0; }
  atlas = new DataTexture(data, c.width, c.height, RGBAFormat);
  atlas.colorSpace = SRGBColorSpace;
  atlas.magFilter = LinearFilter; atlas.minFilter = LinearMipmapLinearFilter; atlas.generateMipmaps = true; atlas.anisotropy = 4;
  atlas.needsUpdate = true;
  return atlas;
}

/** One material for everything that grows. Normals point out of the crown, so a tree is lit as a round body and not as a heap of cards. */
export function foliageMaterial(map: Texture, time: { value: number }): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color: 0xffffff, roughness: 1, side: DoubleSide, alphaTest: 0.42, alphaToCoverage: true });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { tLeaf: { value: map }, uSway: time });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float shade; varying vec3 vLeaf; uniform float uSway;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vLeaf = vec3(uv, shade);
        #ifdef USE_INSTANCING
          float at = instanceMatrix[3].x * .21 + instanceMatrix[3].z * .17, bend = transformed.y * transformed.y * .0011;
          transformed.xz += vec2(sin(uSway * 1.1 + at), cos(uSway * .9 + at * 1.3)) * bend + step(uv.x, 1.5) * .025 * sin(uSway * 2.7 + at * 3. + position.x * 2. + position.y);
        #endif`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLeaf; uniform sampler2D tLeaf;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec4 leafTone = texture2D(tLeaf, vLeaf.xy);
        // Shrunken pictures lose their thin parts; give the outline back what it loses.
        float shrunk = log2(max(length(dFdx(vLeaf.xy) * vec2(${CELL * COLS}., ${CELL * ROWS}.)), 1.));
        bool bark = vLeaf.x > 1.5;
        diffuseColor.a = bark ? 1. : leafTone.a * (1. + shrunk * .24);
        diffuseColor.rgb = bark ? vec3(.052, .04, .032) * vLeaf.z : diffuseColor.rgb * leafTone.rgb * vLeaf.z * 3.4;`)
      .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;');
  };
  return m;
}

class Cards {
  private readonly pos: number[] = []; private readonly nor: number[] = []; private readonly uv: number[] = []; private readonly shade: number[] = []; private readonly idx: number[] = [];
  /** A picture standing on `foot`, spread along `right` and `up`; its light comes from `normal`. */
  card(cell: number[], foot: Vector3, right: Vector3, up: Vector3, normal: (p: Vector3) => Vector3, shade: (p: Vector3) => number): void {
    const base = this.pos.length / 3;
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      const p = foot.clone().addScaledVector(right, u - 0.5).addScaledVector(up, v), n = normal(p);
      this.pos.push(p.x, p.y, p.z); this.nor.push(n.x, n.y, n.z); this.shade.push(shade(p));
      this.uv.push((cell[0] + 0.01 + u * 0.98) / COLS, (cell[1] + 0.99 - v * 0.98) / ROWS);
    }
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  /** One picture bent along a line of points. */
  strip(cell: number[], line: Vector3[], right: Vector3, normal: (p: Vector3) => Vector3, shade: (p: Vector3) => number): void {
    const base = this.pos.length / 3;
    line.forEach((at, k) => {
      const v = k / (line.length - 1);
      for (const u of [0, 1]) {
        const p = at.clone().addScaledVector(right, u - 0.5), n = normal(p);
        this.pos.push(p.x, p.y, p.z); this.nor.push(n.x, n.y, n.z); this.shade.push(shade(p));
        this.uv.push((cell[0] + 0.01 + u * 0.98) / COLS, (cell[1] + 0.99 - v * 0.98) / ROWS);
      }
      if (k) { const i = base + k * 2; this.idx.push(i - 2, i - 1, i + 1, i - 2, i + 1, i); }
    });
  }
  trunk(r0: number, r1: number, h: number, sides: number): void {
    const base = this.pos.length / 3;
    for (let k = 0; k <= sides; k++) for (const [r, y] of [[r0, -0.4], [r1, h]]) { const a = (k / sides) * TAU; this.pos.push(Math.cos(a) * r, y, Math.sin(a) * r); this.nor.push(Math.cos(a), 0, Math.sin(a)); this.uv.push(2, 0); this.shade.push(y > 0 ? 0.5 : 1); }
    for (let k = 0; k < sides; k++) { const i = base + k * 2; this.idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2); }
  }
  build(): BufferGeometry {
    const g = new BufferGeometry();
    for (const [name, list, n] of [['position', this.pos, 3], ['normal', this.nor, 3], ['uv', this.uv, 2], ['shade', this.shade, 1]] as const) g.setAttribute(name, new BufferAttribute(new Float32Array(list), n));
    g.setIndex(this.idx);
    return g;
  }
}

const Y = new Vector3(0, 1, 0), clampShade = (v: number) => Math.min(1.1, Math.max(0.28, v));
const facing = (a: number) => new Vector3(Math.cos(a), 0, Math.sin(a));

/** Boughs of a broad crown: x, y, z, radius. Uneven on purpose, so that no side looks like another. */
const BOUGHS = [[0.2, 6.3, -0.1, 1.35], [1.55, 5.1, 0.5, 1.3], [-1.45, 5.5, -0.5, 1.25], [0.3, 4.6, -1.6, 1.2], [-0.6, 4.3, 1.5, 1.2], [1.5, 3.7, -0.9, 0.85], [-1.9, 3.9, 0.6, 0.85]];

/** A broad crown made of leafy clumps, 8 m tall. Fewer and larger clumps for trees further off. */
export function broadTree(perBough: number, size: number): BufferGeometry {
  const c = new Cards(), random = rng(31), heart = new Vector3(0, 4.6, 0), near = perBough > 5;
  c.trunk(0.22, 0.08, 5, near ? 7 : 4);
  for (const [x, y, z, r] of BOUGHS) {
    const centre = new Vector3(x, y, z), out = (p: Vector3) => p.clone().sub(centre).multiplyScalar(0.7).add(p.clone().sub(heart).multiplyScalar(0.35)).add(new Vector3(0, 0.45, 0)).normalize();
    for (let k = 0; k < perBough; k++) {
      const h = 1 - (2 * (k + 0.5)) / perBough, a = k * 2.39996 + x * 3, ring = Math.sqrt(1 - h * h), d = r * 0.68 * (0.75 + random() * 0.5);
      const at = new Vector3(x + Math.cos(a) * ring * d, y + h * d * 0.8, z + Math.sin(a) * ring * d), n = out(at);
      const right = new Vector3().crossVectors(Math.abs(n.y) > 0.9 ? new Vector3(1, 0, 0) : Y, n.clone().add(facing(random() * TAU).multiplyScalar(0.7))).normalize(), up = new Vector3().crossVectors(n, right).normalize(), s = size * (r / 1.2) * (0.8 + random() * 0.45);
      c.card(CLUMP, at.clone().addScaledVector(up, -s / 2), right.multiplyScalar(s), up.multiplyScalar(s), out, (p) => clampShade(0.34 + (p.distanceTo(centre) / r) * 0.28 + (p.y - y) * 0.2 + (p.y - heart.y) * 0.07));
    }
  }
  return c.build();
}

/** A spruce: whorls of drooping branches round a straight stem, 10.5 m tall. */
export function firTree(whorls: number, perWhorl: number): BufferGeometry {
  const c = new Cards(), random = rng(53), top = 10.5;
  c.trunk(0.19, 0.03, top - 0.6, perWhorl > 5 ? 6 : 4);
  for (let w = 0; w < whorls; w++) {
    const t = w / whorls, y = 1.3 + t ** 0.92 * (top - 2), reach = 2.7 * (1 - t) ** 0.85 + 0.45;
    for (let k = 0; k < perWhorl; k++) {
      const a = (k / perWhorl) * TAU + w * 1.1 + random() * 0.3, dir = facing(a), out = dir.clone().setY(-0.34 + t * 0.55).normalize(), l = reach * (0.88 + random() * 0.24);
      const side = new Vector3(-dir.z, (random() - 0.5) * 0.5, dir.x).normalize();
      c.card(BRANCH, new Vector3(0, y + 0.35, 0), side.multiplyScalar(l * (perWhorl > 5 ? 1.25 : 1.6)), out.multiplyScalar(l), (p) => new Vector3(p.x, 0.55 + Math.hypot(p.x, p.z) * 0.25, p.z).normalize(), (p) => clampShade(0.32 + (Math.hypot(p.x, p.z) / reach) * 0.55 + t * 0.2));
    }
  }
  for (const a of [0, Math.PI / 2]) c.card(BRANCH, new Vector3(0, top - 1.5, 0), facing(a).multiplyScalar(0.8), new Vector3(0, 1.7, 0), () => new Vector3(0, 0.8, 0.6), () => 1);
  return c.build();
}

/** Two crossed pictures: enough where only the outline is seen. */
export function farTree(kind: 'broad' | 'fir'): BufferGeometry {
  const c = new Cards(), [w, h] = kind === 'broad' ? [6.6, 7.9] : [6.6, 10.9];
  for (const a of [0.3, 0.3 + Math.PI / 2]) c.card(kind === 'broad' ? BROAD : FIR, new Vector3(0, -0.3, 0), facing(a).multiplyScalar(w), new Vector3(0, h, 0), (p) => new Vector3(p.x * 0.3, 0.7, p.z * 0.3).normalize(), (p) => 0.62 + (p.y / h) * 0.3);
  return c.build();
}

/** A tall fan of fronds on a thin, slightly bent trunk: the palms along a promenade, 11 m. */
export function palm(): BufferGeometry {
  const c = new Cards(), random = rng(64), top = new Vector3(0, 10.2, 0);
  c.trunk(0.2, 0.13, top.y, 7);
  for (let k = 0; k < 19; k++) {
    const d = facing(k * 2.39996), lift = 0.95 - (k / 19) * 1.35, side = new Vector3(-d.z, 0, d.x), l = 1.45 + random() * 0.25;
    // Each frond is a strip of two pictures, the outer one hanging.
    const a = d.clone().multiplyScalar(Math.cos(lift)).setY(Math.sin(lift)).multiplyScalar(l), b = d.clone().multiplyScalar(Math.cos(lift - 0.8)).setY(Math.sin(lift - 0.8)).multiplyScalar(l);
    c.strip(FROND, [top.clone(), top.clone().add(a), top.clone().add(a).add(b)], side.multiplyScalar(1.15), (p) => new Vector3(p.x - top.x, 1.1, p.z - top.z).normalize(), () => 0.95 - (k / 19) * 0.5);
  }
  return c.build();
}

/** A knee-high shrub. */
export function shrub(): BufferGeometry {
  const c = new Cards(), random = rng(9);
  for (let k = 0; k < 7; k++) { const a = (k / 7) * TAU, d = facing(a), at = d.clone().multiplyScalar(k ? 0.42 : 0).setY(-0.35); c.card(CLUMP, at, facing(a + Math.PI / 2 + random() * 0.6).multiplyScalar(1.5), new Vector3(d.x * 0.3, 1.35, d.z * 0.3), (p) => new Vector3(p.x, 0.9, p.z).normalize(), (p) => clampShade(0.35 + p.y * 0.6)); }
  return c.build();
}

/** Three crossed tufts of grass; lit like the ground they stand on. */
export function grassTuft(): BufferGeometry {
  const c = new Cards();
  for (let k = 0; k < 3; k++) c.card(GRASS, facing((k / 3) * TAU).multiplyScalar(0.12).setY(-0.06), facing((k / 3) * Math.PI).multiplyScalar(1.15), new Vector3(0, 0.5, 0), () => Y.clone(), (p) => 0.45 + p.y * 1.1);
  return c.build();
}
