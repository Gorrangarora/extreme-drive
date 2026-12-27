'use client';

import { useLayoutEffect, useRef } from 'react';
import * as THREE from 'three';
import { CuboidCollider, RigidBody } from '@react-three/rapier';

export interface Building {
  x: number; z: number; w: number; h: number; d: number;
  style: number; hasSpire: boolean; podiumTint: string; towerTint: string;
}
interface Box { p: [number, number, number]; s: [number, number, number]; color: string }

// Single-step parallax: darker texels (mortar, windows) read as recessed
function parallax(shader: { fragmentShader: string }) {
  shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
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
    #endif`);
}

function Batch({ items, shadow = true, ...mat }: { items: Box[]; shadow?: boolean } & Record<string, unknown>) {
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
  });
  if (!items.length) return null;
  return (
    <instancedMesh key={items.length} ref={ref} args={[undefined, undefined, items.length]} castShadow={shadow} receiveShadow>
      <boxGeometry />
      <meshStandardMaterial {...mat} />
    </instancedMesh>
  );
}

export function InstancedBuildings({ buildings, isNight, brick, win0, win1, sidewalk }: {
  buildings: Building[]; isNight: boolean;
  brick: THREE.Texture; win0: THREE.Texture; win1: THREE.Texture; sidewalk: THREE.Texture;
}) {
  // All heights are relative to the city ground level (y = 2)
  const box = (b: Building, x: number, y: number, z: number, s: Box['s'], color: string): Box =>
    ({ p: [b.x + x, 2 + y, b.z + z], s, color });
  const pads = buildings.map((b) => box(b, 0, 0.075, 0, [b.w + 9.5, 0.15, b.d + 9.5], '#e2e8f0'));
  const hedges = buildings.map((b) => box(b, 0, 0.34, b.d * 0.5 + 3.2, [b.w * 0.72, 0.45, 0.9], '#22c55e'));
  const podiums = buildings.map((b) => box(b, 0, 3.9, 0, [b.w + 2.4, 7.2, b.d + 2.4], b.podiumTint));
  const towers = buildings.map((b) => box(b, 0, b.h * 0.5 + 3.5, 0, [b.w, b.h - 7, b.d], b.towerTint));
  const roofs = buildings.map((b) => box(b, 0, b.h + 2.2, 0, [b.w * 0.62, 5.2, b.d * 0.62], '#64748b'));
  const hvac = buildings.map((b) => box(b, b.w * 0.18, b.h + 5.2, 0, [2.8, 1.4, 2.8], '#94a3b8'));
  const spires = buildings.filter((b) => b.hasSpire).map((b) => box(b, 0, b.h + 11, 0, [0.5, 14, 0.5], '#cbd5e1'));
  const brickIdx = (want: boolean) => (_: Box, i: number) => (buildings[i].style === 2) === want;
  const glow = (map: THREE.Texture, k: number) =>
    isNight ? { emissiveMap: map, emissive: '#fde68a', emissiveIntensity: k } : {};
  const t = isNight ? 'n' : 'd';

  return (
    <>
      {/* Explicit colliders matching the sizes the old per-mesh auto colliders had */}
      <RigidBody type="fixed" colliders={false}>
        {[...pads, ...hedges, ...podiums, ...towers, ...roofs, ...hvac].map((b, i) => (
          <CuboidCollider key={i} position={b.p} args={[b.s[0] / 2, b.s[1] / 2, b.s[2] / 2]} />
        ))}
        {spires.map((b, i) => (
          <CuboidCollider key={`s${i}`} position={b.p} args={[0.38, 7, 0.38]} />
        ))}
      </RigidBody>
      <Batch items={pads} shadow={false} map={sidewalk} roughness={0.86} />
      <Batch items={hedges} shadow={false} roughness={0.9} />
      <Batch key={`pb${t}`} items={podiums.filter(brickIdx(true))} map={brick} onBeforeCompile={parallax} {...glow(win1, 0.45)} roughness={0.8} />
      <Batch key={`pg${t}`} items={podiums.filter(brickIdx(false))} map={win1} {...glow(win1, 0.45)} roughness={0.3} metalness={0.3} />
      <Batch items={towers.filter(brickIdx(true))} map={brick} onBeforeCompile={parallax} roughness={0.8} />
      {[0, 1].map((s) => (
        <Batch key={`t${s}${t}`} items={towers.filter((_, i) => buildings[i].style === s)} map={s ? win1 : win0}
          {...glow(s ? win1 : win0, 0.65)} roughness={0.16} metalness={0.55} envMapIntensity={1.3} />
      ))}
      <Batch items={roofs} roughness={0.68} metalness={0.35} />
      <Batch items={hvac} roughness={0.55} metalness={0.45} />
      <Batch items={spires} shadow={false} roughness={0.3} metalness={0.85} />
    </>
  );
}
