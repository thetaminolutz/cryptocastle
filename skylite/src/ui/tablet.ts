// Kneeboard tablet: flight info, moving map with radio/GPS navigation, autopilot panel
// and the failures page. Large touch targets; re-rendered once a second (the map at
// 10 Hz) while open, and only while open.
import { t, type TKey } from '../core/i18n';
import type { AircraftSim } from '../physics/aircraft';
import type { Autopilot } from '../physics/autopilot';
import type { AircraftDef } from '../physics/types';
import { AIRPORT_GEO } from '../world/terrain';
import { runwayNames } from '../world/airports';
import { NAVAIDS, type NavSystem } from '../game/nav';
import { FAILURES, type FailureManager, type FailureTarget } from '../game/failures';
import type { WorldEnvironment } from '../world/world';
import type { Atc, AtcCtx } from '../game/atc';
import type { Contact } from '../game/traffic';

export interface TabletHost {
  sim: AircraftSim; def: AircraftDef; ap: Autopilot; nav: NavSystem; env: WorldEnvironment;
  failures: FailureManager; failTarget(): FailureTarget;
  engageAp(): void; showChecklist(): void; close(): void;
  atc?: Atc; atcCtx?: AtcCtx; traffic?: () => Contact[];
  setVoice?(on: boolean): void;
}

type Tab = 'info' | 'map' | 'ap' | 'fail' | 'atc';
const D2R = Math.PI / 180;
const deg3 = (r: number) => String(Math.round(((r / D2R) % 360 + 360) % 360)).padStart(3, '0');
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

export class Tablet {
  el: HTMLDivElement;
  private tab: Tab = 'map';
  private body: HTMLDivElement;
  private iv = 0;
  private mapRange = 40000; // m, half-width
  private canvas: HTMLCanvasElement | null = null;

  constructor(parent: HTMLElement, private h: TabletHost, initial?: Tab) {
    if (initial) this.tab = initial;
    const o = document.createElement('div');
    o.className = 'overlay tablet';
    o.innerHTML = `<div class="panel tabletpanel">
      <div class="ttabs">${(['map', 'ap', 'atc', 'info', 'fail'] as Tab[]).map((k) => `<button data-tab="${k}">${t(('tab_' + k) as TKey)}</button>`).join('')}
        <span class="sp"></span><button data-a="checklist">${t('checklist')}</button><button data-a="close" class="primary">✕</button></div>
      <div class="tbody"></div></div>`;
    parent.appendChild(o);
    this.el = o;
    this.body = o.querySelector<HTMLDivElement>('.tbody')!;
    o.addEventListener('click', (e) => this.click(e));
    o.addEventListener('input', (e) => this.input(e));
    this.show(this.tab);
    this.iv = window.setInterval(() => this.tick(), 100);
  }

  private n = 0;
  private tick(): void {
    this.n++;
    if (this.tab === 'map') this.drawMap();
    if (this.n % 10 === 0 && this.tab !== 'map' && this.tab !== 'fail' && this.tab !== 'atc') this.renderBody();
    if (this.n % 20 === 0 && this.tab === 'atc') this.renderBody();
    if (this.n % 10 === 0 && this.tab === 'map') this.renderNavInfo();
  }

  dispose(): void { clearInterval(this.iv); this.el.remove(); }

  /** new radio message: refresh the radio page */
  refresh(): void { if (this.tab === 'atc') this.renderBody(); }

  private show(tab: Tab): void {
    this.tab = tab;
    for (const b of this.el.querySelectorAll<HTMLButtonElement>('[data-tab]')) b.classList.toggle('on', b.dataset.tab === tab);
    this.renderBody();
  }

  // ------------------------------------------------------------ pages
  private renderBody(): void {
    const h = this.h, s = h.sim, tel = s.tel;
    if (this.tab === 'info') {
      const w = h.env.weather.p;
      const near = AIRPORT_GEO.map((g) => ({ g, d: Math.hypot(g.ap.x - s.pos.x, g.ap.z - s.pos.z), b: Math.atan2(g.ap.x - s.pos.x, -(g.ap.z - s.pos.z)) }))
        .sort((a, b) => a.d - b.d).slice(0, 5);
      const fuelKg = s.fuel.reduce((a, b) => a + b, 0), cap = h.def.tanks.reduce((a, b) => a + b.capacity, 0);
      const endurance = tel.fuelFlow > 1e-5 ? fuelKg / tel.fuelFlow / 60 : Infinity;
      const wi = h.def.stations.findIndex((x) => x.id === 'water');
      this.body.innerHTML = `<div class="cols"><div>
        <h3>${t('nearest')}</h3><table>${near.map((n) => `<tr><td><b>${n.g.ap.id}</b> ${esc(n.g.ap.name)}</td><td>${deg3(n.b)}°</td><td>${(n.d / 1852).toFixed(1)} NM</td><td>${runwayNames(n.g.ap, 0).join('/')}</td></tr>`).join('')}</table>
        <h3>${t('weather')}</h3><p>${t('wind')} ${String(Math.round(w.windDir)).padStart(3, '0')}° / ${Math.round(w.windSpeed)} kt${w.gusts > 1 ? ' G' + Math.round(w.windSpeed + w.gusts) : ''} · ${Math.round(w.tempC - tel.alt * 0.0065)} °C · QNH ${Math.round(w.qnh)} · ${t('visibility')} ${(h.env.weather.visibility() / 1000).toFixed(1)} km</p>
        </div><div>
        <h3>${t('fuelWeight')}</h3><p>${t('fuel')}: ${fuelKg.toFixed(0)} / ${cap.toFixed(0)} kg · ${isFinite(endurance) ? Math.round(endurance) + ' min' : '—'}</p>
        ${wi >= 0 ? `<p>${t('waterLoad')}: ${s.payload[wi].toFixed(0)} / ${h.def.stations[wi].max} kg</p>` : ''}
        <p>${t('mass')}: ${tel.mass.toFixed(0)} kg (max ${h.def.maxMass} kg) · CG ${tel.cgPct.toFixed(0)}% MAC</p>
        <h3>${t('speedsTitle')}</h3><p>Vs0 ${h.def.speeds.vs0} · Vs1 ${h.def.speeds.vs1} · Vr ${h.def.speeds.vr} · Vy ${h.def.speeds.vy} · Vref ${h.def.speeds.vref} · ${t('bestGlide')} ${h.def.speeds.bestGlide} kt</p>
        </div></div>`;
      return;
    }
    if (this.tab === 'map') {
      const vors = h.nav.nearest(s.pos.x, s.pos.z, 'VOR', 5), ils = h.nav.nearest(s.pos.x, s.pos.z, 'ILS', 6);
      const aps = AIRPORT_GEO.map((g) => ({ g, d: Math.hypot(g.ap.x - s.pos.x, g.ap.z - s.pos.z) })).sort((a, b) => a.d - b.d).slice(0, 6);
      this.body.innerHTML = `<div class="mapwrap"><canvas class="tmap"></canvas>
        <div class="mapzoom"><button data-a="zin">＋</button><button data-a="zout">－</button></div></div>
        <div class="navside">
          <div class="navinfo"></div>
          <h3>GPS ${t('directTo')}</h3><div class="chips">${aps.map((a) => `<button data-dct="${a.g.ap.id}">${a.g.ap.id}</button>`).join('')}</div>
          <h3>NAV1 VOR</h3><div class="chips">${vors.map((n) => `<button data-tune="${n.id}">${n.id} ${n.freq.toFixed(2)}</button>`).join('')}</div>
          <h3>NAV1 ILS</h3><div class="chips">${ils.map((n) => `<button data-tune="${n.id}">${n.airport} ${n.runway} ${n.freq.toFixed(2)}</button>`).join('')}</div>
          <div class="row"><span>OBS ${deg3(h.nav.obs)}°</span><button data-obs="-10">−10</button><button data-obs="-1">−1</button><button data-obs="1">+1</button><button data-obs="10">+10</button></div>
        </div>`;
      this.canvas = this.body.querySelector<HTMLCanvasElement>('.tmap');
      this.renderNavInfo();
      this.drawMap();
      return;
    }
    if (this.tab === 'ap') {
      const ap = h.ap;
      const b = (a: string, label: string, on: boolean, armed = false) => `<button data-ap="${a}" class="apb ${on ? 'on' : ''} ${armed ? 'armed' : ''}">${label}</button>`;
      const step = (k: string, vals: number[], txt: string) => `<div class="aprow"><span class="aplbl">${txt}</span>${vals.map((v) => `<button data-step="${k}" data-v="${v}">${v > 0 ? '+' : ''}${v}</button>`).join('')}</div>`;
      this.body.innerHTML = h.def.autopilot ? `
        <div class="fma">${ap.on ? esc(ap.modeText) : t('apOff')}</div>
        <div class="apgrid">
          ${b('ap', 'AP', ap.on)}${b('hdg', 'HDG', ap.on && ap.lat === 'HDG')}${b('nav', 'NAV', ap.on && ap.lat === 'NAV', ap.navArmed)}${b('app', 'APP', ap.on && (ap.lat === 'LOC' || ap.lat === 'ROLL'), ap.appArmed)}
          ${b('alt', 'ALT', ap.on && ap.vert === 'ALT')}${b('vs', 'VS', ap.on && ap.vert === 'VS')}${b('spd', 'A/THR', ap.spdOn)}
        </div>
        ${step('hdg', [-10, -1, 1, 10], `HDG ${deg3(ap.hdg)}°`)}
        ${step('alt', [-1000, -100, 100, 1000], `ALT ${Math.round(ap.alt / 0.3048)} ft`)}
        ${step('vs', [-500, -100, 100, 500], `VS ${Math.round(ap.vs * 196.85)} fpm`)}
        ${step('spd', [-10, -1, 1, 10], `SPD ${Math.round(ap.spd / 0.5144)} kt`)}
        <p class="small">${t(h.def.autoland ? 'apHelpAutoland' : 'apHelp')}</p>` : `<p>${t('noAutopilot')}</p>`;
      return;
    }
    if (this.tab === 'atc') {
      const a = h.atc, c = h.atcCtx;
      if (!a || !c) { this.body.innerHTML = ''; return; }
      const req = a.requests(c);
      const log = a.log.slice(-14).reverse().map((m) => `<div class="msg ${m.from}"><small>${esc(m.station)}</small>${esc(m.text)}</div>`).join('');
      this.body.innerHTML = `<div class="cols atc"><div class="atclog">${log || `<p class="small">—</p>`}</div><div>
        <h3>${t('callsign')}: ${esc(c.callsign)}</h3>
        <div class="chips col">${req.map((r) => `<button data-atc="${r.id}">${esc(r.label)}</button>`).join('') || `<p class="small">${t('noRequests')}</p>`}</div>
        <label class="rnd"><input type="checkbox" data-voice="1" ${a.voice ? 'checked' : ''}> ${t('atcVoiceT')}</label></div></div>`;
      return;
    }
    // failures
    const f = h.failures;
    this.body.innerHTML = `<p class="small">${t('failHelp')}</p><ul class="faillist">${FAILURES.filter((x) => x.applies(s)).map((x) =>
      `<li><label><input type="checkbox" data-fail="${x.id}" ${f.isActive(x.id) ? 'checked' : ''}> ${t(x.key)}</label></li>`).join('')}</ul>
      <label class="rnd"><input type="checkbox" data-rnd="1" ${f.randomOn ? 'checked' : ''}> ${t('randomFailure')}</label>
      <div><button data-a="clearfail">${t('repairAll')}</button></div>`;
  }

  private renderNavInfo(): void {
    const el = this.body.querySelector<HTMLDivElement>('.navinfo');
    if (!el) return;
    const o = this.h.nav.out, n = this.h.nav;
    const tuned = n.tuned;
    el.innerHTML = `<div class="navbig">${n.source === 'GPS' ? 'GPS' : 'NAV1 ' + n.freq.toFixed(2)} · ${o.valid ? `<b>${esc(o.ident)}</b>` : `<span class="err">${n.failed ? 'FAIL' : '—'}</span>`}</div>
      ${o.valid ? `<div>CRS ${deg3(o.course)}° · ${o.toFrom} · ${(o.dme / 1852).toFixed(1)} NM · BRG ${deg3(o.bearingTo)}°</div>
      <div class="cdi"><div class="cdibar"><i style="left:${50 + o.cdi * 45}%"></i></div>${o.gsValid ? `<div class="gsbar"><i style="top:${50 - o.gs * 45}%"></i></div>` : ''}</div>` : `<div class="small">${tuned ? esc(tuned.name) + ' — ' + t('outOfRange') : t('noStation')}</div>`}`;
  }

  // ------------------------------------------------------------ moving map (track-up off: north-up)
  private drawMap(): void {
    const cv = this.canvas;
    if (!cv || !cv.isConnected) return;
    const w = cv.clientWidth, hh = cv.clientHeight;
    if (!w || !hh) return;
    const dpr = Math.min(2, devicePixelRatio);
    if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(hh * dpr); }
    const g = cv.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#0e1a24'; g.fillRect(0, 0, w, hh);
    const s = this.h.sim;
    const sc = Math.min(w, hh) / 2 / this.mapRange;
    const P = (x: number, z: number): [number, number] => [w / 2 + (x - s.pos.x) * sc, hh / 2 + (z - s.pos.z) * sc];
    // range rings
    g.strokeStyle = 'rgba(255,255,255,0.08)'; g.lineWidth = 1;
    for (const r of [0.25, 0.5, 1]) { g.beginPath(); g.arc(w / 2, hh / 2, this.mapRange * r * sc, 0, Math.PI * 2); g.stroke(); }
    g.fillStyle = 'rgba(255,255,255,0.35)'; g.font = '11px system-ui'; g.fillText(`${(this.mapRange / 1852).toFixed(0)} NM`, w / 2 + this.mapRange * sc - 40, hh / 2 - 4);
    // runways & airports
    for (const ge of AIRPORT_GEO) {
      const ap = ge.ap;
      const [ax, ay] = P(ap.x, ap.z);
      if (ax < -50 || ay < -50 || ax > w + 50 || ay > hh + 50) continue;
      g.strokeStyle = ap.carrier ? '#9cf' : '#d7e3ee'; g.lineWidth = 3;
      for (const rw of ap.runways) {
        const hd = rw.heading * D2R, dx = Math.sin(hd) * rw.length / 2, dz = -Math.cos(hd) * rw.length / 2;
        const cx = ap.x + (rw.offset?.[0] ?? 0), cz = ap.z + (rw.offset?.[1] ?? 0);
        const [x1, y1] = P(cx - dx, cz - dz), [x2, y2] = P(cx + dx, cz + dz);
        g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
      }
      g.fillStyle = '#d7e3ee'; g.font = '12px system-ui'; g.fillText(ap.id, ax + 8, ay - 8);
    }
    // navaids
    for (const n of NAVAIDS) {
      const [x, y] = P(n.x, n.z);
      if (x < 0 || y < 0 || x > w || y > hh) continue;
      if (n.kind === 'VOR') { g.strokeStyle = '#4fb3ff'; g.lineWidth = 1.5; g.beginPath(); for (let i = 0; i <= 6; i++) { const a = (i / 6) * Math.PI * 2; g[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * 6, y + Math.sin(a) * 6); } g.stroke(); }
    }
    const nav = this.h.nav, o = nav.out;
    // active course / route
    if (nav.source === 'GPS' && nav.gps) {
      const [x1, y1] = P(nav.gps.fromX, nav.gps.fromZ), [x2, y2] = P(nav.gps.x, nav.gps.z);
      g.strokeStyle = '#e04cff'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
    } else if (nav.tuned) {
      const n = nav.tuned;
      const [x, y] = P(n.x, n.z);
      const crs = n.kind === 'ILS' ? n.course! : nav.obs;
      const L = n.kind === 'ILS' ? 20000 : 80000;
      g.strokeStyle = o.valid ? '#3ee07a' : '#6a7a6a'; g.lineWidth = 2; g.setLineDash(n.kind === 'ILS' ? [] : [8, 6]);
      g.beginPath(); g.moveTo(x - Math.sin(crs) * L * sc, y + Math.cos(crs) * L * sc); g.lineTo(x + Math.sin(crs) * (n.kind === 'ILS' ? 0 : L) * sc, y - Math.cos(crs) * (n.kind === 'ILS' ? 0 : L) * sc); g.stroke();
      g.setLineDash([]);
    }
    // traffic
    for (const c of this.h.traffic?.() ?? []) {
      const [x, y] = P(c.x, c.z);
      if (x < 0 || y < 0 || x > w || y > hh) continue;
      const dy = Math.round((c.y - s.pos.y) / 30.48);
      g.save(); g.translate(x, y); g.rotate(c.heading);
      g.fillStyle = Math.abs(dy) < 10 && Math.hypot(c.x - s.pos.x, c.z - s.pos.z) < 3000 ? '#ffb020' : '#8fd3ff';
      g.beginPath(); g.moveTo(0, -6); g.lineTo(5, 5); g.lineTo(-5, 5); g.closePath(); g.fill();
      g.restore();
      g.fillStyle = '#8fd3ff'; g.font = '10px system-ui'; g.fillText(`${dy >= 0 ? '+' : ''}${dy}`, x + 7, y + 4);
    }
    // aircraft
    const hd = s.tel.heading;
    g.save(); g.translate(w / 2, hh / 2); g.rotate(hd);
    g.fillStyle = '#ffd400'; g.beginPath(); g.moveTo(0, -12); g.lineTo(8, 9); g.lineTo(0, 5); g.lineTo(-8, 9); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(255,212,0,0.5)'; g.beginPath(); g.moveTo(0, -12); g.lineTo(0, -12 - s.tel.gs * 120 * sc); g.stroke(); // 2-minute vector
    g.restore();
    g.fillStyle = '#fff'; g.font = '13px system-ui';
    g.fillText(`${deg3(hd)}°  GS ${(s.tel.gs / 0.5144).toFixed(0)} kt  ${Math.round(s.tel.alt / 0.3048)} ft`, 10, 18);
  }

  // ------------------------------------------------------------ events
  private click(e: Event): void {
    const el = (e.target as HTMLElement).closest<HTMLElement>('button');
    if (!el) return;
    const h = this.h, d = el.dataset, ap = h.ap, s = h.sim;
    if (d.tab) { this.show(d.tab as Tab); return; }
    if (d.atc && h.atc && h.atcCtx) { h.atc.request(d.atc, h.atcCtx); this.renderBody(); return; }
    if (d.a === 'close') { h.close(); return; }
    if (d.a === 'checklist') { h.showChecklist(); return; }
    if (d.a === 'zin') { this.mapRange = Math.max(5000, this.mapRange / 2); this.drawMap(); return; }
    if (d.a === 'zout') { this.mapRange = Math.min(160000, this.mapRange * 2); this.drawMap(); return; }
    if (d.a === 'clearfail') { h.failures.clearAll(h.failTarget()); h.failures.armRandom(false, s.t); this.renderBody(); return; }
    if (d.dct) {
      const g = AIRPORT_GEO.find((x) => x.ap.id === d.dct)!;
      h.nav.directTo(g.ap.x, g.ap.z, g.ap.id, s.pos.x, s.pos.z);
      this.renderBody(); return;
    }
    if (d.tune) {
      const n = NAVAIDS.find((x) => x.id === d.tune)!;
      h.nav.tune(n);
      if (n.kind === 'VOR') h.nav.obs = Math.atan2(n.x - s.pos.x, -(n.z - s.pos.z)); // course direct to the station
      this.renderBody(); return;
    }
    if (d.obs) { h.nav.obs = ((h.nav.obs + Number(d.obs) * D2R) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI); this.renderBody(); return; }
    if (d.ap) {
      switch (d.ap) {
        case 'ap': if (ap.on) ap.disengage(); else h.engageAp(); break;
        case 'hdg': if (!ap.on) h.engageAp(); ap.setHdgMode(); break;
        case 'nav': if (!ap.on) h.engageAp(); if (ap.on) ap.armNav(); break;
        case 'app': if (!ap.on) h.engageAp(); if (ap.on) ap.armApp(); break;
        case 'alt': if (!ap.on) h.engageAp(); ap.setAltMode(); break;
        case 'vs': if (!ap.on) h.engageAp(); ap.setVsMode(Math.round(s.tel.vs * 196.85 / 100) * 100 / 196.85); break;
        case 'spd': if (!ap.spdOn) { ap.spd = Math.round(s.tel.ias / 0.5144) * 0.5144; } ap.spdOn = !ap.spdOn && ap.on; break;
      }
      this.renderBody(); return;
    }
    if (d.step) {
      const v = Number(d.v);
      if (d.step === 'hdg') ap.hdg = ((ap.hdg + v * D2R) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
      if (d.step === 'alt') ap.alt = Math.max(0, ap.alt + v * 0.3048);
      if (d.step === 'vs') { ap.vs += v / 196.85; if (ap.on) ap.vert = 'VS'; }
      if (d.step === 'spd') ap.spd = Math.max(20, ap.spd + v * 0.5144);
      this.renderBody(); return;
    }
  }

  private input(e: Event): void {
    const el = e.target as HTMLInputElement;
    const h = this.h;
    if (el.dataset.fail) h.failures.set(el.dataset.fail as never, el.checked, h.failTarget());
    if (el.dataset.rnd) h.failures.armRandom(el.checked, h.sim.t);
    if (el.dataset.voice) h.setVoice?.(el.checked);
  }
}
