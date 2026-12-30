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

export type HouseKind = 'cottage' | 'modern_villa' | 'townhouse' | 'chalet';

export interface HouseSpec {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  rotY: number;
  kind: HouseKind;
  wallColor: string;
  trimColor: string;
  roofColor: string;
  hasRoad?: boolean;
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
  const wallPalette = ['#f8fafc', '#fef3c7', '#e0f2fe', '#fce7f3', '#dcfce7', '#ffedd5', '#f1f5f9', '#fed7aa'];
  const roofPalette = ['#b91c1c', '#2563eb', '#c2410c', '#15803d', '#334155', '#7e22ce', '#92400e'];
  const chaletWalls = ['#78350f', '#92400e', '#5c4033', '#d6d3d1'];

  const reservedCenters = [
    { x: -210, z: -210, r: 62 },
    { x: 210, z: 70, r: 58 },
    { x: 70, z: 210, r: 52 },
    { x: -210, z: 210, r: 60 },
    { x: 210, z: -210, r: 62 },
    { x: 520, z: 210, r: 78 },
    { x: 210, z: -336, r: 70 },
  ];

  const cellMap = new Map<string, number[]>();
  const CELL = 28;

  const tryAddHouse = (x: number, z: number, rotY: number, seed: number, isRural = false) => {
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

    const biome = getBiomeAt(x, z);
    if (biome === 'desert' && seed % 3 !== 0) return;

    let kind: HouseKind = 'cottage';
    if (biome === 'snow' || biome === 'hill' || (biome === 'forest' && seed % 2 === 0)) {
      kind = 'chalet';
    } else if (seed % 4 === 1) {
      kind = 'modern_villa';
    } else if (!isRural && seed % 4 === 2) {
      kind = 'townhouse';
    }

    const w =
      kind === 'modern_villa'
        ? 12.2 + hashSeed(seed * 3) * 4.0
        : kind === 'townhouse'
          ? 8.8 + hashSeed(seed * 3) * 2.8
          : 9.8 + hashSeed(seed * 3) * 3.8;
    const d =
      kind === 'modern_villa'
        ? 10.6 + hashSeed(seed * 5) * 3.4
        : 8.8 + hashSeed(seed * 5) * 3.4;
    const h =
      kind === 'townhouse'
        ? 7.8 + hashSeed(seed * 7) * 3.2
        : kind === 'modern_villa'
          ? 4.6 + hashSeed(seed * 7) * 1.6
          : kind === 'chalet'
            ? 5.2 + hashSeed(seed * 7) * 2.0
            : 4.8 + hashSeed(seed * 7) * 1.6;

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
          if (Math.hypot(x - hp.x, z - hp.z) < minSep * 1.3) return;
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

    const newIdx = out.length;
    out.push({
      x,
      y: yC,
      z,
      w,
      h,
      d,
      rotY,
      kind,
      wallColor:
        kind === 'chalet'
          ? chaletWalls[seed % chaletWalls.length]
          : kind === 'modern_villa'
            ? '#f8fafc'
            : wallPalette[seed % wallPalette.length],
      trimColor:
        kind === 'modern_villa'
          ? '#a16207'
          : kind === 'chalet'
            ? '#451a03'
            : '#cbd5e1',
      roofColor:
        biome === 'snow'
          ? '#e2e8f0'
          : kind === 'townhouse'
            ? '#334155'
            : roofPalette[(seed * 5) % roofPalette.length],
    });
    const ck = `${gx},${gz}`;
    const list = cellMap.get(ck);
    if (list) list.push(newIdx);
    else cellMap.set(ck, [newIdx]);
  };

  let s = 10;

  // 1. Continuous Diverse Roadside Houses lining highways, country avenues, & coastal lanes
  const splines = getRoadSplineCache();
  for (const entry of splines) {
    const { seg, frames } = entry;
    if (seg.elevated || seg.kind === 'bridge' || seg.kind === 'tunnel' || seg.kind === 'drag') continue;
    const isDenseCityEdge = seg.kind === 'city' || seg.kind === 'highway';
    const frameStep = isDenseCityEdge ? 2 : 3;
    for (let fi = 0; fi < frames.length; fi += frameStep) {
      const f = frames[fi];
      for (const side of [-1, 1]) {
        s++;
        const rVal = hashSeed(s);
        const biome = getBiomeAt(f.x, f.z);
        if (biome === 'city' && Math.abs(f.x) < 300 && Math.abs(f.z) < 300) continue;
        if (biome === 'industrial' && rVal > 0.35) continue;
        if (biome === 'forest' && rVal > 0.6) continue;

        const setback = seg.width * 0.5 + 14.5 + rVal * 5.0;
        const hx = f.x + f.rx * side * setback;
        const hz = f.z + f.rz * side * setback;
        const faceRot = Math.atan2(-side * f.rx, -side * f.rz);
        tryAddHouse(hx, hz, faceRot, s, biome !== 'city');

        if (rVal > 0.45 && (biome === 'countryside' || biome === 'coastal' || biome === 'city')) {
          s++;
          const setback2 = setback + 24 + hashSeed(s * 3) * 5;
          tryAddHouse(f.x + f.rx * side * setback2, f.z + f.rz * side * setback2, faceRot, s, true);
        }
      }
    }
  }

  // 2. Dense Suburban Colonies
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

  // 4. Coastal Beachfront Villas & Cottages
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

  // 5. Countryside Village & Farm Cottages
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

  // 6. Frostpeak Alpine Snow Village Chalets (snow-blanketed roofs!)
  const snowClusters: Array<[number, number]> = [
    [-190, -1355],
    [-105, -1365],
    [-25, -1355],
    [70, -1415],
    [135, -1425],
    [235, -1425],
    [520, -1580],
    [-340, -1620],
  ];
  for (const [cx, cz] of snowClusters) {
    for (const [ox, oz] of [
      [-18, -14],
      [18, -14],
      [-18, 14],
      [18, 14],
    ]) {
      s++;
      tryAddHouse(cx + ox, cz + oz, ((s % 4) * Math.PI) / 2, s, true);
    }
  }

  // Turn each house to face the nearest road; only those get a driveway
  return out.map((h) => {
    let best = Infinity;
    let rotY = h.rotY;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      for (const r of [8, 14, 22]) {
        const road = getClosestRoad(h.x + Math.sin(a) * r, h.z + Math.cos(a) * r, true);
        if (road && road.distance < road.width / 2 + 3 && r < best) {
          best = r;
          rotY = a;
        }
      }
    }
    return { ...h, rotY, hasRoad: best < Infinity };
  });
}

interface HBox {
  m: THREE.Matrix4;
  c: string;
}

function HouseBatch({
  items,
  geom = 'box',
  shadow = false,
  ...matProps
}: { items: HBox[]; geom?: 'box' | 'roof'; shadow?: boolean } & Record<string, unknown>) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh || items.length === 0) return;
    const col = new THREE.Color();
    items.forEach((it, i) => {
      mesh.setMatrixAt(i, it.m);
      mesh.setColorAt(i, col.set(it.c));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [items]);

  if (items.length === 0) return null;
  return (
    <instancedMesh
      ref={ref}
      args={[undefined, undefined, items.length]}
      castShadow={shadow}
      receiveShadow
      frustumCulled
    >
      {geom === 'roof' ? <coneGeometry args={[1, 1, 4]} /> : <boxGeometry />}
      <meshStandardMaterial {...matProps} />
    </instancedMesh>
  );
}

/**
 * Multi-style architectural houses (cottages, modern villas, 2-3 story townhouses & alpine chalets)
 * facing roads cleanly across all neighborhoods with chunk-culled physics colliders.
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

  const { wallItems, pitchedRoofItems, snowCapItems, flatDeckItems, upperTierItems, trimItems, winItems } =
    useMemo(() => {
      const wArr: HBox[] = [];
      const pRoofArr: HBox[] = [];
      const sCapArr: HBox[] = [];
      const fDeckArr: HBox[] = [];
      const uTierArr: HBox[] = [];
      const trimArr: HBox[] = [];
      const winArr: HBox[] = [];
      const d = new THREE.Object3D();

      for (const h of houses) {
        // Main house body (anchored -0.45m below ground so hillsides never expose foundation bottom)
        d.position.set(h.x, h.y + h.h * 0.5 - 0.25, h.z);
        d.rotation.set(0, h.rotY, 0);
        d.scale.set(h.w, h.h + 0.5, h.d);
        d.updateMatrix();
        wArr.push({ m: d.matrix.clone(), c: h.wallColor });

        if (h.kind === 'modern_villa') {
          // Flat cantilevered roof terrace + asymmetric offset 2nd story lounge
          d.position.set(h.x, h.y + h.h + 0.16, h.z);
          d.rotation.set(0, h.rotY, 0);
          d.scale.set(h.w + 1.4, 0.38, h.d + 1.4);
          d.updateMatrix();
          fDeckArr.push({ m: d.matrix.clone(), c: '#334155' });

          d.position.set(
            h.x - Math.cos(h.rotY) * h.w * 0.16,
            h.y + h.h + 1.5,
            h.z + Math.sin(h.rotY) * h.w * 0.16
          );
          d.rotation.set(0, h.rotY, 0);
          d.scale.set(h.w * 0.58, 2.7, h.d * 0.72);
          d.updateMatrix();
          uTierArr.push({ m: d.matrix.clone(), c: h.trimColor });
        } else {
          // Pitched gable/chalet/townhouse roof with chimney
          const roofDiag = Math.max(h.w, h.d) * (h.kind === 'chalet' ? 0.88 : 0.78);
          const roofH = Math.max(2.5, h.h * (h.kind === 'chalet' ? 0.72 : 0.52));
          d.position.set(h.x, h.y + h.h + roofH * 0.5 - 0.08, h.z);
          d.rotation.set(0, h.rotY + Math.PI / 4, 0);
          d.scale.set(roofDiag, roofH, roofDiag);
          d.updateMatrix();
          pRoofArr.push({ m: d.matrix.clone(), c: h.roofColor });

          // Thick pure-white snow cap over every snow-biome roof
          if (getBiomeAt(h.x, h.z) === 'snow') {
            d.position.set(h.x, h.y + h.h + roofH * 0.54, h.z);
            d.rotation.set(0, h.rotY + Math.PI / 4, 0);
            d.scale.set(roofDiag * 1.05, roofH * 0.88, roofDiag * 1.05);
            d.updateMatrix();
            sCapArr.push({ m: d.matrix.clone(), c: '#f8fafc' });
          }

          // Brick/stone chimney beside roof ridge
          d.position.set(
            h.x + Math.cos(h.rotY) * h.w * 0.24,
            h.y + h.h + roofH * 0.65,
            h.z - Math.sin(h.rotY) * h.w * 0.24
          );
          d.rotation.set(0, h.rotY, 0);
          d.scale.set(1.1, roofH * 0.75, 1.1);
          d.updateMatrix();
          fDeckArr.push({ m: d.matrix.clone(), c: '#7c2d12' });
        }

        // Foundation porch & balcony trim
        d.position.set(h.x, h.y + 0.16, h.z);
        d.rotation.set(0, h.rotY, 0);
        d.scale.set(h.w + 2.0, 0.44, h.d + 2.2);
        d.updateMatrix();
        trimArr.push({ m: d.matrix.clone(), c: '#94a3b8' });

        // Concrete driveway and garage door on the front (+z) side
        const sin = Math.sin(h.rotY);
        const cos = Math.cos(h.rotY);
        const front = (ox: number, oz: number): [number, number] => [h.x + ox * cos + oz * sin, h.z - ox * sin + oz * cos];
        const [dx, dz] = front(h.w * 0.22, h.d * 0.5 + 4.6);
        d.position.set(dx, getTerrainHeight(dx, dz) + 0.08, dz);
        d.scale.set(3.2, h.hasRoad ? 0.12 : 0, h.hasRoad ? 7 : 0);
        d.updateMatrix();
        trimArr.push({ m: d.matrix.clone(), c: '#cbd5e1' });
        const [gx, gz] = front(h.w * 0.22, h.d * 0.5 + 0.12);
        d.position.set(gx, h.y + 1.45, gz);
        d.scale.set(2.8, 2.3, 0.16);
        d.updateMatrix();
        trimArr.push({ m: d.matrix.clone(), c: '#e2e8f0' });

        // Warm facade windows (base tint toggled at material level on day/night flip)
        d.position.set(h.x, h.y + h.h * 0.56, h.z);
        d.rotation.set(0, h.rotY, 0);
        d.scale.set(h.w + 0.14, h.h * 0.26, h.d + 0.14);
        d.updateMatrix();
        winArr.push({ m: d.matrix.clone(), c: '#ffffff' });
      }

      return {
        wallItems: wArr,
        pitchedRoofItems: pRoofArr,
        snowCapItems: sCapArr,
        flatDeckItems: fDeckArr,
        upperTierItems: uTierArr,
        trimItems: trimArr,
        winItems: winArr,
      };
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
        {activeColliders.map((h) => (
          <CuboidCollider
            key={`hc-${h.x.toFixed(1)}-${h.z.toFixed(1)}`}
            position={[h.x, h.y + h.h * 0.5, h.z]}
            rotation={[0, h.rotY, 0]}
            args={[h.w * 0.5, h.h * 0.5, h.d * 0.5]}
          />
        ))}
      </RigidBody>

      <HouseBatch items={wallItems} roughness={0.82} />
      <HouseBatch items={pitchedRoofItems} geom="roof" roughness={0.76} />
      <HouseBatch items={snowCapItems} geom="roof" roughness={0.58} />
      <HouseBatch items={flatDeckItems} roughness={0.68} metalness={0.22} />
      <HouseBatch items={upperTierItems} roughness={0.74} />
      <HouseBatch items={trimItems} roughness={0.88} />
      <HouseBatch
        items={winItems}
        color={isNight ? '#fde68a' : '#334155'}
        emissive={isNight ? '#f59e0b' : '#000000'}
        emissiveIntensity={isNight ? 0.95 : 0}
        roughness={0.22}
        metalness={0.6}
      />
    </>
  );
}
