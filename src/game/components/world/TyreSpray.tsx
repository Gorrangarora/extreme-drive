'use client';

import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { liveTelemetry } from '../../engine/telemetry';
import { getNeonUnderglowTexture } from '../../engine/textures';

import { useGameStore } from '../../engine/store';
import { getVehicleById } from '../../vehicles/catalog';

const COUNT = 48;
const LIFE = 0.46;

/** Dry smoke is emitted by PlayerCar. Batch wet wheel spray into a single draw. */
export function TyreSpray() {
  const weather = useGameStore((s) => s.weather);
  return weather === 'rain' ? <SprayTrail /> : null;
}

function SprayTrail() {
  const vehicleId = useGameStore((s) => s.selectedVehicleId);
  const { trackWidth, wheelBase } = getVehicleById(vehicleId).dimensions;
  const positions = useMemo(() => new Float32Array(COUNT * 3).fill(-10000), []);
  const colors = useMemo(() => new Float32Array(COUNT * 4), []);
  const ages = useMemo(() => new Float32Array(COUNT).fill(LIFE), []);
  const cloud = useRef<THREE.Points>(null);
  const emission = useRef({ next: 0, wait: 0 });

  useFrame((_, delta) => {
    if (!cloud.current || useGameStore.getState().paused) return;
    const { x, y, z, speedKmh, heading, tyreContact, surface } = liveTelemetry;
    const dt = Math.min(delta, 0.05);
    const state = emission.current;
    state.wait -= dt;
    if (tyreContact && speedKmh > 24 && state.wait <= 0 &&
        (surface === 'asphalt' || surface === 'concrete' || surface === 'wood')) {
      state.wait = 0.022;
      const sin = Math.sin(heading);
      const cos = Math.cos(heading);
      for (const side of [-trackWidth, trackWidth]) {
        const i = state.next++ % COUNT;
        ages[i] = 0;
        positions[i * 3] = x - sin * wheelBase + cos * side;
        positions[i * 3 + 1] = y + 0.19;
        positions[i * 3 + 2] = z - cos * wheelBase - sin * side;
        colors.set([0.55, 0.62, 0.68], i * 4);
      }
    }
    let active = false;
    for (let i = 0; i < COUNT; i++) {
      if (ages[i] >= LIFE) continue;
      ages[i] += dt;
      positions[i * 3 + 1] += dt * 1.15;
      colors[i * 4 + 3] = Math.min(0.29, speedKmh * 0.002) * Math.max(0, 1 - ages[i] / LIFE);
      active = true;
    }
    cloud.current.visible = active;
    if (active) {
      cloud.current.geometry.attributes.position.needsUpdate = true;
      cloud.current.geometry.attributes.color.needsUpdate = true;
    }
  });

  return (
    <points ref={cloud} frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
        <bufferAttribute attach="attributes-color" args={[colors, 4]} />
      </bufferGeometry>
      <pointsMaterial map={getNeonUnderglowTexture()} vertexColors transparent depthWrite={false} size={2.2} />
    </points>
  );
}
