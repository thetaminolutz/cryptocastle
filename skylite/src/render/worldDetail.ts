// Renders the man-made world from world/features: towns (instanced buildings with
// lit windows at night), roads and the railway (draped ribbons, bridges), car
// traffic with head/tail lights, a train, ships, the aircraft carrier, wind
// turbines, power lines, the stadium, lighthouses with rotating beams and the
// hidden landmarks. Everything lives in world coordinates under worldRoot.
import * as THREE from 'three';
import {
  buildingsFor, CARRIER, LANDMARKS, LIGHTHOUSES, PYLONS, RAIL, ROADS, samplePath, SHIP_ROUTES, STADIUM, TOWNS, TURBINES, WIRES,
  type Path, type Town
} from '../world/features';
import { terrainHeight, waterLevel } from '../world/terrain';
import { mulberry32 } from '../world/noise';

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _e = new THREE.Euler();
const _smp = new Float32Array(5);

// ------------------------------------------------------------ geometry helpers
/** Merge simple boxes (centre, size, colour) into one non-indexed geometry with vertex colours. */
class BoxBatch {
  pos: number[] = []; nor: number[] = []; col: number[] = [];
  box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, c: THREE.Color, rotY = 0, taper = 1): this {
    const g = new THREE.BoxGeometry(sx, sy, sz).toNonIndexed();
    const p = g.attributes.position, n = g.attributes.normal;
    const cs = Math.cos(rotY), sn = Math.sin(rotY);
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      if (taper !== 1 && y > 0) { x *= taper; z *= taper; }
      const nx = n.getX(i), nz = n.getZ(i);
      this.pos.push(cx + x * cs + z * sn, cy + y, cz - x * sn + z * cs);
      this.nor.push(nx * cs + nz * sn, n.getY(i), -nx * sn + nz * cs);
      this.col.push(c.r, c.g, c.b);
    }
    g.dispose();
    return this;
  }
  geo(g: THREE.BufferGeometry, c: THREE.Color, m?: THREE.Matrix4): this {
    const gg = (g.index ? g.toNonIndexed() : g.clone());
    if (m) gg.applyMatrix4(m);
    gg.computeVertexNormals();
    const p = gg.attributes.position, n = gg.attributes.normal;
    for (let i = 0; i < p.count; i++) { this.pos.push(p.getX(i), p.getY(i), p.getZ(i)); this.nor.push(n.getX(i), n.getY(i), n.getZ(i)); this.col.push(c.r, c.g, c.b); }
    gg.dispose(); g.dispose();
    return this;
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    return g;
  }
}
const C = (r: number, g: number, b: number) => new THREE.Color(r, g, b);

/** Pull ribbons slightly toward the camera so they win the depth test against the terrain (log depth ignores polygon offset). */
function decalBias(m: THREE.Material, k = 0.9985): void {
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>\nmvPosition.xyz *= ${k};\ngl_Position = projectionMatrix * mvPosition;`);
  };
  m.customProgramCacheKey = () => 'decal' + k;
}

interface TownView { town: Town; mesh: THREE.InstancedMesh | null; visible: boolean }

interface Car { path: Path; s: number; dir: 1 | -1; v: number }

export class WorldDetail {
  group = new THREE.Group();
  private disposables: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[] = [];
  private buildingMat: THREE.MeshStandardMaterial;
  private buildingGeo: THREE.BufferGeometry;
  private uNight = { value: 0 };
  private towns: TownView[];
  private glowPoints: THREE.Points;
  private glowMat: THREE.PointsMaterial;
  private lightMat: THREE.PointsMaterial;
  // traffic
  private cars: Car[] = [];
  private carMesh: THREE.InstancedMesh;
  private carLights: THREE.Points;
  private carLightPos: THREE.BufferAttribute;
  // train
  private train: THREE.InstancedMesh | null = null;
  private trainS = 0;
  private trainDir: 1 | -1 = 1;
  private trainWait = 0;
  private trainLight: THREE.Points | null = null;
  // ships & carrier
  private ships: { route: (typeof SHIP_ROUTES)[number]; obj: THREE.Object3D; a: number }[] = [];
  carrier: THREE.Group;
  // turbines, lighthouses, landmarks
  private rotors: THREE.InstancedMesh;
  private rotorAngle = 0;
  private nacelles: THREE.InstancedMesh;
  private beacons: THREE.Points;
  private beams: THREE.Group[] = [];
  private beamMat: THREE.MeshBasicMaterial;
  private floodPoints: THREE.Points;
  landmarkObjs: THREE.Object3D[] = [];
  /** quality: 0 low .. 1 ultra (building draw distance, traffic density) */
  quality = 0.7;

  constructor() {
    // ---- buildings
    this.buildingGeo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    this.buildingMat = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0.05 });
    const uNight = this.uNight;
    this.buildingMat.onBeforeCompile = (sh) => {
      sh.uniforms.uNight = uNight;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vLp;\nvarying vec3 vON;\nvarying float vSeed;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec3 sc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
          vLp = position * sc; vON = normal; vSeed = instanceMatrix[3].x * 0.137 + instanceMatrix[3].z * 0.311;`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uNight;\nvarying vec3 vLp;\nvarying vec3 vON;\nvarying float vSeed;\nfloat h21(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }')
        .replace('#include <color_fragment>', `#include <color_fragment>
          float roof = step(0.5, vON.y);
          float u = abs(vON.x) > 0.5 ? vLp.z : vLp.x;
          vec2 cell = vec2(floor(u / 3.4), floor(vLp.y / 3.3));
          vec2 f = vec2(fract(u / 3.4), fract(vLp.y / 3.3));
          float win = (1.0 - roof) * step(0.22, f.x) * step(f.x, 0.82) * step(0.3, f.y) * step(f.y, 0.82) * step(1.2, vLp.y);
          diffuseColor.rgb = mix(diffuseColor.rgb * mix(1.0, 0.55, roof), vec3(0.16, 0.2, 0.25), win * 0.8);
          float lit = win * step(0.52, h21(cell + vSeed + vON.xz * 7.0));`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          totalEmissiveRadiance += vec3(1.0, 0.78, 0.45) * lit * uNight * 1.6;`);
    };
    this.buildingMat.customProgramCacheKey = () => 'buildings-v1';
    this.disposables.push(this.buildingGeo, this.buildingMat);
    this.towns = TOWNS.map((town) => ({ town, mesh: null, visible: false }));

    // ---- far-away town glow at night
    this.glowMat = new THREE.PointsMaterial({ size: 2.2, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false, toneMapped: false });
    this.lightMat = new THREE.PointsMaterial({ size: 3, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false, toneMapped: false });
    this.disposables.push(this.glowMat, this.lightMat);
    {
      const pos: number[] = [], col: number[] = [];
      const rnd = mulberry32(77);
      for (const t of TOWNS) {
        const n = t.kind === 'city' ? 5000 : t.kind === 'town' ? 700 : 220;
        for (let i = 0; i < n; i++) {
          const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * t.r * 1.05;
          const x = t.x + Math.cos(a) * r, z = t.z + Math.sin(a) * r;
          const h = terrainHeight(x, z);
          if (h < waterLevel(x, z) + 1) continue;
          pos.push(x, h + 6, z);
          const w = rnd();
          col.push(2.2, 1.4 + w * 0.7, 0.6 + w * 0.5);
        }
      }
      // street lights along roads inside towns
      for (const p of ROADS) for (let i = 0; i < p.pts.length / 3; i += 1) {
        const x = p.pts[i * 3], z = p.pts[i * 3 + 2];
        if (!TOWNS.some((t) => Math.hypot(x - t.x, z - t.z) < t.r * 1.2)) continue;
        pos.push(x, p.pts[i * 3 + 1] + 8, z); col.push(2.6, 1.6, 0.6);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      this.glowPoints = new THREE.Points(g, this.glowMat);
      this.glowPoints.frustumCulled = false;
      this.group.add(this.glowPoints);
      this.disposables.push(g);
    }

    // ---- roads & rail
    this.buildPaths();

    // ---- traffic
    {
      const rnd = mulberry32(5);
      for (const p of ROADS) {
        const n = Math.max(1, Math.round(p.len / 1100));
        for (let i = 0; i < n; i++) this.cars.push({ path: p, s: rnd() * p.len, dir: rnd() < 0.5 ? 1 : -1, v: 18 + rnd() * 12 });
      }
      const bb = new BoxBatch().box(0, 0.75, 0, 1.8, 0.8, 4.4, C(1, 1, 1)).box(0, 1.45, 0.3, 1.6, 0.6, 2.3, C(0.55, 0.6, 0.65));
      const g = bb.build();
      const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.5 });
      this.carMesh = new THREE.InstancedMesh(g, m, this.cars.length);
      this.carMesh.frustumCulled = false;
      const palette = [C(0.8, 0.1, 0.1), C(0.9, 0.9, 0.9), C(0.1, 0.1, 0.12), C(0.15, 0.3, 0.7), C(0.5, 0.5, 0.52), C(0.85, 0.75, 0.2), C(0.2, 0.45, 0.25)];
      this.cars.forEach((_, i) => this.carMesh.setColorAt(i, palette[i % palette.length]));
      this.group.add(this.carMesh);
      const lp = new Float32Array(this.cars.length * 2 * 3), lc = new Float32Array(this.cars.length * 2 * 3);
      for (let i = 0; i < this.cars.length; i++) { lc.set([3, 3, 2.6], i * 6); lc.set([2.5, 0.1, 0.05], i * 6 + 3); }
      const lg = new THREE.BufferGeometry();
      this.carLightPos = new THREE.BufferAttribute(lp, 3);
      this.carLightPos.setUsage(THREE.DynamicDrawUsage);
      lg.setAttribute('position', this.carLightPos);
      lg.setAttribute('color', new THREE.BufferAttribute(lc, 3));
      this.carLights = new THREE.Points(lg, this.lightMat);
      this.carLights.frustumCulled = false;
      this.group.add(this.carLights);
      this.disposables.push(g, m, lg);
    }

    // ---- train
    if (RAIL[0]) {
      const bb = new BoxBatch().box(0, 2.3, 0, 3.0, 3.6, 22, C(0.75, 0.12, 0.1)).box(0, 4.2, 0, 2.6, 0.3, 21, C(0.3, 0.3, 0.32)).box(0, 2.6, 0, 3.05, 0.8, 21.6, C(0.15, 0.2, 0.3));
      const g = bb.build();
      const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.3 });
      this.train = new THREE.InstancedMesh(g, m, 8);
      this.train.frustumCulled = false;
      this.group.add(this.train);
      const tg = new THREE.BufferGeometry();
      tg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
      tg.setAttribute('color', new THREE.BufferAttribute(new Float32Array([3, 3, 2.4]), 3));
      this.trainLight = new THREE.Points(tg, this.lightMat);
      this.trainLight.frustumCulled = false;
      this.group.add(this.trainLight);
      this.disposables.push(g, m, tg);
    }

    // ---- ships
    const hullMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.2 });
    const wakeMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false });
    this.disposables.push(hullMat, wakeMat);
    for (const r of SHIP_ROUTES) {
      const bb = new BoxBatch();
      let L = 12;
      if (r.kind === 'cargo') {
        L = 180;
        bb.box(0, 2, 0, 26, 16, 170, C(0.15, 0.2, 0.3)).box(0, -3, 0, 24, 6, 166, C(0.5, 0.1, 0.08)).box(0, 13, 72, 20, 14, 14, C(0.9, 0.9, 0.88));
        const cc = [C(0.7, 0.2, 0.1), C(0.1, 0.4, 0.6), C(0.8, 0.6, 0.1), C(0.2, 0.5, 0.25)];
        for (let k = 0; k < 10; k++) for (let j = 0; j < 3; j++) bb.box((j - 1) * 7.5, 12 + (k % 2) * 2.6, -70 + k * 13, 7, 5 + (k % 2) * 2.6, 12, cc[(k + j) % 4]);
      } else if (r.kind === 'ferry') {
        L = 95;
        bb.box(0, 2, 0, 18, 10, 92, C(0.92, 0.92, 0.9)).box(0, -2, 0, 16, 4, 88, C(0.1, 0.25, 0.45)).box(0, 9, -8, 16, 6, 60, C(0.95, 0.95, 0.95)).box(0, 13, -20, 12, 4, 16, C(0.2, 0.3, 0.4)).box(0, 15, 10, 4, 6, 5, C(0.8, 0.2, 0.15));
      } else {
        bb.box(0, 0.5, 0, 3, 1.4, 11, C(0.95, 0.95, 0.95), 0, 0.9).box(0, 7.5, -1, 0.2, 13, 0.2, C(0.7, 0.7, 0.7)).geo(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 2, -0.8), new THREE.Vector3(0, 13.5, -1), new THREE.Vector3(0, 2, 4.5)]), C(0.96, 0.96, 0.92));
      }
      const g = bb.build();
      const mesh = new THREE.Mesh(g, hullMat);
      const obj = new THREE.Group();
      obj.add(mesh);
      const wake = new THREE.Mesh(new THREE.PlaneGeometry(L * 0.25, L * 2.2).rotateX(-Math.PI / 2).translate(0, 0.25, L * 1.4), wakeMat);
      obj.add(wake);
      decalBias(wakeMat, 0.999);
      this.group.add(obj);
      this.ships.push({ route: r, obj, a: r.phase * Math.PI * 2 });
      this.disposables.push(g, wake.geometry);
    }

    // ---- carrier
    this.carrier = this.buildCarrier();
    this.group.add(this.carrier);

    // ---- turbines
    {
      const tower = new BoxBatch().geo(new THREE.CylinderGeometry(1.6, 2.6, 85, 10, 1, true).translate(0, 42.5, 0), C(0.92, 0.93, 0.94)).build();
      const nac = new BoxBatch().box(0, 85, -1, 3.2, 3.4, 10, C(0.92, 0.93, 0.94)).build();
      const blade = new BoxBatch();
      for (let k = 0; k < 3; k++) {
        const m = new THREE.Matrix4().makeRotationZ((k * Math.PI * 2) / 3).multiply(new THREE.Matrix4().makeTranslation(0, 23, 0));
        blade.geo(new THREE.BoxGeometry(2.4, 44, 0.5), C(0.95, 0.95, 0.96), m);
      }
      blade.geo(new THREE.SphereGeometry(1.8, 10, 6), C(0.9, 0.9, 0.9));
      const bg = blade.build();
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 });
      const tm = new THREE.InstancedMesh(tower, mat, TURBINES.length);
      this.nacelles = new THREE.InstancedMesh(nac, mat, TURBINES.length);
      this.rotors = new THREE.InstancedMesh(bg, mat, TURBINES.length);
      TURBINES.forEach((t, i) => { _m.makeTranslation(t.x, t.y - 2, t.z); tm.setMatrixAt(i, _m); });
      for (const im of [tm, this.nacelles, this.rotors]) { im.frustumCulled = false; this.group.add(im); }
      const bp = new Float32Array(TURBINES.length * 3);
      TURBINES.forEach((t, i) => bp.set([t.x, t.y + 87.5, t.z], i * 3));
      const bgeo = new THREE.BufferGeometry();
      bgeo.setAttribute('position', new THREE.BufferAttribute(bp, 3));
      bgeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(TURBINES.length * 3).fill(0).map((_, k) => (k % 3 === 0 ? 3 : 0.05)), 3));
      this.beacons = new THREE.Points(bgeo, new THREE.PointsMaterial({ size: 4, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false, toneMapped: false }));
      this.beacons.frustumCulled = false;
      this.group.add(this.beacons);
      this.disposables.push(tower, nac, bg, mat, bgeo, this.beacons.material as THREE.Material);
    }

    // ---- power lines
    {
      const pb = new BoxBatch();
      const steel = C(0.55, 0.57, 0.6);
      for (const s of [-1, 1]) for (const t of [-1, 1]) pb.box(s * 2.6, 18, t * 2.6, 0.5, 36, 0.5, steel);
      pb.box(0, 20, 0, 3, 40, 3, steel, 0, 0.35);
      pb.box(0, 36, 0, 22, 0.7, 1, steel).box(0, 42, 0, 4, 0.5, 1, steel);
      for (let y = 6; y < 34; y += 7) pb.box(0, y, 0, 5.5, 0.3, 5.5, steel);
      const g = pb.build();
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.4 });
      const im = new THREE.InstancedMesh(g, mat, PYLONS.length);
      PYLONS.forEach((p, i) => { _q.setFromAxisAngle(_p.set(0, 1, 0), p.yaw); _m.compose(_s.set(p.x, p.y - 1, p.z), _q, _p.set(1, 1, 1)); im.setMatrixAt(i, _m); });
      im.frustumCulled = false;
      this.group.add(im);
      const wp: number[] = [];
      for (const w of WIRES) {
        const S = 10;
        for (let k = 0; k < S; k++) for (const t of [k / S, (k + 1) / S]) {
          wp.push(w.x + (w.x2! - w.x) * t, w.y0 + (w.y2! - w.y0) * t - w.sag! * 4 * t * (1 - t), w.z + (w.z2! - w.z) * t);
        }
      }
      const wg = new THREE.BufferGeometry();
      wg.setAttribute('position', new THREE.Float32BufferAttribute(wp, 3));
      const wm = new THREE.LineBasicMaterial({ color: 0x2a2c30 });
      const lines = new THREE.LineSegments(wg, wm);
      lines.frustumCulled = false;
      this.group.add(lines);
      this.disposables.push(g, mat, wg, wm);
    }

    // ---- stadium
    {
      const st = STADIUM;
      const prof = [new THREE.Vector2(0.62, 0), new THREE.Vector2(1, 0), new THREE.Vector2(1, st.h), new THREE.Vector2(0.97, st.h), new THREE.Vector2(0.66, 4)];
      const bowl = new THREE.LatheGeometry(prof, 48);
      bowl.scale(st.rx, 1, st.rz);
      const bb = new BoxBatch().geo(bowl, C(0.75, 0.76, 0.8));
      bb.geo(new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2).scale(st.rx * 0.62, 1, st.rz * 0.62).translate(0, 0.3, 0), C(0.18, 0.45, 0.16));
      bb.box(0, 0.35, 0, 1, 0.05, 105, C(0.9, 0.9, 0.9)).box(0, 0.35, 0, 68, 0.05, 1, C(0.9, 0.9, 0.9));
      const lpos: number[] = [], lcol: number[] = [];
      for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const x = sx * st.rx * 0.85, z = sz * st.rz * 0.85;
        bb.box(x, 25, z, 1.4, 50, 1.4, C(0.5, 0.5, 0.52)).box(x, 50, z, 10, 5, 1.2, C(0.3, 0.3, 0.32), Math.atan2(x, z));
        for (let k = 0; k < 6; k++) { lpos.push(st.x + x + (k - 2.5) * 1.5, st.y + 50, st.z + z); lcol.push(3, 3, 2.8); }
      }
      const g = bb.build();
      g.translate(st.x, st.y - 0.5, st.z);
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide });
      this.group.add(new THREE.Mesh(g, mat));
      const fg = new THREE.BufferGeometry();
      fg.setAttribute('position', new THREE.Float32BufferAttribute(lpos, 3));
      fg.setAttribute('color', new THREE.Float32BufferAttribute(lcol, 3));
      this.floodPoints = new THREE.Points(fg, this.lightMat);
      this.group.add(this.floodPoints);
      this.disposables.push(g, mat, fg);
    }

    // ---- lighthouses
    this.beamMat = new THREE.MeshBasicMaterial({ color: 0xfff3c8, transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    this.disposables.push(this.beamMat);
    {
      const beamGeo = new THREE.ConeGeometry(60, 900, 16, 1, true).translate(0, -450, 0).rotateX(-Math.PI / 2);
      this.disposables.push(beamGeo);
      for (const lh of LIGHTHOUSES) {
        const bb = new BoxBatch();
        for (let k = 0; k < 6; k++) {
          const y0 = (k * lh.h) / 6, r0 = 4 - (k / 6) * 1.6, r1 = 4 - ((k + 1) / 6) * 1.6;
          bb.geo(new THREE.CylinderGeometry(r1, r0, lh.h / 6, 16, 1, true).translate(0, y0 + lh.h / 12, 0), k % 2 ? C(0.85, 0.1, 0.08) : C(0.95, 0.95, 0.95));
        }
        bb.geo(new THREE.CylinderGeometry(2.6, 2.6, 3.5, 12).translate(0, lh.h + 1.8, 0), C(1, 0.95, 0.7));
        bb.geo(new THREE.ConeGeometry(3, 2.5, 12).translate(0, lh.h + 4.8, 0), C(0.15, 0.15, 0.15));
        bb.box(5, 2, 0, 8, 4, 6, C(0.9, 0.88, 0.8));
        const g = bb.build();
        const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, emissive: 0x000000 }));
        m.position.set(lh.x, lh.y - 0.5, lh.z);
        this.group.add(m);
        const beam = new THREE.Group();
        beam.position.set(lh.x, lh.y + lh.h + 1.8, lh.z);
        const b1 = new THREE.Mesh(beamGeo, this.beamMat), b2 = new THREE.Mesh(beamGeo, this.beamMat);
        b2.rotation.y = Math.PI;
        beam.add(b1, b2);
        this.group.add(beam);
        this.beams.push(beam);
        this.disposables.push(g, m.material as THREE.Material);
      }
    }

    // ---- landmarks
    this.buildLandmarks();
  }

  private buildPaths(): void {
    const roadMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
    decalBias(roadMat);
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x8a8a86, roughness: 0.9 });
    this.disposables.push(roadMat, pillarMat);
    const pillars: THREE.Matrix4[] = [];
    const ribbon = (paths: Path[], parts: { off: number; w: number; c: THREE.Color; dy: number }[]) => {
      const pos: number[] = [], col: number[] = [], nor: number[] = [];
      for (const p of paths) {
        const n = p.pts.length / 3;
        for (const part of parts) for (let i = 0; i < n - 1; i++) {
          const q: number[][] = [];
          for (const k of [i, i + 1]) {
            const x = p.pts[k * 3], y = p.pts[k * 3 + 1], z = p.pts[k * 3 + 2];
            const k0 = Math.max(0, k - 1), k1 = Math.min(n - 1, k + 1);
            let dx = p.pts[k1 * 3] - p.pts[k0 * 3], dz = p.pts[k1 * 3 + 2] - p.pts[k0 * 3 + 2];
            const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
            const px = -dz, pz = dx;
            for (const sd of [-1, 1]) {
              const o = part.off + sd * part.w / 2;
              const xx = x + px * o, zz = z + pz * o;
              const yy = p.bridge[k] ? y : Math.max(y, terrainHeight(xx, zz) + 0.3);
              q.push([xx, yy + part.dy, zz]);
            }
          }
          const [a, b, c2, d] = q; // a,b at i (left,right), c2,d at i+1
          for (const v of [a, c2, b, b, c2, d]) { pos.push(v[0], v[1], v[2]); col.push(part.c.r, part.c.g, part.c.b); nor.push(0, 1, 0); }
        }
        for (let i = 0; i < n; i += 2) if (p.bridge[i]) {
          const x = p.pts[i * 3], y = p.pts[i * 3 + 1], z = p.pts[i * 3 + 2];
          const g = Math.min(terrainHeight(x, z), waterLevel(x, z) - 0.5) - 3;
          if (y - g > 2) pillars.push(new THREE.Matrix4().compose(_p.set(x, (y + g) / 2 - 0.6, z), _q.identity(), _s.set(2.2, y - g, 2.2)));
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      const m = new THREE.Mesh(g, roadMat);
      m.frustumCulled = false;
      m.receiveShadow = true;
      this.group.add(m);
      this.disposables.push(g);
    };
    ribbon(ROADS, [{ off: 0, w: 9, c: C(0.16, 0.16, 0.17), dy: 0 }, { off: 0, w: 0.25, c: C(0.75, 0.75, 0.7), dy: 0.02 }]);
    ribbon(RAIL, [{ off: 0, w: 5, c: C(0.33, 0.3, 0.27), dy: 0 }, { off: -0.75, w: 0.12, c: C(0.45, 0.42, 0.4), dy: 0.15 }, { off: 0.75, w: 0.12, c: C(0.45, 0.42, 0.4), dy: 0.15 }]);
    const pg = new THREE.BoxGeometry(1, 1, 1);
    const im = new THREE.InstancedMesh(pg, pillarMat, Math.max(1, pillars.length));
    pillars.forEach((m, i) => im.setMatrixAt(i, m));
    im.count = pillars.length;
    im.frustumCulled = false;
    this.group.add(im);
    this.disposables.push(pg);
  }

  private buildCarrier(): THREE.Group {
    const cv = CARRIER, D = cv.deck, L = cv.length, B = cv.beam;
    const bb = new BoxBatch();
    const gray = C(0.42, 0.44, 0.47), deck = C(0.2, 0.21, 0.22), white = C(0.9, 0.9, 0.9), yellow = C(0.85, 0.7, 0.1);
    // hull: stacked, slightly flared; bow taper
    bb.box(0, D / 2 - 6, 0, B - 12, D + 4, L - 30, gray);
    bb.geo(new THREE.CylinderGeometry(0.01, (B - 12) / 2, 30, 4, 1).rotateX(-Math.PI / 2).rotateZ(Math.PI / 4).scale(1, (D + 4) / (B - 12) * 1.4, 1).translate(0, D / 2 - 6, -(L - 30) / 2 - 15), gray);
    bb.box(0, D - 1, -5, B, 2, L - 10, gray);
    bb.box(0, D + 0.05, -5, B - 1, 0.1, L - 11, deck);
    // deck markings: centreline, edges, landing area box, numbers block
    for (let z = -L / 2 + 20; z < L / 2 - 20; z += 12) bb.box(0, D + 0.12, z, 0.6, 0.05, 6, white);
    bb.box(-B / 2 + 2, D + 0.12, -5, 0.4, 0.05, L - 14, white).box(B / 2 - 9, D + 0.12, -5, 0.4, 0.05, L - 14, yellow);
    bb.box(0, D + 0.12, L / 2 - 30, 22, 0.05, 0.6, white).box(0, D + 0.12, L / 2 - 70, 22, 0.05, 0.6, white);
    // arrestor wires (visual)
    for (let k = 0; k < 4; k++) bb.box(0, D + 0.15, L / 2 - 40 - k * 12, 26, 0.08, 0.15, C(0.1, 0.1, 0.1));
    // island
    bb.box(17, D + 9, 10, 9, 18, 32, gray).box(17, D + 20, 6, 7, 4, 14, C(0.15, 0.2, 0.28)).box(17, D + 27, 8, 1.2, 12, 1.2, gray).box(17, D + 31, 8, 8, 0.6, 1, gray);
    const g = bb.build();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.2 });
    const grp = new THREE.Group();
    const mesh = new THREE.Mesh(g, mat);
    mesh.castShadow = true; mesh.receiveShadow = true;
    grp.add(mesh);
    // deck edge lights
    const lp: number[] = [], lc: number[] = [];
    for (let z = -L / 2 + 10; z < L / 2 - 10; z += 10) for (const x of [-B / 2 + 1, B / 2 - 8]) { lp.push(x, D + 0.3, z); lc.push(2.5, 2.5, 2.2); }
    for (let x = -10; x <= 10; x += 2.5) { lp.push(x, D + 0.3, L / 2 - 8); lc.push(0.2, 2.5, 0.3); }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3));
    lg.setAttribute('color', new THREE.Float32BufferAttribute(lc, 3));
    grp.add(new THREE.Points(lg, this.lightMat));
    // the model is built with the bow toward -Z; rotate to the deck heading
    grp.position.set(cv.x, 0, cv.z);
    grp.rotation.y = -(cv.heading * Math.PI) / 180;
    this.disposables.push(g, mat, lg);
    return grp;
  }

  private buildLandmarks(): void {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
    this.disposables.push(mat);
    for (const lm of LANDMARKS) {
      const bb = new BoxBatch();
      const stone = C(0.5, 0.48, 0.45);
      switch (lm.kind) {
        case 'stones':
          for (let k = 0; k < 14; k++) {
            const a = (k / 14) * Math.PI * 2;
            bb.box(Math.cos(a) * 22, 3, Math.sin(a) * 22, 2.4, 7, 1.4, stone, -a + Math.PI / 2);
            if (k % 2 === 0) { const a2 = a + Math.PI / 14; bb.box(Math.cos(a2) * 22, 7, Math.sin(a2) * 22, 1.8, 1, 8, stone, -a2); }
          }
          bb.box(0, 1, 0, 4, 2, 2, stone);
          break;
        case 'pyramid':
          bb.geo(new THREE.ConeGeometry(57, 42, 4, 1).rotateY(Math.PI / 4).translate(0, 19, 0), C(0.8, 0.68, 0.46));
          break;
        case 'arch':
          bb.box(-45, 34, 0, 28, 72, 24, C(0.62, 0.36, 0.24), 0, 0.8).box(45, 34, 0, 28, 72, 24, C(0.6, 0.34, 0.22), 0, 0.8).box(0, 68, 0, 120, 18, 22, C(0.64, 0.38, 0.25));
          break;
        case 'geoglyph': {
          // a giant bird outline in pale chalk lines
          const pts: [number, number][] = [[-120, 0], [-40, -20], [0, -60], [20, -20], [130, -10], [20, 10], [10, 70], [-30, 20], [-120, 0]];
          for (let k = 0; k < pts.length - 1; k++) {
            const [x0, z0] = pts[k], [x1, z1] = pts[k + 1];
            const L = Math.hypot(x1 - x0, z1 - z0);
            bb.box((x0 + x1) / 2, 0.1, (z0 + z1) / 2, 3, 0.2, L, C(0.9, 0.88, 0.8), Math.atan2(x1 - x0, z1 - z0));
          }
          break;
        }
        case 'wreck':
          bb.box(0, 0, 0, 9, 8, 46, C(0.3, 0.22, 0.16), 0, 0.85).box(0, 7, -6, 0.6, 14, 0.6, C(0.25, 0.2, 0.15));
          break;
        case 'dome':
          bb.geo(new THREE.SphereGeometry(16, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 6, 0), C(0.88, 0.88, 0.86));
          bb.geo(new THREE.CylinderGeometry(16, 16, 6, 20, 1, true).translate(0, 3, 0), C(0.7, 0.7, 0.68));
          bb.box(26, 6, 0, 10, 12, 8, C(0.55, 0.55, 0.5));
          break;
      }
      const g = bb.build();
      const m = new THREE.Mesh(g, mat);
      m.position.set(lm.x, lm.y - (lm.kind === 'geoglyph' ? -0.2 : 0.5), lm.z);
      if (lm.kind === 'wreck') { m.rotation.set(0.35, 0.6, 0.25); m.position.y = lm.y - 2.5; }
      this.group.add(m);
      this.landmarkObjs.push(m);
      this.disposables.push(g);
    }
    // geoglyphs sit on the ground: bias them toward the camera like roads
    const gl = this.landmarkObjs[LANDMARKS.findIndex((l) => l.kind === 'geoglyph')] as THREE.Mesh | undefined;
    if (gl) { const gm = mat.clone(); decalBias(gm, 0.999); gl.material = gm; this.disposables.push(gm); }
  }

  // ------------------------------------------------------------ per frame
  update(dt: number, cam: THREE.Vector3, night: number, windFrom: number, windSpeed: number, time: number): void {
    this.uNight.value = night;
    // towns: build when near, show/hide by distance
    const range = 9000 + this.quality * 9000;
    for (const tv of this.towns) {
      const d = Math.hypot(cam.x - tv.town.x, cam.z - tv.town.z) - tv.town.r;
      const want = d < range * (tv.town.kind === 'city' ? 1.4 : 1);
      if (want && !tv.mesh) {
        const bl = buildingsFor(tv.town);
        const im = new THREE.InstancedMesh(this.buildingGeo, this.buildingMat, Math.max(1, bl.length));
        const palette = [C(0.85, 0.8, 0.72), C(0.75, 0.72, 0.68), C(0.8, 0.62, 0.5), C(0.6, 0.62, 0.66), C(0.9, 0.88, 0.84), C(0.55, 0.6, 0.68), C(0.7, 0.75, 0.8)];
        bl.forEach((b, i) => {
          _q.setFromAxisAngle(_p.set(0, 1, 0), b.yaw);
          _m.compose(_p.set(b.x, b.y, b.z), _q, _s.set(b.w, b.h, b.d));
          im.setMatrixAt(i, _m);
          im.setColorAt(i, palette[(i * 7 + b.style * 3) % palette.length].clone().multiplyScalar(b.style === 2 ? 0.85 : 1));
        });
        im.count = bl.length;
        im.computeBoundingSphere();
        im.castShadow = true; im.receiveShadow = true;
        this.group.add(im);
        tv.mesh = im;
      }
      if (tv.mesh) {
        tv.mesh.visible = want;
        if (!want && d > range * 2) { this.group.remove(tv.mesh); tv.mesh.dispose(); tv.mesh = null; }
      }
    }
    this.glowMat.opacity = clamp(night * 1.3, 0, 1);
    this.glowPoints.visible = night > 0.05;
    this.lightMat.opacity = clamp(0.15 + night * 1.2, 0, 1);

    // traffic
    const lp = this.carLightPos.array as Float32Array;
    const near2 = (5000 + this.quality * 4000) ** 2;
    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      c.s += c.v * c.dir * dt;
      if (c.s > c.path.len) { c.s = c.path.len; c.dir = -1; } else if (c.s < 0) { c.s = 0; c.dir = 1; }
      const sp = samplePath(c.path, c.s, _smp);
      const dx = sp[3] * c.dir, dz = sp[4] * c.dir;
      const x = sp[0] - dz * 2.2, z = sp[2] + dx * 2.2; // drive on the right
      const far = (x - cam.x) ** 2 + (z - cam.z) ** 2 > near2;
      _q.setFromAxisAngle(_p.set(0, 1, 0), Math.atan2(-dx, -dz));
      _m.compose(_p.set(x, sp[1], z), _q, far ? _s.set(0, 0, 0) : _s.set(1, 1, 1));
      this.carMesh.setMatrixAt(i, _m);
      lp[i * 6] = x + dx * 2.3; lp[i * 6 + 1] = sp[1] + 0.8; lp[i * 6 + 2] = z + dz * 2.3;
      lp[i * 6 + 3] = x - dx * 2.3; lp[i * 6 + 4] = sp[1] + 0.8; lp[i * 6 + 5] = z - dz * 2.3;
    }
    this.carMesh.instanceMatrix.needsUpdate = true;
    this.carLightPos.needsUpdate = true;
    this.carLights.visible = night > 0.1;

    // train shuttles along the line, waiting at each end
    if (this.train && RAIL[0]) {
      const p = RAIL[0];
      if (this.trainWait > 0) this.trainWait -= dt;
      else {
        this.trainS += 38 * this.trainDir * dt;
        if (this.trainS > p.len - 10) { this.trainS = p.len - 10; this.trainDir = -1; this.trainWait = 45; }
        if (this.trainS < 200) { this.trainS = 200; this.trainDir = 1; this.trainWait = 45; }
      }
      for (let k = 0; k < 8; k++) {
        const sp = samplePath(p, this.trainS - this.trainDir * k * 23, _smp);
        _q.setFromAxisAngle(_p.set(0, 1, 0), Math.atan2(-sp[3], -sp[4]));
        _m.compose(_p.set(sp[0], sp[1], sp[2]), _q, _s.set(1, 1, 1));
        this.train.setMatrixAt(k, _m);
        if (k === 0 && this.trainLight) {
          const a = this.trainLight.geometry.attributes.position as THREE.BufferAttribute;
          a.setXYZ(0, sp[0] + sp[3] * this.trainDir * 11.5, sp[1] + 2.5, sp[2] + sp[4] * this.trainDir * 11.5);
          a.needsUpdate = true;
        }
      }
      this.train.instanceMatrix.needsUpdate = true;
    }

    // ships sail their loops
    for (const s of this.ships) {
      const r = s.route;
      const R = (r.rx + r.rz) / 2;
      s.a += (r.speed / R) * dt;
      const x = r.cx + Math.cos(s.a) * r.rx, z = r.cz + Math.sin(s.a) * r.rz;
      const tx = -Math.sin(s.a) * r.rx, tz = Math.cos(s.a) * r.rz; // direction of travel
      s.obj.position.set(x, waterLevel(x, z) + Math.sin(time * 0.7 + r.phase * 9) * 0.25, z);
      s.obj.rotation.set(Math.sin(time * 0.5 + r.phase) * 0.015, Math.atan2(-tx, -tz), Math.sin(time * 0.4 + r.phase * 3) * (r.kind === 'sail' ? 0.12 : 0.02));
      s.obj.visible = (x - cam.x) ** 2 + (z - cam.z) ** 2 < 40000 ** 2;
    }

    // turbines face the wind; rotor speed follows wind speed
    this.rotorAngle += dt * clamp(windSpeed / 12, 0.05, 1.6) * 1.6;
    const yaw = windFrom; // rotor faces into the wind
    for (let i = 0; i < TURBINES.length; i++) {
      const t = TURBINES[i];
      _q.setFromAxisAngle(_p.set(0, 1, 0), -yaw);
      _m.compose(_p.set(t.x, t.y - 2, t.z), _q, _s.set(1, 1, 1));
      this.nacelles.setMatrixAt(i, _m);
      _e.set(0, -yaw, this.rotorAngle + t.phase, 'YXZ');
      _q.setFromEuler(_e);
      const fx = -Math.sin(-yaw) * 6.5, fz = -Math.cos(-yaw) * 6.5; // hub ahead of the tower
      _m.compose(_p.set(t.x + fx, t.y + t.hub - 2, t.z + fz), _q, _s.set(1, 1, 1));
      this.rotors.setMatrixAt(i, _m);
    }
    this.nacelles.instanceMatrix.needsUpdate = true;
    this.rotors.instanceMatrix.needsUpdate = true;
    const blink = (time % 1.5) < 0.6;
    this.beacons.visible = blink;
    (this.beacons.material as THREE.PointsMaterial).opacity = 0.35 + night * 0.65;

    // lighthouse beams rotate, visible at night and in poor light
    this.beamMat.opacity = 0.22 * night;
    for (let i = 0; i < this.beams.length; i++) {
      this.beams[i].visible = night > 0.05;
      this.beams[i].rotation.y = time * 0.9 + LIGHTHOUSES[i].phase;
    }
    this.floodPoints.visible = night > 0.3;
  }

  dispose(): void {
    for (const tv of this.towns) tv.mesh?.dispose();
    for (const d of this.disposables) d.dispose();
    this.carMesh.dispose();
    this.train?.dispose();
    this.rotors.dispose(); this.nacelles.dispose();
  }
}
