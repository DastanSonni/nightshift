import type { CarDef, CarId } from '../core/types';

export const CARS: Record<CarId, CarDef> = {
  hachi: {
    id: 'hachi', name: 'Hachi 86', kind: 'Compact drift car',
    blurb: 'Light, short and always sideways. Not much power, so carry your speed.',
    price: 0, repRequired: 0, defaultColor: '#e9ecf2',
    spec: {
      mass: 1020, enginePower: 150, torque: 215, maxSpeed: 208, acceleration: 0.86, brakePower: 10.5,
      steeringSensitivity: 1.15, grip: 1.12, suspensionStiffness: 2.1, rideHeight: 0.15,
      rearDrive: 1, gears: 5, shiftTime: 0.2, idleRpm: 950, redline: 8200, nitroCapacity: 100, nitroPower: 1,
      drift: { driftGrip: 0.9, rearGrip: 0.62, frontGrip: 1.04, handbrake: 1.0, angle: 0.7, countersteer: 1.2, rotationResistance: 0.85, recovery: 2.7 },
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
      steeringSensitivity: 1, grip: 1.2, suspensionStiffness: 2.2, rideHeight: 0.14,
      rearDrive: 0.85, gears: 6, shiftTime: 0.17, idleRpm: 900, redline: 7800, nitroCapacity: 100, nitroPower: 1,
      drift: { driftGrip: 0.93, rearGrip: 0.68, frontGrip: 1.04, handbrake: 0.95, angle: 0.61, countersteer: 1.05, rotationResistance: 1, recovery: 3.2 },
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
      steeringSensitivity: 0.85, grip: 1.14, suspensionStiffness: 1.75, rideHeight: 0.17,
      rearDrive: 1, gears: 5, shiftTime: 0.24, idleRpm: 750, redline: 6400, nitroCapacity: 110, nitroPower: 1.1,
      drift: { driftGrip: 0.84, rearGrip: 0.56, frontGrip: 0.98, handbrake: 1.15, angle: 0.68, countersteer: 0.85, rotationResistance: 1.3, recovery: 2.1 },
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
      steeringSensitivity: 1.05, grip: 1.36, suspensionStiffness: 2.7, rideHeight: 0.11,
      rearDrive: 0.65, gears: 7, shiftTime: 0.09, idleRpm: 1000, redline: 8800, nitroCapacity: 100, nitroPower: 1.15,
      drift: { driftGrip: 1.0, rearGrip: 0.8, frontGrip: 1.08, handbrake: 0.8, angle: 0.47, countersteer: 1.1, rotationResistance: 0.95, recovery: 4.4 },
    },
    dims: { length: 4.56, width: 1.98, wheelbase: 2.68, axleOffset: 0, trackWidth: 1.68, wheelRadius: 0.345, wheelWidth: 0.3 },
    sound: { cylinders: 10, growl: 0.6, turbo: 0.3 },
  },
  tsuki: {
    id: 'tsuki', name: 'Tsuki GT-4', kind: 'Japanese street sedan',
    blurb: 'Four doors, one turbo and a rear end that asks to be let go. Built for sliding between lamp posts.',
    price: 6000, repRequired: 0, defaultColor: '#b9c1cb', palette: ['#b9c1cb', '#1d2f5e', '#eeeae0'],
    spec: {
      mass: 1340, enginePower: 228, torque: 400, maxSpeed: 242, acceleration: 0.79, brakePower: 11,
      steeringSensitivity: 1.1, grip: 1.18, suspensionStiffness: 2.25, rideHeight: 0.14,
      rearDrive: 1, gears: 6, shiftTime: 0.17, idleRpm: 900, redline: 8000, nitroCapacity: 100, nitroPower: 1,
      drift: { driftGrip: 0.95, rearGrip: 0.62, frontGrip: 1.08, handbrake: 1.05, angle: 0.74, countersteer: 1.25, rotationResistance: 0.9, recovery: 2.8 },
    },
    dims: { length: 4.5, width: 1.8, wheelbase: 2.68, axleOffset: 0.0, trackWidth: 1.54, wheelRadius: 0.335, wheelWidth: 0.25 },
    sound: { cylinders: 6, growl: 0.45, turbo: 0.85 },
  },
  haneul: {
    id: 'haneul', name: 'Haneul GT', kind: 'Korean sport sedan',
    blurb: 'All-wheel drive, clean air and one unbroken line of light. Good at everything, bad at nothing.',
    price: 22000, repRequired: 250, defaultColor: '#7fc4e8', palette: ['#7fc4e8', '#c3c9d0', '#f4c51c'],
    spec: {
      mass: 1590, enginePower: 292, torque: 520, maxSpeed: 266, acceleration: 0.81, brakePower: 11.8,
      steeringSensitivity: 1.03, grip: 1.24, suspensionStiffness: 2.35, rideHeight: 0.13,
      rearDrive: 0.75, gears: 8, shiftTime: 0.11, idleRpm: 850, redline: 7000, nitroCapacity: 112, nitroPower: 1.05,
      drift: { driftGrip: 0.95, rearGrip: 0.73, frontGrip: 1.04, handbrake: 0.9, angle: 0.55, countersteer: 1.0, rotationResistance: 1.05, recovery: 3.6 },
    },
    dims: { length: 4.72, width: 1.88, wheelbase: 2.86, axleOffset: 0.02, trackWidth: 1.62, wheelRadius: 0.35, wheelWidth: 0.26 },
    sound: { cylinders: 6, growl: 0.4, turbo: 0.5 },
  },
  bison: {
    id: 'bison', name: 'Bison 454', kind: 'American muscle sedan',
    blurb: 'A family car in the sense that everyone in it will be screaming. Point it down a straight and hold on.',
    price: 34000, repRequired: 650, defaultColor: '#b01c1c', palette: ['#b01c1c', '#17181b', '#c4501a'],
    spec: {
      mass: 1860, enginePower: 418, torque: 840, maxSpeed: 278, acceleration: 0.77, brakePower: 10,
      steeringSensitivity: 0.86, grip: 1.17, suspensionStiffness: 1.85, rideHeight: 0.16,
      rearDrive: 1, gears: 6, shiftTime: 0.2, idleRpm: 720, redline: 6300, nitroCapacity: 112, nitroPower: 1.15,
      drift: { driftGrip: 0.86, rearGrip: 0.58, frontGrip: 0.98, handbrake: 1.2, angle: 0.65, countersteer: 0.8, rotationResistance: 1.4, recovery: 2.2 },
    },
    dims: { length: 5.0, width: 1.98, wheelbase: 2.98, axleOffset: -0.02, trackWidth: 1.66, wheelRadius: 0.362, wheelWidth: 0.3 },
    sound: { cylinders: 8, growl: 1, turbo: 0.1 },
  },
  adler: {
    id: 'adler', name: 'Adler V8 T', kind: 'German performance sedan',
    blurb: 'Twin-turbo V8 in a tailored suit. The faster the road, the calmer it gets.',
    price: 52000, repRequired: 1100, defaultColor: '#3d4249', palette: ['#3d4249', '#173a2c', '#2c5386'],
    spec: {
      mass: 1760, enginePower: 392, torque: 720, maxSpeed: 298, acceleration: 0.8, brakePower: 12.4,
      steeringSensitivity: 0.94, grip: 1.29, suspensionStiffness: 2.5, rideHeight: 0.13,
      rearDrive: 0.7, gears: 8, shiftTime: 0.1, idleRpm: 780, redline: 7200, nitroCapacity: 100, nitroPower: 1.08,
      drift: { driftGrip: 0.98, rearGrip: 0.78, frontGrip: 1.05, handbrake: 0.85, angle: 0.5, countersteer: 0.95, rotationResistance: 1.15, recovery: 4.0 },
    },
    dims: { length: 4.86, width: 1.93, wheelbase: 2.93, axleOffset: 0.0, trackWidth: 1.66, wheelRadius: 0.36, wheelWidth: 0.28 },
    sound: { cylinders: 8, growl: 0.7, turbo: 0.55 },
  },
  velluto: {
    id: 'velluto', name: 'Velluto Q', kind: 'Italian grand tourer',
    blurb: 'Drawn first, engineered second, and somehow quicker for it. The V8 sings above seven thousand.',
    price: 70000, repRequired: 1500, defaultColor: '#6d1424', palette: ['#6d1424', '#123c2e', '#efe6d0'],
    spec: {
      mass: 1650, enginePower: 412, torque: 650, maxSpeed: 306, acceleration: 0.8, brakePower: 12.5,
      steeringSensitivity: 1.06, grip: 1.28, suspensionStiffness: 2.3, rideHeight: 0.13,
      rearDrive: 0.9, gears: 8, shiftTime: 0.1, idleRpm: 900, redline: 8200, nitroCapacity: 95, nitroPower: 1.1,
      drift: { driftGrip: 0.96, rearGrip: 0.7, frontGrip: 1.07, handbrake: 0.95, angle: 0.6, countersteer: 1.15, rotationResistance: 1.0, recovery: 3.3 },
    },
    dims: { length: 4.94, width: 1.92, wheelbase: 2.96, axleOffset: 0.03, trackWidth: 1.64, wheelRadius: 0.36, wheelWidth: 0.28 },
    sound: { cylinders: 8, growl: 0.65, turbo: 0.2 },
  },
};

export const CAR_ORDER: CarId[] = ['hachi', 'kaze', 'tsuki', 'haneul', 'brute', 'bison', 'adler', 'velluto', 'vanta'];
