'use client';

import { useEffect, useState } from 'react';
import { useGameStore } from '../engine/store';
import { liveTelemetry } from '../engine/telemetry';

const KEY = 'extreme-drive-daily-goals';
const GOALS = [
  { id: 'speed', label: 'Reach 200 km/h', target: 200, reward: 1500 },
  { id: 'distance', label: 'Drive 3 km', target: 3000, reward: 2000 },
  { id: 'combo', label: 'Chain a x3 stunt combo', target: 3, reward: 2500 },
] as const;
type Progress = Record<(typeof GOALS)[number]['id'], number>;

const empty = (): Progress => ({ speed: 0, distance: 0, combo: 0 });
const today = () => new Date().toDateString();

function load(): Progress {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '');
    if (saved.day !== today()) return empty();
    const out = empty();
    for (const g of GOALS) {
      const v = saved.progress?.[g.id];
      if (Number.isFinite(v)) out[g.id] = Math.min(Math.max(v, 0), g.target);
    }
    return out;
  } catch {
    return empty();
  }
}

/** Three goals that reset each day and pay credits once each. */
export function DailyGoals() {
  const playing = useGameStore((s) => s.screen === 'playing' && !s.paused && s.mode !== 'combat');
  const [progress, setProgress] = useState<Progress>(empty);

  useEffect(() => {
    if (!playing) return;
    const current = load();
    let x = liveTelemetry.x;
    let z = liveTelemetry.z;
    const id = window.setInterval(() => {
      const t = liveTelemetry;
      const step = Math.hypot(t.x - x, t.z - z);
      x = t.x;
      z = t.z;
      const next: Progress = {
        speed: Math.max(current.speed, t.speedKmh || 0),
        distance: current.distance + (step < 80 ? step : 0), // ignore respawns
        combo: Math.max(current.combo, t.stuntCombo || 0),
      };
      for (const g of GOALS) {
        const value = Math.min(next[g.id], g.target);
        if (value >= g.target && current[g.id] < g.target) useGameStore.getState().addCredits(g.reward, 100);
        current[g.id] = value;
      }
      try {
        localStorage.setItem(KEY, JSON.stringify({ day: today(), progress: current }));
      } catch {}
      setProgress({ ...current });
    }, 500);
    return () => window.clearInterval(id);
  }, [playing]);

  if (!playing) return null;
  return (
    <div className="pointer-events-none absolute left-3 top-20 z-10 hidden w-56 rounded-xl border border-white/10 bg-slate-950/55 p-3 text-xs text-slate-100 backdrop-blur-md md:block">
      <div className="mb-1 font-black uppercase tracking-widest text-red-400">Daily goals</div>
      {GOALS.map((g) => {
        const done = progress[g.id] >= g.target;
        return (
          <div key={g.id} className="mt-2">
            <div className="flex justify-between gap-2">
              <span className={done ? 'text-emerald-400' : ''}>{g.label}</span>
              <span className="tabular-nums">{done ? '✓' : `+${g.reward}`}</span>
            </div>
            <div className="mt-1 h-1 rounded bg-white/10">
              <div className="h-1 rounded bg-amber-400" style={{ width: `${(progress[g.id] / g.target) * 100}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
