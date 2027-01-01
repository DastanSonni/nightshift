import type { CarDims, CarId } from '../../core/types';
import { madeBody } from '../made';
import { DESIGNS } from './designs';
import { SedanBody } from './SedanBody';

/** Grid size of the body mesh, m. */
const CELL = { player: 0.06, rival: 0.105, far: 0.19 };
const built = new Map<string, SedanBody>();

function body(id: CarId, dims: CarDims, level: keyof typeof CELL): SedanBody {
  const key = `${id}:${level}`;
  let b = built.get(key);
  if (!b) built.set(key, (b = new SedanBody(DESIGNS[id]!, dims, CELL[level], level === 'player' ? madeBody(id) : undefined)));
  return b;
}

/** Carving a body takes a moment, so each is made once per level of detail. Callers copy the geometry they change. */
export const sedanBody = (id: CarId, dims: CarDims, level: keyof typeof CELL): SedanBody => body(id, dims, level).finish();

/** Carve the player's body with a breath after every step, so that a picture already on screen keeps moving. Gives up once it is no longer `wanted`; what is done stays done. */
export async function carveBody(id: CarId, dims: CarDims, wanted: () => boolean): Promise<void> {
  const b = body(id, dims, 'player');
  while (wanted() && !b.work.next().done) await new Promise((r) => setTimeout(r));
}
export const bodyCarved = (id: CarId): boolean => !!built.get(`${id}:player`)?.parts;
