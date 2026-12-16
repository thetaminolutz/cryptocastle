// Crash handling for a flight session: damage model hooks, particle emitters, ground
// marks, airframe dents, debris bodies, the flight recorder with slow-motion replay,
// and the accident report. Also places the aircraft for Crash Lab scenarios.
import * as THREE from 'three';
import { DamageModel } from '../physics/damage';
import { SURFACES, type AircraftSim, type GroundInfo, type SimSnapshot } from '../physics/aircraft';
import { Effects, type FxKind } from '../render/effects';
import { DebrisSystem, loadRapier } from '../render/debris';
import { Recorder } from './replay';
import { AIRPORTS } from '../world/airports';
import { AIRPORT_GEO, LAKES, meshHeight, waterLevel } from '../world/terrain';
import { t } from '../core/i18n';
import { trimSim } from '../physics/trim';
import type { FlightSession } from './flight';

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const KT = 0.514444;
const _g: GroundInfo = { h: 0, nx: 0, ny: 1, nz: 0, surface: 'grass', wet: 0, water: 0 };
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _q = new THREE.Quaternion();

export type CrashScenario = 'hardLanding' | 'belly' | 'wingStrike' | 'noseDive' | 'cartwheel' | 'ditching' | 'breakup' | 'cfit';
export type CrashSurface = 'asphalt' | 'grass' | 'water' | 'snow' | 'mountain';
export interface CrashLabConfig { scenario: CrashScenario; speed: number; angle: number; bank: number; surface: CrashSurface }

export const CRASH_PRESETS: Record<CrashScenario, Omit<CrashLabConfig, 'scenario'>> = {
  hardLanding: { speed: 60, angle: 7, bank: 0, surface: 'asphalt' },
  belly: { speed: 65, angle: 3, bank: 0, surface: 'grass' },
  wingStrike: { speed: 60, angle: 4, bank: 40, surface: 'asphalt' },
  noseDive: { speed: 120, angle: 45, bank: 0, surface: 'grass' },
  cartwheel: { speed: 85, angle: 12, bank: 65, surface: 'grass' },
  ditching: { speed: 60, angle: 2, bank: 0, surface: 'water' },
  breakup: { speed: 190, angle: 50, bank: 0, surface: 'grass' },
  cfit: { speed: 110, angle: 0, bank: 0, surface: 'mountain' }
};

/** Place the aircraft for a Crash Lab scenario: moments before impact, already released. */
export function crashLabSpawn(sim: AircraftSim, cl: CrashLabConfig): void {
  const ap = (id: string) => AIRPORTS.find((a) => a.id === id)!;
  let x = 0, z = 0, hdg = 0;
  const rwCentre = (id: string) => { const a = ap(id); const r = a.runways[0]; return [a.x + (r.offset?.[0] ?? 0), a.z + (r.offset?.[1] ?? 0), (r.heading * Math.PI) / 180] as const; };
  switch (cl.surface) {
    case 'asphalt': [x, z, hdg] = rwCentre('SKLI'); break;
    case 'grass': { const [cx, cz, h] = rwCentre('SKMF'); x = cx + Math.cos(h) * 250; z = cz + Math.sin(h) * 250; hdg = h; break; }
    case 'snow': { const [cx, cz, h] = rwCentre('SKGC'); x = cx + Math.cos(h) * 200; z = cz + Math.sin(h) * 200; hdg = h; break; }
    case 'water': { const l = LAKES.reduce((a, b) => (b.r > a.r ? b : a), LAKES[0]); x = l.x; z = l.z; hdg = 0.7; break; }
    case 'mountain': {
      // fly level towards high ground near Eagle's Nest
      const g = AIRPORT_GEO.find((a) => a.ap.id === 'SKEN')!;
      hdg = 0; x = g.ap.x + 1200; z = g.ap.z + 3500;
      let peak = -1e9;
      for (let d = 600; d < 3500; d += 25) peak = Math.max(peak, meshHeight(x, z - d));
      const alt = peak - 60;
      sim.placeInAir(x, alt, z, hdg, cl.speed * KT, 0.04);
      sim.setAttitude(hdg, 0.04, (cl.bank * Math.PI) / 180);
      return;
    }
  }
  const v = cl.speed * KT;
  const gamma = -(cl.angle * Math.PI) / 180;
  const bank = (cl.bank * Math.PI) / 180;
  let pitch = gamma + 0.07;
  let trimmed: { thr: number; trim: number } | null = null;
  if (cl.angle <= 15 && cl.scenario !== 'breakup') {
    // fly the requested path for real: trim on it first (like a pilot on a stabilised approach)
    sim.placeInAir(x, 1500, z, hdg, v);
    if (cl.scenario === 'belly' || cl.scenario === 'ditching') { sim.controls.gearDown = false; sim.gearPos = 0; for (const g of sim.gear) if (!g.def.retract) g.broken = true; }
    const tr = trimSim(sim, cl.speed, 15, gamma);
    if (tr.ok) { pitch = tr.alpha + gamma; trimmed = { thr: sim.controls.throttle, trim: sim.controls.trim }; }
  }
  let height = 0;
  if (cl.scenario === 'breakup') { height = 2500; pitch = gamma; }
  const ground = Math.max(meshHeight(x, z), waterLevel(x, z));
  // time to impact ~1.6 s (enough to see it coming), at least 3 m above the ground
  const tti = 1.6;
  const lowest = 2.2;
  const alt = ground + lowest + Math.max(1, -Math.sin(gamma) * v * tti) + height;
  // move back along the path so the impact happens at (x,z)
  const back = (alt - ground) / Math.max(0.05, Math.tan(-gamma) || 0.05);
  const bx = x - Math.sin(hdg) * Math.min(back, 400), bz = z + Math.cos(hdg) * Math.min(back, 400);
  sim.placeInAir(bx, alt, bz, hdg, v, pitch);
  sim.setAttitude(hdg, pitch, bank);
  sim.vel.set(Math.sin(hdg) * v * Math.cos(gamma), v * Math.sin(gamma), -Math.cos(hdg) * v * Math.cos(gamma));
  sim.controls.throttle = cl.scenario === 'breakup' ? 1 : trimmed ? trimmed.thr : 0.2;
  if (trimmed) sim.controls.trim = trimmed.trim;
  sim.controls.pitch = 0;
  if (cl.scenario === 'belly' || cl.scenario === 'ditching') {
    // gear retracted (or, for fixed gear, removed for the test)
    sim.controls.gearDown = false; sim.gearPos = 0;
    for (const g of sim.gear) if (!g.def.retract) g.broken = true;
  }
}

export class CrashController {
  dm: DamageModel;
  fx: Effects;
  debris: DebrisSystem;
  rec = new Recorder();
  replay: { t: number; speed: number; playing: boolean; live: SimSnapshot; lastIdx: number; cam: string; bar: HTMLDivElement } | null = null;
  private reportShown = false;
  private restTimer = 0;
  private crashTime = 0;
  private dentOrig = new Map<THREE.BufferAttribute, Float32Array>();
  private dentGeoms = new Set<THREE.BufferGeometry>();
  private impactSound = 0;
  private barTick = 0;

  constructor(private f: FlightSession) {
    const sim = f.sim;
    this.dm = new DamageModel(sim);
    this.fx = new Effects(f.settings.preset === 'low' ? 1500 : f.settings.preset === 'medium' ? 3000 : 5000);
    this.fx.density = f.settings.preset === 'low' ? 0.5 : 1;
    f.worldRoot.add(this.fx.group);
    this.fx.onEmit = (k, x, y, z, vx, vy, vz, n) => this.rec.fx(k, x, y, z, vx, vy, vz, n);
    this.debris = new DebrisSystem(f.scene, f.model, (x, z) => meshHeight(x, z), (x, z) => waterLevel(x, z));
    loadRapier().catch((e) => console.warn('Rapier unavailable', e));
    const dm = this.dm;
    dm.onBreak = (ev) => {
      if (!this.debris.ready) { for (const id of ev.children) { const g = f.model.partGroups.get(id); if (g) g.visible = false; } }
      else this.debris.spawn(ev, sim, f.curQ, f.origin);
      f.audio.impact(1, true);
      f.hud.flash(`${ev.name} — ${t(ev.cause === 'flutter' ? 'flutterFail' : ev.cause === 'overload' ? 'overloadFail' : 'brokeOff')}`, 3);
    };
    dm.onImpact = (e) => {
      if (e.normalSpeed > 2.5 || e.utilisation > 0.3) this.dent(e.part, e.point, clamp(e.normalSpeed * 0.025, 0.02, 0.3));
      const now = performance.now();
      if (now - this.impactSound > 110 && (e.normalSpeed > 1.5 || e.tangentSpeed > 8)) {
        this.impactSound = now;
        f.audio.impact(clamp(e.normalSpeed / 15 + e.tangentSpeed / 80, 0.05, 1), e.surface !== 'water' && e.surface !== 'grass' && e.surface !== 'snow');
      }
    };
    dm.onExplosion = (p, energy) => { this.fx.explosion(p.x, p.y, p.z, energy); f.audio.boom(0.8); };
    dm.onFireStart = () => { f.hud.flash(t('fire'), 3); };
    dm.onTouchdown = (g, sink) => {
      if (sink > 0.4 && sim.tel.gs > 10 && g.surface !== 'water' && g.surface !== 'grass') this.fx.emit('tyre', g.contact.x, g.contact.y + 0.2, g.contact.z, sim.vel.x * 0.2, 0.5, sim.vel.z * 0.2, 4 + sink * 3);
    };
    this.debris.onHit = (p, speed) => {
      const s = f.env.ground(p.x, p.z, _g).surface;
      if (s === 'water') this.fx.emit('splash', p.x, p.y, p.z, 0, 3, 0, 8);
      else this.fx.emit(SURFACES[s].sparks ? 'sparks' : 'dust', p.x, p.y, p.z, 0, 2, 0, SURFACES[s].sparks ? 8 : 4);
      f.audio.impact(clamp(speed / 12, 0.05, 0.6), true);
    };
  }

  get crashed(): boolean { return this.dm.crashed; }

  /** After every physics step. */
  afterStep(dt: number): void { this.dm.update(dt); }

  // ------------------------------------------------------------ emitters (live)
  private rate(kind: FxKind, perSec: number, dt: number, x: number, y: number, z: number, vx = 0, vy = 0, vz = 0): void {
    const n = Math.floor(perSec * dt + Math.random());
    if (n > 0) this.fx.emit(kind, x, y, z, vx, vy, vz, n);
  }

  private partWorld(id: string, out: THREE.Vector3): THREE.Vector3 | null {
    const s = this.f.sim;
    const p = s.partIndex.get(id);
    if (!p) return null;
    if (p.attached) return s.pointToWorld(_v2.set(p.def.com[0], p.def.com[1], p.def.com[2]), out);
    const piece = this.debris.pieces.find((d) => d.parts.includes(id));
    if (!piece) return null;
    return out.copy(piece.obj.position).add(this.f.origin);
  }

  private emitters(dt: number): void {
    const s = this.f.sim, fx = this.fx, tel = s.tel;
    // water bomber: spray from the probes while scooping, a falling curtain while dropping
    if (s.waterFlow > 0) {
      const p = s.pointToWorld(_v2.set(0, -1.3, 0.5), _v3);
      this.rate('splash', 90, dt, p.x, p.y + 0.3, p.z, s.vel.x * 0.5, 2.5, s.vel.z * 0.5);
    } else if (s.waterFlow < 0) {
      for (const dx of [-0.5, 0.5]) {
        const p = s.pointToWorld(_v2.set(dx, -1.4, 0.3), _v3);
        this.rate('splash', 120, dt, p.x, p.y, p.z, s.vel.x * 0.85, s.vel.y - 3, s.vel.z * 0.85);
      }
    }
    // spray on the water at speed (floats and hulls)
    if (tel.onWater && tel.gs > 8) {
      const p = s.pointToWorld(_v2.set(0, -1.5, -1), _v3);
      this.rate('splash', Math.min(60, tel.gs * 1.5), dt, p.x, p.y + 0.2, p.z, s.vel.x * 0.3, 1.5, s.vel.z * 0.3);
    }
    // airframe scraping
    s.probes.forEach((pr, i) => {
      const key = 'p' + i;
      if (!pr.active || pr.vel < 2) { fx.endMark(key); return; }
      const w = pr.world, sp = SURFACES[pr.surface];
      const r = clamp(pr.vel / 25, 0.2, 1.5);
      if (pr.surface === 'water') { this.rate('splash', 40 * r, dt, w.x, w.y, w.z, s.vel.x * 0.3, 3 + pr.vel * 0.1, s.vel.z * 0.3); return; }
      if (sp.sparks && pr.vel > 5) this.rate('sparks', 80 * r, dt, w.x, w.y + 0.1, w.z, s.vel.x * 0.5, 1, s.vel.z * 0.5);
      if (sp.dust > 0) this.rate(pr.surface === 'snow' ? 'snow' : 'dust', 25 * r * sp.dust, dt, w.x, w.y + 0.3, w.z, s.vel.x * 0.25, 1, s.vel.z * 0.25);
      this.f.env.ground(w.x, w.z, _g);
      const soft = sp.dig > 0.2;
      const col = pr.surface === 'snow' ? [0.72, 0.76, 0.82, 0.7] : soft ? [0.22, 0.16, 0.09, 0.85] : [0.12, 0.12, 0.12, 0.55];
      fx.mark(key, w.x, _g.h + 0.09, w.z, soft ? 0.7 : 0.4, col[0], col[1], col[2], col[3]);
    });
    // tyres
    s.gear.forEach((g, i) => {
      const key = 'g' + i;
      if (!g.onGround || g.broken) { fx.endMark(key); return; }
      const c = g.contact;
      if (g.surface === 'water') { if (tel.gs > 5) this.rate('splash', 15, dt, c.x, c.y, c.z, 0, 2, 0); fx.endMark(key); return; }
      if (g.skid > 0.25 && tel.gs > 4) {
        this.rate('tyre', 30 * g.skid, dt, c.x, c.y + 0.15, c.z, 0, 0.4, 0);
        if (g.surface === 'asphalt' || g.surface === 'concrete') fx.mark(key, c.x, c.y + 0.09, c.z, 0.18, 0.05, 0.05, 0.05, 0.55 * g.skid);
      } else if ((g.surface === 'grass' || g.surface === 'dirt' || g.surface === 'snow' || g.surface === 'sand') && tel.gs > 3) {
        fx.mark(key, c.x, c.y + 0.07, c.z, 0.16, g.surface === 'snow' ? 0.75 : 0.25, g.surface === 'snow' ? 0.78 : 0.2, g.surface === 'snow' ? 0.85 : 0.12, 0.35);
        if (tel.gs > 12 && SURFACES[g.surface].dust > 0.3) this.rate(g.surface === 'snow' ? 'snow' : 'dust', 6, dt, c.x, c.y + 0.2, c.z);
      } else fx.endMark(key);
    });
    // fires (attached or on debris), damaged engines, fuel leaks
    for (const id of this.dm.fireParts) {
      const p = this.partWorld(id, _v);
      if (!p) continue;
      this.rate('fire', 45, dt, p.x, p.y, p.z, s.vel.x * 0.6, 0.5, s.vel.z * 0.6);
      this.rate('blackSmoke', 6, dt, p.x, p.y + 1, p.z, s.vel.x * 0.4, 1, s.vel.z * 0.4);
    }
    for (const e of s.engines) {
      if (e.damage > 0.4 && (e.running || e.omega > 5)) {
        const p = this.partWorld(e.def.part, _v);
        if (p) this.rate('smoke', 10 * e.damage, dt, p.x, p.y, p.z, s.vel.x * 0.5, 0, s.vel.z * 0.5);
      }
    }
    s.def.tanks.forEach((tk, i) => {
      const p = s.partIndex.get(tk.part);
      if (p?.attached && p.damage > 0.4 && s.fuel[i] > 0.5) {
        const w = s.pointToWorld(_v2.set(tk.pos[0], tk.pos[1], tk.pos[2]), _v);
        this.rate('vapour', 20, dt, w.x, w.y, w.z, s.vel.x * 0.8, 0, s.vel.z * 0.8);
      }
    });
    // water impact spray
    if (s.waterContact > 0 && tel.gs > 8) this.rate('splash', 30, dt, s.pos.x, s.pos.y - 0.5, s.pos.z, s.vel.x * 0.4, 4, s.vel.z * 0.4);
  }

  // ------------------------------------------------------------ dents
  private dent(part: string, worldPoint: THREE.Vector3, depth: number): void {
    const f = this.f;
    const g = f.model.partGroups.get(part);
    if (!g || f.sim.partIndex.get(part)?.def.kind === 'prop') return;
    const rp = _v.copy(worldPoint).sub(f.origin);
    g.updateMatrixWorld(true);
    g.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.geometry.userData.role) return;
      const geo = m.geometry;
      const pos = geo.attributes.position as THREE.BufferAttribute;
      if (!this.dentOrig.has(pos)) this.dentOrig.set(pos, Float32Array.from(pos.array as Float32Array));
      const local = m.worldToLocal(rp.clone());
      const dir = m.worldToLocal(rp.clone().add(_v2.set(0, 1, 0))).sub(local).normalize();
      const R = 0.75;
      let changed = false;
      const a = pos.array as Float32Array;
      for (let i = 0; i < pos.count; i++) {
        const dx = a[i * 3] - local.x, dy = a[i * 3 + 1] - local.y, dz = a[i * 3 + 2] - local.z;
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d > R) continue;
        const w = (1 - d / R) ** 2 * depth * (0.7 + Math.random() * 0.6);
        a[i * 3] += dir.x * w; a[i * 3 + 1] += dir.y * w; a[i * 3 + 2] += dir.z * w;
        changed = true;
      }
      if (changed) { pos.needsUpdate = true; geo.computeVertexNormals(); this.dentGeoms.add(geo); }
    });
  }

  private undent(): void {
    for (const [attr, orig] of this.dentOrig) { (attr.array as Float32Array).set(orig); attr.needsUpdate = true; }
    for (const g of this.dentGeoms) g.computeVertexNormals();
    this.dentOrig.clear(); this.dentGeoms.clear();
  }

  // ------------------------------------------------------------ per frame
  /** Before the camera/interpolation: in replay mode this sets the displayed state. */
  preFrame(dt: number): void { if (this.replay) this.replayFrame(dt); }

  frame(dt: number, live: boolean): void {
    const f = this.f;
    if (!this.replay && live) {
      this.emitters(dt);
      this.debris.update(dt, f.origin);
      this.rec.record(dt, f.sim, this.debris.pieces.length ? this.debris.transforms() : []);
      // accident report once things come to rest
      if (this.dm.crashed) {
        this.crashTime += dt;
        if (f.sim.tel.gs < 2) this.restTimer += dt; else this.restTimer = 0;
        if (!this.reportShown && (this.restTimer > 2.5 || this.crashTime > 15)) { this.reportShown = true; this.showReport(); }
      }
    } else if (!this.replay) this.debris.update(0, f.origin);
    const w = f.env.weather;
    w.meanWind(f.sim.tel.agl, f.sim.pos.y, this.fx.wind);
    this.fx.update(dt * (this.replay ? this.replay.speed * (this.replay.playing ? 1 : 0) : 1));
    this.fx.setViewport(f.rs.renderer.domElement.height / Math.max(1, f.rs.renderer.getPixelRatio()), f.cams.camera.fov);
  }

  /** After a rewind / restart. */
  reset(toTime: number | null): void {
    this.exitReplay();
    this.debris.clear();
    this.dm.reset();
    this.undent();
    this.fx.clearParticles();
    if (toTime === null) { this.rec.clear(); this.fx.clearMarks(); } else this.rec.truncate(toTime);
    // parts already lost at the restored time stay hidden (their debris is gone)
    for (const p of this.f.sim.parts) { const g = this.f.model.partGroups.get(p.def.id); if (g) g.visible = p.attached; }
    this.reportShown = false; this.restTimer = 0; this.crashTime = 0;
  }

  // ------------------------------------------------------------ accident report
  showReport(): void {
    const f = this.f, s = this.dm.summary();
    const kt = (ms: number) => `${Math.round(ms / KT)} kt`;
    const fpm = (ms: number) => `${Math.round(ms * 196.85)} fpm`;
    const deg = (r: number) => `${Math.round((r * 180) / Math.PI)}°`;
    const html = `<div class="panel scroll report"><h2>${t('accidentReport')}</h2>
      <p class="cause">${s.cause}</p>
      <table>
        <tr><td>${t('impactSpeed')}</td><td>${kt(s.impactSpeed)}</td></tr>
        <tr><td>${t('vertSpeed')}</td><td>${fpm(s.impactVs)}</td></tr>
        <tr><td>${t('attitude')}</td><td>${t('pitchW')} ${deg(s.impactPitch)} · ${t('bankW')} ${deg(s.impactBank)}</td></tr>
        <tr><td>${t('peakG')}</td><td>${s.peakG.toFixed(1)} g</td></tr>
        <tr><td>${t('surfaceW')}</td><td>${s.surface}</td></tr>
        <tr><td>${t('partsLost')}</td><td>${s.partsLost.length ? s.partsLost.join(', ') : '—'}</td></tr>
        <tr><td>${t('fireW')}</td><td>${s.fire ? (s.exploded ? t('explosion') : t('yes')) : t('no')}</td></tr>
        <tr><td>${t('aircraftW')}</td><td>${s.destroyed ? t('destroyed') : t('damaged')}</td></tr>
      </table>
      <p class="${s.survivable ? 'ok' : 'err'}">${s.survivable ? t('survivable') : t('unsurvivable')}</p>
      <div class="row"><button data-a="replay" class="primary">${t('watchReplay')}</button>
      <button data-a="r10">⟲ 10 s</button><button data-a="r30">⟲ 30 s</button><button data-a="r60">⟲ 60 s</button></div>
      <div class="row"><button data-a="restart">${t('restart')}</button><button data-a="menu">${t('menu')}</button><button data-a="close">${t('back')}</button></div></div>`;
    f.showOverlay(html, (a) => {
      if (a === 'replay') { f.closeOverlayPublic(); this.enterReplay(); }
      else if (a === 'r10' || a === 'r30' || a === 'r60') { f.closeOverlayPublic(); f.rewind(Number(a.slice(1))); }
      else if (a === 'restart') f.restart();
      else if (a === 'menu') f.exit();
      else if (a === 'close') f.closeOverlayPublic();
    });
  }

  // ------------------------------------------------------------ replay
  enterReplay(): void {
    const f = this.f;
    if (this.replay) return;
    if (this.rec.frames.length < 10) { f.hud.flash(t('nothingToReplay'), 2); return; }
    const fi = this.dm.firstImpact;
    const start = fi ? Math.max(this.rec.start, fi.t - 6) : Math.max(this.rec.start, this.rec.end - 30);
    const bar = document.createElement('div');
    bar.className = 'replaybar';
    bar.innerHTML = `<button data-a="play">⏸</button><button data-a="back5">−5 s</button>
      <input type="range" min="${this.rec.start}" max="${this.rec.end}" step="0.01" value="${start}">
      <span class="rt"></span>
      ${[0.1, 0.25, 0.5, 1, 2].map((s) => `<button data-s="${s}">${s}×</button>`).join('')}
      <button data-a="cam">🎥</button><button data-a="exit" class="primary">✕ ${t('exitReplay')}</button>`;
    f.container.appendChild(bar);
    this.replay = { t: start, speed: fi ? 0.5 : 1, playing: true, live: f.sim.snapshot(), lastIdx: this.rec.indexAt(start), cam: f.cams.mode, bar };
    f.touch.setVisible(false);
    this.fx.clearParticles();
    if (f.cams.mode === 'cockpit') f.cams.setMode('chase');
    const range = bar.querySelector('input')!;
    range.addEventListener('input', () => { if (this.replay) { this.replay.t = Number(range.value); this.replay.lastIdx = this.rec.indexAt(this.replay.t); this.fx.clearParticles(); } });
    bar.addEventListener('pointerdown', (e) => e.stopPropagation());
    bar.addEventListener('click', (e) => {
      const el = e.target as HTMLElement, r = this.replay;
      if (!r) return;
      if (el.dataset.s) r.speed = Number(el.dataset.s);
      const a = el.dataset.a;
      if (a === 'play') { if (r.t >= this.rec.end - 0.01) { r.t = this.rec.start; r.lastIdx = 0; } r.playing = !r.playing; }
      if (a === 'back5') { r.t = Math.max(this.rec.start, r.t - 5); r.lastIdx = this.rec.indexAt(r.t); this.fx.clearParticles(); }
      if (a === 'cam') f.cams.cycleExternal();
      if (a === 'exit') this.exitReplay();
      this.updateBar();
    });
    this.updateBar();
  }

  private updateBar(): void {
    const r = this.replay;
    if (!r) return;
    const b = r.bar;
    (b.querySelector('[data-a="play"]') as HTMLElement).textContent = r.playing ? '⏸' : '⏵';
    for (const el of b.querySelectorAll<HTMLElement>('[data-s]')) el.classList.toggle('on', Number(el.dataset.s) === r.speed);
    (b.querySelector('input') as HTMLInputElement).value = String(r.t);
    (b.querySelector('.rt') as HTMLElement).textContent = `${(r.t - this.rec.start).toFixed(1)} / ${(this.rec.end - this.rec.start).toFixed(1)} s`;
  }

  private replayFrame(dt: number): void {
    const r = this.replay!, f = this.f, s = f.sim, frames = this.rec.frames;
    if (r.playing) {
      r.t += dt * r.speed;
      if (r.t >= this.rec.end) { r.t = this.rec.end; r.playing = false; }
    }
    const i = this.rec.indexAt(r.t);
    const a = frames[i], b = frames[Math.min(i + 1, frames.length - 1)];
    const u = b.t > a.t ? clamp((r.t - a.t) / (b.t - a.t), 0, 1) : 0;
    s.pos.set(a.pos[0] + (b.pos[0] - a.pos[0]) * u, a.pos[1] + (b.pos[1] - a.pos[1]) * u, a.pos[2] + (b.pos[2] - a.pos[2]) * u);
    s.vel.set(a.vel[0], a.vel[1], a.vel[2]);
    s.q.set(a.q[0], a.q[1], a.q[2], a.q[3]).slerp(_q.set(b.q[0], b.q[1], b.q[2], b.q[3]), u);
    for (let k = 0; k < a.defl.length; k++) s.surfaceDefl[k] = a.defl[k];
    s.engines.forEach((e, k) => { e.omega = a.omega[k] ?? e.omega; });
    s.gear.forEach((g, k) => { g.compression = a.gearComp[k] ?? 0; });
    s.parts.forEach((p, k) => { p.attached = a.attached[k] === 1; });
    s.controls.pitch = a.controls[0]; s.controls.roll = a.controls[1]; s.controls.yaw = a.controls[2]; s.controls.throttle = a.controls[3];
    for (const piece of this.debris.pieces) {
      const d = a.debris.find((x) => x.id === piece.id);
      this.debris.pose(piece.id, d?.p ?? null, d?.q ?? null, f.origin);
    }
    // re-emit the recorded effects between the last shown frame and this one
    if (r.playing && i > r.lastIdx) {
      for (let k = r.lastIdx + 1; k <= i; k++) for (const e of frames[k].fx) this.fx.emit(e.k, e.d[0], e.d[1], e.d[2], e.d[3], e.d[4], e.d[5], e.d[6], false);
    }
    r.lastIdx = i;
    if (++this.barTick % 6 === 0) this.updateBar();
  }

  exitReplay(): void {
    const r = this.replay;
    if (!r) return;
    const f = this.f;
    f.sim.restore(r.live);
    this.debris.restoreLive();
    r.bar.remove();
    this.replay = null;
    f.touch.setVisible(true);
    this.fx.clearParticles();
    f.cams.setMode(r.cam as never);
    f.syncPose();
  }

  dispose(): void {
    this.exitReplay();
    this.debris.dispose();
    this.fx.dispose();
  }
}
