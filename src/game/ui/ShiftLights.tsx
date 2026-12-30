'use client';

import { useEffect, useRef } from 'react';
import { useGameStore } from '../engine/store';
import { liveTelemetry } from '../engine/telemetry';

/** Motorsport shift lights above the speedometer. Updated without React renders. */
export function ShiftLights() {
  const playing = useGameStore((s) => s.screen === 'playing' && !s.paused);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      const lit = Math.round(((liveTelemetry.rpm - 3000) / 5000) * 10);
      Array.from(ref.current?.children ?? []).forEach((el, i) => {
        (el as HTMLElement).style.opacity = i < lit ? '1' : '0.18';
      });
    }, 60);
    return () => window.clearInterval(id);
  }, [playing]);

  if (!playing) return null;
  return (
    <div ref={ref} className="pointer-events-none absolute bottom-52 right-5 z-20 hidden gap-1 rounded-full border border-white/10 bg-slate-950/60 px-3 py-2 backdrop-blur-md md:flex">
      {Array.from({ length: 10 }, (_, i) => (
        <span key={i} className={`h-2 w-2 rounded-full opacity-20 ${i < 5 ? 'bg-emerald-400' : i < 8 ? 'bg-amber-400' : 'bg-red-500'}`} />
      ))}
    </div>
  );
}
