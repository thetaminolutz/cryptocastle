// Physically based sky (Preetham scattering), sun & moon lights, stars, fog and an
// environment map for reflections. Sun position from time of day, day of year and
// latitude, so seasons change day length and sun height.
import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';

const LAT = (47 * Math.PI) / 180;

export interface SkyState { sunDir: THREE.Vector3; moonDir: THREE.Vector3; daylight: number; night: number }

export function sunDirection(hours: number, dayOfYear: number, out: THREE.Vector3): THREE.Vector3 {
  const decl = (-23.44 * Math.PI / 180) * Math.cos((2 * Math.PI * (dayOfYear + 10)) / 365);
  const ha = ((hours - 12) / 24) * Math.PI * 2;
  const alt = Math.asin(Math.sin(LAT) * Math.sin(decl) + Math.cos(LAT) * Math.cos(decl) * Math.cos(ha));
  let az = Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(LAT) - Math.tan(decl) * Math.cos(LAT)); // from south, +west
  az += Math.PI; // from north
  // world: north = -Z, east = +X
  out.set(Math.sin(az) * Math.cos(alt), Math.sin(alt), -Math.cos(az) * Math.cos(alt)).normalize();
  return out;
}

export class SkySystem {
  sky = new Sky();
  sun = new THREE.DirectionalLight(0xffffff, 3);
  hemi = new THREE.HemisphereLight(0xbfd8ff, 0x4a4030, 0.8);
  stars: THREE.Points;
  moon: THREE.Mesh;
  fog = new THREE.Fog(0xaac4e0, 500, 60000);
  state: SkyState = { sunDir: new THREE.Vector3(0, 1, 0), moonDir: new THREE.Vector3(), daylight: 1, night: 0 };
  hours = 10;
  dayOfYear = 172;
  private pmrem: THREE.PMREMGenerator;
  private envScene = new THREE.Scene();
  private envSky = new Sky();
  envMap: THREE.Texture | null = null;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private lastEnvSun = new THREE.Vector3(0, -2, 0);
  private lastEnvOvercast = -1;
  overcast = 0;
  visibility = 60000;
  shadowDistance = 150;

  constructor(private renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
    this.sky.scale.setScalar(400000);
    this.sky.frustumCulled = false;
    const u = this.sky.material.uniforms;
    u.turbidity.value = 4; u.rayleigh.value = 1.2; u.mieCoefficient.value = 0.004; u.mieDirectionalG.value = 0.8;
    this.envSky.scale.setScalar(1000);
    this.envScene.add(this.envSky);
    scene.add(this.sky);
    scene.add(this.hemi);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.04;
    const sc = this.sun.shadow.camera;
    sc.near = 1; sc.far = 2000;
    scene.add(this.sun);
    scene.add(this.sun.target);
    // stars
    const N = 2500;
    const pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
    let s = 1;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < N; i++) {
      const z = rnd() * 2 - 1, a = rnd() * Math.PI * 2, r = Math.sqrt(1 - z * z);
      pos.set([Math.cos(a) * r * 300000, z * 300000, Math.sin(a) * r * 300000], i * 3);
      const b = 0.35 + Math.pow(rnd(), 6) * 1.6, tint = rnd();
      col.set([b * (0.85 + tint * 0.15), b * 0.9, b * (1.05 - tint * 0.15)], i * 3);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    sg.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ size: 2, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false, fog: false }));
    this.stars.frustumCulled = false;
    this.stars.renderOrder = -2;
    scene.add(this.stars);
    this.moon = new THREE.Mesh(new THREE.SphereGeometry(4000, 24, 12), new THREE.MeshBasicMaterial({ color: 0xf4f1e6, fog: false }));
    this.moon.frustumCulled = false;
    scene.add(this.moon);
    scene.fog = this.fog;
    this.pmrem = new THREE.PMREMGenerator(renderer);
  }

  /** Call every frame with the camera position (render space). */
  update(camPos: THREE.Vector3, scene: THREE.Scene, overcast: number, visibility: number): void {
    const st = this.state;
    sunDirection(this.hours, this.dayOfYear, st.sunDir);
    // moon roughly opposite the sun, offset by the lunar phase
    const phase = ((this.dayOfYear % 29.5) / 29.5) * Math.PI * 2;
    st.moonDir.copy(st.sunDir).applyAxisAngle(new THREE.Vector3(0.3, 1, 0.1).normalize(), Math.PI + phase * 0.2).normalize();
    const sunUp = st.sunDir.y;
    st.daylight = THREE.MathUtils.smoothstep(sunUp, -0.12, 0.25);
    st.night = 1 - THREE.MathUtils.smoothstep(sunUp, -0.18, 0.02);
    this.overcast = overcast;
    this.visibility = visibility;
    const u = this.sky.material.uniforms;
    u.sunPosition.value.copy(st.sunDir).multiplyScalar(1000);
    u.turbidity.value = 3 + overcast * 12;
    u.rayleigh.value = 1.0 + overcast * 1.5 + (1 - st.daylight) * 1.2;
    this.sky.position.copy(camPos);
    this.stars.position.copy(camPos);
    (this.stars.material as THREE.PointsMaterial).opacity = st.night * (1 - overcast);
    this.stars.visible = st.night > 0.02 && overcast < 0.95;
    this.moon.position.copy(camPos).addScaledVector(st.moonDir, 280000);
    this.moon.visible = st.moonDir.y > -0.05 && overcast < 0.9;
    // lights
    const warm = THREE.MathUtils.smoothstep(sunUp, -0.05, 0.35);
    this.sun.color.setRGB(1, 0.55 + 0.45 * warm, 0.3 + 0.7 * warm);
    const sunI = 3.2 * st.daylight * (1 - overcast * 0.75);
    const moonI = 0.25 * st.night * Math.max(0, st.moonDir.y) * (1 - overcast);
    if (sunUp > -0.05) {
      this.sun.position.copy(camPos).addScaledVector(st.sunDir, 800);
      this.sun.intensity = sunI;
    } else {
      this.sun.position.copy(camPos).addScaledVector(st.moonDir, 800);
      this.sun.color.setRGB(0.6, 0.7, 1);
      this.sun.intensity = moonI;
    }
    this.sun.target.position.copy(camPos);
    const sc = this.sun.shadow.camera as THREE.OrthographicCamera;
    const d = this.shadowDistance;
    if (sc.right !== d) { sc.left = -d; sc.right = d; sc.top = d; sc.bottom = -d; sc.updateProjectionMatrix(); }
    this.hemi.intensity = 0.05 + 0.55 * st.daylight * (1 - overcast * 0.3) + 0.08 * st.night;
    this.hemi.color.setRGB(0.6 + 0.15 * st.daylight, 0.72 + 0.12 * st.daylight, 1);
    this.hemi.groundColor.setRGB(0.35 * st.daylight + 0.03, 0.3 * st.daylight + 0.03, 0.22 * st.daylight + 0.04);
    // fog colour from the sky near the horizon
    const day = new THREE.Color(0.66, 0.77, 0.9).lerp(new THREE.Color(0.62, 0.64, 0.66), overcast);
    const dusk = new THREE.Color(0.85, 0.55, 0.38);
    const night = new THREE.Color(0.02, 0.03, 0.06);
    const c = night.clone().lerp(dusk, THREE.MathUtils.smoothstep(sunUp, -0.15, 0.0)).lerp(day, THREE.MathUtils.smoothstep(sunUp, 0.0, 0.3));
    this.fog.color.copy(c);
    this.fog.far = Math.min(visibility * 1.4, 70000);
    this.fog.near = Math.min(this.fog.far * 0.05, 800);
    scene.background = null;
    // refresh the environment map when the sun moved noticeably
    if (this.lastEnvSun.distanceTo(st.sunDir) > 0.03 || Math.abs(this.lastEnvOvercast - overcast) > 0.1) {
      this.lastEnvSun.copy(st.sunDir);
      this.lastEnvOvercast = overcast;
      const eu = this.envSky.material.uniforms;
      for (const k of ['turbidity', 'rayleigh', 'mieCoefficient', 'mieDirectionalG']) eu[k].value = u[k].value;
      eu.sunPosition.value.copy(u.sunPosition.value);
      this.envRT?.dispose();
      this.envRT = this.pmrem.fromScene(this.envScene, 0, 1, 2000);
      this.envMap = this.envRT.texture;
      scene.environment = this.envMap;
      (scene as THREE.Scene & { environmentIntensity: number }).environmentIntensity = 0.08 + 0.42 * st.daylight;
    }
  }

  dispose(): void {
    this.pmrem.dispose(); this.envRT?.dispose(); this.envRT = null; this.envMap = null;
    this.sun.dispose();
    this.envSky.geometry.dispose(); this.envSky.material.dispose();
  }
}
