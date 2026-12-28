'use client';

import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { Environment, Lightformer, Stars } from '@react-three/drei';
import { useGameStore, GRAPHICS_PRESETS } from '../../engine/store';
import { liveTelemetry } from '../../engine/telemetry';

function hash2(x: number, y: number, seed: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 53.3) * 43758.5453123;
  return n - Math.floor(n);
}

function periodicNoise(u: number, v: number, period: number, seed: number): number {
  const x = u * period;
  const y = v * period;
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const sx = xf * xf * (3 - 2 * xf);
  const sy = yf * yf * (3 - 2 * yf);
  const x0 = ((xi % period) + period) % period;
  const y0 = ((yi % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;
  const a = hash2(x0, y0, seed);
  const b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed);
  const d = hash2(x1, y1, seed);
  return (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy;
}

function periodicFbm(u: number, v: number, p: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = p;
  for (let i = 0; i < octaves; i++) {
    sum += amp * periodicNoise(u, v, freq, seed + i * 17);
    norm += amp;
    freq *= 2;
    amp *= 0.5;
  }
  return sum / norm;
}

/**
 * Tileable RGBA multi-octave smooth Perlin/value FBM cloud field for volumetric raymarching:
 * R = base cumulus shape, G = mid wispy billows, B = high-freq erosion detail, A = anvil modulation
 */
function buildVolumetricCloudNoiseTexture(): THREE.DataTexture {
  const n = 128;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    const v = y / n;
    for (let x = 0; x < n; x++) {
      const u = x / n;
      const idx = (y * n + x) * 4;
      const fBase = periodicFbm(u, v, 4, 4, 11);
      const fMid = periodicFbm(u, v, 8, 3, 31);
      const fDetail = periodicFbm(u, v, 16, 2, 73);
      const fAnvil = periodicFbm(u, v, 3, 2, 97);
      data[idx] = Math.round(fBase * 255);
      data[idx + 1] = Math.round(fMid * 255);
      data[idx + 2] = Math.round(fDetail * 255);
      data[idx + 3] = Math.round(fAnvil * 255);
    }
  }
  const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export function SkyAndWeather() {
  const timeOfDayStore = useGameStore((s) => s.timeOfDay);
  const autoDayNight = useGameStore((s) => s.autoDayNight && s.mode === 'open_world');
  const setTimeOfDay = useGameStore((s) => s.setTimeOfDay);
  const weather = useGameStore((s) => s.weather);
  const graphicsQuality = useGameStore((s) => s.graphicsQuality);
  const preset = GRAPHICS_PRESETS[graphicsQuality];

  const dirLightRef = useRef<THREE.DirectionalLight>(null);
  const hemiLightRef = useRef<THREE.HemisphereLight>(null);
  const particlesRef = useRef<THREE.Points>(null);
  const rainRef = useRef<THREE.LineSegments>(null);
  const cloudNoiseTex = useMemo(() => buildVolumetricCloudNoiseTexture(), []);
  useEffect(() => () => cloudNoiseTex.dispose(), [cloudNoiseTex]);

  const skyDomeRef = useRef<THREE.Mesh>(null);
  const skyDomeMatRef = useRef<THREE.ShaderMaterial>(null);
  const localTimeRef = useRef(timeOfDayStore);
  const lastSyncRef = useRef(0);

  useEffect(() => {
    if (Math.abs(localTimeRef.current - timeOfDayStore) > 0.5) {
      localTimeRef.current = timeOfDayStore;
    }
  }, [timeOfDayStore]);

  const cloudSteps =
    graphicsQuality === 'ULTRA'
      ? 10
      : graphicsQuality === 'HIGH'
      ? 6
      : graphicsQuality === 'MEDIUM'
      ? 4
      : 3;

  const skyShaderArgs = useMemo(
    () => ({
      uniforms: {
        uClouds: { value: cloudNoiseTex },
        uTime: { value: 0 },
        uCover: { value: 0 },
        uDay: { value: 1 },
        uSunset: { value: 0 },
        uCloudSteps: { value: cloudSteps },
        uTopColor: { value: new THREE.Color('#1d6fa5') },
        uHorizonColor: { value: new THREE.Color('#cde6f5') },
        uSunDir: { value: new THREE.Vector3(0.4, 0.7, 0.3).normalize() },
        uSunColor: { value: new THREE.Color('#fffbeb') },
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform sampler2D uClouds;
        uniform float uTime;
        uniform float uCover;
        uniform float uDay;
        uniform float uSunset;
        uniform float uCloudSteps;
        uniform vec3 uTopColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        varying vec3 vWorldPos;

        float hgPhase(float cosTheta, float g) {
          float g2 = g * g;
          return (1.0 - g2) / (4.0 * 3.14159265 * pow(max(1.0 + g2 - 2.0 * g * cosTheta, 0.001), 1.5));
        }

        float sampleCloudDensity(vec3 p, float heightFrac) {
          vec2 wind = vec2(uTime * 0.0038, uTime * 0.0012);
          vec2 uvMain = p.xz * 0.042 + wind;
          vec2 uvDetail = p.xz * 0.14 - wind * 1.4;
          vec4 nA = texture2D(uClouds, uvMain);
          vec4 nB = texture2D(uClouds, uvDetail);

          float base = nA.r * 0.65 + nA.g * 0.35;
          // Bell-shaped cloud height profile (flat cumulus bottom, billowy tops)
          float heightShape = smoothstep(0.0, 0.22, heightFrac) * smoothstep(1.0, 0.45, heightFrac);
          float anvil = mix(1.0, 0.72 + nA.a * 0.55, smoothstep(0.5, 1.0, heightFrac));
          float coverageThreshold = mix(0.56, 0.28, uCover);
          float cloudBase = clamp((base * heightShape * anvil - coverageThreshold) / max(1.0 - coverageThreshold, 0.05), 0.0, 1.0);
          float detailErode = (nB.b * 0.65 + nB.g * 0.35) * 0.38;
          return clamp(cloudBase - detailErode * (1.0 - cloudBase * 0.5), 0.0, 1.0);
        }

        void main() {
          vec3 dir = normalize(vWorldPos - cameraPosition);
          float elev = max(dir.y, 0.0);
          float cosTheta = clamp(dot(dir, uSunDir), -1.0, 1.0);
          float sunDot = max(cosTheta, 0.0);

          // 1. Rayleigh & Mie Atmospheric Scattering Sky
          float airmass = 1.0 / (elev + 0.12);
          vec3 rayleighBeta = vec3(0.18, 0.46, 0.92);
          vec3 rayleighAtten = exp(-rayleighBeta * (0.25 + airmass * 0.22) * (0.4 + uSunset * 1.25));
          vec3 skyBase = mix(uHorizonColor, uTopColor, clamp(pow(elev, 0.58), 0.0, 1.0));
          skyBase = mix(skyBase, skyBase * (0.65 + 0.55 * rayleighAtten), uDay * (1.0 - uCover * 0.65));

          // Mie forward scattering solar aureole & horizon twilight glow
          float miePhase = hgPhase(cosTheta, 0.76);
          float mieBand = pow(1.0 - elev, 5.0) * (0.35 + 0.85 * uSunset);
          vec3 mieScatter = uSunColor * (miePhase * 0.26 + mieBand * 0.42) * uDay * (1.0 - uCover * 0.75);

          // Direct sun disc above clouds/atmosphere
          float sunDisc = smoothstep(0.99945, 0.99985, sunDot) * (1.0 - uCover * 0.92) * smoothstep(0.05, 0.25, uDay);
          vec3 col = skyBase + mieScatter + uSunColor * sunDisc * 3.2;

          // 2. Volumetric Raymarched Cloud Slab (altitude slab dir.y in [0.055 .. 0.28])
          if (dir.y > 0.015) {
            float yMin = 1.6;
            float yMax = 3.2;
            float tMin = yMin / max(dir.y, 0.045);
            float tMax = yMax / max(dir.y, 0.045);
            float marchLen = min(tMax - tMin, 28.0);
            int maxSteps = int(clamp(uCloudSteps, 4.0, 14.0));
            float stepSize = marchLen / float(maxSteps);

            float transmittance = 1.0;
            vec3 lightAccum = vec3(0.0);
            float hgForward = hgPhase(cosTheta, 0.62);
            vec3 sunLightCol = uSunColor * (0.55 + 1.15 * uDay) * (1.0 - uCover * 0.52);
            vec3 ambientCol = mix(uHorizonColor, uTopColor, 0.42) * (0.65 + 0.35 * uDay);

            for (int i = 0; i < 10; i++) {
              if (i >= maxSteps || transmittance < 0.03) break;
              float frac = (float(i) + 0.5) / float(maxSteps);
              vec3 samplePos = dir * (tMin + stepSize * (float(i) + 0.5));
              float d = sampleCloudDensity(samplePos, frac);
              if (d > 0.01) {
                // Fast single-tap directional lightmarch toward sun for cloud depth & silver lining
                vec3 pLight = samplePos + uSunDir * 0.72;
                float sunOcc = sampleCloudDensity(pLight, clamp(frac + 0.18, 0.0, 1.0));
                float lightTrans = exp(-sunOcc * 2.1);

                vec3 stepScatter = ambientCol * (0.55 + 0.45 * frac)
                                 + sunLightCol * lightTrans * (0.65 + hgForward * 1.9);
                float alphaStep = 1.0 - exp(-d * 1.15);
                lightAccum += transmittance * stepScatter * alphaStep;
                transmittance *= (1.0 - alphaStep);
              }
            }

            float horizonFade = smoothstep(0.015, 0.16, dir.y);
            col = mix(col, lightAccum + col * transmittance, horizonFade);
          }

          gl_FragColor = vec4(col, 1.0);
        }
      `,
      side: THREE.BackSide,
      depthWrite: false,
    }),
    [cloudNoiseTex, cloudSteps]
  );

  useEffect(() => {
    if (skyDomeMatRef.current) {
      skyDomeMatRef.current.uniforms.uCloudSteps.value = cloudSteps;
    }
  }, [cloudSteps]);

  const palette = useMemo(
    () => ({
      zenith: new THREE.Color('#256fa8'),
      horizon: new THREE.Color('#cde6f4'),
      sunset: new THREE.Color('#ff9d5c'),
      dusk: new THREE.Color('#4d4973'),
      storm: new THREE.Color('#5a6f85'),
      overcast: new THREE.Color('#a3b3c2'),
      gold: new THREE.Color('#ffa259'),
    }),
    []
  );
  const topColTmp = useRef(new THREE.Color());
  const horColTmp = useRef(new THREE.Color());
  const sunColTmp = useRef(new THREE.Color());

  useFrame((state, delta) => {
    const dt = useGameStore.getState().paused ? 0 : Math.min(delta, 0.05);
    if (autoDayNight) {
      // Exact 3-minute (180s) full 24-hour cycle (24 hours / 180s = 2/15 hours/sec)
      localTimeRef.current = (localTimeRef.current + dt * (24 / 180)) % 24;
    }

    const t = localTimeRef.current;
    const sunAngle = ((t - 6) / 24) * Math.PI * 2;
    const sunElev = Math.sin(sunAngle);
    const daylight = THREE.MathUtils.clamp((sunElev + 0.18) / 0.85, 0, 1);
    const sunsetFactor = THREE.MathUtils.clamp(1 - Math.abs(sunElev) * 3.0, 0, 1);
    const isNight = daylight < 0.34;

    liveTelemetry.timeOfDay = t;
    liveTelemetry.isNight = isNight;
    state.scene.environmentIntensity = THREE.MathUtils.lerp(0.32, 1.05, daylight);

    if (state.clock.elapsedTime - lastSyncRef.current > 1.2) {
      lastSyncRef.current = state.clock.elapsedTime;
      if (autoDayNight) {
        setTimeOfDay(t);
      }
    }

    const cover = weather === 'rain' ? 0.92 : weather === 'clear' ? 0.12 : 0.76;
    topColTmp.current.set('#050a18').lerp(palette.zenith, daylight);
    horColTmp.current.set('#182436').lerp(palette.horizon, daylight);
    horColTmp.current.lerp(palette.sunset, sunsetFactor * 0.88 * (1 - cover * 0.7));
    topColTmp.current.lerp(palette.dusk, sunsetFactor * 0.52 * (1 - cover * 0.7));
    if (cover > 0.15) {
      const stormBlend = (cover - 0.15) / 0.85;
      topColTmp.current.lerp(
        sunColTmp.current.set('#101b2d').lerp(palette.storm, daylight),
        stormBlend * 0.85
      );
      horColTmp.current.lerp(
        sunColTmp.current.set('#37465e').lerp(palette.overcast, daylight),
        stormBlend * 0.85
      );
    }
    sunColTmp.current.set('#fffcf5').lerp(palette.gold, sunsetFactor);
    if (isNight) sunColTmp.current.set('#a9c9f5');

    if (skyDomeRef.current) {
      skyDomeRef.current.position.set(liveTelemetry.x, 0, liveTelemetry.z);
    }
    if (skyDomeMatRef.current) {
      const u = skyDomeMatRef.current.uniforms;
      u.uTime.value += dt;
      u.uCover.value = cover;
      u.uDay.value = daylight;
      u.uSunset.value = sunsetFactor;
      u.uTopColor.value.copy(topColTmp.current);
      u.uHorizonColor.value.copy(horColTmp.current);
      u.uSunColor.value.copy(sunColTmp.current);
      u.uSunDir.value
        .set(Math.cos(sunAngle), Math.max(0.08, Math.sin(sunAngle)), 0.45)
        .normalize();
    }

    if (state.scene.fog && (state.scene.fog as THREE.Fog).isFog) {
      (state.scene.fog as THREE.Fog).color.copy(horColTmp.current);
    }
    if (state.scene.background && (state.scene.background as THREE.Color).isColor) {
      (state.scene.background as THREE.Color).copy(horColTmp.current);
    }

    if (dirLightRef.current) {
      const sx = Math.cos(sunAngle) * 190;
      const sy = Math.max(28, Math.sin(sunAngle) * 210);
      const sz = 105;
      dirLightRef.current.position.set(
        liveTelemetry.x + sx,
        liveTelemetry.y + sy,
        liveTelemetry.z + sz
      );
      dirLightRef.current.target.position.set(liveTelemetry.x, liveTelemetry.y, liveTelemetry.z);
      dirLightRef.current.target.updateMatrixWorld();
      dirLightRef.current.color.copy(sunColTmp.current);
      dirLightRef.current.intensity = THREE.MathUtils.lerp(0.65, 2.95, daylight) * (1 - cover * 0.56);
    }

    if (hemiLightRef.current) {
      hemiLightRef.current.intensity = THREE.MathUtils.lerp(0.56, 1.18, daylight) + cover * 0.25;
    }

    const particles = rainRef.current ?? particlesRef.current;
    if (particles && dt > 0) {
      const isSnow = !rainRef.current;
      const posAttr = particles.geometry.attributes.position as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const fallSpeed = isSnow ? 9.5 : 52;
      const driftX = isSnow ? Math.sin(state.clock.elapsedTime * 1.1) * 3.5 : -7;
      const box = isSnow ? 45 : 29;
      const px = liveTelemetry.x;
      const py = liveTelemetry.y;
      const pz = liveTelemetry.z;

      for (let i = 0; i < arr.length; i += isSnow ? 3 : 6) {
        arr[i] += driftX * dt;
        arr[i + 1] -= fallSpeed * dt;
        if (
          arr[i + 1] < py - 2 ||
          arr[i + 1] > py + 30 ||
          Math.abs(arr[i] - px) > box ||
          Math.abs(arr[i + 2] - pz) > box
        ) {
          arr[i] = px + (Math.random() - 0.5) * box * 2;
          arr[i + 1] =
            py + (arr[i + 1] < py - 2 && arr[i + 1] > py - 6 ? 20 : 0) + Math.random() * 9;
          arr[i + 2] = pz + (Math.random() - 0.5) * box * 2;
        }
        if (!isSnow) {
          arr[i + 3] = arr[i] + 0.09;
          arr[i + 4] = arr[i + 1] + 0.67;
          arr[i + 5] = arr[i + 2];
        }
      }
      posAttr.needsUpdate = true;
    }
  });

  const particleCount = Math.round(1100 * preset.particleScale);
  const particlePositions = useMemo(() => {
    const stride = weather === 'rain' ? 6 : 3;
    const arr = new Float32Array(particleCount * stride);
    for (let i = 0; i < arr.length; i += stride) {
      arr[i] = liveTelemetry.x + (Math.random() - 0.5) * 56;
      arr[i + 1] = liveTelemetry.y + Math.random() * 28;
      arr[i + 2] = liveTelemetry.z + (Math.random() - 0.5) * 56;
      if (stride === 6) arr.copyWithin(i + 3, i, i + 3);
    }
    return arr;
  }, [particleCount, weather]);

  const showWeatherParticles =
    weather === 'rain' || weather === 'snow' || liveTelemetry.biome === 'snow';
  const isSnow = weather === 'snow' || (weather !== 'rain' && liveTelemetry.biome === 'snow');
  const isNightStatic = timeOfDayStore < 6.2 || timeOfDayStore > 18.5;

  const fogNear = weather === 'fog' ? 42 : weather === 'rain' ? 120 : preset.farClip * 0.42;
  const fogFar = weather === 'fog' ? 320 : weather === 'rain' ? 580 : preset.farClip * 1.12;

  return (
    <>
      <color attach="background" args={['#cde6f4']} />
      <fog attach="fog" args={['#cde6f4', fogNear, fogFar]} />

      <Environment resolution={128} frames={1}>
        <Lightformer
          form="rect"
          intensity={2.4}
          color="#e0f2fe"
          position={[0, 12, 0]}
          rotation={[Math.PI / 2, 0, 0]}
          scale={[30, 30, 1]}
        />
        <Lightformer
          form="circle"
          intensity={3.5}
          color="#fef3c7"
          position={[14, 10, 12]}
          scale={[8, 8, 1]}
        />
        <Lightformer
          form="rect"
          intensity={1.1}
          color="#0284c7"
          position={[-16, 4, -10]}
          rotation={[0, Math.PI / 2, 0]}
          scale={[25, 8, 1]}
        />
        <Lightformer
          form="rect"
          intensity={0.65}
          color="#334155"
          position={[0, -6, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          scale={[35, 35, 1]}
        />
      </Environment>

      <mesh
        ref={skyDomeRef}
        frustumCulled={false}
        scale={[preset.farClip * 0.85, preset.farClip * 0.85, preset.farClip * 0.85]}
      >
        <sphereGeometry args={[1, 24, 16]} />
        <shaderMaterial ref={skyDomeMatRef} args={[skyShaderArgs]} />
      </mesh>

      <hemisphereLight ref={hemiLightRef} args={['#bae6fd', '#334155', 0.85]} />

      <directionalLight
        ref={dirLightRef}
        color="#fffbeb"
        intensity={2.2}
        castShadow={preset.shadows}
        shadow-mapSize-width={preset.shadowMapSize}
        shadow-mapSize-height={preset.shadowMapSize}
        shadow-camera-near={10}
        shadow-camera-far={360}
        shadow-camera-left={-46}
        shadow-camera-right={46}
        shadow-camera-top={46}
        shadow-camera-bottom={-46}
        shadow-bias={-0.0005}
      />

      {isNightStatic && weather === 'clear' && (
        <Stars radius={900} depth={80} count={1800} factor={4} saturation={0.3} fade speed={0.4} />
      )}

      {weather === 'rain' && (
        <lineSegments ref={rainRef} frustumCulled={false}>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[particlePositions, 3]} />
          </bufferGeometry>
          <lineBasicMaterial color="#ccd8e3" transparent opacity={0.23} depthWrite={false} />
        </lineSegments>
      )}
      {showWeatherParticles && isSnow && (
        <points ref={particlesRef} frustumCulled={false}>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[particlePositions, 3]} />
          </bufferGeometry>
          <pointsMaterial color="#f8fafc" size={0.32} transparent opacity={0.8} depthWrite={false} />
        </points>
      )}
    </>
  );
}
