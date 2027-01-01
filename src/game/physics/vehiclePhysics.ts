import { createAbsState, solveAbs, type AbsState } from './abs';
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

// Reusable scratch math objects (zero GC churn in 60Hz physics step)
const _quat = new THREE.Quaternion();
const _up = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _wheelPos = new THREE.Vector3();
const _uprightQuat = new THREE.Quaternion();
const _yAxis = new THREE.Vector3(0, 1, 0);

const GEAR_RATIOS = [0, 3.25, 2.15, 1.56, 1.21, 0.97, 0.81] as const;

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

  const scale = clamp(topSpeedKmh / 245, 0.65, 1.15);
  let gearIdx = 1;
  const bounds = [0, 42, 82, 126, 172, 218, 285];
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
    1450 + ratio * 6550 + (Math.abs(throttle) > 0.2 ? 420 : 0),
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
 * Asymmetric bump/rebound Hooke's law wheel suspension solver.
 * Softer bump absorbs curbs/ramps smoothly; firmer rebound prevents pogoing.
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
  reboundDamping?: number;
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
    reboundDamping = damping * 1.45,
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

  const activeDamping = compressionVel >= 0 ? damping : reboundDamping;
  const rawForce = stiffness * compression + activeDamping * compressionVel;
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

// Convert catalog tuning values to road acceleration in m/s².
const BRAKE_SCALE = 0.42;
const DRIVE_SCALE = 0.34;

/** Slow turn-in at speed, while retaining fast countersteer and self-centering. */
export function smoothSteering(current: number, target: number, speed: number, dt: number) {
  const releasing = Math.abs(target) < Math.abs(current) || target * current < 0;
  const rate = releasing ? 24 : 19 - 10 * clamp(Math.abs(speed) / 55, 0, 1);
  return current + (target - current) * (1 - Math.exp(-rate * dt));
}

/**
 * Fixed-step vehicle dynamics solver with slip-angle lateral tire curve,
 * load-transfer cornering, gear-weighted torque, and speed-sensitive steering.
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
  wheelRadius?: number;
  absDecel?: number;
  wheelbase?: number;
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
    wheelRadius = 0.36,
  } = params;

  const topSpeedMs = stats.topSpeedKmh / 3.6;
  const hardCeilingMs = 285 / 3.6;
  const baseGrip = getSurfaceGripMultiplier(surface, stats.offroadGrip);
  const weatherGrip = isRaining && (surface === 'asphalt' || surface === 'concrete' || surface === 'wood') ? 0.8 : 1.0;
  const gripMult = baseGrip * weatherGrip;
  const braking = stats.braking * BRAKE_SCALE * Math.min(1, gripMult);
  const absDecel = params.absDecel;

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

  const trans = computeTransmission(forwardSpeed, stats.topSpeedKmh, input.throttle);
  const gearNum = Number(trans.gear);
  const gearTorqueBonus =
    Number.isFinite(gearNum) && gearNum >= 1 && gearNum <= 6
      ? 0.72 + (GEAR_RATIOS[gearNum] / GEAR_RATIOS[1]) * 0.42
      : 1.0;

  let forwardAccel = 0;

  if (grounded) {
    if (input.handbrake) {
      const stopRate = Math.abs(forwardSpeed) / Math.max(dt, 1e-6);
      // Hold the parked car against residual suspension and slope motion.
      forwardAccel = -Math.sign(forwardSpeed) *
        (Math.abs(forwardSpeed) < 0.4 ? stopRate : Math.min(braking * 0.72, stopRate));
    } else if (input.throttle > 0.05) {
      if (forwardSpeed < -1.0) {
        forwardAccel = braking * 1.2 * input.throttle;
      } else {
        const speedRatio = clamp(forwardSpeed / effectiveMaxSpeed, 0, 1.1);
        const torqueCurve = Math.max(0.32, 1 - Math.pow(speedRatio, 2.3));
        forwardAccel =
          input.throttle *
          stats.acceleration * (canUseNitro ? 0.56 : DRIVE_SCALE) *
          torqueCurve *
          gearTorqueBonus *
          nitroMult *
          Math.min(1.06, gripMult + 0.25);
      }
    } else if (input.throttle < -0.05) {
      if (forwardSpeed > 1.2) {
        forwardAccel = -(absDecel ?? braking * Math.abs(input.throttle));
      } else {
        const revRatio = clamp(Math.abs(forwardSpeed) / 24, 0, 1);
        forwardAccel = input.throttle * stats.acceleration * DRIVE_SCALE * 0.58 * (1 - revRatio) * Math.min(1, gripMult);
      }
    } else {
      forwardAccel = Math.abs(forwardSpeed) < 1.15 ? -forwardSpeed * 6.5 : -forwardSpeed * 0.18;
    }

    if (forwardSpeed > effectiveMaxSpeed) {
      forwardAccel -= (forwardSpeed - effectiveMaxSpeed) * 4.5;
    }
  } else {
    forwardAccel = -forwardSpeed * 0.06;
  }

  const absFwd = Math.abs(forwardSpeed);
  const slipAngle = Math.atan2(Math.abs(lateralSpeed), Math.max(2.5, absFwd));
  const peakSlipRad = 0.19;
  const slipFalloff =
    slipAngle <= peakSlipRad
      ? 1.0
      : Math.max(0.42, 1.0 - (slipAngle - peakSlipRad) * 0.85);

  const driftSlip = input.handbrake
    ? 0.24 * stats.driftFactor
    : surface === 'ice'
      ? 0.42
      : 1.0;
  const baseLateralGrip = 9.2 * stats.handling * gripMult * driftSlip * slipFalloff;
  // Combined tire demand. Heavy braking leaves less capacity for cornering.
  // Keep the arcade handling scale while bounding recovery after impacts.
  const traction = 18 * stats.handling * gripMult;
  const demand = clamp(Math.abs(forwardAccel) / Math.max(traction, 0.1), 0, 0.92);
  const lateralLimit = traction * Math.sqrt(1 - demand * demand) *
    (input.handbrake ? 0.52 : 1);
  const lateralForce = grounded
    ? clamp(-lateralSpeed * baseLateralGrip, -lateralLimit, lateralLimit)
    : 0;

  // Bicycle model at parking speed, blending into a traction-limited turn.
  const wheelbase = params.wheelbase ?? 2.7;
  const lock = clamp(input.steer * sensitivity, -1, 1) * 0.56;
  const geometricYaw = absFwd * Math.tan(lock) / wheelbase;
  const maxYaw = Math.min(2.2, traction / Math.max(1, absFwd));
  const steering = clamp(lock / 0.56, -1, 1);
  const driftBoost = input.handbrake ? 1.65 : 1;
  const yawRate = grounded
    ? Math.sign(forwardSpeed) * driftBoost * Math.sign(steering) * Math.min(Math.abs(geometricYaw), Math.abs(steering) * maxYaw)
    : input.steer * 0.35;

  const isDrifting =
    grounded &&
    absFwd > 9 &&
    (Math.abs(lateralSpeed) > 3.8 || (input.handbrake && Math.abs(input.steer) > 0.2));

  const pitchVisual = clamp(-forwardAccel * 0.0022, -0.052, 0.052);
  const rollVisual = clamp(
    -lateralSpeed * 0.008 - input.steer * clamp(absFwd / 28, 0, 1) * 0.038,
    -0.085,
    0.085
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
    wheelSpinDelta: (forwardSpeed / Math.max(0.22, wheelRadius)) * dt,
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
  abs?: AbsState;
}

function isBridgeDeckActive(
  posY: number,
  terrainY: number,
  surfaceInfo: ReturnType<typeof getDriveableSurfaceHeight>
): boolean {
  return (
    Boolean(surfaceInfo.road?.segment.elevated) &&
    posY >= terrainY + 0.4 &&
    posY >= surfaceInfo.height - 2.4 &&
    posY <= surfaceInfo.height + 5.0
  );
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
  // A non-finite position never recovers on its own, so return to the downtown spawn
  if (!Number.isFinite(pos.x + pos.y + pos.z)) {
    body.setTranslation({ x: 0, y: getDriveableSurfaceHeight(0, 42).height + 0.6, z: 42 }, true);
    body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    return;
  }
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

  _quat.set(rot.x, rot.y, rot.z, rot.w);
  _up.set(0, 1, 0).applyQuaternion(_quat).normalize();
  _fwd.set(0, 0, 1).applyQuaternion(_quat).normalize();

  const wheelRadius = def.dimensions.wheelRadius;
  const restLength = stats.suspensionRest;
  const attachY = wheelRadius + restLength * 0.32;
  const maxRayLen = restLength + wheelRadius + 0.1;

  const cornerMass = actualMass * 0.25;
  const targetSag = restLength * 0.5;
  const stiffnessScale = clamp(stats.suspensionStiffness / 42, 0.78, 1.32);
  const stiffness = ((cornerMass * gravity) / targetSag) * stiffnessScale;
  const bumpDamping = 0.78 * 2 * Math.sqrt(stiffness * cornerMass);
  const reboundDamping = 1.18 * 2 * Math.sqrt(stiffness * cornerMass);
  const arbStiffness = stiffness * 0.42;

  const ownCollider = body.numColliders() > 0 ? body.collider(0) : undefined;
  const tw = def.dimensions.trackWidth;
  const wb = def.dimensions.wheelBase;
  const wheelOffsets: Array<[number, number, number]> = [
    [tw, attachY, wb],
    [-tw, attachY, wb],
    [tw, attachY, -wb],
    [-tw, attachY, -wb],
  ];

  let groundedCount = 0;
  const rayDir = { x: -_up.x, y: -_up.y, z: -_up.z };
  const cornerForces = [0, 0, 0, 0];
  const cornerCompressions = [0, 0, 0, 0];
  const cornerGrounded = [false, false, false, false];
  const cornerWorldX = [0, 0, 0, 0];
  const cornerWorldY = [0, 0, 0, 0];
  const cornerWorldZ = [0, 0, 0, 0];

  for (let i = 0; i < 4; i++) {
    const [lx, ly, lz] = wheelOffsets[i];
    _wheelPos.set(lx, ly, lz).applyQuaternion(_quat).add(pos);
    cornerWorldX[i] = _wheelPos.x;
    cornerWorldY[i] = _wheelPos.y;
    cornerWorldZ[i] = _wheelPos.z;

    const ray = new rapier.Ray(
      { x: _wheelPos.x, y: _wheelPos.y, z: _wheelPos.z },
      rayDir
    );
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
      const wTerrY = getTerrainHeight(_wheelPos.x, _wheelPos.z);
      const surf = getDriveableSurfaceHeight(_wheelPos.x, _wheelPos.z);
      const bridgeOnWheel = isBridgeDeckActive(pos.y, wTerrY, surf);
      const roadLift =
        !bridgeOnWheel &&
          surf.road &&
          !surf.road.segment.elevated &&
          surf.road.distance <= surf.road.width * 0.54
          ? 0.075
          : 0.015;
      const smoothFloor = (bridgeOnWheel ? surf.height : wTerrY) + roadLift;
      const distToGround = _wheelPos.y - smoothFloor;

      if (distToGround < 0 && distToGround > -2.2) {
        hitDist = 0.01;
      } else if (!bridgeOnWheel && distToGround >= 0 && distToGround <= maxRayLen) {
        // Prefer smooth analytical height unless a solid prop/ramp collider sits meaningfully higher
        hitDist =
          hitDist !== null && hitDist < distToGround - 0.14
            ? hitDist
            : Math.max(0.01, distToGround);
      } else if (hitDist === null && distToGround >= 0 && distToGround <= maxRayLen) {
        hitDist = Math.max(0.01, distToGround);
      }
    } else if (floorY !== undefined && hitDist === null) {
      const distToFloor = _wheelPos.y - floorY;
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
      damping: bumpDamping,
      reboundDamping,
    });

    simState.prevCompressions[i] = susp.compression;
    simState.wasGrounded[i] = susp.grounded;
    cornerForces[i] = susp.force;
    cornerCompressions[i] = susp.compression;
    cornerGrounded[i] = susp.grounded;

    if (susp.grounded) {
      groundedCount += 1;
      simState.wheelTravel[i] = clamp(susp.compression - targetSag, -0.14, 0.14);
    } else {
      simState.wheelTravel[i] = THREE.MathUtils.lerp(simState.wheelTravel[i], -0.12, 0.2);
    }
  }

  if (cornerGrounded[0] && cornerGrounded[1]) {
    const arbF = (cornerCompressions[0] - cornerCompressions[1]) * arbStiffness;
    cornerForces[0] = Math.max(0, cornerForces[0] + arbF);
    cornerForces[1] = Math.max(0, cornerForces[1] - arbF);
  }
  if (cornerGrounded[2] && cornerGrounded[3]) {
    const arbR = (cornerCompressions[2] - cornerCompressions[3]) * arbStiffness;
    cornerForces[2] = Math.max(0, cornerForces[2] + arbR);
    cornerForces[3] = Math.max(0, cornerForces[3] - arbR);
  }

  const maxCornerForce = cornerMass * gravity * 2.9;
  for (let i = 0; i < 4; i++) {
    if (!cornerGrounded[i]) continue;
    const impulseMag = Math.min(cornerForces[i], maxCornerForce) * dt;
    body.applyImpulseAtPoint(
      { x: _up.x * impulseMag, y: _up.y * impulseMag, z: _up.z * impulseMag },
      { x: cornerWorldX[i], y: cornerWorldY[i], z: cornerWorldZ[i] },
      true
    );
  }

  const surfaceInfo = useTerrainFallback
    ? getDriveableSurfaceHeight(pos.x, pos.z)
    : { height: floorY ?? 0, surface: 'asphalt' as const, road: null };

  const getVisualFloorY = (
    sampleY: number,
    terrY: number,
    surf: ReturnType<typeof getDriveableSurfaceHeight>
  ) => {
    if (isBridgeDeckActive(sampleY, terrY, surf)) return surf.height;
    const roadLift =
      surf.road && !surf.road.segment.elevated && surf.road.distance <= surf.road.width * 0.54
        ? 0.075
        : 0.015;
    return terrY + roadLift;
  };

  let minSafeFloorY: number | undefined = floorY;
  if (useTerrainFallback) {
    const terrainY = getTerrainHeight(pos.x, pos.z);
    minSafeFloorY = getVisualFloorY(pos.y, terrainY, surfaceInfo);
  }

  const curLinX = lin.x;
  let curLinY = lin.y;
  const curLinZ = lin.z;

  let maxPenetration = minSafeFloorY !== undefined ? minSafeFloorY - pos.y : 0;
  const wheelFootprints: Array<[number, number]> = [
    [tw, wb],
    [-tw, wb],
    [tw, -wb],
    [-tw, -wb],
  ];
  for (let wi = 0; wi < 4; wi++) {
    _wheelPos.set(wheelFootprints[wi][0], 0, wheelFootprints[wi][1]).applyQuaternion(_quat).add(pos);
    let cornerFloorY = floorY;
    if (useTerrainFallback) {
      const cTerrainY = getTerrainHeight(_wheelPos.x, _wheelPos.z);
      const cSurf = getDriveableSurfaceHeight(_wheelPos.x, _wheelPos.z);
      cornerFloorY = getVisualFloorY(pos.y, cTerrainY, cSurf);
    }
    if (cornerFloorY !== undefined) {
      maxPenetration = Math.max(maxPenetration, cornerFloorY - _wheelPos.y);
    }
  }

  if (maxPenetration > 0.008) {
    body.setTranslation({ x: pos.x, y: pos.y + maxPenetration + 0.004, z: pos.z }, true);
    if (curLinY < 0) {
      curLinY = 0;
      body.setLinvel({ x: curLinX, y: curLinY, z: curLinZ }, true);
    }
  }

  const horizFwdLen = Math.hypot(_fwd.x, _fwd.z) || 1;
  const fwdX = _fwd.x / horizFwdLen;
  const fwdZ = _fwd.z / horizFwdLen;
  const rightX = -fwdZ;
  const rightZ = fwdX;

  if (_up.y < 0.42) {
    _uprightQuat.setFromAxisAngle(_yAxis, Math.atan2(fwdX, fwdZ));
    _quat.slerp(_uprightQuat, 0.2);
    body.setRotation({ x: _quat.x, y: _quat.y, z: _quat.z, w: _quat.w }, true);
  }

  const forwardSpeed = curLinX * fwdX + curLinZ * fwdZ;
  const lateralSpeed = curLinX * rightX + curLinZ * rightZ;
  simState.forwardSpeed = forwardSpeed;

  // Simulate ABS while braking above walking pace
  let absDecel: number | undefined;
  if (input.throttle < -0.05 && !input.handbrake && forwardSpeed > 3 && groundedCount > 0) {
    const surface = surfaceInfo.surface;
    const wet = isRaining && (surface === 'asphalt' || surface === 'concrete' || surface === 'wood');
    const grip = getSurfaceGripMultiplier(surface, stats.offroadGrip) * (wet ? 0.8 : 1);
    simState.abs ??= createAbsState(forwardSpeed);
    absDecel = solveAbs(
      simState.abs,
      forwardSpeed,
      stats.braking * BRAKE_SCALE * 1.25 * -input.throttle,
      stats.braking * BRAKE_SCALE * Math.min(1, grip) * 1.05,
      cornerForces.map((f, i) => (cornerGrounded[i] ? f : 0)),
      dt
    );
  } else {
    simState.abs = undefined;
  }

  const dynamics = solveVehicleDynamics({
    absDecel,
    wheelbase: 2 * def.dimensions.wheelBase,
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
    wheelRadius,
  });

  simState.nitroAmount = dynamics.nextNitro;
  simState.isDrifting = dynamics.isDrifting;
  simState.isNitroActive = dynamics.isNitroActive;
  simState.wheelSpin += dynamics.wheelSpinDelta;
  simState.pitchVisual = dynamics.pitchVisual;
  simState.rollVisual = dynamics.rollVisual;

  const driveImpX =
    (fwdX * dynamics.forwardAccel + rightX * dynamics.lateralForce) * actualMass * dt;
  const driveImpZ =
    (fwdZ * dynamics.forwardAccel + rightZ * dynamics.lateralForce) * actualMass * dt;
  body.applyImpulse({ x: driveImpX, y: 0, z: driveImpZ }, true);

  // Subtle high-speed grounded aero trim only above 122 km/h (never slams suspension or air jumps)
  if (groundedCount > 0 && Math.abs(forwardSpeed) > 34) {
    const aeroTrim = clamp(((Math.abs(forwardSpeed) - 34) / 45) ** 2, 0, 1) * 1.15;
    body.applyImpulse({ x: 0, y: -aeroTrim * actualMass * dt, z: 0 }, true);
  }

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
    body.setLinvel({ x: nextVel.x * 0.45, y: nextVel.y, z: nextVel.z * 0.45 }, true);
  }

  const nextAngY =
    groundedCount > 0
      ? THREE.MathUtils.lerp(ang.y, dynamics.yawRate, 0.35)
      : ang.y * 0.94 + dynamics.yawRate * 0.04;

  const tiltMag = Math.hypot(_up.x, _up.z);
  const rightingGain = tiltMag > 0.24 ? 3.2 : tiltMag > 0.08 ? 1.15 : 0;
  const nextAngX = clamp(-_up.z * rightingGain + ang.x * 0.88, -2.6, 2.6);
  const nextAngZ = clamp(_up.x * rightingGain + ang.z * 0.88, -2.6, 2.6);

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
    const roadLift =
      !isBridgeDeckActive(pos.y, terrainY, surfaceInfo) &&
        surfaceInfo.road &&
        !surfaceInfo.road.segment.elevated &&
        surfaceInfo.road.distance <= surfaceInfo.road.width * 0.54
        ? 0.075
        : 0.015;
    minSafeFloorY = isBridgeDeckActive(pos.y, terrainY, surfaceInfo)
      ? surfaceInfo.height
      : terrainY + roadLift;
  }

  // Enforce non-penetration across center AND all 4 tire contact points post-step!
  _quat.set(rot.x, rot.y, rot.z, rot.w);
  let maxDeficit = minSafeFloorY !== undefined ? minSafeFloorY - pos.y : 0;
  const corners: Array<[number, number]> = [
    [trackWidth, wheelBase],
    [-trackWidth, wheelBase],
    [trackWidth, -wheelBase],
    [-trackWidth, -wheelBase],
  ];
  for (let i = 0; i < 4; i++) {
    _wheelPos.set(corners[i][0], 0, corners[i][1]).applyQuaternion(_quat).add(pos);
    let cornerFloorY = floorY;
    if (useTerrainFallback) {
      const cTerrain = getTerrainHeight(_wheelPos.x, _wheelPos.z);
      const cSurf = getDriveableSurfaceHeight(_wheelPos.x, _wheelPos.z);
      const bridgeOnWheel = isBridgeDeckActive(pos.y, cTerrain, cSurf);
      const roadLift =
        !bridgeOnWheel &&
          cSurf.road &&
          !cSurf.road.segment.elevated &&
          cSurf.road.distance <= cSurf.road.width * 0.54
          ? 0.075
          : 0.015;
      cornerFloorY = bridgeOnWheel ? cSurf.height : cTerrain + roadLift;
    }
    if (cornerFloorY !== undefined) {
      maxDeficit = Math.max(maxDeficit, cornerFloorY - _wheelPos.y);
    }
  }

  if (maxDeficit > 0.008) {
    body.setTranslation({ x: pos.x, y: pos.y + maxDeficit + 0.004, z: pos.z }, true);
    if (lin.y < 0) {
      body.setLinvel({ x: lin.x, y: 0, z: lin.z }, true);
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
