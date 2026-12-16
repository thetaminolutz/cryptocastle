// Generates the PWA / Apple touch icons as PNGs without external tools.
// Design: dusk sky gradient, a white swept-wing silhouette climbing to the right.
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, pixel) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b] = pixel(x / size, y / size);
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; raw[o + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
// Point-in-polygon for the aircraft silhouette (coordinates in 0..1, nose to the upper right).
const plane = [[0.80,0.20],[0.86,0.18],[0.84,0.25],[0.62,0.46],[0.70,0.70],[0.64,0.72],[0.52,0.54],[0.40,0.66],[0.42,0.76],[0.37,0.78],[0.31,0.66],[0.22,0.62],[0.24,0.58],[0.34,0.57],[0.45,0.46],[0.28,0.36],[0.32,0.31],[0.54,0.37]];
function inside(px, py, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
function design(pad) {
  return (x, y) => {
    const s = 1 - pad * 2, gx = (x - pad) / s, gy = (y - pad) / s;
    const t = Math.min(1, Math.max(0, y));
    const sky = [Math.round(14 + 70 * t * t), Math.round(40 + 60 * t), Math.round(96 + 40 * t)];
    // sun glow at the horizon
    const dx = x - 0.3, dy = y - 0.95, glow = Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy) * 2.2);
    sky[0] = Math.min(255, sky[0] + glow * 170); sky[1] = Math.min(255, sky[1] + glow * 90); sky[2] = Math.min(255, sky[2] + glow * 10);
    // anti-aliased silhouette (4x supersample)
    let cov = 0;
    for (let a = 0; a < 4; a++) cov += inside(gx + ((a & 1) - 0.5) * 0.002, gy + ((a >> 1) - 0.5) * 0.002, plane) ? 0.25 : 0;
    // contrail
    const tl = Math.abs((gy - 0.66) - (gx - 0.31) * -1.05);
    const trail = gx < 0.3 && gx > -0.2 ? Math.max(0, 1 - tl / 0.02) * 0.5 * Math.max(0, (gx + 0.2) / 0.5) : 0;
    const k = Math.max(cov, trail);
    return sky.map((c) => Math.round(c * (1 - k) + 250 * k));
  };
}
mkdirSync('public/icons', { recursive: true });
for (const [name, size, pad] of [['icon-192.png', 192, 0.04], ['icon-512.png', 512, 0.04], ['icon-512-maskable.png', 512, 0.14], ['apple-touch-icon.png', 180, 0.06]]) {
  writeFileSync(`public/icons/${name}`, png(size, design(pad)));
}
console.log('icons written');
