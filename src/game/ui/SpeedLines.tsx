'use client';

import { useEffect, useRef } from 'react';
import { useGameStore } from '../engine/store';
import { liveTelemetry } from '../engine/telemetry';

/** Radial streaks at the screen edges above 130 km/h. Updated without React renders. */
export function SpeedLines() {
  const playing = useGameStore((s) => s.screen === 'playing' && !s.paused);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    let tick = 0;
    const loop = () => {
      const el = ref.current;
      if (el) {
        const k = Math.min(Math.max((liveTelemetry.speedKmh - 130) / 120, 0), 1);
        el.style.opacity = String(k * 0.55);
        if (k > 0 && tick++ % 3 === 0) el.style.transform = `rotate(${Math.random() * 6}deg) scale(1.15)`;
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  if (!playing) return null;
  const mask = 'radial-gradient(ellipse at center, transparent 38%, black 80%)';
  return (
    <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
      <div
        ref={ref}
        className="h-full w-full opacity-0"
        style={{
          background: 'repeating-conic-gradient(from 0deg, transparent 0deg 3.4deg, rgba(255,255,255,0.7) 3.7deg, transparent 4deg 7deg)',
          maskImage: mask,
          WebkitMaskImage: mask,
        }}
      />
    </div>
  );
}
