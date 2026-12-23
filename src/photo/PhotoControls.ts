import type { PhotoCamera } from './PhotoCamera';

const WALK: Record<string, [number, number, number]> = { KeyW: [0, 0, 1], KeyS: [0, 0, -1], KeyA: [-1, 0, 0], KeyD: [1, 0, 0], KeyQ: [0, -1, 0], KeyE: [0, 1, 0] };
/** Finger or mouse travel below this is a tap, px. */
const TAP = 8;

/**
 * Hands on the camera. Mouse: drag to circle, right-drag to move, wheel for distance.
 * Touch: one finger circles, two move and pinch. Keys walk. Gamepad: right stick, triggers, LB to move.
 */
export class PhotoControls {
  private readonly points = new Map<number, { x: number; y: number }>();
  private readonly keys = new Set<string>();
  private readonly off = new AbortController();
  private travel = 0;
  private panning = false;

  constructor(canvas: HTMLCanvasElement, private readonly camera: PhotoCamera, onTap: () => void) {
    const { signal } = this.off, { points, keys } = this;
    canvas.addEventListener('pointerdown', (e) => {
      if (!points.size) { this.travel = 0; this.panning = e.button === 2 || e.shiftKey; }
      points.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (points.size > 1) this.travel = TAP;
    }, { signal });
    canvas.addEventListener('pointermove', (e) => {
      const p = points.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y, other = [...points].find(([id]) => id !== e.pointerId)?.[1];
      this.travel += Math.hypot(dx, dy);
      if (other) {
        const before = Math.hypot(p.x - other.x, p.y - other.y), after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
        if (before > 20 && after > 20) camera.dolly(before / after);
        this.pan(dx / 2, dy / 2);
      } else if (this.panning) this.pan(dx, dy);
      else {
        // A long lens needs a lighter touch.
        const k = 0.006 * Math.min(1, camera.fov / 50);
        camera.orbit(-dx * k, dy * k);
      }
      p.x = e.clientX; p.y = e.clientY;
    }, { signal });
    for (const type of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(type, (e) => {
      if (points.delete(e.pointerId) && !points.size && this.travel < TAP && type === 'pointerup') onTap();
    }, { signal });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); camera.dolly(Math.exp(Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY), 100) * 0.0012)); }, { signal, passive: false });
    addEventListener('keydown', (e) => { if (WALK[e.code] && !e.ctrlKey && !e.metaKey && !e.altKey) keys.add(e.code); }, { signal });
    addEventListener('keyup', (e) => { keys.delete(e.code); }, { signal });
    addEventListener('blur', () => { keys.clear(); points.clear(); }, { signal });
  }

  private pan(dx: number, dy: number): void {
    const { camera } = this, metres = (2 * camera.distance * Math.tan((camera.fov * Math.PI) / 360)) / innerHeight;
    camera.move(-dx * metres, dy * metres, 0);
  }

  update(dt: number): void {
    const { camera } = this, step = dt * Math.max(3, camera.distance * 0.9);
    for (const k of this.keys) { const [x, y, z] = WALK[k]; camera.move(x * step, y * step, z * step); }
    const pad = navigator.getGamepads?.().find((p) => p?.connected && p.mapping === 'standard');
    if (!pad) return;
    const axis = (i: number) => { const v = pad.axes[i] ?? 0; return Math.abs(v) < 0.14 ? 0 : v; }, x = axis(2), y = axis(3);
    if (pad.buttons[4]?.pressed) camera.move(x * step, 0, -y * step);
    else if (pad.buttons[5]?.pressed) camera.move(x * step, -y * step, 0);
    else camera.orbit(x * dt * 2, y * dt * 1.4);
    const zoom = (pad.buttons[6]?.value ?? 0) - (pad.buttons[7]?.value ?? 0);
    if (Math.abs(zoom) > 0.05) camera.dolly(Math.exp(zoom * dt * 1.5));
  }

  dispose(): void { this.off.abort(); }
}
