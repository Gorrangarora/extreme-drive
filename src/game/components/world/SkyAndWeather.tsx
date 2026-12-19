'use client';

import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { Environment, Lightformer, Stars } from '@react-three/drei';
import { useGameStore, GRAPHICS_PRESETS } from '../../engine/store';
import { liveTelemetry } from '../../engine/telemetry';

export function SkyAndWeather() {
  const timeOfDayStore = useGameStore((s) => s.timeOfDay);
  const autoDayNight = useGameStore((s) => s.autoDayNight);
  const setTimeOfDay = useGameStore((s) => s.setTimeOfDay);
  const weather = useGameStore((s) => s.weather);
  const graphicsQuality = useGameStore((s) => s.graphicsQuality);
  const preset = GRAPHICS_PRESETS[graphicsQuality];

  const dirLightRef = useRef<THREE.DirectionalLight>(null);
  const hemiLightRef = useRef<THREE.HemisphereLight>(null);
  const particlesRef = useRef<THREE.Points>(null);
  const cloudsGroupRef = useRef<THREE.Group>(null);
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
        uniform vec3 uTopColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        varying vec3 vWorldPos;
        void main() {
          vec3 dir = normalize(vWorldPos - cameraPosition);
          float h = clamp(dir.y * 1.4, 0.0, 1.0);
          vec3 col = mix(uHorizonColor, uTopColor, pow(h, 0.65));
          float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
          col += uSunColor * pow(sunDot, 220.0) * 1.3;
          col += uSunColor * pow(sunDot, 16.0) * 0.25;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
      side: THREE.BackSide,
      depthWrite: false,
    }),
    []
  );

  // Cloud cluster transforms
  const cloudClusters = useMemo(() => {
    const arr: Array<{ x: number; y: number; z: number; sx: number; sz: number }> = [];
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      const r = 380 + (i % 4) * 260;
      arr.push({
        x: Math.cos(a) * r,
        y: 185 + (i % 5) * 28,
        z: Math.sin(a) * r,
        sx: 75 + (i % 3) * 45,
        sz: 42 + (i % 4) * 24,
      });
    }
    return arr;
  }, []);

  const topColTmp = useRef(new THREE.Color());
  const horColTmp = useRef(new THREE.Color());
  const sunColTmp = useRef(new THREE.Color());

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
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

    // Sync Zustand timeOfDay once every 1.2s without spamming React every frame
    if (state.clock.elapsedTime - lastSyncRef.current > 1.2) {
      lastSyncRef.current = state.clock.elapsedTime;
      if (autoDayNight) {
        setTimeOfDay(t);
      }
    }

    // Vibrant azure daylight sky -> warm golden sunset -> deep starlit twilight
    topColTmp.current.set('#070d1f').lerp(new THREE.Color('#0284c7'), daylight);
    horColTmp.current.set('#1e293b').lerp(new THREE.Color('#bae6fd'), daylight);
    if (sunsetFactor > 0.05) {
      horColTmp.current.lerp(new THREE.Color('#fb923c'), sunsetFactor * 0.78);
      topColTmp.current.lerp(new THREE.Color('#9a3412'), sunsetFactor * 0.36);
    }
    if (weather === 'fog' || weather === 'rain') {
      topColTmp.current.lerp(new THREE.Color('#475569'), 0.55);
      horColTmp.current.lerp(new THREE.Color('#94a3b8'), 0.6);
    }
    sunColTmp.current
      .set('#fffcf5')
      .lerp(new THREE.Color('#f97316'), sunsetFactor * 0.85);
    if (isNight) sunColTmp.current.set('#93c5fd');

    if (skyDomeRef.current) {
      skyDomeRef.current.position.set(liveTelemetry.x, 0, liveTelemetry.z);
    }
    if (skyDomeMatRef.current) {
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
      dirLightRef.current.intensity = THREE.MathUtils.lerp(0.65, 2.9, daylight);
    }

    if (hemiLightRef.current) {
      hemiLightRef.current.intensity = THREE.MathUtils.lerp(0.48, 1.15, daylight);
    }

    // Drift moving clouds around player
    if (cloudsGroupRef.current) {
      cloudsGroupRef.current.position.set(liveTelemetry.x, 0, liveTelemetry.z);
      cloudsGroupRef.current.rotation.y += dt * 0.008;
    }

    // Animate weather particles (rain / snow) around player
    if (
      particlesRef.current &&
      (weather === 'rain' || weather === 'snow' || liveTelemetry.biome === 'snow')
    ) {
      const isSnow = weather === 'snow' || (weather !== 'rain' && liveTelemetry.biome === 'snow');
      const posAttr = particlesRef.current.geometry.attributes.position as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const fallSpeed = isSnow ? 9.5 : 52;
      const driftX = isSnow ? Math.sin(state.clock.elapsedTime * 1.1) * 3.5 : -7;
      const box = 105;
      const px = liveTelemetry.x;
      const py = liveTelemetry.y;
      const pz = liveTelemetry.z;

      for (let i = 0; i < arr.length; i += 3) {
        arr[i] += driftX * dt;
        arr[i + 1] -= fallSpeed * dt;
        if (
          arr[i + 1] < py - 10 ||
          Math.abs(arr[i] - px) > box ||
          Math.abs(arr[i + 2] - pz) > box
        ) {
          arr[i] = px + (Math.random() - 0.5) * box * 2;
          arr[i + 1] = py + 14 + Math.random() * 44;
          arr[i + 2] = pz + (Math.random() - 0.5) * box * 2;
        }
      }
      posAttr.needsUpdate = true;
    }
  });

  const particleCount = Math.round(1100 * preset.particleScale);
  const particlePositions = useMemo(() => {
    const arr = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount; i++) {
      arr[i * 3] = (Math.random() - 0.5) * 200;
      arr[i * 3 + 1] = Math.random() * 50;
      arr[i * 3 + 2] = (Math.random() - 0.5) * 200;
    }
    return arr;
  }, [particleCount]);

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

      {/* Moving Multi-Puff Stylized Clouds */}
      <group ref={cloudsGroupRef}>
        {cloudClusters.map((c, idx) => (
          <group key={idx} position={[c.x, c.y, c.z]}>
            <mesh scale={[c.sx * 0.52, 16, c.sz * 0.65]}>
              <dodecahedronGeometry args={[1, 1]} />
              <meshStandardMaterial
                color={weather === 'rain' ? '#94a3b8' : '#ffffff'}
                roughness={0.92}
                transparent
                opacity={weather === 'rain' ? 0.8 : 0.72}
                depthWrite={false}
              />
            </mesh>
            <mesh position={[c.sx * 0.34, -3, c.sz * 0.14]} scale={[c.sx * 0.38, 13, c.sz * 0.5]}>
              <dodecahedronGeometry args={[1, 1]} />
              <meshStandardMaterial
                color={weather === 'rain' ? '#94a3b8' : '#ffffff'}
                roughness={0.92}
                transparent
                opacity={weather === 'rain' ? 0.75 : 0.65}
                depthWrite={false}
              />
            </mesh>
            <mesh position={[-c.sx * 0.32, -2, -c.sz * 0.1]} scale={[c.sx * 0.34, 12, c.sz * 0.48]}>
              <dodecahedronGeometry args={[1, 1]} />
              <meshStandardMaterial
                color={weather === 'rain' ? '#94a3b8' : '#f8fafc'}
                roughness={0.92}
                transparent
                opacity={weather === 'rain' ? 0.75 : 0.65}
                depthWrite={false}
              />
            </mesh>
          </group>
        ))}
      </group>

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
        shadow-camera-left={-135}
        shadow-camera-right={135}
        shadow-camera-top={135}
        shadow-camera-bottom={-135}
        shadow-bias={-0.0005}
      />

      {isNightStatic && (
        <Stars radius={900} depth={80} count={1800} factor={4} saturation={0.3} fade speed={0.4} />
      )}

      {showWeatherParticles && (
        <points ref={particlesRef} frustumCulled={false}>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[particlePositions, 3]} />
          </bufferGeometry>
          <pointsMaterial
            color={isSnow ? '#f8fafc' : '#93c5fd'}
            size={isSnow ? 0.65 : 0.45}
            transparent
            opacity={isSnow ? 0.88 : 0.65}
            depthWrite={false}
          />
        </points>
      )}
    </>
  );
}
