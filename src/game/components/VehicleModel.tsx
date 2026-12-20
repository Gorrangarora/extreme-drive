'use client';

import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useGLTF } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import {
  VEHICLES,
  getVehicleById,
  type VehicleCustomization,
  type SpoilerStyle,
} from '../vehicles/catalog';
import { clamp } from '../world/worldMap';
import { liveTelemetry } from '../engine/telemetry';
import { useGameStore } from '../engine/store';

const PRELOAD_VEHICLE_IDS = new Set([
  'car-sierra-red',
  'car-sierra-blue',
  'car-sierra-green',
  'car-sierra-white',
  'suv-bronco-grey',
  'suv-bronco-blue-offroad',
  'suv-bronco-black',
  'bike-hornet-green',
  'bike-bullet-black',
  'supercar-wedge-yellow',
  'gt-fastback-blue',
  'coupe-modern-red',
  'roadster-red',
  'jeep-willys-olive',
  'atv-quad-red',
  'buggy-beach-orange',
  'sandrail-red',
]);

for (const v of VEHICLES) {
  if (PRELOAD_VEHICLE_IDS.has(v.id)) {
    useGLTF.preload(v.glbPath);
  }
}

const UP_AXIS = new THREE.Vector3(0, 1, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const DEFAULT_QUAT = new THREE.Quaternion();

interface VehicleModelProps {
  vehicleId: string;
  customization?: Partial<VehicleCustomization>;
  paintColorOverride?: string;
  wheelSpinRef?: React.MutableRefObject<number>;
  steerAngleRef?: React.MutableRefObject<number>;
  pitchRef?: React.MutableRefObject<number>;
  rollRef?: React.MutableRefObject<number>;
  wheelTravelRef?: React.MutableRefObject<[number, number, number, number]>;
  nitroActiveRef?: React.MutableRefObject<boolean>;
  brakingRef?: React.MutableRefObject<boolean>;
  headlightsOn?: boolean;
  showWeapons?: boolean;
  isInteriorView?: boolean;
  damagePct?: number;
  teamBadgeColor?: string;
  castShadow?: boolean;
}

function getFinishParams(finish: VehicleCustomization['finish'] = 'metallic') {
  switch (finish) {
    case 'matte':
      return { roughness: 0.68, metalness: 0.18, clearcoat: 0.1, clearcoatRoughness: 0.55 };
    case 'gloss':
      return { roughness: 0.14, metalness: 0.3, clearcoat: 1.0, clearcoatRoughness: 0.05 };
    case 'chrome':
      return { roughness: 0.08, metalness: 0.92, clearcoat: 1.0, clearcoatRoughness: 0.03 };
    case 'metallic':
    default:
      return { roughness: 0.22, metalness: 0.42, clearcoat: 0.92, clearcoatRoughness: 0.08 };
  }
}

export function VehicleModel({
  vehicleId,
  customization,
  paintColorOverride,
  wheelSpinRef,
  steerAngleRef,
  pitchRef,
  rollRef,
  wheelTravelRef,
  nitroActiveRef,
  brakingRef,
  headlightsOn,
  showWeapons = true,
  isInteriorView = false,
  damagePct = 0,
  teamBadgeColor,
  castShadow = true,
}: VehicleModelProps) {
  const def = useMemo(() => getVehicleById(vehicleId), [vehicleId]);
  const gltf = useGLTF(def.glbPath);
  const weather = useGameStore((s) => s.weather);

  const bodyTiltGroupRef = useRef<THREE.Group>(null);
  const flameLeftRef = useRef<THREE.Mesh>(null);
  const flameRightRef = useRef<THREE.Mesh>(null);
  const steeringWheelRef = useRef<THREE.Group>(null);
  const wiperRef = useRef<THREE.Mesh>(null);
  const rpmGaugeFillRef = useRef<THREE.Mesh>(null);
  const mgBarrelsLeftRef = useRef<THREE.Group>(null);
  const mgBarrelsRightRef = useRef<THREE.Group>(null);

  const tmpSpinQuatRef = useRef(new THREE.Quaternion());
  const tmpSteerQuatRef = useRef(new THREE.Quaternion());

  const taillightMatRefs = useRef<THREE.MeshStandardMaterial[]>([]);
  const headlightMatRefs = useRef<THREE.MeshStandardMaterial[]>([]);
  const indicatorMatRefs = useRef<THREE.MeshStandardMaterial[]>([]);

  const paintColor = paintColorOverride ?? customization?.paintColor ?? def.defaultColor;
  const finish = customization?.finish ?? 'metallic';
  const factoryWheelHex = def.id === 'suv-bronco-blue-offroad' ? '#c89628' : '#e4e4e7';
  const wheelColor = customization?.wheelColor ?? factoryWheelHex;
  const wheelStyle = customization?.wheelStyle ?? 'sport';
  const spoiler: SpoilerStyle = customization?.spoiler ?? 'none';
  const neonColor = customization?.neonColor ?? '#06b6d4';

  const clonedScene = useMemo(() => {
    const clone = gltf.scene.clone(true);
    clone.traverse((obj) => {
      obj.userData.basePos = obj.position.clone();
      obj.userData.baseRot = obj.rotation.clone();
      obj.userData.baseQuat = obj.quaternion.clone();
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = castShadow;
        mesh.receiveShadow = true;
        if (Array.isArray(mesh.material)) {
          mesh.material = mesh.material.map((m) => m.clone());
        } else if (mesh.material) {
          mesh.material = mesh.material.clone();
        }
      }
    });
    return clone;
  }, [gltf.scene, castShadow]);

  const wheelRefs = useMemo(() => {
    return {
      fl: clonedScene.getObjectByName('Wheel_FL') ?? clonedScene.getObjectByName('Wheel_F'),
      fr: clonedScene.getObjectByName('Wheel_FR'),
      rl: clonedScene.getObjectByName('Wheel_RL') ?? clonedScene.getObjectByName('Wheel_R'),
      rr: clonedScene.getObjectByName('Wheel_RR'),
    };
  }, [clonedScene]);

  // Apply PBR Paint, Clearcoat, Wheel Finish, Visible Crash Damage & Cockpit Layer Filtering synchronously
  useLayoutEffect(() => {
    const { roughness, metalness, clearcoat, clearcoatRoughness } = getFinishParams(finish);
    const basePaint = new THREE.Color(paintColor);
    if (damagePct > 0.25) {
      basePaint.lerp(new THREE.Color('#27272a'), clamp((damagePct - 0.25) * 0.8, 0, 0.7));
    }
    const customWheelTint =
      wheelColor.toLowerCase() !== factoryWheelHex.toLowerCase() ? wheelColor : null;

    taillightMatRefs.current = [];
    headlightMatRefs.current = [];
    indicatorMatRefs.current = [];

    clonedScene.traverse((obj) => {
      const bp = obj.userData.basePos as THREE.Vector3 | undefined;
      const br = obj.userData.baseRot as THREE.Euler | undefined;
      if (bp && !obj.name.startsWith('Wheel_')) obj.position.copy(bp);
      if (br && !obj.name.startsWith('Wheel_')) obj.rotation.copy(br);

      // Cockpit interior view hides window tint and static GLB dash/seat on 4-wheelers
      if (
        isInteriorView &&
        (obj.name === 'Body_glass' ||
          (def.category !== 'bike' && (obj.name === 'Body_dash' || obj.name === 'Body_seat')))
      ) {
        obj.visible = false;
      } else {
        obj.visible = true;
      }

      // Visible progressive structural crash damage (crumpled bumper, skewed plate, buckled trim)
      if (damagePct > 0.18 && !isInteriorView) {
        const sev = clamp((damagePct - 0.18) / 0.82, 0, 1);
        if (obj.name === 'Body_bumper') {
          obj.rotation.z += sev * 0.08;
          obj.rotation.x += sev * 0.06;
          obj.position.y -= sev * 0.05;
        } else if (obj.name === 'Body_plate') {
          obj.rotation.z -= sev * 0.18;
          obj.position.y -= sev * 0.03;
        } else if (obj.name === 'Body_chrome' && damagePct > 0.35) {
          obj.rotation.z += sev * 0.04;
        }
      }

      if (!(obj as THREE.Mesh).isMesh) return;
      const mesh = obj as THREE.Mesh;
      const mat = mesh.material as THREE.MeshStandardMaterial;
      if (!mat) return;

      if (mesh.name === 'Body_paint') {
        const scratchRough = damagePct > 0.25 ? (damagePct - 0.2) * 0.55 : 0;
        mesh.material = new THREE.MeshPhysicalMaterial({
          color: basePaint,
          roughness: clamp(roughness + scratchRough, 0.06, 0.95),
          metalness: metalness * (1 - damagePct * 0.45),
          clearcoat: clearcoat * (1 - damagePct * 0.75),
          clearcoatRoughness,
          envMapIntensity: 1.5,
          side: THREE.DoubleSide,
        });
      } else if (mesh.name === 'Body_paint2') {
        const customAccent =
          customization?.accentColor &&
          customization.accentColor.toLowerCase() !== def.accentColor.toLowerCase()
            ? customization.accentColor
            : null;
        const stripeCol = customAccent
          ? new THREE.Color(customAccent)
          : mat.color
            ? mat.color.clone()
            : new THREE.Color(def.accentColor);
        mesh.material = new THREE.MeshPhysicalMaterial({
          color: stripeCol,
          roughness: clamp(roughness + 0.04, 0.08, 0.9),
          metalness: metalness * 0.75,
          clearcoat: clearcoat * (1 - damagePct * 0.6),
          clearcoatRoughness,
          envMapIntensity: 1.4,
          side: THREE.DoubleSide,
        });
      } else if (mesh.name === 'Body_glass') {
        const shattered = damagePct > 0.45;
        mesh.material = new THREE.MeshPhysicalMaterial({
          color: shattered ? '#64748b' : '#0f172a',
          roughness: shattered ? 0.4 : 0.05,
          metalness: shattered ? 0.08 : 0.18,
          clearcoat: shattered ? 0.2 : 1.0,
          clearcoatRoughness: shattered ? 0.35 : 0.02,
          reflectivity: 0.95,
          ior: 1.52,
          envMapIntensity: 1.75,
          transparent: true,
          opacity: shattered ? 0.72 : 0.44,
          side: THREE.DoubleSide,
        });
      } else if (
        mesh.name.includes('_alloy') ||
        mesh.name.includes('_gold') ||
        mesh.name.includes('_wwhite') ||
        mesh.name.includes('_rim') ||
        (mesh.name.startsWith('Wheel_') && mesh.name.includes('_chrome'))
      ) {
        if (customWheelTint) {
          mat.color.set(customWheelTint);
        }
        mat.metalness = wheelStyle === 'armored' ? 0.4 : 0.65;
        mat.roughness = wheelStyle === 'offroad' ? 0.34 : 0.2;
        mat.envMapIntensity = 1.6;
      } else if (mesh.name === 'Body_tail') {
        if (!mat.emissive || mat.emissive.getHex() === 0) {
          mat.emissive = new THREE.Color('#991b1b');
        }
        taillightMatRefs.current.push(mat);
      } else if (mesh.name === 'Body_head') {
        if (!mat.emissive || mat.emissive.getHex() === 0) {
          mat.emissive = new THREE.Color('#fef3c7');
        }
        headlightMatRefs.current.push(mat);
      } else if (mesh.name === 'Body_amber') {
        if (!mat.emissive || mat.emissive.getHex() === 0) {
          mat.emissive = new THREE.Color('#d97706');
        }
        indicatorMatRefs.current.push(mat);
      }
    });
  }, [
    clonedScene,
    paintColor,
    finish,
    wheelColor,
    factoryWheelHex,
    wheelStyle,
    damagePct,
    isInteriorView,
    customization?.accentColor,
    def.accentColor,
    def.category,
  ]);

  useFrame((state, delta) => {
    const spin = wheelSpinRef?.current ?? 0;
    const steer = steerAngleRef?.current ?? 0;
    const isNitro = nitroActiveRef?.current ?? false;
    const isBraking = brakingRef?.current ?? false;
    const lightsActive = headlightsOn ?? liveTelemetry.isNight;
    const travel = wheelTravelRef?.current;

    for (const tMat of taillightMatRefs.current) {
      tMat.emissiveIntensity = isBraking ? 4.2 : lightsActive ? 1.9 : 0.55;
    }

    // Broken/flickering headlamp when heavily damaged
    const hlFlicker =
      damagePct > 0.72 ? 0.08 : damagePct > 0.48 && Math.sin(state.clock.elapsedTime * 34) > 0.15 ? 0.15 : 1;
    for (let hi = 0; hi < headlightMatRefs.current.length; hi++) {
      headlightMatRefs.current[hi].emissiveIntensity = (lightsActive ? 3.8 : 0.55) * hlFlicker;
    }

    // Spin twin 6-barrel rotary miniguns while firing
    if (showWeapons && liveTelemetry.isFiringMg) {
      if (mgBarrelsLeftRef.current) mgBarrelsLeftRef.current.rotation.z += delta * 36;
      if (mgBarrelsRightRef.current) mgBarrelsRightRef.current.rotation.z -= delta * 36;
    }

    if (steeringWheelRef.current) {
      steeringWheelRef.current.rotation.z = -steer * (def.category === 'bike' ? 0.45 : 2.1);
    }

    if (wiperRef.current) {
      wiperRef.current.rotation.z =
        weather === 'rain' ? Math.sin(state.clock.elapsedTime * 6.5) * 0.55 : 0.48;
    }

    if (rpmGaugeFillRef.current) {
      const rpmPct = clamp((liveTelemetry.rpm - 800) / 7600, 0.06, 1);
      rpmGaugeFillRef.current.scale.x = rpmPct;
    }

    // Turn indicator pulse on hard cornering
    const blinkOn = Math.sin(state.clock.elapsedTime * 11) > 0;
    const indIntensity = Math.abs(steer) > 0.35 && blinkOn ? 2.6 : 0.35;
    for (const iMat of indicatorMatRefs.current) {
      iMat.emissiveIntensity = indIntensity;
    }

    // Animate car-module GLB wheels while preserving their native glTF baseQuat axle orientation
    const animateWheel = (
      wheel: THREE.Object3D | undefined,
      travelOffset: number | undefined,
      steerRad: number,
      axleSign: 1 | -1
    ) => {
      if (!wheel) return;
      const basePos = wheel.userData.basePos as THREE.Vector3 | undefined;
      const baseQuat = (wheel.userData.baseQuat as THREE.Quaternion | undefined) ?? DEFAULT_QUAT;
      const baseY = basePos ? basePos.y : def.dimensions.wheelRadius;
      wheel.position.y = Math.max(baseY * 0.82, baseY + (travelOffset ?? 0));

      tmpSpinQuatRef.current.setFromAxisAngle(Z_AXIS, spin * axleSign);
      wheel.quaternion.copy(baseQuat).multiply(tmpSpinQuatRef.current);
      if (steerRad !== 0) {
        tmpSteerQuatRef.current.setFromAxisAngle(UP_AXIS, steerRad);
        wheel.quaternion.premultiply(tmpSteerQuatRef.current);
      }
    };

    const frontSteer = steer * 0.44;
    animateWheel(wheelRefs.fl, travel?.[0], frontSteer, 1);
    animateWheel(wheelRefs.fr, travel?.[1], frontSteer, -1);
    animateWheel(wheelRefs.rl, travel?.[2], 0, 1);
    animateWheel(wheelRefs.rr, travel?.[3], 0, -1);

    if (bodyTiltGroupRef.current) {
      const targetPitch = pitchRef?.current ?? 0;
      const leanBias =
        def.category === 'bike'
          ? -steer * clamp(liveTelemetry.speedKmh / 100, 0, 1) * 0.36
          : 0;
      const targetRoll = (rollRef?.current ?? 0) + leanBias;
      bodyTiltGroupRef.current.rotation.x = THREE.MathUtils.lerp(
        bodyTiltGroupRef.current.rotation.x,
        targetPitch,
        0.16
      );
      bodyTiltGroupRef.current.rotation.z = THREE.MathUtils.lerp(
        bodyTiltGroupRef.current.rotation.z,
        targetRoll,
        0.16
      );
    }

    if (flameLeftRef.current && flameRightRef.current) {
      const flicker = isNitro ? 0.85 + Math.sin(state.clock.elapsedTime * 55) * 0.35 : 0;
      flameLeftRef.current.scale.set(1, flicker, 1);
      flameRightRef.current.scale.set(1, flicker, 1);
      flameLeftRef.current.visible = isNitro;
      flameRightRef.current.visible = isNitro;
    }
  });

  const halfL = def.dimensions.length * 0.5;
  const trunkY = def.dimensions.height * 0.62;
  const spoilerTwist = damagePct > 0.5 ? (damagePct - 0.5) * 0.35 : 0;
  const isBronco = def.id.startsWith('suv-bronco');
  const isAtvOrBike = def.category === 'bike' || def.id.startsWith('atv-quad');
  const dashAnchorY =
    def.cockpitAnchor?.dashY ?? (def.category === 'bike' ? 0.92 : isBronco ? 1.32 : 1.01);
  const dashAnchorZ =
    def.cockpitAnchor?.dashZ ?? (def.category === 'bike' ? 0.42 : isBronco ? 1.18 : 0.88);
  const driverSideX =
    def.cockpitAnchor?.driverX ?? (def.category === 'bike' ? 0 : isBronco ? 0.36 : 0.3);

  const [mgX, mgY, mgZ] = def.weaponMount.mgOffset;
  const [msX, msY, msZ] = def.weaponMount.missileOffset;

  return (
    <group>
      <group ref={bodyTiltGroupRef}>
        <primitive object={clonedScene} />

        {/* Toggleable Hood Twin 6-Barrel Rotary Miniguns & Roof Homing Missile Pod */}
        {showWeapons && (
          <group name="mounted_weapons_suite">
            {[-1, 1].map((side) => {
              const isLeft = side > 0;
              const bx = isLeft ? mgX : -mgX;
              const mgScale = isAtvOrBike ? 0.65 : 1;
              return (
                <group
                  key={`mg-${side}`}
                  position={[bx, mgY, mgZ]}
                  scale={[mgScale, mgScale, mgScale]}
                >
                  <mesh position={[0, -0.02, -0.06]} castShadow={castShadow}>
                    <boxGeometry args={[0.12, 0.06, 0.24]} />
                    <meshStandardMaterial color="#18181b" metalness={0.65} roughness={0.45} />
                  </mesh>
                  <mesh position={[0, 0.03, 0.02]} castShadow={castShadow}>
                    <boxGeometry args={[0.11, 0.09, 0.22]} />
                    <meshStandardMaterial color="#334155" metalness={0.82} roughness={0.32} />
                  </mesh>
                  <mesh position={[side * 0.08, 0.02, -0.02]}>
                    <boxGeometry args={[0.065, 0.1, 0.14]} />
                    <meshStandardMaterial color="#3f6212" roughness={0.65} />
                  </mesh>
                  <group
                    ref={isLeft ? mgBarrelsLeftRef : mgBarrelsRightRef}
                    position={[0, 0.035, 0.3]}
                  >
                    {[0, 1, 2, 3, 4, 5].map((bi) => {
                      const a = (bi / 6) * Math.PI * 2;
                      return (
                        <mesh
                          key={bi}
                          position={[Math.cos(a) * 0.022, Math.sin(a) * 0.022, 0]}
                          rotation={[Math.PI / 2, 0, 0]}
                        >
                          <cylinderGeometry args={[0.007, 0.007, 0.42, 6]} />
                          <meshStandardMaterial color="#94a3b8" metalness={0.88} roughness={0.22} />
                        </mesh>
                      );
                    })}
                    <mesh position={[0, 0, 0.16]} rotation={[Math.PI / 2, 0, 0]}>
                      <cylinderGeometry args={[0.038, 0.038, 0.04, 12]} />
                      <meshStandardMaterial color="#111827" metalness={0.75} roughness={0.35} />
                    </mesh>
                  </group>
                </group>
              );
            })}

            {!isInteriorView && (
              <group
                position={[msX, msY, msZ]}
                scale={isAtvOrBike ? [0.46, 0.46, 0.5] : [1, 1, 1]}
              >
                <mesh position={[0, -0.03, 0]} castShadow={castShadow}>
                  <boxGeometry args={[0.52, 0.07, 0.64]} />
                  <meshStandardMaterial color="#18181b" metalness={0.6} roughness={0.45} />
                </mesh>
                {[-0.14, 0.14].map((tx, ti) =>
                  [0.06, 0.16].map((ty, ri) => (
                    <group key={`tube-${ti}-${ri}`} position={[tx, ty, 0.04]}>
                      <mesh rotation={[Math.PI / 2, 0, 0]} castShadow={castShadow}>
                        <cylinderGeometry args={[0.044, 0.044, 0.72, 12]} />
                        <meshStandardMaterial color="#334155" metalness={0.82} roughness={0.3} />
                      </mesh>
                      <mesh position={[0, 0, 0.36]} rotation={[Math.PI / 2, 0, 0]}>
                        <cylinderGeometry args={[0.028, 0.02, 0.07, 10]} />
                        <meshStandardMaterial color="#dc2626" emissive="#7f1d1d" emissiveIntensity={0.6} />
                      </mesh>
                    </group>
                  ))
                )}
              </group>
            )}
          </group>
        )}

        {/* Dynamic Spoiler Attachment (4-wheel cars, coupes & SUVs only) */}
        {!isAtvOrBike && !def.cockpitAnchor?.openTop && spoiler === 'gt_wing' && (
          <group position={[0, trunkY + 0.14, -halfL + 0.3]} rotation={[0, 0, spoilerTwist]}>
            <mesh castShadow={castShadow} position={[0, 0.16, 0]}>
              <boxGeometry args={[def.dimensions.width * 0.86, 0.045, 0.26]} />
              <meshPhysicalMaterial color="#111827" roughness={0.22} metalness={0.75} clearcoat={0.8} />
            </mesh>
            <mesh position={[-0.44, 0, 0]}>
              <boxGeometry args={[0.045, 0.26, 0.16]} />
              <meshStandardMaterial color="#18181b" roughness={0.4} metalness={0.8} />
            </mesh>
            <mesh position={[0.44, 0, 0]}>
              <boxGeometry args={[0.045, 0.26, 0.16]} />
              <meshStandardMaterial color="#18181b" roughness={0.4} metalness={0.8} />
            </mesh>
          </group>
        )}

        {!isAtvOrBike && !def.cockpitAnchor?.openTop && spoiler === 'lip' && (
          <mesh castShadow={castShadow} position={[0, trunkY + 0.05, -halfL + 0.16]} rotation={[0, 0, spoilerTwist]}>
            <boxGeometry args={[def.dimensions.width * 0.78, 0.06, 0.14]} />
            <meshPhysicalMaterial color={paintColor} roughness={0.18} metalness={0.65} clearcoat={1} />
          </mesh>
        )}

        {!isAtvOrBike && !def.cockpitAnchor?.openTop && spoiler === 'ducktail' && (
          <mesh castShadow={castShadow} position={[0, trunkY + 0.09, -halfL + 0.18]} rotation={[-0.35, 0, spoilerTwist]}>
            <boxGeometry args={[def.dimensions.width * 0.8, 0.14, 0.16]} />
            <meshPhysicalMaterial color={paintColor} roughness={0.18} metalness={0.65} clearcoat={1} />
          </mesh>
        )}

        {!isAtvOrBike && spoiler === 'combat_rack' && (
          <group position={[0, trunkY + 0.16, -halfL + 0.44]}>
            <mesh castShadow={castShadow}>
              <boxGeometry args={[def.dimensions.width * 0.74, 0.1, 0.3]} />
              <meshStandardMaterial color="#3f3f46" roughness={0.5} metalness={0.8} />
            </mesh>
          </group>
        )}

        {/* Dual Nitro Exhaust Flames */}
        <mesh
          ref={flameLeftRef}
          position={[-0.38, def.dimensions.wheelRadius * 0.75, -halfL - 0.3]}
          rotation={[Math.PI / 2, 0, 0]}
          visible={false}
        >
          <coneGeometry args={[0.1, 0.95, 10]} />
          <meshBasicMaterial color="#38bdf8" transparent opacity={0.92} />
        </mesh>
        <mesh
          ref={flameRightRef}
          position={[0.38, def.dimensions.wheelRadius * 0.75, -halfL - 0.3]}
          rotation={[Math.PI / 2, 0, 0]}
          visible={false}
        >
          <coneGeometry args={[0.1, 0.95, 10]} />
          <meshBasicMaterial color="#38bdf8" transparent opacity={0.92} />
        </mesh>

        {/* Subtle Underglow Neon Strip */}
        <mesh position={[0, 0.1, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[def.dimensions.width * 0.75, def.dimensions.length * 0.72]} />
          <meshBasicMaterial color={neonColor} transparent opacity={0.14} depthWrite={false} />
        </mesh>

        {/* Interior Cockpit Dashboard Rig (Cars, Broncos & Bikes) */}
        {isInteriorView && (
          <group position={[0, dashAnchorY, dashAnchorZ]}>
            {def.category !== 'bike' && (
              <>
                <mesh position={[0, -0.05, 0.2]}>
                  <boxGeometry args={[def.dimensions.width * 0.74, 0.14, 0.44]} />
                  <meshStandardMaterial color="#111827" roughness={0.82} />
                </mesh>
                <mesh position={[0, 0.025, -0.02]}>
                  <boxGeometry args={[def.dimensions.width * 0.7, 0.02, 0.03]} />
                  <meshStandardMaterial color="#64748b" metalness={0.85} roughness={0.25} />
                </mesh>
                <mesh position={[-0.08, 0.065, 0.03]}>
                  <boxGeometry args={[0.26, 0.13, 0.04]} />
                  <meshStandardMaterial color="#0f172a" roughness={0.3} metalness={0.5} />
                </mesh>
                <mesh position={[-0.08, 0.065, 0.008]} rotation={[0, Math.PI, 0]}>
                  <planeGeometry args={[0.22, 0.1]} />
                  <meshBasicMaterial color="#0ea5e9" />
                </mesh>
                <mesh position={[driverSideX, 0.125, 0.11]}>
                  <boxGeometry args={[0.32, 0.11, 0.12]} />
                  <meshStandardMaterial color="#090d16" roughness={0.8} />
                </mesh>
                <mesh position={[def.dimensions.width * 0.39, 0.28, 0.04]} rotation={[-0.38, 0, 0.14]}>
                  <boxGeometry args={[0.044, 0.62, 0.048]} />
                  <meshStandardMaterial color="#1e293b" roughness={0.75} />
                </mesh>
                <mesh position={[-def.dimensions.width * 0.39, 0.28, 0.04]} rotation={[-0.38, 0, -0.14]}>
                  <boxGeometry args={[0.044, 0.62, 0.048]} />
                  <meshStandardMaterial color="#1e293b" roughness={0.75} />
                </mesh>
                <mesh ref={wiperRef} position={[0.1, 0.05, 0.42]} rotation={[0, 0, 0.48]}>
                  <boxGeometry args={[0.42, 0.018, 0.015]} />
                  <meshStandardMaterial color="#0f172a" />
                </mesh>
              </>
            )}

            <mesh position={[driverSideX, 0.115, 0.05]}>
              <boxGeometry args={[0.28, 0.085, 0.03]} />
              <meshStandardMaterial color="#090d16" emissive="#0369a1" emissiveIntensity={0.55} />
            </mesh>
            <mesh
              ref={rpmGaugeFillRef}
              position={[driverSideX, 0.132, 0.033]}
              rotation={[0, Math.PI, 0]}
            >
              <planeGeometry args={[0.22, 0.02]} />
              <meshBasicMaterial color="#22d3ee" />
            </mesh>
            <mesh
              position={[driverSideX - 0.07, 0.095, 0.033]}
              rotation={[0, Math.PI, 0]}
            >
              <circleGeometry args={[0.021, 16]} />
              <meshBasicMaterial color="#38bdf8" />
            </mesh>
            <mesh
              position={[driverSideX + 0.07, 0.095, 0.033]}
              rotation={[0, Math.PI, 0]}
            >
              <circleGeometry args={[0.021, 16]} />
              <meshBasicMaterial color="#f59e0b" />
            </mesh>

            <group
              ref={steeringWheelRef}
              position={[driverSideX, 0.075, -0.05]}
              rotation={[0.22, 0, 0]}
            >
              <mesh>
                <torusGeometry args={[0.155, 0.021, 10, 26]} />
                <meshStandardMaterial color="#111827" roughness={0.62} />
              </mesh>
              <mesh position={[0, 0.155, 0]}>
                <boxGeometry args={[0.032, 0.044, 0.045]} />
                <meshStandardMaterial color="#ef4444" roughness={0.45} />
              </mesh>
              <mesh>
                <boxGeometry args={[0.28, 0.034, 0.02]} />
                <meshStandardMaterial color="#334155" metalness={0.75} roughness={0.32} />
              </mesh>
              <mesh position={[0, -0.055, 0]}>
                <boxGeometry args={[0.04, 0.12, 0.02]} />
                <meshStandardMaterial color="#dc2626" metalness={0.45} roughness={0.4} />
              </mesh>
              <mesh>
                <cylinderGeometry args={[0.045, 0.045, 0.032, 16]} />
                <meshStandardMaterial color="#0f172a" roughness={0.5} metalness={0.5} />
              </mesh>
            </group>
          </group>
        )}

        {/* Team Indicator Halo */}
        {teamBadgeColor && (
          <mesh position={[0, def.dimensions.height + 0.45, 0]}>
            <octahedronGeometry args={[0.24, 0]} />
            <meshBasicMaterial color={teamBadgeColor} />
          </mesh>
        )}
      </group>
    </group>
  );
}
