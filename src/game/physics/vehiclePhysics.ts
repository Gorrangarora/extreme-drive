import type Rapier from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { VehicleDefinition, VehicleStats } from '../vehicles/catalog';
import {
  clamp,
  getDriveableSurfaceHeight,
  getSurfaceGripMultiplier,
  getTerrainHeight,
  type SurfaceType,
} from '../world/worldMap';

export interface VehicleInputState {
  throttle: number; // -1..1 (W/Up = +1, S/Down = -1)
  steer: number; // -1..1 (A/Left = +1, D/Right = -1)
  handbrake: boolean;
  nitro: boolean;
}

export interface VehicleTransmissionResult {
  gear: string;
  rpm: number;
}

const GEAR_SPEED_BOUNDS_KMH = [0, 26, 52, 78, 105, 130, 152];

export function computeTransmission(
  forwardSpeedMs: number,
  topSpeedKmh: number,
  throttle: number
): VehicleTransmissionResult {
  const speedKmh = Math.abs(forwardSpeedMs) * 3.6;

  if (forwardSpeedMs < -1.2) {
    const revRpm = clamp(1200 + (speedKmh / 48) * 5800, 1100, 7200);
    return { gear: 'R', rpm: Math.round(revRpm) };
  }

  if (speedKmh < 1.5 && Math.abs(throttle) < 0.05) {
    return { gear: 'N', rpm: 920 };
  }

  const scale = clamp(topSpeedKmh / 245, 0.65, 1.0);
  let gearIdx = 1;
  const bounds = [0, 38, 76, 118, 162, 206, 255];
  for (let i = 1; i < bounds.length; i++) {
    if (speedKmh <= bounds[i] * scale) {
      gearIdx = i;
      break;
    }
    gearIdx = i;
  }

  const low = bounds[gearIdx - 1] * scale;
  const high = Math.max(low + 32, bounds[gearIdx] * scale);
  const ratio = clamp((speedKmh - low) / (high - low), 0, 1);
  const rpm = clamp(
    1400 + ratio * 6600 + (Math.abs(throttle) > 0.2 ? 450 : 0),
    950,
    8400
  );

  return {
    gear: String(gearIdx),
    rpm: Math.round(rpm),
  };
}

export interface SuspensionWheelSolve {
  force: number;
  compression: number;
  grounded: boolean;
}

/**
 * Critically damped Hooke's law wheel suspension solver.
 * Guards first-contact frames against initial velocity spikes and clamps force >= 0.
 */
export function solveWheelSuspension(params: {
  hitDistance: number | null;
  restLength: number;
  wheelRadius: number;
  prevCompression: number;
  wasGrounded?: boolean;
  dt: number;
  stiffness: number;
  damping: number;
}): SuspensionWheelSolve {
  const {
    hitDistance,
    restLength,
    wheelRadius,
    prevCompression,
    wasGrounded = true,
    dt,
    stiffness,
    damping,
  } = params;

  const maxRay = restLength + wheelRadius;
  if (hitDistance === null || hitDistance > maxRay) {
    return { force: 0, compression: 0, grounded: false };
  }

  const springLength = clamp(hitDistance - wheelRadius, 0, restLength);
  const compression = clamp(restLength - springLength, 0, restLength);

  // On initial ground contact, zero out derivative spike so car settles smoothly
  const compressionVel = wasGrounded
    ? clamp((compression - prevCompression) / Math.max(0.004, dt), -4.5, 4.5)
    : 0;

  const rawForce = stiffness * compression + damping * compressionVel;
  return {
    force: Math.max(0, rawForce),
    compression,
    grounded: true,
  };
}

export interface VehiclePhysicsStepOutput {
  forwardAccel: number;
  lateralForce: number;
  yawRate: number;
  isDrifting: boolean;
  isNitroActive: boolean;
  nextNitro: number;
  pitchVisual: number;
  rollVisual: number;
  wheelSpinDelta: number;
}

/**
 * Fixed-step vehicle dynamics solver for longitudinal drive, braking,
 * lateral tire grip, handbrake drifting, surface/weather modifiers and nitro boost.
 */
export function solveVehicleDynamics(params: {
  dt: number;
  stats: VehicleStats;
  input: VehicleInputState;
  forwardSpeed: number;
  lateralSpeed: number;
  grounded: boolean;
  surface: SurfaceType;
  nitroAmount: number;
  sensitivity: number;
  isRaining?: boolean;
}): VehiclePhysicsStepOutput {
  const {
    dt,
    stats,
    input,
    forwardSpeed,
    lateralSpeed,
    grounded,
    surface,
    nitroAmount,
    sensitivity,
    isRaining = false,
  } = params;

  const topSpeedMs = stats.topSpeedKmh / 3.6;
  const hardCeilingMs = 285 / 3.6;
  const baseGrip = getSurfaceGripMultiplier(surface, stats.offroadGrip);
  const weatherGrip = isRaining && (surface === 'asphalt' || surface === 'concrete') ? 0.82 : 1.0;
  const gripMult = baseGrip * weatherGrip;

  const canUseNitro = input.nitro && nitroAmount > 0.5 && input.throttle > 0.1;
  let nextNitro = nitroAmount;
  if (canUseNitro) {
    nextNitro = Math.max(0, nitroAmount - 26 * dt);
  } else {
    const regenRate = Math.abs(lateralSpeed) > 5 ? 11 : 4.5;
    nextNitro = Math.min(stats.nitroCapacity, nitroAmount + regenRate * dt);
  }

  const nitroMult = canUseNitro ? stats.nitroPower : 1.0;
  const effectiveMaxSpeed = Math.min(
    hardCeilingMs,
    topSpeedMs * (canUseNitro ? 1.12 : 1.0) * (surface === 'ice' ? 0.86 : 1.0)
  );

  let forwardAccel = 0;

  if (grounded) {
    if (input.handbrake) {
      const brakeSign = forwardSpeed > 0.4 ? -1 : forwardSpeed < -0.4 ? 1 : 0;
      forwardAccel = brakeSign * stats.braking * 0.7;
    } else if (input.throttle > 0.05) {
      if (forwardSpeed < -1.0) {
        forwardAccel = stats.braking * 1.18;
      } else {
        const speedRatio = clamp(forwardSpeed / effectiveMaxSpeed, 0, 1.1);
        const torqueCurve = Math.max(0.08, 1 - Math.pow(speedRatio, 1.85));
        forwardAccel =
          input.throttle *
          stats.acceleration *
          torqueCurve *
          nitroMult *
          Math.min(1.06, gripMult + 0.14);
      }
    } else if (input.throttle < -0.05) {
      if (forwardSpeed > 1.2) {
        forwardAccel = -stats.braking * Math.abs(input.throttle);
      } else {
        const revRatio = clamp(Math.abs(forwardSpeed) / 24, 0, 1);
        forwardAccel = input.throttle * stats.acceleration * 0.58 * (1 - revRatio);
      }
    } else {
      // Firm stationary hill-hold brake prevents gentle terrain slopes from creeping the car when throttle is released
      forwardAccel = Math.abs(forwardSpeed) < 1.15 ? -forwardSpeed * 6.5 : -forwardSpeed * 0.55;
    }

    if (forwardSpeed > effectiveMaxSpeed) {
      forwardAccel -= (forwardSpeed - effectiveMaxSpeed) * 4.5;
    }
  } else {
    forwardAccel = -forwardSpeed * 0.06;
  }

  const driftSlip = input.handbrake ? 0.25 : surface === 'ice' ? 0.42 : 1.0;
  const baseLateralGrip = 8.2 * stats.handling * gripMult * driftSlip;
  const lateralForce = grounded ? -lateralSpeed * baseLateralGrip : 0;

  const absFwd = Math.abs(forwardSpeed);
  const lowSpeedCurve = clamp(absFwd / 5.5, 0, 1);
  const highSpeedDamp = 1 - clamp(absFwd / (topSpeedMs * 1.35), 0, 0.52);
  const reverseSign = forwardSpeed >= -0.3 ? 1 : -1;
  const driftTurnBoost = input.handbrake ? 1.35 : 1.0;
  const yawRate = grounded
    ? input.steer *
      sensitivity *
      2.45 *
      stats.handling *
      lowSpeedCurve *
      highSpeedDamp *
      driftTurnBoost *
      reverseSign
    : input.steer * 0.35;

  const isDrifting =
    grounded &&
    absFwd > 9 &&
    (Math.abs(lateralSpeed) > 4.0 || (input.handbrake && Math.abs(input.steer) > 0.2));

  const pitchVisual = clamp(-forwardAccel * 0.002, -0.045, 0.045);
  const rollVisual = clamp(
    -lateralSpeed * 0.0075 - input.steer * clamp(absFwd / 30, 0, 1) * 0.035,
    -0.08,
    0.08
  );

  return {
    forwardAccel,
    lateralForce,
    yawRate,
    isDrifting,
    isNitroActive: canUseNitro,
    nextNitro,
    pitchVisual,
    rollVisual,
    wheelSpinDelta: (forwardSpeed / Math.max(0.25, 0.36)) * dt,
  };
}

export interface RapierCarSimState {
  prevCompressions: [number, number, number, number];
  wasGrounded: [boolean, boolean, boolean, boolean];
  wheelTravel: [number, number, number, number];
  nitroAmount: number;
  wheelSpin: number;
  pitchVisual: number;
  rollVisual: number;
  forwardSpeed: number;
  isDrifting: boolean;
  isNitroActive: boolean;
}

/**
 * Shared fixed-timestep Rapier 4-wheel raycast suspension & vehicle dynamics step.
 * Always reads real body.mass() from Rapier so impulse magnitudes never mismatch mass.
 */
export function stepRapierVehicleBody(params: {
  rapier: typeof Rapier;
  world: Rapier.World;
  body: Rapier.RigidBody;
  def: VehicleDefinition;
  stats: VehicleStats;
  input: VehicleInputState;
  simState: RapierCarSimState;
  dt: number;
  gravity: number;
  sensitivity: number;
  useTerrainFallback: boolean;
  isRaining: boolean;
  floorY?: number;
}): void {
  const {
    rapier,
    world,
    body,
    def,
    stats,
    input,
    simState,
    dt,
    gravity,
    sensitivity,
    useTerrainFallback,
    isRaining,
    floorY,
  } = params;

  const actualMass = body.mass();
  if (actualMass <= 0) return;

  const pos = body.translation();
  const rot = body.rotation();
  const lin = body.linvel();
  const ang = body.angvel();

  if (pos.y < -15) {
    const safe = getDriveableSurfaceHeight(pos.x, pos.z);
    body.setTranslation({ x: pos.x, y: safe.height + 0.6, z: pos.z }, true);
    body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    simState.prevCompressions = [0, 0, 0, 0];
    simState.wasGrounded = [false, false, false, false];
    return;
  }

  const quat = new THREE.Quaternion(rot.x, rot.y, rot.z, rot.w);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(quat).normalize();
  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(quat).normalize();

  const wheelRadius = def.dimensions.wheelRadius;
  const restLength = stats.suspensionRest;
  const attachY = wheelRadius + restLength * 0.45;
  const maxRayLen = restLength + wheelRadius + 0.08;

  // Compute spring & damping from Rapier's ACTUAL rigid body mass
  const cornerMass = actualMass * 0.25;
  const targetSag = restLength * 0.5;
  const stiffness = (cornerMass * gravity) / targetSag;
  const damping = 0.9 * 2 * Math.sqrt(stiffness * cornerMass);

  const ownCollider = body.numColliders() > 0 ? body.collider(0) : undefined;
  const wheelOffsets: Array<[number, number, number]> = [
    [def.dimensions.trackWidth, attachY, def.dimensions.wheelBase],
    [-def.dimensions.trackWidth, attachY, def.dimensions.wheelBase],
    [def.dimensions.trackWidth, attachY, -def.dimensions.wheelBase],
    [-def.dimensions.trackWidth, attachY, -def.dimensions.wheelBase],
  ];

  let groundedCount = 0;
  const rayDir = { x: -up.x, y: -up.y, z: -up.z };

  for (let i = 0; i < 4; i++) {
    const [lx, ly, lz] = wheelOffsets[i];
    const worldAttach = new THREE.Vector3(lx, ly, lz).applyQuaternion(quat).add(pos);

    const ray = new rapier.Ray(
      { x: worldAttach.x, y: worldAttach.y, z: worldAttach.z },
      rayDir
    );
    // solid=false, exclude sensors, and exclude own collider + body
    const hit = world.castRay(
      ray,
      maxRayLen,
      false,
      rapier.QueryFilterFlags.EXCLUDE_SENSORS,
      undefined,
      ownCollider,
      body
    );

    let hitDist: number | null = hit ? Math.max(0.01, hit.timeOfImpact) : null;

    if (useTerrainFallback) {
      const surf = getDriveableSurfaceHeight(worldAttach.x, worldAttach.z);
      const distToGround = worldAttach.y - surf.height;
      if (distToGround < 0 && distToGround > -2.2) {
        hitDist = 0.01;
      } else if (hitDist === null && distToGround >= 0 && distToGround <= maxRayLen) {
        hitDist = Math.max(0.01, distToGround);
      }
    } else if (floorY !== undefined && hitDist === null) {
      const distToFloor = worldAttach.y - floorY;
      if (distToFloor < 0 && distToFloor > -2.2) {
        hitDist = 0.01;
      } else if (distToFloor >= 0 && distToFloor <= maxRayLen) {
        hitDist = Math.max(0.01, distToFloor);
      }
    }

    const susp = solveWheelSuspension({
      hitDistance: hitDist,
      restLength,
      wheelRadius,
      prevCompression: simState.prevCompressions[i],
      wasGrounded: simState.wasGrounded[i],
      dt,
      stiffness,
      damping,
    });

    simState.prevCompressions[i] = susp.compression;
    simState.wasGrounded[i] = susp.grounded;

    if (susp.grounded) {
      groundedCount += 1;
      // Cap maximum upward impulse per corner to 3.5x static corner weight for stability
      const maxCornerForce = cornerMass * gravity * 3.5;
      const clampedForce = Math.min(susp.force, maxCornerForce);
      const impulseMag = clampedForce * dt;

      body.applyImpulseAtPoint(
        { x: up.x * impulseMag, y: up.y * impulseMag, z: up.z * impulseMag },
        { x: worldAttach.x, y: worldAttach.y, z: worldAttach.z },
        true
      );
      simState.wheelTravel[i] = clamp(susp.compression - targetSag, -0.14, 0.14);
    } else {
      simState.wheelTravel[i] = THREE.MathUtils.lerp(simState.wheelTravel[i], -0.12, 0.2);
    }
  }

  const surfaceInfo = useTerrainFallback
    ? getDriveableSurfaceHeight(pos.x, pos.z)
    : { height: floorY ?? 0, surface: 'asphalt' as const, road: null };

  // Non-penetration ground floor guard at center AND all 4 wheel corners:
  // prevents crashes or building collisions from sinking wheels below earth!
  let minSafeFloorY: number | undefined = floorY;
  if (useTerrainFallback) {
    const terrainY = getTerrainHeight(pos.x, pos.z);
    const onBridgeDeck =
      Boolean(surfaceInfo.road?.segment.elevated) &&
      pos.y >= terrainY + 0.5 &&
      Math.abs(pos.y - surfaceInfo.height) < 1.35;
    minSafeFloorY = onBridgeDeck ? surfaceInfo.height : terrainY;
  }

  let curLinX = lin.x;
  let curLinY = lin.y;
  let curLinZ = lin.z;

  // Compute maximum sink across chassis center and all 4 tire contact footprints
  let maxPenetration = minSafeFloorY !== undefined ? minSafeFloorY - pos.y : 0;
  const wheelFootprints: Array<[number, number, number]> = [
    [def.dimensions.trackWidth, 0, def.dimensions.wheelBase],
    [-def.dimensions.trackWidth, 0, def.dimensions.wheelBase],
    [def.dimensions.trackWidth, 0, -def.dimensions.wheelBase],
    [-def.dimensions.trackWidth, 0, -def.dimensions.wheelBase],
  ];
  for (let wi = 0; wi < 4; wi++) {
    const [wxLocal, , wzLocal] = wheelFootprints[wi];
    const wWorld = new THREE.Vector3(wxLocal, 0, wzLocal).applyQuaternion(quat).add(pos);
    let cornerFloorY = floorY;
    if (useTerrainFallback) {
      const cTerrainY = getTerrainHeight(wWorld.x, wWorld.z);
      const cSurf = getDriveableSurfaceHeight(wWorld.x, wWorld.z);
      const cOnBridge =
        Boolean(cSurf.road?.segment.elevated) &&
        pos.y >= cTerrainY + 0.45 &&
        Math.abs(pos.y - cSurf.height) < 1.8;
      cornerFloorY = cOnBridge ? cSurf.height : cTerrainY;
    }
    if (cornerFloorY !== undefined) {
      maxPenetration = Math.max(maxPenetration, cornerFloorY - wWorld.y);
    }
  }

  if (maxPenetration > -0.01 && maxPenetration > 0.005) {
    body.setTranslation({ x: pos.x, y: pos.y + maxPenetration + 0.015, z: pos.z }, true);
    if (curLinY < 0) {
      curLinY = 0.12;
      curLinX *= 0.94;
      curLinZ *= 0.94;
      body.setLinvel({ x: curLinX, y: curLinY, z: curLinZ }, true);
    }
  }

  const horizFwdLen = Math.hypot(fwd.x, fwd.z) || 1;
  const fwdX = fwd.x / horizFwdLen;
  const fwdZ = fwd.z / horizFwdLen;
  const rightX = -fwdZ;
  const rightZ = fwdX;

  // Recover smoothly if crash flipped the car steeply onto its side or roof
  if (up.y < 0.42) {
    const uprightQuat = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 1, 0),
      Math.atan2(fwdX, fwdZ)
    );
    quat.slerp(uprightQuat, 0.2);
    body.setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w }, true);
  }

  const forwardSpeed = curLinX * fwdX + curLinZ * fwdZ;
  const lateralSpeed = curLinX * rightX + curLinZ * rightZ;
  simState.forwardSpeed = forwardSpeed;

  const dynamics = solveVehicleDynamics({
    dt,
    stats,
    input,
    forwardSpeed,
    lateralSpeed,
    grounded: groundedCount > 0,
    surface: surfaceInfo.surface,
    nitroAmount: simState.nitroAmount,
    sensitivity,
    isRaining,
  });

  simState.nitroAmount = dynamics.nextNitro;
  simState.isDrifting = dynamics.isDrifting;
  simState.isNitroActive = dynamics.isNitroActive;
  simState.wheelSpin += dynamics.wheelSpinDelta;
  simState.pitchVisual = dynamics.pitchVisual;
  simState.rollVisual = dynamics.rollVisual;

  // Apply tire longitudinal & lateral impulses scaled by ACTUAL Rapier mass
  const driveImpX =
    (fwdX * dynamics.forwardAccel + rightX * dynamics.lateralForce) * actualMass * dt;
  const driveImpZ =
    (fwdZ * dynamics.forwardAccel + rightZ * dynamics.lateralForce) * actualMass * dt;
  body.applyImpulse({ x: driveImpX, y: 0, z: driveImpZ }, true);

  // Fast real-world physics speed limiter + shallow-water hydrodynamic drag + parked anti-creep
  const nextVel = body.linvel();
  const hSpeed = Math.hypot(nextVel.x, nextVel.z);
  const maxAllowedMs = (stats.topSpeedKmh / 3.6) * (simState.isNitroActive ? 1.12 : 1.0);
  const inShallowWater = useTerrainFallback && pos.y < -0.22 && minSafeFloorY !== undefined && minSafeFloorY < 0;
  const waterDrag = inShallowWater ? 0.988 : 1.0;
  if (hSpeed > maxAllowedMs || inShallowWater) {
    const scale = (hSpeed > maxAllowedMs ? maxAllowedMs / hSpeed : 1.0) * waterDrag;
    body.setLinvel({ x: nextVel.x * scale, y: nextVel.y, z: nextVel.z * scale }, true);
  } else if (
    groundedCount > 0 &&
    !input.handbrake &&
    Math.abs(input.throttle) <= 0.05 &&
    Math.abs(forwardSpeed) < 0.16 &&
    hSpeed < 0.25 &&
    hSpeed > 0.0001
  ) {
    // Preserve nextVel.y (includes post-suspension impulse) while damping residual horizontal creep
    body.setLinvel({ x: nextVel.x * 0.45, y: nextVel.y, z: nextVel.z * 0.45 }, true);
  }

  // Smooth steering yaw + world-space self-righting tilt damping (orientation-invariant)
  const nextAngY =
    groundedCount > 0
      ? THREE.MathUtils.lerp(ang.y, dynamics.yawRate, 0.35)
      : ang.y * 0.94 + dynamics.yawRate * 0.04;

  const tiltMag = Math.hypot(up.x, up.z);
  const rightingGain = tiltMag > 0.24 ? 3.2 : tiltMag > 0.08 ? 1.15 : 0;
  const nextAngX = clamp(-up.z * rightingGain + ang.x * 0.88, -2.6, 2.6);
  const nextAngZ = clamp(up.x * rightingGain + ang.z * 0.88, -2.6, 2.6);

  body.setAngvel(
    {
      x: nextAngX,
      y: nextAngY,
      z: nextAngZ,
    },
    true
  );
}

/**
 * Post-step ground non-penetration & vertical launch guard.
 * Runs right after Rapier world.step() via useAfterPhysicsStep so dynamic collisions
 * can never leave the car below terrain/bridge decks or fling it skyward.
 */
export function enforceVehiclePostStepGroundGuard(params: {
  body: Rapier.RigidBody;
  useTerrainFallback: boolean;
  floorY?: number;
  maxUpwardSpeed?: number;
  wheelBase?: number;
  trackWidth?: number;
}): void {
  const {
    body,
    useTerrainFallback,
    floorY,
    maxUpwardSpeed = 13.5,
    wheelBase = 1.42,
    trackWidth = 0.88,
  } = params;
  const pos = body.translation();
  const rot = body.rotation();
  const lin = body.linvel();
  const ang = body.angvel();

  if (pos.y < -15) {
    const safe = useTerrainFallback ? getDriveableSurfaceHeight(pos.x, pos.z) : { height: floorY ?? 0 };
    body.setTranslation({ x: pos.x, y: safe.height + 0.35, z: pos.z }, true);
    body.setLinvel({ x: lin.x * 0.5, y: 0, z: lin.z * 0.5 }, true);
    return;
  }

  let minSafeFloorY: number | undefined = floorY;
  if (useTerrainFallback) {
    const terrainY = getTerrainHeight(pos.x, pos.z);
    const surfaceInfo = getDriveableSurfaceHeight(pos.x, pos.z);
    const onBridgeDeck =
      Boolean(surfaceInfo.road?.segment.elevated) &&
      pos.y >= terrainY + 0.45 &&
      pos.y >= surfaceInfo.height - 2.4 &&
      pos.y <= surfaceInfo.height + 5.0;
    minSafeFloorY = onBridgeDeck ? surfaceInfo.height : terrainY;
  }

  // Enforce non-penetration across center AND all 4 tire contact points post-step!
  const quat = new THREE.Quaternion(rot.x, rot.y, rot.z, rot.w);
  let maxDeficit = minSafeFloorY !== undefined ? minSafeFloorY - pos.y : 0;
  const corners: Array<[number, number]> = [
    [trackWidth, wheelBase],
    [-trackWidth, wheelBase],
    [trackWidth, -wheelBase],
    [-trackWidth, -wheelBase],
  ];
  for (let i = 0; i < 4; i++) {
    const wPos = new THREE.Vector3(corners[i][0], 0, corners[i][1]).applyQuaternion(quat).add(pos);
    let cornerFloorY = floorY;
    if (useTerrainFallback) {
      const cTerrain = getTerrainHeight(wPos.x, wPos.z);
      const cSurf = getDriveableSurfaceHeight(wPos.x, wPos.z);
      const cBridge =
        Boolean(cSurf.road?.segment.elevated) &&
        pos.y >= cTerrain + 0.4 &&
        Math.abs(pos.y - cSurf.height) < 2.0;
      cornerFloorY = cBridge ? cSurf.height : cTerrain;
    }
    if (cornerFloorY !== undefined) {
      maxDeficit = Math.max(maxDeficit, cornerFloorY - wPos.y);
    }
  }

  if (maxDeficit > 0.005) {
    body.setTranslation({ x: pos.x, y: pos.y + maxDeficit + 0.02, z: pos.z }, true);
    if (lin.y < 0) {
      body.setLinvel({ x: lin.x * 0.94, y: 0.04, z: lin.z * 0.94 }, true);
    }
    // Damp pitch/roll angular velocity so wall/building impact never drives front tires under earth
    if (Math.abs(ang.x) > 0.35 || Math.abs(ang.z) > 0.35) {
      body.setAngvel({ x: ang.x * 0.35, y: ang.y * 0.85, z: ang.z * 0.35 }, true);
    }
  } else if (lin.y > maxUpwardSpeed || lin.y < -32) {
    body.setLinvel(
      {
        x: lin.x,
        y: clamp(lin.y, -32, maxUpwardSpeed),
        z: lin.z,
      },
      true
    );
  }
}

export interface VehiclePairCollisionInput {
  x1: number;
  y1: number;
  z1: number;
  vx1: number;
  vz1: number;
  heading1: number;
  mass1: number;
  width1: number;
  length1: number;
  x2: number;
  y2: number;
  z2: number;
  vx2: number;
  vz2: number;
  heading2: number;
  mass2: number;
  width2: number;
  length2: number;
}

export interface VehiclePairCollisionOutcome {
  nx: number;
  nz: number;
  penetration: number;
  push1X: number;
  push1Z: number;
  push2X: number;
  push2Z: number;
  nextVx1: number;
  nextVz1: number;
  nextVx2: number;
  nextVz2: number;
  yawDelta1: number;
  closingSpeedKmh: number;
}

/**
 * Pure 2D multi-circle rigid-body vehicle collision solver.
 * Produces weight-proportional horizontal bounce, positional separation, and PIT yaw spin
 * with strictly zero vertical (±Y) launch or ground-crush impulse.
 */
export function solveVehiclePairCollision(
  p: VehiclePairCollisionInput
): VehiclePairCollisionOutcome | null {
  if (Math.abs(p.y1 - p.y2) > 2.35) return null;

  const r1 = p.width1 * 0.46;
  const r2 = p.width2 * 0.46;
  const minDist = r1 + r2;
  const maxCheckSq = (p.length1 * 0.55 + p.length2 * 0.55 + minDist) ** 2;
  const cdx = p.x1 - p.x2;
  const cdz = p.z1 - p.z2;
  if (cdx * cdx + cdz * cdz > maxCheckSq) return null;

  const f1x = Math.sin(p.heading1);
  const f1z = Math.cos(p.heading1);
  const f2x = Math.sin(p.heading2);
  const f2z = Math.cos(p.heading2);
  const offsets = [-0.31, 0, 0.31];

  let bestPen = 0;
  let bestNx = 0;
  let bestNz = 0;
  let contactOffset1X = 0;
  let contactOffset1Z = 0;

  for (let i = 0; i < 3; i++) {
    const o1 = offsets[i] * p.length1;
    const c1x = p.x1 + f1x * o1;
    const c1z = p.z1 + f1z * o1;

    for (let j = 0; j < 3; j++) {
      const o2 = offsets[j] * p.length2;
      const c2x = p.x2 + f2x * o2;
      const c2z = p.z2 + f2z * o2;

      const dx = c1x - c2x;
      const dz = c1z - c2z;
      const distSq = dx * dx + dz * dz;
      if (distSq >= minDist * minDist) continue;

      const dist = Math.sqrt(distSq);
      const pen = minDist - dist;
      if (pen > bestPen) {
        bestPen = pen;
        if (dist > 1e-4) {
          bestNx = dx / dist;
          bestNz = dz / dist;
        } else {
          const cLen = Math.hypot(cdx, cdz) || 1;
          bestNx = cdx / cLen;
          bestNz = cdz / cLen;
        }
        contactOffset1X = c1x - p.x1;
        contactOffset1Z = c1z - p.z1;
      }
    }
  }

  if (bestPen <= 0.002) return null;

  const invM1 = 1 / Math.max(400, p.mass1);
  const invM2 = 1 / Math.max(400, p.mass2);
  const totalInv = invM1 + invM2;
  const sep1 = bestPen * (invM1 / totalInv) * 1.03;
  const sep2 = bestPen * (invM2 / totalInv) * 1.03;

  const rvx = p.vx1 - p.vx2;
  const rvz = p.vz1 - p.vz2;
  const vRelN = rvx * bestNx + rvz * bestNz;

  let nextVx1 = p.vx1;
  let nextVz1 = p.vz1;
  let nextVx2 = p.vx2;
  let nextVz2 = p.vz2;
  let yawDelta1 = 0;

  if (vRelN < 0) {
    const restitution = 0.34;
    const rawImpulse = (-(1 + restitution) * vRelN) / totalInv;
    const maxImpulse = 26 * p.mass1;
    const j = Math.min(rawImpulse, maxImpulse);

    nextVx1 += j * invM1 * bestNx;
    nextVz1 += j * invM1 * bestNz;
    nextVx2 -= j * invM2 * bestNx;
    nextVz2 -= j * invM2 * bestNz;

    // Gentle PIT-style yaw nudge scaled cleanly by contact lever arm
    const torqueY = contactOffset1Z * bestNx - contactOffset1X * bestNz;
    yawDelta1 = clamp((torqueY * j * invM1) * 0.08, -1.6, 1.6);
  }

  return {
    nx: bestNx,
    nz: bestNz,
    penetration: bestPen,
    push1X: bestNx * sep1,
    push1Z: bestNz * sep1,
    push2X: -bestNx * sep2,
    push2Z: -bestNz * sep2,
    nextVx1,
    nextVz1,
    nextVx2,
    nextVz2,
    yawDelta1,
    closingSpeedKmh: Math.round(Math.abs(Math.min(0, vRelN)) * 3.6),
  };
}
