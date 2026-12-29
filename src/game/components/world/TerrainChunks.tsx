'use client';

import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { HeightfieldCollider, RigidBody } from '@react-three/rapier';
import {
  CHUNK_SIZE,
  CHUNK_GRID_COUNT,
  FOREST_LAKES,
  WATER_LEVEL,
  WORLD_HALF_SIZE,
  clamp,
  getBiomeAt,
  getClosestRoad,
  getCoastlineX,
  getRiverCenterZ,
  getRiverHalfWidth,
  getTerrainHeight,
  type BiomeId,
} from '../../world/worldMap';
import { domainWarpedFbm2D } from '../../world/noise';
import { applyTerrainSplatMaterial, getTerrainSplatTextures } from '../../engine/terrainSplat';
import { useGameStore } from '../../engine/store';

function biomeMacroTint(
  biome: BiomeId,
  height: number,
  slope: number
): [number, number, number] {
  if (biome === 'river' && height < 0.8) {
    return height < -2.2 ? [0.46, 0.48, 0.43] : [0.76, 0.71, 0.56];
  }
  if (slope > 0.36 && biome !== 'city' && biome !== 'industrial') {
    if (biome === 'desert') return [0.72, 0.44, 0.28];
    if (biome === 'snow') return [0.64, 0.72, 0.82];
    return [0.44, 0.47, 0.45];
  }
  switch (biome) {
    case 'snow':
      return height > 44 ? [0.94, 0.97, 1.0] : [0.84, 0.9, 0.96];
    case 'desert':
      return height > 22 ? [0.74, 0.44, 0.24] : [0.86, 0.68, 0.4];
    case 'coastal':
      return height < 2.6 ? [0.86, 0.78, 0.55] : [0.28, 0.54, 0.22];
    case 'forest':
      return [0.18, 0.44, 0.18];
    case 'hill':
      return height > 38 ? [0.38, 0.48, 0.28] : [0.24, 0.5, 0.22];
    case 'countryside':
      return [0.3, 0.56, 0.24];
    case 'industrial':
      return [0.44, 0.47, 0.52];
    case 'city':
      return [0.28, 0.52, 0.24];
    case 'river':
      return [0.25, 0.5, 0.22];
  }
}

/**
 * Computes normalized PBR splat weights per terrain vertex:
 * splat0 = [grass, rock, sand, snow]
 * splat1 = [gravelShoulder, mudMoisture, macroTintStrength, roadBedDarken]
 */
function computeVertexSplatWeights(
  wx: number,
  wz: number,
  y: number,
  slope: number,
  biome: BiomeId
): [number, number, number, number, number, number, number, number] {
  const macroNoise = domainWarpedFbm2D(wx * 0.0045, wz * 0.0045, 0.5, 2) * 0.5 + 0.5;

  let wGrass = 0.02;
  let wRock = 0.0;
  let wSand = 0.0;
  let wSnow = 0.0;
  let wGravel = 0.0;
  let wMud = 0.0;
  let macroStrength = 0.55;
  let wRoad = 0.0;

  // Base biome dominance
  if (biome === 'snow') {
    const snowBlend = clamp((y - 24) / 14 + macroNoise * 0.25, 0, 1);
    wSnow = snowBlend;
    wRock = 1 - snowBlend;
    macroStrength = 0.28;
  } else if (biome === 'desert') {
    wSand = 0.85;
    wRock = 0.15 + macroNoise * 0.18;
    macroStrength = 0.65;
  } else if (biome === 'coastal') {
    const coastDist = getCoastlineX(wz) - wx;
    const beachBlend = clamp(1 - (coastDist - 15) / 135, 0, 1) * clamp((6.5 - y) / 4.5, 0, 1);
    wSand = beachBlend;
    wGrass = 1 - beachBlend;
    if (y < WATER_LEVEL + 0.7) wMud = clamp((WATER_LEVEL + 0.9 - y) / 1.8, 0, 1) * 0.75;
    macroStrength = 0.42;
  } else if (biome === 'industrial') {
    wGravel = 0.78;
    wRock = 0.22;
    macroStrength = 0.35;
  } else if (biome === 'city') {
    wGrass = 0.85;
    wGravel = 0.15;
    macroStrength = 0.45;
  } else {
    // forest, hill, countryside, river uplands
    wGrass = 0.78 + macroNoise * 0.16;
    wGravel = clamp((1 - macroNoise) * 0.24, 0, 0.28);
    if (biome === 'hill' && y > 36) {
      const highRock = clamp((y - 36) / 22, 0, 0.65);
      wRock += highRock;
      wGrass *= 1 - highRock * 0.7;
    }
    macroStrength = 0.52;
  }

  // Slope-driven triplanar rock/cliff blend everywhere outside urban flat zones
  if (biome !== 'city' && biome !== 'industrial') {
    const cliffFactor = clamp((slope - 0.18) / 0.28, 0, 1);
    wRock = wRock * (1 - cliffFactor) + cliffFactor * 1.15;
    wGrass *= 1 - cliffFactor * 0.9;
    wSand *= 1 - cliffFactor * 0.65;
    if (biome === 'snow') {
      wSnow *= 1 - cliffFactor * 0.72;
    }
  }

  // Altitude snowline transition across tall non-desert peaks
  if (biome !== 'desert' && y > 48) {
    const altSnow = clamp((y - 48) / 18 + (0.28 - slope) * 0.5, 0, 1);
    wSnow = Math.max(wSnow, altSnow * 0.92);
  }

  // Moist mud & riverbed pebbles around river and lakes
  const distRiver = Math.abs(wz - getRiverCenterZ(wx)) - getRiverHalfWidth(wx);
  if (distRiver < 16) {
    const damp = clamp(1 - (distRiver + 2) / 18, 0, 1);
    wMud = Math.max(wMud, damp * 0.9);
    wSand = Math.max(wSand, damp * 0.35);
    wGrass *= 1 - damp * 0.75;
  }
  for (const lake of FOREST_LAKES) {
    const dLake = Math.hypot(wx - lake.x, wz - lake.z) - lake.radius;
    if (dLake < 14) {
      const damp = clamp(1 - (dLake + 2) / 16, 0, 1);
      wMud = Math.max(wMud, damp * 0.85);
      wGrass *= 1 - damp * 0.7;
    }
  }

  // Graded gravel shoulder + dark asphalt bed underneath roads
  const road = getClosestRoad(wx, wz, false);
  if (road) {
    const halfW = road.width * 0.5;
    if (road.distance < halfW + 1.2) {
      wRoad = 1 - clamp((road.distance - halfW * 0.8) / (halfW * 0.2 + 1.2), 0, 1);
      wGravel = Math.max(wGravel, 0.55);
    } else if (road.distance < halfW + 8.5) {
      const sh = 1 - clamp((road.distance - (halfW + 1.2)) / 7.3, 0, 1);
      wGravel = Math.max(wGravel, sh * 0.92);
    }
    if (road.segment.kind === 'dirt') {
      wMud = Math.max(wMud, wRoad * 0.55);
      wRoad *= 0.35;
    }
  }

  return [wGrass, wRock, wSand, wSnow, wGravel, wMud, macroStrength, wRoad];
}

interface ChunkProps {
  cx: number;
  cz: number;
  withPhysics: boolean;
  segments: number;
  material: THREE.MeshStandardMaterial;
}

interface CachedTerrainChunk {
  geometry: THREE.BufferGeometry;
  heightMatrix: number[] | null;
}

const TERRAIN_CHUNK_CACHE = new Map<string, CachedTerrainChunk>();
const MAX_TERRAIN_CACHE = 64;

export function getVisualTerrainHeight(wx: number, wz: number, analyticalY = getTerrainHeight(wx, wz)): number {
  const rd = getClosestRoad(wx, wz, false);
  if (!rd) return analyticalY;
  const inner = rd.width * 0.5 + 5.4;
  const outer = rd.width * 0.5 + 11.2;
  if (rd.distance >= outer) return analyticalY;
  // Tuck visual terrain slightly underneath the asphalt bed & -0.16m skirt so concave curve chords never poke through road lanes
  const t = clamp((rd.distance - inner) / (outer - inner), 0, 1);
  const tuck = (1 - t * t * (3 - 2 * t)) * 0.28;
  return analyticalY - tuck;
}

function getOrBuildChunkData(
  cx: number,
  cz: number,
  centerX: number,
  centerZ: number,
  segments: number,
  withPhysics: boolean
): CachedTerrainChunk {
  const key = `${cx}:${cz}:${segments}:${withPhysics ? 1 : 0}`;
  const hit = TERRAIN_CHUNK_CACHE.get(key);
  if (hit) {
    TERRAIN_CHUNK_CACHE.delete(key);
    TERRAIN_CHUNK_CACHE.set(key, hit);
    return hit;
  }

  const geo = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE, segments, segments);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const count = pos.count;
  const colors = new Float32Array(count * 3);
  const splat0 = new Float32Array(count * 4);
  const splat1 = new Float32Array(count * 4);

  const cols = segments + 1;
  const hMat: number[] | null = withPhysics ? new Array<number>(cols * cols) : null;

  if (hMat) {
    const half = CHUNK_SIZE * 0.5;
    for (let ix = 0; ix < cols; ix++) {
      const lx = -half + (ix / segments) * CHUNK_SIZE;
      const wx = centerX + lx;
      for (let iz = 0; iz < cols; iz++) {
        const lz = -half + (iz / segments) * CHUNK_SIZE;
        const wz = centerZ + lz;
        hMat[ix * cols + iz] = getTerrainHeight(wx, wz);
      }
    }
  }

  for (let i = 0; i < count; i++) {
    const wx = centerX + pos.getX(i);
    const wz = centerZ + pos.getZ(i);
    const yH = hMat
      ? hMat[
          Math.round(((pos.getX(i) + CHUNK_SIZE * 0.5) / CHUNK_SIZE) * segments) * cols +
            Math.round(((pos.getZ(i) + CHUNK_SIZE * 0.5) / CHUNK_SIZE) * segments)
        ]
      : getTerrainHeight(wx, wz);
    pos.setY(i, getVisualTerrainHeight(wx, wz, yH));
  }

  geo.computeVertexNormals();
  const norms = geo.attributes.normal;

  for (let i = 0; i < count; i++) {
    const wx = centerX + pos.getX(i);
    const wz = centerZ + pos.getZ(i);
    const y = pos.getY(i);
    const slope = 1 - norms.getY(i);
    const biome = getBiomeAt(wx, wz);
    const [r, g, b] = biomeMacroTint(biome, y, slope);
    colors[i * 3] = r;
    colors[i * 3 + 1] = g;
    colors[i * 3 + 2] = b;

    const s = computeVertexSplatWeights(wx, wz, y, slope, biome);
    splat0[i * 4] = s[0];
    splat0[i * 4 + 1] = s[1];
    splat0[i * 4 + 2] = s[2];
    splat0[i * 4 + 3] = s[3];
    splat1[i * 4] = s[4];
    splat1[i * 4 + 1] = s[5];
    splat1[i * 4 + 2] = s[6];
    splat1[i * 4 + 3] = s[7];
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aSplat0', new THREE.BufferAttribute(splat0, 4));
  geo.setAttribute('aSplat1', new THREE.BufferAttribute(splat1, 4));
  geo.computeBoundingSphere();

  const built = { geometry: geo, heightMatrix: hMat };
  TERRAIN_CHUNK_CACHE.set(key, built);
  if (TERRAIN_CHUNK_CACHE.size > MAX_TERRAIN_CACHE) {
    const oldestKey = TERRAIN_CHUNK_CACHE.keys().next().value;
    if (oldestKey) {
      const oldest = TERRAIN_CHUNK_CACHE.get(oldestKey);
      oldest?.geometry.dispose();
      TERRAIN_CHUNK_CACHE.delete(oldestKey);
    }
  }
  return built;
}

function TerrainChunk({ cx, cz, withPhysics, segments, material }: ChunkProps) {
  const centerX = -WORLD_HALF_SIZE + (cx + 0.5) * CHUNK_SIZE;
  const centerZ = -WORLD_HALF_SIZE + (cz + 0.5) * CHUNK_SIZE;

  const { geometry, heightMatrix } = useMemo(
    () => getOrBuildChunkData(cx, cz, centerX, centerZ, segments, withPhysics),
    [cx, cz, centerX, centerZ, segments, withPhysics]
  );

  const mesh = <mesh geometry={geometry} material={material} receiveShadow />;

  if (withPhysics && heightMatrix) {
    return (
      <RigidBody
        name="terrain-chunk"
        type="fixed"
        colliders={false}
        position={[centerX, 0, centerZ]}
        friction={0.85}
      >
        <HeightfieldCollider
          args={[segments, segments, heightMatrix, { x: CHUNK_SIZE, y: 1, z: CHUNK_SIZE }]}
          friction={0.85}
        />
        {mesh}
      </RigidBody>
    );
  }

  return <group position={[centerX, 0, centerZ]}>{mesh}</group>;
}

interface TerrainChunksProps {
  playerChunkX: number;
  playerChunkZ: number;
  viewRadius: number;
}

export function TerrainChunks({ playerChunkX, playerChunkZ, viewRadius }: TerrainChunksProps) {
  const isUltra = useGameStore((s) => s.graphicsQuality === 'ULTRA');
  const terrainMaterial = useMemo(() => {
    const tex = getTerrainSplatTextures();
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.9,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: 2,
      polygonOffsetUnits: 4,
    });
    applyTerrainSplatMaterial(mat, tex, isUltra);
    return mat;
  }, [isUltra]);

  useEffect(() => {
    return () => {
      terrainMaterial.dispose();
    };
  }, [terrainMaterial]);

  // Prioritize chunks inside viewRadius ordered closest-first for progressive zero-stutter streaming
  const desiredChunks = useMemo(() => {
    const list: Array<{
      id: string;
      cx: number;
      cz: number;
      dist: number;
      withPhysics: boolean;
      segments: number;
    }> = [];
    for (let cz = 0; cz < CHUNK_GRID_COUNT; cz++) {
      for (let cx = 0; cx < CHUNK_GRID_COUNT; cx++) {
        const dx = Math.abs(cx - playerChunkX);
        const dz = Math.abs(cz - playerChunkZ);
        const dist = Math.max(dx, dz);
        if (dist > viewRadius) continue;
        const withPhysics = dist <= 1;
        const segments = dist <= 1 ? 44 : dist === 2 ? 16 : 8;
        list.push({
          id: `${cx}-${cz}-${withPhysics ? 'p' : 'v'}-${segments}`,
          cx,
          cz,
          dist,
          withPhysics,
          segments,
        });
      }
    }
    list.sort((a, b) => a.dist - b.dist);
    return list;
  }, [playerChunkX, playerChunkZ, viewRadius]);

  return (
    <group>
      {desiredChunks.map((c) => (
        <TerrainChunk
          key={c.id}
          cx={c.cx}
          cz={c.cz}
          withPhysics={c.withPhysics}
          segments={c.segments}
          material={terrainMaterial}
        />
      ))}
    </group>
  );
}
