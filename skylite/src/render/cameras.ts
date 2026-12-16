// Camera rig. Positions are computed in world space (doubles) and converted to render
// space (world − floating origin) at the end, so nothing jitters far from the start.
import * as THREE from 'three';
import type { AircraftSim } from '../physics/aircraft';
import { AIRPORT_GEO } from '../world/terrain';

export type CamMode = 'cockpit' | 'chase' | 'orbit' | 'wing' | 'window' | 'tail' | 'gear' | 'tower' | 'flyby' | 'drone' | 'cinematic';
export const CAM_CYCLE: CamMode[] = ['chase', 'orbit', 'wing', 'window', 'tail', 'gear', 'tower', 'flyby', 'drone', 'cinematic'];

const _fw = new THREE.Vector3(), _vc = new THREE.Vector3();
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ');

export class CameraRig {
  camera: THREE.PerspectiveCamera;
  mode: CamMode = 'chase';
  lastExternal: CamMode = 'chase';
  // look offsets (cockpit / orbit)
  yaw = 0; pitch = 0;
  orbitYaw = Math.PI; orbitPitch = 0.25; orbitDist = 18;
  chaseDist = 1; // multiplier
  cockpitFov = 70;
  baseFov = 60;
  shake = 1;
  worldPos = new THREE.Vector3();
  private head = new THREE.Vector3();
  private headVel = new THREE.Vector3();
  private chasePos = new THREE.Vector3();
  private chaseFwd = new THREE.Vector3(0, 0, -1);
  private chaseInit = false;
  private flybyPos = new THREE.Vector3();
  private flybyValid = false;
  private dronePos = new THREE.Vector3();
  private droneQuat = new THREE.Quaternion();
  private droneValid = false;
  private cineTimer = 0;
  private cineMode: CamMode = 'chase';
  private lookAt = new THREE.Vector3();
  /** set by the app: ground height (world) for clip prevention */
  groundAt: (x: number, z: number) => number = () => -1e9;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(60, aspect, 0.15, 150000);
  }

  setMode(m: CamMode): void {
    if (m !== 'cockpit') this.lastExternal = m;
    if (m === 'flyby') this.flybyValid = false;
    if (m === 'drone') this.droneValid = false;
    if (m === 'cinematic') this.cineTimer = 0;
    this.mode = m;
    this.yaw = 0; this.pitch = 0;
  }

  toggleFirstThird(): void { this.setMode(this.mode === 'cockpit' ? this.lastExternal : 'cockpit'); }

  cycleExternal(): void {
    const i = CAM_CYCLE.indexOf(this.mode === 'cockpit' ? this.lastExternal : this.mode);
    this.setMode(CAM_CYCLE[(i + 1) % CAM_CYCLE.length]);
  }

  /** drag (radians) */
  look(dx: number, dy: number): void {
    if (this.mode === 'cockpit' || this.mode === 'window' || this.mode === 'drone') {
      this.yaw = THREE.MathUtils.clamp(this.yaw - dx, this.mode === 'drone' ? -1e9 : -2.6, this.mode === 'drone' ? 1e9 : 2.6);
      this.pitch = THREE.MathUtils.clamp(this.pitch - dy, -1.3, 1.3);
    } else {
      this.orbitYaw -= dx;
      this.orbitPitch = THREE.MathUtils.clamp(this.orbitPitch + dy, -1.2, 1.4);
    }
  }

  /** pinch: >1 zoom in */
  zoom(f: number): void {
    if (this.mode === 'cockpit' || this.mode === 'window') this.cockpitFov = THREE.MathUtils.clamp(this.cockpitFov / f, 25, 95);
    else if (this.mode === 'drone') { this.dronePos.addScaledVector(_v.set(0, 0, -1).applyQuaternion(this.droneQuat), (f - 1) * 120); }
    else if (this.mode === 'chase') this.chaseDist = THREE.MathUtils.clamp(this.chaseDist / f, 0.4, 4);
    else this.orbitDist = THREE.MathUtils.clamp(this.orbitDist / f, 4, 400);
  }

  recenter(): void { this.yaw = 0; this.pitch = 0; }

  get isInside(): boolean { return this.mode === 'cockpit'; }

  update(dt: number, sim: AircraftSim, datumWorld: THREE.Vector3, quat: THREE.Quaternion, origin: THREE.Vector3, span: number, len: number): void {
    let mode = this.mode;
    if (mode === 'cinematic') {
      this.cineTimer -= dt;
      if (this.cineTimer <= 0) {
        const opts: CamMode[] = ['chase', 'flyby', 'wing', 'tower', 'orbit', 'tail'];
        this.cineMode = opts[(opts.indexOf(this.cineMode) + 1) % opts.length];
        this.cineTimer = 7 + Math.random() * 4;
        this.flybyValid = false;
      }
      mode = this.cineMode;
      if (mode === 'orbit') this.orbitYaw += dt * 0.15;
    }
    const cam = this.camera;
    const fwd = _fw.set(0, 0, -1).applyQuaternion(quat);
    let fov = this.baseFov;
    const body = (x: number, y: number, z: number) => _v.set(x, y, z).applyQuaternion(quat).add(datumWorld);
    switch (mode) {
      case 'cockpit': {
        // head moves opposite to acceleration (spring-damper), reduced by the comfort setting
        const acc = _v.copy(sim.specific).sub(_v2.set(0, 9.81, 0).applyQuaternion(_q.copy(quat).invert()));
        void acc;
        const target = _v.copy(sim.specific).multiplyScalar(-0.0035 * this.shake);
        target.y += 9.81 * 0.0035 * this.shake;
        target.clampLength(0, 0.12);
        this.headVel.addScaledVector(_v2.copy(target).sub(this.head), dt * 60).multiplyScalar(Math.exp(-dt * 9));
        this.head.addScaledVector(this.headVel, dt);
        const e = sim.def.eye;
        this.worldPos.copy(body(e[0] + this.head.x, e[1] + this.head.y, e[2] + this.head.z));
        _e.set(this.pitch - 0.08, this.yaw, 0);
        cam.quaternion.copy(quat).multiply(_q.setFromEuler(_e));
        fov = this.cockpitFov;
        break;
      }
      case 'window': {
        // passenger looking out the right-side window at the wing
        const e = sim.def.eye;
        this.worldPos.copy(body(Math.abs(e[0]) + 0.15, e[1] - 0.05, e[2] + len * 0.12));
        _e.set(this.pitch - 0.15, this.yaw - 1.25, 0);
        cam.quaternion.copy(quat).multiply(_q.setFromEuler(_e));
        fov = this.cockpitFov;
        break;
      }
      case 'wing': {
        this.worldPos.copy(body(span * 0.42, 1.6 + span * 0.03, len * 0.12));
        this.lookAt.copy(body(span * 0.1, 0.5, -len * 0.6));
        cam.up.copy(_v.set(0, 1, 0).applyQuaternion(quat));
        cam.position.copy(this.worldPos);
        cam.lookAt(this.lookAt);
        fov = 70;
        break;
      }
      case 'tail': {
        this.worldPos.copy(body(0, 2.6 + len * 0.08, len * 0.62));
        this.lookAt.copy(body(0, 0.6, -len));
        cam.up.copy(_v.set(0, 1, 0).applyQuaternion(quat));
        cam.position.copy(this.worldPos);
        cam.lookAt(this.lookAt);
        fov = 65;
        break;
      }
      case 'gear': {
        const g = sim.def.gear.find((x) => x.side === 1) ?? sim.def.gear[0];
        this.worldPos.copy(body(g.attach[0] * 0.6, g.attach[1] - g.length * 0.6, g.attach[2] - 1.2));
        this.lookAt.copy(body(g.attach[0], g.attach[1] - g.length, g.attach[2] + 0.5));
        cam.up.copy(_v.set(0, 1, 0).applyQuaternion(quat));
        cam.position.copy(this.worldPos);
        cam.lookAt(this.lookAt);
        fov = 75;
        break;
      }
      case 'tower': {
        let best = AIRPORT_GEO[0], bd = Infinity;
        for (const g of AIRPORT_GEO) { const d = Math.hypot(g.ap.x - datumWorld.x, g.ap.z - datumWorld.z); if (d < bd && !g.ap.carrier) { bd = d; best = g; } }
        const h = (best.ap.runways[0].heading * Math.PI) / 180;
        const off = best.ap.runways[0].width / 2 + 260;
        this.worldPos.set(best.ap.x + Math.cos(h) * off, best.elev + 36, best.ap.z + Math.sin(h) * off);
        cam.up.set(0, 1, 0);
        cam.position.copy(this.worldPos);
        cam.lookAt(datumWorld);
        const dist = this.worldPos.distanceTo(datumWorld);
        fov = THREE.MathUtils.clamp((Math.atan2(span * 3, dist) * 360) / Math.PI, 2.5, 60);
        break;
      }
      case 'flyby': {
        const vel = sim.vel;
        const spd = vel.length();
        if (!this.flybyValid || this.flybyPos.distanceTo(datumWorld) > Math.max(600, spd * 12) || (_v.copy(datumWorld).sub(this.flybyPos).dot(vel) > spd * spd * 3)) {
          const dir = spd > 2 ? _v.copy(vel).normalize() : fwd.clone();
          const side = _v2.set(-dir.z, 0, dir.x).normalize();
          this.flybyPos.copy(datumWorld).addScaledVector(dir, Math.max(60, spd * 4)).addScaledVector(side, 12 + spd * 0.15);
          this.flybyPos.y = Math.max(this.flybyPos.y - 4, this.groundAt(this.flybyPos.x, this.flybyPos.z) + 2);
          this.flybyValid = true;
        }
        this.worldPos.copy(this.flybyPos);
        cam.up.set(0, 1, 0);
        cam.position.copy(this.worldPos);
        cam.lookAt(datumWorld);
        const dist = this.worldPos.distanceTo(datumWorld);
        fov = THREE.MathUtils.clamp((Math.atan2(span * 2.2, dist) * 360) / Math.PI, 8, 70);
        break;
      }
      case 'drone': {
        if (!this.droneValid) {
          this.dronePos.copy(datumWorld).addScaledVector(fwd, -25).add(_v.set(0, 8, 0));
          this.droneQuat.copy(quat);
          this.droneValid = true;
          this.yaw = 0; this.pitch = -0.2;
        }
        _e.set(this.pitch, this.yaw, 0);
        const yawOnly = _q.setFromAxisAngle(_v.set(0, 1, 0), Math.atan2(-fwd.x, -fwd.z));
        void yawOnly;
        this.droneQuat.setFromEuler(_e);
        this.worldPos.copy(this.dronePos);
        cam.quaternion.copy(this.droneQuat);
        break;
      }
      case 'orbit': {
        const d = Math.max(this.orbitDist, span * 0.8);
        this.worldPos.set(
          datumWorld.x + Math.sin(this.orbitYaw) * Math.cos(this.orbitPitch) * d,
          datumWorld.y + Math.sin(this.orbitPitch) * d,
          datumWorld.z + Math.cos(this.orbitYaw) * Math.cos(this.orbitPitch) * d);
        cam.up.set(0, 1, 0);
        cam.position.copy(this.worldPos);
        cam.lookAt(datumWorld);
        break;
      }
      case 'chase':
      default: {
        // smooth chase: follows the flight path with lag, keeps the horizon level
        const spd = sim.vel.length();
        const dirTarget = spd > 15 ? _v.copy(sim.vel).normalize().lerp(fwd, 0.4).normalize() : fwd.clone();
        if (!this.chaseInit) { this.chaseFwd.copy(dirTarget); this.chaseInit = true; }
        this.chaseFwd.lerp(dirTarget, 1 - Math.exp(-dt * 3)).normalize();
        const dist = (len * 1.6 + span * 0.45 + 6) * this.chaseDist;
        const target = _vc.copy(datumWorld).addScaledVector(this.chaseFwd, -dist).add(_v.set(0, dist * 0.22, 0));
        // orbit offset from dragging
        const rel = target.sub(datumWorld);
        rel.applyAxisAngle(_v.set(0, 1, 0), this.orbitYaw - Math.PI);
        rel.y += (this.orbitPitch - 0.25) * dist;
        const desired = rel.add(datumWorld);
        if (this.chasePos.lengthSq() === 0 || this.chasePos.distanceTo(desired) > dist * 4) this.chasePos.copy(desired);
        this.chasePos.lerp(desired, 1 - Math.exp(-dt * 7));
        this.worldPos.copy(this.chasePos);
        this.lookAt.copy(datumWorld).addScaledVector(fwd, len * 0.3).add(_v.set(0, 1, 0));
        cam.up.set(0, 1, 0);
        cam.position.copy(this.worldPos);
        cam.lookAt(this.lookAt);
        break;
      }
    }
    // never clip through terrain (external cameras)
    if (mode !== 'cockpit' && mode !== 'window') {
      const gh = Math.max(this.groundAt(this.worldPos.x, this.worldPos.z), 0);
      if (this.worldPos.y < gh + 1.2) {
        const lift = gh + 1.2 - this.worldPos.y;
        this.worldPos.y += lift;
        if (mode === 'chase') this.chasePos.y += lift;
        if (mode === 'drone') this.dronePos.y += lift;
        if (mode !== 'drone') { cam.position.copy(this.worldPos); cam.lookAt(mode === 'chase' ? this.lookAt : datumWorld); }
      }
    }
    // to render space
    cam.position.copy(this.worldPos).sub(origin);
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov += (fov - cam.fov) * Math.min(1, dt * 8); cam.updateProjectionMatrix(); }
    cam.near = mode === 'cockpit' || mode === 'window' ? 0.1 : mode === 'tower' || mode === 'flyby' ? 1 : 0.3;
    cam.updateProjectionMatrix();
  }
}
