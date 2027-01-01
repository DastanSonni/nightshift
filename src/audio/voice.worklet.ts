import { CARS } from '../data/cars';
import { ChassisVoice, tyreSound, type ChassisInput } from './ChassisVoice';
import { EngineVoice, type EngineInput } from './EngineVoice';
import { CHASSIS, ENGINE, type VoiceOptions } from './voiceParams';

// The audio thread has its own globals, which the DOM types do not know.
declare const sampleRate: number;
declare function registerProcessor(name: string, type: unknown): void;
declare class AudioWorkletProcessor { readonly port: MessagePort; }

/** One car, played in the audio thread: first output the engine, second everything else. */
class CarProcessor extends AudioWorkletProcessor {
  static readonly parameterDescriptors = [...new Set([...ENGINE, ...CHASSIS]), 'gone', 'far'].map((name) => ({ name, defaultValue: 0, automationRate: 'k-rate' }));
  private readonly engine: EngineVoice;
  private readonly chassis: ChassisVoice;
  private readonly driver = Object.fromEntries(ENGINE.map((k) => [k, 0])) as unknown as EngineInput;
  private readonly road = Object.fromEntries(CHASSIS.map((k) => [k, 0])) as unknown as ChassisInput;

  constructor({ processorOptions: o }: { processorOptions: VoiceOptions }) {
    super();
    const def = CARS[o.car];
    this.engine = new EngineVoice(def.sound, o.idle, o.redline, sampleRate, o.full, o.seed);
    this.chassis = new ChassisVoice(tyreSound(def), sampleRate, o.full, o.seed);
  }

  process(_: Float32Array[][], [engine, chassis]: Float32Array[][], p: Record<string, Float32Array>): boolean {
    if (p.gone[0]) return false;
    // Out of earshot: leave the outputs silent, as they come.
    if (p.far[0]) return true;
    for (const k of ENGINE) this.driver[k] = p[k][0];
    for (const k of CHASSIS) this.road[k] = p[k][0];
    this.driver.rpm = Math.max(300, this.driver.rpm);
    this.engine.render(engine[0], engine[1], this.driver);
    this.chassis.render(chassis[0], chassis[1], this.road);
    return true;
  }
}
registerProcessor('car', CarProcessor);
