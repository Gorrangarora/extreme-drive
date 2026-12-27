'use client';

import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { EffectComposer, N8AO, GodRays, Bloom, ToneMapping, HueSaturation, BrightnessContrast, Vignette, SMAA } from '@react-three/postprocessing';
import { ToneMappingMode, Effect, EffectAttribute } from 'postprocessing';
import { useGameStore, GRAPHICS_PRESETS } from '../../engine/store';
import { liveTelemetry } from '../../engine/telemetry';

/** Speed blur toward the screen edges, plus horizon heat haze in the desert. */
class SpeedHazeEffect extends Effect {
  constructor() {
    super('SpeedHaze', `
      uniform float blur;
      uniform float haze;
      uniform float t;
      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
        vec2 p = uv;
        p.x += sin(uv.y * 240.0 + t * 9.0) * haze * 0.0015 * (1.0 - smoothstep(0.0, 0.16, abs(uv.y - 0.52)));
        vec2 c = uv - 0.5;
        vec2 d = c * dot(c, c) * blur;
        vec4 sum = vec4(0.0);
        for (int i = 0; i < 8; i++) sum += texture2D(inputBuffer, p - d * (float(i) / 8.0));
        outputColor = sum / 8.0;
      }`, {
      attributes: EffectAttribute.CONVOLUTION,
      uniforms: new Map([['blur', new THREE.Uniform(0)], ['haze', new THREE.Uniform(0)], ['t', new THREE.Uniform(0)]]),
    });
  }
}

/**
 * Owns the main render on EVERY quality level. LiveMirrorsRenderer uses a positive
 * useFrame priority, which disables R3F's automatic render, so this must stay mounted.
 */
export function PostFX() {
  const reducedMotion = useGameStore((s) => s.reducedMotion);
  const quality = useGameStore((s) => s.graphicsQuality);
  const weather = useGameStore((s) => s.weather);
  const mode = useGameStore((s) => s.mode);
  const preset = GRAPHICS_PRESETS[quality];
  const high = quality === 'HIGH' || quality === 'ULTRA';

  // Sun disc used as the light-shaft source
  const sun = useMemo(() => new THREE.Mesh(
    new THREE.SphereGeometry(1, 16, 12),
    new THREE.MeshBasicMaterial({ color: '#ffe2b0', transparent: true, depthWrite: false, fog: false })
  ), []);
  const speedHaze = useMemo(() => new SpeedHazeEffect(), []);
  useEffect(() => {
    return () => { sun.geometry.dispose(); (sun.material as THREE.Material).dispose(); };
  }, [sun]);

  useFrame(({ camera, clock }) => {
    const u = speedHaze.uniforms;
    u.get('blur')!.value = THREE.MathUtils.clamp((liveTelemetry.speedKmh - 90) / 160, 0, 1) * 0.12;
    u.get('haze')!.value = mode !== 'combat' && liveTelemetry.biome === 'desert' ? 1 : 0;
    u.get('t')!.value = clock.elapsedTime;
    const a = ((liveTelemetry.timeOfDay - 6) / 24) * Math.PI * 2;
    const dist = preset.farClip * 0.75;
    sun.visible = Math.sin(a) > 0;
    sun.position.set(Math.cos(a), Math.max(0.08, Math.sin(a)), 0.45).normalize().multiplyScalar(dist).add(camera.position);
    sun.scale.setScalar(dist * 0.012);
  });

  const shafts = high && mode !== 'combat' && weather === 'clear';

  return (
    <>
      {shafts ? <primitive object={sun} /> : null}
      <EffectComposer multisampling={0} autoClear={!shafts}>
        {quality === 'ULTRA' ? <N8AO halfRes aoRadius={1.6} intensity={1.15} distanceFalloff={0.8} /> : <></>}
        {high && !reducedMotion ? <primitive object={speedHaze} /> : <></>}
        {shafts ? (
          <GodRays sun={sun} samples={quality === 'ULTRA' ? 60 : 36} density={0.94} decay={0.92} weight={0.25} exposure={0.3} resolutionScale={0.5} blur />
        ) : <></>}
        {/* Threshold 1: only HDR (brighter than white) pixels glow */}
        {quality !== 'LOW' ? <Bloom intensity={preset.bloom ? 0.44 : 0.25} luminanceThreshold={1} luminanceSmoothing={0.15} mipmapBlur /> : <></>}
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        <HueSaturation saturation={-0.04} />
        <BrightnessContrast contrast={0.07} />
        <Vignette eskil={false} offset={0.22} darkness={0.42} />
        {quality !== 'LOW' ? <SMAA /> : <></>}
      </EffectComposer>
    </>
  );
}
