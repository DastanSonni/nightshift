import { BoxGeometry, Color, ConeGeometry, CylinderGeometry, Group, MeshBasicMaterial, MeshStandardMaterial, RingGeometry } from 'three';
import { merge, place } from '../vehicle/geometry';
import type { SolidBox } from '../vehicle/PhysicsWorld';
import type { Scenery } from './scenery';
import { instances, type InstanceSpec, type TrackBuilder } from './TrackBuilder';

/** The drift pad: flat tarmac with painted circles and cones to judge a slide against, lit from masts round the edge. */
export function pad(b: TrackBuilder): Scenery {
  const group = new Group(), solids: SolidBox[] = [], cones: InstanceSpec[] = [], masts: InstanceSpec[] = [];
  b.road(); b.ground('yard', 1800); b.streetLamps('yard');
  // Circles of 20, 30, 40 and 60 m: the corners a slide has to follow on the real tracks.
  const paint = new MeshBasicMaterial({ color: new Color(0.3, 0.31, 0.3) }), rings = [20, 30, 40, 60].map((r) => new RingGeometry(r - 0.09, r + 0.09, 96).rotateX(-Math.PI / 2).translate(0, -0.03, 0));
  group.add(instances(merge(rings), paint, [-180, 0, 180].flatMap((x) => [-150, 30].map((z) => ({ x, y: 0, z })))));
  for (let x = -300; x <= 300; x += 30) for (let z = -300; z <= 300; z += 30) cones.push({ x, y: -0.05, z });
  group.add(instances(merge([new ConeGeometry(0.15, 0.55, 12).translate(0, 0.29, 0), new BoxGeometry(0.4, 0.04, 0.4).translate(0, 0.02, 0)]), new MeshStandardMaterial({ color: 0xff5a1e, roughness: 0.6, emissive: 0x6a1c00 }), cones));
  for (const [x, z] of [[-340, -340], [0, -350], [340, -340], [350, 0], [340, 340], [0, 350], [-340, 340], [-350, 0]]) {
    masts.push({ x, y: 0, z, yaw: Math.atan2(-x, -z) });
    solids.push({ x, y: 9, z, hx: 0.5, hy: 9, hz: 0.5, yaw: 0 });
  }
  group.add(
    instances(new CylinderGeometry(0.2, 0.34, 24, 10).translate(0, 12, 0), new MeshStandardMaterial({ color: 0x3b4048, roughness: 0.5, metalness: 0.6 }), masts),
    instances(merge([-1.5, 0, 1.5].map((x) => place(new BoxGeometry(1.2, 0.8, 0.2), x, 24, 0.3))), new MeshBasicMaterial({ color: new Color(b.path.def.lampColor).multiplyScalar(6) }), masts),
  );
  return { group, solids, update: () => undefined };
}
