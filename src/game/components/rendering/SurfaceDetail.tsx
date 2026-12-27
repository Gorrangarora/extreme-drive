'use client';

import { useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { getAsphaltMaps } from '../../engine/asphaltMaps';
import { useGameStore } from '../../engine/store';

/** Gives every opaque, textured-coordinate surface without its own relief a fine-grain normal map. */
export function SurfaceDetail() {
  const wait = useRef(0);
  useFrame(({ scene }, delta) => {
    wait.current -= delta;
    if (wait.current > 0 || useGameStore.getState().graphicsQuality === 'LOW') return;
    wait.current = 2; // new chunks and vehicles are picked up on the next pass
    const { normalMap } = getAsphaltMaps();
    scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || !mesh.geometry.attributes.uv) return;
      for (const m of [mesh.material].flat()) {
        const mat = m as THREE.MeshStandardMaterial;
        if (!mat.isMeshStandardMaterial || mat.normalMap || mat.bumpMap || mat.transparent) continue;
        mat.normalMap = normalMap;
        mat.normalScale.set(0.12, 0.12);
        mat.needsUpdate = true;
      }
    });
  });
  return null;
}
