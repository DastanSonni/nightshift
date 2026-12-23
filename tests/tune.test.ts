import { it } from 'vitest';
import { CAR_ORDER } from '../src/data/cars';
import { initPhysics } from '../src/vehicle/PhysicsWorld';
import { flatCar } from './helpers';
const deg = (r: number) => (r * 57.3).toFixed(0);
it('report', async () => {
  await initPhysics();
  for (const id of CAR_ORDER) {
    const a = flatCar(id);
    a.run(1);
    let out = `${id} rest y=${a.car.position.y.toFixed(3)} v=${a.car.speed.toFixed(3)} | `;
    let t100 = 0, t200 = 0;
    a.run(45, { throttle: 1 }, (t) => { if (!t100 && a.car.kmh > 100) t100 = t; if (!t200 && a.car.kmh > 200) t200 = t; });
    out += `0-100 ${t100.toFixed(1)} 0-200 ${t200.toFixed(1)} top ${a.car.kmh.toFixed(0)} g${a.car.gear} up=${a.car.up.y.toFixed(2)}`;
    const b = flatCar(id); b.run(0.5); b.car.teleport(0, 0.02, 0, 0, 28); const z0 = b.car.position.z;
    let tt = 0; b.run(8, { brake: 1 }, (t) => { if (!tt && b.car.speed < 0.5) { tt = t; } });
    out += ` | 100-0 ${tt.toFixed(1)}s`;
    void z0;
    for (const v of [20, 40]) {
      const c = flatCar(id); c.run(0.5); c.car.teleport(0, 0.02, 0, 0, v);
      c.run(3, { throttle: 0.5, steer: 1 });
      out += ` | corner@${v}: v=${c.car.planarSpeed.toFixed(0)} yaw=${c.car.yawRate.toFixed(2)} g=${(c.car.planarSpeed * Math.abs(c.car.yawRate) / 9.81).toFixed(2)} slip=${deg(c.car.slipAngle)} up=${c.car.up.y.toFixed(2)}`;
    }
    out += '\n   drift: ';
    const d = flatCar(id); d.run(0.5); d.car.teleport(0, 0.02, 0, 0, 24);
    d.run(0.45, { throttle: 1, steer: 1, handbrake: true });
    out += `kick ${deg(d.car.slipAngle)}/${d.car.planarSpeed.toFixed(0)}`;
    for (let i = 0; i < 4; i++) { d.run(0.75, { throttle: 1, steer: 0.6 }); out += ` ${deg(d.car.slipAngle)}/${d.car.planarSpeed.toFixed(0)}/yaw${d.car.yawRate.toFixed(1)}`; }
    d.run(0.8, { throttle: 1, steer: 1 }); out += ` full ${deg(d.car.slipAngle)}/${d.car.planarSpeed.toFixed(0)}`;
    d.run(0.8, { throttle: 1, steer: -1 }); out += ` counter ${deg(d.car.slipAngle)}/${d.car.planarSpeed.toFixed(0)}`;
    d.run(1.2, { throttle: 0.3, steer: 0 }); out += ` release ${deg(d.car.slipAngle)}/${d.car.planarSpeed.toFixed(0)}`;
    const e = flatCar(id); e.run(0.5); e.car.teleport(0, 0.02, 0, 0, 24);
    e.run(0.45, { throttle: 1, steer: 1, handbrake: true }); e.run(1.5, {}); out += ` | lift ${deg(e.car.slipAngle)}/${e.car.planarSpeed.toFixed(0)}`;
    console.log(out);
  }
});
