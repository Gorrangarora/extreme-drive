'use client';

import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGameStore } from '../engine/store';
import { liveTelemetry } from '../engine/telemetry';

declare global {
  interface Window {
    __EXTREME_PERF__?: {
      fps: number;
      frameMs: number;
      calls: number;
      triangles: number;
      geometries: number;
      textures: number;
      quality: string;
      pos: [number, number];
      biome: string;
    };
  }
}

/**
 * Monitors live FPS and WebGL renderer stats (calls, triangles, GPU resources)
 * and steps graphics quality down cleanly if sustained low FPS occurs.
 */
export function QualityGovernor() {
  const s = useRef({ warmup: 0, time: 0, frames: 0, slow: 0, sampleTime: 0, sampleFrames: 0 });

  useFrame(({ gl }, delta) => {
    const { paused, screen, graphicsQuality, preferredQuality } = useGameStore.getState();
    if (paused || screen !== 'playing' || delta > 0.5) return;
    const c = s.current;
    c.warmup += delta;

    c.sampleTime += delta;
    c.sampleFrames += 1;
    if (c.sampleTime >= 0.5) {
      const fps = Math.round(c.sampleFrames / c.sampleTime);
      const frameMs = Math.round((c.sampleTime / c.sampleFrames) * 10000) / 10;
      liveTelemetry.fps = fps;
      if (typeof window !== 'undefined') {
        window.__EXTREME_PERF__ = {
          fps,
          frameMs,
          calls: gl.info.render.calls,
          triangles: gl.info.render.triangles,
          geometries: gl.info.memory.geometries,
          textures: gl.info.memory.textures,
          quality: graphicsQuality,
          pos: [Math.round(liveTelemetry.x), Math.round(liveTelemetry.z)],
          biome: liveTelemetry.biome,
        };
      }
      c.sampleTime = 0;
      c.sampleFrames = 0;
    }

    // Give shader compilation & initial chunk streaming 12 seconds grace before stepping quality down
    if (c.warmup < 12) return;
    c.time += delta;
    c.frames += 1;
    if (c.time < 5) return;
    c.slow = c.frames / c.time < 26 ? c.slow + 1 : 0;
    c.time = 0;
    c.frames = 0;
    if (c.slow >= 3 && graphicsQuality !== 'LOW') {
      useGameStore.setState({
        preferredQuality: preferredQuality ?? graphicsQuality,
        graphicsQuality:
          graphicsQuality === 'ULTRA' ? 'HIGH' : graphicsQuality === 'HIGH' ? 'MEDIUM' : 'LOW',
      });
      c.slow = 0;
    }
  });

  return null;
}
