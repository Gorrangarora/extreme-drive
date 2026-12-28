/**
 * Bridson's Fast Poisson-Disk Sampling (2D) for natural, non-overlapping vegetation
 * and prop placement with variable species exclusion checks and deterministic seeding.
 */

export interface PoissonSample {
  x: number;
  z: number;
  seed: number;
}

export interface PoissonBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

function createMulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates well-spaced 2D points inside `bounds` separated by at least `radius` meters,
 * filtered via optional `accept(x, z)` callback (road clearances, slopes, water, buildings).
 */
export function generatePoissonDisk2D(
  bounds: PoissonBounds,
  radius: number,
  options?: {
    seed?: number;
    k?: number;
    maxSamples?: number;
    accept?: (x: number, z: number) => boolean;
  }
): PoissonSample[] {
  const rng = createMulberry32(options?.seed ?? 1337);
  const k = options?.k ?? 22;
  const maxSamples = options?.maxSamples ?? 5000;
  const accept = options?.accept;

  const width = Math.max(1, bounds.maxX - bounds.minX);
  const height = Math.max(1, bounds.maxZ - bounds.minZ);
  const cellSize = radius / Math.SQRT2;
  const gridW = Math.max(1, Math.ceil(width / cellSize));
  const gridH = Math.max(1, Math.ceil(height / cellSize));
  const grid = new Int32Array(gridW * gridH).fill(-1);

  const samples: PoissonSample[] = [];
  const active: number[] = [];
  const radiusSq = radius * radius;

  const fitsPoisson = (px: number, pz: number): boolean => {
    if (px < bounds.minX || px >= bounds.maxX || pz < bounds.minZ || pz >= bounds.maxZ) {
      return false;
    }
    const gx = Math.floor((px - bounds.minX) / cellSize);
    const gz = Math.floor((pz - bounds.minZ) / cellSize);
    const x0 = Math.max(0, gx - 2);
    const x1 = Math.min(gridW - 1, gx + 2);
    const z0 = Math.max(0, gz - 2);
    const z1 = Math.min(gridH - 1, gz + 2);

    for (let j = z0; j <= z1; j++) {
      const rowOffset = j * gridW;
      for (let i = x0; i <= x1; i++) {
        const sIdx = grid[rowOffset + i];
        if (sIdx === -1) continue;
        const s = samples[sIdx];
        const dx = px - s.x;
        const dz = pz - s.z;
        if (dx * dx + dz * dz < radiusSq) return false;
      }
    }
    return true;
  };

  const insertSample = (px: number, pz: number) => {
    const gx = Math.floor((px - bounds.minX) / cellSize);
    const gz = Math.floor((pz - bounds.minZ) / cellSize);
    const idx = samples.length;
    samples.push({ x: px, z: pz, seed: rng() });
    grid[gz * gridW + gx] = idx;
    active.push(idx);
  };

  // Multi-seed across broad worlds so disconnected clear zones all receive balanced seeds
  const seedCellsX = Math.min(12, Math.max(2, Math.floor(width / (radius * 4))));
  const seedCellsZ = Math.min(12, Math.max(2, Math.floor(height / (radius * 4))));
  for (let sz = 0; sz < seedCellsZ && samples.length < maxSamples; sz++) {
    for (let sx = 0; sx < seedCellsX && samples.length < maxSamples; sx++) {
      const px = bounds.minX + ((sx + rng()) / seedCellsX) * width;
      const pz = bounds.minZ + ((sz + rng()) / seedCellsZ) * height;
      if (fitsPoisson(px, pz)) {
        insertSample(px, pz);
      }
    }
  }

  while (active.length > 0 && samples.length < maxSamples) {
    const aPick = Math.floor(rng() * active.length);
    const center = samples[active[aPick]];
    let found = false;

    for (let attempt = 0; attempt < k; attempt++) {
      const angle = rng() * Math.PI * 2;
      const r = radius * (1 + rng());
      const px = center.x + Math.cos(angle) * r;
      const pz = center.z + Math.sin(angle) * r;
      if (fitsPoisson(px, pz)) {
        insertSample(px, pz);
        found = true;
        break;
      }
    }

    if (!found) {
      active[aPick] = active[active.length - 1];
      active.pop();
    }
  }

  if (!accept) return samples;
  return samples.filter((s) => accept(s.x, s.z));
}
