import { Object3D, PerspectiveCamera } from 'three';
import { beforeAll, expect, it } from 'vitest';
import { CameraController } from '../src/core/CameraController';
import { CARS } from '../src/data/cars';
import { TRACKS } from '../src/data/tracks';
import { TrackPath } from '../src/track/TrackPath';
import type { Vehicle } from '../src/vehicle/Vehicle';
import type { VehicleModel } from '../src/vehicle/VehicleModel';
import { FIXED_DT, initPhysics } from '../src/vehicle/PhysicsWorld';
import { flatCar } from './helpers';

beforeAll(() => initPhysics());

it('chase camera shows where a sliding car is going and does not close in on it', () => {
  const { car, run } = flatCar('kaze'), lens = new PerspectiveCamera(62, 16 / 9), camera = new CameraController(lens), root = new Object3D();
  // A track without tunnels, so nothing but the car moves the camera.
  const path = new TrackPath({ ...TRACKS.industrial, tunnels: [] });
  const vehicle = { physics: car, spec: CARS.kaze.spec, nitro: { active: false }, road: { s: 0 } } as unknown as Vehicle;
  const film = () => {
    root.position.copy(car.position);
    root.quaternion.copy(car.rotation);
    camera.update(FIXED_DT, vehicle, { root } as unknown as VehicleModel, -10, false, path);
  };
  const distance = () => Math.hypot(lens.position.x - car.position.x, lens.position.z - car.position.z);
  camera.shakeEnabled = false;
  run(0.4);
  car.teleport(0, 0.02, 0, 0, 32);
  camera.snap(0);
  run(1.5, { throttle: 0.4 }, film);
  const before = distance();
  run(0.3, { throttle: 1, steer: 1, handbrake: true }, film);
  run(0.5, { throttle: 1, steer: 1 }, film);
  expect(Math.abs(car.slipAngle)).toBeGreaterThan(0.45);

  expect(distance()).toBeGreaterThan(before - 0.1);
  const view = lens.getWorldDirection(root.position.clone()), course = Math.atan2(car.velocity.x, car.velocity.z), aim = Math.atan2(view.x, view.z);
  const off = Math.abs(Math.atan2(Math.sin(course - aim), Math.cos(course - aim)));
  expect(off).toBeLessThan(Math.abs(car.slipAngle) * 0.65);
});
