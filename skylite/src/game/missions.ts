// Missions: an objective framework (steps evaluated at the physics rate), the 12 flight
// school lessons, the challenges and the daily challenge. Every mission is a FlightConfig
// plus a list of steps; each step reports done / failed and may contribute a score.
// The runner detects touchdowns itself, so missions work with any aircraft.
import type { AircraftSim } from '../physics/aircraft';
import type { AircraftDef } from '../physics/types';
import type { NavSystem } from './nav';
import { NAVAIDS } from './nav';
import type { FailureManager, FailureTarget } from './failures';
import type { FlightConfig } from './flight';
import { AIRPORTS, runwayNames, type Airport, type Runway } from '../world/airports';
import { AIRPORT_GEO, runwayAt, terrainHeight, waterLevel, findWaterSpot } from '../world/terrain';
import { carrierLocal, onCarrierDeck, CARRIER } from '../world/features';
import { L, type Txt } from '../core/i18n';
import { AIRCRAFT } from '../aircraft';

const D2R = Math.PI / 180, KT = 0.514444, FT = 0.3048;
const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const angDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const tx = (en: string, de: string): Txt => ({ en, de });
export const tx_ = tx;

// ---------------------------------------------------------------- context & types
export interface MissionCtx {
  sim: AircraftSim; def: AircraftDef; nav: NavSystem;
  failures: FailureManager; failTarget(): FailureTarget;
  crashed: boolean;
  /** arrestor wire caught (carrier) */
  hooked: boolean;
}

/** Per-tick events computed by the runner. */
export interface Tick {
  dt: number;
  /** set on the tick the aircraft touches down after > 2 s airborne */
  touchdown: { sink: number; x: number; z: number; gs: number; heading: number } | null;
  /** seconds since the mission started */
  time: number;
}

export interface Target { x: number; y: number; z: number; r: number; kind: 'gate' | 'ground' | 'fire' | 'area'; dir?: number }

export interface ScoreLine { label: Txt; points: number; max: number; value?: string }

export interface Step {
  text: Txt;
  /** bookkeeping step, not shown as an objective */
  hidden?: boolean;
  /** live detail ("12 / 60 s", "2.4 km") */
  detail?(c: MissionCtx): string;
  target?: Target;
  start?(c: MissionCtx): void;
  /** true = done, string = failed (reason), undefined = continue */
  update(c: MissionCtx, k: Tick): true | string | undefined;
  score?(): ScoreLine[];
}

export type MissionCat = 'school' | 'challenge' | 'daily' | 'job';

export interface MissionDef {
  id: string;
  cat: MissionCat;
  title: Txt;
  brief: Txt;
  cfg: FlightConfig;
  steps(): Step[];
  /** seconds; exceeded = failed */
  timeLimit?: number;
  /** star thresholds on the 0..100 score (default 60 / 80 / 92 → 1/2/3) */
  stars?: [number, number, number];
  /** free text describing the score (e.g. "distance") */
  unit?: string;
}

export interface MissionResult {
  id: string; passed: boolean; reason: string; score: number; stars: number; time: number; lines: ScoreLine[];
}

// ---------------------------------------------------------------- geometry helpers
export interface RwFrame { ap: Airport; rw: Runway; elev: number; hdg: number; dx: number; dz: number; rx: number; rz: number; thrX: number; thrZ: number; len: number; name: string }

/** Runway frame for landing toward `end` (0 = as defined). along from the threshold, across + right. */
export function rwFrame(apId: string, rwIdx = 0, end: 0 | 1 = 0): RwFrame {
  const ap = AIRPORTS.find((a) => a.id === apId) ?? AIRPORTS[0];
  const rw = ap.runways[Math.min(rwIdx, ap.runways.length - 1)];
  const g = AIRPORT_GEO.find((x) => x.ap === ap)!;
  const hdg = (rw.heading + (end ? 180 : 0)) * D2R;
  const dx = Math.sin(hdg), dz = -Math.cos(hdg), rx = Math.cos(hdg), rz = Math.sin(hdg);
  const cx = ap.x + (rw.offset?.[0] ?? 0), cz = ap.z + (rw.offset?.[1] ?? 0);
  return { ap, rw, elev: g.elev, hdg, dx, dz, rx, rz, thrX: cx - dx * rw.length / 2, thrZ: cz - dz * rw.length / 2, len: rw.length, name: runwayNames(ap, rwIdx)[end] };
}
/** world point from runway coordinates (along, across, height above field) */
export function rwPoint(f: RwFrame, along: number, across: number, h: number): { x: number; y: number; z: number } {
  return { x: f.thrX + f.dx * along + f.rx * across, y: f.elev + h, z: f.thrZ + f.dz * along + f.rz * across };
}
const distH = (c: MissionCtx, x: number, z: number) => Math.hypot(c.sim.pos.x - x, c.sim.pos.z - z);
const kmText = (m: number) => (m >= 1000 ? (m / 1000).toFixed(1) + ' km' : Math.round(m) + ' m');

// ---------------------------------------------------------------- step factories
/** a generic condition step */
export function cond(text: Txt, pred: (c: MissionCtx, k: Tick) => boolean, extra: Partial<Step> = {}): Step {
  return { text, update: (c, k) => (pred(c, k) ? true : undefined), ...extra };
}

/** an immediate action */
export function act(text: Txt, fn: (c: MissionCtx) => void): Step {
  return { text, hidden: !text.en, update: (c) => { fn(c); return true; } };
}

/** wait some seconds */
export function wait(text: Txt, secs: number): Step {
  let t = 0;
  return { text, detail: () => `${Math.ceil(Math.max(0, secs - t))} s`, update: (_c, k) => ((t += k.dt) >= secs ? true : undefined) };
}

export interface HoldSpec { alt?: number | 'current'; altTol?: number; hdg?: number | 'current'; hdgTol?: number; ias?: number; iasTol?: number; secs: number; label?: Txt }
/** hold altitude (m MSL) / heading (rad) / IAS (m/s) within tolerances for `secs`; scored by the time in tolerance */
export function hold(text: Txt, s: HoldSpec): Step {
  let inside = 0, elapsed = 0, alt = 0, hdg = 0, devSum = 0, devN = 0;
  return {
    text,
    detail: () => `${Math.floor(inside)} / ${s.secs} s`,
    start: (c) => {
      alt = s.alt === 'current' || s.alt === undefined ? c.sim.tel.alt : s.alt;
      hdg = s.hdg === 'current' || s.hdg === undefined ? c.sim.tel.heading : s.hdg;
      if (s.alt === undefined) alt = NaN;
      if (s.hdg === undefined) hdg = NaN;
    },
    update: (c, k) => {
      const tel = c.sim.tel;
      let ok = true;
      if (!Number.isNaN(alt)) { const d = Math.abs(tel.alt - alt); ok &&= d < (s.altTol ?? 100 * FT); devSum += d / (s.altTol ?? 100 * FT); devN++; }
      if (!Number.isNaN(hdg)) ok &&= Math.abs(angDiff(tel.heading, hdg)) < (s.hdgTol ?? 10 * D2R);
      if (s.ias !== undefined) ok &&= Math.abs(tel.ias - s.ias) < (s.iasTol ?? 5 * KT);
      elapsed += k.dt;
      if (ok) inside += k.dt;
      return inside >= s.secs ? true : undefined;
    },
    score: () => [{ label: s.label ?? tx('Precision', 'Präzision'), points: 30 * clamp(s.secs / Math.max(elapsed, s.secs), 0, 1) + 10 * clamp(1 - (devN ? devSum / devN : 0) * 0.6, 0, 1), max: 40, value: `${Math.round((s.secs / Math.max(elapsed, s.secs)) * 100)} %` }]
  };
}

/** fly through a gate (3D sphere-ish: horizontal radius r, vertical ±r·0.8). With prev given, passing it is a miss. */
export function gate(text: Txt, p: { x: number; y: number; z: number }, r = 80, opts: { prev?: { x: number; z: number }; dir?: number; agl?: boolean } = {}): Step {
  let dir = opts.dir ?? 0;
  if (opts.prev && opts.dir === undefined) dir = Math.atan2(p.x - opts.prev.x, -(p.z - opts.prev.z));
  const tgt: Target = { x: p.x, y: p.y, z: p.z, r, kind: 'gate', dir };
  return {
    text, target: tgt,
    detail: (c) => kmText(Math.hypot(c.sim.pos.x - p.x, c.sim.pos.y - p.y, c.sim.pos.z - p.z)),
    update: (c) => {
      const sp = c.sim.pos;
      const dh = Math.hypot(sp.x - p.x, sp.z - p.z), dv = Math.abs(sp.y - p.y);
      // within the ring: horizontal distance along the flight direction small, lateral < r
      const fx = Math.sin(dir), fz = -Math.cos(dir);
      const along = (sp.x - p.x) * fx + (sp.z - p.z) * fz;
      const lat = Math.abs((sp.x - p.x) * -fz + (sp.z - p.z) * fx);
      if (Math.abs(along) < Math.max(25, c.sim.tel.gs * 0.1) && lat < r && dv < r) return true;
      if (dh < r * 0.6 && dv < r * 0.6) return true;
      if (opts.prev && along > 250 && lat < 1500) return L(tx('Missed a gate', 'Tor verpasst'));
      return undefined;
    }
  };
}

/** reach a horizontal area (cylinder), any altitude unless maxAgl */
export function area(text: Txt, x: number, z: number, r: number, maxAgl = Infinity): Step {
  return {
    text, target: { x, y: terrainHeight(x, z), z, r, kind: 'area' },
    detail: (c) => kmText(distH(c, x, z)),
    update: (c) => (distH(c, x, z) < r && c.sim.tel.agl < maxAgl ? true : undefined)
  };
}

/** taxi to a ground point and stop there; scored by taxi speed discipline */
export function taxiTo(text: Txt, x: number, z: number, r = 30, maxKt = 25): Step {
  let fast = 0, total = 0;
  return {
    text, target: { x, y: Math.max(terrainHeight(x, z), waterLevel(x, z)), z, r, kind: 'ground' },
    detail: (c) => `${kmText(distH(c, x, z))} · ${Math.round(c.sim.tel.gs / KT)} kt`,
    update: (c, k) => {
      const tel = c.sim.tel;
      if (!tel.onGround && tel.agl > 3) return L(tx('Taxi means staying on the ground', 'Rollen heißt: am Boden bleiben'));
      total += k.dt;
      if (tel.gs > maxKt * KT) fast += k.dt;
      if (tel.gs > 40 * KT) return L(tx('Far too fast for taxiing', 'Viel zu schnell zum Rollen'));
      return distH(c, x, z) < r && tel.gs < 1 ? true : undefined;
    },
    score: () => [{ label: tx('Taxi speed', 'Rollgeschwindigkeit'), points: 30 * clamp(1 - fast / Math.max(1, total) * 3, 0, 1), max: 30, value: `${Math.round(fast)} s > ${maxKt} kt` }]
  };
}

export interface LandSpec {
  /** required airport (runway); undefined = any runway; '*' = anywhere (off-field allowed) */
  ap?: string;
  /** a crash after touchdown fails anyway; this only scores */
  stopOnRunway?: boolean;
}

/** Land and come to a stop. Scored on sink rate, centreline, touchdown zone and stopping on the runway. */
export function land(text: Txt, spec: LandSpec = {}): Step {
  let td: { sink: number; across: number; zone: number; onRw: boolean; deck: boolean; len: number; width: number } | null = null;
  let air = 0, stopped = 0, offRw = false;
  const lines: ScoreLine[] = [];
  return {
    text,
    target: spec.ap && spec.ap !== '*' ? (() => { const a = AIRPORTS.find((x) => x.id === spec.ap)!; const g = AIRPORT_GEO.find((x) => x.ap === a)!; return { x: a.x, y: g.elev, z: a.z, r: 1500, kind: 'area' as const }; })() : undefined,
    detail: (c) => {
      if (td) return `${Math.round(c.sim.tel.gs / KT)} kt`;
      if (spec.ap && spec.ap !== '*') { const a = AIRPORTS.find((x) => x.id === spec.ap)!; return `${a.id} · ${kmText(distH(c, a.x, a.z))}`; }
      return '';
    },
    update: (c, k) => {
      const tel = c.sim.tel;
      if (k.touchdown && !td) {
        const t = k.touchdown;
        const deck = onCarrierDeck(t.x, t.z);
        const hit = runwayAt(t.x, t.z);
        if (deck && (!spec.ap || spec.ap === 'SKCV' || spec.ap === '*')) {
          const [along, across] = carrierLocal(t.x, t.z);
          td = { sink: t.sink, across, zone: along, onRw: true, deck: true, len: CARRIER.length, width: CARRIER.beam };
        } else if (hit && (!spec.ap || spec.ap === '*' || hit.ap.id === spec.ap)) {
          // touchdown distance from the threshold in the landing direction
          const same = Math.cos(t.heading - hit.rw.heading * D2R) > 0;
          const zone = same ? hit.along + hit.rw.length / 2 : hit.rw.length / 2 - hit.along;
          td = { sink: t.sink, across: same ? hit.across : -hit.across, zone, onRw: true, deck: false, len: hit.rw.length, width: hit.rw.width };
        } else if (spec.ap === '*') {
          td = { sink: t.sink, across: 0, zone: 0, onRw: false, deck: false, len: 1, width: 1 };
        } else if (tel.gs > 8) {
          const where = hit ? hit.ap.name : spec.ap ? L(tx('off the runway', 'neben der Piste')) : L(tx('off the runway', 'neben der Piste'));
          return `${L(tx('Touched down', 'Aufgesetzt'))} ${where}`;
        }
      }
      if (!td) return undefined;
      if (!tel.onGround && tel.agl > 3) {
        air += k.dt;
        if (air > 4) { td = null; air = 0; } // bounced into a go-around: try again
        return undefined;
      }
      air = 0;
      if (spec.ap !== '*' && !td.deck && tel.gs > 2 && !runwayAt(c.sim.pos.x, c.sim.pos.z)) offRw = true;
      if (td.deck && !onCarrierDeck(c.sim.pos.x, c.sim.pos.z) && tel.gs > 5) return L(tx('Went off the deck', 'Über das Deck hinaus'));
      if (tel.gs < 1.5) stopped += k.dt; else stopped = 0;
      if (stopped < 1) return undefined;
      // ---- score
      lines.length = 0;
      const fpm = td.sink / 0.00508;
      lines.push({ label: tx('Sink rate', 'Sinkrate'), points: 40 * clamp(1 - (fpm - 120) / 580, 0, 1), max: 40, value: `${Math.round(fpm)} fpm` });
      if (td.onRw) {
        const half = td.width / 2;
        lines.push({ label: tx('Centreline', 'Mittellinie'), points: 25 * clamp(1 - (Math.abs(td.across) - 2) / Math.max(4, half - 2), 0, 1), max: 25, value: `${Math.abs(td.across).toFixed(1)} m` });
        if (td.deck) {
          lines.push({ label: tx('Wire caught', 'Fangseil'), points: c.hooked ? 20 : 0, max: 20, value: c.hooked ? '✓' : '✗' });
        } else {
          // ideal: 8–30 % of the runway, at least 60 m, at most 600 m
          const lo = Math.max(30, Math.min(150, td.len * 0.08)), hi = Math.min(600, Math.max(lo + 40, td.len * 0.3));
          const err = td.zone < lo ? lo - td.zone : td.zone > hi ? td.zone - hi : 0;
          lines.push({ label: tx('Touchdown zone', 'Aufsetzzone'), points: 20 * clamp(1 - err / Math.max(60, td.len * 0.25), 0, 1), max: 20, value: `${Math.round(td.zone)} m` });
        }
        lines.push({ label: tx('Stopped on the runway', 'Auf der Piste gestoppt'), points: offRw ? 0 : 15, max: 15, value: offRw ? '✗' : '✓' });
      } else {
        lines.push({ label: tx('Runway', 'Piste'), points: 0, max: 40, value: L(tx('off-field', 'Außenlandung')) });
      }
      return true;
    },
    score: () => lines
  };
}

/** stall, then recover with minimal altitude loss */
export function stallRecovery(): Step[] {
  let onset = 0, minAlt = 0, phase = 0;
  return [
    cond(tx('Power to idle and raise the nose until the aircraft stalls', 'Leistung auf Leerlauf und Nase hoch, bis das Flugzeug überzieht'), (c) => {
      const tel = c.sim.tel;
      if (tel.stall > 0.2 || tel.ias < c.def.speeds.vs0 * KT * 0.95) { onset = tel.alt; minAlt = tel.alt; phase = 1; return true; }
      return false;
    }),
    {
      text: tx('Recover: nose down, full power, wings level', 'Abfangen: Nase runter, Vollgas, Flächen gerade'),
      update: (c) => {
        const tel = c.sim.tel;
        minAlt = Math.min(minAlt, tel.alt);
        if (tel.agl < 30) return L(tx('Too low', 'Zu tief'));
        if (phase === 1 && tel.ias > c.def.speeds.vs1 * KT * 1.15 && tel.vs > -0.5 && tel.stall < 0.05 && Math.abs(tel.bank) < 20 * D2R) return true;
        return undefined;
      },
      score: () => {
        const loss = (onset - minAlt) / FT;
        return [{ label: tx('Altitude lost', 'Höhenverlust'), points: 40 * clamp(1 - (loss - 100) / 500, 0, 1), max: 40, value: `${Math.round(loss)} ft` }];
      }
    }
  ];
}

/** turn to a heading and roll out; scored on altitude */
export function turnTo(text: Txt, hdgFn: (c: MissionCtx) => number, altTol = 150 * FT): Step {
  let alt = 0, maxDev = 0, hdg = 0;
  return {
    text,
    start: (c) => { alt = c.sim.tel.alt; hdg = hdgFn(c); },
    detail: (c) => `${String(Math.round(((hdg / D2R) % 360 + 360) % 360)).padStart(3, '0')}° · ${Math.round(Math.abs(angDiff(c.sim.tel.heading, hdg)) / D2R)}°`,
    update: (c) => {
      const tel = c.sim.tel;
      maxDev = Math.max(maxDev, Math.abs(tel.alt - alt));
      return Math.abs(angDiff(tel.heading, hdg)) < 6 * D2R && Math.abs(tel.bank) < 8 * D2R ? true : undefined;
    },
    score: () => [{ label: tx('Altitude in the turn', 'Höhe im Kurvenflug'), points: 20 * clamp(1 - (maxDev - altTol * 0.5) / (altTol * 2), 0, 1), max: 20, value: `±${Math.round(maxDev / FT)} ft` }]
  };
}

/** a full 360° turn at 35–55° bank, scored on altitude */
export function steepTurn(): Step {
  let turned = 0, last = 0, alt = 0, maxDev = 0;
  return {
    text: tx('Steep turn: a full circle at 45° bank, holding altitude', 'Steilkurve: ein voller Kreis mit 45° Querlage, Höhe halten'),
    start: (c) => { last = c.sim.tel.heading; alt = c.sim.tel.alt; },
    detail: () => `${Math.round(Math.abs(turned) / D2R)}° / 360°`,
    update: (c) => {
      const tel = c.sim.tel;
      const d = angDiff(tel.heading, last); last = tel.heading;
      const b = Math.abs(tel.bank);
      if (b > 35 * D2R && b < 58 * D2R) { turned += d; maxDev = Math.max(maxDev, Math.abs(tel.alt - alt)); }
      return Math.abs(turned) >= 2 * Math.PI ? true : undefined;
    },
    score: () => [{ label: tx('Steep turn altitude', 'Höhe in der Steilkurve'), points: 30 * clamp(1 - (maxDev / FT - 50) / 300, 0, 1), max: 30, value: `±${Math.round(maxDev / FT)} ft` }]
  };
}

/** timed race: wraps gates, scored by time against par */
export function raceScore(par: number, startTime: () => number): Step {
  let t = 0;
  return {
    text: tx('Finish', 'Ziel'), hidden: true,
    update: (_c, k) => { t = k.time - startTime(); return true; },
    score: () => [{ label: tx('Time', 'Zeit'), points: 50 * clamp(par / Math.max(t, 1) - 0.25, 0, 1) / 0.75, max: 50, value: `${t.toFixed(1)} s (par ${Math.round(par)} s)` }]
  };
}

/** Gates through a list of points; returns steps plus a race timer step */
export function gateCourse(pts: { x: number; y: number; z: number }[], r: number, speed: number): Step[] {
  let t0 = 0;
  const steps: Step[] = [];
  let len = 0;
  pts.forEach((p, i) => {
    const prev = i ? pts[i - 1] : undefined;
    if (prev) len += Math.hypot(p.x - prev.x, p.y - prev.y, p.z - prev.z);
    const g = gate(tx(`Gate ${i + 1} / ${pts.length}`, `Tor ${i + 1} / ${pts.length}`), p, r, prev ? { prev } : { dir: Math.atan2(pts[1].x - p.x, -(pts[1].z - p.z)) });
    if (i === 0) { const u = g.update; g.update = (c, k) => { const res = u(c, k); if (res === true) t0 = k.time; return res; }; }
    steps.push(g);
  });
  steps.push(raceScore(len / speed, () => t0));
  return steps;
}

/** scoop water (kg) */
export function scoop(kg: number): Step {
  const amount = (c: MissionCtx) => { const i = c.def.stations.findIndex((s) => s.id === 'water'); return i < 0 ? 0 : c.sim.payload[i]; };
  return cond(tx(`Scoop ${kg} kg of water: skim the lake at 70–80 kt with the scoop down (Q)`, `${kg} kg Wasser aufnehmen: mit 70–80 kt über den See, Schöpfer unten (Q)`),
    (c) => amount(c) >= kg, { detail: (c) => `${Math.round(amount(c))} / ${kg} kg` });
}

/** drop water on a target zone; scored by the fraction landing inside it */
export function dropOn(x: number, z: number, r = 150): Step {
  let inZone = 0, total = 0;
  const amount = (c: MissionCtx) => { const i = c.def.stations.findIndex((s) => s.id === 'water'); return i < 0 ? 0 : c.sim.payload[i]; };
  return {
    text: tx('Drop the water on the fire (D) — low and slow', 'Wasser über dem Feuer abwerfen (D) — tief und langsam'),
    target: { x, y: terrainHeight(x, z), z, r, kind: 'fire' },
    detail: (c) => `${kmText(distH(c, x, z))} · ${Math.round(c.sim.tel.agl / FT)} ft AGL`,
    update: (c, k) => {
      const flow = -c.sim.waterFlow;
      if (flow > 0) {
        const kg = flow * k.dt;
        total += kg;
        // water falls ~ for t = sqrt(2h/g), drifting forward with the ground speed
        const tf = Math.sqrt((2 * Math.max(0, c.sim.tel.agl)) / 9.81);
        const ix = c.sim.pos.x + c.sim.vel.x * tf * 0.7, iz = c.sim.pos.z + c.sim.vel.z * tf * 0.7;
        if (Math.hypot(ix - x, iz - z) < r && c.sim.tel.agl < 220) inZone += kg;
      }
      if (total > 0 && amount(c) < 1) return inZone > total * 0.15 ? true : L(tx('The water missed the fire', 'Das Wasser hat das Feuer verfehlt'));
      return undefined;
    },
    score: () => [{ label: tx('Water on target', 'Wasser im Ziel'), points: 60 * clamp(inZone / Math.max(1, total), 0, 1), max: 60, value: `${Math.round((inZone / Math.max(1, total)) * 100)} %` }]
  };
}

/** glide as far as possible from the start, then stop */
export function distanceFlight(goalKm: number): Step {
  let sx = 0, sz = 0, best = 0, air = 0;
  return {
    text: tx('Fly as far as you can, then land safely', 'So weit wie möglich fliegen, dann sicher landen'),
    start: (c) => { sx = c.sim.pos.x; sz = c.sim.pos.z; },
    detail: (c) => `${(Math.hypot(c.sim.pos.x - sx, c.sim.pos.z - sz) / 1000).toFixed(1)} km`,
    update: (c, k) => {
      const tel = c.sim.tel;
      best = Math.hypot(c.sim.pos.x - sx, c.sim.pos.z - sz);
      if (!tel.onGround) { air += k.dt; return undefined; }
      return air > 10 && tel.gs < 1.5 ? true : undefined;
    },
    score: () => [{ label: tx('Distance', 'Strecke'), points: 100 * clamp(best / 1000 / goalKm, 0, 1), max: 100, value: `${(best / 1000).toFixed(1)} km` }]
  };
}

// ---------------------------------------------------------------- runner
export class MissionRun {
  steps: Step[];
  idx = 0;
  time = 0;
  status: 'running' | 'passed' | 'failed' = 'running';
  reason = '';
  private airborne = 0;
  private lastVs = 0;
  private started = false;
  onStep: (s: Step | null) => void = () => {};

  constructor(public def: MissionDef) { this.steps = def.steps(); }

  get step(): Step | null { return this.status === 'running' ? this.steps[this.idx] ?? null : null; }

  update(c: MissionCtx, dt: number): void {
    if (this.status !== 'running') return;
    const tel = c.sim.tel;
    if (!this.started) { this.started = true; this.steps[0]?.start?.(c); }
    this.time += dt;
    let touchdown: Tick['touchdown'] = null;
    if (!tel.onGround) { this.airborne += dt; this.lastVs = tel.vs; }
    else {
      if (this.airborne > 2) touchdown = { sink: Math.max(0, -this.lastVs), x: c.sim.pos.x, z: c.sim.pos.z, gs: tel.gs, heading: tel.heading };
      this.airborne = 0;
    }
    if (c.crashed) { this.fail('crash'); return; }
    if (this.def.timeLimit && this.time > this.def.timeLimit) { this.fail('time'); return; }
    const k: Tick = { dt, touchdown, time: this.time };
    // several instant steps may complete in one tick
    for (let n = 0; n < 4 && this.status === 'running'; n++) {
      const s = this.steps[this.idx];
      if (!s) { this.status = 'passed'; break; }
      const r = s.update(c, k);
      if (r === true) {
        this.idx++;
        k.touchdown = null;
        const nx = this.steps[this.idx];
        if (nx) { nx.start?.(c); this.onStep(nx); } else { this.status = 'passed'; this.onStep(null); }
      } else if (typeof r === 'string') { this.fail(r); break; } else break;
    }
  }

  fail(reason: string): void {
    if (this.status !== 'running') return;
    this.status = 'failed';
    this.reason = reason === 'crash' ? L(tx('The aircraft crashed', 'Das Flugzeug ist abgestürzt')) : reason === 'time' ? L(tx('Out of time', 'Zeit abgelaufen')) : reason;
    this.onStep(null);
  }

  result(): MissionResult {
    const lines = this.steps.flatMap((s) => s.score?.() ?? []);
    const max = lines.reduce((a, l) => a + l.max, 0), pts = lines.reduce((a, l) => a + l.points, 0);
    const passed = this.status === 'passed';
    const score = passed ? (max > 0 ? Math.round((pts / max) * 100) : 100) : 0;
    const th = this.def.stars ?? [0, 70, 88];
    const stars = passed ? (score >= th[2] ? 3 : score >= th[1] ? 2 : score >= th[0] ? 1 : 0) : 0;
    return { id: this.def.id, passed, reason: this.reason, score, stars, time: this.time, lines };
  }
}

// ---------------------------------------------------------------- progress (device storage)
export interface Progress { [id: string]: { stars: number; score: number; time: number; at: number } }
const PKEY = 'skylite.progress';
export function loadProgress(): Progress { try { return JSON.parse(localStorage.getItem(PKEY) ?? '{}') as Progress; } catch { return {}; } }
export function recordResult(r: MissionResult): { best: boolean } {
  if (!r.passed) return { best: false };
  const p = loadProgress();
  const old = p[r.id];
  const best = !old || r.score > old.score;
  if (best) p[r.id] = { stars: Math.max(r.stars, old?.stars ?? 0), score: r.score, time: r.time, at: Date.now() };
  try { localStorage.setItem(PKEY, JSON.stringify(p)); } catch { /* storage full */ }
  return { best };
}

// ---------------------------------------------------------------- flight school
const base = (over: Partial<FlightConfig>): FlightConfig => ({ aircraft: 'trainer', airport: 'SKLS', runway: 0, end: 0, start: 'air', weather: 'clear', hours: 11, fuel: 0.8, ...over });
const alt0 = (ap: string) => AIRPORT_GEO.find((g) => g.ap.id === ap)!.elev;

function lessonSteps(): Record<string, () => Step[]> {
  return {
    taxi: () => {
      const f = rwFrame('SKLS', 0, 0);
      const hp = rwPoint(f, 25, 0, 0);
      return [
        cond(tx('Start the engine (Engine button / E)', 'Triebwerk starten (Engine-Taste / E)'), (c) => c.sim.engines.some((e) => e.running)),
        cond(tx('Release the parking brake (K)', 'Parkbremse lösen (K)'), (c) => !c.sim.controls.parkingBrake),
        taxiTo(tx('Taxi to the runway threshold (marker) and stop there — max 25 kt', 'Zur Pistenschwelle (Markierung) rollen und dort anhalten — max. 25 kt'), hp.x, hp.z, 35)
      ];
    },
    takeoff: () => {
      let maxAcross = 0, rotKt = 0;
      const f = rwFrame('SKLS', 0, 0);
      return [
        cond(tx('Full power (throttle up)', 'Vollgas (Gashebel nach oben)'), (c) => c.sim.controls.throttle > 0.9),
        {
          text: tx('Keep the centreline; rotate at Vr (pull gently)', 'Auf der Mittellinie bleiben, bei Vr sanft ziehen'),
          update: (c) => {
            const hit = runwayAt(c.sim.pos.x, c.sim.pos.z);
            if (hit) maxAcross = Math.max(maxAcross, Math.abs(hit.across));
            else if (c.sim.tel.onGround && c.sim.tel.gs > 10) maxAcross = Math.max(maxAcross, 30);
            if (!c.sim.tel.onGround && c.sim.tel.agl > 3) { rotKt = c.sim.tel.ias / KT; return true; }
            return undefined;
          },
          score: () => [{ label: tx('Centreline', 'Mittellinie'), points: 30 * clamp(1 - (maxAcross - 2) / 10, 0, 1), max: 30, value: `${maxAcross.toFixed(1)} m` },
            { label: tx('Lift-off speed', 'Abhebegeschwindigkeit'), points: 20 * clamp(1 - Math.abs(rotKt - (AIRCRAFT.trainer.speeds.vr + 5)) / 20, 0, 1), max: 20, value: `${Math.round(rotKt)} kt` }]
        },
        hold(tx('Climb straight ahead at Vy (~74 kt)', 'Geradeaus mit Vy (~74 kt) steigen'), { ias: AIRCRAFT.trainer.speeds.vy * KT, iasTol: 8 * KT, hdg: f.hdg, hdgTol: 12 * D2R, secs: 20, label: tx('Climb speed', 'Steiggeschwindigkeit') }),
        cond(tx('Climb to 1000 ft above the field', 'Auf 1000 ft über Platz steigen'), (c) => c.sim.pos.y - f.elev > 1000 * FT, { detail: (c) => `${Math.round((c.sim.pos.y - f.elev) / FT)} ft` })
      ];
    },
    level: () => [
      wait(tx('Get settled: trim for level flight', 'Eingewöhnen: auf Horizontalflug trimmen'), 8),
      hold(tx('Hold altitude ±100 ft and heading ±10° for 60 s', 'Höhe ±100 ft und Kurs ±10° für 60 s halten'), { alt: 'current', hdg: 'current', secs: 60 })
    ],
    climb: () => {
      let a0 = 0;
      return [
        act(tx('', ''), (c) => { a0 = c.sim.tel.alt; }),
        cond(tx('Climb 1000 ft: full power, Vy', '1000 ft steigen: Vollgas, Vy'), (c) => c.sim.tel.alt > a0 + 1000 * FT, { detail: (c) => `+${Math.round((c.sim.tel.alt - a0) / FT)} ft` }),
        hold(tx('Level off and hold the new altitude (15 s)', 'Abfangen und die neue Höhe halten (15 s)'), { alt: 'current', secs: 15 }),
        cond(tx('Descend 1000 ft: reduce power, about 500 ft/min', '1000 ft sinken: Leistung reduzieren, ca. 500 ft/min'), (c) => c.sim.tel.alt < a0 + 30 * FT, { detail: (c) => `+${Math.round((c.sim.tel.alt - a0) / FT)} ft` }),
        hold(tx('Level off and hold altitude (15 s)', 'Abfangen und Höhe halten (15 s)'), { alt: 'current', secs: 15 })
      ];
    },
    turns: () => {
      let h0 = 0;
      return [
        act(tx('', ''), (c) => { h0 = c.sim.tel.heading; }),
        turnTo(tx('Turn right 90° with about 30° bank, then roll out', 'Mit ca. 30° Querlage 90° nach rechts drehen, dann ausleiten'), () => h0 + Math.PI / 2),
        turnTo(tx('Turn left back to the original heading', 'Nach links zurück auf den Ausgangskurs drehen'), () => h0),
        steepTurn()
      ];
    },
    stall: () => [
      hold(tx('Slow flight: hold Vs1 + 10 kt and altitude for 20 s', 'Langsamflug: Vs1 + 10 kt und Höhe 20 s halten'), { alt: 'current', altTol: 150 * FT, ias: (AIRCRAFT.trainer.speeds.vs1 + 10) * KT, iasTol: 7 * KT, secs: 20 }),
      ...stallRecovery()
    ],
    pattern: () => {
      const f = rwFrame('SKLS', 0, 0);
      const H = 1000 * FT, side = -1; // left-hand circuit
      return [
        cond(tx('Take off', 'Starten'), (c) => !c.sim.tel.onGround && c.sim.tel.agl > 15),
        gate(tx('Crosswind turn: climb straight ahead, turn left at 700 ft', 'Querabflug: geradeaus steigen, bei 700 ft links abdrehen'), rwPoint(f, f.len + 1300, side * 300, 650 * FT), 220, { dir: f.hdg + side * Math.PI / 2 }),
        gate(tx('Downwind: 1000 ft, abeam the runway', 'Gegenanflug: 1000 ft, neben der Piste'), rwPoint(f, f.len * 0.5, side * 1300, H), 220, { dir: f.hdg + Math.PI }),
        gate(tx('Base leg: reduce power, flaps, descend', 'Queranflug: Leistung reduzieren, Klappen, sinken'), rwPoint(f, -1500, side * 1100, 600 * FT), 250, { dir: f.hdg - side * Math.PI / 2 }),
        gate(tx('Final: line up with the runway', 'Endanflug: auf die Pistenachse eindrehen'), rwPoint(f, -1100, 0, 350 * FT), 200, { dir: f.hdg }),
        land(tx('Land and stop', 'Landen und anhalten'), { ap: 'SKLS' })
      ];
    },
    landing: () => [land(tx('Land on the runway and stop — aim for the touchdown zone', 'Auf der Piste landen und anhalten — Ziel: Aufsetzzone'), { ap: 'SKLS' })],
    crosswind: () => [land(tx('Crab into the wind, then kick straight and land (crosswind from the right)', 'Vorhaltewinkel, dann ausrichten und landen (Seitenwind von rechts)'), { ap: 'SKLS' })],
    engineout: () => [
      wait(tx('Cruise towards Lakeside…', 'Reiseflug Richtung Lakeside…'), 6),
      act(tx('Engine failure!', 'Triebwerksausfall!'), (c) => { c.failures.set('engine1', true, c.failTarget()); }),
      cond(tx('ENGINE FAILURE: pitch for best glide (~68 kt)', 'TRIEBWERKSAUSFALL: Bestes Gleiten (~68 kt) einnehmen'), (c) => Math.abs(c.sim.tel.ias - AIRCRAFT.trainer.speeds.bestGlide * KT) < 6 * KT),
      land(tx('Glide to Lakeside (or a field) and land safely', 'Nach Lakeside (oder auf ein Feld) gleiten und sicher landen'), { ap: '*' })
    ],
    nav: () => {
      const vor = NAVAIDS.find((n) => n.airport === 'SKPM' && n.kind === 'VOR')!;
      return [
        cond(tx(`Tune NAV1 to the Port Merrow VOR ${vor.freq.toFixed(2)} (tablet → map) or set GPS direct SKPM`, `NAV1 auf das Port-Merrow-VOR ${vor.freq.toFixed(2)} rasten (Tablet → Karte) oder GPS direkt SKPM`),
          (c) => (c.nav.source === 'NAV1' && Math.abs(c.nav.freq - vor.freq) < 0.01) || (c.nav.source === 'GPS' && c.nav.gps?.name === 'SKPM')),
        area(tx('Fly to the VOR: centre the needle, TO flag', 'Zum VOR fliegen: Nadel zentrieren, TO-Anzeige'), vor.x, vor.z, 1500),
        land(tx('Land at Port Merrow', 'In Port Merrow landen'), { ap: 'SKPM' })
      ];
    },
    ils: () => {
      let cdiSum = 0, gsSum = 0, n = 0;
      return [
        cond(tx('Intercept the localizer (needle centred)', 'Landekurs abfangen (Nadel zentriert)'), (c) => c.nav.out.valid && c.nav.out.kind === 'ILS' && Math.abs(c.nav.out.cdi) < 0.3, { detail: (c) => (c.nav.out.valid ? `CDI ${c.nav.out.cdi.toFixed(2)}` : '—') }),
        cond(tx('Capture the glideslope and descend on it', 'Gleitpfad erfassen und darauf sinken'), (c) => c.nav.out.gsValid && Math.abs(c.nav.out.gs) < 0.3),
        {
          text: tx('Fly the ILS down to 200 ft (decision height)', 'ILS bis 200 ft (Entscheidungshöhe) fliegen'),
          detail: (c) => `${Math.round(c.sim.tel.agl / FT)} ft`,
          update: (c) => {
            const o = c.nav.out;
            if (o.valid) { cdiSum += Math.abs(o.cdi); gsSum += o.gsValid ? Math.abs(o.gs) : 1; n++; }
            return c.sim.tel.agl < 200 * FT ? true : undefined;
          },
          score: () => [{ label: tx('ILS tracking', 'ILS-Führung'), points: 40 * clamp(1 - ((cdiSum + gsSum) / Math.max(1, n)) / 1.2, 0, 1), max: 40, value: `⌀ ${(cdiSum / Math.max(1, n)).toFixed(2)} / ${(gsSum / Math.max(1, n)).toFixed(2)}` }]
        },
        land(tx('Land', 'Landen'), { ap: 'SKPM' })
      ];
    }
  };
}

function ilsStart(apId: string, distKm: number, offset: number, altFt: number): FlightConfig['at'] {
  const f = rwFrame(apId, 0, 0);
  const p = rwPoint(f, -distKm * 1000, offset, 0);
  return { x: p.x, z: p.z, alt: f.elev + altFt * FT, hdg: (f.hdg - Math.sign(offset) * 30 * D2R) / D2R };
}

function engineOutStart(): FlightConfig['at'] {
  const f = rwFrame('SKLS', 0, 0);
  const p = rwPoint(f, -4500, 1800, 0);
  return { x: p.x, z: p.z, alt: f.elev + 2200 * FT, hdg: f.hdg / D2R - 15 };
}

const LESSON_META: [string, Txt, Txt, Partial<FlightConfig>][] = [
  ['taxi', tx('Taxiing', 'Rollen'), tx('Start the engine, release the brake and taxi to the runway. Steer with the rudder, keep it slow.', 'Triebwerk starten, Bremse lösen und zur Piste rollen. Mit dem Seitenruder lenken, langsam bleiben.'), { start: 'apron' }],
  ['takeoff', tx('Takeoff', 'Start'), tx('Full power, keep the centreline with the rudder, rotate at Vr and climb at Vy.', 'Vollgas, mit dem Seitenruder auf der Mittellinie bleiben, bei Vr rotieren und mit Vy steigen.'), { start: 'runway' }],
  ['level', tx('Straight and level', 'Geradeausflug'), tx('Hold altitude and heading. Use trim so you do not have to hold the stick.', 'Höhe und Kurs halten. Trimmen, damit du den Knüppel nicht halten musst.'), {}],
  ['climb', tx('Climbs and descents', 'Steigen und Sinken'), tx('Power controls climb and descent, pitch controls speed. Level off smoothly.', 'Leistung bestimmt Steigen und Sinken, die Längsneigung die Geschwindigkeit. Sanft abfangen.'), {}],
  ['turns', tx('Turns', 'Kurven'), tx('Bank to turn, add a little back pressure to hold altitude. Finish with a 45° steep turn.', 'Querlage zum Kurven, etwas ziehen, um die Höhe zu halten. Zum Schluss eine Steilkurve mit 45°.'), {}],
  ['stall', tx('Slow flight and stalls', 'Langsamflug und Strömungsabriss'), tx('Fly slowly near the stall, then stall and recover with minimal altitude loss.', 'Langsam nahe der Überziehgeschwindigkeit fliegen, dann überziehen und mit wenig Höhenverlust abfangen.'), {}],
  ['pattern', tx('Traffic pattern', 'Platzrunde'), tx('A full left-hand circuit at 1000 ft: crosswind, downwind, base, final, landing.', 'Eine Linksplatzrunde in 1000 ft: Querabflug, Gegenanflug, Queranflug, Endanflug, Landung.'), { start: 'runway' }],
  ['landing', tx('Landing', 'Landung'), tx('From a stabilised final: aim, flare, hold off, touch down gently and stop.', 'Aus einem stabilen Endanflug: zielen, abfangen, ausschweben, sanft aufsetzen und anhalten.'), { start: 'final' }],
  ['crosswind', tx('Crosswind landing', 'Seitenwindlandung'), tx('A 14 kt crosswind: crab on final, align with the rudder just before touchdown, aileron into the wind.', '14 kt Seitenwind: im Endanflug vorhalten, kurz vor dem Aufsetzen mit dem Seitenruder ausrichten, Querruder in den Wind.'), { start: 'final', weather: 'crosswind', wx: { windDir: 90, windSpeed: 14, gusts: 5 } }],
  ['engineout', tx('Engine failure', 'Triebwerksausfall'), tx('The engine will quit. Fly best glide, pick your landing spot and land safely.', 'Das Triebwerk wird ausfallen. Bestes Gleiten fliegen, Landeplatz wählen und sicher landen.'), { at: engineOutStart() }],
  ['nav', tx('Radio navigation', 'Funknavigation'), tx('Tune a VOR on the tablet, follow the needle to the station and land at Port Merrow.', 'Ein VOR im Tablet rasten, der Nadel zur Station folgen und in Port Merrow landen.'), {}],
  ['ils', tx('ILS approach in fog', 'ILS-Anflug im Nebel'), tx('Twin-engine, fog. Intercept the localizer and glideslope (autopilot APP allowed) and land.', 'Zweimot, Nebel. Landekurs und Gleitpfad abfangen (Autopilot APP erlaubt) und landen.'), { aircraft: 'twin', airport: 'SKPM', weather: 'fog', at: ilsStart('SKPM', 14, 3000, 2500) }]
];

export const LESSONS: MissionDef[] = LESSON_META.map(([id, title, brief, over]) => ({
  id: `school.${id}`, cat: 'school' as const, title, brief,
  cfg: base({ ...over, mission: `school.${id}` }),
  steps: () => lessonSteps()[id](),
  timeLimit: id === 'nav' ? 1800 : id === 'taxi' ? 600 : 900
}));

// ---------------------------------------------------------------- challenges
function fireSite(): { lake: { x: number; z: number; heading: number }; fire: { x: number; z: number } } {
  const ap = AIRPORTS.find((a) => a.id === 'SKLS')!;
  const lake = findWaterSpot(ap.x, ap.z, 90000) ?? { x: ap.x, z: ap.z, heading: 0 };
  // a dry spot 3–6 km from the scooping area
  for (let r = 3000; r < 7000; r += 500) for (let a = 0; a < 16; a++) {
    const x = lake.x + Math.cos(a * 0.4 + r) * r, z = lake.z + Math.sin(a * 0.4 + r) * r;
    const h = terrainHeight(x, z);
    if (h > waterLevel(x, z) + 8 && Math.abs(terrainHeight(x + 60, z) - h) < 15 && Math.abs(terrainHeight(x, z + 60) - h) < 15) return { lake, fire: { x, z } };
  }
  return { lake, fire: { x: lake.x + 4000, z: lake.z } };
}

function slalom(apId: string, n: number): { x: number; y: number; z: number }[] {
  const f = rwFrame(apId, 0, 0);
  const pts: { x: number; y: number; z: number }[] = [];
  for (let i = 0; i < n; i++) {
    const along = -2400 + i * 650, across = (i % 2 ? 1 : -1) * 220 * (i === 0 ? 0 : 1);
    const p = rwPoint(f, along, across, 0);
    const g = Math.max(terrainHeight(p.x, p.z), waterLevel(p.x, p.z));
    pts.push({ x: p.x, y: Math.max(g + 120, f.elev + 700 + Math.sin(i * 1.3) * 90), z: p.z });
  }
  return pts;
}

export const CHALLENGES: MissionDef[] = [
  { id: 'ch.stol', cat: 'challenge', title: tx('Postage Stamp', 'Briefmarke'), brief: tx('Land the bush plane on a 120 m dirt strip and stop before the end.', 'Das Buschflugzeug auf einer 120-m-Schotterpiste landen und vor dem Ende anhalten.'),
    cfg: base({ aircraft: 'bush', airport: 'SKPS', start: 'final', mission: 'ch.stol' }), steps: () => [land(tx('Land and stop on the strip', 'Auf der Piste landen und anhalten'), { ap: 'SKPS' })], timeLimit: 600 },
  { id: 'ch.carrier', cat: 'challenge', title: tx('Carrier trap', 'Trägerlandung'), brief: tx('Land the jet on the carrier deck. Lower the tailhook (J) and catch a wire.', 'Den Jet auf dem Trägerdeck landen. Fanghaken ausfahren (J) und ein Seil fangen.'),
    cfg: base({ aircraft: 'jet', airport: 'SKCV', start: 'final', mission: 'ch.carrier' }),
    steps: () => [cond(tx('Lower the tailhook (J)', 'Fanghaken ausfahren (J)'), (c) => c.sim.controls.tailhook), land(tx('Trap on the deck', 'Auf dem Deck landen'), { ap: 'SKCV' })], timeLimit: 600 },
  { id: 'ch.fire', cat: 'challenge', title: tx('Water bomber', 'Löschflugzeug'), brief: tx('Scoop water from the lake and drop it on the forest fire.', 'Wasser aus dem See aufnehmen und über dem Waldbrand abwerfen.'),
    cfg: base({ aircraft: 'amphibian', airport: 'SKLS', start: 'water', mission: 'ch.fire', fuel: 0.6 }),
    steps: () => { const s = fireSite(); return [scoop(4000), dropOn(s.fire.x, s.fire.z, 160)]; }, timeLimit: 1200 },
  { id: 'ch.slalom', cat: 'challenge', title: tx('Air race slalom', 'Luftrennen-Slalom'), brief: tx('Fly the aerobatic plane through all 10 gates as fast as you can.', 'Mit dem Kunstflugzeug so schnell wie möglich durch alle 10 Tore.'),
    cfg: base({ aircraft: 'aerobatic', airport: 'SKHG', start: 'air', mission: 'ch.slalom', at: (() => { const p = slalom('SKHG', 10)[0]; const f = rwFrame('SKHG'); const s = rwPoint(f, -3600, 0, 0); return { x: s.x, z: s.z, alt: p.y, hdg: f.hdg / D2R }; })() }),
    steps: () => gateCourse(slalom('SKHG', 10), 70, 75), timeLimit: 400 },
  { id: 'ch.mountain', cat: 'challenge', title: tx("Eagle's Nest", 'Adlerhorst'), brief: tx('A 520 m mountain strip with a slope and gusty winds. Land and stop.', 'Eine 520-m-Bergpiste mit Gefälle und böigem Wind. Landen und anhalten.'),
    cfg: base({ aircraft: 'bush', airport: 'SKEN', start: 'air', mission: 'ch.mountain', wx: { windDir: 200, windSpeed: 12, gusts: 8, turbulence: 0.35 } }), steps: () => [land(tx("Land at Eagle's Nest", 'Am Adlerhorst landen'), { ap: 'SKEN' })], timeLimit: 900 },
  { id: 'ch.glide', cat: 'challenge', title: tx('Cross-country glide', 'Streckensegelflug'), brief: tx('Find lift over ridges and sunny slopes and glide as far as possible. 40 km = 3 stars.', 'Aufwind an Hängen und sonnigen Flanken suchen und so weit wie möglich gleiten. 40 km = 3 Sterne.'),
    cfg: base({ aircraft: 'glider', airport: 'SKHG', start: 'air', hours: 13, weather: 'scattered', mission: 'ch.glide' }), steps: () => [distanceFlight(40)], stars: [20, 50, 100], timeLimit: 5400 },
  { id: 'ch.storm', cat: 'challenge', title: tx('Storm autoland', 'Autoland im Gewitter'), brief: tx('Airliner on final in a thunderstorm. Use APP and autoland — or hand-fly it.', 'Verkehrsflugzeug im Endanflug bei Gewitter. APP und Autoland nutzen — oder von Hand fliegen.'),
    cfg: base({ aircraft: 'airliner', airport: 'SKLI', start: 'final', weather: 'storm', hours: 19.6, mission: 'ch.storm' }), steps: () => [land(tx('Land at Skylite International', 'In Skylite International landen'), { ap: 'SKLI' })], timeLimit: 900 },
  { id: 'ch.night', cat: 'challenge', title: tx('Night island', 'Nachtinsel'), brief: tx('A night approach to the small lit strip on Gull Island.', 'Ein Nachtanflug auf die kleine beleuchtete Piste von Gull Island.'),
    cfg: base({ aircraft: 'twin', airport: 'SKGI', start: 'final', hours: 23, weather: 'scattered', mission: 'ch.night', wx: { windDir: 20, windSpeed: 9 } }), steps: () => [land(tx('Land on Gull Island', 'Auf Gull Island landen'), { ap: 'SKGI' })], timeLimit: 600 }
];

// ---------------------------------------------------------------- daily challenge
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function dayKey(d = new Date()): string { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }

export function dailyChallenge(date = new Date()): MissionDef {
  const key = dayKey(date);
  const r = rng(Number(key.replace(/-/g, '')) * 2654435761);
  const pick = <T>(a: T[]): T => a[Math.floor(r() * a.length) % a.length];
  const kind = r() < 0.6 ? 'land' : 'race';
  const wxs = ['clear', 'scattered', 'overcast', 'crosswind', 'rain'];
  const weather = pick(wxs);
  const hours = pick([7, 10, 13, 16, 18.5]);
  if (kind === 'land') {
    const aps = AIRPORTS.filter((a) => !a.carrier && a.id !== 'SKPS');
    const ap = pick(aps);
    const ri = Math.floor(r() * ap.runways.length) % ap.runways.length;
    const len = ap.runways[ri].length;
    const fleet = len >= 2500 ? ['airliner', 'twin', 'trainer'] : len >= 1100 ? ['twin', 'trainer', 'bush'] : ['trainer', 'bush'];
    const aircraft = pick(fleet);
    const end = (r() < 0.5 ? 0 : 1) as 0 | 1;
    const wind = weather === 'crosswind' ? { windDir: (ap.runways[ri].heading + (end ? 180 : 0) + (r() < 0.5 ? 70 : -70) + 360) % 360, windSpeed: 10 + Math.round(r() * 8) } : undefined;
    return {
      id: `daily.${key}`, cat: 'daily',
      title: tx(`Daily landing: ${ap.name}`, `Tageslandung: ${ap.name}`),
      brief: tx(`${AIRCRAFT[aircraft].name} on final to runway ${runwayNames(ap, ri)[end]}. The best landing of the day counts.`, `${AIRCRAFT[aircraft].name} im Endanflug auf Piste ${runwayNames(ap, ri)[end]}. Die beste Landung des Tages zählt.`),
      cfg: base({ aircraft, airport: ap.id, runway: ri, end, start: 'final', weather, hours, mission: `daily.${key}`, wx: wind }),
      steps: () => [land(tx('Land and stop', 'Landen und anhalten'), { ap: ap.id })], timeLimit: 600
    };
  }
  const aps = ['SKHG', 'SKMF', 'SKRM', 'SKLS', 'SKVT', 'SKDP'];
  const apId = pick(aps);
  const n = 8;
  const course = () => slalom(apId, n);
  const f = rwFrame(apId), s0 = rwPoint(f, -3600, 0, 0);
  return {
    id: `daily.${key}`, cat: 'daily',
    title: tx(`Daily race: ${AIRPORTS.find((a) => a.id === apId)!.name}`, `Tagesrennen: ${AIRPORTS.find((a) => a.id === apId)!.name}`),
    brief: tx('8 gates, aerobatic plane, fastest time counts.', '8 Tore, Kunstflugzeug, die schnellste Zeit zählt.'),
    cfg: base({ aircraft: 'aerobatic', airport: apId, start: 'air', weather: weather === 'rain' ? 'scattered' : weather, hours, mission: `daily.${key}`, at: { x: s0.x, z: s0.z, alt: course()[0].y, hdg: f.hdg / D2R } }),
    steps: () => gateCourse(course(), 70, 75), timeLimit: 400
  };
}

// ---------------------------------------------------------------- registry
const extra = new Map<string, MissionDef>();
/** register a dynamic mission (career jobs) */
export function registerMission(m: MissionDef): void { extra.set(m.id, m); }
export function missionById(id: string): MissionDef | undefined {
  if (id.startsWith('daily.')) { const d = dailyChallenge(); if (d.id === id) return d; const [y, m, dd] = id.slice(6).split('-').map(Number); return dailyChallenge(new Date(y, m - 1, dd)); }
  return LESSONS.find((m) => m.id === id) ?? CHALLENGES.find((m) => m.id === id) ?? extra.get(id);
}
/** the next lesson after a school mission */
export function nextLesson(id: string): MissionDef | undefined {
  const i = LESSONS.findIndex((m) => m.id === id);
  return i >= 0 ? LESSONS[i + 1] : undefined;
}
