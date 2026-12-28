'use client';

import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { CuboidCollider, RigidBody } from '@react-three/rapier';
import { CHUNK_SIZE, WORLD_HALF_SIZE } from '../../world/worldMap';
import { liveTelemetry } from '../../engine/telemetry';

export interface Building {
  x: number;
  z: number;
  w: number;
  h: number;
  d: number;
  style: number;
  hasSpire: boolean;
  podiumTint: string;
  towerTint: string;
}
interface Box {
  p: [number, number, number];
  s: [number, number, number];
  color: string;
}

// Single-step parallax: darker texels (mortar, windows) read as recessed
function parallax(shader: { fragmentShader: string }) {
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <map_fragment>',
    `
    #ifdef USE_MAP
      vec3 pN = normalize(vNormal);
      vec3 dp1 = dFdx(-vViewPosition), dp2 = dFdy(-vViewPosition);
      vec2 du1 = dFdx(vMapUv), du2 = dFdy(vMapUv);
      vec3 a = cross(dp2, pN), b = cross(pN, dp1);
      vec3 T = a * du1.x + b * du2.x, B = a * du1.y + b * du2.y;
      float inv = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-10));
      vec3 V = normalize(vViewPosition);
      vec3 vt = vec3(dot(V, T * inv), dot(V, B * inv), dot(V, pN));
      float depth = 1.0 - dot(texture2D(map, vMapUv).rgb, vec3(0.333));
      diffuseColor *= texture2D(map, vMapUv - vt.xy / max(vt.z, 0.35) * depth * 0.02);
    #endif`
  );
}

function Batch({
  items,
  shadow = false,
  ...mat
}: { items: Box[]; shadow?: boolean } & Record<string, unknown>) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const o = new THREE.Object3D();
    const c = new THREE.Color();
    items.forEach((b, i) => {
      o.position.set(...b.p);
      o.scale.set(...b.s);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
      mesh.setColorAt(i, c.set(b.color));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [items]);

  if (!items.length) return null;
  return (
    <instancedMesh
      key={items.length}
      ref={ref}
      args={[undefined, undefined, items.length]}
      castShadow={shadow}
      receiveShadow
    >
      <boxGeometry />
      <meshStandardMaterial {...mat} />
    </instancedMesh>
  );
}

export function InstancedBuildings({
  buildings,
  isNight,
  brick,
  win0,
  win1,
  sidewalk,
  playerChunkX = 9,
  playerChunkZ = 9,
}: {
  buildings: Building[];
  isNight: boolean;
  brick: THREE.Texture;
  win0: THREE.Texture;
  win1: THREE.Texture;
  sidewalk: THREE.Texture;
  playerChunkX?: number;
  playerChunkZ?: number;
}) {
  const box = (b: Building, x: number, y: number, z: number, s: Box['s'], color: string): Box => ({
    p: [b.x + x, 2 + y, b.z + z],
    s,
    color,
  });

  // Pads & planters fit strictly within lot perimeter so no sidewalk/hedge ever touches a road edge
  const pads = useMemo(
    () => buildings.map((b) => box(b, 0, 0.07, 0, [b.w + 4.4, 0.14, b.d + 4.4], '#e2e8f0')),
    [buildings]
  );
  const hedges = useMemo(
    () => buildings.map((b) => box(b, 0, 0.34, b.d * 0.5 + 1.5, [b.w * 0.72, 0.45, 0.85], '#22c55e')),
    [buildings]
  );
  const podiums = useMemo(
    () => buildings.map((b) => box(b, 0, 3.8, 0, [b.w + 1.8, 7.2, b.d + 1.8], b.podiumTint)),
    [buildings]
  );
  const towers = useMemo(
    () => buildings.map((b) => box(b, 0, b.h * 0.5 + 3.5, 0, [b.w, b.h - 7, b.d], b.towerTint)),
    [buildings]
  );
  const roofs = useMemo(
    () => buildings.map((b) => box(b, 0, b.h + 2.2, 0, [b.w * 0.62, 5.2, b.d * 0.62], '#64748b')),
    [buildings]
  );
  const hvac = useMemo(
    () => buildings.map((b) => box(b, b.w * 0.18, b.h + 5.2, 0, [2.8, 1.4, 2.8], '#94a3b8')),
    [buildings]
  );
  const spires = useMemo(
    () =>
      buildings
        .filter((b) => b.hasSpire)
        .map((b) => box(b, 0, b.h + 11, 0, [0.5, 14, 0.5], '#cbd5e1')),
    [buildings]
  );

  // Distance-culled physics colliders around active player chunk (cuts static broadphase overhead ~80%)
  const chunkCenterX = -WORLD_HALF_SIZE + (playerChunkX + 0.5) * CHUNK_SIZE;
  const chunkCenterZ = -WORLD_HALF_SIZE + (playerChunkZ + 0.5) * CHUNK_SIZE;
  const activeColliders = useMemo(
    () =>
      buildings.filter(
        (b) => Math.abs(b.x - chunkCenterX) <= 480 && Math.abs(b.z - chunkCenterZ) <= 480
      ),
    [buildings, chunkCenterX, chunkCenterZ]
  );

  const brickIdx = (want: boolean) => (_: Box, i: number) => (buildings[i].style === 2) === want;
  const glow = (map: THREE.Texture, k: number) =>
    isNight ? { emissiveMap: map, emissive: '#fde68a', emissiveIntensity: k } : {};
  const t = isNight ? 'n' : 'd';
  void liveTelemetry;

  return (
    <>
      <RigidBody type="fixed" colliders={false}>
        {activeColliders.map((b, i) => (
          <CuboidCollider
            key={`bc-${i}`}
            position={[b.x, 2 + b.h * 0.5, b.z]}
            args={[b.w * 0.5 + 0.9, b.h * 0.5, b.d * 0.5 + 0.9]}
          />
        ))}
      </RigidBody>
      <Batch items={pads} shadow={false} map={sidewalk} roughness={0.86} />
      <Batch items={hedges} shadow={false} roughness={0.9} />
      <Batch
        key={`pb${t}`}
        items={podiums.filter(brickIdx(true))}
        map={brick}
        onBeforeCompile={parallax}
        {...glow(win1, 0.45)}
        roughness={0.8}
      />
      <Batch
        key={`pg${t}`}
        items={podiums.filter(brickIdx(false))}
        map={win1}
        {...glow(win1, 0.45)}
        roughness={0.3}
        metalness={0.3}
      />
      <Batch
        items={towers.filter(brickIdx(true))}
        shadow
        map={brick}
        onBeforeCompile={parallax}
        roughness={0.8}
      />
      {[0, 1].map((s) => (
        <Batch
          key={`t${s}${t}`}
          shadow
          items={towers.filter((_, i) => buildings[i].style === s)}
          map={s ? win1 : win0}
          {...glow(s ? win1 : win0, 0.65)}
          roughness={0.16}
          metalness={0.55}
          envMapIntensity={1.3}
        />
      ))}
      <Batch items={roofs} shadow={false} roughness={0.68} metalness={0.35} />
      <Batch items={hvac} shadow={false} roughness={0.55} metalness={0.45} />
      <Batch items={spires} shadow={false} roughness={0.3} metalness={0.85} />
    </>
  );
}
