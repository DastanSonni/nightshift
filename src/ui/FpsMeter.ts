import type { SceneManager } from '../core/SceneManager';
import { h } from './dom';

/** Frame rate in the corner, refreshed twice a second. */
export class FpsMeter {
  readonly el = h('div', { class: 'fps', hidden: true, 'aria-hidden': 'true' });
  private on = false;
  private frames = 0;
  private time = 0;
  private worst = 0;

  show(on: boolean): void { this.on = on; this.el.hidden = !on; }

  frame(raw: number, stage: SceneManager): void {
    if (!this.on) return;
    this.frames++;
    this.time += raw;
    this.worst = Math.max(this.worst, raw);
    if (this.time < 0.5) return;
    const pixelRatio = stage.renderer.getPixelRatio();
    this.el.textContent = `${Math.round(this.frames / this.time)} FPS   slowest ${Math.round(this.worst * 1000)} ms   ${Math.round(innerWidth * pixelRatio)}×${Math.round(innerHeight * pixelRatio)}   ${stage.quality}`;
    this.frames = this.time = this.worst = 0;
  }
}
