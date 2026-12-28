'use client';

import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { CylinderCollider, RigidBody } from '@react-three/rapier';
import { alignLinkBetween, solveTwoBoneIK } from '../../physics/ikSolver';
import { getClosestRoad, getTerrainHeight } from '../../world/worldMap';
import { useGameStore } from '../../engine/store';
import { liveTelemetry } from '../../engine/telemetry';

interface CraneSpec {
  id: string;
  x: number;
  z: number;
  phase: number;
  baseHeading: number;
  accent: string;
}

const CRANE_CANDIDATES: CraneSpec[] = [
  { id: 'crane-ind-north', x: -790, z: -135, phase: 0.0, baseHeading: 0.4, accent: '#f59e0b' },
  { id: 'crane-ind-south', x: -895, z: 165, phase: 2.1, baseHeading: -0.9, accent: '#ea580c' },
  { id: 'crane-port-east', x: 1385, z: 245, phase: 4.2, baseHeading: Math.PI * 0.75, accent: '#0284c7' },
];

const _root = new THREE.Vector3(0, 14.5, 0);
const _target = new THREE.Vector3();
const _pole = new THREE.Vector3(0, 1, 0);
const _joint = new THREE.Vector3();
const _end = new THREE.Vector3();
const _pistonAnchor = new THREE.Vector3(0, 9.2, 1.4);
const _pistonAttach = new THREE.Vector3();
const _hoistHook = new THREE.Vector3();

function ArticulatedIKCrane({ spec }: { spec: CraneSpec }) {
  const turretRef = useRef<THREE.Group>(null);
  const upperBoomRef = useRef<THREE.Mesh>(null);
  const foreBoomRef = useRef<THREE.Mesh>(null);
  const pistonRef = useRef<THREE.Mesh>(null);
  const hoistCableRef = useRef<THREE.Mesh>(null);
  const cargoRef = useRef<THREE.Mesh>(null);

  const groundY = useMemo(() => getTerrainHeight(spec.x, spec.z), [spec.x, spec.z]);

  useFrame(({ clock }) => {
    if (useGameStore.getState().paused) return;
    // Distance cull expensive IK matrix updates beyond 650m
    const dx = spec.x - liveTelemetry.x;
    const dz = spec.z - liveTelemetry.z;
    if (dx * dx + dz * dz > 650 * 650) return;

    const t = clock.elapsedTime * 0.45 + spec.phase;
    const yaw = spec.baseHeading + Math.sin(t * 0.7) * 0.85;
    if (turretRef.current) {
      turretRef.current.rotation.y = yaw;
    }

    // Target cargo pickup point in turret local space (z forward)
    const reachZ = 14 + Math.sin(t * 1.15) * 6.5;
    const reachY = 12.5 + Math.cos(t * 1.6) * 4.8;
    _target.set(0, reachY, reachZ);

    // Solve 2-Bone IK boom elbow cleanly with upward pole constraint
    _pole.set(0, 1, -0.25).normalize();
    const { jointPos, endPos } = solveTwoBoneIK(
      _root,
      _target,
      _pole,
      14.5,
      13.5,
      _joint,
      _end
    );

    if (upperBoomRef.current) {
      alignLinkBetween(upperBoomRef.current, _root, jointPos, 0.95);
    }
    if (foreBoomRef.current) {
      alignLinkBetween(foreBoomRef.current, jointPos, endPos, 0.72);
    }
    if (pistonRef.current) {
      _pistonAttach.copy(_root).lerp(jointPos, 0.52);
      alignLinkBetween(pistonRef.current, _pistonAnchor, _pistonAttach, 0.34);
    }

    // Hanging cable + container tracks vertical plumb downward from IK tip
    const dropLen = 5.4 + Math.sin(t * 2.1) * 2.2;
    _hoistHook.set(endPos.x, endPos.y - dropLen, endPos.z);
    if (hoistCableRef.current) {
      alignLinkBetween(hoistCableRef.current, endPos, _hoistHook, 0.14);
    }
    if (cargoRef.current) {
      cargoRef.current.position.set(_hoistHook.x, _hoistHook.y - 1.35, _hoistHook.z);
      cargoRef.current.rotation.y = Math.sin(t * 0.8) * 0.2;
    }
  });

  return (
    <group position={[spec.x, groundY, spec.z]}>
      <RigidBody type="fixed" colliders={false}>
        <CylinderCollider args={[7, 2.2]} position={[0, 7, 0]} />
      </RigidBody>
      {/* Heavy Concrete Pedestal & Lattice Tower */}
      <mesh position={[0, 1.4, 0]} castShadow receiveShadow>
        <boxGeometry args={[4.8, 2.8, 4.8]} />
        <meshStandardMaterial color="#334155" roughness={0.85} />
      </mesh>
      <mesh position={[0, 8.2, 0]} castShadow>
        <cylinderGeometry args={[1.35, 1.8, 12.2, 8]} />
        <meshStandardMaterial color={spec.accent} roughness={0.5} metalness={0.45} />
      </mesh>

      {/* Articulated IK Slewing Turret */}
      <group ref={turretRef}>
        <mesh position={[0, 14.5, -1.2]} castShadow>
          <boxGeometry args={[2.8, 2.4, 4.8]} />
          <meshStandardMaterial color="#1e293b" roughness={0.55} metalness={0.5} />
        </mesh>
        <mesh position={[0, 14.7, -3.4]} castShadow>
          <boxGeometry args={[3.2, 2.0, 1.8]} />
          <meshStandardMaterial color="#475569" roughness={0.7} />
        </mesh>

        {/* Unit cylinders aligned dynamically each frame via 2-Bone IK */}
        <mesh ref={upperBoomRef} castShadow>
          <cylinderGeometry args={[0.55, 0.72, 1, 8]} />
          <meshStandardMaterial color={spec.accent} roughness={0.48} metalness={0.42} />
        </mesh>
        <mesh ref={foreBoomRef} castShadow>
          <cylinderGeometry args={[0.42, 0.56, 1, 8]} />
          <meshStandardMaterial color="#e2e8f0" roughness={0.42} metalness={0.55} />
        </mesh>
        <mesh ref={pistonRef}>
          <cylinderGeometry args={[0.55, 0.55, 1, 8]} />
          <meshStandardMaterial color="#cbd5e1" roughness={0.22} metalness={0.85} />
        </mesh>
        <mesh ref={hoistCableRef}>
          <cylinderGeometry args={[0.5, 0.5, 1, 6]} />
          <meshStandardMaterial color="#18181b" roughness={0.6} />
        </mesh>
        <mesh ref={cargoRef} castShadow>
          <boxGeometry args={[2.6, 2.6, 5.8]} />
          <meshStandardMaterial color={spec.accent} roughness={0.65} metalness={0.28} />
        </mesh>
      </group>
    </group>
  );
}

/**
 * Environmental articulated Inverse Kinematics (IK) harbor & freight gantry cranes.
 */
export function ArticulatedIKProps() {
  const validCranes = useMemo(
    () =>
      CRANE_CANDIDATES.filter((c) => {
        const road = getClosestRoad(c.x, c.z, true);
        return !road || road.distance >= road.width * 0.5 + 8;
      }),
    []
  );

  return (
    <group>
      {validCranes.map((spec) => (
        <ArticulatedIKCrane key={spec.id} spec={spec} />
      ))}
    </group>
  );
}
