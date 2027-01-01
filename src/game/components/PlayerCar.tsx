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
import { addDamageHit, damageHits } from '../engine/damage';
import { liveTelemetry } from '../engine/telemetry';
import { audioEngine } from '../engine/audio';
import {
  computeTransmission,
  smoothSteering,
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
  triggerStuntSlowMo,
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

// Soft volumetric headlight shaft: fades with distance and toward the silhouette
const beamMaterial = new THREE.ShaderMaterial({
  uniforms: { uStrength: { value: 0.2 } },
  vertexShader: `
    varying float vAlong;
    varying vec3 vN;
    varying vec3 vView;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vAlong = uv.y;
      vN = normalMatrix * normal;
      vView = -mv.xyz;
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: `
    uniform float uStrength;
    varying float vAlong;
    varying vec3 vN;
    varying vec3 vView;
    void main() {
      float edge = pow(abs(dot(normalize(vN), normalize(vView))), 2.0);
      gl_FragColor = vec4(1.0, 0.95, 0.8, uStrength * edge * vAlong * vAlong);
    }`,
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  side: THREE.DoubleSide,
});

// Reused every frame so the chase camera creates no garbage
const scratchCam = new THREE.Vector3();
const scratchLook = new THREE.Vector3();
const scratchUp = new THREE.Vector3();
const scratchProj = new THREE.Vector3();
const scratchOrigin = new THREE.Vector3();
const scratchToCam = new THREE.Vector3();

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

  useEffect(() => () => headlightPoolTex?.dispose(), [headlightPoolTex]);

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

  const lastFollowPos = useRef(new THREE.Vector3());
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
  const prevVelRef = useRef({ x: 0, z: 0 });
  const crashDamageCdRef = useRef(0);
  const lastColliderHitAtRef = useRef(0);
  const prevHeadingRef = useRef(spawnHeading);
  const accumSpinRadRef = useRef(0);
  const airRollRef = useRef(0);
  const splashTickRef = useRef(0);
  const prevGearRef = useRef('N');
  const prevNitroActiveRef = useRef(false);
  const ringBonusCdRef = useRef<Record<string, number>>({});
  const crashShakeRef = useRef(0);
  const peakRecentSpeedKmhRef = useRef(0);
  const peakRecentSpeedTimerRef = useRef(0);
  const slowMoPreStepRef = useRef<{
    active: boolean;
    ts: number;
    x: number;
    y: number;
    z: number;
    qx: number;
    qy: number;
    qz: number;
    qw: number;
    linX: number;
    linY: number;
    linZ: number;
    angX: number;
    angY: number;
    angZ: number;
  }>({
    active: false,
    ts: 1,
    x: 0,
    y: 0,
    z: 0,
    qx: 0,
    qy: 0,
    qz: 0,
    qw: 1,
    linX: 0,
    linY: 0,
    linZ: 0,
    angX: 0,
    angY: 0,
    angZ: 0,
  });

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

  const initializedBody = useRef<typeof bodyRef.current>(null);
  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    // Updating parts at a roadside garage must keep the current pose.
    liveTelemetry.playerWidth = def.dimensions.width;
    liveTelemetry.playerLength = def.dimensions.length;
    liveTelemetry.playerMass = stats.mass;
    simStateRef.current.nitroAmount = stats.nitroCapacity;
    if (initializedBody.current === body) return;
    initializedBody.current = body;
    body.setTranslation({ x: spawnPosition[0], y: spawnPosition[1], z: spawnPosition[2] }, true);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), spawnHeading);
    body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
    body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    body.setAngvel({ x: 0, y: 0, z: 0 }, true);

    simStateRef.current.prevCompressions = [0, 0, 0, 0];
    simStateRef.current.wasGrounded = [false, false, false, false];
    simStateRef.current.forwardSpeed = 0;

    lastFollowPos.current.set(0, 0, 0);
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
  }, [spawnPosition, spawnHeading, stats.nitroCapacity, stats.mass, def.dimensions.width, def.dimensions.length]);

  useEffect(() => {
    const clearAllInputs = () => {
      keysRef.current = {};
      liveTelemetry.touchInput.throttle = 0;
      liveTelemetry.touchInput.steer = 0;
      liveTelemetry.touchInput.handbrake = false;
      liveTelemetry.touchInput.nitro = false;
      liveTelemetry.touchInput.firing = false;
      liveTelemetry.hornActive = false;
      audioEngine.setHorn(false);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const state = useGameStore.getState();
      if (state.screen !== 'playing' || e.defaultPrevented || state.controllerModalOpen || e.repeat) return;
      if (state.paused && e.code !== 'Escape' && !(state.photoMode && e.code === 'KeyP')) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }
      audioEngine.resume();
      const code = e.code;
      keysRef.current[code] = true;

      const store = useGameStore.getState();
      const kb = store.keybinds;
      if (code === 'Escape') {
        if (store.photoMode) {
          store.setPhotoMode(false);
          return;
        }
        const nextPaused = !store.paused;
        if (nextPaused) audioEngine.silenceGameplay();
        audioEngine.playUiClick();
        store.setPaused(nextPaused);
      } else if (code === 'KeyP') {
        audioEngine.playUiClick();
        store.setPhotoMode(!store.photoMode);
      } else if (code === 'KeyN') {
        audioEngine.playUiClick();
        store.cycleRadioStation();
      } else if (code === kb.camera) {
        store.cycleCameraStyle();
      } else if (code === kb.headlights || code === 'KeyL') {
        audioEngine.playUiClick();
        store.toggleHeadlights();
      } else if (code === kb.weapons) {
        audioEngine.playUiClick();
        store.toggleWeapons();
      } else if (code === 'KeyG' && liveTelemetry.nearbyGarageName && store.mode === 'open_world') {
        audioEngine.playUiClick();
        audioEngine.silenceGameplay();
        store.openInWorldGarage();
      } else if (code === kb.horn || code === 'KeyE') {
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
          { x: t.x, y: Math.max(t.y, surf.height) + 0.85, z: t.z },
          true
        );
        bodyRef.current.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
        bodyRef.current.setLinvel({ x: 0, y: 0, z: 0 }, true);
        bodyRef.current.setAngvel({ x: 0, y: 0, z: 0 }, true);
        simStateRef.current.prevCompressions = [0, 0, 0, 0];
        simStateRef.current.wasGrounded = [false, false, false, false];
        slowMoPreStepRef.current.active = false;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current[e.code] = false;
      const kb = useGameStore.getState().keybinds;
      if (e.code === kb.horn || e.code === 'KeyE') {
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

    const onVisibility = () => {
      if (document.hidden) clearAllInputs();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('blur', clearAllInputs);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('blur', clearAllInputs);
      document.removeEventListener('visibilitychange', onVisibility);
      liveTelemetry.playerBody = null;
      liveTelemetry.timeScale = 1;
      liveTelemetry.crashSlowMoUntil = 0;
      clearAllInputs();
      audioEngine.silenceGameplay();
    };
  }, []);

  useEffect(() => {
    if (paused || controlsLocked) {
      keysRef.current = {};
      slowMoPreStepRef.current.active = false;
      liveTelemetry.touchInput.throttle = 0;
      liveTelemetry.touchInput.steer = 0;
      liveTelemetry.touchInput.handbrake = false;
      liveTelemetry.touchInput.nitro = false;
      liveTelemetry.touchInput.firing = false;
      liveTelemetry.hornActive = false;
      liveTelemetry.pendingBoostImpulse = 0;
      audioEngine.setHorn(false);
    }
    if (paused) {
      audioEngine.silenceGameplay();
    }
  }, [paused, controlsLocked]);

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
      remote.connected && remote.lastPacketAt > 0 && Date.now() - remote.lastPacketAt < 380;

    // Update stunt bullet-time slow-motion curve (0.44x for 400ms -> smooth ramp back to 1.0x over 320ms)
    const nowPerf = performance.now();
    let ts = 1.0;
    if (nowPerf < liveTelemetry.stuntSlowMoUntil) {
      const rem = liveTelemetry.stuntSlowMoUntil - nowPerf;
      if (rem > 320) {
        ts = 0.44;
      } else {
        const ramp = 1 - rem / 320;
        ts = 0.44 + 0.56 * (ramp * ramp * (3 - 2 * ramp));
      }
    }
    liveTelemetry.timeScale = ts;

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

    // Native Gamepad API polling (Xbox/PS/USB controllers)
    let gpThrottle = 0;
    let gpSteer = 0;
    let gpHandbrake = false;
    let gpNitro = false;
    if (typeof navigator !== 'undefined' && navigator.getGamepads) {
      const pads = navigator.getGamepads();
      const pad = pads?.[0];
      if (pad && pad.connected) {
        // Rescale past the deadzone so steering starts from zero instead of jumping
        const rawX = pad.axes[0] ?? 0;
        const axisX = -Math.sign(rawX) * Math.max(0, (Math.abs(rawX) - 0.12) / 0.88);
        const rt = pad.buttons[7]?.value ?? 0;
        const lt = pad.buttons[6]?.value ?? 0;
        gpSteer = clamp(axisX, -1, 1);
        gpThrottle = clamp(rt - lt, -1, 1);
        gpHandbrake = Boolean(pad.buttons[0]?.pressed || pad.buttons[2]?.pressed);
        gpNitro = Boolean(pad.buttons[1]?.pressed || pad.buttons[5]?.pressed);
      }
    }

    const kb = store.keybinds;
    const rawThrottle =
      controlsLocked || isDead
        ? 0
        : touch.throttle !== 0
          ? touch.throttle
          : Math.abs(gpThrottle) > 0.05
            ? gpThrottle
            : remoteActive && Math.abs(remote.throttle) > 0.01
              ? remote.throttle
              : (keys[kb.accelerate] || keys['ArrowUp'] ? 1 : 0) -
              (keys[kb.brake] || keys['ArrowDown'] ? 1 : 0);

    const rawSteer =
      controlsLocked || isDead
        ? 0
        : touch.steer !== 0
          ? touch.steer
          : Math.abs(gpSteer) > 0.05
            ? gpSteer
            : remoteActive && Math.abs(remote.steer) > 0.01
              ? remote.steer
              : (keys[kb.steerLeft] || keys['ArrowLeft'] ? 1 : 0) -
              (keys[kb.steerRight] || keys['ArrowRight'] ? 1 : 0);

    steerAngleRef.current = smoothSteering(
      steerAngleRef.current, rawSteer, simStateRef.current.forwardSpeed, FIXED_DT
    );

    const input: VehicleInputState = {
      throttle: rawThrottle,
      steer: steerAngleRef.current,
      handbrake:
        (Boolean(keys[kb.handbrake]) ||
          gpHandbrake ||
          touch.handbrake ||
          (remoteActive && remote.handbrake)) &&
        !controlsLocked &&
        !isDead,
      nitro:
        (Boolean(keys[kb.nitro] || keys['ShiftRight']) ||
          gpNitro ||
          touch.nitro ||
          (remoteActive && remote.nitro)) &&
        !controlsLocked &&
        !isDead,
    };
    latestInputRef.current = input;

    if (ts < 0.99) {
      const p0 = body.translation();
      const r0 = body.rotation();
      const l0 = body.linvel();
      const a0 = body.angvel();
      slowMoPreStepRef.current = {
        active: true,
        ts,
        x: p0.x,
        y: p0.y,
        z: p0.z,
        qx: r0.x,
        qy: r0.y,
        qz: r0.z,
        qw: r0.w,
        linX: l0.x,
        linY: l0.y,
        linZ: l0.z,
        angX: a0.x,
        angY: a0.y,
        angZ: a0.z,
      };
    } else {
      slowMoPreStepRef.current.active = false;
    }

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
    smoothBrakingRef.current = input.handbrake ||
      (Math.abs(input.throttle) > 0.05 && input.throttle * simStateRef.current.forwardSpeed < 0);
  });

  useAfterPhysicsStep(() => {
    const body = bodyRef.current;
    if (!body || paused) return;
    liveTelemetry.playerBody = body;

    const pre = slowMoPreStepRef.current;
    if (pre.active) {
      const s = clamp(pre.ts, 0.2, 0.99);
      const curP = body.translation();
      const curR = body.rotation();
      const curL = body.linvel();
      const curA = body.angvel();

      body.setTranslation(
        {
          x: pre.x + (curP.x - pre.x) * s,
          y: pre.y + (curP.y - pre.y) * s,
          z: pre.z + (curP.z - pre.z) * s,
        },
        true
      );
      const qPre = new THREE.Quaternion(pre.qx, pre.qy, pre.qz, pre.qw);
      const qCur = new THREE.Quaternion(curR.x, curR.y, curR.z, curR.w);
      qPre.slerp(qCur, s);
      body.setRotation({ x: qPre.x, y: qPre.y, z: qPre.z, w: qPre.w }, true);
      body.setLinvel(
        {
          x: pre.linX + (curL.x - pre.linX) * s,
          y: pre.linY + (curL.y - pre.linY) * s,
          z: pre.linZ + (curL.z - pre.linZ) * s,
        },
        true
      );
      body.setAngvel(
        {
          x: pre.angX + (curA.x - pre.angX) * s,
          y: pre.angY + (curA.y - pre.angY) * s,
          z: pre.angZ + (curA.z - pre.angZ) * s,
        },
        true
      );
    }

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
    if (speedKmh >= peakRecentSpeedKmhRef.current) {
      peakRecentSpeedKmhRef.current = speedKmh;
      peakRecentSpeedTimerRef.current = 0.3;
    } else {
      peakRecentSpeedTimerRef.current = Math.max(0, peakRecentSpeedTimerRef.current - dt);
      if (peakRecentSpeedTimerRef.current <= 0) {
        peakRecentSpeedKmhRef.current = speedKmh;
      }
    }

    // Real wall/building/tree/barrier impact damage + sparks + directional crash camera shake + >100 km/h slow-mo
    crashDamageCdRef.current = Math.max(0, crashDamageCdRef.current - dt);
    crashShakeRef.current = Math.max(0, crashShakeRef.current - dt * 2.2);
    const speedDropMs = prevHorizSpeedMsRef.current - horizSpeedMs;
    prevHorizSpeedMsRef.current = horizSpeedMs;
    const vel = body.linvel();
    const dvx = vel.x - prevVelRef.current.x;
    const dvz = vel.z - prevVelRef.current.z;
    prevVelRef.current = { x: vel.x, z: vel.z };
    const isBrakingOrHandbrake =
      latestInputRef.current.handbrake || latestInputRef.current.throttle < -0.1;
    const recentRealCollider = performance.now() - lastColliderHitAtRef.current < 180;
    const decelRate = speedDropMs / Math.max(dt, 0.016);
    if (
      speedDropMs > 8.4 &&
      (!isBrakingOrHandbrake || recentRealCollider) &&
      (recentRealCollider || decelRate > 140) &&
      crashDamageCdRef.current <= 0 &&
      !isDead &&
      !controlsLocked
    ) {
      crashDamageCdRef.current = 0.42;
      // The struck side faces opposite to the sudden change in velocity
      const h = liveTelemetry.heading;
      const impactStrength = clamp(speedDropMs / 28, 0.1, 1.0);
      addDamageHit(-(dvx * Math.cos(h) - dvz * Math.sin(h)), -(dvx * Math.sin(h) + dvz * Math.cos(h)), impactStrength);
      crashShakeRef.current = Math.max(crashShakeRef.current, impactStrength);
      liveTelemetry.lastCrashAt = performance.now();
      liveTelemetry.lastCrashIntensity = impactStrength;

      const impactX = pos.x + fwdX * (def.dimensions.length * 0.45);
      const impactY = pos.y + 0.7;
      const impactZ = pos.z + fwdZ * (def.dimensions.length * 0.45);

      audioEngine.playImpact(impactStrength);

      if (mode !== 'racing') {
        const dmgAmount = Math.min(60, 3 + 57 * clamp((speedDropMs - 8) / 20, 0, 1) ** 2);
        const out = applyCombatDamage(store.armor, store.health, dmgAmount);
        store.setCombatVitals({ armor: out.nextArmor, health: out.nextHealth });
        if (out.nextHealth <= store.maxHealth * 0.3 && out.nextHealth > 0) {
          store.pushKillFeed('Heavy Chassis Damage — Drive into Roadside Garage!', 'red');
        }
      }

      spawnCollisionSparks(impactX, impactY, impactZ, 18);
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
        Boolean(keys[store.keybinds.horn] || keys['KeyE'] || liveTelemetry.hornActive || remoteHornActive)
      );
    }

    const surfaceInfo =
      mode === 'combat'
        ? { height: 0, surface: 'asphalt' as const, road: null }
        : getDriveableSurfaceHeight(pos.x, pos.z);

    const tyreContact = sim.wasGrounded[2] || sim.wasGrounded[3];
    liveTelemetry.tyreContact = tyreContact;
    const dryContact = tyreContact && store.weather !== 'rain';
    smokeTickRef.current += dt;
    skidTickRef.current += dt;
    const isOffroadDust =
      (surfaceInfo.surface === 'dirt' || surfaceInfo.surface === 'sand') && speedKmh > 35;
    const isHandbrakeSlide = latestInputRef.current.handbrake && horizSpeedMs > 5.0;

    if (dryContact && (sim.isDrifting || isHandbrakeSlide || isOffroadDust) && smokeTickRef.current > 0.04) {
      smokeTickRef.current = 0;
      const rearX = pos.x - fwdX * def.dimensions.wheelBase;
      const rearZ = pos.z - fwdZ * def.dimensions.wheelBase;
      spawnTireSmoke(
        rearX + rightX * def.dimensions.trackWidth,
        pos.y,
        rearZ + rightZ * def.dimensions.trackWidth,
        isOffroadDust && !sim.isDrifting && !isHandbrakeSlide
      );
      spawnTireSmoke(
        rearX - rightX * def.dimensions.trackWidth,
        pos.y,
        rearZ - rightZ * def.dimensions.trackWidth,
        isOffroadDust && !sim.isDrifting && !isHandbrakeSlide
      );
    }

    if (dryContact && (sim.isDrifting || isHandbrakeSlide) && skidTickRef.current > 0.035) {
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

    // Exhaust backfire sparks on gear upshift under throttle or Nitro ignition
    const upshifted =
      Number(trans.gear) > Number(prevGearRef.current) &&
      latestInputRef.current.throttle > 0.35;
    const nitroIgnited = sim.isNitroActive && !prevNitroActiveRef.current;
    if ((upshifted || nitroIgnited) && speedKmh > 20) {
      const exX = pos.x - fwdX * (def.dimensions.length * 0.48);
      const exZ = pos.z - fwdZ * (def.dimensions.length * 0.48);
      spawnCollisionSparks(exX, pos.y + 0.35, exZ, nitroIgnited ? 10 : 6);
    }
    prevGearRef.current = trans.gear;
    prevNitroActiveRef.current = sim.isNitroActive;
    liveTelemetry.steerAngle = steerAngleRef.current;
    liveTelemetry.biome = mode === 'combat' ? 'industrial' : getBiomeAt(pos.x, pos.z);
    liveTelemetry.surface = surfaceInfo.surface;

    const lightsActive =
      headlightsMode === 'on' || (headlightsMode === 'auto' &&
        (liveTelemetry.isNight || store.weather === 'rain' || store.weather === 'fog'));
    liveTelemetry.headlightsOn = lightsActive;
    if (spotlightRef.current) {
      spotlightRef.current.visible = lightsActive && store.graphicsQuality === 'ULTRA';
    }
    if (beamGroupRef.current) {
      beamGroupRef.current.visible =
        lightsActive && (liveTelemetry.isNight || store.weather === 'fog' || headlightsMode === 'on');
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
      if (stuntBannerClearRef.current === 0) {
        liveTelemetry.activeStuntLabel = null;
        liveTelemetry.stuntCombo = 0;
      }
    }
    nearMissCdRef.current = Math.max(0, nearMissCdRef.current - dt);

    const awardStunt = (
      kind: 'air' | 'flip' | 'donut' | 'drift' | 'ring' | 'speed',
      title: string,
      bonus: number,
      sub = 'Clean Stunt Landing!'
    ) => {
      const nowMs = performance.now();
      const nextCombo = nowMs - liveTelemetry.lastStuntAt < 8500 ? liveTelemetry.stuntCombo + 1 : 1;
      const comboBonus = Math.round(bonus * (1 + Math.min(4, nextCombo - 1) * 0.15));
      liveTelemetry.stuntCombo = nextCombo;
      liveTelemetry.stuntAnimType = kind;
      liveTelemetry.stuntAnimAt = nowMs;
      liveTelemetry.activeStuntLabel = `${title} +$${comboBonus}`;
      liveTelemetry.stuntSubLabel = sub;
      liveTelemetry.lastStuntAt = nowMs;
      stuntBannerClearRef.current = 2.9;
      sim.nitroAmount = Math.min(stats.nitroCapacity, sim.nitroAmount + 28);
      if (kind !== 'drift' && title !== 'NEAR MISS') {
        spawnCollisionSparks(pos.x, pos.y + 1.0, pos.z, 18);
      }
      if (kind === 'flip' || kind === 'air' || kind === 'ring') {
        triggerStuntSlowMo(pos.x, pos.y, pos.z, kind);
      }
      store.addCredits(comboBonus, Math.round(comboBonus * 0.25));
      store.pushKillFeed(`Stunt: ${title} (+$${comboBonus})`, 'cyan');
      audioEngine.playStunt(kind);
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
          awardStunt('ring', `${rmp.name.toUpperCase()} RING!`, rmp.rewardHint, 'PERFECT AERO RING CLEAR + NITRO REFILL');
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
        awardStunt('donut', '360° DONUT SPIN', 150, 'Tire Shredder Spin Bonus');
      }
    } else {
      accumSpinRadRef.current *= Math.exp(-2.0 * dt);
    }

    const heightAboveSurface = pos.y - surfaceInfo.height;
    if (heightAboveSurface > 0.7 && mode !== 'combat' && speedKmh > 25) {
      airTimeRef.current += dt;
      scratchUp.set(0, 1, 0).applyQuaternion(quat);
      if (scratchUp.y < 0.75) {
        airRollRef.current += (1 - scratchUp.y) * dt * 2.5;
      }
    } else {
      if (airRollRef.current > 0.85 && airTimeRef.current > 0.5 && heightAboveSurface < 0.45) {
        awardStunt('flip', 'AERIAL STUNT FLIP', 280, `Air Time ${airTimeRef.current.toFixed(1)}s`);
      } else if (airTimeRef.current > 0.58 && heightAboveSurface < 0.45) {
        const reward = Math.min(360, Math.round(airTimeRef.current * 150));
        awardStunt('air', `BIG AIR (${airTimeRef.current.toFixed(1)}s)`, reward, 'Stunt Ramp Airtime');
      }
      airTimeRef.current = 0;
      airRollRef.current = 0;
    }

    if (sim.isDrifting && speedKmh > 38) {
      driftTimeRef.current += dt;
    } else {
      if (driftTimeRef.current > 1.55) {
        const reward = Math.min(260, Math.round(driftTimeRef.current * 58));
        awardStunt('drift', `DRIFT MANIA (${driftTimeRef.current.toFixed(1)}s)`, reward, 'Sustained Power Slide');
      }
      driftTimeRef.current = 0;
    }

    if (speedKmh >= 118 && !isDead) {
      highSpeedTimeRef.current += dt;
      if (highSpeedTimeRef.current >= 3.6) {
        highSpeedTimeRef.current = 0;
        awardStunt('speed', 'TOP SPEED BLITZ', 120, 'Maximum Velocity Hold');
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
          awardStunt('drift', 'NEAR MISS', 90, 'High-Speed Traffic Thread');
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
        const proj = scratchProj.set(targetCand.x, targetCand.y + 1.0, targetCand.z).project(camera);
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
      (keys[store.keybinds.fire] ||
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
      desiredCamPos = scratchCam.set(
        pos.x + fwdX * eyeFwd + rightX * driverSideOff,
        pos.y + eyeHeight,
        pos.z + fwdZ * eyeFwd + rightZ * driverSideOff
      );
      desiredLook = scratchLook.set(
        pos.x + fwdX * 32 + rightX * driverSideOff,
        pos.y + eyeHeight * 0.9,
        pos.z + fwdZ * 32 + rightZ * driverSideOff
      );
    } else if (cameraStyle === 'hood') {
      desiredCamPos = scratchCam.set(
        pos.x + fwdX * 0.85,
        pos.y + def.dimensions.height * 0.88,
        pos.z + fwdZ * 0.85
      );
      desiredLook = scratchLook.set(pos.x + fwdX * 30, pos.y + 1.0, pos.z + fwdZ * 30);
    } else if (cameraStyle === 'bumper') {
      desiredCamPos = scratchCam.set(
        pos.x + fwdX * (def.dimensions.length * 0.5 + 0.15),
        pos.y + 0.58,
        pos.z + fwdZ * (def.dimensions.length * 0.5 + 0.15)
      );
      desiredLook = scratchLook.set(pos.x + fwdX * 36, pos.y + 0.72, pos.z + fwdZ * 36);
    } else if (cameraStyle === 'side') {
      desiredCamPos = scratchCam.set(
        pos.x - fwdX * 4.4 + rightX * 3.8,
        pos.y + 1.9,
        pos.z - fwdZ * 4.4 + rightZ * 3.8
      );
      desiredLook = scratchLook.set(pos.x + fwdX * 8, pos.y + 0.95, pos.z + fwdZ * 8);
    } else {
      const slowMoBlend = clamp((1 - liveTelemetry.timeScale) / 0.76, 0, 1);
      const isAirborneStunt = airTimeRef.current > 0.25 && mode !== 'combat';
      const sinceStuntPop = Math.max(0, 1 - (performance.now() - liveTelemetry.stuntAnimAt) / 850);
      const baseDist =
        (cameraStyle === 'far' ? 11.8 + speedNorm * 1.4 : Math.max(6.1, def.dimensions.length * 0.5 + 3.9) + speedNorm * 0.95) +
        (isAirborneStunt ? 1.55 : 0) +
        sinceStuntPop * 0.75 -
        slowMoBlend * 1.6;
      const targetHeight =
        (cameraStyle === 'far' ? 4.2 : (def.id === 'jeep-expedition' ? def.dimensions.height + 0.96 : 2.32) + speedNorm * 0.38) +
        (isAirborneStunt ? 0.5 : 0) +
        sinceStuntPop * 0.35 -
        slowMoBlend * 0.35;
      // Ease the camera toward the outside of the bend for a view of the exit.
      const turn = steerAngleRef.current * Math.min(1, speedKmh / 55);
      const camYaw = store.reducedMotion ? 0 : slowMoBlend * 0.38 - turn * 0.095;
      const offX = -fwdX * Math.cos(camYaw) + rightX * Math.sin(camYaw);
      const offZ = -fwdZ * Math.cos(camYaw) + rightZ * Math.sin(camYaw);
      desiredCamPos = scratchCam.set(
        pos.x + offX * baseDist,
        pos.y + targetHeight,
        pos.z + offZ * baseDist
      );
      desiredLook = scratchLook.set(pos.x + fwdX * 6.0, pos.y + 1.2, pos.z + fwdZ * 6.0);

      const origin = scratchOrigin.set(pos.x, pos.y + 1.5, pos.z);
      const toCam = scratchToCam.copy(desiredCamPos).sub(origin);
      const maxDist = toCam.length();
      if (maxDist > 0.5) {
        const dir = toCam.divideScalar(maxDist);
        const ownCol = body.numColliders() > 0 ? body.collider(0) : undefined;
        const camRay = new rapier.Ray(
          { x: origin.x, y: origin.y, z: origin.z },
          { x: dir.x, y: dir.y, z: dir.z }
        );
        const wallHit = world.castRay(camRay, maxDist, false, rapier.QueryFilterFlags.EXCLUDE_SENSORS, undefined, ownCol, body);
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
      // Follow horizontal translation immediately. Dampen heading and suspension independently.
      const dx = pos.x - lastFollowPos.current.x;
      const dz = pos.z - lastFollowPos.current.z;
      if (dx * dx + dz * dz < 100) {
        camPosRef.current.x += dx;
        camPosRef.current.z += dz;
        camLookRef.current.x += dx;
        camLookRef.current.z += dz;
      } else {
        camPosRef.current.copy(desiredCamPos);
        camLookRef.current.copy(desiredLook);
      }
      camPosRef.current.lerp(desiredCamPos, 1 - Math.exp(-10.5 * dt));
      camLookRef.current.lerp(desiredLook, 1 - Math.exp(-15 * dt));
    }

    lastFollowPos.current.copy(pos);

    // Impact-only crash shake impulse animation (decays smoothly to zero)
    const shakeMag = store.reducedMotion ? 0 : crashShakeRef.current;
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
      const slowMoBlend = clamp((1 - liveTelemetry.timeScale) / 0.76, 0, 1);
      const stuntFovBoost =
        (airTimeRef.current > 0.25 ? 6 : 0) +
        Math.max(0, 1 - (performance.now() - liveTelemetry.stuntAnimAt) / 750) * 5;
      const targetFov =
        store.reducedMotion ? baseFov : baseFov + speedNorm * 10 + (sim.isNitroActive ? 4 : 0) + stuntFovBoost - slowMoBlend * 10;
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

  const armor = useGameStore((s) => s.armor);
  const maxArmor = useGameStore((s) => s.maxArmor);
  const damagePct = clamp(1 - (health + armor) / Math.max(1, maxHealth + maxArmor), 0, 1);
  useEffect(() => {
    if (damagePct === 0) damageHits.length = 0; // repaired
  }, [damagePct]);

  return (
    <RigidBody
      ref={bodyRef}
      type="dynamic"
      ccd
      position={spawnPosition}
      rotation={[0, spawnHeading, 0]}
      colliders={false}
      canSleep={false}
      linearDamping={0.02}
      angularDamping={1.55}
      onCollisionEnter={(payload) => {
        const otherName = payload.other.rigidBodyObject?.name ?? '';
        if (
          otherName === 'terrain-chunk' ||
          otherName === 'bridge-deck' ||
          otherName === 'road-surface' ||
          otherName === 'stunt-ramp' ||
          otherName === 'garage-apron'
        ) {
          return;
        }
        lastColliderHitAtRef.current = performance.now();
        const speed = Math.max(liveTelemetry.speedKmh, peakRecentSpeedKmhRef.current);
        if (speed > 38 && !latestInputRef.current.handbrake) {
          audioEngine.playImpact(clamp(speed / 160, 0.2, 1));
          spawnCollisionSparks(liveTelemetry.x, liveTelemetry.y + 0.6, liveTelemetry.z, 10);
        } else if (speed > 55 && payload.other.rigidBodyObject?.name) {
          audioEngine.playImpact(clamp(speed / 160, 0.2, 1));
          spawnCollisionSparks(liveTelemetry.x, liveTelemetry.y + 0.6, liveTelemetry.z, 10);
        }
        if (payload.other.rigidBodyObject?.name?.startsWith('arena-bot') && speed > 55 && speed <= 100) {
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
        position={[0, def.dimensions.wheelRadius * 1.02 + def.dimensions.height * 0.34, 0]}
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
          neon={mode !== 'racing'}
          showWeapons={showWeapons && mode !== 'racing'}
          isInteriorView={cameraStyle === 'cockpit'}
          damagePct={damagePct}
          directionalDamage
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
                  <mesh
                    position={[bx, bulbY - 0.12, def.dimensions.length * 0.5 + 6.5]}
                    rotation={[-Math.PI / 2 - 0.06, 0, 0]}
                    material={beamMaterial}
                    onBeforeRender={() => {
                      beamMaterial.uniforms.uStrength.value = liveTelemetry.isNight ? 0.22 : 0.04;
                    }}
                  >
                    <coneGeometry args={[1.65, 13, 10, 1, true]} />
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


      </group>
    </RigidBody>
  );
}

export function triggerPlayerWreckExplosion(x: number, y: number, z: number): void {
  spawnExplosion(x, y, z, 1.8);
  audioEngine.playExplosion();
}
