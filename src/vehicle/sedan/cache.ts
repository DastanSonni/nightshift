import type { CarDims, CarId } from '../../core/types';
import { madeBody } from '../made';
import { DESIGNS } from './designs';
import { SedanBody } from './SedanBody';

/** Grid size of the body mesh, m. */
const CELL = { player: 0.06, rival: 0.105, far: 0.19 };
const built = new Map<string, SedanBody>();

/** Carving a body takes a moment, so each is made once per level of detail. Callers copy the geometry they change. */
export function sedanBody(id: CarId, dims: CarDims, level: keyof typeof CELL): SedanBody {
  const key = `${id}:${level}`;
  let b = built.get(key);
  if (!b) built.set(key, (b = new SedanBody(DESIGNS[id]!, dims, CELL[level], level === 'player' ? madeBody(id) : undefined)));
  return b;
}
