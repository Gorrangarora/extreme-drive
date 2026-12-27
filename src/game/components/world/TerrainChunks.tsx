'use client';

import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { HeightfieldCollider, RigidBody } from '@react-three/rapier';
import {
  CHUNK_SIZE,
  CHUNK_GRID_COUNT,
  WORLD_HALF_SIZE,
  getBiomeAt,
  getClosestRoad,
  getTerrainHeight,
  type BiomeId,
} from '../../world/worldMap';
import { getTerrainBumpTexture, getTerrainDetailTexture } from '../../engine/textures';

// Vibrant, crisp stylized-PBR terrain palette inspired by modern city driving games
function biomeBaseColor(
  biome: BiomeId,
  height: number,
  slope: number
): [number, number, number] {
  if (biome === 'river' && height < 0.8) {
    // Light sandy riverbed gravel so clear water reveals the bottom & submerged cars
    return height < -2.2 ? [0.46, 0.48, 0.43] : [0.76, 0.71, 0.56];
  }

  if (slope > 0.36 && biome !== 'city' && biome !== 'industrial') {
    if (biome === 'desert') return [0.72, 0.44, 0.28];
    if (biome === 'snow') return [0.64, 0.72, 0.82];
    return [0.44, 0.47, 0.45];
  }

  switch (biome) {
    case 'snow':
      return height > 44 ? [0.95, 0.98, 1.0] : [0.88, 0.93, 0.98];
    case 'desert':
      return height > 22 ? [0.8, 0.5, 0.28] : [0.91, 0.74, 0.45];
    case 'coastal':
      return height < 2.6 ? [0.92, 0.84, 0.62] : [0.32, 0.68, 0.28];
    case 'forest':
      return [0.22, 0.56, 0.22];
    case 'hill':
      return height > 38 ? [0.46, 0.56, 0.36] : [0.3, 0.64, 0.26];
    case 'countryside':
      return [0.36, 0.72, 0.28];
    case 'industrial':
      return [0.48, 0.51, 0.56];
    case 'city':
      // Vibrant manicured urban park grass between roads & paved blocks (distinct from northern snow!)
      return [0.4, 0.72, 0.34];
    case 'river':
      return [0.32, 0.64, 0.28];
  }
}

interface ChunkProps {
  cx: number;
  cz: number;
  withPhysics: boolean;
  segments: number;
  detailTex: THREE.CanvasTexture;
  bumpTex: THREE.CanvasTexture;
}

function TerrainChunk({ cx, cz, withPhysics, segments, detailTex, bumpTex }: ChunkProps) {
  const centerX = -WORLD_HALF_SIZE + (cx + 0.5) * CHUNK_SIZE;
  const centerZ = -WORLD_HALF_SIZE + (cz + 0.5) * CHUNK_SIZE;

  const { geometry, heightMatrix } = useMemo(() => {
    const geo = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE, segments, segments);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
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

    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i);
      const lz = pos.getZ(i);
      const wx = centerX + lx;
      const wz = centerZ + lz;
      const y = getTerrainHeight(wx, wz);
      pos.setY(i, y);
    }

    geo.computeVertexNormals();
    const norms = geo.attributes.normal;

    for (let i = 0; i < pos.count; i++) {
      const wx = centerX + pos.getX(i);
      const wz = centerZ + pos.getZ(i);
      const y = pos.getY(i);
      const slope = 1 - norms.getY(i);

      const biome = getBiomeAt(wx, wz);
      let [r, g, b] = biomeBaseColor(biome, y, slope);

      const road = getClosestRoad(wx, wz, false);
      if (road && road.distance < road.width * 0.78) {
        const t = 1 - road.distance / (road.width * 0.78);
        const roadShade =
          road.segment.kind === 'dirt' ? [0.34, 0.25, 0.18] : [0.15, 0.16, 0.18];
        r = r + (roadShade[0] - r) * t * 0.85;
        g = g + (roadShade[1] - g) * t * 0.85;
        b = b + (roadShade[2] - b) * t * 0.85;
      }

      colors[i * 3] = r;
      colors[i * 3 + 1] = g;
      colors[i * 3 + 2] = b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return { geometry: geo, heightMatrix: hMat };
  }, [centerX, centerZ, segments, withPhysics]);

  useEffect(() => {
    return () => {
      geometry.dispose();
    };
  }, [geometry]);

  const mesh = (
    <mesh geometry={geometry} receiveShadow>
      <meshStandardMaterial
        vertexColors
        map={detailTex}
        bumpMap={bumpTex}
        bumpScale={0.45}
        roughness={0.94}
        metalness={0.02}
        polygonOffset
        polygonOffsetFactor={2}
        polygonOffsetUnits={4}
      />
    </mesh>
  );

  if (withPhysics && heightMatrix) {
    return (
      <RigidBody type="fixed" colliders={false} position={[centerX, 0, centerZ]} friction={0.85}>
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
  const detailTex = useMemo(() => getTerrainDetailTexture(), []);
  const bumpTex = useMemo(() => getTerrainBumpTexture(), []);

  const chunks = useMemo(() => {
    const list: Array<{ cx: number; cz: number; withPhysics: boolean; segments: number }> = [];
    for (let cz = 0; cz < CHUNK_GRID_COUNT; cz++) {
      for (let cx = 0; cx < CHUNK_GRID_COUNT; cx++) {
        const dx = Math.abs(cx - playerChunkX);
        const dz = Math.abs(cz - playerChunkZ);
        const dist = Math.max(dx, dz);
        if (dist > viewRadius) continue;
        const withPhysics = dist <= 1;
        const segments = dist <= 1 ? 44 : dist === 2 ? 16 : 8;
        list.push({ cx, cz, withPhysics, segments });
      }
    }
    return list;
  }, [playerChunkX, playerChunkZ, viewRadius]);

  return (
    <group>
      {chunks.map((c) => (
        <TerrainChunk
          key={`${c.cx}-${c.cz}-${c.withPhysics ? 'phys' : 'vis'}-${c.segments}`}
          cx={c.cx}
          cz={c.cz}
          withPhysics={c.withPhysics}
          segments={c.segments}
          detailTex={detailTex}
          bumpTex={bumpTex}
        />
      ))}
    </group>
  );
}
