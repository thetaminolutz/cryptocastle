import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { TRAINER } from '../src/aircraft/trainer';
import { GLIDER_DEF } from '../src/aircraft/glider';
import { FlatEnvironment } from '../src/physics/aircraft';
import { atmosphere, tasToCas, casToTas } from '../src/physics/atmosphere';
import { airfoilCoeffs } from '../src/physics/airfoil';
import { trimSim } from '../src/physics/trim';
import { NACA2412 } from '../src/aircraft/airfoils';
import { DT, measureGlide, measureStall, measureTakeoff, newSim } from './helpers';

describe('atmosphere', () => {
  it('matches ISA reference points', () => {
    const sl = atmosphere(0);
    expect(sl.rho).toBeCloseTo(1.225, 3);
    expect(sl.T).toBeCloseTo(288.15, 2);
    const a = atmosphere(3048); // 10,000 ft
    expect(a.rho).toBeCloseTo(0.9046, 2);
    const t = atmosphere(11000);
    expect(t.T).toBeCloseTo(216.65, 1);
    expect(atmosphere(0, 20).rho).toBeLessThan(sl.rho);
  });
  it('converts TAS ↔ CAS consistently', () => {
    const a = atmosphere(6000);
    const cas = tasToCas(150, a);
    expect(cas).toBeLessThan(150);
    expect(casToTas(cas, a)).toBeCloseTo(150, 1);
  });
});

describe('airfoil', () => {
  it('has a lift break past clMax and flat-plate behaviour deep in stall', () => {
    const c = { cl: 0, cd: 0, cm: 0, stalled: 0 };
    let peak = 0, peakA = 0;
    for (let a = 0; a < 30; a += 0.25) {
      airfoilCoeffs(NACA2412, (a * Math.PI) / 180, 0, 0, 0, 0.1, c);
      if (c.cl > peak) { peak = c.cl; peakA = a; }
    }
    expect(peak).toBeGreaterThan(1.35);
    expect(peak).toBeLessThan(1.6);
    expect(peakA).toBeGreaterThan(10);
    expect(peakA).toBeLessThan(20);
    airfoilCoeffs(NACA2412, (peakA + 8) * Math.PI / 180, 0, 0, 0, 0.1, c);
    expect(c.cl).toBeLessThan(peak * 0.85);
    airfoilCoeffs(NACA2412, Math.PI / 2, 0, 0, 0, 0.1, c);
    expect(c.cd).toBeGreaterThan(1.7);
    expect(Math.abs(c.cl)).toBeLessThan(0.3);
  });
});

describe('trainer flight model', () => {
  it('holds altitude in trimmed level flight with hands off', () => {
    const s = newSim(TRAINER);
    s.placeInAir(0, 1000, 0, 0, 100 * 0.5144);
    trimSim(s, 100, 90);
    const alt0 = s.pos.y;
    let maxDev = 0;
    // stick released in pitch; aileron and rudder stay where trim left them
    s.controls.pitch = 0;
    for (let i = 0; i < 120 * 60; i++) {
      s.step(DT);
      maxDev = Math.max(maxDev, Math.abs(s.pos.y - alt0));
    }
    expect(maxDev).toBeLessThan(40);
    expect(Math.abs(s.tel.bank)).toBeLessThan(0.35); // spiral mode slow, not divergent within a minute
  });

  it('stalls within 10% of the published stall speeds', () => {
    const clean = measureStall(TRAINER, 0);
    const full = measureStall(TRAINER, 3);
    expect(Math.abs(clean - TRAINER.speeds.vs1) / TRAINER.speeds.vs1).toBeLessThan(0.1);
    expect(Math.abs(full - TRAINER.speeds.vs0) / TRAINER.speeds.vs0).toBeLessThan(0.1);
    expect(full).toBeLessThan(clean);
  });

  it('takes off in a realistic distance', () => {
    const r = measureTakeoff(TRAINER);
    expect(r.roll).toBeGreaterThan(180);
    expect(r.roll).toBeLessThan(380);
    expect(r.liftoffKt).toBeGreaterThan(50);
  });

  it('reaches roughly 120 kt cruise', () => {
    const s = newSim(TRAINER);
    s.placeInAir(0, 1500, 0, 0, 110 * 0.5144);
    trimSim(s, 140, 60);
    const tasKt = s.tel.tas / 0.5144;
    expect(tasKt).toBeGreaterThan(110);
    expect(tasKt).toBeLessThan(140);
  });

  it('glides around 8–10:1 with the engine dead', () => {
    const ld = measureGlide(TRAINER, 68);
    expect(ld).toBeGreaterThan(7);
    expect(ld).toBeLessThan(11);
  });

  it('never produces NaN under random abuse', () => {
    const s = newSim(TRAINER);
    s.placeInAir(0, 3000, 0, 0, 60);
    let seed = 12345;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
    for (let i = 0; i < 120 * 120; i++) {
      if (i % 30 === 0) {
        s.controls.pitch = rnd(); s.controls.roll = rnd(); s.controls.yaw = rnd();
        s.controls.throttle = (rnd() + 1) / 2; s.controls.flapLever = Math.floor((rnd() + 1) * 2);
      }
      s.step(DT);
      if (s.pos.y < 200) { s.pos.y = 3000; }
      expect(s.isFinite()).toBe(true);
    }
  });

  it('never gains energy without thrust or wind', () => {
    const s = newSim(TRAINER);
    s.placeInAir(0, 2000, 0, 0, 50);
    for (const e of s.engines) { e.running = false; e.failed = true; e.omega = 0; }
    // prop inertia is a store of energy: hold it still so only the airframe counts
    let e0 = s.energy();
    for (let i = 0; i < 120 * 60; i++) {
      s.controls.pitch = Math.sin(i / 200) * 0.6; s.controls.roll = Math.sin(i / 150) * 0.5;
      s.engines[0].omega = 0;
      s.step(DT);
      const e1 = s.energy();
      expect(e1).toBeLessThanOrEqual(e0 + 1e-6 * Math.abs(e0) + 5);
      e0 = Math.min(e0, e1);
    }
  });

  it('rolls left under full power at low speed (torque / P-factor)', () => {
    const s = newSim(TRAINER);
    s.placeInAir(0, 1000, 0, 0, 30);
    s.engines[0].omega = (2400 / 60) * 2 * Math.PI;
    s.controls.throttle = 1;
    for (let i = 0; i < 240; i++) s.step(DT);
    expect(s.tel.bank).toBeLessThan(0);
  });

  it('enters a spin and recovers with opposite rudder and forward stick (PARE)', () => {
    const s = newSim(TRAINER);
    s.placeInAir(0, 2500, 0, 0, 60 * 0.5144);
    trimSim(s, 60, 30);
    s.controls.throttle = 0;
    let maxYaw = 0;
    for (let i = 0; i < 120 * 8; i++) { s.controls.pitch = 1; s.controls.yaw = 1; s.controls.roll = 0; s.step(DT); if (i > 120 * 3) maxYaw = Math.max(maxYaw, Math.abs(s.tel.turnRate)); }
    expect(maxYaw).toBeGreaterThan(1.2); // > ~70 °/s autorotation
    // Power idle, Ailerons neutral, Rudder opposite, Elevator forward until rotation stops
    let t = 0;
    while (t < 8 && Math.abs(s.tel.turnRate) > 0.3) { s.controls.pitch = -0.6; s.controls.yaw = -1; s.controls.roll = 0; s.step(DT); t += DT; }
    expect(t).toBeLessThan(8);
    // neutralise rudder, roll wings level, then pull out of the dive
    for (let i = 0; i < 120 * 10; i++) {
      const bank = s.tel.bank;
      s.controls.yaw = Math.max(-1, Math.min(1, -s.tel.ny * 3));
      s.controls.roll = Math.max(-1, Math.min(1, -bank * 1.5 + s.omega.z * 0.3));
      s.controls.pitch = Math.abs(bank) < 0.6 ? Math.max(-1, Math.min(1, (0.05 - s.tel.pitch) * 2 - s.omega.x * 0.4)) : 0;
      s.step(DT);
    }
    expect(Math.abs(s.tel.turnRate)).toBeLessThan(0.15);
    expect(Math.abs(s.tel.bank)).toBeLessThan(0.3);
    expect(s.pos.y).toBeGreaterThan(500);
  });
});

describe('glider', () => {
  it('reaches a glide ratio near 45:1', () => {
    let best = 0;
    for (const kt of [50, 54, 58]) best = Math.max(best, measureGlide(GLIDER_DEF, kt));
    expect(best).toBeGreaterThan(40);
    expect(best).toBeLessThan(52);
  });
});

describe('ground handling', () => {
  it('stays parked and level with the parking brake set', () => {
    const s = newSim(TRAINER, new FlatEnvironment(120));
    s.placeOnGround(0, 0, 1);
    s.controls.parkingBrake = true;
    const p0 = s.pos.clone();
    for (let i = 0; i < 120 * 10; i++) s.step(DT);
    expect(s.pos.distanceTo(p0)).toBeLessThan(0.2);
    expect(s.isFinite()).toBe(true);
  });
  it('stops on a wet runway in a longer distance than on a dry one', () => {
    const run = (wet: number) => {
      const env = new FlatEnvironment(0);
      const g = env.ground.bind(env);
      env.ground = (x, z, o) => { g(x, z, o); o.wet = wet; return o; };
      const s = newSim(TRAINER, env);
      s.placeOnGround(0, 0, 0);
      s.vel.set(0, 0, -25);
      s.controls.brake = 1;
      const z0 = s.pos.z;
      for (let i = 0; i < 120 * 30 && s.vel.length() > 0.3; i++) s.step(DT);
      return Math.abs(s.pos.z - z0);
    };
    expect(run(1)).toBeGreaterThan(run(0) * 1.2);
  });
  it('crosswind pushes a parked aircraft less than its brakes hold', () => {
    const env = new FlatEnvironment(0);
    env.windVec = new Vector3(12, 0, 0);
    const s = newSim(TRAINER, env);
    s.placeOnGround(0, 0, 0);
    s.controls.parkingBrake = true;
    const p0 = s.pos.clone();
    for (let i = 0; i < 120 * 10; i++) s.step(DT);
    expect(s.pos.distanceTo(p0)).toBeLessThan(1.5);
  });
});
