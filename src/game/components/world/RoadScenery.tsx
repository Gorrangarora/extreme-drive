'use client';

import { useMemo } from 'react';
import * as THREE from 'three';
import { CuboidCollider, RigidBody } from '@react-three/rapier';
import {
  BRIDGES,
  CHUNK_SIZE,
  ROAD_NETWORK,
  STUNT_RAMPS,
  WORLD_HALF_SIZE,
  WORLD_LANDMARKS,
  getClosestRoad,
  getRoadSplineCache,
  getTerrainHeight,
} from '../../world/worldMap';

/**
 * Highway delineator reflector posts + solid spline-aligned steel W-beam guardrails
 * along curved highways, mountain hairpins, and alpine passes — keeping bridge exits open to ground.
 */
export function RoadScenery({
  playerChunkX = 9,
  playerChunkZ = 9,
}: {
  playerChunkX?: number;
  playerChunkZ?: number;
}) {
  const { posts, railPosts, railBeams, railColliders } = useMemo(() => {
    const postsOut: THREE.Vector3[] = [];
    const railPostMats: THREE.Matrix4[] = [];
    const railBeamMats: THREE.Matrix4[] = [];
    const collidersOut: Array<{
      cx: number;
      cz: number;
      pos: [number, number, number];
      quat: [number, number, number, number];
      halfLen: number;
    }> = [];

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
            if (road && road.distance < road.width / 2 + 0.5) continue;
            postsOut.push(new THREE.Vector3(x, getTerrainHeight(x, z), z));
          }
        }
      }
    }

    // Spline-following steel guardrails on steep mountains, alpine loops, and banked curves
    const splines = getRoadSplineCache();
    const yUp = new THREE.Vector3(0, 1, 0);
    const zFwd = new THREE.Vector3(0, 0, 1);

    for (const entry of splines) {
      const { seg, frames } = entry;
      if (seg.elevated || seg.kind === 'city' || seg.kind === 'dirt' || seg.kind === 'drag') {
        continue;
      }
      const needBoth = seg.kind === 'mountain' || seg.kind === 'snow';
      const off = seg.width * 0.5 + 1.05;

      for (const side of [-1, 1]) {
        let prevRailPt: THREE.Vector3 | null = null;
        for (let i = 0; i < frames.length; i++) {
          const f = frames[i];
          const isOuterBank = Math.abs(f.curvature) > 0.0025 && Math.sign(f.curvature) === side;
          if (!needBoth && !isOuterBank) {
            prevRailPt = null;
            continue;
          }

          const wx = f.x + f.rx * side * off;
          const wz = f.z + f.rz * side * off;

          // Keep open ground access right after bridges (105m exit apron) and before bridge entries (50m)
          if (
            BRIDGES.some(
              (br) =>
                Math.hypot(wx - br.start.x, wz - br.start.z) < 50 ||
                Math.hypot(wx - br.end.x, wz - br.end.z) < 105
            )
          ) {
            prevRailPt = null;
            continue;
          }

          // Never block intersections, crossovers, garages, or stunt runways
          const nearest = getClosestRoad(wx, wz, true);
          if (nearest && nearest.distance < nearest.width * 0.5 + 1.0) {
            prevRailPt = null;
            continue;
          }
          if (WORLD_LANDMARKS.some((lm) => Math.hypot(wx - lm.x, wz - lm.z) < 28)) {
            prevRailPt = null;
            continue;
          }
          if (STUNT_RAMPS.some((rmp) => Math.hypot(wx - rmp.x, wz - rmp.z) < 32)) {
            prevRailPt = null;
            continue;
          }

          const wy = getTerrainHeight(wx, wz);
          const pt = new THREE.Vector3(wx, wy, wz);

          // Vertical I-beam support post
          const postM = new THREE.Matrix4().compose(
            new THREE.Vector3(wx, wy + 0.42, wz),
            new THREE.Quaternion(),
            new THREE.Vector3(1, 1, 1)
          );
          railPostMats.push(postM);

          // Corrugated horizontal steel rail spanning from prevRailPt -> pt + physical collider
          if (prevRailPt) {
            const delta = pt.clone().sub(prevRailPt);
            const dist = delta.length();
            if (dist > 0.5 && dist < 24) {
              const mid = prevRailPt.clone().lerp(pt, 0.5);
              const beamPos = mid.clone();
              beamPos.y += 0.68;
              const q = new THREE.Quaternion().setFromUnitVectors(zFwd, delta.clone().normalize());
              railBeamMats.push(
                new THREE.Matrix4().compose(beamPos, q, new THREE.Vector3(1, 1, dist + 0.25))
              );
              collidersOut.push({
                cx: mid.x,
                cz: mid.z,
                pos: [mid.x, mid.y + 0.72, mid.z],
                quat: [q.x, q.y, q.z, q.w],
                halfLen: dist * 0.5 + 0.16,
              });
            }
          }
          prevRailPt = pt;
          void yUp;
        }
      }
    }

    return {
      posts: postsOut,
      railPosts: railPostMats,
      railBeams: railBeamMats,
      railColliders: collidersOut,
    };
  }, []);

  const chunkCenterX = -WORLD_HALF_SIZE + (playerChunkX + 0.5) * CHUNK_SIZE;
  const chunkCenterZ = -WORLD_HALF_SIZE + (playerChunkZ + 0.5) * CHUNK_SIZE;
  const activeRailColliders = useMemo(
    () =>
      railColliders.filter(
        (rc) =>
          Math.abs(rc.cx - chunkCenterX) <= 360 && Math.abs(rc.cz - chunkCenterZ) <= 360
      ),
    [railColliders, chunkCenterX, chunkCenterZ]
  );

  const placePosts = (height: number) => (mesh: THREE.InstancedMesh | null) => {
    if (!mesh) return;
    const m = new THREE.Matrix4();
    posts.forEach((p, i) => mesh.setMatrixAt(i, m.makeTranslation(p.x, p.y + height, p.z)));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  };

  const applyMatrices = (mats: THREE.Matrix4[]) => (mesh: THREE.InstancedMesh | null) => {
    if (!mesh) return;
    mats.forEach((mat, i) => mesh.setMatrixAt(i, mat));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  };

  return (
    <>
      <instancedMesh args={[undefined, undefined, posts.length]} ref={placePosts(0.45)}>
        <boxGeometry args={[0.12, 0.9, 0.12]} />
        <meshStandardMaterial color="#e5e7eb" roughness={0.7} />
      </instancedMesh>
      <instancedMesh args={[undefined, undefined, posts.length]} ref={placePosts(0.98)}>
        <boxGeometry args={[0.14, 0.16, 0.14]} />
        <meshBasicMaterial color={[3, 1.4, 0.2]} />
      </instancedMesh>
      {railPosts.length > 0 && (
        <instancedMesh
          args={[undefined, undefined, railPosts.length]}
          ref={applyMatrices(railPosts)}
          castShadow
        >
          <boxGeometry args={[0.14, 0.86, 0.14]} />
          <meshStandardMaterial color="#64748b" metalness={0.7} roughness={0.42} />
        </instancedMesh>
      )}
      {railBeams.length > 0 && (
        <instancedMesh
          args={[undefined, undefined, railBeams.length]}
          ref={applyMatrices(railBeams)}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[0.12, 0.28, 1]} />
          <meshStandardMaterial color="#cbd5e1" metalness={0.78} roughness={0.32} />
        </instancedMesh>
      )}
      {activeRailColliders.length > 0 && (
        <RigidBody
          name="road-barrier"
          type="fixed"
          colliders={false}
          friction={0.04}
          restitution={0.14}
        >
          {activeRailColliders.map((rc, idx) => (
            <CuboidCollider
              key={`rbc-${idx}`}
              position={rc.pos}
              quaternion={rc.quat}
              args={[0.35, 0.95, rc.halfLen]}
            />
          ))}
        </RigidBody>
      )}
    </>
  );
}
