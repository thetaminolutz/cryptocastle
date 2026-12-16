// The Skylite world: a 200 × 200 km island continent generated from a fixed seed.
// Pure functions only (no Three.js) so workers, physics and tests share exactly
// the same terrain.
//
// Frame: +X east, +Z south, +Y up. (0,0) is the centre of the map.
import { Simplex2 } from './noise';
import { AIRPORTS, type Airport, type Runway } from './airports';

export const SEED = 20260615;
export const WORLD_HALF = 102400;       // quadtree root half-size (m)
export const PLAY_HALF = 100000;        // playable area half-size
export const LEAF_SIZE = 400;           // finest terrain node size (m)
export const GRID = 32;                 // cells per node edge
export const LEAF_STEP = LEAF_SIZE / GRID; // 12.5 m: physics ground uses this grid

const N = new Simplex2(SEED);
const N2 = new Simplex2(SEED + 1);
const N3 = new Simplex2(SEED + 2);

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const smooth = (e0: number, e1: number, x: number) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

// ---------------------------------------------------------------- regions
export type Region = 'alps' | 'coast' | 'city' | 'farm' | 'desert' | 'north' | 'forest';

interface RegionDef { id: Region; x: number; z: number; r: number }
export const REGIONS: RegionDef[] = [
  { id: 'alps', x: 42000, z: -52000, r: 36000 },
  { id: 'north', x: -10000, z: -92000, r: 40000 },
  { id: 'forest', x: -42000, z: -38000, r: 30000 },
  { id: 'city', x: -40000, z: 28000, r: 13000 },
  { id: 'farm', x: 12000, z: 30000, r: 32000 },
  { id: 'desert', x: 66000, z: 58000, r: 34000 },
  { id: 'coast', x: -82000, z: 55000, r: 30000 }
];

export interface RegionWeights { alps: number; north: number; forest: number; city: number; farm: number; desert: number; coast: number }

/** Smooth region membership weights, with the borders warped by noise so they look natural. */
export function regionWeights(x: number, z: number, out: RegionWeights): RegionWeights {
  const wx = x + N2.noise(x / 18000, z / 18000) * 7000;
  const wz = z + N2.noise(x / 18000 + 40, z / 18000 - 13) * 7000;
  for (const r of REGIONS) {
    const d = Math.hypot(wx - r.x, wz - r.z) / r.r;
    out[r.id] = 1 - smooth(0.55, 1.15, d);
  }
  // the far north is snowy everywhere
  out.north = Math.max(out.north, smooth(-62000, -80000, wz));
  return out;
}

// ---------------------------------------------------------------- lakes
export interface Lake { x: number; z: number; r: number; level: number }
export const LAKES: Lake[] = [];
{
  const spots: [number, number, number][] = [
    [-47000, -30000, 2600], [-36000, -44000, 1900], [-55000, -46000, 1500], [-30000, -26000, 1200],
    [-44000, -18000, 900], [-24000, -50000, 1700], [30000, -30000, 1400], [-62000, -30000, 1100]
  ];
  for (const [x, z, r] of spots) LAKES.push({ x, z, r, level: 0 });
}

// ---------------------------------------------------------------- coastline
/** hand-placed islands: x, z, radius, peak height */
const ISLANDS: [number, number, number, number][] = [[-84000, 52000, 2600, 70], [-90000, 78000, 1800, 140], [-77000, 88000, 1400, 50]];

/** Signed "land-ness": > 0 on land side of the continental coast. */
function coastField(x: number, z: number): number {
  // west coast line + island continent edge
  const westX = -70000 + N.noise(z / 22000, 3.1) * 9000 + N.noise(z / 6000, 9.7) * 2500;
  const edge = Math.max(Math.abs(x), Math.abs(z));
  const edgeD = 96000 + N.noise(x / 15000, z / 15000) * 3500 - edge;
  return Math.min(x - westX, edgeD);
}

// ---------------------------------------------------------------- natural height
const _rw: RegionWeights = { alps: 0, north: 0, forest: 0, city: 0, farm: 0, desert: 0, coast: 0 };

/** Height before airports and lakes are carved in. */
export function naturalHeight(x: number, z: number): number {
  const w = regionWeights(x, z, _rw);
  // gentle base hills everywhere
  let h = 140 + N.fbm(x / 9000, z / 9000, 5) * 110 + N3.fbm(x / 1800, z / 1800, 3) * 14;
  // alpine ridges
  if (w.alps > 0) {
    const r = N.ridged(x / 13000, z / 13000, 6);
    const massif = 900 + N2.fbm(x / 30000, z / 30000, 2) * 300;
    const m = massif * smooth(0.2, 0.8, w.alps) + Math.pow(r, 1.6) * 3300 + N3.fbm(x / 3000, z / 3000, 4) * 160;
    h = lerp(h, 300 + m, w.alps);
  }
  // snowy north: rolling tundra and low peaks
  if (w.north > 0) h = lerp(h, 260 + N.fbm(x / 11000, z / 11000, 5) * 420 + N.ridged(x / 7000, z / 7000, 4) * 380, w.north * 0.9);
  // forest and lakes: low, hummocky
  if (w.forest > 0) h = lerp(h, 190 + N.fbm(x / 5000, z / 5000, 5) * 70, w.forest);
  // farmland: very flat, slight undulation
  if (w.farm > 0) h = lerp(h, 95 + N.fbm(x / 14000, z / 14000, 3) * 40, w.farm);
  // city: flat coastal plain
  if (w.city > 0) h = lerp(h, 26 + N.fbm(x / 6000, z / 6000, 3) * 8, w.city);
  // desert: high plateau cut by canyons with terraced walls
  if (w.desert > 0) {
    let d = 760 + N.fbm(x / 12000, z / 12000, 4) * 90;
    const c = Math.abs(N2.fbm(x / 16000, z / 16000, 3) + N3.noise(x / 4000, z / 4000) * 0.08);
    const cut = 1 - smooth(0.0, 0.11, c);
    const depth = 420 * cut;
    // terraces
    const terr = Math.floor(depth / 70) * 70 + smooth(0, 1, (depth % 70) / 70) * 70;
    d -= lerp(depth, terr, 0.55);
    h = lerp(h, d, w.desert);
  }
  // coast: islands and beaches in the south-west
  const cf = coastField(x, z);
  if (cf < 6000) {
    const sea = -45 - Math.min(-cf, 30000) * 0.004;
    let island = -1;
    if (w.coast > 0.05) {
      const isl = N.fbm(x / 9000, z / 9000, 4) - 0.22;
      if (isl > 0) island = isl * 700 * w.coast + 2;
    }
    for (const b of ISLANDS) {
      const d = Math.hypot(x - b[0], z - b[1]) / b[2];
      if (d < 1.4) island = Math.max(island, b[3] * (1 - smooth(0.6, 1.4, d + N3.noise(x / 700, z / 700) * 0.15)) + 1);
    }
    const landBlend = smooth(-600, 4500, cf);
    h = lerp(sea, h, landBlend);
    // keep a beach shelf near the waterline
    if (cf > -600 && cf < 1500) h = Math.min(h, lerp(-2, 18, smooth(-600, 1500, cf)) + Math.max(0, h - 30) * smooth(400, 1500, cf));
    if (island > 0) h = Math.max(h, sea + (island - sea) * smooth(0, 0.12, island / 950));
  }
  return h;
}

// ---------------------------------------------------------------- airports and runways
export interface AirportGeo { ap: Airport; elev: number; cos: number; sin: number }
export const AIRPORT_GEO: AirportGeo[] = AIRPORTS.map((ap) => {
  const raw = ap.elevation ?? naturalHeight(ap.x, ap.z);
  const elev = Math.max(ap.minElevation ?? 4, raw);
  const hd = (ap.runways[0].heading * Math.PI) / 180;
  return { ap, elev, cos: Math.cos(hd), sin: Math.sin(hd) };
});
for (const l of LAKES) l.level = Math.max(1, naturalHeight(l.x, l.z) - 6);

/** Runway frame: (along, across) coordinates relative to the runway centre. */
export function runwayLocal(rw: Runway, ap: Airport, x: number, z: number): [number, number] {
  const h = (rw.heading * Math.PI) / 180;
  const dx = x - (ap.x + (rw.offset?.[0] ?? 0)), dz = z - (ap.z + (rw.offset?.[1] ?? 0));
  // heading 0 = north (-Z), 90 = east (+X)
  const along = dx * Math.sin(h) - dz * Math.cos(h);
  const across = dx * Math.cos(h) + dz * Math.sin(h);
  return [along, across];
}

/** Distance outside the airport's flattened area (0 inside). */
function airportDistance(g: AirportGeo, x: number, z: number): number {
  let best = Infinity;
  for (const rw of g.ap.runways) {
    const [a, c] = runwayLocal(rw, g.ap, x, z);
    const da = Math.max(0, Math.abs(a) - rw.length / 2 - 120);
    const dc = Math.max(0, Math.abs(c) - rw.width / 2 - (g.ap.apron ?? 160));
    best = Math.min(best, Math.hypot(da, dc));
  }
  return best;
}

// ---------------------------------------------------------------- final height
export function terrainHeight(x: number, z: number): number {
  let h = naturalHeight(x, z);
  // lakes
  for (const l of LAKES) {
    const dx = x - l.x, dz = z - l.z;
    const d2 = dx * dx + dz * dz;
    const rr = l.r * 1.6;
    if (d2 > rr * rr) continue;
    const shore = l.r * (1 + N3.noise(x / 900, z / 900) * 0.22);
    const d = Math.sqrt(d2);
    const t = smooth(shore * 1.35, shore * 0.75, d);
    const bed = l.level - 3 - 14 * smooth(shore, 0, d);
    h = lerp(h, Math.min(h, bed), t);
  }
  // airports: blend natural terrain to the field elevation
  for (const g of AIRPORT_GEO) {
    if (g.ap.carrier) continue;
    const dx = x - g.ap.x, dz = z - g.ap.z;
    if (dx * dx + dz * dz > 5000 * 5000) continue;
    const d = airportDistance(g, x, z);
    const fall = g.ap.blend ?? 500;
    if (d < fall) {
      const m = 1 - smooth(0, fall, d);
      h = lerp(h, g.elev, m);
    }
  }
  return h;
}

/** Water surface level at (x,z): sea level, or a lake's level. */
export function waterLevel(x: number, z: number): number {
  for (const l of LAKES) {
    const dx = x - l.x, dz = z - l.z;
    if (dx * dx + dz * dz < (l.r * 1.7) ** 2) return l.level;
  }
  return 0;
}

// ---------------------------------------------------------------- surface material
export type GroundType = 'asphalt' | 'concrete' | 'grass' | 'dirt' | 'gravel' | 'sand' | 'snow' | 'ice' | 'water' | 'rock' | 'deck';

export interface RunwayHit { ap: Airport; rw: Runway; along: number; across: number }

export function runwayAt(x: number, z: number): RunwayHit | null {
  for (const g of AIRPORT_GEO) {
    const dx = x - g.ap.x, dz = z - g.ap.z;
    if (dx * dx + dz * dz > 4000 * 4000) continue;
    for (const rw of g.ap.runways) {
      const [a, c] = runwayLocal(rw, g.ap, x, z);
      if (Math.abs(a) <= rw.length / 2 + (rw.surface === 'asphalt' || rw.surface === 'concrete' ? 60 : 0) && Math.abs(c) <= rw.width / 2) return { ap: g.ap, rw, along: a, across: c };
    }
  }
  return null;
}

/** Is (x,z) on an airport apron / taxi surface (paved for big fields)? */
export function apronAt(x: number, z: number): Airport | null {
  for (const g of AIRPORT_GEO) {
    const dx = x - g.ap.x, dz = z - g.ap.z;
    if (dx * dx + dz * dz > 4000 * 4000) continue;
    for (const p of g.ap.paved ?? []) {
      const lx = dx - p[0], lz = dz - p[1];
      if (Math.abs(lx) < p[2] / 2 && Math.abs(lz) < p[3] / 2) return g.ap;
    }
  }
  return null;
}

/** Natural ground material (ignores runways). */
export function naturalSurface(x: number, z: number, h: number, slope: number, snowline = 2300): GroundType {
  const w = regionWeights(x, z, _rw);
  if (h < waterLevel(x, z) - 0.05) return 'water';
  if (slope > 0.75) return h > snowline + 200 ? 'snow' : 'rock';
  if (h > snowline || w.north > 0.55) return 'snow';
  if (w.desert > 0.5) return slope > 0.35 ? 'rock' : 'sand';
  if (h < 5 && coastField(x, z) < 2500) return 'sand';
  if (w.alps > 0.5 && slope > 0.45) return 'rock';
  if (w.farm > 0.5) return N3.noise(x / 450, z / 450) > 0.35 ? 'dirt' : 'grass';
  return 'grass';
}

export function regionAt(x: number, z: number): Region | 'plains' | 'ocean' {
  if (coastField(x, z) < -500 && naturalHeight(x, z) < 0) return 'ocean';
  const w = regionWeights(x, z, _rw);
  let best: Region | 'plains' = 'plains', bw = 0.35;
  for (const r of REGIONS) if (w[r.id] > bw) { bw = w[r.id]; best = r.id; }
  return best;
}

// ---------------------------------------------------------------- vertex colours
/** Albedo for terrain vertices (linear-ish sRGB 0..1). */
export function terrainColor(x: number, z: number, h: number, slope: number, out: number[], snowline = 2300): void {
  const s = naturalSurface(x, z, h, slope, snowline);
  const v = N3.noise(x / 230, z / 230) * 0.06 + N.noise(x / 37, z / 37) * 0.025;
  let r: number, g: number, b: number;
  switch (s) {
    case 'water': r = 0.18; g = 0.22; b = 0.2; break;
    case 'rock': { const t = N2.noise(x / 300, z / 300) * 0.05; r = 0.42 + t; g = 0.39 + t; b = 0.36 + t; break; }
    case 'snow': r = 0.9; g = 0.92; b = 0.95; break;
    case 'sand': {
      const w = regionWeights(x, z, _rw);
      if (w.desert > 0.4) { const band = Math.sin(h / 23) * 0.05; r = 0.72 + band; g = 0.48 + band * 0.7; b = 0.3; } else { r = 0.82; g = 0.76; b = 0.58; }
      break;
    }
    case 'dirt': r = 0.45; g = 0.36; b = 0.25; break;
    default: {
      const w = regionWeights(x, z, _rw);
      // greener in forest regions, yellower in farmland stripes, olive in hills
      const field = w.farm > 0.4 ? (Math.floor(x / 380) + Math.floor(z / 260)) % 3 : 0;
      r = 0.27 + (field === 1 ? 0.18 : 0) + w.alps * 0.04;
      g = 0.42 + (field === 2 ? 0.08 : 0) - w.forest * 0.08;
      b = 0.17 + (field === 1 ? 0.02 : 0);
      if (w.desert > 0.2) { r += 0.2 * w.desert; g += 0.03 * w.desert; b += 0.08 * w.desert; }
    }
  }
  out[0] = clamp(r + v, 0, 1); out[1] = clamp(g + v, 0, 1); out[2] = clamp(b + v * 0.7, 0, 1);
}

/** Tree density (0..1) used for instanced forests. */
export function treeDensity(x: number, z: number, h: number, slope: number): number {
  if (slope > 0.6 || h < waterLevel(x, z) + 1 || h > 2000) return 0;
  if (runwayAt(x, z) || nearAirport(x, z, 260)) return 0;
  const w = regionWeights(x, z, _rw);
  const patch = smooth(-0.1, 0.35, N2.fbm(x / 2200, z / 2200, 3));
  const base = w.forest * 0.9 + w.alps * 0.5 * (1 - smooth(1500, 1900, h)) + w.north * 0.25 + (1 - w.desert) * 0.12 * (1 - w.farm) - w.city * 0.5;
  return clamp(base * patch, 0, 1);
}

export function nearAirport(x: number, z: number, margin: number): boolean {
  for (const g of AIRPORT_GEO) {
    if (g.ap.carrier) continue;
    const dx = x - g.ap.x, dz = z - g.ap.z;
    if (dx * dx + dz * dz > 5000 * 5000) continue;
    if (airportDistance(g, x, z) < margin) return true;
  }
  return false;
}

// ---------------------------------------------------------------- leaf-grid sampling (render == physics)
/**
 * Height exactly as the finest terrain mesh renders it: the 12.5 m grid, two triangles
 * per cell split along the (i,j)→(i+1,j+1) diagonal.
 */
const cache = new Map<number, number>();
function gridH(i: number, j: number): number {
  const key = i * 100003 + j;
  let v = cache.get(key);
  if (v === undefined) {
    v = terrainHeight(i * LEAF_STEP, j * LEAF_STEP);
    if (cache.size > 20000) cache.clear();
    cache.set(key, v);
  }
  return v;
}

export function meshHeight(x: number, z: number, n?: [number, number, number]): number {
  const fx = x / LEAF_STEP, fz = z / LEAF_STEP;
  const i = Math.floor(fx), j = Math.floor(fz);
  const u = fx - i, v = fz - j;
  const h00 = gridH(i, j), h10 = gridH(i + 1, j), h01 = gridH(i, j + 1), h11 = gridH(i + 1, j + 1);
  let h: number, dhx: number, dhz: number;
  if (u >= v) { // triangle (00, 10, 11)
    h = h00 + (h10 - h00) * u + (h11 - h10) * v;
    dhx = (h10 - h00) / LEAF_STEP; dhz = (h11 - h10) / LEAF_STEP;
  } else { // triangle (00, 11, 01)
    h = h00 + (h11 - h01) * u + (h01 - h00) * v;
    dhx = (h11 - h01) / LEAF_STEP; dhz = (h01 - h00) / LEAF_STEP;
  }
  if (n) {
    const l = Math.hypot(dhx, 1, dhz);
    n[0] = -dhx / l; n[1] = 1 / l; n[2] = -dhz / l;
  }
  return h;
}

/**
 * Nearest open water to (x, z): a point with at least `clear` metres of water around it
 * along `heading` (for a take-off run). Returns null if none within `maxR`.
 */
export function findWaterSpot(x: number, z: number, maxR = 30000, clear = 900): { x: number; z: number; heading: number } | null {
  const wet = (px: number, pz: number) => terrainHeight(px, pz) < waterLevel(px, pz) - 1.5;
  for (let r = 300; r <= maxR; r += 300) {
    const n = Math.max(8, Math.round((2 * Math.PI * r) / 300));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      if (!wet(px, pz)) continue;
      // best heading with a clear run (and a margin around the boat)
      for (let k = 0; k < 12; k++) {
        const h = (k / 12) * Math.PI * 2;
        const dx = Math.sin(h), dz = -Math.cos(h);
        let ok = true;
        for (let s = -150; s <= clear && ok; s += 75) {
          if (!wet(px + dx * s, pz + dz * s)) ok = false;
          else if (!wet(px + dx * s + dz * 60, pz + dz * s - dx * 60) || !wet(px + dx * s - dz * 60, pz + dz * s + dx * 60)) ok = false;
        }
        if (ok) return { x: px, z: pz, heading: h };
      }
    }
  }
  return null;
}
