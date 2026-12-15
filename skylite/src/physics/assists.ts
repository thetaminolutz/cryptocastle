// Pilot assists. They never touch forces: like a helpful instructor they only move
// the controls (stick, rudder, trim, mixture). The physics stays identical.
//  Easy:      attitude hold when the stick is centred, auto-trim, auto-coordination,
//             stall/overspeed protection, stick steers on the ground, auto engine start.
//  Realistic: light yaw damping, automatic mixture.
//  Expert:    raw controls, manual mixture.
import type { AircraftSim } from './aircraft';
import type { AssistLevel } from '../core/settings';

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);

export interface PilotInput { pitch: number; roll: number; yaw: number; throttle: number; brake: number; trimRate: number }

export class Assists {
  level: AssistLevel = 'easy';
  private holdBank = 0;
  private holdPitch = 0;
  private holding = false;

  apply(sim: AircraftSim, inp: PilotInput, dt: number): void {
    const c = sim.controls;
    const t = sim.tel;
    sim.assists.autoMixture = this.level !== 'expert';
    c.throttle = inp.throttle;
    c.brake = inp.brake;
    c.trim = clamp(c.trim + inp.trimRate * dt * 0.25, -1, 1);
    if (this.level === 'expert') { c.pitch = inp.pitch; c.roll = inp.roll; c.yaw = inp.yaw; return; }
    if (this.level === 'realistic') {
      c.pitch = inp.pitch; c.roll = inp.roll;
      c.yaw = clamp(inp.yaw - (t.onGround ? 0 : sim.omega.y * 0.15), -1, 1);
      return;
    }
    // ---------------- Easy
    const airborne = !t.onGround && t.agl > 2;
    const q = sim.omega.x, p = -sim.omega.z, r = -sim.omega.y;
    let pitch = inp.pitch, roll = inp.roll, yaw = inp.yaw;
    if (airborne) {
      const stickFree = Math.abs(inp.roll) < 0.06 && Math.abs(inp.pitch) < 0.06;
      if (stickFree && !this.holding) { this.holding = true; this.holdBank = clamp(t.bank, -0.5, 0.5); this.holdPitch = t.pitch; }
      if (!stickFree) this.holding = false;
      // roll: rate damping; with the stick centred, return to wings level (or hold a gentle bank)
      if (Math.abs(inp.roll) < 0.06) {
        this.holdBank *= 1 - dt * 0.25;
        roll = clamp((this.holdBank - t.bank) * 2.2 - p * 0.6, -0.7, 0.7);
      } else roll = clamp(inp.roll - p * 0.25, -1, 1);
      // bank limit 60°
      if (Math.abs(t.bank) > 1.05) roll = clamp(roll - Math.sign(t.bank) * (Math.abs(t.bank) - 1.05) * 4, -1, 1);
      // pitch: damping + auto-trim toward the attitude the pilot left it at
      if (Math.abs(inp.pitch) < 0.06) {
        const err = this.holdPitch - t.pitch;
        pitch = clamp(err * 3 - q * 1.2, -0.6, 0.6);
        c.trim = clamp(c.trim + pitch * dt * 0.35, -1, 1);
      } else {
        pitch = clamp(inp.pitch - q * 0.4, -1, 1);
        this.holdPitch = t.pitch;
      }
      // turn coordination + yaw damper
      yaw = clamp(inp.yaw - t.ny * 2.5 - r * 0.3, -1, 1);
      // stall protection: ease the stick forward as the wing nears the stall
      if (t.stall > 0.05 || t.alpha > 0.24) pitch = Math.min(pitch, -0.3 - t.stall);
      // overspeed protection
      if (t.overspeed) pitch = Math.max(pitch, 0.25);
    } else {
      this.holding = false;
      this.holdPitch = t.pitch;
      // on the ground the stick also steers the nose wheel and rudder
      // anti ground-loop yaw damping (taildraggers) once rolling
      const gs = Math.hypot(sim.vel.x, sim.vel.z);
      yaw = clamp(inp.yaw + inp.roll * 0.8 + (gs > 4 ? sim.omega.y * 1.2 : 0), -1, 1);
      roll = clamp(inp.roll * 0.5, -1, 1);
      pitch = inp.pitch;
    }
    c.pitch = pitch; c.roll = roll; c.yaw = yaw;
    // auto-start: advancing the throttle with a dead engine cranks it
    for (const e of sim.engines) if (!e.running && !e.failed && inp.throttle > 0.05) e.starter = true;
  }
}
