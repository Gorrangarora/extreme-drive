'use client';

import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';

/** Small generated HDR sky used for image-based ambient light and reflections. */
export function SkyEnvironment() {
  const scene = useThree((s) => s.scene);
  const texture = useMemo(() => {
    const w = 512, h = 256;
    const data = new Float32Array(w * h * 4);
    const zenith = new THREE.Color('#4a86d8');
    const horizon = new THREE.Color('#ffebd2');
    const ground = new THREE.Color('#4a4a44');
    const c = new THREE.Color();
    for (let y = 0; y < h; y++) {
      const up = (y / (h - 1)) * 2 - 1; // row 0 is straight down
      for (let x = 0; x < w; x++) {
        if (up < 0) c.copy(horizon).lerp(ground, Math.min(1, -up * 4));
        else c.copy(horizon).lerp(zenith, Math.sqrt(up));
        // Angular contrast lets curved paint and glass pick up narrow vertical
        // highlights without rendering six additional cameras for a cube map.
        const block = Math.floor(x / 13);
        const height = .06 + .28 * (.5 + .5 * Math.sin(block * 19.78));
        const side = Math.abs(Math.sin(x / w * 2 * Math.PI));
        if (up > -.09 && up < height * side && x % 13 < 12) {
          const frame = x % 13 === 0 || y % 5 === 0;
          c.multiplyScalar(frame ? .75 : .12 + .19 * ((block * 7) % 4));
          if (!frame && (x + y) % 17 === 0) c.multiplyScalar(2.4);
        }
        const sun = Math.exp(-((x - 271) ** 2 + (y - 157) ** 2) / 24) * 15;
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

  return null;
}
