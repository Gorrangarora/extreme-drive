'use client';

import { Suspense, useLayoutEffect, useRef } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { Shadow, Environment, Lightformer } from '@react-three/drei';
import * as THREE from 'three';
import { VehicleModel } from './VehicleModel';
import { useGameStore } from '../engine/store';
import { getVehicleById } from '../vehicles/catalog';

function DisplayCar() {
  const id = useGameStore((s) => s.selectedVehicleId);
  const custom = useGameStore((s) => s.customizations[id]);
  const { width, length } = getVehicleById(id).dimensions;
  const model = useRef<THREE.Group>(null);
  const { camera, size, invalidate } = useThree();

  useLayoutEffect(() => {
    if (!model.current) return;
    const bounds = new THREE.Box3().setFromObject(model.current);
    if (bounds.isEmpty()) return;
    const center = bounds.getCenter(new THREE.Vector3());
    const extent = bounds.getSize(new THREE.Vector3());
    camera.position.copy(center).add(new THREE.Vector3(10, 1.55, 3.3));
    camera.lookAt(center);
    camera.zoom =
      Math.min(size.width / (extent.z + extent.x * 0.25), size.height / (extent.y + extent.x * 0.17)) *
      1.05;
    camera.updateProjectionMatrix();
    invalidate();
  }, [camera, size, id, custom, invalidate]);

  return (
    <>
      <group ref={model}>
        <VehicleModel vehicleId={id} customization={custom} showWeapons={false} neon={false} />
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

export default function Studio() {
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
        <DisplayCar />
      </Suspense>
    </Canvas>
  );
}
