'use client';

import { useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { CuboidCollider, RigidBody } from '@react-three/rapier';
import { getTerrainHeight } from '../../world/worldMap';
import { useGameStore } from '../../engine/store';
import { liveTelemetry } from '../../engine/telemetry';
import { audioEngine } from '../../engine/audio';

/** Drive-through workshops that fully repair the car. */
const SITES = [
  { x: -600, z: -200 },
  { x: -950, z: -200 },
];

function Garage({ x, z }: { x: number; z: number }) {
  const y = getTerrainHeight(x, z);
  const [flash, setFlash] = useState(false);
  const inside = useRef(false);

  useFrame(() => {
    const now = Math.abs(liveTelemetry.x - x) < 5 && Math.abs(liveTelemetry.z - z) < 6;
    if (now === inside.current) return;
    inside.current = now;
    setFlash(now);
    if (!now) return;
    const { health, armor, maxHealth, maxArmor } = useGameStore.getState();
    if (health < maxHealth || armor < maxArmor) {
      useGameStore.setState({ health: maxHealth, armor: maxArmor });
      audioEngine.playPickup();
    }
  });

  const wall = (px: number) => (
    <RigidBody type="fixed" colliders={false} position={[x + px, y + 2.5, z]}>
      <CuboidCollider args={[0.3, 2.5, 6]} />
      <mesh castShadow receiveShadow>
        <boxGeometry args={[0.6, 5, 12]} />
        <meshStandardMaterial color="#334155" roughness={0.6} metalness={0.5} />
      </mesh>
    </RigidBody>
  );

  return (
    <group>
      {wall(-6)}
      {wall(6)}
      <mesh position={[x, y + 5.3, z]} castShadow>
        <boxGeometry args={[13, 0.6, 12.6]} />
        <meshStandardMaterial color="#0f172a" roughness={0.5} metalness={0.6} />
      </mesh>
      {[-6.4, 6.4].map((dz) => (
        <mesh key={dz} position={[x, y + 5.3, z + dz]}>
          <boxGeometry args={[13, 0.35, 0.15]} />
          <meshBasicMaterial color={flash ? [0.4, 4, 1.2] : [0.3, 2.5, 3.5]} />
        </mesh>
      ))}
      <mesh position={[x, y + 0.04, z]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[11, 12]} />
        <meshBasicMaterial color={flash ? '#22c55e' : '#0891b2'} transparent opacity={0.35} depthWrite={false} />
      </mesh>
      {/* Tall beacon so the garage can be found from far away */}
      <mesh position={[x, y + 60, z]}>
        <cylinderGeometry args={[0.5, 0.5, 108, 8]} />
        <meshBasicMaterial color={[0.3, 4, 1.2]} transparent opacity={0.35} depthWrite={false} />
      </mesh>
    </group>
  );
}

export function RepairGarages() {
  return (
    <>
      {SITES.map((s) => (
        <Garage key={`${s.x}:${s.z}`} {...s} />
      ))}
    </>
  );
}
