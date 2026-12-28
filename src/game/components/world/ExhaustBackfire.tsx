'use client';

import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { liveTelemetry } from '../../engine/telemetry';
import { getNeonUnderglowTexture } from '../../engine/textures';

/** Two short flames behind the car on each upshift at speed. Visual only. */
export function ExhaustBackfire() {
  const flames = useMemo(
    () => [-0.55, 0.55].map((side) => {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
        map: getNeonUnderglowTexture(), color: new THREE.Color(6, 2.2, 0.4),
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      }));
      sprite.visible = false;
      return { sprite, side };
    }),
    []
  );
  useEffect(() => () => flames.forEach((f) => f.sprite.material.dispose()), [flames]);
  const state = useRef({ gear: 0, left: 0 });

  useFrame((_, delta) => {
    const { x, y, z, heading, gear, speedKmh } = liveTelemetry;
    const s = state.current;
    if (Number(gear) > s.gear && speedKmh > 60) s.left = 0.14;
    s.gear = Number(gear) || 0;
    s.left -= delta;
    for (const { sprite, side } of flames) {
      sprite.visible = s.left > 0;
      if (!sprite.visible) continue;
      sprite.position.set(
        x - Math.sin(heading) * 2.45 + Math.cos(heading) * side,
        y + 0.45,
        z - Math.cos(heading) * 2.45 - Math.sin(heading) * side
      );
      sprite.scale.setScalar(0.5 + Math.random() * 0.5);
    }
  });

  return (
    <>
      {flames.map((f) => (
        <primitive key={f.side} object={f.sprite} />
      ))}
    </>
  );
}
