// Six-degree-of-freedom rigid-body flight model.
//
// Every lifting surface and every propeller blade is split into sections. For each
// section, every 1/120 s, the local airflow (body motion + rotation + wind + propwash +
// slipstream swirl + downwash) is resolved, the angle of attack computed, and lift,
// drag and pitching moment applied at the section's quarter-chord. Stalls, spins,
// adverse yaw, P-factor, torque roll and ground effect fall out of the model rather
// than being scripted.
//
// Frames: world +X east, +Y up, +Z south. Body +X right, +Y up, +Z aft.
import { Matrix3, Quaternion, Vector3 } from 'three';
import { airfoilCoeffs, flapTau, type AeroCoeffs, type Airfoil } from './airfoil';
import { atmosphere, tasToCas, G0, type AtmoState } from './atmosphere';
import { EngineState, type EngineSnapshot } from './engine';
import type { AircraftDef, ControlKind, GearDef, PartDef, V3 } from './types';

// ---------------------------------------------------------------- environment
export type Surface = 'asphalt' | 'concrete' | 'grass' | 'dirt' | 'gravel' | 'sand' | 'snow' | 'ice' | 'water' | 'rock' | 'deck';

export interface GroundInfo { h: number; nx: number; ny: number; nz: number; surface: Surface; wet: number; water: number }

export interface Environment {
  /** terrain / water surface height, normal and material at (x, z) */
  ground(x: number, z: number, out: GroundInfo): GroundInfo;
  /** air velocity (world) at a point, including gusts/turbulence/thermals */
  wind(x: number, y: number, z: number, t: number, out: Vector3): Vector3;
  isaDev: number;
  /** ice accretion rate (kg/s per m² of wing) at a point; 0 when not in icing conditions */
  icing(x: number, y: number, z: number): number;
  /** solid obstacles (buildings, towers, wires, ship hulls): penetration depth and outward normal */
  obstacle?(x: number, y: number, z: number, out: ObstacleContact): ObstacleContact | null;
}

export interface ObstacleContact { pen: number; nx: number; ny: number; nz: number; kind: string }
const _obs: ObstacleContact = { pen: 0, nx: 0, ny: 1, nz: 0, kind: '' };

export interface SurfaceProps { mu: number; roll: number; slide: number; dig: number; sparks: boolean; dust: number }
export const SURFACES: Record<Surface, SurfaceProps> = {
  asphalt: { mu: 0.8, roll: 0.015, slide: 0.45, dig: 0, sparks: true, dust: 0.1 },
  concrete: { mu: 0.8, roll: 0.015, slide: 0.45, dig: 0, sparks: true, dust: 0.1 },
  deck: { mu: 0.75, roll: 0.015, slide: 0.45, dig: 0, sparks: true, dust: 0 },
  grass: { mu: 0.45, roll: 0.05, slide: 0.55, dig: 0.6, sparks: false, dust: 0.4 },
  dirt: { mu: 0.55, roll: 0.06, slide: 0.6, dig: 0.8, sparks: false, dust: 1 },
  gravel: { mu: 0.55, roll: 0.045, slide: 0.6, dig: 0.4, sparks: true, dust: 0.8 },
  sand: { mu: 0.45, roll: 0.15, slide: 0.65, dig: 1, sparks: false, dust: 1 },
  snow: { mu: 0.25, roll: 0.06, slide: 0.15, dig: 0.3, sparks: false, dust: 0.6 },
  ice: { mu: 0.08, roll: 0.01, slide: 0.06, dig: 0, sparks: false, dust: 0.2 },
  rock: { mu: 0.7, roll: 0.04, slide: 0.6, dig: 0.1, sparks: true, dust: 0.6 },
  water: { mu: 0, roll: 0, slide: 0, dig: 0, sparks: false, dust: 0 }
};

export class FlatEnvironment implements Environment {
  isaDev = 0;
  windVec = new Vector3();
  constructor(public height = 0, public surface: Surface = 'asphalt') {}
  ground(_x: number, _z: number, out: GroundInfo): GroundInfo {
    out.h = this.height; out.nx = 0; out.ny = 1; out.nz = 0; out.surface = this.surface; out.wet = 0; out.water = 0;
    return out;
  }
  wind(_x: number, _y: number, _z: number, _t: number, out: Vector3): Vector3 { return out.copy(this.windVec); }
  icing(): number { return 0; }
}

// ---------------------------------------------------------------- controls
export interface Controls {
  pitch: number;     // -1 push .. +1 pull
  roll: number;      // -1 left .. +1 right
  yaw: number;       // -1 left .. +1 right
  throttle: number;  // 0..1 (all engines unless throttles[] is used)
  throttles: (number | null)[]; // per-engine override
  flapLever: number; // detent index
  spoiler: number;   // 0..1
  brake: number;     // 0..1
  parkingBrake: boolean;
  gearDown: boolean;
  trim: number;      // -1..1 elevator trim
  scoop?: boolean;   // water-bomber probes down
  drop?: boolean;    // water-bomber doors open
  mixture: number;
  propLever: number;
  tailhook: boolean;
}

export function defaultControls(): Controls {
  return { pitch: 0, roll: 0, yaw: 0, throttle: 0, throttles: [], flapLever: 0, spoiler: 0, brake: 0, parkingBrake: false, gearDown: true, trim: 0, mixture: 1, propLever: 1, tailhook: false };
}

// ---------------------------------------------------------------- sections
interface SectionCtl { kind: ControlKind; sign: number; tau: number; up: number; down: number; chord: number; part: string | null }

export interface Section {
  wing: string;
  part: string;
  pos: Vector3;      // quarter chord, body (datum)
  s: Vector3;        // span axis
  c: Vector3;        // chord axis (towards leading edge)
  n: Vector3;        // lift normal s × c
  chord: number;
  area: number;
  airfoil: Airfoil;
  K: number;         // induced-angle factor 1/(π e AR)
  ctl: SectionCtl[];
  isTail: boolean;
  vertical: boolean;
  side: number;      // -1 left, 0 centre, 1 right
  spanFrac: number;
  wash: { engine: number; factor: number; tdir: Vector3 }[];
  // per-step outputs (for debug overlay / sounds / structural loads)
  force: Vector3;
  alpha: number;
  stalled: number;
  cl: number;
  q: number;
  deflection: number;
  active: boolean;
}

export interface PartState { def: PartDef; attached: boolean; damage: number; detachedAt: number; bend: number }

export interface GearState {
  def: GearDef;
  compression: number;
  load: number;
  wheelSpeed: number;  // rad/s
  skid: number;        // 0..1 slide intensity
  brakeTemp: number;   // °C
  burst: boolean;
  broken: boolean;
  onGround: boolean;
  surface: Surface;
  contact: Vector3;    // world contact point
  steer: number;
}

export interface ContactProbe { part: string; pos: Vector3; force: number; vel: number; surface: Surface; active: boolean; world: Vector3 }

export interface ContactEvent { part: string; probe: number; normalSpeed: number; tangentSpeed: number; force: number; surface: Surface; point: Vector3 }

export interface Telemetry {
  tas: number; ias: number; mach: number; gs: number; alpha: number; beta: number;
  nz: number; ny: number; nx: number; agl: number; alt: number; vs: number;
  heading: number; pitch: number; bank: number; turnRate: number; slip: number;
  onGround: boolean; onWater?: boolean; stall: number; overspeed: boolean; fuel: number; fuelFlow: number;
  mass: number; cgPct: number; flap: number; gearPos: number; spoiler: number;
  rho: number; oat: number; windX: number; windZ: number; groundEffect: number; inWater: boolean;
}

export interface SimSnapshot {
  t: number; pos: V3; vel: V3; q: [number, number, number, number]; omega: V3;
  fuel: number[]; ice: number; flap: number; gearPos: number; spoiler: number;
  surfaces: number[]; engines: EngineSnapshot[];
  parts: { attached: boolean; damage: number; bend: number }[];
  gear: { compression: number; brakeTemp: number; burst: boolean; broken: boolean; wheelSpeed: number }[];
  payload: number[]; trim: number; controls: Controls;
}

// ---------------------------------------------------------------- helpers
const v3 = (a: V3) => new Vector3(a[0], a[1], a[2]);
const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const _t1 = new Vector3(), _t2 = new Vector3(), _t3 = new Vector3(), _t4 = new Vector3(), _t5 = new Vector3();
const _u = new Vector3(), _up = new Vector3(), _f = new Vector3(), _m = new Vector3(), _r = new Vector3();
const _q = new Quaternion(), _qi = new Quaternion();
const _coef: AeroCoeffs = { cl: 0, cd: 0, cm: 0, stalled: 0 };
const _g: GroundInfo = { h: 0, nx: 0, ny: 1, nz: 0, surface: 'grass', wet: 0, water: 0 };
const _wind = new Vector3();

export function mirrorName(base: string, side: number): string {
  return side < 0 ? `${base}_L` : side > 0 ? `${base}_R` : base;
}

/** Expand mirrored part definitions into left/right copies. */
export function expandParts(def: AircraftDef): PartDef[] {
  const out: PartDef[] = [];
  for (const p of def.parts) {
    if (!p.mirror) { out.push(p); continue; }
    for (const side of [-1, 1]) {
      const flip = (v: V3): V3 => [Math.abs(v[0]) * side, v[1], v[2]];
      out.push({
        ...p, mirror: false, id: mirrorName(p.id, side), name: `${p.name} ${side < 0 ? 'L' : 'R'}`,
        parent: p.parent && def.parts.find((q) => q.id === p.parent)?.mirror ? mirrorName(p.parent, side) : p.parent,
        com: flip(p.com), joint: flip(p.joint), contacts: p.contacts?.map(flip)
      });
    }
  }
  return out;
}

/** Build the aerodynamic sections for all lifting surfaces of an aircraft. */
export function buildSections(def: AircraftDef): Section[] {
  const out: Section[] = [];
  for (const w of def.wings) {
    const sides = w.mirror ? [1, -1] : [0];
    const totalArea = (w.mirror ? 2 : 1) * w.span * (w.rootChord + w.tipChord) * 0.5;
    const ar = w.vertical ? (2 * w.span * w.span) / (totalArea) : ((w.mirror ? 2 * w.span : w.span) ** 2) / totalArea;
    const K = 1 / (Math.PI * (w.oswald ?? 0.8) * ar);
    for (const side of sides) {
      const sx = side === 0 ? 1 : side;
      for (let i = 0; i < w.sections; i++) {
        const t0 = i / w.sections, t1 = (i + 1) / w.sections, tm = (t0 + t1) / 2;
        const ch = (t: number) => w.rootChord + (w.tipChord - w.rootChord) * t;
        const chord = (ch(t0) + ch(t1)) / 2;
        const area = chord * w.span / w.sections;
        const inc = w.incidence + w.twist * tm;
        let pos: Vector3, s: Vector3;
        const c = new Vector3(0, Math.sin(inc), -Math.cos(inc));
        if (w.vertical) {
          pos = new Vector3(w.root[0], w.root[1] + w.span * tm, w.root[2] + Math.tan(w.sweep) * w.span * tm);
          s = new Vector3(0, 1, 0);
          c.set(0, 0, -1);
        } else {
          const cd = Math.cos(w.dihedral), sd = Math.sin(w.dihedral);
          pos = new Vector3(w.root[0] + sx * cd * w.span * tm, w.root[1] + sd * w.span * tm, w.root[2] + Math.tan(w.sweep) * w.span * tm);
          if (side === -1) pos.x = -Math.abs(w.root[0]) - cd * w.span * tm;
          s = new Vector3(cd, side === -1 ? -sd : sd, 0);
        }
        const n = new Vector3().crossVectors(s, c).normalize();
        const partEntry = w.parts.find((p) => tm <= p.to) ?? w.parts[w.parts.length - 1];
        const ctl: SectionCtl[] = [];
        for (const cdef of w.controls) {
          if (tm < cdef.from || tm > cdef.to) continue;
          let sign = 1;
          if (cdef.kind === 'aileron' || cdef.kind === 'elevon') sign = side === -1 ? 1 : -1;
          ctl.push({ kind: cdef.kind, sign, tau: flapTau(cdef.chord), up: cdef.up, down: cdef.down, chord: cdef.chord, part: cdef.part ? mirrorName(cdef.part, w.mirror ? side : 0) : null });
        }
        out.push({
          wing: w.id, part: mirrorName(partEntry.part, w.mirror ? side : 0), pos, s, c, n, chord, area, airfoil: w.airfoil, K,
          ctl, isTail: !!w.isTail, vertical: !!w.vertical, side: w.mirror ? side : 0, spanFrac: tm, wash: [],
          force: new Vector3(), alpha: 0, stalled: 0, cl: 0, q: 0, deflection: 0, active: true
        });
      }
    }
  }
  // which sections sit in which propeller slipstream
  def.engines.forEach((e, ei) => {
    if (!e.prop) return;
    const R = e.prop.diameter / 2;
    const hub = v3(e.pos), axis = v3(e.axis).normalize();
    for (const s of out) {
      const d = _t1.copy(s.pos).sub(hub);
      const along = -d.dot(axis); // distance behind the disc
      if (along < 0) continue;
      const radial = _t2.copy(d).addScaledVector(axis, along);
      const rr = radial.length();
      if (rr > R * 1.15) continue;
      // slipstream contracts and develops: ~1.0·vi at the disc, ~2·vi far aft
      const develop = 1 + Math.min(1, along / (R * 2));
      let edge = 1 - clamp((rr - R * 0.85) / (R * 0.3), 0, 1);
      // a wing-mounted engine's slipstream is turned and mixed by the wing ahead of the tail
      if (s.isTail && Math.abs(e.pos[0]) > 1) edge *= 0.25;
      const tdir = new Vector3().crossVectors(axis, radial).normalize().multiplyScalar(e.prop.spin);
      s.wash.push({ engine: ei, factor: develop * edge, tdir });
    }
  });
  return out;
}

// ---------------------------------------------------------------- simulation
export interface AssistFlags { autoMixture: boolean; autoCoordination: boolean }

export class AircraftSim {
  readonly def: AircraftDef;
  env: Environment;
  t = 0;
  // state (world)
  pos = new Vector3();     // CG position
  vel = new Vector3();
  q = new Quaternion();    // body → world
  omega = new Vector3();   // body rates
  // configuration
  controls: Controls = defaultControls();
  flap = 0;
  gearPos = 1;
  /** injected system failures (failures menu / random failures) */
  sysFail = { gearJam: false, flapJam: false, trimRunaway: false, fuelLeak: false };
  spoiler = 0;
  surfaceDefl: number[] = [];
  fuel: number[];
  payload: number[];
  /** a float or hull is in the water this step */
  floatContact = false;
  private floatParts = new Set<string>();
  ice = 0;                 // kg of ice on the airframe
  // structure
  parts: PartState[];
  partIndex = new Map<string, PartState>();
  sections: Section[];
  engines: EngineState[];
  gear: GearState[];
  probes: ContactProbe[] = [];
  // mass
  mass = 0;
  cg = new Vector3();
  inertia = new Matrix3();
  invInertia = new Matrix3();
  private massDirty = true;
  private massTimer = 0;
  // derived
  atmo: AtmoState = atmosphere(0);
  tel: Telemetry;
  assists: AssistFlags = { autoMixture: true, autoCoordination: false };
  /** last net force/moment for debugging */
  netForce = new Vector3();
  netMoment = new Vector3();
  specific = new Vector3(); // specific force in body frame (accelerometer), m/s²
  private wingCL = 0;
  private downwash = 0;
  private wingSpanRef: number;
  private engineFeed: boolean[] = [];
  /** callbacks for the crash/damage system */
  onContact: ((e: ContactEvent) => void) | null = null;
  onGearLoad: ((g: GearState, load: number, sinkRate: number) => void) | null = null;
  structuralLoads = new Map<string, number>(); // part id → utilisation of joint strength (aero bending)
  /** optional external load (winch or tow cable): world force applied at a body point (datum coords), plus a body moment */
  ext: { on: boolean; force: Vector3; point: Vector3; moment: Vector3 } = { on: false, force: new Vector3(), point: new Vector3(), moment: new Vector3() };
  waterContact = 0;
  readonly emptyMass: number;
  private vAir = new Vector3();
  private hRotor = new Vector3();
  private Fw = new Vector3();
  private groundF = new Vector3();
  private groundM = new Vector3();

  constructor(def: AircraftDef, env: Environment) {
    this.def = def;
    this.env = env;
    const parts = expandParts(def);
    this.parts = parts.map((p) => ({ def: p, attached: true, damage: 0, detachedAt: -1, bend: 0 }));
    for (const p of this.parts) this.partIndex.set(p.def.id, p);
    this.emptyMass = parts.reduce((a, p) => a + p.mass, 0);
    this.sections = buildSections(def);
    this.surfaceDefl = this.sections.map(() => 0);
    this.engines = def.engines.map((e) => new EngineState(e));
    this.gear = def.gear.map((g) => ({ def: g, compression: 0, load: 0, wheelSpeed: 0, skid: 0, brakeTemp: 15, burst: false, broken: false, onGround: false, surface: 'asphalt' as Surface, contact: new Vector3(), steer: 0 }));
    for (const p of this.parts) for (const c of p.def.contacts ?? []) this.probes.push({ part: p.def.id, pos: v3(c), force: 0, vel: 0, surface: 'grass', active: false, world: new Vector3() });
    this.fuel = def.tanks.map((t) => t.capacity * 0.75);
    this.payload = def.stations.map((s) => s.default);
    for (const f of def.floats ?? []) this.floatParts.add(f.part);
    this.wingSpanRef = def.span;
    this.tel = {
      tas: 0, ias: 0, mach: 0, gs: 0, alpha: 0, beta: 0, nz: 1, ny: 0, nx: 0, agl: 0, alt: 0, vs: 0, heading: 0, pitch: 0, bank: 0, turnRate: 0, slip: 0,
      onGround: false, stall: 0, overspeed: false, fuel: 0, fuelFlow: 0, mass: 0, cgPct: 0, flap: 0, gearPos: 1, spoiler: 0, rho: 1.225, oat: 15, windX: 0, windZ: 0, groundEffect: 1, inWater: false
    };
    this.updateMass();
  }

  // ------------------------------------------------------------ mass properties
  invalidateMass(): void { this.massDirty = true; }

  updateMass(): void {
    const prevCg = this.cg.clone();
    let m = 0;
    const cg = new Vector3();
    const items: { m: number; p: Vector3; s: V3 }[] = [];
    for (const p of this.parts) if (p.attached) items.push({ m: p.def.mass, p: v3(p.def.com), s: p.def.size });
    this.def.tanks.forEach((t, i) => { const part = this.partIndex.get(t.part); if (part?.attached && this.fuel[i] > 0) items.push({ m: this.fuel[i], p: v3(t.pos), s: [0.5, 0.2, 0.5] }); });
    this.def.stations.forEach((s, i) => { if (this.payload[i] > 0) items.push({ m: this.payload[i], p: v3(s.pos), s: [0.5, 0.5, 0.5] }); });
    if (this.ice > 0) items.push({ m: this.ice, p: new Vector3(0, this.def.wings[0]?.root[1] ?? 0, this.def.wings[0]?.root[2] ?? 0), s: [this.def.span * 0.6, 0.1, 1] });
    for (const it of items) { m += it.m; cg.addScaledVector(it.p, it.m); }
    cg.multiplyScalar(1 / Math.max(m, 1e-6));
    let Ixx = 0, Iyy = 0, Izz = 0, Ixy = 0, Ixz = 0, Iyz = 0;
    for (const it of items) {
      const [a, b, c] = it.s;
      const dx = it.p.x - cg.x, dy = it.p.y - cg.y, dz = it.p.z - cg.z;
      Ixx += (it.m / 12) * (b * b + c * c) + it.m * (dy * dy + dz * dz);
      Iyy += (it.m / 12) * (a * a + c * c) + it.m * (dx * dx + dz * dz);
      Izz += (it.m / 12) * (a * a + b * b) + it.m * (dx * dx + dy * dy);
      Ixy -= it.m * dx * dy; Ixz -= it.m * dx * dz; Iyz -= it.m * dy * dz;
    }
    this.mass = m;
    this.inertia.set(Ixx, Ixy, Ixz, Ixy, Iyy, Iyz, Ixz, Iyz, Izz);
    this.invInertia.copy(this.inertia).invert();
    // keep the datum fixed in the world when the CG moves
    if (this.mass > 0 && prevCg.lengthSq() + cg.lengthSq() > 0 && !this.massDirtyInit) {
      _t1.copy(cg).sub(prevCg);
      this.vel.add(_t2.crossVectors(this.omega, _t1).applyQuaternion(this.q));
      this.pos.add(_t1.applyQuaternion(this.q));
    }
    this.massDirtyInit = false;
    this.cg.copy(cg);
    this.massDirty = false;
  }
  private massDirtyInit = true;

  // ------------------------------------------------------------ frames
  bodyToWorld(v: Vector3, out: Vector3): Vector3 { return out.copy(v).applyQuaternion(this.q); }
  worldToBody(v: Vector3, out: Vector3): Vector3 { _qi.copy(this.q).invert(); return out.copy(v).applyQuaternion(_qi); }
  /** world position of a body-frame (datum) point */
  pointToWorld(p: Vector3, out: Vector3): Vector3 { return out.copy(p).sub(this.cg).applyQuaternion(this.q).add(this.pos); }
  /** world velocity of a body-frame (datum) point */
  pointVelocity(p: Vector3, out: Vector3): Vector3 {
    _t5.copy(p).sub(this.cg);
    out.crossVectors(this.omega, _t5).applyQuaternion(this.q).add(this.vel);
    return out;
  }
  /** world position of the datum (origin of the 3D model) */
  datumWorld(out: Vector3): Vector3 { return out.copy(this.cg).negate().applyQuaternion(this.q).add(this.pos); }

  isAttached(part: string): boolean { return this.partIndex.get(part)?.attached ?? false; }

  // ------------------------------------------------------------ placement
  /** Place the aircraft at rest on the ground, datum above (x,z), nose toward heading (rad, 0 = north). */
  placeOnGround(x: number, z: number, heading: number): void {
    const gs = this.def.gear;
    const bottom = (g: GearDef) => new Vector3(g.attach[0], g.attach[1] - g.length + g.travel * 0.35 - g.radius, g.attach[2]);
    let pitch = 0;
    // wingtip skids/outriggers are not mains; a monowheel (glider) rests on its main wheel and tail wheel
    let mains = gs.filter((g) => g.side !== 0 && Math.abs(g.attach[0]) < 4), others = gs.filter((g) => g.side === 0);
    if (!mains.length && others.length >= 2) {
      others = [...others].sort((p, q) => Math.abs(p.attach[2] - this.cg.z) - Math.abs(q.attach[2] - this.cg.z));
      mains = [others[0]]; others = others.slice(1);
    }
    if (mains.length && others.length) {
      const bm = bottom(mains[0]), bo = bottom(others[0]);
      pitch = clamp(Math.atan((bm.y - bo.y) / (bm.z - bo.z)), -0.3, 0.3);
    }
    this.setAttitude(heading, pitch, 0);
    this.env.ground(x, z, _g);
    let lowest = Infinity;
    for (const g of gs) lowest = Math.min(lowest, bottom(g).applyQuaternion(this.q).y);
    if (!isFinite(lowest)) lowest = -1.5;
    // datum position, then CG = datum + R·cg
    this.pos.set(x, _g.h - lowest, z).add(_t1.copy(this.cg).applyQuaternion(this.q));
    this.vel.set(0, 0, 0);
    this.omega.set(0, 0, 0);
    this.gearPos = 1;
    this.controls.gearDown = true;
  }

  setAttitude(heading: number, pitch: number, bank: number): void {
    // heading 0 = north (-Z), positive clockwise seen from above (towards +X)
    const e = _q.setFromAxisAngle(_t1.set(0, 1, 0), -heading);
    const p = new Quaternion().setFromAxisAngle(_t2.set(1, 0, 0), pitch);
    const r = new Quaternion().setFromAxisAngle(_t3.set(0, 0, 1), -bank);
    this.q.copy(e).multiply(p).multiply(r);
  }

  /** Put the aircraft in flight at a given true airspeed, heading and altitude. */
  placeInAir(x: number, alt: number, z: number, heading: number, tas: number, pitch = 0.03): void {
    this.setAttitude(heading, pitch, 0);
    this.pos.set(x, alt, z);
    this.vel.set(0, 0, -tas).applyQuaternion(_q.setFromAxisAngle(_t1.set(0, 1, 0), -heading));
    this.omega.set(0, 0, 0);
    this.controls.gearDown = !this.def.gear.some((g) => g.retract);
    this.gearPos = this.controls.gearDown ? 1 : 0;
    atmosphere(alt, this.env.isaDev, this.atmo);
    for (const e of this.engines) {
      e.forceRunning(this.atmo);
      if (e.def.prop) e.omega = (e.def.prop.rpmMax * 0.85 * 2 * Math.PI) / 60;
      if (e.def.type !== 'piston') e.n1 = 0.85;
    }
  }

  startEngines(instant: boolean): void {
    atmosphere(this.pos.y, this.env.isaDev, this.atmo);
    for (const e of this.engines) {
      if (e.failed) continue;
      if (instant) { e.forceRunning(this.atmo); e.starter = false; }
      else e.starter = true;
    }
  }

  // ------------------------------------------------------------ main step
  step(dt: number): void {
    if (this.massDirty) this.updateMass();
    const d = this.def;
    const c = this.controls;
    this.t += dt;
    atmosphere(this.pos.y, this.env.isaDev, this.atmo);
    const atmo = this.atmo;
    const qInv = _qi.copy(this.q).invert();

    // ---- wind & airspeed
    this.env.wind(this.pos.x, this.pos.y, this.pos.z, this.t, _wind);
    const airVelBody = this.vAir.copy(this.vel).sub(_wind).applyQuaternion(qInv); // body velocity relative to air
    const tas = airVelBody.length();
    const mach = tas / atmo.a;

    // ---- actuators (a jammed system holds its position)
    const sf = this.sysFail;
    const flapTarget = d.flapDetents[clamp(Math.round(c.flapLever), 0, d.flapDetents.length - 1)] ?? 0;
    if (!sf.flapJam) this.flap += clamp(flapTarget - this.flap, -d.flapRate * dt, d.flapRate * dt);
    if (sf.trimRunaway) c.trim = clamp(c.trim + dt * 0.04, -1, 1);
    const hasRetract = d.gear.some((g) => g.retract);
    if (hasRetract) {
      const rate = dt / (d.gearRetractTime ?? 6);
      const onGround = this.gear.some((g) => g.onGround && g.load > 100);
      const target = c.gearDown || onGround ? 1 : 0;
      if (!sf.gearJam) this.gearPos += clamp(target - this.gearPos, -rate, rate);
    } else this.gearPos = 1;
    this.spoiler += clamp(c.spoiler - this.spoiler, -dt * 2, dt * 2);
    // structural failure of a control surface's actuator → surface floats at 0
    // control deflection commands per kind
    const cmd = (kind: ControlKind, sign: number): number => {
      switch (kind) {
        case 'aileron': return sign * c.roll;
        case 'elevator': return -(c.pitch + c.trim * 0.35);
        case 'rudder': return c.yaw;
        case 'flap': return this.flap;
        case 'elevon': return clamp(-(c.pitch + c.trim * 0.35) + sign * c.roll, -1, 1);
        case 'ruddervator': return -(c.pitch + c.trim * 0.35);
        default: return 0;
      }
    };
    // aerodynamic blow-back limits large deflections at high dynamic pressure
    const qDyn = 0.5 * atmo.rho * tas * tas;
    const blow = 1 / (1 + qDyn / 40000);

    // ---- ground effect (span-based, from height of wing above ground/water)
    this.env.ground(this.pos.x, this.pos.z, _g);
    const groundH = _g.h;
    const agl = this.pos.y - groundH;
    const hb = Math.max(0.05, agl) / this.wingSpanRef;
    const ge = ((16 * hb) ** 2) / (1 + (16 * hb) ** 2); // < 1 near the ground

    // ---- propeller induced velocities (from last step's thrust)
    for (const e of this.engines) {
      if (!e.def.prop) continue;
      const A = Math.PI * (e.def.prop.diameter / 2) ** 2;
      const axis = _t1.set(e.def.axis[0], e.def.axis[1], e.def.axis[2]);
      const Va = Math.max(0, -airVelBody.dot(axis) * -1); // forward speed along the thrust axis
      const T = Math.max(0, e.thrust);
      const vi = 0.5 * (-Va + Math.sqrt(Va * Va + (2 * T) / (atmo.rho * A)));
      e.vi += (vi - e.vi) * Math.min(1, dt * 12);
    }

    const F = _f.set(0, 0, 0); // body-frame force
    const M = _m.set(0, 0, 0); // body-frame moment about CG
    const omega = this.omega;
    const iceFrac = clamp(this.ice / (d.wingArea * 2.5), 0, 1);

    // ---- lifting surfaces
    let wingLift = 0, wingArea = 0, wingQA = 0;
    let maxStall = 0;
    for (let i = 0; i < this.sections.length; i++) {
      const s = this.sections[i];
      const part = this.partIndex.get(s.part)!;
      s.active = part.attached;
      if (!s.active) { s.force.set(0, 0, 0); continue; }
      _r.copy(s.pos).sub(this.cg);
      // local velocity of the section through the air (body frame)
      _u.crossVectors(omega, _r).add(airVelBody);
      for (const w of s.wash) {
        const e = this.engines[w.engine];
        const axis = _t1.set(e.def.axis[0], e.def.axis[1], e.def.axis[2]);
        _u.addScaledVector(axis, e.vi * w.factor);
        // slipstream swirl: tangential air motion ≈ torque / (ρ A V r)
        if (e.def.prop) {
          const R = e.def.prop.diameter / 2;
          const Vs = Math.max(8, tas + e.vi * 2);
          const vt = clamp(e.qAero / (atmo.rho * Math.PI * R * R * Vs * R * 0.7), -12, 12);
          _u.addScaledVector(w.tdir, -vt * w.factor * 0.35);
        }
      }
      // spanwise flow removed
      _up.copy(_u).addScaledVector(s.s, -_u.dot(s.s));
      const V = _up.length();
      if (V < 0.3) { s.force.set(0, 0, 0); s.q = 0; continue; }
      let alpha = Math.atan2(-_up.dot(s.n), _up.dot(s.c));
      if (s.isTail && !s.vertical) alpha -= this.downwash;
      // controls
      let dCl = 0, dClMax = 0, dAlphaStall = 0, spoil = 0, defl = 0;
      for (let k = 0; k < s.ctl.length; k++) {
        const ct = s.ctl[k];
        if (ct.part && !this.isAttached(ct.part)) continue;
        if (ct.kind === 'spoiler') { spoil = Math.max(spoil, this.spoiler); continue; }
        if (ct.kind === 'slat') { dAlphaStall += 0.12 * Math.min(1, this.flap * 2); dClMax += 0.35 * Math.min(1, this.flap * 2); continue; }
        const u = cmd(ct.kind, ct.sign);
        const lim = ct.kind === 'flap' ? 1 : blow;
        const target = (u >= 0 ? u * ct.down : u * ct.up) * lim;
        defl += target;
        const eff = 1 - 0.45 * clamp((Math.abs(target) - 0.25) / 0.5, 0, 1);
        const dc = s.airfoil.clAlpha * ct.tau * target * eff;
        dCl += dc;
        dClMax += ct.kind === 'flap' ? dc * 0.62 : dc * 0.5;
      }
      // smooth actuator response
      this.surfaceDefl[i] += (defl - this.surfaceDefl[i]) * Math.min(1, dt * 18);
      s.deflection = this.surfaceDefl[i];
      if (iceFrac > 0 && !s.vertical) dClMax -= s.airfoil.clMax * 0.35 * iceFrac;
      // induced angle (lifting-line approximation, ground effect via φ)
      const Kg = s.K * (s.vertical ? 1 : ge);
      const clLinear = s.airfoil.cl0 + dCl + s.airfoil.clAlpha * alpha;
      const ai = clamp(clLinear * Kg / (1 + s.airfoil.clAlpha * Kg), (s.airfoil.clMin + dClMax) * Kg, (s.airfoil.clMax + dClMax) * Kg);
      const localMach = V / atmo.a;
      airfoilCoeffs(s.airfoil, alpha - ai, dCl, dClMax, dAlphaStall, localMach, _coef);
      let cl = _coef.cl * (1 - 0.65 * spoil);
      let cd = _coef.cd + cl * cl * Kg + 0.09 * spoil + iceFrac * 0.025;
      const q = 0.5 * atmo.rho * V * V;
      s.alpha = alpha; s.stalled = _coef.stalled; s.cl = cl; s.q = q;
      if (!s.isTail && !s.vertical && s.spanFrac < 0.9) maxStall = Math.max(maxStall, _coef.stalled);
      // damage reduces effectiveness of the section
      const health = 1 - part.damage * 0.6;
      cl *= health; cd *= 1 + part.damage;
      // force directions
      const dragDir = _t2.copy(_up).multiplyScalar(-1 / V);
      const liftDir = _t3.crossVectors(dragDir, s.s).normalize();
      const fs = s.force.copy(liftDir).multiplyScalar(cl * q * s.area).addScaledVector(dragDir, cd * q * s.area);
      F.add(fs);
      M.add(_t1.crossVectors(_r, fs));
      M.addScaledVector(s.s, _coef.cm * q * s.area * s.chord);
      if (!s.isTail && !s.vertical) { wingLift += fs.dot(liftDir) ; wingArea += s.area; wingQA += q * s.area; }
    }
    // downwash at the tail (from mean wing CL), lagged by the transport time
    if (wingArea > 0 && wingQA > wingArea) {
      // CL on the wing's own (slipstream-blown) dynamic pressure, not free stream
      this.wingCL = wingLift / wingQA;
      const AR = (this.def.span * this.def.span) / this.def.wingArea;
      const eps = clamp((2 * this.wingCL) / (Math.PI * AR) * (0.5 + 0.5 * ge), -0.25, 0.25);
      this.downwash += (eps - this.downwash) * Math.min(1, dt * 8);
    }

    // ---- propellers & engines
    let fuelFlowTotal = 0;
    this.updateFeeds();
    const hRotor = this.hRotor.set(0, 0, 0);
    for (let ei = 0; ei < this.engines.length; ei++) {
      const e = this.engines[ei];
      const ed = e.def;
      const thrAxis = _t1.set(ed.axis[0], ed.axis[1], ed.axis[2]).normalize();
      const attached = this.isAttached(ed.part);
      const thr = c.throttles[ei] ?? c.throttle;
      e.throttle = thr;
      if (!this.assists.autoMixture) e.mixture = c.mixture;
      e.propLever = c.propLever;
      const axialTas = -airVelBody.dot(thrAxis) * -1;
      if (!attached) { e.running = false; e.thrust = 0; e.omega = 0; continue; }
      e.update(dt, atmo, Math.max(0, axialTas), mach, this.engineFeed[ei], this.assists.autoMixture);
      fuelFlowTotal += e.fuelFlow;
      if (ed.prop) {
        const propPart = this.partIndex.get(ed.part);
        const res = this.propellerForces(ei, airVelBody, atmo, F, M);
        e.qAero = res.torque;
        e.thrust = res.thrust;
        const p = ed.prop;
        // prop speed dynamics: I dΩ/dt = Q_engine - Q_aero
        const dOmega = ((e.shaftTorque - res.torque) / p.inertia) * dt;
        e.omega = Math.max(0, e.omega + dOmega);
        if (propPart && propPart.damage > 0.5) e.omega *= 0.9;
        // airframe reaction: blade forces (already in M) carry −Q_aero; the prop's angular
        // acceleration (Q_engine − Q_aero) is reacted by the airframe as well
        M.addScaledVector(thrAxis, (res.torque - e.shaftTorque) * p.spin);
        hRotor.addScaledVector(thrAxis, p.inertia * e.omega * p.spin);
      } else {
        // jet thrust at the nozzle
        const T = e.thrust;
        _t2.copy(thrAxis).multiplyScalar(T);
        F.add(_t2);
        _r.set(ed.pos[0], ed.pos[1], ed.pos[2]).sub(this.cg);
        M.add(_t3.crossVectors(_r, _t2));
      }
    }

    // ---- parasite drag of bodies (fuselage, nacelles, gear legs)
    for (const p of this.parts) {
      if (!p.attached || !p.def.dragArea) continue;
      let k = 1 + p.damage * 1.5;
      if (p.def.kind === 'gear') k *= this.gearPos;
      _r.set(p.def.com[0], p.def.com[1], p.def.com[2]).sub(this.cg);
      _u.crossVectors(omega, _r).add(airVelBody);
      const [ax, ay, az] = p.def.dragArea;
      const h = 0.5 * atmo.rho * k;
      _t2.set(-h * ax * _u.x * Math.abs(_u.x), -h * ay * _u.y * Math.abs(_u.y), -h * az * _u.z * Math.abs(_u.z));
      if (mach > 0.75) _t2.multiplyScalar(1 + 6 * Math.max(0, Math.min(mach, 1.2) - 0.8) ** 2 * 10 / (1 + 4 * Math.max(0, mach - 1.2)));
      F.add(_t2);
      M.add(_t3.crossVectors(_r, _t2));
    }

    // gravity (world) and total
    const Fw = this.Fw.copy(F).applyQuaternion(this.q);
    // specific aerodynamic+thrust force (before ground) for the accelerometer
    // ---- ground and water contact
    const groundF = this.groundF.set(0, 0, 0);
    const groundM = this.groundM.set(0, 0, 0);
    this.contactForces(dt, groundF, groundM);
    Fw.add(groundF);
    M.add(groundM);
    if (this.ext.on) {
      Fw.add(this.ext.force);
      _r.copy(this.ext.point).sub(this.cg);
      _t2.copy(this.ext.force).applyQuaternion(qInv);
      M.add(_t3.crossVectors(_r, _t2)).add(this.ext.moment);
    }

    this.netForce.copy(Fw);
    this.netMoment.copy(M);
    this.specific.copy(Fw).multiplyScalar(1 / this.mass).applyQuaternion(qInv);

    // ---- integrate (semi-implicit Euler)
    const accel = _t1.copy(Fw).multiplyScalar(1 / this.mass);
    accel.y -= G0;
    this.vel.addScaledVector(accel, dt);
    this.pos.addScaledVector(this.vel, dt);
    // angular: I ω̇ = M − ω × (Iω + H_rotor)
    const Iw = _t2.copy(omega).applyMatrix3(this.inertia).add(hRotor);
    const gyro = _t3.crossVectors(omega, Iw);
    const angAcc = _t4.copy(M).sub(gyro).applyMatrix3(this.invInertia);
    omega.addScaledVector(angAcc, dt);
    // numerical safety (a detached-part spin can get violent)
    const wmax = 40;
    if (omega.lengthSq() > wmax * wmax) omega.setLength(wmax);
    const ox = omega.x * dt * 0.5, oy = omega.y * dt * 0.5, oz = omega.z * dt * 0.5;
    const qq = this.q;
    const nx = qq.x + (qq.w * ox + qq.y * oz - qq.z * oy);
    const ny = qq.y + (qq.w * oy + qq.z * ox - qq.x * oz);
    const nz = qq.z + (qq.w * oz + qq.x * oy - qq.y * ox);
    const nw = qq.w - (qq.x * ox + qq.y * oy + qq.z * oz);
    qq.set(nx, ny, nz, nw).normalize();

    // ---- water bomber: scoop on the step, drop through the doors
    if (d.scooper) this.updateScooper(dt, tas);

    // ---- fuel burn & icing
    this.burnFuel(fuelFlowTotal, dt);
    const iceRate = this.env.icing(this.pos.x, this.pos.y, this.pos.z);
    if (iceRate > 0) { this.ice = Math.min(this.ice + iceRate * d.wingArea * dt * Math.min(1, tas / 50), d.wingArea * 4); this.massDirty = true; }
    else if (this.ice > 0 && atmo.T > 275) { this.ice = Math.max(0, this.ice - dt * 0.02 * d.wingArea); this.massDirty = true; }
    this.massTimer += dt;
    if (this.massTimer > 0.5) { this.massTimer = 0; this.massDirty = true; }

    // ---- structural loads (bending moments at wing/tail joints)
    this.computeStructuralLoads();
    this.updateTelemetry(airVelBody, tas, mach, agl, ge, maxStall, fuelFlowTotal);
  }

  private feedTimer = 0;
  private updateFeeds(): void {
    // each engine draws from any attached tank with fuel (cross-feed)
    const any = this.def.tanks.some((t, i) => this.fuel[i] > 0.01 && this.isAttached(t.part));
    this.engineFeed = this.engines.map(() => any);
    this.feedTimer++;
  }

  private burnFuel(flow: number, dt: number): void {
    let need = flow * dt;
    const n = this.fuel.length;
    // draw evenly from attached tanks; leaks from damaged wing tanks
    for (let i = 0; i < n; i++) {
      const part = this.partIndex.get(this.def.tanks[i].part);
      if (!part || !part.attached) { this.fuel[i] = 0; continue; }
      if (part.damage > 0.4) this.fuel[i] = Math.max(0, this.fuel[i] - dt * part.damage * 0.8);
      if (this.sysFail.fuelLeak && i === 0) this.fuel[i] = Math.max(0, this.fuel[i] - dt * Math.max(0.05, this.def.tanks[i].capacity / 2400));
    }
    for (let iter = 0; iter < 2 && need > 1e-9; iter++) {
      const live = this.fuel.map((f, i) => (f > 0 && this.isAttached(this.def.tanks[i].part) ? i : -1)).filter((i) => i >= 0);
      if (!live.length) break;
      const share = need / live.length;
      for (const i of live) { const take = Math.min(share, this.fuel[i]); this.fuel[i] -= take; need -= take; }
    }
  }

  /** Blade-element propeller: 4 azimuth stations × 4 radial stations per blade disc. */
  private propellerForces(ei: number, airVelBody: Vector3, atmo: AtmoState, F: Vector3, M: Vector3): { thrust: number; torque: number } {
    const e = this.engines[ei];
    const ed = e.def;
    const p = ed.prop!;
    const axis = _t1.set(ed.axis[0], ed.axis[1], ed.axis[2]).normalize();
    // disc basis
    const e1 = new Vector3(0, 1, 0);
    if (Math.abs(e1.dot(axis)) > 0.9) e1.set(1, 0, 0);
    e1.addScaledVector(axis, -e1.dot(axis)).normalize();
    const e2 = new Vector3().crossVectors(axis, e1);
    const hub = new Vector3(ed.pos[0], ed.pos[1], ed.pos[2]);
    const R = p.diameter / 2;
    const NA = 4, NR = 4;
    const bladeFactor = p.blades / NA;
    const propDamage = this.partIndex.get(ed.part)?.damage ?? 0;
    let thrust = 0, torque = 0;
    const radial = new Vector3(), tdir = new Vector3(), cvec = new Vector3(), nvec = new Vector3(), rel = new Vector3(), up = new Vector3(), pt = new Vector3(), fs = new Vector3(), arm = new Vector3();
    // geometric pitch from blade angle at 0.75R
    const pitchLen = 2 * Math.PI * 0.75 * R * Math.tan(e.beta);
    const blockage = 1; // spinner/cowl ignored
    for (let a = 0; a < NA; a++) {
      const psi = (a / NA) * Math.PI * 2 + 0.3;
      radial.copy(e1).multiplyScalar(Math.cos(psi)).addScaledVector(e2, Math.sin(psi));
      tdir.crossVectors(axis, radial).multiplyScalar(p.spin); // blade motion direction
      for (let j = 0; j < NR; j++) {
        const rf = 0.3 + (j + 0.5) * (0.7 / NR);
        const r = rf * R;
        const dr = (0.7 * R) / NR;
        const beta = Math.atan2(pitchLen, 2 * Math.PI * r);
        const chord = p.chord * (1.15 - 0.4 * rf) * (1 - propDamage * 0.7);
        pt.copy(hub).addScaledVector(radial, r);
        arm.copy(pt).sub(this.cg);
        // velocity of blade element relative to air (body frame)
        rel.crossVectors(this.omega, arm).add(airVelBody);
        rel.addScaledVector(axis, e.vi * blockage);
        rel.addScaledVector(tdir, e.omega * r);
        // spanwise (radial) flow removed
        up.copy(rel).addScaledVector(radial, -rel.dot(radial));
        const V = up.length();
        if (V < 0.5) continue;
        // chord direction: motion direction rotated by β towards the thrust axis
        cvec.copy(tdir).multiplyScalar(Math.cos(beta)).addScaledVector(axis, Math.sin(beta));
        nvec.copy(axis).multiplyScalar(Math.cos(beta)).addScaledVector(tdir, -Math.sin(beta));
        const alpha = Math.atan2(-up.dot(nvec), up.dot(cvec));
        airfoilCoeffs(p.airfoil, alpha, 0, 0, 0, V / atmo.a, _coef);
        // tip loss (Prandtl, simplified)
        const tip = rf > 0.85 ? 1 - (rf - 0.85) * 2.2 : 1;
        const q = 0.5 * atmo.rho * V * V * chord * dr * bladeFactor;
        const dragDir = _t2.copy(up).multiplyScalar(-1 / V);
        const liftDir = _t3.crossVectors(dragDir, radial).multiplyScalar(p.spin);
        // lift must point roughly along the thrust axis at small α
        if (liftDir.dot(nvec) < 0) liftDir.negate();
        fs.copy(liftDir).multiplyScalar(_coef.cl * q * tip).addScaledVector(dragDir, _coef.cd * q);
        F.add(fs);
        M.add(_t4.crossVectors(arm, fs));
        thrust += fs.dot(axis);
        // torque resisting rotation = −(r × F)·(spin·axis)
        torque -= _t4.crossVectors(radial, fs).dot(axis) * r * p.spin;
      }
    }
    return { thrust, torque };
  }

  // ------------------------------------------------------------ ground contact
  private contactForces(dt: number, Fw: Vector3, Mb: Vector3): void {
    const qInv = _qi.copy(this.q).invert();
    const c = this.controls;
    let inWater = 0;
    // ---- landing gear
    const groundSpeed = Math.hypot(this.vel.x, this.vel.z);
    for (const g of this.gear) {
      const gd = g.def;
      g.onGround = false; g.load = 0; g.skid = 0;
      const part = this.partIndex.get(gd.part);
      if (!part?.attached || g.broken || this.gearPos < 0.95) { g.compression = 0; continue; }
      // axle at full extension (body) → world
      const axleB = _t1.set(gd.attach[0], gd.attach[1] - gd.length, gd.attach[2]);
      const axleW = this.pointToWorld(axleB, _t2);
      this.env.ground(axleW.x, axleW.z, _g);
      const radius = g.burst ? gd.radius * 0.55 : gd.radius;
      const n = _t3.set(_g.nx, _g.ny, _g.nz);
      // penetration of the tyre bottom below the surface, measured along the normal
      const pen = _g.h + radius - axleW.y;
      g.surface = _g.surface;
      if (pen <= 0) { g.compression = 0; g.wheelSpeed *= 0.995; g.brakeTemp += (15 - g.brakeTemp) * dt * 0.01; continue; }
      const upB = _t4.set(0, 1, 0).applyQuaternion(this.q);
      const cosT = Math.max(0.3, upB.dot(n));
      let comp = pen / cosT;
      const vC = this.pointVelocity(axleB, _t5);
      const vn = vC.dot(n);
      let N: number;
      const sp = SURFACES[_g.surface];
      if (_g.surface === 'water') {
        inWater++;
        // wheels in water: some buoyancy, a lot of drag → nose-over when ditching with gear down
        N = Math.min(pen, radius * 2) * 3000 * (gd.radius * 2) - vn * 400;
        g.compression = 0;
        const drag = 900 * gd.radius * Math.min(pen / radius, 2);
        _u.copy(vC).addScaledVector(n, -vn);
        const fd = _u.multiplyScalar(-drag * _u.length());
        const contact = _t1.set(axleW.x, _g.h, axleW.z);
        this.applyWorldForce(contact, fd.addScaledVector(n, Math.max(0, N)), Fw, Mb);
        continue;
      }
      if (comp > gd.travel) {
        // bottomed out: rigid structure takes the load
        const over = comp - gd.travel;
        N = gd.k * gd.travel + gd.k * 12 * over - vn * gd.c * 3;
        comp = gd.travel;
      } else {
        N = gd.k * comp - vn * gd.c;
      }
      if (N < 0) N = 0;
      g.compression = comp;
      g.load = N;
      g.onGround = true;
      // tyre forces in the ground plane
      const steer = gd.steer ? clamp(c.yaw * gd.steer * (1 - 0.6 * Math.min(1, groundSpeed / 30)), -gd.steer, gd.steer) : 0;
      g.steer = steer;
      const fwd = _t4.set(Math.sin(steer), 0, -Math.cos(steer)).applyQuaternion(this.q);
      fwd.addScaledVector(n, -fwd.dot(n)).normalize();
      const lat = _up.crossVectors(fwd, n).normalize(); // points right
      const vLong = vC.dot(fwd), vLat = vC.dot(lat);
      let mu = sp.mu * (1 - 0.45 * _g.wet);
      // hydroplaning: standing water above ~9·√psi knots
      const vHydro = 9 * Math.sqrt(gd.tyrePsi) * 0.5144;
      if (_g.water > 0.3 && Math.abs(vLong) > vHydro) mu *= 0.12;
      if (gd.ski) mu = Math.min(mu, _g.surface === 'snow' || _g.surface === 'ice' ? 0.04 : 0.6);
      if (g.burst) mu *= 0.6;
      // brakes: left/right differential via rudder
      let brake = 0;
      if (gd.brake) {
        const b = c.parkingBrake ? 1 : c.brake;
        brake = clamp(b * (1 + gd.side * c.yaw * 0.7), 0, 1);
        const fade = g.brakeTemp > 450 ? clamp(1 - (g.brakeTemp - 450) / 500, 0.25, 1) : 1;
        brake *= fade;
      }
      const rolling = sp.roll * (gd.ski ? 0.4 : 1) * (g.burst ? 4 : 1);
      let fl = -N * (rolling + brake * mu * 0.95) * Math.tanh(vLong / 0.25);
      let fs = -N * mu * 1.05 * Math.tanh(vLat / 0.35);
      // friction circle
      const ft = Math.hypot(fl, fs), fmax = N * Math.max(mu, rolling);
      if (ft > fmax && ft > 0) { fl *= fmax / ft; fs *= fmax / ft; }
      // skid (sideways slide or locked wheel)
      const slideLat = Math.abs(vLat) > 1.5 ? clamp((Math.abs(vLat) - 1.5) / 4, 0, 1) : 0;
      const locked = brake > 0.85 && Math.abs(vLong) > 3 ? brake : 0;
      g.skid = Math.max(slideLat, locked * 0.8);
      // wheel spin (for sounds/smoke on touchdown)
      const targetSpin = vLong / radius;
      g.wheelSpeed += (targetSpin * (1 - locked) - g.wheelSpeed) * Math.min(1, dt * 25);
      // brake heat
      const brakeWork = Math.abs(brake * mu * N * vLong) * dt;
      g.brakeTemp += brakeWork / 18000 - (g.brakeTemp - 15) * dt * 0.004;
      if (g.brakeTemp > 900 && !g.burst) g.burst = true;
      const contact = _t1.copy(axleW).addScaledVector(n, -radius);
      _t5.copy(n).multiplyScalar(N).addScaledVector(fwd, fl).addScaledVector(lat, fs);
      this.applyWorldForce(contact, _t5, Fw, Mb);
      g.contact.copy(contact);
      if (this.onGearLoad) this.onGearLoad(g, N, -vn);
    }

    // ---- floats and flying-boat hulls: buoyancy, planing drag (with the hump), keel side force
    this.floatContact = false;
    for (const f of this.def.floats ?? []) {
      const part = this.partIndex.get(f.part);
      if (!part?.attached) continue;
      const N = 6;
      const L = Math.hypot(f.to[0] - f.from[0], f.to[1] - f.from[1], f.to[2] - f.from[2]);
      const hf = f.volume / Math.max(0.1, L * f.width * 0.75); // effective float depth
      for (let k = 0; k < N; k++) {
        const t = (k + 0.5) / N;
        const pb = _t1.set(f.from[0] + (f.to[0] - f.from[0]) * t, f.from[1] + (f.to[1] - f.from[1]) * t, f.from[2] + (f.to[2] - f.from[2]) * t);
        // the bow rises: forward samples sit a bit higher (rocker)
        if (t < 0.25) pb.y += (0.25 - t) * hf * 1.2;
        const pw = this.pointToWorld(pb, _t2);
        this.env.ground(pw.x, pw.z, _g);
        if (_g.surface !== 'water') continue;
        const depth = _g.h - pw.y;
        if (depth <= 0) continue;
        this.floatContact = true;
        inWater++;
        const sub = Math.min(depth / hf, 1.3);
        const vC = this.pointVelocity(pb, _t5);
        const vn = vC.y;
        // body axes in world
        const ax = _t4.set(0, 0, -1).applyQuaternion(this.q); ax.y = 0; ax.normalize();
        const vh = Math.hypot(vC.x, vC.z);
        const vAlong = vC.x * ax.x + vC.z * ax.z;
        const vSide = -vC.x * ax.z + vC.z * ax.x; // component across the keel (right of travel)
        const buoy = 1000 * G0 * (f.volume / N) * sub;
        // planing lift grows with speed and lets the float ride up on the step
        const plane = 0.5 * 1000 * vAlong * vAlong * (f.width * L / N) * 0.045 * Math.min(1, sub * 3);
        const Nn = Math.max(0, buoy + plane - vn * this.mass * 2.2 / N);
        // resistance: displacement hump around 8–12 m/s, then planing
        const hump = 0.05 + 0.16 * Math.exp(-(((Math.abs(vAlong) - 10) / 6) ** 2));
        const Dx = -Math.sign(vAlong) * (buoy * hump + 0.5 * 1000 * vAlong * vAlong * 0.0025 * (f.width * L / N) * Math.min(1, sub * 4));
        const Ds = -vSide * Math.abs(vSide) * 0.5 * 1000 * (L / N) * hf * sub * 1.1;
        const fw = _u.set(ax.x * Dx - ax.z * Ds, Nn, ax.z * Dx + ax.x * Ds);
        if (vh < 0.05) { fw.x = -vC.x * buoy * 0.5; fw.z = -vC.z * buoy * 0.5; }
        this.applyWorldForce(_t3.set(pw.x, _g.h, pw.z), fw, Fw, Mb);
        if (this.onContact && -vn > 0.5) this.onContact({ part: f.part, probe: -1, normalSpeed: -vn, tangentSpeed: vh, force: Nn, surface: 'water', point: pw });
      }
    }

    // ---- airframe contact probes (belly, wingtips, nose, tail, engines)
    for (let i = 0; i < this.probes.length; i++) {
      const pr = this.probes[i];
      pr.active = false; pr.force = 0;
      const part = this.partIndex.get(pr.part);
      if (!part || !part.attached) continue;
      const pw = this.pointToWorld(pr.pos, pr.world);
      this.env.ground(pw.x, pw.z, _g);
      // hull and float bottoms are handled by the float model on water
      if (_g.surface === 'water' && this.floatParts.has(pr.part)) continue;
      let pen = _g.h - pw.y;
      const n = _t3.set(_g.nx, _g.ny, _g.nz);
      if (this.env.obstacle) {
        const o = this.env.obstacle(pw.x, pw.y, pw.z, _obs);
        if (o && o.pen > pen) {
          pen = o.pen; n.set(o.nx, o.ny, o.nz);
          _g.surface = o.kind === 'wire' ? 'grass' : o.kind === 'ship' ? 'deck' : 'concrete';
        }
      }
      if (pen <= 0) continue;
      const vC = this.pointVelocity(pr.pos, _t5);
      const vn = vC.dot(n);
      pr.surface = _g.surface;
      pr.active = true;
      const sp = SURFACES[_g.surface];
      _u.copy(vC).addScaledVector(n, -vn); // tangential velocity
      const vt = _u.length();
      let N: number;
      let ft: number;
      if (_g.surface === 'water') {
        inWater++;
        // buoyancy of the submerged hull section + hydrodynamic drag (water slows hard)
        const vol = this.mass / 1000 / Math.max(1, this.probes.length) * 3.2;
        N = 1000 * G0 * vol * Math.min(1, pen / 0.8) - vn * this.mass * 0.6 / Math.max(1, this.probes.length) * (vn < 0 ? 3 : 1);
        ft = Math.min(pen, 1.2) * 600 * vt * (1 + part.def.size[0]);
      } else {
        const k = this.mass * 400;
        N = k * pen - vn * this.mass * 18;
        // grass and dirt let the part dig in: extra drag that rises with depth
        ft = N * sp.slide + sp.dig * Math.min(pen, 0.5) * this.mass * 8 * Math.min(vt, 20) / 20;
      }
      if (N < 0) N = 0;
      pr.force = N; pr.vel = vt;
      const fric = vt > 0.05 ? _u.multiplyScalar(-Math.min(ft, N * 2 + ft * (_g.surface === 'water' ? 1 : 0)) / vt) : _u.set(0, 0, 0);
      _t4.copy(n).multiplyScalar(N).add(fric);
      this.applyWorldForce(pw, _t4, Fw, Mb);
      if (this.onContact) this.onContact({ part: pr.part, probe: i, normalSpeed: -vn, tangentSpeed: vt, force: N, surface: _g.surface, point: pw });
    }
    this.waterContact = inWater;
    void qInv;
  }

  /** kg/s currently scooped (+) or dropped (−), for effects and sound */
  waterFlow = 0;
  private updateScooper(dt: number, tas: number): void {
    const d = this.def, c = this.controls;
    const i = d.stations.findIndex((s) => s.id === 'water');
    if (i < 0) return;
    const cap = Math.min(d.scooper!.capacity, d.stations[i].max);
    this.waterFlow = 0;
    if (c.scoop && this.waterContact > 0 && tas > 28 && this.payload[i] < cap) {
      // two probes fill ~6 t in about 12 s at 70–80 kt; the probes add drag
      const rate = 520 * Math.min(1, (tas - 28) / 10);
      const dm = Math.min(cap - this.payload[i], rate * dt);
      this.payload[i] += dm; this.waterFlow = dm / dt;
      const drag = rate * tas; // momentum taken from the water
      _t1.copy(this.vel).normalize().multiplyScalar(-drag * dt / this.mass);
      this.vel.add(_t1);
      this.massDirty = true;
    }
    if (c.drop && this.payload[i] > 0) {
      const dm = Math.min(this.payload[i], 2200 * dt);
      this.payload[i] -= dm; this.waterFlow = -dm / dt;
      this.massDirty = true;
    }
  }

  /** Apply a world-frame force at a world point: accumulates world force and body moment. */
  private applyWorldForce(point: Vector3, f: Vector3, Fw: Vector3, Mb: Vector3): void {
    Fw.add(f);
    const arm = _t2.copy(point).sub(this.pos);
    const mW = _r.crossVectors(arm, f);
    _q.copy(this.q).invert();
    Mb.add(mW.applyQuaternion(_q));
  }

  // ------------------------------------------------------------ structure
  private computeStructuralLoads(): void {
    // bending moment at each wing/tail part's root joint from aerodynamic loads outboard
    // of it, relieved by the inertia of that structure under the current load factor.
    this.structuralLoads.clear();
    const nz = this.specific.y / G0;
    for (const p of this.parts) {
      if (!p.attached || (p.def.kind !== 'wing' && p.def.kind !== 'tail')) continue;
      const j = _t1.set(p.def.joint[0], p.def.joint[1], p.def.joint[2]);
      let moment = 0;
      for (const s of this.sections) {
        if (!s.active) continue;
        if (!this.isOutboard(s.part, p.def.id)) continue;
        const arm = _t2.copy(s.pos).sub(j);
        moment += _t3.crossVectors(arm, s.force).length() * Math.sign(s.force.dot(s.n) || 1);
      }
      // inertial relief from the part's own mass and children
      let massOut = 0, armOut = 0;
      for (const q of this.parts) if (q.attached && this.isOutboard(q.def.id, p.def.id)) {
        massOut += q.def.mass;
        armOut += q.def.mass * Math.hypot(q.def.com[0] - j.x, q.def.com[1] - j.y);
      }
      moment -= nz * G0 * armOut;
      void massOut;
      this.structuralLoads.set(p.def.id, Math.abs(moment) / Math.max(1, p.def.strength));
    }
  }

  /** true if `part` is `root` or hangs from it */
  isOutboard(part: string, root: string): boolean {
    let p: string | null = part;
    let guard = 0;
    while (p && guard++ < 20) {
      if (p === root) return true;
      p = this.partIndex.get(p)?.def.parent ?? null;
    }
    return false;
  }

  // ------------------------------------------------------------ telemetry
  private updateTelemetry(airVelBody: Vector3, tas: number, mach: number, agl: number, ge: number, stall: number, ff: number): void {
    const t = this.tel;
    const d = this.def;
    t.tas = tas;
    t.ias = tasToCas(Math.max(0, -airVelBody.z), this.atmo);
    t.mach = mach;
    t.gs = Math.hypot(this.vel.x, this.vel.z);
    t.alpha = Math.atan2(-airVelBody.y, -airVelBody.z);
    t.beta = Math.asin(clamp(airVelBody.x / Math.max(tas, 0.1), -1, 1));
    t.nz = this.specific.y / G0; t.ny = this.specific.x / G0; t.nx = -this.specific.z / G0;
    // lowest gear height for AGL readout
    let low = Infinity;
    for (const g of d.gear) low = Math.min(low, g.attach[1] - g.length - g.radius);
    if (!isFinite(low)) low = -1;
    t.agl = agl + _t1.set(0, low - this.cg.y, 0).applyQuaternion(this.q).y;
    t.alt = this.pos.y;
    t.vs = this.vel.y;
    const fwd = _t1.set(0, 0, -1).applyQuaternion(this.q);
    const right = _t2.set(1, 0, 0).applyQuaternion(this.q);
    t.heading = (Math.atan2(fwd.x, -fwd.z) + Math.PI * 2) % (Math.PI * 2);
    t.pitch = Math.asin(clamp(fwd.y, -1, 1));
    t.bank = Math.atan2(-right.y, _t3.set(0, 1, 0).applyQuaternion(this.q).y);
    const wW = _t3.copy(this.omega).applyQuaternion(this.q);
    t.turnRate = -wW.y;
    t.slip = clamp(t.ny * 4, -1, 1);
    t.onGround = this.gear.some((g) => g.onGround) || this.probes.some((p) => p.active) || this.floatContact;
    t.onWater = this.floatContact;
    t.stall = stall;
    t.overspeed = t.ias > d.limits.vne * 0.5144 || (!!d.limits.mmo && mach > d.limits.mmo);
    t.fuel = this.fuel.reduce((a, b) => a + b, 0);
    t.fuelFlow = ff;
    t.mass = this.mass;
    const wing0 = d.wings[0];
    const lemac = wing0.root[2] - wing0.rootChord * 0.25 + Math.tan(wing0.sweep) * d.span * 0.2;
    t.cgPct = ((this.cg.z - lemac) / d.mac) * 100;
    t.flap = this.flap; t.gearPos = this.gearPos; t.spoiler = this.spoiler;
    t.rho = this.atmo.rho; t.oat = this.atmo.T - 273.15;
    t.windX = _wind.x; t.windZ = _wind.z;
    t.groundEffect = ge;
    t.inWater = this.waterContact > 0;
  }

  // ------------------------------------------------------------ snapshot (rewind/replay/save)
  snapshot(): SimSnapshot {
    return {
      t: this.t, pos: [this.pos.x, this.pos.y, this.pos.z], vel: [this.vel.x, this.vel.y, this.vel.z],
      q: [this.q.x, this.q.y, this.q.z, this.q.w], omega: [this.omega.x, this.omega.y, this.omega.z],
      fuel: [...this.fuel], ice: this.ice, flap: this.flap, gearPos: this.gearPos, spoiler: this.spoiler,
      surfaces: [...this.surfaceDefl], engines: this.engines.map((e) => e.snapshot()),
      parts: this.parts.map((p) => ({ attached: p.attached, damage: p.damage, bend: p.bend })),
      gear: this.gear.map((g) => ({ compression: g.compression, brakeTemp: g.brakeTemp, burst: g.burst, broken: g.broken, wheelSpeed: g.wheelSpeed })),
      payload: [...this.payload], trim: this.controls.trim, controls: { ...this.controls, throttles: [...this.controls.throttles] }
    };
  }

  restore(s: SimSnapshot): void {
    this.t = s.t;
    this.pos.set(...s.pos); this.vel.set(...s.vel); this.q.set(...s.q); this.omega.set(...s.omega);
    this.fuel = [...s.fuel]; this.ice = s.ice; this.flap = s.flap; this.gearPos = s.gearPos; this.spoiler = s.spoiler;
    this.surfaceDefl = [...s.surfaces];
    s.engines.forEach((e, i) => this.engines[i]?.restore(e));
    s.parts.forEach((p, i) => { const st = this.parts[i]; if (st) { st.attached = p.attached; st.damage = p.damage; st.bend = p.bend; } });
    s.gear.forEach((g, i) => { const st = this.gear[i]; if (st) Object.assign(st, g); });
    this.payload = [...s.payload];
    this.controls = { ...s.controls, throttles: [...s.controls.throttles] };
    // the CG is recomputed but the stored position already refers to it: suppress the datum shift
    this.massDirtyInit = true;
    this.updateMass();
  }

  /** Total mechanical energy (J) relative to sea level, for tests. */
  energy(): number {
    const ke = 0.5 * this.mass * this.vel.lengthSq();
    const Iw = _t1.copy(this.omega).applyMatrix3(this.inertia);
    const re = 0.5 * this.omega.dot(Iw);
    return ke + re + this.mass * G0 * this.pos.y;
  }

  isFinite(): boolean {
    return [this.pos.x, this.pos.y, this.pos.z, this.vel.x, this.vel.y, this.vel.z, this.q.x, this.q.y, this.q.z, this.q.w, this.omega.x, this.omega.y, this.omega.z].every(Number.isFinite);
  }
}
