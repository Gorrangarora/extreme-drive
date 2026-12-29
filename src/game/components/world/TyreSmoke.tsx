'use client';

import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { liveTelemetry } from '../../engine/telemetry';
import { getNeonUnderglowTexture } from '../../engine/textures';

const COUNT = 40;
const LIFE = 1.4;

/** Soft drifting puffs from the rear tyres when the car slides. Visual only. */
export function TyreSmoke() {
  const puffs = useMemo(() => Array.from({ length: COUNT }, () => {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: getNeonUnderglowTexture(), color: '#b8bcc4', transparent: true, depthWrite: false,
    }));
    sprite.visible = false;
    return { sprite, age: LIFE };
  }), []);
  useEffect(() => () => puffs.forEach((p) => p.sprite.material.dispose()), [puffs]);
  const last = useRef({ x: 0, z: 0, next: 0, wait: 0 });

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const { x, y, z, heading, speedKmh, isDrifting, tyreContact } = liveTelemetry;
    const l = last.current;
    const dx = x - l.x;
    const dz = z - l.z;
    const moved = Math.hypot(dx, dz);
    // Slip = how far the direction of travel differs from where the nose points
    const along = moved > 0 ? Math.abs(dx * Math.sin(heading) + dz * Math.cos(heading)) / moved : 1;
    l.x = x;
    l.z = z;
    l.wait -= dt;
    if (
      tyreContact &&
      speedKmh > 22 &&
      moved < 5 &&
      (isDrifting || along < 0.95) &&
      l.wait <= 0
    ) {
      l.wait = 0.032;
      const p = puffs[l.next++ % COUNT];
      p.age = 0;
      const side = l.next % 2 ? 0.8 : -0.8;
      p.sprite.position.set(
        x - Math.sin(heading) * 1.6 + Math.cos(heading) * side,
        y + 0.35,
        z - Math.cos(heading) * 1.6 - Math.sin(heading) * side
      );
    }
    for (const p of puffs) {
      p.age += dt;
      const t = p.age / LIFE;
      p.sprite.visible = t < 1;
      if (t >= 1) continue;
      p.sprite.position.y += dt * 0.7;
      p.sprite.scale.setScalar(0.8 + t * 3.2);
      p.sprite.material.opacity = 0.45 * (1 - t);
    }
  });

  return (
    <>
      {puffs.map((p, i) => (
        <primitive key={i} object={p.sprite} />
      ))}
    </>
  );
}
