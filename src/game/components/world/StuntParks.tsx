'use client';

import { useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { CuboidCollider, RigidBody } from '@react-three/rapier';
import { getTerrainHeight } from '../../world/worldMap';
import { liveTelemetry } from '../../engine/telemetry';

/** Four stunt areas on flat ground clear of the road network. All approaches run toward +z. */
type V3 = [number, number, number];

function Box({ p, s, color, rx = 0, glow = false }: { p: V3; s: V3; color: string; rx?: number; glow?: boolean }) {
  return (
    <RigidBody type="fixed" colliders={false} position={p} rotation={[rx, 0, 0]}>
      <CuboidCollider args={[s[0] / 2, s[1] / 2, s[2] / 2]} friction={0.9} />
      <mesh castShadow receiveShadow>
        <boxGeometry args={s} />
        <meshStandardMaterial color={color} roughness={0.7} metalness={0.15} emissive={glow ? color : '#000000'} emissiveIntensity={glow ? 2 : 0} />
      </mesh>
    </RigidBody>
  );
}

/** A drivable slab whose top surface runs from (z0, y0) to (z1, y1). */
function Ramp({ x, z0, y0, z1, y1, w, color }: { x: number; z0: number; y0: number; z1: number; y1: number; w: number; color: string }) {
  const a = Math.atan2(y1 - y0, z1 - z0);
  const t = 0.6;
  const p: V3 = [x, (y0 + y1) / 2 - (Math.cos(a) * t) / 2, (z0 + z1) / 2 + (Math.sin(a) * t) / 2];
  return (
    <>
      <Box p={p} s={[w, t, Math.hypot(z1 - z0, y1 - y0)]} rx={-a} color={color} />
      {[-1, 1].map((side) => (
        <mesh key={side} position={[x + (side * w) / 2, (y0 + y1) / 2 + 0.05, (z0 + z1) / 2]} rotation={[-a, 0, 0]}>
          <boxGeometry args={[0.3, 0.12, Math.hypot(z1 - z0, y1 - y0)]} />
          <meshBasicMaterial color={[3, 1.6, 0.2]} />
        </mesh>
      ))}
    </>
  );
}

function Beacon({ x, z, color }: { x: number; z: number; color: V3 }) {
  return (
    <mesh position={[x, 70, z]}>
      <cylinderGeometry args={[0.6, 0.6, 140, 8]} />
      <meshBasicMaterial color={color} transparent opacity={0.45} depthWrite={false} />
    </mesh>
  );
}

function MegaJump({ x, z }: { x: number; z: number }) {
  const y = getTerrainHeight(x, z - 45);
  return (
    <>
      <Ramp x={x} w={12} z0={z - 45} y0={y} z1={z - 37} y1={y + 1} color="#dc2626" />
      <Ramp x={x} w={12} z0={z - 37} y0={y + 1} z1={z - 30} y1={y + 2.8} color="#f8fafc" />
      <Ramp x={x} w={12} z0={z - 30} y0={y + 2.8} z1={z - 24} y1={y + 5} color="#dc2626" />
      <Ramp x={x} w={16} z0={z} y0={y + 4} z1={z + 24} y1={y} color="#334155" />
      <Beacon x={x + 16} z={z} color={[4, 0.3, 0.3]} />
    </>
  );
}

function SkyDeck({ x, z }: { x: number; z: number }) {
  const y = getTerrainHeight(x, z - 80);
  return (
    <>
      <Ramp x={x} w={14} z0={z - 80} y0={y} z1={z - 30} y1={y + 8} color="#475569" />
      <Box p={[x, y + 7.6, z - 5]} s={[24, 0.8, 50]} color="#64748b" />
      <Ramp x={x} w={10} z0={z + 20} y0={y + 8} z1={z + 30} y1={y + 10.5} color="#7c3aed" />
      {[-10, 10].flatMap((dx) => [-28, 18].map((dz) => (
        <Box key={`${dx}${dz}`} p={[x + dx, y + 3.6, z + dz]} s={[1.4, 7.2, 1.4]} color="#94a3b8" />
      )))}
      <Beacon x={x + 20} z={z} color={[1.5, 0.4, 4]} />
    </>
  );
}

function DriftArena({ x, z }: { x: number; z: number }) {
  const y = getTerrainHeight(x, z);
  const [near, setNear] = useState(false);
  // Barrels are dynamic, so only simulate them while terrain colliders exist around the player
  useFrame(() => {
    const d = Math.hypot(liveTelemetry.x - x, liveTelemetry.z - z);
    if (near !== d < 180) setNear(d < 180);
  });
  return (
    <>
      <Box p={[x, y + 2, z]} s={[3, 4, 3]} color="#06b6d4" glow />
      {near && Array.from({ length: 24 }, (_, i) => {
        const a = (i / 24) * Math.PI * 2;
        const bx = x + Math.cos(a) * 30;
        const bz = z + Math.sin(a) * 30;
        return (
          <RigidBody key={i} colliders="hull" mass={12} position={[bx, getTerrainHeight(bx, bz) + 0.8, bz]}>
            <mesh castShadow>
              <cylinderGeometry args={[0.55, 0.55, 1.3, 12]} />
              <meshStandardMaterial color={i % 2 ? '#f97316' : '#f8fafc'} roughness={0.5} metalness={0.3} />
            </mesh>
          </RigidBody>
        );
      })}
      {[-60, -48, -36].map((dz) => (
        <mesh key={dz} position={[x, getTerrainHeight(x, z + dz), z + dz]}>
          <torusGeometry args={[9, 0.35, 8, 32, Math.PI]} />
          <meshBasicMaterial color={[0.3, 3, 3.5]} />
        </mesh>
      ))}
      <Beacon x={x} z={z} color={[0.3, 3, 3.5]} />
    </>
  );
}

function FerrisWheel({ x, z }: { x: number; z: number }) {
  const y = getTerrainHeight(x, z);
  const wheel = useRef<THREE.Group>(null);
  useFrame((_, delta) => {
    if (wheel.current) wheel.current.rotation.z += Math.min(delta, 0.05) * 0.12;
  });
  return (
    <>
      <Box p={[x - 9, y + 16, z]} s={[2, 32, 2]} color="#e2e8f0" />
      <Box p={[x + 9, y + 16, z]} s={[2, 32, 2]} color="#e2e8f0" />
      <group ref={wheel} position={[x, y + 32, z + 2]}>
        <mesh>
          <torusGeometry args={[26, 0.5, 8, 64]} />
          <meshBasicMaterial color={[3, 0.5, 2]} />
        </mesh>
        {Array.from({ length: 12 }, (_, i) => (
          <group key={i} rotation={[0, 0, (i / 12) * Math.PI * 2]}>
            <mesh position={[0, 13, 0]}>
              <boxGeometry args={[0.3, 26, 0.3]} />
              <meshStandardMaterial color="#cbd5e1" />
            </mesh>
            <mesh position={[0, 26, 0]}>
              <boxGeometry args={[3, 2.4, 2.4]} />
              <meshStandardMaterial color={i % 2 ? '#facc15' : '#38bdf8'} roughness={0.35} />
            </mesh>
          </group>
        ))}
      </group>
    </>
  );
}

export function StuntParks() {
  return (
    <>
      <MegaJump x={-500} z={150} />
      <SkyDeck x={700} z={-200} />
      <DriftArena x={650} z={350} />
      <FerrisWheel x={-900} z={150} />
    </>
  );
}
