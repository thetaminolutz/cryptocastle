// Structural damage and crash physics on top of AircraftSim. No rendering here.
// The aircraft is a graph of parts joined at joints with a strength (bending moment N·m
// for wings/tails, force N for everything else). Contact forces from the airframe
// probes, landing-gear loads, aerodynamic bending, G-load and flutter are compared
// with joint strengths; a failed joint detaches the part and everything outboard
// of it (the sim drops their lift, drag, mass, engines and probes). Impacts below
// failure dent parts, and damage worsens their aerodynamics. Engine and fuel
// damage can start fires and leaks. Explosions need both high energy and fuel.
import { Vector3 } from 'three';
import type { AircraftSim, ContactEvent, GearState, PartState } from './aircraft';

export type BreakCause = 'impact' | 'overload' | 'flutter' | 'gear' | 'fire' | 'overspeed' | 'collision';

export interface BreakEvent {
  part: string; name: string; cause: BreakCause; t: number;
  /** world position and velocity of the part when it broke off (for debris) */
  pos: Vector3; vel: Vector3; omega: Vector3;
  children: string[];
}

export interface ImpactEvent { part: string; point: Vector3; normalSpeed: number; tangentSpeed: number; force: number; utilisation: number; surface: string }

export interface CrashSummary {
  crashed: boolean;
  destroyed: boolean;
  cause: string;
  impactSpeed: number;     // m/s at first airframe impact
  impactVs: number;        // m/s (positive down)
  impactPitch: number; impactBank: number;
  peakG: number;           // peak cabin acceleration (g)
  partsLost: string[];
  fire: boolean;
  exploded: boolean;
  survivable: boolean;
  surface: string;
}

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const _v = new Vector3(), _v2 = new Vector3();

export class DamageModel {
  breaks: BreakEvent[] = [];
  onBreak: (e: BreakEvent) => void = () => {};
  onImpact: (e: ImpactEvent) => void = () => {};
  onExplosion: (pos: Vector3, energy: number) => void = () => {};
  onFireStart: (part: string) => void = () => {};
  /** gear touchdown with sink rate, for scores and tyre smoke */
  onTouchdown: (g: GearState, sinkRate: number) => void = () => {};
  enabled = true;
  /** physics stays identical; this only scales joint strengths (crash lab "fragile/sturdy") */
  strengthScale = 1;
  fireParts = new Set<string>();
  exploded = false;
  peakG = 0;
  firstImpact: { t: number; speed: number; vs: number; pitch: number; bank: number; surface: string; part: string } | null = null;
  private stepLoads = new Map<string, { load: number; point: Vector3; vn: number; vt: number; surface: string }>();
  private flutterTime = new Map<string, number>();
  private gearWasLoaded: boolean[] = [];
  private gSamples: number[] = [];
  private airborneSince = 0;

  constructor(public sim: AircraftSim) {
    sim.onContact = (e) => this.contact(e);
    sim.onGearLoad = (g, load, sink) => this.gearLoad(g, load, sink);
    this.gearWasLoaded = sim.gear.map(() => true);
  }

  /** callsign of the aircraft hit in a mid-air collision */
  collision: string | null = null;

  reset(): void {
    this.collision = null;
    this.breaks = []; this.fireParts.clear(); this.exploded = false; this.peakG = 0; this.firstImpact = null;
    this.stepLoads.clear(); this.flutterTime.clear(); this.gSamples = [];
    this.gearWasLoaded = this.sim.gear.map((g) => g.onGround);
  }

  // ------------------------------------------------------------ hooks (called during sim.step)
  private contact(e: ContactEvent): void {
    if (!this.enabled) return;
    const s = this.sim;
    const prev = this.stepLoads.get(e.part);
    // friction adds to the joint load (sliding parts are torn backwards)
    const load = e.force * (e.surface === 'water' ? 1 + e.tangentSpeed / 25 : 1.15);
    if (!prev || prev.load < load) {
      const bodyPoint = s.probes[e.probe]?.pos ?? _v.set(0, 0, 0);
      this.stepLoads.set(e.part, { load, point: (prev?.point ?? new Vector3()).copy(bodyPoint), vn: e.normalSpeed, vt: e.tangentSpeed, surface: e.surface });
    }
    if (!this.firstImpact && (e.probe >= 0 ? e.normalSpeed > 1.5 || e.tangentSpeed > 5 : e.normalSpeed > 3.5)) {
      const t = s.tel;
      this.firstImpact = { t: s.t, speed: s.vel.length(), vs: -s.vel.y, pitch: t.pitch, bank: t.bank, surface: e.surface, part: e.part };
    }
  }

  private gearLoad(g: GearState, load: number, sink: number): void {
    if (!this.enabled) return;
    const i = this.sim.gear.indexOf(g);
    if (i >= 0 && !this.gearWasLoaded[i]) {
      this.gearWasLoaded[i] = true;
      this.onTouchdown(g, sink);
    }
    if (g.broken) return;
    const part = this.sim.partIndex.get(g.def.part);
    if (!part || !part.attached) return;
    const strength = part.def.strength * this.strengthScale;
    // a leg fails when the sink rate at touchdown or the load exceeds its ultimate strength
    const sinkLimit = 4.3 * Math.sqrt(this.strengthScale);
    const u = Math.max(load / (strength * 3.2), sink / sinkLimit);
    if (u > 0.7) part.damage = Math.max(part.damage, clamp((u - 0.7) / 0.6, 0, 1));
    if (u > 1) {
      g.broken = true;
      this.detach(part, 'gear');
    }
  }

  // ------------------------------------------------------------ per step (call after sim.step)
  update(dt: number): void {
    const s = this.sim;
    if (!this.enabled) { this.stepLoads.clear(); return; }
    const t = s.tel;
    for (let i = 0; i < s.gear.length; i++) if (!s.gear[i].onGround) this.gearWasLoaded[i] = false;
    // cabin acceleration (smoothed over ~25 ms: what occupants feel)
    const g = s.specific.length() / 9.80665;
    this.gSamples.push(g);
    if (this.gSamples.length > 3) this.gSamples.shift();
    const gAvg = this.gSamples.reduce((a, b) => a + b, 0) / this.gSamples.length;
    if (gAvg > this.peakG && (this.firstImpact || !t.onGround)) this.peakG = gAvg;
    if (!t.onGround) this.airborneSince += dt; else this.airborneSince = 0;

    // ---- impact loads → dents and joint failures
    for (const [partId, l] of this.stepLoads) {
      const part = s.partIndex.get(partId);
      if (!part || !part.attached) continue;
      const u = this.jointUtilisation(part, l.load, l.point);
      // dents/damage below failure
      // impact dents (peak, not summed per step) plus wear while sliding along the ground
      const gl = l.load / Math.max(1, s.mass * 9.81);
      const dent = clamp(gl / 15, 0, 1) * clamp((l.vn - 1.5) / 8, 0, 1);
      if (dent > part.damage) part.damage = dent;
      if (l.vt > 2 && l.surface !== 'water') part.damage = clamp(part.damage + dt * (l.vt / 40) * clamp(gl, 0, 3) * 0.1, 0, 1);
      // a spinning propeller touching anything is wrecked almost instantly
      if (part.def.kind === 'prop') {
        const e = s.engines.find((en) => en.def.prop && (en.def.part === part.def.parent || s.isOutboard(part.def.id, en.def.part)));
        if (e && e.omega > 20) { part.damage = Math.min(1, part.damage + 0.25); e.damage = Math.min(1, e.damage + 0.1); }
      }
      const pw = s.pointToWorld(l.point, new Vector3());
      this.onImpact({ part: partId, point: pw, normalSpeed: l.vn, tangentSpeed: l.vt, force: l.load, utilisation: u.max, surface: l.surface });
      if (u.max > 1 && u.weakest) this.detach(u.weakest, 'impact');
      // engine fire from a hard engine impact
      if ((part.def.kind === 'engine' || part.def.kind === 'prop') && l.vn > 7 && !this.fireParts.has(part.def.id)) {
        const e = s.engines.find((en) => en.def.part === part.def.id || en.def.part === part.def.parent);
        if (e && (e.running || e.omega > 10) && Math.random() < clamp((l.vn - 7) / 10, 0, 0.8)) { e.fire = true; this.startFire(e.def.part); }
      }
      // explosion: very energetic impact of a fuel-carrying part
      if (!this.exploded && l.vn > 28 && this.fuelIn(part) > 20) {
        this.exploded = true;
        this.onExplosion(pw, 0.5 * s.mass * l.vn * l.vn);
        this.startFire(part.def.id);
      }
    }
    this.stepLoads.clear();

    // ---- aerodynamic overload (bending at wing/tail roots), G and flutter
    for (const [id, u] of s.structuralLoads) {
      if (u * (1 / this.strengthScale) > 1) {
        const p = s.partIndex.get(id);
        if (p?.attached) this.detach(p, 'overload');
      } else if (u / this.strengthScale > 0.75) {
        const p = s.partIndex.get(id);
        if (p) p.damage = Math.max(p.damage, (u / this.strengthScale - 0.75) * 0.8); // wrinkled skin, bent spar
      }
    }
    for (const p of s.parts) {
      if (!p.attached || !p.def.flutter) continue;
      const over = t.tas / p.def.flutter;
      if (over > 1) {
        const ft = (this.flutterTime.get(p.def.id) ?? 0) + dt * (over - 0.9) * 10;
        this.flutterTime.set(p.def.id, ft);
        p.damage = Math.min(1, p.damage + dt * (over - 1) * 2);
        if (ft > 1.5 + Math.random() * 6) this.detach(p, 'flutter');
      } else this.flutterTime.delete(p.def.id);
    }

    // ---- fire: burns the part, spreads to the engine fuel, can burn a wing off
    // water puts fires out
    if (s.waterContact > 2) { this.fireParts.clear(); for (const e of s.engines) e.fire = false; }
    for (const id of this.fireParts) {
      const p = s.partIndex.get(id);
      if (!p) continue;
      p.damage = Math.min(1, p.damage + dt * 0.01);
    }
    for (const e of s.engines) if (e.fire && !this.fireParts.has(e.def.part)) this.startFire(e.def.part);
    // a wing tank leaking near a hot engine or sparks on the ground catches fire
    for (let i = 0; i < s.def.tanks.length; i++) {
      const tank = s.def.tanks[i];
      const p = s.partIndex.get(tank.part);
      if (!p || this.fireParts.has(tank.part)) continue;
      if (p.damage > 0.5 && s.fuel[i] > 2 && t.onGround && t.gs > 15 && Math.random() < dt * 0.15) this.startFire(tank.part);
    }
  }

  private fuelIn(part: PartState): number {
    let f = 0;
    this.sim.def.tanks.forEach((tk, i) => { if (tk.part === part.def.id || this.sim.isOutboard(tk.part, part.def.id)) f += this.sim.fuel[i]; });
    return f;
  }

  private startFire(part: string): void {
    if (this.fireParts.has(part)) return;
    if (this.sim.waterContact > 0 || this.sim.tel.inWater) return; // nothing ignites while in the water
    this.fireParts.add(part);
    this.onFireStart(part);
  }

  /**
   * Utilisation of every joint between the contact part and the airframe root, for a
   * contact load at a body point: wings/tails see a bending moment, other joints a force.
   */
  jointUtilisation(part: PartState, load: number, point: Vector3): { max: number; weakest: PartState | null } {
    const s = this.sim;
    let max = 0;
    let weakest: PartState | null = null;
    let p: PartState | undefined = part;
    let guard = 0;
    while (p && p.def.parent && guard++ < 12) {
      const strength = p.def.strength * this.strengthScale * (1 - p.damage * 0.5);
      let u: number;
      if (p.def.kind === 'wing' || p.def.kind === 'tail') {
        const j = _v2.set(p.def.joint[0], p.def.joint[1], p.def.joint[2]);
        const arm = Math.hypot(point.x - j.x, point.z - j.z) + Math.abs(point.y - j.y) * 0.3;
        u = (load * arm) / strength;
      } else u = load / strength;
      // the first joint that is overloaded relative to the others fails
      if (u > max) { max = u; weakest = p; }
      p = s.partIndex.get(p.def.parent);
    }
    return { max, weakest };
  }

  /** Detach a part and everything attached to it. */
  detach(part: PartState, cause: BreakCause): void {
    const s = this.sim;
    if (!part.attached || !part.def.parent) return;
    const children: string[] = [];
    for (const q of s.parts) if (q.attached && s.isOutboard(q.def.id, part.def.id)) { q.attached = false; q.detachedAt = s.t; children.push(q.def.id); }
    // gear on lost parts
    for (const g of s.gear) if (children.includes(g.def.part)) g.broken = true;
    // engines on lost parts stop; their fuel lines may catch fire
    for (const e of s.engines) if (children.includes(e.def.part)) { e.running = false; e.failed = true; }
    // fuel in lost tanks spills (fire risk at speed)
    s.def.tanks.forEach((tk, i) => {
      if (!children.includes(tk.part)) return;
      if (s.fuel[i] > 5 && s.vel.length() > 25 && Math.random() < 0.35) this.startFire(part.def.parent!);
      s.fuel[i] = 0;
    });
    const com = _v.set(part.def.com[0], part.def.com[1], part.def.com[2]);
    const ev: BreakEvent = {
      part: part.def.id, name: part.def.name, cause, t: s.t,
      pos: s.pointToWorld(com, new Vector3()),
      vel: s.pointVelocity(com, new Vector3()),
      omega: s.omega.clone().applyQuaternion(s.q),
      children
    };
    s.updateMass();
    this.breaks.push(ev);
    this.onBreak(ev);
  }

  /** Is the aircraft crashed (airframe hit hard or lost a primary part)? */
  get crashed(): boolean {
    return this.collision !== null || this.breaks.some((b) => b.cause !== 'gear' || this.sim.parts.some((p) => !p.attached && p.def.kind !== 'gear')) ||
      (this.firstImpact !== null && (this.firstImpact.vs > 4 || this.peakG > 8));
  }

  summary(): CrashSummary {
    const s = this.sim;
    const lost = s.parts.filter((p) => !p.attached).map((p) => p.def.name);
    const fi = this.firstImpact;
    const cabin = s.parts.find((p) => !p.def.parent);
    const primaryLost = s.parts.filter((p) => !p.attached && (p.def.kind === 'wing' || p.def.kind === 'tail' || p.def.kind === 'fuselage' || p.def.kind === 'engine')).length;
    const destroyed = primaryLost >= 2 || (cabin?.damage ?? 0) > 0.9 || this.exploded;
    // occupant survivability: cabin deceleration and cabin integrity
    const survivable = this.peakG < 22 && (cabin?.damage ?? 0) < 0.85 && !this.exploded;
    let cause = 'Hard landing';
    const flutter = this.breaks.find((b) => b.cause === 'flutter');
    const overload = this.breaks.find((b) => b.cause === 'overload');
    if (this.collision) cause = `Mid-air collision with ${this.collision}`;
    else if (flutter) cause = `In-flight breakup: ${flutter.name} flutter above the design dive speed`;
    else if (overload) cause = `In-flight breakup: ${overload.name} overloaded (excessive G / speed)`;
    else if (fi) {
      const gearUp = s.def.gear.some((g) => g.retract) && s.gearPos < 0.5;
      if (fi.surface === 'water') cause = fi.vs < 3 && Math.abs(fi.bank) < 0.25 ? 'Ditching on water' : 'Collision with water';
      else if (gearUp && fi.vs < 3) cause = 'Gear-up landing';
      else if (fi.pitch < -0.35 || fi.vs > 10) cause = 'Steep descent into terrain (loss of control)';
      else if (Math.abs(fi.bank) > 0.4) cause = 'Wing struck the ground in a steep bank';
      else if (fi.vs < 2.5 && fi.speed > 20 && (fi.part === 'cabin' || fi.part.startsWith('wing'))) cause = 'Controlled flight into terrain';
      else if (fi.vs > 3) cause = 'Hard landing — gear and airframe overstressed';
    }
    return {
      crashed: this.crashed, destroyed, cause,
      impactSpeed: fi?.speed ?? 0, impactVs: fi?.vs ?? 0, impactPitch: fi?.pitch ?? 0, impactBank: fi?.bank ?? 0,
      peakG: this.peakG, partsLost: lost, fire: this.fireParts.size > 0, exploded: this.exploded, survivable,
      surface: fi?.surface ?? '-'
    };
  }
}
