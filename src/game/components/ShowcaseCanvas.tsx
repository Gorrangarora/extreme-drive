'use client';

import { Suspense, useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, Environment, Lightformer, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { useGameStore } from '../engine/store';
import { getVehicleById } from '../vehicles/catalog';
import { VehicleModel } from './VehicleModel';
import { getSidewalkTexture } from '../engine/textures';

export type ShowroomCameraPreset = 'hero' | 'front' | 'side' | 'rear';

const PRESET_DIRS: Record<ShowroomCameraPreset, THREE.Vector3> = {
  hero: new THREE.Vector3(0.75, 0.27, 0.84).normalize(),
  front: new THREE.Vector3(0.24, 0.21, 0.96).normalize(),
  side: new THREE.Vector3(0.98, 0.21, 0.14).normalize(),
  rear: new THREE.Vector3(-0.66, 0.26, -0.82).normalize(),
};

function computeFullCarFraming(
  vehicleId: string,
  preset: ShowroomCameraPreset,
  fovDeg: number,
  aspect: number,
  autoRotate: boolean,
  interactive: boolean
): { pos: [number, number, number]; target: [number, number, number]; minDist: number; maxDist: number } {
  const def = getVehicleById(vehicleId);
  const { length, width, height } = def.dimensions;
  const dir = PRESET_DIRS[preset] ?? PRESET_DIRS.hero;

  const targetY = Math.max(0.45, height * 0.44);
  const vTan = Math.tan(THREE.MathUtils.degToRad(fovDeg * 0.5));
  const safeAspect = Math.max(0.55, aspect);
  const hTan = vTan * safeAspect;

  const hl = length * 0.52;
  const hw = width * 0.54;

  // On rotating turntables, reserve horizontal span for full 360° vehicle diagonal so bumpers never clip
  const horizPlanar = new THREE.Vector2(dir.x, dir.z).normalize();
  const rightX = -horizPlanar.y;
  const rightZ = horizPlanar.x;
  const directionalHalfW = Math.abs(rightX) * hw + Math.abs(rightZ) * hl;
  const worstCaseHalfW = autoRotate ? Math.hypot(hw, hl) * 1.04 : directionalHalfW * 1.08;

  // In interactive garage viewport the center pane is 100% unobstructed; on MainMenu overlay leave space for side cards
  const margin = interactive ? 1.18 : 1.48;
  const distForWidth = (worstCaseHalfW * margin) / hTan;
  const distForHeight = ((height * 0.62) * margin) / vTan;
  const baseMin = interactive
    ? Math.max(3.6, Math.hypot(hw, hl) * 1.35)
    : Math.max(6.4, Math.hypot(hw, hl) * 2.25);
  const dist = Math.max(baseMin, distForWidth, distForHeight);

  return {
    pos: [dir.x * dist, targetY + dir.y * dist, dir.z * dist],
    target: [0, targetY, 0],
    minDist: Math.max(2.9, Math.hypot(hw, hl) * 1.05),
    maxDist: Math.max(11.5, dist * 1.85),
  };
}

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
  autoRotate,
  interactive,
  controlsRef,
}: {
  cameraPreset: ShowroomCameraPreset;
  autoRotate: boolean;
  interactive: boolean;
  controlsRef: React.RefObject<OrbitControlsImpl | null>;
}) {
  const selectedVehicleId = useGameStore((s) => s.selectedVehicleId);
  const { camera, size } = useThree();
  const desiredPosRef = useRef(new THREE.Vector3(4.6, 1.75, 5.1));
  const desiredTargetRef = useRef(new THREE.Vector3(0, 0.58, 0));
  const animatingRef = useRef(false);
  const prevVehicleRef = useRef(selectedVehicleId);
  const prevPresetRef = useRef(cameraPreset);

  const aspect = size.width > 0 && size.height > 0 ? size.width / size.height : 1.5;
  const framing = useMemo(
    () => computeFullCarFraming(selectedVehicleId, cameraPreset, 40, aspect, autoRotate, interactive),
    [selectedVehicleId, cameraPreset, aspect, autoRotate, interactive]
  );

  useEffect(() => {
    desiredPosRef.current.set(...framing.pos);
    desiredTargetRef.current.set(...framing.target);

    const switchedModel = prevVehicleRef.current !== selectedVehicleId;
    const switchedPreset = prevPresetRef.current !== cameraPreset;
    prevVehicleRef.current = selectedVehicleId;
    prevPresetRef.current = cameraPreset;

    if (!interactive || switchedModel || switchedPreset) {
      animatingRef.current = true;
    } else if (camera.position.distanceTo(desiredPosRef.current) > framing.maxDist * 0.72) {
      // Also re-fit smoothly if window resize shrinks the viewport
      animatingRef.current = true;
    }
  }, [framing, selectedVehicleId, cameraPreset, interactive, camera]);

  // Snap to clean initial full-car framing on first mount
  useEffect(() => {
    const initFraming = computeFullCarFraming(
      selectedVehicleId,
      cameraPreset,
      40,
      aspect,
      autoRotate,
      interactive
    );
    camera.position.set(...initFraming.pos);
    if (controlsRef.current) {
      controlsRef.current.target.set(...initFraming.target);
      controlsRef.current.update();
    } else {
      camera.lookAt(...initFraming.target);
    }
    animatingRef.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useFrame((_, delta) => {
    if (!animatingRef.current) return;
    const t = 1 - Math.exp(-7 * Math.min(delta, 0.05));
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
      minDistance={framing.minDist}
      maxDistance={framing.maxDist}
      minPolarAngle={0.2}
      maxPolarAngle={Math.PI / 2 - 0.04}
      onStart={() => {
        animatingRef.current = false;
      }}
    />
  );
}

function ShowroomStage({ autoRotate }: { autoRotate: boolean }) {
  const groupRef = useRef<THREE.Group>(null);
  const selectedVehicleId = useGameStore((s) => s.selectedVehicleId);
  const customizations = useGameStore((s) => s.customizations);
  const showWeapons = useGameStore((s) => s.showWeapons);
  const custom = customizations[selectedVehicleId];

  const concreteTex = useMemo(() => {
    const t = getSidewalkTexture().clone();
    t.repeat.set(9, 9);
    t.needsUpdate = true;
    return t;
  }, []);
  const hazardTex = useMemo(() => createHazardStripeTexture(), []);

  useFrame((_, delta) => {
    if (groupRef.current && autoRotate) {
      groupRef.current.rotation.y += Math.min(delta, 0.05) * 0.2;
    }
  });

  const pillarCoords: Array<[number, number]> = [
    [-5.5, -5.2],
    [5.5, -5.2],
    [-5.5, 4.8],
    [5.5, 4.8],
    [-12, -5.2],
    [12, -5.2],
    [-5.5, -13],
    [5.5, -13],
  ];

  const ceilingLights: Array<[number, number]> = [
    [-4.2, -3.5],
    [0, -3.5],
    [4.2, -3.5],
    [-4.2, 2.2],
    [0, 2.2],
    [4.2, 2.2],
    [-4.2, -9.8],
    [0, -9.8],
    [4.2, -9.8],
  ];

  return (
    <group>
      <group ref={groupRef}>
        <VehicleModel
          vehicleId={selectedVehicleId}
          customization={custom}
          headlightsOn
          showWeapons={showWeapons}
        />
      </group>

      {/* Smooth Underground Concrete Parking Floor */}
      <mesh position={[0, -0.02, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[52, 52]} />
        <meshStandardMaterial
          map={concreteTex}
          color="#8f959c"
          roughness={0.44}
          metalness={0.22}
          envMapIntensity={1.15}
        />
      </mesh>
      <ContactShadows position={[0, 0.01, 0]} opacity={0.78} scale={11} blur={1.7} far={4} />

      {/* Parking Bay Striping & Yellow/Black Wheel Stops */}
      <mesh position={[-2.6, 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.12, 6.2]} />
        <meshBasicMaterial color="#cbd5e1" transparent opacity={0.45} />
      </mesh>
      <mesh position={[2.6, 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.12, 6.2]} />
        <meshBasicMaterial color="#cbd5e1" transparent opacity={0.45} />
      </mesh>
      <mesh position={[0, 0.07, -3.6]} receiveShadow>
        <boxGeometry args={[3.4, 0.14, 0.28]} />
        <meshStandardMaterial map={hazardTex} roughness={0.6} />
      </mesh>

      {/* Underground Concrete Ceiling Slab + Structural Cross Beams */}
      <mesh position={[0, 4.9, -2]} rotation={[Math.PI / 2, 0, 0]}>
        <planeGeometry args={[52, 52]} />
        <meshStandardMaterial color="#3b4048" roughness={0.92} />
      </mesh>
      {[-13, -5.2, 4.8].map((bz, bi) => (
        <mesh key={`beam-${bi}`} position={[0, 4.5, bz]}>
          <boxGeometry args={[42, 0.65, 0.85]} />
          <meshStandardMaterial color="#4b525c" roughness={0.85} />
        </mesh>
      ))}

      {/* Concrete Garage Back Wall + Cool Glass Elevator/Bay Doors */}
      <mesh position={[0, 2.4, -18]}>
        <boxGeometry args={[44, 5.2, 0.6]} />
        <meshStandardMaterial map={concreteTex} color="#5e646d" roughness={0.88} />
      </mesh>
      {[-3.2, 0, 3.2].map((gx, gi) => (
        <mesh key={`gdoor-${gi}`} position={[gx, 1.9, -17.6]}>
          <boxGeometry args={[2.9, 3.6, 0.14]} />
          <meshPhysicalMaterial
            color="#0f3d47"
            emissive="#0c4a55"
            emissiveIntensity={0.45}
            roughness={0.12}
            metalness={0.55}
            clearcoat={0.8}
          />
        </mesh>
      ))}

      {/* Structural Concrete Columns with Yellow/Black Diagonal Hazard Stripes */}
      {pillarCoords.map(([px, pz], idx) => (
        <group key={`pillar-${idx}`} position={[px, 0, pz]}>
          <mesh position={[0, 2.45, 0]} castShadow receiveShadow>
            <boxGeometry args={[1.05, 4.9, 1.05]} />
            <meshStandardMaterial map={concreteTex} color="#6b727c" roughness={0.88} />
          </mesh>
          <mesh position={[0, 0.88, 0]}>
            <boxGeometry args={[1.09, 1.15, 1.09]} />
            <meshStandardMaterial map={hazardTex} roughness={0.58} />
          </mesh>
        </group>
      ))}

      {/* Overhead Fluorescent Strip Light Fixtures */}
      {ceilingLights.map(([lx, lz], idx) => (
        <group key={`fl-light-${idx}`} position={[lx, 4.65, lz]}>
          <mesh>
            <boxGeometry args={[2.1, 0.08, 0.36]} />
            <meshBasicMaterial color="#e0f2fe" />
          </mesh>
        </group>
      ))}

      {/* Background Covered Stored Vehicles in Adjacent Parking Stalls */}
      {[
        { x: -7.8, z: -9.8, rotY: 0.15 },
        { x: 8.6, z: -9.6, rotY: -0.18 },
      ].map((c, ci) => (
        <group key={`covered-${ci}`} position={[c.x, 0, c.z]} rotation={[0, c.rotY, 0]}>
          <mesh position={[0, 0.56, 0]} castShadow>
            <boxGeometry args={[1.95, 0.92, 4.35]} />
            <meshStandardMaterial color="#373c44" roughness={0.92} />
          </mesh>
          <mesh position={[0, 1.05, -0.15]} castShadow>
            <boxGeometry args={[1.65, 0.52, 2.15]} />
            <meshStandardMaterial color="#30353d" roughness={0.92} />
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
      camera={{ position: [4.6, 1.75, 5.1], fov: 40 }}
      gl={{ toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.05 }}
      className="h-full w-full"
    >
      <color attach="background" args={['#1d2229']} />
      <fog attach="fog" args={['#1d2229', 14, 34]} />

      <Environment resolution={128} frames={1}>
        <Lightformer
          form="rect"
          intensity={3.2}
          color="#e0f2fe"
          position={[0, 5.5, 0]}
          rotation={[Math.PI / 2, 0, 0]}
          scale={[16, 10, 1]}
        />
        <Lightformer
          form="rect"
          intensity={2.2}
          color="#f8fafc"
          position={[8, 2.8, 5]}
          rotation={[0, -Math.PI / 3, 0]}
          scale={[12, 4, 1]}
        />
        <Lightformer
          form="rect"
          intensity={1.6}
          color="#93c5fd"
          position={[-9, 2.8, -4]}
          rotation={[0, Math.PI / 3, 0]}
          scale={[12, 4, 1]}
        />
      </Environment>

      <ambientLight intensity={0.48} />
      <spotLight
        position={[5.5, 7.5, 5.2]}
        angle={0.55}
        penumbra={0.65}
        intensity={135}
        castShadow
        color="#f8fafc"
      />
      <spotLight
        position={[-6, 4.6, -4.5]}
        angle={0.6}
        penumbra={0.8}
        intensity={75}
        color="#bae6fd"
      />

      <Suspense fallback={null}>
        <ShowroomStage autoRotate={autoRotate} />
      </Suspense>

      <CameraRig
        cameraPreset={cameraPreset}
        autoRotate={autoRotate}
        interactive={interactive}
        controlsRef={controlsRef}
      />
    </Canvas>
  );
}
