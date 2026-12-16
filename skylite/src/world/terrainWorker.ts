// Web Worker: builds terrain node meshes off the main thread.
// Each node is a (GRID+1)² vertex grid plus skirts, with a second "coarse" height per
// vertex used by the vertex shader to geomorph into the parent level (no popping).
import { GRID, terrainHeight, terrainColor, treeDensity, waterLevel } from './terrain';
import { mulberry32 } from './noise';

export interface NodeRequest { id: number; cx: number; cz: number; size: number; trees: boolean; snowline: number }
export interface NodeResult {
  id: number;
  positions: Float32Array; normals: Float32Array; colors: Float32Array; morph: Float32Array;
  minH: number; maxH: number;
  trees: Float32Array; // x,y,z,scale,kind per tree (local to node centre)
}

const V = GRID + 1;

function build(req: NodeRequest): NodeResult {
  const { cx, cz, size } = req;
  const step = size / GRID;
  const H = new Float32Array(V * V);
  let minH = Infinity, maxH = -Infinity;
  for (let j = 0; j < V; j++) for (let i = 0; i < V; i++) {
    const h = terrainHeight(cx - size / 2 + i * step, cz - size / 2 + j * step);
    H[j * V + i] = h;
    if (h < minH) minH = h;
    if (h > maxH) maxH = h;
  }
  const skirt = 4 * GRID;
  const total = V * V + skirt + 4;
  const positions = new Float32Array(total * 3);
  const normals = new Float32Array(total * 3);
  const colors = new Float32Array(total * 3);
  const morph = new Float32Array(total * 2);
  const col = [0, 0, 0];
  const range = size * 2.5;
  // coarse height via the parent grid (step 2, same diagonal split)
  const coarseAt = (i: number, j: number): number => {
    const I = i & ~1, J = j & ~1;
    if (I === i && J === j) return H[j * V + i];
    const I1 = Math.min(I + 2, GRID), J1 = Math.min(J + 2, GRID);
    const u = (i - I) / 2, v = (j - J) / 2;
    const h00 = H[J * V + I], h10 = H[J * V + I1], h01 = H[J1 * V + I], h11 = H[J1 * V + I1];
    if (u >= v) return h00 + (h10 - h00) * u + (h11 - h10) * v;
    return h00 + (h11 - h01) * u + (h01 - h00) * v;
  };
  const e = step;
  for (let j = 0; j < V; j++) for (let i = 0; i < V; i++) {
    const k = j * V + i;
    const x = cx - size / 2 + i * step, z = cz - size / 2 + j * step;
    const h = H[k];
    positions[k * 3] = x - cx; positions[k * 3 + 1] = h; positions[k * 3 + 2] = z - cz;
    // normal by central differences (outside the grid sample the function)
    const hl = i > 0 ? H[k - 1] : terrainHeight(x - e, z);
    const hr = i < GRID ? H[k + 1] : terrainHeight(x + e, z);
    const hu = j > 0 ? H[k - V] : terrainHeight(x, z - e);
    const hd = j < GRID ? H[k + V] : terrainHeight(x, z + e);
    let nx = (hl - hr) / (2 * e), nz = (hu - hd) / (2 * e);
    const l = Math.hypot(nx, 1, nz); nx /= l; nz /= l;
    normals[k * 3] = nx; normals[k * 3 + 1] = 1 / l; normals[k * 3 + 2] = nz;
    const slope = Math.hypot(nx, nz) / (1 / l);
    terrainColor(x, z, h, slope, col, req.snowline);
    // forests darken the ground colour at distance so the transition to real trees is soft
    const td = size > 450 ? treeDensity(x, z, h, slope) : 0;
    if (td > 0) { col[0] *= 1 - 0.45 * td; col[1] *= 1 - 0.3 * td; col[2] *= 1 - 0.4 * td; }
    if (h < waterLevel(x, z)) { col[0] *= 0.6; col[1] *= 0.7; col[2] *= 0.75; }
    colors[k * 3] = col[0]; colors[k * 3 + 1] = col[1]; colors[k * 3 + 2] = col[2];
    morph[k * 2] = coarseAt(i, j) - h;
    morph[k * 2 + 1] = range;
  }
  // skirts: copy edge vertices, dropped down
  const drop = Math.max(8, size * 0.04);
  let s = V * V;
  const edge: number[] = [];
  for (let i = 0; i < V; i++) edge.push(i);                       // top row (j=0)
  for (let j = 1; j < V; j++) edge.push(j * V + GRID);            // right column
  for (let i = GRID - 1; i >= 0; i--) edge.push(GRID * V + i);    // bottom row
  for (let j = GRID - 1; j >= 1; j--) edge.push(j * V);           // left column
  for (const k of edge) {
    positions[s * 3] = positions[k * 3]; positions[s * 3 + 1] = positions[k * 3 + 1] - drop; positions[s * 3 + 2] = positions[k * 3 + 2];
    normals[s * 3] = normals[k * 3]; normals[s * 3 + 1] = normals[k * 3 + 1]; normals[s * 3 + 2] = normals[k * 3 + 2];
    colors[s * 3] = colors[k * 3]; colors[s * 3 + 1] = colors[k * 3 + 1]; colors[s * 3 + 2] = colors[k * 3 + 2];
    morph[s * 2] = morph[k * 2]; morph[s * 2 + 1] = range;
    s++;
  }
  // trees
  const trees: number[] = [];
  if (req.trees) {
    const rnd = mulberry32(((cx * 73856093) ^ (cz * 19349663)) >>> 0);
    const cell = 18;
    const n = Math.floor(size / cell);
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
      const x = cx - size / 2 + (a + rnd()) * cell, z = cz - size / 2 + (b + rnd()) * cell;
      const r1 = rnd(), r2 = rnd(), r3 = rnd();
      // quick density from the nearest grid vertex
      const gi = Math.min(GRID, Math.round((x - cx + size / 2) / step)), gj = Math.min(GRID, Math.round((z - cz + size / 2) / step));
      const k = gj * V + gi;
      const slope = Math.hypot(normals[k * 3], normals[k * 3 + 2]) / normals[k * 3 + 1];
      const h0 = H[k];
      const d = treeDensity(x, z, h0, slope);
      if (r1 > d) continue;
      const h = terrainHeight(x, z);
      const conifer = h > 600 || r2 < 0.35 ? 1 : 0;
      trees.push(x - cx, h, z - cz, 0.7 + r3 * 0.7, conifer);
    }
  }
  return { id: req.id, positions, normals, colors, morph, minH, maxH, trees: new Float32Array(trees) };
}

self.onmessage = (ev: MessageEvent<NodeRequest>) => {
  const r = build(ev.data);
  (self as unknown as Worker).postMessage(r, [r.positions.buffer, r.normals.buffer, r.colors.buffer, r.morph.buffer, r.trees.buffer]);
};
