// Tileable cloud-coverage field shared by the cloud renderer (CPU) and the terrain
// shader (cloud shadows, GPU), so shadows fall exactly under the clouds.
export const CLOUD_S = 128;          // texels
export const CLOUD_PERIOD = 32000;   // metres per tile
export const cloudData = new Uint8Array(CLOUD_S * CLOUD_S * 4);
{
  const S = CLOUD_S;
  const rnd = (i: number, j: number, o: number) => { const h = Math.sin(((i % 1024) * 127.1 + (j % 1024) * 311.7 + o * 74.7)) * 43758.5453; return h - Math.floor(h); };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let v = 0, a = 0.55, f = 4, norm = 0;
    for (let o = 0; o < 5; o++) {
      const fx = (x / S) * f, fy = (y / S) * f;
      const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, w = fy - j;
      const su = u * u * (3 - 2 * u), sw = w * w * (3 - 2 * w);
      const m = f;
      const n00 = rnd(i % m, j % m, o), n10 = rnd((i + 1) % m, j % m, o), n01 = rnd(i % m, (j + 1) % m, o), n11 = rnd((i + 1) % m, (j + 1) % m, o);
      v += a * (n00 * (1 - su) * (1 - sw) + n10 * su * (1 - sw) + n01 * (1 - su) * sw + n11 * su * sw);
      norm += a; a *= 0.5; f *= 2;
    }
    v /= norm;
    const g = Math.round(Math.min(1, Math.max(0, (v - 0.2) / 0.6)) * 255);
    const k = (y * S + x) * 4;
    cloudData[k] = g; cloudData[k + 1] = g; cloudData[k + 2] = g; cloudData[k + 3] = 255;
  }
}

/** Coverage value 0..1 at world (x,z), bilinear, wrapping (matches GPU sampling). */
export function cloudValue(x: number, z: number): number {
  const S = CLOUD_S;
  const fx = (x / CLOUD_PERIOD) * S - 0.5, fy = (z / CLOUD_PERIOD) * S - 0.5;
  const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, w = fy - j;
  const at = (a: number, b: number) => cloudData[((((b % S) + S) % S) * S + (((a % S) + S) % S)) * 4] / 255;
  return at(i, j) * (1 - u) * (1 - w) + at(i + 1, j) * u * (1 - w) + at(i, j + 1) * (1 - u) * w + at(i + 1, j + 1) * u * w;
}

/** Is there cloud at (x,z) for a given coverage 0..1? Returns density 0..1. */
export function cloudDensity(x: number, z: number, coverage: number): number {
  const v = cloudValue(x, z);
  const th = 1 - coverage;
  return Math.max(0, Math.min(1, (v - th) / 0.18));
}
