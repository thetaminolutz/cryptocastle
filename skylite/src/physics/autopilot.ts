// Autopilot. Like a real one it only moves the controls (servo rate-limited).
// Modes: HDG (heading select), ALT (altitude hold, with VS capture), VS, SPD (autothrottle).
// NAV / APP / autoland are added with the navigation radios in phase 5.
import type { AircraftSim } from './aircraft';

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const wrapPi = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class Autopilot {
  on = false;
  hdg = 0;        // rad
  alt = 0;        // m
  vs = 0;         // m/s
  spd = 0;        // m/s IAS
  spdOn = false;
  vsMode = false; // true: hold VS, false: capture/hold ALT
  private pitchCmd = 0;
  private rollCmd = 0;
  private iAlt = 0;
  private thrI = 0;

  engage(sim: AircraftSim): void {
    const t = sim.tel;
    this.on = true;
    this.hdg = t.heading;
    this.alt = Math.round(t.alt / 30.48) * 30.48;
    this.vs = 0;
    this.spd = t.ias;
    this.vsMode = false;
    this.pitchCmd = sim.controls.pitch;
    this.rollCmd = sim.controls.roll;
    this.iAlt = 0;
    this.thrI = sim.controls.throttle;
  }

  disengage(): void { this.on = false; this.spdOn = false; }

  get modeText(): string {
    if (!this.on) return '';
    return `HDG ${Math.round(((this.hdg * 180) / Math.PI + 360) % 360)}  ${this.vsMode ? 'VS ' + Math.round(this.vs * 196.85) : 'ALT ' + Math.round(this.alt / 0.3048)}${this.spdOn ? '  SPD ' + Math.round(this.spd / 0.5144) : ''}`;
  }

  /** Run after the pilot assists; overrides pitch/roll (and throttle with SPD). */
  apply(sim: AircraftSim, dt: number): void {
    if (!this.on) return;
    const t = sim.tel, c = sim.controls;
    if (t.onGround || t.stall > 0.3) { this.disengage(); return; }
    // lateral: heading error → bank command (max 25°) → aileron
    const hErr = wrapPi(this.hdg - t.heading);
    const bankCmd = clamp(hErr * 1.6, -0.44, 0.44);
    const p = -sim.omega.z;
    const rollTarget = clamp((bankCmd - t.bank) * 1.8 - p * 0.9, -0.5, 0.5);
    this.rollCmd += clamp(rollTarget - this.rollCmd, -dt * 1.5, dt * 1.5);
    c.roll = this.rollCmd;
    // vertical: target vertical speed from altitude error, then pitch attitude
    let vsT = this.vs;
    if (!this.vsMode) {
      const e = this.alt - t.alt;
      vsT = clamp(e * 0.12, -6, 6);
      this.iAlt = clamp(this.iAlt + e * dt * 0.002, -0.05, 0.05);
    }
    const q = sim.omega.x;
    const thetaT = clamp(t.alpha + Math.asin(clamp(vsT / Math.max(t.tas, 20), -0.5, 0.5)) + this.iAlt, -0.25, 0.3);
    const pitchTarget = clamp(c.trim * 0 + (thetaT - t.pitch) * 2.5 - q * 1.2 + (vsT - t.vs) * 0.03, -0.6, 0.6);
    this.pitchCmd += clamp(pitchTarget - this.pitchCmd, -dt * 1.2, dt * 1.2);
    c.pitch = this.pitchCmd;
    // auto-trim slowly so the servo isn't loaded
    c.trim = clamp(c.trim + clamp(this.pitchCmd, -0.3, 0.3) * dt * 0.05, -1, 1);
    // coordinated turns
    c.yaw = clamp(c.yaw - sim.omega.y * 0.1, -1, 1);
    // autothrottle
    if (this.spdOn) {
      const e = this.spd - t.ias;
      this.thrI = clamp(this.thrI + e * dt * 0.01, 0, 1);
      c.throttle = clamp(this.thrI + e * 0.05, 0, 1);
    }
  }
}
