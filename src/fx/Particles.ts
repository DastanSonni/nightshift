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
  private readonly sent: BufferAttribute[];
  private next = 0;
  private readonly uniforms: { map: { value: CanvasTexture }; uHeight: { value: number } };

  constructor(private readonly count: number, private readonly style: Style, sprite: CanvasTexture) {
    this.pos = new Float32Array(count * 3);
    this.vel = new Float32Array(count * 3);
    this.look = new Float32Array(count * 3);
    this.tint = new Float32Array(count * 3);
    this.age = new Float32Array(count).fill(9);
    this.scale = new Float32Array(count).fill(1);
    const g = new BufferGeometry();
    for (const [name, arr, n] of [['position', this.pos, 3], ['look', this.look, 3], ['tint', this.tint, 3]] as const) {
      g.setAttribute(name, new BufferAttribute(arr, n).setUsage(DynamicDrawUsage));
    }
    this.sent = Object.values(g.attributes) as BufferAttribute[];
    this.uniforms = { map: { value: sprite }, uHeight: { value: 720 } };
    this.points = new Points(g, new ShaderMaterial({
      transparent: true, depthWrite: false, blending: style.additive ? AdditiveBlending : NormalBlending, uniforms: this.uniforms,
      vertexShader: `attribute vec3 look; attribute vec3 tint; uniform float uHeight; varying float vA; varying vec3 vC; varying vec2 vR;
        void main(){ vec4 m = modelViewMatrix * vec4(position, 1.); vA = look.y; vC = tint; vR = vec2(cos(look.z), sin(look.z)); gl_Position = projectionMatrix * m;
        // Sorted as if at its near side; a flat sprite would be cut in a straight line where it meets the road.
        vec4 front = projectionMatrix * vec4(m.xy, min(m.z + look.x * .5, -.2), 1.); gl_Position.z = front.z / front.w * gl_Position.w;
        gl_PointSize = min(look.x * projectionMatrix[1][1] * uHeight * .5 / max(-m.z, .3), 420.); vA *= smoothstep(.4, 2.2, -m.z); if (look.y <= 0.) gl_Position = vec4(2., 2., 2., 1.); }`,
      fragmentShader: 'uniform sampler2D map; varying float vA; varying vec3 vC; varying vec2 vR; void main(){ vec2 p = gl_PointCoord - .5; float a = texture2D(map, mat2(vR.x, vR.y, -vR.y, vR.x) * p + .5).a * vA; gl_FragColor = vec4(vC, a); }',
    }));
    this.points.frustumCulled = false;
    this.points.layers.set(1);
    this.points.renderOrder = 5;
  }

  emit(p: Vector3, vx: number, vy: number, vz: number, color: Color, scale = 1): void {
    const i = this.next, k = i * 3;
    this.next = (i + 1) % this.count;
    const { pos, vel, tint } = this;
    pos[k] = p.x; pos[k + 1] = p.y; pos[k + 2] = p.z;
    vel[k] = vx; vel[k + 1] = vy; vel[k + 2] = vz;
    tint[k] = color.r; tint[k + 1] = color.g; tint[k + 2] = color.b;
    this.age[i] = 0;
    this.scale[i] = scale;
    this.look[k + 2] = this.style.additive ? 0 : Math.random() * 6.28;
  }

  update(dt: number, drawHeight: number): void {
    const { style: s, pos, vel, look, age } = this, drag = Math.exp(-s.drag * dt);
    this.uniforms.uHeight.value = drawHeight;
    let live = 0;
    for (let i = 0; i < this.count; i++) {
      if (age[i] >= 1) { look[i * 3 + 1] = 0; continue; }
      live++;
      age[i] += dt / s.life;
      const k = i * 3, t = Math.min(age[i], 1);
      vel[k] *= drag; vel[k + 2] *= drag;
      vel[k + 1] = vel[k + 1] * drag - s.gravity * dt;
      pos[k] += vel[k] * dt; pos[k + 1] += vel[k + 1] * dt; pos[k + 2] += vel[k + 2] * dt;
      look[k] = (s.size + s.grow * Math.sqrt(t)) * this.scale[i];
      look[k + 2] += (i % 2 ? 0.5 : -0.5) * dt;
      look[k + 1] = s.alpha * Math.min(1, t * 9) * (1 - t) ** 1.4;
    }
    // Nothing in the air, nothing to send.
    this.points.visible = live > 0;
    if (live) for (const a of this.sent) a.needsUpdate = true;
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
  // Uneven lumps, so that turning each puff makes it look like a different one.
  if (soft) for (let i = 0; i < 16; i++) { const r = 6 + ((i * 7) % 16) * 1.35; blob(48 + Math.cos(i * 2.4) * r, 48 + Math.sin(i * 2.4) * r, 11 + ((i * 5) % 9) * 1.4, 0.16 + ((i * 3) % 5) * 0.05); }
  else blob(48, 48, 44, 1);
  return new CanvasTexture(c);
}
