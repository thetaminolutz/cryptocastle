// Mission markers in the world: gate rings (current one bright, the next one dim),
// ground target rings and a beacon column over area targets.
import * as THREE from 'three';
import type { Target } from '../game/missions';

export class MissionView {
  group = new THREE.Group();
  private ringGeo = new THREE.TorusGeometry(1, 0.06, 8, 48);
  private flatGeo = new THREE.RingGeometry(0.85, 1, 48).rotateX(-Math.PI / 2);
  private beamGeo = new THREE.CylinderGeometry(1, 1, 1, 16, 1, true).translate(0, 0.5, 0);
  private matOn = new THREE.MeshBasicMaterial({ color: 0xffc400, transparent: true, opacity: 0.9, toneMapped: false, fog: false });
  private matNext = new THREE.MeshBasicMaterial({ color: 0x40c4ff, transparent: true, opacity: 0.45, toneMapped: false, fog: false });
  private matFlat = new THREE.MeshBasicMaterial({ color: 0xffc400, transparent: true, opacity: 0.75, side: THREE.DoubleSide, toneMapped: false, depthWrite: false });
  private matBeam = new THREE.MeshBasicMaterial({ color: 0xffc400, transparent: true, opacity: 0.18, side: THREE.DoubleSide, toneMapped: false, depthWrite: false, fog: false });
  private items: THREE.Object3D[] = [];

  /** show the current target and (for gates) the next one */
  set(cur: Target | undefined, next: Target | undefined): void {
    for (const o of this.items) this.group.remove(o);
    this.items = [];
    if (cur) this.add(cur, true);
    if (next && next.kind === 'gate') this.add(next, false);
  }

  private add(t: Target, current: boolean): void {
    const g = new THREE.Group();
    g.position.set(t.x, t.y, t.z);
    if (t.kind === 'gate') {
      const m = new THREE.Mesh(this.ringGeo, current ? this.matOn : this.matNext);
      m.scale.setScalar(t.r);
      m.rotation.y = -(t.dir ?? 0);
      g.add(m);
    } else if (t.kind === 'ground' || t.kind === 'fire') {
      const m = new THREE.Mesh(this.flatGeo, this.matFlat);
      m.scale.setScalar(t.r);
      m.position.y = 0.6;
      g.add(m);
      const b = new THREE.Mesh(this.beamGeo, this.matBeam);
      b.scale.set(Math.min(t.r * 0.15, 12), t.kind === 'fire' ? 50 : 300, Math.min(t.r * 0.15, 12));
      if (t.kind === 'ground') g.add(b);
    } else {
      // large area: a tall translucent column visible from far away
      const b = new THREE.Mesh(this.beamGeo, this.matBeam);
      b.scale.set(Math.min(t.r * 0.1, 60), 1500, Math.min(t.r * 0.1, 60));
      g.add(b);
    }
    this.group.add(g);
    this.items.push(g);
  }

  /** gentle pulse */
  update(time: number): void {
    this.matOn.opacity = 0.7 + 0.25 * Math.sin(time * 4);
    this.matBeam.opacity = 0.14 + 0.06 * Math.sin(time * 2);
  }

  dispose(): void {
    this.ringGeo.dispose(); this.flatGeo.dispose(); this.beamGeo.dispose();
    this.matOn.dispose(); this.matNext.dispose(); this.matFlat.dispose(); this.matBeam.dispose();
  }
}
