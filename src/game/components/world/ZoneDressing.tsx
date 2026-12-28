'use client';

import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { ROAD_NETWORK, getBiomeAt, getClosestRoad, getTerrainHeight } from '../../world/worldMap';

type Spot = { x: number; y: number; z: number; r: number };

const clearOfRoads = (x: number, z: number, gap: number) => {
  const road = getClosestRoad(x, z, true);
  return !road || road.distance > road.width / 2 + gap;
};

/** One instanced draw call for every copy of a part, offset from each spot. */
function Parts({
  spots,
  offset,
  children,
}: {
  spots: Spot[];
  offset: [number, number, number];
  children: React.ReactNode;
}) {
  const place = (mesh: THREE.InstancedMesh | null) => {
    if (!mesh) return;
    const o = new THREE.Object3D();
    spots.forEach((s, i) => {
      o.position.set(offset[0], offset[1], offset[2]).applyAxisAngle(THREE.Object3D.DEFAULT_UP, s.r);
      o.position.x += s.x;
      o.position.y += s.y;
      o.position.z += s.z;
      o.rotation.y = s.r;
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  };
  if (spots.length === 0) return null;
  return (
    <instancedMesh args={[undefined, undefined, spots.length]} ref={place}>
      {children}
    </instancedMesh>
  );
}

function billboardTexture(title: string, sub: string, color: string) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#0b1020';
  g.fillRect(0, 0, 512, 256);
  g.strokeStyle = color;
  g.lineWidth = 14;
  g.strokeRect(12, 12, 488, 232);
  g.textAlign = 'center';
  g.fillStyle = color;
  g.font = 'italic 900 78px sans-serif';
  g.fillText(title, 256, 132, 460);
  g.fillStyle = '#e2e8f0';
  g.font = '700 30px sans-serif';
  g.fillText(sub, 256, 194, 460);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Neon billboards beside city roads (coastal palms moved to Poisson-disk VegetationSystem). */
export function ZoneDressing() {
  const boards = useMemo(() => {
    const out: Spot[] = [];
    for (const seg of ROAD_NETWORK) {
      if (seg.elevated) continue;
      for (let i = 0; i < seg.points.length - 1; i++) {
        const a = seg.points[i];
        const b = seg.points[i + 1];
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        const heading = Math.atan2(b.x - a.x, b.z - a.z);
        for (let d = 40; d < len; d += 130) {
          const off = seg.width / 2 + 5;
          const x = a.x + Math.sin(heading) * d + Math.cos(heading) * off;
          const z = a.z + Math.cos(heading) * d - Math.sin(heading) * off;
          if (getBiomeAt(x, z) !== 'city' || !clearOfRoads(x, z, 3)) continue;
          out.push({ x, y: getTerrainHeight(x, z), z, r: heading });
        }
      }
    }
    return out;
  }, []);

  const ads = useMemo(
    () => [
      billboardTexture('EXTREME', 'DRIVE HARDER', '#22d3ee'),
      billboardTexture('NITRO+', 'FEEL THE RUSH', '#f472b6'),
      billboardTexture('APEX TUNING', 'OPEN ALL NIGHT', '#facc15'),
    ],
    []
  );
  useEffect(() => () => ads.forEach((t) => t.dispose()), [ads]);

  return (
    <>
      <Parts spots={boards} offset={[0, 4, 0]}>
        <boxGeometry args={[0.35, 8, 0.35]} />
        <meshStandardMaterial color="#334155" metalness={0.6} roughness={0.4} />
      </Parts>
      {ads.map((tex, k) => {
        const group = boards.filter((_, i) => i % 3 === k);
        return [1, -1].map((side) => (
          <Parts
            key={`${k}${side}`}
            spots={group.map((s) => ({ ...s, r: s.r + (side > 0 ? Math.PI : 0) }))}
            offset={[0, 9.6, 0.2]}
          >
            <planeGeometry args={[7, 3.5]} />
            <meshBasicMaterial map={tex} color={[1.7, 1.7, 1.7]} />
          </Parts>
        ));
      })}
    </>
  );
}
