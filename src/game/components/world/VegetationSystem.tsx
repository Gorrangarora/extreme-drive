'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { CuboidCollider, RigidBody } from '@react-three/rapier';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  BRIDGES,
  CHUNK_GRID_COUNT,
  CHUNK_SIZE,
  FOREST_LAKES,
  STUNT_RAMPS,
  TUNNELS,
  WATER_LEVEL,
  WORLD_HALF_SIZE,
  WORLD_LANDMARKS,
  clamp,
  getBiomeAt,
  getClosestRoad,
  getRiverCenterZ,
  getRiverHalfWidth,
  getRoadSplineCache,
  getTerrainHeight,
} from '../../world/worldMap';
import { generatePoissonDisk2D } from '../../world/poissonScatter';
import { useGameStore } from '../../engine/store';
import { liveTelemetry } from '../../engine/telemetry';

type TreeSpecies = 'conifer' | 'snow_conifer' | 'broadleaf' | 'blossom';

interface TreeItem {
  x: number;
  y: number;
  z: number;
  scale: number;
  rotY: number;
  species: TreeSpecies;
  tint: string;
}

interface PalmItem {
  x: number;
  y: number;
  z: number;
  scale: number;
  rotY: number;
  lean: number;
}

interface CactusItem {
  x: number;
  y: number;
  z: number;
  scale: number;
  rotY: number;
}

interface RockItem {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  rot: number;
  tint: string;
}

interface BushItem {
  x: number;
  y: number;
  z: number;
  scale: number;
  rotY: number;
  tint: string;
}

interface GrassItem {
  x: number;
  y: number;
  z: number;
  scaleXZ: number;
  scaleY: number;
  rotY: number;
  tint: string;
}

interface ChunkVegBucket {
  key: string;
  cx: number;
  cz: number;
  trees: TreeItem[];
  conifers: TreeItem[];
  snowCaps: TreeItem[];
  broadleafs: TreeItem[];
  palms: PalmItem[];
  cacti: CactusItem[];
  rocks: RockItem[];
  bushes: BushItem[];
  grass: GrassItem[];
}

const SHARED_WIND_UNIFORMS = {
  uWindTime: { value: 0 },
  uWindStrength: { value: 1 },
};

function injectVegetationWindShader(
  mat: THREE.MeshStandardMaterial,
  opts: {
    yMin: number;
    yMax: number;
    swayAmp: number;
    flutterAmp: number;
    backlight?: boolean;
  }
) {
  mat.userData.skipSurfaceDetail = true;
  mat.customProgramCacheKey = () =>
    `ed-veg-wind-${opts.yMin}-${opts.yMax}-${opts.swayAmp}-${opts.flutterAmp}-${opts.backlight ? 1 : 0}`;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = SHARED_WIND_UNIFORMS.uWindTime;
    shader.uniforms.uWindStrength = SHARED_WIND_UNIFORMS.uWindStrength;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uWindTime;
        uniform float uWindStrength;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec3 vegBase = vec3(0.0);
        #ifdef USE_INSTANCING
          vegBase = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        #else
          vegBase = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        #endif
        float hSpan = max(0.05, float(${opts.yMax.toFixed(2)}) - float(${opts.yMin.toFixed(2)}));
        float hNorm = clamp((position.y - float(${opts.yMin.toFixed(2)})) / hSpan, 0.0, 1.0);
        float bend = hNorm * hNorm;
        float gustPhase = vegBase.x * 0.052 + vegBase.z * 0.036 + uWindTime * 1.85;
        float crossPhase = vegBase.z * 0.095 - vegBase.x * 0.041 + uWindTime * 2.75;
        float gust = sin(gustPhase) * 0.65 + sin(crossPhase) * 0.35;
        float flutter = sin(uWindTime * 5.6 + vegBase.x * 1.7 + vegBase.z * 1.3 + position.y * 2.4) * float(${opts.flutterAmp.toFixed(3)}) * hNorm;
        transformed.x += (gust * float(${opts.swayAmp.toFixed(3)}) + flutter) * bend * uWindStrength;
        transformed.z += (cos(crossPhase * 0.85) * float(${(opts.swayAmp * 0.6).toFixed(3)}) + flutter * 0.7) * bend * uWindStrength;`
      );

    if (opts.backlight) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
          float leafBack = pow(max(dot(-normalize(vViewPosition), directionalLights[0].direction), 0.0), 3.6);
          reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * leafBack * 0.32;
        #endif`
      );
    }
  };
}

function buildCrossedGrassGeometry(): THREE.BufferGeometry {
  const blades: THREE.BufferGeometry[] = [];
  for (let b = 0; b < 3; b++) {
    const yaw = (b / 3) * Math.PI + (b % 2) * 0.2;
    const tilt = 0.14 + (b % 2) * 0.1;
    const offsetX = Math.cos(yaw * 2.1) * 0.22;
    const offsetZ = Math.sin(yaw * 2.1) * 0.22;
    const g = new THREE.PlaneGeometry(0.24, 1.05, 1, 2);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const py = pos.getY(i) + 0.525;
      const frac = clamp(py / 1.05, 0, 1);
      pos.setX(i, pos.getX(i) * (1 - frac * 0.8));
      pos.setY(i, py);
      pos.setZ(i, frac * frac * tilt * 0.42);
    }
    g.rotateY(yaw);
    g.translate(offsetX, 0, offsetZ);
    g.computeVertexNormals();
    blades.push(g);
  }
  const merged = mergeGeometries(blades, false);
  blades.forEach((g) => g.dispose());
  return merged ?? new THREE.PlaneGeometry(0.3, 0.9);
}

function buildPalmCrownGeometry(): THREE.BufferGeometry {
  const fronds: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 6; k++) {
    const ang = (k / 6) * Math.PI * 2;
    const g = new THREE.BoxGeometry(0.45, 0.09, 2.35, 1, 1, 3);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i) + 1.18;
      const t = clamp(z / 2.35, 0, 1);
      pos.setX(i, pos.getX(i) * (1 - t * 0.72));
      pos.setY(i, pos.getY(i) + Math.sin(t * Math.PI) * 0.45 - t * t * 0.76);
      pos.setZ(i, z);
    }
    g.rotateY(ang);
    g.translate(0, 6.75, 0);
    g.computeVertexNormals();
    fronds.push(g);
  }
  const merged = mergeGeometries(fronds, false);
  fronds.forEach((g) => g.dispose());
  return merged ?? new THREE.DodecahedronGeometry(1.5, 0);
}

function buildSaguaroGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const main = new THREE.CylinderGeometry(0.24, 0.3, 4.2, 6);
  main.translate(0, 2.1, 0);
  parts.push(main);

  const armL = new THREE.CylinderGeometry(0.16, 0.19, 1.4, 5);
  armL.rotateZ(Math.PI * 0.38);
  armL.translate(-0.55, 2.35, 0);
  parts.push(armL);

  const armLTip = new THREE.CylinderGeometry(0.15, 0.17, 1.2, 5);
  armLTip.translate(-1.02, 3.05, 0);
  parts.push(armLTip);

  const armR = new THREE.CylinderGeometry(0.15, 0.18, 1.2, 5);
  armR.rotateZ(-Math.PI * 0.4);
  armR.translate(0.5, 2.85, 0.1);
  parts.push(armR);

  const armRTip = new THREE.CylinderGeometry(0.14, 0.16, 1.0, 5);
  armRTip.translate(0.95, 3.42, 0.1);
  parts.push(armRTip);

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged ?? new THREE.CylinderGeometry(0.25, 0.3, 4, 6);
}

function quickRand(seed: number): number {
  const v = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return v - Math.floor(v);
}

function isAreaProtectedFromVeg(x: number, z: number, extraRoadClear: number, allowSidewalkStrip = false): boolean {
  if (Math.abs(x) > WORLD_HALF_SIZE - 55 || Math.abs(z) > WORLD_HALF_SIZE - 55) return true;

  // Protected city core tower blocks (allow sidewalk strip & city park only)
  if (Math.abs(x) < 425 && Math.abs(z) < 425) {
    const inCityPark = Math.hypot(x - 210, z + 210) < 38 || Math.hypot(x + 210, z + 210) < 38;
    if (!allowSidewalkStrip && !inCityPark) return true;
  }

  // Protected industrial factory & container yard
  if (x >= -1120 && x <= -430 && Math.abs(z) < 385 && !allowSidewalkStrip) return true;

  const road = getClosestRoad(x, z, true);
  if (road && road.distance < road.width * 0.5 + extraRoadClear) return true;

  if (STUNT_RAMPS.some((r) => Math.hypot(x - r.x, z - r.z) < 46)) return true;
  if (WORLD_LANDMARKS.some((lm) => Math.hypot(x - lm.x, z - lm.z) < 28)) return true;

  for (const br of BRIDGES) {
    const cx = (br.start.x + br.end.x) * 0.5;
    const cz = (br.start.z + br.end.z) * 0.5;
    if (Math.abs(x - cx) < br.width + 20 && Math.abs(z - cz) < 170) return true;
  }
  for (const tn of TUNNELS) {
    const cx = (tn.start.x + tn.end.x) * 0.5;
    const cz = (tn.start.z + tn.end.z) * 0.5;
    if (Math.hypot(x - cx, z - cz) < 130) return true;
  }

  const dRiver = Math.abs(z - getRiverCenterZ(x));
  if (dRiver < getRiverHalfWidth(x) + 10) return true;
  if (FOREST_LAKES.some((l) => Math.hypot(x - l.x, z - l.z) < l.radius + 8)) return true;

  return false;
}

const chunkBucketCache = new Map<string, ChunkVegBucket>();

const FOLIAGE_GREENS = ['#15803d', '#16a34a', '#166534', '#22c55e', '#3f6212'];
const BROADLEAF_TINTS = ['#4d7c0f', '#16a34a', '#15803d', '#65a30d', '#22c55e'];

/**
 * Generates high-density (10x+) Poisson-Disk forest, roadside avenue, palm, boulder,
 * bush, and grass scatter strictly scoped per 300m x 300m chunk and cached lazily!
 */
export function getOrCreateChunkBucket(cx: number, cz: number): ChunkVegBucket {
  const key = `${cx}-${cz}`;
  const hit = chunkBucketCache.get(key);
  if (hit) return hit;

  const bucket: ChunkVegBucket = {
    key,
    cx,
    cz,
    trees: [],
    conifers: [],
    snowCaps: [],
    broadleafs: [],
    palms: [],
    cacti: [],
    rocks: [],
    bushes: [],
    grass: [],
  };

  const minX = -WORLD_HALF_SIZE + cx * CHUNK_SIZE + 4;
  const maxX = minX + CHUNK_SIZE - 8;
  const minZ = -WORLD_HALF_SIZE + cz * CHUNK_SIZE + 4;
  const maxZ = minZ + CHUNK_SIZE - 8;
  const bounds = { minX, maxX, minZ, maxZ };
  const chunkSeed = (cx * 73856093) ^ (cz * 19349663);

  const centerBiome = getBiomeAt((minX + maxX) * 0.5, (minZ + maxZ) * 0.5);
  const isDenseWoods = centerBiome === 'forest' || centerBiome === 'hill' || centerBiome === 'snow';
  const treeSpacing = isDenseWoods ? 10.5 : centerBiome === 'desert' ? 28 : 13.5;
  const treeCap = isDenseWoods ? 220 : centerBiome === 'desert' ? 35 : 165;

  const pushTree = (x: number, z: number, seedVal: number) => {
    const y = getTerrainHeight(x, z);
    if (y < WATER_LEVEL + 1.0) return;
    const biome = getBiomeAt(x, z);

    if (biome === 'desert') {
      if (seedVal > 0.25 && y < 24) {
        bucket.cacti.push({
          x,
          y,
          z,
          scale: 0.78 + seedVal * 0.68,
          rotY: seedVal * Math.PI * 2,
        });
      }
      return;
    }

    if (biome === 'coastal' && y < 6.8) {
      bucket.palms.push({
        x,
        y,
        z,
        scale: 0.8 + seedVal * 0.45,
        rotY: seedVal * Math.PI * 2,
        lean: 0.06 + seedVal * 0.14,
      });
      return;
    }

    const scale = 0.75 + seedVal * 0.82;
    const rotY = (seedVal * 13.7) % (Math.PI * 2);

    if (biome === 'snow' || (biome === 'hill' && y > 45)) {
      const t: TreeItem = {
        x,
        y,
        z,
        scale,
        rotY,
        species: 'snow_conifer',
        tint: '#14532d',
      };
      bucket.trees.push(t);
      bucket.conifers.push(t);
      bucket.snowCaps.push(t);
    } else if (biome === 'forest' || biome === 'hill' || biome === 'river') {
      const isBroad = seedVal > 0.74 && biome !== 'hill';
      const t: TreeItem = {
        x,
        y,
        z,
        scale,
        rotY,
        species: isBroad ? 'broadleaf' : 'conifer',
        tint: FOLIAGE_GREENS[Math.floor(seedVal * FOLIAGE_GREENS.length) % FOLIAGE_GREENS.length],
      };
      bucket.trees.push(t);
      if (isBroad) bucket.broadleafs.push(t);
      else bucket.conifers.push(t);
    } else {
      const inCity = biome === 'city';
      const t: TreeItem = {
        x,
        y,
        z,
        scale: scale * (inCity ? 0.86 : 1.0),
        rotY,
        species: inCity ? 'blossom' : seedVal > 0.4 ? 'broadleaf' : 'conifer',
        tint:
          seedVal > 0.4 || inCity
            ? BROADLEAF_TINTS[Math.floor(seedVal * BROADLEAF_TINTS.length) % BROADLEAF_TINTS.length]
            : FOLIAGE_GREENS[Math.floor(seedVal * FOLIAGE_GREENS.length) % FOLIAGE_GREENS.length],
      };
      bucket.trees.push(t);
      if (t.species === 'conifer') bucket.conifers.push(t);
      else bucket.broadleafs.push(t);
    }
  };

  // 1. Dense Per-Chunk Poisson-Disk Woodland & Countryside Trees (10x+ world tree density)
  const treeSeeds = generatePoissonDisk2D(bounds, treeSpacing, {
    seed: chunkSeed ^ 0x1a2b,
    k: 16,
    maxSamples: treeCap,
    accept: (x, z) => !isAreaProtectedFromVeg(x, z, 7.2, false) && getTerrainHeight(x, z) > WATER_LEVEL + 1.1,
  });
  for (const s of treeSeeds) {
    pushTree(s.x, s.z, s.seed);
  }

  // 2. Roadside Avenue & Highway Tree Rows right outside shoulders inside this chunk!
  const splines = getRoadSplineCache();
  let roadSeedIdx = Math.abs(chunkSeed) % 1000;
  for (const entry of splines) {
    const { seg, frames } = entry;
    if (seg.elevated || seg.kind === 'bridge' || seg.kind === 'tunnel') continue;
    if (maxX < entry.minX || minX > entry.maxX || maxZ < entry.minZ || minZ > entry.maxZ) continue;

    const frameStep = seg.kind === 'city' ? 2 : 2; // every ~24m along road
    for (let fi = 0; fi < frames.length; fi += frameStep) {
      const f = frames[fi];
      if (f.x < minX - 18 || f.x > maxX + 18 || f.z < minZ - 18 || f.z > maxZ + 18) continue;
      for (const side of [-1, 1]) {
        roadSeedIdx++;
        const rVal = quickRand(roadSeedIdx);
        if (seg.kind === 'city' && rVal > 0.72) continue;
        const offset = seg.width * 0.5 + 4.8 + rVal * 2.2;
        const tx = f.x + f.rx * side * offset;
        const tz = f.z + f.rz * side * offset;
        if (tx < minX || tx >= maxX || tz < minZ || tz >= maxZ) continue;
        if (isAreaProtectedFromVeg(tx, tz, 3.6, true)) continue;
        if (bucket.trees.some((prev) => Math.hypot(prev.x - tx, prev.z - tz) < 8.5)) continue;
        pushTree(tx, tz, quickRand(roadSeedIdx * 7));
      }
    }
  }

  // 3. Coastal Beach Palms supplement
  if (centerBiome === 'coastal' || maxX > 1100) {
    const palmPts = generatePoissonDisk2D(bounds, 14, {
      seed: chunkSeed ^ 0x44f1,
      k: 12,
      maxSamples: 90,
      accept: (x, z) =>
        getBiomeAt(x, z) === 'coastal' &&
        !isAreaProtectedFromVeg(x, z, 5.2, false) &&
        getTerrainHeight(x, z) > 0.6 &&
        getTerrainHeight(x, z) < 6.4,
    });
    for (const s of palmPts) {
      if (bucket.palms.some((p) => Math.hypot(p.x - s.x, p.z - s.z) < 8)) continue;
      bucket.palms.push({
        x: s.x,
        y: getTerrainHeight(s.x, s.z),
        z: s.z,
        scale: 0.8 + s.seed * 0.45,
        rotY: s.seed * Math.PI * 2,
        lean: 0.06 + s.seed * 0.14,
      });
    }
  }

  // 4. Boulders & Granite Outcrops
  const rockPts = generatePoissonDisk2D(bounds, 36, {
    seed: chunkSeed ^ 0x77b2,
    k: 10,
    maxSamples: 22,
    accept: (x, z) => !isAreaProtectedFromVeg(x, z, 11.5, false) && getTerrainHeight(x, z) > 1.2,
  });
  for (const r of rockPts) {
    const biome = getBiomeAt(r.x, r.z);
    const y = getTerrainHeight(r.x, r.z);
    const s = 1.1 + r.seed * 2.8;
    bucket.rocks.push({
      x: r.x,
      y: y + s * 0.28,
      z: r.z,
      sx: s * (0.85 + r.seed * 0.45),
      sy: s * (0.6 + r.seed * 0.42),
      sz: s * (0.85 + (1 - r.seed) * 0.45),
      rot: r.seed * Math.PI * 2,
      tint: biome === 'desert' ? '#9a4f32' : biome === 'snow' ? '#94a3b8' : '#52525b',
    });
  }

  // 5. Understory Bushes
  const bushPts = generatePoissonDisk2D(bounds, 16, {
    seed: chunkSeed ^ 0x51c9,
    k: 10,
    maxSamples: 85,
    accept: (x, z) => {
      const bm = getBiomeAt(x, z);
      if (bm === 'snow' || bm === 'city' || bm === 'industrial') return false;
      return !isAreaProtectedFromVeg(x, z, 6.2, false) && getTerrainHeight(x, z) > 0.9;
    },
  });
  for (const b of bushPts) {
    const biome = getBiomeAt(b.x, b.z);
    bucket.bushes.push({
      x: b.x,
      y: getTerrainHeight(b.x, b.z),
      z: b.z,
      scale: 0.65 + b.seed * 0.85,
      rotY: b.seed * Math.PI * 2,
      tint: biome === 'desert' ? '#78716c' : biome === 'forest' ? '#166534' : '#3f6212',
    });
  }

  // 6. Immediate Foreground Grass Tufts (mounted only on chunk dist === 0 for high FPS)
  if (centerBiome !== 'snow' && centerBiome !== 'desert' && centerBiome !== 'industrial') {
    const grassPalette = ['#3f8f29', '#4d9b36', '#65a30d', '#347d24'];
    const grassPts = generatePoissonDisk2D(bounds, 16, {
      seed: chunkSeed ^ 0x92d4,
      k: 8,
      maxSamples: 55,
      accept: (x, z) =>
        !isAreaProtectedFromVeg(x, z, 5.2, false) &&
        getTerrainHeight(x, z) > 0.8 &&
        getTerrainHeight(x, z) < 38,
    });
    for (const g of grassPts) {
      bucket.grass.push({
        x: g.x,
        y: getTerrainHeight(g.x, g.z),
        z: g.z,
        scaleXZ: 1.15 + g.seed * 0.8,
        scaleY: 0.72 + g.seed * 0.75,
        rotY: g.seed * Math.PI * 2,
        tint: grassPalette[Math.floor(g.seed * grassPalette.length) % grassPalette.length],
      });
    }
  }

  chunkBucketCache.set(key, bucket);
  return bucket;
}

interface VegResources {
  trunkGeo: THREE.BufferGeometry;
  coneLowerGeo: THREE.BufferGeometry;
  coneUpperGeo: THREE.BufferGeometry;
  snowCapGeo: THREE.BufferGeometry;
  broadCrownGeo: THREE.BufferGeometry;
  palmTrunkGeo: THREE.BufferGeometry;
  palmCrownGeo: THREE.BufferGeometry;
  cactusGeo: THREE.BufferGeometry;
  rockGeo: THREE.BufferGeometry;
  bushGeo: THREE.BufferGeometry;
  grassGeo: THREE.BufferGeometry;

  trunkMat: THREE.MeshStandardMaterial;
  coniferMat: THREE.MeshStandardMaterial;
  snowCapMat: THREE.MeshStandardMaterial;
  broadLeafMat: THREE.MeshStandardMaterial;
  palmTrunkMat: THREE.MeshStandardMaterial;
  palmCrownMat: THREE.MeshStandardMaterial;
  cactusMat: THREE.MeshStandardMaterial;
  rockMat: THREE.MeshStandardMaterial;
  bushMat: THREE.MeshStandardMaterial;
  grassMat: THREE.MeshStandardMaterial;
}

function useSharedVegetationResources(): VegResources {
  const res = useMemo<VegResources>(() => {
    // Low-poly stylized instanced geometries render 10x forest volume effortlessly at 100+ FPS
    const trunkGeo = new THREE.CylinderGeometry(0.28, 0.5, 4.3, 5);
    const coneLowerGeo = new THREE.ConeGeometry(2.75, 4.8, 6);
    const coneUpperGeo = new THREE.ConeGeometry(2.05, 4.2, 6);
    const snowCapGeo = new THREE.ConeGeometry(1.85, 2.5, 6);
    const broadCrownGeo = new THREE.DodecahedronGeometry(2.75, 0);
    const palmTrunkGeo = new THREE.CylinderGeometry(0.18, 0.34, 7.0, 5);
    const palmCrownGeo = buildPalmCrownGeometry();
    const cactusGeo = buildSaguaroGeometry();
    const rockGeo = new THREE.DodecahedronGeometry(1, 0);
    const bushGeo = new THREE.DodecahedronGeometry(0.95, 0);
    const grassGeo = buildCrossedGrassGeometry();

    const trunkMat = new THREE.MeshStandardMaterial({ color: '#452c1e', roughness: 0.96 });
    const coniferMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.85 });
    const snowCapMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.72 });
    const broadLeafMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.82 });
    const palmTrunkMat = new THREE.MeshStandardMaterial({ color: '#8b6b45', roughness: 0.94 });
    const palmCrownMat = new THREE.MeshStandardMaterial({ color: '#2f8f46', roughness: 0.78 });
    const cactusMat = new THREE.MeshStandardMaterial({ color: '#3f7d3a', roughness: 0.86 });
    const rockMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.94 });
    const bushMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.88 });
    const grassMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.84,
      side: THREE.DoubleSide,
    });

    injectVegetationWindShader(coniferMat, {
      yMin: -2.2,
      yMax: 2.3,
      swayAmp: 0.24,
      flutterAmp: 0.04,
      backlight: true,
    });
    injectVegetationWindShader(snowCapMat, {
      yMin: -1.2,
      yMax: 1.25,
      swayAmp: 0.2,
      flutterAmp: 0.03,
    });
    injectVegetationWindShader(broadLeafMat, {
      yMin: -2.5,
      yMax: 2.7,
      swayAmp: 0.22,
      flutterAmp: 0.055,
      backlight: true,
    });
    injectVegetationWindShader(palmCrownMat, {
      yMin: 5.5,
      yMax: 7.4,
      swayAmp: 0.36,
      flutterAmp: 0.08,
      backlight: true,
    });
    injectVegetationWindShader(bushMat, {
      yMin: -0.4,
      yMax: 0.95,
      swayAmp: 0.14,
      flutterAmp: 0.045,
      backlight: true,
    });
    injectVegetationWindShader(grassMat, {
      yMin: 0.0,
      yMax: 1.05,
      swayAmp: 0.28,
      flutterAmp: 0.07,
      backlight: true,
    });

    return {
      trunkGeo,
      coneLowerGeo,
      coneUpperGeo,
      snowCapGeo,
      broadCrownGeo,
      palmTrunkGeo,
      palmCrownGeo,
      cactusGeo,
      rockGeo,
      bushGeo,
      grassGeo,
      trunkMat,
      coniferMat,
      snowCapMat,
      broadLeafMat,
      palmTrunkMat,
      palmCrownMat,
      cactusMat,
      rockMat,
      bushMat,
      grassMat,
    };
  }, []);

  useEffect(() => {
    return () => {
      Object.values(res).forEach((item) => item.dispose());
    };
  }, [res]);

  return res;
}

function InstancedVegBatch({
  matrices,
  colors,
  geometry,
  material,
  castShadow = false,
  receiveShadow = true,
}: {
  matrices: THREE.Matrix4[];
  colors?: string[];
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  castShadow?: boolean;
  receiveShadow?: boolean;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh || matrices.length === 0) return;
    const c = new THREE.Color();
    for (let i = 0; i < matrices.length; i++) {
      mesh.setMatrixAt(i, matrices[i]);
      if (colors) mesh.setColorAt(i, c.set(colors[i]));
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [matrices, colors]);

  if (matrices.length === 0) return null;
  return (
    <instancedMesh
      ref={ref}
      args={[geometry, material, matrices.length]}
      castShadow={castShadow}
      receiveShadow={receiveShadow}
      frustumCulled
    />
  );
}

function VegetationChunk({
  bucket,
  dist,
  enableGrass,
  enableBushes,
  enableShadows,
  res,
}: {
  bucket: ChunkVegBucket;
  dist: number;
  enableGrass: boolean;
  enableBushes: boolean;
  enableShadows: boolean;
  res: VegResources;
}) {
  const isPhysicsChunk = dist === 0;
  const isMid = dist <= 1;

  const built = useMemo(() => {
    const dummy = new THREE.Object3D();

    const trunkMats: THREE.Matrix4[] = [];
    const coniferLowerMats: THREE.Matrix4[] = [];
    const coniferUpperMats: THREE.Matrix4[] = [];
    const coniferCols: string[] = [];
    const snowCapMats: THREE.Matrix4[] = [];
    const broadMats: THREE.Matrix4[] = [];
    const broadCols: string[] = [];

    for (const t of bucket.trees) {
      dummy.position.set(t.x, t.y + 2.1 * t.scale, t.z);
      dummy.rotation.set(0, t.rotY, 0);
      dummy.scale.setScalar(t.scale);
      dummy.updateMatrix();
      trunkMats.push(dummy.matrix.clone());
    }
    for (const c of bucket.conifers) {
      dummy.position.set(c.x, c.y + 4.9 * c.scale, c.z);
      dummy.rotation.set(0, c.rotY, 0);
      dummy.scale.setScalar(c.scale);
      dummy.updateMatrix();
      coniferLowerMats.push(dummy.matrix.clone());

      dummy.position.set(c.x, c.y + 7.6 * c.scale, c.z);
      dummy.scale.setScalar(c.scale);
      dummy.updateMatrix();
      coniferUpperMats.push(dummy.matrix.clone());
      coniferCols.push(c.tint);
    }
    for (const sc of bucket.snowCaps) {
      dummy.position.set(sc.x, sc.y + 8.6 * sc.scale, sc.z);
      dummy.rotation.set(0, sc.rotY, 0);
      dummy.scale.setScalar(sc.scale);
      dummy.updateMatrix();
      snowCapMats.push(dummy.matrix.clone());
    }
    for (const b of bucket.broadleafs) {
      dummy.position.set(b.x, b.y + 5.6 * b.scale, b.z);
      dummy.rotation.set(0, b.rotY, 0);
      dummy.scale.set(b.scale * 1.12, b.scale * 0.9, b.scale * 1.12);
      dummy.updateMatrix();
      broadMats.push(dummy.matrix.clone());
      broadCols.push(b.tint);
    }

    const palmTrunkMats: THREE.Matrix4[] = [];
    const palmCrownMats: THREE.Matrix4[] = [];
    for (const p of bucket.palms) {
      dummy.position.set(p.x, p.y + 3.4 * p.scale, p.z);
      dummy.rotation.set(p.lean, p.rotY, 0, 'YXZ');
      dummy.scale.setScalar(p.scale);
      dummy.updateMatrix();
      palmTrunkMats.push(dummy.matrix.clone());

      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(p.lean, p.rotY, 0, 'YXZ');
      dummy.scale.setScalar(p.scale);
      dummy.updateMatrix();
      palmCrownMats.push(dummy.matrix.clone());
    }

    const cactusMats: THREE.Matrix4[] = [];
    for (const ct of bucket.cacti) {
      dummy.position.set(ct.x, ct.y, ct.z);
      dummy.rotation.set(0, ct.rotY, 0);
      dummy.scale.setScalar(ct.scale);
      dummy.updateMatrix();
      cactusMats.push(dummy.matrix.clone());
    }

    const rockMats: THREE.Matrix4[] = [];
    const rockCols: string[] = [];
    for (const r of bucket.rocks) {
      dummy.position.set(r.x, r.y, r.z);
      dummy.rotation.set(0.2, r.rot, 0.15);
      dummy.scale.set(r.sx, r.sy, r.sz);
      dummy.updateMatrix();
      rockMats.push(dummy.matrix.clone());
      rockCols.push(r.tint);
    }

    const bushMats: THREE.Matrix4[] = [];
    const bushCols: string[] = [];
    if (isMid && enableBushes) {
      for (const bs of bucket.bushes) {
        dummy.position.set(bs.x, bs.y + 0.45 * bs.scale, bs.z);
        dummy.rotation.set(0, bs.rotY, 0);
        dummy.scale.set(bs.scale * 1.15, bs.scale * 0.78, bs.scale * 1.15);
        dummy.updateMatrix();
        bushMats.push(dummy.matrix.clone());
        bushCols.push(bs.tint);
      }
    }

    const grassMats: THREE.Matrix4[] = [];
    const grassCols: string[] = [];
    if (isPhysicsChunk && enableGrass) {
      for (const g of bucket.grass) {
        dummy.position.set(g.x, g.y - 0.04, g.z);
        dummy.rotation.set(0, g.rotY, 0);
        dummy.scale.set(g.scaleXZ, g.scaleY, g.scaleXZ);
        dummy.updateMatrix();
        grassMats.push(dummy.matrix.clone());
        grassCols.push(g.tint);
      }
    }

    return {
      trunkMats,
      coniferLowerMats,
      coniferUpperMats,
      coniferCols,
      snowCapMats,
      broadMats,
      broadCols,
      palmTrunkMats,
      palmCrownMats,
      cactusMats,
      rockMats,
      rockCols,
      bushMats,
      bushCols,
      grassMats,
      grassCols,
    };
  }, [bucket, isMid, isPhysicsChunk, enableBushes, enableGrass]);

  const shadowTrees = enableShadows && isMid;

  return (
    <group>
      {/* Colliders strictly limited to player's active chunk for <0.3ms Rapier broadphase */}
      {isPhysicsChunk &&
        (bucket.trees.length > 0 || bucket.rocks.length > 0 || bucket.palms.length > 0) && (
          <RigidBody type="fixed" colliders={false}>
            {bucket.trees.map((t, i) => (
              <CuboidCollider
                key={`tc-${i}`}
                position={[t.x, t.y + 2.4 * t.scale, t.z]}
                args={[0.46 * t.scale, 2.4 * t.scale, 0.46 * t.scale]}
              />
            ))}
            {bucket.palms.map((p, i) => (
              <CuboidCollider
                key={`pc-${i}`}
                position={[p.x, p.y + 3.2 * p.scale, p.z]}
                args={[0.36 * p.scale, 3.2 * p.scale, 0.36 * p.scale]}
              />
            ))}
            {bucket.rocks.map((r, i) => (
              <CuboidCollider
                key={`rc-${i}`}
                position={[r.x, r.y, r.z]}
                args={[r.sx * 0.72, r.sy * 0.72, r.sz * 0.72]}
              />
            ))}
          </RigidBody>
        )}

      <InstancedVegBatch
        matrices={built.trunkMats}
        geometry={res.trunkGeo}
        material={res.trunkMat}
        castShadow={shadowTrees}
      />
      <InstancedVegBatch
        matrices={built.coniferLowerMats}
        colors={built.coniferCols}
        geometry={res.coneLowerGeo}
        material={res.coniferMat}
        castShadow={shadowTrees}
      />
      <InstancedVegBatch
        matrices={built.coniferUpperMats}
        colors={built.coniferCols}
        geometry={res.coneUpperGeo}
        material={res.coniferMat}
        castShadow={shadowTrees}
      />
      <InstancedVegBatch
        matrices={built.snowCapMats}
        geometry={res.snowCapGeo}
        material={res.snowCapMat}
      />
      <InstancedVegBatch
        matrices={built.broadMats}
        colors={built.broadCols}
        geometry={res.broadCrownGeo}
        material={res.broadLeafMat}
        castShadow={shadowTrees}
      />
      <InstancedVegBatch
        matrices={built.palmTrunkMats}
        geometry={res.palmTrunkGeo}
        material={res.palmTrunkMat}
        castShadow={shadowTrees}
      />
      <InstancedVegBatch
        matrices={built.palmCrownMats}
        geometry={res.palmCrownGeo}
        material={res.palmCrownMat}
        castShadow={shadowTrees}
      />
      <InstancedVegBatch
        matrices={built.cactusMats}
        geometry={res.cactusGeo}
        material={res.cactusMat}
        castShadow={shadowTrees}
      />
      <InstancedVegBatch
        matrices={built.rockMats}
        colors={built.rockCols}
        geometry={res.rockGeo}
        material={res.rockMat}
      />
      <InstancedVegBatch
        matrices={built.bushMats}
        colors={built.bushCols}
        geometry={res.bushGeo}
        material={res.bushMat}
      />
      <InstancedVegBatch
        matrices={built.grassMats}
        colors={built.grassCols}
        geometry={res.grassGeo}
        material={res.grassMat}
        receiveShadow={false}
      />
    </group>
  );
}

/**
 * 10x density Poisson-Disk & Roadside Avenue vegetation streamed per 300m chunk with GPU wind shaders.
 */
export function VegetationSystem({
  playerChunkX,
  playerChunkZ,
  viewRadius,
}: {
  playerChunkX: number;
  playerChunkZ: number;
  viewRadius: number;
}) {
  const weather = useGameStore((s) => s.weather);
  const quality = useGameStore((s) => s.graphicsQuality);
  const res = useSharedVegetationResources();

  useFrame((_, delta) => {
    const dt = useGameStore.getState().paused ? 0 : Math.min(delta, 0.05);
    SHARED_WIND_UNIFORMS.uWindTime.value += dt;
    const speedGust = 1 + clamp(liveTelemetry.speedKmh / 140, 0, 0.45);
    const weatherGust = weather === 'rain' ? 1.55 : weather === 'snow' ? 1.35 : 0.95;
    SHARED_WIND_UNIFORMS.uWindStrength.value = weatherGust * speedGust;
  });

  const activeBuckets = useMemo(() => {
    const out: Array<{ bucket: ChunkVegBucket; dist: number }> = [];
    for (let dz = -viewRadius; dz <= viewRadius; dz++) {
      for (let dx = -viewRadius; dx <= viewRadius; dx++) {
        const cx = playerChunkX + dx;
        const cz = playerChunkZ + dz;
        if (cx < 0 || cx >= CHUNK_GRID_COUNT || cz < 0 || cz >= CHUNK_GRID_COUNT) continue;
        const bucket = getOrCreateChunkBucket(cx, cz);
        out.push({ bucket, dist: Math.max(Math.abs(dx), Math.abs(dz)) });
      }
    }
    out.sort((a, b) => a.dist - b.dist);
    return out;
  }, [playerChunkX, playerChunkZ, viewRadius]);

  const [mountCap, setMountCap] = useState(12);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const pump = () => {
      setMountCap((curr) => {
        if (curr >= activeBuckets.length) return curr;
        rafRef.current = requestAnimationFrame(pump);
        return Math.min(activeBuckets.length, curr + 3);
      });
    };
    rafRef.current = requestAnimationFrame(pump);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [activeBuckets]);

  const effectiveMountCap = useMemo(() => {
    const nearCount = activeBuckets.filter((b) => b.dist <= 1).length;
    return Math.max(mountCap, nearCount + 4);
  }, [activeBuckets, mountCap]);

  const enableGrass = quality === 'HIGH' || quality === 'ULTRA';
  const enableBushes = quality !== 'LOW';
  const enableShadows = quality === 'ULTRA';

  return (
    <group>
      {activeBuckets.map(({ bucket, dist }, idx) =>
        dist <= 1 || idx < effectiveMountCap ? (
          <VegetationChunk
            key={bucket.key}
            bucket={bucket}
            dist={dist}
            enableGrass={enableGrass}
            enableBushes={enableBushes}
            enableShadows={enableShadows}
            res={res}
          />
        ) : null
      )}
    </group>
  );
}
