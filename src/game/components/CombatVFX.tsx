'use client';

import { useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { liveTelemetry } from '../engine/telemetry';
import { audioEngine } from '../engine/audio';

export interface ActiveTracer {
  id: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  ownerId: string;
}

export interface ActiveMissile {
  id: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  targetId: string | null;
  life: number;
  ownerId: string;
  damage: number;
}

export interface ActiveMine {
  id: string;
  x: number;
  y: number;
  z: number;
  ownerId: string;
  armTimer: number;
  life: number;
}

export interface ActiveExplosion {
  id: string;
  x: number;
  y: number;
  z: number;
  age: number;
  maxAge: number;
  scale: number;
}

export interface SmokeParticle {
  x: number;
  y: number;
  z: number;
  vy: number;
  age: number;
  maxAge: number;
  size: number;
  color: string;
}

export interface SparkParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
}

export interface SkidMarkSegment {
  x: number;
  y: number;
  z: number;
  heading: number;
  age: number;
}

export interface StuntShockwaveRing {
  x: number;
  y: number;
  z: number;
  age: number;
  maxAge: number;
  maxRadius: number;
  color: string;
}

export interface CombatVFXState {
  tracers: ActiveTracer[];
  missiles: ActiveMissile[];
  mines: ActiveMine[];
  explosions: ActiveExplosion[];
  smoke: SmokeParticle[];
  sparks: SparkParticle[];
  skids: SkidMarkSegment[];
  stuntRings: StuntShockwaveRing[];
}

export const combatVFXState: CombatVFXState = {
  tracers: [],
  missiles: [],
  mines: [],
  explosions: [],
  smoke: [],
  sparks: [],
  skids: [],
  stuntRings: [],
};

export function spawnShockwaveRing(
  x: number,
  y: number,
  z: number,
  color = '#fbbf24',
  maxRadius = 6.5
): void {
  if (combatVFXState.stuntRings.length >= 8) {
    combatVFXState.stuntRings.shift();
  }
  combatVFXState.stuntRings.push({
    x,
    y: y + 0.14,
    z,
    age: 0,
    maxAge: 0.72,
    maxRadius,
    color,
  });
}

let lastSlowMoTriggerAt = 0;

/**
 * Triggers cinematic bullet-time slow-motion (0.25x -> 1.0x over 1.55s) with
 * sparks, dark impact smoke, expanding shockwave ring, and time-stretched crash sound
 * whenever the player crashes above 100 km/h.
 */
export function triggerHighSpeedCrashSlowMo(
  x: number,
  y: number,
  z: number,
  impactSpeedKmh: number,
  intensity = 0.9
): boolean {
  const now = performance.now();
  if (impactSpeedKmh <= 100 || now - lastSlowMoTriggerAt < 5200) {
    return false;
  }
  lastSlowMoTriggerAt = now;
  liveTelemetry.crashSlowMoUntil = now + 1550;
  liveTelemetry.crashSlowMoIntensity = Math.min(1, Math.max(0.55, intensity));
  liveTelemetry.crashImpactSpeedKmh = Math.round(impactSpeedKmh);
  liveTelemetry.timeScale = 0.24;
  liveTelemetry.lastCrashAt = now;
  liveTelemetry.lastCrashIntensity = Math.max(liveTelemetry.lastCrashIntensity, liveTelemetry.crashSlowMoIntensity);

  spawnCollisionSparks(x, y + 0.65, z, 36);
  spawnShockwaveRing(x, y + 0.3, z, '#ef4444', 10.5);
  for (let i = 0; i < 12; i++) {
    combatVFXState.smoke.push({
      x: x + (Math.random() - 0.5) * 2.2,
      y: y + 0.4 + Math.random() * 0.9,
      z: z + (Math.random() - 0.5) * 2.2,
      vy: 2.2 + Math.random() * 3.4,
      age: 0,
      maxAge: 1.05 + Math.random() * 0.45,
      size: 1.35 + Math.random() * 0.55,
      color: i % 3 === 0 ? '#f97316' : '#1e293b',
    });
  }
  audioEngine.playSlowMoCrash(liveTelemetry.crashSlowMoIntensity);
  return true;
}

export function spawnExplosion(x: number, y: number, z: number, scale = 1): void {
  combatVFXState.explosions.push({
    id: `exp-${Date.now()}-${Math.random()}`,
    x,
    y,
    z,
    age: 0,
    maxAge: 0.78,
    scale,
  });
  for (let i = 0; i < 12; i++) {
    combatVFXState.smoke.push({
      x: x + (Math.random() - 0.5) * 2.5 * scale,
      y: y + Math.random() * 1.5,
      z: z + (Math.random() - 0.5) * 2.5 * scale,
      vy: 3 + Math.random() * 5,
      age: 0,
      maxAge: 0.95 + Math.random() * 0.5,
      size: 1.65 * scale,
      color: i % 2 === 0 ? '#f97316' : '#334155',
    });
  }
  spawnCollisionSparks(x, y + 0.5, z, 14);
}

export function spawnTireSmoke(x: number, y: number, z: number, isDust = false): void {
  if (combatVFXState.smoke.length > 160) return;
  combatVFXState.smoke.push({
    x: x + (Math.random() - 0.5) * 0.45,
    y: y + 0.16,
    z: z + (Math.random() - 0.5) * 0.45,
    vy: isDust ? 1.8 + Math.random() * 1.1 : 1.1 + Math.random() * 0.8,
    age: 0,
    maxAge: isDust ? 0.55 : 0.72,
    size: isDust ? 0.65 : 0.78,
    color: isDust ? '#b49a78' : '#cbd5e1',
  });
}

export function spawnCollisionSparks(x: number, y: number, z: number, count = 10): void {
  if (combatVFXState.sparks.length > 120) return;
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 6 + Math.random() * 14;
    combatVFXState.sparks.push({
      x,
      y,
      z,
      vx: Math.cos(angle) * speed,
      vy: 4 + Math.random() * 8,
      vz: Math.sin(angle) * speed,
      age: 0,
      maxAge: 0.35 + Math.random() * 0.25,
    });
  }
}

export function spawnSkidMark(x: number, y: number, z: number, heading: number): void {
  if (combatVFXState.skids.length >= 260) {
    combatVFXState.skids.shift();
  }
  combatVFXState.skids.push({ x, y: y + 0.04, z, heading, age: 0 });
}

export function CombatVFXRenderer() {
  const tracerInstRef = useRef<THREE.InstancedMesh>(null);
  const smokeInstRef = useRef<THREE.InstancedMesh>(null);
  const sparkInstRef = useRef<THREE.InstancedMesh>(null);
  const skidInstRef = useRef<THREE.InstancedMesh>(null);
  const missileGroupRef = useRef<THREE.Group>(null);
  const explosionGroupRef = useRef<THREE.Group>(null);
  const mineGroupRef = useRef<THREE.Group>(null);
  const stuntRingGroupRef = useRef<THREE.Group>(null);

  const dummy = useRef(new THREE.Object3D());
  const colorHelper = useRef(new THREE.Color());

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05) * Math.max(0.2, Math.min(1, liveTelemetry.timeScale));

    // Update shockwave & stunt rings
    for (let i = combatVFXState.stuntRings.length - 1; i >= 0; i--) {
      const r = combatVFXState.stuntRings[i];
      r.age += dt;
      if (r.age >= r.maxAge) {
        combatVFXState.stuntRings.splice(i, 1);
      }
    }

    // Update smoke & dust particles
    for (let i = combatVFXState.smoke.length - 1; i >= 0; i--) {
      const p = combatVFXState.smoke[i];
      p.age += dt;
      p.y += p.vy * dt;
      if (p.age >= p.maxAge) {
        combatVFXState.smoke.splice(i, 1);
      }
    }

    // Update sparks
    for (let i = combatVFXState.sparks.length - 1; i >= 0; i--) {
      const s = combatVFXState.sparks[i];
      s.age += dt;
      s.vy -= 18 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      if (s.age >= s.maxAge) {
        combatVFXState.sparks.splice(i, 1);
      }
    }

    // Age out skid marks smoothly after 14s
    for (let i = combatVFXState.skids.length - 1; i >= 0; i--) {
      combatVFXState.skids[i].age += dt;
      if (combatVFXState.skids[i].age > 14) {
        combatVFXState.skids.splice(i, 1);
      }
    }

    // Update explosions
    for (let i = combatVFXState.explosions.length - 1; i >= 0; i--) {
      const e = combatVFXState.explosions[i];
      e.age += dt;
      if (e.age >= e.maxAge) {
        combatVFXState.explosions.splice(i, 1);
      }
    }

    // Emit missile smoke trails
    for (const m of combatVFXState.missiles) {
      if (combatVFXState.smoke.length < 155 && Math.random() < 0.7) {
        combatVFXState.smoke.push({
          x: m.x,
          y: m.y,
          z: m.z,
          vy: 0.8,
          age: 0,
          maxAge: 0.55,
          size: 0.45,
          color: '#e2e8f0',
        });
      }
    }

    // Render tracers
    if (tracerInstRef.current) {
      const list = combatVFXState.tracers;
      const count = Math.min(list.length, 150);
      tracerInstRef.current.count = count;
      for (let i = 0; i < count; i++) {
        const t = list[i];
        dummy.current.position.set(t.x, t.y, t.z);
        dummy.current.lookAt(t.x + t.vx, t.y + t.vy, t.z + t.vz);
        dummy.current.scale.set(1, 1, 1);
        dummy.current.updateMatrix();
        tracerInstRef.current.setMatrixAt(i, dummy.current.matrix);
      }
      tracerInstRef.current.instanceMatrix.needsUpdate = true;
    }

    // Render smoke & dust with per-instance color
    if (smokeInstRef.current) {
      const list = combatVFXState.smoke;
      const count = Math.min(list.length, 160);
      smokeInstRef.current.count = count;
      for (let i = 0; i < count; i++) {
        const p = list[i];
        const t = p.age / p.maxAge;
        const s = p.size * (0.6 + t * 2.1) * (1 - t * 0.45);
        dummy.current.position.set(p.x, p.y, p.z);
        dummy.current.rotation.set(0, 0, 0);
        dummy.current.scale.setScalar(Math.max(0.05, s));
        dummy.current.updateMatrix();
        smokeInstRef.current.setMatrixAt(i, dummy.current.matrix);
        colorHelper.current.set(p.color);
        smokeInstRef.current.setColorAt(i, colorHelper.current);
      }
      smokeInstRef.current.instanceMatrix.needsUpdate = true;
      if (smokeInstRef.current.instanceColor) {
        smokeInstRef.current.instanceColor.needsUpdate = true;
      }
    }

    // Render sparks
    if (sparkInstRef.current) {
      const list = combatVFXState.sparks;
      const count = Math.min(list.length, 120);
      sparkInstRef.current.count = count;
      for (let i = 0; i < count; i++) {
        const sp = list[i];
        dummy.current.position.set(sp.x, sp.y, sp.z);
        dummy.current.lookAt(sp.x + sp.vx, sp.y + sp.vy, sp.z + sp.vz);
        dummy.current.scale.set(1, 1, 1);
        dummy.current.updateMatrix();
        sparkInstRef.current.setMatrixAt(i, dummy.current.matrix);
      }
      sparkInstRef.current.instanceMatrix.needsUpdate = true;
    }

    // Render skid marks with smooth age fade
    if (skidInstRef.current) {
      const list = combatVFXState.skids;
      const count = Math.min(list.length, 260);
      skidInstRef.current.count = count;
      for (let i = 0; i < count; i++) {
        const sk = list[i];
        const fade = Math.max(0.15, 1 - sk.age / 14);
        dummy.current.position.set(sk.x, sk.y, sk.z);
        dummy.current.rotation.set(-Math.PI / 2, 0, sk.heading);
        dummy.current.scale.set(1, fade, 1);
        dummy.current.updateMatrix();
        skidInstRef.current.setMatrixAt(i, dummy.current.matrix);
      }
      skidInstRef.current.instanceMatrix.needsUpdate = true;
    }

    // Sync missiles
    if (missileGroupRef.current) {
      const children = missileGroupRef.current.children;
      for (let i = 0; i < children.length; i++) {
        const m = combatVFXState.missiles[i];
        const obj = children[i];
        if (m) {
          obj.visible = true;
          obj.position.set(m.x, m.y, m.z);
          obj.lookAt(m.x + m.vx, m.y + m.vy, m.z + m.vz);
        } else {
          obj.visible = false;
        }
      }
    }

    // Sync explosions
    if (explosionGroupRef.current) {
      const children = explosionGroupRef.current.children;
      for (let i = 0; i < children.length; i++) {
        const e = combatVFXState.explosions[i];
        const obj = children[i];
        if (e) {
          obj.visible = true;
          const progress = e.age / e.maxAge;
          const s = e.scale * (0.8 + progress * 6.5);
          obj.position.set(e.x, e.y, e.z);
          obj.scale.setScalar(s);
        } else {
          obj.visible = false;
        }
      }
    }

    // Sync mines
    if (mineGroupRef.current) {
      const children = mineGroupRef.current.children;
      for (let i = 0; i < children.length; i++) {
        const m = combatVFXState.mines[i];
        const obj = children[i];
        if (m) {
          obj.visible = true;
          obj.position.set(m.x, m.y + 0.15, m.z);
          obj.rotation.y += dt * 3;
        } else {
          obj.visible = false;
        }
      }
    }

    // Sync stunt & crash shockwave rings
    if (stuntRingGroupRef.current) {
      const children = stuntRingGroupRef.current.children;
      for (let i = 0; i < children.length; i++) {
        const sr = combatVFXState.stuntRings[i];
        const obj = children[i] as THREE.Mesh;
        if (sr) {
          const p = Math.min(1, sr.age / sr.maxAge);
          const s = 0.6 + p * sr.maxRadius;
          obj.visible = true;
          obj.position.set(sr.x, sr.y, sr.z);
          obj.scale.set(s, s, 1);
          const mat = obj.material as THREE.MeshBasicMaterial;
          mat.color.set(sr.color);
          mat.opacity = (1 - p) * 0.85;
        } else {
          obj.visible = false;
        }
      }
    }
  });

  return (
    <group>
      {/* Tracers */}
      <instancedMesh ref={tracerInstRef} args={[undefined, undefined, 150]} frustumCulled={false}>
        <boxGeometry args={[0.14, 0.14, 2.8]} />
        <meshBasicMaterial color="#fde047" />
      </instancedMesh>

      {/* Smoke & Off-Road Dust */}
      <instancedMesh ref={smokeInstRef} args={[undefined, undefined, 160]} frustumCulled={false}>
        <dodecahedronGeometry args={[0.7, 0]} />
        <meshStandardMaterial color="#ffffff" transparent opacity={0.45} depthWrite={false} />
      </instancedMesh>

      {/* Collision Sparks */}
      <instancedMesh ref={sparkInstRef} args={[undefined, undefined, 120]} frustumCulled={false}>
        <boxGeometry args={[0.07, 0.07, 0.65]} />
        <meshBasicMaterial color="#fbbf24" />
      </instancedMesh>

      {/* Skid Marks */}
      <instancedMesh ref={skidInstRef} args={[undefined, undefined, 260]} frustumCulled={false}>
        <planeGeometry args={[0.32, 1.4]} />
        <meshBasicMaterial color="#0f172a" transparent opacity={0.55} depthWrite={false} />
      </instancedMesh>

      {/* Missiles */}
      <group ref={missileGroupRef}>
        {Array.from({ length: 24 }).map((_, i) => (
          <group key={i} visible={false}>
            <mesh rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.14, 0.14, 1.5, 8]} />
              <meshStandardMaterial color="#e2e8f0" metalness={0.7} roughness={0.25} />
            </mesh>
            <mesh position={[0, 0, -0.95]} rotation={[-Math.PI / 2, 0, 0]}>
              <coneGeometry args={[0.24, 0.7, 8]} />
              <meshBasicMaterial color="#f97316" />
            </mesh>
          </group>
        ))}
      </group>

      {/* Explosions */}
      <group ref={explosionGroupRef}>
        {Array.from({ length: 16 }).map((_, i) => (
          <group key={i} visible={false}>
            <mesh>
              <sphereGeometry args={[1, 14, 14]} />
              <meshBasicMaterial color="#f97316" transparent opacity={0.65} />
            </mesh>
            <mesh rotation={[-Math.PI / 2, 0, 0]}>
              <ringGeometry args={[1.2, 1.55, 24]} />
              <meshBasicMaterial color="#fef08a" transparent opacity={0.7} side={THREE.DoubleSide} />
            </mesh>
          </group>
        ))}
      </group>

      {/* Mines */}
      <group ref={mineGroupRef}>
        {Array.from({ length: 24 }).map((_, i) => (
          <group key={i} visible={false}>
            <mesh>
              <cylinderGeometry args={[0.65, 0.8, 0.3, 12]} />
              <meshStandardMaterial color="#18181b" metalness={0.8} roughness={0.3} />
            </mesh>
            <mesh position={[0, 0.2, 0]}>
              <sphereGeometry args={[0.22, 8, 8]} />
              <meshBasicMaterial color="#ef4444" />
            </mesh>
          </group>
        ))}
      </group>

      {/* Expanding Stunt & High-Speed Crash Shockwave Rings */}
      <group ref={stuntRingGroupRef}>
        {Array.from({ length: 8 }).map((_, i) => (
          <mesh key={i} visible={false} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0.72, 1.0, 32]} />
            <meshBasicMaterial color="#fbbf24" transparent opacity={0.8} side={THREE.DoubleSide} depthWrite={false} />
          </mesh>
        ))}
      </group>
    </group>
  );
}
