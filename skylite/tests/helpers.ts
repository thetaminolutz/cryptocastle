// Shared flight-test procedures (used by vitest and by the in-game test harness).
import { AircraftSim, FlatEnvironment } from '../src/physics/aircraft';
import type { AircraftDef } from '../src/physics/types';
import { trimSim } from '../src/physics/trim';

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export const DT = 1 / 120;

export function newSim(def: AircraftDef, env = new FlatEnvironment(0)): AircraftSim {
  return new AircraftSim(def, env);
}

/** Power-idle stall: hold altitude while decelerating ~1 kt/s; return IAS (kt) at the lift break. */
export function measureStall(def: AircraftDef, flapLever = 0): number {
  const s = newSim(def);
  s.placeInAir(0, 1500, 0, 0, 75 * 0.5144);
  s.controls.flapLever = flapLever;
  trimSim(s, def.speeds.vs1 * 1.5, 40);
  s.controls.throttle = 0;
  const alt0 = s.pos.y;
  let minIas = Infinity;
  let iP = 0;
  for (let i = 0; i < 120 * 90; i++) {
    const t = s.tel;
    // pitch up progressively to hold altitude (like a pilot doing a power-off stall)
    const err = (alt0 - s.pos.y) * 0.02 - t.vs * 0.08;
    iP += err * DT * 0.5;
    s.controls.pitch = clamp(err + iP - s.omega.x * 0.5, -1, 1);
    s.controls.roll = clamp(-t.bank * 2 - s.omega.z * -0.4, -1, 1);
    s.step(DT);
    if (t.ias < minIas) minIas = t.ias;
    // lift break: sink rate develops although the stick is coming back, or nose drops
    if (t.stall > 0.5 && t.vs < -2.5) break;
    if (t.vs < -6) break;
  }
  return minIas / 0.5144;
}

/** Full-power takeoff from standstill. Returns ground roll (m) until every wheel is off the ground. */
export function measureTakeoff(def: AircraftDef, flapLever = 0): { roll: number; time: number; liftoffKt: number } {
  const s = newSim(def);
  s.placeOnGround(0, 0, 0);
  s.startEngines(true);
  s.controls.flapLever = flapLever;
  s.controls.trim = 0.15;
  for (let i = 0; i < 120 * 4; i++) { s.controls.throttle = 0; s.controls.parkingBrake = true; s.step(DT); }
  s.controls.parkingBrake = false;
  const z0 = s.pos.z;
  let airborneFor = 0;
  for (let i = 0; i < 120 * 90; i++) {
    const t = s.tel;
    s.controls.throttle = 1;
    // rotate at Vr, then hold ~8° pitch
    const rot = t.ias / 0.5144 >= def.speeds.vr;
    s.controls.pitch = rot ? clamp((0.14 - t.pitch) * 4 - s.omega.x * 0.5, -1, 1) : 0;
    // keep straight: rudder against heading drift and yaw rate
    const hdgErr = Math.atan2(Math.sin(t.heading), Math.cos(t.heading));
    s.controls.yaw = clamp(-hdgErr * 8 - s.omega.y * -2 + (t.onGround ? 0 : 0), -1, 1);
    s.controls.roll = clamp(-t.bank * 3, -1, 1);
    s.step(DT);
    const anyWheel = s.gear.some((g) => g.onGround);
    if (!anyWheel) airborneFor += DT; else airborneFor = 0;
    if (airborneFor > 0.5) return { roll: Math.abs(s.pos.z - z0) - t.gs * 0.5, time: i * DT - 0.5, liftoffKt: t.ias / 0.5144 };
  }
  return { roll: Infinity, time: Infinity, liftoffKt: 0 };
}

/** Glide at a given IAS with engines off; returns distance / height lost. */
export function measureGlide(def: AircraftDef, iasKt: number): number {
  const s = newSim(def);
  s.placeInAir(0, 2000, 0, 0, iasKt * 0.5144);
  for (const e of s.engines) { e.running = false; e.failed = true; }
  trimSim(s, iasKt, 60, 0, 0);
  const p0 = s.pos.clone();
  for (let i = 0; i < 120 * 60; i++) {
    const t = s.tel;
    s.controls.roll = clamp(-t.bank * 2.5 - s.omega.z * -0.3, -1, 1);
    s.step(DT);
  }
  const dist = Math.hypot(s.pos.x - p0.x, s.pos.z - p0.z);
  return dist / (p0.y - s.pos.y);
}
