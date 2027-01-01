import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { TRACK_ORDER, TRACKS } from '../src/data/tracks';
import { Terrain } from '../src/track/Terrain';
import { TrackPath } from '../src/track/TrackPath';
import { keepInTunnel } from '../src/core/CameraController';

describe.each(TRACK_ORDER)('track %s', (id) => {
  const path = new TrackPath(TRACKS[id]);
  let maxK = 0, maxSlope = 0;
  for (let i = 0; i < path.count; i++) {
    maxK = Math.max(maxK, Math.abs(path.curvature[i]));
    maxSlope = Math.max(maxSlope, Math.abs(path.slope[i]));
  }

  it('has drivable corners and gradients', () => {
    console.log(id, 'length', path.length.toFixed(0), 'min radius', (1 / maxK).toFixed(1), 'max slope', maxSlope.toFixed(3));
    expect(path.length).toBeGreaterThan(1200);
    expect(1 / maxK).toBeGreaterThan(path.wall + 3);
    expect(maxSlope).toBeLessThan(0.2);
  });

  it('never runs into itself', () => {
    let min = Infinity;
    for (let i = 0; i < path.count; i++) {
      for (let j = i + 40; j < path.count; j++) {
        if (path.count - j + i < 40) continue;
        min = Math.min(min, Math.hypot(path.px[i] - path.px[j], path.pz[i] - path.pz[j]));
      }
    }
    expect(min).toBeGreaterThan(path.wall * 2 + 4);
  });

  it('projects points back to where they came from', () => {
    const p = { x: 0, y: 0, z: 0 }, out = { index: 0, s: 0, lat: 0, y: 0 };
    for (let s = 5; s < path.length; s += 41) {
      for (const lat of [-4, 0, 4]) {
        path.pointAt(s, lat, p);
        path.project(p.x, p.z, -1, out);
        expect(Math.abs(out.s - s)).toBeLessThan(1.2);
        expect(Math.abs(out.lat - lat)).toBeLessThan(0.25);
      }
    }
  });
});

it.each(TRACK_ORDER.filter((id) => !TRACKS[id].flat))('terrain stays below the tarmac on %s', (id) => {
  const path = new TrackPath(TRACKS[id]), terrain = new Terrain(path);
  const p = { x: 0, y: 0, z: 0 };
  let worst = -Infinity;
  for (let s = 0; s < path.length; s += 2) {
    for (const lat of [-path.wall, -3, 0, 3, path.wall]) {
      path.pointAt(s, lat, p);
      worst = Math.max(worst, terrain.heightAt(p.x, p.z) - p.y);
    }
  }
  expect(worst).toBeLessThan(0);
});

it('keeps the camera inside a tunnel, and leaves it alone elsewhere', () => {
  const path = new TrackPath(TRACKS.tokyo), at = path.length * 0.6, out = path.length * 0.2, p = new Vector3();
  path.pointAt(at, path.wall + 3, p);
  p.y += 9;
  keepInTunnel(path, at, p);
  const r = path.project(p.x, p.z, -1, { index: 0, s: 0, lat: 0, y: 0 });
  expect(Math.abs(r.lat)).toBeLessThan(path.wall);
  expect(p.y - r.y).toBeLessThan(5.3);
  path.pointAt(out, path.wall + 3, p);
  const before = p.clone();
  keepInTunnel(path, out, p);
  expect(p).toEqual(before);
});
