'use client';

import { Suspense, useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import {
  ContactShadows,
  Environment,
  Lightformer,
  MeshReflectorMaterial,
  OrbitControls,
} from '@react-three/drei';
import { EffectComposer, Bloom } from '@react-three/postprocessing';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { useGameStore } from '../engine/store';
import { VehicleModel } from './VehicleModel';
import { getCarbonFiberTexture, getSidewalkTexture } from '../engine/textures';

export type ShowroomCameraPreset = 'hero' | 'front' | 'side' | 'rear' | 'wheels';

const CAMERA_PRESETS: Record<ShowroomCameraPreset, { pos: [number, number, number]; target: [number, number, number] }> = {
  hero: { pos: [4.25, 1.5, 4.65], target: [0, 0.65, 0] },
  front: { pos: [0.35, 1.15, 5.2], target: [0, 0.62, 0] },
  side: { pos: [5.4, 1.25, 0.25], target: [0, 0.62, 0] },
  rear: { pos: [-1.4, 1.4, -5.0], target: [0, 0.65, 0] },
  wheels: { pos: [2.75, 0.68, 2.35], target: [0.65, 0.36, 1.15] },
};

function createHazardStripeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#eab308';
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = '#18181b';
  for (let i = -256; i < 512; i += 48) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 24, 0);
    ctx.lineTo(i + 280, 256);
    ctx.lineTo(i + 256, 256);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function CameraRig({
  cameraPreset,
  interactive,
  controlsRef,
}: {
  cameraPreset: ShowroomCameraPreset;
  interactive: boolean;
  controlsRef: React.RefObject<OrbitControlsImpl | null>;
}) {
  const { camera } = useThree();
  const desiredPosRef = useRef(new THREE.Vector3(...CAMERA_PRESETS.hero.pos));
  const desiredTargetRef = useRef(new THREE.Vector3(...CAMERA_PRESETS.hero.target));
  const animatingRef = useRef(false);

  useEffect(() => {
    const cfg = CAMERA_PRESETS[cameraPreset] ?? CAMERA_PRESETS.hero;
    desiredPosRef.current.set(...cfg.pos);
    desiredTargetRef.current.set(...cfg.target);
    animatingRef.current = true;
  }, [cameraPreset]);

  useFrame((_, delta) => {
    if (!animatingRef.current) return;
    const t = 1 - Math.exp(-6.5 * Math.min(delta, 0.05));
    camera.position.lerp(desiredPosRef.current, t);
    if (controlsRef.current) {
      controlsRef.current.target.lerp(desiredTargetRef.current, t);
      controlsRef.current.update();
    } else {
      camera.lookAt(desiredTargetRef.current);
    }
    if (camera.position.distanceTo(desiredPosRef.current) < 0.03) {
      animatingRef.current = false;
    }
  });

  if (!interactive) return null;
  return (
    <OrbitControls
      ref={controlsRef}
      enablePan={false}
      minDistance={2.8}
      maxDistance={8.8}
      minPolarAngle={0.18}
      maxPolarAngle={Math.PI / 2 - 0.04}
      onStart={() => {
        animatingRef.current = false;
      }}
    />
  );
}

function ShowroomStage({
  autoRotate,
  interactive,
}: {
  autoRotate: boolean;
  interactive: boolean;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const wheelSpinRef = useRef(0);
  const selectedVehicleId = useGameStore((s) => s.selectedVehicleId);
  const customizations = useGameStore((s) => s.customizations);
  const showWeapons = useGameStore((s) => s.showWeapons);
  const custom = customizations[selectedVehicleId];
  const neonColor = custom?.neonColor ?? '#06b6d4';

  const concreteTex = useMemo(() => {
    const t = getSidewalkTexture().clone();
    t.repeat.set(9, 9);
    t.needsUpdate = true;
    return t;
  }, []);
  const carbonTex = useMemo(() => {
    const t = getCarbonFiberTexture().clone();
    t.repeat.set(6, 6);
    t.needsUpdate = true;
    return t;
  }, []);
  const hazardTex = useMemo(() => createHazardStripeTexture(), []);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    if (groupRef.current && autoRotate) {
      groupRef.current.rotation.y += dt * (interactive ? 0.18 : 0.24);
    }
    // Subtle showroom wheel showcase rotation only when not on fixed inspection
    wheelSpinRef.current += dt * 0.22;
  });

  const pillarCoords: Array<[number, number]> = [
    [-6.2, -5.8],
    [6.2, -5.8],
    [-6.2, 5.4],
    [6.2, 5.4],
    [-12.5, -5.8],
    [12.5, -5.8],
    [-6.2, -13.5],
    [6.2, -13.5],
  ];

  const ceilingLights: Array<[number, number]> = [
    [-3.6, -3.2],
    [0, -3.2],
    [3.6, -3.2],
    [-3.6, 2.2],
    [0, 2.2],
    [3.6, 2.2],
    [-3.6, -9.8],
    [0, -9.8],
    [3.6, -9.8],
  ];

  return (
    <group>
      {/* Rotating Showroom Turntable + Vehicle */}
      <group ref={groupRef}>
        <group position={[0, 0.06, 0]}>
          <VehicleModel
            vehicleId={selectedVehicleId}
            customization={custom}
            headlightsOn
            showWeapons={showWeapons}
            wheelSpinRef={wheelSpinRef}
          />
        </group>

        {/* Carbon-Trimmed Turntable Podium Disc */}
        <mesh position={[0, 0.025, 0]} receiveShadow>
          <cylinderGeometry args={[3.15, 3.28, 0.06, 64]} />
          <meshStandardMaterial
            color="#181c24"
            map={carbonTex}
            roughness={0.34}
            metalness={0.62}
          />
        </mesh>
        {/* Inner Precision Brushed Aluminum Turntable Ring */}
        <mesh position={[0, 0.056, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[2.92, 3.04, 64]} />
          <meshStandardMaterial color="#94a3b8" metalness={0.9} roughness={0.22} />
        </mesh>
        {/* Glowing Neon Perimeter Halo around Turntable */}
        <mesh position={[0, 0.057, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[3.05, 3.13, 64]} />
          <meshBasicMaterial color={neonColor} />
        </mesh>
      </group>

      {/* Wet Reflective Polished Dark Hangar Floor */}
      <mesh position={[0, -0.005, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[52, 52]} />
        <MeshReflectorMaterial
          blur={[300, 90]}
          resolution={512}
          mixBlur={0.95}
          mixStrength={18}
          roughness={0.42}
          depthScale={1.0}
          minDepthThreshold={0.4}
          maxDepthThreshold={1.4}
          color="#171b22"
          metalness={0.55}
          mirror={0.42}
        />
      </mesh>
      <ContactShadows position={[0, 0.058, 0]} opacity={0.82} scale={9.5} blur={1.6} far={3.5} />

      {/* Hangar Bay Striping & Hazard Stops */}
      <mesh position={[-3.9, 0.003, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.1, 7.6]} />
        <meshBasicMaterial color="#38bdf8" transparent opacity={0.38} />
      </mesh>
      <mesh position={[3.9, 0.003, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.1, 7.6]} />
        <meshBasicMaterial color="#38bdf8" transparent opacity={0.38} />
      </mesh>
      <mesh position={[0, 0.07, -4.4]} receiveShadow>
        <boxGeometry args={[3.6, 0.14, 0.26]} />
        <meshStandardMaterial map={hazardTex} roughness={0.6} />
      </mesh>

      {/* Ceiling Slab + Structural Steel Beams */}
      <mesh position={[0, 5.2, -2]} rotation={[Math.PI / 2, 0, 0]}>
        <planeGeometry args={[52, 52]} />
        <meshStandardMaterial color="#1f242c" roughness={0.9} />
      </mesh>
      {[-13.5, -5.8, 5.4].map((bz, bi) => (
        <mesh key={`beam-${bi}`} position={[0, 4.75, bz]}>
          <boxGeometry args={[42, 0.6, 0.85]} />
          <meshStandardMaterial color="#2b313c" roughness={0.82} metalness={0.35} />
        </mesh>
      ))}

      {/* Back Hangar Wall + Glowing Telemetry Glass Bays */}
      <mesh position={[0, 2.5, -18]}>
        <boxGeometry args={[44, 5.4, 0.6]} />
        <meshStandardMaterial map={concreteTex} color="#3b424d" roughness={0.86} />
      </mesh>
      {[-3.4, 0, 3.4].map((gx, gi) => (
        <group key={`gdoor-${gi}`} position={[gx, 2.0, -17.6]}>
          <mesh>
            <boxGeometry args={[2.9, 3.7, 0.14]} />
            <meshPhysicalMaterial
              color="#0b2936"
              emissive="#083344"
              emissiveIntensity={0.65}
              roughness={0.1}
              metalness={0.6}
              clearcoat={0.9}
            />
          </mesh>
          <mesh position={[0, 1.92, 0.08]}>
            <boxGeometry args={[2.92, 0.06, 0.04]} />
            <meshBasicMaterial color={neonColor} />
          </mesh>
        </group>
      ))}

      {/* Structural Columns with Hazard Warning Base */}
      {pillarCoords.map(([px, pz], idx) => (
        <group key={`pillar-${idx}`} position={[px, 0, pz]}>
          <mesh position={[0, 2.6, 0]} castShadow receiveShadow>
            <boxGeometry args={[1.0, 5.2, 1.0]} />
            <meshStandardMaterial map={concreteTex} color="#474e59" roughness={0.85} />
          </mesh>
          <mesh position={[0, 0.88, 0]}>
            <boxGeometry args={[1.04, 1.15, 1.04]} />
            <meshStandardMaterial map={hazardTex} roughness={0.58} />
          </mesh>
        </group>
      ))}

      {/* Overhead Studio Softbox Light Bars */}
      {ceilingLights.map(([lx, lz], idx) => (
        <group key={`fl-light-${idx}`} position={[lx, 4.92, lz]}>
          <mesh>
            <boxGeometry args={[2.4, 0.08, 0.42]} />
            <meshBasicMaterial color="#e0f2fe" />
          </mesh>
        </group>
      ))}

      {/* Background Silhouette Cars in Adjacent Stalls */}
      {[
        { x: -8.8, z: -10.5, rotY: 0.16 },
        { x: 9.2, z: -10.2, rotY: -0.18 },
      ].map((c, ci) => (
        <group key={`covered-${ci}`} position={[c.x, 0, c.z]} rotation={[0, c.rotY, 0]}>
          <mesh position={[0, 0.56, 0]} castShadow>
            <boxGeometry args={[1.95, 0.92, 4.35]} />
            <meshStandardMaterial color="#272c35" roughness={0.92} />
          </mesh>
          <mesh position={[0, 1.05, -0.15]} castShadow>
            <boxGeometry args={[1.65, 0.52, 2.15]} />
            <meshStandardMaterial color="#20252e" roughness={0.92} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

export default function ShowcaseCanvas({
  interactive = false,
  cameraPreset = 'hero',
  autoRotate = true,
}: {
  interactive?: boolean;
  cameraPreset?: ShowroomCameraPreset;
  autoRotate?: boolean;
}) {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);

  return (
    <Canvas
      shadows
      dpr={[1, 1.75]}
      camera={{ position: CAMERA_PRESETS.hero.pos, fov: 39 }}
      gl={{ toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.12 }}
      className="h-full w-full"
    >
      <color attach="background" args={['#11151d']} />
      <fog attach="fog" args={['#11151d', 15, 36]} />

      {/* Studio Softbox HDRI Reflections for Clearcoat & Chrome */}
      <Environment resolution={256} frames={1}>
        <Lightformer
          form="rect"
          intensity={3.8}
          color="#f0f9ff"
          position={[0, 5.8, 0]}
          rotation={[Math.PI / 2, 0, 0]}
          scale={[14, 7, 1]}
        />
        <Lightformer
          form="rect"
          intensity={2.6}
          color="#ffffff"
          position={[8, 2.6, 5]}
          rotation={[0, -Math.PI / 3, 0]}
          scale={[12, 3.5, 1]}
        />
        <Lightformer
          form="rect"
          intensity={2.2}
          color="#38bdf8"
          position={[-9, 2.6, -4]}
          rotation={[0, Math.PI / 3, 0]}
          scale={[12, 3.5, 1]}
        />
        <Lightformer
          form="rect"
          intensity={1.5}
          color="#fef3c7"
          position={[0, 2.2, -9]}
          rotation={[0, 0, 0]}
          scale={[10, 2.5, 1]}
        />
      </Environment>

      <ambientLight intensity={0.42} />
      <spotLight
        position={[5.5, 7.6, 5.4]}
        angle={0.55}
        penumbra={0.65}
        intensity={145}
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        color="#f8fafc"
      />
      <spotLight
        position={[-6.2, 4.8, -4.5]}
        angle={0.6}
        penumbra={0.8}
        intensity={85}
        color="#7dd3fc"
      />
      <pointLight position={[0, 3.8, 0]} intensity={14} color="#e0f2fe" />

      <Suspense fallback={null}>
        <ShowroomStage autoRotate={autoRotate} interactive={interactive} />
      </Suspense>

      <EffectComposer multisampling={0}>
        <Bloom intensity={0.48} luminanceThreshold={0.9} mipmapBlur />
      </EffectComposer>

      <CameraRig
        cameraPreset={cameraPreset}
        interactive={interactive}
        controlsRef={controlsRef}
      />
    </Canvas>
  );
}
