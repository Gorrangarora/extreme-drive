'use client';

import { useEffect, useState } from 'react';
import {
  Aperture,
  Camera,
  CloudFog,
  CloudRain,
  Crosshair,
  Eye,
  Flame,
  Gamepad2,
  Lightbulb,
  Moon,
  Music,
  Navigation,
  Pause,
  RotateCcw,
  Shield,
  Snowflake,
  Star,
  Sun,
  Trophy,
  Volume2,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { audioEngine } from '../engine/audio';
import { liveTelemetry } from '../engine/telemetry';
import {
  useGameStore,
  type PhotoFilter,
  type WeaponSlot,
  type WeatherMode,
} from '../engine/store';
import { multiplayerClient } from '../multiplayer/colyseusClient';
import { getTrackById } from '../racing/tracks';
import { GameLogo } from './GameLogo';
import { GTAMinimap } from './GTAMinimap';
import { SettingsPanel } from './MenuScreens';
import { TouchControls } from './TouchControls';
import { WorldMapModal } from './WorldMapModal';

function formatRaceTime(ms: number): string {
  const totalSec = Math.floor(Math.max(0, ms) / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const hundredths = Math.floor((Math.max(0, ms) % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

function headingToCompass(rad: number): string {
  const deg = (((rad * 180) / Math.PI) % 360 + 360) % 360;
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round(deg / 45) % 8];
}

const WEATHERS: Array<{ id: WeatherMode; label: string; Icon: typeof Sun }> = [
  { id: 'clear', label: 'Clear', Icon: Sun },
  { id: 'rain', label: 'Rain', Icon: CloudRain },
  { id: 'snow', label: 'Snow', Icon: Snowflake },
  { id: 'fog', label: 'Fog', Icon: CloudFog },
];

export function GameplayHUD() {
  const mode = useGameStore((s) => s.mode);
  const paused = useGameStore((s) => s.paused);
  const setPaused = useGameStore((s) => s.setPaused);
  const setScreen = useGameStore((s) => s.setScreen);
  const startMode = useGameStore((s) => s.startMode);

  const activeWeapon = useGameStore((s) => s.activeWeapon);
  const setActiveWeapon = useGameStore((s) => s.setActiveWeapon);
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

  const combatStatus = useGameStore((s) => s.combatStatus);
  const combatVariant = useGameStore((s) => s.combatVariant);
  const combatTimeRemainingSec = useGameStore((s) => s.combatTimeRemainingSec);
  const combatScore = useGameStore((s) => s.combatScore);
  const combatAliveCount = useGameStore((s) => s.combatAliveCount);
  const combatResults = useGameStore((s) => s.combatResults);

  const multiplayerRoomCode = useGameStore((s) => s.multiplayerRoomCode);
  const multiplayerPlayerCount = useGameStore((s) => s.multiplayerPlayerCount);

  const weather = useGameStore((s) => s.weather);
  const setWeather = useGameStore((s) => s.setWeather);
  const setTimeOfDay = useGameStore((s) => s.setTimeOfDay);
  const autoDayNight = useGameStore((s) => s.autoDayNight);
  const cameraStyle = useGameStore((s) => s.cameraStyle);
  const cycleCameraStyle = useGameStore((s) => s.cycleCameraStyle);
  const showMirrors = useGameStore((s) => s.showMirrors);
  const toggleMirrors = useGameStore((s) => s.toggleMirrors);
  const showWeapons = useGameStore((s) => s.showWeapons);
  const toggleWeapons = useGameStore((s) => s.toggleWeapons);
  const headlightsMode = useGameStore((s) => s.headlightsMode);
  const toggleHeadlights = useGameStore((s) => s.toggleHeadlights);
  const openInWorldGarage = useGameStore((s) => s.openInWorldGarage);
  const radioStation = useGameStore((s) => s.radioStation);
  const cycleRadioStation = useGameStore((s) => s.cycleRadioStation);
  const photoMode = useGameStore((s) => s.photoMode);
  const photoFilter = useGameStore((s) => s.photoFilter);
  const setPhotoMode = useGameStore((s) => s.setPhotoMode);
  const setPhotoFilter = useGameStore((s) => s.setPhotoFilter);
  const controllerConnected = useGameStore((s) => s.controllerConnected);
  const controllerPingMs = useGameStore((s) => s.controllerPingMs);
  const setControllerModalOpen = useGameStore((s) => s.setControllerModalOpen);

  const [worldMapOpen, setWorldMapOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);

  const [hudData, setHudData] = useState({
    speedKmh: 0,
    rpm: 950,
    gear: 'N',
    nitro: 100,
    isDrifting: false,
    isNitroActive: false,
    fps: 60,
    heading: 0,
    rearCarsCount: 0,
    closestRearDistM: null as number | null,
    lockTarget: { ...liveTelemetry.lockTarget },
    destination: liveTelemetry.destination ? { ...liveTelemetry.destination } : null,
    destDistanceM: 0,
    timeStr: '14:30',
    isNight: false,
    headlightsOn: false,
    activeStuntLabel: null as string | null,
    stuntSubLabel: null as string | null,
    stuntCombo: 0,
    nearbyGarageName: null as string | null,
    crashFlashOpacity: 0,
    slowMoActive: false,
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

      // Compute vehicles behind the player for the Dr. Driving virtual mirrors
      let rearCarsCount = 0;
      let closestRearDistM: number | null = null;
      if (liveTelemetry.trafficBlips.length > 0) {
        const fwdX = Math.sin(liveTelemetry.heading);
        const fwdZ = Math.cos(liveTelemetry.heading);
        for (const blip of liveTelemetry.trafficBlips) {
          const dx = blip.x - liveTelemetry.x;
          const dz = blip.z - liveTelemetry.z;
          const d2 = dx * dx + dz * dz;
          if (d2 > 6400) continue;
          const forwardDot = dx * fwdX + dz * fwdZ;
          if (forwardDot < -2) {
            rearCarsCount++;
            const d = Math.round(Math.sqrt(d2));
            if (closestRearDistM === null || d < closestRearDistM) {
              closestRearDistM = d;
            }
          }
        }
      }

      setHudData({
        speedKmh: liveTelemetry.speedKmh,
        rpm: liveTelemetry.rpm,
        gear: liveTelemetry.gear,
        nitro: liveTelemetry.nitro,
        isDrifting: liveTelemetry.isDrifting,
        isNitroActive: liveTelemetry.isNitroActive,
        fps: liveTelemetry.fps,
        heading: liveTelemetry.heading,
        rearCarsCount,
        closestRearDistM,
        lockTarget: { ...liveTelemetry.lockTarget },
        destination: liveTelemetry.destination ? { ...liveTelemetry.destination } : null,
        destDistanceM: distM,
        timeStr: `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`,
        isNight: liveTelemetry.isNight,
        headlightsOn: liveTelemetry.headlightsOn,
        activeStuntLabel: liveTelemetry.activeStuntLabel,
        stuntSubLabel: liveTelemetry.stuntSubLabel,
        stuntCombo: liveTelemetry.stuntCombo,
        nearbyGarageName: liveTelemetry.nearbyGarageName,
        crashFlashOpacity,
        slowMoActive,
        slowMoSpeedKmh: liveTelemetry.crashImpactSpeedKmh,
      });
    }, 50);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      if (e.code === 'KeyM' && mode !== 'combat') {
        audioEngine.playUiClick();
        setWorldMapOpen((prev) => !prev);
      } else if (e.code === 'Escape') {
        setOptionsOpen(false);
        if (worldMapOpen) setWorldMapOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, worldMapOpen]);

  const rpmPct = Math.max(0, Math.min(1, hudData.rpm / 8000));
  const arcLen = 203;
  const rpmStrokeOffset = arcLen - rpmPct * arcLen;
  const isRedline = hudData.rpm >= 6000;
  const track = getTrackById(selectedTrackId);
  const armed = (showWeapons || mode === 'combat') && mode !== 'racing';
  const compassDir = headingToCompass(hudData.heading);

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
    return (
      <div className="pointer-events-none fixed inset-0 z-30 flex flex-col justify-between p-4">
        <div className="pointer-events-auto flex flex-wrap items-center justify-between gap-2 rounded-xl border border-cyan-500/40 bg-slate-950/90 px-4 py-2.5 text-white shadow-2xl">
          <div className="flex items-center gap-2 text-xs font-black uppercase tracking-widest text-cyan-400">
            <Aperture className="h-4 w-4" /> Photo Mode
          </div>
          <div className="flex items-center gap-1.5">
            {(['natural', 'noir', 'cyber', 'golden'] as PhotoFilter[]).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setPhotoFilter(f)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold uppercase transition ${
                  photoFilter === f ? 'bg-cyan-500 text-slate-950' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {f}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={capturePhoto}
              className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-black text-slate-950 hover:bg-emerald-400"
            >
              Snap PNG
            </button>
            <button
              type="button"
              onClick={() => {
                setPhotoMode(false);
                setPaused(false);
              }}
              className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-bold hover:bg-slate-700"
            >
              Exit [P]
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (paused && optionsOpen) {
    return <SettingsPanel onBack={() => setOptionsOpen(false)} />;
  }

  const exitToMenu = async () => {
    audioEngine.silenceGameplay();
    audioEngine.playUiClick();
    await multiplayerClient.leaveActiveRoom();
    setPaused(false);
    setScreen('menu');
  };

  const fpsColor =
    hudData.fps >= 55 ? 'text-emerald-400 border-emerald-500/40' : hudData.fps >= 35 ? 'text-amber-300 border-amber-500/40' : 'text-red-400 border-red-500/40';

  const weaponOptions: Array<{ id: WeaponSlot; keyLabel: string; label: string; sub: string }> = [
    { id: 'mg', keyLabel: '1', label: 'MG', sub: 'INF ∞' },
    { id: 'missile', keyLabel: '2', label: 'MISSILE', sub: hudData.lockTarget.locked ? 'LOCKED' : 'AUTO-LOCK ∞' },
    { id: 'mine', keyLabel: '3', label: 'MINE', sub: 'REAR DROP ∞' },
  ];

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between overflow-hidden p-2.5 sm:p-4 font-sans text-white select-none safe-area-inset">
      {/* HIGH-SPEED MOTION & NITRO PERIPHERAL VIGNETTE */}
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

      {/* CRASH SHOCKWAVE VIGNETTE & HIGH-SPEED SLOW-MO CINEMATIC LETTERBOX */}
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
          <div className="pointer-events-none absolute inset-x-0 top-20 flex justify-center">
            <div className="flex items-center gap-2 rounded-full border border-red-400/60 bg-slate-950/90 px-4 py-1 text-[11px] font-black uppercase tracking-[0.2em] text-red-300 shadow-[0_0_25px_rgba(239,68,68,0.6)] animate-pulse">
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

      {/* DR. DRIVING VIRTUAL REARVIEW MIRROR */}
      {showMirrors && (
        <div className="pointer-events-none fixed left-1/2 top-2.5 z-20 -translate-x-1/2 flex items-center gap-3 rounded-xl border border-slate-600/80 bg-slate-950/88 px-3.5 py-1.5 shadow-[0_8px_24px_rgba(0,0,0,0.7)] backdrop-blur-md">
          <div className="text-[10px] font-black uppercase tracking-widest text-cyan-300">
            REAR MIRROR
          </div>
          <div className="h-3.5 w-px bg-white/15" />
          <div className="flex items-center gap-2 text-[11px] font-bold">
            <span className="rounded bg-slate-800 px-1.5 py-0.5 text-amber-300">HDG {compassDir}</span>
            {hudData.rearCarsCount > 0 ? (
              <span className="text-rose-300">
                {hudData.rearCarsCount} behind · {hudData.closestRearDistM}m
              </span>
            ) : (
              <span className="text-emerald-300">Clear Behind</span>
            )}
          </div>
        </div>
      )}

      {/* AUTO-LOCKING MISSILE TARGETING RETICLE */}
      {armed &&
        activeWeapon === 'missile' &&
        hudData.lockTarget.targetId &&
        hudData.lockTarget.visible && (
          <div
            className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 transition-transform duration-75"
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
              <div className="mt-0.5 h-1.5 w-16 overflow-hidden rounded-full border border-slate-700 bg-slate-900/90">
                <div
                  className="h-full bg-red-500"
                  style={{ width: `${hudData.lockTarget.healthPct * 100}%` }}
                />
              </div>
            </div>
          </div>
        )}

      {/* TOP BAR */}
      <div className="relative z-10 flex w-full items-start justify-between gap-2">
        {/* TOP-LEFT: MODE INFO + WEATHER + TIME + GARAGE + GPS */}
        <div className="pointer-events-auto flex shrink-0 flex-col items-start gap-2">
          {mode === 'open_world' && (
            <div className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-slate-950/85 px-2.5 py-1.5 shadow-xl backdrop-blur-md">
              <div className="flex items-center gap-1.5">
                <span className="rounded bg-cyan-500/20 px-1.5 py-0.5 text-[10px] font-black tracking-widest text-cyan-300">
                  FREE DRIVE
                </span>
                <span className="hidden 2xl:inline text-[10px] font-bold text-slate-400">OPEN WORLD</span>
              </div>

              <div className="h-4 w-px bg-white/10" />

              {/* Weather controls */}
              <div className="flex items-center gap-1">
                {WEATHERS.map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      audioEngine.playUiClick();
                      setWeather(id);
                    }}
                    title={`Weather: ${label}`}
                    className={`flex h-6 w-6 items-center justify-center rounded-md border transition ${
                      weather === id
                        ? 'border-cyan-400 bg-cyan-500/25 text-cyan-200'
                        : 'border-white/10 bg-slate-900/80 text-slate-300 hover:border-white/30'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </button>
                ))}
              </div>

              <div className="h-4 w-px bg-white/10" />

              {/* 3-min Cycle Time-of-day Clock */}
              <button
                type="button"
                onClick={() => {
                  audioEngine.playUiClick();
                  setTimeOfDay((liveTelemetry.timeOfDay + 4) % 24);
                }}
                title="Click to jump +4 hours (Auto 3-min full cycle)"
                className="flex items-center gap-1.5 rounded-md border border-white/15 bg-slate-900/85 px-2 py-1 text-[11px] font-black tabular-nums text-amber-200 hover:border-amber-400/50 transition"
              >
                {hudData.isNight ? <Moon className="h-3.5 w-3.5 text-indigo-300" /> : <Sun className="h-3.5 w-3.5 text-amber-300" />}
                <span>{hudData.timeStr}</span>
                {autoDayNight && <span className="text-[9px] font-bold text-slate-400">3m</span>}
              </button>

              <button
                type="button"
                onClick={() => {
                  audioEngine.playUiClick();
                  openInWorldGarage();
                }}
                title="Open Garage & Upgrades [G]"
                className="flex items-center gap-1 rounded-md border border-emerald-400/40 bg-emerald-500/15 px-2 py-1 text-[11px] font-black text-emerald-200 hover:bg-emerald-500/25 transition"
              >
                <Wrench className="h-3.5 w-3.5" />
                <span>Garage</span>
              </button>
            </div>
          )}

          {mode === 'racing' && (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-white/15 bg-slate-950/85 px-3.5 py-2 shadow-xl backdrop-blur-md">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">POS</div>
                <div className="text-xl font-black text-amber-300 tabular-nums">
                  {racePosition}<span className="text-xs text-slate-400">/{raceTotalRacers}</span>
                </div>
              </div>
              <div className="h-8 w-px bg-white/10" />
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">LAP</div>
                <div className="text-xl font-black tabular-nums">
                  {raceLap}<span className="text-xs text-slate-400">/{raceTotalLaps}</span>
                </div>
              </div>
              <div className="h-8 w-px bg-white/10" />
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">CP</div>
                <div className="text-xl font-black text-cyan-300 tabular-nums">
                  {raceCheckpoint}<span className="text-xs text-slate-400">/{raceTotalCheckpoints}</span>
                </div>
              </div>
              <div className="h-8 w-px bg-white/10" />
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{track.name}</div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-base font-black text-white tabular-nums">
                    {formatRaceTime(raceElapsedMs)}
                  </span>
                  {raceDistanceRemainingM > 0 && (
                    <span className="text-[11px] font-bold text-slate-300">
                      • {(raceDistanceRemainingM / 1000).toFixed(2)} km
                    </span>
                  )}
                  {raceLastSplitDeltaMs !== null && (
                    <span
                      className={`text-[11px] font-black ${
                        raceLastSplitDeltaMs <= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {raceLastSplitDeltaMs <= 0 ? '' : '+'}{(raceLastSplitDeltaMs / 1000).toFixed(2)}s
                    </span>
                  )}
                </div>
              </div>
              {multiplayerRoomCode && (
                <div className="rounded-md bg-cyan-500/20 border border-cyan-400/40 px-2 py-0.5 text-[10px] font-black text-cyan-200">
                  ROOM {multiplayerRoomCode} • {multiplayerPlayerCount}P
                </div>
              )}
            </div>
          )}

          {mode === 'combat' && (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-white/15 bg-slate-950/85 px-3.5 py-2 shadow-xl backdrop-blur-md">
              <span className="rounded bg-rose-500/20 px-2 py-0.5 text-[10px] font-black tracking-widest text-rose-300 uppercase">
                {combatVariant === 'team' ? 'Team Battle' : combatVariant === 'last_car_standing' ? 'Last Standing' : 'Smash & Crash'}
              </span>
              <div className="font-mono text-base font-black tabular-nums text-amber-300">
                {Math.floor(combatTimeRemainingSec / 60)}:{String(Math.floor(combatTimeRemainingSec % 60)).padStart(2, '0')}
              </div>
              <div className="text-xs font-bold text-slate-200">KILLS <span className="text-rose-400 font-black">{kills}</span></div>
              <div className="text-xs font-bold text-slate-200">ALIVE <span className="text-emerald-400 font-black">{combatAliveCount}</span></div>
              <div className="text-xs font-bold text-slate-200">SCORE <span className="text-cyan-300 font-black">{combatScore}</span></div>
              {multiplayerRoomCode && (
                <div className="rounded-md bg-rose-500/20 border border-rose-400/40 px-2 py-0.5 text-[10px] font-black text-rose-200">
                  {multiplayerRoomCode} • {multiplayerPlayerCount}P
                </div>
              )}
            </div>
          )}

          {/* Active GPS Destination Banner */}
          {hudData.destination && (
            <div className="flex items-center gap-2 self-start rounded-xl border border-amber-400/45 bg-slate-950/88 px-3 py-1.5 text-xs shadow-lg backdrop-blur-md">
              <Navigation className="h-3.5 w-3.5 text-amber-400" />
              <span className="font-bold text-amber-200">
                GPS: {hudData.destination.label} • {hudData.destDistanceM}m
              </span>
              <button
                type="button"
                onClick={() => {
                  liveTelemetry.destination = null;
                }}
                title="Clear GPS Waypoint"
                className="ml-1 rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* TOP-RIGHT: ACTION CONTROLS BAR + WANTED + KILL FEED */}
        <div className="pointer-events-auto ml-auto flex min-w-0 flex-col items-end gap-2">
          <div className="flex max-w-full flex-wrap items-center justify-end gap-1 rounded-xl border border-white/15 bg-slate-950/85 p-1 shadow-xl backdrop-blur-md">
            {/* FPS Counter */}
            <div className={`rounded-lg border bg-slate-900/90 px-2 py-1 text-[10px] sm:text-[11px] font-black tabular-nums ${fpsColor}`}>
              {hudData.fps} FPS
            </div>

            {/* Mirrors */}
            <button
              type="button"
              onClick={() => {
                audioEngine.playUiClick();
                toggleMirrors();
              }}
              title="Toggle Virtual Rearview Mirror"
              className={`flex items-center gap-1 rounded-lg border px-1.5 sm:px-2 py-1 text-[10px] sm:text-[11px] font-bold transition ${
                showMirrors
                  ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                  : 'border-white/10 bg-slate-900/80 text-slate-300 hover:border-white/30'
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              <span className="hidden 2xl:inline">Mirrors</span>
            </button>

            {/* Show / Hide Weapons [V] */}
            {mode !== 'racing' && (
              <button
                type="button"
                onClick={() => {
                  audioEngine.playUiClick();
                  toggleWeapons();
                }}
                title="Toggle Mounted Weapons [V]"
                className={`flex items-center gap-1 rounded-lg border px-1.5 sm:px-2 py-1 text-[10px] sm:text-[11px] font-bold transition ${
                  showWeapons
                    ? 'border-rose-400 bg-rose-500/20 text-rose-200'
                    : 'border-white/10 bg-slate-900/80 text-slate-300 hover:border-white/30'
                }`}
              >
                <Crosshair className="h-3.5 w-3.5" />
                <span className="hidden md:inline">{showWeapons ? 'Weapons [V]' : 'Arm [V]'}</span>
              </button>
            )}

            {/* Headlights [H] */}
            <button
              type="button"
              onClick={() => {
                audioEngine.playUiClick();
                toggleHeadlights();
              }}
              title="Cycle Headlights (Auto / On / Off) [H]"
              className={`flex items-center gap-1 rounded-lg border px-1.5 sm:px-2 py-1 text-[10px] sm:text-[11px] font-bold uppercase transition ${
                hudData.headlightsOn || headlightsMode === 'on'
                  ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                  : 'border-white/10 bg-slate-900/80 text-slate-300 hover:border-white/30'
              }`}
            >
              <Lightbulb className="h-3.5 w-3.5" />
              <span className="hidden 2xl:inline">{headlightsMode}</span>
            </button>

            {/* Horn [B] */}
            <button
              type="button"
              onPointerDown={() => {
                liveTelemetry.hornActive = true;
              }}
              onPointerUp={() => {
                liveTelemetry.hornActive = false;
              }}
              onPointerLeave={() => {
                liveTelemetry.hornActive = false;
              }}
              onPointerCancel={() => {
                liveTelemetry.hornActive = false;
              }}
              title="Hold Horn [B]"
              className="flex items-center gap-1 rounded-lg border border-white/10 bg-slate-900/80 px-1.5 sm:px-2 py-1 text-[10px] sm:text-[11px] font-bold text-slate-200 hover:border-white/30 active:bg-amber-500/30 active:border-amber-400 transition"
            >
              <Volume2 className="h-3.5 w-3.5" />
              <span className="hidden 2xl:inline">Horn [B]</span>
            </button>

            {/* Flip Car [R] */}
            <button
              type="button"
              onClick={() => {
                audioEngine.playUiClick();
                if (liveTelemetry.pendingControllerActions.length < 4) {
                  liveTelemetry.pendingControllerActions.push('reset_car');
                }
              }}
              title="Flip / Unstick Vehicle Upright [R]"
              className="flex items-center gap-1 rounded-lg border border-amber-400/45 bg-amber-500/15 px-1.5 sm:px-2 py-1 text-[10px] sm:text-[11px] font-bold text-amber-200 hover:bg-amber-500/30 active:scale-95 transition"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Flip [R]</span>
            </button>

            {/* Camera [C] */}
            <button
              type="button"
              onClick={() => {
                audioEngine.playUiClick();
                cycleCameraStyle();
              }}
              title="Switch Camera Angle [C]"
              className="flex items-center gap-1 rounded-lg border border-white/10 bg-slate-900/80 px-1.5 sm:px-2 py-1 text-[10px] sm:text-[11px] font-bold uppercase text-cyan-200 hover:border-cyan-400/50 transition"
            >
              <Camera className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">{cameraStyle} [C]</span>
            </button>

            {/* Phone QR Emulator */}
            <button
              type="button"
              onClick={() => {
                audioEngine.playUiClick();
                setControllerModalOpen(true);
              }}
              title="Pair Phone Steering Wheel / Controller QR"
              className={`flex items-center gap-1 rounded-lg border px-1.5 sm:px-2 py-1 text-[10px] sm:text-[11px] font-bold transition ${
                controllerConnected
                  ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                  : 'border-white/10 bg-slate-900/80 text-slate-200 hover:border-cyan-400/50'
              }`}
            >
              <Gamepad2 className="h-3.5 w-3.5" />
              <span className="hidden md:inline">
                {controllerConnected ? `${controllerPingMs}ms` : 'Phone QR'}
              </span>
            </button>

            {/* Radio [N] */}
            <button
              type="button"
              onClick={() => {
                audioEngine.playUiClick();
                cycleRadioStation();
              }}
              title="Cycle Radio Station [N]"
              className={`flex items-center gap-1 rounded-lg border px-1.5 sm:px-2 py-1 text-[10px] sm:text-[11px] font-bold uppercase transition ${
                radioStation !== 'off'
                  ? 'border-fuchsia-400 bg-fuchsia-500/20 text-fuchsia-200'
                  : 'border-white/10 bg-slate-900/80 text-slate-300 hover:border-white/30'
              }`}
            >
              <Music className="h-3.5 w-3.5" />
              <span className="hidden 2xl:inline">{radioStation === 'off' ? 'Radio [N]' : radioStation}</span>
            </button>

            {/* Photo Mode [P] */}
            <button
              type="button"
              onClick={() => {
                audioEngine.playUiClick();
                setPhotoMode(true);
              }}
              title="Photo Mode [P]"
              className="flex items-center gap-1 rounded-lg border border-white/10 bg-slate-900/80 px-1.5 sm:px-2 py-1 text-[10px] sm:text-[11px] font-bold text-slate-200 hover:border-cyan-400/50 transition"
            >
              <Aperture className="h-3.5 w-3.5" />
              <span className="hidden 2xl:inline">Photo [P]</span>
            </button>

            {/* Pause Menu [ESC] */}
            <button
              type="button"
              onClick={() => {
                audioEngine.playUiClick();
                setPaused(true);
              }}
              title="Pause & Settings [ESC]"
              className="flex items-center gap-1 rounded-lg border border-amber-400/50 bg-amber-500/20 px-2 py-1 text-[10px] sm:text-[11px] font-black text-amber-200 hover:bg-amber-500/35 transition"
            >
              <Pause className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Menu [ESC]</span>
            </button>
          </div>

          {/* Wanted Level */}
          {mode === 'open_world' && wantedLevel > 0 && (
            <div className="flex items-center gap-2 rounded-xl border border-red-500/50 bg-slate-950/90 px-3 py-1.5 shadow-lg">
              <span className="text-[10px] font-black tracking-widest text-red-400 animate-pulse">WANTED</span>
              <div className="flex items-center gap-0.5">
                {Array.from({ length: 5 }).map((_, i) => (
                  <Star
                    key={i}
                    className={`h-3.5 w-3.5 ${
                      i < wantedLevel ? 'fill-amber-400 text-amber-400' : 'text-slate-700'
                    }`}
                  />
                ))}
              </div>
              <div className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-cyan-400 transition-all duration-150"
                  style={{ width: `${wantedEvadePct}%` }}
                />
              </div>
            </div>
          )}

          {/* Kill Feed */}
          {killFeed.length > 0 && (
            <div className="flex flex-col items-end gap-1">
              {killFeed.slice(0, 4).map((item) => (
                <div
                  key={item.id}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold shadow backdrop-blur-md ${
                    item.accent === 'red'
                      ? 'border-rose-500/40 bg-rose-950/85 text-rose-200'
                      : item.accent === 'amber'
                        ? 'border-amber-500/40 bg-amber-950/85 text-amber-200'
                        : item.accent === 'emerald'
                          ? 'border-emerald-500/40 bg-emerald-950/85 text-emerald-200'
                          : 'border-cyan-500/40 bg-slate-950/85 text-cyan-200'
                  }`}
                >
                  {item.text}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* CENTER PROMPTS: NEARBY GARAGE / STUNT / COUNTDOWN / RESPAWN */}
      <div className="pointer-events-none relative z-10 flex flex-col items-center justify-center gap-2">
        {hudData.nearbyGarageName && (
          <button
            type="button"
            onClick={() => {
              audioEngine.playUiClick();
              openInWorldGarage();
            }}
            className="pointer-events-auto flex items-center gap-2 rounded-full border border-emerald-400/70 bg-slate-950/92 px-4 py-1.5 text-xs font-black tracking-wider text-emerald-300 shadow-[0_0_24px_rgba(16,185,129,0.45)] hover:bg-emerald-950"
          >
            <Wrench className="h-4 w-4" />
            <span>{hudData.nearbyGarageName} • PRESS [G] TO REPAIR &amp; CUSTOMIZE</span>
          </button>
        )}

        {hudData.activeStuntLabel && (
          <div className="rounded-xl border border-amber-400/60 bg-slate-950/90 px-4 py-1.5 text-center shadow-[0_0_28px_rgba(245,158,11,0.45)]">
            <div className="text-sm font-black italic tracking-widest text-amber-300">
              {hudData.activeStuntLabel} {hudData.stuntCombo > 1 ? `x${hudData.stuntCombo}` : ''}
            </div>
            {hudData.stuntSubLabel && (
              <div className="text-[11px] font-bold text-emerald-300">{hudData.stuntSubLabel}</div>
            )}
          </div>
        )}

        {((mode === 'racing' && raceStatus === 'countdown') ||
          (mode === 'combat' && combatStatus === 'countdown')) && (
          <div className="rounded-2xl border border-amber-400/60 bg-slate-950/90 px-8 py-4 text-center shadow-2xl">
            <div className="text-xs font-black tracking-[0.25em] text-slate-400 uppercase">GET READY</div>
            <div className="text-6xl font-black italic text-amber-300 drop-shadow">
              {raceCountdown > 0 ? raceCountdown : 'GO!'}
            </div>
          </div>
        )}

        {respawnTimerSec > 0 && (
          <div className="rounded-xl border border-rose-500/60 bg-slate-950/92 px-6 py-3 text-center shadow-2xl">
            <div className="text-xs font-black tracking-widest text-rose-400">VEHICLE WRECKED</div>
            <div className="text-2xl font-black text-white">RESPAWNING IN {respawnTimerSec}s</div>
          </div>
        )}
      </div>

      {/* BOTTOM DOCK: RADAR (LEFT) + WEAPONS / KEYBOARD LEGEND / TOUCH (CENTER) + TACHOMETER (RIGHT) */}
      <div className="relative z-10 flex items-end justify-between gap-2 sm:gap-4">
        {/* Bottom-left Minimap + Health/Armor */}
        <GTAMinimap onOpenWorldMap={() => setWorldMapOpen(true)} />

        {/* Bottom-center Weapon Cards & Desktop Keyboard Legend */}
        <div className="pointer-events-none flex flex-1 flex-col items-center gap-2 pb-1">
          {armed && (
            <div className="pointer-events-auto flex items-center gap-2">
              {weaponOptions.map((w) => {
                const selected = activeWeapon === w.id;
                return (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => {
                      audioEngine.playUiClick();
                      setActiveWeapon(w.id);
                    }}
                    className={`flex flex-col items-start rounded-xl border px-3 py-1.5 text-left transition shadow-lg backdrop-blur-md ${
                      selected
                        ? 'border-cyan-400 bg-cyan-500/20 text-white shadow-[0_0_20px_rgba(34,211,238,0.3)]'
                        : 'border-white/15 bg-slate-950/80 text-slate-300 hover:border-white/35'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-[10px] font-black tracking-wider">
                      <span className="rounded bg-white/15 px-1 text-[9px]">[{w.keyLabel}]</span>
                      <span>{w.label}</span>
                    </div>
                    <div className={`text-[10px] font-bold ${selected ? 'text-cyan-300' : 'text-slate-400'}`}>
                      {w.sub}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Desktop Controls Strip */}
          <div className="hidden md:flex items-center gap-2 rounded-full border border-white/15 bg-slate-950/82 px-4 py-1.5 text-[11px] font-semibold text-slate-200 backdrop-blur-md shadow-xl">
            <span><strong className="text-cyan-300">WASD</strong> Drive</span>
            <span className="text-slate-600">•</span>
            <span><strong className="text-amber-300">SPACE</strong> Drift</span>
            <span className="text-slate-600">•</span>
            <span><strong className="text-sky-300">SHIFT</strong> Nitro</span>
            <span className="text-slate-600">•</span>
            <span><strong className="text-emerald-300">B</strong> Horn</span>
            <span className="text-slate-600">•</span>
            <span><strong className="text-yellow-300">H</strong> Lights</span>
            <span className="text-slate-600">•</span>
            <span><strong className="text-rose-300">F/Click</strong> Fire</span>
            <span className="text-slate-600">•</span>
            <span><strong className="text-white">V</strong> Weapons</span>
            <span className="text-slate-600">•</span>
            <span><strong className="text-white">M</strong> Map</span>
            <span className="text-slate-600">•</span>
            <span><strong className="text-white">C</strong> Cam</span>
            <span className="text-slate-600">•</span>
            <span><strong className="text-amber-300">R</strong> Flip</span>
            <span className="text-slate-600">•</span>
            <span><strong className="text-emerald-300">G</strong> Garage</span>
          </div>
        </div>

        {/* Bottom-right AAA Circular RPM Tachometer + KMH + Gear + Nitrous Pod */}
        <div className="pointer-events-auto flex flex-col items-end gap-2">
          <div className="relative flex h-[132px] w-[132px] sm:h-[154px] sm:w-[154px] items-center justify-center rounded-full border border-white/15 bg-slate-950/90 shadow-[0_14px_38px_rgba(0,0,0,0.85)] backdrop-blur-md">
            <svg viewBox="0 0 110 110" className="h-full w-full -rotate-[225deg]">
              <circle
                cx="55"
                cy="55"
                r="43"
                fill="none"
                stroke="rgba(148,163,184,0.18)"
                strokeWidth="8"
                strokeDasharray={`${arcLen} 360`}
                strokeLinecap="round"
              />
              <circle
                cx="55"
                cy="55"
                r="43"
                fill="none"
                stroke={isRedline ? '#ef4444' : hudData.isNitroActive ? '#38bdf8' : '#22d3ee'}
                strokeWidth="8"
                strokeDasharray={`${arcLen} 360`}
                strokeDashoffset={rpmStrokeOffset}
                strokeLinecap="round"
                className="transition-all duration-75"
              />
            </svg>

            <div className="absolute inset-0 flex flex-col items-center justify-center pt-1">
              {hudData.isDrifting && (
                <span className="mb-0.5 rounded bg-amber-500/25 border border-amber-400/60 px-1.5 py-0.5 text-[9px] font-black tracking-widest text-amber-300">
                  DRIFT
                </span>
              )}
              <div className="text-3xl sm:text-4xl font-black italic tracking-tight text-white tabular-nums leading-none">
                {Math.round(hudData.speedKmh)}
              </div>
              <div className="mt-0.5 text-[10px] font-extrabold tracking-[0.2em] text-slate-400">KM/H</div>
              <div className="mt-1.5 flex items-center gap-1.5">
                <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] font-black text-cyan-300 border border-white/10">
                  G {hudData.gear}
                </span>
                <span className="text-[10px] font-bold text-slate-400 tabular-nums">
                  {(hudData.rpm / 1000).toFixed(1)}k
                </span>
              </div>
            </div>
          </div>

          {/* Nitrous Bar */}
          <div className="w-[132px] sm:w-[154px] rounded-xl border border-white/15 bg-slate-950/88 px-2.5 py-1.5 shadow-lg backdrop-blur-md">
            <div className="mb-1 flex items-center justify-between text-[10px] font-black">
              <span className="flex items-center gap-1 text-sky-300">
                <Flame className="h-3 w-3" /> NITROUS
              </span>
              <span className="tabular-nums text-white">{Math.round(hudData.nitro)}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className={`h-full transition-all duration-100 ${
                  hudData.isNitroActive
                    ? 'bg-gradient-to-r from-sky-400 to-cyan-200 shadow-[0_0_12px_#38bdf8]'
                    : 'bg-gradient-to-r from-blue-500 to-cyan-400'
                }`}
                style={{ width: `${Math.max(0, Math.min(100, hudData.nitro))}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* MOBILE / TOUCH CONTROLS */}
      <TouchControls armed={armed} />

      {/* ONLINE MULTIPLAYER ROOM LOBBY */}
      {multiplayerRoomCode &&
        ((mode === 'racing' && raceStatus === 'lobby') ||
          (mode === 'combat' && combatStatus === 'lobby')) && (
          <div className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-slate-950/80 backdrop-blur-md p-4">
            <div className="w-full max-w-md rounded-2xl border border-cyan-500/40 bg-slate-900 p-6 text-center shadow-2xl">
              <GameLogo />
              <div className="mt-4 text-xs font-black tracking-widest text-cyan-400 uppercase">
                MULTIPLAYER ROOM READY
              </div>
              <div className="mt-1 font-mono text-3xl font-black text-white tracking-widest">
                {multiplayerRoomCode}
              </div>
              <div className="mt-2 text-sm text-slate-300">
                Players connected: <strong className="text-white">{multiplayerPlayerCount}</strong>
              </div>
              <div className="mt-6 flex justify-center gap-3">
                <button
                  type="button"
                  onClick={() => multiplayerClient.sendStartMatch()}
                  className="rounded-xl bg-cyan-500 px-5 py-2.5 text-sm font-black text-slate-950 hover:bg-cyan-400 transition"
                >
                  Start Match
                </button>
                <button
                  type="button"
                  onClick={exitToMenu}
                  className="rounded-xl border border-white/15 bg-slate-800 px-5 py-2.5 text-sm font-bold text-slate-200 hover:bg-slate-700 transition"
                >
                  Leave Room
                </button>
              </div>
            </div>
          </div>
        )}

      {/* PAUSE MENU OVERLAY */}
      {paused && (
        <div className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-slate-950/82 backdrop-blur-md p-4">
          <div className="w-full max-w-sm rounded-2xl border border-white/15 bg-slate-900/95 p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 pb-4">
              <div>
                <h2 className="text-2xl font-black italic tracking-wide text-white">PAUSED</h2>
                <p className="text-xs font-semibold text-slate-400">
                  {mode === 'open_world' ? 'Open World Free Drive' : mode === 'racing' ? track.name : 'Smash & Crash Arena'}
                </p>
              </div>
              <Zap className="h-6 w-6 text-amber-400" />
            </div>

            <div className="mt-5 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => {
                  audioEngine.playUiClick();
                  setPaused(false);
                }}
                className="w-full rounded-xl bg-amber-400 py-2.5 text-sm font-black text-slate-950 hover:bg-amber-300 transition"
              >
                Resume Driving
              </button>
              <button
                type="button"
                onClick={() => {
                  audioEngine.playUiClick();
                  setOptionsOpen(true);
                }}
                className="w-full rounded-xl border border-white/15 bg-slate-800 py-2.5 text-sm font-bold text-white hover:bg-slate-700 transition"
              >
                Graphics, Audio &amp; Controls
              </button>
              <button
                type="button"
                onClick={() => {
                  audioEngine.playUiClick();
                  openInWorldGarage();
                }}
                className="w-full rounded-xl border border-emerald-500/40 bg-emerald-500/15 py-2.5 text-sm font-bold text-emerald-200 hover:bg-emerald-500/25 transition"
              >
                Garage &amp; Customization
              </button>
              <button
                type="button"
                onClick={() => {
                  audioEngine.playUiClick();
                  setPaused(false);
                  startMode(mode);
                }}
                className="w-full rounded-xl border border-white/15 bg-slate-800 py-2.5 text-sm font-bold text-white hover:bg-slate-700 transition"
              >
                Restart Session
              </button>
              <button
                type="button"
                onClick={exitToMenu}
                className="w-full rounded-xl border border-rose-500/40 bg-rose-500/15 py-2.5 text-sm font-bold text-rose-200 hover:bg-rose-500/25 transition"
              >
                Main Menu
              </button>
            </div>
          </div>
        </div>
      )}

      {/* RACE FINISH RESULTS */}
      {mode === 'racing' && raceStatus === 'finished' && raceResults.length > 0 && (
        <div className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-slate-950/85 backdrop-blur-md p-4">
          <div className="w-full max-w-xl rounded-2xl border border-amber-400/40 bg-slate-900/95 p-6 shadow-2xl">
            <div className="flex items-center gap-3 border-b border-white/10 pb-4">
              <Trophy className="h-7 w-7 text-amber-400" />
              <div>
                <h2 className="text-2xl font-black italic">RACE FINISH — {track.name}</h2>
                <p className="text-xs font-semibold text-slate-400">Official Timing Classification</p>
              </div>
            </div>
            <div className="mt-4 divide-y divide-white/10">
              {raceResults.map((entry) => (
                <div
                  key={entry.id}
                  className={`flex items-center justify-between py-2.5 text-sm ${
                    entry.isPlayer ? 'font-black text-amber-300' : 'text-slate-200'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span className="w-6 text-center font-mono">#{entry.position}</span>
                    <span>{entry.name}</span>
                  </div>
                  <div className="flex items-center gap-4 font-mono">
                    <span>{formatRaceTime(entry.timeMs)}</span>
                    <span className="text-emerald-400">+${entry.rewardCredits}</span>
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => startMode('racing', { trackId: selectedTrackId })}
                className="rounded-xl bg-amber-400 px-5 py-2.5 text-sm font-black text-slate-950 hover:bg-amber-300 transition"
              >
                Race Again
              </button>
              <button
                type="button"
                onClick={exitToMenu}
                className="rounded-xl border border-white/15 bg-slate-800 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-700 transition"
              >
                Main Menu
              </button>
            </div>
          </div>
        </div>
      )}

      {/* COMBAT FINISH RESULTS */}
      {mode === 'combat' && combatStatus === 'finished' && combatResults.length > 0 && (
        <div className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-slate-950/85 backdrop-blur-md p-4">
          <div className="w-full max-w-xl rounded-2xl border border-rose-400/40 bg-slate-900/95 p-6 shadow-2xl">
            <div className="flex items-center gap-3 border-b border-white/10 pb-4">
              <Shield className="h-7 w-7 text-rose-400" />
              <div>
                <h2 className="text-2xl font-black italic">ARENA RESULTS</h2>
                <p className="text-xs font-semibold text-slate-400">Combat Classification</p>
              </div>
            </div>
            <div className="mt-4 divide-y divide-white/10">
              {combatResults.map((entry, idx) => (
                <div
                  key={entry.id}
                  className={`flex items-center justify-between py-2.5 text-sm ${
                    entry.isPlayer ? 'font-black text-cyan-300' : 'text-slate-200'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span className="w-6 text-center font-mono">#{idx + 1}</span>
                    <span>{entry.name}</span>
                  </div>
                  <div className="flex items-center gap-4 font-mono text-xs">
                    <span>{entry.kills} K</span>
                    <span>{entry.deaths} D</span>
                    <span className="text-amber-300">{entry.score} PTS</span>
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => startMode('combat')}
                className="rounded-xl bg-rose-500 px-5 py-2.5 text-sm font-black text-white hover:bg-rose-400 transition"
              >
                Play Again
              </button>
              <button
                type="button"
                onClick={exitToMenu}
                className="rounded-xl border border-white/15 bg-slate-800 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-700 transition"
              >
                Main Menu
              </button>
            </div>
          </div>
        </div>
      )}

      {/* INTERACTIVE WORLD MAP MODAL */}
      <WorldMapModal open={worldMapOpen} onClose={() => setWorldMapOpen(false)} />
    </div>
  );
}
