'use client';

import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  LogOut,
  Gamepad2,
  Play,
  QrCode,
  Settings,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useGameStore, type GraphicsQuality, type KeybindMap, type TouchControlMode } from '../engine/store';
import { RACE_TRACKS } from '../racing/tracks';
import { COMBAT_ARENAS, type CombatVariant } from '../combat/arenas';
import { VEHICLES, computeEffectiveStats } from '../vehicles/catalog';
import { getSupabaseBrowserClient, isSupabaseConfigured } from '@/lib/supabase';
import { syncProfileFromCloud } from '../engine/cloudSync';
import { audioEngine } from '../engine/audio';
import { GameLogo } from './GameLogo';
import ShowcaseCanvas from '../components/ShowcaseCanvas';

type MenuTab = 'open_world' | 'racing' | 'combat';

export function MainMenu() {
  const setScreen = useGameStore((s) => s.setScreen);
  const startMode = useGameStore((s) => s.startMode);
  const selectedVehicleId = useGameStore((s) => s.selectedVehicleId);
  const selectVehicle = useGameStore((s) => s.selectVehicle);
  const customizations = useGameStore((s) => s.customizations);
  const updateCustomization = useGameStore((s) => s.updateCustomization);
  const credits = useGameStore((s) => s.credits);
  const user = useGameStore((s) => s.user);
  const muted = useGameStore((s) => s.muted);
  const setAudioSettings = useGameStore((s) => s.setAudioSettings);
  const controllerConnected = useGameStore((s) => s.controllerConnected);
  const setControllerModalOpen = useGameStore((s) => s.setControllerModalOpen);

  const [activeTab, setActiveTab] = useState<MenuTab>('open_world');
  const [chosenTrackId, setChosenTrackId] = useState(RACE_TRACKS[0].id);
  const [chosenArenaId, setChosenArenaId] = useState(COMBAT_ARENAS[0].id);
  const [chosenVariant, setChosenVariant] = useState<CombatVariant>('ffa');

  const activeIdx = Math.max(
    0,
    VEHICLES.findIndex((v) => v.id === selectedVehicleId)
  );
  const activeCar = VEHICLES[activeIdx];
  const activeStats = computeEffectiveStats(activeCar, customizations[activeCar.id]);

  const cycleCar = (dir: -1 | 1) => {
    audioEngine.playUiClick();
    const nextIdx = (activeIdx + dir + VEHICLES.length) % VEHICLES.length;
    selectVehicle(VEHICLES[nextIdx].id);
  };

  const launchCurrentMode = () => {
    audioEngine.playUiClick();
    if (activeTab === 'open_world') {
      startMode('open_world');
    } else if (activeTab === 'racing') {
      startMode('racing', { trackId: chosenTrackId, multiplayer: false });
    } else {
      startMode('combat', {
        arenaId: chosenArenaId,
        combatVariant: chosenVariant,
        multiplayer: false,
      });
    }
  };

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#080a0f] text-zinc-100 select-none">
      {/* Full-Screen Wet Tarmac 3D Car Showroom */}
      <div className="absolute inset-0">
        <ShowcaseCanvas />
      </div>
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#080a0f]/95 via-[#080a0f]/45 to-[#080a0f]/60" />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#080a0f] via-transparent to-[#080a0f]/80" />

      {/* TOP COMMERCIAL MOTORSPORT HEADER NAV */}
      <header className="relative z-10 flex items-center justify-between border-b border-white/10 px-8 py-4 backdrop-blur-sm bg-black/35">
        <div className="flex items-center gap-8">
          <GameLogo size="md" showSubtitle />

          <nav className="hidden lg:flex items-center gap-1 text-xs font-black tracking-widest uppercase">
            {(
              [
                { id: 'open_world', label: 'Free Drive' },
                { id: 'racing', label: 'Racing' },
                { id: 'combat', label: 'Smash Arena' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                onClick={() => {
                  audioEngine.playUiClick();
                  setActiveTab(tab.id);
                }}
                className={`px-4 py-2 transition border-b-2 ${
                  activeTab === tab.id
                    ? 'border-red-500 text-white bg-white/5'
                    : 'border-transparent text-zinc-400 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}

            <span className="mx-2 h-4 w-px bg-white/15" />

            {(
              [
                { id: 'multiplayer', label: 'Online' },
                { id: 'garage', label: 'Garage' },
                { id: 'leaderboards', label: 'Rankings' },
                { id: 'profile', label: 'Profile' },
                { id: 'settings', label: 'Options' },
              ] as const
            ).map((nav) => (
              <button
                key={nav.id}
                onClick={() => {
                  audioEngine.playUiClick();
                  setScreen(nav.id);
                }}
                className="px-3.5 py-2 text-zinc-400 hover:text-white transition"
              >
                {nav.label}
              </button>
            ))}
            <button
              onClick={() => {
                audioEngine.playUiClick();
                setControllerModalOpen(true);
              }}
              className={`ml-1 inline-flex items-center gap-1.5 rounded border px-3 py-1.5 transition ${
                controllerConnected
                  ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300'
                  : 'border-cyan-400/35 bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500/20'
              }`}
              title="Pair Phone Gaming Emulator via QR Code"
            >
              <Gamepad2 className="h-3.5 w-3.5" />
              Phone Pad
              {controllerConnected && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />}
            </button>
          </nav>
        </div>

        <div className="flex items-center gap-4">
          <button
            onClick={() => {
              audioEngine.resume();
              setAudioSettings({ muted: !muted });
            }}
            title={muted ? 'Unmute Audio' : 'Mute Audio'}
            className="p-2 text-zinc-300 hover:text-white transition border border-white/10 bg-black/40"
          >
            {muted ? <VolumeX className="h-4 w-4 text-red-400" /> : <Volume2 className="h-4 w-4" />}
          </button>

          <div className="text-right border-l border-white/15 pl-4">
            <div className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">
              {user.username}
            </div>
            <div className="font-mono text-sm font-black text-amber-400">
              ${credits.toLocaleString()}
            </div>
          </div>
        </div>
      </header>

      {/* MAIN SHOWROOM FOREGROUND */}
      <div className="relative z-10 flex h-[calc(100vh-74px)] flex-col justify-between p-8">
        {/* Mobile/Compact Nav Row */}
        <div className="flex lg:hidden flex-wrap gap-2">
          {(['open_world', 'racing', 'combat'] as const).map((t) => (
            <button
              key={t}
              onClick={() => setActiveTab(t)}
              className={`px-3 py-1.5 text-xs font-black uppercase tracking-wider ${
                activeTab === t ? 'bg-red-600 text-white' : 'bg-black/60 text-zinc-300'
              }`}
            >
              {t.replace('_', ' ')}
            </button>
          ))}
          {(['multiplayer', 'garage', 'leaderboards', 'profile', 'settings'] as const).map((s) => (
            <button
              key={s}
              onClick={() => setScreen(s)}
              className="px-3 py-1.5 text-xs font-bold uppercase bg-black/60 text-zinc-300"
            >
              {s}
            </button>
          ))}
        </div>

        {/* Middle-Right Mode Configuration Panel (Track / Arena Selectors) */}
        <div className="flex flex-1 items-center justify-end">
          {activeTab === 'racing' && (
            <div className="w-full max-w-md bg-black/75 backdrop-blur-md border-l-4 border-red-600 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black uppercase tracking-[0.2em] text-red-500">
                  Event Selection
                </span>
                <button
                  onClick={() => setScreen('multiplayer')}
                  className="text-[11px] font-bold uppercase text-amber-400 hover:underline"
                >
                  Open Online Lobbies →
                </button>
              </div>
              <div className="max-h-64 overflow-y-auto space-y-1.5 pr-1">
                {RACE_TRACKS.map((tr) => (
                  <button
                    key={tr.id}
                    onClick={() => {
                      audioEngine.playUiClick();
                      setChosenTrackId(tr.id);
                    }}
                    className={`w-full px-3.5 py-2.5 text-left transition border-l-2 ${
                      chosenTrackId === tr.id
                        ? 'border-amber-400 bg-white/10 text-white'
                        : 'border-transparent bg-white/5 text-zinc-400 hover:text-white'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider">
                      <span className="text-amber-400">{tr.category}</span>
                      <span>
                        {tr.laps} {tr.laps > 1 ? 'Laps' : 'Sprint'} • {tr.difficulty}
                      </span>
                    </div>
                    <div className="font-black text-sm mt-0.5">{tr.name}</div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'combat' && (
            <div className="w-full max-w-md bg-black/75 backdrop-blur-md border-l-4 border-amber-500 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black uppercase tracking-[0.2em] text-amber-500">
                  Arena Rules
                </span>
                <button
                  onClick={() => setScreen('multiplayer')}
                  className="text-[11px] font-bold uppercase text-amber-400 hover:underline"
                >
                  Online Combat →
                </button>
              </div>
              <div className="space-y-1.5">
                {COMBAT_ARENAS.map((a) => (
                  <button
                    key={a.id}
                    onClick={() => {
                      audioEngine.playUiClick();
                      setChosenArenaId(a.id);
                    }}
                    className={`w-full px-3.5 py-2.5 text-left border-l-2 ${
                      chosenArenaId === a.id
                        ? 'border-amber-400 bg-white/10 text-white'
                        : 'border-transparent bg-white/5 text-zinc-400'
                    }`}
                  >
                    <div className="font-black text-sm">{a.name}</div>
                    <div className="text-[11px] text-zinc-400">{a.description}</div>
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'ffa', label: 'Free-For-All' },
                    { id: 'team', label: 'Team Battle' },
                    { id: 'last_car_standing', label: 'Last Car' },
                  ] as const
                ).map((v) => (
                  <button
                    key={v.id}
                    onClick={() => {
                      audioEngine.playUiClick();
                      setChosenVariant(v.id);
                    }}
                    className={`py-2 text-[11px] font-black uppercase tracking-wider ${
                      chosenVariant === v.id
                        ? 'bg-amber-500 text-black'
                        : 'bg-white/5 text-zinc-300'
                    }`}
                  >
                    {v.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* BOTTOM MOTORSPORT LAUNCH DECK */}
        <div className="flex flex-wrap items-end justify-between gap-6">
          {/* Left: Mode Headline + Skewed Play CTA */}
          <div className="space-y-4 max-w-xl">
            <div>
              <div className="text-xs font-black uppercase tracking-[0.28em] text-red-500">
                {activeTab === 'open_world'
                  ? 'Mode 01 // Free Roam'
                  : activeTab === 'racing'
                    ? 'Mode 02 // Championship'
                    : 'Mode 03 // Smash & Crash'}
              </div>
              <h1 className="mt-1 text-4xl md:text-5xl font-black italic uppercase tracking-tight text-white">
                {activeTab === 'open_world'
                  ? 'Open World Free Drive'
                  : activeTab === 'racing'
                    ? RACE_TRACKS.find((t) => t.id === chosenTrackId)?.name
                    : COMBAT_ARENAS.find((a) => a.id === chosenArenaId)?.name}
              </h1>
              <p className="mt-1 text-xs text-zinc-400">
                {activeTab === 'open_world'
                  ? 'Explore 9 connected biomes with live traffic, traffic signals, police pursuits, day/night & dynamic weather.'
                  : activeTab === 'racing'
                    ? 'Compete across 7 distinct racing tracks with lap checkpoints, AI rivals, or online Colyseus multiplayer.'
                    : 'Battle with twin machine guns, homing missiles, proximity mines, and arena power-ups.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                onClick={launchCurrentMode}
                className="flex items-center gap-3 bg-red-600 hover:bg-red-500 px-9 py-3.5 text-base font-black italic uppercase tracking-wider text-white shadow-[0_0_25px_rgba(220,38,38,0.45)] transition transform -skew-x-12"
              >
                <span className="flex items-center gap-2 skew-x-12">
                  <Play className="h-5 w-5 fill-white" />
                  {activeTab === 'open_world'
                    ? 'Enter World'
                    : activeTab === 'racing'
                      ? 'Start Race'
                      : 'Enter Arena'}
                </span>
              </button>

              <button
                onClick={() => {
                  audioEngine.playUiClick();
                  setScreen('garage');
                }}
                className="border border-white/25 bg-black/50 hover:bg-white/10 px-6 py-3.5 text-sm font-black uppercase tracking-wider text-zinc-200 transition -skew-x-12"
              >
                <span className="block skew-x-12">Customize Car</span>
              </button>

              <button
                onClick={() => {
                  audioEngine.playUiClick();
                  setControllerModalOpen(true);
                }}
                className={`border px-5 py-3.5 text-sm font-black uppercase tracking-wider transition -skew-x-12 ${
                  controllerConnected
                    ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30'
                    : 'border-cyan-400/45 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25'
                }`}
              >
                <span className="flex items-center gap-2 skew-x-12">
                  <QrCode className="h-4 w-4" />
                  {controllerConnected ? 'Phone Paired' : 'Phone Emulator'}
                </span>
              </button>
            </div>
          </div>

          {/* Right: Active Vehicle Switcher, Factory Swatches & Telemetry Bars */}
          <div className="w-full sm:w-96 rounded-2xl border border-white/12 bg-slate-950/80 backdrop-blur-xl p-4 space-y-3 shadow-[0_12px_45px_rgba(0,0,0,0.65)]">
            <div className="flex items-center justify-between gap-2">
              <button
                onClick={() => cycleCar(-1)}
                className="rounded-lg border border-white/10 bg-white/5 p-2 hover:bg-white/15 hover:border-cyan-400/50 text-zinc-200 transition"
                title="Previous Vehicle"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <div className="text-center min-w-0 flex-1">
                <div className="flex items-center justify-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-cyan-400">
                  <span>{activeCar.category}</span>
                  <span className="text-zinc-500">•</span>
                  <span className="text-amber-400">
                    {activeIdx + 1} / {VEHICLES.length}
                  </span>
                </div>
                <div className="text-base font-black italic uppercase tracking-wide text-white truncate">
                  {activeCar.name}
                </div>
              </div>
              <button
                onClick={() => cycleCar(1)}
                className="rounded-lg border border-white/10 bg-white/5 p-2 hover:bg-white/15 hover:border-cyan-400/50 text-zinc-200 transition"
                title="Next Vehicle"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {/* Quick Showroom Factory Edition Dots */}
            {activeCar.factoryVariants.length > 0 && (
              <div className="flex items-center justify-between gap-2 border-y border-white/10 py-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                  Edition
                </span>
                <div className="flex items-center gap-1.5">
                  {activeCar.factoryVariants.map((fv) => {
                    const activeTrim =
                      (customizations[activeCar.id]?.paintColor ?? activeCar.defaultColor).toLowerCase() ===
                      fv.paintColor.toLowerCase();
                    return (
                      <button
                        key={fv.id}
                        title={fv.label}
                        onClick={() => {
                          audioEngine.playUiClick();
                          updateCustomization(activeCar.id, {
                            factoryGlbPath: fv.glbPath,
                            paintColor: fv.paintColor,
                            accentColor: fv.accentColor,
                            ...(fv.wheelColor ? { wheelColor: fv.wheelColor } : {}),
                          });
                        }}
                        className={`h-5 w-5 rounded-full border-2 transition ${
                          activeTrim ? 'border-white scale-110 shadow-[0_0_8px_rgba(255,255,255,0.6)]' : 'border-white/25 opacity-80 hover:opacity-100'
                        }`}
                        style={{ backgroundColor: fv.paintColor }}
                      />
                    );
                  })}
                </div>
              </div>
            )}

            <div className="space-y-2 text-[10px] font-bold uppercase tracking-wider">
              {[
                {
                  label: 'Top Speed',
                  text: `${activeStats.displayMaxKmh} km/h`,
                  val: Math.min(100, (activeStats.displayMaxKmh / 150) * 100),
                  bar: 'from-cyan-400 to-sky-300',
                },
                {
                  label: 'Accel',
                  text: `${activeStats.acceleration.toFixed(0)}`,
                  val: Math.min(100, (activeStats.acceleration / 46) * 100),
                  bar: 'from-emerald-400 to-teal-300',
                },
                {
                  label: 'Handling',
                  text: `${activeStats.handling.toFixed(2)}`,
                  val: Math.min(100, (activeStats.handling / 1.42) * 100),
                  bar: 'from-amber-400 to-yellow-300',
                },
                {
                  label: 'Armor',
                  text: `${activeStats.maxArmor}`,
                  val: Math.min(100, (activeStats.maxArmor / 225) * 100),
                  bar: 'from-rose-500 to-orange-400',
                },
              ].map((stat) => (
                <div key={stat.label} className="flex items-center gap-2">
                  <span className="w-20 text-zinc-400">{stat.label}</span>
                  <div className="h-1.5 flex-1 rounded-full bg-zinc-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full bg-gradient-to-r ${stat.bar} transition-all duration-300`}
                      style={{ width: `${stat.val}%` }}
                    />
                  </div>
                  <span className="w-14 text-right font-mono text-zinc-200">{stat.text}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function LeaderboardsPanel() {
  const setScreen = useGameStore((s) => s.setScreen);
  const [board, setBoard] = useState<'race' | 'combat'>('race');
  const [trackId, setTrackId] = useState(RACE_TRACKS[0].id);
  const [loading, setLoading] = useState(true);
  const [configured, setConfigured] = useState(true);
  const [entries, setEntries] = useState<Array<Record<string, unknown>>>([]);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch(`/api/leaderboard?board=${board}&trackId=${encodeURIComponent(trackId)}`)
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        setConfigured(Boolean(data.configured));
        setEntries(data.entries ?? []);
        setMessage(data.message ?? data.error ?? null);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setLoading(false);
        setMessage('Failed to load leaderboard data.');
      });
    return () => {
      active = false;
    };
  }, [board, trackId]);

  return (
    <div className="min-h-screen w-screen bg-[#080a0f] text-white p-6">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex items-center justify-between border-b border-zinc-800 pb-4">
          <button
            onClick={() => setScreen('menu')}
            className="flex items-center gap-2 bg-zinc-900 border border-zinc-700 px-4 py-2 text-sm font-bold"
          >
            <ArrowLeft className="h-4 w-4 text-red-500" /> Back
          </button>
          <h1 className="text-2xl font-black italic uppercase">Global Leaderboards</h1>
          <div />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={() => setBoard('race')}
            className={`px-4 py-2 text-sm font-bold uppercase ${
              board === 'race' ? 'bg-red-600 text-white' : 'bg-zinc-900 border border-zinc-800'
            }`}
          >
            Racing Time Trials
          </button>
          <button
            onClick={() => setBoard('combat')}
            className={`px-4 py-2 text-sm font-bold uppercase ${
              board === 'combat' ? 'bg-amber-500 text-black' : 'bg-zinc-900 border border-zinc-800'
            }`}
          >
            Combat Arena Rankings
          </button>
          {board === 'race' && (
            <select
              value={trackId}
              onChange={(e) => setTrackId(e.target.value)}
              className="bg-zinc-900 border border-zinc-700 px-3 py-2 text-sm ml-auto"
            >
              {RACE_TRACKS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          )}
        </div>

        {!configured && message && (
          <div className="bg-amber-500/15 border border-amber-500/40 p-4 text-sm text-amber-200">
            {message}
          </div>
        )}

        <div className="bg-zinc-900/80 border border-zinc-800 overflow-hidden">
          {loading ? (
            <div className="p-10 text-center text-zinc-400">Loading leaderboard...</div>
          ) : entries.length === 0 ? (
            <div className="p-10 text-center text-zinc-400">
              No leaderboard records found yet for this selection.
            </div>
          ) : (
            <table className="w-full text-left text-sm">
              <thead className="bg-zinc-950 text-xs uppercase text-zinc-400">
                <tr>
                  <th className="px-4 py-3">#</th>
                  <th className="px-4 py-3">Driver</th>
                  <th className="px-4 py-3">Vehicle</th>
                  <th className="px-4 py-3 text-right">
                    {board === 'race' ? 'Best Time' : 'Score / Kills'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800">
                {entries.map((row, idx) => (
                  <tr key={idx} className="hover:bg-zinc-800/40">
                    <td className="px-4 py-3 font-mono font-black text-amber-400">#{idx + 1}</td>
                    <td className="px-4 py-3 font-bold">
                      {String(
                        row.username || (row.profiles as { username?: string })?.username || 'Driver'
                      )}
                    </td>
                    <td className="px-4 py-3 text-zinc-300">{String(row.vehicle_id || '')}</td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-white">
                      {board === 'race'
                        ? `${(Number(row.finish_time_ms || 0) / 1000).toFixed(2)}s`
                        : `${row.score} pts (${row.kills} K)`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

export function ProfilePanel() {
  const setScreen = useGameStore((s) => s.setScreen);
  const user = useGameStore((s) => s.user);
  const setUser = useGameStore((s) => s.setUser);
  const credits = useGameStore((s) => s.credits);
  const xp = useGameStore((s) => s.xp);
  const unlockedVehicles = useGameStore((s) => s.unlockedVehicles);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [usernameInput, setUsernameInput] = useState(user.username);
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [feedback, setFeedback] = useState<string | null>(null);
  const configured = isSupabaseConfigured();

  const handleSupabaseAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    const sb = getSupabaseBrowserClient();
    if (!sb) return;
    setFeedback(null);

    if (authMode === 'signup') {
      const { data, error } = await sb.auth.signUp({
        email,
        password,
        options: { data: { username: usernameInput || 'ApexDriver' } },
      });
      if (error) {
        setFeedback(error.message);
        return;
      }
      if (data.user) {
        setUser({
          id: data.user.id,
          email: data.user.email,
          username: usernameInput || 'ApexDriver',
          isGuest: false,
        });
        setFeedback('Account created and signed in!');
      }
    } else {
      const { data, error } = await sb.auth.signInWithPassword({ email, password });
      if (error) {
        setFeedback(error.message);
        return;
      }
      if (data.user) {
        setUser({
          id: data.user.id,
          email: data.user.email,
          username: (data.user.user_metadata?.username as string) || email.split('@')[0],
          isGuest: false,
        });
        void syncProfileFromCloud();
        setFeedback('Signed in successfully!');
      }
    }
  };

  const handleSignOut = async () => {
    const sb = getSupabaseBrowserClient();
    if (sb) await sb.auth.signOut();
    setUser({ id: 'local-driver', username: 'ApexDriver', isGuest: true });
    setFeedback('Signed out.');
  };

  return (
    <div className="min-h-screen w-screen bg-[#080a0f] text-white p-6">
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex items-center justify-between border-b border-zinc-800 pb-4">
          <button
            onClick={() => setScreen('menu')}
            className="flex items-center gap-2 bg-zinc-900 border border-zinc-700 px-4 py-2 text-sm font-bold"
          >
            <ArrowLeft className="h-4 w-4 text-red-500" /> Back
          </button>
          <h1 className="text-2xl font-black italic uppercase">Driver Profile</h1>
          <div />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-zinc-900 border border-zinc-800 p-4">
            <span className="text-xs text-zinc-400 uppercase">Driver Tag</span>
            <div className="mt-1 text-xl font-black text-white">{user.username}</div>
            <div className="text-xs text-zinc-400">{user.isGuest ? 'Local Session' : user.email}</div>
          </div>
          <div className="bg-zinc-900 border border-zinc-800 p-4">
            <span className="text-xs text-zinc-400 uppercase">Balance &amp; XP</span>
            <div className="mt-1 text-xl font-black text-amber-400">${credits.toLocaleString()}</div>
            <div className="text-xs text-zinc-400">{xp.toLocaleString()} Career XP</div>
          </div>
          <div className="bg-zinc-900 border border-zinc-800 p-4">
            <span className="text-xs text-zinc-400 uppercase">Garage Fleet</span>
            <div className="mt-1 text-xl font-black">
              {unlockedVehicles.length} / {VEHICLES.length}
            </div>
            <div className="text-xs text-zinc-400">Vehicles Unlocked</div>
          </div>
        </div>

        <div className="bg-zinc-900 border border-zinc-800 p-5 space-y-3">
          <h2 className="font-black uppercase text-sm text-red-500">Display Callsign</h2>
          <div className="flex gap-2">
            <input
              value={usernameInput}
              onChange={(e) => setUsernameInput(e.target.value)}
              maxLength={24}
              className="flex-1 bg-zinc-950 border border-zinc-700 px-3 py-2 text-sm"
            />
            <button
              onClick={() => {
                if (usernameInput.trim().length >= 3) {
                  setUser({ ...user, username: usernameInput.trim() });
                  setFeedback('Callsign updated!');
                }
              }}
              className="bg-red-600 px-4 py-2 text-sm font-black text-white"
            >
              Save Callsign
            </button>
          </div>
        </div>

        <div className="bg-zinc-900 border border-zinc-800 p-5 space-y-4">
          <h2 className="font-black uppercase text-sm text-white">Cloud Account (Supabase Auth)</h2>
          {!configured ? (
            <div className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 p-3">
              Supabase environment variables are not configured. Set{' '}
              <code>NEXT_PUBLIC_SUPABASE_URL</code> and <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code>{' '}
              in <code>.env.local</code> to enable cloud login and global rank persistence.
            </div>
          ) : !user.isGuest ? (
            <div className="flex items-center justify-between">
              <div className="text-sm text-emerald-300">Signed in as {user.email}</div>
              <button
                onClick={handleSignOut}
                className="flex items-center gap-1.5 bg-red-600/80 px-4 py-2 text-xs font-bold"
              >
                <LogOut className="h-3.5 w-3.5" /> Sign Out
              </button>
            </div>
          ) : (
            <form onSubmit={handleSupabaseAuth} className="space-y-3">
              <div className="flex gap-2 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setAuthMode('login')}
                  className={`px-3 py-1.5 ${
                    authMode === 'login' ? 'bg-red-600 text-white' : 'bg-zinc-800'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => setAuthMode('signup')}
                  className={`px-3 py-1.5 ${
                    authMode === 'signup' ? 'bg-red-600 text-white' : 'bg-zinc-800'
                  }`}
                >
                  Create Account
                </button>
              </div>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email"
                className="w-full bg-zinc-950 border border-zinc-700 px-3 py-2 text-sm"
              />
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password (min 6 chars)"
                className="w-full bg-zinc-950 border border-zinc-700 px-3 py-2 text-sm"
              />
              <button type="submit" className="bg-red-600 px-5 py-2.5 text-sm font-black text-white">
                {authMode === 'login' ? 'Sign In' : 'Register Driver'}
              </button>
            </form>
          )}
          {feedback && <div className="text-xs text-amber-300">{feedback}</div>}
        </div>
      </div>
    </div>
  );
}

export function SettingsPanel() {
  const setScreen = useGameStore((s) => s.setScreen);
  const graphicsQuality = useGameStore((s) => s.graphicsQuality);
  const setGraphicsQuality = useGameStore((s) => s.setGraphicsQuality);
  const masterVolume = useGameStore((s) => s.masterVolume);
  const engineVolume = useGameStore((s) => s.engineVolume);
  const sfxVolume = useGameStore((s) => s.sfxVolume);
  const radioVolume = useGameStore((s) => s.radioVolume);
  const muted = useGameStore((s) => s.muted);
  const setAudioSettings = useGameStore((s) => s.setAudioSettings);
  const steeringSensitivity = useGameStore((s) => s.steeringSensitivity);
  const setSteeringSensitivity = useGameStore((s) => s.setSteeringSensitivity);
  const autoDayNight = useGameStore((s) => s.autoDayNight);
  const setAutoDayNight = useGameStore((s) => s.setAutoDayNight);
  const keybinds = useGameStore((s) => s.keybinds);
  const setKeybind = useGameStore((s) => s.setKeybind);
  const resetKeybinds = useGameStore((s) => s.resetKeybinds);
  const touchControlMode = useGameStore((s) => s.touchControlMode);
  const setTouchControlMode = useGameStore((s) => s.setTouchControlMode);
  const [capturingKey, setCapturingKey] = useState<keyof KeybindMap | null>(null);

  useEffect(() => {
    if (!capturingKey) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      setKeybind(capturingKey, e.code);
      setCapturingKey(null);
    };
    window.addEventListener('keydown', onKey, { once: true });
    return () => window.removeEventListener('keydown', onKey);
  }, [capturingKey, setKeybind]);

  return (
    <div className="min-h-screen w-screen bg-[#080a0f] text-white p-6">
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="flex items-center justify-between border-b border-zinc-800 pb-4">
          <button
            onClick={() => setScreen('menu')}
            className="flex items-center gap-2 bg-zinc-900 border border-zinc-700 px-4 py-2 text-sm font-bold"
          >
            <ArrowLeft className="h-4 w-4 text-red-500" /> Back
          </button>
          <h1 className="text-2xl font-black italic uppercase flex items-center gap-2">
            <Settings className="h-5 w-5 text-red-500" /> Options
          </h1>
          <div />
        </div>

        <div className="bg-zinc-900 border border-zinc-800 p-5 space-y-3">
          <h2 className="font-black uppercase text-sm text-red-500">Graphics Quality Preset</h2>
          <div className="grid grid-cols-4 gap-2">
            {(['LOW', 'MEDIUM', 'HIGH', 'ULTRA'] as GraphicsQuality[]).map((q) => (
              <button
                key={q}
                onClick={() => setGraphicsQuality(q)}
                className={`py-2.5 text-xs font-black ${
                  graphicsQuality === q
                    ? 'bg-red-600 text-white'
                    : 'bg-zinc-950 border border-zinc-800 text-zinc-300'
                }`}
              >
                {q}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2 text-xs text-zinc-300 pt-2">
            <input
              type="checkbox"
              checked={autoDayNight}
              onChange={(e) => setAutoDayNight(e.target.checked)}
            />
            Dynamic 24-Hour Day &amp; Night Cycle
          </label>
        </div>

        <div className="bg-zinc-900 border border-zinc-800 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-black uppercase text-sm text-red-500 flex items-center gap-2">
              <Volume2 className="h-4 w-4" /> Audio Mix
            </h2>
            <button
              onClick={() => {
                audioEngine.resume();
                setAudioSettings({ muted: !muted });
              }}
              className={`px-3 py-1 text-xs font-bold ${
                muted ? 'bg-red-600 text-white' : 'bg-zinc-800 text-zinc-200'
              }`}
            >
              {muted ? 'MUTED' : 'SOUND ON'}
            </button>
          </div>
          <div className="space-y-3 text-xs">
            <label className="block">
              <span className="flex justify-between mb-1">
                <span>Master Volume</span>
                <span>{Math.round(masterVolume * 100)}%</span>
              </span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={masterVolume}
                onChange={(e) => setAudioSettings({ masterVolume: Number(e.target.value) })}
                className="w-full accent-red-500"
              />
            </label>
            <label className="block">
              <span className="flex justify-between mb-1">
                <span>Engine, Turbo &amp; Exhaust</span>
                <span>{Math.round(engineVolume * 100)}%</span>
              </span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={engineVolume}
                onChange={(e) => setAudioSettings({ engineVolume: Number(e.target.value) })}
                className="w-full accent-red-500"
              />
            </label>
            <label className="block">
              <span className="flex justify-between mb-1">
                <span>Crashes, Traffic, Sirens &amp; Weapons</span>
                <span>{Math.round(sfxVolume * 100)}%</span>
              </span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={sfxVolume}
                onChange={(e) => setAudioSettings({ sfxVolume: Number(e.target.value) })}
                className="w-full accent-red-500"
              />
            </label>
            <label className="block">
              <span className="flex justify-between mb-1">
                <span>Car Radio Music [N]</span>
                <span>{Math.round(radioVolume * 100)}%</span>
              </span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={radioVolume}
                onChange={(e) => setAudioSettings({ radioVolume: Number(e.target.value) })}
                className="w-full accent-red-500"
              />
            </label>
          </div>
        </div>

        <div className="bg-zinc-900 border border-zinc-800 p-5 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <h2 className="font-black uppercase text-sm text-red-500">Controls, Gamepad &amp; Keybinds</h2>
            <button
              onClick={resetKeybinds}
              className="px-2.5 py-1 bg-zinc-800 hover:bg-zinc-700 text-[11px] font-bold"
            >
              Reset Defaults
            </button>
          </div>
          <label className="block">
            <span className="flex justify-between mb-1">
              <span>Steering Sensitivity</span>
              <span>{steeringSensitivity.toFixed(2)}x</span>
            </span>
            <input
              type="range"
              min={0.5}
              max={1.6}
              step={0.05}
              value={steeringSensitivity}
              onChange={(e) => setSteeringSensitivity(Number(e.target.value))}
              className="w-full accent-red-500"
            />
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-2 text-zinc-300">
            {(Object.keys(keybinds) as Array<keyof KeybindMap>).map((action) => (
              <button
                key={action}
                onClick={() => setCapturingKey(action)}
                className={`flex items-center justify-between px-2.5 py-1.5 border text-left ${
                  capturingKey === action
                    ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                    : 'border-zinc-800 bg-zinc-950 hover:border-zinc-600'
                }`}
              >
                <span className="capitalize text-[11px] text-zinc-400">{action}</span>
                <kbd className="font-mono text-[11px] font-bold text-white">
                  {capturingKey === action ? 'PRESS...' : keybinds[action]}
                </kbd>
              </button>
            ))}
          </div>
          <div className="pt-2">
            <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
              Mobile Touch Steering
            </div>
            <div className="grid grid-cols-3 gap-2">
              {(['buttons', 'wheel', 'tilt'] as TouchControlMode[]).map((tm) => (
                <button
                  key={tm}
                  onClick={() => setTouchControlMode(tm)}
                  className={`py-2 text-[11px] font-black uppercase ${
                    touchControlMode === tm
                      ? 'bg-red-600 text-white'
                      : 'bg-zinc-950 border border-zinc-800 text-zinc-300'
                  }`}
                >
                  {tm === 'buttons' ? 'Touch Buttons' : tm === 'wheel' ? 'Steering Wheel' : 'Tilt Gyro'}
                </button>
              ))}
            </div>
          </div>
          <div className="text-[11px] text-zinc-400 pt-1">
            Gamepad supported automatically (Left Stick: Steer • RT/LT: Gas/Brake • A: Drift • B: Nitro).
          </div>
        </div>
      </div>
    </div>
  );
}
