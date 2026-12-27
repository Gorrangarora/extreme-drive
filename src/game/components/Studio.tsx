'use client';

import { Suspense, useLayoutEffect, useRef } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { Shadow, Environment, Lightformer } from '@react-three/drei';
import * as THREE from 'three';
import { VehicleModel } from './VehicleModel';
import { useGameStore } from '../engine/store';
import { getVehicleById, type VehicleCustomization } from '../vehicles/catalog';

interface StudioProps {
  draft?: VehicleCustomization;
  view?: 'body' | 'wheels' | 'rear' | 'front';
  weapons?: boolean;
  lights?: boolean;
  rotation?: number;
}

function DisplayCar({
  draft,
  view = 'body',
  weapons = false,
  lights = false,
  rotation = 0,
}: StudioProps) {
  const id = useGameStore((s) => draft?.vehicleId ?? s.selectedVehicleId);
  const custom = useGameStore((s) => draft ?? s.customizations[id]);
  const { width, length } = getVehicleById(id).dimensions;
  const model = useRef<THREE.Group>(null);
  const { camera, size, invalidate } = useThree();

  useLayoutEffect(() => {
    if (!model.current) return;
    const bounds = new THREE.Box3().setFromObject(model.current);
    if (bounds.isEmpty()) return;
    const center = bounds.getCenter(new THREE.Vector3());
    const extent = bounds.getSize(new THREE.Vector3());
    const dims = getVehicleById(id).dimensions;
    const wheel = view === 'wheels';
    if (wheel) center.set(dims.trackWidth, dims.wheelRadius, dims.wheelBase);
    const angle = rotation + (view === 'rear' ? -1.02 : view === 'front' ? 1.02 : 0.32);
    camera.position
      .copy(center)
      .add(new THREE.Vector3(10 * Math.cos(angle), wheel ? 0.65 : 1.55, 10 * Math.sin(angle)));
    camera.lookAt(center);
    const span = Math.abs(Math.cos(angle)) * extent.z + Math.abs(Math.sin(angle)) * extent.x;
    camera.zoom = wheel
      ? Math.min(size.width, size.height) / (dims.wheelRadius * 3.75)
      : Math.min(
          size.width / span,
          size.height /
            (extent.y +
              0.16 * (extent.x * Math.abs(Math.cos(angle)) + extent.z * Math.abs(Math.sin(angle)))),
        ) * (draft ? 0.94 : 1.01);
    camera.updateProjectionMatrix();
    invalidate();
  }, [camera, size, id, custom, invalidate, view, rotation, draft]);

  return (
    <>
      <group ref={model}>
        <VehicleModel vehicleId={id} customization={custom} showWeapons={weapons} neon={lights} />
      </group>
      <Shadow
        position={[0, 0, 0]}
        scale={[width * 1.7, length * 1.38, 1]}
        colorStop={0.37}
        opacity={0.63}
      />
      <Shadow
        position={[0, 0.005, 0]}
        scale={[width * 1.15, length * 1.12, 1]}
        colorStop={0.52}
        opacity={0.75}
      />
    </>
  );
}

export default function Studio(props: StudioProps) {
  return (
    <Canvas orthographic frameloop="demand" gl={{ alpha: true, antialias: true }} dpr={[1, 2]}>
      <hemisphereLight intensity={1.25} color="#fffdf7" groundColor="#97968f" />
      <directionalLight position={[4, 6, 3]} intensity={2.15} />
      <Environment resolution={128} frames={1}>
        <Lightformer
          intensity={3}
          position={[0, 4, 0]}
          rotation={[Math.PI / 2, 0, 0]}
          scale={[10, 6, 1]}
        />
        <Lightformer
          intensity={2}
          position={[6, 2, 0]}
          rotation={[0, -Math.PI / 2, 0]}
          scale={[12, 1.5, 1]}
        />
        <Lightformer
          intensity={4}
          position={[-6, 3, 0]}
          rotation={[0, Math.PI / 2, 0]}
          scale={[8, 3, 1]}
        />
      </Environment>
      <Suspense fallback={null}>
        <DisplayCar {...props} />
      </Suspense>
    </Canvas>
  );
}
