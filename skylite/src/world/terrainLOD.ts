// Quadtree terrain streaming. Nodes are meshed in a worker pool; a node is only split
// once all four children are ready, so there are never holes. Vertices geomorph toward
// the parent level near the LOD boundary (vertex shader), so there is no popping.
import * as THREE from 'three';
import { cloudData, CLOUD_S, CLOUD_PERIOD } from './cloudField';
import { GRID, LEAF_SIZE, WORLD_HALF } from './terrain';
import type { NodeRequest, NodeResult } from './terrainWorker';
import TerrainWorker from './terrainWorker?worker';

const V = GRID + 1;
const K = 2.5; // split when camera distance < K × node size

interface Node {
  id: number;
  cx: number; cz: number; size: number; level: number;
  state: 'none' | 'pending' | 'ready';
  mesh: THREE.Mesh | null;
  trees: THREE.InstancedMesh[];
  minH: number; maxH: number;
  children: Node[] | null;
  parent: Node | null;
  lastUsed: number;
}

export interface TerrainUniforms {
  uOrigin: { value: THREE.Vector3 };
  uCloudMap: { value: THREE.DataTexture };
  /** x coverage, y/z cloud-field offset (wind drift + sun projection), w shadow strength */
  uCloud: { value: THREE.Vector4 };
  /** season tint multiplier for the ground */
  uTint: { value: THREE.Color };
  uDetail: { value: THREE.Texture | null };
  uTreeFade: { value: THREE.Vector2 };
}

function makeIndex(): THREE.BufferAttribute {
  const idx: number[] = [];
  for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
    const a = j * V + i, b = a + 1, d = a + V, c = d + 1;
    idx.push(a, c, b, a, d, c); // diagonal a→c matches meshHeight()
  }
  // skirts (both windings so they hide cracks from any side)
  const base = V * V;
  const edge: number[] = [];
  for (let i = 0; i < V; i++) edge.push(i);
  for (let j = 1; j < V; j++) edge.push(j * V + GRID);
  for (let i = GRID - 1; i >= 0; i--) edge.push(GRID * V + i);
  for (let j = GRID - 1; j >= 1; j--) edge.push(j * V);
  const n = edge.length;
  for (let e = 0; e < n; e++) {
    const k0 = edge[e], k1 = edge[(e + 1) % n];
    const s0 = base + e, s1 = base + ((e + 1) % n);
    idx.push(k0, s0, k1, k1, s0, s1, k0, k1, s0, k1, s1, s0);
  }
  return new THREE.BufferAttribute(new Uint32Array(idx), 1);
}

function detailTexture(): THREE.DataTexture {
  // tileable value-noise detail (grey around 1.0) for close-range ground texture
  const S = 256;
  const data = new Uint8Array(S * S * 4);
  const rnd = (i: number, j: number) => { const h = Math.sin(((i % S) * 127.1 + (j % S) * 311.7)) * 43758.5453; return h - Math.floor(h); };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let v = 0, a = 0.5, f = 8;
    for (let o = 0; o < 4; o++) {
      const fx = (x / S) * f, fy = (y / S) * f;
      const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, w = fy - j;
      const su = u * u * (3 - 2 * u), sw = w * w * (3 - 2 * w);
      const m = f;
      const n00 = rnd(i % m, j % m), n10 = rnd((i + 1) % m, j % m), n01 = rnd(i % m, (j + 1) % m), n11 = rnd((i + 1) % m, (j + 1) % m);
      v += a * (n00 * (1 - su) * (1 - sw) + n10 * su * (1 - sw) + n01 * (1 - su) * sw + n11 * su * sw);
      a *= 0.5; f *= 2;
    }
    const g = Math.round(110 + v * 130);
    const k = (y * S + x) * 4;
    data[k] = g; data[k + 1] = g; data[k + 2] = g; data[k + 3] = 255;
  }
  const t = new THREE.DataTexture(data, S, S);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

function treeGeometries(): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const paint = (g: THREE.BufferGeometry, c: THREE.Color) => {
    const n = g.getAttribute('position').count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  };
  const merge = (parts: THREE.BufferGeometry[]) => {
    const geoms = parts.map((g) => (g.index ? g.toNonIndexed() : g));
    let n = 0;
    for (const g of geoms) n += g.getAttribute('position').count;
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
    let o = 0;
    for (const g of geoms) {
      pos.set(g.getAttribute('position').array as Float32Array, o * 3);
      nor.set(g.getAttribute('normal').array as Float32Array, o * 3);
      col.set(g.getAttribute('color').array as Float32Array, o * 3);
      o += g.getAttribute('position').count;
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    out.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return out;
  };
  const trunk = () => paint(new THREE.CylinderGeometry(0.18, 0.28, 3, 5).translate(0, 1.5, 0), new THREE.Color(0.25, 0.17, 0.1));
  const conifer = merge([
    trunk(),
    paint(new THREE.ConeGeometry(2.6, 7, 7).translate(0, 5.5, 0), new THREE.Color(0.09, 0.2, 0.1)),
    paint(new THREE.ConeGeometry(1.9, 5, 7).translate(0, 9, 0), new THREE.Color(0.1, 0.23, 0.11))
  ]);
  const leafy = merge([
    trunk(),
    paint(new THREE.IcosahedronGeometry(3.2, 0).scale(1, 0.85, 1).translate(0, 6, 0), new THREE.Color(0.17, 0.3, 0.12)),
    paint(new THREE.IcosahedronGeometry(2.2, 0).translate(1.3, 7.6, 0.6), new THREE.Color(0.2, 0.34, 0.13))
  ]);
  return [leafy, conifer];
}

export class TerrainLOD {
  root: Node;
  group = new THREE.Group();
  material: THREE.MeshStandardMaterial;
  treeMaterial: THREE.MeshLambertMaterial;
  uniforms: TerrainUniforms;
  private index = makeIndex();
  private workers: Worker[] = [];
  private busy: boolean[] = [];
  private queue: Node[] = [];
  private byId = new Map<number, Node>();
  private nextId = 1;
  private frame = 0;
  private treeGeo = treeGeometries();
  treeDensityScale = 1;
  maxLevelOffset = 0; // >0 coarser (low presets)
  pendingCount = 0;
  nodesRendered = 0;
  private camW = new THREE.Vector3();
  private camAgl = 0;

  constructor(workerCount: number) {
    this.uniforms = {
      uOrigin: { value: new THREE.Vector3() },
      uCloudMap: { value: (() => { const t = new THREE.DataTexture(cloudData, CLOUD_S, CLOUD_S); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t; })() },
      uCloud: { value: new THREE.Vector4(0, 0, 0, 0) },
      uTint: { value: new THREE.Color(1, 1, 1) },
      uDetail: { value: detailTexture() },
      uTreeFade: { value: new THREE.Vector2(1500, 1900) }
    };
    this.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.93, metalness: 0 });
    const u = this.uniforms;
    this.material.onBeforeCompile = (sh) => {
      sh.uniforms.uOrigin = u.uOrigin;
      sh.uniforms.uDetail = u.uDetail;
      sh.uniforms.uCloudMap = u.uCloudMap;
      sh.uniforms.uCloud = u.uCloud;
      sh.uniforms.uTint = u.uTint;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec2 aMorph;\nvarying vec3 vWorldT;\nvarying float vDist;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec4 wpM = modelMatrix * vec4(position, 1.0);
          float dM = distance(wpM.xyz, cameraPosition);
          transformed.y += aMorph.x * smoothstep(1.6 * aMorph.y, 1.95 * aMorph.y, dM);
          vWorldT = (modelMatrix * vec4(transformed, 1.0)).xyz;
          vDist = dM;`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uOrigin;\nuniform sampler2D uDetail;\nuniform sampler2D uCloudMap;\nuniform vec4 uCloud;\nuniform vec3 uTint;\nvarying vec3 vWorldT;\nvarying float vDist;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec2 wp = vWorldT.xz + uOrigin.xz;
          float d1 = texture2D(uDetail, wp / 24.0).r;
          float d2 = texture2D(uDetail, wp / 210.0).r;
          float d3 = texture2D(uDetail, wp / 1900.0).r;
          float near = 1.0 - smoothstep(300.0, 2500.0, vDist);
          float detail = mix(1.0, d1 * 1.25, near * 0.55) * mix(1.0, d2 * 1.25, 0.45) * mix(1.0, d3 * 1.25, 0.35);
          diffuseColor.rgb *= detail * uTint;
          float cv = texture2D(uCloudMap, (wp + uCloud.yz) / ${CLOUD_PERIOD.toFixed(1)}).r;
          float cs = smoothstep(1.0 - uCloud.x, 1.0 - uCloud.x + 0.18, cv);
          diffuseColor.rgb *= 1.0 - cs * uCloud.w;`);
    };
    this.material.customProgramCacheKey = () => 'terrain-v2';
    this.treeMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.treeMaterial.onBeforeCompile = (sh) => {
      sh.uniforms.uTreeFade = u.uTreeFade;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform vec2 uTreeFade;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec4 tpos = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          float tf = 1.0 - smoothstep(uTreeFade.x, uTreeFade.y, distance(tpos.xyz, cameraPosition));
          transformed *= tf;`);
    };
    this.treeMaterial.customProgramCacheKey = () => 'trees-v1';
    for (let i = 0; i < workerCount; i++) {
      const w = new TerrainWorker();
      w.onmessage = (ev: MessageEvent<NodeResult>) => this.onResult(i, ev.data);
      this.workers.push(w);
      this.busy.push(false);
    }
    this.root = this.makeNode(0, 0, WORLD_HALF * 2, 0, null);
  }

  private makeNode(cx: number, cz: number, size: number, level: number, parent: Node | null): Node {
    const n: Node = { id: this.nextId++, cx, cz, size, level, state: 'none', mesh: null, trees: [], minH: parent?.minH ?? -100, maxH: parent?.maxH ?? 4000, children: null, parent, lastUsed: 0 };
    this.byId.set(n.id, n);
    return n;
  }

  private request(n: Node): void {
    if (n.state !== 'none') return;
    n.state = 'pending';
    this.queue.push(n);
  }

  private pump(): void {
    // highest detail near the camera first
    if (this.queue.length > 1) {
      const c = this.camW;
      this.queue.sort((a, b) => (Math.hypot(a.cx - c.x, a.cz - c.z) / a.size) - (Math.hypot(b.cx - c.x, b.cz - c.z) / b.size));
    }
    for (let i = 0; i < this.workers.length && this.queue.length; i++) {
      if (this.busy[i]) continue;
      const n = this.queue.shift()!;
      if (n.state !== 'pending') { i--; continue; }
      this.busy[i] = true;
      const req: NodeRequest = { id: n.id, cx: n.cx, cz: n.cz, size: n.size, trees: n.size <= LEAF_SIZE && this.treeDensityScale > 0, snowline: this.snowline };
      this.workers[i].postMessage(req);
    }
    this.pendingCount = this.queue.length + this.busy.filter(Boolean).length;
  }
  snowline = 2300;

  private onResult(wi: number, r: NodeResult): void {
    this.busy[wi] = false;
    const n = this.byId.get(r.id);
    if (!n || n.state !== 'pending') { this.pump(); return; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(r.positions, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(r.normals, 3));
    g.setAttribute('color', new THREE.BufferAttribute(r.colors, 3));
    g.setAttribute('aMorph', new THREE.BufferAttribute(r.morph, 2));
    g.setIndex(this.index);
    g.boundingBox = new THREE.Box3(new THREE.Vector3(-n.size / 2, r.minH - n.size * 0.05 - 10, -n.size / 2), new THREE.Vector3(n.size / 2, r.maxH + 1, n.size / 2));
    g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere());
    const m = new THREE.Mesh(g, this.material);
    m.position.set(n.cx, 0, n.cz);
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    m.receiveShadow = true;
    m.visible = false;
    n.mesh = m;
    n.minH = r.minH; n.maxH = r.maxH;
    // trees
    const cnt = r.trees.length / 5;
    if (cnt > 0) {
      const counts = [0, 0];
      for (let i = 0; i < cnt; i++) counts[r.trees[i * 5 + 4]]++;
      const keep = this.treeDensityScale;
      for (let kind = 0; kind < 2; kind++) {
        if (!counts[kind]) continue;
        const im = new THREE.InstancedMesh(this.treeGeo[kind], this.treeMaterial, counts[kind]);
        const mat = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
        let k = 0;
        for (let i = 0; i < cnt; i++) {
          if (r.trees[i * 5 + 4] !== kind) continue;
          if (((i * 2654435761) >>> 0) / 4294967296 > keep) continue;
          const sc = r.trees[i * 5 + 3];
          q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), i * 2.39996);
          s.set(sc, sc * (0.85 + (i % 7) * 0.05), sc);
          p.set(r.trees[i * 5], r.trees[i * 5 + 1] - 0.3, r.trees[i * 5 + 2]);
          mat.compose(p, q, s);
          im.setMatrixAt(k++, mat);
        }
        im.count = k;
        im.position.set(n.cx, 0, n.cz);
        im.matrixAutoUpdate = false;
        im.updateMatrix();
        im.castShadow = true;
        im.receiveShadow = false;
        im.visible = false;
        im.computeBoundingSphere();
        n.trees.push(im);
        this.group.add(im);
      }
    }
    this.group.add(m);
    n.state = 'ready';
    this.pump();
  }

  /** Distance from the camera to a node's bounding box (m). */
  private dist(n: Node): number {
    const c = this.camW;
    const dx = Math.max(0, Math.abs(c.x - n.cx) - n.size / 2);
    const dz = Math.max(0, Math.abs(c.z - n.cz) - n.size / 2);
    const dy = c.y > n.maxH ? c.y - n.maxH : c.y < n.minH ? n.minH - c.y : 0;
    return Math.hypot(dx, dy, dz);
  }

  /**
   * @param camWorld camera position in world coordinates
   */
  update(camWorld: THREE.Vector3): void {
    this.frame++;
    this.camW.copy(camWorld);
    if (this.root.state === 'none') this.request(this.root);
    // hide everything, then show the selected cut
    let rendered = 0;
    const visit = (n: Node) => {
      n.lastUsed = this.frame;
      const minSize = LEAF_SIZE * Math.pow(2, this.maxLevelOffset);
      const wantSplit = n.size > minSize + 1 && this.dist(n) < K * n.size;
      if (wantSplit) {
        if (!n.children) {
          const h = n.size / 4;
          n.children = [
            this.makeNode(n.cx - h, n.cz - h, n.size / 2, n.level + 1, n),
            this.makeNode(n.cx + h, n.cz - h, n.size / 2, n.level + 1, n),
            this.makeNode(n.cx - h, n.cz + h, n.size / 2, n.level + 1, n),
            this.makeNode(n.cx + h, n.cz + h, n.size / 2, n.level + 1, n)
          ];
        }
        for (const c of n.children) this.request(c);
        if (n.children.every((c) => c.state === 'ready')) {
          this.setVisible(n, false);
          for (const c of n.children) visit(c);
          return;
        }
      }
      this.setVisible(n, true);
      rendered++;
      if (n.children && !wantSplit) this.hideSubtree(n);
    };
    if (this.root.state === 'ready') visit(this.root);
    this.nodesRendered = rendered;
    this.pump();
    if (this.frame % 120 === 0) this.evict();
  }

  private setVisible(n: Node, v: boolean): void {
    if (n.mesh) n.mesh.visible = v;
    for (const t of n.trees) t.visible = v;
  }

  private hideSubtree(n: Node): void {
    if (!n.children) return;
    for (const c of n.children) { this.setVisible(c, false); this.hideSubtree(c); }
  }

  /** Free GPU memory of nodes that have not been used for a while. */
  private evict(): void {
    const stale = (n: Node): boolean => this.frame - n.lastUsed > 600;
    const walk = (n: Node) => {
      if (!n.children) return;
      if (n.children.every((c) => stale(c) && !c.children)) {
        for (const c of n.children) this.dispose(c);
        n.children = null;
        return;
      }
      for (const c of n.children) walk(c);
    };
    walk(this.root);
  }

  private dispose(n: Node): void {
    if (n.mesh) { this.group.remove(n.mesh); n.mesh.geometry.dispose(); n.mesh = null; }
    for (const t of n.trees) { this.group.remove(t); t.dispose(); }
    n.trees = [];
    n.state = 'none';
    this.byId.delete(n.id);
  }

  /** True when the terrain around a point is fully meshed at leaf level (used on spawn). */
  readyAround(): boolean {
    return this.root.state === 'ready' && this.pendingCount === 0;
  }

  /** Throw away everything (preset change). */
  reset(): void {
    const walk = (n: Node) => { if (n.children) for (const c of n.children) walk(c); this.dispose(n); };
    walk(this.root);
    this.queue = [];
    this.root = this.makeNode(0, 0, WORLD_HALF * 2, 0, null);
  }

  dispose_all(): void {
    this.reset();
    for (const w of this.workers) w.terminate();
    this.material.dispose(); this.treeMaterial.dispose();
    this.uniforms.uCloudMap.value.dispose(); this.uniforms.uDetail.value?.dispose();
    for (const g of Object.values(this.treeGeo) as THREE.BufferGeometry[]) g.dispose();
  }
}

export { K as TERRAIN_K, V as TERRAIN_V, makeIndex };
