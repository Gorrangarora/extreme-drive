'use client';

import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { RigidBody, CuboidCollider } from '@react-three/rapier';
import { getArenaById, type PickupKind } from '../combat/arenas';
import { getAsphaltTexture, getContainerTexture } from '../engine/textures';

interface CombatArenaSceneProps {
  arenaId: string;
  pickupCooldownsRef: React.MutableRefObject<Record<string, number>>;
}

function getPickupColor(kind: PickupKind): string {
  switch (kind) {
    case 'missiles':
      return '#ef4444';
    case 'ammo':
      return '#f59e0b';
    case 'mines':
      return '#a855f7';
    case 'repair':
      return '#10b981';
    case 'nitro':
      return '#06b6d4';
    case 'overdrive':
      return '#ec4899';
  }
}

export function CombatArenaScene({ arenaId, pickupCooldownsRef }: CombatArenaSceneProps) {
  const arena = useMemo(() => getArenaById(arenaId), [arenaId]);
  const asphaltTex = useMemo(() => getAsphaltTexture(), []);
  const containerTex = useMemo(() => getContainerTexture('#1e293b'), []);
  const pickupsGroupRef = useRef<THREE.Group>(null);

  const wallSegments = useMemo(() => {
    const segs: Array<{ x: number; z: number; rotY: number; len: number }> = [];
    const count = 24;
    const step = (Math.PI * 2) / count;
    const segLen = 2 * arena.radius * Math.sin(step / 2) + 2;
    for (let i = 0; i < count; i++) {
      const angle = i * step;
      segs.push({
        x: Math.sin(angle) * arena.radius,
        z: Math.cos(angle) * arena.radius,
        rotY: angle,
        len: segLen,
      });
    }
    return segs;
  }, [arena.radius]);

  useFrame((state) => {
    if (!pickupsGroupRef.current) return;
    const t = state.clock.elapsedTime;
    const cooldowns = pickupCooldownsRef.current;
    for (const child of pickupsGroupRef.current.children) {
      const id = child.userData.pickupId as string | undefined;
      if (id) {
        child.visible = (cooldowns[id] ?? 0) <= 0;
      }
      child.rotation.y = t * 2.2;
      child.position.y = (child.userData.baseY ?? 1.5) + Math.sin(t * 3 + (child.userData.phase ?? 0)) * 0.28;
    }
  });

  return (
    <group>
      <color attach="background" args={['#090d16']} />
      <fog attach="fog" args={['#090d16', 140, 420]} />
      <hemisphereLight args={['#93c5fd', '#1e293b', 0.9]} />
      <directionalLight
        position={[90, 140, 75]}
        intensity={2.1}
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-left={-180}
        shadow-camera-right={180}
        shadow-camera-top={180}
        shadow-camera-bottom={-180}
      />

      {/* Arena Floor */}
      <RigidBody type="fixed" friction={0.9}>
        <CuboidCollider position={[0, -1, 0]} args={[arena.radius + 15, 1, arena.radius + 15]} />
        <mesh position={[0, 0, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <circleGeometry args={[arena.radius + 6, 48]} />
          <meshStandardMaterial color={arena.floorColor} map={asphaltTex} roughness={0.75} metalness={0.18} />
        </mesh>
      </RigidBody>

      {/* Glowing Center Combat Ring */}
      <mesh position={[0, 0.04, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[34, 36, 48]} />
        <meshBasicMaterial color={arena.accentColor} />
      </mesh>

      {/* Perimeter Smash-Kart Racing Walls (Red/White Alternating Bumper Stripes) */}
      <RigidBody type="fixed">
        {wallSegments.map((w, idx) => (
          <group key={idx} position={[w.x, 6, w.z]} rotation={[0, w.rotY, 0]}>
            <mesh castShadow receiveShadow>
              <boxGeometry args={[w.len, 12, 4]} />
              <meshStandardMaterial color={arena.wallColor} roughness={0.6} metalness={0.5} />
            </mesh>
            <mesh position={[0, 1.2, -2.06]}>
              <boxGeometry args={[w.len, 1.4, 0.25]} />
              <meshStandardMaterial color={idx % 2 === 0 ? '#dc2626' : '#f8fafc'} roughness={0.4} />
            </mesh>
            <mesh position={[0, 5.2, -2.1]}>
              <boxGeometry args={[w.len, 0.7, 0.3]} />
              <meshBasicMaterial color={arena.accentColor} />
            </mesh>
          </group>
        ))}
      </RigidBody>

      {/* Smash-Kart Neon Turbo Boost Pads */}
      {arena.boostPads.map((bp) => (
        <group key={bp.id} position={[bp.x, bp.y, bp.z]} rotation={[0, bp.rotY, 0]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[6.4, 10]} />
            <meshBasicMaterial color="#0284c7" transparent opacity={0.38} />
          </mesh>
          {[-2.8, 0, 2.8].map((cz, ci) => (
            <mesh key={ci} position={[0, 0.04, cz]} rotation={[-Math.PI / 2, 0, 0]}>
              <planeGeometry args={[4.4, 1.1]} />
              <meshBasicMaterial color={ci === 2 ? '#fef08a' : '#22d3ee'} />
            </mesh>
          ))}
        </group>
      ))}

      {/* Jump Ramps */}
      {arena.ramps.map((r, idx) => {
        const slopeAngle = Math.atan2(r.height, r.length);
        const slopeLen = Math.hypot(r.length, r.height);
        return (
          <RigidBody
            key={idx}
            type="fixed"
            position={[r.x, r.y + r.height * 0.45, r.z]}
            rotation={[0, r.rotY, 0]}
          >
            <mesh rotation={[-slopeAngle, 0, 0]} castShadow receiveShadow>
              <boxGeometry args={[r.width, 0.7, slopeLen]} />
              <meshStandardMaterial color={arena.accentColor} roughness={0.5} metalness={0.4} />
            </mesh>
          </RigidBody>
        );
      })}

      {/* Cover Obstacles & Central Deck */}
      {arena.obstacles.map((o, idx) => (
        <RigidBody key={idx} type="fixed" position={[o.x, o.y, o.z]}>
          <mesh castShadow receiveShadow>
            <boxGeometry args={[o.width, o.height, o.depth]} />
            <meshStandardMaterial
              color={o.color}
              map={arenaId === 'cargo-container-yard' ? containerTex : null}
              roughness={0.65}
              metalness={0.35}
            />
          </mesh>
        </RigidBody>
      ))}

      {/* Smash-Kart Spinning Mystery Crates & Powerups */}
      <group ref={pickupsGroupRef}>
        {arena.pickups.map((p, idx) => {
          const color = getPickupColor(p.kind);
          const isWeaponCrate = p.kind === 'missiles' || p.kind === 'mines' || p.kind === 'overdrive';
          return (
            <group
              key={p.id}
              position={[p.x, p.y, p.z]}
              userData={{ pickupId: p.id, baseY: p.y, phase: idx * 0.8 }}
            >
              <mesh>
                {isWeaponCrate ? (
                  <boxGeometry args={[2.1, 2.1, 2.1]} />
                ) : (
                  <octahedronGeometry args={[1.2, 0]} />
                )}
                <meshStandardMaterial
                  color={isWeaponCrate ? '#facc15' : color}
                  emissive={isWeaponCrate ? '#f59e0b' : color}
                  emissiveIntensity={1.55}
                  roughness={0.22}
                  metalness={0.45}
                />
              </mesh>
              <mesh position={[0, 0, 0]} rotation={[Math.PI / 4, Math.PI / 4, 0]}>
                <torusGeometry args={[1.65, 0.09, 8, 24]} />
                <meshBasicMaterial color={color} />
              </mesh>
              <mesh position={[0, -1.05, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                <ringGeometry args={[1.5, 2.0, 24]} />
                <meshBasicMaterial color={color} transparent opacity={0.8} side={THREE.DoubleSide} />
              </mesh>
            </group>
          );
        })}
      </group>
    </group>
  );
}
