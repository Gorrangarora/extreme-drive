'use client';

import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import {
  FOREST_LAKES,
  WATER_LEVEL,
  getRiverCenterZ,
  getRiverHalfWidth,
  getTerrainHeight,
} from '../../world/worldMap';
import { useGameStore } from '../../engine/store';
import { liveTelemetry } from '../../engine/telemetry';

function buildRiverWaterGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const depths: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const lengthSteps = 160;
  const crossCols = 9;
  const xMin = -2650;
  const xMax = 1920;

  for (let i = 0; i <= lengthSteps; i++) {
    const t = i / lengthSteps;
    const x = xMin + (xMax - xMin) * t;
    const cz = getRiverCenterZ(x);
    const hw = getRiverHalfWidth(x) + 14;

    for (let c = 0; c < crossCols; c++) {
      const u = c / (crossCols - 1);
      const z = cz + (u * 2 - 1) * hw;
      const bedY = getTerrainHeight(x, z);
      const waterY = WATER_LEVEL + 0.04;
      const depth = Math.max(0, waterY - bedY);
      positions.push(x, waterY, z);
      depths.push(depth);
      uvs.push(t * 48, u);
    }

    if (i < lengthSteps) {
      const r0 = i * crossCols;
      const r1 = (i + 1) * crossCols;
      for (let c = 0; c < crossCols - 1; c++) {
        const a = r0 + c;
        const b = r0 + c + 1;
        const d0 = r1 + c;
        const d1 = r1 + c + 1;
        // Wind +Z (a->b) cross +X (a->d0) = +Y upward
        indices.push(a, b, d0, b, d1, d0);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aDepth', new THREE.Float32BufferAttribute(depths, 1));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildLakeWaterGeometry(cx: number, cz: number, radius: number, waterY: number): THREE.BufferGeometry {
  const rings = 9;
  const segs = 40;
  const positions: number[] = [];
  const depths: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const outerR = radius + 10;

  // Center vertex
  positions.push(0, waterY + 0.03, 0);
  depths.push(Math.max(0, waterY - getTerrainHeight(cx, cz)));
  uvs.push(0.5, 0.5);

  for (let r = 1; r <= rings; r++) {
    const frac = r / rings;
    const rad = outerR * frac;
    for (let s = 0; s < segs; s++) {
      const ang = (s / segs) * Math.PI * 2;
      const lx = Math.cos(ang) * rad;
      const lz = Math.sin(ang) * rad;
      const wx = cx + lx;
      const wz = cz + lz;
      positions.push(lx, waterY + 0.03, lz);
      depths.push(Math.max(0, waterY - getTerrainHeight(wx, wz)));
      uvs.push(0.5 + Math.cos(ang) * 0.5 * frac, 0.5 + Math.sin(ang) * 0.5 * frac);
    }
  }

  // Center fan
  for (let s = 0; s < segs; s++) {
    const next = (s + 1) % segs;
    indices.push(0, 1 + next, 1 + s);
  }
  // Outer rings
  for (let r = 1; r < rings; r++) {
    const r0 = 1 + (r - 1) * segs;
    const r1 = 1 + r * segs;
    for (let s = 0; s < segs; s++) {
      const next = (s + 1) % segs;
      const a = r0 + s;
      const b = r0 + next;
      const c = r1 + s;
      const d = r1 + next;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aDepth', new THREE.Float32BufferAttribute(depths, 1));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildOceanWaterGeometry(): THREE.BufferGeometry {
  // Concentrates mesh resolution near the western shoreline (x=1660..2100) for clean coastal waves
  const nx = 44;
  const nz = 76;
  const xMin = 1650;
  const xMax = 4050;
  const zMin = -2900;
  const zMax = 2900;
  const positions: number[] = [];
  const depths: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iz = 0; iz <= nz; iz++) {
    const vz = iz / nz;
    const z = zMin + (zMax - zMin) * vz;
    for (let ix = 0; ix <= nx; ix++) {
      const ux = ix / nx;
      const warpedUx = Math.pow(ux, 1.55); // tighter grid near the beach
      const x = xMin + (xMax - xMin) * warpedUx;
      const bedY = getTerrainHeight(x, z);
      const waterY = WATER_LEVEL;
      const depth = Math.max(0, waterY - bedY);
      positions.push(x, waterY, z);
      depths.push(depth);
      uvs.push(warpedUx * 16, vz * 48);
    }
  }

  const rowStride = nx + 1;
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      const a = iz * rowStride + ix;
      const b = a + 1;
      const c = a + rowStride;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aDepth', new THREE.Float32BufferAttribute(depths, 1));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

const SUNSET_GOLD_COLOR = new THREE.Color('#ffaa5b');
const SUN_CLEAR_COLOR = new THREE.Color('#fffcf2');

/**
 * Depth-aware optical PBR-styled WebGL water shader for river, alpine/forest lakes,
 * and coastal ocean: Gerstner vertex waves, Beer-Lambert depth absorption, Schlick Fresnel,
 * sunlight caustics, lacy shoreline foam, and dynamic vehicle wake splash rings.
 */
export function WaterSystem() {
  const weather = useGameStore((s) => s.weather);
  const quality = useGameStore((s) => s.graphicsQuality);
  const lastNightModeRef = { current: false };
  void lastNightModeRef;

  const riverGeo = useMemo(() => buildRiverWaterGeometry(), []);
  const lakeGeos = useMemo(
    () => FOREST_LAKES.map((l) => ({ lake: l, geo: buildLakeWaterGeometry(l.x, l.z, l.radius, l.waterY) })),
    []
  );
  const oceanGeo = useMemo(() => buildOceanWaterGeometry(), []);

  useEffect(() => {
    return () => {
      riverGeo.dispose();
      lakeGeos.forEach((l) => l.geo.dispose());
      oceanGeo.dispose();
    };
  }, [riverGeo, lakeGeos, oceanGeo]);

  const shaderArgs = useMemo(
    () => ({
      uniforms: {
        uTime: { value: 0 },
        uRain: { value: 0 },
        uWaveAmp: { value: 1 },
        uDay: { value: 1 },
        uDeepColor: { value: new THREE.Color('#073b5e') },
        uMidColor: { value: new THREE.Color('#0284c7') },
        uShallowColor: { value: new THREE.Color('#2dd4bf') },
        uSkyColor: { value: new THREE.Color('#bae6fd') },
        uSunColor: { value: new THREE.Color('#fff7d6') },
        uSunDir: { value: new THREE.Vector3(0.45, 0.72, 0.35).normalize() },
        uFogColor: { value: new THREE.Color('#bae6fd') },
        uFogNear: { value: 450 },
        uFogFar: { value: 1600 },
        uPlayerPos: { value: new THREE.Vector3(0, 10, 0) },
        uPlayerWake: { value: 0 },
      },
      vertexShader: `
        attribute float aDepth;
        uniform float uTime;
        uniform float uWaveAmp;
        varying vec3 vWorldPos;
        varying vec3 vWaveNorm;
        varying float vDepth;
        varying float vCrest;

        vec3 gerstnerWave(vec2 xz, vec2 dir, float steepness, float wavelength, float speedScale, inout vec3 dPos) {
          float k = 6.2831853 / wavelength;
          float c = sqrt(9.81 / k) * speedScale;
          vec2 d = normalize(dir);
          float f = k * (dot(d, xz) - c * uTime);
          float a = steepness / k;
          dPos.x += d.x * (a * cos(f));
          dPos.y += a * sin(f);
          dPos.z += d.y * (a * cos(f));
          return vec3(-d.x * steepness * cos(f), 1.0 - steepness * sin(f), -d.y * steepness * cos(f));
        }

        void main() {
          vec4 baseWorld = modelMatrix * vec4(position, 1.0);
          float depthAtten = smoothstep(0.05, 1.8, aDepth) * uWaveAmp;
          vec3 disp = vec3(0.0);
          vec3 n1 = gerstnerWave(baseWorld.xz, vec2(0.85, 0.52), 0.16 * depthAtten, 24.0, 1.05, disp);
          vec3 n2 = gerstnerWave(baseWorld.xz, vec2(0.42, -0.91), 0.11 * depthAtten, 13.5, 1.22, disp);
          vec3 n3 = gerstnerWave(baseWorld.xz, vec2(-0.68, 0.73), 0.08 * depthAtten, 6.8, 1.45, disp);

          vec3 wp = baseWorld.xyz + disp;
          vWorldPos = wp;
          vWaveNorm = normalize(vec3(n1.x + n2.x + n3.x, 1.0, n1.z + n2.z + n3.z));
          vDepth = aDepth;
          vCrest = clamp(disp.y * 2.2, 0.0, 1.0);
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uRain;
        uniform float uDay;
        uniform vec3 uDeepColor;
        uniform vec3 uMidColor;
        uniform vec3 uShallowColor;
        uniform vec3 uSkyColor;
        uniform vec3 uSunColor;
        uniform vec3 uSunDir;
        uniform vec3 uFogColor;
        uniform float uFogNear;
        uniform float uFogFar;
        uniform vec3 uPlayerPos;
        uniform float uPlayerWake;

        varying vec3 vWorldPos;
        varying vec3 vWaveNorm;
        varying float vDepth;
        varying float vCrest;

        void main() {
          // River-downstream advection + directional capillary swells
          float flowShift = uTime * 1.45;
          float r1 = sin((vWorldPos.x - flowShift) * 0.48 + vWorldPos.z * 0.27);
          float r2 = cos(vWorldPos.z * 0.62 - uTime * 1.85 - (vWorldPos.x + flowShift * 0.5) * 0.35);
          float r3 = sin((vWorldPos.x - flowShift * 1.2 + vWorldPos.z) * 1.25 + uTime * 2.1) * 0.45;
          float nxComp = (r1 * 0.55 + r3 * 0.35) * 0.098;
          float nzComp = (r2 * 0.55 - r3 * 0.35) * 0.098;

          // Rain drop expanding rings
          if (uRain > 0.01) {
            vec2 cell = fract(vWorldPos.xz * 0.65) - 0.5;
            float seed = fract(sin(dot(floor(vWorldPos.xz * 0.65), vec2(12.9, 78.2))) * 43758.5);
            float ph = fract(uTime * 1.55 + seed);
            float ring = (1.0 - smoothstep(0.0, 0.045, abs(length(cell) - ph * 0.48))) * (1.0 - ph) * uRain;
            nxComp += ring * cell.x * 1.65;
            nzComp += ring * cell.y * 1.65;
          }

          // Vehicle wake splash rings when car enters river/coastline shallows
          float playerDist = distance(vWorldPos.xz, uPlayerPos.xz);
          float wakeRing = 0.0;
          if (uPlayerWake > 0.01 && playerDist < 22.0) {
            float wakeWave = sin(playerDist * 1.65 - uTime * 9.5);
            float falloff = smoothstep(22.0, 1.5, playerDist) * uPlayerWake;
            wakeRing = max(0.0, wakeWave) * falloff;
            vec2 pDir = normalize(vWorldPos.xz - uPlayerPos.xz + vec2(0.0001));
            nxComp += pDir.x * wakeWave * falloff * 0.42;
            nzComp += pDir.y * wakeWave * falloff * 0.42;
          }

          vec3 N = normalize(vec3(vWaveNorm.x + nxComp, max(0.45, vWaveNorm.y), vWaveNorm.z + nzComp));
          vec3 V = normalize(cameraPosition - vWorldPos);
          float NdotV = max(dot(N, V), 0.0);

          // Schlick Fresnel reflection
          float fresnel = 0.025 + 0.975 * pow(1.0 - NdotV, 4.5);

          // Beer-Lambert optical absorption by true terrain water depth
          float shallowMix = 1.0 - exp(-vDepth * 0.52);
          float deepMix = 1.0 - exp(-vDepth * 0.21);
          vec3 bodyCol = mix(uShallowColor, uMidColor, shallowMix);
          bodyCol = mix(bodyCol, uDeepColor, deepMix);

          // Subsurface sun scattering through wave crests
          float backScatter = pow(max(dot(-V, uSunDir), 0.0), 4.0) * (0.35 + vCrest * 0.65);
          bodyCol += vec3(0.05, 0.36, 0.38) * backScatter * uDay;

          // Underwater sunlit refraction caustic shimmer fading safely with depth
          float c1 = sin(vWorldPos.x * 0.58 + uTime * 1.65 + sin(vWorldPos.z * 0.44));
          float c2 = cos(vWorldPos.z * 0.64 - uTime * 1.42 + cos(vWorldPos.x * 0.51));
          float caustic = smoothstep(0.42, 0.96, abs(c1 * c2));
          float causticVis = smoothstep(4.2, 0.15, vDepth) * (0.35 + 0.65 * uDay);
          bodyCol += vec3(0.24, 0.46, 0.52) * caustic * causticVis * 0.48;

          // Sky + solar specular reflection
          vec3 skyRefl = mix(uSkyColor, uSunColor * 0.72 + uSkyColor * 0.35, pow(max(dot(reflect(-V, N), uSunDir), 0.0), 6.0));
          vec3 waterCol = mix(bodyCol, skyRefl, clamp(fresnel * 0.85, 0.0, 0.88));

          // Animated shoreline foam + wave crest whitecaps + player splash foam
          float lap = sin(vDepth * 9.5 - uTime * 2.9 + sin(vWorldPos.x * 0.18 + vWorldPos.z * 0.18) * 1.4);
          float shoreBand = smoothstep(1.25, 0.04, vDepth);
          float foamLace = smoothstep(0.15, 0.85, lap * 0.5 + 0.5) * shoreBand;
          float crestFoam = smoothstep(0.58, 0.95, vCrest) * 0.45;
          float foamTotal = clamp(foamLace * 0.72 + crestFoam + wakeRing * 0.75, 0.0, 0.9);
          waterCol = mix(waterCol, vec3(0.94, 0.98, 1.0) * (0.42 + 0.58 * uDay), foamTotal);

          // Crisp solar glint specular highlight
          vec3 H = normalize(uSunDir + V);
          float specSharp = pow(max(dot(N, H), 0.0), 180.0);
          float specBroad = pow(max(dot(N, H), 0.0), 28.0) * 0.18;
          waterCol += uSunColor * (specSharp * 1.35 + specBroad) * (0.3 + 0.7 * uDay);

          // Distance atmospheric fog match
          float camDist = distance(cameraPosition, vWorldPos);
          float fogAmt = smoothstep(uFogNear, uFogFar, camDist);
          waterCol = mix(waterCol, uFogColor, fogAmt);

          // Crystal-clear shallow transparency transitioning smoothly into opaque deep ocean
          float alpha = clamp(0.24 + (1.0 - exp(-vDepth * 0.42)) * 0.56 + fresnel * 0.25 + foamTotal * 0.35, 0.22, 0.94);
          gl_FragColor = vec4(waterCol, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide, // still visible from below the surface
    }),
    []
  );

  const waterMat = useMemo(() => new THREE.ShaderMaterial(shaderArgs), [shaderArgs]);
  useEffect(() => () => waterMat.dispose(), [waterMat]);

  useFrame(({ scene }, delta) => {
    const u = waterMat.uniforms;
    u.uTime.value += Math.min(delta, 0.05);
    u.uRain.value = weather === 'rain' ? 1 : 0;
    u.uWaveAmp.value = quality === 'LOW' ? 0.45 : weather === 'rain' ? 1.25 : 0.9;

    const sunAngle = ((liveTelemetry.timeOfDay - 6) / 24) * Math.PI * 2;
    const daylight = THREE.MathUtils.clamp((Math.sin(sunAngle) + 0.18) / 0.85, 0, 1);
    u.uDay.value = daylight;
    u.uSunDir.value
      .set(Math.cos(sunAngle), Math.max(0.08, Math.sin(sunAngle)), 0.45)
      .normalize();

    if (scene.fog && (scene.fog as THREE.Fog).isFog) {
      const fog = scene.fog as THREE.Fog;
      u.uFogColor.value.copy(fog.color);
      u.uSkyColor.value.copy(fog.color);
      u.uFogNear.value = fog.near;
      u.uFogFar.value = fog.far;
    }

    const sunset = THREE.MathUtils.clamp(1 - Math.abs(Math.sin(sunAngle)) * 3.0, 0, 1);
    u.uSunColor.value.copy(SUN_CLEAR_COLOR).lerp(SUNSET_GOLD_COLOR, sunset);
    if (liveTelemetry.isNight) {
      u.uSunColor.value.set('#9bbde8');
      u.uDeepColor.value.set('#031424');
      u.uMidColor.value.set('#082a42');
      u.uShallowColor.value.set('#10464b');
    } else {
      u.uDeepColor.value.set('#0a2d42');
      u.uMidColor.value.set('#144d69');
      u.uShallowColor.value.set('#326e6b');
    }

    u.uPlayerPos.value.set(liveTelemetry.x, liveTelemetry.y, liveTelemetry.z);
    const inSplashZone =
      liveTelemetry.y < WATER_LEVEL + 3.2 && liveTelemetry.speedKmh > 6;
    u.uPlayerWake.value = THREE.MathUtils.lerp(
      u.uPlayerWake.value,
      inSplashZone ? Math.min(1, liveTelemetry.speedKmh / 60) : 0,
      Math.min(1, delta * 8)
    );
  });

  return (
    <group>
      <mesh geometry={riverGeo} material={waterMat} />
      {lakeGeos.map(({ lake, geo }, idx) => (
        <mesh key={idx} position={[lake.x, 0, lake.z]} geometry={geo} material={waterMat} />
      ))}
      <mesh geometry={oceanGeo} material={waterMat} />
    </group>
  );
}
