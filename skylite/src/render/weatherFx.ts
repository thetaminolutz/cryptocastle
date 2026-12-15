// Weather visuals: volumetric-looking cumulus made of instanced billboard puffs
// (placed from the same coverage field that casts the terrain's cloud shadows),
// an overcast deck, rain streaks and snowflakes around the camera, lightning bolts
// with sky flashes and thunder, and fog inside clouds.
import * as THREE from 'three';
import { cloudDensity, CLOUD_PERIOD } from '../world/cloudField';
import type { Weather } from '../world/weather';
import { meshHeight } from '../world/terrain';
import { mulberry32 } from '../world/noise';

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);

function puffTexture(): THREE.DataTexture {
  const S = 64, d = new Uint8Array(S * S * 4);
  const rnd = mulberry32(3);
  const blobs = Array.from({ length: 9 }, () => [0.3 + rnd() * 0.4, 0.3 + rnd() * 0.4, 0.12 + rnd() * 0.16]);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = (x + 0.5) / S, v = (y + 0.5) / S;
    let a = 0;
    for (const [bx, by, br] of blobs) { const r = Math.hypot(u - bx, v - by) / br; a = Math.max(a, 1 - r * r); }
    const edge = 1 - clamp((Math.hypot(u - 0.5, v - 0.5) - 0.32) / 0.18, 0, 1);
    a = clamp(a * edge * 1.3, 0, 1);
    const k = (y * S + x) * 4;
    d[k] = d[k + 1] = d[k + 2] = 255; d[k + 3] = Math.round(a * 255);
  }
  const t = new THREE.DataTexture(d, S, S);
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

const MAX_PUFFS = 3200;

export class WeatherFx {
  group = new THREE.Group();      // render space (camera-relative content)
  worldGroup = new THREE.Group(); // world space (under worldRoot)
  private puffGeo: THREE.InstancedBufferGeometry;
  private puffMat: THREE.ShaderMaterial;
  private puffs: THREE.Mesh;
  private iPos: THREE.InstancedBufferAttribute;
  private iSize: THREE.InstancedBufferAttribute;
  private builtAt = new THREE.Vector3(1e9, 0, 0);
  private builtKey = '';
  drift = new THREE.Vector2();
  private deckLow: THREE.Mesh;
  private deckMat: THREE.MeshLambertMaterial;
  private rain: THREE.LineSegments;
  private rainMat: THREE.ShaderMaterial;
  private snow: THREE.Points;
  private snowMat: THREE.ShaderMaterial;
  private bolt: THREE.Line;
  private boltMat: THREE.LineBasicMaterial;
  private boltTime = 0;
  private nextStrike = 8;
  flash = 0;
  /** density of the cloud around the camera (0..1), for fog and icing feedback */
  inCloud = 0;
  quality = 0.7;
  onThunder: (distance: number) => void = () => {};
  private rnd = mulberry32(99);
  private tex: THREE.DataTexture;

  constructor() {
    this.tex = puffTexture();
    // ---- puffs
    const quad = new THREE.PlaneGeometry(1, 1);
    this.puffGeo = new THREE.InstancedBufferGeometry();
    this.puffGeo.index = quad.index;
    this.puffGeo.setAttribute('position', quad.attributes.position);
    this.puffGeo.setAttribute('uv', quad.attributes.uv);
    this.iPos = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PUFFS * 3), 3);
    this.iSize = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PUFFS * 2), 2); // size, shade
    this.puffGeo.setAttribute('iPos', this.iPos);
    this.puffGeo.setAttribute('iSize', this.iSize);
    this.puffGeo.instanceCount = 0;
    this.puffMat = new THREE.ShaderMaterial({
      // merge() clones textures: the puff texture is put in afterwards so dispose() releases the one in use
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
        uTex: { value: null }, uDrift: { value: new THREE.Vector2() }, uSun: { value: new THREE.Vector3(0, 1, 0) },
        uLit: { value: new THREE.Color(1, 1, 1) }, uShade: { value: new THREE.Color(0.6, 0.65, 0.72) }, uFlash: { value: 0 }, uOpacity: { value: 1 }
      }]),
      vertexShader: `
        attribute vec3 iPos; attribute vec2 iSize;
        uniform vec2 uDrift; uniform vec3 uSun;
        varying vec2 vUv; varying float vShade; varying float vFade;
        #include <common>
        #include <fog_pars_vertex>
        #include <logdepthbuf_pars_vertex>
        void main() {
          vec3 c = iPos + vec3(uDrift.x, 0.0, uDrift.y);
          vec4 mvPosition = modelViewMatrix * vec4(c, 1.0);
          float d = -mvPosition.z;
          mvPosition.xy += position.xy * iSize.x;
          // puffs very close to the camera fade out so flying through them looks like mist
          vFade = smoothstep(iSize.x * 0.15, iSize.x * 0.9, d);
          vUv = uv;
          // bottom and away-from-sun sides darker
          vShade = clamp(0.55 + position.y * 0.6 + iSize.y * 0.3, 0.0, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <logdepthbuf_vertex>
          #include <fog_vertex>
        }`,
      fragmentShader: `
        uniform sampler2D uTex; uniform vec3 uLit; uniform vec3 uShade; uniform float uFlash; uniform float uOpacity;
        varying vec2 vUv; varying float vShade; varying float vFade;
        #include <common>
        #include <fog_pars_fragment>
        #include <logdepthbuf_pars_fragment>
        void main() {
          #include <logdepthbuf_fragment>
          float a = texture2D(uTex, vUv).a * vFade * uOpacity;
          if (a < 0.01) discard;
          vec3 col = mix(uShade, uLit, vShade) + uFlash;
          gl_FragColor = vec4(col, a);
          #include <fog_fragment>
        }`,
      transparent: true, depthWrite: false, fog: true
    });
    this.puffMat.uniforms.uTex.value = this.tex;
    this.puffs = new THREE.Mesh(this.puffGeo, this.puffMat);
    this.puffs.frustumCulled = false;
    this.puffs.renderOrder = 2;
    this.worldGroup.add(this.puffs);

    // ---- overcast deck (follows the camera, in render space)
    this.deckMat = new THREE.MeshLambertMaterial({ color: 0x9aa0a8, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false });
    this.deckLow = new THREE.Mesh(new THREE.PlaneGeometry(160000, 160000).rotateX(-Math.PI / 2), this.deckMat);
    this.deckLow.frustumCulled = false;
    this.deckLow.renderOrder = 1;
    this.group.add(this.deckLow);

    // ---- rain: streaks wrapped in a box around the camera, stretched along the relative wind
    const RN = 5000, rp = new Float32Array(RN * 6), re = new Float32Array(RN * 2);
    const r = mulberry32(11);
    for (let i = 0; i < RN; i++) {
      const x = r() * 60, y = r() * 60, z = r() * 60;
      rp.set([x, y, z, x, y, z], i * 6); re[i * 2] = 0; re[i * 2 + 1] = 1;
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(rp, 3));
    rg.setAttribute('aEnd', new THREE.BufferAttribute(re, 1));
    const precipVert = (isLine: boolean) => `
        attribute float aEnd;
        uniform vec3 uShift; uniform vec3 uStreak; uniform float uBox; uniform float uSize;
        #include <common>
        #include <logdepthbuf_pars_vertex>
        varying float vA;
        void main() {
          vec3 p = mod(position - uShift, uBox) - uBox * 0.5;
          ${isLine ? 'p += uStreak * aEnd;' : ''}
          vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
          vA = 1.0 - smoothstep(uBox * 0.25, uBox * 0.5, length(p));
          gl_Position = projectionMatrix * mvPosition;
          ${isLine ? '' : 'gl_PointSize = uSize / max(1.0, -mvPosition.z) * 60.0;'}
          #include <logdepthbuf_vertex>
        }`;
    const precipFrag = (isLine: boolean) => `
        uniform vec3 uColor; uniform float uOpacity;
        varying float vA;
        #include <common>
        #include <logdepthbuf_pars_fragment>
        void main() {
          #include <logdepthbuf_fragment>
          ${isLine ? '' : 'vec2 c = gl_PointCoord - 0.5; if (dot(c, c) > 0.25) discard;'}
          gl_FragColor = vec4(uColor, uOpacity * vA);
        }`;
    this.rainMat = new THREE.ShaderMaterial({
      uniforms: { uShift: { value: new THREE.Vector3() }, uStreak: { value: new THREE.Vector3(0, -1, 0) }, uBox: { value: 60 }, uSize: { value: 1 }, uColor: { value: new THREE.Color(0.7, 0.75, 0.8) }, uOpacity: { value: 0.4 } },
      vertexShader: precipVert(true), fragmentShader: precipFrag(true), transparent: true, depthWrite: false
    });
    this.rain = new THREE.LineSegments(rg, this.rainMat);
    this.rain.frustumCulled = false;
    this.group.add(this.rain);
    const SN = 6000, sp = new Float32Array(SN * 3);
    for (let i = 0; i < SN * 3; i++) sp[i] = r() * 60;
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    sg.setAttribute('aEnd', new THREE.BufferAttribute(new Float32Array(SN), 1));
    this.snowMat = new THREE.ShaderMaterial({
      uniforms: { uShift: { value: new THREE.Vector3() }, uStreak: { value: new THREE.Vector3() }, uBox: { value: 60 }, uSize: { value: 3.5 }, uColor: { value: new THREE.Color(1, 1, 1) }, uOpacity: { value: 0.9 } },
      vertexShader: precipVert(false), fragmentShader: precipFrag(false), transparent: true, depthWrite: false
    });
    this.snow = new THREE.Points(sg, this.snowMat);
    this.snow.frustumCulled = false;
    this.group.add(this.snow);

    // ---- lightning bolt (world space)
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(40 * 3), 3));
    this.boltMat = new THREE.LineBasicMaterial({ color: 0xe8eeff, transparent: true, opacity: 1, toneMapped: false });
    this.bolt = new THREE.Line(bg, this.boltMat);
    this.bolt.frustumCulled = false;
    this.bolt.visible = false;
    this.worldGroup.add(this.bolt);
  }

  /** Rebuild the puff instances around the camera (world coordinates). */
  private rebuild(camW: THREE.Vector3, w: Weather): void {
    const p = w.p;
    const cov = p.clouds;
    const cell = 1500;
    const R = 16000 + this.quality * 12000;
    const thick = 250 + cov * 700 + p.storm * 2500;
    const pos = this.iPos.array as Float32Array, siz = this.iSize.array as Float32Array;
    const list: { x: number; y: number; z: number; s: number; sh: number; d: number }[] = [];
    const maxP = Math.round(MAX_PUFFS * (0.4 + this.quality * 0.6));
    // cloud-space centre (clouds drift with the wind: world = cloudspace + drift)
    const cx = camW.x - this.drift.x, cz = camW.z - this.drift.y;
    const i0 = Math.floor((cx - R) / cell), i1 = Math.floor((cx + R) / cell);
    const j0 = Math.floor((cz - R) / cell), j1 = Math.floor((cz + R) / cell);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const rr = mulberry32((i * 73856093) ^ (j * 19349663));
      const x = (i + 0.5) * cell, z = (j + 0.5) * cell;
      const dd = Math.hypot(x - cx, z - cz);
      if (dd > R) continue;
      const den = cloudDensity(x, z, cov);
      if (den <= 0.02) continue;
      const n = 2 + Math.round(den * 5);
      for (let k = 0; k < n; k++) {
        const px = x + (rr() - 0.5) * cell * 1.1, pz = z + (rr() - 0.5) * cell * 1.1;
        const dl = cloudDensity(px, pz, cov);
        if (dl <= 0.02) continue;
        const h = thick * dl * (0.3 + rr() * 0.7);
        const s = 260 + dl * 520 + rr() * 200 + p.storm * 500;
        list.push({ x: px, y: p.cloudBase + s * 0.3 + h * 0.6, z: pz, s, sh: rr(), d: Math.hypot(px - cx, pz - cz) });
      }
    }
    // back-to-front relative to the camera at build time
    list.sort((a, b) => b.d - a.d);
    const start = Math.max(0, list.length - maxP);
    let n = 0;
    for (let i = start; i < list.length; i++, n++) {
      const q = list[i];
      pos[n * 3] = q.x; pos[n * 3 + 1] = q.y; pos[n * 3 + 2] = q.z;
      siz[n * 2] = q.s; siz[n * 2 + 1] = q.sh;
    }
    this.puffGeo.instanceCount = n;
    this.iPos.needsUpdate = true; this.iSize.needsUpdate = true;
    this.builtAt.set(cx, 0, cz);
  }

  /**
   * camW: camera world position; camR: camera render position; vel: aircraft world
   * velocity (rain streak direction); sunDir/daylight from the sky.
   */
  update(dt: number, time: number, camW: THREE.Vector3, camR: THREE.Vector3, vel: THREE.Vector3, w: Weather, sunDir: THREE.Vector3, daylight: number, night: number): void {
    const p = w.p;
    // cloud drift with the wind at cloud height
    const wind = w.meanWind(1000, p.cloudBase + 300, new THREE.Vector3());
    this.drift.x += wind.x * dt; this.drift.y += wind.z * dt;
    // wrap the drift so float precision stays good (field is periodic)
    if (Math.abs(this.drift.x) > CLOUD_PERIOD * 4) { this.drift.x %= CLOUD_PERIOD; this.builtKey = ''; }
    if (Math.abs(this.drift.y) > CLOUD_PERIOD * 4) { this.drift.y %= CLOUD_PERIOD; this.builtKey = ''; }
    this.puffMat.uniforms.uDrift.value.copy(this.drift);
    const key = `${p.clouds.toFixed(2)}|${p.cloudBase.toFixed(0)}|${p.storm.toFixed(1)}|${this.quality}`;
    const cx = camW.x - this.drift.x, cz = camW.z - this.drift.y;
    if (key !== this.builtKey || Math.hypot(cx - this.builtAt.x, cz - this.builtAt.z) > 2500) { this.builtKey = key; this.rebuild(camW, w); }
    // lighting of the puffs
    const dark = 1 - p.storm * 0.55 - Math.max(0, p.clouds - 0.7) * 0.6;
    const warm = clamp(sunDir.y * 3, 0, 1);
    const lit = new THREE.Color(1, 0.75 + 0.25 * warm, 0.6 + 0.4 * warm).multiplyScalar((0.08 + 0.95 * daylight) * dark);
    this.puffMat.uniforms.uLit.value.copy(lit);
    this.puffMat.uniforms.uShade.value.setRGB(0.5, 0.55, 0.62).multiplyScalar((0.05 + 0.75 * daylight) * dark);
    this.puffMat.uniforms.uFlash.value = this.flash * 1.5;
    this.puffs.visible = p.clouds > 0.03;

    // overcast deck at the cloud base
    const deckOn = p.clouds > 0.72;
    this.deckLow.visible = deckOn;
    if (deckOn) {
      const thick = 250 + p.clouds * 700 + p.storm * 2500;
      const below = camW.y < p.cloudBase + thick * 0.5;
      this.deckLow.position.set(camR.x, (below ? p.cloudBase + 60 : p.cloudBase + thick * 0.8) + (camR.y - camW.y), camR.z);
      this.deckMat.opacity = clamp((p.clouds - 0.72) / 0.2, 0, 1) * 0.97;
      const g = (below ? 0.55 : 0.95) * (0.08 + 0.92 * daylight) * dark + this.flash;
      this.deckMat.color.setRGB(g, g * 1.02, g * 1.06);
    }

    // are we inside a cloud?
    const thick = 250 + p.clouds * 700 + p.storm * 2500;
    const den = cloudDensity(camW.x - this.drift.x, camW.z - this.drift.y, p.clouds);
    const inLayer = camW.y > p.cloudBase && camW.y < p.cloudBase + thick * Math.max(den, deckOn ? 0.85 : 0);
    this.inCloud += ((inLayer ? Math.max(den, deckOn ? 1 : 0) : 0) - this.inCloud) * Math.min(1, dt * 2);

    // precipitation (only below the cloud base, fades above)
    const below = clamp(1 - (camW.y - p.cloudBase) / 300, 0, 1);
    const rainAmt = p.rain * below, snowAmt = p.snow * below;
    this.rain.visible = rainAmt > 0.02;
    this.snow.visible = snowAmt > 0.02;
    const box = 60;
    if (this.rain.visible) {
      // relative velocity of the drops through the camera frame
      const fall = 9;
      const rv = new THREE.Vector3(wind.x * 0.5 - vel.x, -fall - vel.y, wind.z * 0.5 - vel.z);
      const u = this.rainMat.uniforms;
      u.uShift.value.addScaledVector(rv, -dt).set(((u.uShift.value.x % box) + box) % box, ((u.uShift.value.y % box) + box) % box, ((u.uShift.value.z % box) + box) % box);
      u.uStreak.value.copy(rv).multiplyScalar(0.035).clampLength(0.4, 4);
      u.uOpacity.value = 0.18 + rainAmt * 0.35;
      u.uColor.value.setRGB(0.55, 0.6, 0.66).multiplyScalar(0.2 + daylight * 0.8);
      this.rain.position.copy(camR);
      this.rain.geometry.setDrawRange(0, Math.round(10000 * clamp(rainAmt, 0.1, 1)));
    }
    if (this.snow.visible) {
      const rv = new THREE.Vector3(wind.x * 0.7 - vel.x + Math.sin(time * 0.7) * 0.6, -1.4 - vel.y, wind.z * 0.7 - vel.z);
      const u = this.snowMat.uniforms;
      u.uShift.value.addScaledVector(rv, -dt).set(((u.uShift.value.x % box) + box) % box, ((u.uShift.value.y % box) + box) % box, ((u.uShift.value.z % box) + box) % box);
      u.uOpacity.value = 0.5 + snowAmt * 0.4;
      u.uColor.value.setRGB(1, 1, 1).multiplyScalar(0.25 + daylight * 0.75);
      this.snow.position.copy(camR);
      this.snow.geometry.setDrawRange(0, Math.round(6000 * clamp(snowAmt, 0.1, 1)));
    }

    // lightning
    this.flash = Math.max(0, this.flash - dt * 6);
    if (this.boltTime > 0) {
      this.boltTime -= dt;
      this.boltMat.opacity = (Math.sin(this.boltTime * 90) > -0.3 ? 1 : 0.2);
      if (this.boltTime <= 0) this.bolt.visible = false;
    }
    if (p.storm > 0.3) {
      this.nextStrike -= dt * p.storm;
      if (this.nextStrike <= 0) {
        this.nextStrike = 4 + this.rnd() * 14;
        this.strike(camW, w, night);
      }
    }
  }

  private strike(camW: THREE.Vector3, w: Weather, _night: number): void {
    const a = this.rnd() * Math.PI * 2, d = 1500 + this.rnd() * 11000;
    const x = camW.x + Math.cos(a) * d, z = camW.z + Math.sin(a) * d;
    const g = Math.max(meshHeight(x, z), 0);
    const top = w.p.cloudBase + 200;
    const pos = this.bolt.geometry.attributes.position as THREE.BufferAttribute;
    let px = x, pz = z;
    for (let i = 0; i < 40; i++) {
      const t = i / 39;
      px += (this.rnd() - 0.5) * 90; pz += (this.rnd() - 0.5) * 90;
      pos.setXYZ(i, px, top + (g - top) * t, pz);
    }
    pos.needsUpdate = true;
    this.bolt.visible = true;
    this.boltTime = 0.35;
    this.flash = Math.min(1, 0.4 + 6000 / d * 0.3);
    this.onThunder(Math.hypot(x - camW.x, z - camW.z, g - camW.y));
  }

  /** Terrain cloud-shadow uniform: coverage, offset, strength. */
  shadowUniform(out: THREE.Vector4, w: Weather, sunDir: THREE.Vector3, daylight: number): void {
    const p = w.p;
    const sy = Math.max(0.15, sunDir.y);
    const h = p.cloudBase + 200;
    out.set(p.clouds > 0.72 ? 0 : p.clouds, sunDir.x / sy * h - this.drift.x, sunDir.z / sy * h - this.drift.y, 0.45 * daylight * (p.clouds > 0.03 ? 1 : 0));
  }

  dispose(): void {
    this.puffGeo.dispose(); this.puffMat.dispose(); this.tex.dispose();
    this.deckLow.geometry.dispose(); this.deckMat.dispose();
    this.rain.geometry.dispose(); this.rainMat.dispose();
    this.snow.geometry.dispose(); this.snowMat.dispose();
    this.bolt.geometry.dispose(); this.boltMat.dispose();
  }
}
