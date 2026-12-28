'use client';

import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, LogOut } from 'lucide-react';
import {
  useGameStore,
  type GraphicsQuality,
  type KeybindMap,
  type TouchControlMode,
} from '../engine/store';
import { RACE_TRACKS } from '../racing/tracks';
import { VEHICLES } from '../vehicles/catalog';
import { getSupabaseBrowserClient, isSupabaseConfigured } from '@/lib/supabase';
import { syncProfileFromCloud } from '../engine/cloudSync';
import { GameLogo } from './GameLogo';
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
                        row.username || (row.profiles as { username?: string })?.username || 'Driver',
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
              <code>NEXT_PUBLIC_SUPABASE_URL</code> and <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code> in{' '}
              <code>.env.local</code> to enable cloud login and global rank persistence.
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
  const reducedMotion = useGameStore((s) => s.reducedMotion);
  const photoFilter = useGameStore((s) => s.photoFilter);
  const setAutoDayNight = useGameStore((s) => s.setAutoDayNight);
  const setReducedMotion = useGameStore((s) => s.setReducedMotion);
  const setPhotoFilter = useGameStore((s) => s.setPhotoFilter);
  const keybinds = useGameStore((s) => s.keybinds);
  const setKeybind = useGameStore((s) => s.setKeybind);
  const resetKeybinds = useGameStore((s) => s.resetKeybinds);
  const touchControlMode = useGameStore((s) => s.touchControlMode);
  const setTouchControlMode = useGameStore((s) => s.setTouchControlMode);
  const [capturingKey, setCapturingKey] = useState<keyof KeybindMap | null>(null);

  const [tab, setTab] = useState('Display');
  const [error, setError] = useState('');
  const modal = useGameStore((s) => s.controllerModalOpen);
  const pair = useGameStore((s) => s.setControllerModalOpen);
  const back = useCallback(() => {
    if (onBack) onBack();
    else setScreen('menu');
  }, [onBack, setScreen]);
  const volumes = { masterVolume, engineVolume, sfxVolume, radioVolume };
  const names = {
    masterVolume: 'Master',
    engineVolume: 'Engine',
    sfxVolume: 'Effects',
    radioVolume: 'Radio',
  };
  useEffect(() => {
    if (modal) return;
    const key = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (!capturingKey && e.code !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setError('');
      if (e.code === 'Escape') {
        if (capturingKey) setCapturingKey(null);
        else back();
        return;
      }
      if (!capturingKey) return;
      const used = Object.entries(keybinds).find(
        ([action, key]) => key === e.code && action !== capturingKey,
      );
      if (used) {
        setError('Already assigned to ' + used[0]);
        return;
      }
      if (
        [
          'KeyM',
          'KeyP',
          'KeyN',
          'KeyG',
          'KeyR',
          'KeyL',
          'KeyE',
          'Tab',
          'ArrowUp',
          'ArrowDown',
          'ArrowLeft',
          'ArrowRight',
          'Digit1',
          'Digit2',
          'Digit3',
          'ShiftRight',
        ].includes(e.code) ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey
      ) {
        setError('Reserved shortcut. Choose another key.');
        return;
      }
      setKeybind(capturingKey, e.code);
      setCapturingKey(null);
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [back, capturingKey, keybinds, modal, setKeybind]);

  function mix(patch: Parameters<typeof setAudioSettings>[0]) {
    setAudioSettings(patch);
    audioEngine.syncVolumes();
  }
  return (
    <section className="workshop settings-page">
      <header>
        <GameLogo />
        <span className="ed-label">Settings</span>
      </header>
      <div className="settings-body">
        <nav aria-label="Settings">
          {['Display', 'Sound', 'Controls', 'Keyboard'].map((t) => (
            <button
              key={t}
              aria-pressed={tab === t}
              onClick={() => {
                setTab(t);
                setError('');
                setCapturingKey(null);
              }}
            >
              {t}
            </button>
          ))}
        </nav>
        <div key={tab} className="settings-content">
          {tab === 'Display' && (
            <>
              <h2>Graphics quality</h2>
              <div className="choice-row">
                {(['LOW', 'MEDIUM', 'HIGH', 'ULTRA'] as GraphicsQuality[]).map((q) => (
                  <button
                    key={q}
                    aria-pressed={graphicsQuality === q}
                    onClick={() => setGraphicsQuality(q)}
                  >
                    {q.toLowerCase()}
                  </button>
                ))}
              </div>
              <p>
                The game can reduce detail during a drive to keep the frame rate steady. Your preset
                returns on the next drive.
              </p>
              <label className="tool-line">
                Reduce camera motion and speed blur
                <input
                  type="checkbox"
                  checked={reducedMotion}
                  onChange={(e) => setReducedMotion(e.target.checked)}
                />
              </label>
              <label className="tool-line">
                Day and night cycle in Free Drive
                <input
                  type="checkbox"
                  checked={autoDayNight}
                  onChange={(e) => setAutoDayNight(e.target.checked)}
                />
              </label>
              <h2>Color mode</h2>
              <div className="choice-row">
                {(['golden', 'natural', 'cyber', 'noir'] as const).map((f) => (
                  <button
                    key={f}
                    aria-pressed={photoFilter === f}
                    onClick={() => setPhotoFilter(f)}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </>
          )}
          {tab === 'Sound' && (
            <>
              <button
                className="tool-line"
                onClick={() => {
                  audioEngine.resume();
                  mix({ muted: !muted });
                }}
              >
                Sound <b>{muted ? 'Off' : 'On'}</b>
              </button>
              {(Object.keys(volumes) as (keyof typeof volumes)[]).map((k) => (
                <label className="tool-line" key={k}>
                  {names[k]}
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={volumes[k]}
                    onChange={(e) => mix({ [k]: Number(e.target.value) })}
                  />
                  <output>{Math.round(volumes[k] * 100)}%</output>
                </label>
              ))}
            </>
          )}
          {tab === 'Controls' && (
            <>
              <label className="tool-line">
                Steering sensitivity
                <input
                  type="range"
                  min={0.5}
                  max={1.6}
                  step={0.05}
                  value={steeringSensitivity}
                  onChange={(e) => setSteeringSensitivity(Number(e.target.value))}
                />
                <output>{steeringSensitivity.toFixed(2)}</output>
              </label>
              <h2>Touch steering</h2>
              <div className="choice-row">
                {(['buttons', 'wheel', 'tilt'] as TouchControlMode[]).map((t) => (
                  <button
                    key={t}
                    aria-pressed={touchControlMode === t}
                    onClick={() => setTouchControlMode(t)}
                  >
                    {t}
                  </button>
                ))}
              </div>
              <button className="tool-line" onClick={() => pair(true)}>
                Pair phone <span>→</span>
              </button>
              <p>Use the left stick to steer, RT and LT for the pedals, A to drift and B for boost.</p>
            </>
          )}
          {tab === 'Keyboard' && (
            <>
              <div className="tool-line">
                <h2>Key bindings</h2>
                <button
                  onClick={() => {
                    resetKeybinds();
                    setCapturingKey(null);
                    setError('');
                  }}
                >
                  Reset keys
                </button>
              </div>
              <p role="status">
                {error ||
                  (capturingKey
                    ? 'Press a key or Escape to cancel.'
                    : 'Choose an action to change its key.')}
              </p>
              <div className="key-list">
                {(Object.keys(keybinds) as (keyof KeybindMap)[]).map((k) => (
                  <button
                    key={k}
                    className="tool-line"
                    aria-pressed={capturingKey === k}
                    onClick={() => {
                      setCapturingKey(k === capturingKey ? null : k);
                      setError('');
                    }}
                  >
                    {k.replace(/([A-Z])/g, ' $1').toLowerCase()}{' '}
                    <kbd>{capturingKey === k ? '…' : keybinds[k].replace(/^Key/, '')}</kbd>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
      <footer>
        <button onClick={back}>← Back</button>
      </footer>
    </section>
  );
}
