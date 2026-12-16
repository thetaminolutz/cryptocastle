// AI traffic: cheap kinematic aircraft. Light aircraft fly touch-and-go circuits at the
// airfields near the player; airliners and twins fly long closed routes between the big
// airports. Positions are a pure function of time (no physics), meshes exist only near
// the camera, and every contact is exposed for the map, the traffic warning and ATC.
import * as THREE from 'three';
import { AIRPORTS, type Airport } from '../world/airports';
import { AIRPORT_GEO, terrainHeight } from '../world/terrain';
import { AIRCRAFT } from '../aircraft';
import { AircraftModel } from '../render/aircraftMesh';
import { defaultLivery } from '../ui/hangar';

const D2R = Math.PI / 180;

export interface Contact { id: string; callsign: string; type: string; x: number; y: number; z: number; vx: number; vy: number; vz: number; heading: number; airport?: string; leg?: 'pattern' | 'route' }

interface Track {
  id: string; callsign: string; type: string;
  /** airport position and elevation (circuit traffic) */
  apX?: number; apZ?: number; elev?: number;
  curve: THREE.CatmullRomCurve3; len: number; speed: number; phase: number;
  airport?: string; ground?: boolean;
  model: AircraftModel | null;
  c: Contact;
  /** after a mid-air collision: a tumbling wreck falling from (x,y,z) with velocity v at time t0 */
  wreck?: { t0: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; spin: number; last: number };
}

/** collision radius (≈ half span) per type */
const RADIUS: Record<string, number> = { airliner: 17, twin: 8, trainer: 5.5, bush: 6.5 };
const K_DRAG = 0.25, G = 9.81;

const _p = new THREE.Vector3(), _t = new THREE.Vector3(), _t2 = new THREE.Vector3(), _e = new THREE.Euler(0, 0, 0, 'YXZ');

/** closed circuit around runway 0 of an airport (left-hand), touch-and-go */
function circuitCurve(ap: Airport): THREE.CatmullRomCurve3 {
  const g = AIRPORT_GEO.find((x) => x.ap === ap)!;
  const rw = ap.runways[0];
  const h = rw.heading * D2R;
  const dx = Math.sin(h), dz = -Math.cos(h), rx = Math.cos(h), rz = Math.sin(h);
  const cx = ap.x + (rw.offset?.[0] ?? 0), cz = ap.z + (rw.offset?.[1] ?? 0);
  const L = rw.length, side = -1, H = 300;
  const tx = cx - dx * L / 2, tz = cz - dz * L / 2;
  // [along from threshold, across, height]
  const pts: [number, number, number][] = [
    [L * 0.15, 0, 14], [L * 0.75, 0, 30], [L + 900, 0, 170], [L + 1700, side * 700, 280], [L + 1300, side * 1500, H], [L * 0.5, side * 1600, H],
    [-1300, side * 1500, H], [-2100, side * 800, 220], [-1900, 0, 120], [-700, 0, 40]
  ];
  return new THREE.CatmullRomCurve3(pts.map(([a, c, y]) => new THREE.Vector3(tx + dx * a + rx * c, g.elev + y, tz + dz * a + rz * c)), true, 'centripetal');
}

function routeCurve(ids: string[], alt: number): THREE.CatmullRomCurve3 {
  const pts: THREE.Vector3[] = [];
  for (const id of ids) {
    const ap = AIRPORTS.find((a) => a.id === id)!;
    pts.push(new THREE.Vector3(ap.x, alt, ap.z));
  }
  return new THREE.CatmullRomCurve3(pts, true, 'centripetal');
}

export class TrafficSystem {
  group = new THREE.Group();
  contacts: Contact[] = [];
  private tracks: Track[] = [];
  private active = new Set<Track>();
  private pool = new Map<string, AircraftModel[]>();
  maxModels = 8;
  /** stop showing traffic (missions that need an empty sky) */
  enabled = true;
  /** a wreck hit the ground (world position) */
  onWreckImpact: ((x: number, y: number, z: number) => void) | null = null;

  constructor(seed = 1) {
    let n = 0;
    const call = () => `SL${String(((seed * 97 + n++ * 37) % 900) + 100)}`;
    // circuit traffic at the light-aircraft fields
    for (const ap of AIRPORTS) {
      if (ap.carrier || ap.runways[0].length < 500) continue;
      const types = ap.type === 'international' ? ['twin', 'trainer'] : ap.type === 'regional' ? ['trainer', 'bush'] : ['trainer'];
      const curve = circuitCurve(ap);
      types.forEach((type, i) => {
        const elev = AIRPORT_GEO.find((g) => g.ap === ap)!.elev;
        const tr: Track = { id: `${ap.id}.${i}`, callsign: call(), type, curve, len: curve.getLength(), speed: type === 'twin' ? 55 : 42, phase: (ap.x * 0.013 + i * 0.5) % 1, airport: ap.id, ground: true, apX: ap.x, apZ: ap.z, elev, model: null, c: null as unknown as Contact };
        tr.c = { id: tr.id, callsign: tr.callsign, type, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, heading: 0, airport: ap.id, leg: 'pattern' };
        this.tracks.push(tr);
      });
    }
    // airline and commuter routes
    const routes: [string[], number, string, number][] = [
      [['SKLI', 'SKNE', 'SKVT', 'SKRM'], 3600, 'airliner', 125],
      [['SKNE', 'SKLI', 'SKPM', 'SKLS'], 3000, 'airliner', 120],
      [['SKPM', 'SKDP', 'SKLI', 'SKMF'], 1500, 'twin', 75],
      [['SKVT', 'SKEN', 'SKNE', 'SKHG'], 2400, 'twin', 78]
    ];
    routes.forEach(([ids, alt, type, speed], i) => {
      const curve = routeCurve(ids, alt);
      for (let k = 0; k < 2; k++) {
        const tr: Track = { id: `route${i}.${k}`, callsign: call(), type, curve, len: curve.getLength(), speed, phase: (i * 0.31 + k * 0.5) % 1, model: null, c: null as unknown as Contact };
        tr.c = { id: tr.id, callsign: tr.callsign, type, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, heading: 0, leg: 'route' };
        this.tracks.push(tr);
      }
    });
  }

  /** time in seconds (sim time); cam = camera world position; player = aircraft position */
  update(time: number, cam: THREE.Vector3, night: number): void {
    this.contacts.length = 0;
    if (!this.enabled) { for (const tr of this.active) this.release(tr); this.active.clear(); return; }
    const want: { tr: Track; d: number }[] = [];
    for (const tr of this.tracks) {
      if (tr.wreck) {
        const w = tr.wreck;
        if (time < w.t0) { tr.wreck = undefined; } // rewound to before the collision
        else {
          const down = this.wreckPos(w, time, _p);
          // the impact fires once each time the timeline passes it (again after a rewind)
          if (down && w.last < time && !this.wreckPos(w, w.last, _t)) this.onWreckImpact?.(_p.x, _p.y, _p.z);
          w.last = time;
          if (!down && Math.hypot(_p.x - cam.x, _p.y - cam.y, _p.z - cam.z) < 9000) want.push({ tr, d: -1 }); // always shown while falling
          continue;
        }
      }
      // circuit traffic only exists near the player (it is "local" traffic)
      if (tr.airport) {
        if (Math.hypot(tr.apX! - cam.x, tr.apZ! - cam.z) > 30000) { if (tr.model) { this.release(tr); this.active.delete(tr); } continue; }
      }
      const u = (((time * tr.speed) / tr.len + tr.phase) % 1 + 1) % 1;
      tr.curve.getPointAt(u, _p);
      tr.curve.getTangentAt(u, _t);
      // keep above the ground (the spline can dip between the control points)
      const gh = tr.ground ? tr.elev! : terrainHeight(_p.x, _p.z) + 300;
      if (_p.y < gh + 0.8) _p.y = gh + 0.8;
      const c = tr.c;
      c.x = _p.x; c.y = _p.y; c.z = _p.z;
      c.vx = _t.x * tr.speed; c.vy = _t.y * tr.speed; c.vz = _t.z * tr.speed;
      c.heading = (Math.atan2(_t.x, -_t.z) + Math.PI * 2) % (Math.PI * 2);
      this.contacts.push(c);
      const d = Math.hypot(_p.x - cam.x, _p.y - cam.y, _p.z - cam.z);
      if (d < 9000) want.push({ tr, d });
    }
    want.sort((a, b) => a.d - b.d);
    const keep = new Set(want.slice(0, this.maxModels).map((w) => w.tr));
    for (const tr of [...this.active]) if (!keep.has(tr)) { this.release(tr); this.active.delete(tr); }
    for (const tr of keep) {
      if (!tr.model) { tr.model = this.acquire(tr.type); this.active.add(tr); }
      if (tr.wreck) this.poseWreck(tr, time); else this.pose(tr, time, night);
    }
  }

  /** ballistic tumbling fall with drag (closed form, so rewind and replay are exact) */
  /** wreck position at `time` into out; true once it is on the ground (out is then the impact point) */
  private wreckPos(w: NonNullable<Track['wreck']>, time: number, out: THREE.Vector3): boolean {
    const tau = Math.max(0, time - w.t0), e = Math.exp(-K_DRAG * tau), f = (1 - e) / K_DRAG, vt = -G / K_DRAG;
    out.set(w.x + w.vx * f, w.y + vt * tau + (w.vy - vt) * f, w.z + w.vz * f);
    const gh = Math.max(terrainHeight(out.x, out.z), 0);
    if (out.y <= gh + 1) { out.y = gh + 1; return true; }
    return false;
  }

  private poseWreck(tr: Track, time: number): void {
    const w = tr.wreck!, m = tr.model!;
    const tau = time - w.t0;
    if (this.wreckPos(w, time, _p)) { m.root.visible = false; return; }
    m.root.position.copy(_p);
    _e.set(-0.4 - tau * 0.6 * w.spin, Math.atan2(-w.vx, w.vz) + tau * 0.3, tau * 2.2 * w.spin);
    m.root.quaternion.setFromEuler(_e);
    m.root.visible = true;
    for (const l of m.navLights) l.mesh.visible = false;
  }

  /** Swept test of the player (sphere of radius r, flattened vertically) against every contact over the last dt.
   *  Returns the contact hit, or null. */
  collide(px: number, py: number, pz: number, vx: number, vy: number, vz: number, r: number, dt: number): Contact | null {
    for (const c of this.contacts) {
      const R = r + (RADIUS[c.type] ?? 6);
      const dx = c.x - px, dy = (c.y - py) * 4, dz = c.z - pz;
      if (dx * dx + dz * dz > (R + 400) * (R + 400)) continue;
      // relative motion over the last frame: positions at −dt .. 0
      const rvx = c.vx - vx, rvy = (c.vy - vy) * 4, rvz = c.vz - vz;
      const rv2 = rvx * rvx + rvy * rvy + rvz * rvz;
      const tc = rv2 > 1e-6 ? Math.max(-dt, Math.min(0, -(dx * rvx + dy * rvy + dz * rvz) / rv2)) : 0;
      const mx = dx + rvx * tc, my = dy + rvy * tc, mz = dz + rvz * tc;
      if (mx * mx + my * my + mz * mz < R * R) return c;
    }
    return null;
  }

  /** turn a contact into a falling wreck */
  wreck(id: string, time: number, vx: number, vy: number, vz: number): void {
    const tr = this.tracks.find((x) => x.id === id);
    if (!tr || tr.wreck) return;
    const c = tr.c;
    tr.wreck = { t0: time, x: c.x, y: c.y, z: c.z, vx, vy, vz, spin: c.x % 2 > 1 ? 1 : -1, last: time };
  }

  private pose(tr: Track, time: number, night: number): void {
    const m = tr.model!, c = tr.c;
    const u = (((time * tr.speed) / tr.len + tr.phase) % 1 + 1) % 1;
    // bank from the turn rate (look slightly ahead)
    tr.curve.getTangentAt((u + 40 / tr.len) % 1, _t2);
    const h2 = Math.atan2(_t2.x, -_t2.z);
    let dh = h2 - c.heading; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    const rate = dh / (40 / tr.speed);
    const bank = Math.max(-0.6, Math.min(0.6, Math.atan((tr.speed * rate) / 9.81)));
    const onGround = tr.ground && c.y < tr.elev! + 1.5;
    const pitch = Math.asin(Math.max(-0.3, Math.min(0.3, c.vy / tr.speed))) + (onGround ? 0 : 0.04);
    _e.set(onGround ? 0 : pitch, -c.heading, onGround ? 0 : -bank);
    m.root.quaternion.setFromEuler(_e);
    m.root.position.set(c.x, c.y + (onGround ? -0.2 : 0), c.z);
    m.root.visible = true;
    for (const l of m.navLights) {
      let on = night > 0.15;
      if (l.kind === 'beacon') on = Math.sin(time * 7 + tr.phase * 9) > 0.7;
      if (l.kind === 'strobe') on = night > 0.15 && ((time + tr.phase * 3) % 1.2) < 0.06;
      l.mesh.visible = on;
    }
  }

  private acquire(type: string): AircraftModel {
    const list = this.pool.get(type);
    const m = list?.pop() ?? (() => {
      const def = AIRCRAFT[type];
      const liv = { ...defaultLivery(def), body: '#f2f2f2', stripe: type === 'airliner' ? '#1d5fa8' : '#c0392b', tail: type === 'airliner' ? '#1d5fa8' : '#c0392b' };
      const mm = new AircraftModel(def, liv, true);
      mm.restPose();
      mm.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
      return mm;
    })();
    this.group.add(m.root);
    return m;
  }

  private release(tr: Track): void {
    if (!tr.model) return;
    tr.model.root.visible = false;
    this.group.remove(tr.model.root);
    const list = this.pool.get(tr.type) ?? [];
    list.push(tr.model);
    this.pool.set(tr.type, list);
    tr.model = null;
  }

  /** nearest conflicting contact for the traffic warning */
  threat(px: number, py: number, pz: number, vx: number, vy: number, vz: number): { c: Contact; dist: number; dy: number; clock: number } | null {
    let best: { c: Contact; dist: number; dy: number; clock: number } | null = null;
    for (const c of this.contacts) {
      const dx = c.x - px, dy = c.y - py, dz = c.z - pz;
      const dh = Math.hypot(dx, dz);
      if (dh > 2500 || Math.abs(dy) > 300) continue;
      // closest approach within 40 s
      const rvx = c.vx - vx, rvy = c.vy - vy, rvz = c.vz - vz;
      const rv2 = rvx * rvx + rvy * rvy + rvz * rvz;
      const tca = rv2 > 1 ? Math.max(0, Math.min(40, -(dx * rvx + dy * rvy + dz * rvz) / rv2)) : 0;
      const mx = dx + rvx * tca, my = dy + rvy * tca, mz = dz + rvz * tca;
      if (Math.hypot(mx, mz) > 600 || Math.abs(my) > 150) continue;
      const dist = Math.hypot(dx, dy, dz);
      if (!best || dist < best.dist) {
        const brg = Math.atan2(dx, -dz), hdg = Math.atan2(vx, -vz);
        const clock = ((Math.round(((brg - hdg) / (Math.PI * 2)) * 12) % 12) + 12) % 12 || 12;
        best = { c, dist, dy, clock };
      }
    }
    return best;
  }

  /** number of circuit aircraft at an airport within r of it */
  inPattern(apId: string): Contact[] { return this.contacts.filter((c) => c.airport === apId); }

  dispose(): void {
    for (const tr of this.tracks) if (tr.model) this.release(tr);
    for (const list of this.pool.values()) for (const m of list) m.dispose();
    this.pool.clear();
  }
}
