'use client';

import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import {
  CuboidCollider,
  RigidBody,
  useBeforePhysicsStep,
  useRapier,
  type RapierRigidBody,
} from '@react-three/rapier';
import { getTrackById } from '../racing/tracks';
import {
  computeRaceStandings,
  createAiRacers,
  stepAiRacers,
  type RacerProgress,
} from '../racing/raceEngine';
import { useGameStore } from '../engine/store';
import { submitRaceResultToCloud } from '../engine/cloudSync';
import { liveTelemetry } from '../engine/telemetry';
import { audioEngine } from '../engine/audio';
import { VehicleModel } from './VehicleModel';
import { clamp } from '../world/worldMap';
import { solveVehiclePairCollision } from '../physics/vehiclePhysics';
import { spawnCollisionSparks } from './CombatVFX';

interface RacingManagerProps {
  onSendRaceProgress?: (lap: number, checkpoint: number, finished: boolean, finishTimeMs: number) => void;
}

export function RacingManager({ onSendRaceProgress }: RacingManagerProps) {
  const mode = useGameStore((s) => s.mode);
  const paused = useGameStore((s) => s.paused);
  const selectedTrackId = useGameStore((s) => s.selectedTrackId);
  const isMultiplayerRace = useGameStore((s) => s.isMultiplayerRace);
  const raceCheckpoint = useGameStore((s) => s.raceCheckpoint);
  const raceStatus = useGameStore((s) => s.raceStatus);
  const raceCountdown = useGameStore((s) => s.raceCountdown);
  const raceElapsedMs = useGameStore((s) => s.raceElapsedMs);

  const { world } = useRapier();
  const track = useMemo(() => getTrackById(selectedTrackId), [selectedTrackId]);

  const aiRacersRef = useRef<RacerProgress[]>([]);
  const aiBodiesRef = useRef<Array<RapierRigidBody | null>>([]);
  const tmpQuat = useRef(new THREE.Quaternion());
  const tmpAxis = useRef(new THREE.Vector3(0, 1, 0));
  const countdownTimerRef = useRef(3.4);
  const lastCountIntRef = useRef(4);
  const elapsedMsRef = useRef(0);
  const boostCooldownRef = useRef(0);
  const lastRaceHudSyncRef = useRef(0);

  const playerLapRef = useRef(1);
  const playerCpRef = useRef(1 % track.checkpoints.length);
  const playerClearedRef = useRef(0);
  const playerFinishedRef = useRef(false);
  const playerFinishTimeRef = useRef(0);

  // Reset race on track/mode change or when restarting the same track ("Race Again")
  useEffect(() => {
    if (mode !== 'racing') {
      return;
    }
    if (raceStatus !== 'countdown' || raceElapsedMs !== 0) {
      return;
    }
    countdownTimerRef.current = 3.4;
    lastCountIntRef.current = 4;
    elapsedMsRef.current = 0;
    playerLapRef.current = 1;
    playerCpRef.current = 1 % track.checkpoints.length;
    playerClearedRef.current = 0;
    playerFinishedRef.current = false;
    playerFinishTimeRef.current = 0;

    aiRacersRef.current = isMultiplayerRace ? [] : createAiRacers(track, 5);

    const cp = track.checkpoints[playerCpRef.current];
    liveTelemetry.destination = { x: cp.x, z: cp.z, label: 'Next Checkpoint' };

    useGameStore.getState().setRaceState({
      raceStatus: 'countdown',
      raceCountdown: 3,
      raceLap: 1,
      raceTotalLaps: track.laps,
      raceCheckpoint: playerCpRef.current + 1,
      raceDistanceRemainingM: Math.round(Math.hypot(cp.x - track.checkpoints[0].x, cp.z - track.checkpoints[0].z)),
      raceTotalCheckpoints: track.checkpoints.length,
      racePosition: 1,
      raceTotalRacers: isMultiplayerRace ? Math.max(1, liveTelemetry.remoteEntities.length + 1) : 6,
      raceElapsedMs: 0,
      raceLastSplitDeltaMs: null,
      raceResults: [],
    });
  }, [mode, track, isMultiplayerRace, raceStatus, raceElapsedMs]);

  useEffect(() => {
    return () => {
      if (useGameStore.getState().mode === 'racing') {
        liveTelemetry.destination = null;
      }
    };
  }, []);

  useBeforePhysicsStep(() => {
    if (mode !== 'racing' || paused || isMultiplayerRace) return;
    const racers = aiRacersRef.current;
    const playerBody = liveTelemetry.playerBody;
    let pPos = playerBody ? playerBody.translation() : null;
    let pLin = playerBody ? playerBody.linvel() : null;
    let pAng = playerBody ? playerBody.angvel() : null;
    const pMass = playerBody ? playerBody.mass() : liveTelemetry.playerMass;

    for (let i = 0; i < racers.length; i++) {
      const r = racers[i];
      const rb = aiBodiesRef.current[i];
      if (!rb || !r || !rb.isValid() || !world.getRigidBody(rb.handle)) continue;
      if (!Number.isFinite(r.x) || !Number.isFinite(r.y) || !Number.isFinite(r.z)) continue;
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
          x2: r.x,
          y2: r.y,
          z2: r.z,
          vx2: Math.sin(r.heading) * r.speed,
          vz2: Math.cos(r.heading) * r.speed,
          heading2: r.heading,
          mass2: 1550,
          width2: 2.0,
          length2: 4.5,
        });
        if (hit) {
          pPos = { x: pPos.x + hit.push1X, y: pPos.y, z: pPos.z + hit.push1Z };
          pLin = { x: hit.nextVx1, y: pLin.y, z: hit.nextVz1 };
          pAng = { x: pAng.x, y: pAng.y + hit.yawDelta1, z: pAng.z };
          playerBody.setTranslation(pPos, true);
          playerBody.setLinvel(pLin, true);
          playerBody.setAngvel(pAng, true);
          r.x += hit.push2X;
          r.z += hit.push2Z;
          if (hit.closingSpeedKmh > 25) {
            spawnCollisionSparks(r.x, r.y + 0.6, r.z, 6);
            audioEngine.playImpact(clamp(hit.closingSpeedKmh / 120, 0.2, 0.8));
          }
        }
      }
      rb.setNextKinematicTranslation({ x: r.x, y: r.y - 0.45, z: r.z });
      tmpQuat.current.setFromAxisAngle(tmpAxis.current, r.heading);
      rb.setNextKinematicRotation({
        x: tmpQuat.current.x,
        y: tmpQuat.current.y,
        z: tmpQuat.current.z,
        w: tmpQuat.current.w,
      });
    }
  });

  useFrame((_, delta) => {
    if (mode !== 'racing' || paused) return;
    const dt = clamp(delta, 0.001, 0.05);
    const store = useGameStore.getState();

    // 1. Countdown Phase
    if (store.raceStatus === 'countdown') {
      countdownTimerRef.current -= dt;
      const countInt = Math.ceil(countdownTimerRef.current);
      if (countInt !== lastCountIntRef.current && countInt > 0 && countInt <= 3) {
        lastCountIntRef.current = countInt;
        audioEngine.playCountdownBeep(false);
        store.setRaceState({ raceCountdown: countInt });
      }
      if (countdownTimerRef.current <= 0) {
        audioEngine.playCountdownBeep(true);
        store.setRaceState({ raceStatus: 'racing', raceCountdown: 0 });
      }
      return;
    }

    if (store.raceStatus !== 'racing') return;

    elapsedMsRef.current += delta * 1000;
    boostCooldownRef.current = Math.max(0, boostCooldownRef.current - dt);

    // Track Boost Pad near Checkpoint 1 & half-lap straight
    const trackBoostIndices = [
      Math.min(track.checkpoints.length - 1, 1),
      Math.floor(track.checkpoints.length * 0.5),
    ];
    if (boostCooldownRef.current <= 0) {
      for (const bi of trackBoostIndices) {
        const bcp = track.checkpoints[bi];
        if (bcp && Math.hypot(liveTelemetry.x - bcp.x, liveTelemetry.z - bcp.z) < 6.5) {
          boostCooldownRef.current = 2.5;
          liveTelemetry.pendingBoostImpulse = 22;
          audioEngine.playNitro(1);
          store.pushKillFeed('SPEED PAD BOOST!', 'cyan');
          break;
        }
      }
    }

    // 2. Step AI Racers (offline racing)
    if (!isMultiplayerRace) {
      stepAiRacers(aiRacersRef.current, track, dt, elapsedMsRef.current);
    }

    // 3. Check Player Checkpoint Hit
    const cps = track.checkpoints;
    const targetCp = cps[playerCpRef.current];
    const distToCp = Math.hypot(liveTelemetry.x - targetCp.x, liveTelemetry.z - targetCp.z);

    if (!playerFinishedRef.current && distToCp < targetCp.radius) {
      audioEngine.playCountdownBeep(false);
      playerClearedRef.current += 1;
      const nextIdx = playerCpRef.current + 1;

      // Live split delta against personal best pace on this track
      const pbMs = store.bestLapMsByTrack[track.id];
      if (pbMs !== undefined && cps.length > 0) {
        const totalGates = track.isCircuit ? cps.length * track.laps : cps.length - 1;
        const expectedAtGate = (pbMs * playerClearedRef.current) / Math.max(1, totalGates);
        store.setRaceState({
          raceLastSplitDeltaMs: Math.round(elapsedMsRef.current - expectedAtGate),
        });
      }

      // Circuits end when the start line is crossed again.
      const endOfLap = track.isCircuit ? playerCpRef.current === 0 : nextIdx === cps.length;
      if (endOfLap) {
        if (!track.isCircuit || playerLapRef.current >= track.laps) {
          playerFinishedRef.current = true;
          playerFinishTimeRef.current = Math.round(elapsedMsRef.current);
          audioEngine.playCountdownBeep(true);

          onSendRaceProgress?.(
            playerLapRef.current,
            playerCpRef.current,
            true,
            playerFinishTimeRef.current
          );

          // Build final results table
          const allEntries = [
            {
              id: 'player',
              name: store.user.username,
              vehicleId: store.selectedVehicleId,
              finished: true,
              finishTimeMs: playerFinishTimeRef.current,
              checkpointsCleared: playerClearedRef.current,
              x: liveTelemetry.x,
              z: liveTelemetry.z,
              checkpointIndex: playerCpRef.current,
              isPlayer: true,
            },
            ...(isMultiplayerRace
              ? liveTelemetry.remoteEntities.map((rem) => ({
                  id: rem.id,
                  name: rem.name,
                  vehicleId: rem.vehicleId,
                  finished: rem.finished,
                  finishTimeMs: rem.finishTimeMs ?? 0,
                  checkpointsCleared: (rem.lap - 1) * cps.length + rem.checkpointIndex,
                  x: rem.x,
                  z: rem.z,
                  checkpointIndex: rem.checkpointIndex,
                  isPlayer: false,
                }))
              : aiRacersRef.current.map((ai) => ({
                  ...ai,
                  isPlayer: false,
                }))),
          ];

          const order = computeRaceStandings(allEntries, track);
          const results = order.map((id, idx) => {
            const r = allEntries.find((e) => e.id === id)!;
            const pos = idx + 1;
            const reward =
              pos === 1
                ? track.rewardFirst
                : pos === 2
                  ? track.rewardSecond
                  : pos === 3
                    ? track.rewardThird
                    : 300;
            return {
              id: r.id,
              name: r.name,
              position: pos,
              timeMs: Math.round(r.finishTimeMs),
              isPlayer: r.isPlayer,
              vehicleId: r.vehicleId,
              rewardCredits: reward,
            };
          });

          const playerResult = results.find((r) => r.isPlayer);
          if (playerResult) {
            store.addCredits(playerResult.rewardCredits, 450);
            store.recordTrackBestTime(track.id, playerFinishTimeRef.current);
            void submitRaceResultToCloud({
              trackId: track.id,
              vehicleId: store.selectedVehicleId,
              position: playerResult.position,
              totalRacers: results.length,
              finishTimeMs: playerFinishTimeRef.current,
              isMultiplayer: isMultiplayerRace,
              rewardCredits: playerResult.rewardCredits,
            });
          }

          store.setRaceState({
            raceStatus: 'finished',
            raceElapsedMs: playerFinishTimeRef.current,
            racePosition: playerResult?.position ?? 1,
            raceResults: results,
          });
          return;
        } else {
          playerLapRef.current += 1;
          playerCpRef.current = 1;
          store.pushKillFeed(
            playerLapRef.current >= track.laps
              ? `FINAL LAP (${playerLapRef.current}/${track.laps})!`
              : `Lap ${playerLapRef.current} / ${track.laps}`,
            'amber'
          );
        }
      } else {
        playerCpRef.current = nextIdx % cps.length;
      }

      const nextTarget = cps[playerCpRef.current];
      liveTelemetry.destination = { x: nextTarget.x, z: nextTarget.z, label: 'Next Checkpoint' };
      onSendRaceProgress?.(playerLapRef.current, playerCpRef.current, false, 0);
    }

    // 4. Compute Live Standings & Distance
    const standingInputs = [
      {
        id: 'player',
        finished: playerFinishedRef.current,
        finishTimeMs: playerFinishTimeRef.current,
        checkpointsCleared: playerClearedRef.current,
        x: liveTelemetry.x,
        z: liveTelemetry.z,
        checkpointIndex: playerCpRef.current,
      },
      ...(isMultiplayerRace
        ? liveTelemetry.remoteEntities.map((rem) => ({
            id: rem.id,
            finished: rem.finished,
            finishTimeMs: rem.finishTimeMs ?? 0,
            checkpointsCleared: (rem.lap - 1) * cps.length + rem.checkpointIndex,
            x: rem.x,
            z: rem.z,
            checkpointIndex: rem.checkpointIndex,
          }))
        : aiRacersRef.current),
    ];

    const ranked = computeRaceStandings(standingInputs, track);
    const playerPos = ranked.indexOf('player') + 1;

    // Update minimap blips for AI opponents
    if (!isMultiplayerRace) {
      liveTelemetry.remoteEntities = aiRacersRef.current.map((r) => ({
        id: r.id,
        name: r.name,
        x: r.x,
        y: r.y,
        z: r.z,
        heading: r.heading,
        speedKmh: Math.round(r.speed * 3.6),
        health: 100,
        maxHealth: 100,
        armor: 0,
        maxArmor: 0,
        lap: r.lap,
        checkpointIndex: r.checkpointIndex,
        finished: r.finished,
        vehicleId: r.vehicleId,
        paintColor: r.paintColor,
        alive: true,
      }));
    }

    const nowPerf = performance.now();
    if (nowPerf - lastRaceHudSyncRef.current >= 100) {
      lastRaceHudSyncRef.current = nowPerf;
      store.setRaceState({
        raceLap: playerLapRef.current,
        raceCheckpoint: playerCpRef.current + 1,
        racePosition: playerPos,
        raceTotalRacers: standingInputs.length,
        raceElapsedMs: Math.round(elapsedMsRef.current),
        raceDistanceRemainingM: Math.round(distToCp),
      });
    }
  });

  if (mode !== 'racing') return null;

  const activeCpIdx = Math.max(0, raceCheckpoint - 1);
  const activeCp = track.checkpoints[activeCpIdx % track.checkpoints.length];

  return (
    <group>
      {/* Trackside Glowing Corner Guide Pylons along all Checkpoints */}
      {track.checkpoints.map((cp, idx) => {
        const isCurrent = idx === activeCpIdx % track.checkpoints.length;
        return (
          <group key={`cp-guide-${idx}`} position={[cp.x, cp.y, cp.z]} rotation={[0, cp.heading, 0]}>
            <mesh position={[-11.5, 2.2, 0]}>
              <boxGeometry args={[0.7, 4.4, 0.7]} />
              <meshStandardMaterial
                color={isCurrent ? '#22d3ee' : '#f97316'}
                emissive={isCurrent ? '#06b6d4' : '#ea580c'}
                emissiveIntensity={isCurrent ? 1.4 : 0.45}
              />
            </mesh>
            <mesh position={[11.5, 2.2, 0]}>
              <boxGeometry args={[0.7, 4.4, 0.7]} />
              <meshStandardMaterial
                color={isCurrent ? '#22d3ee' : '#f97316'}
                emissive={isCurrent ? '#06b6d4' : '#ea580c'}
                emissiveIntensity={isCurrent ? 1.4 : 0.45}
              />
            </mesh>
          </group>
        );
      })}

      {/* Racing Turbo Boost Chevrons on Straightaways */}
      {[1, Math.floor(track.checkpoints.length * 0.5)]
        .filter((i, pos, arr) => i < track.checkpoints.length && arr.indexOf(i) === pos)
        .map((bi) => {
          const bcp = track.checkpoints[bi];
          return (
            <group key={`race-boost-${bi}`} position={[bcp.x, bcp.y + 0.26, bcp.z]} rotation={[0, bcp.heading, 0]}>
              <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={30}>
                <planeGeometry args={[6.5, 9]} />
                <meshBasicMaterial
                  color="#0284c7"
                  transparent
                  opacity={0.45}
                  polygonOffset
                  polygonOffsetFactor={-30}
                  polygonOffsetUnits={-12}
                />
              </mesh>
              <mesh position={[0, 0.03, 1.5]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={31}>
                <planeGeometry args={[4.8, 1.4]} />
                <meshBasicMaterial
                  color="#fef08a"
                  polygonOffset
                  polygonOffsetFactor={-32}
                  polygonOffsetUnits={-14}
                />
              </mesh>
            </group>
          );
        })}

      {/* Active Checkpoint glowing beam + ring */}
      <group position={[activeCp.x, activeCp.y, activeCp.z]} rotation={[0, activeCp.heading, 0]}>
        <mesh position={[0, 7, 0]}>
          <cylinderGeometry args={[activeCp.radius * 0.68, activeCp.radius * 0.68, 16, 28, 1, true]} />
          <meshBasicMaterial
            color="#06b6d4"
            transparent
            opacity={0.28}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>
        <mesh position={[0, 0.2, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[activeCp.radius * 0.65, activeCp.radius * 0.78, 32]} />
          <meshBasicMaterial color="#22d3ee" side={THREE.DoubleSide} />
        </mesh>
      </group>

      {/* Checkered Start/Finish Arch + Starting Gantry Countdown Lights */}
      {track.checkpoints.length > 0 && (
        <group
          position={[
            track.checkpoints[0].x,
            track.checkpoints[0].y,
            track.checkpoints[0].z,
          ]}
          rotation={[0, track.checkpoints[0].heading, 0]}
        >
          <mesh position={[-12, 5, 0]}>
            <boxGeometry args={[1.3, 10, 1.3]} />
            <meshStandardMaterial color="#f4f4f5" />
          </mesh>
          <mesh position={[12, 5, 0]}>
            <boxGeometry args={[1.3, 10, 1.3]} />
            <meshStandardMaterial color="#f4f4f5" />
          </mesh>
          {/* Checkered Top Beam */}
          {Array.from({ length: 12 }).map((_, ci) => (
            <mesh key={ci} position={[-11 + ci * 2, 9.8, 0]}>
              <boxGeometry args={[2.0, 2.2, 1.4]} />
              <meshBasicMaterial color={ci % 2 === 0 ? '#0f172a' : '#f8fafc'} />
            </mesh>
          ))}
          {/* Start Countdown Gantry Signal Pod */}
          {[-2.2, 0, 2.2].map((lx, li) => (
            <mesh key={li} position={[lx, 7.9, 0.2]}>
              <sphereGeometry args={[0.45, 10, 10]} />
              <meshBasicMaterial
                color={
                  raceStatus === 'countdown'
                    ? raceCountdown === 1 && li === 2
                      ? '#f59e0b'
                      : '#ef4444'
                    : '#22c55e'
                }
              />
            </mesh>
          ))}
        </group>
      )}

      {/* Offline AI Racers with Real Colliders */}
      {!isMultiplayerRace &&
        [
          { id: 'supercar-wedge-yellow', color: '#f5c30f' },
          { id: 'gt-fastback-blue', color: '#1e4696' },
          { id: 'coupe-modern-red', color: '#28828c' },
          { id: 'roadster-red', color: '#be1c20' },
          { id: 'suv-bronco-blue-offroad', color: '#3e7084' },
        ].map((c, idx) => (
          <RigidBody
            key={`ai-racer-${idx}`}
            ref={(rb) => {
              aiBodiesRef.current[idx] = rb;
            }}
            type="kinematicPosition"
            colliders={false}
            position={[0, -300, 0]}
          >
            <CuboidCollider sensor args={[0.98, 0.5, 2.25]} position={[0, 0.58, 0]} />
            <VehicleModel vehicleId={c.id} paintColorOverride={c.color} showWeapons={false} neon={false} trafficMode />
          </RigidBody>
        ))}
    </group>
  );
}
