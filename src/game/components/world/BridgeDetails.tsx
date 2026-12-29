'use client';

import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { liveTelemetry } from '../../engine/telemetry';
import type { BridgeSpec } from '../../world/worldMap';

export function suspensionDeckY(bridge: BridgeSpec, z: number) {
  const half = Math.abs(bridge.start.z - bridge.end.z) / 2;
  return THREE.MathUtils.lerp(bridge.start.y, bridge.deckY, THREE.MathUtils.clamp((half - Math.abs(z)) / 80, 0, 1));
}

/** The two cable runs, hangers and anchor ties share a cylinder buffer. */
export function SuspensionCables({ bridge }: { bridge: BridgeSpec }) {
  const transforms = useMemo(() => {
    const matrices: THREE.Matrix4[] = [];
    const up = new THREE.Vector3(0, 1, 0);
    const half = Math.abs(bridge.start.z - bridge.end.z) / 2;
    const tower = 68;
    const cableY = (z: number) => {
      const d = Math.abs(z);
      if (d <= tower) return 22 + 28 * (d / tower) ** 2;
      const t = (d - tower) / (half - tower);
      return THREE.MathUtils.lerp(50, bridge.start.y, t) - 11 * t * (1 - t);
    };
    for (const side of [-1, 1]) {
      const x = side * (bridge.width / 2 + 1.9);
      const connect = (a: THREE.Vector3, b: THREE.Vector3, r: number) => {
        const delta = b.clone().sub(a);
        const scale = new THREE.Vector3(r, delta.length() + 0.04, r);
        const q = new THREE.Quaternion().setFromUnitVectors(up, delta.normalize());
        matrices.push(new THREE.Matrix4().compose(a.lerp(b, 0.5), q, scale));
      };
      for (let z = -half; z < half; z += 4) {
        connect(new THREE.Vector3(x, cableY(z), z), new THREE.Vector3(x, cableY(z + 4), z + 4), 0.22);
        if (z % 8 === 0 && Math.abs(z) < half - 4) {
          connect(new THREE.Vector3(x, cableY(z), z),
            new THREE.Vector3(x - side * 1.35, suspensionDeckY(bridge, z) + 1, z), 0.067);
        }
      }
    }
    return matrices;
  }, [bridge]);
  return (
    <instancedMesh args={[undefined, undefined, transforms.length]} castShadow ref={(mesh) => {
      if (!mesh) return;
      transforms.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    }}>
      <cylinderGeometry args={[1, 1, 1, 8]} />
      <meshStandardMaterial color="#ad4837" roughness={0.52} metalness={0.36} />
    </instancedMesh>
  );
}

type Lamp = { x: number; y: number; z: number; rotY: number };

/** Reuse four unshadowed lights. Keep the light count stable across dusk and dawn. */
export function StreetLighting({ lamps }: { lamps: Lamp[] }) {
  const group = useRef<THREE.Group>(null);
  const bulbs = useMemo(() => lamps.map((l) => ({
    position: new THREE.Vector3(l.x + Math.sin(l.rotY) * 1.75, l.y + 7.45, l.z + Math.cos(l.rotY) * 1.75),
    distance: Infinity,
  })), [lamps]);
  const last = useRef(new THREE.Vector2(Infinity, Infinity));
  useFrame(() => {
    if (!group.current) return;
    const { x, z, timeOfDay } = liveTelemetry;
    const night = THREE.MathUtils.smoothstep(Math.abs(timeOfDay - 12), 5.45, 6.35);
    if (night > 0 && Math.hypot(x - last.current.x, z - last.current.y) > 5) {
      last.current.set(x, z);
      for (const b of bulbs) b.distance = (x - b.position.x) ** 2 + (z - b.position.z) ** 2;
      bulbs.sort((a, b) => a.distance - b.distance);
    }
    group.current.children.forEach((child, i) => {
      const lamp = child as THREE.PointLight;
      const bulb = bulbs[i];
      if (!bulb) {
        lamp.visible = false;
        return;
      }
      lamp.position.copy(bulb.position);
      const distance = Math.hypot(x - lamp.position.x, z - lamp.position.z);
      const intensity = night * 185 * (1 - THREE.MathUtils.smoothstep(distance, 26, 48));
      lamp.visible = intensity > 0.5;
      lamp.intensity = intensity;
    });
  });
  return (
    <group ref={group}>
      {[0, 1, 2, 3].map((i) => (
        <pointLight key={i} color="#ffdbac" intensity={0} distance={24} decay={2} />
      ))}
    </group>
  );
}
