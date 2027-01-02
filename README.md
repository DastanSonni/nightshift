# <img src="public/icon.svg" width="40" alt=""> NIGHTSHIFT

A 3D street racing game that runs in the browser. Twelve tracks, ten cars with their own physics and engine sound, and drifting you hold on the gas.

**[Play it in your browser](https://dastansonni.github.io/nightshift/)** · [По-русски](#по-русски)

![Side by side through Tokyo Night in the rain](docs/tokyo.jpg)

## The tracks

| | | |
|---|---|---|
| ![Tokyo Night Circuit](docs/bayfront.jpg) Tokyo Night Circuit | ![Long Beach](docs/longbeach.jpg) Long Beach | ![Spa-Francorchamps](docs/spa.jpg) Spa-Francorchamps |
| ![Laguna Seca](docs/laguna.jpg) Laguna Seca | ![Road Atlanta](docs/atlanta.jpg) Road Atlanta | ![Daytona](docs/daytona.jpg) Daytona, banked turns |
| ![Mountain Touge](docs/touge.jpg) Mountain Touge | ![Momiji Touge](docs/momiji.jpg) Momiji Touge | ![Industrial District](docs/industrial.jpg) Industrial District |
| ![Drift Arena](docs/drift.jpg) Drift Arena | ![Drag Strip](docs/strip.jpg) Drag Strip, 402 m | ![Tokyo Night](docs/tokyo.jpg) Tokyo Night |

## Off the road

| | | |
|---|---|---|
| ![Main menu](docs/menu.jpg) Main menu | ![Garage](docs/garage.jpg) Garage | ![Race results](docs/results.jpg) Results |

Every car, building, texture, sound and piece of music is generated in code. The wheels and the bodies of all ten cars are then refined in Blender by the scripts in `tools/cars` (`node tools/cars/build.mjs`); besides those models, the only files loaded are two open-source fonts. The outline of Spa-Francorchamps comes from [bacinger/f1-circuits](https://github.com/bacinger/f1-circuits) ([MIT](THIRD_PARTY.md), © 2019-2025 Tomislav Bacinger), drawn at three quarters of its real size; its hills are approximate. The game is not affiliated with any of the real circuits it is modelled on, and every sponsor on its banners is made up.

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
| Shift | Nitro, presses the gas as well | RB or X |
| C | Change camera | Y |
| R | Back to the road | Back |
| Esc | Pause | Start |

Phones and tablets get on-screen buttons.

**To drift:** throw the car in, then stay on the gas. Ways to throw it:

- **Handbrake:** steer in and flick it.
- **Feint:** steer away from the corner, lift, and swing the wheel the other way.
- **Lift-off:** at full lock, let go of the gas for a moment and press it again.
- **Power slide:** keep full gas and full lock on out of a slow corner, a second or so after braking. Rear-wheel drive only.

**To leave a slide:** let the wheel go and stay on the gas. The car straightens in about a second and pulls away; a tap of opposite lock makes it quicker.

The foot brake never starts a slide: in a corner it slows the car and keeps it on its line. In a slide it straightens the car up. Keep the gas on as well to hold the angle while slowing down. The gas holds the slide, the steering moves its angle: steer in for a wider angle and a tighter line, pause at the wheel for a moment to keep the angle, tap the other way to open the line, hold it to swing over to the other side. Lift off the gas to grip again. A wide angle also scrubs speed. Points stay at risk until the car runs straight. Swing into the next slide to raise the multiplier.

## What is in it

- **Modes:** circuit race, drag race, touge battle, drift challenge, time attack, free roam, and a sixteen-event career.
- **Drift test:** an empty pad with live speed, drift and slip angles, yaw rate, sideways speed and the grip of each axle. Keys 1 to 0 run one scripted manoeuvre on your own car, T runs all thirteen and marks each pass or fail. `npm test` drives the same scripts on every car.
- **Tracks:** Tokyo Night, Tokyo Night Circuit, Long Beach, Spa-Francorchamps, Laguna Seca, Road Atlanta, Daytona with banked turns, Mountain Touge, Momiji Touge, Industrial District, Drift Arena and a 402 m Drag Strip, each in clear weather, rain or fog. Rain lowers grip.
- **Cars:** ten, in three classes. Drift: Hachi, Kaze R, Tsuki GT-4. Street: Haneul GT, Adler V8 T, Velluto Q, Vanta. Drag: Brute, Bison 454, Blitz 1320. Each has its own physics and its own engine sound, built from its firing order and exhaust.
- **Driving:** weight transfer, suspension, gears, controllable slides, and damage that dents the body and hurts handling.
- **Rivals:** aggressive, balanced, defensive and drifting drivers.
- **Burnout:** hold gas and brake together at a standstill; the steering walks the tail round. Warm tyres pull away harder, cooked ones slip.
- **Launch and quarter mile:** on the drift test pad, Q starts a timed standing quarter mile. Keep the needle in the green arc until the light. Drag cars spin their tyres under a heavy foot, so feed the gas in.
- **Gearing:** final drive and first gear for every car, traction control for the drag class, with the top speed of each gear.
- **Results:** the full finishing order with gaps, medal targets, progress to the next level and the next car.
- **Replay:** watch any car after a race from rear, side, top or cinematic cameras, with slow motion and seeking.
- **Ghost:** race a translucent car driving your best lap for that track and weather, with the gap in seconds.
- **Challenges:** nine of them, from clean races to near misses, each with bronze, silver and gold.
- **Photo mode:** open it from the pause menu. Free camera, lens and tilt, three times of night, any weather, light and colour settings, and saving to PNG.
- **Garage:** paint, rims, body kit with side skirts, exhaust, ride height, tint, underglow, and seven performance parts with three stages each. Every upgrade shows what it adds, and any car can be compared with yours before you buy it.
- **Quality:** Low to Ultra, plus separate settings for shadows, bloom, reflections, rain, particles, anti-aliasing and resolution. If the frame rate drops, the game lowers sharpness first and the preset second. On fast screens the game keeps an even rhythm instead of an uneven higher one.
- **Music:** eight original songs in six styles, with a player in the menu, the settings and the pause screen. `M` skips to the next one on the road.
- **Controls:** every key can be changed; gamepad with vibration.
- **Full screen:** a button in the top right corner of every screen.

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
| `src/audio` | `AudioManager`, `VehicleAudio`, `Music`; the cars are played live in the audio thread by `EngineVoice` and `ChassisVoice` (hear them all at `/dev/sound.html` with the dev server on) |
| `src/ui` | `UIManager`, screens, HUD, styles |
| `src/data` | Cars, tracks, parts, career, quality presets. Start here to rebalance the game |

## По-русски

NIGHTSHIFT: 3D-гонки по ночным улицам прямо в браузере. [Играть](https://dastansonni.github.io/nightshift/)

- **12 трасс:** ночной Токио, Лонг-Бич, Спа, Лагуна-Сека, Роуд Атланта, Дейтона с наклонными виражами, горные серпантины, порт, дрифт-арена и драг-полоса 402 м. На каждой бывает ясно, дождь или туман.
- **10 машин** трёх классов (дрифт, стрит, драг), у каждой своя физика и свой звук мотора.
- **Режимы:** гонка по кругу, драг, тогэ, дрифт, гонка на время, свободная езда и карьера из 16 событий.
- **Ещё:** бёрнаут, тюнинг, повторы, призрак лучшего круга, испытания, фоторежим.

Все модели, текстуры, звуки и музыка создаются кодом; колёса и кузова всех десяти машин дорабатываются в Blender скриптами из `tools/cars`.

```bash
npm install
npm run dev
```

Управление: W/S газ и тормоз, A/D руль, пробел ручник, Shift нитро (сам жмёт газ), C камера, R вернуться на дорогу, Esc пауза. Поддерживаются геймпад и сенсорный экран.

**Как дрифтить:** начните поворот, коротко дёрните ручник и держите газ. Газ держит занос, руль меняет угол. Чтобы выйти, отпустите руль и оставьте газ: машина выровняется примерно за секунду. Очки засчитаются, когда она поедет прямо; удар или разворот их сжигает.

**Бёрнаут:** на месте зажмите газ и тормоз вместе.

## License

[MIT](LICENSE)
