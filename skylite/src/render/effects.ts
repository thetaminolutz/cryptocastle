// Particle effects (smoke, fire, dust, sparks, splash, snow powder, tyre smoke, vapour)
// and ground marks (tyre skid marks, scrapes, gouges). Pooled: fixed-size buffers,
// no allocation per frame. Positions are world coordinates; both systems live under the
// floating-origin world root.
import * as THREE from 'three';

export type FxKind = 'smoke' | 'blackSmoke' | 'fire' | 'dust' | 'sparks' | 'splash' | 'snow' | 'tyre' | 'vapour' | 'fireball' | 'debris';

interface KindDef { color: [number, number, number]; size: [number, number]; life: [number, number]; drag: number; grav: number; rise: number; additive: boolean; alpha: number; grow: number; spread: number }
const KINDS: Record<FxKind, KindDef> = {
  smoke: { color: [0.55, 0.55, 0.56], size: [1.5, 3], life: [4, 8], drag: 0.6, grav: 0, rise: 1.2, additive: false, alpha: 0.45, grow: 2.2, spread: 0.6 },
  blackSmoke: { color: [0.08, 0.08, 0.09], size: [2.5, 4], life: [6, 12], drag: 0.5, grav: 0, rise: 3.5, additive: false, alpha: 0.6, grow: 3, spread: 0.8 },
  fire: { color: [1.0, 0.45, 0.1], size: [0.8, 1.8], life: [0.4, 1.0], drag: 1.5, grav: 0, rise: 3, additive: true, alpha: 0.9, grow: 0.6, spread: 0.6 },
  fireball: { color: [1.0, 0.55, 0.15], size: [4, 8], life: [0.6, 1.4], drag: 2.5, grav: 0, rise: 4, additive: true, alpha: 1, grow: 2, spread: 9 },
  dust: { color: [0.62, 0.53, 0.4], size: [1, 2.5], life: [2, 5], drag: 1.4, grav: 0, rise: 0.4, additive: false, alpha: 0.5, grow: 2.5, spread: 1.5 },
  sparks: { color: [1.0, 0.8, 0.35], size: [0.08, 0.16], life: [0.2, 0.6], drag: 0.3, grav: 9.8, rise: 0, additive: true, alpha: 1, grow: 0, spread: 5 },
  splash: { color: [0.85, 0.9, 0.95], size: [0.5, 1.4], life: [0.8, 1.8], drag: 0.8, grav: 9.8, rise: 0, additive: false, alpha: 0.7, grow: 1.2, spread: 3.5 },
  snow: { color: [0.95, 0.96, 1.0], size: [1, 2.2], life: [1.5, 3], drag: 1.6, grav: 0.5, rise: 0, additive: false, alpha: 0.6, grow: 2, spread: 1.5 },
  tyre: { color: [0.82, 0.82, 0.82], size: [0.4, 0.8], life: [0.8, 1.6], drag: 2, grav: 0, rise: 0.5, additive: false, alpha: 0.5, grow: 2.5, spread: 0.4 },
  vapour: { color: [0.95, 0.95, 0.95], size: [0.3, 0.6], life: [0.6, 1.2], drag: 0.8, grav: 0, rise: 0, additive: false, alpha: 0.25, grow: 2, spread: 0.2 },
  debris: { color: [0.25, 0.22, 0.2], size: [0.12, 0.3], life: [1, 2.5], drag: 0.2, grav: 9.8, rise: 0, additive: false, alpha: 1, grow: 0, spread: 4 }
};

const VERT = /* glsl */ `
  attribute float aSize;
  attribute vec4 aColor;
  uniform float uScale;
  varying vec4 vColor;
  #include <common>
  #include <logdepthbuf_pars_vertex>
  void main() {
    vColor = aColor;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = clamp(aSize * uScale / max(-mv.z, 0.1), 1.0, 256.0);
    gl_Position = projectionMatrix * mv;
    #include <logdepthbuf_vertex>
  }`;
const FRAG = /* glsl */ `
  varying vec4 vColor;
  #include <logdepthbuf_pars_fragment>
  void main() {
    #include <logdepthbuf_fragment>
    vec2 d = gl_PointCoord - 0.5;
    float r = length(d) * 2.0;
    float a = smoothstep(1.0, 0.35, r) * vColor.a;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vColor.rgb, a);
  }`;

class Pool {
  max: number;
  n = 0;
  pos: Float32Array; vel: Float32Array; life: Float32Array; age: Float32Array; size0: Float32Array; kind: Uint8Array;
  aPos: THREE.BufferAttribute; aSize: THREE.BufferAttribute; aColor: THREE.BufferAttribute;
  points: THREE.Points;
  constructor(max: number, additive: boolean, uniforms: { uScale: { value: number } }) {
    this.max = max;
    this.pos = new Float32Array(max * 3); this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max); this.age = new Float32Array(max); this.size0 = new Float32Array(max); this.kind = new Uint8Array(max);
    const g = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    this.aColor = new THREE.BufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.aPos); g.setAttribute('aSize', this.aSize); g.setAttribute('aColor', this.aColor);
    g.setDrawRange(0, 0);
    const m = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, uniforms, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 3 : 2;
  }
}

const KIND_LIST = Object.keys(KINDS) as FxKind[];

export class Effects {
  group = new THREE.Group();
  private uniforms = { uScale: { value: 600 } };
  private normal: Pool;
  private additive: Pool;
  private marks: THREE.Mesh;
  private markPos: Float32Array;
  private markCol: Float32Array;
  private markIdx = 0;
  private readonly MAX_MARKS = 3000;
  private lastMark = new Map<string, THREE.Vector3>();
  /** global multiplier for particle counts (quality preset) */
  density = 1;
  wind = new THREE.Vector3();
  /** recorder hook: every emission is reported (for the replay) */
  onEmit: ((kind: FxKind, x: number, y: number, z: number, vx: number, vy: number, vz: number, count: number) => void) | null = null;

  constructor(maxParticles = 4000) {
    this.normal = new Pool(Math.floor(maxParticles * 0.7), false, this.uniforms);
    this.additive = new Pool(Math.floor(maxParticles * 0.3), true, this.uniforms);
    this.group.add(this.normal.points, this.additive.points);
    // ground marks: ring buffer of quads
    const g = new THREE.BufferGeometry();
    this.markPos = new Float32Array(this.MAX_MARKS * 6 * 3);
    this.markCol = new Float32Array(this.MAX_MARKS * 6 * 4);
    g.setAttribute('position', new THREE.BufferAttribute(this.markPos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.markCol, 4).setUsage(THREE.DynamicDrawUsage));
    this.marks = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    this.marks.frustumCulled = false;
    this.marks.renderOrder = 1;
    this.group.add(this.marks);
  }

  setViewport(heightPx: number, fovDeg: number): void {
    this.uniforms.uScale.value = heightPx / (2 * Math.tan((fovDeg * Math.PI) / 360));
  }

  emit(kind: FxKind, x: number, y: number, z: number, vx = 0, vy = 0, vz = 0, count = 1, record = true): void {
    const k = KINDS[kind];
    const n = Math.max(1, Math.round(count * (kind === 'fireball' ? 1 : this.density)));
    if (record && this.onEmit) this.onEmit(kind, x, y, z, vx, vy, vz, count);
    const pool = k.additive ? this.additive : this.normal;
    const ki = KIND_LIST.indexOf(kind);
    for (let j = 0; j < n; j++) {
      let i: number;
      if (pool.n < pool.max) i = pool.n++;
      else { // recycle the oldest-looking particle
        i = (Math.random() * pool.max) | 0;
      }
      const sp = k.spread;
      pool.pos[i * 3] = x + (Math.random() - 0.5) * sp * 0.3;
      pool.pos[i * 3 + 1] = y + (Math.random() - 0.5) * sp * 0.2;
      pool.pos[i * 3 + 2] = z + (Math.random() - 0.5) * sp * 0.3;
      pool.vel[i * 3] = vx + (Math.random() - 0.5) * sp;
      pool.vel[i * 3 + 1] = vy + (Math.random() - 0.3) * sp * (k.grav > 0 ? 1.2 : 0.4) + k.rise;
      pool.vel[i * 3 + 2] = vz + (Math.random() - 0.5) * sp;
      pool.life[i] = k.life[0] + Math.random() * (k.life[1] - k.life[0]);
      pool.age[i] = 0;
      pool.size0[i] = k.size[0] + Math.random() * (k.size[1] - k.size[0]);
      pool.kind[i] = ki;
    }
  }

  /** Explosion: fireball, smoke column, sparks and flying bits. */
  explosion(x: number, y: number, z: number, energyJ: number): void {
    const s = Math.min(3, Math.cbrt(energyJ / 2e6));
    this.emit('fireball', x, y + 1, z, 0, 2, 0, Math.round(30 * s));
    this.emit('sparks', x, y + 1, z, 0, 8, 0, Math.round(60 * s));
    this.emit('debris', x, y + 1, z, 0, 10, 0, Math.round(40 * s));
    this.emit('blackSmoke', x, y + 2, z, 0, 3, 0, Math.round(25 * s));
  }

  /** Ground mark segment from the previous point of this track to (x,y,z). */
  mark(track: string, x: number, y: number, z: number, width: number, r: number, g: number, b: number, a: number): void {
    const last = this.lastMark.get(track);
    const p = new THREE.Vector3(x, y, z);
    if (!last) { this.lastMark.set(track, p); return; }
    const dx = x - last.x, dz = z - last.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.4) return;
    if (len > 8) { this.lastMark.set(track, p); return; } // gap (lift-off)
    const nx = (-dz / len) * width * 0.5, nz = (dx / len) * width * 0.5;
    const i = this.markIdx % this.MAX_MARKS;
    this.markIdx++;
    const P = this.markPos, C = this.markCol, o = i * 18;
    const v = [last.x - nx, last.y, last.z - nz, last.x + nx, last.y, last.z + nz, x + nx, y, z + nz, last.x - nx, last.y, last.z - nz, x + nx, y, z + nz, x - nx, y, z - nz];
    for (let k = 0; k < 18; k++) P[o + k] = v[k];
    for (let k = 0; k < 6; k++) { C[i * 24 + k * 4] = r; C[i * 24 + k * 4 + 1] = g; C[i * 24 + k * 4 + 2] = b; C[i * 24 + k * 4 + 3] = a; }
    const geo = this.marks.geometry;
    geo.attributes.position.needsUpdate = true;
    geo.attributes.color.needsUpdate = true;
    geo.setDrawRange(0, Math.min(this.markIdx, this.MAX_MARKS) * 6);
    last.copy(p);
  }

  endMark(track: string): void { this.lastMark.delete(track); }

  clearMarks(): void {
    this.markIdx = 0; this.lastMark.clear();
    this.marks.geometry.setDrawRange(0, 0);
  }

  clearParticles(): void { this.normal.n = 0; this.additive.n = 0; }

  update(dt: number): void {
    for (const pool of [this.normal, this.additive]) {
      const P = pool.pos, V = pool.vel, A = pool.aPos.array as Float32Array, S = pool.aSize.array as Float32Array, C = pool.aColor.array as Float32Array;
      let i = 0;
      while (i < pool.n) {
        pool.age[i] += dt;
        if (pool.age[i] >= pool.life[i]) {
          // swap-remove
          const last = --pool.n;
          if (i !== last) {
            for (let k = 0; k < 3; k++) { P[i * 3 + k] = P[last * 3 + k]; V[i * 3 + k] = V[last * 3 + k]; }
            pool.age[i] = pool.age[last]; pool.life[i] = pool.life[last]; pool.size0[i] = pool.size0[last]; pool.kind[i] = pool.kind[last];
          }
          continue;
        }
        const k = KINDS[KIND_LIST[pool.kind[i]]];
        const drag = Math.exp(-k.drag * dt);
        const wf = 1 - drag; // particles drift with the wind
        V[i * 3] = V[i * 3] * drag + this.wind.x * wf;
        V[i * 3 + 1] = V[i * 3 + 1] * drag - k.grav * dt + (k.rise > 0 ? k.rise * wf : 0);
        V[i * 3 + 2] = V[i * 3 + 2] * drag + this.wind.z * wf;
        P[i * 3] += V[i * 3] * dt; P[i * 3 + 1] += V[i * 3 + 1] * dt; P[i * 3 + 2] += V[i * 3 + 2] * dt;
        const f = pool.age[i] / pool.life[i];
        A[i * 3] = P[i * 3]; A[i * 3 + 1] = P[i * 3 + 1]; A[i * 3 + 2] = P[i * 3 + 2];
        S[i] = pool.size0[i] * (1 + k.grow * f);
        // fire turns to dark red then fades; others fade out
        let r = k.color[0], g = k.color[1], b = k.color[2];
        if (k.additive && k.grav === 0) { r *= 1 - f * 0.3; g *= 1 - f * 0.8; b *= 1 - f; }
        C[i * 4] = r; C[i * 4 + 1] = g; C[i * 4 + 2] = b;
        C[i * 4 + 3] = k.alpha * (f < 0.1 ? f * 10 : 1) * (1 - f) ;
        i++;
      }
      pool.points.geometry.setDrawRange(0, pool.n);
      pool.aPos.needsUpdate = true; pool.aSize.needsUpdate = true; pool.aColor.needsUpdate = true;
    }
  }

  get count(): number { return this.normal.n + this.additive.n; }

  dispose(): void {
    for (const p of [this.normal, this.additive]) { p.points.geometry.dispose(); (p.points.material as THREE.Material).dispose(); }
    this.marks.geometry.dispose(); (this.marks.material as THREE.Material).dispose();
  }
}
