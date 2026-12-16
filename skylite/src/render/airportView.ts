// Airport rendering: runway surfaces and markings built from geometry (sharp at any
// distance), taxiways/aprons, edge/threshold/approach lights, PAPI, windsocks,
// hangars, towers, terminals and parked ground vehicles. Airports are built when the
// camera comes within range and disposed when it leaves.
import * as THREE from 'three';
import { AIRPORT_GEO, runwayLocal, type AirportGeo } from '../world/terrain';
import { runwayNames, type Runway } from '../world/airports';

const BUILD_RANGE = 28000;
const DROP_RANGE = 34000;

interface LightSet { points: THREE.Points; papi: { pos: THREE.Vector3[]; angle: number[]; heading: number; colors: THREE.BufferAttribute; offset: number } | null }

interface BuiltAirport { geo: AirportGeo; group: THREE.Group; lights: LightSet[]; windsocks: THREE.Object3D[]; disposables: (THREE.BufferGeometry | THREE.Material)[] }

// 3×5 blocky glyphs: rectangles [x0, y0, x1, y1] in glyph units (y up = away from threshold)
const SEG = { t: [0, 4, 3, 5], m: [0, 2, 3, 3], b: [0, 0, 3, 1], ul: [0, 2, 1, 5], ur: [2, 2, 3, 5], ll: [0, 0, 1, 3], lr: [2, 0, 3, 3] } as const;
const GLYPHS: Record<string, ((keyof typeof SEG) | readonly number[])[]> = {
  '0': ['t', 'b', 'ul', 'ur', 'll', 'lr'], '1': [[1, 0, 2, 5]], '2': ['t', 'ur', 'm', 'll', 'b'], '3': ['t', 'ur', 'm', 'lr', 'b'],
  '4': ['ul', 'm', 'ur', 'lr'], '5': ['t', 'ul', 'm', 'lr', 'b'], '6': ['t', 'ul', 'm', 'll', 'lr', 'b'], '7': ['t', 'ur', 'lr'],
  '8': ['t', 'm', 'b', 'ul', 'ur', 'll', 'lr'], '9': ['t', 'm', 'b', 'ul', 'ur', 'lr'],
  'L': ['ul', 'll', 'b'], 'C': ['t', 'ul', 'll', 'b'], 'R': ['t', 'ul', 'ur', 'm', 'll', [2, 0, 3, 2]]
};

class QuadBatch {
  pos: number[] = [];
  col: number[] = [];
  quad(p: THREE.Vector3[], c: THREE.Color): void {
    const [a, b, cc, d] = p;
    for (const v of [a, b, cc, a, cc, d]) { this.pos.push(v.x, v.y, v.z); this.col.push(c.r, c.g, c.b); }
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(this.pos.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    return g;
  }
}

const SURF_COL: Record<string, THREE.Color> = {
  asphalt: new THREE.Color(0.13, 0.135, 0.14), concrete: new THREE.Color(0.42, 0.42, 0.4), grass: new THREE.Color(0.25, 0.42, 0.16),
  gravel: new THREE.Color(0.42, 0.39, 0.34), dirt: new THREE.Color(0.42, 0.32, 0.22), snow: new THREE.Color(0.86, 0.88, 0.92), deck: new THREE.Color(0.2, 0.2, 0.22)
};

export class AirportView {
  group = new THREE.Group();
  built = new Map<string, BuiltAirport>();
  private surfMat: THREE.MeshStandardMaterial;
  private markMat: THREE.MeshStandardMaterial;
  private buildingMat: THREE.MeshStandardMaterial;
  private glassMat: THREE.MeshStandardMaterial;
  private lightMat: THREE.PointsMaterial;
  private sockMat: THREE.MeshStandardMaterial;
  lightIntensity = 1;

  constructor(detail: THREE.Texture | null) {
    this.surfMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, map: null });
    if (detail) {
      const t = detail.clone();
      t.repeat.set(1, 1);
      t.needsUpdate = true;
      this.surfMat.onBeforeCompile = (sh) => {
        sh.uniforms.uDet = { value: detail };
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vRw;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRw = position.xz;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uDet;\nvarying vec2 vRw;')
          .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= 0.75 + 0.45 * texture2D(uDet, vRw / 9.0).r * texture2D(uDet, vRw / 61.0).r * 1.6;');
      };
    }
    this.markMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0 });
    this.buildingMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.1 });
    this.glassMat = new THREE.MeshStandardMaterial({ color: 0x223344, roughness: 0.1, metalness: 0.7 });
    this.lightMat = new THREE.PointsMaterial({ size: 4, sizeAttenuation: false, vertexColors: true, toneMapped: false, transparent: true, depthWrite: false });
    this.sockMat = new THREE.MeshStandardMaterial({ color: 0xff6a00, roughness: 0.8 });
  }

  /** Build/dispose airports around the camera; update PAPI colours and windsocks. */
  update(camWorld: THREE.Vector3, windFromRad: number, windSpeed: number, night: number, time: number): void {
    for (const g of AIRPORT_GEO) {
      if (g.ap.carrier) continue;
      const d = Math.hypot(camWorld.x - g.ap.x, camWorld.z - g.ap.z);
      const b = this.built.get(g.ap.id);
      if (!b && d < BUILD_RANGE) this.build(g);
      else if (b && d > DROP_RANGE) this.drop(g.ap.id);
    }
    this.lightMat.opacity = Math.min(1, 0.35 + night * 1.2) * this.lightIntensity;
    this.lightMat.size = 3 + night * 3;
    for (const b of this.built.values()) {
      for (const ls of b.lights) {
        const p = ls.papi;
        if (!p) continue;
        // each PAPI box shows white above its angle, red below
        for (let i = 0; i < p.pos.length; i++) {
          const lp = p.pos[i];
          const hd = Math.hypot(camWorld.x - lp.x, camWorld.z - lp.z);
          const ang = Math.atan2(camWorld.y - lp.y, hd) * 180 / Math.PI;
          const white = ang > p.angle[i];
          p.colors.setXYZ(p.offset + i, white ? 3 : 3, white ? 3 : 0.15, white ? 3 : 0.1);
        }
        p.colors.needsUpdate = true;
      }
      for (const s of b.windsocks) {
        // windsock points downwind, fills with speed (15 kt = fully extended)
        s.rotation.y = -windFromRad;
        const fill = Math.min(1, windSpeed / 15);
        const cone = s.children[1];
        if (cone) { cone.rotation.x = (1 - fill) * 1.2 + Math.sin(time * 3) * 0.04 * fill; }
      }
    }
  }

  private build(g: AirportGeo): void {
    const ap = g.ap;
    const group = new THREE.Group();
    const elev = g.elev;
    const surf = new QuadBatch();
    const marks = new QuadBatch();
    const bld = new QuadBatch();
    const lights: LightSet[] = [];
    const lp: number[] = [], lc: number[] = [];
    const white = new THREE.Color(0.92, 0.92, 0.9), yellow = new THREE.Color(0.95, 0.75, 0.1);
    let papiInfo: LightSet['papi'] = null;
    const disposables: (THREE.BufferGeometry | THREE.Material)[] = [];
    // runway-frame helper
    const P = (rw: Runway, a: number, b: number, y: number) => {
      const h = (rw.heading * Math.PI) / 180;
      const cx = ap.x + (rw.offset?.[0] ?? 0), cz = ap.z + (rw.offset?.[1] ?? 0);
      return new THREE.Vector3(cx + Math.sin(h) * a + Math.cos(h) * b, y, cz - Math.cos(h) * a + Math.sin(h) * b);
    };
    const rect = (batch: QuadBatch, rw: Runway, a0: number, a1: number, b0: number, b1: number, y: number, c: THREE.Color) => {
      batch.quad([P(rw, a0, b0, y), P(rw, a0, b1, y), P(rw, a1, b1, y), P(rw, a1, b0, y)], c);
    };
    ap.runways.forEach((rw, ri) => {
      const L = rw.length, W = rw.width;
      const paved = rw.surface === 'asphalt' || rw.surface === 'concrete';
      const y0 = elev + 0.06, y1 = elev + 0.1;
      rect(surf, rw, -L / 2 - (paved ? 60 : 0), L / 2 + (paved ? 60 : 0), -W / 2 - (paved ? 2 : 0), W / 2 + (paved ? 2 : 0), y0, SURF_COL[rw.surface] ?? SURF_COL.asphalt);
      const names = runwayNames(ap, ri);
      for (const end of [1, -1]) {
        // end-relative rectangle: along from threshold inward, across to the pilot's right
        const er = (al0: number, al1: number, ac0: number, ac1: number, c = white) =>
          rect(marks, rw, -end * L / 2 + end * al0, -end * L / 2 + end * al1, end * ac0, end * ac1, y1, c);
        if (paved) {
          // threshold piano keys
          const nStripes = W >= 45 ? 8 : W >= 30 ? 6 : 4;
          const sw = 1.8, gap = (W / 2 - 3 - nStripes * sw) / (nStripes - 0.5);
          for (let i = 0; i < nStripes; i++) {
            const off = 3 + i * (sw + Math.max(1.2, gap));
            if (off + sw > W / 2 - 1) break;
            er(6, 51, off, off + sw); er(6, 51, -off - sw, -off);
          }
          // designator
          const name = end === 1 ? names[0] : names[1];
          const gh = 18, gw = 2.6; // glyph height, unit width
          const chars = name.split('');
          const digits = chars.filter((c) => /\d/.test(c));
          const letter = chars.find((c) => /[LRC]/.test(c));
          const totalW = digits.length * gw * 3 + (digits.length - 1) * gw;
          digits.forEach((ch, k) => {
            const x0 = -totalW / 2 + k * gw * 4;
            for (const s of GLYPHS[ch]) {
              const r = typeof s === 'string' ? SEG[s as keyof typeof SEG] : s;
              er(60 + (r[1] / 5) * gh, 60 + (r[3] / 5) * gh, x0 + r[0] * gw, x0 + r[2] * gw);
            }
          });
          if (letter) {
            for (const s of GLYPHS[letter]) {
              const r = typeof s === 'string' ? SEG[s as keyof typeof SEG] : s;
              er(36 + (r[1] / 5) * 16, 36 + (r[3] / 5) * 16, -gw * 1.5 + r[0] * gw, -gw * 1.5 + r[2] * gw);
            }
          }
          // touchdown zone and aiming point
          if (L >= 1200) {
            er(300, 360, 5, 15); er(300, 360, -15, -5); // aiming point bars
            for (const d of [150, 450, 600]) { if (d + 22 > L / 2) break; er(d, d + 22, 6, 8); er(d, d + 22, 10, 12); er(d, d + 22, -8, -6); er(d, d + 22, -12, -10); }
          }
        }
        // threshold / end lights, PAPI, approach lights
        if (rw.lights) {
          for (let b = -W / 2; b <= W / 2 + 0.1; b += 3) {
            const p = P(rw, -end * (L / 2 - 1), end * b, elev + 0.4);
            lp.push(p.x, p.y, p.z); lc.push(0.2, 2.5, 0.4); // green threshold
            const q = P(rw, end * (L / 2 + 1), end * b, elev + 0.4);
            lp.push(q.x, q.y, q.z); lc.push(2.5, 0.15, 0.1); // red end (seen from this direction)
          }
        }
        if (rw.approach) {
          for (let d = 60; d <= 900; d += 30) {
            const p = P(rw, -end * (L / 2 + d), 0, elev + 1 + d * 0.005);
            lp.push(p.x, p.y, p.z); lc.push(2.5, 2.4, 2.1);
            if (d === 300) for (let b = -15; b <= 15; b += 3) { const q = P(rw, -end * (L / 2 + d), b, elev + 2.5); lp.push(q.x, q.y, q.z); lc.push(2.5, 2.4, 2.1); }
          }
        }
        if (rw.papi) {
          const pos: THREE.Vector3[] = [], ang: number[] = [];
          const off = papiInfo ? lp.length / 3 : lp.length / 3;
          [3.5, 3.17, 2.83, 2.5].forEach((a, i) => {
            const p = P(rw, -end * (L / 2 - Math.min(300, L * 0.25)), end * -(W / 2 + 15 + i * 9), elev + 0.9);
            pos.push(p); ang.push(a);
            lp.push(p.x, p.y, p.z); lc.push(3, 3, 3);
            // the PAPI box itself (visible by day)
            const bh = (end * -(W / 2 + 15 + i * 9));
            rect(bld, rw, -end * (L / 2 - Math.min(300, L * 0.25)) - 0.6, -end * (L / 2 - Math.min(300, L * 0.25)) + 0.6, bh - 1, bh + 1, elev + 0.9, new THREE.Color(0.85, 0.85, 0.8));
          });
          lights.push({ points: null as unknown as THREE.Points, papi: { pos, angle: ang, heading: rw.heading, colors: null as unknown as THREE.BufferAttribute, offset: off } });
          papiInfo = lights[lights.length - 1].papi;
        }
      }
      if (paved) {
        // centreline dashes and edge stripes
        for (let a = -L / 2 + 85; a < L / 2 - 85; a += 50) rect(marks, rw, a, a + 30, -0.45, 0.45, y1, white);
        rect(marks, rw, -L / 2, L / 2, W / 2 - 1.2, W / 2 - 0.3, y1, white);
        rect(marks, rw, -L / 2, L / 2, -W / 2 + 0.3, -W / 2 + 1.2, y1, white);
      } else {
        // unpaved strips: white boundary markers every 60 m
        for (let a = -L / 2; a <= L / 2; a += 60) for (const s of [-1, 1]) rect(marks, rw, a - 1.5, a + 1.5, s * W / 2 - 0.5, s * W / 2 + 0.5, elev + 0.25, rw.surface === 'snow' ? new THREE.Color(0.9, 0.2, 0.1) : white);
      }
      if (rw.lights) {
        for (let a = -L / 2; a <= L / 2; a += 60) for (const s of [-1, 1]) {
          const p = P(rw, a, s * (W / 2 + 1.5), elev + 0.4);
          const nearEnd = L / 2 - Math.abs(a) < 600;
          lp.push(p.x, p.y, p.z); lc.push(2.5, nearEnd ? 2.0 : 2.4, nearEnd ? 0.6 : 2.0);
        }
      }
    });
    // aprons and taxiways (runway-0 frame)
    const rw0 = ap.runways[0];
    for (const [a, b, l, w] of ap.paved ?? []) {
      rect(surf, rw0, a - l / 2, a + l / 2, b - w / 2, b + w / 2, elev + 0.05, SURF_COL.asphalt);
      if (w < 100) rect(marks, rw0, a - l / 2 + 10, a + l / 2 - 10, b - 0.25, b + 0.25, elev + 0.09, yellow);
      else {
        // parking stands
        for (let s = a - l / 2 + 40; s < a + l / 2 - 30; s += 60) rect(marks, rw0, s - 0.25, s + 0.25, b - w / 2 + 10, b + w / 2 * 0.2, elev + 0.09, yellow);
      }
    }
    // connector taxiways from the first parallel taxiway to the runway
    const taxi = (ap.paved ?? []).find((p) => p[3] < 100);
    if (taxi) {
      for (const f of [-0.45, 0, 0.45]) {
        const a = taxi[0] + f * taxi[2];
        rect(surf, rw0, a - 12, a + 12, rw0.width / 2, taxi[1], elev + 0.055, SURF_COL.asphalt);
        rect(marks, rw0, a - 0.25, a + 0.25, rw0.width / 2 + 2, taxi[1], elev + 0.095, yellow);
        // holding point sign (red/white)
        rect(bld, rw0, a + 14, a + 15, rw0.width / 2 + 40, rw0.width / 2 + 42, elev + 1.2, new THREE.Color(0.8, 0.1, 0.1));
      }
    }
    // buildings
    const apron = (ap.paved ?? []).find((p) => p[3] >= 100) ?? [0, rw0.width / 2 + (ap.apron ?? 120) * 0.6, 200, 80];
    const box = (a: number, b: number, l: number, w: number, h: number, c: THREE.Color, yb = elev) => {
      const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [a + (u * l) / 2, b + (v * w) / 2]);
      for (let i = 0; i < 4; i++) {
        const [a0, b0] = corners[i], [a1, b1] = corners[(i + 1) % 4];
        bld.quad([P(rw0, a0, b0, yb), P(rw0, a1, b1, yb), P(rw0, a1, b1, yb + h), P(rw0, a0, b0, yb + h)], c.clone().multiplyScalar(0.85 + 0.15 * (i % 2)));
      }
      bld.quad([P(rw0, corners[0][0], corners[0][1], yb + h), P(rw0, corners[1][0], corners[1][1], yb + h), P(rw0, corners[2][0], corners[2][1], yb + h), P(rw0, corners[3][0], corners[3][1], yb + h)], c.clone().multiplyScalar(0.7));
    };
    const far = apron[1] + apron[3] / 2 + 25;
    for (let i = 0; i < (ap.hangars ?? 0); i++) {
      const a = apron[0] - apron[2] / 2 + 40 + i * 55;
      const big = ap.type === 'international';
      box(a, far + (big ? 20 : 10), big ? 45 : 22, big ? 40 : 18, big ? 16 : 7, new THREE.Color(0.55, 0.58, 0.6));
    }
    if (ap.terminal) box(apron[0] + apron[2] * 0.15, far + 30, Math.min(500, apron[2] * 0.5), 45, 14, new THREE.Color(0.75, 0.75, 0.72));
    if (ap.tower) {
      const ta = apron[0] + apron[2] / 2 + 60, tb = far + 20;
      box(ta, tb, 8, 8, 32, new THREE.Color(0.8, 0.8, 0.78));
      box(ta, tb, 12, 12, 5, new THREE.Color(0.2, 0.28, 0.35), elev + 32);
    }
    // parked vehicles on the apron
    for (let i = 0; i < 5 + (ap.type === 'international' ? 10 : 0); i++) {
      const a = apron[0] - apron[2] / 2 + 30 + ((i * 97) % Math.max(60, apron[2] - 60));
      const b = apron[1] + apron[3] / 2 - 12 - (i % 3) * 6;
      box(a, b, 6, 2.4, 2.2, [new THREE.Color(0.95, 0.8, 0.1), new THREE.Color(0.9, 0.9, 0.9), new THREE.Color(0.85, 0.2, 0.15)][i % 3], elev + 0.1);
    }
    const sg = surf.build(), mg = marks.build(), bg = bld.build();
    bg.computeVertexNormals();
    const sm = new THREE.Mesh(sg, this.surfMat), mm = new THREE.Mesh(mg, this.markMat), bm = new THREE.Mesh(bg, this.buildingMat);
    sm.receiveShadow = true; mm.receiveShadow = true; bm.castShadow = true; bm.receiveShadow = true;
    // these live in world coordinates: put them under the world root (which applies the floating origin)
    for (const m of [sm, mm, bm]) { m.matrixAutoUpdate = false; m.updateMatrix(); group.add(m); }
    disposables.push(sg, mg, bg);
    if (lp.length) {
      const lg = new THREE.BufferGeometry();
      lg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3));
      const ca = new THREE.Float32BufferAttribute(lc, 3);
      lg.setAttribute('color', ca);
      const pts = new THREE.Points(lg, this.lightMat);
      pts.frustumCulled = false;
      group.add(pts);
      disposables.push(lg);
      for (const l of lights) { l.points = pts; if (l.papi) l.papi.colors = ca; }
      if (!lights.length) lights.push({ points: pts, papi: null });
    }
    // windsocks near each runway's first third
    const windsocks: THREE.Object3D[] = [];
    for (const rw of ap.runways.slice(0, 2)) {
      const p = P(rw, -rw.length * 0.3, rw.width / 2 + 40, elev);
      const s = new THREE.Group();
      s.position.copy(p);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 6, 6).translate(0, 3, 0), this.buildingMat);
      const holder = new THREE.Group();
      holder.position.y = 6;
      const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.2, 3.6, 10, 1, true).rotateX(Math.PI / 2).translate(0, 0, 1.8), this.sockMat);
      holder.add(cone);
      s.add(pole, holder);
      windsocks.push(s);
      group.add(s);
      disposables.push(pole.geometry, cone.geometry);
    }
    this.group.add(group);
    this.built.set(ap.id, { geo: g, group, lights, windsocks, disposables });
    void runwayLocal;
  }

  private drop(id: string): void {
    const b = this.built.get(id);
    if (!b) return;
    this.group.remove(b.group);
    for (const d of b.disposables) d.dispose();
    this.built.delete(id);
  }

  /** Wet runways get darker and shinier (reflections); snow-covered ones lighter. */
  setWet(wet: number, snow: number): void {
    const m = this.surfMat;
    m.roughness = 0.85 - 0.6 * wet;
    m.metalness = 0.15 * wet;
    m.color.setRGB(1, 1, 1).multiplyScalar(1 - 0.35 * wet).lerp(new THREE.Color(1.9, 1.95, 2.05), snow * 0.35);
    this.markMat.color.setScalar(1 - 0.25 * wet - 0.4 * snow);
  }

  dispose(): void {
    for (const id of [...this.built.keys()]) this.drop(id);
    this.surfMat.dispose(); this.markMat.dispose(); this.buildingMat.dispose(); this.glassMat.dispose(); this.lightMat.dispose(); this.sockMat.dispose();
  }
}
