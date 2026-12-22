// Everything on screen is drawn in code. Sprites are painted once and cached.
const TAU = Math.PI * 2;
const PAL = { stone: ['#8d7bb5', '#5e4c8a'], urchin: ['#ff8a7a', '#8c2f55'], bone: ['#f3e6d0', '#b99f9a'], crate: ['#e0a35c', '#8a4d35'],
  coin: ['#ffd766', '#b9772b'], metal: ['#a9b6cf', '#56608a'], kelp: ['#6fd19a', '#23765a'], fish: ['#ffb36b', '#d2563f'], buoy: ['#ff7566', '#fff3dc'],
  stick: ['#c9966b', '#7a4a3a'], clam: ['#ffc4cf', '#b65a86'], star: ['#ffc76b', '#d9703f'], coral: ['#ff8fa0', '#a83c62'], crab: ['#ff7a59', '#a5304a'],
  bottle: ['#9ee6cf', '#3f8f8a'], mine: ['#7f86c9', '#2a2c66'] };

const Art = (() => {
  const cache = new Map();
  const rr = (c, x, y, w, h, r) => { c.beginPath(); c.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2)); };
  const disc = (c, x, y, r) => { c.beginPath(); c.arc(x, y, r, 0, TAU); };
  const two = (c, fill, line, lw = 4) => { c.fillStyle = fill; c.fill(); c.strokeStyle = line; c.lineWidth = lw; c.stroke(); };
  const draw = {
    stone(c, r) { c.beginPath(); for (let i = 0; i < 9; i++) { const a = i / 9 * TAU, d = r * (.9 + .1 * Math.sin(i * 5)); c.lineTo(Math.cos(a) * d, Math.sin(a) * d); } c.closePath(); two(c, PAL.stone[0], PAL.stone[1]);
      c.fillStyle = PAL.stone[1]; disc(c, r * .3, r * .2, r * .16); c.fill(); disc(c, -r * .35, -r * .1, r * .11); c.fill(); },
    urchin(c, r) { c.strokeStyle = PAL.urchin[0]; c.lineWidth = 4; c.lineCap = 'round'; for (let i = 0; i < 14; i++) { const a = i / 14 * TAU; c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.cos(a) * r * 1.15, Math.sin(a) * r * 1.15); c.stroke(); }
      disc(c, 0, 0, r * .68); two(c, PAL.urchin[1], PAL.urchin[0], 3); },
    bone(c, r, w, h) { rr(c, -w / 2, -h / 2, w, h, 12); two(c, ...PAL.bone); c.fillStyle = PAL.bone[1]; disc(c, 0, 0, 7); c.fill(); },
    rib(c, r, w, h) { rr(c, -w / 2, -h / 2, w, h, 9); two(c, ...PAL.bone); },
    crate(c, r, w, h) { rr(c, -w / 2, -h / 2, w, h, 6); two(c, ...PAL.crate, 6); c.lineWidth = 5; c.beginPath(); c.moveTo(-w / 2 + 6, h / 2 - 6); c.lineTo(w / 2 - 6, -h / 2 + 6); c.stroke(); },
    barrel(c, r) { disc(c, 0, 0, r); two(c, PAL.crate[0], PAL.metal[1], 7); c.strokeStyle = PAL.crate[1]; c.lineWidth = 3; for (const y of [-.35, 0, .35]) { c.beginPath(); c.moveTo(-r * .75, r * y); c.lineTo(r * .75, r * y); c.stroke(); } },
    coin(c, r) { disc(c, 0, 0, r - 1); two(c, ...PAL.coin, 3); disc(c, 0, 0, r * .45); c.stroke(); },
    wheel(c, r) { c.lineCap = 'round'; for (const [s, l] of [[PAL.crate[1], 22], [PAL.crate[0], 13]]) { c.strokeStyle = s; c.lineWidth = l * .85; for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI, d = r - 11; c.beginPath(); c.moveTo(Math.cos(a) * d, Math.sin(a) * d); c.lineTo(-Math.cos(a) * d, -Math.sin(a) * d); c.stroke(); } }
      disc(c, 0, 0, 20); two(c, PAL.coin[0], PAL.crate[1], 6); },
    anchor(c) { c.lineCap = c.lineJoin = 'round'; for (const [s, l] of [[PAL.metal[1], 26], [PAL.metal[0], 15]]) { c.strokeStyle = s; c.lineWidth = l; c.beginPath(); c.moveTo(0, -48); c.lineTo(0, 46); c.moveTo(-28, -24); c.lineTo(28, -24); c.moveTo(-46, 14); c.quadraticCurveTo(-34, 48, 0, 48); c.quadraticCurveTo(34, 48, 46, 14); c.stroke(); } },
    kelp(c, r, w, h) { rr(c, -w / 2, -h / 2, w, h, w / 2); two(c, ...PAL.kelp, 3); c.fillStyle = PAL.kelp[0]; for (let y = -h / 2 + 18, s = 1; y < h / 2 - 8; y += 22, s = -s) { c.beginPath(); c.ellipse(s * w * .8, y, 14, 7, -s * .6, 0, TAU); c.fill(); } },
    fish(c) { c.beginPath(); c.moveTo(-14, 0); c.lineTo(-32, -15); c.lineTo(-27, 0); c.lineTo(-32, 15); c.closePath(); two(c, PAL.fish[1], PAL.fish[1], 2); c.beginPath(); c.ellipse(2, 0, 24, 15, 0, 0, TAU); two(c, ...PAL.fish, 3); c.fillStyle = '#2a1640'; disc(c, 14, -3, 3.5); c.fill(); },
    buoy(c, r) { disc(c, 0, 0, r - 2); two(c, PAL.buoy[0], '#8c2f55'); c.fillStyle = PAL.buoy[1]; c.fillRect(-r + 4, -6, r * 2 - 8, 12); },
    stick(c, r, w, h) { rr(c, -w / 2, -h / 2, w, h, 6); two(c, ...PAL.stick, 3); },
    plank(c, r, w, h) { rr(c, -w / 2, -h / 2, w, h, 4); two(c, ...PAL.stick, 4); c.fillStyle = PAL.stick[1]; const v = h > w; for (const s of [-1, 1]) { disc(c, v ? 0 : s * (w / 2 - 14), v ? s * (h / 2 - 14) : 0, 3); c.fill(); } },
    clam(c, r, w, h) { c.beginPath(); c.moveTo(-w / 2, 4); c.quadraticCurveTo(-w / 2, -h / 2, 0, -h / 2); c.quadraticCurveTo(w / 2, -h / 2, w / 2, 4); c.quadraticCurveTo(w / 4, h / 2, 0, h / 2); c.quadraticCurveTo(-w / 4, h / 2, -w / 2, 4); two(c, ...PAL.clam); c.lineWidth = 3; for (const x of [-.28, 0, .28]) { c.beginPath(); c.moveTo(0, h / 2 - 6); c.lineTo(x * w, -h / 2 + 10); c.stroke(); } },
    star(c, r) { c.lineJoin = 'round'; c.beginPath(); for (let i = 0; i < 10; i++) { const a = i / 10 * TAU - Math.PI / 2, d = i % 2 ? r * .52 : r; c.lineTo(Math.cos(a) * d, Math.sin(a) * d); } c.closePath(); two(c, ...PAL.star, 6); c.fillStyle = PAL.star[1]; for (let i = 0; i < 5; i++) { const a = i / 5 * TAU - Math.PI / 2; disc(c, Math.cos(a) * r * .42, Math.sin(a) * r * .42, 3); c.fill(); } },
    coral(c, r, w, h) { c.fillStyle = PAL.coral[1]; for (let x = -w / 2 + 14; x < w / 2; x += 30) { disc(c, x, -h / 2 + 5, 15); c.fill(); disc(c, x + 12, h / 2 - 5, 13); c.fill(); } rr(c, -w / 2, -h / 2, w, h, 26); two(c, PAL.coral[0], PAL.coral[1], 5); c.fillStyle = PAL.coral[1]; for (let x = -w / 2 + 30; x < w / 2 - 10; x += 42) { disc(c, x, Math.sin(x) * 9, 5); c.fill(); } },
    crab(c, r, w, h) { c.strokeStyle = PAL.crab[1]; c.lineWidth = 5; c.lineCap = 'round'; for (const s of [-1, 1]) for (const y of [0, 9]) { c.beginPath(); c.moveTo(s * 20, y); c.lineTo(s * 38, y + 10); c.stroke(); } for (const s of [-1, 1]) { disc(c, s * 30, -17, 10); two(c, ...PAL.crab, 3); } c.beginPath(); c.ellipse(0, 0, w * .42, h * .44, 0, 0, TAU); two(c, ...PAL.crab); for (const s of [-1, 1]) { c.fillStyle = '#fff3dc'; disc(c, s * 9, -9, 6); c.fill(); c.fillStyle = '#2a1640'; disc(c, s * 9, -9, 3); c.fill(); } },
    bottle(c, r, w, h) { c.fillStyle = PAL.crate[0]; c.fillRect(-5, -h / 2, 10, 12); rr(c, -7, -h / 2 + 8, 14, 26, 4); two(c, ...PAL.bottle, 3); rr(c, -w / 2, -h / 2 + 24, w, h - 24, 10); two(c, ...PAL.bottle, 3); rr(c, -7, -2, 14, 30, 4); c.fillStyle = '#fff3dc'; c.fill(); },
    mine(c, r) { c.fillStyle = PAL.mine[1]; for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; disc(c, Math.cos(a) * r, Math.sin(a) * r, 6); c.fill(); } disc(c, 0, 0, r - 3); two(c, ...PAL.mine, 5); disc(c, 0, 0, 10); two(c, '#ffd98a', PAL.mine[1], 4); },
    vent(c) { c.beginPath(); c.moveTo(-60, 46); c.lineTo(-34, -40); c.lineTo(34, -40); c.lineTo(60, 46); c.closePath(); two(c, '#4b3a78', '#2b1b52', 6); c.fillStyle = '#ff8a5c'; c.beginPath(); c.ellipse(0, -38, 28, 8, 0, 0, TAU); c.fill(); }
  };
  function sprite(type, r = 0, w = 0, h = 0, px = 2) {
    r = Math.round(r); const key = [type, r, w | 0, h | 0, px].join();
    let s = cache.get(key);
    if (!s) {
      const half = Math.max(r, Math.hypot(w, h) / 2, type === 'anchor' ? 70 : 0, type === 'vent' ? 76 : 0, 34) + 14;
      s = document.createElement('canvas'); s.width = s.height = Math.ceil(half * 2 * px); s.half = half;
      const c = s.getContext('2d'); c.scale(px, px); c.translate(half, half); draw[type](c, r, w, h); cache.set(key, s);
    }
    return s;
  }
  function glow(c, x, y, r, col, a = 1) {
    const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, col); g.addColorStop(1, col.slice(0, 7) + '00');
    c.globalAlpha = a; c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2); c.globalAlpha = 1;
  }
  // Nilo: a small jellyfish with a nightcap-striped bell, sleepy eyes and ribbon arms.
  function nilo(c, x, y, t, scale = 1, scared = 0) {
    const p = Math.sin(t * 3.4), w = 31 + p * 2.5, h = 32 - p * 2.5;
    c.save(); c.translate(x, y); c.scale(scale, scale); c.rotate(Math.sin(t * 1.3) * .07);
    glow(c, 0, 0, 105, '#ffb7d5', .42);
    c.lineCap = 'round';
    for (let i = 0; i < 5; i++) {
      const bx = (i - 2) * 11; c.strokeStyle = i % 2 ? '#ffd98a' : '#ff9cc4'; c.lineWidth = i % 2 ? 4 : 6; c.beginPath(); c.moveTo(bx, 8);
      for (let j = 1; j < 7; j++) c.lineTo(bx * (1 + j * .04) + Math.sin(t * 4 - j * .8 + i) * j * 1.5, 8 + j * (i % 2 ? 9 : 7)); c.stroke();
    }
    c.beginPath(); c.moveTo(-w, 10); c.bezierCurveTo(-w - 2, -h * 1.15, w + 2, -h * 1.15, w, 10);
    for (let i = 0; i < 4; i++) c.quadraticCurveTo(w - (i + .5) * w / 2, 21, w - (i + 1) * w / 2, 10);
    c.closePath(); c.fillStyle = '#ffd3e4'; c.fill(); c.save(); c.clip(); c.fillStyle = '#ff9cc4'; c.fillRect(-40, -34, 80, 12); c.fillStyle = '#fff0f5'; c.beginPath(); c.ellipse(-13, -15, 6, 4, -.6, 0, TAU); c.fill(); c.restore();
    c.strokeStyle = c.fillStyle = '#4a1d4f'; c.lineWidth = 3;
    for (const s of [-1, 1]) { if (scared) { disc(c, s * 11, -2, 4.5); c.fill(); } else { c.beginPath(); c.arc(s * 11, -4, 5, .25, Math.PI - .25); c.stroke(); } }
    c.beginPath(); scared ? c.ellipse(0, 6, 3, 4, 0, 0, TAU) : c.arc(0, 2, 3.5, .3, Math.PI - .3); c.stroke();
    c.fillStyle = '#ff9cc4'; for (const s of [-1, 1]) { disc(c, s * 20, 3, 3.5); c.fill(); }
    c.restore();
  }
  // The steerable lights. Shapes follow the collision parts in lights.js.
  function light(c, id, x, y, a, t) {
    c.save(); c.translate(x, y); if (id !== 'pearl') glow(c, 0, 0, 105, '#fff0b8', .42); c.rotate(a); c.lineJoin = c.lineCap = 'round';
    if (id === 'pearl') guard(c, 0, 0, 36, t);
    if (id === 'oar') { rr(c, -75, -12, 150, 24, 12); two(c, '#e9b46f', '#8a4d35'); for (const s of [-1, 1]) { disc(c, s * 66, 0, 20); two(c, '#ffd98a', '#8a4d35'); disc(c, s * 66, 0, 8); c.fillStyle = '#fffaf0'; c.fill(); } }
    if (id === 'glass') { c.beginPath(); for (let i = 0; i < 6; i++) { const q = i / 6 * TAU + .3; c.lineTo(Math.cos(q) * 27, Math.sin(q) * 27); } c.closePath(); two(c, '#a8f0dc', '#e8fff6', 5); c.fillStyle = '#e8fff6aa'; c.beginPath(); c.moveTo(-14, -12); c.lineTo(4, -17); c.lineTo(-8, 6); c.fill(); }
    if (id === 'bell') { disc(c, 0, 0, 45); two(c, '#d99a4e', '#7d4630', 5); disc(c, 0, 0, 31); c.stroke(); c.fillStyle = '#ffe2a3'; disc(c, 0, 0, 14); c.fill(); c.stroke(); c.strokeStyle = '#ffe2a3'; c.beginPath(); c.arc(0, 0, 38, 3.5, 4.5); c.stroke(); }
    if (id === 'crescent') { for (const [s, l] of [['#c98f5a', 28], ['#fff0b8', 19]]) { c.strokeStyle = s; c.lineWidth = l; c.beginPath(); c.moveTo(-60, -20); c.quadraticCurveTo(-44, 20, 0, 20); c.quadraticCurveTo(44, 20, 60, -20); c.stroke(); } }
    if (id === 'twins') { c.strokeStyle = '#ffd98a88'; c.lineWidth = 5; c.beginPath(); c.moveTo(-20, 0); c.lineTo(20, 0); c.stroke(); for (const s of [-1, 1]) { disc(c, s * 39, 0, 25); two(c, s < 0 ? '#ffb7a0' : '#ffe08a', '#fffaf0'); disc(c, s * 39, 0, 9); c.fillStyle = '#fffaf0'; c.fill(); } }
    if (id === 'moon') { disc(c, 0, 0, 39); two(c, '#fff6d8', '#d9c0e8'); c.fillStyle = '#ecd9ba'; for (const [p, q, r] of [[-14, -10, 8], [12, 8, 11], [-6, 20, 5]]) { disc(c, p, q, r); c.fill(); } }
    c.restore();
  }
  function guard(c, x, y, r, t) {
    glow(c, x, y, r * 2.6, '#fff0b8', .5);
    disc(c, x, y, r); const g = c.createRadialGradient(x - r * .35, y - r * .4, 2, x, y, r); g.addColorStop(0, '#ffffff'); g.addColorStop(.55, '#ffeec2'); g.addColorStop(1, '#e9b7c8'); c.fillStyle = g; c.fill();
    c.strokeStyle = '#ffffffaa'; c.lineWidth = 3; c.beginPath(); c.arc(x, y, r + 7, t * 2, t * 2 + 1.6); c.stroke(); c.beginPath(); c.arc(x, y, r + 7, t * 2 + Math.PI, t * 2 + Math.PI + 1.6); c.stroke();
  }
  // Background silhouettes, one family per band. Origin is the seabed side, drawn pointing inward (s = 1 left, -1 right).
  const scenery = [
    (c, n) => { c.beginPath(); c.moveTo(-60, 230); c.lineTo(-60, -200); c.lineTo(60 + n % 3 * 30, -120); c.lineTo(110, -20); c.lineTo(190 - n % 2 * 60, 40); c.lineTo(90, 170); c.closePath(); c.fill(); },
    (c, n) => { c.save(); c.rotate(.25 + n % 3 * .1); c.fillRect(20, -260, 20, 480); c.fillRect(-60, -170, 230, 13); c.fillRect(-60, -20, 180, 13); c.beginPath(); c.moveTo(46, -155); c.quadraticCurveTo(190, -90, 120, -26); c.lineTo(46, -26); c.fill(); c.restore(); },
    (c, n) => { c.lineCap = 'round'; for (let k = 0; k < 4; k++) { c.lineWidth = 20 - k * 3; c.beginPath(); c.moveTo(k * 46 - 20, 260); c.bezierCurveTo(k * 46 + 50, 100, k * 46 - 60, -60, k * 46 + 20 + n % 3 * 10, -220 + k * 50); c.stroke(); } },
    (c, n) => { c.lineCap = 'round'; const br = (x, y, a, l, w) => { if (l < 24) return; const X = x + Math.cos(a) * l, Y = y + Math.sin(a) * l; c.lineWidth = w; c.beginPath(); c.moveTo(x, y); c.lineTo(X, Y); c.stroke(); br(X, Y, a - .5, l * .72, w * .75); br(X, Y, a + .45, l * .7, w * .75); }; br(-40, 120, -.7 + n % 3 * .12, 110, 34); },
    (c, n) => { c.beginPath(); c.ellipse(60, 0, 150, 34, 0, 0, TAU); c.ellipse(20, -30, 90, 30, 0, 0, TAU); c.fill(); c.fillRect(30 + n % 2 * 40, 0, 16, 420); }
  ];
  return { sprite, glow, nilo, light, scenery };
})();
