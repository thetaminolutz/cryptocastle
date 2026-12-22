(() => {
const { Engine, Bodies, Body, Composite, Constraint, Query, Events } = Matter;
const $ = id => document.getElementById(id), cv = $('c'), c = cv.getContext('2d');
const LEAD = 700, GR = 36, NR = 25, NEED = 10, DT = 1000 / 120, TOTAL = ZONES.length;
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('moonward.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('moonward.' + k, JSON.stringify(v)); } catch {} } };
let far = store.get('zone', 0), bestDrift = store.get('drift', 0), won = store.get('won', false), soundOn = store.get('sound', true);

let sw, sh, S, VH, OX, dpr;
function resize() {
  dpr = Math.min(devicePixelRatio || 1, 2); sw = innerWidth; sh = innerHeight;
  cv.width = sw * dpr; cv.height = sh * dpr; S = Math.min(sw / W, sh / 960); VH = sh / S; OX = (sw / S - W) / 2;
}
addEventListener('resize', resize); resize();

// ---- state
let engine, mode = 'menu', drift = false, clock = 0, climb = 0, startZone = 0, order = [], queue = [], built = 0, curZone = -1;
let pearls = [], charge = 0, bits = [], rings = [], flash = 0, banner = 0, bannerText = '', deadAt = 0, shake = 0, swell = 0, invuln = 0, acc = 0;
const g = { x: 360, sy: 500, tx: 360, ty: 500, body: null }, n = { x: 360, body: null };
const niloY = () => -climb, camTop = () => niloY() - VH * .72, zoneBase = i => -LEAD - i * ZONE;
const at = i => order[i % order.length], zoneAt = v => Math.floor((v - LEAD) / ZONE);
const speed = () => 212 + Math.min(TOTAL + 6, Math.max(0, curZone)) * 4;

function rng(seed) { return () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function planZone(i) {
  const rnd = rng(drift ? Math.random() * 1e9 | 0 : 77 + i * 131), base = zoneBase(i);
  const k = { r: (a, b) => a + rnd() * (b - a), add: (type, x, up, o = {}) => queue.push({ type, x, y: base - up, o, }) };
  ZONES[at(i)][1](k);
  for (let p = 0; p < 7; p++) pearls.push({ x: k.r(90, 630), y: base - 150 - p * 310 });
  queue.sort((a, b) => b.y - a.y);
}
const round = new Set(['stone', 'urchin', 'barrel', 'coin', 'buoy', 'star', 'mine']);
const heavy = { crate: .0014, barrel: .0014, anchor: .0012, mine: .0014 };
function spawn({ type, x, y, o }) {
  const opt = { frictionAir: .012, friction: .05, restitution: .35, density: heavy[type] || .0008, angle: o.a || 0 };
  let b; const { w = 0, h = 0, r = 0 } = o, add = (...a) => Composite.add(engine.world, a);
  if (o.below) y = camTop() + VH + 60;
  if (type === 'vent') b = Bodies.rectangle(x, y, 70, 80, { isStatic: true, angle: o.side * Math.PI / 2 });
  else if (type === 'coral') b = Bodies.rectangle(x, y, w, h, { isStatic: true, chamfer: { radius: 20 } });
  else if (type === 'fish') b = Bodies.circle(x, y, 17, opt);
  else if (type === 'crab') b = Bodies.rectangle(x, y, 60, 36, opt);
  else if (type === 'wheel') {
    b = Body.create({ ...opt, parts: [0, 1, 2].map(i => Bodies.rectangle(x, y, r * 2, 20, { density: .0005, angle: i * Math.PI / 3 })) });
    
  } else if (type === 'anchor') {
    b = Bodies.rectangle(x + o.side * o.len * .8, y - o.len * .6 + o.len, 74, 96, { ...opt, frictionAir: .0015 }); b.fall = 300;
    const P = { x, y: y }; Body.setPosition(b, { x: x + o.side * o.len * .85, y: y + o.len * .5 });
    b.rope = Constraint.create({ pointA: P, bodyB: b, pointB: { x: 0, y: -48 }, length: o.len, stiffness: .8 }); add(b.rope);
  } else if (round.has(type)) b = Bodies.circle(x, y, type === 'star' ? r * .8 : r * .95, opt);
  else b = Bodies.rectangle(x, y, w, h, opt);
  b.skin = { type, w: round.has(type) ? 0 : w, h: round.has(type) ? 0 : h, r };
  b.fall = b.fall || o.fall || 0; if (o.below) b.fall = -250;
  Object.assign(b, { walk: o.walk, seek: o.v, spin: type === 'wheel' ? o.spin : 0, side: o.side, next: 0 });
  if (o.spin && type !== 'wheel') Body.setAngularVelocity(b, o.spin / 60);
  add(b);
}

function reset(zone, isDrift) {
  engine = Engine.create({ gravity: { x: 0, y: 0 }, positionIterations: 8 });
  drift = isDrift; startZone = zone; order = ZONES.map((_, i) => i);
  if (drift) for (let i = order.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [order[i], order[j]] = [order[j], order[i]]; }
  queue = []; pearls = []; bits = []; rings = []; built = zone; curZone = zone - 1; climb = zone * ZONE; charge = 0; deadAt = 0; acc = 0; invuln = 1;
  g.x = g.tx = 360; g.sy = g.ty = VH * .5; n.x = 360;
  g.body = Bodies.circle(g.x, camTop() + g.sy, GR, { isStatic: true, friction: .02, restitution: .5 });
  n.body = Bodies.circle(360, niloY(), NR, { isStatic: true, isSensor: true });
  Composite.add(engine.world, g.body);
  Events.on(engine, 'collisionStart', e => { for (const p of e.pairs) if (p.bodyA === g.body || p.bodyB === g.body) {
    const o = p.bodyA === g.body ? p.bodyB : p.bodyA, v = o.speed; Sound.tap(v);
    const q = p.collision.supports[0]; if (q && bits.length < 90) for (let i = 0; i < 3; i++) bits.push({ x: q.x, y: q.y, vx: (Math.random() - .5) * 260, vy: (Math.random() - .5) * 260, t: .45, r: 4, col: '#ffeec2' });
  } });
}

function step() {
  const s = DT / 1000; clock += s; climb += speed() * s; invuln = Math.max(0, invuln - s);
  const zi = zoneAt(climb);
  if (zi > curZone) enter(zi);
  while ((drift || built < TOTAL) && zoneBase(built) > camTop() - 900) planZone(built++);
  while (queue.length && queue[0].y > camTop() - 260) { const q = queue[0]; if (q.o.below && q.y < camTop()) break; queue.shift(); spawn(q); }
  // The pearl chases the finger, limited so it can never skip through an object.
  let dx = g.tx - g.x, dy = g.ty - g.sy; const d = Math.hypot(dx, dy), m = Math.min(d, GR * .55); if (d > .01) { g.x += dx / d * m; g.sy += dy / d * m; }
  Body.setPosition(g.body, { x: g.x, y: camTop() + g.sy }, true);
  n.x = 360 + Math.sin(clock * .7) * 26; Body.setPosition(n.body, { x: n.x, y: niloY() });
  const top = camTop(), all = Composite.allBodies(engine.world), dead = [];
  for (const b of all) {
    if (b === g.body) continue; const { x, y } = b.position;
    if (y > top + VH + 420 || x < -520 || x > W + 520 || (b.fall < 0 && y < top - 300)) { dead.push(b); continue; }
    if (b.skin.type === 'vent') {
      if (clock > b.next && y > top - 60 && y < niloY() + 60) { b.next = clock + 1; spawn({ type: 'stone', x: x + b.side * 66, y, o: { r: 21 } }); const p = Composite.allBodies(engine.world).at(-1); Body.setVelocity(p, { x: b.side * 4.6, y: -.4 }); }
      continue;
    }
    if (b.isStatic) continue;
    if (b.fall) b.force.y += b.mass * b.fall / 1e6;
    if (b.walk && y > top - 40) { const v = b.velocity; Body.setVelocity(b, { x: v.x + (b.walk / 60 - v.x) * .02, y: v.y }); }
    if (b.seek && y > top) {
      const v = b.velocity, pull = Math.max(-1, Math.min(1, (n.x - x) / 120)); // swim across to Nilo's path
      Body.setVelocity(b, { x: v.x + (pull * b.seek / 60 - v.x) * .02, y: v.y });
      if (b.skin.type === 'fish') { const a = Math.atan2(b.velocity.y, b.velocity.x), da = Math.atan2(Math.sin(a - b.angle), Math.cos(a - b.angle)); Body.setAngularVelocity(b, da * .06); }
    }
    if (b.spin) Body.setAngularVelocity(b, b.angularVelocity + (b.spin / 60 - b.angularVelocity) * .008);
  }
  if (dead.length) { const gone = new Set(dead); Composite.remove(engine.world, dead); for (const k of Composite.allConstraints(engine.world)) if (gone.has(k.bodyA) || gone.has(k.bodyB)) Composite.remove(engine.world, k); }
  Engine.update(engine, DT);
  for (let i = pearls.length; i--;) { const p = pearls[i];
    if (Math.hypot(p.x - g.x, p.y - g.body.position.y) < GR + 20) { pearls.splice(i, 1); if (charge < NEED) charge++; Sound.pearl(charge); rings.push({ x: p.x, y: p.y, t: 0, max: 60, life: .35 }); }
    else if (p.y > top + VH + 40) pearls.splice(i, 1); }
  const near = Composite.allBodies(engine.world).filter(b => b !== g.body);
  swell += ((near.some(b => Math.hypot(b.position.x - n.x, b.position.y - niloY()) < 135) ? 1 : 0) - swell) * .06;
  if (!invuln && Query.collides(n.body, near).length) return lose();
  if (!drift && climb >= LEAD + TOTAL * ZONE + 190) win();
}
function enter(i) {
  curZone = i; if (!drift && i >= TOTAL) return;
  banner = 2.6; bannerText = ZONES[at(i)][0]; Sound.zone(); Sound.height = Math.min(1, (drift ? i % TOTAL : i) / TOTAL);
  if (!drift && i > far) { far = i; store.set('zone', far); }
}
function pulse() {
  if (mode !== 'play' || charge < NEED) return; charge = 0; flash = .5; Sound.pulse(); rings.push({ x: n.x, y: niloY(), t: 0, max: 620, life: .7 });
  for (const b of Composite.allBodies(engine.world)) { if (b.isStatic) continue; const X = b.position.x - n.x, Y = b.position.y - niloY(), D = Math.hypot(X, Y) || 1; if (D < 620) Body.setVelocity(b, { x: X / D * 17 * (1.2 - D / 620), y: Y / D * 17 * (1.2 - D / 620) }); }
}
const metres = () => drift ? Math.round(climb / 24) : Math.max(0, Math.round(TOTAL * 100 - (climb - LEAD) / 24));
function lose() {
  mode = 'lost'; deadAt = clock; shake = 1; Sound.lose(); navigator.vibrate?.(60);
  for (let i = 0; i < 34; i++) { const a = Math.random() * TAU, v = 80 + Math.random() * 300; bits.push({ x: n.x, y: niloY(), vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, t: 1.1, r: 4 + Math.random() * 7, col: i % 3 ? '#ff9cc4' : '#ffd98a' }); }
  const m = metres(), z = Math.max(0, curZone), rec = drift && m > bestDrift; if (rec) { bestDrift = m; store.set('drift', m); }
  setTimeout(() => drift
    ? panel(rec ? 'New best' : 'Swept away', `Nilo drifted ${m} m. Your best is ${bestDrift} m.`, [['Drift again', () => play(0, true)], ['Menu', menu]], true)
    : panel('Swept away', `${m} m below the moon, in ${ZONES[at(z)][0]}.`, [[z ? 'Try this zone again' : 'Try again', () => play(z)], ...(z ? [['Start from the seabed', () => play(0)]] : []), ['Menu', menu]], true), 750);
}
function win() {
  mode = 'won'; won = true; store.set('won', true); Sound.win();
  setTimeout(() => panel('Moonlight', startZone ? 'Nilo made it to the surface. Can you do it in one go from the seabed?' : 'All the way from the seabed to the moon in one go. Nilo is very proud of you.', [['Endless drift', () => play(0, true)], ['Menu', menu]]), 1600);
}
// ---- menus
function panel(title, msg, btns, dim) {
  $('panel').hidden = false; $('panel').className = dim ? 'dim' : ''; $('title').textContent = title; $('msg').textContent = msg; $('note').textContent = '';
  $('btns').replaceChildren(...btns.map(([t, f], i) => { const b = document.createElement('button'); b.textContent = t; b.className = i ? '' : 'main'; b.onclick = () => { Sound.start(); f(); }; return b; }));
  $('pause').hidden = true;
}
let offline = false;
function menu() {
  reset(0, false); mode = 'menu';
  panel('Moonward', 'Slide a finger anywhere to steer the pearl. Knock everything away before it touches Nilo. Ten sparks charge a pulse: double tap to use it.', [
    ...(far ? [[`Continue: ${ZONES[far][0]}`, () => play(far)]] : []), [far ? 'Start from the seabed' : 'Play', () => play(0)], [bestDrift ? `Endless drift, best ${bestDrift} m` : 'Endless drift', () => play(0, true)]]);
  note();
}
function note() { if (mode === 'menu') $('note').textContent = offline ? 'Saved on this device. Ready to play offline.' : ''; }
function play(z, d = false) { reset(z, d); mode = 'play'; $('panel').hidden = true; $('pause').hidden = false; hint = z || d ? 0 : 6; Sound.start(); }
function pause() { if (mode !== 'play') return; mode = 'pause'; panel('Paused', `${metres()} m ${drift ? 'climbed' : 'to go'}`, [['Keep going', () => { mode = 'play'; $('panel').hidden = true; $('pause').hidden = false; invuln = Math.max(invuln, .4); }], ['Menu', menu]], true); }
let hint = 0;
$('pause').onclick = pause;
$('sound').onclick = () => { soundOn = !soundOn; store.set('sound', soundOn); syncSound(); Sound.start(); };
function syncSound() { Sound.toggle(soundOn); $('sound').classList.toggle('off', !soundOn); } syncSound();
document.addEventListener('visibilitychange', () => { if (document.hidden) { pause(); Sound.sleep(); } else if (mode !== 'menu') Sound.start(); });

// ---- input: the pearl copies the finger's movement, so your hand never has to cover it
let finger = null, lx, ly, lastTap = 0;
const pulseBtn = () => ({ x: OX > 110 ? W + 76 : W - 62, y: VH - 74 });
cv.addEventListener('pointerdown', e => {
  e.preventDefault(); if (mode !== 'play') return; const x = e.clientX / S - OX, y = e.clientY / S, b = pulseBtn();
  if (Math.hypot(x - b.x, y - b.y) < 62) return pulse();
  if (finger === null || e.pointerType === 'mouse') { finger = e.pointerId; lx = x; ly = y; hint = Math.min(hint, 1.5); if (e.timeStamp - lastTap < 260) pulse(); lastTap = e.timeStamp; } else pulse();
});
addEventListener('pointermove', e => {
  if (e.pointerId !== finger || mode !== 'play') return; const x = e.clientX / S - OX, y = e.clientY / S;
  g.tx = Math.max(-20, Math.min(W + 20, g.tx + (x - lx) * 1.2)); g.ty = Math.max(GR, Math.min(VH - GR, g.ty + (y - ly) * 1.2)); lx = x; ly = y;
});
for (const t of ['pointerup', 'pointercancel']) addEventListener(t, e => { if (e.pointerId === finger) finger = null; });
addEventListener('keydown', e => { if (e.code === 'Space' && mode === 'play') { e.preventDefault(); pulse(); } if (e.code === 'Escape') pause(); });
for (const t of ['touchmove', 'gesturestart', 'dblclick']) document.addEventListener(t, e => e.preventDefault(), { passive: false });

// ---- drawing
const mix = (a, b, t) => { let s = '#'; for (let i = 1; i < 7; i += 2) { const p = parseInt(a.substr(i, 2), 16), q = parseInt(b.substr(i, 2), 16); s += Math.round(p + (q - p) * t).toString(16).padStart(2, '0'); } return s; };
const bandOf = v => { const z = Math.max(0, (v - LEAD) / ZONE); return drift ? at(Math.floor(z)) / 4 : Math.min(4.999, z / 4); };
let shown = 0;
function draw(dt) {
  const v = climb + VH * .3, want = bandOf(v); shown += (want - shown) * Math.min(1, dt * (drift ? 1.2 : 6));
  const bi = Math.min(4, Math.floor(shown)), f = Math.max(0, (shown - bi - .8) / .2), A = BANDS[bi], B = BANDS[Math.min(4, bi + 1)], col = k => mix(A[k], B[k], f);
  const jx = shake > 0 ? Math.sin(clock * 90) * shake * 9 : 0;
  c.setTransform(dpr * S, 0, 0, dpr * S, (OX + jx) * S * dpr, 0);
  const L = -OX - 12, R = W + OX + 12, top = camTop();
  const bg = c.createLinearGradient(0, 0, 0, VH); bg.addColorStop(0, col('top')); bg.addColorStop(1, col('low')); c.fillStyle = bg; c.fillRect(L, 0, R - L, VH);
  // light from above, stronger with height
  const lit = Math.min(1, shown / 5); c.fillStyle = '#fff3dc';
  for (let i = 0; i < 5; i++) { c.globalAlpha = lit * .075 * (1 + Math.sin(clock * .6 + i * 2)); const x = L + (i + .3) * (R - L) / 5, w = 50 + i % 3 * 40; c.beginPath(); c.moveTo(x, 0); c.lineTo(x + w, 0); c.lineTo(x + w - 170, VH); c.lineTo(x - 330, VH); c.fill(); } c.globalAlpha = 1;
  // silhouettes in two depths
  for (const [par, sc, al] of [[.25, .75, .5], [.5, 1.25, .9]]) {
    const off = climb * par, gap = 430 * sc; c.fillStyle = c.strokeStyle = col('far'); c.globalAlpha = al;
    for (let k = Math.floor((off - 400) / gap); k * gap < off + VH + 400; k++) { const y = VH - (k * gap - off), s = k & 1 ? 1 : -1; c.save(); c.translate(OX > 30 ? (s > 0 ? -10 : W + 10) : s > 0 ? L : R, y); c.scale(s * sc, sc); Art.scenery[f > .5 ? Math.min(4, bi + 1) : bi](c, Math.abs(k * 7)); c.restore(); }
  } c.globalAlpha = 1;
  c.fillStyle = '#fff3dc'; for (let i = 0; i < 46; i++) { const p = .5 + i % 5 * .14, y = ((i * 173.3 + climb * p + clock * 9) % (VH + 20)) - 10, x = L + (i * 97.7 + Math.sin(clock * .5 + i) * 16) % (R - L); c.globalAlpha = .12 + i % 4 * .07; c.beginPath(); c.arc(x, y, 1.5 + i % 3, 0, TAU); c.fill(); } c.globalAlpha = 1;
  if (!drift) surface(L, R, top);
  if (climb < 900 && !drift) seabed(L, R, top);
  if (banner > 0 && mode === 'play') { c.globalAlpha = Math.min(1, banner, (2.6 - banner) * 3) * .9; c.fillStyle = '#fff3dc'; c.textAlign = 'center'; c.font = '800 46px ui-rounded,"SF Pro Rounded",system-ui,sans-serif'; c.fillText(bannerText, 360, VH * .27); c.globalAlpha = 1; }
  c.save(); c.translate(0, -top);
  for (const p of pearls) { Art.glow(c, p.x, p.y, 30, '#fff0b8', .7); c.fillStyle = '#fffaf0'; c.beginPath(); c.arc(p.x, p.y, 9 + Math.sin(clock * 5 + p.y), 0, TAU); c.fill(); }
  const px = Math.min(3, Math.ceil(S * dpr * 2) / 2);
  const bodies = Composite.allBodies(engine.world);
  c.strokeStyle = PAL.metal[1]; c.lineWidth = 8; c.setLineDash([12, 7]);
  for (const b of bodies) if (b.rope) { const a = b.angle; c.beginPath(); c.moveTo(b.rope.pointA.x, b.rope.pointA.y); c.lineTo(b.position.x + Math.sin(a) * 48, b.position.y - Math.cos(a) * 48); c.stroke(); } c.setLineDash([]);
  for (const b of bodies) { if (!b.skin) continue; const { type, r, w, h } = b.skin, s = Art.sprite(type, r, w, h, px); c.save(); c.translate(b.position.x, b.position.y); c.rotate(b.angle); if (type === 'fish' && Math.cos(b.angle) < 0) c.scale(1, -1); c.drawImage(s, -s.half, -s.half, s.half * 2, s.half * 2); c.restore(); }
  if (mode !== 'lost') Art.nilo(c, n.x, niloY(), clock, 1, swell > .5 ? 1 : 0);
  if (mode !== 'menu' && mode !== 'won') { for (let i = trail.length; i--;) { c.globalAlpha = .16 * (1 - i / trail.length); c.fillStyle = '#fff0b8'; c.beginPath(); c.arc(trail[i][0], top + trail[i][1], GR * (1 - i / trail.length), 0, TAU); c.fill(); } c.globalAlpha = 1; Art.guard(c, g.x, top + g.sy, GR, clock); }
  for (const r of rings) { const t = r.t / r.life; c.globalAlpha = 1 - t; c.strokeStyle = '#fff0b8'; c.lineWidth = 10 * (1 - t) + 1; c.beginPath(); c.arc(r.x, r.y, r.max * (1 - (1 - t) ** 3), 0, TAU); c.stroke(); }
  for (const b of bits) { c.globalAlpha = Math.min(1, b.t * 2); c.fillStyle = b.col; c.beginPath(); c.arc(b.x, b.y, b.r, 0, TAU); c.fill(); } c.globalAlpha = 1;
  c.restore();
  if (OX > 30) walls(L, R, col('wall'));
  if (hint > 0 && mode === 'play') { c.globalAlpha = Math.min(1, hint); const x = 360 + Math.sin(clock * 2.4) * 120, y = VH * .88; c.strokeStyle = '#fff3dc'; c.lineWidth = 4; c.lineCap = 'round'; c.beginPath(); c.moveTo(240, y); c.lineTo(480, y); c.stroke(); c.fillStyle = '#fff3dc'; c.beginPath(); c.arc(x, y, 19, 0, TAU); c.fill(); c.globalAlpha = 1; }
  if (mode === 'play' || mode === 'pause') hud();
  if (flash > 0) { c.globalAlpha = flash; c.fillStyle = '#fff3dc'; c.fillRect(L, 0, R - L, VH); c.globalAlpha = 1; }
}
function walls(L, R, col) {
  c.fillStyle = col; for (const s of [-1, 1]) { const e = s < 0 ? -8 : W + 8; c.beginPath(); c.moveTo(s < 0 ? L : R, 0);
    for (let y = -80; y <= VH + 80; y += 40) { const k = Math.floor((y - climb % 40 - 0) / 40), q = Math.round((y + (climb % 40) - climb) / 40); c.lineTo(e + s * (14 + 13 * Math.sin(q * 1.7) + 9 * Math.sin(q * .61)), y + climb % 40); }
    c.lineTo(s < 0 ? L : R, VH + 80); c.fill(); }
}
function seabed(L, R, top) { const y = 150 - top; c.fillStyle = '#3c2768'; c.beginPath(); c.moveTo(L, VH + 60); for (let x = L; x <= R + 40; x += 40) c.lineTo(x, y + Math.sin(x * .013) * 22); c.lineTo(R, Math.max(VH, y) + 400); c.lineTo(L, Math.max(VH, y) + 400); c.fill(); }
function surface(L, R, top) {
  const y = zoneBase(TOTAL) - 200 - top; if (y < -60) return;
  const s = c.createLinearGradient(0, y - 700, 0, y); s.addColorStop(0, '#121238'); s.addColorStop(1, '#5a4a92'); c.fillStyle = s; c.fillRect(L, 0, R - L, Math.max(0, y));
  c.fillStyle = '#fff3dc'; for (let i = 0; i < 40; i++) { const Y = y - 40 - i * 53 % 620; if (Y < y) { c.beginPath(); c.arc(L + i * 137 % (R - L), Y, 1.5 + i % 3 * .7, 0, TAU); c.fill(); } }
  Art.glow(c, 360, y - 210, 300, '#fff0b8', .5); c.fillStyle = '#fff6d8'; c.beginPath(); c.arc(360, y - 210, 92, 0, TAU); c.fill(); c.fillStyle = '#f0dfb4'; for (const [a, b, r] of [[-30, -20, 18], [28, 14, 24], [-12, 42, 11]]) { c.beginPath(); c.arc(360 + a, y - 210 + b, r, 0, TAU); c.fill(); }
  c.fillStyle = '#fff3dc'; c.globalAlpha = .8; c.beginPath(); c.moveTo(L, y + 12); for (let x = L; x <= R + 20; x += 20) c.lineTo(x, y + Math.sin(x * .03 + clock * 2) * 7); for (let x = R + 20; x >= L; x -= 20) c.lineTo(x, y + 9 + Math.sin(x * .03 + clock * 2) * 7); c.fill(); c.globalAlpha = 1;
}
function hud() {
  // depth line: a cord from seabed to moon with a bead for Nilo
  const x = OX > 110 ? W + 76 : W - 34, a = 100, b = VH - 190, F = 'ui-rounded,"SF Pro Rounded",system-ui,sans-serif'; c.fillStyle = '#fff3dc'; c.textAlign = OX > 110 ? 'center' : 'right'; c.font = `800 34px ${F}`; c.fillText(metres() + ' m', OX > 110 ? x + 10 : x + 14, 58);
  if (!drift) {
    c.strokeStyle = '#fff3dc55'; c.lineWidth = 4; c.lineCap = 'round'; c.beginPath(); c.moveTo(x, a); c.lineTo(x, b); c.stroke(); c.fillStyle = '#fff6d8'; c.beginPath(); c.arc(x, a, 11, 0, TAU); c.fill();
    for (let i = 1; i < 5; i++) { c.beginPath(); c.arc(x, b + (a - b) * i / 5, 5, 0, TAU); c.fill(); }
    c.fillStyle = '#ff9cc4'; c.beginPath(); c.arc(x, b + (a - b) * Math.min(1, Math.max(0, (climb - LEAD) / (TOTAL * ZONE))), 10, 0, TAU); c.fill();
  }
  const p = pulseBtn(), full = charge >= NEED, q = full ? 1 + Math.sin(clock * 6) * .06 : 1; if (full) Art.glow(c, p.x, p.y, 95, '#ffd98a', .8);
  c.fillStyle = full ? '#ffd98a' : '#0b082077'; c.beginPath(); c.arc(p.x, p.y, 42 * q, 0, TAU); c.fill(); c.strokeStyle = '#ffd98a'; c.lineWidth = 7; c.beginPath(); c.arc(p.x, p.y, 42 * q, -Math.PI / 2, -Math.PI / 2 + TAU * charge / NEED + .001); c.stroke();
  c.strokeStyle = full ? '#2a1640' : '#fff3dcaa'; c.lineWidth = 4; for (const r of [8, 19]) { c.beginPath(); c.arc(p.x, p.y, r, 0, TAU); c.stroke(); }
}
let trail = [], last = 0;
function frame(t) {
  const dt = Math.min(.05, (t - last) / 1000 || 0); last = t;
  if (mode === 'play') { acc += dt * 1000; while (acc >= DT && mode === 'play') { step(); acc -= DT; } banner -= dt; hint -= dt; trail.unshift([g.x, g.sy]); trail.length = Math.min(trail.length, 9); }
  else if (mode !== 'pause') { clock += dt; }
  for (const r of rings) r.t += dt; rings = rings.filter(r => r.t < r.life);
  for (const b of bits) { b.t -= dt; b.x += b.vx * dt; b.y += b.vy * dt; b.vx *= .97; b.vy *= .97; } bits = bits.filter(b => b.t > 0);
  shake = Math.max(0, shake - dt * 2.4); flash = Math.max(0, flash - dt * 1.4);
  draw(dt); requestAnimationFrame(frame);
}
menu(); requestAnimationFrame(frame);
window.moonward = { play, step, pulse, g, n, get mode() { return mode; }, set mode(v) { mode = v; }, get climb() { return climb; }, get zone() { return curZone; }, get charge() { return charge; }, bodies: () => Composite.allBodies(engine.world), niloY, camTop, get VH() { return VH; }, get invuln() { return invuln; }, set invuln(v) { invuln = v; } };

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(() => { offline = true; note(); }).catch(() => {});
}
})();
