'use client';

import { applyCombatDamage } from '../../combat/combatSystem';

import { audioEngine } from '../../engine/audio';

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import {
  WORLD_LANDMARKS,
  getClosestRoad,
  getTerrainHeight,
} from '../../world/worldMap';
import {
  CITY_SIGNAL_INTERSECTIONS,
  getTrafficSignalState,
} from '../../traffic/trafficSystem';
import { liveTelemetry } from '../../engine/telemetry';
import { useGameStore } from '../../engine/store';

interface PedestrianSeed {
  x: number;
  z: number;
  vx: number;
  vz: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  phase: number;
  speed: number;
  shirt: string;
  pants: string;
  skin: string;
  hair: string;
}

const SKIN_TONES = ['#fdd8b4', '#f1c27d', '#e0ac69', '#c68642', '#8d5524'];
const SHIRT_COLORS = [
  '#ef4444',
  '#3b82f6',
  '#10b981',
  '#f59e0b',
  '#8b5cf6',
  '#ec4899',
  '#f8fafc',
  '#06b6d4',
  '#475569',
  '#84cc16',
];
const PANTS_COLORS = ['#1e293b', '#334155', '#111827', '#3f3f46', '#1e3a8a'];
const HAIR_COLORS = ['#111827', '#451a03', '#78350f', '#d97706', '#27272a'];

function generatePedestrians(): PedestrianSeed[] {
  const out: PedestrianSeed[] = [];
  let idx = 0;

  const pushWalker = (
    x: number,
    z: number,
    alongX: boolean,
    spanMin: number,
    spanMax: number,
    speed = 1.45
  ) => {
    const road = getClosestRoad(x, z, true);
    if (road && road.distance < road.width * 0.5 + 1.4) return;
    if (WORLD_LANDMARKS.some((lm) => lm.kind === 'garage' && Math.hypot(x - lm.x, z - lm.z) < 16)) {
      return;
    }
    const dir = idx % 2 === 0 ? 1 : -1;
    out.push({
      x,
      z,
      vx: alongX ? dir * speed : 0,
      vz: alongX ? 0 : dir * speed,
      minX: alongX ? spanMin : x - 2,
      maxX: alongX ? spanMax : x + 2,
      minZ: alongX ? z - 2 : spanMin,
      maxZ: alongX ? z + 2 : spanMax,
      phase: idx * 0.73,
      speed,
      shirt: SHIRT_COLORS[idx % SHIRT_COLORS.length],
      pants: PANTS_COLORS[(idx * 3) % PANTS_COLORS.length],
      skin: SKIN_TONES[(idx * 7) % SKIN_TONES.length],
      hair: HAIR_COLORS[(idx * 5) % HAIR_COLORS.length],
    });
    idx++;
  };

  // 1. Dense Urban Downtown & Midtown Sidewalk Walkers
  const sidewalkOffsets = [-153, -127, -14.5, 14.5, 127, 153, 267, 293, -293, -267];
  for (const lane of sidewalkOffsets) {
    for (let pos = -265; pos <= 265; pos += 44) {
      pushWalker(pos, lane, true, -275, 275, 1.35 + (idx % 4) * 0.16);
      pushWalker(lane, pos + 14, false, -275, 275, 1.35 + (idx % 3) * 0.18);
      if (out.length >= 115) break;
    }
    if (out.length >= 115) break;
  }

  // 2. Plazas, Parks, Malls, Market, Amusement Promenade, Coastal & Countryside Villages
  const plazaWalks: Array<{ cx: number; cz: number; count: number; radius: number }> = [
    { cx: 210, cz: -210, count: 14, radius: 34 }, // Verdant Central Park
    { cx: 210, cz: 70, count: 10, radius: 24 }, // Grand Central Mall
    { cx: 70, cz: 210, count: 10, radius: 24 }, // Horizon Street Market
    { cx: 520, cz: 192, count: 12, radius: 28 }, // Amusement Park Walkway
    { cx: -210, cz: 210, count: 8, radius: 30 }, // Sunrise Colonies
    { cx: 1605, cz: 20, count: 10, radius: 42 }, // Coastal Boardwalk
    { cx: -1460, cz: -140, count: 8, radius: 35 }, // Countryside Village
  ];
  for (const pl of plazaWalks) {
    for (let k = 0; k < pl.count; k++) {
      const a = (k / pl.count) * Math.PI * 2;
      const px = pl.cx + Math.cos(a) * (6 + (k % 3) * (pl.radius * 0.3));
      const pz = pl.cz + Math.sin(a) * (6 + (k % 3) * (pl.radius * 0.3));
      pushWalker(
        px,
        pz,
        k % 2 === 0,
        k % 2 === 0 ? pl.cx - pl.radius : pl.cz - pl.radius,
        k % 2 === 0 ? pl.cx + pl.radius : pl.cz + pl.radius,
        1.25 + (k % 3) * 0.22
      );
    }
  }

  return out;
}

/**
 * Renders animated 3D articulated walking humans (sidewalks, parks, plazas, boardwalks)
 * and uniformed Traffic Police officers standing cleanly beside signalized intersections
 * directing traffic in sync with signal lights.
 */
export function CrowdAndPolice() {
  const paused = useGameStore((s) => s.paused);

  const pedestrians = useMemo(() => generatePedestrians(), []);
  const policeOfficers = useMemo(
    () =>
      CITY_SIGNAL_INTERSECTIONS.map((inter, idx) => {
        const px = inter.x + 12.6;
        const pz = inter.z + 12.6;
        return {
          idx,
          x: px,
          y: getTerrainHeight(px, pz),
          z: pz,
          facing: Math.atan2(inter.x - px, inter.z - pz),
        };
      }),
    []
  );

  // Pivoted geometries (limb origin at hip/shoulder so swinging looks completely natural)
  const geos = useMemo(() => {
    const legGeo = new THREE.BoxGeometry(0.13, 0.56, 0.14);
    legGeo.translate(0, -0.28, 0);
    const armGeo = new THREE.BoxGeometry(0.1, 0.46, 0.11);
    armGeo.translate(0, -0.22, 0);
    const batonArmGeo = new THREE.BoxGeometry(0.1, 0.46, 0.11);
    batonArmGeo.translate(0, -0.22, 0);
    const headGeo = new THREE.SphereGeometry(0.135, 10, 8);
    const hairGeo = new THREE.SphereGeometry(0.14, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.58);
    const torsoGeo = new THREE.BoxGeometry(0.36, 0.5, 0.22);
    const capGeo = new THREE.CylinderGeometry(0.16, 0.145, 0.11, 10);
    const vestGeo = new THREE.BoxGeometry(0.38, 0.42, 0.24);
    const batonGeo = new THREE.CylinderGeometry(0.024, 0.024, 0.34, 6);
    batonGeo.translate(0, -0.58, 0.04);
    return {
      legGeo,
      armGeo,
      batonArmGeo,
      headGeo,
      hairGeo,
      torsoGeo,
      capGeo,
      vestGeo,
      batonGeo,
    };
  }, []);

  useEffect(() => {
    return () => {
      Object.values(geos).forEach((g) => g.dispose());
    };
  }, [geos]);

  const pedHeadRef = useRef<THREE.InstancedMesh>(null);
  const pedHairRef = useRef<THREE.InstancedMesh>(null);
  const pedTorsoRef = useRef<THREE.InstancedMesh>(null);
  const pedArmLRef = useRef<THREE.InstancedMesh>(null);
  const pedArmRRef = useRef<THREE.InstancedMesh>(null);
  const pedLegLRef = useRef<THREE.InstancedMesh>(null);
  const pedLegRRef = useRef<THREE.InstancedMesh>(null);

  const copHeadRef = useRef<THREE.InstancedMesh>(null);
  const copCapRef = useRef<THREE.InstancedMesh>(null);
  const copVestRef = useRef<THREE.InstancedMesh>(null);
  const copArmLRef = useRef<THREE.InstancedMesh>(null);
  const copArmRRef = useRef<THREE.InstancedMesh>(null);
  const copBatonRef = useRef<THREE.InstancedMesh>(null);
  const copLegLRef = useRef<THREE.InstancedMesh>(null);
  const copLegRRef = useRef<THREE.InstancedMesh>(null);

  useLayoutEffect(() => {
    const col = new THREE.Color();
    pedestrians.forEach((p, i) => {
      pedHeadRef.current?.setColorAt(i, col.set(p.skin));
      pedHairRef.current?.setColorAt(i, col.set(p.hair));
      pedTorsoRef.current?.setColorAt(i, col.set(p.shirt));
      pedArmLRef.current?.setColorAt(i, col.set(p.shirt));
      pedArmRRef.current?.setColorAt(i, col.set(p.shirt));
      pedLegLRef.current?.setColorAt(i, col.set(p.pants));
      pedLegRRef.current?.setColorAt(i, col.set(p.pants));
    });
    for (const ref of [
      pedHeadRef,
      pedHairRef,
      pedTorsoRef,
      pedArmLRef,
      pedArmRRef,
      pedLegLRef,
      pedLegRRef,
    ]) {
      if (ref.current?.instanceColor) ref.current.instanceColor.needsUpdate = true;
    }
  }, [pedestrians]);

  const rootRef = useRef<THREE.Group>(null);
  const frameAccumRef = useRef(0);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const qRot = useMemo(() => new THREE.Quaternion(), []);
  const qLocal = useMemo(() => new THREE.Quaternion(), []);
  const eul = useMemo(() => new THREE.Euler(), []);

  useFrame((state, delta) => {
    if (paused) return;
    const px = liveTelemetry.x;
    const pz = liveTelemetry.z;
    const nearCrowdOrSignal =
      (px >= -760 && px <= 960 && pz >= -760 && pz <= 760) ||
      (px >= 1140 && px <= 2050 && pz >= -440 && pz <= 480) ||
      (px >= -1960 && px <= -980 && pz >= -620 && pz <= 360);

    if (!nearCrowdOrSignal) {
      if (rootRef.current && rootRef.current.visible) {
        rootRef.current.visible = false;
      }
      return;
    }
    if (rootRef.current && !rootRef.current.visible) {
      rootRef.current.visible = true;
    }

    frameAccumRef.current += delta;
    if (frameAccumRef.current < 1 / 30) return;
    const dt = Math.min(frameAccumRef.current, 0.06);
    frameAccumRef.current = 0;
    const t = state.clock.elapsedTime;

    const placePart = (
      mesh: THREE.InstancedMesh | null,
      idx: number,
      wx: number,
      wy: number,
      wz: number,
      yaw: number,
      lx: number,
      ly: number,
      lz: number,
      rx = 0,
      rz = 0
    ) => {
      if (!mesh) return;
      const sy = Math.sin(yaw);
      const cy = Math.cos(yaw);
      dummy.position.set(wx + lx * cy + lz * sy, wy + ly, wz - lx * sy + lz * cy);
      qRot.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, yaw);
      if (rx !== 0 || rz !== 0) {
        eul.set(rx, 0, rz);
        qLocal.setFromEuler(eul);
        qRot.multiply(qLocal);
      }
      dummy.quaternion.copy(qRot);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(idx, dummy.matrix);
    };

    const hidePart = (mesh: THREE.InstancedMesh | null, idx: number) => {
      if (!mesh) return;
      dummy.position.set(0, -500, 0);
      dummy.scale.set(0.001, 0.001, 0.001);
      dummy.updateMatrix();
      mesh.setMatrixAt(idx, dummy.matrix);
    };

    for (let i = 0; i < pedestrians.length; i++) {
      const p = pedestrians[i];
      const dx = p.x - px;
      const dz = p.z - pz;
      const dist = Math.hypot(dx, dz);

      if (dist > 460) {
        hidePart(pedHeadRef.current, i);
        hidePart(pedHairRef.current, i);
        hidePart(pedTorsoRef.current, i);
        hidePart(pedArmLRef.current, i);
        hidePart(pedArmRRef.current, i);
        hidePart(pedLegLRef.current, i);
        hidePart(pedLegRRef.current, i);
        continue;
      }

      let curSpeed = p.speed;
      if (dist < 10.5 && dist > 0.1) {
        curSpeed = 5.4;
        p.x += (dx / dist) * dt * 4.8;
        p.z += (dz / dist) * dt * 4.8;
      } else {
        p.x += p.vx * dt;
        p.z += p.vz * dt;
        if (p.x < p.minX) {
          p.x = p.minX;
          p.vx = Math.abs(p.vx);
        } else if (p.x > p.maxX) {
          p.x = p.maxX;
          p.vx = -Math.abs(p.vx);
        }
        if (p.z < p.minZ) {
          p.z = p.minZ;
          p.vz = Math.abs(p.vz);
        } else if (p.z > p.maxZ) {
          p.z = p.maxZ;
          p.vz = -Math.abs(p.vz);
        }
      }

      p.x = Math.min(p.maxX, Math.max(p.minX, p.x)); // dodging never leaves the walkway
      p.z = Math.min(p.maxZ, Math.max(p.minZ, p.z));

      const flyer = p as typeof p & { air?: number; kx?: number; kz?: number };
      const speed = liveTelemetry.speedKmh;
      if (flyer.air === undefined && speed > 12 && Math.hypot(p.x - px, p.z - pz) < 1.8) {
        flyer.air = 0;
        flyer.kx = Math.sin(liveTelemetry.heading) * speed * 0.2;
        flyer.kz = Math.cos(liveTelemetry.heading) * speed * 0.2;
        const store = useGameStore.getState();
        const hit = applyCombatDamage(store.armor, store.health, Math.min(12, speed * 0.08));
        useGameStore.setState({ armor: hit.nextArmor, health: hit.nextHealth, wantedLevel: Math.min(5, store.wantedLevel + 1) });
        audioEngine.playImpact(Math.min(1, speed / 120));
      }
      let lift = 0;
      let tx = p.x;
      let tz = p.z;
      if (flyer.air !== undefined) {
        flyer.air += dt;
        const a = Math.min(flyer.air, 1.1);
        lift = Math.max(0, 6 * a - 5.5 * a * a);
        tx += (flyer.kx ?? 0) * a;
        tz += (flyer.kz ?? 0) * a;
        if (flyer.air > 8) flyer.air = undefined; // back on the walkway
      }

      const gy = getTerrainHeight(tx, tz) + lift;
      const yaw = Math.atan2(dist < 10.5 ? dx : p.vx, dist < 10.5 ? dz : p.vz);
      const swing = Math.sin(t * (curSpeed * 3.8) + p.phase) * 0.56;
      const bob = Math.abs(Math.sin(t * (curSpeed * 3.8) + p.phase)) * 0.045;

      placePart(pedHeadRef.current, i, tx, gy + bob, tz, yaw, 0, 1.48, 0);
      placePart(pedHairRef.current, i, tx, gy + bob, tz, yaw, 0, 1.5, -0.015);
      placePart(pedTorsoRef.current, i, tx, gy + bob, tz, yaw, 0, 1.06, 0);
      placePart(pedArmLRef.current, i, tx, gy + bob, tz, yaw, 0.24, 1.26, 0, -swing * 0.78);
      placePart(pedArmRRef.current, i, tx, gy + bob, tz, yaw, -0.24, 1.26, 0, swing * 0.78);
      placePart(pedLegLRef.current, i, tx, gy + bob, tz, yaw, 0.095, 0.78, 0, swing);
      placePart(pedLegRRef.current, i, tx, gy + bob, tz, yaw, -0.095, 0.78, 0, -swing);
    }

    for (const ref of [
      pedHeadRef,
      pedHairRef,
      pedTorsoRef,
      pedArmLRef,
      pedArmRRef,
      pedLegLRef,
      pedLegRRef,
    ]) {
      if (ref.current) ref.current.instanceMatrix.needsUpdate = true;
    }

    // Animate Uniformed Signal Traffic Police directing traffic at every intersection
    for (let i = 0; i < policeOfficers.length; i++) {
      const c = policeOfficers[i];
      const dist = Math.hypot(c.x - px, c.z - pz);
      if (dist > 440) {
        hidePart(copHeadRef.current, i);
        hidePart(copCapRef.current, i);
        hidePart(copVestRef.current, i);
        hidePart(copArmLRef.current, i);
        hidePart(copArmRRef.current, i);
        hidePart(copBatonRef.current, i);
        hidePart(copLegLRef.current, i);
        hidePart(copLegRRef.current, i);
        continue;
      }

      const sig = getTrafficSignalState(t, c.idx);
      const stopRaise = sig.ns === 'red' || sig.ew === 'red' ? -1.42 : -0.35;
      const waveSwing = -1.65 + Math.sin(t * 5.2 + i) * 0.42;

      placePart(copHeadRef.current, i, c.x, c.y, c.z, c.facing, 0, 1.5, 0);
      placePart(copCapRef.current, i, c.x, c.y, c.z, c.facing, 0, 1.61, 0.01);
      placePart(copVestRef.current, i, c.x, c.y, c.z, c.facing, 0, 1.07, 0);
      placePart(copArmLRef.current, i, c.x, c.y, c.z, c.facing, 0.25, 1.28, 0, stopRaise, 0.14);
      placePart(copArmRRef.current, i, c.x, c.y, c.z, c.facing, -0.25, 1.28, 0, waveSwing, -0.18);
      placePart(copBatonRef.current, i, c.x, c.y, c.z, c.facing, -0.25, 1.28, 0, waveSwing, -0.18);
      placePart(copLegLRef.current, i, c.x, c.y, c.z, c.facing, 0.1, 0.78, 0, 0.04);
      placePart(copLegRRef.current, i, c.x, c.y, c.z, c.facing, -0.1, 0.78, 0, -0.04);
    }

    for (const ref of [
      copHeadRef,
      copCapRef,
      copVestRef,
      copArmLRef,
      copArmRRef,
      copBatonRef,
      copLegLRef,
      copLegRRef,
    ]) {
      if (ref.current) ref.current.instanceMatrix.needsUpdate = true;
    }
  });

  const pedN = pedestrians.length;
  const copN = policeOfficers.length;

  return (
    <group ref={rootRef}>
      {/* Articulated Pedestrians */}
      <instancedMesh ref={pedHeadRef} args={[geos.headGeo, undefined, pedN]} frustumCulled={false}>
        <meshStandardMaterial roughness={0.75} />
      </instancedMesh>
      <instancedMesh ref={pedHairRef} args={[geos.hairGeo, undefined, pedN]} frustumCulled={false}>
        <meshStandardMaterial roughness={0.85} />
      </instancedMesh>
      <instancedMesh ref={pedTorsoRef} args={[geos.torsoGeo, undefined, pedN]} frustumCulled={false}>
        <meshStandardMaterial roughness={0.72} />
      </instancedMesh>
      <instancedMesh ref={pedArmLRef} args={[geos.armGeo, undefined, pedN]} frustumCulled={false}>
        <meshStandardMaterial roughness={0.75} />
      </instancedMesh>
      <instancedMesh ref={pedArmRRef} args={[geos.armGeo, undefined, pedN]} frustumCulled={false}>
        <meshStandardMaterial roughness={0.75} />
      </instancedMesh>
      <instancedMesh ref={pedLegLRef} args={[geos.legGeo, undefined, pedN]} frustumCulled={false}>
        <meshStandardMaterial roughness={0.82} />
      </instancedMesh>
      <instancedMesh ref={pedLegRRef} args={[geos.legGeo, undefined, pedN]} frustumCulled={false}>
        <meshStandardMaterial roughness={0.82} />
      </instancedMesh>

      {/* Signal Traffic Police Officers (Uniform + High-Vis Vest + Glowing Traffic Baton) */}
      <instancedMesh ref={copHeadRef} args={[geos.headGeo, undefined, copN]} frustumCulled={false}>
        <meshStandardMaterial color="#e0ac69" roughness={0.75} />
      </instancedMesh>
      <instancedMesh ref={copCapRef} args={[geos.capGeo, undefined, copN]} frustumCulled={false}>
        <meshStandardMaterial color="#0f172a" roughness={0.55} />
      </instancedMesh>
      <instancedMesh ref={copVestRef} args={[geos.vestGeo, undefined, copN]} frustumCulled={false}>
        <meshStandardMaterial color="#a3e635" emissive="#4d7c0f" emissiveIntensity={0.28} roughness={0.5} />
      </instancedMesh>
      <instancedMesh ref={copArmLRef} args={[geos.armGeo, undefined, copN]} frustumCulled={false}>
        <meshStandardMaterial color="#1e3a8a" roughness={0.7} />
      </instancedMesh>
      <instancedMesh ref={copArmRRef} args={[geos.batonArmGeo, undefined, copN]} frustumCulled={false}>
        <meshStandardMaterial color="#1e3a8a" roughness={0.7} />
      </instancedMesh>
      <instancedMesh ref={copBatonRef} args={[geos.batonGeo, undefined, copN]} frustumCulled={false}>
        <meshBasicMaterial color="#f97316" />
      </instancedMesh>
      <instancedMesh ref={copLegLRef} args={[geos.legGeo, undefined, copN]} frustumCulled={false}>
        <meshStandardMaterial color="#0f172a" roughness={0.8} />
      </instancedMesh>
      <instancedMesh ref={copLegRRef} args={[geos.legGeo, undefined, copN]} frustumCulled={false}>
        <meshStandardMaterial color="#0f172a" roughness={0.8} />
      </instancedMesh>
    </group>
  );
}
