import { AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, Color, DynamicDrawUsage, NormalBlending, Points, ShaderMaterial, Vector3 } from 'three';

interface Style { size: number; grow: number; life: number; gravity: number; drag: number; additive: boolean; alpha: number }

/** Fixed-size pool drawn as one Points object; the oldest particle is recycled when it is full. */
export class ParticlePool {
  readonly points: Points;
  private readonly pos: Float32Array;
  private readonly look: Float32Array;
  private readonly tint: Float32Array;
  private readonly vel: Float32Array;
  private readonly age: Float32Array;
  private readonly scale: Float32Array;
  private next = 0;
  private readonly uniforms: { map: { value: CanvasTexture }; uHeight: { value: number } };

  constructor(private readonly count: number, private readonly style: Style, sprite: CanvasTexture) {
    this.pos = new Float32Array(count * 3);
    this.vel = new Float32Array(count * 3);
    this.look = new Float32Array(count * 2);
    this.tint = new Float32Array(count * 3);
    this.age = new Float32Array(count).fill(9);
    this.scale = new Float32Array(count).fill(1);
    const g = new BufferGeometry();
    for (const [name, arr, n] of [['position', this.pos, 3], ['look', this.look, 2], ['tint', this.tint, 3]] as const) {
      g.setAttribute(name, new BufferAttribute(arr, n).setUsage(DynamicDrawUsage));
    }
    this.uniforms = { map: { value: sprite }, uHeight: { value: 720 } };
    this.points = new Points(g, new ShaderMaterial({
      transparent: true, depthWrite: false, blending: style.additive ? AdditiveBlending : NormalBlending, uniforms: this.uniforms,
      vertexShader: `attribute vec2 look; attribute vec3 tint; uniform float uHeight; varying float vA; varying vec3 vC;
        void main(){ vec4 m = modelViewMatrix * vec4(position, 1.); vA = look.y; vC = tint; gl_Position = projectionMatrix * m;
        gl_PointSize = min(look.x * projectionMatrix[1][1] * uHeight * .5 / max(-m.z, .3), 420.); vA *= smoothstep(.4, 2.2, -m.z); if (look.y <= 0.) gl_Position = vec4(2., 2., 2., 1.); }`,
      fragmentShader: 'uniform sampler2D map; varying float vA; varying vec3 vC; void main(){ float a = texture2D(map, gl_PointCoord).a * vA; gl_FragColor = vec4(vC, a); }',
    }));
    this.points.frustumCulled = false;
    this.points.layers.set(1);
    this.points.renderOrder = 5;
  }

  emit(p: Vector3, vx: number, vy: number, vz: number, color: Color, scale = 1): void {
    const i = this.next, k = i * 3;
    this.next = (i + 1) % this.count;
    this.pos.set([p.x, p.y, p.z], k);
    this.vel.set([vx, vy, vz], k);
    this.tint.set([color.r, color.g, color.b], k);
    this.age[i] = 0;
    this.scale[i] = scale;
  }

  update(dt: number, drawHeight: number): void {
    const { style: s, pos, vel, look, age } = this, drag = Math.exp(-s.drag * dt);
    this.uniforms.uHeight.value = drawHeight;
    for (let i = 0; i < this.count; i++) {
      if (age[i] >= 1) { look[i * 2 + 1] = 0; continue; }
      age[i] += dt / s.life;
      const k = i * 3, t = Math.min(age[i], 1);
      vel[k] *= drag; vel[k + 2] *= drag;
      vel[k + 1] = vel[k + 1] * drag - s.gravity * dt;
      pos[k] += vel[k] * dt; pos[k + 1] += vel[k + 1] * dt; pos[k + 2] += vel[k + 2] * dt;
      look[i * 2] = (s.size + s.grow * Math.sqrt(t)) * this.scale[i];
      look[i * 2 + 1] = s.alpha * Math.min(1, t * 9) * (1 - t) ** 1.4;
    }
    for (const n of ['position', 'look', 'tint']) this.points.geometry.getAttribute(n).needsUpdate = true;
  }

  clear(): void { this.age.fill(9); }

  dispose(): void {
    this.points.removeFromParent();
    this.points.geometry.dispose();
    this.uniforms.map.value.dispose();
    (this.points.material as ShaderMaterial).dispose();
  }
}

export function puffSprite(soft: boolean): CanvasTexture {
  const c = document.createElement('canvas'), n = 96;
  c.width = c.height = n;
  const g = c.getContext('2d')!;
  const blob = (x: number, y: number, r: number, a: number) => {
    const q = g.createRadialGradient(x, y, 0, x, y, r);
    q.addColorStop(0, `rgba(255,255,255,${a})`); q.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = q; g.fillRect(0, 0, n, n);
  };
  if (soft) for (let i = 0; i < 9; i++) blob(48 + Math.cos(i * 2.4) * 17, 48 + Math.sin(i * 2.4) * 17, 27, 0.3);
  else blob(48, 48, 44, 1);
  return new CanvasTexture(c);
}
