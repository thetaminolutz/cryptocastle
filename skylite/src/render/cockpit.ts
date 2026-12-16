// 3D cockpit interior for first-person view: instrument panel (live canvas texture),
// glareshield, window frames, side walls, seats, yoke/stick, throttle and pedals that
// move with the controls, and touchable switches on the panel.
import * as THREE from 'three';
import type { AircraftSim } from '../physics/aircraft';
import { drawAnalogPanel, type InstrumentFailures } from '../ui/instruments';
import { drawGlassPanel, type NavLike } from '../ui/glass';

export class Cockpit {
  group = new THREE.Group();
  panel: THREE.Mesh;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
  yoke: THREE.Group;
  throttle: THREE.Mesh;
  pedals: THREE.Mesh[] = [];
  switches: Record<string, boolean> = { master: true, avionics: true, beacon: true, nav: true, strobe: true, landing: false, taxi: false, pitotHeat: false, fuelPump: false, carbHeat: false };
  private timer = 0;
  private panelW: number;
  private panelH: number;
  rainDrops: THREE.Mesh;
  private rainTex: THREE.CanvasTexture;
  private rainCtx: CanvasRenderingContext2D;
  private drops: { x: number; y: number; r: number; v: number }[] = [];
  nightLight: THREE.PointLight;

  constructor(private sim: AircraftSim, res: number) {
    const def = sim.def;
    const e = new THREE.Vector3(...def.eye);
    const glass = def.cockpit === 'glass';
    this.canvas = document.createElement('canvas');
    this.canvas.width = Math.round(1600 * res); this.canvas.height = Math.round(600 * res);
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;
    const centreX = def.cockpit === 'glass' ? 0 : e.x + 0.35;
    this.panelW = glass ? 1.5 : 1.05; this.panelH = this.panelW * 600 / 1600;
    const pm = new THREE.MeshBasicMaterial({ map: this.texture, toneMapped: false });
    this.panel = new THREE.Mesh(new THREE.PlaneGeometry(this.panelW, this.panelH), pm);
    this.panel.position.set(centreX, e.y - 0.3, e.z - 0.72);
    this.panel.rotation.x = -0.18;
    this.group.add(this.panel);
    const dark = new THREE.MeshStandardMaterial({ color: 0x24272b, roughness: 0.85 });
    const trim = new THREE.MeshStandardMaterial({ color: 0x5a5e63, roughness: 0.7 });
    const seatM = new THREE.MeshStandardMaterial({ color: 0x3b3328, roughness: 0.9 });
    const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rx = 0) => { const me = new THREE.Mesh(g, m); me.position.set(x, y, z); me.rotation.x = rx; this.group.add(me); return me; };
    const halfW = Math.max(0.55, Math.abs(e.x) + 0.32);
    // glareshield over the panel
    add(new THREE.BoxGeometry(halfW * 2, 0.06, 0.32), dark, 0, e.y - 0.1, e.z - 0.78);
    // panel backing and lower panel
    add(new THREE.BoxGeometry(halfW * 2, 0.5, 0.05), dark, 0, e.y - 0.38, e.z - 0.76, -0.18);
    // side walls (below the window line) and floor
    for (const s of [-1, 1]) {
      add(new THREE.BoxGeometry(0.04, 0.55, 2.2), trim, s * halfW, e.y - 0.55, e.z + 0.2);
      // window pillars (A-post)
      const post = add(new THREE.BoxGeometry(0.05, 0.5, 0.06), dark, s * (halfW - 0.08), e.y + 0.12, e.z - 0.62);
      post.rotation.x = 0.45; post.rotation.z = -s * 0.15;
      // door frame (B-post)
      add(new THREE.BoxGeometry(0.06, 0.65, 0.07), dark, s * halfW, e.y + 0.05, e.z + 0.55);
    }
    add(new THREE.BoxGeometry(halfW * 2, 0.04, 2.4), seatM, 0, e.y - 0.85, e.z + 0.2);
    // roof (high wing aircraft have a solid roof; others have a canopy bow)
    if (def.wings[0].root[1] > 0.6) add(new THREE.BoxGeometry(halfW * 2, 0.04, 1.3), trim, 0, e.y + 0.38, e.z + 0.3);
    else add(new THREE.TorusGeometry(halfW, 0.025, 6, 16, Math.PI), dark, 0, e.y - 0.05, e.z + 0.25);
    // seats
    for (const s of [-1, 1]) {
      if (def.stations.length < 2 && s === 1) continue;
      add(new THREE.BoxGeometry(0.45, 0.1, 0.5), seatM, (def.cockpit === 'glass' ? s * 0.5 : s * Math.abs(e.x)), e.y - 0.62, e.z + 0.18);
      add(new THREE.BoxGeometry(0.45, 0.65, 0.1), seatM, (def.cockpit === 'glass' ? s * 0.5 : s * Math.abs(e.x)), e.y - 0.3, e.z + 0.45, 0.15);
    }
    // yoke (or stick for aerobatic/glider/jet)
    this.yoke = new THREE.Group();
    const stick = def.id === 'aerobatic' || def.id === 'glider' || def.id === 'jet';
    if (stick) {
      const s = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, 0.45, 8).translate(0, 0.225, 0), dark);
      this.yoke.add(s);
      this.yoke.position.set(e.x, e.y - 0.85, e.z - 0.28);
    } else {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.3, 8).rotateX(Math.PI / 2).translate(0, 0, 0.15), trim);
      const horn = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.016, 6, 14, Math.PI).rotateZ(Math.PI), dark);
      horn.position.z = 0.3;
      this.yoke.add(col, horn);
      this.yoke.position.set(e.x, e.y - 0.33, e.z - 0.7);
    }
    this.group.add(this.yoke);
    // throttle quadrant
    this.throttle = add(new THREE.CylinderGeometry(0.02, 0.02, 0.12, 8), new THREE.MeshStandardMaterial({ color: 0x111111 }), def.cockpit === 'glass' ? 0 : e.x + 0.38, e.y - 0.42, e.z - 0.62, Math.PI / 2);
    for (const s of [-1, 1]) this.pedals.push(add(new THREE.BoxGeometry(0.08, 0.14, 0.02), trim, e.x + s * 0.13, e.y - 0.95, e.z - 0.75));
    // rain on the windshield (canvas texture of drops)
    const rc = document.createElement('canvas');
    rc.width = 256; rc.height = 128;
    this.rainCtx = rc.getContext('2d')!;
    this.rainTex = new THREE.CanvasTexture(rc);
    this.rainDrops = new THREE.Mesh(new THREE.PlaneGeometry(halfW * 2, 0.6), new THREE.MeshBasicMaterial({ map: this.rainTex, transparent: true, depthWrite: false, opacity: 0.9 }));
    this.rainDrops.position.set(0, e.y + 0.1, e.z - 0.62);
    this.rainDrops.rotation.x = -0.6;
    this.rainDrops.visible = false;
    this.group.add(this.rainDrops);
    // dim panel flood light at night
    this.nightLight = new THREE.PointLight(0xffc890, 0, 1.6, 2);
    this.nightLight.position.set(e.x + 0.3, e.y + 0.05, e.z - 0.5);
    this.group.add(this.nightLight);
    this.group.visible = false;
  }

  update(dt: number, fail: InstrumentFailures, extra: { qnh: number; hdgBug: number; apOn: boolean; apMode: string; com: string; nav: string; rain: number; night: number; speed: number; apTargets?: Record<string, number>; navOut?: NavLike; radar?: (x: number, z: number) => number }): void {
    const sim = this.sim;
    const c = sim.controls;
    // controls move
    if (this.yoke.children.length === 1) { this.yoke.rotation.x = -c.pitch * 0.35; this.yoke.rotation.z = -c.roll * 0.35; }
    else { this.yoke.position.z = sim.def.eye[2] - 0.7 + c.pitch * 0.08; this.yoke.rotation.z = -c.roll * 0.9; }
    this.throttle.position.z = sim.def.eye[2] - 0.62 - c.throttle * 0.1;
    this.pedals[0].position.z = sim.def.eye[2] - 0.75 + c.yaw * 0.05;
    this.pedals[1].position.z = sim.def.eye[2] - 0.75 - c.yaw * 0.05;
    this.nightLight.intensity = extra.night * 0.6;
    // panel redraw at ~20 Hz
    this.timer -= dt;
    if (this.timer <= 0 && this.group.visible) {
      this.timer = 0.05;
      if (sim.def.cockpit === 'glass') drawGlassPanel(this.ctx, sim, fail, { apOn: extra.apOn, apMode: extra.apMode, apTargets: extra.apTargets, nav: extra.navOut, radar: extra.radar });
      else drawAnalogPanel(this.ctx, sim, fail, { ...extra, switches: this.switches });
      // panel brightness at night (backlighting)
      this.texture.needsUpdate = true;
    }
    // rain drops on the glass, blown up-screen by airspeed
    if (extra.rain > 0.02 && this.group.visible) {
      this.rainDrops.visible = true;
      const g = this.rainCtx;
      const n = Math.floor(extra.rain * 6);
      for (let i = 0; i < n; i++) if (this.drops.length < 260) this.drops.push({ x: Math.random() * 256, y: Math.random() * 128, r: 1 + Math.random() * 2.5, v: 0 });
      g.clearRect(0, 0, 256, 128);
      const blow = Math.min(1, extra.speed / 40);
      for (const d of this.drops) {
        d.v += (blow * 60 + 6) * dt;
        d.y -= d.v * dt * (blow > 0.2 ? 1 : -1);
        d.x += (Math.random() - 0.5) * blow * 2;
        g.beginPath(); g.ellipse(d.x, d.y, d.r, d.r * (1 + blow * 2), 0, 0, Math.PI * 2);
        g.fillStyle = 'rgba(200,215,230,0.45)'; g.fill();
      }
      this.drops = this.drops.filter((d) => d.y > -5 && d.y < 133);
      this.rainTex.needsUpdate = true;
    } else this.rainDrops.visible = false;
  }

  /** Map a ray hit on the panel to a switch name (and toggle it). */
  tap(ray: THREE.Raycaster): string | null {
    const hits = ray.intersectObject(this.panel);
    if (!hits.length || !hits[0].uv) return null;
    const u = hits[0].uv.x * 1600, v = (1 - hits[0].uv.y) * 600;
    const names = ['master', 'avionics', 'beacon', 'nav', 'strobe', 'landing', 'taxi', 'pitotHeat', 'fuelPump', 'carbHeat'];
    for (let i = 0; i < names.length; i++) {
      const bx = 40 + i * 104, by = 520;
      if (u >= bx && u <= bx + 92 && v >= by - 20 && v <= by + 64) { this.switches[names[i]] = !this.switches[names[i]]; return names[i]; }
    }
    return 'panel';
  }

  dispose(): void {
    this.texture.dispose(); this.rainTex.dispose();
    this.group.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } });
  }
}
