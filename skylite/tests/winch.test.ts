import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { AircraftSim, FlatEnvironment } from '../src/physics/aircraft';
import { DamageModel } from '../src/physics/damage';
import { AIRCRAFT } from '../src/aircraft';
import { winchRelease, winchRewind, winchSetup, winchStart, winchStep } from '../src/game/winch';
import { TrafficSystem } from '../src/game/traffic';
import { DT } from './helpers';

const KT = 0.514444;

/** winch launch with a simple pilot: rotate, then climb at `pitchDeg` */
function launch(pitchDeg: number, cable = 1100, maxT = 90) {
  const sim = new AircraftSim(AIRCRAFT.glider, new FlatEnvironment(0));
  const dm = new DamageModel(sim);
  sim.placeOnGround(0, 0, 0);
  sim.updateMass();
  const st = winchSetup(sim, 0, 0, cable);
  winchStart(sim, st);
  let releaseIas = 0;
  const fwd = new Vector3(), right = new Vector3();
  for (let i = 0; i < maxT / DT; i++) {
    fwd.set(0, 0, -1).applyQuaternion(sim.q); right.set(1, 0, 0).applyQuaternion(sim.q);
    const pitch = Math.asin(fwd.y);
    const target = sim.tel.ias < 18 ? 0.05 : Math.min((pitchDeg * Math.PI) / 180, (sim.pos.y / 25) * 0.7 + 0.1);
    sim.controls.pitch = Math.max(-1, Math.min(1, (target - pitch) * 3 - sim.omega.x * 0.6));
    sim.controls.roll = Math.max(-1, Math.min(1, -right.y * 3 - sim.omega.z * 0.5));
    if (winchStep(sim, st, DT)) releaseIas = sim.tel.ias;
    sim.step(DT);
    dm.update(DT);
    if (!st.attached && sim.t > st.releasedAt + 3) break;
  }
  return { sim, st, dm, releaseIas };
}

describe('glider winch launch', () => {
  it('climbs to about a third of the cable length and releases itself', () => {
    const { st, dm, releaseIas } = launch(40);
    expect(st.attached).toBe(false);
    expect(st.reason).toBe('auto');
    expect(st.topAlt).toBeGreaterThan(330);
    expect(st.topAlt).toBeLessThan(520);
    expect(releaseIas / KT).toBeGreaterThan(38);
    expect(dm.crashed).toBe(false);
  });

  it('a shorter cable gives a lower launch', () => {
    expect(launch(40, 700).st.topAlt).toBeLessThan(launch(40, 1100).st.topAlt - 80);
  });

  it('tension stays within the weak-link range and stops after release', () => {
    const sim = new AircraftSim(AIRCRAFT.glider, new FlatEnvironment(0));
    sim.placeOnGround(0, 0, 0); sim.updateMass();
    const st = winchSetup(sim, 0, 0);
    winchStart(sim, st);
    let peak = 0;
    for (let i = 0; i < 3 / DT; i++) { winchStep(sim, st, DT); sim.step(DT); peak = Math.max(peak, st.tension / (sim.mass * 9.81)); }
    expect(peak).toBeGreaterThan(0.9);
    expect(peak).toBeLessThanOrEqual(1.31);
    expect(sim.tel.gs).toBeGreaterThan(12); // a winch launch accelerates hard
    winchRelease(sim, st, 'pilot');
    expect(sim.ext.on).toBe(false);
    expect(winchStep(sim, st, DT)).toBe(null);
    // rewinding to before the release hooks the cable on again
    sim.t = st.releasedAt - 1;
    winchRewind(sim, st);
    expect(st.attached).toBe(true);
  });
});

describe('mid-air collision', () => {
  it('detects a swept hit with a contact and turns it into a falling wreck', () => {
    const t = new TrafficSystem(1);
    const cam = new Vector3(0, 0, 0);
    t.update(100, cam, 0);
    const c = t.contacts.find((x) => x.leg === 'route')!;
    // player 30 m ahead of the contact on a head-on course, one 60 Hz frame later they have passed
    const dir = new Vector3(c.vx, c.vy, c.vz).normalize();
    const px = c.x + dir.x * 3, py = c.y + dir.y * 3, pz = c.z + dir.z * 3;
    expect(t.collide(px, py, pz, -dir.x * 60, -dir.y * 60, -dir.z * 60, 5, 1 / 60)).not.toBe(null);
    // a pass 60 m above is no hit
    expect(t.collide(px, py + 60, pz, -dir.x * 60, 0, -dir.z * 60, 5, 1 / 60)).toBe(null);
    let impacts = 0;
    t.onWreckImpact = () => { impacts++; };
    t.wreck(c.id, 100, c.vx * 0.6, c.vy - 5, c.vz * 0.6);
    t.update(101, cam, 0);
    expect(t.contacts.some((x) => x.id === c.id)).toBe(false);
    for (let s = 101; s < 400; s += 0.5) t.update(s, cam, 0);
    expect(impacts).toBe(1);
    // rewinding to before the collision brings it back
    t.update(99, cam, 0);
    expect(t.contacts.some((x) => x.id === c.id)).toBe(true);
    t.dispose();
  });

  it('a collision is a crash with its own cause', () => {
    const sim = new AircraftSim(AIRCRAFT.trainer, new FlatEnvironment(0));
    const dm = new DamageModel(sim);
    sim.placeInAir(0, 800, 0, 0, 50);
    dm.collision = 'SL123';
    const wing = sim.parts.find((p) => p.def.kind === 'wing' && p.def.parent)!;
    dm.detach(wing, 'collision');
    expect(dm.crashed).toBe(true);
    expect(dm.summary().cause).toContain('Mid-air collision with SL123');
    dm.reset();
    expect(dm.collision).toBe(null);
  });
});
