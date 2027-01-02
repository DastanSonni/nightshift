import { Color, Scene, Vector3 } from 'three';
import { clamp01, lerp } from '../core/math';
import type { QualityProfile } from '../data/quality';
import type { Simulation } from '../race/Simulation';
import { ParticlePool, puffSprite } from './Particles';
import { SkidMarks } from './SkidMarks';

/** Turns simulation state into smoke, spray, sparks, dust and rubber. */
export class VehicleEffects {
  private readonly smoke: ParticlePool;
  private readonly sparks: ParticlePool;
  private readonly marks = new SkidMarks();
  private readonly v = new Vector3();
  private readonly smokeColor = new Color(0x8b8d96);
  private readonly spray = new Color(0x4b566b);
  private readonly dust = new Color(0x4d4438);
  private readonly spark = new Color(0xffb14a).multiplyScalar(4);
  private readonly debt = new Map<number, number>();

  constructor(scene: Scene, q: QualityProfile, private readonly raining: boolean, smokeTint: string) {
    this.smoke = new ParticlePool(q.smoke, { size: 0.5, grow: 2.9, life: 1.5, gravity: -0.55, drag: 1.7, additive: false, alpha: 0.34 }, puffSprite(true));
    this.sparks = new ParticlePool(q.sparks, { size: 0.05, grow: 0, life: 0.55, gravity: 11, drag: 0.6, additive: true, alpha: 1 }, puffSprite(false));
    this.smokeColor.lerp(new Color(smokeTint), 0.3).multiplyScalar(0.7);
    scene.add(this.smoke.points, this.sparks.points, this.marks.mesh);
  }

  update(dt: number, sim: Simulation, drawHeight: number, focus: Vector3): void {
    sim.vehicles.forEach((car, c) => {
      const { physics } = car, speed = physics.planarSpeed, far = physics.position.distanceToSquared(focus) > 110 * 110;
      physics.wheels.forEach((w, i) => {
        const key = c * 4 + i;
        if (!w.grounded || far) { this.marks.lift(key); return; }
        this.marks.lay(key, w.contact, w.normal, car.def.dims.wheelWidth * 0.85, physics.mods.offroad ? 0 : w.slide * (this.raining ? 0.45 : 1));
        // Rain is staged around the player alone; rivals only raise water when they slide.
        const wetSpray = this.raining && car.isPlayer && speed > 14 ? clamp01(speed / 55) * 0.55 : 0, offroad = physics.mods.offroad && speed > 5;
        // Smoke comes from rubber dragged across the road: how far past its grip the tyre is, how hard it is pressed and how fast it moves.
        const press = clamp01(w.load / (car.spec.mass * 4)), drag = physics.driftAmount > 0.2 ? clamp01((speed * Math.sin(Math.min(Math.abs(physics.slipAngle), 1.5))) / 9) : clamp01(speed / 14) * 0.6;
        // Tyres spinning under a car that stands still: the thickest smoke of all.
        const burn = i > 1 && speed < 9 ? w.slide * (1 - speed / 9) : 0;
        const rate = burn * (this.raining ? 14 : 46) + (w.slide > 0.25 ? w.slide * press * (0.25 + 0.75 * drag) * (this.raining ? 20 : 42) * (i > 1 ? 1 : 0.35) : 0) + wetSpray * (i > 1 ? 20 : 0) + (offroad ? 16 : 0);
        let owed = (this.debt.get(key) ?? 0) + rate * dt;
        const color = offroad ? this.dust : w.slide > 0.35 && !this.raining ? this.smokeColor : this.spray;
        while (owed >= 1) {
          owed--;
          this.v.copy(w.contact);
          this.v.x += (Math.random() - 0.5) * 0.3; this.v.z += (Math.random() - 0.5) * 0.3; this.v.y += 0.12;
          const carry = lerp(0.18, 0.4, Math.random());
          this.smoke.emit(this.v, physics.velocity.x * carry + (Math.random() - 0.5) * 1.6, 0.5 + Math.random() * 0.9, physics.velocity.z * carry + (Math.random() - 0.5) * 1.6, color, color === this.spray ? 0.6 : 0.8 + Math.random() * 0.6);
        }
        this.debt.set(key, owed);
      });
    });
    for (const hit of sim.collisions.contacts) {
      const n = Math.min(26, Math.round(2 + hit.strength * 2.4)), { velocity } = hit.vehicle.physics;
      for (let i = 0; i < n; i++) {
        const k = 0.35 + Math.random() * 0.6;
        this.sparks.emit(hit.point, velocity.x * k + (Math.random() - 0.5) * 7, 1 + Math.random() * 4.5, velocity.z * k + (Math.random() - 0.5) * 7, this.spark, 0.7 + Math.random());
      }
    }
    sim.collisions.contacts.length = 0;
    this.smoke.update(dt, drawHeight);
    this.sparks.update(dt, drawHeight);
  }

  /** Wipe the road and the air, for jumps in a replay. */
  clear(): void {
    this.smoke.clear();
    this.sparks.clear();
    this.marks.clear();
    this.debt.clear();
  }

  dispose(): void {
    this.smoke.dispose();
    this.sparks.dispose();
    this.marks.dispose();
  }
}
