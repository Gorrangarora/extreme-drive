'use client';

import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { CylinderCollider, RigidBody } from '@react-three/rapier';
import { getBiomeAt, getClosestRoad, getTerrainHeight } from '../../world/worldMap';

/** Procedurally placed wind turbines, kept well clear of roads. */
export function Landmarks() {
  const sites = useMemo(() => {
    const out: THREE.Vector3[] = [];
    for (let x = -1500; x <= 1500 && out.length < 10; x += 230) {
      for (let z = -1500; z <= 1500 && out.length < 10; z += 310) {
        const biome = getBiomeAt(x, z);
        if (biome !== 'countryside' && biome !== 'hill') continue;
        const road = getClosestRoad(x, z, true);
        if (road && road.distance < 45) continue;
        out.push(new THREE.Vector3(x, getTerrainHeight(x, z), z));
      }
    }
    return out;
  }, []);
  const rotors = useRef<Array<THREE.Group | null>>([]);
  useFrame((_, delta) => {
    for (const r of rotors.current) if (r) r.rotation.z += Math.min(delta, 0.05) * 0.8;
  });

  return (
    <>
      {sites.map((p, i) => (
        <group key={i} position={p}>
          <RigidBody type="fixed" colliders={false}>
            <CylinderCollider args={[22, 1.6]} position={[0, 22, 0]} />
          </RigidBody>
          <mesh position={[0, 22, 0]} castShadow>
            <cylinderGeometry args={[0.8, 1.6, 44, 12]} />
            <meshStandardMaterial color="#e5e7eb" roughness={0.5} metalness={0.3} />
          </mesh>
          <group position={[0, 44, 1.6]} ref={(g) => { rotors.current[i] = g; }}>
            {[0, 1, 2].map((b) => (
              <group key={b} rotation={[0, 0, (b * Math.PI * 2) / 3]}>
                <mesh position={[0, 9, 0]}>
                  <boxGeometry args={[1.1, 18, 0.25]} />
                  <meshStandardMaterial color="#f8fafc" roughness={0.45} />
                </mesh>
              </group>
            ))}
          </group>
        </group>
      ))}
    </>
  );
}
