'use client';

import { useLayoutEffect, useMemo, useRef } from 'react';
import { useWorldModel } from './useWorldModel';
import * as THREE from 'three';
import { CuboidCollider, RigidBody } from '@react-three/rapier';
import { CHUNK_SIZE, WORLD_HALF_SIZE } from '../../world/worldMap';
import { useGameStore } from '../../engine/store';

export interface Building {
  x: number;
  z: number;
  w: number;
  h: number;
  d: number;
  style: number;
  roofKind?: 'gable' | 'garden' | 'stepped' | 'spire';
  roofColor?: string;
  hasSpire: boolean;
  apartmentModel?: boolean;
  podiumTint: string;
  towerTint: string;
}

interface Box {
  p: [number, number, number];
  s: [number, number, number];
  rotY?: number;
  color: string;
}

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
  geom = 'box',
  model,
  ...mat
}: { items: Box[]; shadow?: boolean; model?: THREE.BufferGeometry; geom?: 'box' | 'roof' } & Record<string, unknown>) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const o = new THREE.Object3D();
    const c = new THREE.Color();
    items.forEach((b, i) => {
      o.position.set(...b.p);
      o.rotation.set(0, b.rotY ?? 0, 0);
      o.scale.set(...b.s);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
      mesh.setColorAt(i, c.set(b.color));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [items, model]);

  if (!items.length) return null;
  return (
    <instancedMesh
      ref={ref}
      args={[undefined, undefined, items.length]}
      castShadow={shadow}
      receiveShadow
    >
      {model ? <primitive object={model} attach="geometry" /> : geom === 'roof' ? <coneGeometry args={[1, 1, 4]} /> : <boxGeometry />}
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
  apartment,
  sidewalk,
  playerChunkX = 9,
  playerChunkZ = 9,
}: {
  buildings: Building[];
  isNight: boolean;
  brick: THREE.Texture;
  win0: THREE.Texture;
  win1: THREE.Texture;
  apartment?: THREE.Texture;
  sidewalk: THREE.Texture;
  playerChunkX?: number;
  playerChunkZ?: number;
}) {
  const box = (
    b: Building,
    x: number,
    y: number,
    z: number,
    s: Box['s'],
    color: string,
    rotY = 0
  ): Box => ({
    p: [b.x + x, 2 + y, b.z + z],
    s,
    rotY,
    color,
  });

  const isUltra = useGameStore((s) => s.graphicsQuality === 'ULTRA');
  const detailed = useGameStore((s) => s.graphicsQuality === 'HIGH' || s.graphicsQuality === 'ULTRA');
  const marina = useWorldModel('Marina', detailed);
  const solstice = useWorldModel('Solstice', detailed);
  const apartments = useWorldModel('Apartment', Math.abs(playerChunkX - 8) <= 1 && Math.abs(playerChunkZ - 9) <= 2);
  const aptTex = apartment ?? win1;

  const {
    apartmentLots,
    paving,
    shopTrim,
    shopWindows,
    pads,
    hedges,
    podiumsBrick,
    podiumsGlass,
    towersGlass0,
    towersGlass1,
    towersBrick,
    towersApt,
    setbacks,
    balconies,
    roofTerraces,
    roofGardens,
    roofGables,
    hvac,
    spires,
  } = useMemo(() => {
    const shopTrim: Box[] = [], shopWindows: Box[] = [];
    const padsArr: Box[] = [];
    const hedgesArr: Box[] = [];
    const podBrick: Box[] = [];
    const podGlass: Box[] = [];
    const t0: Box[] = [];
    const t1: Box[] = [];
    const tBrick: Box[] = [];
    const tApt: Box[] = [];
    const setb: Box[] = [];
    const balc: Box[] = [];
    const rTerr: Box[] = [];
    const rGard: Box[] = [];
    const rGab: Box[] = [];
    const hvacArr: Box[] = [];
    const spirArr: Box[] = [];

    const apartmentLots: Box[] = [];
    const paving: Box[] = [];
    // Leave 28 m clear at each crossing and break the walks into slab-sized
    // sections so the material retains the same scale along the entire block.
    for (let block = -3; block < 5; block++) {
      const start = block * 140;
      for (const side of [-1, 1]) {
        for (let i = 0; i < 14; i++) {
          const x = start + 18 + 8*i;
          paving.push({ p: [x, 2.035, side*15.6], s: [7.98, .17, 9], color: '#d2c8b9' });
          shopTrim.push({ p: [x, 2.064, side*11.17], s: [7.97,.17,.34],
            color: i === 0 || i === 13 ? '#b64432' : '#b9aea0' });
        }
        for (let i = 1; i <= 6; i++) {
          const x = start + 20*i;
          shopTrim.push({ p: [x, 2.13, side*13.6], s: [1.72,.035,1.72], color: '#413734' });
          for (const edge of [-1,1]) {
            shopTrim.push({ p: [x, 2.15, side*13.6+edge*.85], s: [1.8,.08,.1], color: '#756b5e' });
            shopTrim.push({ p: [x+edge*.85, 2.15, side*13.6], s: [.1,.08,1.8], color: '#756b5e' });
          }
        }
      }
    }

    buildings.forEach((b, idx) => {
      if (b.apartmentModel && apartments) {
        apartmentLots.push(box(b, 0, 0, 0, [1, 1, 1], '#ffffff', b.z > 0 ? Math.PI : 0));
        return;
      }
      if (Math.abs(b.z) < 55) {
        const face = -Math.sign(b.z);
        const edge = b.d / 2;
        const accent = ['#ef6c57', '#109590', '#f6b43f', '#cd4874'][idx % 4];
        shopWindows.push(box(b, 0, 2.1, face * (edge + 0.95), [b.w, 3.8, 0.18], '#adc2c5'));
        for (let i = 0; i <= 8; i++) {
          shopTrim.push(box(b, b.w * (i / 8 - 0.5), 2.1, face * (edge + 1.1),
            [i % 4 ? 0.1 : 0.45, 4, 0.28], '#ffead6'));
        }
        shopTrim.push(box(b, 0, 4.25, face * (edge + 2), [b.w + 1, 0.47, 2.5], accent));
        for (const y of [4.57, 5.05, 5.38]) {
          shopTrim.push(box(b, 0, y, face * (edge + 1.1), [b.w + 1, 0.14, 0.55], '#fff2da'));
        }
      }
      padsArr.push(box(b, 0, 0.07, 0, [b.w + 4.4, 0.14, b.d + 4.4], '#e2e8f0'));
      hedgesArr.push(box(b, 0, 0.34, b.d * 0.5 + 1.5, [b.w * 0.72, 0.45, 0.85], '#3f6212'));

      if (b.style === 2 || b.style === 3) {
        podBrick.push(box(b, 0, 3.3, 0, [b.w + 1.6, 6.6, b.d + 1.6], b.podiumTint));
      } else {
        podGlass.push(box(b, 0, 3.8, 0, [b.w + 1.8, 7.2, b.d + 1.8], b.podiumTint));
      }

      const mainBox = box(b, 0, b.h * 0.5 + 3.4, 0, [b.w, b.h - 6.8, b.d], b.towerTint);
      if (b.style === 0) t0.push(mainBox);
      else if (b.style === 1) t1.push(mainBox);
      else if (b.style === 2) tBrick.push(mainBox);
      else tApt.push(mainBox);

      // Architectural variety: apartment balcony ribs, skyscraper setbacks, gable roofs & green terraces
      if (b.style === 3) {
        for (let lv = 10; lv < b.h - 4; lv += 7.5) {
          balc.push(box(b, 0, lv, b.d * 0.5 + 0.55, [b.w * 0.78, 0.42, 1.1], '#f1f5f9'));
          balc.push(box(b, 0, lv, -b.d * 0.5 - 0.55, [b.w * 0.78, 0.42, 1.1], '#f1f5f9'));
        }
      }

      if ((b.style === 0 || b.style === 1) && b.h > 44) {
        setb.push(
          box(b, 0, b.h + 1.8, 0, [b.w * 0.72, 6.4, b.d * 0.72], b.towerTint)
        );
      }

      const topBase = b.style <= 1 && b.h > 44 ? b.h + 5.0 : b.h;
      if (b.roofKind === 'gable') {
        rGab.push(
          box(
            b,
            0,
            topBase + 2.8,
            0,
            [b.w * 0.74, 5.6, b.d * 0.74],
            b.roofColor ?? '#991b1b',
            Math.PI * 0.25
          )
        );
      } else if (b.roofKind === 'garden') {
        rTerr.push(box(b, 0, topBase + 0.45, 0, [b.w * 0.94, 0.9, b.d * 0.94], '#64748b'));
        rGard.push(box(b, 0, topBase + 1.05, 0, [b.w * 0.78, 0.45, b.d * 0.78], '#4d7c0f'));
      } else {
        rTerr.push(box(b, 0, topBase + 1.9, 0, [b.w * 0.56, 3.8, b.d * 0.56], '#64748b'));
        hvacArr.push(
          box(
            b,
            (idx % 2 === 0 ? 1 : -1) * b.w * 0.16,
            topBase + 4.4,
            0,
            [2.8, 1.4, 2.8],
            '#94a3b8'
          )
        );
      }

      if (b.hasSpire) {
        spirArr.push(box(b, 0, topBase + 10.5, 0, [0.48, 13.5, 0.48], '#cbd5e1'));
      }
    });

    return {
      apartmentLots, paving, shopTrim, shopWindows,
      pads: padsArr,
      hedges: hedgesArr,
      podiumsBrick: podBrick,
      podiumsGlass: podGlass,
      towersGlass0: t0,
      towersGlass1: t1,
      towersBrick: tBrick,
      towersApt: tApt,
      setbacks: setb,
      balconies: balc,
      roofTerraces: rTerr,
      roofGardens: rGard,
      roofGables: rGab,
      hvac: hvacArr,
      spires: spirArr,
    };
  }, [buildings, apartments]);

  const chunkCenterX = -WORLD_HALF_SIZE + (playerChunkX + 0.5) * CHUNK_SIZE;
  const chunkCenterZ = -WORLD_HALF_SIZE + (playerChunkZ + 0.5) * CHUNK_SIZE;
  const activeColliders = useMemo(
    () =>
      buildings.filter(
        (b) => Math.abs(b.x - chunkCenterX) <= 480 && Math.abs(b.z - chunkCenterZ) <= 480
      ),
    [buildings, chunkCenterX, chunkCenterZ]
  );

  const glow = (map: THREE.Texture, k: number) => ({
    emissiveMap: map,
    emissive: isNight ? '#fde68a' : '#000000',
    emissiveIntensity: isNight ? k : 0,
  });

  return (
    <>
      {marina?.Frame && <Batch items={towersGlass0} model={marina.Frame} roughness={0.64} />}
      {solstice?.Frame && <Batch items={towersGlass1} model={solstice.Frame} roughness={0.42} metalness={0.18} />}
      {apartments && <>
        <Batch items={apartmentLots} model={apartments.Stone} vertexColors shadow roughness={0.84} side={THREE.DoubleSide} />
        <Batch items={apartmentLots} model={apartments.Glass} vertexColors roughness={0.13} metalness={0.52} envMapIntensity={1.55} side={THREE.DoubleSide} />
        <Batch items={apartmentLots} model={apartments.Metal} vertexColors roughness={0.35} metalness={0.62} side={THREE.DoubleSide} />
      </>}
      <Batch items={paving} map={sidewalk} roughness={0.92} />
      <Batch items={shopTrim} shadow roughness={0.48} />
      <Batch items={shopWindows} map={win0} roughness={0.21} metalness={0.55} envMapIntensity={1.45} />
      <RigidBody type="fixed" colliders={false}>
        {activeColliders.map((b) => (
          <CuboidCollider
            key={`bc-${b.x}-${b.z}`}
            position={[b.x, 2 + b.h * 0.5, b.z]}
            args={[b.w * 0.5 + 0.9, b.h * 0.5, b.d * 0.5 + 0.9]}
          />
        ))}
      </RigidBody>
      <Batch items={pads} shadow={false} map={sidewalk} roughness={0.86} />
      <Batch items={hedges} shadow={false} roughness={0.9} />
      <Batch
        items={podiumsBrick}
        map={brick}
        onBeforeCompile={isUltra ? parallax : undefined}
        {...glow(win1, 0.45)}
        roughness={0.8}
      />
      <Batch
        items={podiumsGlass}
        map={win1}
        {...glow(win1, 0.45)}
        roughness={0.3}
        metalness={0.3}
      />
      <Batch
        items={towersBrick}
        shadow
        map={brick}
        onBeforeCompile={isUltra ? parallax : undefined}
        roughness={0.82}
      />
      <Batch
        items={towersApt}
        shadow
        map={aptTex}
        {...glow(aptTex, 0.55)}
        roughness={0.68}
      />
      <Batch
        shadow
        items={towersGlass0}
        model={marina?.Glazing}
        map={win0}
        {...glow(win0, 0.65)}
        roughness={0.16}
        metalness={0.55}
        envMapIntensity={1.3}
      />
      <Batch
        shadow
        items={towersGlass1}
        model={solstice?.Glazing}
        map={win1}
        {...glow(win1, 0.65)}
        roughness={0.2}
        metalness={0.45}
        envMapIntensity={1.2}
      />
      <Batch
        items={setbacks}
        shadow
        map={win0}
        {...glow(win0, 0.6)}
        roughness={0.18}
        metalness={0.52}
      />
      <Batch items={balconies} shadow={false} roughness={0.72} />
      <Batch items={roofTerraces} shadow={false} roughness={0.68} metalness={0.3} />
      <Batch items={roofGardens} shadow={false} roughness={0.9} />
      <Batch items={roofGables} geom="roof" shadow={false} roughness={0.78} />
      <Batch items={hvac} shadow={false} roughness={0.55} metalness={0.45} />
      <Batch items={spires} shadow={false} roughness={0.3} metalness={0.85} />
    </>
  );
}
