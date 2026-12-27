'use client';

import { useMemo } from 'react';
import * as THREE from 'three';
import { ROAD_NETWORK, getClosestRoad, getTerrainHeight } from '../../world/worldMap';

/** Reflective marker posts along both sides of ground-level highways. Visual only, one draw call each. */
export function RoadScenery() {
  const posts = useMemo(() => {
    const out: THREE.Vector3[] = [];
    for (const seg of ROAD_NETWORK) {
      if (seg.elevated || (seg.kind !== 'highway' && seg.kind !== 'drag')) continue;
      for (let i = 0; i < seg.points.length - 1; i++) {
        const a = seg.points[i];
        const b = seg.points[i + 1];
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        if (len < 1) continue;
        const nx = -(b.z - a.z) / len;
        const nz = (b.x - a.x) / len;
        for (let d = 0; d < len; d += seg.kind === 'drag' ? 20 : 30) {
          for (const side of [-1, 1]) {
            const off = side * (seg.width / 2 + 1.2);
            const x = a.x + ((b.x - a.x) * d) / len + nx * off;
            const z = a.z + ((b.z - a.z) * d) / len + nz * off;
            const road = getClosestRoad(x, z, true);
            if (road && road.distance < road.width / 2 + 0.5) continue; // never inside another road
            out.push(new THREE.Vector3(x, getTerrainHeight(x, z), z));
          }
        }
      }
    }
    return out;
  }, []);

  const place = (height: number) => (mesh: THREE.InstancedMesh | null) => {
    if (!mesh) return;
    const m = new THREE.Matrix4();
    posts.forEach((p, i) => mesh.setMatrixAt(i, m.makeTranslation(p.x, p.y + height, p.z)));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  };

  return (
    <>
      <instancedMesh args={[undefined, undefined, posts.length]} ref={place(0.45)}>
        <boxGeometry args={[0.12, 0.9, 0.12]} />
        <meshStandardMaterial color="#e5e7eb" roughness={0.7} />
      </instancedMesh>
      <instancedMesh args={[undefined, undefined, posts.length]} ref={place(0.98)}>
        <boxGeometry args={[0.14, 0.16, 0.14]} />
        <meshBasicMaterial color={[3, 1.4, 0.2]} />
      </instancedMesh>
    </>
  );
}
