'use client';

import { Suspense, useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, Environment, Lightformer, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { getColorFilterCss, useGameStore } from '../engine/store';
import { getVehicleById } from '../vehicles/catalog';
import { VehicleModel } from './VehicleModel';
import { getSidewalkTexture } from '../engine/textures';

export type ShowroomCameraPreset = 'hero' | 'front' | 'side' | 'rear';

// Vehicle local frame: +Z = Front, -Z = Rear, +X = Left Side, +Y = Up
const PRESET_DIRS: Record<ShowroomCameraPreset, THREE.Vector3> = {
  hero: new THREE.Vector3(0.72, 0.24, 0.78).normalize(),
  front: new THREE.Vector3(0.0, 0.17, 1.0).normalize(),
  side: new THREE.Vector3(1.0, 0.15, 0.0).normalize(),
  rear: new THREE.Vector3(0.0, 0.21, -1.0).normalize(),
};

const UP_AXIS = new THREE.Vector3(0, 1, 0);

function computeFullCarFraming(
  vehicleId: string,
  preset: ShowroomCameraPreset,
  yawRad: number,
  fovDeg: number,
  aspect: number,
  autoRotate: boolean,
  interactive: boolean
): { pos: [number, number, number]; target: [number, number, number]; minDist: number; maxDist: number } {
  const def = getVehicleById(vehicleId);
  const { length, width, height } = def.dimensions;
  const localDir = PRESET_DIRS[preset] ?? PRESET_DIRS.hero;

  const targetY = Math.max(0.45, height * 0.44);
  const vTan = Math.tan(THREE.MathUtils.degToRad(fovDeg * 0.5));
  const safeAspect = Math.max(0.55, aspect);
  const hTan = vTan * safeAspect;

  const hl = length * 0.52;
  const hw = width * 0.54;

  // Measure horizontal width along local camera perpendicular (invariant to turntable yaw)
  const localLen = Math.hypot(localDir.x, localDir.z) || 1;
  const rightX = -localDir.z / localLen;
  const rightZ = localDir.x / localLen;
  const directionalHalfW = Math.abs(rightX) * hw + Math.abs(rightZ) * hl;
  const worstCaseHalfW = autoRotate ? Math.hypot(hw, hl) * 1.04 : directionalHalfW * 1.06;

  // Leave generous framing margin so front splitter, rear wing, and all wheels remain completely inside frame
  const margin = interactive ? 1.24 : 1.48;
  const distForWidth = (worstCaseHalfW * margin) / hTan;
  const distForHeight = ((height * 0.65) * margin) / vTan;
  const baseMin = interactive
    ? Math.max(3.8, worstCaseHalfW * 1.75)
    : Math.max(6.4, Math.hypot(hw, hl) * 2.25);
  const dist = Math.max(baseMin, distForWidth, distForHeight);

  // Rotate local camera direction by the turntable's current Y angle so Front/Side/Rear always match the car!
  const worldDir = localDir.clone().applyAxisAngle(UP_AXIS, yawRad);

  return {
    pos: [worldDir.x * dist, targetY + worldDir.y * dist, worldDir.z * dist],
    target: [0, targetY, 0],
    minDist: Math.max(2.9, Math.hypot(hw, hl) * 1.02),
    maxDist: Math.max(13.5, dist * 1.65),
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
  presetNonce,
  autoRotate,
  interactive,
  controlsRef,
  turntableYawRef,
}: {
  cameraPreset: ShowroomCameraPreset;
  presetNonce: number;
  autoRotate: boolean;
  interactive: boolean;
  controlsRef: React.RefObject<OrbitControlsImpl | null>;
  turntableYawRef: React.MutableRefObject<number>;
}) {
  const selectedVehicleId = useGameStore((s) => s.selectedVehicleId);
  const { camera, size } = useThree();
  const desiredPosRef = useRef(new THREE.Vector3(4.6, 1.75, 5.1));
  const desiredTargetRef = useRef(new THREE.Vector3(0, 0.58, 0));
  const animatingRef = useRef(false);
  const prevVehicleRef = useRef(selectedVehicleId);
  const prevPresetRef = useRef(cameraPreset);
  const prevNonceRef = useRef(presetNonce);
  const tmpCurOffsetRef = useRef(new THREE.Vector3());
  const tmpDesOffsetRef = useRef(new THREE.Vector3());

  const aspect = size.width > 0 && size.height > 0 ? size.width / size.height : 1.5;
  const framing = useMemo(
    () =>
      computeFullCarFraming(
        selectedVehicleId,
        cameraPreset,
        0,
        40,
        aspect,
        autoRotate,
        interactive
      ),
    [selectedVehicleId, cameraPreset, aspect, autoRotate, interactive]
  );

  useEffect(() => {
    const liveFraming = computeFullCarFraming(
      selectedVehicleId,
      cameraPreset,
      turntableYawRef.current,
      40,
      aspect,
      autoRotate,
      interactive
    );
    desiredPosRef.current.set(...liveFraming.pos);
    desiredTargetRef.current.set(...liveFraming.target);

    const switchedModel = prevVehicleRef.current !== selectedVehicleId;
    const switchedPreset = prevPresetRef.current !== cameraPreset;
    const clickedPreset = prevNonceRef.current !== presetNonce;
    prevVehicleRef.current = selectedVehicleId;
    prevPresetRef.current = cameraPreset;
    prevNonceRef.current = presetNonce;

    if (!interactive || switchedModel || switchedPreset || clickedPreset) {
      animatingRef.current = true;
    } else if (camera.position.distanceTo(desiredPosRef.current) > liveFraming.maxDist * 0.72) {
      animatingRef.current = true;
    }
  }, [
    selectedVehicleId,
    cameraPreset,
    presetNonce,
    aspect,
    autoRotate,
    interactive,
    camera,
    turntableYawRef,
  ]);

  // Snap to clean initial full-car framing on first mount
  useEffect(() => {
    const initFraming = computeFullCarFraming(
      selectedVehicleId,
      cameraPreset,
      turntableYawRef.current,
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
    const t = 1 - Math.exp(-8.5 * Math.min(delta, 0.05));
    const curTarget = controlsRef.current ? controlsRef.current.target : desiredTargetRef.current;

    if (controlsRef.current) {
      controlsRef.current.target.lerp(desiredTargetRef.current, t);
    }

    // Orbit smoothly along sphere around car instead of flying linearly through the chassis on Front<->Rear
    const curOffset = tmpCurOffsetRef.current.copy(camera.position).sub(curTarget);
    const desOffset = tmpDesOffsetRef.current.copy(desiredPosRef.current).sub(desiredTargetRef.current);
    const curRadius = Math.max(2.5, curOffset.length());
    const desRadius = Math.max(2.5, desOffset.length());
    const nextRadius = THREE.MathUtils.lerp(curRadius, desRadius, t);

    const curAngle = Math.atan2(curOffset.x, curOffset.z);
    const desAngle = Math.atan2(desOffset.x, desOffset.z);
    let deltaAngle = desAngle - curAngle;
    while (deltaAngle > Math.PI) deltaAngle -= Math.PI * 2;
    while (deltaAngle < -Math.PI) deltaAngle += Math.PI * 2;
    const nextAngle = curAngle + deltaAngle * t;

    const curHoriz = Math.hypot(curOffset.x, curOffset.z);
    const desHoriz = Math.hypot(desOffset.x, desOffset.z);
    const curPitch = Math.atan2(curOffset.y, curHoriz);
    const desPitch = Math.atan2(desOffset.y, desHoriz);
    const nextPitch = THREE.MathUtils.lerp(curPitch, desPitch, t);

    const cosP = Math.cos(nextPitch);
    camera.position.set(
      curTarget.x + Math.sin(nextAngle) * cosP * nextRadius,
      curTarget.y + Math.sin(nextPitch) * nextRadius,
      curTarget.z + Math.cos(nextAngle) * cosP * nextRadius
    );

    if (controlsRef.current) {
      controlsRef.current.update();
    } else {
      camera.lookAt(desiredTargetRef.current);
    }

    if (Math.abs(deltaAngle) < 0.01 && Math.abs(nextRadius - desRadius) < 0.04) {
      camera.position.copy(desiredPosRef.current);
      if (controlsRef.current) {
        controlsRef.current.target.copy(desiredTargetRef.current);
        controlsRef.current.update();
      }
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

function ShowroomStage({
  autoRotate,
  turntableYawRef,
}: {
  autoRotate: boolean;
  turntableYawRef: React.MutableRefObject<number>;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const selectedVehicleId = useGameStore((s) => s.selectedVehicleId);
  const customizations = useGameStore((s) => s.customizations);
  const showWeapons = useGameStore((s) => s.showWeapons);
  const custom = customizations[selectedVehicleId];

  const concreteTex = useMemo(() => {
    const t = getSidewalkTexture().clone();
    t.repeat.set(11, 11);
    t.needsUpdate = true;
    return t;
  }, []);
  const hazardTex = useMemo(() => createHazardStripeTexture(), []);

  useEffect(() => {
    return () => {
      concreteTex.dispose();
      hazardTex.dispose();
    };
  }, [concreteTex, hazardTex]);

  useFrame((_, delta) => {
    if (autoRotate) {
      turntableYawRef.current = (turntableYawRef.current + Math.min(delta, 0.05) * 0.2) % (Math.PI * 2);
    }
    if (groupRef.current) {
      groupRef.current.rotation.y = turntableYawRef.current;
    }
  });

  // Columns placed well outside max camera orbit radius (>= 16.5m from center) so NO pillar ever blocks the car
  const pillarCoords: Array<[number, number]> = [
    [-16.5, -16],
    [16.5, -16],
    [-16.5, 0],
    [16.5, 0],
    [-16.5, 16],
    [16.5, 16],
    [-7.5, -16.5],
    [7.5, -16.5],
  ];

  const ceilingLights: Array<[number, number]> = [
    [-4.8, -4.5],
    [0, -4.5],
    [4.8, -4.5],
    [-4.8, 3.2],
    [0, 3.2],
    [4.8, 3.2],
    [-4.8, -12],
    [0, -12],
    [4.8, -12],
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
        <planeGeometry args={[64, 64]} />
        <meshStandardMaterial
          map={concreteTex}
          color="#8f959c"
          roughness={0.44}
          metalness={0.22}
          envMapIntensity={1.15}
        />
      </mesh>
      <ContactShadows position={[0, 0.01, 0]} opacity={0.78} scale={11} blur={1.7} far={4} />

      {/* Flat Painted Parking Bay Lines (no elevated curbs obscuring bumpers in Rear/Front low views) */}
      <mesh position={[-3.0, 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.12, 7.2]} />
        <meshBasicMaterial color="#cbd5e1" transparent opacity={0.42} />
      </mesh>
      <mesh position={[3.0, 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.12, 7.2]} />
        <meshBasicMaterial color="#cbd5e1" transparent opacity={0.42} />
      </mesh>
      <mesh position={[0, 0.004, -3.6]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[6.12, 0.12]} />
        <meshBasicMaterial color="#eab308" transparent opacity={0.38} />
      </mesh>

      {/* Underground Concrete Ceiling Slab + Structural Cross Beams */}
      <mesh position={[0, 5.4, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <planeGeometry args={[64, 64]} />
        <meshStandardMaterial color="#3b4048" roughness={0.92} />
      </mesh>
      {[-16, 0, 16].map((bz, bi) => (
        <mesh key={`beam-${bi}`} position={[0, 5.0, bz]}>
          <boxGeometry args={[48, 0.65, 0.85]} />
          <meshStandardMaterial color="#4b525c" roughness={0.85} />
        </mesh>
      ))}

      {/* Concrete Garage Back Wall + Cool Glass Elevator/Bay Doors */}
      <mesh position={[0, 2.7, -23]}>
        <boxGeometry args={[52, 5.6, 0.6]} />
        <meshStandardMaterial map={concreteTex} color="#5e646d" roughness={0.88} />
      </mesh>
      {[-3.4, 0, 3.4].map((gx, gi) => (
        <mesh key={`gdoor-${gi}`} position={[gx, 2.0, -22.6]}>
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

      {/* Structural Concrete Perimeter Columns with Yellow/Black Diagonal Hazard Stripes */}
      {pillarCoords.map(([px, pz], idx) => (
        <group key={`pillar-${idx}`} position={[px, 0, pz]}>
          <mesh position={[0, 2.7, 0]} castShadow receiveShadow>
            <boxGeometry args={[1.05, 5.4, 1.05]} />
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
        <group key={`fl-light-${idx}`} position={[lx, 5.15, lz]}>
          <mesh>
            <boxGeometry args={[2.1, 0.08, 0.36]} />
            <meshBasicMaterial color="#e0f2fe" />
          </mesh>
        </group>
      ))}

      {/* Background Covered Stored Vehicles in Outer Stalls */}
      {[
        { x: -11.8, z: -13.5, rotY: 0.18 },
        { x: 11.8, z: -13.5, rotY: -0.18 },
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
  presetNonce = 0,
  autoRotate = true,
}: {
  interactive?: boolean;
  cameraPreset?: ShowroomCameraPreset;
  presetNonce?: number;
  autoRotate?: boolean;
}) {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const turntableYawRef = useRef(0);
  const photoFilter = useGameStore((s) => s.photoFilter);
  const colorFilterCss = getColorFilterCss(photoFilter);

  return (
    <div className="h-full w-full" style={colorFilterCss === 'none' ? undefined : { filter: colorFilterCss }}>
      <Canvas
        shadows='percentage'
        dpr={[1, 1.75]}
        camera={{ position: [4.6, 1.75, 5.1], fov: 40 }}
        gl={{ toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.05 }}
        className="h-full w-full"
      >
      <color attach="background" args={['#1d2229']} />
      <fog attach="fog" args={['#1d2229', 16, 40]} />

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
        <ShowroomStage autoRotate={autoRotate} turntableYawRef={turntableYawRef} />
      </Suspense>

      <CameraRig
        cameraPreset={cameraPreset}
        presetNonce={presetNonce}
        autoRotate={autoRotate}
        interactive={interactive}
        controlsRef={controlsRef}
        turntableYawRef={turntableYawRef}
      />
    </Canvas>
    </div>
  );
}
