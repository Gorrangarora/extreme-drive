'use client';

import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import {
  RigidBody,
  CuboidCollider,
  type RapierRigidBody,
  useRapier,
  useBeforePhysicsStep,
  useAfterPhysicsStep,
} from '@react-three/rapier';
import { computeDisplaySpeedKmh, computeEffectiveStats, getVehicleById } from '../vehicles/catalog';
import { useGameStore } from '../engine/store';
import { liveTelemetry } from '../engine/telemetry';
import { audioEngine } from '../engine/audio';
import {
  computeTransmission,
  enforceVehiclePostStepGroundGuard,
  stepRapierVehicleBody,
  type RapierCarSimState,
  type VehicleInputState,
} from '../physics/vehiclePhysics';
import { STUNT_RAMPS, WATER_LEVEL, clamp, getBiomeAt, getDriveableSurfaceHeight } from '../world/worldMap';
import { VehicleModel } from './VehicleModel';
import {
  combatVFXState,
  spawnCollisionSparks,
  spawnExplosion,
  spawnSkidMark,
  spawnTireSmoke,
} from './CombatVFX';
import { applyCombatDamage, findBestMissileTarget, type LockTargetCandidate } from '../combat/combatSystem';

interface PlayerCarProps {
  spawnPosition: [number, number, number];
  spawnHeading: number;
  controlsLocked: boolean;
  targetCandidatesRef: React.MutableRefObject<LockTargetCandidate[]>;
  onPlayerFireNetwork?: (weapon: 'mg' | 'missile' | 'mine', payload: Record<string, unknown>) => void;
}

const FIXED_DT = 1 / 60;
const PHYSICS_GRAVITY = 20;

export function PlayerCar({
  spawnPosition,
  spawnHeading,
  controlsLocked,
  targetCandidatesRef,
  onPlayerFireNetwork,
}: PlayerCarProps) {
  const bodyRef = useRef<RapierRigidBody>(null);
  const visualGroupRef = useRef<THREE.Group>(null);
  const headlightTargetRef = useRef<THREE.Object3D>(new THREE.Object3D());
  const spotlightRef = useRef<THREE.SpotLight>(null);
  const beamGroupRef = useRef<THREE.Group>(null);

  const { camera } = useThree();
  const { rapier, world } = useRapier();

  const selectedVehicleId = useGameStore((s) => s.selectedVehicleId);
  const customizations = useGameStore((s) => s.customizations);
  const cameraStyle = useGameStore((s) => s.cameraStyle);
  const showWeapons = useGameStore((s) => s.showWeapons);
  const headlightsMode = useGameStore((s) => s.headlightsMode);
  const steeringSensitivity = useGameStore((s) => s.steeringSensitivity);
  const paused = useGameStore((s) => s.paused);
  const mode = useGameStore((s) => s.mode);
  const health = useGameStore((s) => s.health);
  const maxHealth = useGameStore((s) => s.maxHealth);
  const respawnTimerSec = useGameStore((s) => s.respawnTimerSec);

  const def = useMemo(() => getVehicleById(selectedVehicleId), [selectedVehicleId]);
  const custom = customizations[def.id];
  const stats = useMemo(() => computeEffectiveStats(def, custom), [def, custom]);

  const headlightPoolTex = useMemo(() => {
    if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
    grad.addColorStop(0, 'rgba(254, 249, 195, 0.55)');
    grad.addColorStop(0.45, 'rgba(254, 240, 138, 0.22)');
    grad.addColorStop(1, 'rgba(254, 240, 138, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  }, []);

  const keysRef = useRef<Record<string, boolean>>({});
  const wheelSpinRef = useRef(0);
  const steerAngleRef = useRef(0);
  const pitchRef = useRef(0);
  const rollRef = useRef(0);
  const wheelTravelRef = useRef<[number, number, number, number]>([0, 0, 0, 0]);
  const smoothNitroActiveRef = useRef(false);
  const smoothBrakingRef = useRef(false);

  const simStateRef = useRef<RapierCarSimState>({
    prevCompressions: [0, 0, 0, 0],
    wasGrounded: [false, false, false, false],
    wheelTravel: [0, 0, 0, 0],
    nitroAmount: stats.nitroCapacity,
    wheelSpin: 0,
    pitchVisual: 0,
    rollVisual: 0,
    forwardSpeed: 0,
    isDrifting: false,
    isNitroActive: false,
  });

  const latestInputRef = useRef<VehicleInputState>({
    throttle: 0,
    steer: 0,
    handbrake: false,
    nitro: false,
  });

  const camPosRef = useRef(
    new THREE.Vector3(
      spawnPosition[0] - Math.sin(spawnHeading) * 8,
      spawnPosition[1] + 3.2,
      spawnPosition[2] - Math.cos(spawnHeading) * 8
    )
  );
  const camLookRef = useRef(
    new THREE.Vector3(spawnPosition[0], spawnPosition[1] + 1.2, spawnPosition[2])
  );
  const fireCooldownRef = useRef(0);
  const lockTimerRef = useRef(0);
  const lockedTargetIdRef = useRef<string | null>(null);
  const smokeTickRef = useRef(0);
  const skidTickRef = useRef(0);
  const lastUiSyncRef = useRef(0);
  const airTimeRef = useRef(0);
  const driftTimeRef = useRef(0);
  const highSpeedTimeRef = useRef(0);
  const nearMissCdRef = useRef(0);
  const stuntBannerClearRef = useRef(0);
  const prevHorizSpeedMsRef = useRef(0);
  const crashDamageCdRef = useRef(0);
  const prevHeadingRef = useRef(spawnHeading);
  const accumSpinRadRef = useRef(0);
  const airRollRef = useRef(0);
  const splashTickRef = useRef(0);
  const ringBonusCdRef = useRef<Record<string, number>>({});
  const crashShakeRef = useRef(0);

  const tmpWorldPos = useRef(new THREE.Vector3());
  const tmpWorldQuat = useRef(new THREE.Quaternion());
  const tmpFwd = useRef(new THREE.Vector3());

  useEffect(() => {
    if (spotlightRef.current && visualGroupRef.current) {
      visualGroupRef.current.add(headlightTargetRef.current);
      headlightTargetRef.current.position.set(0, -0.4, 26);
      spotlightRef.current.target = headlightTargetRef.current;
    }
  }, []);

  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    body.setTranslation({ x: spawnPosition[0], y: spawnPosition[1], z: spawnPosition[2] }, true);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), spawnHeading);
    body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
    body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    body.setAngvel({ x: 0, y: 0, z: 0 }, true);

    simStateRef.current.prevCompressions = [0, 0, 0, 0];
    simStateRef.current.wasGrounded = [false, false, false, false];
    simStateRef.current.nitroAmount = stats.nitroCapacity;
    simStateRef.current.forwardSpeed = 0;

    camPosRef.current.set(
      spawnPosition[0] - Math.sin(spawnHeading) * 8.2,
      spawnPosition[1] + 3.0,
      spawnPosition[2] - Math.cos(spawnHeading) * 8.2
    );
    camLookRef.current.set(spawnPosition[0], spawnPosition[1] + 1.2, spawnPosition[2]);

    liveTelemetry.x = spawnPosition[0];
    liveTelemetry.y = spawnPosition[1];
    liveTelemetry.z = spawnPosition[2];
    liveTelemetry.heading = spawnHeading;
    liveTelemetry.playerBody = body;
    liveTelemetry.playerWidth = def.dimensions.width;
    liveTelemetry.playerLength = def.dimensions.length;
    liveTelemetry.playerMass = stats.mass;
  }, [spawnPosition, spawnHeading, stats.nitroCapacity, stats.mass, def.dimensions.width, def.dimensions.length]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      audioEngine.resume();
      const code = e.code;
      keysRef.current[code] = true;

      const store = useGameStore.getState();
      if (code === 'Escape') {
        const nextPaused = !store.paused;
        if (nextPaused) audioEngine.silenceGameplay();
        audioEngine.playUiClick();
        store.setPaused(nextPaused);
      } else if (code === 'KeyC') {
        store.cycleCameraStyle();
      } else if (code === 'KeyH' || code === 'KeyL') {
        audioEngine.playUiClick();
        store.toggleHeadlights();
      } else if (code === 'KeyV') {
        audioEngine.playUiClick();
        store.toggleWeapons();
      } else if (code === 'KeyG' && liveTelemetry.nearbyGarageName && store.mode === 'open_world') {
        audioEngine.playUiClick();
        audioEngine.silenceGameplay();
        store.openInWorldGarage();
      } else if (code === 'KeyB' || code === 'KeyE') {
        liveTelemetry.hornActive = true;
        audioEngine.setHorn(true);
      } else if (code === 'Digit1') {
        store.setActiveWeapon('mg');
      } else if (code === 'Digit2') {
        store.setActiveWeapon('missile');
      } else if (code === 'Digit3') {
        store.setActiveWeapon('mine');
      } else if (code === 'KeyR' && bodyRef.current && store.respawnTimerSec <= 0) {
        const t = bodyRef.current.translation();
        const surf =
          store.mode === 'combat'
            ? { height: 0.5 }
            : getDriveableSurfaceHeight(t.x, t.z);
        const q = new THREE.Quaternion().setFromAxisAngle(
          new THREE.Vector3(0, 1, 0),
          liveTelemetry.heading
        );
        bodyRef.current.setTranslation(
          { x: t.x, y: Math.max(t.y, surf.height) + 0.6, z: t.z },
          true
        );
        bodyRef.current.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
        bodyRef.current.setLinvel({ x: 0, y: 0, z: 0 }, true);
        bodyRef.current.setAngvel({ x: 0, y: 0, z: 0 }, true);
        simStateRef.current.prevCompressions = [0, 0, 0, 0];
        simStateRef.current.wasGrounded = [false, false, false, false];
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current[e.code] = false;
      if (e.code === 'KeyB' || e.code === 'KeyE') {
        liveTelemetry.hornActive = false;
        audioEngine.setHorn(false);
      }
    };

    const onMouseDown = (e: MouseEvent) => {
      if (e.button === 0 && (e.target as HTMLElement)?.tagName === 'CANVAS') {
        audioEngine.resume();
        keysRef.current['MouseLeft'] = true;
      }
    };
    const onMouseUp = () => {
      keysRef.current['MouseLeft'] = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
      liveTelemetry.playerBody = null;
      audioEngine.silenceGameplay();
    };
  }, []);

  useEffect(() => {
    if (paused) {
      audioEngine.silenceGameplay();
    }
  }, [paused]);

  // =========================================================================
  // FIXED 60Hz PHYSICS CONTROLLER
  // =========================================================================
  useBeforePhysicsStep(() => {
    const body = bodyRef.current;
    if (!body || paused) return;

    const keys = keysRef.current;
    const store = useGameStore.getState();
    const isDead = store.respawnTimerSec > 0;
    const touch = liveTelemetry.touchInput;
    const remote = liveTelemetry.remoteController;
    const remoteActive =
      remote.connected && remote.lastPacketAt > 0 && Date.now() - remote.lastPacketAt < 800;

    if (liveTelemetry.pendingControllerActions.length > 0) {
      const actions = liveTelemetry.pendingControllerActions.splice(0);
      for (const act of actions) {
        if (act === 'cycle_camera') {
          store.cycleCameraStyle();
        } else if (act === 'cycle_weapon') {
          const order = ['mg', 'missile', 'mine'] as const;
          const curIdx = order.indexOf(useGameStore.getState().activeWeapon);
          useGameStore.getState().setActiveWeapon(order[(curIdx + 1) % order.length]);
        } else if (act === 'reset_car' && bodyRef.current && store.respawnTimerSec <= 0) {
          const t = bodyRef.current.translation();
          const surf =
            store.mode === 'combat'
              ? { height: 0.5 }
              : getDriveableSurfaceHeight(t.x, t.z);
          const q = new THREE.Quaternion().setFromAxisAngle(
            new THREE.Vector3(0, 1, 0),
            liveTelemetry.heading
          );
          bodyRef.current.setTranslation(
            { x: t.x, y: Math.max(t.y, surf.height) + 0.6, z: t.z },
            true
          );
          bodyRef.current.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
          bodyRef.current.setLinvel({ x: 0, y: 0, z: 0 }, true);
          bodyRef.current.setAngvel({ x: 0, y: 0, z: 0 }, true);
          simStateRef.current.prevCompressions = [0, 0, 0, 0];
          simStateRef.current.wasGrounded = [false, false, false, false];
        }
      }
    }

    const rawThrottle =
      controlsLocked || isDead
        ? 0
        : touch.throttle !== 0
          ? touch.throttle
          : remoteActive && Math.abs(remote.throttle) > 0.01
            ? remote.throttle
            : (keys['KeyW'] || keys['ArrowUp'] ? 1 : 0) -
              (keys['KeyS'] || keys['ArrowDown'] ? 1 : 0);

    const rawSteer =
      controlsLocked || isDead
        ? 0
        : touch.steer !== 0
          ? touch.steer
          : remoteActive && Math.abs(remote.steer) > 0.01
            ? remote.steer
            : (keys['KeyA'] || keys['ArrowLeft'] ? 1 : 0) -
              (keys['KeyD'] || keys['ArrowRight'] ? 1 : 0);

    steerAngleRef.current = THREE.MathUtils.lerp(steerAngleRef.current, rawSteer, 0.22);

    const input: VehicleInputState = {
      throttle: rawThrottle,
      steer: steerAngleRef.current,
      handbrake:
        (Boolean(keys['Space']) || touch.handbrake || (remoteActive && remote.handbrake)) &&
        !controlsLocked &&
        !isDead,
      nitro:
        (Boolean(keys['ShiftLeft'] || keys['ShiftRight']) ||
          touch.nitro ||
          (remoteActive && remote.nitro)) &&
        !controlsLocked &&
        !isDead,
    };
    latestInputRef.current = input;

    stepRapierVehicleBody({
      rapier,
      world,
      body,
      def,
      stats,
      input,
      simState: simStateRef.current,
      dt: FIXED_DT,
      gravity: PHYSICS_GRAVITY,
      sensitivity: steeringSensitivity,
      useTerrainFallback: mode !== 'combat',
      isRaining: store.weather === 'rain',
      floorY: mode === 'combat' ? 0 : undefined,
    });

    if (liveTelemetry.pendingBoostImpulse > 0) {
      const r = body.rotation();
      const q = new THREE.Quaternion(r.x, r.y, r.z, r.w);
      const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
      const hLen = Math.hypot(fwd.x, fwd.z) || 1;
      const imp = liveTelemetry.pendingBoostImpulse * body.mass();
      body.applyImpulse({ x: (fwd.x / hLen) * imp, y: 0, z: (fwd.z / hLen) * imp }, true);
      simStateRef.current.nitroAmount = Math.min(
        stats.nitroCapacity,
        simStateRef.current.nitroAmount + 35
      );
      liveTelemetry.pendingBoostImpulse = 0;
    }

    wheelSpinRef.current = simStateRef.current.wheelSpin;
    pitchRef.current = simStateRef.current.pitchVisual;
    rollRef.current = simStateRef.current.rollVisual;
    wheelTravelRef.current = simStateRef.current.wheelTravel;
    smoothNitroActiveRef.current = simStateRef.current.isNitroActive;
    smoothBrakingRef.current = input.throttle < -0.1 || input.handbrake;
  });

  useAfterPhysicsStep(() => {
    const body = bodyRef.current;
    if (!body || paused) return;
    liveTelemetry.playerBody = body;
    enforceVehiclePostStepGroundGuard({
      body,
      useTerrainFallback: mode !== 'combat',
      floorY: mode === 'combat' ? 0 : undefined,
      maxUpwardSpeed: mode === 'combat' ? 16.5 : 13.5,
      wheelBase: def.dimensions.wheelBase,
      trackWidth: def.dimensions.trackWidth,
    });
  });

  // =========================================================================
  // RENDER LOOP: Interpolated Camera Follow, VFX, Telemetry, Weapons
  // =========================================================================
  useFrame((state, delta) => {
    const body = bodyRef.current;
    const visualGroup = visualGroupRef.current;
    if (!body || !visualGroup || paused) return;

    const dt = clamp(delta, 0.001, 0.05);
    const keys = keysRef.current;
    const store = useGameStore.getState();
    const isDead = store.respawnTimerSec > 0;
    const sim = simStateRef.current;

    visualGroup.getWorldPosition(tmpWorldPos.current);
    visualGroup.getWorldQuaternion(tmpWorldQuat.current);

    const pos = tmpWorldPos.current;
    const quat = tmpWorldQuat.current;
    const lin = body.linvel();

    const forward = tmpFwd.current.set(0, 0, 1).applyQuaternion(quat);
    const heading = Math.atan2(forward.x, forward.z);
    const horizFwdLen = Math.hypot(forward.x, forward.z) || 1;
    const fwdX = forward.x / horizFwdLen;
    const fwdZ = forward.z / horizFwdLen;
    const rightX = -fwdZ;
    const rightZ = fwdX;

    const horizSpeedMs = Math.hypot(lin.x, lin.z);
    // Physical driving stays brisk & fast while HUD speedometer readout scales realistically to 0..150 km/h
    const speedKmh = computeDisplaySpeedKmh(horizSpeedMs, stats);

    // Real wall/building/tree/barrier impact damage + sparks + directional crash camera shake animation
    crashDamageCdRef.current = Math.max(0, crashDamageCdRef.current - dt);
    crashShakeRef.current = Math.max(0, crashShakeRef.current - dt * 2.2);
    const speedDropMs = prevHorizSpeedMsRef.current - horizSpeedMs;
    prevHorizSpeedMsRef.current = horizSpeedMs;
    if (
      speedDropMs > 8.5 &&
      crashDamageCdRef.current <= 0 &&
      !isDead &&
      !controlsLocked
    ) {
      crashDamageCdRef.current = 0.42;
      const impactStrength = clamp(speedDropMs / 24, 0.35, 1.0);
      crashShakeRef.current = Math.max(crashShakeRef.current, impactStrength);
      liveTelemetry.lastCrashAt = performance.now();
      liveTelemetry.lastCrashIntensity = impactStrength;

      if (mode !== 'racing') {
        const dmgAmount = Math.min(44, (speedDropMs - 6.0) * 2.4);
        const out = applyCombatDamage(store.armor, store.health, dmgAmount);
        store.setCombatVitals({ armor: out.nextArmor, health: out.nextHealth });
        if (out.nextHealth <= store.maxHealth * 0.3 && out.nextHealth > 0) {
          store.pushKillFeed('Heavy Chassis Damage — Drive into Roadside Garage!', 'red');
        }
      }

      spawnCollisionSparks(
        pos.x + fwdX * (def.dimensions.length * 0.45),
        pos.y + 0.7,
        pos.z + fwdZ * (def.dimensions.length * 0.45),
        18
      );
      audioEngine.playImpact(impactStrength);
    }
    const trans = computeTransmission(
      sim.forwardSpeed,
      stats.topSpeedKmh,
      latestInputRef.current.throttle
    );

    if (isDead || paused) {
      audioEngine.silenceGameplay();
    } else {
      audioEngine.updateVehicleAudio(
        trans.rpm,
        latestInputRef.current.throttle,
        sim.isDrifting,
        sim.isNitroActive,
        horizSpeedMs * 3.6,
        trans.gear
      );
      const remoteHornActive =
        liveTelemetry.remoteController.connected &&
        liveTelemetry.remoteController.horn &&
        Date.now() - liveTelemetry.remoteController.lastPacketAt < 800;
      audioEngine.setHorn(
        Boolean(keys['KeyB'] || keys['KeyE'] || liveTelemetry.hornActive || remoteHornActive)
      );
    }

    const surfaceInfo =
      mode === 'combat'
        ? { height: 0, surface: 'asphalt' as const, road: null }
        : getDriveableSurfaceHeight(pos.x, pos.z);

    smokeTickRef.current += dt;
    skidTickRef.current += dt;
    const isOffroadDust =
      (surfaceInfo.surface === 'dirt' || surfaceInfo.surface === 'sand') && speedKmh > 35;

    if ((sim.isDrifting || isOffroadDust) && smokeTickRef.current > 0.05) {
      smokeTickRef.current = 0;
      const rearX = pos.x - fwdX * def.dimensions.wheelBase;
      const rearZ = pos.z - fwdZ * def.dimensions.wheelBase;
      spawnTireSmoke(
        rearX + rightX * def.dimensions.trackWidth,
        pos.y,
        rearZ + rightZ * def.dimensions.trackWidth,
        isOffroadDust && !sim.isDrifting
      );
      spawnTireSmoke(
        rearX - rightX * def.dimensions.trackWidth,
        pos.y,
        rearZ - rightZ * def.dimensions.trackWidth,
        isOffroadDust && !sim.isDrifting
      );
    }

    if (sim.isDrifting && skidTickRef.current > 0.04) {
      skidTickRef.current = 0;
      const rearX = pos.x - fwdX * def.dimensions.wheelBase;
      const rearZ = pos.z - fwdZ * def.dimensions.wheelBase;
      spawnSkidMark(
        rearX + rightX * def.dimensions.trackWidth,
        surfaceInfo.height,
        rearZ + rightZ * def.dimensions.trackWidth,
        heading
      );
      spawnSkidMark(
        rearX - rightX * def.dimensions.trackWidth,
        surfaceInfo.height,
        rearZ - rightZ * def.dimensions.trackWidth,
        heading
      );
    }

    liveTelemetry.x = pos.x;
    liveTelemetry.y = pos.y;
    liveTelemetry.z = pos.z;
    liveTelemetry.vx = lin.x;
    liveTelemetry.vy = lin.y;
    liveTelemetry.vz = lin.z;
    liveTelemetry.heading = heading;
    liveTelemetry.speedKmh = speedKmh;
    liveTelemetry.rpm = trans.rpm;
    liveTelemetry.gear = trans.gear;
    liveTelemetry.nitro = Math.round((sim.nitroAmount / stats.nitroCapacity) * 100);
    liveTelemetry.isDrifting = sim.isDrifting;
    liveTelemetry.isNitroActive = sim.isNitroActive;
    liveTelemetry.steerAngle = steerAngleRef.current;
    liveTelemetry.biome = mode === 'combat' ? 'industrial' : getBiomeAt(pos.x, pos.z);
    liveTelemetry.surface = surfaceInfo.surface;
    liveTelemetry.fps = Math.round(1 / Math.max(0.008, delta));

    const lightsActive =
      headlightsMode === 'on' ? true : headlightsMode === 'off' ? false : liveTelemetry.isNight;
    liveTelemetry.headlightsOn = lightsActive;
    if (spotlightRef.current) {
      spotlightRef.current.visible = lightsActive;
    }
    if (beamGroupRef.current) {
      beamGroupRef.current.visible = lightsActive;
    }

    // Crystal-Clear Water Wake Splash Spray when driving in shallow river water
    splashTickRef.current += dt;
    if (
      mode !== 'combat' &&
      pos.y < WATER_LEVEL - 0.1 &&
      surfaceInfo.height < 0 &&
      horizSpeedMs > 4 &&
      splashTickRef.current > 0.045
    ) {
      splashTickRef.current = 0;
      for (const sx of [-1, 1]) {
        combatVFXState.smoke.push({
          x: pos.x + rightX * sx * def.dimensions.trackWidth,
          y: WATER_LEVEL + 0.15,
          z: pos.z + rightZ * sx * def.dimensions.trackWidth,
          vy: 2.8 + Math.random() * 2.5,
          age: 0,
          maxAge: 0.55,
          size: 0.55 + Math.min(0.6, horizSpeedMs * 0.025),
          color: '#e0f2fe',
        });
      }
    }

    // Stunts Engine (Big Air Jumps, Aerial Flip/Roll, 360 Donut, Drift Combos, Speed Blitz, Near Miss)
    if (stuntBannerClearRef.current > 0) {
      stuntBannerClearRef.current = Math.max(0, stuntBannerClearRef.current - dt);
      if (stuntBannerClearRef.current === 0) liveTelemetry.activeStuntLabel = null;
    }
    nearMissCdRef.current = Math.max(0, nearMissCdRef.current - dt);

    const awardStunt = (title: string, bonus: number, sub = 'Clean Stunt Landing!') => {
      liveTelemetry.activeStuntLabel = `${title} +$${bonus}`;
      liveTelemetry.stuntSubLabel = sub;
      liveTelemetry.lastStuntAt = performance.now();
      stuntBannerClearRef.current = 2.8;
      sim.nitroAmount = Math.min(stats.nitroCapacity, sim.nitroAmount + 28);
      spawnCollisionSparks(pos.x, pos.y + 1.1, pos.z, 18);
      store.addCredits(bonus, Math.round(bonus * 0.25));
      store.pushKillFeed(`Stunt: ${title} (+$${bonus})`, 'cyan');
      audioEngine.playPickup();
    };

    // Stunt Sky-Ring Pass-Through Check across all 6 dedicated Stunt Runways
    for (const rId of Object.keys(ringBonusCdRef.current)) {
      ringBonusCdRef.current[rId] = Math.max(0, ringBonusCdRef.current[rId] - dt);
    }
    if (mode === 'open_world' && !isDead) {
      for (const rmp of STUNT_RAMPS) {
        if ((ringBonusCdRef.current[rmp.id] ?? 0) > 0) continue;
        const rSin = Math.sin(rmp.rotY);
        const rCos = Math.cos(rmp.rotY);
        const ringX = rmp.x + rSin * (rmp.length * 0.95);
        const ringZ = rmp.z + rCos * (rmp.length * 0.95);
        const ringY = getDriveableSurfaceHeight(rmp.x, rmp.z).height + rmp.height + 5.2;
        if (Math.hypot(pos.x - ringX, pos.z - ringZ) < 5.8 && Math.abs(pos.y - ringY) < 5.2) {
          ringBonusCdRef.current[rmp.id] = 6.0;
          awardStunt(`${rmp.name.toUpperCase()} RING!`, rmp.rewardHint, 'PERFECT AERO RING CLEAR + NITRO REFILL');
        }
      }
    }

    // Track 360 Donut Spin Stunt on ground
    let dHeading = heading - prevHeadingRef.current;
    while (dHeading > Math.PI) dHeading -= Math.PI * 2;
    while (dHeading < -Math.PI) dHeading += Math.PI * 2;
    prevHeadingRef.current = heading;
    if (sim.isDrifting || (Math.abs(dHeading) > 0.02 && speedKmh > 25 && speedKmh < 95)) {
      accumSpinRadRef.current += dHeading;
      if (Math.abs(accumSpinRadRef.current) >= Math.PI * 1.9) {
        accumSpinRadRef.current = 0;
        awardStunt('360° DONUT SPIN', 150, 'Tire Shredder Spin Bonus');
      }
    } else {
      accumSpinRadRef.current *= Math.exp(-2.0 * dt);
    }

    const heightAboveSurface = pos.y - surfaceInfo.height;
    if (heightAboveSurface > 0.7 && mode !== 'combat' && speedKmh > 25) {
      airTimeRef.current += dt;
      const upVec = new THREE.Vector3(0, 1, 0).applyQuaternion(quat);
      if (upVec.y < 0.75) {
        airRollRef.current += (1 - upVec.y) * dt * 2.5;
      }
    } else {
      if (airRollRef.current > 0.85 && airTimeRef.current > 0.5 && heightAboveSurface < 0.45) {
        awardStunt('AERIAL STUNT FLIP', 280, `Air Time ${airTimeRef.current.toFixed(1)}s`);
      } else if (airTimeRef.current > 0.58 && heightAboveSurface < 0.45) {
        const reward = Math.min(360, Math.round(airTimeRef.current * 150));
        awardStunt(`BIG AIR (${airTimeRef.current.toFixed(1)}s)`, reward, 'Stunt Ramp Airtime');
      }
      airTimeRef.current = 0;
      airRollRef.current = 0;
    }

    if (sim.isDrifting && speedKmh > 38) {
      driftTimeRef.current += dt;
    } else {
      if (driftTimeRef.current > 1.55) {
        const reward = Math.min(260, Math.round(driftTimeRef.current * 58));
        awardStunt(`DRIFT MANIA (${driftTimeRef.current.toFixed(1)}s)`, reward, 'Sustained Power Slide');
      }
      driftTimeRef.current = 0;
    }

    if (speedKmh >= 118 && !isDead) {
      highSpeedTimeRef.current += dt;
      if (highSpeedTimeRef.current >= 3.6) {
        highSpeedTimeRef.current = 0;
        awardStunt('TOP SPEED BLITZ', 120, 'Maximum Velocity Hold');
      }
    } else {
      highSpeedTimeRef.current = 0;
    }

    if (mode === 'open_world' && speedKmh >= 60 && nearMissCdRef.current <= 0 && !isDead) {
      for (let ti = 0; ti < liveTelemetry.trafficBlips.length; ti++) {
        const tb = liveTelemetry.trafficBlips[ti];
        const td = Math.hypot(tb.x - pos.x, tb.z - pos.z);
        if (td > 2.6 && td < 4.5) {
          nearMissCdRef.current = 2.6;
          awardStunt('NEAR MISS', 90, 'High-Speed Traffic Thread');
          break;
        }
      }
    }

    // Weapons Strictly Disabled & Stowed when showWeapons === false!
    const weaponsActive = store.showWeapons && mode !== 'racing';

    // Auto-Locking Missile Target Scanner (ONLY when weapons are deployed)
    const bestLock = weaponsActive
      ? findBestMissileTarget(
          pos.x,
          pos.y + 1.2,
          pos.z,
          heading,
          targetCandidatesRef.current
        )
      : { targetId: null, targetName: '', distance: 0, healthPct: 1, score: -Infinity };

    if (bestLock.targetId && weaponsActive) {
      if (lockedTargetIdRef.current === bestLock.targetId) {
        lockTimerRef.current = Math.min(1, lockTimerRef.current + dt * 1.55);
      } else {
        lockedTargetIdRef.current = bestLock.targetId;
        lockTimerRef.current = 0.2;
      }

      const targetCand = targetCandidatesRef.current.find((c) => c.id === bestLock.targetId);
      if (targetCand) {
        const proj = new THREE.Vector3(targetCand.x, targetCand.y + 1.0, targetCand.z).project(camera);
        const visible =
          proj.z < 1 && proj.x > -1.05 && proj.x < 1.05 && proj.y > -1.05 && proj.y < 1.05;
        liveTelemetry.lockTarget = {
          targetId: bestLock.targetId,
          targetName: bestLock.targetName,
          lockProgress: lockTimerRef.current,
          locked: lockTimerRef.current >= 0.98,
          screenX: (proj.x + 1) * 0.5,
          screenY: (-proj.y + 1) * 0.5,
          visible,
          distance: Math.round(bestLock.distance),
          healthPct: bestLock.healthPct,
        };
        if (store.activeWeapon === 'missile') {
          audioEngine.playLockBeep(lockTimerRef.current >= 0.98);
        }
      }
    } else {
      lockedTargetIdRef.current = null;
      lockTimerRef.current = 0;
      liveTelemetry.lockTarget = {
        targetId: null,
        targetName: '',
        lockProgress: 0,
        locked: false,
        screenX: 0.5,
        screenY: 0.5,
        visible: false,
        distance: 0,
        healthPct: 1,
      };
    }

    // Weapons Firing (STRICTLY blocked when Weapons are hidden [V] or in Racing!)
    fireCooldownRef.current = Math.max(0, fireCooldownRef.current - dt);
    const remoteFiringActive =
      liveTelemetry.remoteController.connected &&
      liveTelemetry.remoteController.firing &&
      Date.now() - liveTelemetry.remoteController.lastPacketAt < 800;
    const wantsFire =
      weaponsActive &&
      (keys['KeyF'] ||
        keys['MouseLeft'] ||
        liveTelemetry.touchInput.firing ||
        remoteFiringActive) &&
      !controlsLocked &&
      !isDead;

    liveTelemetry.isFiringMg = Boolean(wantsFire && store.activeWeapon === 'mg');

    if (wantsFire && fireCooldownRef.current <= 0) {
      const weapon = store.activeWeapon;
      const weaponMult = 1 + (custom?.upgrades.weapons ?? 0) * 0.14;

      if (weapon === 'mg') {
        fireCooldownRef.current = 0.085;
        audioEngine.playMachineGun();

        const side = Math.random() > 0.5 ? 0.35 : -0.35;
        const speed = 165;
        const mx = pos.x + fwdX * 2.4 + rightX * side;
        const my = pos.y + 0.95;
        const mz = pos.z + fwdZ * 2.4 + rightZ * side;
        combatVFXState.tracers.push({
          id: `tr-${Date.now()}-${Math.random()}`,
          x: mx,
          y: my,
          z: mz,
          vx: fwdX * speed + (Math.random() - 0.5) * 4,
          vy: 0.2,
          vz: fwdZ * speed + (Math.random() - 0.5) * 4,
          life: 1.1,
          ownerId: 'player',
        });
        onPlayerFireNetwork?.('mg', { x: mx, y: my, z: mz, dx: fwdX, dz: fwdZ });
      } else if (weapon === 'missile') {
        fireCooldownRef.current = 0.65;
        audioEngine.playMissileLaunch();

        const mx = pos.x + fwdX * 1.8;
        const my = pos.y + 1.55;
        const mz = pos.z + fwdZ * 1.8;
        const targetId = liveTelemetry.lockTarget.targetId;
        combatVFXState.missiles.push({
          id: `msl-${Date.now()}-${Math.random()}`,
          x: mx,
          y: my,
          z: mz,
          vx: fwdX * 68,
          vy: 1.2,
          vz: fwdZ * 68,
          targetId,
          life: 4.5,
          ownerId: 'player',
          damage: Math.round(58 * weaponMult),
        });
        onPlayerFireNetwork?.('missile', { x: mx, y: my, z: mz, dx: fwdX, dz: fwdZ, targetId });
      } else if (weapon === 'mine') {
        fireCooldownRef.current = 0.75;
        const mx = pos.x - fwdX * 2.8;
        const mz = pos.z - fwdZ * 2.8;
        combatVFXState.mines.push({
          id: `mine-${Date.now()}-${Math.random()}`,
          x: mx,
          y: pos.y,
          z: mz,
          ownerId: 'player',
          armTimer: 0.7,
          life: 30,
        });
        onPlayerFireNetwork?.('mine', { x: mx, y: pos.y, z: mz });
      }
    }

    // Smooth Interpolated Multi-Angle Camera System (Chase, Far, Hood, Bumper, Interior Cockpit, Cinematic Side)
    const speedNorm = clamp(speedKmh / 150, 0, 1);
    let desiredCamPos: THREE.Vector3;
    let desiredLook: THREE.Vector3;

    if (cameraStyle === 'cockpit') {
      const isBronco = def.id.startsWith('suv-bronco');
      // right = (-fwdZ, 0, fwdX) points to local -X, so negative offset seats driver on left (+X local)
      const driverSideOff = def.cockpitAnchor
        ? -def.cockpitAnchor.driverX
        : def.category === 'bike'
          ? 0
          : isBronco
            ? -0.36
            : -0.3;
      const eyeHeight =
        def.cockpitAnchor?.eyeY ??
        (def.category === 'bike' ? 1.18 : isBronco ? 1.48 : 1.17);
      const eyeFwd =
        def.cockpitAnchor?.eyeZ ??
        (def.category === 'bike' ? -0.1 : isBronco ? 0.66 : 0.36);
      desiredCamPos = new THREE.Vector3(
        pos.x + fwdX * eyeFwd + rightX * driverSideOff,
        pos.y + eyeHeight,
        pos.z + fwdZ * eyeFwd + rightZ * driverSideOff
      );
      desiredLook = new THREE.Vector3(
        pos.x + fwdX * 32 + rightX * driverSideOff,
        pos.y + eyeHeight * 0.9,
        pos.z + fwdZ * 32 + rightZ * driverSideOff
      );
    } else if (cameraStyle === 'hood') {
      desiredCamPos = new THREE.Vector3(
        pos.x + fwdX * 0.85,
        pos.y + def.dimensions.height * 0.88,
        pos.z + fwdZ * 0.85
      );
      desiredLook = new THREE.Vector3(pos.x + fwdX * 30, pos.y + 1.0, pos.z + fwdZ * 30);
    } else if (cameraStyle === 'bumper') {
      desiredCamPos = new THREE.Vector3(
        pos.x + fwdX * (def.dimensions.length * 0.5 + 0.15),
        pos.y + 0.58,
        pos.z + fwdZ * (def.dimensions.length * 0.5 + 0.15)
      );
      desiredLook = new THREE.Vector3(pos.x + fwdX * 36, pos.y + 0.72, pos.z + fwdZ * 36);
    } else if (cameraStyle === 'side') {
      desiredCamPos = new THREE.Vector3(
        pos.x - fwdX * 4.4 + rightX * 3.8,
        pos.y + 1.9,
        pos.z - fwdZ * 4.4 + rightZ * 3.8
      );
      desiredLook = new THREE.Vector3(pos.x + fwdX * 8, pos.y + 0.95, pos.z + fwdZ * 8);
    } else {
      const targetDist = cameraStyle === 'far' ? 11.8 + speedNorm * 1.4 : 7.6 + speedNorm * 1.35;
      const targetHeight = cameraStyle === 'far' ? 4.2 : 2.65 + speedNorm * 0.35;
      desiredCamPos = new THREE.Vector3(
        pos.x - fwdX * targetDist,
        pos.y + targetHeight,
        pos.z - fwdZ * targetDist
      );
      desiredLook = new THREE.Vector3(pos.x + fwdX * 6.0, pos.y + 1.2, pos.z + fwdZ * 6.0);

      const origin = new THREE.Vector3(pos.x, pos.y + 1.5, pos.z);
      const toCam = desiredCamPos.clone().sub(origin);
      const maxDist = toCam.length();
      if (maxDist > 0.5) {
        const dir = toCam.divideScalar(maxDist);
        const ownCol = body.numColliders() > 0 ? body.collider(0) : undefined;
        const camRay = new rapier.Ray(
          { x: origin.x, y: origin.y, z: origin.z },
          { x: dir.x, y: dir.y, z: dir.z }
        );
        const wallHit = world.castRay(camRay, maxDist, false, undefined, undefined, ownCol, body);
        if (wallHit && wallHit.timeOfImpact > 1.8 && wallHit.timeOfImpact < maxDist) {
          desiredCamPos.copy(origin).addScaledVector(dir, wallHit.timeOfImpact - 0.55);
        }
      }

      if (mode !== 'combat') {
        const camGround = getDriveableSurfaceHeight(desiredCamPos.x, desiredCamPos.z).height;
        desiredCamPos.y = Math.max(desiredCamPos.y, camGround + 1.45);
      }
    }

    if (cameraStyle === 'cockpit' || cameraStyle === 'hood' || cameraStyle === 'bumper') {
      camPosRef.current.copy(desiredCamPos);
      camLookRef.current.lerp(desiredLook, 1 - Math.exp(-26 * dt));
    } else {
      camPosRef.current.lerp(desiredCamPos, 1 - Math.exp(-10.5 * dt));
      camLookRef.current.lerp(desiredLook, 1 - Math.exp(-15 * dt));
    }

    // Impact-only crash shake impulse animation (decays smoothly to zero)
    const shakeMag = crashShakeRef.current;
    if (shakeMag > 0.02) {
      const tClock = state.clock.elapsedTime * 55;
      camera.position.set(
        camPosRef.current.x + Math.sin(tClock) * shakeMag * 0.28,
        camPosRef.current.y + Math.cos(tClock * 1.3) * shakeMag * 0.22,
        camPosRef.current.z + Math.sin(tClock * 0.7) * shakeMag * 0.24
      );
    } else {
      camera.position.copy(camPosRef.current);
    }
    camera.lookAt(camLookRef.current);

    if ((camera as THREE.PerspectiveCamera).isPerspectiveCamera) {
      const persp = camera as THREE.PerspectiveCamera;
      const baseFov = cameraStyle === 'cockpit' ? 68 : 56;
      const targetFov = baseFov + speedNorm * 18 + (sim.isNitroActive ? 6 : 0);
      const nextFov = THREE.MathUtils.lerp(persp.fov, targetFov, 1 - Math.exp(-6 * dt));
      if (Math.abs(persp.fov - nextFov) > 0.03) {
        persp.fov = nextFov;
        persp.updateProjectionMatrix();
      }
    }

    if (state.clock.elapsedTime - lastUiSyncRef.current > 0.2) {
      lastUiSyncRef.current = state.clock.elapsedTime;
      if (isDead && store.respawnTimerSec > 0) {
        const nextRespawn = Math.max(0, store.respawnTimerSec - 0.2);
        if (nextRespawn === 0) {
          store.setCombatVitals({
            health: maxHealth,
            armor: store.maxArmor,
            respawnTimerSec: 0,
          });
        } else {
          store.setCombatVitals({ respawnTimerSec: nextRespawn });
        }
      }
    }
  });

  const damagePct = clamp(1 - health / Math.max(1, maxHealth), 0, 1);

  return (
    <RigidBody
      ref={bodyRef}
      type="dynamic"
      ccd
      position={spawnPosition}
      rotation={[0, spawnHeading, 0]}
      colliders={false}
      canSleep={false}
      linearDamping={0.14}
      angularDamping={1.7}
      onCollisionEnter={(payload) => {
        const speed = liveTelemetry.speedKmh;
        if (speed > 38) {
          audioEngine.playImpact(clamp(speed / 160, 0.2, 1));
          spawnCollisionSparks(liveTelemetry.x, liveTelemetry.y + 0.6, liveTelemetry.z, 10);
        }
        if (payload.other.rigidBodyObject?.name?.startsWith('arena-bot') && speed > 55) {
          audioEngine.playImpact(0.95);
        }
      }}
    >
      {/* Explicit key + mass={stats.mass} on CuboidCollider ensures Rapier body.mass() matches stats.mass! */}
      <CuboidCollider
        key={`${def.id}-${stats.mass}`}
        mass={stats.mass}
        args={[
          def.dimensions.width * 0.45,
          def.dimensions.height * 0.34,
          def.dimensions.length * 0.46,
        ]}
        position={[0, def.dimensions.wheelRadius * 0.85 + def.dimensions.height * 0.34, 0]}
        friction={0.08}
        restitution={0.08}
      />

      <group ref={visualGroupRef}>
        <VehicleModel
          vehicleId={def.id}
          customization={custom}
          wheelSpinRef={wheelSpinRef}
          steerAngleRef={steerAngleRef}
          pitchRef={pitchRef}
          rollRef={rollRef}
          wheelTravelRef={wheelTravelRef}
          nitroActiveRef={smoothNitroActiveRef}
          brakingRef={smoothBrakingRef}
          headlightsOn={headlightsMode === 'auto' ? undefined : headlightsMode === 'on'}
          showWeapons={showWeapons && mode !== 'racing'}
          isInteriorView={cameraStyle === 'cockpit'}
          damagePct={damagePct}
        />

        <spotLight
          ref={spotlightRef}
          position={[0, 1.05, def.dimensions.length * 0.5 + 0.15]}
          angle={0.62}
          penumbra={0.68}
          decay={1.25}
          intensity={260}
          distance={135}
          color="#fffbeb"
          castShadow={false}
        />

        {/* High-Glow Headlight Bulb Flare Halos + Soft Volumetric Cones + Gaussian Road Pool */}
        <group ref={beamGroupRef} visible={false}>
          {(def.category === 'bike' ? [0] : [-def.dimensions.width * 0.3, def.dimensions.width * 0.3]).map(
            (bx, bi) => {
              const bulbY =
                def.cockpitAnchor?.headlightY ??
                (def.category === 'bike' ? 0.92 : def.id.startsWith('suv-bronco') ? 0.9 : 0.64);
              return (
                <group key={bi}>
                  <mesh position={[bx, bulbY, def.dimensions.length * 0.5 + 0.1]}>
                    <sphereGeometry args={[0.24, 12, 12]} />
                    <meshBasicMaterial color="#fef9c3" transparent opacity={0.55} depthWrite={false} />
                  </mesh>
                  <mesh position={[bx, bulbY, def.dimensions.length * 0.5 + 0.16]}>
                    <sphereGeometry args={[0.48, 12, 12]} />
                    <meshBasicMaterial color="#fde68a" transparent opacity={0.22} depthWrite={false} />
                  </mesh>
                  <mesh
                    position={[bx, bulbY - 0.12, def.dimensions.length * 0.5 + 6.5]}
                    rotation={[-Math.PI / 2 - 0.06, 0, 0]}
                  >
                    <coneGeometry args={[1.65, 13, 14, 1, true]} />
                    <meshBasicMaterial
                      color="#fef9c3"
                      transparent
                      opacity={liveTelemetry.isNight ? 0.24 : 0.08}
                      depthWrite={false}
                      side={THREE.DoubleSide}
                    />
                  </mesh>
                </group>
              );
            }
          )}
          {headlightPoolTex && (
            <mesh
              position={[0, 0.09, def.dimensions.length * 0.5 + 11.5]}
              rotation={[-Math.PI / 2, 0, 0]}
            >
              <planeGeometry args={[13.5, 22]} />
              <meshBasicMaterial
                map={headlightPoolTex}
                transparent
                opacity={liveTelemetry.isNight ? 0.85 : 0.28}
                depthWrite={false}
              />
            </mesh>
          )}
        </group>

        {damagePct > 0.35 && respawnTimerSec <= 0 && (
          <mesh position={[0, 1.25, def.dimensions.length * 0.28]}>
            <sphereGeometry args={[0.25 + damagePct * 0.38, 8, 8]} />
            <meshBasicMaterial
              color={damagePct > 0.72 ? '#f97316' : '#52525b'}
              transparent
              opacity={0.45 + damagePct * 0.35}
            />
          </mesh>
        )}
      </group>
    </RigidBody>
  );
}

export function triggerPlayerWreckExplosion(x: number, y: number, z: number): void {
  spawnExplosion(x, y, z, 1.8);
  audioEngine.playExplosion();
}
