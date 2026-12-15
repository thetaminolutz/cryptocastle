// Procedural aircraft instruments drawn with Canvas 2D. Used for the 3D cockpit panel
// texture. All readings come from the simulation's telemetry; the pitot/static
// instruments can be failed (frozen pitot, vacuum failure) by the failure system.
import type { AircraftSim } from '../physics/aircraft';
import { pressureAltitude } from '../physics/atmosphere';

const D2R = Math.PI / 180;

export interface InstrumentFailures { pitotFrozen: boolean; vacuum: boolean; electrics: boolean; frozenIas: number }

function bezel(g: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  g.save();
  g.beginPath(); g.arc(x, y, r + 8, 0, Math.PI * 2); g.fillStyle = '#16181b'; g.fill();
  g.beginPath(); g.arc(x, y, r + 3, 0, Math.PI * 2); g.fillStyle = '#2b2f34'; g.fill();
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = '#0c0d0f'; g.fill();
  g.restore();
}

function needle(g: CanvasRenderingContext2D, x: number, y: number, ang: number, len: number, w = 5, col = '#f2f2f2'): void {
  g.save();
  g.translate(x, y); g.rotate(ang);
  g.beginPath(); g.moveTo(-w, 10); g.lineTo(0, -len); g.lineTo(w, 10); g.closePath();
  g.fillStyle = col; g.fill();
  g.restore();
  g.beginPath(); g.arc(x, y, 7, 0, Math.PI * 2); g.fillStyle = '#333'; g.fill();
}

function ticks(g: CanvasRenderingContext2D, x: number, y: number, r: number, a0: number, a1: number, n: number, major: number, labels?: (i: number) => string, font = 22): void {
  g.save();
  g.strokeStyle = '#eee'; g.fillStyle = '#eee'; g.font = `bold ${font}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let i = 0; i <= n; i++) {
    const a = a0 + (a1 - a0) * (i / n) - Math.PI / 2;
    const big = i % major === 0;
    g.lineWidth = big ? 4 : 2;
    g.beginPath();
    g.moveTo(x + Math.cos(a) * r * (big ? 0.82 : 0.88), y + Math.sin(a) * r * (big ? 0.82 : 0.88));
    g.lineTo(x + Math.cos(a) * r * 0.97, y + Math.sin(a) * r * 0.97);
    g.stroke();
    if (big && labels) { const s = labels(i); if (s) g.fillText(s, x + Math.cos(a) * r * 0.66, y + Math.sin(a) * r * 0.66); }
  }
  g.restore();
}

function arc(g: CanvasRenderingContext2D, x: number, y: number, r: number, a0: number, a1: number, col: string, w = 8): void {
  g.beginPath(); g.arc(x, y, r, a0 - Math.PI / 2, a1 - Math.PI / 2); g.strokeStyle = col; g.lineWidth = w; g.stroke();
}

function label(g: CanvasRenderingContext2D, x: number, y: number, s: string, size = 16, col = '#bbb'): void {
  g.font = `bold ${size}px sans-serif`; g.fillStyle = col; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s, x, y);
}

/** Airspeed indicator, knots */
export function drawASI(g: CanvasRenderingContext2D, x: number, y: number, r: number, kt: number, sim: AircraftSim): void {
  bezel(g, x, y, r);
  const sp = sim.def.speeds, lim = sim.def.limits;
  const max = Math.ceil(lim.vne * 1.15 / 20) * 20;
  const ang = (v: number) => (Math.max(0, Math.min(v, max)) / max) * Math.PI * 1.75 + 0.15;
  arc(g, x, y, r * 0.93, ang(sp.vs0), ang(lim.vfe), '#e8e8e8', 7);
  arc(g, x, y, r * 0.88, ang(sp.vs1), ang(lim.vno), '#22b14c', 8);
  arc(g, x, y, r * 0.88, ang(lim.vno), ang(lim.vne), '#e8c51e', 8);
  const a = ang(lim.vne);
  g.beginPath(); g.moveTo(x + Math.cos(a - Math.PI / 2) * r * 0.78, y + Math.sin(a - Math.PI / 2) * r * 0.78); g.lineTo(x + Math.cos(a - Math.PI / 2) * r * 0.97, y + Math.sin(a - Math.PI / 2) * r * 0.97); g.strokeStyle = '#e02020'; g.lineWidth = 6; g.stroke();
  const step = max > 300 ? 50 : max > 160 ? 20 : 10;
  ticks(g, x, y, r, 0.15, 0.15 + Math.PI * 1.75, max / (step / 2), 2, (i) => String(i * step / 2), r > 100 ? 20 : 16);
  label(g, x, y + r * 0.35, 'KNOTS', 14);
  needle(g, x, y, ang(kt), r * 0.85);
}

/** Attitude indicator */
export function drawAI(g: CanvasRenderingContext2D, x: number, y: number, r: number, pitch: number, bank: number): void {
  bezel(g, x, y, r);
  g.save();
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.clip();
  g.translate(x, y); g.rotate(-bank);
  const pp = r / 40 * (180 / Math.PI); // px per rad (40° fills the radius)
  const off = pitch * pp;
  g.fillStyle = '#2f7fd0'; g.fillRect(-r * 2, -r * 3 + off, r * 4, r * 3);
  g.fillStyle = '#8a5a2b'; g.fillRect(-r * 2, off, r * 4, r * 3);
  g.strokeStyle = '#fff'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(-r * 2, off); g.lineTo(r * 2, off); g.stroke();
  g.font = 'bold 14px sans-serif'; g.fillStyle = '#fff'; g.textAlign = 'center';
  for (let d = -30; d <= 30; d += 5) {
    if (d === 0) continue;
    const yy = off - d * D2R * pp;
    const w = d % 10 === 0 ? r * 0.35 : r * 0.15;
    g.beginPath(); g.moveTo(-w, yy); g.lineTo(w, yy); g.stroke();
    if (d % 10 === 0) { g.fillText(String(Math.abs(d)), -w - 16, yy + 5); g.fillText(String(Math.abs(d)), w + 16, yy + 5); }
  }
  // bank scale (rotates with the sky)
  for (const b of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) {
    const a = b * D2R - Math.PI / 2;
    const l = b % 30 === 0 ? 0.16 : 0.09;
    g.beginPath(); g.moveTo(Math.cos(a) * r * 0.97, Math.sin(a) * r * 0.97); g.lineTo(Math.cos(a) * r * (0.97 - l), Math.sin(a) * r * (0.97 - l)); g.stroke();
  }
  g.restore();
  // fixed aircraft symbol and bank pointer
  g.save(); g.translate(x, y);
  g.strokeStyle = '#ffb000'; g.lineWidth = 6;
  g.beginPath(); g.moveTo(-r * 0.55, 0); g.lineTo(-r * 0.18, 0); g.lineTo(-r * 0.1, r * 0.08); g.moveTo(r * 0.55, 0); g.lineTo(r * 0.18, 0); g.lineTo(r * 0.1, r * 0.08); g.stroke();
  g.beginPath(); g.arc(0, 0, 5, 0, Math.PI * 2); g.fillStyle = '#ffb000'; g.fill();
  g.beginPath(); g.moveTo(0, -r * 0.8); g.lineTo(-9, -r * 0.66); g.lineTo(9, -r * 0.66); g.closePath(); g.fill();
  g.restore();
}

/** Altimeter (feet, 3 pointers) with Kollsman window */
export function drawALT(g: CanvasRenderingContext2D, x: number, y: number, r: number, ft: number, qnh: number): void {
  bezel(g, x, y, r);
  ticks(g, x, y, r, 0, Math.PI * 2, 50, 5, (i) => (i < 50 ? String(i / 5) : ''), r > 100 ? 24 : 18);
  g.fillStyle = '#222'; g.fillRect(x + r * 0.25, y - 12, r * 0.55, 24);
  label(g, x + r * 0.52, y, qnh.toFixed(0), 15, '#fff');
  label(g, x, y + r * 0.4, 'ALT', 14);
  const a100 = (ft % 1000) / 1000 * Math.PI * 2, a1000 = (ft % 10000) / 10000 * Math.PI * 2, a10k = (ft % 100000) / 100000 * Math.PI * 2;
  needle(g, x, y, a10k, r * 0.92, 2);
  needle(g, x, y, a1000, r * 0.55, 8);
  needle(g, x, y, a100, r * 0.85, 4);
}

/** Turn coordinator with inclinometer ball */
export function drawTC(g: CanvasRenderingContext2D, x: number, y: number, r: number, turnRate: number, slip: number, powered: boolean): void {
  bezel(g, x, y, r);
  label(g, x, y - r * 0.55, 'TURN COORDINATOR', 13);
  const std = 3 * D2R; // standard rate
  const ang = Math.max(-1.6, Math.min(1.6, turnRate / std)) * (20 * D2R) * (powered ? 1 : 0);
  g.strokeStyle = '#fff'; g.lineWidth = 4;
  for (const s of [-1, 1]) { const a = s * 20 * D2R; g.beginPath(); g.moveTo(x + Math.cos(a) * r * 0.65, y + Math.sin(a) * r * 0.65 - 4); g.lineTo(x + Math.cos(a) * r * 0.85, y + Math.sin(a) * r * 0.85 - 4); g.stroke(); }
  label(g, x - r * 0.75, y + r * 0.35, 'L', 18, '#fff'); label(g, x + r * 0.75, y + r * 0.35, 'R', 18, '#fff');
  g.save(); g.translate(x, y); g.rotate(ang);
  g.strokeStyle = '#fff'; g.lineWidth = 6;
  g.beginPath(); g.moveTo(-r * 0.62, 0); g.lineTo(r * 0.62, 0); g.moveTo(0, -r * 0.18); g.lineTo(0, 0); g.stroke();
  g.beginPath(); g.arc(0, 0, 10, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill();
  g.restore();
  // ball
  const by = y + r * 0.45;
  g.fillStyle = '#ddd'; g.fillRect(x - r * 0.5, by - 12, r, 24);
  g.fillStyle = '#111'; g.fillRect(x - 15, by - 12, 3, 24); g.fillRect(x + 12, by - 12, 3, 24);
  g.beginPath(); g.arc(x - slip * r * 0.4, by, 10, 0, Math.PI * 2); g.fillStyle = '#111'; g.fill();
  if (!powered) { g.fillStyle = '#c00'; g.fillRect(x - r * 0.3, y - r * 0.35, r * 0.6, 20); label(g, x, y - r * 0.35 + 10, 'OFF', 14, '#fff'); }
}

/** Heading indicator */
export function drawDG(g: CanvasRenderingContext2D, x: number, y: number, r: number, hdg: number, bug: number): void {
  bezel(g, x, y, r);
  g.save(); g.translate(x, y); g.rotate(-hdg);
  g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let d = 0; d < 360; d += 5) {
    const a = d * D2R - Math.PI / 2, big = d % 30 === 0;
    g.lineWidth = d % 10 === 0 ? 3 : 1.5;
    g.beginPath(); g.moveTo(Math.cos(a) * r * (big ? 0.78 : 0.86), Math.sin(a) * r * (big ? 0.78 : 0.86)); g.lineTo(Math.cos(a) * r * 0.97, Math.sin(a) * r * 0.97); g.stroke();
    if (big) {
      g.save(); g.rotate(d * D2R); g.font = 'bold 22px sans-serif';
      g.fillText(d === 0 ? 'N' : d === 90 ? 'E' : d === 180 ? 'S' : d === 270 ? 'W' : String(d / 10), 0, -r * 0.62); g.restore();
    }
  }
  // heading bug
  g.save(); g.rotate(bug); g.fillStyle = '#ff9c1a'; g.fillRect(-10, -r * 0.99, 20, 12); g.restore();
  g.restore();
  g.save(); g.translate(x, y); g.strokeStyle = '#ffb000'; g.lineWidth = 5;
  g.beginPath(); g.moveTo(0, -r * 0.45); g.lineTo(0, r * 0.4); g.moveTo(-r * 0.3, -r * 0.05); g.lineTo(r * 0.3, -r * 0.05); g.moveTo(-r * 0.13, r * 0.33); g.lineTo(r * 0.13, r * 0.33); g.stroke();
  g.beginPath(); g.moveTo(0, -r * 0.98); g.lineTo(-9, -r * 0.84); g.lineTo(9, -r * 0.84); g.closePath(); g.fillStyle = '#ffb000'; g.fill();
  g.restore();
}

/** Vertical speed, ft/min ×100 */
export function drawVSI(g: CanvasRenderingContext2D, x: number, y: number, r: number, fpm: number): void {
  bezel(g, x, y, r);
  const ang = (v: number) => -Math.PI / 2 + Math.max(-1, Math.min(1, v / 2000)) * Math.PI * 0.9;
  g.save(); g.strokeStyle = '#eee'; g.fillStyle = '#eee'; g.font = 'bold 20px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let v = -2000; v <= 2000; v += 100) {
    const a = ang(v);
    const big = v % 500 === 0;
    g.lineWidth = big ? 4 : 2;
    const aa = a - Math.PI / 2;
    g.beginPath(); g.moveTo(x + Math.cos(aa) * r * (big ? 0.8 : 0.88), y + Math.sin(aa) * r * (big ? 0.8 : 0.88)); g.lineTo(x + Math.cos(aa) * r * 0.97, y + Math.sin(aa) * r * 0.97); g.stroke();
    if (big && v % 1000 === 0) g.fillText(String(Math.abs(v / 100)), x + Math.cos(aa) * r * 0.64, y + Math.sin(aa) * r * 0.64);
  }
  g.restore();
  label(g, x + r * 0.3, y - r * 0.28, 'UP', 13); label(g, x + r * 0.3, y + r * 0.28, 'DN', 13);
  label(g, x - r * 0.15, y, 'VSI', 13);
  needle(g, x, y, ang(fpm), r * 0.85);
}

/** Small round engine/system gauge with green/yellow/red arcs */
export function drawGauge(g: CanvasRenderingContext2D, x: number, y: number, r: number, v: number, min: number, max: number, title: string, unit: string, green: [number, number], red?: number, fmt = (n: number) => n.toFixed(0)): void {
  bezel(g, x, y, r);
  const ang = (q: number) => -Math.PI * 0.75 + ((Math.max(min, Math.min(max, q)) - min) / (max - min)) * Math.PI * 1.5;
  arc(g, x, y, r * 0.86, ang(green[0]), ang(green[1]), '#22b14c', 7);
  if (red !== undefined) arc(g, x, y, r * 0.86, ang(red), ang(max), '#d22', 7);
  ticks(g, x, y, r, ang(min), ang(max), 10, 5);
  label(g, x, y + r * 0.42, title, 13);
  label(g, x, y + r * 0.7, fmt(v) + unit, 15, '#fff');
  needle(g, x, y, ang(v), r * 0.8, 4);
}

/** Draws a complete general-aviation panel onto a canvas (1600×600 layout). */
export function drawAnalogPanel(g: CanvasRenderingContext2D, sim: AircraftSim, fail: InstrumentFailures, extra: { qnh: number; hdgBug: number; switches: Record<string, boolean>; apOn: boolean; apMode: string; com: string; nav: string; navOut?: { valid: boolean; cdi: number; gsValid: boolean; gs: number; toFrom: string } }): void {
  const W = g.canvas.width, H = g.canvas.height;
  const sx = W / 1600, sy = H / 600;
  g.setTransform(sx, 0, 0, sy, 0, 0);
  // panel background
  const grad = g.createLinearGradient(0, 0, 0, 600);
  grad.addColorStop(0, '#3a3f45'); grad.addColorStop(1, '#25292d');
  g.fillStyle = grad; g.fillRect(0, 0, 1600, 600);
  const t = sim.tel;
  const powered = !fail.electrics && extra.switches.master !== false;
  const vac = !fail.vacuum;
  const iasKt = fail.pitotFrozen ? fail.frozenIas : t.ias / 0.5144;
  const r = 118;
  const cx0 = 270, cy0 = 160, dx = 270, dy = 280;
  drawASI(g, cx0, cy0, r, iasKt, sim);
  drawAI(g, cx0 + dx, cy0, r, vac ? t.pitch : t.pitch * 0.2 + 0.2, vac ? t.bank : 0.6);
  const altFt = pressureAltitude(sim.atmo.p) / 0.3048 + (extra.qnh - 1013.25) * 27.3;
  drawALT(g, cx0 + 2 * dx, cy0, r, Math.max(0, altFt), extra.qnh);
  drawTC(g, cx0, cy0 + dy, r, t.turnRate, t.slip, powered);
  drawDG(g, cx0 + dx, cy0 + dy, r, vac ? t.heading : t.heading + 0.4, extra.hdgBug);
  drawVSI(g, cx0 + 2 * dx, cy0 + dy, r, (fail.pitotFrozen ? 0 : t.vs) / 0.3048 * 60);
  // engine cluster
  const e = sim.engines[0];
  const ex = 1080;
  if (e) {
    const isJet = e.def.type === 'jet';
    if (e.def.type === 'piston') drawGauge(g, ex, 130, 92, e.rpm, 0, 3500, 'RPM', '', [2100, 2700], 2700);
    else drawGauge(g, ex, 130, 92, e.n1 * 100, 0, 110, isJet ? 'N1 %' : 'NG %', '', [60, 100], 101, (n) => n.toFixed(1));
    drawGauge(g, ex + 210, 130, 92, e.def.type === 'piston' ? e.map / 3386.4 : e.egt - 273, e.def.type === 'piston' ? 10 : 0, e.def.type === 'piston' ? 35 : 1000, e.def.type === 'piston' ? 'MAP inHg' : 'ITT °C', '', e.def.type === 'piston' ? [15, 30] : [300, 760], e.def.type === 'piston' ? undefined : 800, (n) => n.toFixed(e.def.type === 'piston' ? 1 : 0));
  }
  drawGauge(g, ex + 420, 130, 92, t.nz, -3, 8, 'G', '', [-1, sim.def.limits.gPos], sim.def.limits.gPos, (n) => n.toFixed(1));
  // small gauges row
  const fuelL = sim.fuel[0] ?? 0, fuelR = sim.fuel[1] ?? 0;
  const capL = sim.def.tanks[0]?.capacity || 1, capR = sim.def.tanks[1]?.capacity || 1;
  const sm = 62;
  drawGauge(g, ex - 30, 355, sm, powered ? (fuelL / capL) * 100 : 0, 0, 100, 'FUEL L', '%', [15, 100]);
  drawGauge(g, ex + 120, 355, sm, powered ? (fuelR / capR) * 100 : 0, 0, 100, 'FUEL R', '%', [15, 100]);
  if (e) {
    drawGauge(g, ex + 270, 355, sm, e.oilP, 0, 115, 'OIL P', '', [60, 90], 100);
    drawGauge(g, ex + 420, 355, sm, e.oilT - 273, 0, 150, 'OIL °C', '', [40, 118], 118);
    drawGauge(g, ex + 570, 355, sm, (e.def.type === 'piston' ? e.cht : e.egt) - 273, 0, 300, e.def.type === 'piston' ? 'CHT' : 'EGT', '', [90, 230], 240);
  }
  // annunciators and switches (tappable)
  const sw = extra.switches;
  const names: [string, string][] = [['master', 'MASTER'], ['avionics', 'AVIONICS'], ['beacon', 'BEACON'], ['nav', 'NAV LT'], ['strobe', 'STROBE'], ['landing', 'LDG LT'], ['taxi', 'TAXI LT'], ['pitotHeat', 'PITOT HT'], ['fuelPump', 'FUEL PUMP'], ['carbHeat', 'CARB HT']];
  names.forEach(([k, n], i) => {
    const bx = 40 + i * 104, by = 520;
    g.fillStyle = '#1a1c1f'; g.fillRect(bx, by, 92, 64);
    g.fillStyle = sw[k] ? '#ffe27a' : '#555';
    g.fillRect(bx + 36, by + (sw[k] ? 6 : 30), 20, 28);
    label(g, bx + 46, by - 10, n, 12, '#ccc');
  });
  // warning annunciators
  const warn = (i: number, txt: string, on: boolean, col: string) => {
    const bx = 1120 + (i % 4) * 118, by = 460 + Math.floor(i / 4) * 44;
    g.fillStyle = on ? col : '#2a2a2a'; g.fillRect(bx, by, 110, 36);
    label(g, bx + 55, by + 18, txt, 13, on ? '#000' : '#666');
  };
  const anyFire = sim.engines.some((x) => x.fire);
  warn(0, 'STALL', t.stall > 0.1 || t.alpha > 0.27, '#e33');
  warn(1, 'LOW FUEL', t.fuel < sim.def.tanks.reduce((a, b) => a + b.capacity, 0) * 0.12 && sim.def.engines.length > 0, '#fb0');
  warn(2, 'OIL PRESS', !!e && e.oilP < 20, '#e33');
  warn(3, 'VACUUM', fail.vacuum, '#fb0');
  warn(4, 'ENG FIRE', anyFire, '#e33');
  warn(5, 'PITOT', fail.pitotFrozen, '#fb0');
  warn(6, 'VOLTS', fail.electrics, '#fb0');
  warn(7, 'PARK BRK', sim.controls.parkingBrake, '#fb0');
  // flap & trim indicators
  label(g, 1460, 520, 'FLAPS', 13);
  g.fillStyle = '#111'; g.fillRect(1440, 530, 40, 60);
  g.fillStyle = '#fff'; g.fillRect(1440, 530 + sim.flap * 54, 40, 6);
  label(g, 1540, 520, 'TRIM', 13);
  g.fillStyle = '#111'; g.fillRect(1520, 530, 40, 60);
  g.fillStyle = '#7f7'; g.fillRect(1520, 557 - sim.controls.trim * 27, 40, 6);
  // radio / autopilot strip
  g.fillStyle = '#0a0a0a'; g.fillRect(40, 430, 1000, 60);
  g.font = 'bold 22px monospace'; g.textAlign = 'left'; g.textBaseline = 'middle';
  g.fillStyle = powered ? '#3f3' : '#222';
  g.fillText(`COM ${extra.com}  NAV ${extra.nav}`, 56, 460);
  // CDI needle (with TO/FROM flag and glideslope pointer)
  if (powered) {
    const n = extra.navOut, x0 = 520, x1 = 730, ym = 460;
    g.strokeStyle = '#3f3'; g.lineWidth = 2;
    for (let i = -5; i <= 5; i++) { g.beginPath(); g.moveTo(x0 + (x1 - x0) * (i + 5) / 10, ym - (i % 5 === 0 ? 14 : 6)); g.lineTo(x0 + (x1 - x0) * (i + 5) / 10, ym + (i % 5 === 0 ? 14 : 6)); g.stroke(); }
    if (n && n.valid) {
      g.fillStyle = '#fff'; g.fillRect((x0 + x1) / 2 + n.cdi * (x1 - x0) / 2 - 3, ym - 22, 6, 44);
      g.font = 'bold 14px monospace'; g.fillStyle = '#3f3'; g.fillText(n.toFrom || '', x1 + 6, ym - 12);
      if (n.gsValid) { g.fillStyle = '#ffd400'; g.fillRect(x1 + 6, ym + 6 - n.gs * 16, 18, 4); }
    } else { g.font = 'bold 14px monospace'; g.fillStyle = '#f33'; g.fillText('NAV', x1 + 6, ym); }
  }
  g.fillStyle = powered ? (extra.apOn ? '#3f3' : '#666') : '#222';
  g.fillText(`AP ${extra.apOn ? extra.apMode : 'OFF'}`, 760, 460);
  g.setTransform(1, 0, 0, 1, 0, 0);
}
