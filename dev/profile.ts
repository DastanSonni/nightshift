// Development only: time and size of each sedan body, in Node.
import { CARS } from '../src/data/cars';
import type { CarId } from '../src/core/types';
import { DESIGNS } from '../src/vehicle/sedan/designs';
import { SedanBody } from '../src/vehicle/sedan/SedanBody';
for (const id of Object.keys(DESIGNS) as CarId[]) for (const cell of [0.048, 0.075]) {
  const t = performance.now(), b = new SedanBody(DESIGNS[id]!, CARS[id].dims, cell).finish(), ms = performance.now() - t;
  console.log(id, cell, `${ms.toFixed(0)} ms`, Object.entries(b.parts).map(([k, g]) => `${k} ${g ? Math.round(g.index!.count / 3) : 0}`).join(', '));
}
