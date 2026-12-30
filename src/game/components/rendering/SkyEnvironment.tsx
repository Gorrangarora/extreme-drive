'use client';

import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { liveTelemetry } from '../../engine/telemetry';

/** Small generated HDR sky used for image-based ambient light and reflections. */
export function SkyEnvironment() {
  const scene = useThree((s) => s.scene);
  const texture = useMemo(() => {
    const w = 64, h = 32;
    const data = new Float32Array(w * h * 4);
    const zenith = new THREE.Color('#4a86d8');
    const horizon = new THREE.Color('#d8ecf8');
    const ground = new THREE.Color('#4a4a44');
    const c = new THREE.Color();
    for (let y = 0; y < h; y++) {
      const up = (y / (h - 1)) * 2 - 1; // row 0 is straight down
      for (let x = 0; x < w; x++) {
        if (up < 0) c.copy(horizon).lerp(ground, Math.min(1, -up * 4));
        else c.copy(horizon).lerp(zenith, Math.sqrt(up));
        const sun = Math.exp(-((x - 12) ** 2 + (y - 24) ** 2) / 5) * 8;
        data.set([c.r + sun, c.g + sun * 0.9, c.b + sun * 0.7, 1], (y * w + x) * 4);
      }
    }
    const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.FloatType);
    t.mapping = THREE.EquirectangularReflectionMapping;
    t.magFilter = t.minFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    return t;
  }, []);

  useEffect(() => {
    const previous = scene.environment;
    scene.environment = texture;
    return () => {
      scene.environment = previous;
      scene.environmentIntensity = 1;
      texture.dispose();
    };
  }, [scene, texture]);

  useFrame(({ scene: s }) => {
    const sun = Math.sin(((liveTelemetry.timeOfDay - 6) / 24) * Math.PI * 2);
    s.environmentIntensity = 0.08 + 0.42 * THREE.MathUtils.clamp(sun * 2, 0, 1);
  });

  return null;
}
