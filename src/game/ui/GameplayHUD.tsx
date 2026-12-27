'use client';

import { useEffect, useState } from 'react';
import { Crosshair, Pause } from 'lucide-react';
import { SettingsPanel } from './MenuScreens';
import { TouchControls } from './TouchControls';
import { useGameStore, type PhotoFilter, type WeaponSlot, type WeatherMode } from '../engine/store';
import { liveTelemetry } from '../engine/telemetry';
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

  const [options, setOptions] = useState(false);
  const online = useGameStore((s) => s.isMultiplayerRace || s.isMultiplayerCombat);
  const modal = useGameStore((s) => s.controllerModalOpen);
  const racing = mode === 'racing';
  const free = mode === 'open_world';
  const status = racing ? raceStatus : combatStatus;
  const armed = !racing && showWeapons;
  // High-frequency 20Hz UI sync from telemetry singleton
  const [hudData, setHudData] = useState({
    now: 0,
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
        ? (dest.roadDistanceM ??
          Math.round(Math.hypot(dest.x - liveTelemetry.x, dest.z - liveTelemetry.z)))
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
        now: Date.now(),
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
      if (modal || e.repeat) return;
      if (e.code === 'Escape' && (options || worldMapOpen)) {
        e.stopPropagation();
        setOptions(false);
        setWorldMapOpen(false);
      } else if (!paused && status !== 'finished' && e.code === 'KeyM' && mode !== 'combat') {
        audioEngine.playUiClick();
        setWorldMapOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [mode, options, worldMapOpen, paused, modal, status]);

  const rpmPct = Math.max(0, Math.min(1, hudData.rpm / 8000));

  const track = getTrackById(selectedTrackId);

  const capturePhoto = (filter: string) => {
    const canvas = document.querySelector('canvas');
    if (!canvas) return;
    try {
      const image = document.createElement('canvas');
      image.width = canvas.width;
      image.height = canvas.height;
      const ctx = image.getContext('2d');
      if (!ctx) return;
      ctx.filter = filter;
      ctx.drawImage(canvas, 0, 0);
      const url = image.toDataURL('image/png');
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
      <div className="ed-photo" style={{ backdropFilter: filterCss }}>
        <div>
          {(['natural', 'noir', 'cyber', 'golden'] as PhotoFilter[]).map((f) => (
            <button key={f} aria-pressed={photoFilter === f} onClick={() => setPhotoFilter(f)}>
              {f}
            </button>
          ))}
          <button onClick={() => requestAnimationFrame(() => capturePhoto(filterCss))}>Save PNG</button>
          <button onClick={() => setPhotoMode(false)}>Exit</button>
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

  const retry = () => startMode(mode, { trackId: selectedTrackId });
  if (status === 'finished') {
    const result = raceResults.find((r) => r.isPlayer);
    const place = racing ? racePosition : combatResults.findIndex((r) => r.isPlayer) + 1;
    return (
      <section className="timing-sheet">
        <GameLogo />
        <div>
          <div>
            <span className="ed-label">{racing ? track.name : 'Match results'}</span>
            <h1>{place ? 'P' + place : 'Finish'}</h1>
            {result
              ? formatRaceTime(result.timeMs) + '  ·  +' + result.rewardCredits + ' CR'
              : combatScore + ' pts'}
          </div>
          <ol>
            {(racing ? raceResults : combatResults).map((r, i) => (
              <li key={r.id} aria-current={r.isPlayer}>
                <span>{String('position' in r ? r.position : i + 1).padStart(2, '0')}</span>
                <strong>{r.name}</strong>
                <span>
                  {'timeMs' in r
                    ? r.timeMs
                      ? formatRaceTime(r.timeMs)
                      : 'Racing'
                    : r.kills + ' K / ' + r.deaths + ' D'}
                </span>
                <span>{'rewardCredits' in r ? r.rewardCredits + ' CR' : r.score + ' pts'}</span>
              </li>
            ))}
          </ol>
        </div>
        <footer>
          <button onClick={exitToMenu}>Main menu</button>
          {!online && (
            <button className="ed-primary" onClick={retry}>
              {racing ? 'Race again' : 'Play again'}
            </button>
          )}
        </footer>
      </section>
    );
  }
  if (paused && options) return <SettingsPanel onBack={() => setOptions(false)} />;
  if (paused)
    return (
      <div className="ed-pause">
        <section>
          <h1>Paused</h1>
          <button onClick={() => setPaused(false)}>Resume</button>
          {!free && !online && <button onClick={retry}>Restart</button>}
          <button onClick={() => setOptions(true)}>Settings</button>
          <button onClick={() => setPhotoMode(true)}>Photo mode</button>
          <button onClick={() => setControllerModalOpen(true)}>
            {controllerConnected ? 'Phone connected' : 'Pair phone'}
          </button>
          <button onClick={exitToMenu}>Main menu</button>
        </section>
        <section>
          <button onClick={cycleCameraStyle}>
            Camera <b>{cameraStyle}</b>
          </button>
          <button onClick={toggleMirrors}>
            Mirrors <b>{showMirrors ? 'On' : 'Off'}</b>
          </button>
          <button onClick={toggleHeadlights}>
            Lights <b>{headlightsMode}</b>
          </button>
          <button onClick={cycleRadioStation}>
            Radio <b>{radioStation}</b>
          </button>
          <button
            onClick={() =>
              setTouchControlMode(
                touchControlMode === 'buttons'
                  ? 'wheel'
                  : touchControlMode === 'wheel'
                    ? 'tilt'
                    : 'buttons',
              )
            }
          >
            Steering <b>{touchControlMode}</b>
          </button>
          {!racing && (
            <button onClick={toggleWeapons}>
              Weapons <b>{showWeapons ? 'On' : 'Off'}</b>
            </button>
          )}
          {free && (
            <>
              <button
                onClick={() => {
                  const presets: WeatherMode[] = ['clear', 'rain', 'snow', 'fog'];
                  setWeather(presets[(presets.indexOf(weather) + 1) % 4]);
                }}
              >
                Weather <b>{weather}</b>
              </button>
              <button onClick={() => setTimeOfDay(timeOfDay + 3)}>
                Time <b>{hudData.timeStr}</b>
              </button>
            </>
          )}
        </section>
      </div>
    );

  const latest = killFeed[0];
  const ammo = { mg: mgAmmo, missile: missileAmmo, mine: mineAmmo };
  return (
    <div className="drive-ui pointer-events-none fixed inset-0 z-20 overflow-hidden font-sans text-white safe-area-inset">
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
          <div className="ed-message">Impact · {hudData.slowMoSpeedKmh} km/h</div>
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
                {hudData.lockTarget.locked ? 'MISSILE LOCKED' : 'LOCKING...'} •{' '}
                {hudData.lockTarget.distance}m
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

      <section className="ed-rank">
        {racing ? (
          <>
            <div>
              <strong>{racePosition}</strong> / {raceTotalRacers}
            </div>
            {track.isCircuit && (
              <span>
                Lap {raceLap} / {raceTotalLaps}
              </span>
            )}
            <span>
              Gate {raceCheckpoint} / {raceTotalCheckpoints} · {raceDistanceRemainingM} m
            </span>
          </>
        ) : free ? (
          <>
            <b>{hudData.timeStr}</b>
            {wantedLevel > 0 && (
              <span>
                {'★'.repeat(wantedLevel)} · Evading {Math.round(wantedEvadePct)}%
              </span>
            )}
            {hudData.destination && <span>GPS · {hudData.destDistanceM} m</span>}
            {hudData.nearbyGarageName && <button onClick={openInWorldGarage}>Enter garage</button>}
          </>
        ) : (
          <>
            <div>
              <strong>{combatScore}</strong> pts
            </div>
            <span>
              {kills} kills · {combatAliveCount} alive
            </span>
          </>
        )}
        {online && (
          <span>
            Room {multiplayerRoomCode} · {multiplayerPlayerCount} drivers
          </span>
        )}
      </section>
      <section className="ed-clock">
        <div>
          {!free && (
            <strong>
              {racing
                ? formatRaceTime(raceElapsedMs)
                : formatRaceTime(Math.ceil(combatTimeRemainingSec) * 1000).slice(0, 5)}
            </strong>
          )}
          {racing && raceLastSplitDeltaMs !== null && (
            <span>
              {raceLastSplitDeltaMs >= 0 ? '+' : ''}
              {(raceLastSplitDeltaMs / 1000).toFixed(2)} s
            </span>
          )}
        </div>
        <button
          aria-label="Pause"
          onClick={() => {
            audioEngine.silenceGameplay();
            setPaused(true);
          }}
        >
          <Pause fill="currentColor" size={18} />
        </button>
      </section>
      {status === 'lobby' ? (
        <div className="ed-room">
          <GameLogo />
          <h2>Room {multiplayerRoomCode}</h2>
          <p>{multiplayerPlayerCount} connected</p>
          <button className="ed-primary" onClick={() => multiplayerClient.sendStartMatch()}>
            Start match
          </button>
          <button onClick={exitToMenu}>Leave</button>
        </div>
      ) : (
        <>
          {status === 'countdown' ? (
            <div className="ed-count">{racing ? raceCountdown : 'Ready'}</div>
          ) : respawnTimerSec > 0 ? (
            <div className="ed-count">{Math.ceil(respawnTimerSec)}</div>
          ) : (
            <div className="ed-message">
              {hudData.activeStuntLabel
                ? hudData.activeStuntLabel + ' × ' + hudData.stuntCombo
                : latest && hudData.now > 0 && hudData.now - latest.timestamp < 2400
                  ? latest.text
                  : ''}
            </div>
          )}
          <GTAMinimap onOpenWorldMap={() => setWorldMapOpen(true)} />
          <section className="ed-speed">
            <div>
              <b>{hudData.gear}</b>
              <strong>{Math.round(Math.abs(hudData.speedKmh))}</strong> km/h
            </div>
            <div className="ed-tach">
              <i
                style={{
                  width: rpmPct * 100 + '%',
                  background: rpmPct > 0.8 ? 'var(--signal)' : 'white',
                }}
              />
            </div>
            <div className="ed-tach">
              <i style={{ width: hudData.nitro + '%' }} />
            </div>
          </section>
          {armed && (
            <div className="ed-weapons">
              {(Object.keys(ammo) as WeaponSlot[]).map((key) => (
                <button
                  key={key}
                  aria-pressed={activeWeapon === key}
                  onClick={() => setActiveWeapon(key)}
                >
                  {key} {ammo[key] >= 9999 ? '∞' : ammo[key]}
                </button>
              ))}
            </div>
          )}
          {!worldMapOpen && !modal && <TouchControls armed={armed} />}
        </>
      )}
      {worldMapOpen && <WorldMapModal open onClose={() => setWorldMapOpen(false)} />}
    </div>
  );
}
