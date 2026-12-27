'use client';

import { useEffect, useState } from 'react';
import { ArrowLeft, LogOut, Settings, Volume2 } from 'lucide-react';
import { useGameStore, type GraphicsQuality, type KeybindMap, type TouchControlMode } from '../engine/store';
import { RACE_TRACKS } from '../racing/tracks';
import { VEHICLES } from '../vehicles/catalog';
import { getSupabaseBrowserClient, isSupabaseConfigured } from '@/lib/supabase';
import { syncProfileFromCloud } from '../engine/cloudSync';
import { audioEngine } from '../engine/audio';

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
    <div className="fixed inset-0 z-30 overflow-y-auto bg-[#161715] text-white p-5 sm:p-8">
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
    <div className="fixed inset-0 z-30 overflow-y-auto bg-[#161715] text-white p-5 sm:p-8">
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

export function SettingsPanel({ onBack }: { onBack?: () => void }) {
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
    <div className="fixed inset-0 z-30 overflow-y-auto bg-[#161715] text-white p-5 sm:p-8">
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="flex items-center justify-between border-b border-zinc-800 pb-4">
          <button
            onClick={onBack ?? (() => setScreen('menu'))}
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
