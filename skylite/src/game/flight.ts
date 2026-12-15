// A flight session: one aircraft in the world. Owns the simulation, the world/terrain,
// the scene graph, cameras, cockpit, HUD, touch controls and audio, and runs the
// fixed-step physics loop (120 Hz) with interpolated rendering and a floating origin.
import * as THREE from 'three';
import { AircraftSim } from '../physics/aircraft';
import type { SimSnapshot } from '../physics/aircraft';
import type { AircraftDef } from '../physics/types';
import { Assists, type PilotInput } from '../physics/assists';
import { Autopilot } from '../physics/autopilot';
import { NavSystem, NAVAIDS } from './nav';
import { FailureManager, type FailureTarget } from './failures';
import { Tablet } from '../ui/tablet';
import { trimSim } from '../physics/trim';
import { AIRCRAFT } from '../aircraft';
import { WorldEnvironment } from '../world/world';
import { WEATHER_PRESETS, type WeatherParams } from '../world/weather';
import { LANDMARKS, ensureTownsNear } from '../world/features';
import { WorldDetail } from '../render/worldDetail';
import { WeatherFx } from '../render/weatherFx';
import { cloudDensity, cloudValue } from '../world/cloudField';
import { TerrainLOD } from '../world/terrainLOD';
import { AIRPORT_GEO, LAKES, findWaterSpot, meshHeight, waterLevel } from '../world/terrain';
import { AIRPORTS, type Airport, runwayNames } from '../world/airports';
import { SkySystem } from '../render/sky';
import { AircraftModel, type Livery } from '../render/aircraftMesh';
import { AirportView } from '../render/airportView';
import { CameraRig } from '../render/cameras';
import { Cockpit } from '../render/cockpit';
import type { RenderSystem } from '../render/renderer';
import { Hud, type Warning } from '../ui/hud';
import { liveryFor } from '../ui/hangar';
import { TouchControls, type InputAction } from '../ui/touch';
import type { InstrumentFailures } from '../ui/instruments';
import type { AudioEngine } from '../audio/audio';
import { presetValues, saveSettings, type Settings } from '../core/settings';
import { t } from '../core/i18n';
import * as store from '../core/storage';
import { CrashController, crashLabSpawn, type CrashLabConfig } from './crash';

export type StartKind = 'runway' | 'air' | 'final' | 'apron' | 'water';

/** can this aircraft sit on water (pontoons or a hull)? */
export const canFloat = (d: AircraftDef) => !!d.floats?.length;
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

export const SEASONS: Record<Season, { day: number; snowline: number; temp: number; tint: [number, number, number]; trees: [number, number, number] }> = {
  spring: { day: 110, snowline: 1500, temp: -5, tint: [0.96, 1.05, 0.94], trees: [0.95, 1.08, 0.95] },
  summer: { day: 185, snowline: 2600, temp: 0, tint: [1, 1, 1], trees: [1, 1, 1] },
  autumn: { day: 290, snowline: 1900, temp: -6, tint: [1.1, 0.96, 0.8], trees: [1.3, 0.9, 0.55] },
  winter: { day: 20, snowline: 300, temp: -16, tint: [0.97, 0.98, 1.02], trees: [0.8, 0.86, 0.9] }
};

/** Landmarks found so far (stored on the device). */
export function foundLandmarks(): string[] {
  try { return JSON.parse(localStorage.getItem('skylite.landmarks') ?? '[]') as string[]; } catch { return []; }
}

export interface FlightConfig {
  aircraft: string;
  airport: string;
  runway: number;      // runway index at the airport
  end: 0 | 1;          // which end (0 = as defined, 1 = reciprocal)
  start: StartKind;
  weather: string;
  hours: number;
  fuel: number;        // 0..1 of capacity
  livery?: Livery;
  crashLab?: CrashLabConfig;
  season?: Season;
  /** fine-tuned weather on top of the preset */
  wx?: Partial<WeatherParams>;
}

export interface SavedFlight { cfg: FlightConfig; snap: SimSnapshot; hours: number; savedAt: number; weatherTime: number }

export const DT = 1 / 120;
const KT = 0.514444;
const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _c = new THREE.Color();

export class FlightSession {
  cfg: FlightConfig;
  def: AircraftDef;
  env = new WorldEnvironment();
  sim: AircraftSim;
  assists = new Assists();
  ap = new Autopilot();
  nav = new NavSystem();
  failures = new FailureManager();
  apFailed = false;
  private tablet: Tablet | null = null;
  /** weather radar return 0..1 at a world point: cloud cells × precipitation */
  private radarFn = (x: number, z: number): number => {
    const p = this.env.weather.p;
    const wet = Math.max(p.rain, p.snow * 0.6, p.storm);
    if (wet < 0.05) return 0;
    const cx = x - this.wfx.drift.x, cz = z - this.wfx.drift.y;
    if (cloudDensity(cx, cz, p.clouds) < 0.3) return 0;
    // precipitation cells: a finer sample of the same field, thresholded by how wet it is
    const cell = cloudValue(cx * 0.7 + 9100, cz * 0.7 - 4700);
    return Math.max(0, Math.min(1, (cell - (1 - wet * 0.42)) / 0.25));
  };
  scene = new THREE.Scene();
  worldRoot = new THREE.Group();
  origin = new THREE.Vector3();
  terrain: TerrainLOD;
  airports: AirportView;
  sky: SkySystem;
  model: AircraftModel;
  cockpit: Cockpit;
  cams: CameraRig;
  hud: Hud;
  touch: TouchControls;
  container: HTMLDivElement;
  paused = false;
  ready = false;
  ended = false;
  slowmo = 1;
  onExit: () => void = () => {};
  onOpenSettings: () => void = () => {};

  private acc = 0;
  prevPos = new THREE.Vector3();
  prevQ = new THREE.Quaternion();
  private curPos = new THREE.Vector3();
  curQ = new THREE.Quaternion();
  private renderDatum = new THREE.Vector3();
  private renderQ = new THREE.Quaternion();
  private datumWorld = new THREE.Vector3();
  private raf = 0;
  private last = 0;
  private lastRender = 0;
  time = 0;
  detail: WorldDetail;
  wfx: WeatherFx;
  private landmarkTimer = 0;
  private sea: THREE.Mesh;
  private lakes: THREE.Group;
  private waterMat: THREE.MeshStandardMaterial;
  private history: { t: number; snap: SimSnapshot }[] = [];
  private histTimer = 0;
  private saveTimer = 20;
  private airborneTime = 0;
  private lastVs = 0;
  crash!: CrashController;
  private impactCooldown = 0;
  private starterTimer = 0;
  private loadingEl: HTMLDivElement;
  private debugEl: HTMLPreElement;
  private overlay: HTMLDivElement | null = null;
  private loadStart = 0;
  private span = 10;
  private len = 8;
  private lastDist = 0;
  private warnBeep = 0;
  private fail: InstrumentFailures = { pitotFrozen: false, vacuum: false, electrics: false, frozenIas: 0 };
  private input: PilotInput = { pitch: 0, roll: 0, yaw: 0, throttle: 0, brake: 0, trimRate: 0 };
  private ray = new THREE.Raycaster();
  private stepMs = 0;
  private visHandler = () => this.onVisibility();
  private hideHandler = () => { this.autosave(); };
  private resizeHandler = () => this.onResize();

  constructor(cfg: FlightConfig, public rs: RenderSystem, public settings: Settings, public audio: AudioEngine, uiRoot: HTMLElement, resume?: SavedFlight) {
    this.cfg = cfg;
    this.def = AIRCRAFT[cfg.aircraft] ?? Object.values(AIRCRAFT)[0];
    const season = SEASONS[cfg.season ?? 'summer'];
    const wp: WeatherParams = { ...(WEATHER_PRESETS[cfg.weather] ?? WEATHER_PRESETS.clear), ...(cfg.wx ?? {}) };
    if (!cfg.wx || cfg.wx.tempC === undefined) wp.tempC += season.temp;
    this.env.weather.set(wp, true);
    // winter: lowland snow on the ground when it is cold enough; wet paved surfaces in rain
    if (cfg.season === 'winter' && wp.tempC < 2) this.env.snowCover = 1;
    this.env.wet = Math.max(wp.rain, wp.snow * 0.6);
    this.env.standingWater = Math.max(0, wp.rain - 0.6) * 2;
    this.sim = new AircraftSim(this.def, this.env);
    this.assists.level = settings.assist;
    const pv = presetValues(settings.preset, settings.batterySaver);

    // ---- scene
    this.scene.add(this.worldRoot);
    this.terrain = new TerrainLOD(Math.max(2, Math.min(4, (navigator.hardwareConcurrency || 4) - 2)));
    this.terrain.treeDensityScale = pv.trees;
    this.terrain.maxLevelOffset = pv.terrainCoarse;
    this.terrain.snowline = this.env.snowCover > 0.5 ? -100 : season.snowline;
    this.terrain.uniforms.uTint.value.setRGB(...season.tint);
    this.terrain.treeMaterial.color.setRGB(...season.trees);
    this.worldRoot.add(this.terrain.group);
    this.airports = new AirportView(this.terrain.uniforms.uDetail.value);
    this.worldRoot.add(this.airports.group);
    this.sky = new SkySystem(rs.renderer, this.scene);
    this.sky.hours = cfg.hours;
    this.sky.dayOfYear = season.day;
    this.detail = new WorldDetail();
    this.detail.quality = pv.trees;
    this.worldRoot.add(this.detail.group);
    this.wfx = new WeatherFx();
    this.wfx.quality = pv.trees;
    this.wfx.onThunder = (d) => this.audio.thunder(d);
    this.scene.add(this.wfx.group);
    this.worldRoot.add(this.wfx.worldGroup);
    this.sky.sun.castShadow = pv.shadows;
    this.sky.sun.shadow.mapSize.set(pv.shadowSize, pv.shadowSize);
    // water: an ocean plane following the camera plus one disc per lake
    this.waterMat = new THREE.MeshStandardMaterial({ color: 0x1b4560, roughness: 0.12, metalness: 0.25 });
    this.sea = new THREE.Mesh(new THREE.PlaneGeometry(600000, 600000).rotateX(-Math.PI / 2), this.waterMat);
    this.sea.receiveShadow = true;
    this.scene.add(this.sea);
    this.lakes = new THREE.Group();
    for (const l of LAKES) {
      const m = new THREE.Mesh(new THREE.CircleGeometry(l.r * 1.75, 64).rotateX(-Math.PI / 2), this.waterMat);
      m.position.set(l.x, l.level, l.z);
      m.receiveShadow = true;
      this.lakes.add(m);
    }
    this.worldRoot.add(this.lakes);
    // aircraft
    const livery = cfg.livery ?? liveryFor(this.def.id);
    this.model = new AircraftModel(this.def, livery, true);
    this.model.setRegistration(livery.registration ?? '');
    this.model.enableLandingLight(pv.landingLight);
    this.model.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.scene.add(this.model.root);
    const box = new THREE.Box3().setFromObject(this.model.root);
    const sz = box.getSize(_v);
    this.span = Math.max(sz.x, 4); this.len = Math.max(sz.z, 4);
    this.cockpit = new Cockpit(this.sim, settings.preset === 'low' ? 0.6 : settings.preset === 'medium' ? 0.8 : 1);
    this.model.root.add(this.cockpit.group);
    this.cams = new CameraRig(rs.aspect);
    this.cams.shake = settings.reducedShake ? 0.25 : 1;
    this.cams.groundAt = (x, z) => Math.max(meshHeight(x, z), waterLevel(x, z));

    // ---- UI
    this.container = document.createElement('div');
    this.container.className = 'flight';
    uiRoot.appendChild(this.container);
    this.hud = new Hud(this.container, settings);
    this.touch = new TouchControls(this.container, settings);
    this.touch.onAction = (a) => this.action(a);
    this.touch.showScooper(!!this.def.scooper);
    this.ap.onDisconnect = (why) => { this.hud.flash(`AP ${why}`, 2.5); this.audio.beep(600, 0.6); this.updateLabels(); };
    this.failures.onFail = () => { this.audio.beep(900, 0.4); };
    {
      // NAV1 pre-tuned: the ILS of the chosen runway end, else the field's VOR
      const ap0 = this.airport(), rw0 = ap0.runways[Math.min(cfg.runway, ap0.runways.length - 1)];
      const crs = ((rw0.heading + (cfg.end ? 180 : 0)) * Math.PI) / 180;
      const ils = NAVAIDS.find((n) => n.airport === ap0.id && n.kind === 'ILS' && Math.abs(Math.atan2(Math.sin(n.course! - crs), Math.cos(n.course! - crs))) < 0.05);
      const vor = NAVAIDS.find((n) => n.airport === ap0.id && n.kind === 'VOR');
      if (ils) this.nav.tune(ils); else if (vor) { this.nav.tune(vor); this.nav.obs = crs; }
    }
    this.touch.onLook = (dx, dy) => this.cams.look(dx, dy);
    this.touch.onZoom = (f) => this.cams.zoom(f);
    this.bindTap();
    this.loadingEl = document.createElement('div');
    this.loadingEl.className = 'loading';
    this.loadingEl.innerHTML = `<div class="spinner"></div><div class="ltext">${t('loading')}</div>`;
    this.container.appendChild(this.loadingEl);
    this.debugEl = document.createElement('pre');
    this.debugEl.className = 'debug';
    this.debugEl.style.display = settings.showDebug ? '' : 'none';
    this.container.appendChild(this.debugEl);

    // ---- place the aircraft
    if (resume) {
      this.sim.restore(resume.snap);
      this.sky.hours = resume.hours;
      this.env.weather.time = resume.weatherTime;
      this.touch.setThrottle(this.sim.controls.throttle);
      this.paused = true;
    } else this.spawn();
    this.prevPos.copy(this.sim.pos); this.prevQ.copy(this.sim.q);
    this.curPos.copy(this.sim.pos); this.curQ.copy(this.sim.q);
    this.sim.datumWorld(this.datumWorld);
    this.origin.set(Math.round(this.datumWorld.x / 100) * 100, 0, Math.round(this.datumWorld.z / 100) * 100);
    this.cams.setMode(this.def.id === 'glider' || cfg.start !== 'apron' ? 'chase' : 'cockpit');
    this.crash = new CrashController(this);
    this.audio.setAircraft(this.sim);
    this.updateLabels();
    document.addEventListener('visibilitychange', this.visHandler);
    window.addEventListener('pagehide', this.hideHandler);
    window.addEventListener('resize', this.resizeHandler);
    this.rs.onLost = () => { this.paused = true; };
    this.rs.onRestored = () => { this.cockpit.texture.needsUpdate = true; };
    this.loadStart = performance.now();
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  // ------------------------------------------------------------ spawn
  private airport(): Airport { return AIRPORTS.find((a) => a.id === this.cfg.airport) ?? AIRPORTS[0]; }

  private spawn(): void {
    const cfg = this.cfg, sim = this.sim, def = this.def;
    const ap = this.airport();
    const geo = AIRPORT_GEO.find((g) => g.ap === ap)!;
    const rw = ap.runways[Math.min(cfg.runway, ap.runways.length - 1)];
    const hdgDeg = rw.heading + (cfg.end ? 180 : 0);
    const h = (hdgDeg * Math.PI) / 180;
    const dir = { x: Math.sin(h), z: -Math.cos(h) };
    const cx = ap.x + (rw.offset?.[0] ?? 0), cz = ap.z + (rw.offset?.[1] ?? 0);
    // fuel
    sim.fuel = sim.fuel.map((_, i) => def.tanks[i].capacity * clamp(cfg.fuel, 0.05, 1));
    sim.updateMass();
    if (cfg.crashLab) { crashLabSpawn(sim, cfg.crashLab); sim.updateMass(); this.touch.setThrottle(sim.controls.throttle); return; }
    let start = cfg.start;
    if (!def.engines.length && (start === 'runway' || start === 'apron')) start = 'air'; // gliders: launch in the air (winch/aerotow later)
    const thrX = cx - dir.x * (rw.length / 2 - Math.min(40, rw.length * 0.1)), thrZ = cz - dir.z * (rw.length / 2 - Math.min(40, rw.length * 0.1));
    if (start === 'water' && !canFloat(def)) start = 'runway';
    if (start === 'water') {
      const w = findWaterSpot(ap.x + (ap.id === 'SKCV' ? 3000 : 0), ap.z, 90000);
      if (w) {
        sim.placeOnGround(w.x, w.z, w.heading);
        sim.controls.gearDown = false; sim.gearPos = def.gear.some((g) => g.retract) ? 0 : 1;
        sim.startEngines(true);
        sim.controls.throttle = 0;
        sim.updateMass();
        return;
      }
      start = 'runway';
    }
    if (start === 'runway') {
      sim.placeOnGround(thrX, thrZ, h);
      sim.startEngines(true);
      sim.controls.throttle = 0;
    } else if (start === 'apron') {
      let ax = thrX, az = thrZ, ah = h;
      const p = ap.paved?.[0];
      if (p) {
        const h0 = (ap.runways[0].heading * Math.PI) / 180;
        const along = p[0], across = p[1];
        ax = ap.x + along * Math.sin(h0) + across * Math.cos(h0);
        az = ap.z - along * Math.cos(h0) + across * Math.sin(h0);
        ah = across > 0 ? h0 - Math.PI / 2 : h0 + Math.PI / 2;
      }
      sim.placeOnGround(ax, az, ah);
      sim.controls.parkingBrake = true;
      for (const e of sim.engines) { e.running = false; e.omega = 0; e.n1 = 0; }
      sim.controls.throttle = 0;
      if (this.settings.assist === 'easy') sim.startEngines(true);
    } else {
      const final = start === 'final';
      const dist = final ? 5000 : 3000;
      const alt = final ? geo.elev + dist * Math.tan((3 * Math.PI) / 180) + 15 : geo.elev + 900;
      const x = thrX - dir.x * dist, z = thrZ - dir.z * dist;
      const s = def.speeds;
      // jets start at 250 kt (the speed limit below 10 000 ft), others near cruise
      const ias = final ? s.vref * 1.05 : def.engines.length ? (def.engines[0].type === 'jet' ? Math.min(250, s.cruise * 0.9) : s.cruise * 0.9) : s.bestGlide;
      if (final) {
        sim.controls.flapLever = Math.max(0, def.flapDetents.length - 2);
        sim.flap = def.flapDetents[sim.controls.flapLever];
      }
      // trim at altitude, then put it back on the approach path
      const tas = ias * KT * Math.sqrt(1.225 / Math.max(0.6, this.rhoAt(alt)));
      sim.placeInAir(x, alt, z, h, tas);
      if (final) { sim.controls.gearDown = true; sim.gearPos = 1; }
      const gamma = final ? -Math.tan((3 * Math.PI) / 180) : def.engines.length ? 0 : -1 / 30;
      const tr = trimSim(sim, ias, 25, gamma, def.engines.length ? undefined : 0);
      const thr = sim.controls.throttle, trim = sim.controls.trim;
      sim.placeInAir(x, alt, z, h, tas, tr.alpha + gamma);
      if (final) { sim.controls.gearDown = true; sim.gearPos = 1; }
      // fly along the path, not level
      sim.vel.set(dir.x * tas * Math.cos(gamma), tas * Math.sin(gamma), dir.z * tas * Math.cos(gamma));
      sim.controls.throttle = thr; sim.controls.trim = trim; sim.controls.pitch = 0;
      this.touch.setThrottle(thr);
    }
    sim.updateMass();
  }

  private rhoAt(alt: number): number { return 1.225 * Math.pow(1 - 2.2558e-5 * alt, 4.2559); }

  // ------------------------------------------------------------ events
  private bindTap(): void {
    let down: { x: number; y: number; t: number; id: number } | null = null;
    this.container.addEventListener('pointerdown', (e) => {
      if (e.target !== this.container && !(e.target as HTMLElement).classList.contains('controls')) return;
      down = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId };
    });
    this.container.addEventListener('pointerup', (e) => {
      if (!down || down.id !== e.pointerId) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      const quick = performance.now() - down.t < 350;
      down = null;
      this.audio.start();
      if (moved < 10 && quick && this.cams.isInside) this.cockpitTap(e.clientX, e.clientY);
    });
  }

  private cockpitTap(x: number, y: number): void {
    const rect = this.rs.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1);
    this.ray.setFromCamera(ndc, this.cams.camera);
    const sw = this.cockpit.tap(this.ray);
    if (!sw || sw === 'panel') return;
    this.audio.beep(1200, 0.03);
    const on = this.cockpit.switches[sw];
    if (sw === 'landing') this.model.enableLandingLight(on);
    if (sw === 'master') this.fail.electrics = !on;
    this.hud.flash(`${sw.toUpperCase()} ${on ? 'ON' : 'OFF'}`, 1.2);
  }

  action(a: InputAction): void {
    const sim = this.sim, c = sim.controls, def = this.def;
    this.audio.start();
    switch (a) {
      case 'flapsUp': c.flapLever = Math.max(0, c.flapLever - 1); this.hud.flash(`${t('flaps')} ${this.flapText()}`, 1.5); break;
      case 'flapsDown': c.flapLever = Math.min(def.flapDetents.length - 1, c.flapLever + 1); this.hud.flash(`${t('flaps')} ${this.flapText()}`, 1.5); break;
      case 'gear':
        if (!def.gear.some((g) => g.retract)) { this.hud.flash(t('gearFixed'), 1.5); break; }
        if (c.gearDown && sim.tel.onGround) { this.hud.flash(t('gearSquat'), 1.5); break; }
        c.gearDown = !c.gearDown; break;
      case 'camera': this.cams.mode === 'cockpit' ? this.cams.setMode(this.cams.lastExternal) : this.cams.cycleExternal(); this.hud.flash(this.cams.mode, 1); break;
      case 'view': this.cams.toggleFirstThird(); break;
      case 'pause': this.togglePause(); break;
      case 'hud': {
        const order: Settings['hud'][] = ['full', 'minimal', 'off'];
        this.settings.hud = order[(order.indexOf(this.settings.hud) + 1) % 3];
        saveSettings(this.settings); break;
      }
      case 'engine': this.toggleEngine(); break;
      case 'parkBrake': c.parkingBrake = !c.parkingBrake; break;
      case 'spoilerToggle': c.spoiler = c.spoiler > 0.5 ? 0 : 1; break;
      case 'recenter': this.cams.recenter(); break;
      case 'debug':
        this.settings.showDebug = !this.settings.showDebug; saveSettings(this.settings);
        this.debugEl.style.display = this.settings.showDebug ? '' : 'none'; break;
      case 'lights': {
        const on = !this.cockpit.switches.landing;
        this.cockpit.switches.landing = on; this.model.enableLandingLight(on); break;
      }
      case 'autopilot':
        if (!def.autopilot) { this.hud.flash(t('noAutopilot'), 2); break; }
        if (this.ap.on) { this.ap.disengage(); this.audio.beep(600, 0.5); }
        else this.engageAp();
        break;
      case 'rewind': this.rewind(10); break;
      case 'tablet': this.toggleTablet(); break;
      case 'scoop': if (def.scooper) { c.scoop = !c.scoop; this.touch.setLatched('scoop', !!c.scoop); this.hud.flash(t(c.scoop ? 'scoopDown' : 'scoopUp'), 1.5); } break;
      case 'drop': if (def.scooper) { c.drop = !c.drop; this.touch.setLatched('drop', !!c.drop); if (c.drop) this.hud.flash(t('dropping'), 1.5); } break;
    }
    this.updateLabels();
  }

  private flapText(): string {
    const d = this.def.flapDetents[this.sim.controls.flapLever] ?? 0;
    return d === 0 ? 'UP' : `${Math.round(d * 100)}%`;
  }

  private updateLabels(): void {
    const c = this.sim.controls;
    this.touch.setLabel('gear', `${t('gear')} ${c.gearDown ? '▼' : '▲'}`, c.gearDown);
    this.touch.setLabel('parkBrake', t('parkingBrake'), c.parkingBrake);
    this.touch.setLabel('spoilerToggle', '', c.spoiler > 0.5);
    this.touch.setLabel('autopilot', '', this.ap.on);
    this.touch.setLabel('engine', '', this.sim.engines.some((e) => e.running));
  }

  private toggleEngine(): void {
    const es = this.sim.engines;
    if (!es.length) { this.hud.flash(t('noEngine'), 1.5); return; }
    if (es.some((e) => e.running || e.starter)) {
      for (const e of es) { e.magnetos = false; e.starter = false; e.running = false; }
    } else {
      for (const e of es) { e.magnetos = true; if (!e.failed) e.starter = true; }
      this.starterTimer = 10;
      this.hud.flash(t('engineStart'), 2);
    }
  }

  togglePause(force?: boolean): void {
    this.paused = force ?? !this.paused;
    if (this.paused) { this.showPauseMenu(); this.autosave(); }
    else this.closeOverlay();
  }

  // ------------------------------------------------------------ overlays
  private closeOverlay(): void { if (this.tablet) { this.tablet.dispose(); this.tablet = null; } this.overlay?.remove(); this.overlay = null; }
  closeOverlayPublic(): void { this.closeOverlay(); }

  /** Generic overlay with [data-a] buttons. */
  showOverlay(html: string, onAction: (a: string) => void): void {
    this.closeOverlay();
    const o = document.createElement('div');
    o.className = 'overlay';
    o.innerHTML = html;
    o.addEventListener('click', (e) => { const a = (e.target as HTMLElement).dataset?.a; if (a) onAction(a); });
    this.container.appendChild(o);
    this.overlay = o;
  }

  /** Reset interpolation after the sim state was set from outside (replay exit). */
  syncPose(): void { this.prevPos.copy(this.sim.pos); this.prevQ.copy(this.sim.q); this.acc = 0; }

  private showPauseMenu(): void {
    this.closeOverlay();
    const o = document.createElement('div');
    o.className = 'overlay pause';
    o.innerHTML = `<div class="panel"><h2>${t('paused')}</h2>
      <button data-a="resume" class="primary">${t('resumeFlight')}</button>
      <button data-a="replay">${t('watchReplay')}</button>
      <div class="row"><button data-a="r10">⟲ 10 s</button><button data-a="r30">⟲ 30 s</button><button data-a="r60">⟲ 60 s</button></div>
      <button data-a="restart">${t('restart')}</button>
      <button data-a="checklist">${t('checklist')}</button>
      <button data-a="layout">${t('layoutEdit')}</button>
      <button data-a="settings">${t('settings')}</button>
      <button data-a="menu">${t('menu')}</button></div>`;
    o.addEventListener('click', (e) => {
      const a = (e.target as HTMLElement).dataset?.a;
      if (!a) return;
      if (a === 'resume') this.togglePause(false);
      else if (a === 'restart') this.restart();
      else if (a === 'replay') { this.closeOverlay(); this.paused = false; this.crash.enterReplay(); }
      else if (a === 'r10' || a === 'r30' || a === 'r60') { this.paused = false; this.rewind(Number(a.slice(1))); }
      else if (a === 'checklist') this.showChecklist();
      else if (a === 'layout') this.editLayout();
      else if (a === 'settings') this.onOpenSettings();
      else if (a === 'menu') this.exit();
    });
    this.container.appendChild(o);
    this.overlay = o;
  }

  private editLayout(): void {
    this.closeOverlay();
    this.touch.setEditMode(true);
    const bar = document.createElement('div');
    bar.className = 'overlay editbar';
    bar.innerHTML = `<button data-a="reset">${t('layoutReset')}</button><button data-a="done" class="primary">${t('layoutDone')}</button>`;
    bar.addEventListener('click', (e) => {
      const a = (e.target as HTMLElement).dataset?.a;
      if (a === 'reset') this.touch.resetLayout();
      if (a === 'done') { this.touch.setEditMode(false); this.closeOverlay(); this.showPauseMenu(); }
    });
    this.container.appendChild(bar);
    this.overlay = bar;
  }

  private showChecklist(): void {
    this.closeOverlay();
    const o = document.createElement('div');
    o.className = 'overlay';
    const lists = this.def.checklist.map((c) => `<h3>${c.title}</h3><ul>${c.items.map((i) => `<li><label><input type="checkbox"> ${i}</label></li>`).join('')}</ul>`).join('');
    o.innerHTML = `<div class="panel scroll"><h2>${t('checklist')} — ${this.def.name}</h2>${lists}<button data-a="back" class="primary">${t('back')}</button></div>`;
    o.addEventListener('click', (e) => { if ((e.target as HTMLElement).dataset?.a === 'back') { this.closeOverlay(); if (this.paused) this.showPauseMenu(); } });
    this.container.appendChild(o);
    this.overlay = o;
  }

  private toggleTablet(tab?: 'info' | 'map' | 'ap' | 'fail'): void {
    if (this.tablet) { this.closeOverlay(); return; }
    this.closeOverlay();
    const host = {
      sim: this.sim, def: this.def, ap: this.ap, nav: this.nav, env: this.env, failures: this.failures,
      failTarget: () => this.failTarget(),
      engageAp: () => this.engageAp(),
      showChecklist: () => { this.closeOverlay(); this.showChecklist(); },
      close: () => this.closeOverlay()
    };
    this.tablet = new Tablet(this.container, host, tab);
    this.overlay = this.tablet.el;
  }

  failTarget(): FailureTarget {
    const self = this;
    return { sim: this.sim, fail: this.fail, nav: this.nav, get apFailed() { return self.apFailed; }, set apFailed(v: boolean) { self.apFailed = v; if (v && self.ap.on) { self.ap.disengage(); self.updateLabels(); } } };
  }

  engageAp(): void {
    if (!this.def.autopilot) { this.hud.flash(t('noAutopilot'), 2); return; }
    if (this.apFailed || this.fail.electrics) { this.hud.flash(t('apFail'), 2); this.audio.beep(600, 0.5); return; }
    if (this.sim.tel.onGround) return;
    this.ap.engage(this.sim);
    this.updateLabels();
  }

  // ------------------------------------------------------------ rewind & save
  rewind(seconds: number): void {
    const target = this.sim.t - seconds;
    let i = this.history.length - 1;
    while (i > 0 && this.history[i].t > target) i--;
    const h = this.history[i];
    if (!h) { this.hud.flash(t('nothingToRewind'), 1.5); return; }
    this.crash.exitReplay();
    this.closeOverlay();
    this.sim.restore(h.snap);
    this.history.length = i + 1;
    this.prevPos.copy(this.sim.pos); this.prevQ.copy(this.sim.q);
    this.crash.reset(h.t);
    this.ap.disengage();
    this.touch.setThrottle(this.sim.controls.throttle);
    this.hud.flash(`⟲ ${Math.round(seconds)} s`, 1.5);
    this.updateLabels();
  }

  async autosave(): Promise<void> {
    if (!this.ready || this.crash.crashed || this.crash.replay || this.cfg.crashLab || !this.sim.isFinite()) return;
    const s: SavedFlight = { cfg: this.cfg, snap: this.sim.snapshot(), hours: this.sky.hours, savedAt: Date.now(), weatherTime: this.env.weather.time };
    try { await store.put('flight.last', JSON.parse(JSON.stringify(s))); } catch { /* storage unavailable */ }
  }

  private onVisibility(): void {
    if (document.hidden) {
      if (!this.paused) this.togglePause(true);
      this.autosave();
      this.audio.suspend();
    } else {
      this.last = performance.now();
      this.audio.resume();
    }
  }

  private onResize(): void {
    this.rs.resize(true);
    this.cams.camera.aspect = this.rs.aspect;
    this.cams.camera.updateProjectionMatrix();
    this.hud.resize();
  }

  restart(): void {
    this.closeOverlay();
    this.crash.exitReplay();
    this.sim.restore(this.initial);
    this.history = [];
    this.crash.reset(null);
    this.ap.disengage();
    this.prevPos.copy(this.sim.pos); this.prevQ.copy(this.sim.q);
    this.touch.setThrottle(this.sim.controls.throttle);
    this.paused = false;
    this.updateLabels();
  }
  private initial!: SimSnapshot;

  exit(): void {
    this.autosave();
    this.dispose();
    this.onExit();
  }

  // ------------------------------------------------------------ main loop
  private frame = (now: number): void => {
    if (this.ended) return;
    this.raf = requestAnimationFrame(this.frame);
    if (this.rs.contextLost) return;
    const pv = this.rs.maxFps;
    if (pv < 60 && now - this.lastRender < 1000 / pv - 3) return; // battery saver frame cap
    const dtReal = Math.min(0.1, (now - this.last) / 1000);
    this.rs.frameTime(now - this.last);
    this.last = now;
    this.lastRender = now;
    this.time += dtReal;
    const sim = this.sim;

    // wait for the terrain around the spawn point before releasing the aircraft
    if (!this.ready) {
      const waited = (now - this.loadStart) / 1000;
      if ((this.terrain.readyAround() && waited > 0.5) || waited > 20) {
        this.ready = true;
        this.loadingEl.remove();
        this.initial = sim.snapshot();
        if (this.paused) this.showPauseMenu();
      } else {
        const lt = this.loadingEl.querySelector('.ltext');
        if (lt) lt.textContent = `${t('loading')} ${this.terrain.pendingCount ? '(' + this.terrain.pendingCount + ')' : ''}`;
      }
    }

    // input
    const inp = this.touch.update(dtReal);
    const pi = this.input;
    pi.pitch = inp.pitch; pi.roll = inp.roll; pi.yaw = inp.yaw; pi.throttle = inp.throttle; pi.brake = inp.brake; pi.trimRate = inp.trimRate;
    if (Math.abs(inp.pitch) > 0.25 || Math.abs(inp.roll) > 0.25) { if (this.ap.on) { this.ap.disengage(); this.audio.beep(600, 0.5); this.updateLabels(); } }

    // physics
    const t0 = performance.now();
    if (this.crash.replay) {
      this.crash.preFrame(dtReal);
      this.prevPos.copy(sim.pos); this.prevQ.copy(sim.q); this.acc = 0;
    } else if (this.ready && !this.paused) {
      this.acc += dtReal * this.slowmo;
      let n = 0;
      while (this.acc >= DT && n < 24) {
        this.prevPos.copy(sim.pos); this.prevQ.copy(sim.q);
        this.assists.apply(sim, pi, DT);
        const apThr = this.ap.on && (this.ap.spdOn || this.ap.vert === 'FLARE' || this.ap.lat === 'ROLL');
        if (!apThr) sim.controls.throttle = pi.throttle;
        this.ap.apply(sim, DT, this.nav.update(sim.pos.x, sim.pos.y, sim.pos.z));
        sim.step(DT);
        this.crash.afterStep(DT);
        this.acc -= DT; n++;
      }
      if (n === 24) this.acc = 0;
      if (!sim.isFinite()) { this.hud.flash('Simulation reset (numerical error)', 3); this.restart(); }
      this.env.update(dtReal * this.slowmo);
      this.postStep(dtReal * this.slowmo);
    }
    this.stepMs += (performance.now() - t0 - this.stepMs) * 0.1;
    this.impactCooldown -= dtReal;

    // interpolated pose
    const alpha = clamp(this.acc / DT, 0, 1);
    this.curPos.lerpVectors(this.prevPos, sim.pos, alpha);
    this.curQ.slerpQuaternions(this.prevQ, sim.q, alpha);
    this.datumWorld.copy(sim.cg).negate().applyQuaternion(this.curQ).add(this.curPos);

    // cameras (world) and floating origin
    this.cams.update(dtReal, sim, this.datumWorld, this.curQ, this.origin, this.span, this.len);
    const cw = this.cams.worldPos;
    if (Math.abs(cw.x - this.origin.x) > 2000 || Math.abs(cw.z - this.origin.z) > 2000) {
      const ox = Math.round(cw.x / 100) * 100, oz = Math.round(cw.z / 100) * 100;
      this.cams.camera.position.x += this.origin.x - ox;
      this.cams.camera.position.z += this.origin.z - oz;
      this.origin.set(ox, 0, oz);
    }
    this.worldRoot.position.set(-this.origin.x, -this.origin.y, -this.origin.z);
    this.terrain.uniforms.uOrigin.value.copy(this.origin);
    this.renderDatum.copy(this.datumWorld).sub(this.origin);
    this.renderQ.copy(this.curQ);

    // world streaming & environment visuals
    this.sky.hours = (this.sky.hours + (this.paused ? 0 : dtReal / 3600)) % 24;
    const w = this.env.weather;
    this.sky.update(this.cams.camera.position, this.scene, w.p.clouds, w.visibility());
    const night = this.sky.state.night;
    this.terrain.update(cw);
    const windFrom = (w.p.windDir * Math.PI) / 180;
    this.airports.update(cw, windFrom, w.p.windSpeed * KT, night, this.time);
    this.airports.setWet(this.env.wet, this.env.snowCover);
    const fdt = this.paused ? 0 : dtReal * this.slowmo;
    this.detail.update(fdt, cw, Math.max(night, w.p.clouds > 0.8 ? 0.35 * w.p.clouds : 0), windFrom, w.p.windSpeed, this.time);
    this.wfx.update(fdt, this.time, cw, this.cams.camera.position, sim.vel, w, this.sky.state.sunDir, this.sky.state.daylight, night);
    this.wfx.shadowUniform(this.terrain.uniforms.uCloud.value, w, this.sky.state.sunDir, this.sky.state.daylight);
    if (w.p.clouds > 0.72 && cw.y < w.p.cloudBase) {
      // under an overcast deck the horizon haze is grey and dark, not sky-bright
      this.sky.fog.color.multiplyScalar(1 - 0.5 * w.p.storm - 0.3 * (w.p.clouds - 0.72) / 0.28);
    }
    if (this.wfx.inCloud > 0.02) {
      // inside cloud: visibility drops to tens of metres
      const f = this.sky.fog;
      f.far = THREE.MathUtils.lerp(f.far, 90, this.wfx.inCloud);
      f.near = Math.min(f.near, 2);
      f.color.lerp(_c.setRGB(0.75, 0.77, 0.8).multiplyScalar(0.1 + 0.9 * this.sky.state.daylight), this.wfx.inCloud);
    }
    if (this.wfx.flash > 0) this.sky.hemi.intensity += this.wfx.flash * 2.5;
    this.landmarkTimer -= dtReal;
    if (this.landmarkTimer <= 0 && this.ready && !this.crash.replay) { this.landmarkTimer = 0.5; this.checkLandmarks(); }
    this.sea.position.set(this.cams.camera.position.x, -this.origin.y, this.cams.camera.position.z);
    this.waterMat.envMap = this.sky.envMap;

    // aircraft & cockpit
    const inside = this.cams.isInside;
    this.model.update(sim, this.renderDatum, this.renderQ, dtReal * (this.paused ? 0 : this.slowmo), night, this.time, inside);
    this.cockpit.group.visible = inside;
    this.cockpit.update(dtReal, this.fail, {
      qnh: w.p.qnh, hdgBug: this.ap.hdg, apOn: this.ap.on, apMode: this.ap.modeText, com: '122.800', nav: this.nav.source === 'GPS' ? 'GPS' : this.nav.freq.toFixed(2), navOut: this.nav.out, radar: this.radarFn,
      rain: inside ? w.p.rain : 0, night, speed: sim.tel.tas,
      apTargets: { hdg: this.ap.hdg, alt: this.ap.alt, spd: this.ap.spd, vs: this.ap.vs }
    });

    // HUD, warnings, audio
    this.hud.warnings = this.ready && !this.crash.replay && !this.crash.crashed ? this.computeWarnings(dtReal) : [];
    this.crash.frame(dtReal, this.ready && !this.paused);
    this.hud.draw(dtReal, sim, inside, { ap: this.ap.modeText, replay: !!this.crash.replay, paused: this.paused, nav: this.nav.out });
    const cam = this.cams.camera;
    cam.updateMatrixWorld();
    _v.copy(this.renderDatum).applyMatrix4(cam.matrixWorldInverse);
    const dist = _v.length();
    const closing = dtReal > 0 ? (this.lastDist - dist) / dtReal : 0;
    this.lastDist = dist;
    this.audio.update(sim, inside, _v, closing, { rain: w.p.rain, paused: this.paused || !this.ready, slowmo: this.slowmo });

    // render
    this.rs.renderer.render(this.scene, cam);
    if (this.settings.showDebug) this.updateDebug();
  };

  private postStep(dt: number): void {
    const sim = this.sim, tel = sim.tel;
    this.nav.failed = this.fail.electrics || this.failures.isActive('navRadio');
    this.failures.update(sim.t, !tel.onGround && tel.agl > 150, this.failTarget());
    // starter: release once the engine runs, give up after a while
    if (this.starterTimer > 0) {
      this.starterTimer -= dt;
      for (const e of sim.engines) if (e.running || this.starterTimer <= 0) e.starter = false;
      if (sim.engines.every((e) => !e.starter)) { this.starterTimer = 0; this.updateLabels(); }
    } else for (const e of sim.engines) if (e.running && e.starter) e.starter = false;
    // touchdown report
    if (!tel.onGround) { this.airborneTime += dt; this.lastVs = tel.vs; }
    else {
      if (this.airborneTime > 3) {
        const sink = Math.max(0, -this.lastVs);
        const fpm = sink / 0.00508;
        const grade = fpm < 120 ? t('butter') : fpm < 300 ? t('smooth') : fpm < 600 ? t('firm') : t('hard');
        this.hud.flash(`${t('touchdown')}: ${this.settings.units === 'metric' ? sink.toFixed(1) + ' m/s' : Math.round(fpm) + ' fpm'} — ${grade}`, 5);
      }
      this.airborneTime = 0;
    }
    // history for rewind (every 0.5 s, 65 s)
    this.histTimer -= dt;
    if (this.histTimer <= 0) {
      this.histTimer = 0.5;
      this.history.push({ t: sim.t, snap: sim.snapshot() });
      if (this.history.length > 130) this.history.shift();
    }
    this.saveTimer -= dt;
    if (this.saveTimer <= 0) { this.saveTimer = 30; this.autosave(); }
  }

  private checkLandmarks(): void {
    const p = this.sim.pos;
    ensureTownsNear(p.x, p.z, 4000);
    for (const lm of LANDMARKS) {
      const d = Math.hypot(p.x - lm.x, p.z - lm.z);
      if (d > 700 || p.y - lm.y > 600) continue;
      const found = foundLandmarks();
      if (found.includes(lm.id)) continue;
      found.push(lm.id);
      try { localStorage.setItem('skylite.landmarks', JSON.stringify(found)); } catch { /* ignore */ }
      this.hud.flash(`★ ${t('landmarkFound')}: ${t(('lm_' + lm.id) as Parameters<typeof t>[0])} (${found.length}/${LANDMARKS.length})`, 6);
      this.audio.beep(880, 0.15); setTimeout(() => this.audio.beep(1320, 0.25), 160);
    }
  }

  private computeWarnings(dt: number): Warning[] {
    const sim = this.sim, tel = sim.tel, c = sim.controls, def = this.def;
    const out: Warning[] = [];
    if (tel.onGround && tel.gs < 1) return c.parkingBrake ? [] : out;
    const air = !tel.onGround && tel.agl > 3;
    if (air && (tel.stall > 0.05 || tel.ias < def.speeds.vs0 * KT * 0.92)) out.push({ key: 'stall', text: t('stall'), level: 'warning' });
    if (tel.overspeed) out.push({ key: 'overspeed', text: t('overspeed'), level: 'warning' });
    if (sim.engines.some((e) => e.fire)) out.push({ key: 'fire', text: t('fire'), level: 'warning' });
    if (air && Math.abs(tel.bank) > (50 * Math.PI) / 180 && tel.agl < 1500) out.push({ key: 'bank', text: t('bankAngle'), level: 'caution' });
    const retract = def.gear.some((g) => g.retract);
    const landingCfg = (!retract || sim.gearPos > 0.9) && tel.flap > 0.2;
    if (air && retract && sim.gearPos < 0.9 && tel.agl < 200 && c.throttle < 0.3 && tel.vs < 0) out.push({ key: 'gear', text: t('gearWarn'), level: 'warning' });
    if (air && tel.vs < -3) {
      const tti = tel.agl / -tel.vs;
      if (tti < (landingCfg ? 4 : 10) && -tel.vs > (landingCfg ? 6 : 4)) out.push({ key: 'pullup', text: t('pullUp'), level: 'warning' });
    }
    // terrain ahead: look 20 s along the flight path
    if (air && tel.gs > 20 && tel.agl > 40) {
      const x = sim.pos.x + sim.vel.x * 20, z = sim.pos.z + sim.vel.z * 20;
      const gh = Math.max(meshHeight(x, z), waterLevel(x, z));
      if (sim.pos.y + sim.vel.y * 20 < gh + 30 && !landingCfg) out.push({ key: 'terrain', text: t('terrain'), level: 'warning' });
    }
    this.warnBeep -= dt;
    if (out.some((w) => w.key === 'pullup' || w.key === 'terrain' || w.key === 'bank') && this.warnBeep <= 0) { this.warnBeep = 1.1; this.audio.beep(720, 0.35); }
    return out;
  }

  private updateDebug(): void {
    if ((this.time * 4) % 1 > 0.25 && this.debugEl.textContent) return;
    const r = this.rs.renderer.info, tel = this.sim.tel;
    const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    const deg = (x: number) => ((x * 180) / Math.PI).toFixed(1);
    const secs = this.sim.sections
      .filter((s) => !s.vertical && s.side >= 0)
      .slice(0, 8)
      .map((s) => `${s.part.padEnd(9)} α ${deg(s.alpha).padStart(6)}° CL ${s.cl.toFixed(2).padStart(5)} F ${(s.force.length() / 1000).toFixed(2).padStart(6)} kN${s.stalled > 0.5 ? ' STALL' : ''}`)
      .join('\n');
    this.debugEl.textContent =
      `fps ${(1000 / this.rs.avgFrameMs).toFixed(0)}  frame ${this.rs.avgFrameMs.toFixed(1)} ms  phys ${this.stepMs.toFixed(2)} ms  res ×${this.rs.scale.toFixed(2)}\n` +
      `draw calls ${r.render.calls}  tris ${(r.render.triangles / 1000).toFixed(0)}k  geo ${r.memory.geometries}  tex ${r.memory.textures}${mem ? '  heap ' + (mem.usedJSHeapSize / 1048576).toFixed(0) + ' MB' : ''}\n` +
      `terrain nodes ${this.terrain.nodesRendered}  pending ${this.terrain.pendingCount}  origin ${this.origin.x.toFixed(0)},${this.origin.z.toFixed(0)}\n` +
      `IAS ${(tel.ias / KT).toFixed(0)} kt  TAS ${(tel.tas / KT).toFixed(0)}  M ${tel.mach.toFixed(2)}  α ${deg(tel.alpha)}°  β ${deg(tel.beta)}°  nz ${tel.nz.toFixed(2)}\n` +
      `mass ${tel.mass.toFixed(0)} kg  CG ${tel.cgPct.toFixed(0)}%  thrust ${this.sim.engines.map((e) => (e.thrust / 1000).toFixed(2)).join('/')} kN  rpm ${this.sim.engines.map((e) => e.rpm.toFixed(0)).join('/')}\n` +
      secs;
  }

  dispose(): void {
    this.ended = true;
    cancelAnimationFrame(this.raf);
    document.removeEventListener('visibilitychange', this.visHandler);
    window.removeEventListener('pagehide', this.hideHandler);
    window.removeEventListener('resize', this.resizeHandler);
    this.crash.dispose();
    this.terrain.dispose_all();
    this.airports.dispose();
    this.detail.dispose();
    this.wfx.dispose();
    this.model.dispose();
    this.cockpit.dispose();
    this.sky.dispose();
    this.hud.dispose();
    this.touch.dispose();
    this.container.remove();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh || (o as THREE.Points).isPoints) {
        m.geometry?.dispose();
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mt of mats) mt?.dispose();
      }
    });
    this.rs.renderer.renderLists.dispose();
    this.audio.update(this.sim, false, _v2.set(0, 0, -1), 0, { rain: 0, paused: true, slowmo: 1 });
  }
}
