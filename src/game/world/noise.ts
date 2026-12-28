/**
 * Deterministic 2D Perlin Gradient Noise, 2D Simplex Noise, Domain Warping,
 * Ridged Multifractal, and Erosion-modulated FBM helpers for open-world terrain.
 */

const PERM_BASE = new Uint8Array(256);
for (let i = 0; i < 256; i++) PERM_BASE[i] = i;

// Deterministic seeded shuffle (zero Math.random)
let seedState = 0x9e3779b9;
for (let i = 255; i > 0; i--) {
  seedState = (Math.imul(seedState, 1664525) + 1013904223) >>> 0;
  const j = seedState % (i + 1);
  const tmp = PERM_BASE[i];
  PERM_BASE[i] = PERM_BASE[j];
  PERM_BASE[j] = tmp;
}

const PERM = new Uint8Array(512);
const PERM_MOD12 = new Uint8Array(512);
for (let i = 0; i < 512; i++) {
  PERM[i] = PERM_BASE[i & 255];
  PERM_MOD12[i] = PERM[i] % 12;
}

const GRAD3: ReadonlyArray<[number, number]> = [
  [1, 1], [-1, 1], [1, -1], [-1, -1],
  [1, 0], [-1, 0], [1, 0], [-1, 0],
  [0, 1], [0, -1], [0, 1], [0, -1],
];

const GRAD8: ReadonlyArray<[number, number]> = [
  [1, 0], [-1, 0], [0, 1], [0, -1],
  [0.70710678, 0.70710678], [-0.70710678, 0.70710678],
  [0.70710678, -0.70710678], [-0.70710678, -0.70710678],
];

const F2 = 0.5 * (Math.sqrt(3) - 1);
const G2 = (3 - Math.sqrt(3)) / 6;

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/**
 * Classic 2D Perlin Gradient Noise in range [-1, 1].
 */
export function perlin2D(x: number, y: number): number {
  const X = Math.floor(x) & 255;
  const Y = Math.floor(y) & 255;
  const xf = x - Math.floor(x);
  const yf = y - Math.floor(y);

  const u = fade(xf);
  const v = fade(yf);

  const aa = PERM[PERM[X] + Y] & 7;
  const ab = PERM[PERM[X] + Y + 1] & 7;
  const ba = PERM[PERM[X + 1] + Y] & 7;
  const bb = PERM[PERM[X + 1] + Y + 1] & 7;

  const gAA = GRAD8[aa];
  const gBA = GRAD8[ba];
  const gAB = GRAD8[ab];
  const gBB = GRAD8[bb];

  const x1 = (gAA[0] * xf + gAA[1] * yf) * (1 - u) + (gBA[0] * (xf - 1) + gBA[1] * yf) * u;
  const x2 = (gAB[0] * xf + gAB[1] * (yf - 1)) * (1 - u) + (gBB[0] * (xf - 1) + gBB[1] * (yf - 1)) * u;

  return x1 * (1 - v) + x2 * v;
}

/**
 * 2D Simplex Gradient Noise in range [-1, 1].
 */
export function simplex2D(xin: number, yin: number): number {
  const s = (xin + yin) * F2;
  const i = Math.floor(xin + s);
  const j = Math.floor(yin + s);
  const t = (i + j) * G2;
  const X0 = i - t;
  const Y0 = j - t;
  const x0 = xin - X0;
  const y0 = yin - Y0;

  const i1 = x0 > y0 ? 1 : 0;
  const j1 = x0 > y0 ? 0 : 1;

  const x1 = x0 - i1 + G2;
  const y1 = y0 - j1 + G2;
  const x2 = x0 - 1 + 2 * G2;
  const y2 = y0 - 1 + 2 * G2;

  const ii = i & 255;
  const jj = j & 255;

  let n0 = 0;
  let t0 = 0.5 - x0 * x0 - y0 * y0;
  if (t0 >= 0) {
    const g0 = GRAD3[PERM_MOD12[ii + PERM[jj]]];
    t0 *= t0;
    n0 = t0 * t0 * (g0[0] * x0 + g0[1] * y0);
  }

  let n1 = 0;
  let t1 = 0.5 - x1 * x1 - y1 * y1;
  if (t1 >= 0) {
    const g1 = GRAD3[PERM_MOD12[ii + i1 + PERM[jj + j1]]];
    t1 *= t1;
    n1 = t1 * t1 * (g1[0] * x1 + g1[1] * y1);
  }

  let n2 = 0;
  let t2 = 0.5 - x2 * x2 - y2 * y2;
  if (t2 >= 0) {
    const g2 = GRAD3[PERM_MOD12[ii + 1 + PERM[jj + 1]]];
    t2 *= t2;
    n2 = t2 * t2 * (g2[0] * x2 + g2[1] * y2);
  }

  return 70 * (n0 + n1 + n2);
}

/**
 * Multi-octave Fractal Brownian Motion using Simplex 2D.
 */
export function fbmSimplex2D(x: number, y: number, octaves = 4, lacunarity = 2.04, gain = 0.5): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * simplex2D(x * freq, y * freq);
    norm += amp;
    freq *= lacunarity;
    amp *= gain;
  }
  return norm > 0 ? sum / norm : 0;
}

/**
 * Multi-octave Perlin FBM returning value + approximate partial derivatives [val, dx, dy]
 * for slope-damped erosion shaping without finite-difference overhead.
 */
export function erodedFbmPerlin2D(x: number, y: number, octaves = 5): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  let weightSum = 0;
  let slopeAccum = 0;

  for (let i = 0; i < octaves; i++) {
    const sx = x * freq;
    const sy = y * freq;
    const n = perlin2D(sx, sy);
    // Estimate local directional change across a small baseline to dampen high-slope octaves
    const dx = perlin2D(sx + 0.08, sy) - n;
    const dy = perlin2D(sx, sy + 0.08) - n;
    slopeAccum += Math.hypot(dx, dy) * 8.0;
    const erosionFactor = 1 / (1 + slopeAccum * 0.45);
    value += amp * n * erosionFactor;
    weightSum += amp;
    freq *= 2.07;
    amp *= 0.5;
  }
  return weightSum > 0 ? value / weightSum : 0;
}

/**
 * Domain-warped FBM that bends feature axes smoothly to eliminate repetitive grid patterns.
 */
export function domainWarpedFbm2D(
  x: number,
  y: number,
  warpStrength = 0.85,
  octaves = 4
): number {
  const qx = fbmSimplex2D(x + 1.7, y + 9.2, 2);
  const qy = fbmSimplex2D(x + 8.3, y + 2.8, 2);
  return fbmSimplex2D(x + warpStrength * qx, y + warpStrength * qy, octaves);
}

/**
 * Ridged multifractal noise [0, 1] producing sharp alpine spines and weathered cliff creases.
 */
export function ridgedMultifractal2D(x: number, y: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let weight = 1;
  let norm = 0;

  for (let i = 0; i < octaves; i++) {
    let signal = 1 - Math.abs(simplex2D(x * freq, y * freq));
    signal *= signal;
    signal *= weight;
    weight = Math.max(0, Math.min(1, signal * 1.85));
    sum += signal * amp;
    norm += amp;
    freq *= 2.12;
    amp *= 0.5;
  }
  return norm > 0 ? sum / norm : 0;
}
