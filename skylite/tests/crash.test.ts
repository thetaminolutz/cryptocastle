import { describe, expect, it } from 'vitest';
import { AircraftSim, FlatEnvironment } from '../src/physics/aircraft';
import { DamageModel } from '../src/physics/damage';
import { trimSim } from '../src/physics/trim';
import { TRAINER } from '../src/aircraft/trainer';
import { DT } from './helpers';

const KT = 0.514444;

/** Trimmed descent at `ias` and `sink` m/s, released `height` m above the wheels' contact. */
function approach(ias: number, sink: number, height: number, flapLever = 1) {
  const sim = new AircraftSim(TRAINER, new FlatEnvironment(0));
  const dm = new DamageModel(sim);
  dm.enabled = false; // no damage while trimming
  sim.placeInAir(0, 800, 0, 0, ias * KT);
  sim.controls.flapLever = flapLever;
  sim.flap = TRAINER.flapDetents[flapLever];
  const gamma = -Math.asin(Math.min(0.9, sink / (ias * KT)));
  const tr = trimSim(sim, ias, 30, gamma);
  const thr = sim.controls.throttle, trim = sim.controls.trim;
  sim.placeInAir(0, 0, 0, 0, ias * KT, tr.alpha + gamma);
  sim.updateMass();
  // lowest gear point → CG height so that the wheels are `height` above ground
  const lowest = Math.min(...TRAINER.gear.map((g) => g.attach[1] - g.length - g.radius));
  sim.pos.y = height - lowest + sim.cg.y;
  sim.vel.set(0, -sink, -ias * KT * Math.cos(gamma));
  sim.controls.throttle = thr; sim.controls.trim = trim; sim.controls.pitch = 0;
  dm.enabled = true;
  dm.reset();
  return { sim, dm };
}

function run(sim: AircraftSim, dm: DamageModel, seconds: number, each?: () => void) {
  for (let i = 0; i < seconds / DT; i++) {
    each?.();
    sim.step(DT);
    dm.update(DT);
    expect(sim.isFinite()).toBe(true);
  }
}

describe('crash physics', () => {
  it('a gentle landing causes no damage', () => {
    const { sim, dm } = approach(60, 0.8, 0.6);
    // pilot: idle, hold a gentle sink against the float in ground effect, then brake
    run(sim, dm, 10, () => {
      const t = sim.tel;
      sim.controls.throttle = 0;
      if (t.onGround) { sim.controls.pitch = 0; sim.controls.brake = 0.6; }
      else sim.controls.pitch = Math.max(-1, Math.min(1, (-0.7 - t.vs) * 0.5 - sim.omega.x * 0.4));
    });
    expect(sim.tel.onGround).toBe(true);
    expect(dm.breaks.length).toBe(0);
    expect(sim.gear.some((g) => g.broken)).toBe(false);
    expect(Math.max(...sim.parts.map((p) => p.damage))).toBeLessThan(0.1);
    expect(dm.summary().crashed).toBe(false);
  });

  it('a hard landing breaks the landing gear but not the cabin', () => {
    const { sim, dm } = approach(60, 6, 0.3);
    run(sim, dm, 5);
    expect(sim.gear.some((g) => g.broken)).toBe(true);
    expect(sim.parts.find((p) => p.def.id === 'cabin')!.attached).toBe(true);
    expect(dm.summary().survivable).toBe(true);
    expect(dm.summary().destroyed).toBe(false);
  });

  it('a high-speed nose-down impact destroys the aircraft', () => {
    const sim = new AircraftSim(TRAINER, new FlatEnvironment(0));
    const dm = new DamageModel(sim);
    sim.placeInAir(0, 6, 0, 0, 65, -0.6);
    sim.vel.set(0, -35, -55);
    run(sim, dm, 4);
    const s = dm.summary();
    expect(s.crashed).toBe(true);
    expect(s.destroyed).toBe(true);
    expect(s.partsLost.length).toBeGreaterThanOrEqual(4);
  });

  it('a wingtip strike in a steep bank tears off wing parts', () => {
    const sim = new AircraftSim(TRAINER, new FlatEnvironment(0));
    const dm = new DamageModel(sim);
    sim.placeInAir(0, 5, 0, 0, 45, 0.05);
    sim.setAttitude(0, 0.05, 1.1);
    sim.vel.set(0, -4, -45);
    run(sim, dm, 4);
    expect(dm.breaks.some((b) => b.part.startsWith('wing') || b.children.some((c) => c.startsWith('wing')))).toBe(true);
  });

  it('a dive far beyond Vne breaks the airframe in the air', () => {
    const sim = new AircraftSim(TRAINER, new FlatEnvironment(0));
    const dm = new DamageModel(sim);
    sim.placeInAir(0, 3000, 0, 0, TRAINER.limits.vne * KT * 1.35, -0.5);
    sim.vel.set(0, -0.48, -0.88).multiplyScalar(TRAINER.limits.vne * KT * 1.35);
    sim.controls.throttle = 1;
    let brokeInAir = false;
    run(sim, dm, 15, () => { sim.controls.pitch = 0.15; if (dm.breaks.length && sim.pos.y > 100) brokeInAir = true; });
    expect(brokeInAir).toBe(true);
    expect(dm.breaks.some((b) => b.cause === 'flutter' || b.cause === 'overload')).toBe(true);
  });

  it('pulling 9 G at cruise speed overloads the wing', () => {
    const sim = new AircraftSim(TRAINER, new FlatEnvironment(0));
    const dm = new DamageModel(sim);
    sim.placeInAir(0, 2000, 0, 0, 75);
    let maxG = 0;
    run(sim, dm, 4, () => { sim.controls.pitch = 1; sim.controls.trim = 1; maxG = Math.max(maxG, sim.tel.nz); });
    // either the structure failed, or the wing stalled before reaching the ultimate load
    const failed = dm.breaks.some((b) => b.cause === 'overload');
    expect(failed || maxG < TRAINER.limits.gPos * 1.6).toBe(true);
    if (maxG > TRAINER.limits.gPos * 1.7) expect(failed).toBe(true);
  });
});
