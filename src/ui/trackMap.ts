import type { TrackId } from '../core/types';
import { TRACKS } from '../data/tracks';
import { TrackPath } from '../track/TrackPath';
import { svg } from './dom';

export interface MapShape { d: string; box: [number, number, number, number]; length: number; start: [number, number, number, number]; climb: number }
const cache = new Map<TrackId, MapShape>();

export function mapShape(id: TrackId): MapShape {
  const hit = cache.get(id);
  if (hit) return hit;
  const p = new TrackPath(TRACKS[id]);
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, y1 = 0, d = '';
  for (let i = 0; i < p.count; i += 2) {
    x0 = Math.min(x0, p.px[i]); x1 = Math.max(x1, p.px[i]); z0 = Math.min(z0, p.pz[i]); z1 = Math.max(z1, p.pz[i]); y1 = Math.max(y1, p.py[i]);
    d += `${i ? 'L' : 'M'}${p.px[i].toFixed(1)} ${p.pz[i].toFixed(1)}`;
  }
  const m = 34, k = 26;
  const shape: MapShape = {
    d: `${d}Z`, box: [x0 - m, z0 - m, x1 - x0 + m * 2, z1 - z0 + m * 2], length: p.length, climb: y1,
    start: [p.px[0] - p.tz[0] * -k, p.pz[0] + p.tx[0] * -k, p.px[0] - p.tz[0] * k, p.pz[0] + p.tx[0] * k],
  };
  cache.set(id, shape);
  return shape;
}

export function trackMap(id: TrackId, stroke = 13): SVGElement {
  const s = mapShape(id), [a, b, c, e] = s.start;
  return svg(`<svg class="track-map" viewBox="${s.box.join(' ')}" aria-hidden="true"><path d="${s.d}" class="edge" stroke-width="${stroke * 1.9}"/><path d="${s.d}" class="line" stroke-width="${stroke}"/><line x1="${a}" y1="${b}" x2="${c}" y2="${e}" class="start" stroke-width="${stroke * 0.8}"/></svg>`);
}
