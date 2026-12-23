# NIGHTSHIFT

A 3D street racing game that runs in the browser. Six tracks, nine cars, one long night.

**[Play it in your browser](https://dastansonni.github.io/nightshift/)**

![Tokyo Night in the rain](docs/tokyo.jpg)

| | |
|---|---|
| ![Main menu](docs/menu.jpg) | ![Mountain Touge](docs/touge.jpg) |
| ![Drifting in the Industrial District](docs/drift.jpg) | ![Race results](docs/results.jpg) |
| ![Garage](docs/garage.jpg) | ![Spa-Francorchamps at dusk](docs/spa.jpg) |
| ![Momiji Touge before sunrise](docs/momiji.jpg) | ![Tokyo Night Circuit](docs/bayfront.jpg) |

Every car, building, texture, sound and piece of music is generated in code. The only files loaded are two open-source fonts. The outline of Spa-Francorchamps comes from [bacinger/f1-circuits](https://github.com/bacinger/f1-circuits) ([MIT](THIRD_PARTY.md), © 2019-2025 Tomislav Bacinger), drawn at three quarters of its real size; its hills are approximate. The game is not affiliated with the circuit, and every sponsor on its banners is made up.

## Run it

Needs Node.js 22 or newer and a browser with WebGL 2.

```bash
npm install
npm run dev
```

Open the address Vite prints, usually http://localhost:5173.

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build` | Type-check and build to `dist/` |
| `npm run preview` | Serve the build locally |
| `npm test` | Physics, rules, progression and full AI races, without a browser |

## Controls

| Key | Action | Gamepad |
|---|---|---|
| W / S | Gas / brake and reverse | Triggers |
| A / D | Steer | Left stick |
| Space | Handbrake | A |
| Shift | Nitro | RB or X |
| C | Change camera | Y |
| R | Back to the road | Back |
| Esc | Pause | Start |

Phones and tablets get on-screen buttons.

**To drift:** hold the handbrake and steer in, on the gas. More lock gives more angle; let go to grip again. Handbrake without gas spins the car round. Points stay at risk until the car runs straight. Swing into the next slide to raise the multiplier.

## What is in it

- **Modes:** circuit race, touge battle, drift challenge, time attack, free roam, and a nine-event career.
- **Tracks:** Tokyo Night, Tokyo Night Circuit, Spa-Francorchamps, Mountain Touge, Momiji Touge and Industrial District, each in clear weather, rain or fog. Rain lowers grip.
- **Cars:** Hachi, Kaze R, Brute and Vanta, plus five sedans (Tsuki GT-4, Haneul GT, Bison 454, Adler V8 T and Velluto Q), each with its own physics profile.
- **Driving:** weight transfer, suspension, gears, controllable slides, and damage that dents the body and hurts handling.
- **Rivals:** aggressive, balanced, defensive and drifting drivers.
- **Results:** the full finishing order with gaps, medal targets, progress to the next level and the next car.
- **Replay:** watch any car after a race from rear, side, top or cinematic cameras, with slow motion and seeking.
- **Ghost:** race a translucent car driving your best lap for that track and weather, with the gap in seconds.
- **Challenges:** nine of them, from clean races to near misses, each with bronze, silver and gold.
- **Photo mode:** open it from the pause menu. Free camera, lens and tilt, three times of night, any weather, light and colour settings, and saving to PNG.
- **Garage:** paint, rims, body kit, exhaust, ride height, tint, underglow, and seven performance parts with three stages each. Every upgrade shows what it adds, and any car can be compared with yours before you buy it.
- **Quality:** Low to Ultra, plus separate settings for shadows, bloom, reflections, rain, particles, anti-aliasing and resolution. If the frame rate drops, the game lowers sharpness first and the preset second.
- **Music:** eight original songs in six styles, with a player in the menu, the settings and the pause screen. `M` skips to the next one on the road.
- **Controls:** every key can be changed; gamepad with vibration.

Progress is saved in the browser's local storage.

## How it is built

TypeScript, [Three.js](https://threejs.org), [Rapier](https://rapier.rs) and Web Audio, bundled by Vite. The simulation in `src/race` never touches the renderer, so tests drive whole races in Node.

| Folder | Contents |
|---|---|
| `src/core` | `Game` (state machine), `SceneManager`, `CameraController`, `InputManager`, `SaveManager` |
| `src/vehicle` | `VehiclePhysics`, `VehicleModel`, body shapes; `Vehicle` ties a car's systems together |
| `src/race` | `Simulation`, `RaceManager`, `AIController`, and the drift, nitro, damage and collision systems |
| `src/replay` | `ReplayRecorder`, `ReplayPlayer` and `ReplayCamera` |
| `src/ghost` | Recording, storage and display of best laps |
| `src/photo` | Photo mode's camera and its controls |
| `src/track` | `TrackPath` (the curve), `TrackBuilder`, `TrackManager`, scenery, terrain |
| `src/garage` | `GarageScene`, `TuningSystem`, `ProgressionSystem` |
| `src/fx` | Weather, particles, skid marks, wet reflections, post-processing |
| `src/audio` | `AudioManager`, `VehicleAudio`, `Music` |
| `src/ui` | `UIManager`, screens, HUD, styles |
| `src/data` | Cars, tracks, parts, career, quality presets. Start here to rebalance the game |

## По-русски

NIGHTSHIFT: 3D-гонки по ночным улицам прямо в браузере. Пять режимов, три трассы, четыре машины, карьера, тюнинг и дрифт с комбо. [Играть в браузере](https://dastansonni.github.io/nightshift/). Все модели, текстуры и звуки создаются кодом.

```bash
npm install
npm run dev
```

Управление: W/S газ и тормоз, A/D руль, пробел ручник, Shift нитро, C камера, R вернуться на дорогу, Esc пауза. Поддерживаются геймпад и сенсорный экран.

**Как дрифтить:** начните поворот, коротко дёрните ручник, держите газ и рулём удерживайте угол. Очки засчитаются, когда машина выровняется. Удар или разворот их сжигает.

## License

[MIT](LICENSE)
