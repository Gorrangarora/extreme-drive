'use client';

import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { CuboidCollider, RigidBody } from '@react-three/rapier';
import { getTerrainHeight } from '../../world/worldMap';

/** Runway, apron parking and hangar on flat ground west of downtown. */
const X = -680;
const Z = 200;
const LENGTH = 320;

/** A ground patch that follows the terrain, so it needs no collider and has no edge to hit. */
function drape(cx: number, cz: number, w: number, l: number) {
  const g = new THREE.PlaneGeometry(w, l, Math.ceil(w / 4), Math.ceil(l / 4)).rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) + cx;
    const z = p.getZ(i) + cz;
    p.setXYZ(i, x, getTerrainHeight(x, z) + 0.08, z);
  }
  g.computeVertexNormals();
  return g;
}

function paint(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = '#3a3f47';
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < (w * h) / 40; i++) {
    g.fillStyle = Math.random() > 0.5 ? '#454b54' : '#31353c';
    g.fillRect(Math.random() * w, Math.random() * h, 2, 2);
  }
  draw(g);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const runwayTexture = () =>
  paint(256, 2048, (g) => {
    g.fillStyle = '#e5e7eb';
    g.fillRect(8, 0, 6, 2048);
    g.fillRect(242, 0, 6, 2048);
    for (let y = 230; y < 1820; y += 110) g.fillRect(124, y, 8, 60); // centre line
    for (let i = 0; i < 8; i++) {
      const x = 28 + i * 26 + (i > 3 ? 8 : 0);
      g.fillRect(x, 30, 12, 130); // threshold bars
      g.fillRect(x, 1888, 12, 130);
    }
  });

const apronTexture = () =>
  paint(512, 512, (g) => {
    g.strokeStyle = '#f8fafc';
    g.lineWidth = 5;
    for (let x = 16; x <= 496; x += 60) {
      g.strokeRect(x, 16, 0, 140);
      g.strokeRect(x, 356, 0, 140);
    }
    g.strokeStyle = '#facc15';
    g.strokeRect(10, 250, 492, 4);
  });

export function Airfield() {
  const { runway, apron, runwayMap, apronMap } = useMemo(
    () => ({
      runway: drape(X, Z, 30, LENGTH),
      apron: drape(X + 50, Z, 44, 44),
      runwayMap: runwayTexture(),
      apronMap: apronTexture(),
    }),
    []
  );
  useEffect(() => () => [runway, apron, runwayMap, apronMap].forEach((r) => r.dispose()), [runway, apron, runwayMap, apronMap]);

  const lights = (mesh: THREE.InstancedMesh | null) => {
    if (!mesh) return;
    const m = new THREE.Matrix4();
    for (let i = 0; i < mesh.count; i++) {
      const x = X + (i % 2 ? 16 : -16);
      const z = Z - LENGTH / 2 + Math.floor(i / 2) * 10;
      mesh.setMatrixAt(i, m.makeTranslation(x, getTerrainHeight(x, z) + 0.3, z));
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  };

  const hx = X + 58;
  const hz = Z + 48;
  const hy = getTerrainHeight(hx, hz);

  return (
    <group>
      {[[runway, runwayMap], [apron, apronMap]].map(([geo, map], i) => (
        <mesh key={i} geometry={geo as THREE.BufferGeometry} receiveShadow>
          <meshStandardMaterial map={map as THREE.Texture} roughness={0.85} polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-60} />
        </mesh>
      ))}
      <instancedMesh args={[undefined, undefined, (LENGTH / 10 + 1) * 2]} ref={lights}>
        <sphereGeometry args={[0.28, 8, 6]} />
        <meshBasicMaterial color={[5, 3.6, 1]} />
      </instancedMesh>
      {/* Concrete wheel stops at the head of each bay */}
      {Array.from({ length: 16 }, (_, i) => {
        const x = X + 31 + (i % 8) * 5.15;
        const z = Z + (i < 8 ? -20 : 20);
        return (
          <mesh key={i} position={[x, getTerrainHeight(x, z) + 0.16, z]} castShadow>
            <boxGeometry args={[2, 0.16, 0.3]} />
            <meshStandardMaterial color="#cbd5e1" roughness={0.95} />
          </mesh>
        );
      })}
      {/* Open hangar */}
      <RigidBody type="fixed" colliders={false} position={[hx, hy, hz]}>
        {[-13, 13].map((dx) => (
          <group key={dx}>
            <CuboidCollider args={[0.4, 4, 9]} position={[dx, 4, 0]} />
            <mesh position={[dx, 4, 0]} castShadow receiveShadow>
              <boxGeometry args={[0.8, 8, 18]} />
              <meshStandardMaterial color="#94a3b8" metalness={0.7} roughness={0.4} />
            </mesh>
          </group>
        ))}
        <mesh position={[0, 8, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[1, 1, 0.4]} castShadow>
          <cylinderGeometry args={[13.4, 13.4, 18, 32, 1, true, Math.PI / 2, Math.PI]} />
          <meshStandardMaterial color="#64748b" metalness={0.75} roughness={0.35} side={THREE.DoubleSide} />
        </mesh>
      </RigidBody>
    </group>
  );
}
