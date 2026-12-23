import type { CarDef, CarId } from '../core/types';

export const CARS: Record<CarId, CarDef> = {
  hachi: {
    id: 'hachi', name: 'Hachi 86', kind: 'Compact drift car',
    blurb: 'Light, short and always sideways. Not much power, so carry your speed.',
    price: 0, repRequired: 0, defaultColor: '#e9ecf2',
    spec: {
      mass: 1020, enginePower: 150, torque: 215, maxSpeed: 208, acceleration: 0.86, brakePower: 10.5,
      steeringSensitivity: 1.15, grip: 1.12, driftFactor: 1.2, suspensionStiffness: 2.1, rideHeight: 0.15,
      rearDrive: 1, gears: 5, shiftTime: 0.2, idleRpm: 950, redline: 8200, nitroCapacity: 100, nitroPower: 1,
    },
    dims: { length: 4.12, width: 1.68, wheelbase: 2.42, axleOffset: 0.03, trackWidth: 1.44, wheelRadius: 0.305, wheelWidth: 0.21 },
    sound: { cylinders: 4, growl: 0.35, turbo: 0.15 },
  },
  kaze: {
    id: 'kaze', name: 'Kaze R', kind: 'Japanese sports coupe',
    blurb: 'Twin-turbo straight six. The all-rounder: quick, planted, and happy to slide when asked.',
    price: 0, repRequired: 0, defaultColor: '#1f4fd8',
    spec: {
      mass: 1390, enginePower: 245, torque: 420, maxSpeed: 246, acceleration: 0.78, brakePower: 11.2,
      steeringSensitivity: 1, grip: 1.2, driftFactor: 1, suspensionStiffness: 2.2, rideHeight: 0.14,
      rearDrive: 0.85, gears: 6, shiftTime: 0.17, idleRpm: 900, redline: 7800, nitroCapacity: 100, nitroPower: 1,
    },
    dims: { length: 4.46, width: 1.84, wheelbase: 2.6, axleOffset: 0.05, trackWidth: 1.56, wheelRadius: 0.33, wheelWidth: 0.26 },
    sound: { cylinders: 6, growl: 0.5, turbo: 0.7 },
  },
  brute: {
    id: 'brute', name: 'Brute 427', kind: 'American muscle car',
    blurb: 'Seven litres and no manners. Monstrous on the straights, heavy in the corners.',
    price: 32000, repRequired: 600, defaultColor: '#a3161f',
    spec: {
      mass: 1690, enginePower: 360, torque: 690, maxSpeed: 262, acceleration: 0.74, brakePower: 9.8,
      steeringSensitivity: 0.85, grip: 1.14, driftFactor: 1.12, suspensionStiffness: 1.75, rideHeight: 0.17,
      rearDrive: 1, gears: 5, shiftTime: 0.24, idleRpm: 750, redline: 6400, nitroCapacity: 110, nitroPower: 1.1,
    },
    dims: { length: 4.82, width: 1.94, wheelbase: 2.76, axleOffset: 0.1, trackWidth: 1.62, wheelRadius: 0.345, wheelWidth: 0.29 },
    sound: { cylinders: 8, growl: 1, turbo: 0 },
  },
  vanta: {
    id: 'vanta', name: 'Vanta GT', kind: 'Modern supercar',
    blurb: 'Mid-engined, all-wheel drive, glued down. The fastest thing on the night shift.',
    price: 96000, repRequired: 2000, defaultColor: '#f08a1c',
    spec: {
      mass: 1460, enginePower: 470, torque: 640, maxSpeed: 318, acceleration: 0.82, brakePower: 13,
      steeringSensitivity: 1.05, grip: 1.36, driftFactor: 0.82, suspensionStiffness: 2.7, rideHeight: 0.11,
      rearDrive: 0.65, gears: 7, shiftTime: 0.09, idleRpm: 1000, redline: 8800, nitroCapacity: 100, nitroPower: 1.15,
    },
    dims: { length: 4.56, width: 1.98, wheelbase: 2.68, axleOffset: 0, trackWidth: 1.68, wheelRadius: 0.345, wheelWidth: 0.3 },
    sound: { cylinders: 10, growl: 0.6, turbo: 0.3 },
  },
};

export const CAR_ORDER: CarId[] = ['hachi', 'kaze', 'brute', 'vanta'];
