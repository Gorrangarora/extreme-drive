'use client';

import { useGameStore } from '../engine/store';
import { getTrackById } from '../racing/tracks';

// Average lap speed in m/s needed for each medal
const MEDALS = [
  { name: 'Gold', speed: 38, color: 'text-amber-300' },
  { name: 'Silver', speed: 31, color: 'text-slate-200' },
  { name: 'Bronze', speed: 24, color: 'text-orange-400' },
];
const format = (ms: number) => `${Math.floor(ms / 60000)}:${((ms % 60000) / 1000).toFixed(1).padStart(4, '0')}`;

/** Lap-time targets for the selected track, ticked from your saved best lap. */
export function RaceMedals() {
  const visible = useGameStore((s) => s.screen === 'playing' && s.mode === 'racing' && !s.paused);
  const trackId = useGameStore((s) => s.selectedTrackId);
  const best = useGameStore((s) => s.bestLapMsByTrack[s.selectedTrackId]);
  if (!visible) return null;

  const track = getTrackById(trackId);
  const points = track.checkpoints;
  let length = 0;
  for (let i = 1; i < points.length; i++) length += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
  if (track.isCircuit) length += Math.hypot(points[0].x - points[points.length - 1].x, points[0].z - points[points.length - 1].z);

  return (
    <div className="pointer-events-none absolute left-3 top-1/3 z-10 hidden w-44 rounded-xl border border-white/10 bg-slate-950/55 p-3 text-xs text-slate-100 backdrop-blur-md md:block">
      <div className="mb-1 font-black uppercase tracking-widest text-red-400">Lap medals</div>
      {MEDALS.map((m) => {
        const target = (length / m.speed) * 1000;
        return (
          <div key={m.name} className={`flex justify-between tabular-nums ${m.color}`}>
            <span>{best && best <= target ? '✓ ' : ''}{m.name}</span>
            <span>{format(target)}</span>
          </div>
        );
      })}
      <div className="mt-1 flex justify-between border-t border-white/10 pt-1 tabular-nums">
        <span>Best</span>
        <span>{best ? format(best) : '--'}</span>
      </div>
    </div>
  );
}
