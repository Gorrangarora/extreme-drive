'use client';

import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { getTerrainHeight } from '../../world/worldMap';
import { liveTelemetry } from '../../engine/telemetry';

/** Speed pads along the airfield runway: one push each time you enter. */
const PADS = [90, 170, 250].map((z) => ({ x: -680, z }));

export function BoostPads() {
  const active = useRef(-1);
  useFrame(() => {
    const body = liveTelemetry.playerBody;
    const at = PADS.findIndex((p) => Math.abs(liveTelemetry.x - p.x) < 4 && Math.abs(liveTelemetry.z - p.z) < 5);
    if (at === active.current) return;
    active.current = at;
    if (at < 0 || !body) return;
    const push = body.mass() * 9; // about +32 km/h
    body.applyImpulse(
      { x: Math.sin(liveTelemetry.heading) * push, y: 0, z: Math.cos(liveTelemetry.heading) * push },
      true
    );
  });

  return (
    <>
      {PADS.map((p) => (
        <group key={p.z} position={[p.x, getTerrainHeight(p.x, p.z) + 0.16, p.z]}>
          {[-3, 0, 3].map((dz) => (
            <mesh key={dz} position={[0, 0, dz]} rotation={[-Math.PI / 2, 0, 0]}>
              <planeGeometry args={[7, 1.4]} />
              <meshBasicMaterial color={[0.3, 2.6, 3.2]} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-80} />
            </mesh>
          ))}
        </group>
      ))}
    </>
  );
}
