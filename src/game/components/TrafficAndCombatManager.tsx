'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import {
  CuboidCollider,
  RigidBody,
  useBeforePhysicsStep,
  type RapierRigidBody,
} from '@react-three/rapier';
import { useGameStore, GRAPHICS_PRESETS } from '../engine/store';
import { submitCombatResultToCloud } from '../engine/cloudSync';
import { liveTelemetry } from '../engine/telemetry';
import {
  applyTrafficCrashImpact,
  createInitialTrafficPool,
  getTrafficMass,
  getTrafficSlotSpec,
  stepTrafficPool,
  type TrafficVehicleState,
} from '../traffic/trafficSystem';
import { solveVehiclePairCollision } from '../physics/vehiclePhysics';
import { combatVFXState, spawnCollisionSparks, spawnExplosion, triggerHighSpeedCrashSlowMo } from './CombatVFX';
import { audioEngine } from '../engine/audio';
import {
  applyCombatDamage,
  findNearbyGarageBay,
  stepWantedEvasion,
  type LockTargetCandidate,
} from '../combat/combatSystem';
import { getArenaById } from '../combat/arenas';
import { VEHICLES } from '../vehicles/catalog';
import { VehicleModel } from './VehicleModel';
import { createCarShadowMaterial } from '../engine/carShadowShader';
import { clamp } from '../world/worldMap';

interface TrafficAndCombatManagerProps {
  targetCandidatesRef: React.MutableRefObject<LockTargetCandidate[]>;
  pickupCooldownsRef: React.MutableRefObject<Record<string, number>>;
  onRemoteHit?: (targetSessionId: string, damage: number) => void;
}

interface ArenaBotState {
  id: string;
  name: string;
  vehicleId: string;
  paintColor: string;
  team?: 'red' | 'blue';
  x: number;
  y: number;
  z: number;
  heading: number;
  speed: number;
  health: number;
  maxHealth: number;
  armor: number;
  maxArmor: number;
  alive: boolean;
  respawnTimer: number;
  fireCooldown: number;
  kills: number;
  deaths: number;
  damageDealt: number;
  wheelSpin: number;
}

const FIXED_DT = 1 / 60;

function CommercialShadowPlane({ w, l }: { w: number; l: number }) {
  const mat = useMemo(() => createCarShadowMaterial(w * 0.5, l * 0.5, false), [w, l]);
  useEffect(() => () => mat.dispose(), [mat]);
  return (
    <mesh position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={11} material={mat}>
      <planeGeometry args={[w * 2.1, l * 1.75]} />
    </mesh>
  );
}

function getTrafficModelId(kind: string, idx: number): string | null {
  switch (kind) {
    case 'compact':
      return ['roadster-red', 'coupe-modern-red', 'buggy-beach-orange', 'car-sierra-red'][idx % 4];
    case 'coupe':
      return [
        'coupe-modern-red',
        'gt-fastback-blue',
        'supercar-wedge-yellow',
        'hypercar-valkyrie-cyan',
        'muscle-hellfire-purple',
      ][idx % 5];
    case 'sedan':
      return idx % 3 === 0 ? 'gt-fastback-blue' : 'car-sierra-red';
    case 'suv':
      return idx % 3 === 0
        ? 'cyber-titan-slate'
        : idx % 2 === 0
          ? 'suv-bronco-blue-offroad'
          : 'jeep-willys-olive';
    case 'jeep':
      return ['jeep-willys-olive', 'sandrail-red', 'buggy-beach-orange', 'suv-bronco-blue-offroad'][
        idx % 4
      ];
    case 'bike':
      return ['bike-hornet-green', 'bike-bullet-black', 'atv-quad-red'][idx % 3];
    case 'police':
      return idx % 3 === 0
        ? 'cyber-titan-slate'
        : idx % 3 === 1
          ? 'car-sierra-red'
          : 'muscle-hellfire-purple';
    default:
      return null;
  }
}

const COMBAT_BOT_VEHICLE_IDS = [
  'cyber-titan-slate',
  'muscle-hellfire-purple',
  'rally-stratos-white',
  'hypercar-valkyrie-cyan',
  'sandrail-red',
  'jeep-willys-olive',
] as const;

export function TrafficAndCombatManager({
  targetCandidatesRef,
  pickupCooldownsRef,
  onRemoteHit,
}: TrafficAndCombatManagerProps) {
  const mode = useGameStore((s) => s.mode);
  const paused = useGameStore((s) => s.paused);
  const graphicsQuality = useGameStore((s) => s.graphicsQuality);
  const selectedArenaId = useGameStore((s) => s.selectedArenaId);
  const combatVariant = useGameStore((s) => s.combatVariant);
  const isMultiplayerCombat = useGameStore((s) => s.isMultiplayerCombat);
  const isMultiplayerRace = useGameStore((s) => s.isMultiplayerRace);
  const multiplayerConnected = useGameStore((s) => s.multiplayerConnected);
  const showRemoteVehicles =
    isMultiplayerCombat || isMultiplayerRace || (mode === 'open_world' && multiplayerConnected);

  const [remoteRoster, setRemoteRoster] = useState<
    Array<{ id: string; vehicleId: string; paintColor: string; team?: 'red' | 'blue' }>
  >([]);
  const lastRosterSigRef = useRef('');

  const preset = GRAPHICS_PRESETS[graphicsQuality];
  const trafficPoolRef = useRef<TrafficVehicleState[]>([]);
  const trafficBodiesRef = useRef<Array<RapierRigidBody | null>>([]);
  const trafficVisualsRef = useRef<Array<THREE.Group | null>>([]);
  const policeBarFlashRef = useRef(0);
  const simTimeRef = useRef(0);
  const hitCooldownsRef = useRef<Record<string, number>>({});
  const evadeTimerRef = useRef(0);
  const garageCooldownRef = useRef(0);
  const lastEvadePctSyncRef = useRef(-1);

  const botsRef = useRef<ArenaBotState[]>([]);
  const botBodiesRef = useRef<Array<RapierRigidBody | null>>([]);
  const botHealthFillRefs = useRef<Array<THREE.Mesh | null>>([]);
  const remoteGroupRef = useRef<THREE.Group>(null);

  const tmpQuat = useRef(new THREE.Quaternion());
  const tmpAxis = useRef(new THREE.Vector3(0, 1, 0));
  const tmpRemotePos = useRef(new THREE.Vector3());

  useEffect(() => {
    if (mode === 'open_world') {
      trafficPoolRef.current = createInitialTrafficPool(preset.trafficCount);
    } else {
      trafficPoolRef.current = [];
    }
  }, [mode, preset.trafficCount]);

  useEffect(() => {
    if (mode !== 'combat' || isMultiplayerCombat) {
      botsRef.current = [];
      return;
    }
    const arena = getArenaById(selectedArenaId);
    const botNames = ['Viper [AI]', 'Kraken [AI]', 'Reaper [AI]', 'Havoc [AI]', 'Specter [AI]'];
    const bots: ArenaBotState[] = botNames.map((name, idx) => {
      const sp = arena.spawnPoints[(idx + 1) % arena.spawnPoints.length];
      const botVehId = COMBAT_BOT_VEHICLE_IDS[idx % COMBAT_BOT_VEHICLE_IDS.length];
      const veh = VEHICLES.find((v) => v.id === botVehId) ?? VEHICLES[0];
      const team: 'red' | 'blue' | undefined =
        combatVariant === 'team' ? (idx % 2 === 0 ? 'red' : 'blue') : undefined;
      return {
        id: `arena-bot-${idx}`,
        name,
        vehicleId: veh.id,
        paintColor: team === 'red' ? '#b91c1c' : team === 'blue' ? '#1d4ed8' : veh.defaultColor,
        team,
        x: sp.x,
        y: 0.25,
        z: sp.z,
        heading: sp.heading,
        speed: 14,
        health: 120,
        maxHealth: 120,
        armor: 60,
        maxArmor: 60,
        alive: true,
        respawnTimer: 0,
        fireCooldown: 1 + idx * 0.3,
        kills: 0,
        deaths: 0,
        damageDealt: 0,
        wheelSpin: 0,
      };
    });
    botsRef.current = bots;
  }, [mode, selectedArenaId, combatVariant, isMultiplayerCombat]);

  const combatTimerRef = useRef(180);
  const countdownTimerRef = useRef(3.2);
  useEffect(() => {
    combatTimerRef.current = 180;
    countdownTimerRef.current = 3.2;
  }, [mode, selectedArenaId, combatVariant]);

  const botVisualDescriptors = useMemo(
    () => [
      { id: 'arena-bot-0', vehicleId: COMBAT_BOT_VEHICLE_IDS[0], color: '#b91c1c' },
      { id: 'arena-bot-1', vehicleId: COMBAT_BOT_VEHICLE_IDS[1], color: '#1d4ed8' },
      { id: 'arena-bot-2', vehicleId: COMBAT_BOT_VEHICLE_IDS[2], color: '#ca8a04' },
      { id: 'arena-bot-3', vehicleId: COMBAT_BOT_VEHICLE_IDS[3], color: '#15803d' },
      { id: 'arena-bot-4', vehicleId: COMBAT_BOT_VEHICLE_IDS[4], color: '#c2410c' },
    ],
    []
  );

  // Sync kinematic Rapier colliders cleanly on fixed 60Hz physics step!
  useBeforePhysicsStep(() => {
    if (paused) return;
    const store = useGameStore.getState();
    const timeScale = Math.max(0.22, Math.min(1, liveTelemetry.timeScale));
    const scaledDt = FIXED_DT * timeScale;

    if (mode === 'open_world') {
      simTimeRef.current += scaledDt;
      const pool = trafficPoolRef.current;
      stepTrafficPool(
        pool,
        scaledDt,
        liveTelemetry.x,
        liveTelemetry.z,
        store.wantedLevel,
        simTimeRef.current
      );

      for (const k of Object.keys(hitCooldownsRef.current)) {
        hitCooldownsRef.current[k] = Math.max(0, hitCooldownsRef.current[k] - scaledDt);
      }

      const playerBody = liveTelemetry.playerBody;
      let pPos = playerBody ? playerBody.translation() : null;
      let pLin = playerBody ? playerBody.linvel() : null;
      let pAng = playerBody ? playerBody.angvel() : null;
      const pHeading = liveTelemetry.heading;
      const pMass = playerBody ? playerBody.mass() : liveTelemetry.playerMass;

      for (let i = 0; i < pool.length; i++) {
        const v = pool[i];
        const rb = trafficBodiesRef.current[i];
        if (!rb) continue;

        const dist = Math.hypot(v.x - liveTelemetry.x, v.z - liveTelemetry.z);
        if (!v.alive || dist > 520) {
          rb.setNextKinematicTranslation({ x: 0, y: -300, z: 0 });
          continue;
        }

        // Pure 2D horizontal Newtonian collision vs PlayerCar (never lifts/crushes vertically!)
        if (playerBody && pPos && pLin && pAng && dist < 11) {
          const spec = getTrafficSlotSpec(i);
          const vx2 = v.stunTimer > 0 ? v.knockVx : Math.sin(v.heading) * v.speed;
          const vz2 = v.stunTimer > 0 ? v.knockVz : Math.cos(v.heading) * v.speed;
          const hit = solveVehiclePairCollision({
            x1: pPos.x,
            y1: pPos.y,
            z1: pPos.z,
            vx1: pLin.x,
            vz1: pLin.z,
            heading1: pHeading,
            mass1: pMass,
            width1: liveTelemetry.playerWidth,
            length1: liveTelemetry.playerLength,
            x2: v.x,
            y2: v.y,
            z2: v.z,
            vx2,
            vz2,
            heading2: v.heading,
            mass2: getTrafficMass(spec.kind),
            width2: spec.w,
            length2: spec.l,
          });

          if (hit) {
            pPos = { x: pPos.x + hit.push1X, y: pPos.y, z: pPos.z + hit.push1Z };
            pLin = { x: hit.nextVx1, y: pLin.y, z: hit.nextVz1 };
            pAng = { x: pAng.x, y: pAng.y + hit.yawDelta1, z: pAng.z };
            playerBody.setTranslation(pPos, true);
            playerBody.setLinvel(pLin, true);
            playerBody.setAngvel(pAng, true);

            v.x += hit.push2X;
            v.z += hit.push2Z;

            if ((hitCooldownsRef.current[v.id] ?? 0) <= 0) {
              hitCooldownsRef.current[v.id] = 0.28;
              const impactKmh = Math.max(hit.closingSpeedKmh, 28);
              applyTrafficCrashImpact(v, hit.nextVx2 - vx2, hit.nextVz2 - vz2, impactKmh);
              v.knockVx = hit.nextVx2;
              v.knockVz = hit.nextVz2;
              spawnCollisionSparks(v.x, v.y + 0.8, v.z, 10);
              audioEngine.playImpact(clamp(impactKmh / 110, 0.25, 0.95));
              if (!v.alive) {
                spawnExplosion(v.x, v.y + 1, v.z, 1.5);
                audioEngine.playExplosion();
              }
              if (impactKmh > 35) {
                liveTelemetry.lastCrashAt = performance.now();
                liveTelemetry.lastCrashIntensity = clamp(impactKmh / 120, 0.3, 1.0);
                if (liveTelemetry.speedKmh > 100 && impactKmh > 48) {
                  triggerHighSpeedCrashSlowMo(
                    liveTelemetry.x,
                    liveTelemetry.y,
                    liveTelemetry.z,
                    Math.max(liveTelemetry.speedKmh, impactKmh),
                    clamp(impactKmh / 115, 0.7, 1.0)
                  );
                }
              }
              if (impactKmh > 42) {
                const out = applyCombatDamage(store.armor, store.health, impactKmh * 0.12);
                store.setCombatVitals({
                  armor: out.nextArmor,
                  health: out.nextHealth,
                  wantedLevel: v.kind === 'police' ? Math.min(5, store.wantedLevel + 1) : store.wantedLevel,
                });
              }
            }
          }
        }

        rb.setNextKinematicTranslation({ x: v.x, y: v.y, z: v.z });
        tmpQuat.current.setFromAxisAngle(tmpAxis.current, v.heading);
        rb.setNextKinematicRotation({
          x: tmpQuat.current.x,
          y: tmpQuat.current.y,
          z: tmpQuat.current.z,
          w: tmpQuat.current.w,
        });
      }
    }

    if (mode === 'combat' && !isMultiplayerCombat && store.combatStatus === 'active') {
      const playerBody = liveTelemetry.playerBody;
      let pPos = playerBody ? playerBody.translation() : null;
      let pLin = playerBody ? playerBody.linvel() : null;
      let pAng = playerBody ? playerBody.angvel() : null;
      const pMass = playerBody ? playerBody.mass() : liveTelemetry.playerMass;

      const bots = botsRef.current;
      for (let i = 0; i < bots.length; i++) {
        const b = bots[i];
        const rb = botBodiesRef.current[i];
        if (!rb) continue;
        if (!b.alive) {
          rb.setNextKinematicTranslation({ x: 0, y: -300, z: 0 });
          continue;
        }
        if (playerBody && pPos && pLin && pAng) {
          const hit = solveVehiclePairCollision({
            x1: pPos.x,
            y1: pPos.y,
            z1: pPos.z,
            vx1: pLin.x,
            vz1: pLin.z,
            heading1: liveTelemetry.heading,
            mass1: pMass,
            width1: liveTelemetry.playerWidth,
            length1: liveTelemetry.playerLength,
            x2: b.x,
            y2: b.y,
            z2: b.z,
            vx2: Math.sin(b.heading) * b.speed,
            vz2: Math.cos(b.heading) * b.speed,
            heading2: b.heading,
            mass2: 1850,
            width2: 2.1,
            length2: 4.6,
          });
          if (hit) {
            const impactDeltaVKmh = Math.hypot(hit.nextVx1 - pLin.x, hit.nextVz1 - pLin.z) * 3.6;
            const impactSpeedKmh = Math.max(liveTelemetry.speedKmh, Math.hypot(pLin.x, pLin.z) * 3.6);
            pPos = { x: pPos.x + hit.push1X, y: pPos.y, z: pPos.z + hit.push1Z };
            pLin = { x: hit.nextVx1, y: pLin.y, z: hit.nextVz1 };
            pAng = { x: pAng.x, y: pAng.y + hit.yawDelta1, z: pAng.z };
            playerBody.setTranslation(pPos, true);
            playerBody.setLinvel(pLin, true);
            playerBody.setAngvel(pAng, true);
            b.x += hit.push2X;
            b.z += hit.push2Z;
            if (impactSpeedKmh > 100 && impactDeltaVKmh > 30) {
              triggerHighSpeedCrashSlowMo(
                pPos.x,
                pPos.y,
                pPos.z,
                impactSpeedKmh,
                clamp(impactDeltaVKmh / 90, 0.65, 1.0)
              );
            }
          }
        }
        rb.setNextKinematicTranslation({ x: b.x, y: b.y, z: b.z });
        tmpQuat.current.setFromAxisAngle(tmpAxis.current, b.heading);
        rb.setNextKinematicRotation({
          x: tmpQuat.current.x,
          y: tmpQuat.current.y,
          z: tmpQuat.current.z,
          w: tmpQuat.current.w,
        });
      }
    }
  });

  useFrame((state, delta) => {
    if (paused) return;
    const timeScale = Math.max(0.22, Math.min(1, liveTelemetry.timeScale));
    const dt = clamp(delta, 0.001, 0.05) * timeScale;
    const store = useGameStore.getState();

    policeBarFlashRef.current += dt * 10;

    // 1. OPEN WORLD TRAFFIC VISUALS, SIRENS & TELEMETRY
    if (mode === 'open_world') {
      const pool = trafficPoolRef.current;

      liveTelemetry.trafficBlips = pool
        .filter((v) => v.alive)
        .map((v) => ({
          id: v.id,
          x: v.x,
          z: v.z,
          heading: v.heading,
          isPolice: v.kind === 'police',
          isEnemy: v.chasingPlayer,
          health: v.health,
          maxHealth: v.maxHealth,
          color: v.color,
        }));

      for (let i = 0; i < pool.length; i++) {
        const v = pool[i];
        const vis = trafficVisualsRef.current[i];
        if (!vis) continue;
        const dist = Math.hypot(v.x - liveTelemetry.x, v.z - liveTelemetry.z);
        vis.visible = v.alive && dist <= 520;
        if (!vis.visible) continue;

        const brakeObj = vis.getObjectByName('traffic_brakelights') as THREE.Mesh | undefined;
        if (brakeObj) {
          const mat = brakeObj.material as THREE.MeshBasicMaterial;
          mat.color.set(v.braking ? '#ff1f1f' : '#7f1d1d');
        }

        if (v.kind === 'police') {
          const barGroup = vis.getObjectByName('police_lightbar');
          if (barGroup && barGroup.children.length === 2) {
            const flash = Math.floor(policeBarFlashRef.current) % 2 === 0;
            ((barGroup.children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial).color.set(
              flash ? '#ef4444' : '#3b82f6'
            );
            ((barGroup.children[1] as THREE.Mesh).material as THREE.MeshBasicMaterial).color.set(
              flash ? '#3b82f6' : '#ef4444'
            );
          }
        }

        if (v.chasingPlayer && dist < 4.5 && store.respawnTimerSec <= 0) {
          const dmgOut = applyCombatDamage(store.armor, store.health, 18 * dt);
          store.setCombatVitals({ armor: dmgOut.nextArmor, health: dmgOut.nextHealth });
        }
      }

      const targets: LockTargetCandidate[] = pool
        .filter((v) => v.alive)
        .map((v) => ({
          id: v.id,
          name:
            v.kind === 'police'
              ? 'Police Interceptor'
              : v.kind === 'bus'
                ? 'City Transit Bus'
                : v.kind === 'truck'
                  ? 'Cargo Semi Truck'
                  : v.kind === 'delivery'
                    ? 'Delivery Van'
                    : v.kind === 'suv'
                      ? 'Urban SUV'
                      : v.kind === 'jeep'
                        ? 'Off-Road Bronco'
                        : v.kind === 'bike'
                          ? 'Street Motorcycle'
                          : v.kind === 'coupe'
                            ? 'Sports Coupe'
                            : 'Passenger Sedan',
          x: v.x,
          y: v.y + 0.5,
          z: v.z,
          health: v.health,
          maxHealth: v.maxHealth,
        }));
      targetCandidatesRef.current = targets;

      // Roadside Garage Bay Proximity (shutter opens cleanly on approach; drives inside & closes to repair/modify)
      garageCooldownRef.current = Math.max(0, garageCooldownRef.current - dt);
      const garageBay =
        store.respawnTimerSec <= 0 ? findNearbyGarageBay(liveTelemetry.x, liveTelemetry.z) : null;
      liveTelemetry.nearbyGarageName = garageBay ? garageBay.name : null;
      liveTelemetry.garageBayState = garageBay ? 'inside' : 'none';
      if (
        garageBay &&
        (store.wantedLevel > 0 ||
          (garageCooldownRef.current <= 0 &&
            (store.health < store.maxHealth || store.armor < store.maxArmor)))
      ) {
        garageCooldownRef.current = 6;
        evadeTimerRef.current = 0;
        lastEvadePctSyncRef.current = 0;
        for (const tv of pool) tv.chasingPlayer = false;
        store.setCombatVitals({
          health: store.maxHealth,
          armor: store.maxArmor,
          wantedLevel: 0,
          wantedEvadePct: 0,
        });
        audioEngine.playPickup();
        store.pushKillFeed(`${garageBay.name}: Shutter Closed • Repaired & Heat Cleared! Press [G] to Modify`, 'emerald');
      } else if (store.wantedLevel > 0) {
        let minPoliceDist = Infinity;
        for (const tv of pool) {
          if (tv.alive && tv.kind === 'police') {
            const pd = Math.hypot(tv.x - liveTelemetry.x, tv.z - liveTelemetry.z);
            if (pd < minPoliceDist) minPoliceDist = pd;
          }
        }
        const ev = stepWantedEvasion(store.wantedLevel, evadeTimerRef.current, minPoliceDist, dt);
        evadeTimerRef.current = ev.nextTimer;
        if (ev.cleared) {
          for (const tv of pool) tv.chasingPlayer = false;
          store.setCombatVitals({ wantedLevel: 0, wantedEvadePct: 0 });
          lastEvadePctSyncRef.current = 0;
          store.pushKillFeed('Police Pursuit Evaded — Wanted Level Cleared!', 'cyan');
        } else if (Math.abs(ev.evadePct - lastEvadePctSyncRef.current) >= 4) {
          lastEvadePctSyncRef.current = ev.evadePct;
          store.setCombatVitals({ wantedEvadePct: ev.evadePct });
        }
      } else {
        evadeTimerRef.current = 0;
      }
    }

    // 2. COMBAT ARENA PICKUPS & OFFLINE BOTS
    if (mode === 'combat') {
      const arena = getArenaById(selectedArenaId);

      for (const p of arena.pickups) {
        const cd = pickupCooldownsRef.current[p.id] ?? 0;
        if (cd > 0) {
          pickupCooldownsRef.current[p.id] = Math.max(0, cd - dt);
        } else if (
          Math.hypot(liveTelemetry.x - p.x, liveTelemetry.z - p.z) < 4.5 &&
          store.respawnTimerSec <= 0
        ) {
          pickupCooldownsRef.current[p.id] = 14;
          if (p.kind === 'missiles') {
            store.setCombatVitals({ armor: Math.min(store.maxArmor, store.armor + 15) });
            store.pushKillFeed('Missile Pod Overcharged (+Armor)', 'amber');
          } else if (p.kind === 'ammo') {
            store.setCombatVitals({ armor: Math.min(store.maxArmor, store.armor + 10) });
            store.pushKillFeed('Heavy MG Overcharge Ready (∞ Ammo)', 'amber');
          } else if (p.kind === 'mines') {
            store.setCombatVitals({ armor: Math.min(store.maxArmor, store.armor + 10) });
            store.pushKillFeed('Cluster Mine Rack Primed (∞ Ammo)', 'cyan');
          } else if (p.kind === 'repair') {
            store.setCombatVitals({ health: store.maxHealth, armor: store.maxArmor });
            store.pushKillFeed('Armor & Hull Repaired', 'emerald');
          } else if (p.kind === 'overdrive') {
            store.setCombatVitals({
              health: store.maxHealth,
              armor: store.maxArmor,
            });
            store.pushKillFeed('OVERDRIVE OVERCHARGE ACTIVATED!', 'cyan');
          }
          audioEngine.playCountdownBeep(true);
        }
      }

      // Smash-Kart Boost Pads in Arena
      for (const bp of arena.boostPads) {
        const bcd = pickupCooldownsRef.current[bp.id] ?? 0;
        if (bcd > 0) {
          pickupCooldownsRef.current[bp.id] = Math.max(0, bcd - dt);
        } else if (
          Math.hypot(liveTelemetry.x - bp.x, liveTelemetry.z - bp.z) < 5.5 &&
          store.respawnTimerSec <= 0
        ) {
          pickupCooldownsRef.current[bp.id] = 2.0;
          liveTelemetry.pendingBoostImpulse = 26;
          audioEngine.playNitro(1);
          store.pushKillFeed('TURBO BOOST PAD!', 'cyan');
        }
      }

      if (!isMultiplayerCombat) {
        if (store.combatStatus === 'countdown') {
          countdownTimerRef.current -= dt;
          if (countdownTimerRef.current <= 0) {
            store.setCombatArenaState({ combatStatus: 'active' });
            audioEngine.playCountdownBeep(true);
          }
        } else if (store.combatStatus === 'active') {
          combatTimerRef.current = Math.max(0, combatTimerRef.current - dt);
          if (Math.floor(combatTimerRef.current) !== store.combatTimeRemainingSec) {
            store.setCombatArenaState({
              combatTimeRemainingSec: Math.ceil(combatTimerRef.current),
            });
          }

          const bots = botsRef.current;
          for (let i = 0; i < bots.length; i++) {
            const b = bots[i];
            if (!b.alive) {
              if (combatVariant !== 'last_car_standing') {
                b.respawnTimer -= dt;
                if (b.respawnTimer <= 0) {
                  const sp =
                    arena.spawnPoints[Math.floor(Math.random() * arena.spawnPoints.length)];
                  b.x = sp.x;
                  b.y = 0.25;
                  b.z = sp.z;
                  b.health = b.maxHealth;
                  b.armor = b.maxArmor;
                  b.alive = true;
                }
              }
              continue;
            }

            const isPlayerEnemy = combatVariant !== 'team' || b.team !== 'blue';
            let targetX = liveTelemetry.x;
            let targetZ = liveTelemetry.z;
            let bestDist =
              isPlayerEnemy && store.respawnTimerSec <= 0
                ? Math.hypot(targetX - b.x, targetZ - b.z)
                : Infinity;

            for (const other of bots) {
              if (other.id === b.id || !other.alive) continue;
              if (combatVariant === 'team' && other.team === b.team) continue;
              const d = Math.hypot(other.x - b.x, other.z - b.z);
              if (d < bestDist) {
                bestDist = d;
                targetX = other.x;
                targetZ = other.z;
              }
            }

            const desiredAngle = Math.atan2(targetX - b.x, targetZ - b.z);
            let diff = desiredAngle - b.heading;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            b.heading += clamp(diff, -2.1 * dt, 2.1 * dt);

            const targetSpd = bestDist > 26 ? 26 : 16;
            b.speed += clamp(targetSpd - b.speed, -15 * dt, 15 * dt);
            b.x += Math.sin(b.heading) * b.speed * dt;
            b.z += Math.cos(b.heading) * b.speed * dt;
            b.wheelSpin += (b.speed / 0.4) * dt;

            const r = Math.hypot(b.x, b.z);
            if (r > arena.radius - 10) {
              const s = (arena.radius - 10) / r;
              b.x *= s;
              b.z *= s;
              b.heading += Math.PI * 0.65;
            }

            b.fireCooldown -= dt;
            if (
              isPlayerEnemy &&
              b.fireCooldown <= 0 &&
              bestDist < 85 &&
              Math.abs(diff) < 0.25 &&
              store.respawnTimerSec <= 0
            ) {
              b.fireCooldown = 0.45 + Math.random() * 0.45;
              const fx = Math.sin(b.heading);
              const fz = Math.cos(b.heading);
              combatVFXState.tracers.push({
                id: `btr-${Date.now()}-${i}`,
                x: b.x + fx * 2.5,
                y: b.y + 0.9,
                z: b.z + fz * 2.5,
                vx: fx * 135,
                vy: 0,
                vz: fz * 135,
                life: 0.9,
                ownerId: b.id,
              });
            }
          }

          liveTelemetry.remoteEntities = bots
            .filter((b) => b.alive)
            .map((b) => ({
              id: b.id,
              name: b.name,
              x: b.x,
              y: b.y,
              z: b.z,
              heading: b.heading,
              speedKmh: Math.round(b.speed * 3.6),
              health: b.health,
              maxHealth: b.maxHealth,
              armor: b.armor,
              maxArmor: b.maxArmor,
              team: b.team,
              lap: 1,
              checkpointIndex: 0,
              finished: false,
              vehicleId: b.vehicleId,
              paintColor: b.paintColor,
              alive: b.alive,
            }));

          targetCandidatesRef.current = bots
            .filter((b) => b.alive && !(combatVariant === 'team' && b.team === 'blue'))
            .map((b) => ({
              id: b.id,
              name: b.name,
              x: b.x,
              y: b.y,
              z: b.z,
              health: b.health,
              maxHealth: b.maxHealth,
            }));

          for (let bi = 0; bi < bots.length; bi++) {
            const hpMesh = botHealthFillRefs.current[bi];
            const bot = bots[bi];
            if (hpMesh && bot) {
              const hpPct = clamp(bot.health / Math.max(1, bot.maxHealth), 0.04, 1);
              hpMesh.scale.x = hpPct;
              hpMesh.position.x = -(1 - hpPct) * 1.1;
              (hpMesh.material as THREE.MeshBasicMaterial).color.set(
                hpPct > 0.5 ? '#10b981' : hpPct > 0.25 ? '#f59e0b' : '#ef4444'
              );
            }
          }
          const aliveBots = bots.filter((b) => b.alive).length;
          if (aliveBots !== store.combatAliveCount) {
            store.setCombatArenaState({ combatAliveCount: aliveBots });
          }
          const finishMatch =
            combatTimerRef.current <= 0 ||
            (combatVariant === 'last_car_standing' && aliveBots === 0);

          if (finishMatch) {
            const results = [
              {
                id: 'player',
                name: store.user.username,
                kills: store.kills,
                deaths: store.deaths,
                damageDealt: store.combatScore,
                score: store.combatScore,
                team: combatVariant === 'team' ? ('blue' as const) : undefined,
                isPlayer: true,
              },
              ...bots.map((b) => ({
                id: b.id,
                name: b.name,
                kills: b.kills,
                deaths: b.deaths,
                damageDealt: b.damageDealt,
                score: b.kills * 150 + Math.round(b.damageDealt),
                team: b.team,
                isPlayer: false,
              })),
            ].sort((a, b) => b.score - a.score);

            store.addCredits(results[0].isPlayer ? 1800 : 750, 350);
            void submitCombatResultToCloud({
              arenaId: selectedArenaId,
              variant: combatVariant,
              vehicleId: store.selectedVehicleId,
              kills: store.kills,
              deaths: store.deaths,
              damageDealt: store.combatScore,
              score: store.combatScore,
              won: results[0].isPlayer,
              isMultiplayer: isMultiplayerCombat,
            });
            store.setCombatArenaState({
              combatStatus: 'finished',
              combatResults: results,
            });
          }
        }
      } else {
        targetCandidatesRef.current = liveTelemetry.remoteEntities
          .filter((r) => r.alive)
          .map((r) => ({
            id: r.id,
            name: r.name,
            x: r.x,
            y: r.y,
            z: r.z,
            health: r.health,
            maxHealth: r.maxHealth,
          }));
      }
    }

    // 3. PROJECTILES & DAMAGE
    const applyHit = (targetId: string, damage: number, ownerId: string) => {
      if (targetId === 'player') {
        if (store.respawnTimerSec > 0) return;
        const outcome = applyCombatDamage(store.armor, store.health, damage);
        store.setCombatVitals({
          armor: outcome.nextArmor,
          health: outcome.nextHealth,
          deaths: outcome.destroyed ? store.deaths + 1 : store.deaths,
          respawnTimerSec: outcome.destroyed ? 3.5 : 0,
          wantedLevel: outcome.destroyed ? 0 : store.wantedLevel,
          wantedEvadePct: outcome.destroyed ? 0 : store.wantedEvadePct,
        });
        if (outcome.destroyed) {
          spawnExplosion(liveTelemetry.x, liveTelemetry.y + 1, liveTelemetry.z, 2.0);
          audioEngine.playExplosion();
          store.pushKillFeed('Your vehicle was destroyed! Respawning...', 'red');
        }
        return;
      }

      if (targetId.startsWith('traffic-')) {
        const tv = trafficPoolRef.current.find((v) => v.id === targetId);
        if (!tv || !tv.alive) return;
        tv.health -= damage;
        if (tv.health <= 0) {
          tv.alive = false;
          tv.respawnTimer = 14;
          spawnExplosion(tv.x, tv.y + 1, tv.z, 1.5);
          audioEngine.playExplosion();
          if (ownerId === 'player') {
            store.setCombatVitals({
              kills: store.kills + 1,
              wantedLevel: Math.min(5, store.wantedLevel + 1),
            });
            store.addCredits(120, 40);
            store.pushKillFeed(
              `Destroyed ${tv.kind === 'police' ? 'Police Cruiser' : 'Traffic Vehicle'} (+$120)`,
              'amber'
            );
          }
        }
        return;
      }

      if (targetId.startsWith('arena-bot-')) {
        const bot = botsRef.current.find((b) => b.id === targetId);
        if (!bot || !bot.alive) return;
        const outcome = applyCombatDamage(bot.armor, bot.health, damage);
        bot.armor = outcome.nextArmor;
        bot.health = outcome.nextHealth;
        if (ownerId === 'player') {
          store.setCombatArenaState({ combatScore: store.combatScore + Math.round(damage) });
        }
        if (outcome.destroyed) {
          bot.alive = false;
          bot.deaths += 1;
          bot.respawnTimer = 4.5;
          spawnExplosion(bot.x, bot.y + 1, bot.z, 1.8);
          audioEngine.playExplosion();
          if (ownerId === 'player') {
            store.setCombatVitals({ kills: store.kills + 1 });
            store.setCombatArenaState({ combatScore: store.combatScore + 250 });
            store.pushKillFeed(`Wrecked ${bot.name} (+250 pts)`, 'emerald');
          }
        }
        return;
      }

      if (ownerId === 'player') {
        onRemoteHit?.(targetId, damage);
      }
    };

    for (let i = combatVFXState.tracers.length - 1; i >= 0; i--) {
      const tr = combatVFXState.tracers[i];
      tr.x += tr.vx * dt;
      tr.y += tr.vy * dt;
      tr.z += tr.vz * dt;
      tr.life -= dt;
      let hit = false;

      if (tr.ownerId !== 'player' && Math.hypot(tr.x - liveTelemetry.x, tr.z - liveTelemetry.z) < 2.8) {
        applyHit('player', 9, tr.ownerId);
        hit = true;
      } else {
        for (const cand of targetCandidatesRef.current) {
          if (cand.id === tr.ownerId) continue;
          if (Math.hypot(tr.x - cand.x, tr.z - cand.z) < 3.1) {
            applyHit(cand.id, 14, tr.ownerId);
            hit = true;
            break;
          }
        }
      }

      if (hit || tr.life <= 0) {
        combatVFXState.tracers.splice(i, 1);
      }
    }

    for (let i = combatVFXState.missiles.length - 1; i >= 0; i--) {
      const m = combatVFXState.missiles[i];
      m.life -= dt;
      if (m.targetId) {
        const tgt = targetCandidatesRef.current.find((c) => c.id === m.targetId);
        if (tgt) {
          const dx = tgt.x - m.x;
          const dy = tgt.y + 0.8 - m.y;
          const dz = tgt.z - m.z;
          const dist = Math.hypot(dx, dy, dz) || 1;
          const spd = 76;
          m.vx = THREE.MathUtils.lerp(m.vx, (dx / dist) * spd, 8 * dt);
          m.vy = THREE.MathUtils.lerp(m.vy, (dy / dist) * spd, 8 * dt);
          m.vz = THREE.MathUtils.lerp(m.vz, (dz / dist) * spd, 8 * dt);
        }
      }

      m.x += m.vx * dt;
      m.y += m.vy * dt;
      m.z += m.vz * dt;

      let detonated = false;
      for (const cand of targetCandidatesRef.current) {
        if (cand.id === m.ownerId) continue;
        if (Math.hypot(m.x - cand.x, m.z - cand.z) < 4.5) {
          spawnExplosion(m.x, m.y, m.z, 1.5);
          audioEngine.playExplosion();
          applyHit(cand.id, m.damage, m.ownerId);
          detonated = true;
          break;
        }
      }

      if (detonated || m.life <= 0) {
        if (!detonated && m.life <= 0) {
          spawnExplosion(m.x, m.y, m.z, 0.9);
        }
        combatVFXState.missiles.splice(i, 1);
      }
    }

    for (let i = combatVFXState.mines.length - 1; i >= 0; i--) {
      const mine = combatVFXState.mines[i];
      mine.armTimer = Math.max(0, mine.armTimer - dt);
      mine.life -= dt;
      let triggered = false;
      if (mine.armTimer <= 0) {
        for (const cand of targetCandidatesRef.current) {
          if (Math.hypot(mine.x - cand.x, mine.z - cand.z) < 5.0) {
            spawnExplosion(mine.x, mine.y + 1, mine.z, 1.9);
            audioEngine.playExplosion();
            applyHit(cand.id, 75, mine.ownerId);
            triggered = true;
            break;
          }
        }
      }
      if (triggered || mine.life <= 0) {
        combatVFXState.mines.splice(i, 1);
      }
    }

    if (showRemoteVehicles) {
      const remotes = liveTelemetry.remoteEntities;
      const sig = remotes
        .map((r) => `${r.id}:${r.vehicleId}:${r.paintColor}:${r.team ?? ''}`)
        .join('|');
      if (sig !== lastRosterSigRef.current) {
        lastRosterSigRef.current = sig;
        setRemoteRoster(
          remotes.map((r) => ({
            id: r.id,
            vehicleId: r.vehicleId,
            paintColor: r.paintColor,
            team: r.team,
          }))
        );
      }

      if (remoteGroupRef.current && state.clock.elapsedTime > 0) {
        const children = remoteGroupRef.current.children;
        for (let i = 0; i < children.length; i++) {
          const obj = children[i];
          const rosterEntry = remoteRoster[i];
          const rem = rosterEntry ? remotes.find((r) => r.id === rosterEntry.id) : undefined;
          if (rem && rem.alive) {
            obj.visible = true;
            tmpRemotePos.current.set(rem.x, rem.y - 0.1, rem.z);
            obj.position.lerp(tmpRemotePos.current, 0.3);
            obj.rotation.set(0, rem.heading, 0);
          } else {
            obj.visible = false;
          }
        }
      }
    } else if (lastRosterSigRef.current !== '') {
      lastRosterSigRef.current = '';
      setRemoteRoster([]);
    }
  });

  const maxTrafficSlots = preset.trafficCount;

  return (
    <group>
      {/* REAL RAPIER COLLIDING MULTI-CATEGORY TRAFFIC POOL */}
      {mode === 'open_world' &&
        Array.from({ length: maxTrafficSlots }).map((_, idx) => {
          const spec = getTrafficSlotSpec(idx);
          const trafficModelId = getTrafficModelId(spec.kind, idx);
          const wheelX = spec.w * 0.48;
          const wheelZ = spec.l * 0.31;

          return (
            <RigidBody
              key={`traffic-rb-${idx}`}
              ref={(rb) => {
                trafficBodiesRef.current[idx] = rb;
              }}
              type="kinematicPosition"
              colliders={false}
              position={[0, -300, 0]}
            >
              <CuboidCollider
                sensor
                args={[spec.w * 0.48, spec.h * 0.46, spec.l * 0.48]}
                position={[0, spec.h * 0.48 + 0.18, 0]}
              />

              <group
                ref={(g) => {
                  trafficVisualsRef.current[idx] = g;
                }}
              >
                {trafficModelId ? (
                  <>
                    <VehicleModel
                      vehicleId={trafficModelId}
                      paintColorOverride={
                        spec.kind === 'police'
                          ? '#0f172a'
                          : spec.kind === 'jeep' || spec.kind === 'bike'
                            ? undefined
                            : spec.color
                      }
                      showWeapons={false}
                      castShadow={false}
                      neon={false}
                    />
                    {spec.kind === 'police' && (
                      <group
                        name="police_lightbar"
                        position={[
                          0,
                          trafficModelId.startsWith('suv-bronco')
                            ? 1.98
                            : trafficModelId.startsWith('gt-fastback')
                              ? 1.42
                              : 1.46,
                          -0.1,
                        ]}
                      >
                        <mesh position={[-0.34, 0, 0]}>
                          <boxGeometry args={[0.5, 0.12, 0.24]} />
                          <meshBasicMaterial color="#ef4444" />
                        </mesh>
                        <mesh position={[0.34, 0, 0]}>
                          <boxGeometry args={[0.5, 0.12, 0.24]} />
                          <meshBasicMaterial color="#3b82f6" />
                        </mesh>
                      </group>
                    )}
                  </>
                ) : (
                  <>
                    {/* Commercial Transit Bus / Cargo Semi Truck / Delivery Van */}
                    <mesh position={[0, spec.h * 0.44 + 0.14, 0]}>
                      <boxGeometry
                        args={[
                          spec.w,
                          spec.kind === 'truck' ? spec.h * 0.42 : spec.h * 0.56,
                          spec.kind === 'truck' ? spec.l * 0.94 : spec.l,
                        ]}
                      />
                      <meshPhysicalMaterial
                        color={spec.color}
                        roughness={0.28}
                        metalness={0.55}
                        clearcoat={0.75}
                      />
                    </mesh>
                    <mesh position={[0, spec.h * 0.25, spec.l * 0.5 + 0.04]}>
                      <boxGeometry args={[spec.w * 1.01, 0.22, 0.14]} />
                      <meshStandardMaterial color="#18181b" roughness={0.55} />
                    </mesh>
                    <mesh position={[0, spec.h * 0.25, -spec.l * 0.5 - 0.04]}>
                      <boxGeometry args={[spec.w * 1.01, 0.22, 0.14]} />
                      <meshStandardMaterial color="#18181b" roughness={0.55} />
                    </mesh>
                    {spec.kind === 'truck' ? (
                      <>
                        <mesh position={[0, spec.h * 0.72, -spec.l * 0.14]}>
                          <boxGeometry args={[spec.w * 0.96, spec.h * 0.72, spec.l * 0.66]} />
                          <meshStandardMaterial color="#cbd5e1" roughness={0.65} metalness={0.3} />
                        </mesh>
                        <mesh position={[0, spec.h * 0.64, spec.l * 0.32]}>
                          <boxGeometry args={[spec.w * 0.9, spec.h * 0.58, spec.l * 0.24]} />
                          <meshPhysicalMaterial color={spec.color} roughness={0.3} metalness={0.6} clearcoat={0.7} />
                        </mesh>
                      </>
                    ) : (
                      <mesh position={[0, spec.h * 0.76, -0.15]}>
                        <boxGeometry
                          args={[
                            spec.w * 0.94,
                            spec.h * 0.54,
                            spec.kind === 'bus' ? spec.l * 0.92 : spec.l * 0.54,
                          ]}
                        />
                        <meshPhysicalMaterial
                          color={spec.color}
                          roughness={0.45}
                          metalness={0.25}
                          clearcoat={1}
                        />
                      </mesh>
                    )}
                    {spec.kind === 'bus' && (
                      <mesh position={[0, spec.h * 0.78, 0]}>
                        <boxGeometry args={[spec.w * 0.96, 0.7, spec.l * 0.86]} />
                        <meshStandardMaterial color="#0f172a" roughness={0.1} metalness={0.85} />
                      </mesh>
                    )}
                    <mesh position={[0, 0.48, spec.l * 0.5 + 0.01]}>
                      <boxGeometry args={[spec.w * 0.52, 0.22, 0.05]} />
                      <meshStandardMaterial color="#09090b" roughness={0.5} />
                    </mesh>
                    {[
                      [wheelX, 0.36, wheelZ],
                      [-wheelX, 0.36, wheelZ],
                      [wheelX, 0.36, -wheelZ],
                      [-wheelX, 0.36, -wheelZ],
                    ].map(([wx, wy, wz], wi) => (
                      <group key={wi} position={[wx, wy, wz]}>
                        <mesh rotation={[0, 0, Math.PI / 2]}>
                          <cylinderGeometry args={[0.36, 0.36, 0.24, 14]} />
                          <meshStandardMaterial color="#141519" roughness={0.85} />
                        </mesh>
                        <mesh rotation={[0, 0, Math.PI / 2]}>
                          <cylinderGeometry args={[0.21, 0.21, 0.25, 10]} />
                          <meshStandardMaterial color="#cbd5e1" roughness={0.25} metalness={0.85} />
                        </mesh>
                      </group>
                    ))}
                    <mesh position={[-spec.w * 0.34, 0.56, spec.l * 0.5 + 0.02]}>
                      <boxGeometry args={[0.32, 0.14, 0.06]} />
                      <meshBasicMaterial color="#fef9c3" />
                    </mesh>
                    <mesh position={[spec.w * 0.34, 0.56, spec.l * 0.5 + 0.02]}>
                      <boxGeometry args={[0.32, 0.14, 0.06]} />
                      <meshBasicMaterial color="#fef9c3" />
                    </mesh>
                    <mesh name="traffic_brakelights" position={[0, 0.62, -spec.l * 0.5 - 0.02]}>
                      <boxGeometry args={[spec.w * 0.72, 0.14, 0.06]} />
                      <meshBasicMaterial color="#7f1d1d" />
                    </mesh>
                    <CommercialShadowPlane w={spec.w} l={spec.l} />
                  </>
                )}
              </group>
            </RigidBody>
          );
        })}

      {/* Offline Combat Arena Bots with Physical Colliders */}
      {mode === 'combat' &&
        !isMultiplayerCombat &&
        botVisualDescriptors.map((b, idx) => (
          <RigidBody
            key={b.id}
            ref={(rb) => {
              botBodiesRef.current[idx] = rb;
            }}
            type="kinematicPosition"
            colliders={false}
            position={[0, -300, 0]}
          >
            <CuboidCollider sensor args={[1.05, 0.55, 2.3]} position={[0, 0.65, 0]} />
            {/* Smash-Kart Floating Overhead HP Bar */}
            <group position={[0, 2.55, 0]}>
              <mesh position={[0, 0, -0.02]}>
                <planeGeometry args={[2.35, 0.34]} />
                <meshBasicMaterial color="#090d16" side={THREE.DoubleSide} />
              </mesh>
              <mesh
                ref={(m) => {
                  botHealthFillRefs.current[idx] = m;
                }}
              >
                <planeGeometry args={[2.2, 0.22]} />
                <meshBasicMaterial color="#10b981" side={THREE.DoubleSide} />
              </mesh>
            </group>
            <VehicleModel
              vehicleId={b.vehicleId}
              paintColorOverride={
                combatVariant === 'team' ? (idx % 2 === 0 ? '#b91c1c' : '#1d4ed8') : b.color
              }
              showWeapons
              teamBadgeColor={
                combatVariant === 'team' ? (idx % 2 === 0 ? '#ef4444' : '#3b82f6') : undefined
              }
            />
          </RigidBody>
        ))}

      {/* Online Multiplayer Remote Vehicles (Open World, Racing & Combat) */}
      {showRemoteVehicles && (
        <group ref={remoteGroupRef}>
          {remoteRoster.map((rem) => (
            <group key={rem.id}>
              <VehicleModel
                vehicleId={rem.vehicleId}
                paintColorOverride={rem.paintColor}
                showWeapons={mode === 'combat'}
                teamBadgeColor={
                  rem.team === 'red' ? '#ef4444' : rem.team === 'blue' ? '#3b82f6' : undefined
                }
              />
            </group>
          ))}
        </group>
      )}
    </group>
  );
}
