// Radio navigation: a VOR/DME at every airfield, ILS (localizer + glideslope) on both
// ends of runways flagged `ils` and on every paved runway of 1500 m or more, and a GPS
// with direct-to. Pure maths on world coordinates (x east, z south, heading 0 = north).
import { AIRPORT_GEO } from '../world/terrain';
import { runwayNames } from '../world/airports';

export type NavKind = 'VOR' | 'ILS';

export interface Navaid {
  id: string;           // ident, e.g. "SKL" or "ISKL09"
  name: string;
  kind: NavKind;
  freq: number;         // MHz
  x: number; z: number; elev: number;
  /** ILS: inbound course (rad), threshold, runway length, glideslope angle */
  course?: number;
  thrX?: number; thrZ?: number;
  rwyLength?: number;
  gsAngle?: number;
  airport: string;
  runway?: string;
}

const PAVED = new Set(['asphalt', 'concrete']);
const D2R = Math.PI / 180;

function build(): Navaid[] {
  const out: Navaid[] = [];
  let vorN = 0, ilsN = 0;
  for (const g of AIRPORT_GEO) {
    const ap = g.ap;
    if (ap.carrier) continue;
    // VOR: 112.00–117.90 in 0.10 steps (even tenths only, ILS uses odd tenths)
    const vf = 112 + ((vorN * 0.3) % 5.9);
    vorN++;
    out.push({ id: ap.id.slice(1), name: `${ap.name} VOR`, kind: 'VOR', freq: Math.round(vf * 10) / 10, x: ap.x + 300, z: ap.z + 300, elev: g.elev, airport: ap.id });
    ap.runways.forEach((rw, ri) => {
      if (!(rw.ils || (PAVED.has(rw.surface) && rw.length >= 1500))) return;
      const names = runwayNames(ap, ri);
      for (const end of [0, 1] as const) {
        const hdg = (rw.heading + (end ? 180 : 0)) * D2R;
        const dx = Math.sin(hdg), dz = -Math.cos(hdg);
        const cx = ap.x + (rw.offset?.[0] ?? 0), cz = ap.z + (rw.offset?.[1] ?? 0);
        const thrX = cx - dx * rw.length / 2, thrZ = cz - dz * rw.length / 2;
        // localizer antenna beyond the far end
        const f = 108.1 + 0.2 * (ilsN % 19) + (ilsN >= 19 ? 0.05 : 0);
        ilsN++;
        out.push({
          id: `I${ap.id.slice(1)}${names[end]}`, name: `${ap.name} ILS ${names[end]}`, kind: 'ILS', freq: Math.round(f * 100) / 100,
          x: cx + dx * (rw.length / 2 + 300), z: cz + dz * (rw.length / 2 + 300), elev: g.elev,
          course: hdg, thrX, thrZ, rwyLength: rw.length, gsAngle: 3 * D2R, airport: ap.id, runway: names[end]
        });
      }
    });
  }
  return out;
}

export const NAVAIDS: Navaid[] = build();

export const navaidByFreq = (f: number): Navaid | undefined => NAVAIDS.find((n) => Math.abs(n.freq - f) < 0.004);

const wrapPi = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const bearing = (fx: number, fz: number, tx: number, tz: number) => Math.atan2(tx - fx, -(tz - fz));

export interface NavOutput {
  valid: boolean;
  source: 'NAV1' | 'GPS';
  ident: string;
  kind: NavKind | 'GPS';
  course: number;      // desired course (rad)
  dme: number;         // m (slant for radios)
  bearingTo: number;   // rad
  toFrom: 'TO' | 'FROM' | '';
  /** lateral deviation: −1..1 of full scale (+ = course is to the right); xtk metres (+ right) */
  cdi: number; xtk: number;
  /** glideslope: valid, −1..1 (+ = glideslope above → fly up), vertical error m (+ = below path) */
  gsValid: boolean; gs: number; gsErr: number;
  /** distance along the course to the threshold / waypoint (m) */
  along: number;
}

export const emptyNav = (): NavOutput => ({ valid: false, source: 'NAV1', ident: '', kind: 'VOR', course: 0, dme: 0, bearingTo: 0, toFrom: '', cdi: 0, xtk: 0, gsValid: false, gs: 0, gsErr: 0, along: 0 });

/** NAV1 receiver plus GPS. */
export class NavSystem {
  freq = 112.0;
  obs = 0;                       // VOR course selector (rad)
  source: 'NAV1' | 'GPS' = 'NAV1';
  gps: { x: number; z: number; name: string; fromX: number; fromZ: number } | null = null;
  failed = false;
  out = emptyNav();

  get tuned(): Navaid | undefined { return navaidByFreq(this.freq); }

  tune(n: Navaid): void {
    this.freq = n.freq;
    if (n.kind === 'ILS') this.obs = n.course!;
    this.source = 'NAV1';
  }

  directTo(x: number, z: number, name: string, px: number, pz: number): void {
    this.gps = { x, z, name, fromX: px, fromZ: pz };
    this.source = 'GPS';
  }

  update(px: number, py: number, pz: number): NavOutput {
    const o = this.out;
    Object.assign(o, emptyNav());
    o.source = this.source;
    if (this.failed) return o;
    if (this.source === 'GPS') {
      const g = this.gps;
      if (!g) return o;
      const crs = bearing(g.fromX, g.fromZ, g.x, g.z);
      const brg = bearing(px, pz, g.x, g.z);
      const d = Math.hypot(g.x - px, g.z - pz);
      Object.assign(o, { valid: true, kind: 'GPS', ident: g.name, course: crs, dme: d, bearingTo: brg, toFrom: 'TO', along: d * Math.cos(wrapPi(brg - crs)) });
      o.xtk = d * Math.sin(wrapPi(brg - crs)); // + = course line to the right of us
      o.cdi = Math.max(-1, Math.min(1, o.xtk / 1852)); // ±1 NM full scale (terminal)
      return o;
    }
    const n = this.tuned;
    if (!n) return o;
    const d = Math.hypot(n.x - px, n.z - pz);
    const range = n.kind === 'ILS' ? 33000 : 150000 * Math.min(1, Math.sqrt(Math.max(1, py - n.elev + 30) / 6000) + 0.15);
    if (d > range) return o;
    o.valid = true; o.ident = n.id; o.kind = n.kind;
    o.dme = Math.hypot(d, py - n.elev);
    o.bearingTo = bearing(px, pz, n.x, n.z);
    if (n.kind === 'VOR') {
      o.course = this.obs;
      const radialFrom = wrapPi(o.bearingTo + Math.PI);
      const dev = wrapPi(this.obs - o.bearingTo);
      const to = Math.abs(dev) < Math.PI / 2;
      o.toFrom = to ? 'TO' : 'FROM';
      const ang = to ? wrapPi(o.bearingTo - this.obs) : wrapPi(this.obs - radialFrom);
      o.cdi = Math.max(-1, Math.min(1, ang / (10 * D2R)));
      o.xtk = d * Math.sin(ang);
      o.along = to ? d * Math.cos(ang) : -d * Math.cos(ang);
      return o;
    }
    // ILS: localizer referenced to the antenna, ±2.5° full scale, valid within ±35° of the course
    const crs = n.course!;
    o.course = crs;
    const ang = wrapPi(o.bearingTo - crs);
    if (Math.abs(ang) > 35 * D2R) { o.valid = false; return o; }
    o.toFrom = 'TO';
    o.cdi = Math.max(-1, Math.min(1, ang / (2.5 * D2R)));
    o.xtk = d * Math.sin(ang);
    // glideslope from a point 300 m past the threshold
    const gx = n.thrX! + Math.sin(crs) * 300, gz = n.thrZ! - Math.cos(crs) * 300;
    const along = (gx - px) * Math.sin(crs) + (gz - pz) * -Math.cos(crs);
    o.along = along - 300;
    if (along > 150) {
      const h = py - n.elev;
      const pathH = along * Math.tan(n.gsAngle!);
      const elevAng = Math.atan2(h, along);
      o.gsValid = along < 18000;
      o.gs = Math.max(-1, Math.min(1, (n.gsAngle! - elevAng) / (0.7 * D2R)));
      o.gsErr = pathH - h;
    }
    return o;
  }

  /** nearest navaids by kind, for the tuning list */
  nearest(px: number, pz: number, kind: NavKind, n = 6): Navaid[] {
    return NAVAIDS.filter((a) => a.kind === kind).map((a) => ({ a, d: Math.hypot(a.x - px, a.z - pz) })).sort((p, q) => p.d - q.d).slice(0, n).map((p) => p.a);
  }
}
