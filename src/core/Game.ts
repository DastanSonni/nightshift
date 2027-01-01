import { Quaternion, Vector3 } from 'three';
import type { Mesh, MeshStandardMaterial } from 'three';
import { AudioManager } from '../audio/AudioManager';
import type { Music } from '../audio/Music';
import { VehicleAudio } from '../audio/VehicleAudio';
import { CARS } from '../data/cars';
import { CHALLENGES } from '../data/challenges';
import { defaultVisual, BODY_COLORS, NEON_COLORS } from '../data/parts';
import { TRACKS } from '../data/tracks';
import { DriftTest } from '../drift/DriftTest';
import { QuarterMile } from '../drift/QuarterMile';
import { DriftPanel } from '../ui/DriftPanel';
import { VehicleEffects } from '../fx/VehicleEffects';
import { GarageScene } from '../garage/GarageScene';
import { loadBody, loadWheels } from '../vehicle/made';
import { ProgressionSystem, type RaceResult } from '../garage/ProgressionSystem';
import { tunedSpec } from '../garage/TuningSystem';
import { ChallengeTracker } from '../race/ChallengeTracker';
import { PhotoCamera } from '../photo/PhotoCamera';
import { PhotoControls } from '../photo/PhotoControls';
import { ReplayCamera } from '../replay/ReplayCamera';
import { ReplayPlayer } from '../replay/ReplayPlayer';
import { ReplayRecorder } from '../replay/ReplayRecorder';
import { Simulation, type RivalSetup } from '../race/Simulation';
import { LoadedTrack } from '../track/TrackManager';
import { Hud } from '../ui/Hud';
import * as screens from '../ui/screens';
import { shortfall, standings } from '../race/standings';
import { photoScreen, plainLook, type PhotoLook, type PhotoScreen, type Tone } from '../ui/photoScreen';
import { replayScreen, type ReplayScreen } from '../ui/replayScreen';
import type { Bench, GameApi, ScreenId } from '../ui/screens';
import { settings } from '../ui/settingsScreen';
import { FpsMeter } from '../ui/FpsMeter';
import { fullscreenButton } from '../ui/fullscreenButton';
import { UIManager, type Screen } from '../ui/UIManager';
import type { GhostLap } from '../ghost/GhostLap';
import { GhostModel } from '../ghost/GhostModel';
import { GHOST_MODES, GhostRun } from '../ghost/GhostRun';
import { GhostStore } from '../ghost/GhostStore';
import { initPhysics } from '../vehicle/PhysicsWorld';
import type { Vehicle } from '../vehicle/Vehicle';
import { VehicleModel } from '../vehicle/VehicleModel';
import { CAMERA_NAMES, CameraController } from './CameraController';
import { InputManager } from './InputManager';
import { clamp, clamp01, damp, rng } from './math';
import { FramePacer } from './FramePacer';
import { QualityGovernor } from './QualityGovernor';
import { ResolutionGovernor } from './ResolutionGovernor';
import { browserStorage, SaveManager } from './SaveManager';
import { SceneManager } from './SceneManager';
import { isOpen } from './types';
import type { CarId, CarSetup, Difficulty, Personality, Quality, RaceConfig, TrackId, VisualTuning, WeatherId } from './types';

export type GameState = 'menu' | 'garage' | 'loading' | 'countdown' | 'racing' | 'paused' | 'finished' | 'gameover' | 'replay' | 'photo';

interface Session {
  config: RaceConfig;
  sim: Simulation;
  hud: Hud;
  models: VehicleModel[];
  sounds: VehicleAudio[];
  effects: VehicleEffects;
  settled: boolean;
  /** Seconds since the race ended. */
  after: number;
  /** Null in free roam, which has no results screen to watch it from. */
  tape: ReplayRecorder | null;
  replay: Replay | null;
  photo: Photo | null;
  /** Refreshes the finishing order on the results screen while rivals are still out. */
  board: (() => void) | null;
  ghost: { run: GhostRun; model: GhostModel } | null;
  challenge: ChallengeTracker | null;
  lab: { test: DriftTest; mile: QuarterMile; panel: DriftPanel } | null;
}

interface Photo { camera: PhotoCamera; controls: PhotoControls; screen: PhotoScreen; look: PhotoLook; /** The race camera, to put back. */ from: { position: Vector3; quaternion: Quaternion; fov: number } }
interface Replay { player: ReplayPlayer; camera: ReplayCamera; screen: ReplayScreen; /** Index of the car being watched. */ readonly car: number }

const RIVALS: { name: string; personality: Personality }[] = [
  { name: 'Ren', personality: 'aggressive' }, { name: 'Mika', personality: 'balanced' }, { name: 'Sora', personality: 'drifter' },
  { name: 'Goro', personality: 'defensive' }, { name: 'Yui', personality: 'aggressive' }, { name: 'Dante', personality: 'balanced' },
];
/** Cars that make a fair fight for each of the player's cars. */
const FIELD: Record<CarId, CarId[]> = {
  hachi: ['hachi', 'kaze', 'tsuki'], kaze: ['kaze', 'tsuki', 'hachi', 'brute'], tsuki: ['tsuki', 'kaze', 'hachi', 'haneul'], haneul: ['haneul', 'tsuki', 'brute', 'kaze', 'bison'],
  brute: ['brute', 'haneul', 'bison', 'kaze', 'vanta'], bison: ['bison', 'brute', 'adler', 'haneul'], blitz: ['blitz', 'bison', 'vanta', 'velluto'], adler: ['adler', 'velluto', 'bison', 'vanta'], velluto: ['velluto', 'adler', 'vanta', 'bison'], vanta: ['vanta', 'velluto', 'adler', 'brute'],
};
const TONES: Record<Tone, [number, number, number]> = { natural: [1, 1, 1], warm: [1.16, 1, 0.8], cold: [0.84, 0.98, 1.2], mono: [1, 1, 1] };
const STAGE_OFFSET: Record<Difficulty, number> = { rookie: -1, pro: 0, legend: 1 };
const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));

/** Top level: owns every system and moves the game between its states. */
export class Game implements GameApi {
  state: GameState = 'menu';
  session: Session | null = null;
  readonly stage: SceneManager;
  readonly input = new InputManager();
  readonly progress: ProgressionSystem;
  private readonly store: SaveManager;
  private readonly ghosts: GhostStore;
  private readonly audio = new AudioManager();
  private readonly ui: UIManager;
  private readonly camera: CameraController;
  private garageScene!: GarageScene;
  private track: { key: string; world: LoadedTrack } | null = null;
  private screen: ScreenId = 'main';
  private last = 0;
  private time = 0;
  private readonly pacer = new FramePacer();
  private readonly governor = new QualityGovernor();
  private readonly sharpness = new ResolutionGovernor();
  private readonly fps = new FpsMeter();
  private graphicsKey = '';
  /** The level the player last picked; the stage may be running below it. */
  private chosenQuality: Quality;
  /** The level being prepared in the background. */
  private nextQuality: Quality | null = null;
  private hitFx = 0;
  private readonly v = new Vector3();
  private readonly n = new Vector3();

  constructor(canvas: HTMLCanvasElement, uiRoot: HTMLElement) {
    const storage = browserStorage();
    this.store = new SaveManager(storage, this.input.touchDevice);
    this.ghosts = new GhostStore(storage);
    this.progress = new ProgressionSystem(this.store);
    this.stage = new SceneManager(canvas);
    this.stage.quality = this.chosenQuality = this.save.settings.quality;
    this.camera = new CameraController(this.stage.camera);
    this.ui = new UIManager(uiRoot, this.audio);
    uiRoot.append(this.fps.el, fullscreenButton() ?? '');
    this.audio.music.restore(this.save.settings.song, this.save.settings.musicPaused);
    this.audio.music.onChange = () => this.songChanged();
    this.input.onAction = (a) => {
      if (a === 'music') this.audio.music.skip(1);
      else if (a === 'pause') { if (this.state === 'racing' || this.state === 'countdown') this.pause(); }
      else if (this.state === 'racing' && this.session) {
        if (a === 'camera') { this.save.camera = this.camera.cycle(); this.persist(); this.session.hud.notify(`${CAMERA_NAMES[this.camera.mode]} camera`); }
        else this.session.sim.reset(this.session.sim.race.player);
      }
    };
    this.input.onMenu = (m) => (m === 'accept' ? this.ui.accept() : m === 'back' ? this.ui.back() : this.ui.navigate(m));
    this.bindOrbit(canvas);
    addEventListener('blur', () => this.pause());
  }

  get save() { return this.store.data; }

  async init(): Promise<void> {
    await Promise.all([initPhysics(), this.audio.ready, loadWheels(), loadBody(this.save.car), document.fonts.load('800 40px "Saira Extra Condensed"'), document.fonts.load('italic 900 40px "Overpass Variable"')]);
    this.garageScene = new GarageScene(this.stage);
    this.settingsChanged();
    this.camera.setMode(this.save.camera);
    this.enterMenu('main');
    this.last = performance.now();
    this.stage.renderer.setAnimationLoop((t) => this.frame(t));
  }

  private bindOrbit(canvas: HTMLCanvasElement): void {
    let from: { x: number; y: number } | null = null;
    canvas.addEventListener('pointerdown', (e) => { from = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', (e) => {
      if (!from || this.session) return;
      this.garageScene.rotate(-(e.clientX - from.x), e.clientY - from.y);
      from = { x: e.clientX, y: e.clientY };
    });
    for (const n of ['pointerup', 'pointercancel']) canvas.addEventListener(n, () => { from = null; });
  }

  // --- GameApi: what the menus can do -----------------------------------------------------------

  persist(): void { this.store.save(); }
  toast(text: string): void { this.ui.toast(text); }
  sound(kind: 'pick' | 'deny' | 'buy'): void { if (kind === 'pick') this.audio.uiPick(); else if (kind === 'deny') this.audio.uiDeny(); else this.audio.purchase(); }
  previewCar(id: CarId, body?: string): void { const v = this.save.setups[id].visual; this.garageScene.show(id, body ? { ...v, body } : v); }
  look(at: Bench): void { this.garageScene.look(at); }
  previewVisual(v: VisualTuning | null): void { this.garageScene.show(this.save.car, v ?? this.save.setups[this.save.car].visual); }

  settingsChanged(): void {
    const s = this.save.settings;
    this.audio.apply(s);
    if (this.state === 'paused') this.audio.duck(true);
    this.camera.shakeEnabled = s.cameraShake;
    this.camera.sensitivity = s.cameraSensitivity;
    this.input.configure(s);
    this.fps.show(s.showFps);
    if (this.session) this.session.hud.units = s.units;
    if (this.save.camera !== this.camera.mode) this.camera.setMode(this.save.camera);
    const key = JSON.stringify(s.graphics);
    if (key !== this.graphicsKey) {
      this.graphicsKey = key;
      this.sharpness.reset();
      this.stage.setGraphics(s.graphics);
      this.stage.setResolution(1);
      this.track?.world.follow(this.stage.profile);
    }
    if (!s.autoQuality) this.stage.setResolution(1);
    // Other settings must not undo an automatic step down.
    if (s.quality !== this.chosenQuality || !s.autoQuality) {
      this.chosenQuality = s.quality;
      this.sharpness.reset();
      this.stage.setResolution(1);
      if (s.quality !== (this.nextQuality ?? this.stage.quality)) void this.changeQuality(s.quality);
    }
    if (this.session) {
      const { player, vehicles } = this.session.sim;
      player.physics.driftAssist = s.driftAssist;
      for (const v of vehicles) v.damage.mode = s.damage;
      if (this.session.ghost) this.session.ghost.run.shown = s.ghost;
    }
  }

  private async changeQuality(q: Quality): Promise<void> {
    this.nextQuality = q;
    if (this.session) await this.stage.compile(q);
    // Another change may have overtaken this one.
    if (this.nextQuality !== q) return;
    this.nextQuality = null;
    this.stage.applyQuality(q);
    this.track?.world.follow(this.stage.profile);
  }

  get music(): Music { return this.audio.music; }
  get gpu(): string { return this.stage.gpu; }
  private songChanged(): void {
    const { song, playing } = this.audio.music, s = this.save.settings;
    s.song = song.id;
    s.musicPaused = !playing;
    this.persist();
    this.ui.songChanged();
    if (this.session && this.state === 'racing') this.session.hud.notify(`♪ ${song.name}`);
  }

  resetProgress(): void {
    this.store.reset();
    this.ghosts.clear();
    this.previewCar(this.save.car);
    this.toast('Progress erased');
    this.go('main');
  }

  ghostOf(track: TrackId, weather: WeatherId): GhostLap | null { return this.ghosts.best(track, weather); }

  private build(id: ScreenId): Screen {
    if (id === 'settings') return settings(this, () => (this.session ? this.showPause() : this.go('main')), !!this.session);
    return { main: screens.mainMenu, modes: screens.modes, setup: screens.setup, tracks: screens.tracks, cars: screens.cars, garage: screens.garage, career: screens.career, challenges: screens.challenges }[id](this);
  }

  go(id: ScreenId): void {
    this.screen = id;
    if (!this.session) {
      this.state = id === 'garage' || id === 'cars' ? 'garage' : 'menu';
      this.garageScene.setView(id === 'garage' ? 'tune' : id === 'cars' ? 'select' : 'menu');
    }
    this.ui.show(this.build(id));
  }
  redraw(): void { this.ui.refresh(this.build(this.screen)); }

  private enterMenu(id: ScreenId): void {
    this.input.driving = false;
    this.input.release();
    this.audio.duck(false);
    this.audio.setTunnel(false);
    this.audio.music.enter('garage');
    this.stage.post.level.speed = this.stage.post.level.nitro = this.stage.post.level.hit = 0;
    this.stage.setScene(this.garageScene.scene);
    this.previewCar(this.save.car);
    this.go(id);
  }

  // --- Race lifecycle ---------------------------------------------------------------------------

  start(config: RaceConfig): void { void this.load({ ...config }); }

  private async load(config: RaceConfig): Promise<void> {
    if (this.state === 'loading') return;
    this.state = 'loading';
    try {
      await this.prepare(config);
    } catch (error) {
      console.error(error);
      this.leave('main');
      this.toast('The race could not be loaded. Try again.');
    }
  }

  private async prepare(config: RaceConfig): Promise<void> {
    const again = JSON.stringify(this.session?.config) === JSON.stringify(config);
    this.input.driving = false;
    // Building a track blocks the page for a while; have the music ready for that long.
    this.audio.music.bridge(6);
    this.ui.show(screens.loading(config));
    this.endSession();
    // Let the loading screen paint before the heavy work blocks the thread.
    await nextFrame();
    await nextFrame();
    await loadBody(this.save.car);
    const key = `${config.track}:${config.weather}:${this.stage.quality}`;
    if (this.track?.key !== key) {
      this.track?.world.dispose();
      this.track = null;
      this.track = { key, world: new LoadedTrack(config.track, config.weather, this.stage) };
    }
    const { world } = this.track, s = this.save.settings, setup = this.save.setups[this.save.car];
    const sim = new Simulation(config, this.save.car, tunedSpec(CARS[this.save.car].spec, setup), this.rivals(config, setup), s, world, Date.now() % 1e6);
    world.builder.raceOnly.visible = !isOpen(config.mode);
    const random = rng(config.opponents * 31 + this.save.races);
    const models = sim.vehicles.map((v) => VehicleModel.prepare(new VehicleModel(v.def, v.isPlayer ? setup.visual : this.rivalLook(v, random), {
      headlight: v.isPlayer, shadows: this.stage.profile.shadowSize > 0, interior: v.isPlayer, lod: true, wet: config.weather === 'rain',
    })));
    const spot = models[0].spot;
    if (spot && this.stage.profile.headlightShadow) { spot.castShadow = true; spot.shadow.mapSize.set(1024, 1024); spot.shadow.bias = -0.002; spot.shadow.camera.near = 2.2; }
    world.scene.add(...models.map((m) => m.root));
    const effects = new VehicleEffects(world.scene, this.stage.profile, config.weather === 'rain', TRACKS[config.track].lampColor);
    this.stage.setScene(world.scene);
    const ghost = GHOST_MODES.includes(config.mode) && !sim.race.sprint ? this.summonGhost(sim, world) : null;
    const goal = CHALLENGES.find((c) => c.id === config.challenge), challenge = goal ? new ChallengeTracker(sim, goal) : null;
    const hud = new Hud(config, sim, this.input, () => this.pause(), ghost?.run, challenge);
    hud.units = s.units;
    const sounds = sim.vehicles.map((v) => new VehicleAudio(this.audio, v, config.weather === 'rain'));
    const tape = isOpen(config.mode) ? null : new ReplayRecorder(sim.vehicles);
    const lab = config.mode === 'drifttest' ? this.openLab(sim, hud) : null;
    sim.onStep = () => { tape?.step(); ghost?.run.step(); challenge?.step(); lab?.test.step(); lab?.mile.step(); };
    this.session = { config, sim, hud, models, sounds, effects, settled: false, after: 0, tape, replay: null, photo: null, ghost, challenge, lab, board: null };
    this.camera.snap(world.path.headingAt(sim.player.road.s));
    // The opening shot plays once; trying the same race again goes straight to it.
    if (!again && !matchMedia('(prefers-reduced-motion: reduce)').matches) this.camera.present(sim.player.road.lat);
    this.updateView(0.016);
    // Send signs, boards and banners to the graphics card now, not when the first of them comes into view.
    world.scene.traverse((o) => { for (const m of [(o as Mesh).material ?? []].flat() as MeshStandardMaterial[]) for (const t of [m.map, m.emissiveMap]) if (t) this.stage.renderer.initTexture(t); });
    await this.stage.compile();
    // The first picture is the slowest: let it pass behind the loading screen.
    this.stage.render(0);
    await nextFrame();
    this.audio.duck(false);
    this.audio.music.enter('road');
    this.ui.show({ el: hud.el }, false);
    (document.activeElement as HTMLElement | null)?.blur();
    this.input.release();
    this.input.driving = true;
    this.state = 'countdown';
    this.governor.settle();
    this.sharpness.settle();
    this.last = performance.now();
  }

  private openLab(sim: Simulation, hud: Hud): NonNullable<Session['lab']> {
    const key = `quarter:${sim.player.def.id}`, { records } = this.save;
    const test = new DriftTest(sim), mile = new QuarterMile(sim), panel = new DriftPanel(test, sim, mile, () => records[key]);
    test.onPlace = mile.onPlace = (yaw) => this.camera.snap(yaw);
    mile.onLight = (left) => { hud.message(left ? String(left) : 'GO!', left ? '' : 'go-text'); this.audio.count(!left); };
    mile.onDone = (slip) => {
      const first = !(records[key] <= slip.time);
      if (first) { records[key] = slip.time; this.store.save(); }
      hud.notify(`${slip.time.toFixed(2)} s, ${Math.round(slip.speed * 3.6)} km/h${first ? ', your best' : ''}`, 'good');
    };
    hud.el.append(panel.el);
    return { test, mile, panel };
  }

  private summonGhost(sim: Simulation, world: LoadedTrack): NonNullable<Session['ghost']> {
    const { track, weather } = sim.config, run = new GhostRun(sim, this.ghosts), model = new GhostModel(world.scene);
    run.shown = this.save.settings.ghost;
    // Every car that could appear: the two saved laps, and one from this race.
    if (run.shown) for (const car of [this.ghosts.get(track, weather, 'standing')?.car, this.ghosts.get(track, weather, 'flying')?.car, sim.player.def.id]) if (car) model.prepare(car);
    return { run, model };
  }

  private rivals(config: RaceConfig, setup: CarSetup): RivalSetup[] {
    const random = rng(Date.now() % 9973), field = FIELD[this.save.car], names = [...RIVALS].sort(() => random() - 0.5);
    const mine = Object.values(setup.perf).reduce((a, b) => a + b, 0) / 7, stage = clamp(Math.round(mine + STAGE_OFFSET[config.difficulty]), 0, 3);
    return names.slice(0, config.opponents).map((r, i) => {
      const car = r.personality === 'drifter' && field.includes('hachi') ? 'hachi' : field[config.mode === 'touge' ? 0 : i % field.length];
      const perf = Object.fromEntries(Object.keys(setup.perf).map((k) => [k, stage])) as CarSetup['perf'];
      return { car, name: r.name, personality: r.personality, spec: tunedSpec(CARS[car].spec, { visual: defaultVisual(car), perf, gearing: { final: 1, first: 1, traction: 0.5 }, owned: [] }) };
    });
  }

  private rivalLook(v: Vehicle, random: () => number): VisualTuning {
    const pick = <T>(a: T[]) => a[Math.floor(random() * a.length)];
    return { ...defaultVisual(v.def.id), body: pick(BODY_COLORS), rim: Math.floor(random() * 5), spoiler: Math.floor(random() * 4), frontBumper: Math.floor(random() * 3), rearBumper: Math.floor(random() * 3), exhaust: Math.floor(random() * 4), lowering: random(), tint: 0.8, neon: random() < 0.4 ? pick(NEON_COLORS.slice(1)) : '' };
  }

  private endSession(): void {
    const s = this.session;
    if (!s) return;
    this.closePhoto(s);
    this.session = null;
    s.sounds.forEach((a) => a.dispose());
    s.models.forEach((m) => m.dispose());
    s.effects.dispose();
    s.ghost?.model.dispose();
    s.lab?.panel.dispose();
    s.sim.dispose();
  }

  private pause(): void {
    if (this.state !== 'racing' && this.state !== 'countdown') return;
    this.state = 'paused';
    this.input.driving = false;
    this.input.release();
    this.audio.duck(true);
    this.showPause();
  }

  private showPause(): void {
    const s = this.session;
    if (!s) return;
    const roaming = isOpen(s.config.mode), testing = s.config.mode === 'drifttest';
    const { race } = s.sim, { mode, laps, track } = s.config, lap = mode === 'circuit' && laps > 1 ? `, lap ${Math.min(race.player.lap, laps)} of ${laps}` : '';
    this.ui.show(screens.pause({
      where: `${TRACKS[track].name}${lap}${race.racers.length > 1 ? `, place ${race.player.position} of ${race.racers.length}` : ''}`,
      roaming, music: this.audio.music,
      resume: () => {
        this.state = s.sim.race.phase === 'countdown' ? 'countdown' : 'racing';
        this.audio.duck(false);
        this.ui.show({ el: this.freshHud(s) }, false);
        this.input.driving = true;
        this.last = performance.now();
      },
      restart: () => this.start(s.config),
      photo: () => this.openPhoto(s),
      settings: () => this.go('settings'),
      quit: () => {
        if (roaming && !testing) { s.sim.player.drift.bank(); this.settle(s); return; }
        this.leave('main');
      },
    }));
  }

  /** The HUD element was removed with the old screen, so clear its exit state before showing it again. */
  private freshHud(s: Session): HTMLElement {
    s.hud.el.classList.remove('leaving');
    s.hud.el.inert = false;
    return s.hud.el;
  }

  private leave(to: ScreenId): void {
    this.endSession();
    this.enterMenu(to);
  }

  /** Pay out and show the result. */
  private settle(s: Session): void {
    if (s.settled) return;
    s.settled = true;
    s.tape?.stop();
    const { race, player } = s.sim, me = race.player, failed = race.end === 'finish' || race.end === null ? null : race.end;
    const result: RaceResult = {
      config: s.config, failed, position: failed ? race.racers.length : me.position, racers: race.racers.length, time: me.finishTime || race.time,
      won: !failed && race.racers.length > 1 && me.position === 1, bestLap: me.bestLap, driftScore: Math.round(player.drift.total), bestChain: player.drift.best, byGap: race.byGap, ghostLap: s.ghost?.run.saved, challengeValue: s.challenge?.value,
    };
    const reward = this.progress.settle(result);
    this.state = failed ? 'gameover' : 'finished';
    this.input.driving = false;
    this.input.release();
    if (s.config.mode === 'freeroam') { this.toast(`Banked ${result.driftScore.toLocaleString('en-US')} points for ${reward.credits.toLocaleString('en-US')} cr`); this.leave('main'); return; }
    if (failed || (reward.challenge ? !reward.challenge.medal : race.racers.length > 1 && me.position > 3)) this.audio.lose(); else this.audio.win();
    const ended = this.state, show = () => {
      this.state = ended;
      const screen = screens.results(result, reward, { save: this.save, order: () => standings(race, failed), behind: failed ? null : shortfall(race), restart: () => this.start(s.config), replay: () => this.watch(s, show), garage: () => this.leave('garage'), menu: () => this.leave(s.config.careerEvent ? 'career' : s.config.challenge ? 'challenges' : 'main') });
      s.board = screen.update;
      this.ui.show(screen);
    };
    show();
  }

  // --- Replay -----------------------------------------------------------------------------------

  private watch(s: Session, done: () => void): void {
    if (!s.tape || s.replay) return;
    const { sim } = s, player = new ReplayPlayer(s.tape, sim.vehicles, sim.path), camera = new ReplayCamera(this.stage.camera, sim.path);
    let watched = 0;
    const screen = replayScreen({
      player, camera, names: sim.race.racers.map((r) => r.name),
      watching: () => watched,
      watch: (car) => { watched = car; },
      pick: () => this.sound('pick'),
      exit: () => this.stopWatching(s, done),
    });
    s.ghost?.model.hide();
    s.replay = { player, camera, screen, get car() { return watched; } };
    s.models.forEach((m) => m.repair());
    this.state = 'replay';
    this.ui.show(screen);
  }

  private stopWatching(s: Session, done: () => void): void {
    if (!s.replay) return;
    s.replay.player.dress(s.models, true);
    s.replay.player.release();
    s.replay = null;
    s.effects.clear();
    s.sim.collisions.contacts.length = 0;
    this.camera.snap(s.sim.path.headingAt(s.sim.player.road.s));
    this.audio.duck(false);
    done();
  }

  private playReplay(s: Session, r: Replay, dt: number): void {
    if (r.player.jumped) s.effects.clear();
    const jumped = r.player.jumped, passed = r.player.advance(dt, s.sim.collisions.contacts);
    r.player.dress(s.models);
    this.audio.duck(!r.player.playing);
    this.updateView(passed, jumped);
    r.screen.update(dt);
  }

  // --- Photo mode -------------------------------------------------------------------------------

  /** Opened from the pause menu: the race stands still while the camera, sky and light change. */
  private openPhoto(s: Session): void {
    if (s.photo) return;
    const { stage } = this, { sim } = s, cam = stage.camera, { path, terrain } = sim;
    const from = { position: cam.position.clone(), quaternion: cam.quaternion.clone(), fov: cam.fov };
    const camera = new PhotoCamera(cam, {
      path, ground: (x, z) => terrain?.heightAt(x, z) ?? 0,
      clear: (a, dir, max) => sim.world.clear(a, dir, max),
      cars: sim.vehicles.map((v, i) => ({ position: s.models[i].root.position, rotation: s.models[i].root.quaternion, width: v.def.dims.width, length: v.def.dims.length })),
    });
    const look = plainLook(s.config.weather, TRACKS[s.config.track].hour), screen = photoScreen({
      camera, look, touch: this.input.touchDevice, effects: stage.canGrade,
      changed: () => this.applyLook(s, look), pick: () => this.sound('pick'), toast: (t) => this.toast(t),
      save: () => void this.savePhoto(s),
      exit: () => { this.closePhoto(s); this.state = 'paused'; this.showPause(); },
    });
    s.photo = { camera, screen, look, from, controls: new PhotoControls(stage.renderer.domElement, camera, () => screen.reveal()) };
    s.ghost?.model.hide();
    this.state = 'photo';
    stage.setStudio(true);
    this.applyLook(s, look);
    this.ui.show(screen);
  }

  private applyLook(s: Session, look: PhotoLook): void {
    const { post } = this.stage;
    this.track!.world.weather.setLook(look.weather, look.time);
    s.models.forEach((m) => m.setLights(look.lights));
    this.stage.brightness = look.brightness;
    post.grade.glow = look.glow;
    post.grade.streak = 1;
    post.grade.mono = look.tone === 'mono' ? 1 : 0;
    post.grade.tint.set(...TONES[look.tone]);
    post.level.speed = look.speed;
    post.level.nitro = post.level.hit = 0;
  }

  private holdPhoto(p: Photo, dt: number): void {
    p.controls.update(dt);
    p.camera.update(dt);
    this.track!.world.weather.still(this.stage.camera.position, p.camera.sheltered);
    p.screen.update();
  }

  private async savePhoto(s: Session): Promise<void> {
    const blob = await this.stage.capture().catch(() => null);
    if (!blob) { this.toast('The photo could not be saved'); return; }
    const link = document.createElement('a'), url = URL.createObjectURL(blob);
    link.href = url;
    link.download = `nightshift-${s.config.track}-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}.png`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    this.sound('buy');
    this.toast('Photo saved');
  }

  /** Put the race back exactly as it was. */
  private closePhoto(s: Session): void {
    const p = s.photo;
    if (!p) return;
    s.photo = null;
    p.controls.dispose();
    this.applyLook(s, plainLook(s.config.weather, TRACKS[s.config.track].hour));
    this.stage.setStudio(false);
    this.stage.post.grade.streak = 0;
    const cam = this.stage.camera;
    cam.position.copy(p.from.position);
    cam.quaternion.copy(p.from.quaternion);
    cam.fov = p.from.fov;
    cam.updateProjectionMatrix();
  }

  // --- Frame ------------------------------------------------------------------------------------

  private frame(now: number): void {
    if (this.pacer.skip(now / 1000)) return;
    const raw = (now - this.last) / 1000, dt = clamp(raw, 0.0001, 0.05);
    this.last = now;
    this.time += dt;
    this.input.update(dt, this.session?.sim.player.physics.planarSpeed ?? 0);
    if (this.state === 'loading') return;
    this.fps.frame(raw, this.stage);
    const s = this.session;
    if (!s) {
      this.garageScene.update(dt, this.stage.camera);
    } else if (s.photo) {
      this.holdPhoto(s.photo, dt);
    } else if (s.replay) {
      this.playReplay(s, s.replay, dt);
    } else if (this.state !== 'paused') {
      s.sim.update(dt, s.lab ? s.lab.test.controls(this.input.controls) : this.input.controls);
      s.lab?.panel.update(dt, this.state === 'racing');
      this.handleEvents(s);
      if (this.session !== s) return;
      this.updateView(dt);
      s.hud.update(dt);
      if (s.sim.race.phase === 'ended' && !s.settled) {
        s.after += dt;
        // Hand the car to the autopilot so it rolls on behind the results.
        if (s.sim.race.end === 'finish') s.sim.enableAutopilot();
        else Object.assign(this.input.controls, { throttle: 0, brake: 0.6, nitro: false });
        if (s.after > 1.6) this.settle(s);
      }
      s.board?.();
      this.watchFrameRate(raw);
    }
    if (s) for (const m of s.models) m.setDistance(m.root.position.distanceTo(this.stage.camera.position));
    this.stage.render(dt);
  }

  private handleEvents(s: Session): void {
    const { race, player } = s.sim, { hud } = s;
    for (const e of race.events) {
      if (e.type === 'count' || e.type === 'go') this.track?.world.signal(e.type === 'go' ? 0 : e.value);
      if (e.type === 'count') { hud.message(String(e.value)); this.audio.count(false); }
      else if (e.type === 'go') { hud.message('GO!', 'go-text'); this.audio.count(true); if (this.state === 'countdown') this.state = 'racing'; }
      else if (e.type === 'checkpoint') { this.audio.checkpoint(); if (e.bonus) hud.notify(`+${e.bonus.toFixed(0)} seconds`, 'good'); }
      else if (e.type === 'lap' && !isOpen(s.config.mode)) hud.notify(`${s.sim.race.sprint ? '402 m' : `Lap ${e.lap}`}: ${Math.floor(e.time / 60)}:${(e.time % 60).toFixed(2).padStart(5, '0')}${e.best && e.lap > 1 ? ', best' : ''}`, e.best ? 'good' : 'plain');
      else if (e.type === 'reset') { this.camera.snap(s.sim.path.headingAt(player.road.s)); hud.notify('Back on the road'); }
      else if (e.type === 'end') { this.input.driving = false; if (e.reason === 'finish') hud.message('FINISH', 'go-text'); }
    }
    race.events.length = 0;
    if (player.physics.thrown) { hud.notify(player.physics.thrown, 'good'); player.physics.thrown = null; }
    if (player.physics.launched) { hud.notify(player.physics.launched, player.physics.launched === 'Perfect launch' ? 'good' : 'bad'); player.physics.launched = null; }
    for (const e of player.drift.events) {
      if (e.type === 'bank') { hud.notify(`+${e.points.toLocaleString('en-US')} drift`, 'good'); this.audio.bank(Math.min(e.multiplier, 7)); }
      else if (e.type === 'link') { hud.link(); this.audio.link(e.multiplier); }
      else if (e.type === 'lost') { hud.notify('Drift lost', 'bad'); this.audio.lost(); }
    }
    player.drift.events.length = 0;
    for (const e of s.challenge?.events ?? []) { hud.notify(e.text, e.tone); if (e.tone === 'good') this.audio.bank(3); }
    if (s.challenge) s.challenge.events.length = 0;
  }

  /** @param dt time that passed in the picture: slowed down or zero in a replay */
  private updateView(dt: number, jumped = false): void {
    const s = this.session!, { sim, models, sounds, replay } = s, focus = replay?.car ?? 0, player = sim.vehicles[focus], world = this.track!.world, { physics } = player;
    const sheltered = world.path.inRange(player.road.s, world.path.def.tunnels) && Math.abs(player.road.lat) < world.path.wall + 2;
    sim.vehicles.forEach((v, i) => {
      models[i].pose(v.physics, sim.alpha);
      const p = v.physics, right = this.v.copy(p.position).sub(this.stage.camera.position), dist = right.length();
      const side = right.dot(this.n.set(1, 0, 0).applyQuaternion(this.stage.camera.quaternion)) / Math.max(dist, 4);
      sounds[i].update(dt, dist, v.isPlayer ? 0 : side, sheltered);
      models[i].update(dt, p, p.gear > 0 ? v.controls.brake > 0.1 || p.frozen : v.controls.throttle > 0.1, v.nitro.active, sounds[i].popped);
      if (v.damage.pending.length) {
        s.tape?.dent(i, v.damage.pending, v.damage.front, v.damage.rear);
        models[i].dent(v.damage.pending);
        models[i].setLooseness(v.damage.front, v.damage.rear);
        v.damage.pending.length = 0;
      }
    });
    if (!replay) this.shakePad(player);
    if (player.impact > 1 && !replay) { this.camera.hit(player.impact); this.hitFx = Math.max(this.hitFx, clamp01(player.impact / 14)); }
    for (const v of sim.vehicles) v.impact = 0;

    const cam = this.stage.camera, ground = world.terrain ? world.terrain.heightAt(cam.position.x, cam.position.z) : -10;
    if (replay) replay.camera.update(dt, player, jumped);
    else {
      this.camera.update(dt, player, models[0], ground, sim.race.phase === 'ended' && s.after > 0.7, world.path);
      s.tape?.touch(sim.collisions.contacts);
      if (s.ghost) {
        const { run, model } = s.ghost, on = run.pose(sim.alpha);
        model.update(dt, on, run.rival?.car ?? null, run.position, run.rotation, models[0].root.position);
      }
    }
    s.effects.update(dt, sim, this.stage.renderer.domElement.height, physics.position);
    world.update(this.time, player.road.s);
    this.audio.setTunnel(sheltered);

    // The mirror lies in the road under the car and tilts with the gradient.
    const i = Math.max(0, player.road.index), slope = world.path.slope[i];
    const onRoad = Math.abs(player.road.lat) < world.path.wall + 1;
    this.v.copy(models[focus].root.position).setY(onRoad ? player.road.y : 0);
    this.stage.setMirrorPlane(this.v, onRoad ? this.n.set(-world.path.tx[i] * slope, 1, -world.path.tz[i] * slope).normalize() : this.n.set(0, 1, 0));
    this.stage.useMirror = true;
    this.stage.wet = world.weather.live.uWet.value;
    world.weather.update(dt, models[focus].root.position, physics.forward, this.v, this.n, cam.position, physics.velocity, sheltered);

    this.hitFx = damp(this.hitFx, 0, 6, dt);
    const fx = this.stage.post.level;
    // Speed blur belongs to the driver's view, not to a camera by the road.
    fx.speed = replay ? 0 : clamp01((physics.planarSpeed - 20) / 60);
    fx.nitro = damp(fx.nitro, player.nitro.active && !replay ? 1 : 0, 6, dt);
    fx.hit = this.hitFx;
  }

  /** What the hands would feel: tyres letting go, kerbs and hits. */
  private shakePad(car: Vehicle): void {
    const p = car.physics;
    if (this.state !== 'racing') return;
    if (car.impact > 1) this.input.rumble(clamp01(car.impact / 10), 0.6, 220);
    else if (p.grounded && p.planarSpeed > 5) this.input.rumble(p.mods.offroad ? 0.25 : 0, p.driftAmount * 0.35 * clamp01(Math.abs(p.slipAngle) * 2) + (car.nitro.active ? 0.2 : 0), 90);
  }

  /** Keep the frame rate playable without touching the quality the player chose in the settings. */
  private watchFrameRate(raw: number): void {
    const { autoQuality, quality } = this.save.settings;
    if (!autoQuality || this.state !== 'racing') return;
    // Sharpness goes first, in small steps nobody notices; whole effects only when that is used up.
    const scale = this.sharpness.frame(raw);
    if (scale !== this.stage.resolution) { this.stage.setResolution(scale); this.governor.settle(); return; }
    // At full sharpness the quality level may still be climbing back to what was chosen.
    if (!this.sharpness.exhausted && !(scale === 1 && this.stage.quality !== quality)) return;
    const next = this.governor.frame(raw, this.stage.quality, quality);
    if (!next) return;
    void this.changeQuality(next);
    this.sharpness.reset();
    this.stage.setResolution(1);
    this.session?.hud.notify(`Graphics set to ${next}`);
  }
}
