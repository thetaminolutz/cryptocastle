// Autopilot. Like a real one it only moves the controls (servo rate-limited).
// Lateral modes: HDG (heading select), NAV (VOR radial / GPS track), LOC (localizer).
// Vertical modes: ALT (hold, with capture), VS, GS (glideslope). SPD = autothrottle.
// APP arms LOC + GS together. With an autoland-capable aircraft the approach continues
// through flare, retard, touchdown and roll-out; otherwise the AP drops at 200 ft.
import type { AircraftSim } from './aircraft';

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const wrapPi = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const D2R = Math.PI / 180;

/** What the autopilot needs from the navigation receiver (see game/nav.ts). */
export interface ApNav {
  valid: boolean; kind: string; course: number; cdi: number; xtk: number;
  gsValid: boolean; gs: number; gsErr: number; along: number;
}

export type LatMode = 'HDG' | 'NAV' | 'LOC' | 'ROLL';
export type VertMode = 'ALT' | 'VS' | 'GS' | 'FLARE';

export class Autopilot {
  on = false;
  hdg = 0;        // rad
  alt = 0;        // m
  vs = 0;         // m/s
  spd = 0;        // m/s IAS
  spdOn = false;
  lat: LatMode = 'HDG';
  vert: VertMode = 'ALT';
  navArmed = false;
  appArmed = false;
  gsArmed = false;
  autoland = false;
  /** set when the AP gives control back on its own (reason shown on the HUD) */
  onDisconnect: (why: string) => void = () => {};
  private pitchCmd = 0;
  private rollCmd = 0;
  private iAlt = 0;
  private thrI = 0;
  private iXtk = 0;

  /** backwards-compatible: true while holding a vertical speed */
  get vsMode(): boolean { return this.vert === 'VS'; }
  set vsMode(v: boolean) { this.vert = v ? 'VS' : 'ALT'; }

  engage(sim: AircraftSim): void {
    const t = sim.tel;
    this.on = true;
    this.hdg = t.heading;
    this.alt = Math.round(t.alt / 30.48) * 30.48;
    this.vs = 0;
    this.spd = t.ias;
    this.lat = 'HDG'; this.vert = 'ALT';
    this.navArmed = this.appArmed = this.gsArmed = false;
    this.autoland = !!sim.def.autoland;
    this.pitchCmd = sim.controls.pitch;
    this.rollCmd = sim.controls.roll;
    this.iAlt = 0; this.iXtk = 0;
    this.thrI = sim.controls.throttle;
  }

  disengage(): void { this.on = false; this.spdOn = false; this.navArmed = this.appArmed = this.gsArmed = false; }

  /** NAV: follow the selected VOR radial or GPS track */
  armNav(): void { this.navArmed = true; this.appArmed = false; }
  /** APP: localizer + glideslope */
  armApp(): void { this.appArmed = true; this.gsArmed = true; this.navArmed = false; }
  setHdgMode(): void { this.lat = 'HDG'; this.navArmed = this.appArmed = false; }
  setAltMode(alt?: number): void { if (alt !== undefined) this.alt = alt; this.vert = 'ALT'; this.gsArmed = false; }
  setVsMode(vs: number): void { this.vs = vs; this.vert = 'VS'; }

  get modeText(): string {
    if (!this.on) return '';
    const lat = this.lat === 'HDG' ? `HDG ${Math.round(((this.hdg / D2R) + 360) % 360)}` : this.lat;
    const vert = this.vert === 'VS' ? `VS ${Math.round(this.vs * 196.85)}` : this.vert === 'ALT' ? `ALT ${Math.round(this.alt / 0.3048)}` : this.vert;
    const arm = [this.navArmed ? 'NAV' : '', this.appArmed ? 'LOC' : '', this.gsArmed && this.vert !== 'GS' ? 'G/S' : ''].filter(Boolean).join(' ');
    return `${lat}  ${vert}${this.spdOn ? '  SPD ' + Math.round(this.spd / 0.5144) : ''}${arm ? '  ·' + arm : ''}${this.autoland && (this.lat === 'LOC' || this.lat === 'ROLL') ? '  LAND' : ''}`;
  }

  /** Run after the pilot assists; overrides pitch/roll (and throttle with SPD). */
  apply(sim: AircraftSim, dt: number, nav?: ApNav): void {
    if (!this.on) return;
    const t = sim.tel, c = sim.controls;
    if (t.stall > 0.3) { this.disengage(); this.onDisconnect('STALL'); return; }
    if (t.onGround && this.lat !== 'ROLL' && this.vert !== 'FLARE') { this.disengage(); return; }

    // ---------------------------------------------------------- mode logic
    const navOk = !!nav && nav.valid;
    if (this.navArmed && navOk && nav!.kind !== 'ILS') {
      // capture when the intercept closes within ~2 NM or the needle comes alive
      if (Math.abs(nav!.cdi) < 0.95 || Math.abs(nav!.xtk) < 3700) { this.lat = 'NAV'; this.navArmed = false; this.iXtk = 0; }
    }
    if (this.appArmed && navOk && nav!.kind === 'ILS' && Math.abs(nav!.cdi) < 0.9) { this.lat = 'LOC'; this.appArmed = false; this.iXtk = 0; }
    if (this.gsArmed && this.lat === 'LOC' && navOk && nav!.gsValid && nav!.gs < 0.15 && nav!.gs > -1) { this.vert = 'GS'; this.gsArmed = false; }
    if ((this.lat === 'NAV' || this.lat === 'LOC') && !navOk) { this.hdg = t.heading; this.lat = 'HDG'; this.onDisconnect('NAV LOST'); }
    if (this.vert === 'GS' && navOk && !nav!.gsValid && t.agl > 60) { this.vert = 'ALT'; this.alt = t.alt; }
    // decision height for aircraft without autoland
    if (this.vert === 'GS' && !this.autoland && t.agl < 61) { this.disengage(); this.onDisconnect('MINIMUMS'); return; }
    if (this.vert === 'GS' && this.autoland && t.agl < 13) { this.vert = 'FLARE'; }

    // ---------------------------------------------------------- lateral
    let bankCmd: number;
    if ((this.lat === 'NAV' || this.lat === 'LOC') && navOk) {
      const n = nav!;
      const loc = this.lat === 'LOC';
      // intercept angle grows with the cross-track error (max 30°), plus a slow integral for wind
      // closure rate V·k ≈ 0.06 /s keeps the track loop slower than the heading loop
      const k = (loc ? 0.06 : 0.045) / Math.max(40, t.gs);
      this.iXtk = clamp(this.iXtk + n.xtk * dt * (loc ? 0.00004 : 0.00001), -0.15, 0.15);
      const want = n.course + clamp(n.xtk * k, -30 * D2R, 30 * D2R) + this.iXtk;
      this.hdg = want;
      const hErr = wrapPi(want - t.heading);
      bankCmd = clamp(hErr * (loc ? 2.2 : 1.6), loc ? -0.35 : -0.44, loc ? 0.35 : 0.44);
    } else if (this.lat === 'ROLL') {
      bankCmd = 0;
    } else {
      bankCmd = clamp(wrapPi(this.hdg - t.heading) * 1.6, -0.44, 0.44);
    }
    // wings level for the last few metres
    if (this.vert === 'FLARE' || this.lat === 'ROLL') bankCmd = clamp(bankCmd, -0.05, 0.05);
    const p = -sim.omega.z;
    const rollTarget = clamp((bankCmd - t.bank) * 1.8 - p * 0.9, -0.5, 0.5);
    this.rollCmd += clamp(rollTarget - this.rollCmd, -dt * 1.5, dt * 1.5);
    c.roll = this.rollCmd;

    // ---------------------------------------------------------- vertical
    let vsT = this.vs;
    if (this.vert === 'ALT') {
      const e = this.alt - t.alt;
      vsT = clamp(e * 0.12, -6, 6);
      this.iAlt = clamp(this.iAlt + e * dt * 0.002, -0.05, 0.05);
    } else if (this.vert === 'GS' && navOk) {
      // follow the path: nominal descent for the groundspeed plus a correction toward the beam
      vsT = -t.gs * Math.tan(3 * D2R) + clamp(nav!.gsErr * 0.2, -4, 4);
    } else if (this.vert === 'FLARE') {
      // exponential flare: sink rate proportional to height, ~1 ft/s at touchdown
      vsT = -Math.max(0.5, (t.agl - 0.5) * 0.3);
    }
    const q = sim.omega.x;
    if (this.lat === 'ROLL' && t.onGround) {
      // roll-out: nose down gently, track the localizer with the rudder
      this.pitchCmd += clamp(-0.15 - this.pitchCmd, -dt, dt);
    } else {
      const thetaT = clamp(t.alpha + Math.asin(clamp(vsT / Math.max(t.tas, 20), -0.5, 0.5)) + this.iAlt, -0.25, 0.3);
      const pitchTarget = clamp((thetaT - t.pitch) * 2.5 - q * 1.2 + (vsT - t.vs) * 0.03, -0.6, 0.6);
      this.pitchCmd += clamp(pitchTarget - this.pitchCmd, -dt * 1.2, dt * 1.2);
    }
    c.pitch = this.pitchCmd;
    // auto-trim slowly so the servo isn't loaded
    if (!t.onGround) c.trim = clamp(c.trim + clamp(this.pitchCmd, -0.3, 0.3) * dt * 0.05, -1, 1);
    // coordinated turns; on the runway steer onto the centreline
    if ((this.lat === 'ROLL' || this.vert === 'FLARE') && navOk) {
      const want = nav!.course + clamp(nav!.xtk * 0.02, -0.1, 0.1);
      c.yaw = clamp(wrapPi(want - t.heading) * 3 + sim.omega.y * 0.8, -1, 1);
    } else c.yaw = clamp(-sim.omega.y * 0.5, -1, 1) * 0.5; // yaw damper

    // ---------------------------------------------------------- thrust
    if (this.vert === 'FLARE' || this.lat === 'ROLL') {
      // retard at 20 ft, spoilers and brakes after touchdown
      if (t.agl < 7 || t.onGround) { c.throttle = 0; this.thrI = 0; }
      if (t.onGround) {
        this.lat = 'ROLL';
        c.spoiler = 1;
        c.brake = clamp((t.gs - 15) / 30, 0, 0.6);
        if (t.gs < 15) { c.brake = 0; this.disengage(); this.onDisconnect('LANDED'); }
      }
    } else if (this.spdOn) {
      const e = this.spd - t.ias;
      this.thrI = clamp(this.thrI + e * dt * 0.01, 0, 1);
      c.throttle = clamp(this.thrI + e * 0.05, 0, 1);
    }
  }
}
