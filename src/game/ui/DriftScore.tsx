'use client';

import { useEffect, useState } from 'react';
import { useGameStore } from '../engine/store';
import { liveTelemetry } from '../engine/telemetry';

const KEY = 'extreme-drive-best-drift';

/** Live drift combo and saved best score. */
export function DriftScore() {
  const playing = useGameStore((s) => s.screen === 'playing' && !s.paused);
  const [view, setView] = useState({ score: 0, best: 0 });

  useEffect(() => {
    if (!playing) return;
    let best = 0;
    try { best = Number(localStorage.getItem(KEY)) || 0; } catch {}
    let score = 0;
    let grace = 0;
    let x = liveTelemetry.x;
    let z = liveTelemetry.z;
    const id = window.setInterval(() => {
      const t = liveTelemetry;
      const dx = t.x - x;
      const dz = t.z - z;
      const moved = Math.hypot(dx, dz);
      x = t.x;
      z = t.z;
      const along = moved > 0 ? Math.abs(dx * Math.sin(t.heading) + dz * Math.cos(t.heading)) / moved : 1;
      if (t.speedKmh > 40 && moved < 20 && along < 0.93) {
        score += Math.round((1 - along) * t.speedKmh);
        grace = 1500;
      } else if ((grace -= 100) <= 0 && score) {
        if (score > best) {
          best = score;
          try { localStorage.setItem(KEY, String(best)); } catch {}
        }
        score = 0;
      }
      setView((v) => (v.score === score && v.best === best ? v : { score, best }));
    }, 100);
    return () => window.clearInterval(id);
  }, [playing]);

  if (!playing || view.score < 150) return null;
  return (
    <div className="pointer-events-none absolute left-1/2 top-1/4 z-20 -translate-x-1/2 text-center font-black text-amber-300 drop-shadow-lg">
      <div className="text-4xl tabular-nums">DRIFT {view.score}</div>
      <div className="text-sm text-slate-200">BEST {view.best}</div>
    </div>
  );
}
