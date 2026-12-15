// Heads-up display (2D canvas over the 3D view): speed and altitude tapes, heading,
// vertical speed, G, power, configuration and warnings. Full, minimal or off.
import type { AircraftSim } from '../physics/aircraft';
import type { Settings } from '../core/settings';
import { t } from '../core/i18n';

const D2R = Math.PI / 180;

export interface Warning { key: string; text: string; level: 'caution' | 'warning' }

export class Hud {
  canvas: HTMLCanvasElement;
  g: CanvasRenderingContext2D;
  private acc = 0;
  private dpr = 1;
  warnings: Warning[] = [];
  message = '';
  messageTimer = 0;
  extraLines: string[] = [];

  constructor(parent: HTMLElement, private settings: Settings) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'hud';
    parent.appendChild(this.canvas);
    this.g = this.canvas.getContext('2d')!;
    this.resize();
  }

  resize(): void {
    this.dpr = Math.min(2, devicePixelRatio || 1);
    this.canvas.width = Math.round(innerWidth * this.dpr);
    this.canvas.height = Math.round(innerHeight * this.dpr);
    const cs = getComputedStyle(document.documentElement);
    this.sal = parseFloat(cs.getPropertyValue('--sal')) || 0;
    this.sat = parseFloat(cs.getPropertyValue('--sat')) || 0;
  }

  flash(msg: string, secs = 3): void { this.message = msg; this.messageTimer = secs; }

  private spd(ms: number): [string, string] {
    return this.settings.units === 'metric' ? [(ms * 3.6).toFixed(0), 'km/h'] : [(ms / 0.5144).toFixed(0), 'kt'];
  }
  private alt(m: number): [string, string] {
    return this.settings.units === 'metric' ? [m.toFixed(0), 'm'] : [(m / 0.3048).toFixed(0), 'ft'];
  }

  draw(dt: number, sim: AircraftSim, inside: boolean, info: { ap: string; replay: boolean; paused: boolean; score?: string; nav?: { valid: boolean; ident: string; cdi: number; gsValid: boolean; gs: number; dme: number; kind: string } }): void {
    this.acc += dt;
    this.messageTimer -= dt;
    if (this.acc < 1 / 30) return;
    this.acc = 0;
    const g = this.g, W = this.canvas.width / this.dpr, H = this.canvas.height / this.dpr;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const mode = this.settings.hud;
    const scale = this.settings.textScale;
    const cb = this.settings.colorblind;
    const green = cb ? '#4fc3ff' : '#7dff8a', amber = cb ? '#ffd84a' : '#ffb020', red = cb ? '#ff4fd8' : '#ff3b30';
    const tel = sim.tel;
    g.textBaseline = 'middle';
    g.shadowColor = 'rgba(0,0,0,0.7)'; g.shadowBlur = 4;
    const font = (s: number) => `600 ${Math.round(s * scale)}px -apple-system, system-ui, sans-serif`;
    // warnings (always shown)
    const ws = this.warnings;
    if (ws.length) {
      const blink = (performance.now() / 400) % 2 < 1.4;
      ws.forEach((w, i) => {
        if (w.level === 'warning' && !blink) return;
        g.font = font(26); g.textAlign = 'center';
        g.fillStyle = w.level === 'warning' ? red : amber;
        g.fillText(w.text, W / 2, 70 + i * 34);
      });
    }
    if (this.messageTimer > 0) { g.font = font(20); g.textAlign = 'center'; g.fillStyle = '#fff'; g.fillText(this.message, W / 2, H * 0.3); }
    if (info.paused) { g.font = font(34); g.textAlign = 'center'; g.fillStyle = '#fff'; g.fillText(t('paused'), W / 2, H * 0.4); }
    if (mode === 'off') return;
    const [sv, su] = this.spd(tel.ias);
    const [av, au] = this.alt(tel.alt);
    if (mode === 'minimal' || inside) {
      g.font = font(18); g.textAlign = 'left'; g.fillStyle = green;
      const vsU = this.settings.units === 'metric' ? `${tel.vs.toFixed(1)} m/s` : `${(tel.vs / 0.3048 * 60).toFixed(0)} fpm`;
      const line = `${sv} ${su}   ${av} ${au}   ${String(Math.round(tel.heading / D2R) % 360).padStart(3, '0')}°   ${vsU}   ${Math.round(sim.controls.throttle * 100)}%`;
      g.fillText(line, 18 + this.safeLeft(), H - 24);
      return;
    }
    // ---- full HUD tapes
    const cx = W / 2, cy = H * 0.42;
    const tapeH = Math.min(320, H * 0.42);
    g.lineWidth = 2;
    g.strokeStyle = green; g.fillStyle = green;
    // speed tape
    const sx = cx - Math.min(360, W * 0.3);
    const iasU = this.settings.units === 'metric' ? tel.ias * 3.6 : tel.ias / 0.5144;
    const ppu = this.settings.units === 'metric' ? 1.6 : 3;
    g.save(); g.beginPath(); g.rect(sx - 70, cy - tapeH / 2, 80, tapeH); g.clip();
    g.font = font(14); g.textAlign = 'right';
    const stepS = this.settings.units === 'metric' ? 20 : 10;
    for (let v = Math.floor(iasU / stepS) * stepS - 80; v < iasU + 80; v += stepS) {
      if (v < 0) continue;
      const y = cy - (v - iasU) * ppu;
      g.beginPath(); g.moveTo(sx, y); g.lineTo(sx - 10, y); g.stroke();
      g.fillText(String(v), sx - 16, y);
    }
    g.restore();
    g.font = font(22); g.textAlign = 'right';
    g.fillStyle = tel.overspeed ? red : tel.stall > 0.05 ? red : green;
    g.fillText(`${sv}`, sx - 14, cy);
    g.font = font(12); g.fillText(su, sx - 14, cy + 22);
    g.strokeRect(sx - 78, cy - 18, 72, 36);
    // altitude tape
    const ax = cx + Math.min(360, W * 0.3);
    const altU = this.settings.units === 'metric' ? tel.alt : tel.alt / 0.3048;
    const ppa = this.settings.units === 'metric' ? 1 : 0.3;
    const stepA = this.settings.units === 'metric' ? 50 : 100;
    g.fillStyle = green;
    g.save(); g.beginPath(); g.rect(ax - 10, cy - tapeH / 2, 110, tapeH); g.clip();
    g.font = font(14); g.textAlign = 'left';
    for (let a = Math.floor(altU / stepA) * stepA - stepA * 6; a < altU + stepA * 6; a += stepA) {
      const y = cy - (a - altU) * ppa;
      g.beginPath(); g.moveTo(ax, y); g.lineTo(ax + 10, y); g.stroke();
      g.fillText(String(a), ax + 16, y);
    }
    g.restore();
    g.font = font(22); g.textAlign = 'left'; g.fillText(av, ax + 14, cy); g.font = font(12); g.fillText(au, ax + 14, cy + 22);
    g.strokeRect(ax + 6, cy - 18, 92, 36);
    // radar altitude near the ground
    if (tel.agl < 760) { const [rv, ru] = this.alt(Math.max(0, tel.agl)); g.font = font(16); g.fillStyle = tel.agl < 60 ? amber : green; g.fillText(`R ${rv} ${ru}`, ax + 8, cy + tapeH / 2 + 18); }
    // vertical speed
    g.fillStyle = green;
    const vs = this.settings.units === 'metric' ? `${tel.vs >= 0 ? '+' : ''}${tel.vs.toFixed(1)} m/s` : `${tel.vs >= 0 ? '+' : ''}${(tel.vs / 0.3048 * 60).toFixed(0)} fpm`;
    g.font = font(15); g.textAlign = 'left'; g.fillText(vs, ax + 8, cy - tapeH / 2 - 14);
    // heading tape
    const hy = 34 + this.safeTop();
    const hdg = tel.heading / D2R;
    g.save(); g.beginPath(); g.rect(cx - 160, hy - 20, 320, 44); g.clip();
    g.font = font(13); g.textAlign = 'center';
    for (let d = Math.floor(hdg / 5) * 5 - 40; d < hdg + 40; d += 5) {
      const x = cx + (d - hdg) * 4;
      g.beginPath(); g.moveTo(x, hy); g.lineTo(x, hy + (d % 10 === 0 ? 10 : 5)); g.stroke();
      if (d % 10 === 0) { const n = ((d % 360) + 360) % 360; g.fillText(n === 0 ? 'N' : n === 90 ? 'E' : n === 180 ? 'S' : n === 270 ? 'W' : String(n / 10), x, hy + 20); }
    }
    g.restore();
    g.font = font(18); g.textAlign = 'center'; g.fillText(String(Math.round(hdg) % 360).padStart(3, '0'), cx, hy - 10);
    // horizon & flight path marker (3rd person centre)
    g.save();
    g.translate(cx, cy);
    g.rotate(-tel.bank);
    const ppd = 6;
    const off = (tel.pitch / D2R) * ppd;
    g.globalAlpha = 0.65;
    g.beginPath(); g.moveTo(-120, off); g.lineTo(-40, off); g.moveTo(40, off); g.lineTo(120, off); g.stroke();
    for (const d of [-10, 10, 20]) { const y = off - d * ppd; g.setLineDash(d < 0 ? [6, 6] : []); g.beginPath(); g.moveTo(-50, y); g.lineTo(-20, y); g.moveTo(20, y); g.lineTo(50, y); g.stroke(); }
    g.setLineDash([]);
    g.restore();
    g.globalAlpha = 1;
    g.beginPath(); g.moveTo(cx - 24, cy); g.lineTo(cx - 8, cy); g.moveTo(cx + 8, cy); g.lineTo(cx + 24, cy); g.moveTo(cx, cy - 8); g.lineTo(cx, cy - 16); g.stroke();
    g.beginPath(); g.arc(cx, cy, 7, 0, Math.PI * 2); g.stroke();
    // nav needles (when a station or GPS course is active)
    const nv = info.nav;
    if (nv && nv.valid) {
      const by = cy + tapeH / 2 + 30, bw = 200;
      g.strokeStyle = green; g.globalAlpha = 0.8;
      for (let i = -2; i <= 2; i++) { g.beginPath(); g.arc(cx + i * bw / 4, by, 3, 0, Math.PI * 2); g.stroke(); }
      g.globalAlpha = 1;
      g.fillStyle = '#e04cff';
      g.fillRect(cx + nv.cdi * bw / 2 - 3, by - 12, 6, 24);
      g.fillStyle = green; g.font = font(13); g.textAlign = 'center';
      g.fillText(`${nv.kind} ${nv.ident}  ${(nv.dme / 1852).toFixed(1)} NM`, cx, by + 26);
      if (nv.gsValid) {
        const gx = ax + 118, gh = 150;
        for (let i = -2; i <= 2; i++) { g.beginPath(); g.arc(gx, cy + i * gh / 4, 3, 0, Math.PI * 2); g.stroke(); }
        g.fillStyle = '#e04cff';
        g.beginPath(); const yy = cy - nv.gs * gh / 2; g.moveTo(gx - 8, yy); g.lineTo(gx, yy - 7); g.lineTo(gx + 8, yy); g.lineTo(gx, yy + 7); g.closePath(); g.fill();
      }
    }
    // left status block
    const lx = 16 + this.safeLeft(), ly = H * 0.14;
    g.font = font(15); g.textAlign = 'left'; g.fillStyle = green;
    const e = sim.engines[0];
    const lines = [
      `${t('throttle')} ${Math.round(sim.controls.throttle * 100)}%` + (e ? (e.def.type === 'piston' ? `  ${e.rpm.toFixed(0)} rpm` : `  N1 ${(e.n1 * 100).toFixed(0)}%`) : ''),
      `G ${tel.nz.toFixed(1)}   AoA ${tel.ias > 12 ? (tel.alpha / D2R).toFixed(0) + "°" : "—"}`,
      `${t('flaps')} ${Math.round(sim.flap * 100)}%` + (sim.def.gear.some((x) => x.retract) ? `   ${t('gear')} ${sim.gearPos > 0.99 ? '▼' : sim.gearPos < 0.01 ? '▲' : '…'}` : ''),
      `${t('trim')} ${(sim.controls.trim * 100).toFixed(0)}   ${t('fuel')} ${this.settings.units === 'metric' ? tel.fuel.toFixed(0) + ' kg' : (tel.fuel / sim.def.fuelDensity / 3.785).toFixed(1) + ' gal'}`,
      `GS ${this.spd(tel.gs).join(' ')}   ${info.ap}`
    ];
    if (sim.controls.parkingBrake) lines.push(t('parkingBrake'));
    if (sim.controls.brake > 0) lines.push(t('brakes'));
    lines.push(...this.extraLines);
    lines.forEach((l, i) => g.fillText(l, lx, ly + i * 22 * scale));
    if (info.replay) { g.fillStyle = amber; g.font = font(18); g.fillText('● REPLAY', lx, ly - 30); }
    if (info.score) { g.textAlign = 'center'; g.font = font(20); g.fillStyle = '#fff'; g.fillText(info.score, cx, H * 0.24); }
  }

  private sal = 0; private sat = 0;
  private safeLeft(): number { return this.sal; }
  private safeTop(): number { return this.sat; }

  dispose(): void { this.canvas.remove(); }
}
