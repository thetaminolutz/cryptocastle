// Glass cockpit: primary flight display (attitude, speed and altitude tapes, heading,
// vertical speed, FMA), navigation display (compass rose, nearby airports, wind) and
// EICAS (engines, fuel, flaps, gear). Drawn into the 1600×600 panel canvas.
import type { AircraftSim } from '../physics/aircraft';
import type { InstrumentFailures } from './instruments';
import { AIRPORT_GEO } from '../world/terrain';

const D2R = Math.PI / 180;

function txt(g: CanvasRenderingContext2D, s: string, x: number, y: number, size = 18, col = '#fff', align: CanvasTextAlign = 'center'): void {
  g.font = `bold ${size}px sans-serif`; g.fillStyle = col; g.textAlign = align; g.textBaseline = 'middle'; g.fillText(s, x, y);
}

export function drawPFD(g: CanvasRenderingContext2D, sim: AircraftSim, x: number, y: number, w: number, h: number, fail: InstrumentFailures, ap: { on: boolean; mode: string; targets?: Record<string, number> }): void {
  const t = sim.tel;
  g.save();
  g.beginPath(); g.rect(x, y, w, h); g.clip();
  g.fillStyle = '#000'; g.fillRect(x, y, w, h);
  const cx = x + w / 2, cy = y + h * 0.5;
  // attitude
  const R = Math.min(w, h) * 0.36;
  g.save();
  g.beginPath(); g.rect(cx - R, cy - R, R * 2, R * 2); g.clip();
  g.translate(cx, cy); g.rotate(-t.bank);
  const ppd = R / 25;
  const off = (t.pitch / D2R) * ppd;
  g.fillStyle = '#1e6ed8'; g.fillRect(-R * 3, -R * 4 + off, R * 6, R * 4);
  g.fillStyle = '#7a4a1e'; g.fillRect(-R * 3, off, R * 6, R * 4);
  g.strokeStyle = '#fff'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(-R * 3, off); g.lineTo(R * 3, off); g.stroke();
  for (let d = -40; d <= 40; d += 2.5) {
    if (d === 0) continue;
    const yy = off - d * ppd, ww = d % 10 === 0 ? R * 0.3 : d % 5 === 0 ? R * 0.15 : R * 0.07;
    g.beginPath(); g.moveTo(-ww, yy); g.lineTo(ww, yy); g.stroke();
    if (d % 10 === 0) { txt(g, String(Math.abs(d)), -ww - 16, yy, 14); txt(g, String(Math.abs(d)), ww + 16, yy, 14); }
  }
  g.restore();
  // aircraft symbol
  g.strokeStyle = '#ffd400'; g.lineWidth = 6;
  g.beginPath(); g.moveTo(cx - R * 0.6, cy); g.lineTo(cx - R * 0.2, cy); g.lineTo(cx - R * 0.2, cy + 12); g.moveTo(cx + R * 0.6, cy); g.lineTo(cx + R * 0.2, cy); g.lineTo(cx + R * 0.2, cy + 12); g.stroke();
  g.fillStyle = '#ffd400'; g.fillRect(cx - 5, cy - 5, 10, 10);
  // flight path vector
  const fpaY = cy - (Math.atan2(t.vs, Math.max(t.gs, 1)) / D2R - t.pitch / D2R) * ppd;
  g.strokeStyle = '#0f0'; g.lineWidth = 2;
  g.beginPath(); g.arc(cx, fpaY, 8, 0, Math.PI * 2); g.moveTo(cx - 20, fpaY); g.lineTo(cx - 8, fpaY); g.moveTo(cx + 8, fpaY); g.lineTo(cx + 20, fpaY); g.stroke();
  // speed tape
  const ias = fail.pitotFrozen ? fail.frozenIas : t.ias / 0.5144;
  const tw = 80, th = R * 2;
  const sx = cx - R - tw - 12;
  g.fillStyle = '#333'; g.fillRect(sx, cy - th / 2, tw, th);
  g.save(); g.beginPath(); g.rect(sx, cy - th / 2, tw, th); g.clip();
  for (let v = Math.floor(ias / 10) * 10 - 60; v <= ias + 60; v += 10) {
    if (v < 0) continue;
    const yy = cy - (v - ias) * 4;
    g.fillStyle = '#fff'; g.fillRect(sx + tw - 14, yy - 1, 14, 2);
    if (v % 20 === 0) txt(g, String(v), sx + tw - 40, yy, 16);
  }
  // speed bands
  const band = (v0: number, v1: number, col: string) => { g.fillStyle = col; g.fillRect(sx + tw - 6, cy - (v1 - ias) * 4, 6, (v1 - v0) * 4); };
  band(0, sim.def.speeds.vs1 * 1.1, '#d22');
  band(sim.def.limits.vne, sim.def.limits.vne + 200, '#d22');
  g.restore();
  g.fillStyle = '#000'; g.fillRect(sx - 2, cy - 18, tw + 4, 36); g.strokeStyle = '#fff'; g.strokeRect(sx - 2, cy - 18, tw + 4, 36);
  txt(g, ias.toFixed(0), sx + tw / 2, cy, 22);
  txt(g, `M ${t.mach.toFixed(2)}`, sx + tw / 2, cy + th / 2 + 18, 15, '#0f0');
  if (ap.targets?.spd) txt(g, ap.targets.spd.toFixed(0), sx + tw / 2, cy - th / 2 - 16, 16, '#f0f');
  // altitude tape
  const altFt = t.alt / 0.3048;
  const ax = cx + R + 12;
  g.fillStyle = '#333'; g.fillRect(ax, cy - th / 2, tw + 10, th);
  g.save(); g.beginPath(); g.rect(ax, cy - th / 2, tw + 10, th); g.clip();
  for (let a = Math.floor(altFt / 100) * 100 - 600; a <= altFt + 600; a += 100) {
    const yy = cy - (a - altFt) * 0.4;
    g.fillStyle = '#fff'; g.fillRect(ax, yy - 1, 12, 2);
    if (a % 200 === 0) txt(g, String(a), ax + 50, yy, 15);
  }
  g.restore();
  g.fillStyle = '#000'; g.fillRect(ax - 2, cy - 18, tw + 14, 36); g.strokeStyle = '#fff'; g.strokeRect(ax - 2, cy - 18, tw + 14, 36);
  txt(g, altFt.toFixed(0), ax + (tw + 10) / 2, cy, 20);
  if (ap.targets?.alt) txt(g, ap.targets.alt.toFixed(0), ax + (tw + 10) / 2, cy - th / 2 - 16, 16, '#f0f');
  txt(g, `RA ${(t.agl / 0.3048).toFixed(0)}`, cx, cy + R + 50, 16, t.agl < 300 ? '#ff0' : '#0f0');
  // vertical speed
  const vsx = ax + tw + 20;
  const fpm = t.vs / 0.3048 * 60;
  g.fillStyle = '#222'; g.fillRect(vsx, cy - th / 2, 34, th);
  const vy = cy - Math.sign(fpm) * Math.min(th / 2 - 6, Math.sqrt(Math.abs(fpm)) * 2.4);
  g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.moveTo(vsx + 34, cy); g.lineTo(vsx + 4, vy); g.stroke();
  txt(g, (fpm / 100).toFixed(0), vsx + 17, cy + th / 2 + 16, 14);
  // heading
  const hdg = t.heading / D2R;
  const hy = y + h - 40;
  g.fillStyle = '#222'; g.fillRect(cx - R, hy - 20, R * 2, 40);
  for (let d = Math.floor(hdg / 5) * 5 - 40; d <= hdg + 40; d += 5) {
    const xx = cx + (d - hdg) * (R / 40);
    g.fillStyle = '#fff'; g.fillRect(xx - 1, hy - 20, 2, d % 10 === 0 ? 12 : 6);
    if (d % 10 === 0) txt(g, String(((d % 360) + 360) % 360 / 10 | 0), xx, hy + 6, 14);
  }
  txt(g, String(Math.round(hdg) % 360).padStart(3, '0'), cx, hy - 34, 18, '#ffd400');
  // FMA
  g.fillStyle = '#111'; g.fillRect(x, y, w, 36);
  txt(g, ap.on ? ap.mode : 'AP OFF', cx, y + 18, 18, ap.on ? '#0f0' : '#888');
  g.restore();
}

export interface NavLike { valid: boolean; ident: string; kind: string; course: number; xtk: number; cdi: number; gsValid: boolean; gs: number; dme: number; toFrom: string }

export function drawND(g: CanvasRenderingContext2D, sim: AircraftSim, x: number, y: number, w: number, h: number, rangeNm = 20, nav?: NavLike, radar?: (x: number, z: number) => number): void {
  const t = sim.tel;
  g.save();
  g.beginPath(); g.rect(x, y, w, h); g.clip();
  g.fillStyle = '#000'; g.fillRect(x, y, w, h);
  const cx = x + w / 2, cy = y + h * 0.82, R = h * 0.72;
  g.translate(cx, cy);
  g.strokeStyle = '#fff'; g.lineWidth = 2;
  g.beginPath(); g.arc(0, 0, R, Math.PI * 1.15, Math.PI * 1.85); g.stroke();
  g.beginPath(); g.arc(0, 0, R / 2, Math.PI * 1.15, Math.PI * 1.85); g.setLineDash([6, 6]); g.stroke(); g.setLineDash([]);
  const hdg = t.heading;
  for (let d = 0; d < 360; d += 10) {
    const a = d * D2R - hdg - Math.PI / 2;
    if (Math.sin(a) > -0.45 && Math.cos(a) * 0 === 0 && Math.sin(a) > 0.3) continue;
    const l = d % 30 === 0 ? 18 : 9;
    g.beginPath(); g.moveTo(Math.cos(a) * R, Math.sin(a) * R); g.lineTo(Math.cos(a) * (R - l), Math.sin(a) * (R - l)); g.stroke();
    if (d % 30 === 0) txt(g, String(d / 10), Math.cos(a) * (R - 34), Math.sin(a) * (R - 34), 15);
  }
  const scale = R / (rangeNm * 1852);
  // weather radar: precipitation intensity in a 60° fan ahead (green / amber / red)
  if (radar) {
    const hd0 = t.heading;
    for (let ri = 1; ri <= 14; ri++) for (let ai = -9; ai <= 9; ai++) {
      const rr = (ri / 14) * R, a = (ai / 9) * (Math.PI / 3);
      const dist = rr / scale, brg = hd0 + a;
      const v = radar(sim.pos.x + Math.sin(brg) * dist, sim.pos.z - Math.cos(brg) * dist);
      if (v < 0.2) continue;
      g.fillStyle = v > 0.75 ? 'rgba(255,40,40,0.55)' : v > 0.45 ? 'rgba(255,200,0,0.5)' : 'rgba(40,200,60,0.4)';
      g.beginPath(); g.arc(Math.sin(a) * rr, -Math.cos(a) * rr, R / 22, 0, Math.PI * 2); g.fill();
    }
  }
  // airports
  const px = sim.pos.x, pz = sim.pos.z;
  for (const ap of AIRPORT_GEO) {
    const dx = ap.ap.x - px, dz = ap.ap.z - pz;
    const ang = Math.atan2(dx, -dz) - hdg;
    const d = Math.hypot(dx, dz) * scale;
    if (d > R) continue;
    const sx = Math.sin(ang) * d, sy = -Math.cos(ang) * d;
    g.strokeStyle = '#0ff'; g.beginPath(); g.arc(sx, sy, 7, 0, Math.PI * 2); g.stroke();
    txt(g, ap.ap.id, sx + 34, sy, 13, '#0ff');
  }
  // active course line (VOR / ILS / GPS) offset by the cross-track error
  if (nav && nav.valid) {
    const a = nav.course - hdg;
    const dx = Math.sin(a), dy = -Math.cos(a), rx = Math.cos(a), ry = Math.sin(a);
    const off = nav.xtk * scale;
    g.strokeStyle = nav.kind === 'GPS' ? '#e04cff' : '#3ee07a'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(rx * off - dx * R * 2, ry * off - dy * R * 2); g.lineTo(rx * off + dx * R * 2, ry * off + dy * R * 2); g.stroke();
  }
  // aircraft symbol
  g.strokeStyle = '#ffd400'; g.lineWidth = 4;
  g.beginPath(); g.moveTo(0, -18); g.lineTo(0, 18); g.moveTo(-14, -2); g.lineTo(14, -2); g.moveTo(-7, 14); g.lineTo(7, 14); g.stroke();
  g.restore();
  // wind arrow
  const wkt = Math.hypot(t.windX, t.windZ) / 0.5144;
  const wdir = (Math.atan2(-t.windX, t.windZ) / D2R + 360) % 360;
  txt(g, `${String(Math.round(wdir)).padStart(3, '0')}°/${wkt.toFixed(0)}`, x + 14, y + 22, 16, '#fff', 'left');
  txt(g, `GS ${(t.gs / 0.5144).toFixed(0)}  TAS ${(t.tas / 0.5144).toFixed(0)}`, x + w - 14, y + 22, 16, '#fff', 'right');
  txt(g, `${rangeNm} NM`, x + w - 14, y + h - 16, 14, '#aaa', 'right');
  if (nav && nav.valid) txt(g, `${nav.kind} ${nav.ident}  CRS ${String(Math.round(((nav.course / D2R) % 360 + 360) % 360)).padStart(3, '0')}  ${(nav.dme / 1852).toFixed(1)} NM`, x + 14, y + h - 16, 15, nav.kind === 'GPS' ? '#e04cff' : '#3ee07a', 'left');
}

export function drawEICAS(g: CanvasRenderingContext2D, sim: AircraftSim, x: number, y: number, w: number, h: number): void {
  g.fillStyle = '#000'; g.fillRect(x, y, w, h);
  const n = Math.max(1, sim.engines.length);
  sim.engines.forEach((e, i) => {
    const gx = x + (w / (n + 1)) * (i + 1) - (n === 1 ? 0 : 0), gy = y + 80;
    const R = Math.min(60, w / (n * 2.6));
    const v = e.def.type === 'jet' ? e.n1 * 100 : e.def.type === 'turboprop' ? e.n1 * 100 : e.rpm / (e.def.prop?.rpmMax ?? 2700) * 100;
    g.strokeStyle = '#fff'; g.lineWidth = 3;
    g.beginPath(); g.arc(gx, gy, R, Math.PI, Math.PI * 2.1); g.stroke();
    const a = Math.PI + Math.min(1.1, v / 100) * Math.PI;
    g.strokeStyle = e.fire ? '#f22' : '#0f0'; g.lineWidth = 5;
    g.beginPath(); g.moveTo(gx, gy); g.lineTo(gx + Math.cos(a) * R, gy + Math.sin(a) * R); g.stroke();
    txt(g, v.toFixed(1), gx, gy + 22, 18, e.fire ? '#f22' : '#fff');
    txt(g, e.def.type === 'jet' ? 'N1' : e.def.type === 'turboprop' ? 'NG' : 'RPM', gx, gy - R - 12, 13, '#aaa');
    txt(g, `EGT ${(e.egt - 273).toFixed(0)}`, gx, gy + 50, 14, e.egt > 1150 ? '#f80' : '#fff');
    txt(g, `FF ${(e.fuelFlow * 3600).toFixed(0)}`, gx, gy + 72, 13, '#aaa');
    if (e.thrust > 0 && e.def.afterburner && e.throttle > 0.97) txt(g, 'A/B', gx, gy + 94, 16, '#f80');
    if (e.fire) txt(g, 'FIRE', gx, gy + 112, 18, '#f22');
    else if (!e.running) txt(g, 'OFF', gx, gy + 112, 16, '#fb0');
  });
  const fuel = sim.tel.fuel;
  txt(g, `FUEL ${fuel.toFixed(0)} KG`, x + w / 2, y + h - 70, 16);
  txt(g, `FLAPS ${Math.round(sim.flap * 100)}%   GEAR ${sim.gearPos > 0.99 ? 'DOWN' : sim.gearPos < 0.01 ? 'UP' : 'TRANSIT'}`, x + w / 2, y + h - 44, 15, sim.gearPos > 0.99 ? '#0f0' : '#fb0');
  txt(g, `GW ${(sim.mass / 1000).toFixed(1)} T  CG ${sim.tel.cgPct.toFixed(0)}%`, x + w / 2, y + h - 20, 14, '#aaa');
}

export function drawGlassPanel(g: CanvasRenderingContext2D, sim: AircraftSim, fail: InstrumentFailures, extra: { apOn: boolean; apMode: string; apTargets?: Record<string, number>; nav?: NavLike; radar?: (x: number, z: number) => number }): void {
  const W = g.canvas.width, H = g.canvas.height;
  g.setTransform(W / 1600, 0, 0, H / 600, 0, 0);
  g.fillStyle = '#1d2024'; g.fillRect(0, 0, 1600, 600);
  if (fail.electrics) { g.fillStyle = '#050505'; g.fillRect(30, 30, 1540, 540); g.setTransform(1, 0, 0, 1, 0, 0); return; }
  drawPFD(g, sim, 30, 30, 500, 540, fail, { on: extra.apOn, mode: extra.apMode, targets: extra.apTargets });
  drawND(g, sim, 550, 30, 500, 540, 20, extra.nav, extra.radar);
  if (extra.nav) drawDeviation(g, extra.nav, 30, 30, 500, 540);
  drawEICAS(g, sim, 1070, 30, 500, 540);
  g.setTransform(1, 0, 0, 1, 0, 0);
}

/** localizer / glideslope diamonds on the PFD */
function drawDeviation(g: CanvasRenderingContext2D, n: NavLike, x: number, y: number, w: number, h: number): void {
  if (!n.valid) return;
  const cx = x + w / 2, by = y + h - 70;
  g.strokeStyle = '#fff'; g.lineWidth = 2;
  for (let i = -2; i <= 2; i++) if (i) { g.beginPath(); g.arc(cx + i * 40, by, 5, 0, Math.PI * 2); g.stroke(); }
  g.fillStyle = '#e04cff';
  const lx = cx + n.cdi * 80;
  g.beginPath(); g.moveTo(lx - 10, by); g.lineTo(lx, by - 8); g.lineTo(lx + 10, by); g.lineTo(lx, by + 8); g.closePath(); g.fill();
  if (n.gsValid) {
    const gx = x + w - 120, cy = y + h * 0.5;
    for (let i = -2; i <= 2; i++) if (i) { g.beginPath(); g.arc(gx, cy + i * 40, 5, 0, Math.PI * 2); g.stroke(); }
    const gy = cy - n.gs * 80;
    g.beginPath(); g.moveTo(gx - 8, gy); g.lineTo(gx, gy - 10); g.lineTo(gx + 8, gy); g.lineTo(gx, gy + 10); g.closePath(); g.fill();
  }
}
