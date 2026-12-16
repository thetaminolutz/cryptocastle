// Trim helpers: fly the model with cascaded loops (outer speed / flight-path → pitch
// attitude, inner pitch attitude → elevator) until steady, moving the steady elevator
// into the trim tab. Used to spawn "in the air / on final" and by the tests.
import { AircraftSim } from './aircraft';

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);

export interface TrimResult { pitch: number; throttle: number; trim: number; ok: boolean; alpha: number }

/**
 * @param gamma desired flight-path angle (rad), negative for descent
 * @param fixedThrottle if given, throttle is held and speed is flown with pitch (glide)
 */
export function trimSim(sim: AircraftSim, iasKt: number, seconds = 60, gamma = 0, fixedThrottle?: number): TrimResult {
  const dt = 1 / 120;
  const target = iasKt * 0.5144;
  const c = sim.controls;
  let thetaCmd = sim.tel.pitch || 0.05;
  let iThr = fixedThrottle ?? clamp(c.throttle || 0.6, 0.2, 1);
  for (let i = 0; i < seconds * 120; i++) {
    const t = sim.tel;
    const tas = Math.max(1, t.tas);
    const fpa = Math.asin(clamp(t.vs / tas, -1, 1));
    const spdErr = (t.ias - target) / target; // + = too fast
    if (fixedThrottle === undefined) {
      thetaCmd += clamp(gamma - fpa, -0.1, 0.1) * dt * 0.8;
      iThr = clamp(iThr - spdErr * dt * 0.6, 0, 1);
      c.throttle = clamp(iThr - spdErr * 1.2, 0, 1);
    } else {
      thetaCmd += clamp(spdErr, -0.2, 0.2) * dt * 0.35;
      c.throttle = fixedThrottle;
    }
    thetaCmd = clamp(thetaCmd, -0.35, 0.35);
    const extra = fixedThrottle === undefined ? (gamma - fpa) * 0.6 : spdErr * 0.4;
    // gain scheduling: elevator power grows with dynamic pressure (≈ ias²)
    const g = clamp((40 / Math.max(20, t.ias)) ** 2, 0.08, 1);
    const stick = clamp(g * (3 * (thetaCmd + extra - t.pitch) - 1.2 * sim.omega.x), -1, 1);
    // bleed the steady stick force into the trim tab
    c.trim = clamp(c.trim + stick * dt * 0.5, -1, 1);
    c.pitch = clamp(stick, -1, 1);
    c.roll = clamp(-2.5 * t.bank + 0.4 * sim.omega.z, -1, 1);
    c.yaw = clamp(-0.5 * sim.omega.y, -1, 1) * 0.5; // yaw damping only: ball-centring can fight big rudders
    sim.step(dt);
  }
  const ok = Math.abs(sim.tel.ias - target) < target * 0.05 && Math.abs(sim.tel.vs - Math.sin(gamma) * sim.tel.tas) < 1;
  return { pitch: c.pitch, throttle: c.throttle, trim: c.trim, ok, alpha: sim.tel.alpha };
}
