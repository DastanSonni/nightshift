import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Mesh, MeshBasicMaterial, Vector3 } from 'three';

const QUADS = 1600;

/** Ring buffer of short quads; new rubber replaces the oldest. */
export class SkidMarks {
  readonly mesh: Mesh;
  private readonly pos = new Float32Array(QUADS * 12);
  private readonly col = new Float32Array(QUADS * 16);
  private next = 0;
  private readonly last = new Map<number, { l: Vector3; r: Vector3; at: Vector3; a: number; on: boolean }>();
  private readonly side = new Vector3();
  private readonly l = new Vector3();
  private readonly r = new Vector3();

  constructor() {
    const g = new BufferGeometry(), idx = new Uint32Array(QUADS * 6);
    for (let i = 0; i < QUADS; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2], i * 6);
    g.setAttribute('position', new BufferAttribute(this.pos, 3).setUsage(DynamicDrawUsage));
    g.setAttribute('color', new BufferAttribute(this.col, 4).setUsage(DynamicDrawUsage));
    const across = new Float32Array(QUADS * 4).map((_, i) => i % 2);
    g.setAttribute('across', new BufferAttribute(across, 1));
    g.setIndex(new BufferAttribute(idx, 1));
    const rubber = new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: 2, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    // Shoulders of the tread press hardest; the edges are soft and the grooves show through.
    rubber.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float across; varying float vX;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvX = across;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vX;')
        .replace('#include <color_fragment>', '#include <color_fragment>\nfloat e = abs(vX - .5) * 2., w = fwidth(vX);\ndiffuseColor.a *= smoothstep(1., .82, e) * mix(1., .72 + .28 * smoothstep(.3, .75, e) - .22 * step(.5, fract(vX * 5.)), smoothstep(.16, .05, w));');
    };
    this.mesh = new Mesh(g, rubber);
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(1);
    this.mesh.renderOrder = 1;
  }

  /** @param key unique per tyre */
  lay(key: number, p: Vector3, normal: Vector3, width: number, strength: number): void {
    let prev = this.last.get(key);
    if (strength < 0.12) { if (prev) prev.on = false; return; }
    if (!prev) this.last.set(key, (prev = { l: new Vector3(), r: new Vector3(), at: new Vector3(), a: 0, on: false }));
    const d2 = prev.on ? prev.at.distanceToSquared(p) : Infinity;
    if (d2 < 0.09) return;
    if (d2 > 25) { prev.at.copy(p); prev.a = 0; prev.on = true; return; }
    const { side, l, r } = this;
    side.copy(p).sub(prev.at).cross(normal).normalize().multiplyScalar(width / 2);
    l.copy(p).sub(side).addScaledVector(normal, 0.018); r.copy(p).add(side).addScaledVector(normal, 0.018);
    if (prev.a === 0) { prev.l.copy(prev.at).sub(side).addScaledVector(normal, 0.018); prev.r.copy(prev.at).add(side).addScaledVector(normal, 0.018); }
    const i = this.next, a = Math.min(0.9, strength * 0.95), { pos, col } = this;
    this.next = (i + 1) % QUADS;
    prev.l.toArray(pos, i * 12); prev.r.toArray(pos, i * 12 + 3); l.toArray(pos, i * 12 + 6); r.toArray(pos, i * 12 + 9);
    for (let k = 0; k < 4; k++) { const c = i * 16 + k * 4; col[c] = col[c + 1] = 0.008; col[c + 2] = 0.01; col[c + 3] = k < 2 ? prev.a : a; }
    // Send only the new quad: rewriting the whole buffer makes the driver wait for the frame that is still using it.
    this.send('position', i, 12);
    this.send('color', i, 16);
    prev.l.copy(l); prev.r.copy(r); prev.at.copy(p); prev.a = a;
  }

  private send(name: string, quad: number, size: number): void {
    const at = this.mesh.geometry.getAttribute(name) as BufferAttribute;
    at.addUpdateRange(quad * size, size);
    at.needsUpdate = true;
  }

  lift(key: number): void { const prev = this.last.get(key); if (prev) prev.on = false; }

  clear(): void {
    this.last.clear();
    this.col.fill(0);
    this.mesh.geometry.getAttribute('color').needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as MeshBasicMaterial).dispose();
  }
}
