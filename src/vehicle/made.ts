import type { BufferGeometry, Mesh } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { CarId } from '../core/types';
import { clean } from './geometry';
import type { MadeBody } from './sedan/SedanBody';

// Bodies and wheels finished in Blender, see `tools/cars`.
const bodies = new Map<CarId, MadeBody>(), asked = new Map<CarId, Promise<void>>(), settled = new Set<CarId>(), rims: { rim: BufferGeometry; dark: BufferGeometry }[] = [];

export const madeBody = (id: CarId): MadeBody | undefined => bodies.get(id);
export const madeRim = (style: number): { rim: BufferGeometry; dark: BufferGeometry } | undefined => rims[style];

async function open(name: string): Promise<{ part: (name: string) => BufferGeometry; names: string[] }> {
  const { scene } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/${name}.glb`);
  const part = (part: string) => {
    const m = scene.getObjectByName(part) as Mesh | undefined;
    if (!m?.geometry) throw new Error(`${name}.glb has no ${part}`);
    return clean(m.geometry);
  };
  return { part, names: scene.children.map((c) => c.name) };
}

const missing = (e: unknown): void => console.warn('Car model not loaded', e);

/** Whether there is nothing left to wait for: the body has arrived, or it never will. */
export const bodySettled = (id: CarId): boolean => settled.has(id);

/** Load a body before the car is built for the player. If it fails to arrive the car is drawn from code instead, as rivals always are. */
export function loadBody(id: CarId): Promise<void> {
  let p = asked.get(id);
  if (!p) asked.set(id, (p = open(id).then(({ part, names }) => { bodies.set(id, { skin: part('skin'), gaps: part('gaps'), handles: part('handles'), wing: part('wing'), kit: new Map(names.filter((n) => n.includes('_')).map((n) => [n, part(n)])) }); }).catch(missing).finally(() => settled.add(id))));
  return p;
}

/** Load before the first car is built. */
export const loadWheels = (): Promise<void> => open('wheels').then(({ part }) => { rims.push(...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => ({ rim: part(`rim${i}`), dark: part(`dark${i}`) }))); }).catch(missing);
