'use client';

import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGameStore } from '../engine/store';

/** Steps graphics quality down after about 10 s below 35 FPS. Keep the saved preference for the next session. */
export function QualityGovernor() {
  const s = useRef({ time: 0, frames: 0, slow: 0 });
  useFrame((_, delta) => {
    const { paused, screen, graphicsQuality, preferredQuality } = useGameStore.getState();
    if (paused || screen !== 'playing' || delta > 0.5) return; // ignore tab switches
    const c = s.current;
    c.time += delta;
    c.frames += 1;
    if (c.time < 5) return;
    c.slow = c.frames / c.time < 35 ? c.slow + 1 : 0;
    c.time = 0;
    c.frames = 0;
    if (c.slow >= 2 && graphicsQuality !== 'LOW') {
      useGameStore.setState({
        preferredQuality: preferredQuality ?? graphicsQuality,
        graphicsQuality: graphicsQuality === 'ULTRA' ? 'HIGH' : graphicsQuality === 'HIGH' ? 'MEDIUM' : 'LOW',
      });
      c.slow = 0;
    }
  });
  return null;
}
