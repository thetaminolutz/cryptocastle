// Man-made world features, generated deterministically (no Three.js, so physics and
// tests share them): towns and buildings, a road network with bridges, a railway,
// ship routes, the aircraft carrier, wind farms, power lines, a stadium,
// lighthouses and hidden landmarks. Solid features are also registered as
// obstacles so the aircraft can collide with them.
import { mulberry32, Simplex2 } from './noise';
import { AIRPORTS } from './airports';
import { AIRPORT_GEO, LAKES, nearAirport, runwayAt, terrainHeight, waterLevel, meshHeight } from './terrain';

const N = new Simplex2(4242);
const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);

// ---------------------------------------------------------------- obstacles
/** Oriented box (yaw about +Y), or vertical cylinder. y0..y1 vertical extent. */
export interface Obstacle { kind: 'box' | 'cyl' | 'wire'; x: number; z: number; y0: number; y1: number; hx: number; hz: number; yaw: number; r: number;
  /** wire: second end point */ x2?: number; y2?: number; z2?: number; sag?: number; name?: string }

export interface ObstacleHit { pen: number; nx: number; ny: number; nz: number; kind: string }

const CELL = 250;
const obstacleGrid = new Map<number, Obstacle[]>();
const cellKey = (i: number, j: number) => i * 73856093 + j * 19349663;
function addObstacle(o: Obstacle): void {
  const ext = o.kind === 'wire' ? 0 : Math.max(o.hx, o.hz, o.r);
  const x0 = Math.min(o.x, o.x2 ?? o.x) - ext, x1 = Math.max(o.x, o.x2 ?? o.x) + ext;
  const z0 = Math.min(o.z, o.z2 ?? o.z) - ext, z1 = Math.max(o.z, o.z2 ?? o.z) + ext;
  for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++)
    for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
      const k = cellKey(i, j);
      let l = obstacleGrid.get(k);
      if (!l) obstacleGrid.set(k, (l = []));
      l.push(o);
    }
}

/** Deepest penetration of point (x,y,z) into any obstacle, or null. */
export function obstacleAt(x: number, y: number, z: number, out: ObstacleHit): ObstacleHit | null {
  ensureTownsNear(x, z);
  const l = obstacleGrid.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL)));
  if (!l) return null;
  let best: ObstacleHit | null = null;
  for (const o of l) {
    if (o.kind === 'wire') {
      // distance to the sagging wire (parabola approximated by the chord lowered by sag·4t(1-t))
      const dx = o.x2! - o.x, dz = o.z2! - o.z, L2 = dx * dx + dz * dz;
      let t = ((x - o.x) * dx + (z - o.z) * dz) / L2;
      if (t < 0 || t > 1) continue;
      const wy = o.y0 + (o.y2! - o.y0) * t - o.sag! * 4 * t * (1 - t);
      const px = o.x + dx * t, pz = o.z + dz * t;
      const ex = x - px, ey = y - wy, ez = z - pz;
      const d = Math.hypot(ex, ey, ez);
      const pen = o.r - d;
      if (pen > 0 && (!best || pen > best.pen)) {
        best = out; out.pen = pen; out.kind = 'wire';
        const inv = d > 1e-3 ? 1 / d : 0; out.nx = ex * inv; out.ny = d > 1e-3 ? ey * inv : 1; out.nz = ez * inv;
      }
      continue;
    }
    if (y < o.y0 || y > o.y1) continue;
    if (o.kind === 'cyl') {
      const ex = x - o.x, ez = z - o.z, d = Math.hypot(ex, ez);
      if (d > o.r) continue;
      const side = o.r - d, top = o.y1 - y;
      const pen = Math.min(side, top);
      if (!best || pen > best.pen) {
        best = out; out.pen = pen; out.kind = o.name ?? 'cyl';
        if (top < side) { out.nx = 0; out.ny = 1; out.nz = 0; } else { out.nx = ex / (d || 1); out.ny = 0; out.nz = ez / (d || 1); }
      }
      continue;
    }
    const c = Math.cos(o.yaw), s = Math.sin(o.yaw);
    const dx = x - o.x, dz = z - o.z;
    const lx = dx * c - dz * s, lz = dx * s + dz * c;
    if (Math.abs(lx) > o.hx || Math.abs(lz) > o.hz) continue;
    const px = o.hx - Math.abs(lx), pz = o.hz - Math.abs(lz), top = o.y1 - y;
    const pen = Math.min(px, pz, top);
    if (best && pen <= best.pen) continue;
    best = out; out.pen = pen; out.kind = o.name ?? 'building';
    if (pen === top) { out.nx = 0; out.ny = 1; out.nz = 0; }
    else if (pen === px) { const sx = Math.sign(lx) || 1; out.nx = sx * c; out.ny = 0; out.nz = -sx * s; }
    else { const sz = Math.sign(lz) || 1; out.nx = sz * s; out.ny = 0; out.nz = sz * c; }
  }
  return best;
}

// ---------------------------------------------------------------- towns
export type TownKind = 'city' | 'town' | 'village';
export interface Town { name: string; x: number; z: number; r: number; kind: TownKind }
export interface Building { x: number; z: number; y: number; w: number; d: number; h: number; yaw: number; style: number }

export const TOWNS: Town[] = [
  { name: 'Skylite City', x: -40000, z: 28000, r: 4200, kind: 'city' },
  { name: 'Northgate', x: 19500, z: -10500, r: 1800, kind: 'town' },
  { name: 'Port Merrow', x: -58500, z: 12500, r: 1500, kind: 'town' },
  { name: 'Red Mesa', x: 59500, z: 47500, r: 900, kind: 'village' },
  { name: 'Frostvik', x: -27500, z: -74500, r: 800, kind: 'village' },
  { name: 'Lakeside', x: -49000, z: -9500, r: 1100, kind: 'town' },
  { name: 'Meadowfield', x: 25500, z: 43000, r: 800, kind: 'village' },
  { name: 'Pinecreek', x: -33000, z: -58500, r: 600, kind: 'village' },
  { name: 'Dune Point', x: -61000, z: 66500, r: 900, kind: 'village' },
  { name: 'Valley Town', x: 66000, z: -16000, r: 1300, kind: 'town' },
  { name: 'Eastbrook', x: 30000, z: 15000, r: 1000, kind: 'town' },
  { name: 'Millbrook', x: -5000, z: 20000, r: 700, kind: 'village' },
  { name: 'Harrow', x: 5000, z: -40000, r: 700, kind: 'village' },
  { name: 'Southmoor', x: -20000, z: 60000, r: 900, kind: 'village' },
  { name: 'Kettle Bay', x: -70000, z: 40000, r: 800, kind: 'village' }
];

// ---------------------------------------------------------------- roads & rail
export interface Path { pts: Float32Array; /** x,y,z triples */ len: number; bridge: Uint8Array; cum: Float32Array; kind: 'road' | 'rail' }

const ROAD_STEP = 40;
const roadHash = new Map<number, number>(); // 100 m cells near roads
const RH = 100;

function buildPath(nodes: [number, number][], kind: 'road' | 'rail', seed: number): Path | null {
  const raw: number[] = [];
  for (let n = 0; n < nodes.length - 1; n++) {
    const [ax, az] = nodes[n], [bx, bz] = nodes[n + 1];
    const L = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(2, Math.ceil(L / ROAD_STEP));
    const px = -(bz - az) / L, pz = (bx - ax) / L;
    for (let i = n === 0 ? 0 : 1; i <= steps; i++) {
      const t = i / steps;
      // gentle meanders that vanish at the ends
      const w = Math.sin(t * Math.PI) * (kind === 'rail' ? 0.4 : 1) * (N.noise(seed + t * L / 3000, seed * 0.37) * 500 + N.noise(seed - t * L / 700, 3.1) * 60);
      raw.push(ax + (bx - ax) * t + px * w, az + (bz - az) * t + pz * w);
    }
  }
  const n = raw.length / 2;
  const ys = new Float32Array(n), ground = new Float32Array(n), bridge = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const x = raw[i * 2], z = raw[i * 2 + 1];
    const h = terrainHeight(x, z), wl = waterLevel(x, z);
    ground[i] = h;
    if (h < wl + 1.5) { bridge[i] = 1; ys[i] = wl + 9; } else ys[i] = h;
  }
  // reject paths with long water crossings or very high passes
  let run = 0, maxRun = 0, maxH = 0;
  for (let i = 0; i < n; i++) { run = bridge[i] ? run + 1 : 0; maxRun = Math.max(maxRun, run); maxH = Math.max(maxH, ys[i]); }
  if (maxRun * ROAD_STEP > 1600 || maxH > 1700) return null;
  // smooth the grade (rail more), never below the ground; bridges stay level-ish
  const sm = new Float32Array(ys);
  const R = kind === 'rail' ? 6 : 2;
  for (let i = 0; i < n; i++) {
    let s = 0, c = 0;
    for (let k = -R; k <= R; k++) { const j = clamp(i + k, 0, n - 1); s += ys[j]; c++; }
    sm[i] = Math.max(s / c, ground[i]);
    if (!bridge[i] && sm[i] - ground[i] > 7) bridge[i] = 1; // viaduct over a dip
  }
  const pts = new Float32Array(n * 3), cum = new Float32Array(n);
  let len = 0;
  for (let i = 0; i < n; i++) {
    pts[i * 3] = raw[i * 2]; pts[i * 3 + 1] = sm[i] + (kind === 'rail' ? 0.6 : 0.35); pts[i * 3 + 2] = raw[i * 2 + 1];
    if (i) len += Math.hypot(raw[i * 2] - raw[i * 2 - 2], raw[i * 2 + 1] - raw[i * 2 - 1]);
    cum[i] = len;
    if (kind === 'road') roadHash.set(cellKey(Math.floor(raw[i * 2] / RH), Math.floor(raw[i * 2 + 1] / RH)), 1);
  }
  return { pts, len, bridge, cum, kind };
}

/** Is there a road within ~1 cell of (x,z)? (used to keep buildings off roads) */
function nearRoad(x: number, z: number): boolean {
  const i = Math.floor(x / RH), j = Math.floor(z / RH);
  return roadHash.has(cellKey(i, j));
}

/** Sample a path at arc length s → [x,y,z, dirX, dirZ] */
export function samplePath(p: Path, s: number, out: Float32Array): Float32Array {
  s = clamp(s, 0, p.len);
  let lo = 0, hi = p.cum.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (p.cum[m] <= s) lo = m; else hi = m; }
  const seg = p.cum[hi] - p.cum[lo] || 1, t = (s - p.cum[lo]) / seg;
  const a = lo * 3, b = hi * 3;
  out[0] = p.pts[a] + (p.pts[b] - p.pts[a]) * t;
  out[1] = p.pts[a + 1] + (p.pts[b + 1] - p.pts[a + 1]) * t;
  out[2] = p.pts[a + 2] + (p.pts[b + 2] - p.pts[a + 2]) * t;
  const dx = p.pts[b] - p.pts[a], dz = p.pts[b + 2] - p.pts[a + 2], l = Math.hypot(dx, dz) || 1;
  out[3] = dx / l; out[4] = dz / l;
  return out;
}

// road network: towns and land airports, each linked to its two nearest neighbours
export const ROADS: Path[] = [];
{
  const nodes: [number, number][] = [
    ...TOWNS.map((t) => [t.x, t.z] as [number, number]),
    ...AIRPORTS.filter((a) => !a.carrier && a.type !== 'island').map((a) => [a.x + 900, a.z + 900] as [number, number])
  ];
  const edges = new Set<string>();
  nodes.forEach((a, i) => {
    const near = nodes.map((b, j) => ({ j, d: Math.hypot(b[0] - a[0], b[1] - a[1]) })).filter((e) => e.j !== i).sort((p, q) => p.d - q.d).slice(0, 2);
    for (const e of near) if (e.d < 45000) edges.add(i < e.j ? `${i}-${e.j}` : `${e.j}-${i}`);
  });
  let seed = 1;
  for (const e of [...edges].sort()) {
    const [i, j] = e.split('-').map(Number);
    const p = buildPath([nodes[i], nodes[j]], 'road', seed++ * 7.3);
    if (p) ROADS.push(p);
  }
}

// railway: city → Skylite Intl → Eastbrook → Northgate
export const RAIL: Path[] = [];
{
  const p = buildPath([[-40500, 31000], [-18000, 37500], [8000, 24000], [30000, 16000], [21000, -9500]], 'rail', 91);
  if (p) RAIL.push(p);
}

// ---------------------------------------------------------------- buildings (lazy per town)
const townBuildings = new Map<Town, Building[]>();

export function buildingsFor(town: Town): Building[] {
  let list = townBuildings.get(town);
  if (list) return list;
  list = [];
  const rnd = mulberry32(Math.round(town.x * 31 + town.z * 17));
  const spacing = town.kind === 'city' ? 46 : town.kind === 'town' ? 40 : 34;
  const n = Math.ceil(town.r / spacing);
  const yaw = N.noise(town.x / 1000, town.z / 1000) * 0.6;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const _n: [number, number, number] = [0, 1, 0];
  for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
    const street = town.kind === 'city' ? (i % 4 === 0 || j % 5 === 0) : (i % 3 === 0 || j % 4 === 0);
    if (street) continue;
    const lx = i * spacing + (rnd() - 0.5) * 6, lz = j * spacing + (rnd() - 0.5) * 6;
    const d = Math.hypot(lx, lz) / town.r;
    const p = d > 1 ? 0 : (1 - d * d) * (town.kind === 'village' ? 0.55 : 0.85) * (0.7 + 0.6 * N.noise(lx / 400 + town.x, lz / 400));
    if (rnd() > p) continue;
    const x = town.x + lx * c - lz * s, z = town.z + lx * s + lz * c;
    const h0 = meshHeight(x, z, _n);
    if (_n[1] < 0.94 || h0 < waterLevel(x, z) + 1.5 || runwayAt(x, z) || nearAirport(x, z, 120) || nearRoad(x, z)) continue;
    let hgt: number, w: number, dd: number, style: number;
    const core = 1 - d;
    if (town.kind === 'city' && core > 0.55 && rnd() < core) { // towers downtown
      hgt = 30 + Math.pow(rnd(), 1.6) * 150 * core; w = 22 + rnd() * 14; dd = 22 + rnd() * 14; style = 2;
    } else if (town.kind !== 'village' && core > 0.25 && rnd() < 0.6) { // blocks
      hgt = 9 + rnd() * 18; w = 18 + rnd() * 16; dd = 14 + rnd() * 14; style = 1;
    } else { // houses
      hgt = 5 + rnd() * 4; w = 9 + rnd() * 6; dd = 8 + rnd() * 5; style = 0;
    }
    const b: Building = { x, z, y: h0 - 1.5, w, d: dd, h: hgt + 1.5, yaw: yaw + (style === 0 ? (rnd() - 0.5) * 0.2 : 0), style };
    list.push(b);
    addObstacle({ kind: 'box', x, z, y0: b.y, y1: b.y + b.h, hx: w / 2, hz: dd / 2, yaw: b.yaw, r: 0 });
  }
  townBuildings.set(town, list);
  return list;
}

/** Generate building data (and obstacles) for towns near a point. */
export function ensureTownsNear(x: number, z: number, range = 3000): void {
  for (const t of TOWNS) {
    if (townBuildings.has(t)) continue;
    const dx = x - t.x, dz = z - t.z, rr = t.r + range;
    if (dx * dx + dz * dz < rr * rr) buildingsFor(t);
  }
}

// ---------------------------------------------------------------- ships
export interface ShipRoute { kind: 'cargo' | 'ferry' | 'sail'; cx: number; cz: number; rx: number; rz: number; speed: number; phase: number }
export const SHIP_ROUTES: ShipRoute[] = [
  { kind: 'cargo', cx: -95000, cz: -2000, rx: 2500, rz: 30000, speed: 8, phase: 0 },
  { kind: 'cargo', cx: 0, cz: 99000, rx: 70000, rz: 900, speed: 9, phase: 0.3 },
  { kind: 'ferry', cx: -50000, cz: -99300, rx: 30000, rz: 400, speed: 11, phase: 0.1 },
  { kind: 'ferry', cx: 0, cz: -99500, rx: 60000, rz: 600, speed: 10, phase: 0.7 },
  { kind: 'sail', cx: -47000, cz: -30000, rx: 1500, rz: 1300, speed: 3, phase: 0.2 },
  { kind: 'sail', cx: -96000, cz: 8000, rx: 1200, rz: 2500, speed: 4, phase: 0.5 },
  { kind: 'sail', cx: -78000, cz: 90000, rx: 3000, rz: 2000, speed: 3.5, phase: 0.8 },
  { kind: 'sail', cx: 99000, cz: 0, rx: 500, rz: 20000, speed: 4, phase: 0.4 }
];

// ---------------------------------------------------------------- carrier (static, steaming at anchor)
const cv = AIRPORTS.find((a) => a.carrier)!;
export const CARRIER = { x: cv.x, z: cv.z, heading: cv.runways[0].heading, deck: cv.elevation ?? 18, length: 260, beam: 40, name: cv.name };
{
  const h = (CARRIER.heading * Math.PI) / 180;
  // hull below the deck, and the island on the starboard side
  addObstacle({ kind: 'box', x: CARRIER.x, z: CARRIER.z, y0: -10, y1: CARRIER.deck - 0.3, hx: CARRIER.beam / 2 - 6, hz: CARRIER.length / 2 - 4, yaw: -h, r: 0, name: 'ship' });
  const ix = CARRIER.x + Math.cos(h) * 17 - Math.sin(h) * 10, iz = CARRIER.z + Math.sin(h) * 17 + Math.cos(h) * 10;
  addObstacle({ kind: 'box', x: ix, z: iz, y0: CARRIER.deck, y1: CARRIER.deck + 24, hx: 4.5, hz: 16, yaw: -h, r: 0, name: 'ship' });
}
/** Local frame of the carrier deck: along (+ toward the bow) and across (+ starboard). */
export function carrierLocal(x: number, z: number): [number, number] {
  const h = (CARRIER.heading * Math.PI) / 180;
  const dx = x - CARRIER.x, dz = z - CARRIER.z;
  return [dx * Math.sin(h) - dz * Math.cos(h), dx * Math.cos(h) + dz * Math.sin(h)];
}
export function onCarrierDeck(x: number, z: number): boolean {
  const [a, c] = carrierLocal(x, z);
  return Math.abs(a) < CARRIER.length / 2 && Math.abs(c) < CARRIER.beam / 2 - (a > CARRIER.length / 2 - 30 ? (a - (CARRIER.length / 2 - 30)) * 0.5 : 0);
}

// ---------------------------------------------------------------- wind turbines
export interface Turbine { x: number; z: number; y: number; hub: number; r: number; phase: number }
export const TURBINES: Turbine[] = [];
{
  const farms: [number, number, number, number, number][] = [ // cx, cz, cols, rows, spacing
    [30000, 2000, 5, 4, 650], [-88000, -22000, 4, 5, 800], [-4000, 46000, 4, 3, 600], [44000, 82000, 3, 3, 700]
  ];
  let k = 0;
  for (const [cx, cz, cols, rows, sp] of farms) for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    const x = cx + (i - (cols - 1) / 2) * sp + (j % 2) * sp * 0.4, z = cz + (j - (rows - 1) / 2) * sp;
    if (nearAirport(x, z, 1500) || nearRoad(x, z)) continue;
    const h = terrainHeight(x, z), wl = waterLevel(x, z);
    const y = Math.max(h, wl);
    const tb: Turbine = { x, z, y, hub: 85, r: 45, phase: (k++ * 1.7) % 6.28 };
    TURBINES.push(tb);
    addObstacle({ kind: 'cyl', x, z, y0: y - 5, y1: y + tb.hub + 2, r: 2.4, hx: 0, hz: 0, yaw: 0, name: 'turbine' });
    // the rotor disc as a thick cylinder around the hub (collides as a whole)
    addObstacle({ kind: 'box', x, z, y0: y + tb.hub - tb.r, y1: y + tb.hub + tb.r, hx: tb.r, hz: 3, yaw: 0, r: 0, name: 'turbine' });
  }
}

// ---------------------------------------------------------------- power lines
export interface Pylon { x: number; z: number; y: number; h: number; yaw: number }
export const PYLONS: Pylon[] = [];
export const WIRES: Obstacle[] = [];
{
  const lines: [number, number][][] = [
    [[34000, 6000], [10000, 20000], [-18000, 24000], [-36000, 24500]],
    [[34000, 6000], [24000, -9000]],
    [[-36000, 24500], [-52000, 9000], [-50000, -8000]]
  ];
  for (const line of lines) {
    let prev: Pylon | null = null;
    for (let n = 0; n < line.length - 1; n++) {
      const [ax, az] = line[n], [bx, bz] = line[n + 1];
      const L = Math.hypot(bx - ax, bz - az), steps = Math.ceil(L / 380);
      const yaw = Math.atan2(bx - ax, bz - az);
      for (let i = n === 0 ? 0 : 1; i <= steps; i++) {
        const x = ax + ((bx - ax) * i) / steps, z = az + ((bz - az) * i) / steps;
        if (runwayAt(x, z) || nearAirport(x, z, 600) || terrainHeight(x, z) < waterLevel(x, z) + 1) { prev = null; continue; }
        const py: Pylon = { x, z, y: terrainHeight(x, z), h: 42, yaw };
        PYLONS.push(py);
        addObstacle({ kind: 'cyl', x, z, y0: py.y - 3, y1: py.y + py.h, r: 4, hx: 0, hz: 0, yaw: 0, name: 'pylon' });
        if (prev) {
          for (const side of [-1, 0, 1]) {
            const ox = Math.cos(yaw) * side * 9, oz = -Math.sin(yaw) * side * 9;
            const top = side === 0 ? py.h + 1 : py.h - 6;
            const w: Obstacle = { kind: 'wire', x: prev.x + ox, z: prev.z + oz, y0: prev.y + top, x2: x + ox, z2: z + oz, y2: py.y + top, sag: 9, r: 1.2, y1: 0, hx: 0, hz: 0, yaw: 0, name: 'wire' };
            WIRES.push(w);
            addObstacle(w);
          }
        }
        prev = py;
      }
    }
  }
}

// ---------------------------------------------------------------- stadium
export const STADIUM = { x: -37200, z: 24600, y: 0, rx: 120, rz: 95, h: 28 };
STADIUM.y = terrainHeight(STADIUM.x, STADIUM.z);
for (let i = 0; i < 16; i++) {
  const a = (i / 16) * Math.PI * 2;
  const x = STADIUM.x + Math.cos(a) * (STADIUM.rx - 12), z = STADIUM.z + Math.sin(a) * (STADIUM.rz - 12);
  addObstacle({ kind: 'box', x, z, y0: STADIUM.y - 2, y1: STADIUM.y + STADIUM.h, hx: 14, hz: 26, yaw: -a, r: 0, name: 'stadium' });
}

// ---------------------------------------------------------------- lighthouses
export interface Lighthouse { x: number; z: number; y: number; h: number; name: string; phase: number }
export const LIGHTHOUSES: Lighthouse[] = [];
{
  const seeds: [string, number, number, number][] = [ // name, land point, direction to sea (rad, 0 = west)
    ['Gull Head', -84000, 52000, 0], ['Merrow Point', -58000, 9000, 0], ['Dune Light', -64000, 72000, 0.6], ['North Cape', -10000, -93000, Math.PI / 2], ['Eastness', 95000, 20000, Math.PI]
  ];
  seeds.forEach(([name, x0, z0, dir], k) => {
    const dx = -Math.cos(dir), dz = -Math.sin(dir);
    let x = x0, z = z0;
    for (let s = 0; s < 20000; s += 50) {
      const xx = x0 + dx * s, zz = z0 + dz * s;
      if (terrainHeight(xx, zz) < waterLevel(xx, zz) + 0.5) { x = x0 + dx * (s - 60); z = z0 + dz * (s - 60); break; }
    }
    const lh: Lighthouse = { x, z, y: terrainHeight(x, z), h: 32, name, phase: k * 1.3 };
    LIGHTHOUSES.push(lh);
    addObstacle({ kind: 'cyl', x, z, y0: lh.y - 3, y1: lh.y + lh.h, r: 4, hx: 0, hz: 0, yaw: 0, name: 'lighthouse' });
  });
}

// ---------------------------------------------------------------- hidden landmarks
export interface Landmark { id: string; x: number; z: number; y: number; kind: 'stones' | 'pyramid' | 'arch' | 'geoglyph' | 'wreck' | 'dome' }
export const LANDMARKS: Landmark[] = [];
{
  const lake = LAKES[1];
  const defs: [Landmark['id'], number, number, Landmark['kind']][] = [
    ['stoneCircle', 30500, -38000, 'stones'],
    ['pyramid', 72000, 62000, 'pyramid'],
    ['rockArch', 84000, 46000, 'arch'],
    ['geoglyph', 6000, 36000, 'geoglyph'],
    ['wreck', lake.x + lake.r * 0.35, lake.z, 'wreck'],
    ['radarDome', 8000, -86000, 'dome']
  ];
  for (const [id, x, z, kind] of defs) {
    const y = kind === 'wreck' ? waterLevel(x, z) : terrainHeight(x, z);
    LANDMARKS.push({ id, x, z, y, kind });
    if (kind === 'pyramid') addObstacle({ kind: 'box', x, z, y0: y - 2, y1: y + 40, hx: 40, hz: 40, yaw: 0, r: 0, name: 'landmark' });
    if (kind === 'arch') { addObstacle({ kind: 'box', x: x - 45, z, y0: y - 2, y1: y + 70, hx: 14, hz: 12, yaw: 0, r: 0, name: 'landmark' }); addObstacle({ kind: 'box', x: x + 45, z, y0: y - 2, y1: y + 70, hx: 14, hz: 12, yaw: 0, r: 0, name: 'landmark' }); addObstacle({ kind: 'box', x, z, y0: y + 58, y1: y + 78, hx: 60, hz: 12, yaw: 0, r: 0, name: 'landmark' }); }
    if (kind === 'dome') addObstacle({ kind: 'cyl', x, z, y0: y - 2, y1: y + 22, r: 18, hx: 0, hz: 0, yaw: 0, name: 'landmark' });
  }
}

/** Airport elevation lookup for the carrier etc. */
export function airportElev(id: string): number { return AIRPORT_GEO.find((g) => g.ap.id === id)?.elev ?? 0; }
