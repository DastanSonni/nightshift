// Development only: hear any car without a race, or render it to samples for measuring. /dev/sound.html
import RAPIER from '@dimforge/rapier3d-compat';
import { AudioManager } from '../src/audio/AudioManager';
import { VehicleAudio } from '../src/audio/VehicleAudio';
import type { CarId, Controls, GameSettings } from '../src/core/types';
import { CAR_ORDER, CARS } from '../src/data/cars';
import { FIXED_DT, GROUPS, initPhysics, PhysicsWorld } from '../src/vehicle/PhysicsWorld';
import { Vehicle } from '../src/vehicle/Vehicle';

type Act = Partial<Controls> & { for: number; hold?: boolean; speed?: number; hit?: number; offroad?: boolean };
const SCENES: Record<string, { name: string; acts: Act[] }> = {
  // Standing revs, a full pull through the gears, then off the gas.
  run: { name: 'Мотор', acts: [{ for: 2.2, hold: true }, { for: 0.5, hold: true, throttle: 1 }, { for: 1.1, hold: true }, { for: 0.5, hold: true, throttle: 1 }, { for: 1.2, hold: true }, { for: 8, throttle: 1 }, { for: 2.5 }] },
  drift: { name: 'Дрифт', acts: [{ for: 0.8, speed: 19, throttle: 1 }, { for: 0.45, throttle: 1, steer: 1, handbrake: true }, { for: 3, throttle: 1, steer: 0.75 }, { for: 0.6, throttle: 1, steer: -1 }, { for: 2.5, throttle: 1, steer: -0.8 }, { for: 2, throttle: 1 }] },
  burnout: { name: 'Бёрнаут', acts: [{ for: 0.6 }, { for: 4, throttle: 1, brake: 1 }, { for: 3, throttle: 1 }] },
  chassis: { name: 'Остальное', acts: [{ for: 1.5, speed: 45, throttle: 1 }, { for: 2, throttle: 1, nitro: true }, { for: 1, throttle: 1, hit: 5 }, { for: 1, throttle: 1, hit: 14 }, { for: 1.5, throttle: 1, offroad: true }, { for: 2, brake: 1 }] },
};
const LEVELS = { master: 0.8, music: 0.5, engine: 0.7, sfx: 0.8, mute: false } as GameSettings;

await initPhysics();

/** A car on an endless flat road, driven by a script. */
function drive(audio: AudioManager, id: CarId, acts: Act[], rain: boolean, isPlayer = true) {
  const pw = new PhysicsWorld();
  pw.world.createCollider(RAPIER.ColliderDesc.cuboid(4000, 1, 4000).setTranslation(0, -1, 0).setCollisionGroups(GROUPS.ground));
  const car = new Vehicle(pw, CARS[id], CARS[id].spec, isPlayer), p = car.physics, sound = new VehicleAudio(audio, car, rain);
  p.techniques = true;
  p.mods.surfaceGrip = rain ? 0.8 : 1;
  p.teleport(0, 0.02, 0, 0);
  let act = -1, left = 0, spare = 0;
  return {
    sound, car,
    frame(dt: number): boolean {
      if (left <= 0) {
        const a = acts[++act];
        if (!a) return false;
        left += a.for;
        Object.assign(car.controls, { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false }, a);
        p.frozen = !!a.hold; p.mods.offroad = !!a.offroad;
        if (a.speed) p.teleport(0, 0.02, 0, 0, a.speed);
        car.impact = a.hit ?? 0;
      }
      left -= dt;
      for (spare += dt; spare >= FIXED_DT; spare -= FIXED_DT) { car.nitro.active = car.controls.nitro; p.step(FIXED_DT, car.controls); pw.world.step(pw.events); p.sync(); }
      sound.update(dt, 6.5, 0, false);
      car.impact = 0;
      return true;
    },
  };
}
const length = (acts: Act[]) => acts.reduce((a, b) => a + b.for, 0) + 0.3;

/** Faster than real time, exactly what the speakers would get. */
async function render(id: CarId, scene: string, rain = false, music = false, levels = LEVELS): Promise<{ left: Float32Array; right: Float32Array; frame: number; worst: number }> {
  const { acts } = SCENES[scene], real = window.AudioContext, off = new OfflineAudioContext(2, Math.ceil(length(acts) * 48000), 48000);
  window.AudioContext = function () { return off; } as unknown as typeof AudioContext;
  let audio: AudioManager;
  try { audio = new AudioManager(); } finally { window.AudioContext = real; }
  await (audio as { ready?: Promise<void> }).ready;
  audio.music.restore('', !music);
  audio.apply(levels);
  if (music) audio.music.enter('road');
  const run = drive(audio, id, acts, rain), times: number[] = [];
  for (let t = 1 / 60; t < off.length / 48000; t += 1 / 60) void off.suspend(t).then(() => { const a = performance.now(); run.frame(1 / 60); times.push(performance.now() - a); void off.resume(); });
  const out = await off.startRendering();
  return { left: out.getChannelData(0), right: out.getChannelData(1), frame: times.reduce((a, b) => a + b, 0) / times.length, worst: Math.max(...times) };
}

// --- Listening ---
let audio: AudioManager | null = null, playing: { stop(): void } | null = null;
const now = document.getElementById('now')!, rain = document.getElementById('rain') as HTMLInputElement;
async function play(id: CarId, scene: string, button: HTMLElement): Promise<void> {
  playing?.stop();
  if (!audio) { audio = new AudioManager(); await (audio as { ready?: Promise<void> }).ready; audio.music.restore('', true); audio.apply(LEVELS); }
  await audio.ctx.resume();
  const run = drive(audio, id, SCENES[scene].acts, rain.checked);
  let last = performance.now(), on = true;
  const stop = () => { if (!on) return; on = false; run.sound.dispose(); button.setAttribute('aria-pressed', 'false'); now.textContent = ''; };
  const tick = () => {
    if (!on) return;
    const t = performance.now(), { physics: p } = run.car;
    if (!run.frame(Math.min(0.05, (t - last) / 1000))) { stop(); return; }
    last = t;
    now.textContent = `${CARS[id].name}: ${Math.round(p.rpm)} об/мин, ${Math.round(p.kmh)} км/ч, передача ${p.gear}`;
    requestAnimationFrame(tick);
  };
  playing = { stop };
  button.setAttribute('aria-pressed', 'true');
  tick();
}
for (const id of CAR_ORDER) {
  const row = document.createElement('tr'), name = document.createElement('td'), keys = document.createElement('td');
  name.innerHTML = `<b>${CARS[id].name}</b><br><small>${CARS[id].kind}</small>`;
  for (const scene of Object.keys(SCENES)) { const b = document.createElement('button'); b.textContent = SCENES[scene].name; b.onclick = () => void play(id, scene, b); keys.append(b); }
  row.append(name, keys);
  document.getElementById('cars')!.append(row);
}
document.getElementById('stop')!.onclick = () => playing?.stop();
Object.assign(window, { render, SCENES, CAR_ORDER });
