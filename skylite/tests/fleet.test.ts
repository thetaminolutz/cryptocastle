// Phase 5: the whole fleet flies, floats float, the scooper scoops, the autopilot lands.
import { describe, expect, it } from 'vitest';
import { AircraftSim, FlatEnvironment } from '../src/physics/aircraft';
import { AIRCRAFT, AIRCRAFT_LIST } from '../src/aircraft';
import { Autopilot } from '../src/physics/autopilot';
import { NAVAIDS, NavSystem } from '../src/game/nav';
import { trimSim } from '../src/physics/trim';
import { FailureManager } from '../src/game/failures';
import { DT } from './helpers';

const KT = 0.514444, D2R = Math.PI / 180;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** generic takeoff pilot: hold the centreline, rotate at Vr to a moderate attitude */
function takeoff(id: string, env = new FlatEnvironment(0), seconds = 90) {
  const def = AIRCRAFT[id];
  const s = new AircraftSim(def, env);
  s.fuel = s.fuel.map((_, i) => def.tanks[i].capacity * 0.6); s.updateMass();
  s.placeOnGround(0, 0, 0);
  if (env.surface === 'water') { s.controls.gearDown = false; s.gearPos = def.gear.some((g) => g.retract) ? 0 : 1; }
  s.startEngines(true);
  s.controls.flapLever = Math.min(1, def.flapDetents.length - 1);
  s.controls.throttle = 1;
  const tail = def.gear.some((g) => g.side === 0 && g.attach[2] > 0);
  const jet = def.engines[0]?.type === 'jet';
  for (let i = 0; i < seconds / DT; i++) {
    const t = s.tel, vr = def.speeds.vr * KT;
    let pc = 0;
    if (env.surface === 'water' && t.ias < 20 * KT) pc = 0.6; // keep the bow up through the hump
    else if (t.ias > vr) pc = ((jet ? 0.2 : 0.14) - t.pitch) * (jet ? 8 : 3) - s.omega.x * 0.8;
    else if (tail && t.ias > vr * 0.5) pc = -t.pitch * 2 - s.omega.x * 0.5;
    s.controls.pitch = Math.max(-1, Math.min(1, pc));
    s.controls.roll = Math.max(-1, Math.min(1, -t.bank * 2 + s.omega.z * 0.4));
    s.controls.yaw = Math.max(-1, Math.min(1, -wrap(t.heading) * 3 + s.omega.y * 1.5));
    s.step(DT);
    if (!t.onGround && t.agl > 15) return { ok: true, time: s.t, dist: Math.hypot(s.pos.x, s.pos.z), kt: t.ias / KT, broken: s.parts.filter((p) => !p.attached).length };
  }
  return { ok: false, time: s.t, dist: Math.hypot(s.pos.x, s.pos.z), kt: s.tel.ias / KT, broken: s.parts.filter((p) => !p.attached).length };
}

describe('fleet', () => {
  it('has ten aircraft with unique ids and sane definitions', () => {
    expect(AIRCRAFT_LIST.length).toBe(10);
    expect(new Set(AIRCRAFT_LIST.map((a) => a.id)).size).toBe(10);
    for (const d of AIRCRAFT_LIST) {
      expect(d.speeds.vs0).toBeLessThanOrEqual(d.speeds.vs1);
      expect(d.speeds.vref).toBeGreaterThan(d.speeds.vs0);
      expect(d.flapDetents[0]).toBe(0);
    }
  });

  for (const id of ['aerobatic', 'bush', 'bushSkis', 'twin', 'amphibian', 'airliner', 'jet']) {
    it(`${id} takes off from a runway intact`, () => {
      const env = new FlatEnvironment(0, id === 'bushSkis' ? 'snow' : 'asphalt');
      const r = takeoff(id, env);
      expect(r.ok).toBe(true);
      expect(r.broken).toBe(0);
      const d = AIRCRAFT[id];
      expect(r.kt).toBeGreaterThan(d.speeds.vs1 * 0.85);
      expect(r.dist).toBeLessThan(id === 'airliner' ? 2600 : id === 'jet' ? 1800 : 1200);
    }, 30000);
  }

  for (const id of ['bushFloats', 'amphibian']) {
    it(`${id} floats level and takes off from water`, () => {
      const def = AIRCRAFT[id];
      const s = new AircraftSim(def, new FlatEnvironment(0, 'water'));
      s.placeOnGround(0, 0, 0); s.controls.gearDown = false; s.gearPos = def.gear.some((g) => g.retract) ? 0 : 1;
      for (let i = 0; i < 8 / DT; i++) s.step(DT);
      expect(s.tel.onWater).toBe(true);
      expect(Math.abs(s.tel.pitch)).toBeLessThan(8 * D2R);
      expect(Math.abs(s.tel.bank)).toBeLessThan(10 * D2R); // may rest on one tip float
      expect(s.vel.length()).toBeLessThan(0.5);
      const r = takeoff(id, new FlatEnvironment(0, 'water'), 90);
      expect(r.ok).toBe(true);
      expect(r.broken).toBe(0);
    }, 30000);
  }

  it('a landplane does not float', () => {
    const def = AIRCRAFT.trainer;
    const s = new AircraftSim(def, new FlatEnvironment(0, 'water'));
    s.placeOnGround(0, 0, 0);
    for (let i = 0; i < 10 / DT; i++) s.step(DT);
    expect(s.tel.onWater).toBeFalsy();
  });

  it('the water bomber scoops 6 t on the step and drops it', () => {
    const def = AIRCRAFT.amphibian;
    const s = new AircraftSim(def, new FlatEnvironment(0, 'water'));
    s.placeOnGround(0, 0, 0); s.controls.gearDown = false; s.gearPos = 0; s.startEngines(true);
    const wi = def.stations.findIndex((x) => x.id === 'water');
    s.controls.throttle = 0.7; s.controls.scoop = true; s.controls.flapLever = 1;
    const m0 = s.mass;
    for (let i = 0; i < 40 / DT; i++) {
      s.controls.pitch = Math.max(-1, Math.min(1, (0.05 - s.tel.pitch) * 2)); s.controls.roll = -s.tel.bank * 2;
      if (s.tel.ias > 75 * KT) s.controls.throttle = 0.3;
      s.step(DT);
    }
    expect(s.payload[wi]).toBeGreaterThan(5500);
    expect(s.mass - m0).toBeGreaterThan(5000);
    s.controls.scoop = false; s.controls.drop = true;
    for (let i = 0; i < 4 / DT; i++) s.step(DT);
    expect(s.payload[wi]).toBe(0);
  }, 30000);

  it('jet afterburner lights only at full throttle', () => {
    const s = new AircraftSim(AIRCRAFT.jet, new FlatEnvironment(0));
    s.placeOnGround(0, 0, 0); s.startEngines(true); s.controls.parkingBrake = true;
    s.controls.throttle = 0.9;
    for (let i = 0; i < 10 / DT; i++) s.step(DT);
    const dry = s.engines[0].thrust;
    expect(s.engines[0].afterburning).toBe(false);
    s.controls.throttle = 1;
    for (let i = 0; i < 6 / DT; i++) s.step(DT);
    expect(s.engines[0].afterburning).toBe(true);
    expect(s.engines[0].thrust).toBeGreaterThan(dry * 1.4);
  });

  it('jammed gear stays up; flap jam holds the flaps', () => {
    const def = AIRCRAFT.twin;
    const s = new AircraftSim(def, new FlatEnvironment(0));
    s.placeInAir(0, 1000, 0, 0, 70); s.controls.gearDown = false; s.gearPos = 0;
    const tg = { sim: s, fail: { pitotFrozen: false, vacuum: false, electrics: false, frozenIas: 0 }, nav: new NavSystem(), apFailed: false };
    const fm = new FailureManager();
    fm.set('gearJam', true, tg); fm.set('flapJam', true, tg);
    s.controls.gearDown = true; s.controls.flapLever = 2;
    for (let i = 0; i < 10 / DT; i++) s.step(DT);
    expect(s.gearPos).toBe(0);
    expect(s.flap).toBe(0);
    fm.set('engine1', true, tg);
    expect(s.engines[0].failed).toBe(true);
  });
});

describe('navigation & autopilot', () => {
  it('every ILS has a unique frequency and VORs do not clash with ILS', () => {
    const f = NAVAIDS.map((n) => n.freq.toFixed(2));
    expect(new Set(f).size).toBe(f.length);
    expect(NAVAIDS.filter((n) => n.kind === 'ILS').length).toBeGreaterThan(10);
  });

  it('CDI and glideslope read correctly', () => {
    NAVAIDS.push({ id: 'ITST', name: 't', kind: 'ILS', freq: 111.97, x: 3300, z: 0, elev: 0, course: 90 * D2R, thrX: 0, thrZ: 0, rwyLength: 3000, gsAngle: 3 * D2R, airport: 'T' });
    const n = new NavSystem(); n.freq = 111.97;
    // south of an eastbound centreline (right of course): fly left
    let o = n.update(-8000, 8300 * Math.tan(3 * D2R), 300);
    expect(o.valid).toBe(true);
    expect(o.cdi).toBeLessThan(0);
    expect(Math.abs(o.gs)).toBeLessThan(0.1);
    // high: fly down
    o = n.update(-8000, 1000, 0);
    expect(o.gs).toBeLessThan(-0.5);
    NAVAIDS.pop();
  });

  it('airliner flies a coupled ILS approach and autolands on the centreline', () => {
    NAVAIDS.push({ id: 'ITST', name: 't', kind: 'ILS', freq: 111.97, x: 3300, z: 0, elev: 0, course: 90 * D2R, thrX: 0, thrZ: 0, rwyLength: 3000, gsAngle: 3 * D2R, airport: 'T' });
    const def = AIRCRAFT.airliner;
    const s = new AircraftSim(def, new FlatEnvironment(0));
    s.fuel = s.fuel.map((_, i) => def.tanks[i].capacity * 0.3); s.updateMass();
    const nav = new NavSystem(); nav.freq = 111.97;
    const v = def.speeds.vref * 1.1;
    s.placeInAir(-18000, 900, 2000, 60 * D2R, v * KT);
    s.controls.flapLever = def.flapDetents.length - 1; s.flap = def.flapDetents[s.controls.flapLever]; s.controls.gearDown = true; s.gearPos = 1;
    trimSim(s, v, 20);
    s.placeInAir(-18000, 900, 2000, 60 * D2R, v * KT);
    s.controls.gearDown = true; s.gearPos = 1;
    const ap = new Autopilot();
    let why = '';
    ap.onDisconnect = (w) => { why = w; };
    ap.engage(s); ap.alt = 900; ap.hdg = 60 * D2R; ap.spd = v * KT; ap.spdOn = true; ap.armApp();
    let touch: { x: number; z: number; vs: number } | null = null;
    for (let i = 0; i < 400 / DT && ap.on; i++) {
      ap.apply(s, DT, nav.update(s.pos.x, s.pos.y, s.pos.z));
      const vs = s.tel.vs;
      s.step(DT);
      if (!touch && s.gear.some((g) => g.onGround)) touch = { x: s.pos.x, z: s.pos.z, vs };
    }
    NAVAIDS.pop();
    expect(why).toBe('LANDED');
    expect(touch).not.toBeNull();
    expect(touch!.x).toBeGreaterThan(0);          // past the threshold
    expect(touch!.x).toBeLessThan(1500);          // in the touchdown zone-ish
    expect(Math.abs(touch!.z)).toBeLessThan(15);  // on the centreline (runway 45 m wide)
    expect(touch!.vs).toBeGreaterThan(-2.5);      // firm but normal
    expect(s.parts.every((p) => p.attached)).toBe(true);
  }, 60000);
});
