'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Crosshair,
  Flame,
  Pause,
  Star,
  Trophy,
  Compass,
  Camera,
  CloudRain,
  Snowflake,
  Sun,
  CloudFog,
  Navigation,
  X,
  Wrench,
  Eye,
  EyeOff,
  Gamepad2,
  Lightbulb,
  Volume2,
  Zap,
  Music,
  Aperture,
} from 'lucide-react';
import {
  useGameStore,
  type PhotoFilter,
  type WeaponSlot,
  type WeatherMode,
} from '../engine/store';
import { liveTelemetry } from '../engine/telemetry';
import { triggerHapticImpact } from '../engine/haptics';
import { GTAMinimap } from './GTAMinimap';
import { WorldMapModal } from './WorldMapModal';
import { getTrackById } from '../racing/tracks';
import { multiplayerClient } from '../multiplayer/colyseusClient';
import { audioEngine } from '../engine/audio';
import { GameLogo } from './GameLogo';

function formatRaceTime(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const hundredths = Math.floor((ms % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

export function GameplayHUD() {
  const mode = useGameStore((s) => s.mode);
  const paused = useGameStore((s) => s.paused);
  const setPaused = useGameStore((s) => s.setPaused);
  const setScreen = useGameStore((s) => s.setScreen);
  const startMode = useGameStore((s) => s.startMode);

  const activeWeapon = useGameStore((s) => s.activeWeapon);
  const setActiveWeapon = useGameStore((s) => s.setActiveWeapon);
  const mgAmmo = useGameStore((s) => s.mgAmmo);
  const missileAmmo = useGameStore((s) => s.missileAmmo);
  const mineAmmo = useGameStore((s) => s.mineAmmo);
  const wantedLevel = useGameStore((s) => s.wantedLevel);
  const wantedEvadePct = useGameStore((s) => s.wantedEvadePct);
  const kills = useGameStore((s) => s.kills);
  const killFeed = useGameStore((s) => s.killFeed);
  const respawnTimerSec = useGameStore((s) => s.respawnTimerSec);

  const selectedTrackId = useGameStore((s) => s.selectedTrackId);
  const raceStatus = useGameStore((s) => s.raceStatus);
  const raceCountdown = useGameStore((s) => s.raceCountdown);
  const raceLap = useGameStore((s) => s.raceLap);
  const raceTotalLaps = useGameStore((s) => s.raceTotalLaps);
  const raceCheckpoint = useGameStore((s) => s.raceCheckpoint);
  const raceTotalCheckpoints = useGameStore((s) => s.raceTotalCheckpoints);
  const racePosition = useGameStore((s) => s.racePosition);
  const raceTotalRacers = useGameStore((s) => s.raceTotalRacers);
  const raceElapsedMs = useGameStore((s) => s.raceElapsedMs);
  const raceDistanceRemainingM = useGameStore((s) => s.raceDistanceRemainingM);
  const raceLastSplitDeltaMs = useGameStore((s) => s.raceLastSplitDeltaMs);
  const raceResults = useGameStore((s) => s.raceResults);
  const radioStation = useGameStore((s) => s.radioStation);
  const cycleRadioStation = useGameStore((s) => s.cycleRadioStation);
  const photoMode = useGameStore((s) => s.photoMode);
  const photoFilter = useGameStore((s) => s.photoFilter);
  const setPhotoMode = useGameStore((s) => s.setPhotoMode);
  const setPhotoFilter = useGameStore((s) => s.setPhotoFilter);

  const combatStatus = useGameStore((s) => s.combatStatus);
  const combatTimeRemainingSec = useGameStore((s) => s.combatTimeRemainingSec);
  const combatScore = useGameStore((s) => s.combatScore);
  const combatAliveCount = useGameStore((s) => s.combatAliveCount);
  const combatResults = useGameStore((s) => s.combatResults);
  const multiplayerRoomCode = useGameStore((s) => s.multiplayerRoomCode);
  const multiplayerPlayerCount = useGameStore((s) => s.multiplayerPlayerCount);

  const weather = useGameStore((s) => s.weather);
  const setWeather = useGameStore((s) => s.setWeather);
  const timeOfDay = useGameStore((s) => s.timeOfDay);
  const setTimeOfDay = useGameStore((s) => s.setTimeOfDay);
  const cameraStyle = useGameStore((s) => s.cameraStyle);
  const cycleCameraStyle = useGameStore((s) => s.cycleCameraStyle);
  const showMirrors = useGameStore((s) => s.showMirrors);
  const toggleMirrors = useGameStore((s) => s.toggleMirrors);
  const showWeapons = useGameStore((s) => s.showWeapons);
  const toggleWeapons = useGameStore((s) => s.toggleWeapons);
  const headlightsMode = useGameStore((s) => s.headlightsMode);
  const toggleHeadlights = useGameStore((s) => s.toggleHeadlights);
  const openInWorldGarage = useGameStore((s) => s.openInWorldGarage);
  const controllerConnected = useGameStore((s) => s.controllerConnected);
  const setControllerModalOpen = useGameStore((s) => s.setControllerModalOpen);
  const touchControlMode = useGameStore((s) => s.touchControlMode);
  const setTouchControlMode = useGameStore((s) => s.setTouchControlMode);

  const [worldMapOpen, setWorldMapOpen] = useState(false);
  const [wheelSteerDeg, setWheelSteerDeg] = useState(0);
  const wheelDragRef = useRef<{ active: boolean; centerX: number; centerY: number }>({
    active: false,
    centerX: 0,
    centerY: 0,
  });

  // Tilt-gyro steering on iOS/Android when touchControlMode === 'tilt'
  useEffect(() => {
    if (touchControlMode !== 'tilt' || typeof window === 'undefined') {
      return;
    }
    const onOrientation = (ev: DeviceOrientationEvent) => {
      const beta = ev.beta ?? 0;
      const gamma = ev.gamma ?? 0;
      const isLandscape = window.innerWidth > window.innerHeight;
      const tiltDeg = isLandscape ? beta : gamma;
      const norm = Math.max(-1, Math.min(1, -tiltDeg / 32));
      liveTelemetry.touchInput.steer = Math.abs(norm) < 0.06 ? 0 : norm;
    };
    window.addEventListener('deviceorientation', onOrientation);
    return () => {
      window.removeEventListener('deviceorientation', onOrientation);
      liveTelemetry.touchInput.steer = 0;
    };
  }, [touchControlMode]);

  // High-frequency 20Hz UI sync from telemetry singleton
  const [hudData, setHudData] = useState({
    speedKmh: 0,
    rpm: 950,
    gear: 'N',
    nitro: 100,
    isDrifting: false,
    isNitroActive: false,
    fps: 60,
    lockTarget: liveTelemetry.lockTarget,
    destination: liveTelemetry.destination,
    destDistanceM: 0,
    timeStr: '14:30',
    headlightsOn: false,
    activeStuntLabel: null as string | null,
    stuntSubLabel: null as string | null,
    stuntCombo: 0,
    nearbyGarageName: null as string | null,
    crashFlashOpacity: 0,
    slowMoActive: false,
    slowMoIntensity: 0,
    slowMoSpeedKmh: 0,
  });

  useEffect(() => {
    const id = setInterval(() => {
      const dest = liveTelemetry.destination;
      const distM = dest
        ? dest.roadDistanceM ?? Math.round(Math.hypot(dest.x - liveTelemetry.x, dest.z - liveTelemetry.z))
        : 0;
      if (dest && Math.hypot(dest.x - liveTelemetry.x, dest.z - liveTelemetry.z) < 18) {
        liveTelemetry.destination = null;
      }
      const hrs = Math.floor(liveTelemetry.timeOfDay) % 24;
      const mins = Math.floor((liveTelemetry.timeOfDay - Math.floor(liveTelemetry.timeOfDay)) * 60);
      const sinceCrashMs = performance.now() - liveTelemetry.lastCrashAt;
      const slowMoActive = performance.now() < liveTelemetry.crashSlowMoUntil;
      const crashFlashOpacity = slowMoActive
        ? Math.max(0.28, (1 - liveTelemetry.timeScale) * 0.78)
        : sinceCrashMs < 460
          ? Math.max(0, (1 - sinceCrashMs / 460) * 0.72 * liveTelemetry.lastCrashIntensity)
          : 0;

      setHudData({
        speedKmh: liveTelemetry.speedKmh,
        rpm: liveTelemetry.rpm,
        gear: liveTelemetry.gear,
        nitro: liveTelemetry.nitro,
        isDrifting: liveTelemetry.isDrifting,
        isNitroActive: liveTelemetry.isNitroActive,
        fps: liveTelemetry.fps,
        lockTarget: { ...liveTelemetry.lockTarget },
        destination: liveTelemetry.destination ? { ...liveTelemetry.destination } : null,
        destDistanceM: distM,
        timeStr: `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`,
        headlightsOn: liveTelemetry.headlightsOn,
        activeStuntLabel: liveTelemetry.activeStuntLabel,
        stuntSubLabel: liveTelemetry.stuntSubLabel,
        stuntCombo: liveTelemetry.stuntCombo,
        nearbyGarageName: liveTelemetry.nearbyGarageName,
        crashFlashOpacity,
        slowMoActive,
        slowMoIntensity: liveTelemetry.crashSlowMoIntensity,
        slowMoSpeedKmh: liveTelemetry.crashImpactSpeedKmh,
      });
    }, 50);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'KeyM' && mode !== 'combat') {
        audioEngine.playUiClick();
        setWorldMapOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode]);

  const rpmPct = Math.max(0, Math.min(1, hudData.rpm / 8000));
  const arcLen = 203;
  const rpmStrokeOffset = arcLen - rpmPct * arcLen;
  const isRedline = hudData.rpm >= 6000;

  const track = getTrackById(selectedTrackId);

  const capturePhoto = () => {
    const canvas = document.querySelector('canvas');
    if (!canvas) return;
    try {
      const url = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `extreme-drive-${Date.now()}.png`;
      a.click();
    } catch {
      // ignore tainted canvas
    }
  };

  if (photoMode) {
    const filterCss =
      photoFilter === 'noir'
        ? 'grayscale(1) contrast(1.2)'
        : photoFilter === 'cyber'
          ? 'saturate(1.6) hue-rotate(15deg) contrast(1.1)'
          : photoFilter === 'golden'
            ? 'sepia(0.35) saturate(1.35) brightness(1.05)'
            : 'none';
    return (
      <div
        className="pointer-events-none fixed inset-0 z-30 flex flex-col justify-between p-4"
        style={{ backdropFilter: filterCss }}
      >
        <div className="pointer-events-auto flex items-center justify-between rounded-xl bg-slate-950/85 border border-cyan-500/40 px-4 py-2.5 text-white">
          <div className="flex items-center gap-2 text-xs font-black uppercase tracking-widest text-cyan-400">
            <Aperture className="h-4 w-4" /> Photo Mode
          </div>
          <div className="flex items-center gap-1.5">
            {(['natural', 'noir', 'cyber', 'golden'] as PhotoFilter[]).map((f) => (
              <button
                key={f}
                onClick={() => setPhotoFilter(f)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold uppercase ${
                  photoFilter === f ? 'bg-cyan-500 text-slate-950' : 'bg-slate-800 text-slate-300'
                }`}
              >
                {f}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={capturePhoto}
              className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-black text-slate-950 hover:bg-emerald-400"
            >
              Snap PNG
            </button>
            <button
              onClick={() => setPhotoMode(false)}
              className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-bold hover:bg-slate-700"
            >
              Exit [P]
            </button>
          </div>
        </div>
      </div>
    );
  }

  const exitToMenu = async () => {
    audioEngine.silenceGameplay();
    audioEngine.playUiClick();
    await multiplayerClient.leaveActiveRoom();
    setPaused(false);
    setScreen('menu');
  };

  return (
    <div className="pointer-events-none fixed inset-0 z-20 overflow-hidden font-sans text-white safe-area-inset">
      {/* HIGH-SPEED MOTION & NITRO PERIPHERAL SPEED VIGNETTE */}
      {(hudData.isNitroActive || hudData.speedKmh > 110) && (
        <div
          className="pointer-events-none absolute inset-0 transition-opacity duration-150"
          style={{
            opacity: hudData.isNitroActive ? 1 : Math.min(0.75, (hudData.speedKmh - 110) / 40),
            background: hudData.isNitroActive
              ? 'radial-gradient(circle, rgba(0,0,0,0) 58%, rgba(14,165,233,0.22) 86%, rgba(56,189,248,0.42) 100%)'
              : 'radial-gradient(circle, rgba(0,0,0,0) 64%, rgba(15,23,42,0.18) 88%, rgba(255,255,255,0.14) 100%)',
          }}
        />
      )}

      {/* CRASH IMPACT SHOCKWAVE VIGNETTE & HIGH-SPEED SLOW-MO CINEMATIC LETTERBOX (#20) */}
      {hudData.crashFlashOpacity > 0.02 && (
        <div
          className="pointer-events-none absolute inset-0 transition-opacity duration-75"
          style={{
            opacity: hudData.crashFlashOpacity,
            background:
              'radial-gradient(circle, rgba(0,0,0,0) 42%, rgba(239,68,68,0.58) 88%, rgba(245,158,11,0.78) 100%)',
          }}
        />
      )}
      {hudData.slowMoActive && (
        <>
          <div className="pointer-events-none absolute inset-x-0 top-0 h-10 bg-gradient-to-b from-black/85 to-transparent transition-all duration-200" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black/85 to-transparent transition-all duration-200" />
          <div className="pointer-events-none absolute top-20 inset-x-0 flex justify-center">
            <div className="flex items-center gap-2 rounded-full border border-red-400/60 bg-slate-950/85 px-4 py-1 text-[11px] font-black uppercase tracking-[0.2em] text-red-300 shadow-[0_0_25px_rgba(239,68,68,0.6)] animate-pulse">
              <span>HIGH-SPEED CRASH</span>
              <span className="text-amber-300">• {hudData.slowMoSpeedKmh} KM/H •</span>
              <span className="text-cyan-300">SLOW-MO</span>
            </div>
          </div>
        </>
      )}

      {/* COCKPIT FIRST-PERSON WINDSHIELD FRAME */}
      {cameraStyle === 'cockpit' && (
        <div className="pointer-events-none absolute inset-0 border-x-[12px] border-t-[8px] border-b-[16px] border-slate-950/75 shadow-[inset_0_0_65px_rgba(0,0,0,0.55)]" />
      )}

      {/* AUTO-LOCKING MISSILE TARGETING RETICLE (Strictly hidden when Weapons are stowed!) */}
      {mode !== 'racing' &&
        showWeapons &&
        activeWeapon === 'missile' &&
        hudData.lockTarget.targetId &&
        hudData.lockTarget.visible && (
          <div
            className="absolute -translate-x-1/2 -translate-y-1/2 transition-transform duration-75"
            style={{
              left: `${hudData.lockTarget.screenX * 100}%`,
              top: `${hudData.lockTarget.screenY * 100}%`,
            }}
          >
            <div
              className={`relative flex h-16 w-16 items-center justify-center rounded-lg border-2 transition-colors ${
                hudData.lockTarget.locked
                  ? 'border-red-500 bg-red-500/15 shadow-[0_0_24px_rgba(239,68,68,0.85)]'
                  : 'border-amber-400 bg-amber-400/10 animate-pulse'
              }`}
              style={{
                transform: `scale(${1.35 - hudData.lockTarget.lockProgress * 0.35}) rotate(${
                  hudData.lockTarget.locked ? 45 : 0
                }deg)`,
              }}
            >
              <Crosshair
                className={`h-6 w-6 ${
                  hudData.lockTarget.locked ? 'text-red-400 -rotate-45' : 'text-amber-300'
                }`}
              />
            </div>
            <div className="mt-1.5 flex flex-col items-center text-center">
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] font-black tracking-wider ${
                  hudData.lockTarget.locked ? 'bg-red-600 text-white' : 'bg-amber-500 text-slate-950'
                }`}
              >
                {hudData.lockTarget.locked ? 'MISSILE LOCKED' : 'LOCKING...'} • {hudData.lockTarget.distance}m
              </span>
              <span className="mt-0.5 text-[10px] font-semibold text-slate-200 drop-shadow">
                {hudData.lockTarget.targetName}
              </span>
              <div className="mt-0.5 h-1.5 w-16 rounded-full bg-slate-900/90 overflow-hidden border border-slate-700">
                <div
                  className="h-full bg-red-500"
                  style={{ width: `${hudData.lockTarget.healthPct * 100}%` }}
                />
              </div>
            </div>
          </div>
        )}

      {/* TOP BAR: Mode Info, Quick Controls, Wanted Stars, Race/Combat Stats */}
      <div className="flex items-start justify-between p-4">
        {/* Top-Left: Racing HUD or Combat Info or Open World Quick Env */}
        <div className="flex flex-col gap-2">
          {mode === 'racing' && (
            <div className="rounded-xl bg-slate-950/80 backdrop-blur-md border border-cyan-500/30 px-4 py-3 shadow-xl">
              <div className="text-[11px] font-bold uppercase tracking-widest text-cyan-400">
                {track.name}
              </div>
              <div className="mt-1 flex items-baseline gap-5">
                <div>
                  <span className="text-[11px] text-slate-400 uppercase block">Pos</span>
                  <span className="text-3xl font-black text-amber-400">
                    {racePosition}
                    <span className="text-sm text-slate-400">/{raceTotalRacers}</span>
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-slate-400 uppercase block">Lap</span>
                  <span className="text-2xl font-bold">
                    {raceLap}
                    <span className="text-sm text-slate-400">/{raceTotalLaps}</span>
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-slate-400 uppercase block">Checkpoint</span>
                  <span className="text-xl font-bold text-cyan-300">
                    {raceCheckpoint}/{raceTotalCheckpoints}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-slate-400 uppercase block">Time</span>
                  <span className="font-mono text-xl font-bold">{formatRaceTime(raceElapsedMs)}</span>
                </div>
              </div>
              <div className="mt-1 text-xs text-slate-400 flex items-center gap-2">
                <span className="flex items-center gap-1.5">
                  <Compass className="h-3.5 w-3.5 text-cyan-400" /> Next Gate: {raceDistanceRemainingM}m
                </span>
                {raceLastSplitDeltaMs !== null && (
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                      raceLastSplitDeltaMs <= 0
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-rose-500/20 text-rose-300'
                    }`}
                  >
                    {raceLastSplitDeltaMs <= 0 ? '' : '+'}
                    {(raceLastSplitDeltaMs / 1000).toFixed(2)}s vs PB
                  </span>
                )}
              </div>
            </div>
          )}

          {mode === 'combat' && (
            <div className="rounded-xl bg-slate-950/80 backdrop-blur-md border border-orange-500/35 px-4 py-3 shadow-xl flex items-center gap-5">
              <div>
                <span className="text-[10px] text-slate-400 uppercase block">Time Left</span>
                <span className="font-mono text-2xl font-black text-orange-400">
                  {Math.floor(combatTimeRemainingSec / 60)}:
                  {String(combatTimeRemainingSec % 60).padStart(2, '0')}
                </span>
              </div>
              <div>
                <span className="text-[10px] text-slate-400 uppercase block">Score</span>
                <span className="text-2xl font-black text-white">{combatScore}</span>
              </div>
              <div>
                <span className="text-[10px] text-slate-400 uppercase block">Kills</span>
                <span className="text-2xl font-black text-emerald-400">{kills}</span>
              </div>
              <div>
                <span className="text-[10px] text-slate-400 uppercase block">Rivals</span>
                <span className="text-2xl font-black text-cyan-300">{combatAliveCount}</span>
              </div>
            </div>
          )}

          {mode === 'open_world' && (
            <div className="flex flex-col gap-2">
              <div className="pointer-events-auto flex items-center gap-2 rounded-xl bg-slate-950/75 backdrop-blur-md border border-slate-700/70 px-3 py-2 shadow-lg">
                <span className="text-[11px] font-bold uppercase tracking-wider text-cyan-400 mr-1">
                  Free Drive
                </span>
                {(['clear', 'rain', 'snow', 'fog'] as WeatherMode[]).map((w) => (
                  <button
                    key={w}
                    onClick={() => setWeather(w)}
                    title={`Weather: ${w}`}
                    className={`rounded-md p-1.5 text-xs transition ${
                      weather === w ? 'bg-cyan-500 text-slate-950' : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {w === 'clear' && <Sun className="h-3.5 w-3.5" />}
                    {w === 'rain' && <CloudRain className="h-3.5 w-3.5" />}
                    {w === 'snow' && <Snowflake className="h-3.5 w-3.5" />}
                    {w === 'fog' && <CloudFog className="h-3.5 w-3.5" />}
                  </button>
                ))}
                <button
                  onClick={() => setTimeOfDay(timeOfDay > 6 && timeOfDay < 18 ? 22.5 : 12.5)}
                  title="Jump between Noon and Midnight (full 60s cycle active)"
                  className="rounded-md bg-slate-800/80 px-2 py-1 text-[11px] font-mono font-semibold text-slate-200 hover:bg-slate-700"
                >
                  {hudData.timeStr} • {timeOfDay > 6 && timeOfDay < 18 ? '☀️' : '🌙'}
                </button>
              </div>
              {hudData.nearbyGarageName && (
                <button
                  onClick={() => {
                    audioEngine.playUiClick();
                    audioEngine.silenceGameplay();
                    openInWorldGarage();
                  }}
                  className="pointer-events-auto flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 border border-emerald-300 px-3.5 py-2 text-xs font-black uppercase tracking-wide text-slate-950 shadow-xl animate-pulse"
                >
                  <Wrench className="h-4 w-4" /> [G] Customize Car at {hudData.nearbyGarageName}
                </button>
              )}
              {hudData.destination && (
                <div className="pointer-events-auto flex items-center gap-2 rounded-xl bg-slate-950/85 border border-amber-400/50 px-3 py-1.5 shadow-lg">
                  <Navigation className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                  <div className="text-xs font-bold text-amber-200">
                    {hudData.destination.label} •{' '}
                    <span className="font-mono text-white">{hudData.destDistanceM}m</span>
                  </div>
                  <button
                    onClick={() => {
                      audioEngine.playUiClick();
                      liveTelemetry.destination = null;
                    }}
                    className="ml-1 rounded bg-slate-800 p-0.5 text-slate-300 hover:text-white"
                    title="Clear GPS Pin"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Top-Right: Wanted Stars + Multiplayer Badge + Controls + Pause */}
        <div className="flex flex-col items-end gap-2">
          <div className="pointer-events-auto flex flex-wrap justify-end items-center gap-1.5">
            {multiplayerRoomCode && (
              <div className="rounded-lg bg-emerald-500/20 border border-emerald-400/50 px-3 py-1.5 text-xs font-bold text-emerald-300">
                ONLINE • CODE: {multiplayerRoomCode} ({multiplayerPlayerCount} Players)
              </div>
            )}
            <div className="rounded-lg bg-slate-950/75 px-2.5 py-1.5 text-[11px] font-mono text-slate-300 border border-slate-700/60">
              {hudData.fps} FPS
            </div>
            <button
              onClick={() => {
                audioEngine.playUiClick();
                toggleMirrors();
              }}
              title="Toggle Back & Side Mirrors (Dr. Driving view)"
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                showMirrors
                  ? 'bg-cyan-500 text-slate-950 border-cyan-300'
                  : 'bg-slate-950/80 border-slate-700 text-slate-200 hover:bg-slate-800'
              }`}
            >
              Mirrors
            </button>
            {mode !== 'racing' && (
              <button
                onClick={() => {
                  audioEngine.playUiClick();
                  toggleWeapons();
                }}
                title="Show or Hide & Lock Guns/Missiles [V]"
                className={`flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                  showWeapons
                    ? 'bg-slate-950/80 border-amber-400/50 text-amber-300 hover:bg-slate-800'
                    : 'bg-red-950/85 border-red-500/50 text-red-300 hover:bg-red-900'
                }`}
              >
                {showWeapons ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                {showWeapons ? 'Hide Weapons [V]' : 'Weapons Hidden [V]'}
              </button>
            )}
            <button
              onClick={() => {
                audioEngine.playUiClick();
                toggleHeadlights();
              }}
              title="Headlights Mode: Auto / On / Off [H]"
              className={`flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                hudData.headlightsOn
                  ? 'bg-amber-400 text-slate-950 border-amber-200'
                  : 'bg-slate-950/80 border-slate-700 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <Lightbulb className="h-3.5 w-3.5" />
              {headlightsMode.toUpperCase()} [H]
            </button>
            <button
              onPointerDown={() => {
                audioEngine.resume();
                liveTelemetry.hornActive = true;
                audioEngine.setHorn(true);
              }}
              onPointerUp={() => {
                liveTelemetry.hornActive = false;
                audioEngine.setHorn(false);
              }}
              onPointerLeave={() => {
                liveTelemetry.hornActive = false;
                audioEngine.setHorn(false);
              }}
              title="Hold to Honk Horn [B]"
              className="flex items-center gap-1 rounded-lg bg-slate-950/80 border border-slate-700 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 active:bg-amber-500 active:text-slate-950"
            >
              <Volume2 className="h-3.5 w-3.5 text-cyan-400" /> Horn [B]
            </button>
            <button
              onClick={cycleCameraStyle}
              className="flex items-center gap-1.5 rounded-lg bg-slate-950/80 border border-slate-700 px-3 py-1.5 text-xs font-semibold hover:bg-slate-800"
              title="Cycle Camera Angle: Chase / Far / Hood / Bumper / Interior / Side"
            >
              <Camera className="h-3.5 w-3.5 text-cyan-400" />{' '}
              {cameraStyle === 'cockpit' ? 'INTERIOR [C]' : `${cameraStyle.toUpperCase()} [C]`}
            </button>
            <button
              onClick={() => {
                audioEngine.playUiClick();
                setControllerModalOpen(true);
              }}
              title="Pair Phone Emulator via QR Barcode"
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                controllerConnected
                  ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-300'
                  : 'border-slate-700 bg-slate-950/80 text-cyan-300 hover:bg-slate-800'
              }`}
            >
              <Gamepad2 className="h-3.5 w-3.5" />
              {controllerConnected ? 'Phone Pad ✓' : 'Phone QR'}
            </button>
            <button
              onClick={() => {
                audioEngine.resume();
                audioEngine.playUiClick();
                cycleRadioStation();
              }}
              title="Cycle Car Radio Station [N]"
              className={`flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                radioStation !== 'off'
                  ? 'bg-fuchsia-500/25 border-fuchsia-400/60 text-fuchsia-200'
                  : 'bg-slate-950/80 border-slate-700 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <Music className="h-3.5 w-3.5" />
              {radioStation === 'off' ? 'Radio [N]' : radioStation.replace('_', ' ').toUpperCase()}
            </button>
            <button
              onClick={() => {
                audioEngine.playUiClick();
                setPhotoMode(true);
              }}
              title="Photo Mode [P]"
              className="flex items-center gap-1 rounded-lg bg-slate-950/80 border border-slate-700 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800"
            >
              <Aperture className="h-3.5 w-3.5 text-cyan-400" /> Photo [P]
            </button>
            <button
              onClick={() => {
                const next = !paused;
                if (next) audioEngine.silenceGameplay();
                else audioEngine.resume();
                audioEngine.playUiClick();
                setPaused(next);
              }}
              className="flex items-center gap-1.5 rounded-lg bg-slate-950/80 border border-slate-700 px-3 py-1.5 text-xs font-semibold hover:bg-slate-800"
            >
              <Pause className="h-3.5 w-3.5" /> Menu [ESC]
            </button>
          </div>

          {/* GTA Wanted Level Stars + Evasion & Garage Clear Info */}
          {mode === 'open_world' && wantedLevel > 0 && (
            <div className="flex flex-col items-end gap-1 rounded-lg bg-slate-950/90 px-3 py-2 border border-red-500/60 shadow-lg">
              <div className="flex items-center gap-1">
                <span className="text-[10px] font-bold text-red-400 mr-1 uppercase">Wanted</span>
                {Array.from({ length: 5 }).map((_, i) => (
                  <Star
                    key={i}
                    className={`h-4 w-4 ${
                      i < wantedLevel ? 'fill-amber-400 text-amber-400 animate-pulse' : 'text-slate-700'
                    }`}
                  />
                ))}
              </div>
              <div className="w-40 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-amber-400 to-emerald-400 transition-all duration-150"
                  style={{ width: `${wantedEvadePct}%` }}
                />
              </div>
              <div className="text-[9px] font-semibold text-slate-300">
                {wantedEvadePct > 5
                  ? `EVADING (${wantedEvadePct}%) — STAY CLEAR`
                  : 'DRIVE TO GREEN GARAGE BAY OR OUTRUN POLICE'}
              </div>
            </div>
          )}

          {/* Kill Feed */}
          <div className="flex flex-col items-end gap-1 mt-1">
            {killFeed.slice(0, 4).map((item) => (
              <div
                key={item.id}
                className="rounded-md bg-slate-950/80 border border-slate-700/70 px-2.5 py-1 text-xs font-semibold text-slate-100 shadow"
              >
                {item.text}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* STUNT BONUS BANNER + COMBO ANIMATION (#10, #20) */}
      {hudData.activeStuntLabel && (
        <div className="pointer-events-none absolute top-28 inset-x-0 flex flex-col items-center">
          <div className="relative overflow-hidden flex items-center gap-2.5 rounded-full border-2 border-yellow-100/80 bg-gradient-to-r from-amber-500 via-yellow-300 to-cyan-400 px-6 py-2 text-base font-black italic uppercase tracking-wider text-slate-950 shadow-[0_0_38px_rgba(250,204,21,0.9)] animate-bounce">
            <Zap className="h-5 w-5 fill-slate-950 animate-spin" style={{ animationDuration: '1.8s' }} />
            <span>{hudData.activeStuntLabel}</span>
            {hudData.stuntCombo > 1 && (
              <span className="rounded-full bg-slate-950 px-2 py-0.5 text-[11px] font-black not-italic text-amber-300">
                {hudData.stuntCombo}X COMBO
              </span>
            )}
          </div>
          {hudData.stuntSubLabel && (
            <div className="mt-1 rounded-full bg-slate-950/90 border border-amber-400/60 px-3.5 py-0.5 text-[10px] font-bold uppercase tracking-widest text-amber-300 shadow-lg">
              {hudData.stuntSubLabel}
            </div>
          )}
        </div>
      )}

      {/* ONLINE LOBBY OVERLAY (WAITING FOR PLAYERS / HOST START) */}
      {((mode === 'racing' && raceStatus === 'lobby') ||
        (mode === 'combat' && combatStatus === 'lobby')) && (
        <div className="pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs">
          <div className="rounded-2xl bg-slate-900 border border-cyan-500/40 p-6 text-center shadow-2xl max-w-md w-full">
            <div className="text-xs font-bold uppercase tracking-widest text-cyan-400">
              Online Room Lobby
            </div>
            <h2 className="mt-1 text-2xl font-black">
              {multiplayerPlayerCount} Player{multiplayerPlayerCount === 1 ? '' : 's'} Connected
            </h2>
            {multiplayerRoomCode && (
              <div className="mt-3 rounded-xl bg-slate-950 border border-slate-800 px-4 py-2 text-xs">
                Share Invite Code:{' '}
                <span className="font-mono text-base font-black text-amber-400 tracking-widest">
                  {multiplayerRoomCode}
                </span>
              </div>
            )}
            <div className="mt-5 flex gap-3 justify-center">
              <button
                onClick={() => multiplayerClient.sendStartMatch()}
                className="rounded-xl bg-cyan-500 px-6 py-2.5 text-sm font-black text-slate-950 hover:bg-cyan-400"
              >
                Start Match Now
              </button>
              <button
                onClick={exitToMenu}
                className="rounded-xl bg-slate-800 px-4 py-2.5 text-sm font-bold hover:bg-slate-700"
              >
                Leave
              </button>
            </div>
          </div>
        </div>
      )}

      {/* COUNTDOWN OVERLAY */}
      {((mode === 'racing' && raceStatus === 'countdown') ||
        (mode === 'combat' && combatStatus === 'countdown')) && (
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="text-8xl font-black italic tracking-tighter text-amber-400 drop-shadow-[0_6px_32px_rgba(245,158,11,0.75)] animate-bounce">
            {mode === 'racing' ? (raceCountdown > 0 ? raceCountdown : 'GO!') : 'READY!'}
          </div>
        </div>
      )}

      {/* RESPAWN OVERLAY */}
      {respawnTimerSec > 0 && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-red-950/40 backdrop-blur-xs">
          <div className="text-4xl font-black uppercase tracking-wider text-red-400">
            Vehicle Wrecked
          </div>
          <div className="mt-2 text-lg font-semibold text-white">
            Respawning in {respawnTimerSec.toFixed(1)}s...
          </div>
        </div>
      )}

      {/* BOTTOM HUD: Minimap (Left), Controls Hint + Weapons (Center), Speedometer (Right) */}
      <div className="absolute inset-x-0 bottom-0 flex items-end justify-between p-4">
        {/* Bottom-Left: Clickable GTA 5-Style Circular Minimap */}
        <GTAMinimap onOpenWorldMap={() => setWorldMapOpen(true)} />

        {/* Bottom-Center: Weapon Bar (Locked/Hidden State Supported!) & Controls Legend */}
        <div className="flex flex-col items-center gap-2 mb-1">
          {mode !== 'racing' && (
            showWeapons ? (
              <div className="pointer-events-auto flex items-center gap-2 rounded-xl bg-slate-950/85 backdrop-blur-md border border-slate-700/80 p-1.5 shadow-xl">
                {(
                  [
                    { id: 'mg', label: 'MG [1]', ammo: mgAmmo },
                    { id: 'missile', label: 'MISSILE [2]', ammo: missileAmmo },
                    { id: 'mine', label: 'MINE [3]', ammo: mineAmmo },
                  ] as Array<{ id: WeaponSlot; label: string; ammo: number }>
                ).map((w) => {
                  void w.ammo;
                  return (
                    <button
                      key={w.id}
                      onClick={() => setActiveWeapon(w.id)}
                      className={`rounded-lg px-3 py-1.5 text-left transition ${
                        activeWeapon === w.id
                          ? 'bg-cyan-500 text-slate-950 font-black'
                          : 'bg-slate-900/80 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      <div className="text-[10px] tracking-wider uppercase">{w.label}</div>
                      <div className="font-mono text-sm font-bold">∞ UNLIMITED</div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <button
                onClick={() => {
                  audioEngine.playUiClick();
                  toggleWeapons();
                }}
                className="pointer-events-auto flex items-center gap-2 rounded-xl bg-slate-950/85 border border-red-500/45 px-4 py-2 text-xs font-bold text-red-300 hover:bg-slate-900 shadow-lg"
              >
                <EyeOff className="h-4 w-4 text-red-400" />
                WEAPONS HIDDEN &amp; DISABLED — CLICK OR PRESS [V] TO EQUIP
              </button>
            )
          )}

          <div className="hidden md:flex items-center gap-2.5 rounded-full bg-slate-950/65 px-4 py-1 text-[11px] text-slate-300 border border-slate-800/80">
            <span>WASD Drive</span>
            <span>•</span>
            <span>SPACE Drift</span>
            <span>•</span>
            <span>SHIFT Nitro</span>
            <span>•</span>
            <span>B Horn</span>
            <span>•</span>
            <span>H Lights</span>
            {mode !== 'racing' && (
              <>
                <span>•</span>
                <span>F / Click Fire</span>
                <span>•</span>
                <span>V Weapons</span>
              </>
            )}
            <span>•</span>
            <span>M Map</span>
            <span>•</span>
            <span>C Camera</span>
          </div>

          {/* Mobile / Touch Controls Overlay (active on small screens) */}
          <div className="pointer-events-auto flex md:hidden flex-col items-center gap-1.5 touch-none select-none">
            <button
              type="button"
              onClick={() => {
                triggerHapticImpact('light');
                liveTelemetry.touchInput.steer = 0;
                setWheelSteerDeg(0);
                setTouchControlMode(
                  touchControlMode === 'buttons'
                    ? 'wheel'
                    : touchControlMode === 'wheel'
                      ? 'tilt'
                      : 'buttons'
                );
              }}
              className="rounded-full bg-slate-950/85 border border-cyan-500/40 px-2.5 py-0.5 text-[9px] font-black uppercase tracking-wider text-cyan-300"
            >
              Steer: {touchControlMode.toUpperCase()}
            </button>
            <div className="flex items-center gap-3">
              {touchControlMode === 'buttons' ? (
                <div className="flex gap-1.5">
                  <button
                    onPointerDown={(e) => {
                      try {
                        e.currentTarget.setPointerCapture(e.pointerId);
                      } catch {
                        // ignore
                      }
                      triggerHapticImpact('light');
                      liveTelemetry.touchInput.steer = 1;
                    }}
                    onPointerUp={(e) => {
                      try {
                        e.currentTarget.releasePointerCapture(e.pointerId);
                      } catch {
                        // ignore
                      }
                      liveTelemetry.touchInput.steer = 0;
                    }}
                    onPointerCancel={() => {
                      liveTelemetry.touchInput.steer = 0;
                    }}
                    className="h-12 w-12 touch-none rounded-xl bg-slate-900/85 border border-slate-600 font-black text-lg active:bg-cyan-500 active:text-slate-950"
                  >
                    ◀
                  </button>
                  <button
                    onPointerDown={(e) => {
                      try {
                        e.currentTarget.setPointerCapture(e.pointerId);
                      } catch {
                        // ignore
                      }
                      triggerHapticImpact('light');
                      liveTelemetry.touchInput.steer = -1;
                    }}
                    onPointerUp={(e) => {
                      try {
                        e.currentTarget.releasePointerCapture(e.pointerId);
                      } catch {
                        // ignore
                      }
                      liveTelemetry.touchInput.steer = 0;
                    }}
                    onPointerCancel={() => {
                      liveTelemetry.touchInput.steer = 0;
                    }}
                    className="h-12 w-12 touch-none rounded-xl bg-slate-900/85 border border-slate-600 font-black text-lg active:bg-cyan-500 active:text-slate-950"
                  >
                    ▶
                  </button>
                </div>
              ) : touchControlMode === 'wheel' ? (
                <div
                  onPointerDown={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    wheelDragRef.current = {
                      active: true,
                      centerX: rect.left + rect.width * 0.5,
                      centerY: rect.top + rect.height * 0.5,
                    };
                    try {
                      e.currentTarget.setPointerCapture(e.pointerId);
                    } catch {
                      // ignore
                    }
                    triggerHapticImpact('light');
                  }}
                  onPointerMove={(e) => {
                    if (!wheelDragRef.current.active) return;
                    const dx = e.clientX - wheelDragRef.current.centerX;
                    const steer = Math.max(-1, Math.min(1, -dx / 42));
                    liveTelemetry.touchInput.steer = steer;
                    setWheelSteerDeg(-steer * 95);
                  }}
                  onPointerUp={() => {
                    wheelDragRef.current.active = false;
                    liveTelemetry.touchInput.steer = 0;
                    setWheelSteerDeg(0);
                  }}
                  onPointerCancel={() => {
                    wheelDragRef.current.active = false;
                    liveTelemetry.touchInput.steer = 0;
                    setWheelSteerDeg(0);
                  }}
                  className="flex h-16 w-16 touch-none items-center justify-center rounded-full border-4 border-cyan-400/80 bg-slate-950/85 shadow-lg"
                  style={{ transform: `rotate(${wheelSteerDeg}deg)` }}
                >
                  <div className="h-1.5 w-12 rounded-full bg-cyan-300" />
                </div>
              ) : (
                <div className="rounded-xl border border-cyan-500/40 bg-slate-950/80 px-3 py-2 text-[10px] font-bold uppercase text-cyan-300">
                  Tilt Active
                </div>
              )}
            <div className="flex gap-1.5">
              <button
                onPointerDown={(e) => {
                  try {
                    e.currentTarget.setPointerCapture(e.pointerId);
                  } catch {
                    // ignore
                  }
                  liveTelemetry.touchInput.throttle = -1;
                }}
                onPointerUp={(e) => {
                  try {
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  } catch {
                    // ignore
                  }
                  liveTelemetry.touchInput.throttle = 0;
                }}
                onPointerCancel={() => {
                  liveTelemetry.touchInput.throttle = 0;
                }}
                className="h-12 px-3 touch-none rounded-xl bg-red-900/85 border border-red-500/60 text-xs font-black"
              >
                BRK
              </button>
              <button
                onPointerDown={(e) => {
                  try {
                    e.currentTarget.setPointerCapture(e.pointerId);
                  } catch {
                    // ignore
                  }
                  liveTelemetry.touchInput.throttle = 1;
                }}
                onPointerUp={(e) => {
                  try {
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  } catch {
                    // ignore
                  }
                  liveTelemetry.touchInput.throttle = 0;
                }}
                onPointerCancel={() => {
                  liveTelemetry.touchInput.throttle = 0;
                }}
                className="h-12 px-4 touch-none rounded-xl bg-emerald-600/90 border border-emerald-400 text-xs font-black"
              >
                GAS
              </button>
              <button
                onPointerDown={(e) => {
                  try {
                    e.currentTarget.setPointerCapture(e.pointerId);
                  } catch {
                    // ignore
                  }
                  triggerHapticImpact('medium');
                  liveTelemetry.touchInput.nitro = true;
                }}
                onPointerUp={(e) => {
                  try {
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  } catch {
                    // ignore
                  }
                  liveTelemetry.touchInput.nitro = false;
                }}
                onPointerCancel={() => {
                  liveTelemetry.touchInput.nitro = false;
                }}
                className="h-12 px-3 touch-none rounded-xl bg-sky-600/90 border border-sky-400 text-xs font-black"
              >
                NOS
              </button>
              {mode !== 'racing' && showWeapons && (
                <button
                  onPointerDown={(e) => {
                    try {
                      e.currentTarget.setPointerCapture(e.pointerId);
                    } catch {
                      // ignore
                    }
                    triggerHapticImpact('heavy');
                    liveTelemetry.touchInput.firing = true;
                  }}
                  onPointerUp={(e) => {
                    try {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    } catch {
                      // ignore
                    }
                    liveTelemetry.touchInput.firing = false;
                  }}
                  onPointerCancel={() => {
                    liveTelemetry.touchInput.firing = false;
                  }}
                  className="h-12 px-3 touch-none rounded-xl bg-amber-500/90 border border-amber-300 text-slate-950 text-xs font-black"
                >
                  FIRE
                </button>
              )}
              </div>
            </div>
          </div>
        </div>

        {/* Bottom-Right: Circular Tachometer & Digital Speedometer (1-8 RPM Arc + KMH) */}
        <div className="flex flex-col items-end gap-2">
          <div
            className={`relative w-40 h-40 rounded-full bg-slate-950/65 backdrop-blur-xl border shadow-2xl flex items-center justify-center transition ${
              hudData.isNitroActive
                ? 'border-cyan-400/70 shadow-[0_0_28px_rgba(34,211,238,0.35)]'
                : 'border-white/15'
            }`}
          >
            <svg viewBox="0 0 120 120" className="w-full h-full">
              <defs>
                <linearGradient id="hudRpmGrad" x1="0%" y1="100%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#38bdf8" />
                  <stop offset="65%" stopColor="#ffffff" />
                  <stop offset="100%" stopColor="#ef4444" />
                </linearGradient>
              </defs>
              {/* Background Gauge Arc Track (135 deg -> 405 deg = 270 deg sweep, r=43 -> length ~ 203) */}
              <path
                d="M 29.6 90.4 A 43 43 0 1 1 90.4 90.4"
                fill="none"
                stroke="rgba(255,255,255,0.12)"
                strokeWidth="7"
                strokeLinecap="round"
              />
              {/* Redline Zone Arc Highlight (6..8 RPM top-right to bottom-right) */}
              <path
                d="M 93.9 33.5 A 43 43 0 0 1 90.4 90.4"
                fill="none"
                stroke="rgba(239,68,68,0.45)"
                strokeWidth="7"
                strokeLinecap="round"
              />
              {/* Live RPM Sweep */}
              <path
                d="M 29.6 90.4 A 43 43 0 1 1 90.4 90.4"
                fill="none"
                stroke={isRedline ? '#ef4444' : 'url(#hudRpmGrad)'}
                strokeWidth="7"
                strokeLinecap="round"
                strokeDasharray={arcLen}
                strokeDashoffset={rpmStrokeOffset}
              />
              {/* RPM Dial Labels 1..8 (6..8 Redline Red) */}
              {[1, 2, 3, 4, 5, 6, 7, 8].map((num, idx) => {
                const deg = 148 + (idx / 7) * 244;
                const rad = (deg * Math.PI) / 180;
                const lx = 60 + Math.cos(rad) * 32;
                const ly = 60 + Math.sin(rad) * 32;
                return (
                  <text
                    key={num}
                    x={lx}
                    y={ly}
                    fill={num >= 6 ? '#ef4444' : '#e2e8f0'}
                    fontSize="8.5"
                    fontWeight="800"
                    fontStyle="italic"
                    textAnchor="middle"
                    dominantBaseline="central"
                  >
                    {num}
                  </text>
                );
              })}
            </svg>

            <div className="absolute inset-0 flex flex-col items-center justify-center pt-1">
              <span className="text-[40px] font-black italic leading-none tracking-tighter text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)] tabular-nums">
                {hudData.speedKmh}
              </span>
              <span className="text-[10px] font-black italic tracking-widest text-slate-300 -mt-0.5">
                KMH
              </span>
              <div className="mt-1 flex items-center gap-1.5">
                <span className="rounded bg-cyan-500/25 border border-cyan-400/50 px-1.5 py-0.2 font-mono text-[10px] font-black text-cyan-300">
                  G {hudData.gear}
                </span>
                {hudData.isDrifting && (
                  <span className="rounded bg-amber-500/30 px-1 py-0.2 text-[9px] font-black text-amber-300">
                    DRIFT
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Compact Nitro Pod under Speedometer (Health/Armor live cleanly under Minimap) */}
          <div className="rounded-xl bg-slate-950/80 backdrop-blur-xl border border-white/12 px-3 py-2 w-[200px] shadow-2xl">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase mb-1">
              <span className="flex items-center gap-1 text-sky-400">
                <Flame className="h-3 w-3" /> Nitrous
              </span>
              <span className="font-mono text-sky-200">{hudData.nitro}%</span>
            </div>
            <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
              <div
                className={`h-full transition-all duration-75 ${
                  hudData.isNitroActive
                    ? 'bg-cyan-300 shadow-[0_0_12px_#67e8f9]'
                    : 'bg-gradient-to-r from-sky-500 to-cyan-400'
                }`}
                style={{ width: `${hudData.nitro}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* RACE FINISH RESULTS MODAL */}
      {mode === 'racing' && raceStatus === 'finished' && (
        <div className="pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-slate-950/80 backdrop-blur-md p-4">
          <div className="w-full max-w-xl rounded-2xl bg-slate-900 border border-cyan-500/40 p-6 shadow-2xl">
            <div className="flex items-center gap-3 text-amber-400">
              <Trophy className="h-8 w-8" />
              <div>
                <h2 className="text-2xl font-black uppercase tracking-wide text-white">
                  Race Finished!
                </h2>
                <p className="text-xs text-slate-400">{track.name}</p>
              </div>
            </div>
            <div className="mt-4 space-y-2">
              {raceResults.map((r) => (
                <div
                  key={r.id}
                  className={`flex items-center justify-between rounded-xl px-4 py-2.5 ${
                    r.isPlayer ? 'bg-cyan-500/20 border border-cyan-400/50' : 'bg-slate-800/70'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-lg font-black text-amber-400">#{r.position}</span>
                    <span className="font-bold">{r.name}</span>
                  </div>
                  <div className="flex items-center gap-4 font-mono text-sm">
                    <span>{formatRaceTime(r.timeMs)}</span>
                    <span className="text-emerald-400 font-bold">+${r.rewardCredits}</span>
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-6 flex gap-3 justify-end">
              <button
                onClick={() => startMode('racing', { trackId: selectedTrackId })}
                className="rounded-xl bg-cyan-500 px-5 py-2.5 text-sm font-black text-slate-950 hover:bg-cyan-400"
              >
                Race Again
              </button>
              <button
                onClick={exitToMenu}
                className="rounded-xl bg-slate-800 px-5 py-2.5 text-sm font-bold hover:bg-slate-700"
              >
                Main Menu
              </button>
            </div>
          </div>
        </div>
      )}

      {/* COMBAT FINISH RESULTS MODAL */}
      {mode === 'combat' && combatStatus === 'finished' && (
        <div className="pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-slate-950/80 backdrop-blur-md p-4">
          <div className="w-full max-w-xl rounded-2xl bg-slate-900 border border-orange-500/40 p-6 shadow-2xl">
            <h2 className="text-2xl font-black uppercase tracking-wide text-orange-400">
              Smash &amp; Crash Results
            </h2>
            <div className="mt-4 space-y-2">
              {combatResults.map((r, idx) => (
                <div
                  key={r.id}
                  className={`flex items-center justify-between rounded-xl px-4 py-2.5 ${
                    r.isPlayer ? 'bg-orange-500/20 border border-orange-400/50' : 'bg-slate-800/70'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-lg font-black text-amber-400">#{idx + 1}</span>
                    <span className="font-bold">{r.name}</span>
                  </div>
                  <div className="flex items-center gap-4 font-mono text-sm">
                    <span className="text-emerald-400">{r.kills} K</span>
                    <span className="text-red-400">{r.deaths} D</span>
                    <span className="font-black text-white">{r.score} PTS</span>
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-6 flex gap-3 justify-end">
              <button
                onClick={() => startMode('combat')}
                className="rounded-xl bg-orange-500 px-5 py-2.5 text-sm font-black text-slate-950 hover:bg-orange-400"
              >
                Battle Again
              </button>
              <button
                onClick={exitToMenu}
                className="rounded-xl bg-slate-800 px-5 py-2.5 text-sm font-bold hover:bg-slate-700"
              >
                Main Menu
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PAUSE MENU OVERLAY */}
      {paused && (
        <div className="pointer-events-auto absolute inset-0 z-40 flex items-center justify-center bg-slate-950/80 backdrop-blur-md">
          <div className="w-full max-w-sm rounded-2xl bg-slate-900 border border-slate-700 p-6 text-center shadow-2xl">
            <div className="mb-2 flex justify-center">
              <GameLogo size="md" />
            </div>
            <h2 className="text-xl font-black tracking-wider uppercase text-slate-200">Game Paused</h2>
            <div className="mt-6 flex flex-col gap-3">
              <button
                onClick={() => {
                  audioEngine.resume();
                  audioEngine.playUiClick();
                  setPaused(false);
                }}
                className="rounded-xl bg-cyan-500 py-3 font-black text-slate-950 hover:bg-cyan-400"
              >
                Resume Driving
              </button>
              <button
                onClick={() => {
                  audioEngine.silenceGameplay();
                  audioEngine.playUiClick();
                  setPaused(false);
                  setScreen('garage');
                }}
                className="rounded-xl bg-slate-800 py-3 font-bold hover:bg-slate-700"
              >
                Open Garage
              </button>
              <button
                onClick={() => {
                  audioEngine.playUiClick();
                  setControllerModalOpen(true);
                }}
                className="rounded-xl border border-cyan-400/35 bg-cyan-500/15 py-3 font-bold text-cyan-200 hover:bg-cyan-500/25"
              >
                Phone Emulator (QR Pair)
              </button>
              <button
                onClick={() => {
                  audioEngine.silenceGameplay();
                  audioEngine.playUiClick();
                  setPaused(false);
                  setScreen('settings');
                }}
                className="rounded-xl bg-slate-800 py-3 font-bold hover:bg-slate-700"
              >
                Settings
              </button>
              <button
                onClick={exitToMenu}
                className="rounded-xl bg-red-600/80 py-3 font-bold hover:bg-red-600"
              >
                Exit to Main Menu
              </button>
            </div>
          </div>
        </div>
      )}
      {worldMapOpen && (
        <WorldMapModal open={worldMapOpen} onClose={() => setWorldMapOpen(false)} />
      )}
    </div>
  );
}
