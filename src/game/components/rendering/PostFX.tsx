'use client';

import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import {
  EffectComposer,
  N8AO,
  GodRays,
  Bloom,
  ToneMapping,
  HueSaturation,
  BrightnessContrast,
  Vignette,
  SMAA,
} from '@react-three/postprocessing';
import { ToneMappingMode, Effect, EffectAttribute } from 'postprocessing';
import { useGameStore, GRAPHICS_PRESETS } from '../../engine/store';
import { liveTelemetry } from '../../engine/telemetry';

/** Speed blur toward the screen edges, plus horizon heat haze in the desert (zero extra taps when idle). */
class SpeedHazeEffect extends Effect {
  constructor() {
    super(
      'SpeedHaze',
      `
      uniform float blur;
      uniform float haze;
      uniform float t;
      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
        if (blur < 0.001 && haze < 0.001) {
          outputColor = inputColor;
          return;
        }
        vec2 p = uv;
        if (haze > 0.001) {
          p.x += sin(uv.y * 240.0 + t * 9.0) * haze * 0.0015 * (1.0 - smoothstep(0.0, 0.16, abs(uv.y - 0.52)));
        }
        if (blur < 0.001) {
          outputColor = texture2D(inputBuffer, p);
          return;
        }
        vec2 c = uv - 0.5;
        vec2 d = c * dot(c, c) * blur;
        if (blur < 0.001 && haze < 0.5) { outputColor = inputColor; return; }
        vec4 sum = vec4(0.0);
        for (int i = 0; i < 4; i++) sum += texture2D(inputBuffer, p - d * (float(i) * 0.25));
        outputColor = sum * 0.25;
      }`,
      {
        attributes: EffectAttribute.CONVOLUTION,
        uniforms: new Map([
          ['blur', new THREE.Uniform(0)],
          ['haze', new THREE.Uniform(0)],
          ['t', new THREE.Uniform(0)],
        ]),
      }
    );
  }
}

/**
 * Renders multi-pass PostFX (N8AO + GodRays + Bloom + SMAA) exclusively on ULTRA so
 * LOW/MEDIUM/HIGH render straight to the backbuffer via native ACESFilmicToneMapping at 80-120+ FPS.
 */
/** A positive priority is required because LiveMirrorsRenderer disables automatic rendering. */
function DirectRender() {
  useFrame(({ gl, scene, camera }) => {
    gl.render(scene, camera);
  }, 1);
  return null;
}

export function PostFX() {
  const quality = useGameStore((s) => s.graphicsQuality);
  if (quality !== 'ULTRA') return null;
  return <UltraPostFX />;
}

function UltraPostFX() {
  const reducedMotion = useGameStore((s) => s.reducedMotion);
  const weather = useGameStore((s) => s.weather);
  const mode = useGameStore((s) => s.mode);
  const preset = GRAPHICS_PRESETS.ULTRA;

  const sun = useMemo(
    () =>
      new THREE.Mesh(
        new THREE.SphereGeometry(1, 14, 10),
        new THREE.MeshBasicMaterial({
          color: '#ffe2b0',
          transparent: true,
          depthWrite: false,
          fog: false,
        })
      ),
    []
  );
  const speedHaze = useMemo(() => new SpeedHazeEffect(), []);
  useEffect(() => {
    return () => {
      sun.geometry.dispose();
      (sun.material as THREE.Material).dispose();
    };
  }, [sun]);

  useFrame(({ camera, clock }) => {
    const u = speedHaze.uniforms;
    u.get('blur')!.value = !reducedMotion
      ? THREE.MathUtils.clamp((liveTelemetry.speedKmh - 132) / 140, 0, 1) * 0.026
      : 0;
    u.get('haze')!.value = mode !== 'combat' && liveTelemetry.biome === 'desert' ? 1 : 0;
    u.get('t')!.value = clock.elapsedTime;

    if (mode !== 'combat' && weather === 'clear') {
      const a = ((liveTelemetry.timeOfDay - 6) / 24) * Math.PI * 2;
      const dist = preset.farClip * 0.75;
      sun.visible = Math.sin(a) > 0;
      sun.position
        .set(Math.cos(a), Math.max(0.08, Math.sin(a)), 0.45)
        .normalize()
        .multiplyScalar(dist)
        .add(camera.position);
      sun.scale.setScalar(dist * 0.012);
    } else {
      sun.visible = false;
    }
  });

  const shafts = mode !== 'combat' && weather === 'clear';

  // Respect the preset: when post-processing is off, draw the scene directly (ACES comes from the renderer)
  if (!preset.postProcessing) return <DirectRender />;

  return (
    <>
      {shafts ? <primitive object={sun} /> : null}
      <EffectComposer multisampling={0} autoClear={!shafts}>
        <N8AO halfRes quality="performance" aoRadius={1.5} intensity={1.05} distanceFalloff={0.8} />
        {!reducedMotion ? <primitive object={speedHaze} /> : <></>}
        {shafts ? (
          <GodRays
            sun={sun}
            samples={20}
            density={0.94}
            decay={0.92}
            weight={0.25}
            exposure={0.3}
            resolutionScale={0.5}
            blur
          />
        ) : (
          <></>
        )}
        <Bloom
          intensity={0.24}
          luminanceThreshold={1.45}
          luminanceSmoothing={0.18}
          mipmapBlur
        />
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        <HueSaturation saturation={-0.03} />
        <BrightnessContrast contrast={0.06} />
        <Vignette eskil={false} offset={0.22} darkness={0.38} />
        <SMAA />
      </EffectComposer>
    </>
  );
}
