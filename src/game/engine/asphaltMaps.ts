'use client';

import * as THREE from 'three';

let cache: { normalMap: THREE.DataTexture; roughnessMap: THREE.DataTexture } | null = null;

let flake: THREE.Texture | null = null;

/** One shared paint-flake map, so repainting a car never creates new textures. */
export function getFlakeMap() {
  if (!flake) {
    flake = getAsphaltMaps().normalMap.clone();
    flake.repeat.set(40, 40);
    flake.needsUpdate = true;
  }
  return flake;
}

/** Procedural tileable micro-surface normal + roughness maps for asphalt. */
export function getAsphaltMaps() {
  if (cache) return cache;
  const n = 256;
  let seed = 873;
  const h = new Float32Array(n * n).map(() => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  });
  const at = (x: number, y: number) => h[((y + n) % n) * n + ((x + n) % n)];
  const normal = new Uint8Array(n * n * 4);
  const rough = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = (y * n + x) * 4;
      const v = new THREE.Vector3(at(x - 1, y) - at(x + 1, y), at(x, y - 1) - at(x, y + 1), 1.6).normalize();
      normal.set([(v.x * 0.5 + 0.5) * 255, (v.y * 0.5 + 0.5) * 255, (v.z * 0.5 + 0.5) * 255, 255], i);
      const r = 200 + at(x, y) * 55;
      rough.set([r, r, r, 255], i);
    }
  }
  const make = (data: Uint8Array) => {
    const t = new THREE.DataTexture(data, n, n);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(6, 5);
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = 8;
    t.needsUpdate = true;
    return t;
  };
  cache = { normalMap: make(normal), roughnessMap: make(rough) };
  return cache;
}
