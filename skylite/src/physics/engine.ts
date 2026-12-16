// Engine thermodynamics: piston (manifold pressure, mixture, CHT/EGT), turboprop
// (gas-generator spool, flat-rated shaft power, ITT) and jet (N1 spool, ram effect,
// afterburner). The propeller itself is a blade-element model in aircraft.ts; the
// engine only delivers shaft torque to it.
import type { EngineDef } from './types';
import type { AtmoState } from './atmosphere';
import { P0, T0 } from './atmosphere';

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);

export interface EngineSnapshot {
  running: boolean; omega: number; n1: number; egt: number; cht: number; oilT: number; beta: number;
  failed: boolean; fire: boolean; fireTime: number; damage: number; feather: boolean; vi: number; extinguished: boolean;
}

export class EngineState {
  running = false;
  omega = 0;        // propeller angular speed (rad/s)
  n1 = 0;           // gas generator / fan speed fraction
  egt = 288;        // K (EGT for piston, ITT for turbines)
  cht = 288;        // K
  oilT = 288;       // K
  oilP = 0;         // psi
  map = P0;         // manifold pressure (Pa)
  fuelFlow = 0;     // kg/s
  thrust = 0;       // N (along axis, positive forward)
  shaftPower = 0;   // W delivered to prop
  afterburning = false;
  shaftTorque = 0;  // N·m on the prop shaft
  qAero = 0;        // aerodynamic torque resisting the prop (N·m)
  beta = 0;         // blade angle at 0.75 R
  vi = 0;           // momentum-theory induced velocity at the disc
  // inputs
  throttle = 0;
  mixture = 1;
  propLever = 1;
  magnetos = true;
  starter = false;
  feather = false;
  // health
  failed = false;
  fire = false;
  fireTime = 0;
  extinguished = false;
  damage = 0;       // 0..1
  windmilling = false;
  overspeedTime = 0;

  constructor(public def: EngineDef) {
    this.beta = def.prop ? def.prop.pitch : 0;
  }

  get rpm(): number { // engine rpm (piston) / prop rpm (turboprop)
    const g = this.def.prop?.gear ?? 1;
    return (this.omega * 60) / (2 * Math.PI) * g;
  }
  get propRpm(): number { return (this.omega * 60) / (2 * Math.PI); }

  /** Optimum (best power) mixture lever position for the current density. */
  static bestMixture(atmo: AtmoState): number { return clamp(0.25 + 0.75 * atmo.sigma, 0.2, 1); }

  snapshot(): EngineSnapshot {
    return { running: this.running, omega: this.omega, n1: this.n1, egt: this.egt, cht: this.cht, oilT: this.oilT, beta: this.beta,
      failed: this.failed, fire: this.fire, fireTime: this.fireTime, damage: this.damage, feather: this.feather, vi: this.vi, extinguished: this.extinguished };
  }
  restore(s: EngineSnapshot): void { Object.assign(this, s); }

  /** Start instantly (used when spawning in the air / on the runway with "engine running"). */
  forceRunning(atmo: AtmoState): void {
    this.running = true;
    this.n1 = this.def.type === 'jet' ? 0.25 : 0.65;
    const p = this.def.prop;
    if (p) this.omega = (p.rpmMax * 0.4 * 2 * Math.PI) / 60;
    this.cht = atmo.T + 100; this.egt = atmo.T + 400; this.oilT = atmo.T + 60;
  }

  /**
   * Advance engine state and compute shaft torque (props) or thrust (jets).
   * @param tas true airspeed along the engine axis (m/s)
   * @param mach flight Mach number
   * @param hasFuel whether the engine's tank can feed it
   */
  update(dt: number, atmo: AtmoState, tas: number, mach: number, hasFuel: boolean, autoMixture: boolean): void {
    const d = this.def;
    const ambT = atmo.T;
    if (this.fire && !this.extinguished) {
      this.fireTime += dt;
      this.damage = Math.min(1, this.damage + dt * 0.02);
    }
    if (this.damage >= 0.85 || this.fire) this.failed = this.failed || this.damage >= 0.85;
    const canRun = hasFuel && !this.failed && !(this.fire && this.fireTime > 4);

    if (d.type === 'piston') this.updatePiston(dt, atmo, tas, canRun, autoMixture);
    else if (d.type === 'turboprop') this.updateTurboprop(dt, atmo, tas, canRun);
    else this.updateJet(dt, atmo, mach, canRun);

    // oil temperature/pressure follow power slowly
    const pf = d.type === 'jet' ? this.n1 : clamp(this.shaftPower / (d.power ?? 1), 0, 1.2);
    const oilTarget = this.running ? ambT + 45 + 50 * pf - Math.min(tas, 80) * 0.15 : ambT;
    this.oilT += (oilTarget - this.oilT) * dt / 120;
    const rpmFrac = d.type === 'jet' ? this.n1 : this.def.prop ? this.propRpm / this.def.prop.rpmMax : 0;
    this.oilP = this.running || rpmFrac > 0.1 ? clamp(70 * Math.min(1, rpmFrac * 2.2) * (1 - this.damage * 0.8), 0, 90) : 0;
    // overspeed damage
    if (this.def.prop && this.propRpm > this.def.prop.rpmMax * 1.12) {
      this.overspeedTime += dt;
      if (this.overspeedTime > 8) this.damage = Math.min(1, this.damage + dt * 0.05);
    } else this.overspeedTime = Math.max(0, this.overspeedTime - dt);
  }

  private updatePiston(dt: number, atmo: AtmoState, tas: number, canRun: boolean, autoMixture: boolean): void {
    const d = this.def;
    const prop = d.prop!;
    const gear = prop.gear ?? 1;
    const omegaE = this.omega * gear;
    const omegaRated = ((d.rpmRated ?? prop.rpmMax) * 2 * Math.PI) / 60;
    const Qr = (d.power ?? 0) / omegaRated; // rated engine torque
    const best = EngineState.bestMixture(atmo);
    if (autoMixture) this.mixture = best;
    const mixErr = this.mixture - best;
    let Qe: number;
    const ramRecovery = 1 + 0.5 * (tas * tas) / (1.4 * 287 * atmo.T) * 0.7; // slight ram rise in MAP
    this.map = atmo.p * ramRecovery * (0.28 + 0.7 * clamp(this.throttle, 0, 1));
    if (this.running) {
      const tooLean = mixErr < -0.32 || this.mixture < 0.06;
      if (!canRun || !this.magnetos || tooLean || omegaE < 15) {
        this.running = false;
      }
    } else if (canRun && this.magnetos && this.starter && this.mixture > 0.15 && omegaE > 12 && Math.abs(mixErr) < 0.35) {
      this.running = true;
    }
    const mixFactor = clamp(1 - 2.2 * mixErr * mixErr - (mixErr < 0 ? 1.5 * mixErr * mixErr : 0), 0, 1);
    const fric = Qr * (0.06 + 0.06 * (omegaE / omegaRated) ** 2);
    if (this.running) {
      const ind = Qr * 1.33 * (this.map / P0) * mixFactor * Math.sqrt(T0 / atmo.T) * (1 - this.damage * 0.7);
      const pump = Qr * 0.19;
      Qe = ind - pump - fric;
      const indPower = ind * omegaE;
      const rich = mixErr > 0 ? 1 + mixErr * 1.8 : 1;
      this.fuelFlow = Math.max(0, indPower * d.sfc * rich);
      this.shaftPower = Math.max(0, Qe * omegaE);
      const pf = clamp(this.shaftPower / (d.power ?? 1), 0, 1.3);
      const egtTarget = atmo.T + 350 + 380 * pf * (1 - 2 * Math.abs(mixErr + 0.05));
      const chtTarget = atmo.T + 60 + 170 * pf * (1 + Math.max(0, -mixErr) * 2) - Math.min(tas, 70) * 0.6;
      this.egt += (egtTarget - this.egt) * dt / 6;
      this.cht += (chtTarget - this.cht) * dt / 90;
      if (this.cht > 273 + 260) this.damage = Math.min(1, this.damage + dt * 0.004);
    } else {
      Qe = -fric - Qr * 0.08 * Math.sign(this.omega);
      if (this.starter && canRun !== undefined) Qe += Qr * 0.3 * Math.max(0, 1 - omegaE / 40);
      this.fuelFlow = 0;
      this.shaftPower = 0;
      this.egt += (atmo.T - this.egt) * dt / 20;
      this.cht += (atmo.T - this.cht) * dt / 240;
    }
    this.windmilling = !this.running && this.omega > 5;
    this.shaftTorque = Qe * gear;
    this.thrust = 0;
    // constant-speed governor (twin): blade angle follows rpm error
    if (prop.governed) this.govern(dt, prop.rpmMax * (0.7 + 0.3 * this.propLever));
  }

  private updateTurboprop(dt: number, atmo: AtmoState, tas: number, canRun: boolean): void {
    const d = this.def;
    const prop = d.prop!;
    const idle = 0.62;
    if (this.running && !canRun) this.running = false;
    if (!this.running && canRun && this.starter && this.n1 > 0.12) this.running = true;
    let target: number;
    if (this.running) target = idle + (1.0 - idle) * clamp(this.throttle, 0, 1);
    else target = this.starter ? 0.22 : 0;
    const tau = d.spool * (this.running ? 1.7 - this.n1 : 3);
    this.n1 += (target - this.n1) * Math.min(1, dt / Math.max(0.2, tau));
    const flat = clamp(atmo.delta / Math.sqrt(atmo.theta) * 1.15, 0, 1);
    const pf = this.running ? Math.pow(clamp((this.n1 - 0.6) / 0.4, 0, 1.05), 1.4) * flat * (1 - this.damage * 0.7) : 0;
    const P = (d.power ?? 0) * pf + (this.running ? (d.power ?? 0) * 0.04 : 0);
    const om = Math.max(this.omega, 8);
    this.shaftPower = P;
    this.shaftTorque = P / om - (this.running ? 0 : 50 + 0.4 * this.omega);
    this.fuelFlow = this.running ? (d.power ?? 0) * d.sfc * (0.08 + pf * 0.92) : 0;
    const ittTarget = this.running ? atmo.T + 300 + 480 * pf / Math.max(0.4, atmo.delta) : atmo.T;
    this.egt += (ittTarget - this.egt) * dt / 3;
    this.cht = this.egt;
    if (this.egt > 273 + 900) this.damage = Math.min(1, this.damage + dt * 0.01);
    this.windmilling = !this.running && this.omega > 5;
    this.thrust = 0;
    this.map = P0;
    if (this.feather) this.beta += (prop.feather! - this.beta) * Math.min(1, dt * 0.8);
    else this.govern(dt, prop.rpmMax * (0.75 + 0.25 * this.propLever));
    void tas;
  }

  private govern(dt: number, targetRpm: number): void {
    const prop = this.def.prop!;
    if (this.feather && prop.feather) { this.beta += (prop.feather - this.beta) * Math.min(1, dt * 0.8); return; }
    const err = (this.propRpm - targetRpm) / prop.rpmMax;
    this.beta = clamp(this.beta + err * dt * 2.5, prop.pitch, prop.pitchMax ?? prop.pitch);
  }

  private updateJet(dt: number, atmo: AtmoState, mach: number, canRun: boolean): void {
    const d = this.def;
    const idle = 0.22;
    if (this.running && !canRun) this.running = false;
    if (!this.running && canRun && this.starter && this.n1 > 0.15) this.running = true;
    const thr = clamp(this.throttle, 0, 1);
    const ab = !!d.afterburner && thr > 0.97 && this.running;
    this.afterburning = ab && this.n1 > 0.9;
    const dry = Math.min(thr / 0.97, 1);
    let target: number;
    if (this.running) target = idle + (1.02 - idle) * dry;
    else target = this.starter ? 0.25 : 0;
    // spool is slow at low N1, faster near the top
    const tau = d.spool * (this.running ? 1.8 - 1.3 * this.n1 : 4);
    this.n1 += (target - this.n1) * Math.min(1, dt / Math.max(0.15, tau));
    const pf = clamp((this.n1 - 0.2) / 0.82, 0, 1.03);
    const bypassLow = !!d.afterburner;
    const ram = bypassLow ? 1 - 0.1 * mach + 0.45 * mach * mach : 1 - 0.42 * mach + 0.15 * mach * mach;
    let T = this.running ? (d.thrust ?? 0) * pf * pf * Math.pow(atmo.sigma, 0.85) * ram * (1 - this.damage * 0.8) : 0;
    let ff = this.running ? T * d.sfc + (d.thrust ?? 0) * 0.0000012 : 0;
    if (ab) {
      const abT = (d.afterburner ?? 0) * atmo.sigma * (1 + 0.7 * mach) * clamp((this.n1 - 0.9) / 0.1, 0, 1);
      T += abT;
      ff += abT * d.sfc * 3.2;
    }
    this.thrust = T;
    this.fuelFlow = ff;
    const egtTarget = this.running ? atmo.T + 280 + 520 * pf + (ab ? 350 : 0) : atmo.T;
    this.egt += (egtTarget - this.egt) * dt / 2.5;
    this.cht = this.egt;
    this.shaftPower = 0;
    this.shaftTorque = 0;
    this.map = P0;
  }
}
