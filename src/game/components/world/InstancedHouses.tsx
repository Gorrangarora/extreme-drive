'use client';

import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { CuboidCollider, RigidBody } from '@react-three/rapier';
import {
  BRIDGES,
  CHUNK_SIZE,
  FOREST_LAKES,
  STUNT_RAMPS,
  TUNNELS,
  WATER_LEVEL,
  WORLD_HALF_SIZE,
  WORLD_LANDMARKS,
  getBiomeAt,
  getClosestRoad,
  getRiverCenterZ,
  getRiverHalfWidth,
  getRoadSplineCache,
  getTerrainHeight,
} from '../../world/worldMap';
import { useGameStore } from '../../engine/store';
import type { Building } from './InstancedBuildings';

export interface HouseSpec {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  rotY: number;
  wallColor: string;
  roofColor: string;
}

function hashSeed(n: number): number {
  const v = Math.sin(n * 91.3458 + 17.13) * 47453.5453;
  return v - Math.floor(v);
}

export function isBoxClearOfAllRoads(
  cx: number,
  cz: number,
  halfW: number,
  halfD: number,
  rotY = 0,
  extraRoadMargin = 2.6
): boolean {
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  const samples: Array<[number, number]> = [
    [0, 0],
    [-halfW, -halfD],
    [halfW, -halfD],
    [halfW, halfD],
    [-halfW, halfD],
    [0, -halfD],
    [0, halfD],
    [-halfW, 0],
    [halfW, 0],
  ];
  for (let i = 0; i < samples.length; i++) {
    const [lx, lz] = samples[i];
    const wx = cx + lx * cos - lz * sin;
    const wz = cz + lx * sin + lz * cos;
    const road = getClosestRoad(wx, wz, true);
    if (road && road.distance < road.width * 0.5 + extraRoadMargin) {
      return false;
    }
  }
  return true;
}

export function generateHouses(existingBuildings: Building[]): HouseSpec[] {
  const out: HouseSpec[] = [];
  const wallPalette = ['#f8fafc', '#fef3c7', '#e0f2fe', '#fce7f3', '#dcfce7', '#ffedd5', '#f1f5f9'];
  const roofPalette = ['#dc2626', '#2563eb', '#ea580c', '#15803d', '#475569', '#9333ea', '#b45309'];

  const reservedCenters = [
    { x: -210, z: -210, r: 62 }, // Civic dome
    { x: 210, z: 70, r: 58 }, // Mall
    { x: 70, z: 210, r: 52 }, // Market
    { x: -210, z: 210, r: 60 }, // Original colony
    { x: 210, z: -210, r: 62 }, // Park
    { x: 520, z: 210, r: 78 }, // Amusement park
    { x: 210, z: -336, r: 70 }, // Stunt ramp
  ];

  // Fast coarse grid hash for O(1) house-to-house spacing checks across 800+ roadside homes
  const cellMap = new Map<string, number[]>();
  const CELL = 28;

  const tryAddHouse = (x: number, z: number, rotY: number, seed: number, isCottage = false) => {
    if (Math.abs(x) > WORLD_HALF_SIZE - 85 || Math.abs(z) > WORLD_HALF_SIZE - 85) return;
    if (reservedCenters.some((rc) => Math.hypot(x - rc.x, z - rc.z) < rc.r)) return;
    if (WORLD_LANDMARKS.some((lm) => Math.hypot(x - lm.x, z - lm.z) < 32)) return;
    if (STUNT_RAMPS.some((rmp) => Math.hypot(x - rmp.x, z - rmp.z) < 46)) return;
    if (
      BRIDGES.some(
        (b) => Math.abs(x - (b.start.x + b.end.x) * 0.5) < 28 && Math.abs(z - (b.start.z + b.end.z) * 0.5) < 170
      )
    ) {
      return;
    }
    if (TUNNELS.some((t) => Math.hypot(x - (t.start.x + t.end.x) * 0.5, z - (t.start.z + t.end.z) * 0.5) < 125)) {
      return;
    }
    if (Math.abs(z - getRiverCenterZ(x)) < getRiverHalfWidth(x) + 15) return;
    if (FOREST_LAKES.some((l) => Math.hypot(x - l.x, z - l.z) < l.radius + 14)) return;

    const w = isCottage ? 9.5 + hashSeed(seed * 3) * 3.5 : 10.5 + hashSeed(seed * 3) * 4.5;
    const d = isCottage ? 8.8 + hashSeed(seed * 5) * 3.0 : 9.8 + hashSeed(seed * 5) * 4.0;
    const h = isCottage ? 4.8 + hashSeed(seed * 7) * 1.4 : 5.4 + hashSeed(seed * 7) * 2.6;

    if (!isBoxClearOfAllRoads(x, z, w * 0.5 + 2.2, d * 0.5 + 2.2, rotY, 3.2)) return;

    const padR = Math.hypot(w, d) * 0.5 + 4.5;
    if (existingBuildings.some((b) => Math.hypot(x - b.x, z - b.z) < Math.hypot(b.w, b.d) * 0.5 + padR)) {
      return;
    }

    const gx = Math.floor(x / CELL);
    const gz = Math.floor(z / CELL);
    const minSep = Math.hypot(w, d) * 0.62 + 5.5;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const bucket = cellMap.get(`${gx + dx},${gz + dz}`);
        if (!bucket) continue;
        for (const idx of bucket) {
          const hp = out[idx];
          if (Math.hypot(x - hp.x, z - hp.z) < minSep) return;
        }
      }
    }

    const yC = getTerrainHeight(x, z);
    if (yC < WATER_LEVEL + 1.3) return;
    const slopeMax = Math.max(
      Math.abs(getTerrainHeight(x + w * 0.45, z) - yC),
      Math.abs(getTerrainHeight(x - w * 0.45, z) - yC),
      Math.abs(getTerrainHeight(x, z + d * 0.45) - yC),
      Math.abs(getTerrainHeight(x, z - d * 0.45) - yC)
    );
    if (slopeMax > 1.55) return;

    const biome = getBiomeAt(x, z);
    if (biome === 'desert' && seed % 3 !== 0) return;

    const newIdx = out.length;
    out.push({
      x,
      y: yC,
      z,
      w,
      h,
      d,
      rotY,
      wallColor: wallPalette[seed % wallPalette.length],
      roofColor: biome === 'snow' ? '#475569' : roofPalette[(seed * 5) % roofPalette.length],
    });
    const ck = `${gx},${gz}`;
    const list = cellMap.get(ck);
    if (list) list.push(newIdx);
    else cellMap.set(ck, [newIdx]);
  };

  let s = 10;

  // 1. Continuous Roadside Houses lining every ground highway, countryside road, & coastal avenue
  const splines = getRoadSplineCache();
  for (const entry of splines) {
    const { seg, frames } = entry;
    if (seg.elevated || seg.kind === 'bridge' || seg.kind === 'tunnel' || seg.kind === 'drag') continue;
    const isDenseCityEdge = seg.kind === 'city' || seg.kind === 'highway';
    const frameStep = isDenseCityEdge ? 2 : 3; // every ~24m-36m along roads
    for (let fi = 0; fi < frames.length; fi += frameStep) {
      const f = frames[fi];
      for (const side of [-1, 1]) {
        s++;
        const rVal = hashSeed(s);
        // Leave occasional gaps in deep forests/deserts so clusters feel natural
        const biome = getBiomeAt(f.x, f.z);
        if (biome === 'city' && Math.abs(f.x) < 300 && Math.abs(f.z) < 300) continue; // downtown tower core
        if (biome === 'industrial' && rVal > 0.35) continue;
        if (biome === 'forest' && rVal > 0.6) continue;
        if (biome === 'snow' && rVal > 0.45) continue;

        const setback = seg.width * 0.5 + 14.5 + rVal * 5.0;
        const hx = f.x + f.rx * side * setback;
        const hz = f.z + f.rz * side * setback;
        // Front porch faces straight toward the road centerline
        const faceRot = Math.atan2(-side * f.rx, -side * f.rz);
        tryAddHouse(hx, hz, faceRot, s, biome !== 'city');

        // Second-tier backyard street house in rural/coastal/suburban villages
        if (rVal > 0.45 && (biome === 'countryside' || biome === 'coastal' || biome === 'city')) {
          s++;
          const setback2 = setback + 24 + hashSeed(s * 3) * 5;
          tryAddHouse(
            f.x + f.rx * side * setback2,
            f.z + f.rz * side * setback2,
            faceRot,
            s,
            true
          );
        }
      }
    }
  }

  // 2. Dense Suburban Residential Colonies flanking North, West, South & East City Ring
  const suburbanNeighborhoods: Array<[number, number, number]> = [
    [-210, -355, 0],
    [-70, -355, 0],
    [70, -355, 0],
    [-355, -210, Math.PI / 2],
    [-355, 210, Math.PI / 2],
    [-210, 355, Math.PI],
    [-70, 355, Math.PI],
    [70, 355, Math.PI],
    [210, 355, Math.PI],
    [355, -70, -Math.PI / 2],
    [355, 70, -Math.PI / 2],
  ];
  for (const [bx, bz, rot] of suburbanNeighborhoods) {
    for (const ox of [-36, -12, 12, 36]) {
      for (const oz of [-32, 0, 32]) {
        s++;
        tryAddHouse(bx + ox, bz + oz, rot, s);
      }
    }
  }

  // 3. East Midtown Residential & Canal District
  for (let x = 440; x <= 900; x += 48) {
    for (let z = -330; z <= 330; z += 48) {
      s++;
      tryAddHouse(
        x + (hashSeed(s * 11) - 0.5) * 10,
        z + (hashSeed(s * 13) - 0.5) * 10,
        (s % 4) * (Math.PI / 2),
        s
      );
    }
  }

  // 4. Coastal Beachfront Cottages
  for (let z = -320; z <= 1160; z += 42) {
    for (const xBase of [1335, 1425, 1525, 1665]) {
      s++;
      tryAddHouse(
        xBase + (hashSeed(s * 17) - 0.5) * 12,
        z + (hashSeed(s * 19) - 0.5) * 10,
        -Math.PI / 2,
        s,
        true
      );
    }
  }

  // 5. Sunvalley Countryside Village & Farm Cottages
  for (let x = -2280; x <= -1180; x += 56) {
    for (let z = -420; z <= 360; z += 56) {
      s++;
      tryAddHouse(
        x + (hashSeed(s * 23) - 0.5) * 16,
        z + (hashSeed(s * 29) - 0.5) * 16,
        (s % 4) * (Math.PI / 2),
        s,
        true
      );
    }
  }

  return out;
}

/**
 * Dense instanced roadside & neighborhood houses facing every road cleanly across all biomes.
 * Only 4 instanced draw calls total + active-chunk physics colliders for 100+ FPS.
 */
export function InstancedHouses({
  buildings,
  playerChunkX,
  playerChunkZ,
}: {
  buildings: Building[];
  playerChunkX: number;
  playerChunkZ: number;
}) {
  const isNight = useGameStore((s) => s.timeOfDay < 6.2 || s.timeOfDay > 18.5);
  const houses = useMemo(() => generateHouses(buildings), [buildings]);

  const wallRef = useRef<THREE.InstancedMesh>(null);
  const roofRef = useRef<THREE.InstancedMesh>(null);
  const porchRef = useRef<THREE.InstancedMesh>(null);
  const winRef = useRef<THREE.InstancedMesh>(null);

  useLayoutEffect(() => {
    const walls = wallRef.current;
    const roofs = roofRef.current;
    const porches = porchRef.current;
    const wins = winRef.current;
    if (!walls || !roofs || !porches || !wins || houses.length === 0) return;

    const dummy = new THREE.Object3D();
    const col = new THREE.Color();

    houses.forEach((h, i) => {
      dummy.position.set(h.x, h.y + h.h * 0.5, h.z);
      dummy.rotation.set(0, h.rotY, 0);
      dummy.scale.set(h.w, h.h, h.d);
      dummy.updateMatrix();
      walls.setMatrixAt(i, dummy.matrix);
      walls.setColorAt(i, col.set(h.wallColor));

      const roofDiag = Math.max(h.w, h.d) * 0.78;
      const roofH = Math.max(2.6, h.h * 0.56);
      dummy.position.set(h.x, h.y + h.h + roofH * 0.5 - 0.08, h.z);
      dummy.rotation.set(0, h.rotY + Math.PI / 4, 0);
      dummy.scale.set(roofDiag, roofH, roofDiag);
      dummy.updateMatrix();
      roofs.setMatrixAt(i, dummy.matrix);
      roofs.setColorAt(i, col.set(h.roofColor));

      dummy.position.set(h.x, h.y + 0.2, h.z);
      dummy.rotation.set(0, h.rotY, 0);
      dummy.scale.set(h.w + 2.0, 0.4, h.d + 2.2);
      dummy.updateMatrix();
      porches.setMatrixAt(i, dummy.matrix);

      dummy.position.set(h.x, h.y + h.h * 0.58, h.z);
      dummy.rotation.set(0, h.rotY, 0);
      dummy.scale.set(h.w + 0.12, h.h * 0.28, h.d + 0.12);
      dummy.updateMatrix();
      wins.setMatrixAt(i, dummy.matrix);
    });

    walls.instanceMatrix.needsUpdate = true;
    if (walls.instanceColor) walls.instanceColor.needsUpdate = true;
    roofs.instanceMatrix.needsUpdate = true;
    if (roofs.instanceColor) roofs.instanceColor.needsUpdate = true;
    porches.instanceMatrix.needsUpdate = true;
    wins.instanceMatrix.needsUpdate = true;
    walls.computeBoundingSphere();
    roofs.computeBoundingSphere();
    porches.computeBoundingSphere();
    wins.computeBoundingSphere();
  }, [houses]);

  const chunkCenterX = -WORLD_HALF_SIZE + (playerChunkX + 0.5) * CHUNK_SIZE;
  const chunkCenterZ = -WORLD_HALF_SIZE + (playerChunkZ + 0.5) * CHUNK_SIZE;

  const activeColliders = useMemo(
    () =>
      houses.filter(
        (h) => Math.abs(h.x - chunkCenterX) <= 280 && Math.abs(h.z - chunkCenterZ) <= 280
      ),
    [houses, chunkCenterX, chunkCenterZ]
  );

  if (houses.length === 0) return null;

  return (
    <>
      <RigidBody type="fixed" colliders={false}>
        {activeColliders.map((h, i) => (
          <CuboidCollider
            key={`hc-${i}`}
            position={[h.x, h.y + h.h * 0.5, h.z]}
            rotation={[0, h.rotY, 0]}
            args={[h.w * 0.5, h.h * 0.5, h.d * 0.5]}
          />
        ))}
      </RigidBody>

      <instancedMesh ref={wallRef} args={[undefined, undefined, houses.length]} receiveShadow frustumCulled>
        <boxGeometry />
        <meshStandardMaterial roughness={0.82} />
      </instancedMesh>
      <instancedMesh ref={roofRef} args={[undefined, undefined, houses.length]} receiveShadow frustumCulled>
        <coneGeometry args={[1, 1, 4]} />
        <meshStandardMaterial roughness={0.76} />
      </instancedMesh>
      <instancedMesh ref={porchRef} args={[undefined, undefined, houses.length]} receiveShadow frustumCulled>
        <boxGeometry />
        <meshStandardMaterial color="#cbd5e1" roughness={0.88} />
      </instancedMesh>
      <instancedMesh ref={winRef} args={[undefined, undefined, houses.length]} frustumCulled>
        <meshStandardMaterial
          color={isNight ? '#fde68a' : '#334155'}
          emissive={isNight ? '#f59e0b' : '#000000'}
          emissiveIntensity={isNight ? 0.95 : 0}
          roughness={0.22}
          metalness={0.6}
        />
        <boxGeometry />
      </instancedMesh>
    </>
  );
}
