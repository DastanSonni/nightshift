// Finish cars in Blender: node tools/cars/build.mjs [car ... wheels]. Set BLENDER if it is not in the usual place.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runnerImport } from 'vite';

const home = 'C:/Program Files/Blender Foundation';
const blender = process.env.BLENDER ?? (existsSync(home) ? join(home, readdirSync(home).sort().at(-1), 'blender.exe') : 'blender');
const cars = process.argv.slice(2).length ? process.argv.slice(2) : [...Object.keys((await runnerImport('/src/data/cars.ts')).module.CARS), 'wheels'];
const { module } = await runnerImport('/tools/cars/export.ts'), dir = mkdtempSync(join(tmpdir(), 'cars-'));
for (const d of ['public/models', 'art']) mkdirSync(d, { recursive: true });
try {
  const bodies = cars.filter((c) => c !== 'wheels');
  for (const id of bodies) writeFileSync(join(dir, `${id}.json`), JSON.stringify(module.exportCar(id)));
  const run = (script, ...args) => new Promise((done, fail) => spawn(blender, ['--background', '--factory-startup', '--python-exit-code', '1', '--python', script, '--', ...args], { stdio: 'inherit' }).on('error', fail).on('exit', (code) => (code ? fail(new Error(`${script} failed`)) : done())));
  const jobs = [...bodies.map((id) => ['tools/cars/body.py', join(dir, `${id}.json`), `public/models/${id}.glb`, `art/${id}.blend`]), ...(cars.includes('wheels') ? [['tools/cars/wheels.py', 'public/models/wheels.glb', 'art/wheels.blend']] : [])];
  // Three at a time: each is a whole Blender.
  await Promise.all([0, 1, 2].map(async () => { for (let j; (j = jobs.shift()); ) await run(...j); }));
} finally { rmSync(dir, { recursive: true }); }
