'use client';

import { useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { getAsphaltMaps } from '../../engine/asphaltMaps';
import { liveTelemetry } from '../../engine/telemetry';
import { useGameStore } from '../../engine/store';

/**
 * Applies micro-grain normal relief to opaque textured surfaces lacking custom shaders,
 * tagging visited materials to avoid redundant shader recompiles or full-scene stalls.
 */
export function SurfaceDetail() {
  const wait = useRef(0);
  const checkedMats = useRef(new WeakSet<THREE.Material>());

  useFrame(({ scene }, delta) => {
    wait.current -= delta;
    if (wait.current > 0 || liveTelemetry.speedKmh > 150 || useGameStore.getState().graphicsQuality === 'LOW') return;
    wait.current = 2.5;
    const { normalMap } = getAsphaltMaps();
    const seen = checkedMats.current;

    scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || !mesh.geometry?.attributes?.uv) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (!m || seen.has(m)) continue;
        seen.add(m);
        const mat = m as THREE.MeshStandardMaterial;
        if (
          !mat.isMeshStandardMaterial ||
          mat.normalMap ||
          mat.bumpMap ||
          mat.transparent ||
          mat.userData?.skipSurfaceDetail
        ) {
          continue;
        }
        mat.normalMap = normalMap;
        mat.normalScale.set(0.12, 0.12);
        mat.needsUpdate = true;
      }
    });
  });

  return null;
}
