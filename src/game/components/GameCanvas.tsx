'use client';

import { AdaptiveResolution } from './rendering/AdaptiveResolution';

import { Component, type ReactNode, Suspense, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';

class CanvasErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidCatch(err: unknown) {
    console.warn('[EXTREME DRIVE] 3D subsystem recovered cleanly:', err);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-full w-full flex-col items-center justify-center bg-slate-950 text-white gap-3">
          <div className="text-lg font-bold text-amber-300">Graphics Recovery Mode</div>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false })}
            className="rounded-lg bg-cyan-500 px-4 py-2 text-sm font-bold text-slate-950"
          >
            Resume 3D Engine
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
import { Canvas, useFrame } from '@react-three/fiber';
import { Physics } from '@react-three/rapier';
import { WetRoadReflection } from './world/WetRoadReflection';
import { RoadScenery } from './world/RoadScenery';
import { QualityGovernor } from './QualityGovernor';
import { Landmarks } from './world/Landmarks';
import { CoastZone } from './world/CoastZone';
import { ExhaustBackfire } from './world/ExhaustBackfire';
import { ZoneDressing } from './world/ZoneDressing';
import { StuntParks } from './world/StuntParks';
import { CrowdAndPolice } from './world/CrowdAndPolice';
import { RepairGarages } from './world/RepairGarages';
import { BoostPads } from './world/BoostPads';
import { Airfield } from './world/Airfield';
import { PostFX } from './rendering/PostFX';
import {
  useGameStore,
  GRAPHICS_PRESETS,
  getColorFilterCss,
} from '../engine/store';
import { resume } from '../engine/resume';
import { liveTelemetry } from '../engine/telemetry';
import {
  CHUNK_GRID_COUNT,
  CHUNK_SIZE,
  WORLD_HALF_SIZE,
  clamp,
  getDriveableSurfaceHeight,
} from '../world/worldMap';
import { getTrackById } from '../racing/tracks';
import { getArenaById } from '../combat/arenas';
import { TerrainChunks } from './world/TerrainChunks';
import { VegetationSystem } from './world/VegetationSystem';
import { ArticulatedIKProps } from './world/ArticulatedIKProps';
import { WorldArchitecture } from './world/WorldArchitecture';
import { SkyAndWeather } from './world/SkyAndWeather';
import { CombatArenaScene } from './CombatArenaScene';
import { PlayerCar } from './PlayerCar';
import { TrafficAndCombatManager } from './TrafficAndCombatManager';
import { RacingManager } from './RacingManager';
import { CombatVFXRenderer, combatVFXState } from './CombatVFX';
import { LiveMirrorsRenderer } from './LiveMirrorsRenderer';
import type { LockTargetCandidate } from '../combat/combatSystem';
import { multiplayerClient } from '../multiplayer/colyseusClient';

function WorldChunkTracker({
  initialChunk,
  onChunkChange,
}: {
  initialChunk: { cx: number; cz: number };
  onChunkChange: (cx: number, cz: number) => void;
}) {
  const lastChunkRef = useRef(initialChunk);

  useFrame(() => {
    if (!liveTelemetry.playerBody) return;
    const cx = clamp(
      Math.floor((liveTelemetry.x + WORLD_HALF_SIZE) / CHUNK_SIZE),
      0,
      CHUNK_GRID_COUNT - 1
    );
    const cz = clamp(
      Math.floor((liveTelemetry.z + WORLD_HALF_SIZE) / CHUNK_SIZE),
      0,
      CHUNK_GRID_COUNT - 1
    );
    if (cx !== lastChunkRef.current.cx || cz !== lastChunkRef.current.cz) {
      lastChunkRef.current = { cx, cz };
      onChunkChange(cx, cz);
    }
  });

  return null;
}

function SceneReady() {
  const ready = useRef(false);
  useLayoutEffect(() => {
    for (const effects of Object.values(combatVFXState)) effects.length = 0;
  }, []);
  useFrame(() => {
    if (ready.current) return;
    ready.current = true;
    useGameStore.getState().setLoading(100, 'Ready');
  });
  return null;
}

export default function GameCanvas() {
  const mode = useGameStore((s) => s.mode);
  const paused = useGameStore((s) => s.paused);
  const graphicsQuality = useGameStore((s) => s.graphicsQuality);
  const selectedTrackId = useGameStore((s) => s.selectedTrackId);
  const selectedArenaId = useGameStore((s) => s.selectedArenaId);
  const raceStatus = useGameStore((s) => s.raceStatus);
  const combatStatus = useGameStore((s) => s.combatStatus);
  const photoFilter = useGameStore((s) => s.photoFilter);
  const colorFilterCss = getColorFilterCss(photoFilter);

  const preset = GRAPHICS_PRESETS[graphicsQuality];
  const [resScale, setResScale] = useState(1);
  const maxDpr = Math.min(typeof window === 'undefined' ? 1 : window.devicePixelRatio, preset.dpr[1]);
  const targetCandidatesRef = useRef<LockTargetCandidate[]>([]);
  const pickupCooldownsRef = useRef<Record<string, number>>({});

  const spawn = useMemo(() => {
    if (mode === 'open_world' && resume.spot) {
      const { x, y, z, heading } = resume.spot;
      return { pos: [x, y + 0.2, z] as [number, number, number], heading };
    }
    if (mode === 'racing') {
      const track = getTrackById(selectedTrackId);
      const cp0 = track.checkpoints[0];
      const { height } = getDriveableSurfaceHeight(cp0.x, cp0.z);
      return {
        pos: [cp0.x, height + 0.18, cp0.z] as [number, number, number],
        heading: track.startHeading,
      };
    }
    if (mode === 'combat') {
      const arena = getArenaById(selectedArenaId);
      const sp0 = arena.spawnPoints[0];
      return {
        pos: [sp0.x, 0.25, sp0.z] as [number, number, number],
        heading: sp0.heading,
      };
    }
    // Open world starts cleanly in the Frostpeak Snow Biome along Alpine Circuit
    const snowX = -40;
    const snowZ = -1395;
    const { height } = getDriveableSurfaceHeight(snowX, snowZ);
    return {
      pos: [snowX, height + 0.18, snowZ] as [number, number, number],
      heading: Math.atan2(0.985, -0.173),
    };
  }, [mode, selectedTrackId, selectedArenaId]);

  const spawnChunk = useMemo(
    () => ({
      cx: clamp(Math.floor((spawn.pos[0] + WORLD_HALF_SIZE) / CHUNK_SIZE), 0, CHUNK_GRID_COUNT - 1),
      cz: clamp(Math.floor((spawn.pos[2] + WORLD_HALF_SIZE) / CHUNK_SIZE), 0, CHUNK_GRID_COUNT - 1),
    }),
    [spawn]
  );

  const spawnKey = `${mode}-${selectedTrackId}-${selectedArenaId}`;
  const [trackedChunk, setTrackedChunk] = useState(() => ({
    cx: spawnChunk.cx,
    cz: spawnChunk.cz,
    forSpawnKey: spawnKey,
  }));
  const playerChunk =
    trackedChunk.forSpawnKey === spawnKey
      ? trackedChunk
      : { cx: spawnChunk.cx, cz: spawnChunk.cz, forSpawnKey: spawnKey };

  const controlsLocked =
    paused ||
    (mode === 'racing' &&
      (raceStatus === 'lobby' || raceStatus === 'countdown' || raceStatus === 'finished')) ||
    (mode === 'combat' &&
      (combatStatus === 'lobby' || combatStatus === 'countdown' || combatStatus === 'finished'));

  return (
    <div className="h-full w-full" style={colorFilterCss === 'none' ? undefined : { filter: colorFilterCss }}>
      <CanvasErrorBoundary>
      <Canvas
        shadows={preset.shadows ? { type: THREE.PCFShadowMap } : false}
        dpr={maxDpr * resScale}
        gl={{
          antialias: false,
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.08,
        }}
        camera={{ fov: 58, near: 0.4, far: preset.farClip }}
        className="h-full w-full select-none"
      >
        <SceneReady />
        <AdaptiveResolution scale={resScale} onChange={setResScale} />
        {mode !== 'combat' ? <SkyAndWeather /> : null}

        <Physics
          gravity={[0, -20, 0]}
          timeStep={1 / 60}
          interpolate
          numSolverIterations={6}
          numInternalPgsIterations={2}
          paused={paused}
        >
          {mode !== 'combat' ? (
            <>
              <WorldChunkTracker
                key={spawnKey}
                initialChunk={spawnChunk}
                onChunkChange={(cx, cz) => setTrackedChunk({ cx, cz, forSpawnKey: spawnKey })}
              />
              <TerrainChunks
                playerChunkX={playerChunk.cx}
                playerChunkZ={playerChunk.cz}
                viewRadius={preset.chunkViewRadius}
              />
              <VegetationSystem
                playerChunkX={playerChunk.cx}
                playerChunkZ={playerChunk.cz}
                viewRadius={preset.chunkViewRadius}
              />
              <WetRoadReflection />
              <RoadScenery
                playerChunkX={playerChunk.cx}
                playerChunkZ={playerChunk.cz}
              />
              <Landmarks />
              {mode === 'open_world' && <StuntParks />}
              <ZoneDressing />
              <CoastZone />
              <ExhaustBackfire />
              <ArticulatedIKProps />
              <CrowdAndPolice />
              <Airfield />
              <BoostPads />
              <RepairGarages />
              <WorldArchitecture
                playerChunkX={playerChunk.cx}
                playerChunkZ={playerChunk.cz}
              />
            </>
          ) : (
            <Suspense fallback={null}>
              <CombatArenaScene
                arenaId={selectedArenaId}
                pickupCooldownsRef={pickupCooldownsRef}
              />
            </Suspense>
          )}

          <Suspense fallback={null}>
            <PlayerCar
              spawnPosition={spawn.pos}
              spawnHeading={spawn.heading}
              controlsLocked={controlsLocked}
              targetCandidatesRef={targetCandidatesRef}
              onPlayerFireNetwork={(weapon, payload) => {
                multiplayerClient.sendWeaponFire(weapon, payload);
              }}
            />
          </Suspense>

          <Suspense fallback={null}>
            <TrafficAndCombatManager
              initialSpawnPos={spawn.pos}
              targetCandidatesRef={targetCandidatesRef}
              pickupCooldownsRef={pickupCooldownsRef}
              onRemoteHit={(targetSessionId, damage) => {
                multiplayerClient.sendRemoteHit(targetSessionId, damage);
              }}
            />
          </Suspense>

          <RacingManager
            onSendRaceProgress={(lap, cp, finished, finishTimeMs) => {
              multiplayerClient.sendRaceProgress(lap, cp, finished, finishTimeMs);
            }}
          />

          <CombatVFXRenderer />
          {/* Lower the preset only after resolution scaling is exhausted */}
          {resScale <= 0.66 ? <QualityGovernor /> : null}
        </Physics>

        <PostFX />

        <LiveMirrorsRenderer />
      </Canvas>
      </CanvasErrorBoundary>
    </div>
  );
}
