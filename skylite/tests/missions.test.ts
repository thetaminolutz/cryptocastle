import { describe, expect, it, beforeEach } from 'vitest';
import { AircraftSim } from '../src/physics/aircraft';
import { AIRCRAFT } from '../src/aircraft';
import { Autopilot } from '../src/physics/autopilot';
import { NAVAIDS, NavSystem } from '../src/game/nav';
import { trimSim } from '../src/physics/trim';
import { FailureManager } from '../src/game/failures';
import { WorldEnvironment } from '../src/world/world';
import { AIRPORTS } from '../src/world/airports';
import { AIRPORT_GEO } from '../src/world/terrain';
import {
  LESSONS, CHALLENGES, MissionRun, dailyChallenge, gate, hold, land, missionById, rwFrame, rwPoint, cond, recordResult, loadProgress,
  type MissionCtx, type MissionDef
} from '../src/game/missions';
import { loadCareer, jobBoard, jobMission, settleJob, buyAircraft, suits } from '../src/game/career';
import { TrafficSystem } from '../src/game/traffic';
import { Atc } from '../src/game/atc';
import { WEATHER_PRESETS } from '../src/world/weather';
import { unlock, unlocked, addLog, loadLog } from '../src/game/logbook';
import { DT } from './helpers';

const D2R = Math.PI / 180, KT = 0.514444;

// minimal localStorage for node
beforeEach(() => {
  const m = new Map<string, string>();
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); },
    clear: () => m.clear(), key: () => null, length: 0
  } as Storage;
});

/** a fake aircraft state for step logic tests */
function fakeCtx(): MissionCtx & { sim: { pos: { x: number; y: number; z: number }; tel: Record<string, number | boolean> } } {
  const tel = { onGround: false, agl: 300, alt: 500, gs: 50, ias: 50, vs: 0, heading: 0, bank: 0, stall: 0, mach: 0.15 };
  const sim = { pos: { x: 0, y: 500, z: 0 }, vel: { x: 0, y: 0, z: -50 }, tel, controls: { throttle: 0, parkingBrake: false, tailhook: false }, engines: [], payload: [], waterFlow: 0 };
  return { sim, def: AIRCRAFT.trainer, nav: new NavSystem(), failures: new FailureManager(), failTarget: () => ({}) as never, crashed: false, hooked: false } as never;
}

function runSteps(def: MissionDef, c: MissionCtx, frames: (i: number) => void, n: number, dt = 0.1): MissionRun {
  const r = new MissionRun(def);
  for (let i = 0; i < n && r.status === 'running'; i++) { frames(i); r.update(c, dt); }
  return r;
}

describe('missions', () => {
  it('has 12 lessons and at least 7 challenges with valid configs', () => {
    expect(LESSONS.length).toBe(12);
    expect(CHALLENGES.length).toBeGreaterThanOrEqual(7);
    const ids = new Set<string>();
    for (const m of [...LESSONS, ...CHALLENGES]) {
      expect(ids.has(m.id)).toBe(false); ids.add(m.id);
      expect(AIRCRAFT[m.cfg.aircraft]).toBeTruthy();
      expect(AIRPORTS.find((a) => a.id === m.cfg.airport)).toBeTruthy();
      expect(m.cfg.mission).toBe(m.id);
      expect(m.steps().length).toBeGreaterThan(0);
      expect(missionById(m.id)).toBe(m);
      expect(m.title.en && m.title.de && m.brief.en && m.brief.de).toBeTruthy();
    }
  });

  it('the daily challenge is deterministic per date and differs between days', () => {
    const a = dailyChallenge(new Date(2026, 11, 15)), b = dailyChallenge(new Date(2026, 11, 15)), c = dailyChallenge(new Date(2026, 11, 16));
    expect(a.id).toBe(b.id);
    expect(JSON.stringify(a.cfg)).toBe(JSON.stringify(b.cfg));
    expect(a.id).not.toBe(c.id);
    // 30 days: every one has a valid aircraft/airport and a runnable step list
    for (let d = 1; d <= 30; d++) {
      const m = dailyChallenge(new Date(2027, 0, d));
      expect(AIRCRAFT[m.cfg.aircraft]).toBeTruthy();
      expect(m.steps().length).toBeGreaterThan(0);
      expect(missionById(m.id)?.id).toBe(m.id);
    }
  });

  it('hold: passes after the time in tolerance and scores precision', () => {
    const c = fakeCtx();
    const m: MissionDef = { id: 't', cat: 'school', title: { en: 't', de: 't' }, brief: { en: '', de: '' }, cfg: {} as never, steps: () => [hold({ en: 'h', de: 'h' }, { alt: 500, hdg: 0, secs: 10 })] };
    // 3 s wobbling out of tolerance, then steady
    const r = runSteps(m, c, (i) => { c.sim.tel.alt = i < 30 ? 500 + (i % 2 ? 60 : -60) : 500 + 5; }, 400);
    expect(r.status).toBe('passed');
    const res = r.result();
    expect(res.score).toBeGreaterThan(60);
    expect(res.score).toBeLessThan(100);
  });

  it('gates: flying through passes, flying past a later gate fails', () => {
    const c = fakeCtx();
    const g1 = { x: 0, y: 500, z: -1000 }, g2 = { x: 0, y: 500, z: -2000 }, g3 = { x: 600, y: 500, z: -3000 };
    const m: MissionDef = { id: 't', cat: 'challenge', title: { en: 't', de: 't' }, brief: { en: '', de: '' }, cfg: {} as never,
      steps: () => [gate({ en: '1', de: '1' }, g1, 60, { dir: 0 }), gate({ en: '2', de: '2' }, g2, 60, { prev: g1 }), gate({ en: '3', de: '3' }, g3, 60, { prev: g2 })] };
    // straight north along x = 0: passes gates 1 and 2, misses gate 3 (600 m east)
    const r = runSteps(m, c, (i) => { c.sim.pos.z = -i * 5; c.sim.tel.heading = 0; }, 2000);
    expect(r.idx).toBe(2);
    expect(r.status).toBe('failed');
  });

  it('a crash fails the mission; the time limit fails it too', () => {
    const c = fakeCtx();
    const m: MissionDef = { id: 't', cat: 'school', title: { en: 't', de: 't' }, brief: { en: '', de: '' }, cfg: {} as never, steps: () => [cond({ en: 'never', de: 'nie' }, () => false)], timeLimit: 5 };
    const r = runSteps(m, c, () => {}, 100);
    expect(r.status).toBe('failed');
    const c2 = fakeCtx();
    const r2 = runSteps(m, c2, (i) => { if (i === 3) (c2 as { crashed: boolean }).crashed = true; }, 100);
    expect(r2.status).toBe('failed');
    expect(r2.time).toBeLessThan(1);
  });

  it('land: scores a centred touchdown in the zone, rejects the wrong airport', () => {
    const f = rwFrame('SKLS', 0, 0);
    const mk = (ap: string): MissionDef => ({ id: 't', cat: 'school', title: { en: 't', de: 't' }, brief: { en: '', de: '' }, cfg: {} as never, steps: () => [land({ en: 'l', de: 'l' }, { ap })] });
    const fly = (c: ReturnType<typeof fakeCtx>, ap: string) => runSteps(mk(ap), c, (i) => {
      // descend along the centreline, touch down 250 m past the threshold at 2 m/s, roll out
      const along = -400 + i * 4;
      const p = rwPoint(f, Math.min(along, 600), 0.8, 0);
      c.sim.pos.x = p.x; c.sim.pos.z = p.z;
      c.sim.tel.heading = f.hdg;
      const air = along < 250;
      c.sim.tel.onGround = !air; c.sim.tel.agl = air ? 20 : 0; c.sim.tel.vs = air ? -1.0 : 0;
      c.sim.tel.gs = along < 600 ? 30 : 0;
    }, 600);
    const r = fly(fakeCtx(), 'SKLS');
    expect(r.status).toBe('passed');
    const res = r.result();
    expect(res.score).toBeGreaterThan(85);
    const r2 = fly(fakeCtx(), 'SKPM');
    expect(r2.status).toBe('failed');
  });

  it('progress keeps the best result', () => {
    recordResult({ id: 'x', passed: true, reason: '', score: 70, stars: 2, time: 10, lines: [] });
    recordResult({ id: 'x', passed: true, reason: '', score: 50, stars: 1, time: 10, lines: [] });
    recordResult({ id: 'x', passed: false, reason: '', score: 0, stars: 0, time: 10, lines: [] });
    expect(loadProgress().x.score).toBe(70);
    expect(loadProgress().x.stars).toBe(2);
  });

  it('airliner autolands at Skylite International and passes the landing step', () => {
    const env = new WorldEnvironment();
    env.weather.set({ ...WEATHER_PRESETS.clear, windSpeed: 0, gusts: 0, turbulence: 0 }, true);
    const def = AIRCRAFT.airliner;
    const s = new AircraftSim(def, env);
    s.fuel = s.fuel.map((_, i) => def.tanks[i].capacity * 0.3); s.updateMass();
    const f = rwFrame('SKLI', 0, 0);
    const ils = NAVAIDS.find((n) => n.airport === 'SKLI' && n.kind === 'ILS' && Math.abs(n.course! - f.hdg) < 0.05 && Math.abs((n.thrX ?? 0) - f.thrX) < 50)!;
    expect(ils).toBeTruthy();
    const nav = new NavSystem(); nav.tune(ils);
    const v = def.speeds.vref * 1.1;
    const p = rwPoint(f, -16000, 1500, 0);
    const alt = f.elev + 750;
    s.placeInAir(p.x, alt, p.z, f.hdg - 25 * D2R, v * KT);
    s.controls.flapLever = def.flapDetents.length - 1; s.flap = def.flapDetents[s.controls.flapLever]; s.controls.gearDown = true; s.gearPos = 1;
    trimSim(s, v, 20);
    s.placeInAir(p.x, alt, p.z, f.hdg - 25 * D2R, v * KT);
    s.controls.gearDown = true; s.gearPos = 1;
    const ap = new Autopilot();
    ap.engage(s); ap.alt = alt; ap.hdg = f.hdg - 25 * D2R; ap.spd = v * KT; ap.spdOn = true; ap.armApp();
    const m: MissionDef = { id: 't', cat: 'challenge', title: { en: 't', de: 't' }, brief: { en: '', de: '' }, cfg: {} as never, steps: () => [land({ en: 'l', de: 'l' }, { ap: 'SKLI' })] };
    const run = new MissionRun(m);
    const ctx: MissionCtx = { sim: s, def, nav, failures: new FailureManager(), failTarget: () => ({}) as never, crashed: false, hooked: false };
    for (let i = 0; i < 600 / DT && run.status === 'running'; i++) {
      ap.apply(s, DT, nav.update(s.pos.x, s.pos.y, s.pos.z));
      if (!ap.on) { s.controls.brake = 1; s.controls.throttle = 0; }
      s.step(DT);
      if (i % 12 === 0) run.update(ctx, DT * 12);
    }
    const r = run.result();
    expect(run.status).toBe('passed');
    expect(r.score).toBeGreaterThan(55);
  }, 90000);
});

describe('career', () => {
  it('starts with a trainer at Meadowfield and offers jobs', () => {
    const c = loadCareer();
    expect(c.owned).toEqual(['trainer']);
    const jobs = jobBoard(c);
    expect(jobs.length).toBeGreaterThan(0);
    for (const j of jobs) {
      expect(j.aircraft).toBe('trainer');
      expect(suits('trainer', AIRPORTS.find((a) => a.id === j.to)!)).toBe(true);
      expect(j.pay).toBeGreaterThan(0);
    }
    // deterministic per day
    expect(JSON.stringify(jobBoard(c))).toBe(JSON.stringify(jobs));
  });

  it('a successful job pays and moves the base; a crash costs repairs', () => {
    const c = loadCareer();
    const j = jobBoard(c)[0];
    const m = jobMission(j);
    expect(missionById(m.id)).toBe(m);
    const money = c.money;
    const s = settleJob(c, j, { id: j.id, passed: true, reason: '', score: 80, stars: 2, time: 600, lines: [] }, false);
    expect(s.pay).toBeGreaterThan(j.pay * 0.9);
    expect(c.money).toBe(money + s.pay);
    expect(c.base).toBe(j.to);
    expect(loadCareer().base).toBe(j.to);
    const j2 = jobBoard(c)[0];
    const s2 = settleJob(c, j2, { id: j2.id, passed: false, reason: 'crash', score: 0, stars: 0, time: 60, lines: [] }, true);
    expect(s2.repair).toBeGreaterThan(0);
    expect(c.base).toBe(j.to);
  });

  it('buying an aircraft needs the money', () => {
    const c = loadCareer();
    expect(buyAircraft(c, 'twin')).toBe(false);
    c.money = 200000;
    expect(buyAircraft(c, 'twin')).toBe(true);
    expect(c.owned).toContain('twin');
    expect(jobBoard(c).some((j) => j.aircraft === 'twin') || !suits('twin', AIRPORTS.find((a) => a.id === c.base)!)).toBe(true);
  });
});

describe('traffic & ATC', () => {
  it('traffic positions are deterministic, above the ground and move', () => {
    const t = new TrafficSystem(1);
    const cam = { x: -18000, y: 500, z: 34000 } as never;
    t.update(100, cam, 0);
    const a = t.contacts.map((c) => ({ ...c }));
    expect(a.length).toBeGreaterThan(5);
    t.update(100, cam, 0);
    expect(t.contacts[0].x).toBe(a[0].x);
    for (const c of a) {
      if (c.airport) {
        const g = AIRPORT_GEO.find((x) => x.ap.id === c.airport)!;
        expect(c.y).toBeGreaterThan(g.elev);
        expect(c.y).toBeLessThan(g.elev + 400);
      }
      expect(Math.hypot(c.vx, c.vy, c.vz)).toBeGreaterThan(30);
    }
    t.update(110, cam, 0);
    expect(t.contacts[0].x).not.toBe(a[0].x);
    t.dispose();
  });

  it('a converging contact raises a traffic advisory with a clock position', () => {
    const t = new TrafficSystem(1);
    t.update(50, { x: -18000, y: 500, z: 34000 } as never, 0);
    const c = t.contacts[0];
    // put ourselves 1 km ahead of it, flying head-on
    const hx = Math.sin(c.heading), hz = -Math.cos(c.heading);
    const th = t.threat(c.x + hx * 1000, c.y, c.z + hz * 1000, -hx * 50, 0, -hz * 50);
    expect(th).not.toBeNull();
    expect(th!.clock).toBe(12);
    // far away: nothing
    expect(t.threat(c.x + 20000, c.y, c.z, 0, 0, 0)).toBeNull();
    t.dispose();
  });

  it('ATC picks the runway into the wind', () => {
    const atc = new Atc();
    const ap = AIRPORTS.find((a) => a.id === 'SKLS')!; // runway 00/18
    expect(atc.activeRunway(ap, { ...WEATHER_PRESETS.clear, windDir: 180, windSpeed: 10 }).name).toBe('18');
    expect(atc.activeRunway(ap, { ...WEATHER_PRESETS.clear, windDir: 10, windSpeed: 10 }).end).toBe(0);
  });
});

describe('logbook & achievements', () => {
  it('unlocks once and logs flights', () => {
    expect(unlock('butter')?.name).toBeTruthy();
    expect(unlock('butter')).toBeNull();
    expect(unlocked().butter).toBeGreaterThan(0);
    addLog({ at: 1, aircraft: 'trainer', from: 'SKMF', to: 'SKLI', airTime: 600, blockTime: 700, distKm: 40, maxAltFt: 3000, landings: 1, bestLandingFpm: 150, result: 'ok', night: false, weather: 'clear' });
    expect(loadLog().length).toBe(1);
  });
});

describe('carrier', () => {
  it('a hooked jet traps on the deck and stops before the bow', async () => {
    const { arrestorStep } = await import('../src/game/carrier');
    const { CARRIER, carrierLocal, onCarrierDeck } = await import('../src/world/features');
    const env = new WorldEnvironment();
    env.weather.set({ ...WEATHER_PRESETS.clear, windSpeed: 0, gusts: 0, turbulence: 0 }, true);
    const s = new AircraftSim(AIRCRAFT.jet, env);
    const h = CARRIER.heading * D2R;
    const dx = Math.sin(h), dz = -Math.cos(h);
    // touchdown point 105 m aft of the deck centre
    s.placeOnGround(CARRIER.x - dx * 105, CARRIER.z - dz * 105, h);
    expect(s.pos.y).toBeGreaterThan(CARRIER.deck - 1);
    s.startEngines(true);
    s.vel.set(dx * 68, 0, dz * 68);
    s.controls.tailhook = true; s.controls.throttle = 0.8;
    const st = { hooked: false, pulled: 0 };
    let maxG = 0;
    for (let i = 0; i < 8 / DT; i++) {
      s.step(DT);
      arrestorStep(s, st, DT);
      maxG = Math.max(maxG, Math.abs(s.tel.nz));
    }
    expect(st.hooked).toBe(true);
    expect(s.tel.gs).toBeLessThan(2);
    expect(onCarrierDeck(s.pos.x, s.pos.z)).toBe(true);
    expect(carrierLocal(s.pos.x, s.pos.z)[0]).toBeLessThan(40);
    expect(s.parts.every((p) => p.attached)).toBe(true);
  });
});
