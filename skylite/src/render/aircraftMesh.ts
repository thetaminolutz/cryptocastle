// Procedural 3D aircraft built from the same definition the physics uses: fuselage
// loft with glazing, airfoil-section wings and tails split per structural part,
// hinged control surfaces driven by the simulated deflections, spinning propellers,
// working gear legs and navigation lights. Every structural part is its own group so
// the crash system can bend it, detach it and throw it around as debris.
import * as THREE from 'three';
import type { AircraftDef, WingDef } from '../physics/types';
import { mirrorName, type AircraftSim } from '../physics/aircraft';

export type ColorRole = 0 | 1 | 2 | 3 | 4 | 5; // body, wing, tail, stripe, engine, dark trim
export interface Livery { body: string; wing: string; tail: string; stripe: string; engine: string; finish: 'matte' | 'gloss' | 'metallic' | 'chrome'; dirt: number; pattern?: 'none' | 'chevron' | 'split' | 'checker' | 'band'; registration?: string }

interface ControlMesh { pivot: THREE.Group; axis: THREE.Vector3; section: number }
interface PropMesh { group: THREE.Group; blades: THREE.Group; disc: THREE.Mesh; engine: number; angle: number }
interface GearMesh { strut: THREE.Mesh; wheel: THREE.Group; tyre: THREE.Mesh; index: number; steer: THREE.Group; attach: THREE.Vector3; angle: number; rest: THREE.Vector3 }

const tmpV = new THREE.Vector3();

function nacaThickness(x: number, t: number): number {
  return 5 * t * (0.2969 * Math.sqrt(Math.max(x, 0)) - 0.126 * x - 0.3516 * x * x + 0.2843 * x * x * x - 0.1036 * x * x * x * x);
}

class GeoBuilder {
  pos: number[] = []; idx: number[] = []; role: number[] = []; groups: { start: number; count: number; mat: number }[] = [];
  add(x: number, y: number, z: number, r: number): number { this.pos.push(x, y, z); this.role.push(r); return this.pos.length / 3 - 1; }
  tri(a: number, b: number, c: number, mat = 0): void {
    const g = this.groups[this.groups.length - 1];
    if (g && g.mat === mat && g.start + g.count === this.idx.length) g.count += 3;
    else this.groups.push({ start: this.idx.length, count: 3, mat });
    this.idx.push(a, b, c);
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(new Array(this.pos.length).fill(1), 3));
    g.setIndex(this.idx);
    for (const gr of this.groups) g.addGroup(gr.start, gr.count, gr.mat);
    g.computeVertexNormals();
    g.userData.role = Float32Array.from(this.role);
    return g;
  }
}

/** Wing span station geometry (matches buildSections in physics). */
function wingStation(w: WingDef, side: number, t: number) {
  const chord = w.rootChord + (w.tipChord - w.rootChord) * t;
  const inc = w.incidence + w.twist * t;
  if (w.vertical) {
    const qc = new THREE.Vector3(w.root[0], w.root[1] + w.span * t, w.root[2] + Math.tan(w.sweep) * w.span * t);
    return { qc, chord, c: new THREE.Vector3(0, 0, -1), n: new THREE.Vector3(-1, 0, 0), s: new THREE.Vector3(0, 1, 0) };
  }
  const cd = Math.cos(w.dihedral), sd = Math.sin(w.dihedral);
  const sx = side === 0 ? 1 : side;
  const qc = new THREE.Vector3(sx * (Math.abs(w.root[0]) + cd * w.span * t), w.root[1] + sd * w.span * t, w.root[2] + Math.tan(w.sweep) * w.span * t);
  if (side === 0) qc.x = w.root[0] + cd * w.span * t;
  const c = new THREE.Vector3(0, Math.sin(inc), -Math.cos(inc));
  const s = new THREE.Vector3(cd, side < 0 ? -sd : sd, 0);
  const n = new THREE.Vector3().crossVectors(s, c).normalize();
  return { qc, chord, c, n, s };
}

/** Loft of an airfoil between span fractions t0..t1 and chord fractions c0..c1. */
function wingLoft(gb: GeoBuilder, w: WingDef, side: number, t0: number, t1: number, c0: number, c1: number, role: number, origin?: THREE.Vector3): void {
  const NP = 9;
  const camber = w.airfoil.cl0 > 0.05 ? Math.min(0.04, w.airfoil.cl0 * 0.08) : 0;
  const ring: [number, number][] = [];
  for (let i = 0; i <= NP; i++) { const u = c0 + (c1 - c0) * (0.5 - 0.5 * Math.cos((Math.PI * i) / NP)); ring.push([u, 1]); }
  for (let i = NP - 1; i >= 1; i--) { const u = c0 + (c1 - c0) * (0.5 - 0.5 * Math.cos((Math.PI * i) / NP)); ring.push([u, -1]); }
  const R = ring.length;
  const stations = [t0, t1];
  const base: number[] = [];
  for (const t of stations) {
    const st = wingStation(w, side, t);
    base.push(gb.pos.length / 3);
    for (const [x, up] of ring) {
      const yt = nacaThickness(x, w.airfoil.thickness) * up;
      const yc = camber * (x < 0.4 ? (0.8 * x - x * x) / 0.16 : (0.2 + 0.8 * x - x * x) / 0.36) * 0.5;
      const p = st.qc.clone().addScaledVector(st.c, (0.25 - x) * st.chord).addScaledVector(st.n, (yt + yc) * st.chord);
      if (origin) p.sub(origin);
      gb.add(p.x, p.y, p.z, role);
    }
  }
  const flip = side < 0;
  for (let i = 0; i < R; i++) {
    const a = base[0] + i, b = base[0] + ((i + 1) % R), c = base[1] + ((i + 1) % R), d = base[1] + i;
    if (flip) { gb.tri(a, c, b); gb.tri(a, d, c); } else { gb.tri(a, b, c); gb.tri(a, c, d); }
  }
  // end caps (fans)
  for (const [k, b] of base.entries()) {
    for (let i = 1; i < R - 1; i++) {
      const rev = (k === 0) !== flip;
      if (rev) gb.tri(b, b + i, b + i + 1); else gb.tri(b, b + i + 1, b + i);
    }
  }
}

export class AircraftModel {
  root = new THREE.Group();
  partGroups = new Map<string, THREE.Group>();
  controls: ControlMesh[] = [];
  props: PropMesh[] = [];
  gears: GearMesh[] = [];
  paint: THREE.MeshStandardMaterial;
  glass: THREE.MeshStandardMaterial;
  metal: THREE.MeshStandardMaterial;
  rubber: THREE.MeshStandardMaterial;
  navLights: { mesh: THREE.Mesh; kind: 'red' | 'green' | 'white' | 'beacon' | 'strobe' }[] = [];
  landingLight: THREE.SpotLight | null = null;
  private geoms: THREE.BufferGeometry[] = [];
  livery: Livery;

  constructor(public def: AircraftDef, livery?: Livery, withLights = true) {
    this.livery = livery ?? { ...def.liveryBase, finish: 'gloss', dirt: 0.1, pattern: 'none' };
    this.paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.05 });
    this.glass = new THREE.MeshStandardMaterial({ color: 0x1a2632, roughness: 0.05, metalness: 0.6, transparent: true, opacity: 0.55, envMapIntensity: 1.5 });
    this.metal = new THREE.MeshStandardMaterial({ color: 0x8a8f96, roughness: 0.35, metalness: 0.8 });
    this.rubber = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9 });
    const parts = new Set<string>();
    for (const p of def.parts) { if (p.mirror) { parts.add(mirrorName(p.id, -1)); parts.add(mirrorName(p.id, 1)); } else parts.add(p.id); }
    for (const id of parts) { const g = new THREE.Group(); g.name = id; this.partGroups.set(id, g); this.root.add(g); }
    this.buildFuselage();
    this.buildWings();
    this.buildProps();
    this.buildGear();
    this.buildNacelles();
    this.buildFloats();
    this.buildNozzles();
    if (withLights) this.buildLights();
    this.applyLivery(this.livery);
    this.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  }

  private group(part: string): THREE.Group {
    return this.partGroups.get(part) ?? this.partGroups.values().next().value!;
  }

  private mesh(g: THREE.BufferGeometry, mats: THREE.Material | THREE.Material[], part: string): THREE.Mesh {
    this.geoms.push(g);
    const m = new THREE.Mesh(g, mats);
    this.group(part).add(m);
    return m;
  }

  private buildFuselage(): void {
    const v = this.def.visual;
    const SEG = 22;
    const st = v.stations;
    let k0 = 0;
    for (const range of v.parts) {
      // stations of this part: from k0 up to the station whose z ≥ range.to
      let k1 = k0;
      while (k1 < st.length - 1 && st[k1][0] < range.to - 1e-6) k1++;
      if (k1 === k0) continue;
      const gb = new GeoBuilder();
      const rows: number[] = [];
      for (let k = k0; k <= k1; k++) {
        const [z, hw, hh, yc] = st[k];
        rows.push(gb.pos.length / 3);
        for (let i = 0; i < SEG; i++) {
          const th = (i / SEG) * Math.PI * 2;
          const c = Math.cos(th), s = Math.sin(th);
          // slightly boxy superellipse
          const ex = 0.8;
          const x = hw * Math.sign(c) * Math.pow(Math.abs(c), ex), y = yc + hh * Math.sign(s) * Math.pow(Math.abs(s), ex);
          const stripe = v.stripe && s > v.stripe[0] && s < v.stripe[1] ? 3 : 0;
          gb.add(x, y, z, range.part === 'engine' && stripe === 0 ? 4 : stripe);
        }
      }
      const isGlass = (z: number, s: number, c: number) => {
        if (v.windshield && z > v.windshield[0] && z < v.windshield[1] && s > v.windshield[2] + (z - v.windshield[0]) / (v.windshield[1] - v.windshield[0]) * 0.25) return true;
        if (v.sideWindows && z > v.sideWindows[0] && z < v.sideWindows[1] && s > v.sideWindows[2] && s < v.sideWindows[3] && Math.abs(c) > 0.35) return true;
        if (v.cabinWindows) {
          const cw = v.cabinWindows;
          if (z > cw.z0 && z < cw.z1 && Math.abs(s - cw.s) < cw.size && ((z - cw.z0) % cw.pitch) < cw.size * 2.2) return true;
        }
        return false;
      };
      for (let r = 0; r < rows.length - 1; r++) {
        const zc = (st[k0 + r][0] + st[k0 + r + 1][0]) / 2;
        for (let i = 0; i < SEG; i++) {
          const a = rows[r] + i, b = rows[r] + ((i + 1) % SEG), c = rows[r + 1] + ((i + 1) % SEG), d = rows[r + 1] + i;
          const th = ((i + 0.5) / SEG) * Math.PI * 2;
          const mat = isGlass(zc, Math.sin(th), Math.cos(th)) ? 1 : 0;
          gb.tri(a, b, c, mat); gb.tri(a, c, d, mat);
        }
      }
      // caps at the very nose / tail
      const capAt = (row: number, front: boolean) => {
        const [z, , , yc] = st[k0 + row];
        const ci = gb.add(0, yc, z, 0);
        for (let i = 0; i < SEG; i++) {
          const a = rows[row] + i, b = rows[row] + ((i + 1) % SEG);
          if (front) gb.tri(ci, b, a); else gb.tri(ci, a, b);
        }
      };
      if (k0 === 0) capAt(0, true);
      if (k1 === st.length - 1) capAt(rows.length - 1, false);
      this.mesh(gb.build(), [this.paint, this.glass], range.part);
      k0 = k1;
    }
  }

  private buildWings(): void {
    const sim = { sections: [] as { wing: string; side: number; spanFrac: number; ctl: { kind: string }[] }[] };
    void sim;
    for (const w of this.def.wings) {
      const sides = w.mirror ? [1, -1] : [0];
      const role = w.color === 'tail' ? 2 : 1;
      for (const side of sides) {
        // span breakpoints: part boundaries and control edges
        const cuts = new Set<number>([0, 1]);
        for (const p of w.parts) cuts.add(Math.min(1, p.to));
        for (const c of w.controls) { if (c.kind === 'spoiler' || c.kind === 'slat') continue; cuts.add(c.from); cuts.add(Math.min(1, c.to)); }
        const ts = [...cuts].sort((a, b) => a - b);
        for (let i = 0; i < ts.length - 1; i++) {
          const t0 = ts[i], t1 = ts[i + 1];
          if (t1 - t0 < 1e-4) continue;
          const tm = (t0 + t1) / 2;
          const partEntry = w.parts.find((p) => tm <= p.to) ?? w.parts[w.parts.length - 1];
          const part = mirrorName(partEntry.part, w.mirror ? side : 0);
          const ctl = w.controls.find((c) => c.kind !== 'spoiler' && c.kind !== 'slat' && tm >= c.from && tm <= c.to);
          const gb = new GeoBuilder();
          wingLoft(gb, w, side, t0, t1, 0, ctl ? 1 - ctl.chord : 1, role);
          this.mesh(gb.build(), this.paint, part);
          if (ctl) {
            const h0 = wingStation(w, side, t0);
            const hinge = h0.qc.clone().addScaledVector(h0.c, (0.25 - (1 - ctl.chord)) * h0.chord);
            const cg = new GeoBuilder();
            wingLoft(cg, w, side, t0, t1, 1 - ctl.chord, 1, role === 1 ? 1 : 2, hinge);
            const pivot = new THREE.Group();
            pivot.position.copy(hinge);
            const ctlPart = ctl.part ? mirrorName(ctl.part, w.mirror ? side : 0) : part;
            this.group(ctlPart).add(pivot);
            const m = new THREE.Mesh(cg.build(), this.paint);
            this.geoms.push(m.geometry);
            pivot.add(m);
            this.controls.push({ pivot, axis: h0.s.clone().normalize(), section: this.findSection(w.id, w.mirror ? side : 0, tm, ctl.kind) });
          }
        }
      }
    }
  }

  private sectionMap: { wing: string; side: number; spanFrac: number; kinds: string[] }[] | null = null;
  private findSection(wing: string, side: number, tm: number, kind: string): number {
    if (!this.sectionMap) {
      // replicate the ordering of buildSections()
      const out: { wing: string; side: number; spanFrac: number; kinds: string[] }[] = [];
      for (const w of this.def.wings) {
        for (const sd of w.mirror ? [1, -1] : [0]) for (let i = 0; i < w.sections; i++) {
          const t = (i + 0.5) / w.sections;
          out.push({ wing: w.id, side: w.mirror ? sd : 0, spanFrac: t, kinds: w.controls.filter((c) => t >= c.from && t <= c.to).map((c) => c.kind) });
        }
      }
      this.sectionMap = out;
    }
    let best = -1, bd = Infinity;
    this.sectionMap.forEach((s, i) => {
      if (s.wing !== wing || s.side !== side || !s.kinds.includes(kind)) return;
      const d = Math.abs(s.spanFrac - tm);
      if (d < bd) { bd = d; best = i; }
    });
    return best;
  }

  private buildProps(): void {
    this.def.engines.forEach((e, ei) => {
      if (!e.prop) return;
      const p = e.prop;
      const R = p.diameter / 2;
      const group = new THREE.Group();
      group.position.set(e.pos[0], e.pos[1], e.pos[2]);
      // orient local -Z along the thrust axis
      const axis = new THREE.Vector3(...e.axis).normalize();
      group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), axis);
      const spinLen = this.def.visual.spinner ?? 0.3;
      const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.13 + R * 0.04, spinLen, 16).rotateX(-Math.PI / 2).translate(0, 0, -spinLen / 2 + 0.05), this.paint);
      this.geoms.push(spinner.geometry);
      this.setRole(spinner.geometry, 4);
      group.add(spinner);
      const blades = new THREE.Group();
      const bladeMat = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.6, metalness: 0.3 });
      for (let b = 0; b < p.blades; b++) {
        const bg = new THREE.BoxGeometry(p.chord, R * 0.95, 0.025).translate(0, R * 0.52, 0);
        const tip = new THREE.BoxGeometry(p.chord * 0.9, R * 0.08, 0.027).translate(0, R * 0.95, 0);
        const blade = new THREE.Group();
        const m = new THREE.Mesh(bg, bladeMat), t = new THREE.Mesh(tip, new THREE.MeshStandardMaterial({ color: 0xd8c020, roughness: 0.6 }));
        blade.add(m, t);
        blade.rotation.z = (b / p.blades) * Math.PI * 2;
        m.rotation.y = p.pitch * 0.8; t.rotation.y = p.pitch * 0.6;
        blades.add(blade);
      }
      group.add(blades);
      const disc = new THREE.Mesh(new THREE.CircleGeometry(R, 40), new THREE.MeshBasicMaterial({ color: 0x777777, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false }));
      disc.visible = false;
      group.add(disc);
      this.group(e.part).add(group);
      this.props.push({ group, blades, disc, engine: ei, angle: 0 });
    });
  }

  private buildNacelles(): void {
    for (const n of this.def.visual.nacelles ?? []) {
      const g = new THREE.CylinderGeometry(n.radius * 0.85, n.radius, n.length, 18, 1).rotateX(Math.PI / 2).translate(n.pos[0], n.pos[1], n.pos[2]);
      this.setRole(g, 4);
      this.mesh(g, this.paint, n.part);
    }
  }

  /** Pontoons and wingtip floats (hull "floats" on fuselage parts are the hull itself). */
  private buildFloats(): void {
    const kindOf = (part: string) => this.def.parts.find((p) => p.id === part.replace(/_[LR]$/, ''))?.kind;
    for (const f of this.def.floats ?? []) {
      if (kindOf(f.part) !== 'float') continue;
      const gb = new GeoBuilder();
      const N = 14, SEG = 14;
      const a = new THREE.Vector3(...f.from), b = new THREE.Vector3(...f.to);
      const h = f.width * 0.95;
      const rows: number[] = [];
      for (let k = 0; k <= N; k++) {
        const t = k / N;
        const p = a.clone().lerp(b, t);
        // plan form: pointed bow, step at 60 %, tapered stern
        const hw = (f.width / 2) * (t < 0.3 ? 0.25 + 0.75 * Math.sin((t / 0.3) * Math.PI / 2) : t < 0.6 ? 1 : 1 - 0.65 * ((t - 0.6) / 0.4));
        const rocker = t < 0.25 ? (1 - t / 0.25) ** 2 * h * 0.45 : t > 0.6 ? ((t - 0.6) / 0.4) * h * 0.25 : 0;
        const bot = p.y + rocker, top = p.y + h * (t < 0.15 ? 0.7 + 2 * t : 1) - (t > 0.85 ? (t - 0.85) * h * 1.5 : 0);
        rows.push(gb.pos.length / 3);
        for (let i = 0; i < SEG; i++) {
          const th = (i / SEG) * Math.PI * 2;
          const c = Math.cos(th), sn = Math.sin(th);
          const yc = (bot + top) / 2, hh = (top - bot) / 2;
          // V bottom, flat deck
          const y = sn < 0 ? yc + hh * sn * (1 - 0.35 * Math.abs(c)) : yc + hh * Math.pow(sn, 0.5);
          gb.add(p.x + hw * Math.sign(c) * Math.pow(Math.abs(c), 0.7), y, p.z, sn > 0.6 ? 3 : 0);
        }
      }
      for (let r = 0; r < N; r++) for (let i = 0; i < SEG; i++) {
        const i0 = rows[r] + i, i1 = rows[r] + ((i + 1) % SEG), j1 = rows[r + 1] + ((i + 1) % SEG), j0 = rows[r + 1] + i;
        gb.tri(i0, i1, j1); gb.tri(i0, j1, j0);
      }
      for (const [row, front] of [[0, true], [N, false]] as const) {
        const ctr = a.clone().lerp(b, row / N);
        const ci = gb.add(ctr.x, ctr.y + h * 0.5, ctr.z, 0);
        for (let i = 0; i < SEG; i++) { const i0 = rows[row] + i, i1 = rows[row] + ((i + 1) % SEG); if (front) gb.tri(ci, i1, i0); else gb.tri(ci, i0, i1); }
      }
      this.mesh(gb.build(), this.paint, f.part);
      // struts to the airframe (pontoons only, wingtip floats hang from a pylon)
      const strutTop = this.def.parts.find((p) => p.id === f.part.replace(/_[LR]$/, ''))?.joint ?? [0, 0, 0];
      for (const zf of [0.3, 0.62]) {
        const p0 = a.clone().lerp(b, zf); p0.y += h;
        const p1 = new THREE.Vector3(Math.sign(p0.x || 1) * Math.abs(strutTop[0]) * (Math.abs(p0.x) > 3 ? 1 : 0.5), strutTop[1], p0.z);
        if (Math.abs(p0.x) > 3) p1.set(p0.x, p0.y + 0.6, p0.z);
        const len = p0.distanceTo(p1);
        const g = new THREE.CylinderGeometry(0.035, 0.035, len, 6).translate(0, len / 2, 0);
        const m = new THREE.Mesh(g, this.metal);
        m.position.copy(p0); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), p1.clone().sub(p0).normalize());
        this.geoms.push(g);
        this.group(f.part).add(m);
      }
    }
  }

  /** Jet exhaust nozzle with an afterburner flame (scaled in update). */
  private flames: { mesh: THREE.Mesh; engine: number; mat: THREE.MeshBasicMaterial }[] = [];
  private buildNozzles(): void {
    this.def.engines.forEach((e, ei) => {
      if (e.type !== 'jet') return;
      const r = this.def.visual.nozzleRadius ?? 0.45;
      const nz = new THREE.CylinderGeometry(r * 0.85, r, r * 1.4, 16, 1, true).rotateX(Math.PI / 2).translate(e.pos[0], e.pos[1], e.pos[2] - r * 0.7);
      const nm = new THREE.Mesh(nz, new THREE.MeshStandardMaterial({ color: 0x3b3a38, roughness: 0.5, metalness: 0.9, side: THREE.DoubleSide }));
      this.geoms.push(nz);
      this.group(e.part).add(nm);
      if (!e.afterburner) return;
      const fg = new THREE.ConeGeometry(r * 0.8, r * 7, 16, 1, true).rotateX(-Math.PI / 2).translate(0, 0, r * 3.5);
      const mat = new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const fm = new THREE.Mesh(fg, mat);
      fm.position.set(e.pos[0], e.pos[1], e.pos[2]);
      fm.castShadow = false;
      this.geoms.push(fg);
      this.group(e.part).add(fm);
      this.flames.push({ mesh: fm, engine: ei, mat });
    });
  }

  private buildGear(): void {
    this.def.gear.forEach((gd, gi) => {
      const attach = new THREE.Vector3(...gd.attach);
      const steer = new THREE.Group();
      steer.position.copy(attach);
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.035 + gd.radius * 0.08, 0.04 + gd.radius * 0.08, 1, 8).translate(0, -0.5, 0), this.metal);
      this.geoms.push(strut.geometry);
      steer.add(strut);
      const wheel = new THREE.Group();
      const width = Math.max(0.08, gd.radius * 0.55);
      const tyre = new THREE.Mesh(new THREE.CylinderGeometry(gd.radius, gd.radius, width, 18).rotateZ(Math.PI / 2), this.rubber);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(gd.radius * 0.5, gd.radius * 0.5, width * 1.05, 12).rotateZ(Math.PI / 2), this.metal);
      this.geoms.push(tyre.geometry, hub.geometry);
      wheel.add(tyre, hub);
      if (gd.ski) {
        tyre.visible = false; hub.visible = false;
        const L = gd.radius * 6, W = Math.max(0.22, gd.radius * 0.9);
        const sk = new THREE.BoxGeometry(W, 0.05, L).translate(0, -gd.radius + 0.03, 0);
        // upturned tip
        const pa = sk.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i < pa.count; i++) if (pa.getZ(i) < 0) pa.setY(i, pa.getY(i) + 0.12);
        sk.computeVertexNormals();
        const skm = new THREE.Mesh(sk, this.metal);
        this.geoms.push(sk);
        const skiG = new THREE.Group(); skiG.add(skm);
        steer.add(skiG);
        (wheel as THREE.Group).userData.ski = skiG;
      }
      steer.add(wheel);
      if (this.def.visual.fairings && !gd.ski && gd.radius > 0.1) {
        const f = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10).scale(width * 0.9, gd.radius * 0.85, gd.radius * 1.9), this.paint);
        this.setRole(f.geometry, 0);
        f.position.y = 0.04;
        wheel.add(f);
        this.geoms.push(f.geometry);
      }
      this.group(gd.part).add(steer);
      this.gears.push({ strut, wheel, tyre, index: gi, steer, attach, angle: 0, rest: attach.clone() });
    });
  }

  private buildLights(): void {
    const mk = (color: number, pos: THREE.Vector3, part: string, kind: 'red' | 'green' | 'white' | 'beacon' | 'strobe') => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(kind === 'beacon' ? 0.06 : 0.045, 8, 6), new THREE.MeshBasicMaterial({ color, toneMapped: false }));
      m.position.copy(pos);
      this.group(part).add(m);
      this.navLights.push({ mesh: m, kind });
    };
    const w = this.def.wings[0];
    if (w.mirror) {
      for (const side of [-1, 1]) {
        const st = wingStation(w, side, 1);
        const p = st.qc.clone().addScaledVector(st.s, side * 0.05);
        const partEntry = w.parts[w.parts.length - 1];
        mk(side < 0 ? 0xff2020 : 0x20ff40, p, mirrorName(partEntry.part, side), side < 0 ? 'red' : 'green');
        mk(0xffffff, p.clone().add(new THREE.Vector3(0, 0, 0.1)), mirrorName(partEntry.part, side), 'strobe');
      }
    }
    const last = this.def.visual.stations[this.def.visual.stations.length - 1];
    mk(0xffffff, new THREE.Vector3(0, last[3], last[0] + 0.05), this.def.visual.parts[this.def.visual.parts.length - 1].part, 'white');
    const fin = this.def.wings.find((x) => x.vertical);
    if (fin) {
      const st = wingStation(fin, 0, 1);
      mk(0xff3010, st.qc.clone().add(new THREE.Vector3(0, 0.04, 0)), fin.parts[0].part, 'beacon');
    }
  }

  /** Optional landing light (a real spotlight; only on High/Ultra). */
  enableLandingLight(on: boolean): void {
    if (on && !this.landingLight) {
      const l = new THREE.SpotLight(0xfff4e0, 0, 600, 0.32, 0.5, 1.2);
      const w = this.def.wings[0];
      const st = wingStation(w, w.mirror ? -1 : 0, 0.3);
      l.position.copy(st.qc).add(new THREE.Vector3(0, -0.05, -0.3));
      l.target.position.copy(l.position).add(new THREE.Vector3(0, -0.12, -1));
      const part = this.def.parts.find((p) => p.kind === 'fuselage')!.id;
      this.group(part).add(l, l.target);
      this.landingLight = l;
    } else if (!on && this.landingLight) {
      this.landingLight.removeFromParent();
      this.landingLight.dispose();
      this.landingLight = null;
    }
  }

  private setRole(g: THREE.BufferGeometry, role: number): void {
    const n = g.getAttribute('position').count;
    g.userData.role = new Float32Array(n).fill(role);
    if (!g.getAttribute('color')) g.setAttribute('color', new THREE.Float32BufferAttribute(new Array(n * 3).fill(1), 3));
  }

  /** Re-colour every painted vertex from the livery and set the finish. */
  applyLivery(l: Livery): void {
    this.livery = l;
    const cols = [l.body, l.wing, l.tail, l.stripe, l.engine, '#2a2d31'].map((c) => new THREE.Color(c));
    const dirt = new THREE.Color(0.32, 0.27, 0.2);
    const tmpC = new THREE.Color();
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const g = m.geometry;
      const role = g.userData.role as Float32Array | undefined;
      if (!role) return;
      const col = g.getAttribute('color') as THREE.BufferAttribute;
      const pos = g.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < role.length; i++) {
        let r = role[i];
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        // patterns on the body
        if (r === 0 && l.pattern && l.pattern !== 'none') {
          if (l.pattern === 'chevron' && Math.abs(Math.abs(x) * 0.6 + z * 0.25 - 0.4) < 0.18) r = 3;
          else if (l.pattern === 'split' && y < (this.def.visual.stations[3]?.[3] ?? 0)) r = 3;
          else if (l.pattern === 'checker' && z > 1.5 && (Math.floor(z * 2) + Math.floor(y * 4 + 10) + Math.floor(Math.abs(x) * 4)) % 2 === 0) r = 3;
          else if (l.pattern === 'band' && Math.abs(z - 0.6) < 0.35) r = 3;
        }
        if ((r === 1 || r === 2) && l.pattern === 'checker' && Math.abs(x) > 0.85 * (this.def.span / 2)) r = 3;
        tmpC.copy(cols[r]);
        // dirt: streaks along the belly and behind the engine
        if (l.dirt > 0) {
          const streak = Math.max(0, -y + 0.1) * 0.6 + (r === 4 ? 0.2 : 0);
          tmpC.lerp(dirt, Math.min(0.6, l.dirt * streak * (0.6 + 0.4 * Math.sin(z * 7 + x * 3))));
        }
        col.setXYZ(i, tmpC.r, tmpC.g, tmpC.b);
      }
      col.needsUpdate = true;
    });
    const f = l.finish;
    this.paint.roughness = f === 'matte' ? 0.8 : f === 'gloss' ? 0.28 : f === 'metallic' ? 0.32 : 0.08;
    this.paint.metalness = f === 'matte' ? 0 : f === 'gloss' ? 0.05 : f === 'metallic' ? 0.6 : 1.0;
    this.paint.roughness += l.dirt * 0.3;
    this.paint.needsUpdate = true;
  }

  /** Gear extended and uncompressed, for static display (hangar). */
  restPose(): void {
    for (const g of this.gears) {
      const gd = this.def.gear[g.index];
      g.strut.scale.set(1, Math.max(0.05, gd.length - gd.radius * 0.3), 1);
      g.wheel.position.set(0, -gd.length, 0);
      const ski = g.wheel.userData.ski as THREE.Group | undefined;
      if (ski) ski.position.y = -gd.length;
    }
  }

  /** Registration letters on both sides of the rear fuselage (a canvas decal). */
  private regMeshes: THREE.Mesh[] = [];
  setRegistration(text: string): void {
    for (const m of this.regMeshes) { m.parent?.remove(m); m.geometry.dispose(); const mat = m.material as THREE.MeshStandardMaterial; mat.map?.dispose(); mat.dispose(); }
    this.regMeshes = [];
    if (!text || typeof document === 'undefined') return;
    const st = this.def.visual.stations;
    const z0 = st[0][0], z1 = st[st.length - 1][0];
    const zt = z0 + (z1 - z0) * 0.72;
    let k = 0; while (k < st.length - 2 && st[k + 1][0] < zt) k++;
    const f = Math.min(1, Math.max(0, (zt - st[k][0]) / Math.max(1e-3, st[k + 1][0] - st[k][0])));
    const hw = st[k][1] + (st[k + 1][1] - st[k][1]) * f, hh = st[k][2] + (st[k + 1][2] - st[k][2]) * f, yc = st[k][3] + (st[k + 1][3] - st[k][3]) * f;
    if (hw < 0.12) return;
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 128;
    const g = cv.getContext('2d');
    if (!g) return;
    g.clearRect(0, 0, 512, 128);
    const dark = new THREE.Color(this.livery.body).getHSL({ h: 0, s: 0, l: 0 }).l > 0.5;
    g.fillStyle = dark ? '#1a1c20' : '#f2f2f2';
    g.font = 'bold 96px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, 256, 68, 500);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const h = Math.min(hh * 0.55, 1.6), w = h * 4;
    const part = this.def.visual.parts.find((p) => zt <= p.to)?.part ?? this.def.visual.parts[0].part;
    for (const side of [1, -1]) {
      const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
      m.position.set(side * hw * 1.02, yc, zt);
      m.rotation.y = side * Math.PI / 2;
      m.castShadow = false;
      this.group(part).add(m);
      this.regMeshes.push(m);
    }
  }

  /**
   * Pose the model from the simulation.
   * @param renderPos datum position in render space
   */
  update(sim: AircraftSim, renderPos: THREE.Vector3, quat: THREE.Quaternion, dt: number, night: number, time: number, cockpitView: boolean): void {
    this.root.position.copy(renderPos);
    this.root.quaternion.copy(quat);
    // control surfaces
    for (const c of this.controls) {
      const d = c.section >= 0 ? sim.surfaceDefl[c.section] ?? 0 : 0;
      c.pivot.quaternion.setFromAxisAngle(c.axis, d);
    }
    // propellers
    for (const p of this.props) {
      const e = sim.engines[p.engine];
      const spin = e.def.prop!.spin;
      p.angle += e.omega * dt * spin;
      p.blades.rotation.z = -p.angle;
      const fast = e.omega > 55; // ~525 rpm
      p.disc.visible = fast;
      for (const b of p.blades.children) b.visible = !fast || (cockpitView && false);
      if (fast) {
        // a faint, stroboscopic blade ghost keeps a sense of rotation
        (p.disc.material as THREE.MeshBasicMaterial).opacity = 0.08 + 0.05 * Math.min(1, e.omega / 200);
        p.blades.children.forEach((b) => (b.visible = false));
      }
    }
    // gear
    for (const g of this.gears) {
      const st = sim.gear[g.index];
      const gd = st.def;
      const extend = sim.gearPos;
      const len = gd.length - st.compression;
      g.strut.scale.set(1, Math.max(0.05, len - gd.radius * 0.3), 1);
      g.wheel.position.set(0, -len, 0);
      g.angle += st.wheelSpeed * dt;
      g.tyre.rotation.x = -g.angle;
      g.steer.rotation.y = -st.steer;
      // retraction: swing the leg up into the wing/fuselage
      const ret = 1 - extend;
      g.steer.rotation.x = gd.side === 0 ? -ret * 1.6 : 0;
      g.steer.rotation.z = gd.side !== 0 ? gd.side * ret * 1.55 : 0;
      g.steer.visible = !st.broken && extend > 0.02;
      const ski = g.wheel.userData.ski as THREE.Group | undefined;
      if (ski) ski.position.y = -len;
    }
    for (const f of this.flames) {
      const e = sim.engines[f.engine];
      const ab = e.afterburning ? 1 : 0;
      const k = ab * (0.85 + 0.15 * Math.sin(time * 53 + f.engine));
      f.mat.opacity = 0.75 * k;
      f.mesh.visible = k > 0.01;
      f.mesh.scale.set(1, 1, 0.6 + 0.5 * k);
    }
    // lights
    for (const l of this.navLights) {
      let on = night > 0.15 || l.kind === 'beacon';
      if (l.kind === 'beacon') on = Math.sin(time * 7) > 0.7;
      if (l.kind === 'strobe') on = (time % 1.2) < 0.06;
      l.mesh.visible = on;
    }
    if (this.landingLight) this.landingLight.intensity = night > 0.2 ? 60 : 0;
  }

  dispose(): void {
    this.setRegistration('');
    for (const g of this.geoms) g.dispose();
    this.paint.dispose(); this.glass.dispose(); this.metal.dispose(); this.rubber.dispose();
    this.root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); } });
  }
}

export { tmpV };
