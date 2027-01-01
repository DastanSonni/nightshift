import { LinearFilter, LinearMipmapLinearFilter, Matrix4, PerspectiveCamera, Plane, Vector3, Vector4, WebGLRenderTarget, RGBFormat, UnsignedInt101111Type } from 'three';
import type { Scene, WebGLRenderer } from 'three';

/** Ground drier than this shows nothing of the mirror worth drawing it for. */
export const DRY = 0.15;

/** Renders the scene mirrored in the road plane under the camera. Road shaders sample it by world position. */
export class WetReflection {
  readonly uniforms = { tMirror: { value: null as unknown }, uMirrorMatrix: { value: new Matrix4() }, uMirrorOn: { value: 0 } };
  private target: WebGLRenderTarget | null = null;
  private readonly cam = new PerspectiveCamera();
  private readonly plane = new Plane();
  private readonly clip = new Vector4();
  private readonly q = new Vector4();
  private readonly look = new Vector3();
  private readonly pos = new Vector3();
  private readonly tmp = new Vector3();
  private scale = 0;

  configure(scale: number, width: number, height: number): void {
    this.target?.dispose();
    this.target = null;
    this.scale = scale;
    this.uniforms.uMirrorOn.value = scale > 0 ? 1 : 0;
    if (scale <= 0) { this.uniforms.tMirror.value = null; return; }
    this.target = new WebGLRenderTarget(Math.max(64, Math.round(width * scale)), Math.max(64, Math.round(height * scale)), {
      type: UnsignedInt101111Type, format: RGBFormat, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter,
    });
    this.uniforms.tMirror.value = this.target.texture;
  }

  get enabled(): boolean { return this.scale > 0; }

  render(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, point: Vector3, normal: Vector3): void {
    if (!this.target) return;
    const { cam, plane, pos, look, tmp } = this;
    camera.updateMatrixWorld();
    pos.setFromMatrixPosition(camera.matrixWorld);
    tmp.copy(pos).sub(point);
    const dist = tmp.dot(normal);
    if (dist < 0.05) return;
    pos.addScaledVector(normal, -2 * dist);
    look.set(0, 0, -1).transformDirection(camera.matrixWorld);
    look.addScaledVector(normal, -2 * look.dot(normal));
    // Cars in a race keep a simple body on this layer just for the mirror.
    cam.layers.enable(2);
    cam.position.copy(pos);
    cam.up.set(0, 1, 0).transformDirection(camera.matrixWorld);
    cam.up.addScaledVector(normal, -2 * cam.up.dot(normal));
    cam.lookAt(look.add(pos));
    cam.near = camera.near;
    cam.far = Math.min(camera.far, 280);
    cam.projectionMatrix.copy(camera.projectionMatrix);
    cam.updateMatrixWorld();
    this.uniforms.uMirrorMatrix.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);

    // Clip everything under the road with an oblique near plane.
    plane.setFromNormalAndCoplanarPoint(normal, tmp.copy(point).addScaledVector(normal, -0.02)).applyMatrix4(cam.matrixWorldInverse);
    this.clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const e = cam.projectionMatrix.elements, { q, clip } = this;
    q.set((Math.sign(clip.x) + e[8]) / e[0], (Math.sign(clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    clip.multiplyScalar(2 / clip.dot(q));
    e[2] = clip.x; e[6] = clip.y; e[10] = clip.z + 1; e[14] = clip.w;

    const auto = renderer.shadowMap.autoUpdate, previous = renderer.getRenderTarget();
    renderer.shadowMap.autoUpdate = false;
    this.uniforms.uMirrorOn.value = 0;
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, cam);
    renderer.setRenderTarget(previous);
    renderer.shadowMap.autoUpdate = auto;
    this.uniforms.uMirrorOn.value = 1;
  }
}

/** Shader chunk shared by every surface that can be wet. */
export const MIRROR_GLSL = /* glsl */ `
  uniform sampler2D tMirror; uniform mat4 uMirrorMatrix; uniform float uMirrorOn;
  vec3 sampleMirror(vec3 wp, vec2 bump, float blur) {
    vec4 m = uMirrorMatrix * vec4(wp, 1.);
    vec2 uv = m.xy / m.w + bump;
    vec3 c = vec3(0.);
    // Rough wet tarmac smears highlights toward the viewer, so spread the samples vertically.
    for (int i = 0; i < 4; i++) {
      float o = (float(i) * 1.6 - 2.) * blur;
      c += min(texture2D(tMirror, uv - vec2(bump.y * .4, o * .055), blur * 3.2).rgb, vec3(2.2));
    }
    return c * .25;
  }`;
