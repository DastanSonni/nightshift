import type { CarId } from '../core/types';
import type { ChassisInput } from './ChassisVoice';
import type { EngineInput } from './EngineVoice';

/** What the game tells the audio thread about a car, every frame. */
export const ENGINE: (keyof EngineInput)[] = ['rpm', 'load', 'nitro', 'cut', 'bangs'];
export const CHASSIS: (keyof ChassisInput)[] = ['front', 'rear', 'frontSlip', 'rearSlip', 'speed', 'ground', 'offroad', 'wet', 'nitro', 'brake', 'scrape', 'rain', 'blows'];
export interface VoiceOptions { car: CarId; idle: number; redline: number; /** The player's own car; the others are heard from outside and simpler. */ full: boolean; seed: number }
