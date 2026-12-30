'use client';

import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { liveTelemetry } from '../../engine/telemetry';

const COUNT = 40;
const LIFE = 1.4;

/** Lumpy, soft-edged puff so overlapping sprites read as a billowing volume. */
function smokeTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  for (let i = 0; i < 28; i++) {
    const angle = i * 2.4;
    const radius = 34 * Math.sqrt(i / 28);
    const x = 64 + Math.cos(angle) * radius;
    const y = 64 + Math.sin(angle) * radius;
    const shade = 190 + ((i * 37) % 60);
    const g = ctx.createRadialGradient(x, y, 0, x, y, 28);
    g.addColorStop(0, `rgba(${shade},${shade},${shade},0.35)`);
    g.addColorStop(1, `rgba(${shade},${shade},${shade},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Soft drifting puffs from the rear tyres when the car slides. Visual only. */
export function TyreSmoke() {
  const map = useMemo(() => smokeTexture(), []);
  useEffect(() => () => map.dispose(), [map]);
  const puffs = useMemo(() => Array.from({ length: COUNT }, () => {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map, color: '#b8bcc4', transparent: true, depthWrite: false,
    }));
    sprite.visible = false;
    return { sprite, age: LIFE };
  }), [map]);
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
      p.sprite.material.rotation = Math.random() * Math.PI * 2;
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
      p.sprite.material.rotation += dt * (0.4 + (1 - t));
      p.sprite.material.opacity = 0.55 * Math.min(1, t * 8) * (1 - t);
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
