'use client';

import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { Environment, Lightformer, Stars } from '@react-three/drei';
import { useGameStore, GRAPHICS_PRESETS } from '../../engine/store';
import { liveTelemetry } from '../../engine/telemetry';

// A seamless noise field. Hardware filtering blends the cloud layers at the horizon.
function cloudNoise() {
  let seed = 41;
  const bytes = new Uint8Array(128 * 128);
  for (let i = 0; i < bytes.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    bytes[i] = seed >>> 24;
  }
  const noise = new THREE.DataTexture(bytes, 128, 128, THREE.RedFormat);
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping;
  noise.generateMipmaps = true;
  noise.minFilter = THREE.LinearMipmapLinearFilter;
  noise.magFilter = THREE.LinearFilter;
  noise.needsUpdate = true;
  return noise;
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
  const noise = useMemo(() => cloudNoise(), []);
  useEffect(() => () => noise.dispose(), [noise]);
  const skyDomeRef = useRef<THREE.Mesh>(null);
  const skyDomeMatRef = useRef<THREE.ShaderMaterial>(null);
  const localTimeRef = useRef(timeOfDayStore);
  const lastSyncRef = useRef(0);

  // Sync local time if user manually toggled Day/Night in HUD
  useEffect(() => {
    if (Math.abs(localTimeRef.current - timeOfDayStore) > 0.5) {
      localTimeRef.current = timeOfDayStore;
    }
  }, [timeOfDayStore]);

  const skyShaderArgs = useMemo(
    () => ({
      uniforms: {
        uClouds: { value: noise },
        uTime: { value: 0 },
        uCover: { value: 0 },
        uDay: { value: 1 },
        uTopColor: { value: new THREE.Color('#0ea5e9') },
        uHorizonColor: { value: new THREE.Color('#bae6fd') },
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
        uniform vec3 uTopColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        varying vec3 vWorldPos;
        void main() {
          vec3 dir = normalize(vWorldPos - cameraPosition);
          float h = clamp(dir.y * 1.4, 0.0, 1.0);
          vec3 col = mix(uHorizonColor, uTopColor, pow(h, 0.65));
          vec2 uv = dir.xz / max(dir.y + 0.085, 0.06) * vec2(0.023, 0.041);
          uv += vec2(uTime * 0.00055, 0.);
          float field = texture2D(uClouds, uv).r * 0.52
                      + texture2D(uClouds, uv * 2.13).r * 0.27
                      + texture2D(uClouds, uv * 5.31).r * 0.14
                      + texture2D(uClouds, uv * 13.27).r * 0.07;
          float density = smoothstep(0.49, 0.72, field + uCover * 0.29);
          float cloud = density * smoothstep(0., 0.19, dir.y);
          float sunDot = clamp(dot(dir, uSunDir), 0., 1.);
          float direct = (1. - uCover) * smoothstep(0.21, 0.38, uDay);
          vec3 shade = mix(uHorizonColor, uSunColor * uDay, 0.28);
          shade *= mix(1.28, 0.51, field) * (1. - 0.36 * uCover);
          shade += uSunColor * direct * pow(sunDot, 14.) * (1. - density);
          col = mix(col, shade, cloud);
          float glow = pow(sunDot, 28.) * 0.26 + pow(sunDot, 480.) * 0.76;
          col += uSunColor * direct * (1. - cloud * 0.9) * (glow + 3. * smoothstep(0.99987, 0.99995, sunDot));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
      side: THREE.BackSide,
      depthWrite: false,
    }),
    [noise]
  );

  const palette = useMemo(() => ({
    zenith: new THREE.Color('#477ba2'), horizon: new THREE.Color('#d6e3e9'),
    sunset: new THREE.Color('#ffb573'), dusk: new THREE.Color('#5e5777'),
    storm: new THREE.Color('#63778a'), overcast: new THREE.Color('#acbac5'),
    gold: new THREE.Color('#ffac63'),
  }), []);
  const topColTmp = useRef(new THREE.Color());
  const horColTmp = useRef(new THREE.Color());
  const sunColTmp = useRef(new THREE.Color());

  useFrame((state, delta) => {
    const dt = useGameStore.getState().paused ? 0 : Math.min(delta, 0.05);
    if (autoDayNight) {
      // Exact 60-second full 24-hour cycle (24 hours / 60s = 0.4 hours/sec)
      localTimeRef.current = (localTimeRef.current + dt * 0.4) % 24;
    }

    const t = localTimeRef.current;
    const sunAngle = ((t - 6) / 24) * Math.PI * 2;
    const sunElev = Math.sin(sunAngle);
    const daylight = THREE.MathUtils.clamp((sunElev + 0.18) / 0.85, 0, 1);
    const sunsetFactor = THREE.MathUtils.clamp(1 - Math.abs(sunElev) * 3.0, 0, 1);
    const isNight = daylight < 0.34;

    liveTelemetry.timeOfDay = t;
    liveTelemetry.isNight = isNight;
    // Dim reflections with the sun so paint and glass match the sky
    state.scene.environmentIntensity = THREE.MathUtils.lerp(0.3, 1, daylight);

    // Sync Zustand timeOfDay once every 1.2s without spamming React every frame
    if (state.clock.elapsedTime - lastSyncRef.current > 1.2) {
      lastSyncRef.current = state.clock.elapsedTime;
      if (autoDayNight) {
        setTimeOfDay(t);
      }
    }

    const cover = weather === 'rain' ? 1 : weather === 'clear' ? 0 : 0.74;
    topColTmp.current.set('#070d1f').lerp(palette.zenith, daylight);
    horColTmp.current.set('#1e293b').lerp(palette.horizon, daylight);
    horColTmp.current.lerp(palette.sunset, sunsetFactor * 0.85 * (1 - cover));
    topColTmp.current.lerp(palette.dusk, sunsetFactor * 0.45 * (1 - cover));
    if (cover > 0) {
      topColTmp.current.lerp(sunColTmp.current.set('#101b2d').lerp(palette.storm, daylight), cover);
      horColTmp.current.lerp(sunColTmp.current.set('#394860').lerp(palette.overcast, daylight), cover);
    }
    sunColTmp.current.set('#fffcf5').lerp(palette.gold, sunsetFactor);
    if (isNight) sunColTmp.current.set('#a9c9f5');

    if (skyDomeRef.current) {
      skyDomeRef.current.position.set(liveTelemetry.x, 0, liveTelemetry.z);
    }
    if (skyDomeMatRef.current) {
      skyDomeMatRef.current.uniforms.uTime.value += dt;
      skyDomeMatRef.current.uniforms.uCover.value = cover;
      skyDomeMatRef.current.uniforms.uDay.value = daylight;
      skyDomeMatRef.current.uniforms.uTopColor.value.copy(topColTmp.current);
      skyDomeMatRef.current.uniforms.uHorizonColor.value.copy(horColTmp.current);
      skyDomeMatRef.current.uniforms.uSunColor.value.copy(sunColTmp.current);
      skyDomeMatRef.current.uniforms.uSunDir.value
        .set(Math.cos(sunAngle), Math.max(0.08, Math.sin(sunAngle)), 0.45)
        .normalize();
    }

    // Update Fog & Scene Background
    if (state.scene.fog && (state.scene.fog as THREE.Fog).isFog) {
      (state.scene.fog as THREE.Fog).color.copy(horColTmp.current);
    }
    if (state.scene.background && (state.scene.background as THREE.Color).isColor) {
      (state.scene.background as THREE.Color).copy(horColTmp.current);
    }

    // Update Directional Sun & Hemisphere Light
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
      dirLightRef.current.intensity = THREE.MathUtils.lerp(0.65, 2.9, daylight) * (1 - cover * 0.62);
    }

    if (hemiLightRef.current) {
      hemiLightRef.current.intensity = THREE.MathUtils.lerp(0.56, 1.15, daylight) + cover * 0.32;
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
          arr[i + 1] < py - 2 || arr[i + 1] > py + 30 ||
          Math.abs(arr[i] - px) > box ||
          Math.abs(arr[i + 2] - pz) > box
        ) {
          arr[i] = px + (Math.random() - 0.5) * box * 2;
          arr[i + 1] = py + (arr[i + 1] < py - 2 && arr[i + 1] > py - 6 ? 20 : 0) + Math.random() * 9;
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

  const fogNear = weather === 'fog' ? 42 : weather === 'rain' ? 120 : preset.farClip * 0.54;
  const fogFar = weather === 'fog' ? 320 : weather === 'rain' ? 580 : preset.farClip * 1.18;

  return (
    <>
      <color attach="background" args={['#bae6fd']} />
      <fog attach="fog" args={['#bae6fd', fogNear, fogFar]} />

      {/* Procedural HDRI Reflection Environment (zero external network assets) */}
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

      {/* Atmospheric Gradient Sky Dome (follows player and fits cleanly inside farClip!) */}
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
        shadow-camera-far={480}
        shadow-camera-left={-70}
        shadow-camera-right={70}
        shadow-camera-top={70}
        shadow-camera-bottom={-70}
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
          <pointsMaterial
            color="#f8fafc"
            size={0.32}
            transparent
            opacity={0.8}
            depthWrite={false}
          />
        </points>
      )}
    </>
  );
}
