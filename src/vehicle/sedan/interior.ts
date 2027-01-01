import { BoxGeometry, BufferGeometry, CapsuleGeometry, SphereGeometry, TorusGeometry, Vector3 } from 'three';
import { clean, merge, place } from '../geometry';
import type { SedanBody } from './SedanBody';

/** Least gap between a door card and the metal, m. */
const CLEARANCE = 0.08;

/** A cushion: a box with every edge blown round. */
const pad = (x: number, y: number, z: number, k = 0.35): BufferGeometry => {
  const g = clean(new SphereGeometry(0.5, 20, 14)), p = g.getAttribute('position'), sq = (v: number) => Math.sign(v) * Math.abs(v * 2) ** k * 0.5;
  for (let i = 0; i < p.count; i++) p.setXYZ(i, sq(p.getX(i)) * x, sq(p.getY(i)) * y, sq(p.getZ(i)) * z);
  g.computeVertexNormals();
  return g;
};

export function sedanInterior(body: SedanBody): { dark: BufferGeometry; seats: BufferGeometry; dials: BufferGeometry; wheel: Vector3 } {
  const { d, dims } = body, L = dims.length, W = dims.width / 2, s = body.surface, z0 = d.cabin.roof[1][0] * L, from = d.windows.from * L, belt = s.beltY(0), dark: BufferGeometry[] = [], seats: BufferGeometry[] = [];
  const dash = from + 0.12, front = from + 0.86, rear = Math.min(front + 0.86, d.windows.to * L + 0.12), inner = W * 0.755;
  // Dashboard: a long roll with a hood over the dials and a console running back.
  dark.push(place(pad(inner * 1.88, 0.2, 0.62, 0.45), 0, belt - 0.12, dash - 0.02), place(pad(0.44, 0.12, 0.24, 0.6), -W * 0.38, belt - 0.015, dash + 0.12));
  dark.push(place(new BoxGeometry(inner * 1.9, 0.03, rear - z0 + 0.35), 0, belt - 0.6, (z0 + rear) / 2 + 0.1), place(pad(0.24, 0.3, 1.15, 0.3), 0, belt - 0.45, dash + 0.62));
  // Door cards: they keep clear of the metal where a door is hollow, in pieces small enough to follow a dent.
  for (const e of [-1, 1]) {
    const card = place(clean(new BoxGeometry(0.07, 0.4, rear - from + 0.1, 1, 6, 28)), e * (inner + 0.02), belt - 0.24, (from + rear) / 2 + 0.05), at = card.getAttribute('position');
    for (let i = 0; i < at.count; i++) at.setX(i, at.getX(i) - e * Math.max(0, inner + 0.055 + CLEARANCE - s.cast('side', at.getZ(i), at.getY(i)).x));
    card.computeVertexNormals();
    dark.push(card);
  }
  dark.push(place(pad(inner * 1.7, 0.04, 0.4, 0.4), 0, belt + 0.01, rear + 0.24));
  // Under a low roof everyone sits closer to the floor.
  const sit = belt - Math.max(0, 0.47 - (d.cabin.roof[3][1] - belt));
  // Centre screen, air vents, gear lever and its knob.
  dark.push(place(pad(0.26, 0.15, 0.03, 0.3), 0, belt - 0.005, dash + 0.26, -0.3), place(new CapsuleGeometry(0.008, 0.1, 3, 8), 0, belt - 0.26, dash + 0.55, 0.2), place(new SphereGeometry(0.024, 12, 8), 0, belt - 0.2, dash + 0.56));
  for (const x of [-W * 0.62, -0.19, 0.19, W * 0.62]) dark.push(place(new TorusGeometry(0.036, 0.007, 6, 18), x, belt - 0.07, dash + 0.29, -0.2));
  const chair = (x: number, z: number) => {
    seats.push(place(pad(0.5, 0.15, 0.52), x, sit - 0.42, z - 0.2, -0.12), place(pad(0.48, 0.64, 0.15), x, sit - 0.12, z + 0.1, 0.24));
    for (const e of [-1, 1]) seats.push(place(pad(0.1, 0.5, 0.2, 0.55), x + e * 0.21, sit - 0.12, z + 0.05, 0.24));
    seats.push(place(pad(0.27, 0.17, 0.1, 0.5), x, sit + 0.27, z + 0.2, 0.2));
    dark.push(place(new CapsuleGeometry(0.01, 0.12, 3, 6), x - 0.06, sit + 0.18, z + 0.17), place(new CapsuleGeometry(0.01, 0.12, 3, 6), x + 0.06, sit + 0.18, z + 0.17));
  };
  chair(-W * 0.38, front); chair(W * 0.38, front);
  if (d.seats === 2) dark.push(place(pad(inner * 1.8, 0.62, 0.08, 0.3), 0, sit - 0.12, front + 0.34, 0.16));
  else seats.push(place(pad(inner * 1.62, 0.16, 0.5), 0, sit - 0.4, rear - 0.2, -0.1), place(pad(inner * 1.62, 0.58, 0.16), 0, sit - 0.14, rear + 0.1, 0.32));
  if (d.seats !== 2) for (const x of [-0.36, 0.36]) seats.push(place(pad(0.24, 0.13, 0.09, 0.5), x, sit + 0.17, rear + 0.21, 0.2));
  const wheel = new Vector3(-W * 0.38, belt - 0.08, dash + 0.36);
  const dials = [-0.1, 0, 0.1].map((x, i) => place(new TorusGeometry(i === 1 ? 0.045 : 0.034, 0.003, 6, 24, Math.PI * 1.5), wheel.x + x, belt - 0.015, dash + 0.245, -0.25, 0, -Math.PI / 4));
  // A lit map on the centre screen.
  dials.push(place(new BoxGeometry(0.2, 0.003, 0.002), 0, belt + 0.02, dash + 0.285, -0.3), place(new BoxGeometry(0.003, 0.08, 0.002), 0.04, belt - 0.005, dash + 0.282, -0.3), place(new BoxGeometry(0.09, 0.003, 0.002), -0.04, belt - 0.03, dash + 0.275, -0.3));
  return { dark: merge(dark), seats: merge(seats), dials: merge(dials), wheel };
}
