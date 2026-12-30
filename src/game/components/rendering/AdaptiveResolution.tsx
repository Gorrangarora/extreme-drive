'use client';

import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useGameStore } from '../../engine/store';

const MIN_SCALE = 0.65;

/** Lowers render resolution when frames are slow and restores it when there is headroom. */
export function AdaptiveResolution({ scale, onChange }: { scale: number; onChange: (next: number) => void }) {
  const dpr = useThree((s) => s.viewport.dpr);
  const get = useThree((s) => s.get);
  const sample = useRef({ time: 0, frames: 0, good: 0 });

  // Resize post-processing buffers to match the new pixel ratio
  useEffect(() => {
    const { size, setSize } = get();
    setSize(size.width, size.height, size.top, size.left);
  }, [dpr, get]);

  useFrame((_, delta) => {
    const { paused, screen } = useGameStore.getState();
    if (paused || screen !== 'playing' || delta > 0.5) return;
    const s = sample.current;
    s.time += delta;
    s.frames += 1;
    if (s.time < 2) return;
    const fps = s.frames / s.time;
    s.time = 0;
    s.frames = 0;
    s.good = fps > 57 ? s.good + 1 : 0;
    if (fps < 48 && scale > MIN_SCALE) onChange(Math.max(MIN_SCALE, scale - 0.1));
    else if (s.good >= 3 && scale < 1) {
      s.good = 0;
      onChange(Math.min(1, scale + 0.05));
    }
  });

  return null;
}
