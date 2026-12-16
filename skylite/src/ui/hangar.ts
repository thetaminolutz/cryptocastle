// Hangar & paint shop: browse the fleet on a turntable, read the numbers, and paint a
// livery (colours, finish, pattern, dirt, registration). Liveries are saved per
// aircraft in localStorage and used for every flight in that aircraft.
import * as THREE from 'three';
import { t, type TKey } from '../core/i18n';
import { AIRCRAFT_LIST, AIRCRAFT } from '../aircraft';
import { AircraftModel, type Livery } from '../render/aircraftMesh';
import type { AircraftDef } from '../physics/types';

const KEY = 'skylite.liveries';
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** fictional registrations: "SL-" + letters */
function defaultRegistration(id: string): string {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const L = 'ABCDEFGHKLMNPRSTUVWXYZ';
  return 'SL-' + L[h % L.length] + L[(h >>> 5) % L.length] + L[(h >>> 10) % L.length];
}

export function defaultLivery(def: AircraftDef): Livery {
  return { ...def.liveryBase, finish: 'gloss', dirt: 0.1, pattern: 'none', registration: defaultRegistration(def.id) };
}

export function savedLiveries(): Record<string, Livery> {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Livery>; } catch { return {}; }
}

export function liveryFor(id: string): Livery {
  const def = AIRCRAFT[id];
  return { ...defaultLivery(def), ...(savedLiveries()[id] ?? {}) };
}

function saveLivery(id: string, l: Livery): void {
  const all = savedLiveries();
  all[id] = l;
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* storage full: livery stays for this session */ }
}

/** A few ready-made schemes per aircraft (all fictional). */
const PRESETS: { name: string; l: Partial<Livery> }[] = [
  { name: 'Factory', l: {} },
  { name: 'Polar', l: { body: '#f4f6f8', wing: '#f4f6f8', tail: '#d8282f', stripe: '#d8282f', engine: '#d8282f', pattern: 'band' } },
  { name: 'Midnight', l: { body: '#1d2433', wing: '#2b3346', tail: '#e8b730', stripe: '#e8b730', engine: '#1d2433', finish: 'metallic' } },
  { name: 'Racer', l: { body: '#f2c200', wing: '#f2c200', tail: '#111111', stripe: '#111111', engine: '#111111', pattern: 'checker' } },
  { name: 'Forest', l: { body: '#3f5d3a', wing: '#4a6a43', tail: '#e9e2c9', stripe: '#e9e2c9', engine: '#2b3a28', finish: 'matte', dirt: 0.35 } },
  { name: 'Coast guard', l: { body: '#f4f6f8', wing: '#f4f6f8', tail: '#f05a1a', stripe: '#f05a1a', engine: '#1c3f7a', pattern: 'chevron' } },
  { name: 'Bare metal', l: { body: '#c7cbd0', wing: '#c7cbd0', tail: '#c7cbd0', stripe: '#2a5db0', engine: '#9aa0a6', finish: 'chrome' } }
];

export class Hangar {
  private renderer: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(30, 1, 0.1, 500);
  private model: AircraftModel | null = null;
  private raf = 0;
  private yaw = 0.7; private pitch = 0.22; private dist = 12; private auto = true;
  private def: AircraftDef;
  private livery: Livery;
  private ro: ResizeObserver | null = null;
  private last = 0;

  constructor(private root: HTMLElement, initial: string, private onFly: (id: string, l: Livery) => void, private onBack: () => void) {
    this.def = AIRCRAFT[initial] ?? AIRCRAFT_LIST[0];
    this.livery = liveryFor(this.def.id);
    this.render();
  }

  private render(): void {
    const d = this.def;
    const li = this.livery;
    const col = (k: keyof Livery, label: TKey) => `<label class="pc">${t(label)}<input type="color" data-c="${k}" value="${li[k] as string}"></label>`;
    const sel = (k: keyof Livery, opts: [string, TKey][]) => `<select data-s="${k}">${opts.map(([v, l]) => `<option value="${v}" ${li[k] === v ? 'selected' : ''}>${t(l)}</option>`).join('')}</select>`;
    const kt = (v: number) => `${Math.round(v)} kt`;
    const mtow = d.parts.reduce((a, p) => a + p.mass * (p.mirror ? 2 : 1), 0) + d.tanks.reduce((a, x) => a + x.capacity, 0) + d.stations.reduce((a, s) => a + s.max, 0);
    const eng = d.engines.length ? `${d.engines.length}× ${d.engines[0].type === 'jet' ? `${Math.round((d.engines[0].thrust ?? 0) / 1000)} kN${d.engines[0].afterburner ? ' + AB' : ''}` : `${Math.round((d.engines[0].power ?? 0) / 1000)} kW ${d.engines[0].type}`}` : t('noEngine');
    this.root.innerHTML = `
      <div class="hangar">
        <div class="hlist">
          <button class="back" data-a="back">‹ ${t('back')}</button>
          ${AIRCRAFT_LIST.map((a) => `<button class="hitem ${a.id === d.id ? 'on' : ''}" data-id="${a.id}"><b>${esc(a.name)}</b><small>${esc(a.category)}</small></button>`).join('')}
        </div>
        <div class="hview"><canvas id="hcv"></canvas>
          <div class="hname"><h2>${esc(d.name)}</h2><div class="reg">${esc(li.registration ?? '')}</div></div>
          <div class="hhint">${t('hangarDrag')}</div>
        </div>
        <div class="hside">
          <p class="small">${esc(d.description)}</p>
          <table class="specs">
            <tr><td>${t('engines')}</td><td>${eng}</td></tr>
            <tr><td>${t('span')}</td><td>${d.span.toFixed(1)} m</td></tr>
            <tr><td>${t('maxMass')}</td><td>≈ ${Math.round(mtow).toLocaleString()} kg</td></tr>
            <tr><td>${t('cruiseSpeed')}</td><td>${kt(d.speeds.cruise)}</td></tr>
            <tr><td>${t('stallSpeed')}</td><td>${kt(d.speeds.vs0)} / ${kt(d.speeds.vs1)}</td></tr>
            <tr><td>${t('gLimits')}</td><td>+${d.limits.gPos} / ${d.limits.gNeg} g</td></tr>
            <tr><td>Vne / Mmo</td><td>${kt(d.limits.vne)}${d.limits.mmo ? ' / M' + d.limits.mmo.toFixed(2) : ''}</td></tr>
          </table>
          <h3>${t('paintShop')}</h3>
          <div class="presets">${PRESETS.map((p, i) => `<button data-p="${i}" class="small">${esc(p.name)}</button>`).join('')}</div>
          <div class="pgrid">
            ${col('body', 'pBody')}${col('wing', 'pWing')}${col('tail', 'pTail')}${col('stripe', 'pStripe')}${col('engine', 'pEngine')}
          </div>
          <label>${t('pFinish')} ${sel('finish', [['matte', 'fMatte'], ['gloss', 'fGloss'], ['metallic', 'fMetallic'], ['chrome', 'fChrome']])}</label>
          <label>${t('pPattern')} ${sel('pattern', [['none', 'patNone'], ['band', 'patBand'], ['chevron', 'patChevron'], ['split', 'patSplit'], ['checker', 'patChecker']])}</label>
          <label>${t('pDirt')} <input type="range" min="0" max="1" step="0.05" data-r="dirt" value="${li.dirt}"></label>
          <label>${t('pRegistration')} <input type="text" maxlength="8" data-t="registration" value="${esc(li.registration ?? '')}"></label>
          <div class="row"><button data-a="reset">${t('reset')}</button><button class="primary" data-a="fly">${t('flyThis')}</button></div>
        </div>
      </div>`;
    const q = <T extends Element>(s: string) => this.root.querySelector<T>(s);
    q('[data-a="back"]')!.addEventListener('click', () => { this.dispose(); this.onBack(); });
    q('[data-a="fly"]')!.addEventListener('click', () => { saveLivery(d.id, this.livery); this.dispose(); this.onFly(d.id, this.livery); });
    q('[data-a="reset"]')!.addEventListener('click', () => { this.livery = defaultLivery(d); saveLivery(d.id, this.livery); this.rebuild(); });
    for (const b of this.root.querySelectorAll<HTMLButtonElement>('.hitem')) b.addEventListener('click', () => {
      saveLivery(this.def.id, this.livery);
      this.def = AIRCRAFT[b.dataset.id!]; this.livery = liveryFor(this.def.id); this.rebuild();
    });
    for (const b of this.root.querySelectorAll<HTMLButtonElement>('[data-p]')) b.addEventListener('click', () => {
      const p = PRESETS[Number(b.dataset.p)];
      this.livery = { ...defaultLivery(d), ...p.l, registration: this.livery.registration };
      this.rebuild();
    });
    const changed = () => { this.model?.applyLivery(this.livery); this.model?.setRegistration(this.livery.registration ?? ''); saveLivery(d.id, this.livery); const r = q('.reg'); if (r) r.textContent = this.livery.registration ?? ''; };
    for (const i of this.root.querySelectorAll<HTMLInputElement>('[data-c]')) i.addEventListener('input', () => { (this.livery as unknown as Record<string, string>)[i.dataset.c!] = i.value; changed(); });
    for (const s of this.root.querySelectorAll<HTMLSelectElement>('[data-s]')) s.addEventListener('change', () => { (this.livery as unknown as Record<string, string>)[s.dataset.s!] = s.value; changed(); });
    q<HTMLInputElement>('[data-r="dirt"]')!.addEventListener('input', (e) => { this.livery.dirt = Number((e.target as HTMLInputElement).value); changed(); });
    q<HTMLInputElement>('[data-t="registration"]')!.addEventListener('input', (e) => {
      this.livery.registration = (e.target as HTMLInputElement).value.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 8); changed();
    });
    this.setupView(q<HTMLCanvasElement>('#hcv')!);
  }

  private rebuild(): void {
    this.stopView();
    this.render();
  }

  private setupView(canvas: HTMLCanvasElement): void {
    try {
      this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'low-power' });
    } catch { canvas.replaceWith(Object.assign(document.createElement('div'), { className: 'small', textContent: 'WebGL unavailable' })); return; }
    const r = this.renderer;
    r.setPixelRatio(Math.min(2, devicePixelRatio));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.shadowMap.enabled = true;
    const s = this.scene;
    s.clear();
    s.background = new THREE.Color(0x20252c);
    s.add(new THREE.HemisphereLight(0xdde8ff, 0x3a3631, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 2.6);
    sun.position.set(8, 14, 6); sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    const sc = Math.max(6, this.def.span * 0.7);
    Object.assign(sun.shadow.camera, { left: -sc, right: sc, top: sc, bottom: -sc, near: 1, far: 60 });
    s.add(sun);
    const fill = new THREE.DirectionalLight(0x9fb8ff, 0.8); fill.position.set(-8, 4, -6); s.add(fill);
    // hangar floor with painted lines
    const floor = new THREE.Mesh(new THREE.CircleGeometry(60, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x5b5f66, roughness: 0.75 }));
    floor.receiveShadow = true; s.add(floor);
    const ring = new THREE.Mesh(new THREE.RingGeometry(sc * 1.05, sc * 1.1, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xe8c547 }));
    ring.position.y = 0.01; s.add(ring);
    // aircraft standing on its gear
    const m = new AircraftModel(this.def, this.livery, false);
    m.setRegistration(this.livery.registration ?? '');
    m.restPose();
    const box = new THREE.Box3().setFromObject(m.root);
    const lowest = Math.min(...this.def.gear.map((g) => g.attach[1] - g.length - g.radius), ...(this.def.floats ?? []).map((f) => Math.min(f.from[1], f.to[1])));
    m.root.position.y = -lowest;
    s.add(m.root);
    this.model = m;
    const size = box.getSize(new THREE.Vector3());
    this.dist = Math.max(size.x, size.z) * 1.9 + 3;
    // orbit by drag, pinch / wheel to zoom
    let px = 0, py = 0, down = false;
    canvas.addEventListener('pointerdown', (e) => { down = true; px = e.clientX; py = e.clientY; this.auto = false; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', (e) => {
      if (!down) return;
      this.yaw -= (e.clientX - px) * 0.008; this.pitch = Math.max(0.02, Math.min(1.2, this.pitch + (e.clientY - py) * 0.006));
      px = e.clientX; py = e.clientY;
    });
    canvas.addEventListener('pointerup', () => { down = false; });
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); this.dist = Math.max(4, Math.min(120, this.dist * (1 + e.deltaY * 0.001))); }, { passive: false });
    const resize = () => {
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (w && h) { r.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
    };
    this.ro = new ResizeObserver(resize); this.ro.observe(canvas); resize();
    const centre = box.getCenter(new THREE.Vector3()); centre.y -= lowest;
    this.last = performance.now();
    const loop = () => {
      this.raf = requestAnimationFrame(loop);
      const now = performance.now(), dt = Math.min(0.1, (now - this.last) / 1000); this.last = now;
      if (this.auto) this.yaw += dt * 0.25;
      const c = this.camera;
      c.position.set(centre.x + Math.sin(this.yaw) * Math.cos(this.pitch) * this.dist, centre.y + Math.sin(this.pitch) * this.dist, centre.z + Math.cos(this.yaw) * Math.cos(this.pitch) * this.dist);
      c.lookAt(centre);
      r.render(s, c);
    };
    loop();
  }

  private stopView(): void {
    cancelAnimationFrame(this.raf);
    this.ro?.disconnect(); this.ro = null;
    if (this.model) { this.scene.remove(this.model.root); this.model.dispose(); this.model = null; }
    this.scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } });
    this.scene.clear();
    if (this.renderer) { this.renderer.dispose(); this.renderer.forceContextLoss(); this.renderer = null; }
  }

  dispose(): void { this.stopView(); }
}
