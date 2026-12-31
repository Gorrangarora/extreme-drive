import { FREE_DRIVE_START } from '../world/worldMap';
import type { RapierRigidBody } from '@react-three/rapier';
import type { BiomeId, SurfaceType } from '../world/worldMap';
import type { ControllerAction } from '../controller/controllerProtocol';

export interface TrafficBlip {
  id: string;
  x: number;
  z: number;
  heading: number;
  isPolice: boolean;
  isEnemy: boolean;
  health: number;
  maxHealth: number;
  color: string;
}

export interface RemoteRacerBlip {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  heading: number;
  speedKmh: number;
  health: number;
  maxHealth: number;
  armor: number;
  maxArmor: number;
  team?: 'red' | 'blue';
  lap: number;
  checkpointIndex: number;
  finished: boolean;
  finishTimeMs?: number;
  vehicleId: string;
  paintColor: string;
  alive: boolean;
}

export interface LockTargetScreenInfo {
  targetId: string | null;
  targetName: string;
  lockProgress: number; // 0..1 (1 = LOCKED)
  locked: boolean;
  screenX: number; // 0..1 normalized viewport
  screenY: number;
  visible: boolean;
  distance: number;
  healthPct: number;
}

export interface LiveTelemetry {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  heading: number; // radians
  speedKmh: number;
  rpm: number; // 800..8500
  gear: string; // 'R' | 'N' | '1'..'6'
  nitro: number; // 0..100
  tyreContact: boolean;
  isDrifting: boolean;
  isNitroActive: boolean;
  steerAngle: number; // -1..1
  biome: BiomeId;
  surface: SurfaceType;
  fps: number;
  destination: {
    x: number;
    z: number;
    label: string;
    routePoints?: Array<{ x: number; z: number }>;
    roadDistanceM?: number;
  } | null;
  trafficBlips: TrafficBlip[];
  remoteEntities: RemoteRacerBlip[];
  lockTarget: LockTargetScreenInfo;
  cameraPitch: number;
  cameraYawOffset: number;
  timeOfDay: number;
  isNight: boolean;
  headlightsOn: boolean;
  hornActive: boolean;
  isFiringMg: boolean;
  lastMissileFiredAt: number;
  lastCrashAt: number;
  lastCrashIntensity: number;
  timeScale: number;
  stuntSlowMoUntil: number;
  crashSlowMoUntil: number;
  crashSlowMoIntensity: number;
  crashImpactSpeedKmh: number;
  lastStuntAt: number;
  stuntAnimType: 'air' | 'flip' | 'donut' | 'drift' | 'ring' | 'speed' | null;
  stuntAnimAt: number;
  stuntCombo: number;
  activeStuntLabel: string | null;
  stuntSubLabel: string | null;
  stuntBonusPending: { label: string; reward: number } | null;
  nearbyGarageName: string | null;
  garageBayState: 'none' | 'opening' | 'inside' | 'exiting';
  pendingBoostImpulse: number;
  playerBody: RapierRigidBody | null;
  playerWidth: number;
  playerLength: number;
  playerMass: number;
  wheelTravel: [number, number, number, number];
  touchInput: {
    throttle: number;
    steer: number;
    handbrake: boolean;
    nitro: boolean;
    firing: boolean;
  };
  remoteController: {
    connected: boolean;
    throttle: number;
    steer: number;
    handbrake: boolean;
    nitro: boolean;
    firing: boolean;
    horn: boolean;
    lastPacketAt: number;
  };
  pendingControllerActions: ControllerAction[];
}

const initialTelemetry = (): LiveTelemetry => ({
  x: FREE_DRIVE_START.x,
  y: 2.18,
  z: FREE_DRIVE_START.z,
  vx: 0,
  vy: 0,
  vz: 0,
  heading: FREE_DRIVE_START.heading,
  speedKmh: 0,
  rpm: 950,
  gear: 'N',
  nitro: 100,
  tyreContact: false,
  isDrifting: false,
  isNitroActive: false,
  steerAngle: 0,
  biome: 'snow',
  surface: 'ice',
  fps: 60,
  destination: null,
  trafficBlips: [],
  remoteEntities: [],
  lockTarget: {
    targetId: null,
    targetName: '',
    lockProgress: 0,
    locked: false,
    screenX: 0.5,
    screenY: 0.5,
    visible: false,
    distance: 0,
    healthPct: 1,
  },
  cameraPitch: 0.22,
  cameraYawOffset: 0,
  timeOfDay: 14.5,
  isNight: false,
  headlightsOn: false,
  hornActive: false,
  isFiringMg: false,
  lastMissileFiredAt: 0,
  lastCrashAt: 0,
  lastCrashIntensity: 0,
  timeScale: 1,
  stuntSlowMoUntil: 0,
  crashSlowMoUntil: 0,
  crashSlowMoIntensity: 0,
  crashImpactSpeedKmh: 0,
  lastStuntAt: 0,
  stuntAnimType: null,
  stuntAnimAt: 0,
  stuntCombo: 0,
  activeStuntLabel: null,
  stuntSubLabel: null,
  stuntBonusPending: null,
  nearbyGarageName: null,
  garageBayState: 'none',
  pendingBoostImpulse: 0,
  playerBody: null,
  playerWidth: 2.0,
  playerLength: 4.5,
  playerMass: 1500,
  wheelTravel: [0, 0, 0, 0],
  touchInput: {
    throttle: 0,
    steer: 0,
    handbrake: false,
    nitro: false,
    firing: false,
  },
  remoteController: {
    connected: false,
    throttle: 0,
    steer: 0,
    handbrake: false,
    nitro: false,
    firing: false,
    horn: false,
    lastPacketAt: 0,
  },
  pendingControllerActions: [],
});

export const liveTelemetry = initialTelemetry();

export function resetTelemetry(online: boolean) {
  // Keep the phone link and the active room across scene mounts.
  const { remoteController, remoteEntities } = liveTelemetry;
  Object.assign(liveTelemetry, initialTelemetry(), {
    remoteController,
    remoteEntities: online ? remoteEntities : [],
  });
}
