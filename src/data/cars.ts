import type { CarClass, CarDef, CarId } from '../core/types';

export const CARS: Record<CarId, CarDef> = {
  hachi: {
    id: 'hachi', name: 'Hachi 86', cls: 'drift', kind: 'Compact drift car',
    blurb: 'Light, short and always sideways. Not much power, so carry your speed.',
    price: 0, repRequired: 0, defaultColor: '#e9ecf2',
    spec: {
      mass: 1020, enginePower: 150, torque: 215, maxSpeed: 208, acceleration: 0.86, brakePower: 10.5,
      steeringSensitivity: 1.15, grip: 1.12, suspensionStiffness: 2.1, rideHeight: 0.15,
      rearDrive: 1, gears: 5, finalDrive: 1, firstGear: 1, traction: 1, driveGrip: 1, launchRpm: 0.6, shiftTime: 0.2, idleRpm: 950, redline: 8200, nitroCapacity: 100, nitroPower: 1,
      drift: { driftGrip: 0.9, rearGrip: 0.62, frontGrip: 1.04, handbrake: 1.0, angle: 0.7, countersteer: 1.2, rotationResistance: 0.85, recovery: 2.7 },
    },
    dims: { length: 4.12, width: 1.68, wheelbase: 2.42, axleOffset: 0.03, trackWidth: 1.44, wheelRadius: 0.305, wheelWidth: 0.21 },
    sound: { layout: 'i4', pipe: 1.75, header: 0.42, voice: [340, 1500], growl: 0.25, rasp: 0.85, lid: 6200, intake: 0.9, honk: 520, turbo: 0, level: 0.19, pops: 0.35 },
  },
  kaze: {
    id: 'kaze', name: 'Kaze R', cls: 'drift', kind: 'Japanese sports coupe',
    blurb: 'Twin-turbo straight six. The all-rounder: quick, planted, and happy to slide when asked.',
    price: 0, repRequired: 0, defaultColor: '#1f4fd8',
    spec: {
      mass: 1390, enginePower: 245, torque: 420, maxSpeed: 246, acceleration: 0.78, brakePower: 11.2,
      steeringSensitivity: 1, grip: 1.2, suspensionStiffness: 2.2, rideHeight: 0.14,
      rearDrive: 1, gears: 6, finalDrive: 1, firstGear: 1, traction: 1, driveGrip: 1, launchRpm: 0.6, shiftTime: 0.17, idleRpm: 900, redline: 7800, nitroCapacity: 100, nitroPower: 1,
      drift: { driftGrip: 0.93, rearGrip: 0.68, frontGrip: 1.04, handbrake: 0.95, angle: 0.61, countersteer: 1.05, rotationResistance: 1, recovery: 3.2 },
    },
    dims: { length: 4.46, width: 1.84, wheelbase: 2.6, axleOffset: 0.05, trackWidth: 1.56, wheelRadius: 0.33, wheelWidth: 0.26 },
    sound: { layout: 'i6', pipe: 2.1, header: 0.38, voice: [255, 1050], growl: 0.2, rasp: 0.5, lid: 4300, intake: 0.25, honk: 430, turbo: 0.85, valve: 'flutter', level: 0.19, pops: 0.7 },
  },
  brute: {
    id: 'brute', name: 'Brute 427', cls: 'drag', kind: 'American muscle car',
    blurb: 'Seven litres and no manners. Monstrous on the straights, heavy in the corners.',
    price: 32000, repRequired: 600, defaultColor: '#a3161f',
    spec: {
      mass: 1690, enginePower: 360, torque: 690, maxSpeed: 262, acceleration: 0.74, brakePower: 9.8,
      steeringSensitivity: 0.85, grip: 1.14, suspensionStiffness: 1.75, rideHeight: 0.17,
      rearDrive: 1, gears: 5, finalDrive: 1, firstGear: 1, traction: 0.4, driveGrip: 1.12, launchRpm: 0.6, shiftTime: 0.24, idleRpm: 750, redline: 6400, nitroCapacity: 110, nitroPower: 1.1,
      drift: { driftGrip: 0.91, rearGrip: 0.56, frontGrip: 1.0, handbrake: 1.05, angle: 0.68, countersteer: 1.0, rotationResistance: 1.15, recovery: 2.1 },
    },
    dims: { length: 4.82, width: 1.94, wheelbase: 2.76, axleOffset: 0.1, trackWidth: 1.62, wheelRadius: 0.345, wheelWidth: 0.29 },
    sound: { layout: 'v8cross', pipe: 2.7, header: 0.62, voice: [120, 640], growl: 1, rasp: 0.65, lid: 4600, intake: 0.4, honk: 260, turbo: 0, level: 0.27, pops: 0.5 },
  },
  vanta: {
    id: 'vanta', name: 'Vanta GT', cls: 'street', kind: 'Modern supercar',
    blurb: 'Mid-engined, all-wheel drive, glued down. The fastest thing on the night shift.',
    price: 96000, repRequired: 2000, defaultColor: '#f08a1c',
    spec: {
      mass: 1460, enginePower: 470, torque: 640, maxSpeed: 318, acceleration: 0.82, brakePower: 13,
      steeringSensitivity: 1.05, grip: 1.36, suspensionStiffness: 2.7, rideHeight: 0.11,
      rearDrive: 0.65, gears: 7, finalDrive: 1, firstGear: 1, traction: 1, driveGrip: 1, launchRpm: 0.6, shiftTime: 0.09, idleRpm: 1000, redline: 8800, nitroCapacity: 100, nitroPower: 1.15,
      drift: { driftGrip: 0.93, rearGrip: 0.74, frontGrip: 1.08, handbrake: 0.9, angle: 0.56, countersteer: 1.1, rotationResistance: 0.95, recovery: 3.3 },
    },
    dims: { length: 4.56, width: 1.98, wheelbase: 2.68, axleOffset: 0, trackWidth: 1.68, wheelRadius: 0.345, wheelWidth: 0.3 },
    sound: { layout: 'v10', pipe: 1.3, header: 0.2, voice: [480, 2400], growl: 0.15, rasp: 1, lid: 8000, intake: 0.7, honk: 850, turbo: 0, level: 0.18, pops: 0.8 },
  },
  tsuki: {
    id: 'tsuki', name: 'Tsuki GT-4', cls: 'drift', kind: 'Japanese street sedan',
    blurb: 'Four doors, one turbo and a rear end that asks to be let go. Built for sliding between lamp posts.',
    price: 6000, repRequired: 0, defaultColor: '#b9c1cb', palette: ['#b9c1cb', '#1d2f5e', '#eeeae0'],
    spec: {
      mass: 1340, enginePower: 228, torque: 400, maxSpeed: 242, acceleration: 0.79, brakePower: 11,
      steeringSensitivity: 1.1, grip: 1.18, suspensionStiffness: 2.25, rideHeight: 0.14,
      rearDrive: 1, gears: 6, finalDrive: 1, firstGear: 1, traction: 1, driveGrip: 1, launchRpm: 0.6, shiftTime: 0.17, idleRpm: 900, redline: 8000, nitroCapacity: 100, nitroPower: 1,
      drift: { driftGrip: 0.95, rearGrip: 0.62, frontGrip: 1.08, handbrake: 1.05, angle: 0.74, countersteer: 1.25, rotationResistance: 0.9, recovery: 2.8 },
    },
    dims: { length: 4.5, width: 1.8, wheelbase: 2.68, axleOffset: 0.0, trackWidth: 1.54, wheelRadius: 0.335, wheelWidth: 0.25 },
    sound: { layout: 'v6', pipe: 1.6, header: 0.3, voice: [300, 1550], growl: 0.65, rasp: 0.75, lid: 5200, intake: 0.35, honk: 640, turbo: 1, valve: 'flutter', level: 0.24, pops: 0.6 },
  },
  haneul: {
    id: 'haneul', name: 'Haneul GT', cls: 'street', kind: 'Korean sport sedan',
    blurb: 'All-wheel drive, clean air and one unbroken line of light. Good at everything, bad at nothing.',
    price: 22000, repRequired: 250, defaultColor: '#7fc4e8', palette: ['#7fc4e8', '#c3c9d0', '#f4c51c'],
    spec: {
      mass: 1590, enginePower: 292, torque: 520, maxSpeed: 266, acceleration: 0.81, brakePower: 11.8,
      steeringSensitivity: 1.03, grip: 1.24, suspensionStiffness: 2.35, rideHeight: 0.13,
      rearDrive: 0.75, gears: 8, finalDrive: 1, firstGear: 1, traction: 1, driveGrip: 1, launchRpm: 0.6, shiftTime: 0.11, idleRpm: 850, redline: 7000, nitroCapacity: 112, nitroPower: 1.05,
      drift: { driftGrip: 0.95, rearGrip: 0.73, frontGrip: 1.04, handbrake: 0.9, angle: 0.55, countersteer: 1.0, rotationResistance: 1.05, recovery: 3.6 },
    },
    dims: { length: 4.72, width: 1.88, wheelbase: 2.86, axleOffset: 0.02, trackWidth: 1.62, wheelRadius: 0.35, wheelWidth: 0.26 },
    sound: { layout: 'v6', pipe: 2.4, header: 0.55, voice: [165, 700], growl: 0.25, rasp: 0.25, lid: 2500, intake: 0.1, honk: 380, turbo: 0.5, valve: 'sigh', level: 0.32, pops: 0.25 },
  },
  bison: {
    id: 'bison', name: 'Bison 454', cls: 'drag', kind: 'American muscle sedan',
    blurb: 'A family car in the sense that everyone in it will be screaming. Point it down a straight and hold on.',
    price: 34000, repRequired: 650, defaultColor: '#b01c1c', palette: ['#b01c1c', '#17181b', '#c4501a'],
    spec: {
      mass: 1860, enginePower: 418, torque: 840, maxSpeed: 278, acceleration: 0.77, brakePower: 10,
      steeringSensitivity: 0.86, grip: 1.17, suspensionStiffness: 1.85, rideHeight: 0.16,
      rearDrive: 1, gears: 6, finalDrive: 1, firstGear: 1, traction: 0.4, driveGrip: 1.12, launchRpm: 0.58, shiftTime: 0.2, idleRpm: 720, redline: 6300, nitroCapacity: 112, nitroPower: 1.15,
      drift: { driftGrip: 0.92, rearGrip: 0.58, frontGrip: 1.0, handbrake: 1.08, angle: 0.65, countersteer: 0.95, rotationResistance: 1.5, recovery: 2.2 },
    },
    dims: { length: 5.0, width: 1.98, wheelbase: 2.98, axleOffset: -0.02, trackWidth: 1.66, wheelRadius: 0.362, wheelWidth: 0.3 },
    sound: { layout: 'v8cross', pipe: 3.7, header: 0.9, voice: [75, 290], growl: 0.75, rasp: 0.15, lid: 1700, intake: 0.3, honk: 200, turbo: 0, level: 0.38, pops: 0.3 },
  },
  adler: {
    id: 'adler', name: 'Adler V8 T', cls: 'street', kind: 'German performance sedan',
    blurb: 'Twin-turbo V8 in a tailored suit. The faster the road, the calmer it gets.',
    price: 52000, repRequired: 1100, defaultColor: '#3d4249', palette: ['#3d4249', '#173a2c', '#2c5386'],
    spec: {
      mass: 1760, enginePower: 392, torque: 720, maxSpeed: 298, acceleration: 0.8, brakePower: 12.4,
      steeringSensitivity: 0.94, grip: 1.29, suspensionStiffness: 2.5, rideHeight: 0.13,
      rearDrive: 0.7, gears: 8, finalDrive: 1, firstGear: 1, traction: 1, driveGrip: 1, launchRpm: 0.6, shiftTime: 0.1, idleRpm: 780, redline: 7200, nitroCapacity: 100, nitroPower: 1.08,
      drift: { driftGrip: 0.98, rearGrip: 0.78, frontGrip: 1.05, handbrake: 0.9, angle: 0.55, countersteer: 0.95, rotationResistance: 1.15, recovery: 4.0 },
    },
    dims: { length: 4.86, width: 1.93, wheelbase: 2.93, axleOffset: 0.0, trackWidth: 1.66, wheelRadius: 0.36, wheelWidth: 0.28 },
    sound: { layout: 'v8cross', pipe: 2, header: 0.3, voice: [230, 1150], growl: 0.35, rasp: 0.55, lid: 4200, intake: 0.1, honk: 420, turbo: 0.75, valve: 'sigh', level: 0.2, pops: 0.85 },
  },
  velluto: {
    id: 'velluto', name: 'Velluto Q', cls: 'street', kind: 'Italian grand tourer',
    blurb: 'Drawn first, engineered second, and somehow quicker for it. The V8 sings above seven thousand.',
    price: 70000, repRequired: 1500, defaultColor: '#6d1424', palette: ['#6d1424', '#123c2e', '#efe6d0'],
    spec: {
      mass: 1650, enginePower: 412, torque: 650, maxSpeed: 306, acceleration: 0.8, brakePower: 12.5,
      steeringSensitivity: 1.06, grip: 1.28, suspensionStiffness: 2.3, rideHeight: 0.13,
      rearDrive: 0.9, gears: 8, finalDrive: 1, firstGear: 1, traction: 1, driveGrip: 1, launchRpm: 0.6, shiftTime: 0.1, idleRpm: 900, redline: 8200, nitroCapacity: 95, nitroPower: 1.1,
      drift: { driftGrip: 0.96, rearGrip: 0.7, frontGrip: 1.07, handbrake: 0.95, angle: 0.6, countersteer: 1.15, rotationResistance: 1.0, recovery: 3.3 },
    },
    dims: { length: 4.94, width: 1.92, wheelbase: 2.96, axleOffset: 0.03, trackWidth: 1.64, wheelRadius: 0.36, wheelWidth: 0.28 },
    sound: { layout: 'v8flat', pipe: 1.5, header: 0.25, voice: [390, 1800], growl: 0.2, rasp: 0.8, lid: 6500, intake: 0.5, honk: 720, turbo: 0.25, valve: 'sigh', level: 0.23, pops: 0.6 },
  },
  blitz: {
    id: 'blitz', name: 'Blitz 1320', cls: 'drag', kind: 'Pro street drag car',
    blurb: 'A blown V8, skinny fronts and two steamrollers behind. Warm the tyres, catch the revs, feed it the gas.',
    price: 88000, repRequired: 1800, defaultColor: '#e8a013', palette: ['#e8a013', '#5b1a8c', '#14161a'],
    spec: {
      mass: 1240, enginePower: 560, torque: 900, maxSpeed: 312, acceleration: 0.79, brakePower: 10.5,
      steeringSensitivity: 0.8, grip: 1.27, suspensionStiffness: 1.9, rideHeight: 0.15,
      rearDrive: 1, gears: 5, finalDrive: 1, firstGear: 1, traction: 0.3, driveGrip: 1.5, launchRpm: 0.56, shiftTime: 0.08, idleRpm: 1100, redline: 7600, nitroCapacity: 120, nitroPower: 1.3,
      drift: { driftGrip: 1.0, rearGrip: 0.6, frontGrip: 1.04, handbrake: 1.0, angle: 0.69, countersteer: 1.12, rotationResistance: 1.03, recovery: 2.5 },
    },
    dims: { length: 4.74, width: 1.9, wheelbase: 2.86, axleOffset: 0.02, trackWidth: 1.56, wheelRadius: 0.35, wheelWidth: 0.37, frontWheelWidth: 0.17 },
    sound: { layout: 'v8cross', pipe: 0.7, header: 0.85, voice: [140, 1250], growl: 1, rasp: 1, lid: 7500, intake: 0, honk: 300, turbo: 0, charger: 1, level: 0.26, pops: 1 },
    stripped: true,
  },
};

/** In the order the showroom lists them: by class, then by price. */
export const CAR_ORDER: CarId[] = ['hachi', 'kaze', 'tsuki', 'haneul', 'adler', 'velluto', 'vanta', 'brute', 'bison', 'blitz'];
export const CLASS_NAMES: Record<CarClass, string> = { drift: 'Drift', street: 'Street', drag: 'Drag' };
