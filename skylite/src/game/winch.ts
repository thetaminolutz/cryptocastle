// Winch launch for gliders. A ground winch at the far end of the field reels in a cable
// hooked to the glider's belly hook (just ahead of and below the CG). The winch driver
// sets the tension from the glider's airspeed. The cable releases itself when the
// glider is nearly overhead, or when it pulls from behind; the pilot can release at any
// time. A wing runner keeps the wings level for the first metres of the ground roll.
import { Vector3 } from 'three';
import type { AircraftSim } from '../physics/aircraft';

export interface WinchState {
  /** winch position (world) */
  x: number; y: number; z: number;
  attached: boolean;
  /** sim time of the release, −1 while attached */
  releasedAt: number;
  /** hook point (body, datum coordinates) */
  hook: Vector3;
  tension: number;
  /** target airspeed (m/s) the winch driver aims for */
  vTarget: number;
  reason: '' | 'pilot' | 'auto' | 'back';
  /** highest point of the launch */
  topAlt: number;
  /** sim time the winch started pulling */
  t0: number;
}

const _w = new Vector3(), _d = new Vector3(), _f = new Vector3();

/** Set up a launch: the glider stands on the ground, the winch is `cable` metres ahead. */
export function winchSetup(sim: AircraftSim, heading: number, elev: number, cable = 1100): WinchState {
  const dx = Math.sin(heading), dz = -Math.cos(heading);
  const hook = new Vector3(sim.cg.x, sim.cg.y - 0.25, sim.cg.z - 0.3);
  const vs = sim.def.speeds;
  return {
    x: sim.pos.x + dx * cable, y: elev + 1, z: sim.pos.z + dz * cable,
    attached: true, releasedAt: -1, hook, tension: 0,
    vTarget: Math.max(vs.vs1 * 1.45, vs.bestGlide * 1.08) * 0.5144,
    reason: '', topAlt: sim.pos.y, t0: sim.t
  };
}

export function winchHookWorld(sim: AircraftSim, st: WinchState, out: Vector3): Vector3 { return sim.pointToWorld(st.hook, out); }

/** Release the cable. */
export function winchRelease(sim: AircraftSim, st: WinchState, reason: WinchState['reason']): void {
  if (!st.attached) return;
  st.attached = false; st.releasedAt = sim.t; st.reason = reason; st.tension = 0;
  sim.ext.on = false;
}

/** Re-attach after a rewind to before the release. */
export function winchRewind(sim: AircraftSim, st: WinchState): void {
  if (st.releasedAt >= 0 && sim.t < st.releasedAt) { st.attached = true; st.releasedAt = -1; st.reason = ''; }
}

/** One physics step. Returns 'released' on the step the cable lets go. */
export function winchStep(sim: AircraftSim, st: WinchState, dt: number): 'released' | null {
  if (!st.attached) { sim.ext.on = false; return null; }
  st.topAlt = Math.max(st.topAlt, sim.pos.y);
  const hook = winchHookWorld(sim, st, _w);
  _d.set(st.x - hook.x, st.y - hook.y, st.z - hook.z);
  const len = _d.length();
  const horiz = Math.hypot(_d.x, _d.z);
  _d.divideScalar(Math.max(len, 1e-3));
  // the cable comes off by itself when it points steeply down or back
  const elevAngle = Math.atan2(-_d.y, Math.hypot(_d.x, _d.z)); // angle below the horizon
  const fwd = _f.set(0, 0, -1).applyQuaternion(sim.q);
  if (elevAngle > (66 * Math.PI) / 180 || horiz < 30 || (elevAngle > (45 * Math.PI) / 180 && fwd.y < -0.05)) { winchRelease(sim, st, 'auto'); return 'released'; }
  if (fwd.dot(_d) < -0.2 && sim.tel.gs > 5) { winchRelease(sim, st, 'back'); return 'released'; }
  // winch driver: full pull for the ground run, then hold the launch speed
  const W = sim.mass * 9.81;
  const ias = sim.tel.ias;
  let T = W * (1.05 + 0.09 * (st.vTarget - ias));
  // gentle take-up of the slack in the first second
  T *= Math.min(1, Math.max(0, sim.t - st.t0) / 0.8);
  // the driver eases off as the glider nears the top of the launch
  T *= Math.max(0.25, Math.min(1, ((66 * Math.PI) / 180 - elevAngle) / ((20 * Math.PI) / 180)));
  T = Math.max(0, Math.min(1.3 * W, T));
  st.tension += (T - st.tension) * Math.min(1, dt * 6);
  sim.ext.on = true;
  sim.ext.force.copy(_d).multiplyScalar(st.tension);
  sim.ext.point.copy(st.hook);
  // wing runner: holds the wings level until the glider is moving
  sim.ext.moment.set(0, 0, 0);
  if (sim.tel.gs < 6 && sim.pos.y - st.y < 3) {
    const right = _w.set(1, 0, 0).applyQuaternion(sim.q);
    const bank = Math.asin(Math.max(-1, Math.min(1, right.y)));
    const p = sim.omega.z;
    sim.ext.moment.z = -bank * 25000 - p * 6000;
  }
  return null;
}

/** (re)start the pull at the current sim time (slack take-up starts here) */
export function winchStart(sim: AircraftSim, st: WinchState): void { st.t0 = sim.t; }
