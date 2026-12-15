// Crash debris: parts that broke off become Rapier rigid bodies that tumble, bounce,
// slide and come to rest on the terrain (or float/sink in water). The ground under the
// crash site is a Rapier trimesh sampled from the same height function the flight
// physics uses. Rapier runs in coordinates relative to an anchor point (float32 safety).
import * as THREE from 'three';
import type RAPIER_T from '@dimforge/rapier3d-compat';
import type { AircraftModel } from './aircraftMesh';
import type { AircraftSim } from '../physics/aircraft';
import type { BreakEvent } from '../physics/damage';

type R = typeof RAPIER_T;
let rapier: R | null = null;
let loading: Promise<R> | null = null;

/** Load the physics engine once (embedded WASM, works offline). */
export function loadRapier(): Promise<R> {
  if (rapier) return Promise.resolve(rapier);
  if (!loading) loading = import('@dimforge/rapier3d-compat').then(async (m) => { await m.default.init(); rapier = m.default; return rapier; });
  return loading;
}

export interface DebrisPiece {
  id: number;
  parts: string[];
  body: RAPIER_T.RigidBody;
  obj: THREE.Group;        // render-space transform
  inner: THREE.Group;      // part groups, offset by −com
  half: THREE.Vector3;
  mass: number;
  bornAt: number;
  lastHit: number;
}

const GRID = 64, CELL = 4; // 256 m ground patch

export class DebrisSystem {
  pieces: DebrisPiece[] = [];
  private world: RAPIER_T.World | null = null;
  private anchor = new THREE.Vector3();
  private groundCollider: RAPIER_T.Collider | null = null;
  private groundCentre = new THREE.Vector3(1e12, 0, 0);
  private acc = 0;
  private nextId = 1;
  private homes = new Map<string, THREE.Object3D>(); // original parent of each part group
  /** impact callback: world position, speed (for dust/sparks/sounds) */
  onHit: (p: THREE.Vector3, speed: number, piece: DebrisPiece) => void = () => {};

  constructor(private scene: THREE.Scene, private model: AircraftModel, private groundAt: (x: number, z: number) => number, private waterAt: (x: number, z: number) => number) {
    for (const [id, g] of model.partGroups) this.homes.set(id, g.parent ?? model.root);
  }

  get ready(): boolean { return rapier !== null; }

  private ensureWorld(at: THREE.Vector3): void {
    if (!rapier) return;
    if (!this.world) {
      this.anchor.set(Math.round(at.x), 0, Math.round(at.z));
      this.world = new rapier.World({ x: 0, y: -9.81, z: 0 });
    }
    // (re)build the ground patch when debris leaves it
    if (Math.abs(at.x - this.groundCentre.x) > GRID * CELL * 0.3 || Math.abs(at.z - this.groundCentre.z) > GRID * CELL * 0.3) this.buildGround(at);
  }

  private buildGround(at: THREE.Vector3): void {
    if (!rapier || !this.world) return;
    if (this.groundCollider) this.world.removeCollider(this.groundCollider, false);
    const cx = Math.round(at.x / CELL) * CELL, cz = Math.round(at.z / CELL) * CELL;
    this.groundCentre.set(cx, 0, cz);
    const n = GRID + 1;
    const v = new Float32Array(n * n * 3);
    const x0 = cx - (GRID * CELL) / 2, z0 = cz - (GRID * CELL) / 2;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = x0 + i * CELL, z = z0 + j * CELL;
      const k = (j * n + i) * 3;
      v[k] = x - this.anchor.x; v[k + 1] = this.groundAt(x, z) - this.anchor.y; v[k + 2] = z - this.anchor.z;
    }
    const idx = new Uint32Array(GRID * GRID * 6);
    let o = 0;
    for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
      const a = j * n + i, b = a + 1, c = a + n + 1, d = a + n;
      idx[o++] = a; idx[o++] = d; idx[o++] = c; idx[o++] = a; idx[o++] = c; idx[o++] = b;
    }
    this.groundCollider = this.world.createCollider(rapier.ColliderDesc.trimesh(v, idx).setFriction(0.7).setRestitution(0.1));
  }

  /** Turn the parts of a break event into a debris body. */
  spawn(ev: BreakEvent, sim: AircraftSim, renderQ: THREE.Quaternion, origin: THREE.Vector3): void {
    if (!rapier) return;
    this.ensureWorld(ev.pos);
    const world = this.world!;
    const root = sim.partIndex.get(ev.part);
    if (!root) return;
    // bounding box and mass of all parts in this piece (body frame)
    const box = new THREE.Box3();
    let mass = 0;
    for (const id of ev.children) {
      const p = sim.partIndex.get(id);
      if (!p) continue;
      mass += p.def.mass;
      const c = new THREE.Vector3(...p.def.com), h = new THREE.Vector3(...p.def.size).multiplyScalar(0.5);
      box.expandByPoint(c.clone().sub(h)); box.expandByPoint(c.clone().add(h));
    }
    const com = new THREE.Vector3(...root.def.com);
    const centre = box.getCenter(new THREE.Vector3());
    const half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5).max(new THREE.Vector3(0.05, 0.05, 0.05));
    const q = renderQ;
    const desc = rapier.RigidBodyDesc.dynamic()
      .setTranslation(ev.pos.x - this.anchor.x, ev.pos.y - this.anchor.y, ev.pos.z - this.anchor.z)
      .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
      .setLinvel(ev.vel.x, ev.vel.y, ev.vel.z)
      .setAngvel({ x: ev.omega.x + (Math.random() - 0.5) * 2, y: ev.omega.y + (Math.random() - 0.5) * 2, z: ev.omega.z + (Math.random() - 0.5) * 2 })
      .setLinearDamping(0.02).setAngularDamping(0.15).setCcdEnabled(true);
    const body = world.createRigidBody(desc);
    const off = centre.clone().sub(com);
    const vol = half.x * half.y * half.z * 8;
    world.createCollider(rapier.ColliderDesc.cuboid(half.x, half.y, half.z).setTranslation(off.x, off.y, off.z)
      .setDensity(Math.max(1, mass) / vol).setFriction(0.55).setRestitution(0.15), body);
    // move the meshes
    const obj = new THREE.Group();
    const inner = new THREE.Group();
    inner.position.copy(com).negate();
    obj.add(inner);
    for (const id of ev.children) {
      const g = this.model.partGroups.get(id);
      if (g) inner.add(g);
    }
    obj.position.copy(ev.pos).sub(origin);
    obj.quaternion.copy(q);
    this.scene.add(obj);
    this.pieces.push({ id: this.nextId++, parts: [...ev.children], body, obj, inner, half, mass, bornAt: performance.now(), lastHit: 0 });
  }

  /** Step at 60 Hz; water gives buoyancy and drag. */
  update(dt: number, origin: THREE.Vector3): void {
    if (!this.world || !this.pieces.length) return;
    this.acc += Math.min(dt, 0.1);
    const h = 1 / 60;
    while (this.acc >= h) {
      this.acc -= h;
      for (const p of this.pieces) {
        const t = p.body.translation();
        const wx = t.x + this.anchor.x, wz = t.z + this.anchor.z;
        const wl = this.waterAt(wx, wz) - this.anchor.y;
        if (t.y - p.half.y * 0.5 < wl && this.groundAt(wx, wz) - this.anchor.y < wl) {
          // floats while it has air inside, slowly sinks
          const age = (performance.now() - p.bornAt) / 1000;
          const sub = Math.min(1, (wl - (t.y - p.half.y)) / (p.half.y * 2));
          const buoy = 9.81 * p.mass * 1.6 * sub * Math.max(0.2, 1 - age / 120);
          p.body.resetForces(true);
          p.body.addForce({ x: 0, y: buoy, z: 0 }, true);
          const v = p.body.linvel();
          p.body.setLinvel({ x: v.x * 0.97, y: v.y * 0.9, z: v.z * 0.97 }, true);
          const w = p.body.angvel();
          p.body.setAngvel({ x: w.x * 0.95, y: w.y * 0.95, z: w.z * 0.95 }, true);
        } else p.body.resetForces(true);
        if (Math.abs(wx - this.groundCentre.x) > GRID * CELL * 0.4 || Math.abs(wz - this.groundCentre.z) > GRID * CELL * 0.4) this.buildGround(new THREE.Vector3(wx, 0, wz));
      }
      const before = this.pieces.map((p) => p.body.linvel().y);
      this.world.step();
      // detect bounces (sudden upward change of vertical velocity) for dust/sparks
      this.pieces.forEach((p, i) => {
        const vy = p.body.linvel().y;
        const dv = vy - before[i];
        if (dv > 2.5 && performance.now() - p.lastHit > 120) {
          p.lastHit = performance.now();
          const t = p.body.translation();
          this.onHit(new THREE.Vector3(t.x + this.anchor.x, t.y + this.anchor.y - p.half.y, t.z + this.anchor.z), dv, p);
        }
      });
    }
    for (const p of this.pieces) {
      const t = p.body.translation(), r = p.body.rotation();
      p.obj.position.set(t.x + this.anchor.x - origin.x, t.y + this.anchor.y - origin.y, t.z + this.anchor.z - origin.z);
      p.obj.quaternion.set(r.x, r.y, r.z, r.w);
    }
  }

  /** World transforms of all pieces (replay recording). */
  transforms(): { id: number; p: [number, number, number]; q: [number, number, number, number] }[] {
    return this.pieces.map((p) => {
      const t = p.body.translation(), r = p.body.rotation();
      return { id: p.id, p: [t.x + this.anchor.x, t.y + this.anchor.y, t.z + this.anchor.z], q: [r.x, r.y, r.z, r.w] };
    });
  }

  /** Replay: show a piece at a recorded transform (or hide it if it did not exist yet). */
  pose(id: number, pos: [number, number, number] | null, q: [number, number, number, number] | null, origin: THREE.Vector3): void {
    const p = this.pieces.find((x) => x.id === id);
    if (!p) return;
    if (!pos || !q) { this.reattach(p); return; }
    if (p.inner.children.length === 0) for (const id2 of p.parts) { const g = this.model.partGroups.get(id2); if (g) p.inner.add(g); }
    p.obj.visible = true;
    p.obj.position.set(pos[0] - origin.x, pos[1] - origin.y, pos[2] - origin.z);
    p.obj.quaternion.set(q[0], q[1], q[2], q[3]);
  }

  private reattach(p: DebrisPiece): void {
    for (const id of p.parts) {
      const g = this.model.partGroups.get(id);
      if (g && g.parent !== this.homes.get(id)) this.homes.get(id)?.add(g);
    }
    p.obj.visible = false;
  }

  /** After a replay: put every piece back to its live state. */
  restoreLive(): void {
    for (const p of this.pieces) {
      for (const id of p.parts) { const g = this.model.partGroups.get(id); if (g && g.parent !== p.inner) p.inner.add(g); }
      p.obj.visible = true;
    }
  }

  /** Remove all debris and put every part back on the aircraft (restart / rewind). */
  clear(): void {
    for (const p of this.pieces) {
      this.reattach(p);
      this.scene.remove(p.obj);
      this.world?.removeRigidBody(p.body);
    }
    this.pieces = [];
  }

  dispose(): void {
    this.clear();
    this.world?.free();
    this.world = null;
  }
}
