'use client';

import { useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { CuboidCollider, CylinderCollider, RigidBody } from '@react-three/rapier';
import { getTerrainHeight } from '../../world/worldMap';

/** Sunset Pier: a drivable pier with a launch ramp, a lighthouse and a dressed beach. */
const SHORE = 1765;
const Z = 0;

function Plank({ x, y, len, tilt = 0, color }: { x: number; y: number; len: number; tilt?: number; color: string }) {
  return (
    <RigidBody type="fixed" colliders={false} position={[x, y, Z]} rotation={[0, 0, tilt]}>
      <CuboidCollider args={[len / 2, 0.3, 7]} friction={0.9} />
      <mesh castShadow receiveShadow>
        <boxGeometry args={[len, 0.6, 14]} />
        <meshStandardMaterial color={color} roughness={0.85} />
      </mesh>
    </RigidBody>
  );
}

export function CoastZone() {
  const start = SHORE - 60;
  const end = SHORE + 100;
  const deck = getTerrainHeight(start, Z) + 0.1; // top surface meets the ground at the entrance
  const beam = useRef<THREE.Group>(null);
  const lx = SHORE - 30;
  const lz = Z + 55;
  const ly = getTerrainHeight(lx, lz);
  useFrame((_, delta) => {
    if (beam.current) beam.current.rotation.y += Math.min(delta, 0.05) * 0.8;
  });

  return (
    <group>
      <Plank x={(start + end) / 2} y={deck - 0.3} len={end - start} color="#8a6a48" />
      {/* Launch ramp at the sea end */}
      <Plank x={end - 6} y={deck + 1.2} len={14} tilt={0.21} color="#dc2626" />
      {Array.from({ length: 9 }, (_, i) => start + 20 + i * 17).map((x) =>
        [-6, 6].map((dz) => (
          <mesh key={`${x}${dz}`} position={[x, deck - 7, Z + dz]}>
            <cylinderGeometry args={[0.5, 0.6, 13, 8]} />
            <meshStandardMaterial color="#4b3a2a" roughness={0.95} />
          </mesh>
        ))
      )}
      {Array.from({ length: 16 }, (_, i) => start + 8 + i * 9).map((x) =>
        [-6.6, 6.6].map((dz) => (
          <mesh key={`${x}${dz}`} position={[x, deck + 0.7, Z + dz]}>
            <sphereGeometry args={[0.28, 8, 6]} />
            <meshBasicMaterial color={[4, 2.6, 0.9]} />
          </mesh>
        ))
      )}

      {/* Lighthouse */}
      <RigidBody type="fixed" colliders={false} position={[lx, ly, lz]}>
        <CylinderCollider args={[14, 3]} position={[0, 14, 0]} />
        {[0, 1, 2, 3].map((i) => (
          <mesh key={i} position={[0, 3.5 + i * 7, 0]} castShadow>
            <cylinderGeometry args={[3 - (i + 1) * 0.3, 3 - i * 0.3, 7, 20]} />
            <meshStandardMaterial color={i % 2 ? '#f8fafc' : '#dc2626'} roughness={0.6} />
          </mesh>
        ))}
        <mesh position={[0, 29.4, 0]}>
          <cylinderGeometry args={[1.5, 1.5, 2.8, 16]} />
          <meshBasicMaterial color={[4, 3.4, 1.6]} />
        </mesh>
        <group ref={beam} position={[0, 29.4, 0]}>
          <mesh position={[0, 0, 32]} rotation={[-Math.PI / 2, 0, 0]}>
            <coneGeometry args={[5, 64, 24, 1, true]} />
            <meshBasicMaterial color="#fff3c4" transparent opacity={0.09} depthWrite={false} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} />
          </mesh>
        </group>
      </RigidBody>

      {/* Beach umbrellas */}
      {Array.from({ length: 24 }, (_, i) => {
        const x = SHORE - 8 - (i % 3) * 13;
        const z = Z - 30 - Math.floor(i / 3) * 14;
        const y = getTerrainHeight(x, z);
        if (y < 0.2) return null;
        return (
          <group key={i} position={[x, y, z]}>
            <mesh position={[0, 1.2, 0]}>
              <cylinderGeometry args={[0.06, 0.06, 2.4, 6]} />
              <meshStandardMaterial color="#e2e8f0" />
            </mesh>
            <mesh position={[0, 2.5, 0]} castShadow>
              <coneGeometry args={[1.8, 0.7, 12]} />
              <meshStandardMaterial color={['#ef4444', '#38bdf8', '#facc15'][i % 3]} roughness={0.7} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}
