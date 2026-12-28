'use client';

import { useEffect, useState } from 'react';
import { useGameStore } from '../engine/store';
import { liveTelemetry } from '../engine/telemetry';
import { getBiomeAt, type BiomeId } from '../world/worldMap';

const NAMES: Record<BiomeId, string> = {
  city: 'Downtown', river: 'River Crossing', industrial: 'Iron Docks', desert: 'Dust Flats',
  coastal: 'Sunset Coast', forest: 'Pinewood', hill: 'Ridge Pass', countryside: 'Green Valley', snow: 'Frost Peak',
};

/** GTA-style district name that fades in when you enter a new zone. */
export function ZoneBanner() {
  const playing = useGameStore((s) => s.screen === 'playing' && !s.paused && s.mode !== 'combat');
  const [zone, setZone] = useState({ name: '', show: false });

  useEffect(() => {
    if (!playing) return;
    let current = '';
    let candidate = '';
    let hide = 0;
    const id = window.setInterval(() => {
      const biome = getBiomeAt(liveTelemetry.x, liveTelemetry.z);
      // Require two matching samples so borders don't flicker
      if (biome !== candidate) {
        candidate = biome;
        return;
      }
      if (biome === current) return;
      current = biome;
      setZone({ name: NAMES[biome], show: true });
      window.clearTimeout(hide);
      hide = window.setTimeout(() => setZone((z) => ({ ...z, show: false })), 3200);
    }, 500);
    return () => {
      window.clearInterval(id);
      window.clearTimeout(hide);
    };
  }, [playing]);

  return (
    <div
      className={`pointer-events-none absolute bottom-[44%] right-5 sm:right-8 z-20 text-right transition-all duration-700 ${
        playing && zone.show ? 'translate-x-0 opacity-100' : 'translate-x-8 opacity-0'
      }`}
    >
      <div className="text-3xl font-black italic tracking-wide text-white drop-shadow-lg sm:text-5xl">{zone.name}</div>
      <div className="ml-auto mt-1 h-1 w-32 bg-amber-400" />
    </div>
  );
}
