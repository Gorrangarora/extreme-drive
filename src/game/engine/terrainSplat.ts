'use client';

import * as THREE from 'three';

export interface TerrainSplatTextures {
  grassMap: THREE.DataTexture;
  rockMap: THREE.DataTexture;
  sandMap: THREE.DataTexture;
  snowMap: THREE.DataTexture;
  rockNormalMap: THREE.DataTexture;
  detailNormalMap: THREE.DataTexture;
}

let cachedSplatTextures: TerrainSplatTextures | null = null;

function hash2(x: number, y: number, seed: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

/** Smooth periodic value noise in [0, 1] on a tileable N x N domain */
function tileNoise(x: number, y: number, period: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const x0 = ((xi % period) + period) % period;
  const y0 = ((yi % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;
  const a = hash2(x0, y0, seed);
  const b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed);
  const d = hash2(x1, y1, seed);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

function tileFbm(u: number, v: number, basePeriod: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let p = basePeriod;
  for (let i = 0; i < octaves; i++) {
    sum += amp * tileNoise(u * p, v * p, p, seed + i * 19);
    norm += amp;
    p *= 2;
    amp *= 0.5;
  }
  return sum / norm;
}

function makeTileTexture(
  data: Uint8Array,
  size: number,
  colorSpace: THREE.ColorSpace = THREE.SRGBColorSpace
): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = colorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 2;
  tex.needsUpdate = true;
  return tex;
}

export function getTerrainSplatTextures(): TerrainSplatTextures {
  if (cachedSplatTextures) return cachedSplatTextures;
  const n = 256;
  const grassData = new Uint8Array(n * n * 4);
  const rockData = new Uint8Array(n * n * 4);
  const sandData = new Uint8Array(n * n * 4);
  const snowData = new Uint8Array(n * n * 4);

  const rockHeight = new Float32Array(n * n);
  const detailHeight = new Float32Array(n * n);

  for (let y = 0; y < n; y++) {
    const v = y / n;
    for (let x = 0; x < n; x++) {
      const u = x / n;
      const idx = (y * n + x) * 4;

      // 1. Grass + Loam + Moss texture (deep natural meadow greens, avoiding washed-out mint)
      const gMacro = tileFbm(u, v, 6, 4, 11);
      const gBlade = tileFbm(u, v, 32, 2, 37);
      const gSoil = Math.max(0, 1 - gMacro * 1.45);
      const gr = Math.round(34 + gMacro * 32 + gBlade * 18 + gSoil * 16);
      const gg = Math.round(74 + gMacro * 44 + gBlade * 28);
      const gb = Math.round(28 + gMacro * 18 + gBlade * 10);
      grassData[idx] = Math.min(255, gr);
      grassData[idx + 1] = Math.min(255, gg);
      grassData[idx + 2] = Math.min(255, gb);
      grassData[idx + 3] = Math.round(198 + gBlade * 50);

      // 2. Stratified Granite/Basalt Cliff Rock
      const strataWave = Math.sin((v * 8 + tileFbm(u, v, 4, 3, 53) * 1.8) * Math.PI * 2) * 0.5 + 0.5;
      const rCracks = 1 - Math.abs(tileFbm(u, v, 10, 4, 71) * 2 - 1);
      const rGrit = tileFbm(u, v, 32, 2, 83);
      const rLum = 78 + strataWave * 48 + rCracks * 36 + rGrit * 26;
      rockHeight[y * n + x] = strataWave * 0.45 + rCracks * 0.35 + rGrit * 0.2;
      rockData[idx] = Math.min(255, Math.round(rLum * 1.02));
      rockData[idx + 1] = Math.min(255, Math.round(rLum * 0.99));
      rockData[idx + 2] = Math.min(255, Math.round(rLum * 0.94));
      rockData[idx + 3] = Math.round(205 + (1 - rCracks) * 45);

      // 3. Wind-Rippled Sand / Coastal Dune
      const ripple = Math.sin((u * 14 + tileFbm(u, v, 6, 3, 97) * 2.2) * Math.PI * 2) * 0.5 + 0.5;
      const quartz = tileFbm(u, v, 32, 2, 109);
      sandData[idx] = Math.min(255, Math.round(194 + ripple * 28 + quartz * 20));
      sandData[idx + 1] = Math.min(255, Math.round(162 + ripple * 24 + quartz * 18));
      sandData[idx + 2] = Math.min(255, Math.round(110 + ripple * 16 + quartz * 14));
      sandData[idx + 3] = Math.round(200 + ripple * 40);

      // 4. Crisp Powder Snow & Micro Ice Crust
      const sDrift = tileFbm(u, v, 8, 4, 131);
      const sGlint = hash2(x, y, 149) > 0.985 ? 255 : 0;
      const sVal = 224 + sDrift * 26;
      snowData[idx] = Math.min(255, Math.round(sVal * 0.96 + sGlint * 0.08));
      snowData[idx + 1] = Math.min(255, Math.round(sVal * 0.98 + sGlint * 0.08));
      snowData[idx + 2] = Math.min(255, Math.round(Math.min(255, sVal * 1.03)));
      snowData[idx + 3] = Math.round(110 + sDrift * 65);

      detailHeight[y * n + x] = gBlade * 0.5 + ripple * 0.25 + sDrift * 0.25;
    }
  }

  const bakeNormal = (heights: Float32Array, strength: number): THREE.DataTexture => {
    const normBytes = new Uint8Array(n * n * 4);
    const sample = (x: number, y: number) => heights[(((y % n) + n) % n) * n + (((x % n) + n) % n)];
    const v3 = new THREE.Vector3();
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const dx = (sample(x - 1, y) - sample(x + 1, y)) * strength;
        const dy = (sample(x, y - 1) - sample(x, y + 1)) * strength;
        v3.set(dx, dy, 1).normalize();
        const i = (y * n + x) * 4;
        normBytes[i] = Math.round((v3.x * 0.5 + 0.5) * 255);
        normBytes[i + 1] = Math.round((v3.y * 0.5 + 0.5) * 255);
        normBytes[i + 2] = Math.round((v3.z * 0.5 + 0.5) * 255);
        normBytes[i + 3] = 255;
      }
    }
    return makeTileTexture(normBytes, n, THREE.NoColorSpace);
  };

  const detailNormTex = bakeNormal(detailHeight, 1.8);
  detailNormTex.repeat.set(42, 42);

  cachedSplatTextures = {
    grassMap: makeTileTexture(grassData, n),
    rockMap: makeTileTexture(rockData, n),
    sandMap: makeTileTexture(sandData, n),
    snowMap: makeTileTexture(snowData, n),
    rockNormalMap: bakeNormal(rockHeight, 3.2),
    detailNormalMap: detailNormTex,
  };
  return cachedSplatTextures;
}

/**
 * Injects multi-layer PBR height/slope/biome splat mapping + triplanar cliff projection +
 * dual-scale repetition breakup into a MeshStandardMaterial so shadows, IBL, fog & N8AO work natively.
 */
export function applyTerrainSplatMaterial(
  mat: THREE.MeshStandardMaterial,
  textures: TerrainSplatTextures,
  useDetailNormals = false
): void {
  mat.userData.skipSurfaceDetail = true;
  mat.normalMap = useDetailNormals ? textures.detailNormalMap : null;
  mat.normalScale.set(0.72, 0.72);
  mat.customProgramCacheKey = () =>
    useDetailNormals ? 'extreme-drive-terrain-splat-v2-norm' : 'extreme-drive-terrain-splat-v2-fast';

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uGrassMap = { value: textures.grassMap };
    shader.uniforms.uRockMap = { value: textures.rockMap };
    shader.uniforms.uSandMap = { value: textures.sandMap };
    shader.uniforms.uSnowMap = { value: textures.snowMap };
    shader.uniforms.uRockNormal = { value: textures.rockNormalMap };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec4 aSplat0;
        attribute vec4 aSplat1;
        varying vec4 vSplat0;
        varying vec4 vSplat1;
        varying vec3 vTerrainWorldPos;
        varying vec3 vTerrainWorldNormal;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vSplat0 = aSplat0;
        vSplat1 = aSplat1;
        vTerrainWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vTerrainWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uGrassMap;
        uniform sampler2D uRockMap;
        uniform sampler2D uSandMap;
        uniform sampler2D uSnowMap;
        uniform sampler2D uRockNormal;
        varying vec4 vSplat0;
        varying vec4 vSplat1;
        varying vec3 vTerrainWorldPos;
        varying vec3 vTerrainWorldNormal;

        // Dual-frequency rotated UV lookup eliminates visible grid tiling across 5.4km
        vec4 sampleAntiTile(sampler2D tex, vec2 worldXZ, float scale1, float scale2) {
          vec2 uvA = worldXZ * scale1;
          vec2 uvB = vec2(worldXZ.x * 0.866 - worldXZ.y * 0.5, worldXZ.x * 0.5 + worldXZ.y * 0.866) * scale2;
          return texture2D(tex, uvA) * 0.62 + texture2D(tex, uvB) * 0.38;
        }

        // Triplanar sample blends XY & Z cliff planes cleanly on steep slopes
        vec4 sampleTriplanar(sampler2D tex, vec3 wp, vec3 wn, float scale) {
          vec3 w = abs(wn);
          w = pow(w, vec3(3.0));
          w /= max(w.x + w.y + w.z, 1e-4);
          return texture2D(tex, wp.zy * scale) * w.x
               + texture2D(tex, wp.xz * scale) * w.y
               + texture2D(tex, wp.xy * scale) * w.z;
        }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Normalize core splat weights first so inactive biome textures are skipped cleanly
        vec4 w0 = max(vSplat0, vec4(0.0));
        float wSum = max(w0.x + w0.y + w0.z + w0.w, 1e-4);
        w0 /= wSum;

        float mudMask = clamp(vSplat1.y, 0.0, 1.0);
        float gravelMask = clamp(vSplat1.x, 0.0, 1.0);
        float roadMask = clamp(vSplat1.w, 0.0, 1.0);

        vec3 layerAlbedo = vec3(0.0);
        float splatRough = 0.0;
        vec4 tRock = vec4(0.35, 0.36, 0.38, 0.85);

        if (w0.x > 0.005) {
          vec4 tGrass = sampleAntiTile(uGrassMap, vTerrainWorldPos.xz, 0.048, 0.013);
          layerAlbedo += tGrass.rgb * w0.x;
          splatRough += tGrass.a * w0.x;
        }
        if (w0.y > 0.005 || mudMask > 0.01 || gravelMask > 0.01) {
          tRock = sampleTriplanar(uRockMap, vTerrainWorldPos, vTerrainWorldNormal, 0.036);
          layerAlbedo += tRock.rgb * w0.y;
          splatRough += tRock.a * w0.y;
        }
        if (w0.z > 0.005) {
          vec4 tSand = sampleAntiTile(uSandMap, vTerrainWorldPos.xz, 0.055, 0.016);
          layerAlbedo += tSand.rgb * w0.z;
          splatRough += tSand.a * w0.z;
        }
        if (w0.w > 0.005) {
          vec4 tSnow = sampleAntiTile(uSnowMap, vTerrainWorldPos.xz, 0.042, 0.011);
          layerAlbedo += tSnow.rgb * w0.w;
          splatRough += tSnow.a * w0.w;
        }

        // Balanced macro biome tinting without over-exposing meadows into flat mint
        float macroTintStrength = clamp(vSplat1.z, 0.0, 1.0);
        vec3 targetMacro = mix(vec3(1.0), diffuseColor.rgb * 1.06 + vec3(0.18), macroTintStrength * 0.56);
        layerAlbedo *= targetMacro;

        // Dark moist mud & pebble shoreline band near river / lakes
        if (mudMask > 0.01) {
          vec3 mudCol = mix(tRock.rgb * 0.45, vec3(0.24, 0.19, 0.14), 0.65);
          layerAlbedo = mix(layerAlbedo, mudCol, mudMask * 0.72);
        }

        // Gravel shoulder + dark compacted roadbed beneath road splines
        if (gravelMask > 0.01) {
          vec3 gravelCol = tRock.rgb * vec3(0.84, 0.81, 0.76);
          layerAlbedo = mix(layerAlbedo, gravelCol, gravelMask * 0.68);
        }
        if (roadMask > 0.01) {
          layerAlbedo = mix(layerAlbedo, vec3(0.16, 0.17, 0.2), roadMask * 0.85);
        }

        diffuseColor.rgb = layerAlbedo;`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = clamp(splatRough * mix(1.0, 0.45, mudMask * 0.65), 0.28, 0.98);`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        float rockInfluence = clamp(w0.y * 0.95 + gravelMask * 0.35, 0.0, 1.0);
        if (rockInfluence > 0.02) {
          vec3 rockN = sampleTriplanar(uRockNormal, vTerrainWorldPos, vTerrainWorldNormal, 0.045).xyz * 2.0 - 1.0;
          vec3 viewRockN = normalize((viewMatrix * vec4(rockN.x, rockN.y * 0.35, rockN.z, 0.0)).xyz);
          normal = normalize(normal + viewRockN * rockInfluence * 0.26);
        }`
      );
  };
}
