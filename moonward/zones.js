// Moonward zones. Each zone is a function that places things with k.add(type, x, up, options).
// x runs 0..720 (Nilo drifts around 360); `up` is the height above the zone's start, 0..2400.
const W = 720, ZONE = 2400;

const BANDS = [
  { name: 'The Trench',      top: '#2a1450', low: '#0b0820', far: '#1c0f3d', wall: '#130a2b' },
  { name: 'The Wreck',       top: '#5a2340', low: '#2a1450', far: '#43193f', wall: '#250f30' },
  { name: 'The Kelp Forest', top: '#14594a', low: '#1b2f4c', far: '#174238', wall: '#0c2a29' },
  { name: 'The Reef',        top: '#b2475a', low: '#4a2f6e', far: '#7c3050', wall: '#431c3c' },
  { name: 'The Shallows',    top: '#34509a', low: '#96405c', far: '#3c3f80', wall: '#1c2350' }
];

const ZONES = [
  // ---- The Trench
  ['Loose Stones', k => {
    for (let u = 100; u < 2100; u += 105) k.add('stone', 360 + k.r(-190, 190), u, { r: k.r(20, 38) });
  }],
  ['Urchin Stair', k => {
    for (let s = 0; s < 4; s++) for (let i = 0; i < 7; i++)
      k.add('urchin', s % 2 ? 620 - i * 80 : 100 + i * 80, 100 + s * 520 + i * 42, { r: 25 });
  }],
  ['Vent Field', k => {
    for (let i = 0; i < 9; i++) k.add('vent', i % 2 ? 690 : 30, 80 + i * 235, { side: i % 2 ? -1 : 1 });
  }],
  ['Whale Bones', k => {
    for (let i = 0; i < 17; i++) {
      const u = 120 + i * 112, len = 90 + 120 * Math.sin(Math.PI * (i + 1) / 18);
      k.add('bone', 360, u, { w: 62, h: 40 });
      k.add('rib', 360 - 44 - len / 2, u - 24, { w: len, h: 18, a: -.32 });
      k.add('rib', 360 + 44 + len / 2, u - 24, { w: len, h: 18, a: .32 });
    }
  }],
  // ---- The Wreck
  ['Spilled Cargo', k => {
    for (const [u, n] of [[100, 4], [750, 5], [1450, 6]]) for (let r = 0; r < n; r++) for (let i = 0; i < n - r; i++)
      k.add(k.r(0, 1) < .3 ? 'barrel' : 'crate', 360 + (i - (n - r - 1) / 2) * 74, u + r * 72, { w: 62, h: 62, r: 31 });
  }],
  ['Treasure Spiral', k => {
    for (let i = 0; i < 100; i++) {
      const a = i * .42, d = 36 + i * 2.7;
      k.add('coin', 360 + Math.cos(a) * d, 480 + Math.sin(a) * d, { r: 15 });
    }
    for (let i = 0; i < 50; i++) k.add('coin', 360 + Math.sin(i * .5) * 200, 1050 + i * 21, { r: 15 });
  }],
  ["Captains' Wheels", k => {
    for (let i = 0; i < 12; i++) k.add('wheel', 360 + (i % 2 ? 1 : -1) * k.r(30, 170), 130 + i * 175, { r: 84, spin: i % 2 ? -1.6 : 1.6 });
  }],
  ['Swinging Anchors', k => {
    for (let i = 0; i < 6; i++) k.add('anchor', 360 + (i % 2 ? 90 : -90), 420 + i * 320, { len: 230, side: i % 2 ? 1 : -1 });
  }],
  // ---- The Kelp Forest
  ['Kelp Curtains', k => {
    for (let r = 0; r < 7; r++) for (let i = 0; i < 6; i++)
      k.add('kelp', 85 + i * 110 + (r % 2 ? 25 : -25), 120 + r * 290 + (i % 2) * 70, { w: 15, h: 150 });
  }],
  ['Curious Shoal', k => {
    for (let s = 0; s < 6; s++) for (let i = 0; i < 6; i++)
      k.add('fish', (s % 2 ? 590 : 70) + (i % 3) * 30, 100 + s * 330 + i * 30, { v: 170 });
  }],
  ['Runaway Buoys', k => {
    for (let i = 0; i < 16; i++) k.add('buoy', 360 + k.r(-230, 230), 150 + i * 120, { r: 30, below: true });
    for (let i = 0; i < 9; i++) k.add('stone', 360 + k.r(-120, 120), 250 + i * 210, { r: 28 });
  }],
  ['Driftwood Nests', k => {
    for (let n = 0; n < 3; n++) for (let i = 0; i < 22; i++) {
      const a = i * 2.4, d = 24 + i * 8;
      k.add('stick', 360 + Math.cos(a) * d, 320 + n * 700 + Math.sin(a) * d * .8, { w: 100, h: 13, a: a + 1.4 });
    }
  }],
  // ---- The Reef
  ['Clam Choir', k => {
    for (let i = 0; i < 20; i++) k.add('clam', i % 2 ? 800 : -80, 120 + i * 100, { w: 74, h: 50, walk: (i % 2 ? -1 : 1) * k.r(170, 215) });
  }],
  ['Falling Stars', k => {
    for (let i = 0; i < 26; i++) k.add('star', 360 + k.r(-240, 240), 100 + i * 76, { r: 34, fall: 130 });
  }],
  ['Coral Locks', k => {
    for (let i = 0; i < 6; i++) {
      const u = 160 + i * 340, g = 360 + (i % 2 ? 50 : -50);
      k.add('coral', g - 130 - 200, u, { w: 400, h: 54 });
      k.add('coral', g + 130 + 200, u, { w: 400, h: 54 });
      for (let j = 0; j < 9; j++) k.add('urchin', g - 78 + (j % 3) * 78, u + 60 + (j / 3 | 0) * 56, { r: 24 });
    }
  }],
  ['Crab Parade', k => {
    for (let s = 0; s < 9; s++) for (let i = 0; i < 4; i++)
      k.add('crab', s % 2 ? 640 + i * 110 : 80 - i * 110, 120 + s * 220, { w: 64, h: 40, walk: s % 2 ? -100 : 100 });
  }],
  // ---- The Shallows
  ['Broken Jetty', k => {
    for (let r = 0; r < 13; r++) for (let i = 0; i < 4; i++)
      k.add('plank', r % 2 ? 90 + i * 180 : i * 180 + 60, 120 + r * 150, r % 2 ? { w: 150, h: 20 } : { w: 20, h: 120 });
  }],
  ['Lost Letters', k => {
    for (let i = 0; i < 30; i++) k.add('bottle', 360 + k.r(-250, 250), 100 + i * 66, { w: 30, h: 78, a: k.r(0, 6), fall: 70, spin: k.r(-2, 2) });
  }],
  ['Moon Mines', k => {
    for (let i = 0; i < 17; i++) k.add('mine', 360 + (i % 2 ? 1 : -1) * k.r(120, 300), 120 + i * 118, { r: 33, v: 105 });
  }],
  ['The Last Storm', k => {
    for (let i = 0; i < 34; i++) {
      const t = ['crate', 'star', 'barrel', 'bottle', 'urchin'][i % 5];
      k.add(t, 360 + k.r(-290, 290), 80 + i * 60, { r: 28, w: t === 'bottle' ? 30 : 58, h: t === 'bottle' ? 78 : 58, a: k.r(0, 6), fall: k.r(60, 190), spin: k.r(-2, 2) });
    }
  }]
];
