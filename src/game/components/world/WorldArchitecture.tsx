'use client';

import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { RigidBody, CuboidCollider } from '@react-three/rapier';
import {
  BRIDGES,
  CHUNK_SIZE,
  FOREST_LAKES,
  ROAD_NETWORK,
  STUNT_RAMPS,
  TUNNELS,
  WORLD_HALF_SIZE,
  WORLD_LANDMARKS,
  getClosestRoad,
  getCoastlineX,
  getRiverCenterZ,
  getRiverHalfWidth,
  getTerrainHeight,
  type RoadSegmentDef,
} from '../../world/worldMap';
import {
  getAsphaltBumpTexture,
  getAsphaltTexture,
  getBrickFacadeTexture,
  getContainerTexture,
  getSidewalkTexture,
  getSkyscraperWindowTexture,
} from '../../engine/textures';
import { useGameStore } from '../../engine/store';
import { liveTelemetry } from '../../engine/telemetry';
import {
  getGarageProximity,
} from '../../combat/combatSystem';
import {
  CITY_SIGNAL_INTERSECTIONS,
  getTrafficSignalState,
} from '../../traffic/trafficSystem';

function isClearOfRoad(x: number, z: number, extraMargin: number): boolean {
  const road = getClosestRoad(x, z, true);
  if (!road) return true;
  return road.distance >= road.width * 0.5 + extraMargin;
}

function getRoadBaseScore(seg: RoadSegmentDef): number {
  if (seg.elevated || seg.kind === 'bridge') return 500;
  if (seg.id === 'ew-boulevard') return 420;
  if (seg.id === 'ns-spine-south') return 410;
  if (seg.kind === 'highway' || seg.kind === 'drag') return 380;
  if (seg.id === 'city-ring-road') return 350;
  if (seg.kind === 'city') return 250;
  if (seg.kind === 'snow' || seg.kind === 'mountain') return 150;
  return 50;
}

const ROAD_SORTED_RANKS: Map<string, number> = (() => {
  const ordered = ROAD_NETWORK.map((seg, idx) => ({
    id: seg.id,
    score: getRoadBaseScore(seg) * 100 + idx,
  })).sort((a, b) => a.score - b.score);
  const map = new Map<string, number>();
  ordered.forEach((item, rank) => map.set(item.id, rank));
  return map;
})();

function getRoadLayerTier(seg: RoadSegmentDef, segIdx: number): number {
  // Strictly unique rank 0..N-1 per road segment so no crossing or adjacent roads share Y or depth bias.
  return ROAD_SORTED_RANKS.get(seg.id) ?? segIdx;
}

function buildRoadRibbonGeometry(seg: RoadSegmentDef, layerTier: number): THREE.BufferGeometry {
  const srcPts = seg.points;
  const srcCount = srcPts.length;
  const densePts: Array<{ x: number; y: number; z: number }> = [];
  const edgeLimit = seg.closed ? srcCount : srcCount - 1;
  const stepDist = seg.elevated ? 20 : 12;

  for (let i = 0; i < edgeLimit; i++) {
    const a = srcPts[i];
    const b = srcPts[(i + 1) % srcCount];
    const edgeLen = Math.hypot(b.x - a.x, b.z - a.z);
    const subSteps = Math.max(1, Math.ceil(edgeLen / stepDist));
    for (let s = 0; s < subSteps; s++) {
      const t = s / subSteps;
      densePts.push({
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        z: a.z + (b.z - a.z) * t,
      });
    }
  }
  if (!seg.closed && srcCount > 0) {
    densePts.push(srcPts[srcCount - 1]);
  }

  const n = densePts.length;
  const halfW = seg.width * 0.5;
  const yLift = 0.12 + layerTier * 0.003;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const leftPts: Array<[number, number, number]> = [];
  const rightPts: Array<[number, number, number]> = [];
  const vCoords: number[] = [];
  let accumV = 0;

  const limit = seg.closed ? n + 1 : n;
  for (let i = 0; i < limit; i++) {
    const p = densePts[i % n];
    const prev = seg.closed ? densePts[(i - 1 + n) % n] : densePts[Math.max(0, i - 1)];
    const next = seg.closed ? densePts[(i + 1) % n] : densePts[Math.min(n - 1, i + 1)];

    let dx = next.x - prev.x;
    let dz = next.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;

    const nx = -dz;
    const nz = dx;
    const lx = p.x + nx * halfW;
    const lz = p.z + nz * halfW;
    const rx = p.x - nx * halfW;
    const rz = p.z - nz * halfW;

    const groundY = seg.elevated
      ? p.y
      : Math.max(
          getTerrainHeight(p.x, p.z),
          getTerrainHeight(lx, lz),
          getTerrainHeight(rx, rz)
        );
    const y = groundY + yLift;

    leftPts.push([lx, y, lz]);
    rightPts.push([rx, y, rz]);

    if (i > 0) {
      const pPrev = densePts[(i - 1) % n];
      accumV += Math.hypot(p.x - pPrev.x, p.z - pPrev.z) / 18;
    }
    vCoords.push(accumV);
  }

  for (let i = 0; i < limit; i++) {
    positions.push(...leftPts[i], ...rightPts[i]);
    uvs.push(0, vCoords[i], 1, vCoords[i]);
  }

  for (let i = 0; i < limit - 1; i++) {
    const base = i * 2;
    indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function AnimatedServiceGarage({
  landmark,
}: {
  landmark: (typeof WORLD_LANDMARKS)[number];
}) {
  const shutterRef = useRef<THREE.Mesh>(null);
  const beaconMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const openRatioRef = useRef(0);

  const gy = useMemo(() => getTerrainHeight(landmark.x, landmark.z), [landmark.x, landmark.z]);
  const rotY = landmark.rotY ?? 0;

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const prox = getGarageProximity(liveTelemetry.x, liveTelemetry.z);
    const isNearThis = prox && prox.landmark.id === landmark.id;
    // Open shutter as you drive up to door; close around you once pulled inside bay!
    const targetOpen = !isNearThis ? 0 : prox.isInside ? 0.08 : 1;
    openRatioRef.current = THREE.MathUtils.lerp(openRatioRef.current, targetOpen, 1 - Math.exp(-5.5 * dt));

    if (shutterRef.current) {
      const open = openRatioRef.current;
      // Full height 4.4m rolls upward smoothly into header housing
      shutterRef.current.scale.y = Math.max(0.06, 1 - open * 0.92);
      shutterRef.current.position.y = 2.25 + open * 1.95;
    }
    if (beaconMatRef.current) {
      beaconMatRef.current.color.set(
        isNearThis && prox.isInside ? '#f59e0b' : isNearThis ? '#22d3ee' : '#10b981'
      );
    }
  });

  return (
    <group position={[landmark.x, gy, landmark.z]} rotation={[0, rotY, 0]}>
      {/* Smooth Flush Roadside Drive-In Apron Pad leading off Highway */}
      <mesh position={[0, 0.02, 5.5]} receiveShadow>
        <boxGeometry args={[12.5, 0.08, 18]} />
        <meshStandardMaterial color="#334155" roughness={0.82} />
      </mesh>
      {/* Yellow/Black Garage Bay Safety Border Stripes */}
      <mesh position={[-5.4, 0.24, 3.8]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={28}>
        <planeGeometry args={[0.45, 13]} />
        <meshBasicMaterial color="#facc15" polygonOffset polygonOffsetFactor={-28} polygonOffsetUnits={-10} />
      </mesh>
      <mesh position={[5.4, 0.24, 3.8]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={28}>
        <planeGeometry args={[0.45, 13]} />
        <meshBasicMaterial color="#facc15" polygonOffset polygonOffsetFactor={-28} polygonOffsetUnits={-10} />
      </mesh>
      {/* Glowing Entry Pad Ring right at Street Threshold */}
      <mesh position={[0, 0.25, 8.2]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={29}>
        <ringGeometry args={[3.4, 4.4, 28]} />
        <meshBasicMaterial
          ref={beaconMatRef}
          color="#10b981"
          transparent
          opacity={0.85}
          side={THREE.DoubleSide}
          polygonOffset
          polygonOffsetFactor={-29}
          polygonOffsetUnits={-10}
        />
      </mesh>

      {/* Open-Bay Garage Structure: Left, Right & Rear Solid Walls (Front Bay is Open Behind Shutter!) */}
      <RigidBody type="fixed" position={[-6.2, 3.2, -1]}>
        <mesh castShadow receiveShadow>
          <boxGeometry args={[1.4, 6.4, 13]} />
          <meshStandardMaterial color="#1f2937" roughness={0.58} metalness={0.45} />
        </mesh>
      </RigidBody>
      <RigidBody type="fixed" position={[6.2, 3.2, -1]}>
        <mesh castShadow receiveShadow>
          <boxGeometry args={[1.4, 6.4, 13]} />
          <meshStandardMaterial color="#1f2937" roughness={0.58} metalness={0.45} />
        </mesh>
      </RigidBody>
      <RigidBody type="fixed" position={[0, 3.2, -7.2]}>
        <mesh castShadow receiveShadow>
          <boxGeometry args={[13.8, 6.4, 1.2]} />
          <meshStandardMaterial color="#1e293b" roughness={0.6} metalness={0.4} />
        </mesh>
      </RigidBody>
      {/* Garage Roof Deck + Neon Signboard Canopy */}
      <mesh position={[0, 6.65, -0.5]} castShadow receiveShadow>
        <boxGeometry args={[14.2, 0.9, 14.5]} />
        <meshStandardMaterial color="#0f172a" roughness={0.48} metalness={0.55} />
      </mesh>
      <mesh position={[0, 5.75, 6.4]}>
        <boxGeometry args={[11.2, 1.1, 0.45]} />
        <meshStandardMaterial color="#065f46" emissive="#10b981" emissiveIntensity={1.25} />
      </mesh>
      <mesh position={[0, 5.4, -1]} rotation={[Math.PI / 2, 0, 0]}>
        <planeGeometry args={[8.5, 1.6]} />
        <meshBasicMaterial color="#e0f2fe" />
      </mesh>

      {/* Interior Diagnostic Tool Cabinets */}
      <mesh position={[-4.6, 1.2, -3.5]}>
        <boxGeometry args={[1.0, 2.2, 4.2]} />
        <meshStandardMaterial color="#dc2626" roughness={0.42} metalness={0.5} />
      </mesh>
      <mesh position={[4.6, 1.2, -3.5]}>
        <boxGeometry args={[1.0, 2.2, 4.2]} />
        <meshStandardMaterial color="#0284c7" roughness={0.42} metalness={0.5} />
      </mesh>

      {/* Animated Ribbed Metallic Rolling Shutter Door (rolls up smoothly on car approach!) */}
      <mesh ref={shutterRef} position={[0, 2.25, 5.45]} castShadow>
        <boxGeometry args={[10.8, 4.4, 0.22]} />
        <meshStandardMaterial color="#64748b" roughness={0.35} metalness={0.82} />
      </mesh>
    </group>
  );
}

function buildRiverWaterGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const steps = 84;
  const xMin = -2650;
  const xMax = 1920;

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = xMin + (xMax - xMin) * t;
    const cz = getRiverCenterZ(x);
    const hw = getRiverHalfWidth(x) + 12;
    positions.push(x, 0.02, cz - hw);
    positions.push(x, 0.02, cz + hw);
    uvs.push(t * 32, 0, t * 32, 1);

    if (i < steps) {
      const idx = i * 2;
      indices.push(idx, idx + 2, idx + 1, idx + 1, idx + 2, idx + 3);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function seededRand(seed: number): number {
  const x = Math.sin(seed * 91.3458) * 47453.5453;
  return x - Math.floor(x);
}

export function WorldArchitecture({
  playerChunkX = 9,
  playerChunkZ = 9,
}: {
  playerChunkX?: number;
  playerChunkZ?: number;
}) {
  const chunkCenterX = -WORLD_HALF_SIZE + (playerChunkX + 0.5) * CHUNK_SIZE;
  const chunkCenterZ = -WORLD_HALF_SIZE + (playerChunkZ + 0.5) * CHUNK_SIZE;
  const timeOfDay = useGameStore((s) => s.timeOfDay);
  const weather = useGameStore((s) => s.weather);
  const isNight = timeOfDay < 6.2 || timeOfDay > 18.5;
  const isRaining = weather === 'rain';

  const asphaltTex = useMemo(() => getAsphaltTexture(), []);
  const asphaltBump = useMemo(() => getAsphaltBumpTexture(), []);
  const sidewalkTex = useMemo(() => getSidewalkTexture(), []);
  const windowTex0 = useMemo(() => getSkyscraperWindowTexture(isNight, 0), [isNight]);
  const windowTex1 = useMemo(() => getSkyscraperWindowTexture(isNight, 1), [isNight]);
  const brickTex = useMemo(() => getBrickFacadeTexture(), []);
  const containerTexRed = useMemo(() => getContainerTexture('#7f1d1d'), []);
  const containerTexBlue = useMemo(() => getContainerTexture('#1e3a8a'), []);
  const containerTexAmber = useMemo(() => getContainerTexture('#92400e'), []);

  const waterShaderArgs = useMemo(
    () => ({
      uniforms: {
        uTime: { value: 0 },
        uDeepColor: { value: new THREE.Color('#0369a1') },
        uShallowColor: { value: new THREE.Color('#22d3ee') },
        uSkyColor: { value: new THREE.Color('#bae6fd') },
        uSunColor: { value: new THREE.Color('#fef9c3') },
      },
      vertexShader: `
        varying vec3 vWorldPos;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uDeepColor;
        uniform vec3 uShallowColor;
        uniform vec3 uSkyColor;
        uniform vec3 uSunColor;
        varying vec3 vWorldPos;
        varying vec2 vUv;
        void main() {
          // 4-octave layered Gerstner-inspired surface ripple normals
          float w1 = sin(vWorldPos.x * 0.19 + uTime * 1.35) * cos(vWorldPos.z * 0.17 - uTime * 1.15);
          float w2 = sin(vWorldPos.x * 0.43 - uTime * 1.9 + vWorldPos.z * 0.34);
          float w3 = cos(vWorldPos.x * 0.85 + vWorldPos.z * 0.72 + uTime * 2.6) * 0.45;
          float w4 = sin(vWorldPos.z * 1.35 - uTime * 3.1 - vWorldPos.x * 0.4) * 0.25;
          float nxComp = (w1 * 0.55 + w2 * 0.32 + w3 * 0.22 + w4 * 0.16) * 0.11;
          float nzComp = (w2 * 0.48 - w1 * 0.35 + w4 * 0.32 - w3 * 0.18) * 0.11;
          vec3 n = normalize(vec3(nxComp, 1.0, nzComp));

          vec3 viewDir = normalize(cameraPosition - vWorldPos);
          float fresnel = pow(1.0 - max(dot(viewDir, n), 0.0), 3.0);

          // Underwater sunlit caustic mesh shimmer (clearly visible through shallow river/lake water)
          float c1 = sin(vWorldPos.x * 0.55 + uTime * 1.7 + sin(vWorldPos.z * 0.45));
          float c2 = cos(vWorldPos.z * 0.62 - uTime * 1.45 + cos(vWorldPos.x * 0.48));
          float caustic = smoothstep(0.38, 0.96, abs(c1 * c2));

          vec3 waterTint = mix(uShallowColor, uDeepColor, clamp(0.14 + fresnel * 0.62, 0.0, 1.0));
          waterTint = mix(waterTint, uSkyColor, fresnel * 0.42);
          waterTint += vec3(0.28, 0.44, 0.48) * caustic * 0.48;

          // Edge shoreline white foam near banks (UV v near 0 or 1 on river ribbon)
          float edgeDist = min(vUv.y, 1.0 - vUv.y);
          float shoreWave = smoothstep(0.12, 0.0, edgeDist + sin(vWorldPos.x * 0.25 + uTime * 2.2) * 0.025);
          waterTint = mix(waterTint, vec3(0.92, 0.98, 1.0), shoreWave * 0.42);

          vec3 sunDir = normalize(vec3(0.45, 0.72, 0.35));
          vec3 halfV = normalize(sunDir + viewDir);
          float specSharp = pow(max(dot(n, halfV), 0.0), 140.0);
          float specGlint = pow(max(dot(n, halfV), 0.0), 28.0) * 0.16;
          vec3 finalCol = waterTint + uSunColor * (specSharp * 1.1 + specGlint);

          // Crystal-clear water depth clarity: riverbed, rocks, and cars remain sharply visible underneath
          float alpha = clamp(0.24 + fresnel * 0.38 + shoreWave * 0.18, 0.22, 0.62);
          gl_FragColor = vec4(finalCol, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
    }),
    []
  );
  const waterMatRef = useRef<THREE.ShaderMaterial>(null);

  const riverGeo = useMemo(() => buildRiverWaterGeometry(), []);
  const roadGeometries = useMemo(
    () =>
      ROAD_NETWORK.map((seg, idx) => {
        const tier = getRoadLayerTier(seg, idx);
        return { seg, tier, geo: buildRoadRibbonGeometry(seg, tier) };
      }),
    []
  );

  // Elevated road physics decks: flush ground transition + beveled crest overlap prevention
  const elevatedDeckBoxes = useMemo(() => {
    const boxes: Array<{
      key: string;
      cx: number;
      cy: number;
      cz: number;
      len: number;
      width: number;
      rotY: number;
      pitchX: number;
    }> = [];

    for (const seg of ROAD_NETWORK) {
      if (!seg.elevated) continue;
      for (let i = 0; i < seg.points.length - 1; i++) {
        const a = seg.points[i];
        const b = seg.points[i + 1];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dz = b.z - a.z;
        const horizLen = Math.hypot(dx, dz);
        const fullLen = Math.hypot(horizLen, dy);
        const rotY = Math.atan2(dx, dz);
        const pitchX = -Math.atan2(dy, horizLen);
        const lipSink = Math.abs(Math.sin(pitchX)) * 0.35;
        boxes.push({
          key: `${seg.id}-${i}`,
          cx: (a.x + b.x) * 0.5,
          cy: (a.y + b.y) * 0.5 - lipSink,
          cz: (a.z + b.z) * 0.5,
          len: fullLen + 0.4,
          width: seg.width,
          rotY,
          pitchX,
        });
      }
    }
    return boxes;
  }, []);

  // Vibrant Stylised Commercial & Downtown Buildings (excludes dedicated Civic, Park, Colony, Mall & Market zones)
  const buildings = useMemo(() => {
    const items: Array<{
      x: number;
      z: number;
      w: number;
      h: number;
      d: number;
      style: number;
      hasSpire: boolean;
      podiumTint: string;
      towerTint: string;
    }> = [];
    const podiumTints = ['#e2e8f0', '#f1f5f9', '#cbd5e1', '#fef3c7'];
    const towerTints = ['#f8fafc', '#bae6fd', '#fde68a', '#fbcfe8', '#e9d5ff', '#cbd5e1'];
    const reservedDistricts = [
      { x: 0, z: 0, r: 58 },
      { x: 22, z: -68, r: 34 }, // Downtown roadside garage + apron
      { x: 210, z: 70, r: 55 }, // Mall
      { x: 70, z: 210, r: 50 }, // Street market
      { x: -210, z: 210, r: 58 }, // Residential colony
      { x: 210, z: -210, r: 62 }, // Central Park
      { x: -210, z: -210, r: 60 }, // Civic Dome & Hospital
      { x: 520, z: 210, r: 78 }, // Amusement park
      { x: 210, z: -336, r: 68 }, // Downtown Stunt Runway
    ];
    let seed = 1;
    for (let gx = -350; gx <= 350; gx += 62) {
      for (let gz = -350; gz <= 350; gz += 62) {
        seed++;
        const x = gx + (seededRand(seed * 3) - 0.5) * 8;
        const z = gz + (seededRand(seed * 5) - 0.5) * 8;
        if (reservedDistricts.some((d) => Math.hypot(x - d.x, z - d.z) < d.r)) continue;

        const w = 22 + seededRand(seed * 7) * 12;
        const d = 22 + seededRand(seed * 11) * 12;
        const halfDiag = Math.hypot(w, d) * 0.5 + 5.5;
        if (!isClearOfRoad(x, z, halfDiag)) continue;

        const distCenter = Math.hypot(x, z);
        const style = distCenter < 175 ? seed % 2 : seed % 3;
        const h =
          style === 2
            ? 20 + seededRand(seed * 13) * 16
            : distCenter < 190
              ? 46 + seededRand(seed * 13) * 64
              : 26 + seededRand(seed * 13) * 34;
        items.push({
          x,
          z,
          w,
          h,
          d,
          style,
          hasSpire: h > 82 && seed % 2 === 0,
          podiumTint: podiumTints[seed % podiumTints.length],
          towerTint: towerTints[seed % towerTints.length],
        });
      }
    }
    return items;
  }, []);

  // Bright Urban Blossom & Shade Trees cleanly off downtown roadways (Matches Reference City Screenshots)
  const urbanBlossomTrees = useMemo(() => {
    const items: Array<{ x: number; y: number; z: number; color: string; scale: number }> = [];
    const palette = ['#22c55e', '#4ade80', '#f472b6', '#84cc16', '#ec4899'];
    for (let i = 0; i < 110; i++) {
      const x = (seededRand(i * 107) - 0.5) * 820;
      const z = (seededRand(i * 113) - 0.5) * 820;
      if (!isClearOfRoad(x, z, 11.5)) continue;
      if (STUNT_RAMPS.some((r) => Math.hypot(x - r.x, z - r.z) < 42)) continue;
      if (buildings.some((b) => Math.abs(x - b.x) < b.w * 0.65 + 4 && Math.abs(z - b.z) < b.d * 0.65 + 4)) {
        continue;
      }
      if (WORLD_LANDMARKS.some((lm) => lm.kind === 'garage' && Math.hypot(x - lm.x, z - lm.z) < 18)) continue;
      const y = getTerrainHeight(x, z);
      if (y < 1.8) continue;
      items.push({
        x,
        y,
        z,
        color: palette[i % palette.length],
        scale: 0.8 + seededRand(i * 131) * 0.55,
      });
    }
    return items;
  }, [buildings]);

  // Instanced Multi-Tier Realistic Trees, Snow Caps, Rocks & Street Lamps
  const pineLowerRef = useRef<THREE.InstancedMesh>(null);
  const pineUpperRef = useRef<THREE.InstancedMesh>(null);
  const trunkMeshRef = useRef<THREE.InstancedMesh>(null);
  const snowPineCapRef = useRef<THREE.InstancedMesh>(null);
  const rockMeshRef = useRef<THREE.InstancedMesh>(null);
  const streetLampPostRef = useRef<THREE.InstancedMesh>(null);
  const streetLampArmRef = useRef<THREE.InstancedMesh>(null);
  const streetLampBulbRef = useRef<THREE.InstancedMesh>(null);
  const trafficSignalGroupRef = useRef<THREE.Group>(null);
  const windmillBladeRef = useRef<THREE.Group>(null);
  const windmillBlade2Ref = useRef<THREE.Group>(null);
  const ferrisWheelRef = useRef<THREE.Group>(null);
  const carouselRef = useRef<THREE.Group>(null);

  const treeTransforms = useMemo(() => {
    const list: Array<{ x: number; y: number; z: number; scale: number; snowy: boolean }> = [];
    for (let i = 0; i < 1250; i++) {
      const regionPick = i % 5;
      let x = 0;
      let z = 0;
      if (regionPick === 0) {
        x = -520 - seededRand(i * 17) * 1850;
        z = -720 - seededRand(i * 19) * 560;
      } else if (regionPick === 1) {
        x = -460 + seededRand(i * 23) * 1020;
        z = -740 - seededRand(i * 29) * 520;
      } else if (regionPick === 2) {
        x = -2450 + seededRand(i * 31) * 1250;
        z = -380 + seededRand(i * 37) * 840;
      } else if (regionPick === 3) {
        x = -1950 + seededRand(i * 43) * 3400;
        z = -1280 - seededRand(i * 47) * 1120;
      } else if (regionPick === 4) {
        x = 640 + seededRand(i * 51) * 960;
        z = -1200 + seededRand(i * 53) * 500;
      }

      // Extra city street boulevard & parkside trees cleanly off roadways
      if (i % 7 === 0) {
        x = (seededRand(i * 83) - 0.5) * 760;
        z = (seededRand(i * 89) - 0.5) * 760;
      }

      if (!isClearOfRoad(x, z, 11.5)) continue;
      if (STUNT_RAMPS.some((r) => Math.hypot(x - r.x, z - r.z) < 42)) continue;
      const y = getTerrainHeight(x, z);
      if (y < 2.2) continue;
      list.push({
        x,
        y,
        z,
        scale: 0.75 + seededRand(i * 41) * 0.85,
        snowy: z < -1250 && x > -980 && x < 1050,
      });
    }
    return list;
  }, []);

  const snowyTrees = useMemo(() => treeTransforms.filter((t) => t.snowy), [treeTransforms]);

  const rockTransforms = useMemo(() => {
    const rocks: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; rot: number }> = [];
    for (let i = 0; i < 360; i++) {
      const x = (seededRand(i * 53) - 0.5) * 4800;
      const z = (seededRand(i * 59) - 0.5) * 4800;
      if (Math.abs(x) < 460 && Math.abs(z) < 460) continue;
      const road = getClosestRoad(x, z, true);
      if (road && road.distance < road.width + 15) continue;
      const y = getTerrainHeight(x, z);
      if (y < 1.5) continue;
      const s = 1.2 + seededRand(i * 61) * 3.8;
      rocks.push({
        x,
        y: y + s * 0.35,
        z,
        sx: s * (0.9 + seededRand(i * 67) * 0.5),
        sy: s * (0.65 + seededRand(i * 71) * 0.5),
        sz: s * (0.9 + seededRand(i * 73) * 0.5),
        rot: seededRand(i * 79) * Math.PI * 2,
      });
    }
    return rocks;
  }, []);

  const streetLampPositions = useMemo(() => {
    const candidates: Array<{ x: number; y: number; z: number; rotY: number }> = [];
    for (let d = -340; d <= 340; d += 52) {
      if (Math.abs(d) < 28 || Math.abs(Math.abs(d) - 140) < 28 || Math.abs(Math.abs(d) - 280) < 28) {
        continue;
      }
      candidates.push({ x: -14.2, y: 2, z: d, rotY: Math.PI / 2 });
      candidates.push({ x: 14.2, y: 2, z: d, rotY: -Math.PI / 2 });
      candidates.push({ x: d, y: 2, z: -14.2, rotY: 0 });
      candidates.push({ x: d, y: 2, z: 14.2, rotY: Math.PI });
    }
    return candidates.filter(
      (l) =>
        isClearOfRoad(l.x, l.z, 2.2) &&
        !WORLD_LANDMARKS.some((lm) => lm.kind === 'garage' && Math.hypot(l.x - lm.x, l.z - lm.z) < 16)
    );
  }, []);

  const activeStreetLampColliders = useMemo(
    () =>
      streetLampPositions.filter(
        (l) =>
          Math.abs(l.x - chunkCenterX) <= 460 && Math.abs(l.z - chunkCenterZ) <= 460
      ),
    [streetLampPositions, chunkCenterX, chunkCenterZ]
  );

  const activeTreeColliders = useMemo(
    () =>
      treeTransforms.filter(
        (t) =>
          Math.abs(t.x - chunkCenterX) <= 460 && Math.abs(t.z - chunkCenterZ) <= 460
      ),
    [treeTransforms, chunkCenterX, chunkCenterZ]
  );

  const activeRockColliders = useMemo(
    () =>
      rockTransforms.filter(
        (r) =>
          Math.abs(r.x - chunkCenterX) <= 460 && Math.abs(r.z - chunkCenterZ) <= 460
      ),
    [rockTransforms, chunkCenterX, chunkCenterZ]
  );

  const gpsBeaconRef = useRef<THREE.Mesh>(null);
  const pedestrianInstRef = useRef<THREE.InstancedMesh>(null);
  const coneInstRef = useRef<THREE.InstancedMesh>(null);
  const propDummyRef = useRef(new THREE.Object3D());

  const pedestrians = useMemo(
    () =>
      Array.from({ length: 48 }).map((_, i) => {
        const alongX = i % 2 === 0;
        const lane = i % 4 === 0 ? -13.5 : i % 4 === 1 ? 13.5 : i % 4 === 2 ? -153.5 : 153.5;
        const pos = -260 + ((i * 37) % 520);
        return {
          x: alongX ? pos : lane,
          z: alongX ? lane : pos,
          vx: alongX ? (i % 2 === 0 ? 1.3 : -1.3) : 0,
          vz: alongX ? 0 : i % 2 === 0 ? 1.3 : -1.3,
          phase: i * 0.65,
        };
      }),
    []
  );

  const trafficCones = useMemo(
    () =>
      Array.from({ length: 24 }).map((_, i) => {
        const rmp = STUNT_RAMPS[i % STUNT_RAMPS.length];
        const side = i % 2 === 0 ? 1 : -1;
        const step = Math.floor(i / STUNT_RAMPS.length) * 14 + 10;
        const cx = rmp.x - Math.sin(rmp.rotY) * step + Math.cos(rmp.rotY) * side * (rmp.width * 0.52);
        const cz = rmp.z - Math.cos(rmp.rotY) * step - Math.sin(rmp.rotY) * side * (rmp.width * 0.52);
        return {
          x: cx,
          y: getTerrainHeight(cx, cz),
          z: cz,
          knocked: false,
          vx: 0,
          vz: 0,
          tilt: 0,
        };
      }),
    []
  );

  useEffect(() => {
    const dummy = new THREE.Object3D();

    if (pineLowerRef.current && pineUpperRef.current && trunkMeshRef.current) {
      treeTransforms.forEach((t, idx) => {
        dummy.position.set(t.x, t.y + 4.4 * t.scale, t.z);
        dummy.rotation.set(0, idx * 0.7, 0);
        dummy.scale.set(t.scale * 1.15, t.scale * 0.9, t.scale * 1.15);
        dummy.updateMatrix();
        pineLowerRef.current!.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(t.x, t.y + 7.2 * t.scale, t.z);
        dummy.scale.set(t.scale * 0.85, t.scale * 0.95, t.scale * 0.85);
        dummy.updateMatrix();
        pineUpperRef.current!.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(t.x, t.y + 2.0 * t.scale, t.z);
        dummy.scale.setScalar(t.scale);
        dummy.updateMatrix();
        trunkMeshRef.current!.setMatrixAt(idx, dummy.matrix);
      });
      pineLowerRef.current.instanceMatrix.needsUpdate = true;
      pineUpperRef.current.instanceMatrix.needsUpdate = true;
      trunkMeshRef.current.instanceMatrix.needsUpdate = true;
    }

    if (snowPineCapRef.current) {
      snowyTrees.forEach((t, idx) => {
        dummy.position.set(t.x, t.y + 8.0 * t.scale, t.z);
        dummy.rotation.set(0, idx * 0.5, 0);
        dummy.scale.setScalar(t.scale * 0.78);
        dummy.updateMatrix();
        snowPineCapRef.current!.setMatrixAt(idx, dummy.matrix);
      });
      snowPineCapRef.current.instanceMatrix.needsUpdate = true;
    }

    if (rockMeshRef.current) {
      rockTransforms.forEach((r, idx) => {
        dummy.position.set(r.x, r.y, r.z);
        dummy.rotation.set(0.2, r.rot, 0.15);
        dummy.scale.set(r.sx, r.sy, r.sz);
        dummy.updateMatrix();
        rockMeshRef.current!.setMatrixAt(idx, dummy.matrix);
      });
      rockMeshRef.current.instanceMatrix.needsUpdate = true;
    }

    if (streetLampPostRef.current && streetLampArmRef.current && streetLampBulbRef.current) {
      streetLampPositions.forEach((l, idx) => {
        dummy.position.set(l.x, l.y + 3.8, l.z);
        dummy.rotation.set(0, l.rotY, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        streetLampPostRef.current!.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(l.x + Math.sin(l.rotY) * 0.9, l.y + 7.55, l.z + Math.cos(l.rotY) * 0.9);
        dummy.updateMatrix();
        streetLampArmRef.current!.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(l.x + Math.sin(l.rotY) * 1.75, l.y + 7.45, l.z + Math.cos(l.rotY) * 1.75);
        dummy.updateMatrix();
        streetLampBulbRef.current!.setMatrixAt(idx, dummy.matrix);
      });
      streetLampPostRef.current.instanceMatrix.needsUpdate = true;
      streetLampArmRef.current.instanceMatrix.needsUpdate = true;
      streetLampBulbRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [treeTransforms, snowyTrees, rockTransforms, streetLampPositions]);

  useFrame((state, delta) => {
    if (waterMatRef.current) {
      waterMatRef.current.uniforms.uTime.value = state.clock.elapsedTime;
      const skyHex = liveTelemetry.isNight ? '#1e3a5f' : '#bae6fd';
      waterMatRef.current.uniforms.uSkyColor.value.set(skyHex);
    }
    if (windmillBladeRef.current) windmillBladeRef.current.rotation.z += delta * 0.9;
    if (windmillBlade2Ref.current) windmillBlade2Ref.current.rotation.z += delta * 0.75;
    if (ferrisWheelRef.current) ferrisWheelRef.current.rotation.z += delta * 0.28;
    if (carouselRef.current) carouselRef.current.rotation.y += delta * 0.9;

    if (trafficSignalGroupRef.current) {
      const children = trafficSignalGroupRef.current.children;
      for (let i = 0; i < children.length; i++) {
        const sig = getTrafficSignalState(state.clock.elapsedTime, i);
        const nsBulb = children[i].getObjectByName('ns_lamp') as THREE.Mesh | undefined;
        const ewBulb = children[i].getObjectByName('ew_lamp') as THREE.Mesh | undefined;
        if (nsBulb) {
          (nsBulb.material as THREE.MeshBasicMaterial).color.set(
            sig.ns === 'green' ? '#16a34a' : sig.ns === 'yellow' ? '#d97706' : '#dc2626'
          );
        }
        if (ewBulb) {
          (ewBulb.material as THREE.MeshBasicMaterial).color.set(
            sig.ew === 'green' ? '#16a34a' : sig.ew === 'yellow' ? '#d97706' : '#dc2626'
          );
        }
      }
    }

    if (streetLampBulbRef.current) {
      const mat = streetLampBulbRef.current.material as THREE.MeshBasicMaterial;
      mat.color.set(liveTelemetry.isNight ? '#fde68a' : '#64748b');
    }

    if (gpsBeaconRef.current) {
      const dest = liveTelemetry.destination;
      if (dest) {
        gpsBeaconRef.current.visible = true;
        gpsBeaconRef.current.position.set(
          dest.x,
          getTerrainHeight(dest.x, dest.z) + 45,
          dest.z
        );
      } else {
        gpsBeaconRef.current.visible = false;
      }
    }

    // Animate ambient sidewalk pedestrians (scatter when player drives close)
    if (pedestrianInstRef.current) {
      const dummy = propDummyRef.current;
      const tNow = state.clock.elapsedTime;
      for (let i = 0; i < pedestrians.length; i++) {
        const p = pedestrians[i];
        const dx = p.x - liveTelemetry.x;
        const dz = p.z - liveTelemetry.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 10 && dist > 0.1) {
          p.x += (dx / dist) * delta * 5.2;
          p.z += (dz / dist) * delta * 5.2;
        } else {
          p.x += p.vx * delta;
          p.z += p.vz * delta;
          if (Math.abs(p.x) > 290) p.vx = -p.vx;
          if (Math.abs(p.z) > 290) p.vz = -p.vz;
        }
        const bob = Math.abs(Math.sin(tNow * 6 + p.phase)) * 0.12;
        dummy.position.set(p.x, 2.95 + bob, p.z);
        dummy.rotation.set(0, Math.atan2(p.vx, p.vz), 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        pedestrianInstRef.current.setMatrixAt(i, dummy.matrix);
      }
      pedestrianInstRef.current.instanceMatrix.needsUpdate = true;
    }

    // Animate knockable traffic cones around stunt runways
    if (coneInstRef.current) {
      const dummy = propDummyRef.current;
      for (let i = 0; i < trafficCones.length; i++) {
        const c = trafficCones[i];
        const dist = Math.hypot(c.x - liveTelemetry.x, c.z - liveTelemetry.z);
        if (!c.knocked && dist < 2.2) {
          c.knocked = true;
          const dx = c.x - liveTelemetry.x || 0.2;
          const dz = c.z - liveTelemetry.z || 0.2;
          const len = Math.hypot(dx, dz) || 1;
          c.vx = (dx / len) * Math.max(6, liveTelemetry.speedKmh * 0.14);
          c.vz = (dz / len) * Math.max(6, liveTelemetry.speedKmh * 0.14);
        }
        if (c.knocked) {
          c.x += c.vx * delta;
          c.z += c.vz * delta;
          c.vx *= Math.exp(-3.5 * delta);
          c.vz *= Math.exp(-3.5 * delta);
          c.tilt = Math.min(Math.PI * 0.48, c.tilt + delta * 8);
        }
        dummy.position.set(c.x, c.y + (c.knocked ? 0.22 : 0.45), c.z);
        dummy.rotation.set(c.tilt, i * 0.5, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        coneInstRef.current.setMatrixAt(i, dummy.matrix);
      }
      coneInstRef.current.instanceMatrix.needsUpdate = true;
    }
  });

  const desertMesas = useMemo(
    () =>
      [
        { x: -380, z: 1120, rTop: 28, rBot: 46, h: 36 },
        { x: 260, z: 1240, rTop: 34, rBot: 54, h: 42 },
        { x: -780, z: 1420, rTop: 42, rBot: 64, h: 48 },
        { x: 760, z: 1380, rTop: 30, rBot: 52, h: 38 },
        { x: 140, z: 1620, rTop: 45, rBot: 70, h: 55 },
        { x: -420, z: 2040, rTop: 55, rBot: 86, h: 64 },
        { x: 520, z: 2180, rTop: 48, rBot: 78, h: 58 },
        { x: -1240, z: 1620, rTop: 40, rBot: 66, h: 52 },
      ].filter((m) => isClearOfRoad(m.x, m.z, m.rBot + 5)),
    []
  );

  const industrialStructures = useMemo(
    () =>
      [
        { x: -640, z: -180, w: 48, h: 14, d: 34 },
        { x: -920, z: -180, w: 56, h: 16, d: 36 },
        { x: -640, z: 165, w: 50, h: 13, d: 32 },
        { x: -940, z: 220, w: 62, h: 18, d: 38 },
      ].filter((s) => isClearOfRoad(s.x, s.z, Math.max(s.w, s.d) * 0.55)),
    []
  );

  const retailShops = useMemo(() => {
    const candidates = [
      { x: 42, z: 74, w: 18, d: 14, h: 6.4, rotY: Math.PI, awning: '#0284c7', sign: '#38bdf8' },
      { x: -42, z: 74, w: 18, d: 14, h: 6.0, rotY: Math.PI, awning: '#b91c1c', sign: '#f87171' },
      { x: 76, z: -76, w: 20, d: 15, h: 6.8, rotY: 0, awning: '#059669', sign: '#34d399' },
      { x: -78, z: 196, w: 22, d: 14, h: 6.2, rotY: Math.PI, awning: '#d97706', sign: '#fbbf24' },
      { x: 210, z: 40, w: 28, d: 12, h: 7.0, rotY: 0, awning: '#0f766e', sign: '#2dd4bf' },
      { x: 210, z: 188, w: 20, d: 14, h: 6.5, rotY: Math.PI, awning: '#7c3aed', sign: '#a78bfa' },
      { x: -1480, z: -120, w: 16, d: 12, h: 5.5, rotY: Math.PI / 2, awning: '#b45309', sign: '#fbbf24' },
      { x: 1580, z: 80, w: 18, d: 13, h: 5.8, rotY: -Math.PI / 2, awning: '#0284c7', sign: '#38bdf8' },
    ];
    return candidates.filter((s) => {
      const road = getClosestRoad(s.x, s.z, true);
      return !road || road.distance >= road.width * 0.5 + Math.max(s.w, s.d) * 0.45 + 1.5;
    });
  }, []);

  const residentialHomes = useMemo(() => {
    const candidates = [
      // City East & West Suburban Ring Homes
      { x: 470, z: -180, w: 12, d: 10, wall: '#e2d9c8', roof: '#4b2c20', rotY: -Math.PI / 2 },
      { x: 470, z: -125, w: 11, d: 10, wall: '#d6d3d1', roof: '#334155', rotY: -Math.PI / 2 },
      { x: 470, z: 110, w: 13, d: 11, wall: '#e7e5e4', roof: '#573224', rotY: -Math.PI / 2 },
      { x: 470, z: 175, w: 12, d: 10, wall: '#cbd5e1', roof: '#1e293b', rotY: -Math.PI / 2 },
      { x: 540, z: -155, w: 12, d: 11, wall: '#f5f5f4', roof: '#642b1f', rotY: 0 },
      { x: 540, z: 145, w: 12, d: 10, wall: '#d6d3d1', roof: '#3f3f46', rotY: Math.PI },
      // Countryside Village Cottages
      { x: -1380, z: -220, w: 11, d: 10, wall: '#e7e0d2', roof: '#7c2d12', rotY: Math.PI / 2 },
      { x: -1380, z: -165, w: 12, d: 10, wall: '#f3efe6', roof: '#44403c', rotY: Math.PI / 2 },
      { x: -1450, z: -260, w: 11, d: 9, wall: '#d6cfc2', roof: '#7f1d1d', rotY: 0 },
      // Coastal Harbor Villas
      { x: 1490, z: -220, w: 12, d: 10, wall: '#f8fafc', roof: '#0369a1', rotY: -Math.PI / 2 },
      { x: 1490, z: -165, w: 12, d: 10, wall: '#f1f5f9', roof: '#0f766e', rotY: -Math.PI / 2 },
      // Snow Alpine Cabins
      { x: -290, z: -1440, w: 12, d: 11, wall: '#78482a', roof: '#e2e8f0', rotY: Math.PI / 4 },
      { x: 240, z: -1490, w: 12, d: 11, wall: '#6b3e26', roof: '#cbd5e1', rotY: -Math.PI / 6 },
    ];
    return candidates
      .filter((h) => {
        const road = getClosestRoad(h.x, h.z, true);
        return !road || road.distance >= road.width * 0.5 + 8.5;
      })
      .map((h) => ({ ...h, y: getTerrainHeight(h.x, h.z) }));
  }, []);

  const jerseyBarriers = useMemo(() => {
    const items: Array<{ x: number; y: number; z: number; rotY: number }> = [];
    // Concrete Jersey barrier wall separating Industrial plant apron & highway (Reference Image #2 style)
    for (let z = 34; z <= 130; z += 8.2) {
      const bx = -720;
      const road = getClosestRoad(bx, z, true);
      if (!road || road.distance >= road.width * 0.5 + 1.5) {
        items.push({ x: bx, y: getTerrainHeight(bx, z), z, rotY: 0 });
      }
    }
    // Coastal drag strip concrete edge barriers outside 24m strip (x = 1120 +- 14)
    for (let z = 130; z <= 910; z += 14) {
      items.push({ x: 1105.5, y: getTerrainHeight(1105.5, z), z, rotY: 0 });
      items.push({ x: 1134.5, y: getTerrainHeight(1134.5, z), z, rotY: 0 });
    }
    return items;
  }, []);

  const powerPylons = useMemo(
    () =>
      [
        { x: -720, z: 310, rotY: 0.2 },
        { x: -530, z: 360, rotY: 0.35 },
        { x: -940, z: 360, rotY: 0.15 },
        { x: 560, z: 480, rotY: -0.3 },
        { x: -340, z: 720, rotY: 0.1 },
      ]
        .filter((p) => {
          const road = getClosestRoad(p.x, p.z, true);
          return !road || road.distance >= road.width * 0.5 + 8;
        })
        .map((p) => ({ ...p, y: getTerrainHeight(p.x, p.z) })),
    []
  );

  return (
    <group>
      {/* 1. REALISTIC TEXTURED ASPHALT ROADS WITH HIERARCHICAL DEPTH LAYERING (ZERO Z-FIGHTING) */}
      {roadGeometries.map(({ seg, tier, geo }) => {
        const isDirt = seg.kind === 'dirt';
        const isSnow = seg.kind === 'snow';
        return (
          <mesh key={seg.id} geometry={geo} renderOrder={tier + 1} receiveShadow>
            <meshStandardMaterial
              map={isDirt ? null : asphaltTex}
              bumpMap={isDirt ? null : asphaltBump}
              bumpScale={0.08}
              color={isDirt ? '#5c4331' : isSnow ? '#cbd5e1' : isRaining ? '#94a3b8' : '#ffffff'}
              roughness={isRaining && !isDirt ? 0.16 : isSnow ? 0.36 : 0.88}
              metalness={isRaining && !isDirt ? 0.36 : 0.05}
              envMapIntensity={isRaining && !isDirt ? 1.8 : 0.75}
              polygonOffset
              polygonOffsetFactor={-(tier + 2)}
              polygonOffsetUnits={-(tier + 2) * 2}
            />
          </mesh>
        );
      })}

      {/* 2. ELEVATED FLYOVERS & BRIDGE DECKS (SMOOTH ZERO-LIP COLLIDERS + OUTER GUARDRAILS) */}
      {elevatedDeckBoxes.map((b) => (
        <RigidBody
          key={b.key}
          type="fixed"
          position={[b.cx, b.cy, b.cz]}
          rotation={[b.pitchX, b.rotY, 0, 'YXZ']}
          friction={0.95}
        >
          <CuboidCollider position={[0, -0.35, 0]} args={[b.width * 0.52, 0.35, b.len * 0.5]} />
          {/* Left & Right solid guardrails strictly outside drivable deck width */}
          <CuboidCollider
            position={[b.width * 0.5 + 0.55, 0.8, 0]}
            args={[0.35, 0.85, b.len * 0.48]}
            friction={0.02}
            restitution={0.1}
          />
          <CuboidCollider
            position={[-b.width * 0.5 - 0.55, 0.8, 0]}
            args={[0.35, 0.85, b.len * 0.48]}
            friction={0.02}
            restitution={0.1}
          />
          {/* Concrete deck visual box lowered 0.11m beneath collider top so it never z-fights with road ribbons */}
          <mesh position={[0, -0.46, 0]} receiveShadow castShadow>
            <boxGeometry args={[b.width + 0.6, 0.7, b.len]} />
            <meshStandardMaterial color="#475569" roughness={0.85} />
          </mesh>
          <mesh position={[b.width * 0.5 + 0.52, 0.75, 0]} castShadow>
            <boxGeometry args={[0.55, 1.05, b.len]} />
            <meshStandardMaterial color="#cbd5e1" roughness={0.65} />
          </mesh>
          <mesh position={[-b.width * 0.5 - 0.52, 0.75, 0]} castShadow>
            <boxGeometry args={[0.55, 1.05, b.len]} />
            <meshStandardMaterial color="#cbd5e1" roughness={0.65} />
          </mesh>
        </RigidBody>
      ))}

      {/* 3. ICONIC BRIDGES (TOWERS CLEAR OF LANES & PIERS STRICTLY BENEATH DECK UNDERSIDE) */}
      {BRIDGES.map((br) => {
        const cx = (br.start.x + br.end.x) * 0.5;
        const cz = (br.start.z + br.end.z) * 0.5;
        const spanHalfZ = Math.abs(br.end.z - br.start.z) * 0.5;
        const rampLen =
          br.style === 'suspension'
            ? 80
            : br.style === 'arch'
              ? 90
              : br.style === 'wood'
                ? 70
                : 90;
        const sampleDeckY = (localZ: number) => {
          const distFromEnd = spanHalfZ - Math.abs(localZ);
          const rampRatio = Math.min(1, Math.max(0, distFromEnd / rampLen));
          return br.start.y + (br.deckY - br.start.y) * rampRatio;
        };
        if (br.style === 'suspension') {
          return (
            <group key={br.id} position={[cx, 0, cz]}>
              {[-68, 68].map((tz, i) => (
                <group key={i} position={[0, 0, tz]}>
                  <RigidBody type="fixed" position={[-(br.width * 0.5 + 1.9), 24, 0]}>
                    <mesh castShadow>
                      <boxGeometry args={[2.2, 54, 2.2]} />
                      <meshStandardMaterial color="#dc2626" roughness={0.42} metalness={0.5} />
                    </mesh>
                  </RigidBody>
                  <RigidBody type="fixed" position={[br.width * 0.5 + 1.9, 24, 0]}>
                    <mesh castShadow>
                      <boxGeometry args={[2.2, 54, 2.2]} />
                      <meshStandardMaterial color="#dc2626" roughness={0.42} metalness={0.5} />
                    </mesh>
                  </RigidBody>
                  <mesh position={[0, 48, 0]} castShadow>
                    <boxGeometry args={[br.width + 5.6, 2.4, 2.2]} />
                    <meshStandardMaterial color="#dc2626" roughness={0.42} metalness={0.5} />
                  </mesh>
                </group>
              ))}
              {[-82, -36, 36, 82].map((pz, idx) => {
                const topY = sampleDeckY(pz) - 0.95;
                const bottomY = -7;
                const h = Math.max(2, topY - bottomY);
                return (
                  <RigidBody key={idx} type="fixed" position={[0, bottomY + h * 0.5, pz]}>
                    <mesh>
                      <boxGeometry args={[br.width * 0.72, h, 3.6]} />
                      <meshStandardMaterial color="#64748b" roughness={0.85} />
                    </mesh>
                  </RigidBody>
                );
              })}
            </group>
          );
        }

        if (br.style === 'arch') {
          return (
            <group key={br.id} position={[cx, br.deckY, cz]}>
              <RigidBody type="fixed" colliders={false}>
                <CuboidCollider position={[-(br.width * 0.5 + 1.6), 2, -62]} args={[1.1, 6, 2.2]} />
                <CuboidCollider position={[br.width * 0.5 + 1.6, 2, -62]} args={[1.1, 6, 2.2]} />
                <CuboidCollider position={[-(br.width * 0.5 + 1.6), 2, 62]} args={[1.1, 6, 2.2]} />
                <CuboidCollider position={[br.width * 0.5 + 1.6, 2, 62]} args={[1.1, 6, 2.2]} />
              </RigidBody>
              <mesh position={[-(br.width * 0.5 + 0.8), 4, 0]} rotation={[0, Math.PI / 2, 0]}>
                <torusGeometry args={[62, 1.3, 8, 28, Math.PI]} />
                <meshStandardMaterial color="#475569" roughness={0.4} metalness={0.75} />
              </mesh>
              <mesh position={[br.width * 0.5 + 0.8, 4, 0]} rotation={[0, Math.PI / 2, 0]}>
                <torusGeometry args={[62, 1.3, 8, 28, Math.PI]} />
                <meshStandardMaterial color="#475569" roughness={0.4} metalness={0.75} />
              </mesh>
            </group>
          );
        }

        return (
          <group key={br.id} position={[cx, 0, cz]}>
            {[-58, 0, 58].map((pz, i) => {
              const topY = sampleDeckY(pz) - 0.95;
              const bottomY = -7;
              const h = Math.max(2, topY - bottomY);
              return (
                <RigidBody key={i} type="fixed" position={[0, bottomY + h * 0.5, pz]}>
                  <mesh>
                    <boxGeometry args={[br.width * 0.65, h, 3.6]} />
                    <meshStandardMaterial
                      color={br.style === 'wood' ? '#78482a' : '#64748b'}
                      roughness={0.88}
                    />
                  </mesh>
                </RigidBody>
              );
            })}
          </group>
        );
      })}

      {/* 4. MOUNTAIN TUNNELS (Pitch-aligned to road grade, explicit wall/roof colliders only) */}
      {TUNNELS.map((tun) => {
        const cx = (tun.start.x + tun.end.x) * 0.5;
        const cy = (tun.start.y + tun.end.y) * 0.5;
        const cz = (tun.start.z + tun.end.z) * 0.5;
        const dx = tun.end.x - tun.start.x;
        const dy = tun.end.y - tun.start.y;
        const dz = tun.end.z - tun.start.z;
        const horizLen = Math.hypot(dx, dz);
        const len = Math.hypot(horizLen, dy);
        const rotY = Math.atan2(dx, dz);
        const pitchX = -Math.atan2(dy, horizLen);
        const rockColor = tun.biome === 'snow' ? '#cbd5e1' : '#3f464e';

        return (
          <RigidBody
            key={tun.id}
            type="fixed"
            colliders={false}
            position={[cx, cy, cz]}
            rotation={[pitchX, rotY, 0, 'YXZ']}
          >
            <CuboidCollider position={[-tun.width * 0.58, tun.height * 0.45, 0]} args={[2.25, tun.height * 0.5, len * 0.5]} />
            <CuboidCollider position={[tun.width * 0.58, tun.height * 0.45, 0]} args={[2.25, tun.height * 0.5, len * 0.5]} />
            <CuboidCollider position={[0, tun.height + 1.4, 0]} args={[tun.width * 0.725, 1.6, len * 0.5]} />
            <mesh position={[-tun.width * 0.58, tun.height * 0.45, 0]} castShadow receiveShadow>
              <boxGeometry args={[4.5, tun.height, len]} />
              <meshStandardMaterial color="#272d36" roughness={0.92} />
            </mesh>
            <mesh position={[tun.width * 0.58, tun.height * 0.45, 0]} castShadow receiveShadow>
              <boxGeometry args={[4.5, tun.height, len]} />
              <meshStandardMaterial color="#272d36" roughness={0.92} />
            </mesh>
            <mesh position={[0, tun.height + 1.4, 0]} castShadow receiveShadow>
              <boxGeometry args={[tun.width * 1.45, 3.2, len]} />
              <meshStandardMaterial color="#1e242c" roughness={0.88} />
            </mesh>
            <mesh position={[0, tun.height + 9, 0]} castShadow receiveShadow>
              <coneGeometry args={[tun.width * 1.7, 16, 7]} />
              <meshStandardMaterial color={rockColor} roughness={0.95} />
            </mesh>
            <mesh position={[0, tun.height - 0.3, 0]}>
              <boxGeometry args={[0.9, 0.25, len * 0.92]} />
              <meshBasicMaterial color="#fde68a" />
            </mesh>
          </RigidBody>
        );
      })}

      {/* 5. ANIMATED REALISTIC WATER SHADER */}
      <mesh geometry={riverGeo}>
        <shaderMaterial ref={waterMatRef} args={[waterShaderArgs]} />
      </mesh>
      {FOREST_LAKES.map((lake, idx) => (
        <mesh key={idx} position={[lake.x, lake.waterY, lake.z]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[lake.radius + 8, 32]} />
          <shaderMaterial args={[waterShaderArgs]} />
        </mesh>
      ))}
      <mesh position={[2850, -0.05, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[2400, 5800]} />
        <shaderMaterial args={[waterShaderArgs]} />
      </mesh>

      {/* 6. TRAFFIC SIGNAL GANTRIES WITH REAL PHYSICAL POLES + ZEBRA CROSSWALKS */}
      <group ref={trafficSignalGroupRef}>
        {CITY_SIGNAL_INTERSECTIONS.map((inter) => (
          <group key={inter.id} position={[inter.x, 2.0, inter.z]}>
            {/* Multi-bar 4-Way Zebra Crosswalk */}
            {[-12, 12].map((off, ci) =>
              [-5, -2.5, 0, 2.5, 5].map((stripeX, si) => (
                <mesh
                  key={`ns-${ci}-${si}`}
                  position={[stripeX, 0.25, off]}
                  rotation={[-Math.PI / 2, 0, 0]}
                  renderOrder={30}
                >
                  <planeGeometry args={[1.1, 2.6]} />
                  <meshStandardMaterial
                    color="#e2e8f0"
                    roughness={0.85}
                    polygonOffset
                    polygonOffsetFactor={-30}
                    polygonOffsetUnits={-12}
                  />
                </mesh>
              ))
            )}
            {[-12, 12].map((off, ci) =>
              [-5, -2.5, 0, 2.5, 5].map((stripeZ, si) => (
                <mesh
                  key={`ew-${ci}-${si}`}
                  position={[off, 0.25, stripeZ]}
                  rotation={[-Math.PI / 2, 0, 0]}
                  renderOrder={30}
                >
                  <planeGeometry args={[2.6, 1.1]} />
                  <meshStandardMaterial
                    color="#e2e8f0"
                    roughness={0.85}
                    polygonOffset
                    polygonOffsetFactor={-30}
                    polygonOffsetUnits={-12}
                  />
                </mesh>
              ))
            )}
            {/* Corner Red Phone Booth & Bus Shelter Glass Bench cleanly on Sidewalks */}
            <mesh position={[-17.2, 1.35, -17.2]} castShadow>
              <boxGeometry args={[1.1, 2.7, 1.1]} />
              <meshStandardMaterial color="#dc2626" roughness={0.45} />
            </mesh>
            <mesh position={[-17.2, 1.4, 17.4]} castShadow>
              <boxGeometry args={[3.4, 2.6, 1.5]} />
              <meshStandardMaterial color="#38bdf8" transparent opacity={0.38} roughness={0.15} />
            </mesh>
            <mesh position={[-17.2, 2.75, 17.4]} castShadow>
              <boxGeometry args={[3.8, 0.22, 1.9]} />
              <meshStandardMaterial color="#334155" roughness={0.6} />
            </mesh>
            {/* Physical Steel Signal Pole firmly behind Curb */}
            <RigidBody type="fixed" position={[13.8, 4.2, 13.8]}>
              <mesh castShadow>
                <cylinderGeometry args={[0.2, 0.26, 8.4, 10]} />
                <meshStandardMaterial color="#1f2937" metalness={0.75} roughness={0.35} />
              </mesh>
            </RigidBody>
            {/* Mast Arm & Signal Head */}
            <mesh position={[11.2, 7.8, 13.8]} rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.1, 0.12, 5.4, 8]} />
              <meshStandardMaterial color="#1f2937" metalness={0.75} roughness={0.35} />
            </mesh>
            <mesh position={[10.8, 7.45, 13.8]}>
              <boxGeometry args={[3.4, 0.65, 0.55]} />
              <meshStandardMaterial color="#0f172a" roughness={0.6} />
            </mesh>
            <mesh name="ns_lamp" position={[9.8, 7.1, 13.8]}>
              <sphereGeometry args={[0.35, 10, 10]} />
              <meshBasicMaterial color="#16a34a" />
            </mesh>
            <mesh name="ew_lamp" position={[11.8, 7.1, 13.8]}>
              <sphereGeometry args={[0.35, 10, 10]} />
              <meshBasicMaterial color="#dc2626" />
            </mesh>
          </group>
        ))}
      </group>

      {/* PHYSICAL STREET LIGHT POLES + CANTILEVER ARMS + BULBS (Chunk-Culled Colliders) */}
      <RigidBody type="fixed" colliders={false}>
        {activeStreetLampColliders.map((l, idx) => (
          <CuboidCollider key={`lamp-col-${idx}`} position={[l.x, l.y + 3.8, l.z]} args={[0.26, 3.8, 0.26]} />
        ))}
      </RigidBody>
      <instancedMesh ref={streetLampPostRef} args={[undefined, undefined, streetLampPositions.length]} castShadow>
        <cylinderGeometry args={[0.12, 0.19, 7.6, 8]} />
        <meshStandardMaterial color="#272c35" metalness={0.78} roughness={0.32} />
      </instancedMesh>
      <instancedMesh ref={streetLampArmRef} args={[undefined, undefined, streetLampPositions.length]}>
        <boxGeometry args={[0.12, 0.14, 1.9]} />
        <meshStandardMaterial color="#272c35" metalness={0.78} roughness={0.32} />
      </instancedMesh>
      <instancedMesh ref={streetLampBulbRef} args={[undefined, undefined, streetLampPositions.length]}>
        <boxGeometry args={[0.36, 0.14, 0.6]} />
        <meshBasicMaterial color="#fde68a" />
      </instancedMesh>

      {/* Highway Overhead Directional Gantry Signs (wide clearance outside 22m boulevards) */}
      {[
        { x: 0, z: -200, rotY: 0 },
        { x: -200, z: 0, rotY: Math.PI / 2 },
        { x: 200, z: 0, rotY: Math.PI / 2 },
      ].map((g, idx) => (
        <group key={`gantry-${idx}`} position={[g.x, 2, g.z]} rotation={[0, g.rotY, 0]}>
          <RigidBody type="fixed" position={[-14.5, 4.5, 0]}>
            <mesh castShadow>
              <cylinderGeometry args={[0.25, 0.3, 9, 8]} />
              <meshStandardMaterial color="#475569" metalness={0.7} roughness={0.4} />
            </mesh>
          </RigidBody>
          <RigidBody type="fixed" position={[14.5, 4.5, 0]}>
            <mesh castShadow>
              <cylinderGeometry args={[0.25, 0.3, 9, 8]} />
              <meshStandardMaterial color="#475569" metalness={0.7} roughness={0.4} />
            </mesh>
          </RigidBody>
          <mesh position={[0, 8.6, 0]}>
            <boxGeometry args={[29.6, 0.45, 0.45]} />
            <meshStandardMaterial color="#475569" metalness={0.7} roughness={0.4} />
          </mesh>
          <mesh position={[0, 8.2, 0.3]}>
            <boxGeometry args={[12, 2.2, 0.15]} />
            <meshStandardMaterial color="#15803d" roughness={0.45} />
          </mesh>
        </group>
      ))}

      {/* Downtown Shopping Parking Plaza with Parked Cars */}
      <group position={[210, 2.08, 70]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={18} receiveShadow>
          <planeGeometry args={[52, 52]} />
          <meshStandardMaterial
            map={sidewalkTex}
            color="#374151"
            roughness={0.88}
            polygonOffset
            polygonOffsetFactor={-18}
            polygonOffsetUnits={-8}
          />
        </mesh>
        {[-16, -6, 6, 16].map((px, i) => (
          <mesh key={i} position={[px, 0.06, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={28}>
            <planeGeometry args={[0.3, 22]} />
            <meshBasicMaterial color="#ca8a04" polygonOffset polygonOffsetFactor={-28} polygonOffsetUnits={-10} />
          </mesh>
        ))}
        {/* Parked Static Cars in Shopping Lot */}
        {[
          { x: -11, z: -6, color: '#334155' },
          { x: 1, z: -6, color: '#cbd5e1' },
          { x: 11, z: 6, color: '#7f1d1d' },
        ].map((pc, pi) => (
          <RigidBody key={pi} type="fixed" position={[pc.x, 0.65, pc.z]}>
            <mesh castShadow>
              <boxGeometry args={[1.9, 0.85, 4.3]} />
              <meshPhysicalMaterial color={pc.color} roughness={0.25} metalness={0.65} clearcoat={0.8} />
            </mesh>
            <mesh position={[0, 0.55, -0.2]}>
              <boxGeometry args={[1.6, 0.45, 2.1]} />
              <meshStandardMaterial color="#0f172a" roughness={0.1} metalness={0.9} />
            </mesh>
          </RigidBody>
        ))}
      </group>

      {/* REALISTIC MULTI-TIER URBAN BUILDINGS (No Cartoon Neon Slabs) */}
      {buildings.map((b, idx) => {
        const facadeMap = b.style === 2 ? brickTex : b.style === 1 ? windowTex1 : windowTex0;
        return (
          <RigidBody key={idx} type="fixed" position={[b.x, 2, b.z]}>
            {/* Crisp Bright Sidewalk Pad & Curb */}
            <mesh position={[0, 0.14, 0]} receiveShadow>
              <boxGeometry args={[b.w + 9.5, 0.28, b.d + 9.5]} />
              <meshStandardMaterial map={sidewalkTex} color="#e2e8f0" roughness={0.86} />
            </mesh>
            {/* Lush Green Curb Hedge Strip */}
            <mesh position={[0, 0.34, b.d * 0.5 + 3.2]}>
              <boxGeometry args={[b.w * 0.72, 0.45, 0.9]} />
              <meshStandardMaterial color="#22c55e" roughness={0.9} />
            </mesh>
            {/* Ground Storefront / Lobby Base with Glazed Windows (No Plain Beige Blocks!) */}
            <mesh position={[0, 3.9, 0]} castShadow receiveShadow>
              <boxGeometry args={[b.w + 2.4, 7.2, b.d + 2.4]} />
              <meshStandardMaterial
                color={b.podiumTint}
                map={b.style === 2 ? brickTex : windowTex1}
                emissiveMap={isNight ? windowTex1 : null}
                emissive={isNight ? '#fde68a' : '#000000'}
                emissiveIntensity={isNight ? 0.45 : 0}
                roughness={0.42}
                metalness={0.28}
              />
            </mesh>
            {/* Colorful Stylized Architectural Tower */}
            <mesh position={[0, b.h * 0.5 + 3.5, 0]} castShadow receiveShadow>
              <boxGeometry args={[b.w, b.h - 7, b.d]} />
              <meshStandardMaterial
                color={b.towerTint}
                map={facadeMap}
                emissiveMap={isNight && b.style !== 2 ? facadeMap : null}
                emissive={isNight && b.style !== 2 ? '#fde68a' : '#000000'}
                emissiveIntensity={isNight ? 0.65 : 0}
                roughness={b.style === 2 ? 0.75 : 0.28}
                metalness={b.style === 2 ? 0.08 : 0.45}
                envMapIntensity={b.style === 2 ? 0.45 : 1.15}
              />
            </mesh>
            {/* Stepped Mechanical Penthouse + Rooftop HVAC Units */}
            <mesh position={[0, b.h + 2.2, 0]} castShadow>
              <boxGeometry args={[b.w * 0.62, 5.2, b.d * 0.62]} />
              <meshStandardMaterial color="#64748b" roughness={0.68} metalness={0.35} />
            </mesh>
            <mesh position={[b.w * 0.18, b.h + 5.2, 0]} castShadow>
              <boxGeometry args={[2.8, 1.4, 2.8]} />
              <meshStandardMaterial color="#94a3b8" roughness={0.55} metalness={0.45} />
            </mesh>
            {b.hasSpire && (
              <mesh position={[0, b.h + 11, 0]}>
                <cylinderGeometry args={[0.12, 0.38, 14, 8]} />
                <meshStandardMaterial color="#cbd5e1" metalness={0.85} roughness={0.3} />
              </mesh>
            )}
          </RigidBody>
        );
      })}

      {/* 6B. VIBRANT ORIGINAL CITY DISTRICTS: CIVIC DOME & HOSPITAL, MALL, MARKET, COLONIES, PUBLIC PARK & AMUSEMENT PARK */}

      {/* 1) Civic Dome & Metro Hospital Helipad (-210, -210) */}
      <group position={[-210, 2, -210]}>
        <mesh position={[0, 0.12, 0]} receiveShadow>
          <boxGeometry args={[76, 0.24, 76]} />
          <meshStandardMaterial color="#e2e8f0" roughness={0.85} />
        </mesh>
        {/* Neoclassical Columned Civic Dome Building */}
        <RigidBody type="fixed" position={[-14, 0, 8]}>
          <mesh position={[0, 6, 0]} castShadow receiveShadow>
            <boxGeometry args={[22, 12, 18]} />
            <meshStandardMaterial color="#f8fafc" roughness={0.65} />
          </mesh>
          <mesh position={[0, 13.5, 0]} castShadow>
            <boxGeometry args={[24, 2.8, 20]} />
            <meshStandardMaterial color="#ea580c" roughness={0.7} />
          </mesh>
          <mesh position={[0, 18, 0]} castShadow>
            <sphereGeometry args={[7.5, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
            <meshStandardMaterial color="#f97316" roughness={0.45} metalness={0.2} />
          </mesh>
          {[-8, -3, 3, 8].map((cx, ci) => (
            <mesh key={ci} position={[cx, 6, 9.6]} castShadow>
              <cylinderGeometry args={[0.7, 0.8, 12, 10]} />
              <meshStandardMaterial color="#f1f5f9" roughness={0.5} />
            </mesh>
          ))}
        </RigidBody>
        {/* White & Red Metro Hospital w/ Helipad 'H' */}
        <RigidBody type="fixed" position={[18, 0, -10]}>
          <mesh position={[0, 7, 0]} castShadow receiveShadow>
            <boxGeometry args={[24, 14, 24]} />
            <meshStandardMaterial color="#f8fafc" roughness={0.62} />
          </mesh>
          <mesh position={[0, 13.5, 0]}>
            <boxGeometry args={[25, 1.4, 25]} />
            <meshStandardMaterial color="#dc2626" roughness={0.55} />
          </mesh>
          <mesh position={[0, 14.3, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <circleGeometry args={[7, 16]} />
            <meshBasicMaterial color="#1e293b" />
          </mesh>
          <mesh position={[0, 14.35, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[5.8, 6.6, 16]} />
            <meshBasicMaterial color="#facc15" />
          </mesh>
        </RigidBody>
      </group>

      {/* 2) Grand Central Shopping Mall (210, 70) */}
      <group position={[210, 2, 70]}>
        <mesh position={[0, 0.12, 0]} receiveShadow>
          <boxGeometry args={[76, 0.24, 70]} />
          <meshStandardMaterial color="#e2e8f0" roughness={0.85} />
        </mesh>
        <RigidBody type="fixed" position={[0, 0, 0]}>
          <mesh position={[0, 7.5, 0]} castShadow receiveShadow>
            <boxGeometry args={[48, 15, 36]} />
            <meshStandardMaterial color="#f1f5f9" roughness={0.48} metalness={0.22} />
          </mesh>
          <mesh position={[0, 16.5, 0]} castShadow>
            <cylinderGeometry args={[12, 16, 4.5, 16]} />
            <meshPhysicalMaterial color="#38bdf8" roughness={0.1} metalness={0.3} clearcoat={1} />
          </mesh>
          <mesh position={[0, 11.2, 18.2]}>
            <boxGeometry args={[26, 2.6, 0.6]} />
            <meshStandardMaterial color="#0f172a" emissive="#06b6d4" emissiveIntensity={1.1} />
          </mesh>
          <mesh position={[0, 4.2, 18.3]} rotation={[0.2, 0, 0]}>
            <boxGeometry args={[18, 0.4, 4.2]} />
            <meshStandardMaterial color="#ec4899" roughness={0.5} />
          </mesh>
        </RigidBody>
      </group>

      {/* 3) Horizon Street Market & Cafe Umbrellas (70, 210) */}
      <group position={[70, 2, 210]}>
        <mesh position={[0, 0.12, 0]} receiveShadow>
          <boxGeometry args={[68, 0.24, 68]} />
          <meshStandardMaterial color="#cbd5e1" roughness={0.85} />
        </mesh>
        {[
          { x: -16, z: -12, body: '#fef08a', roof: '#dc2626' },
          { x: 16, z: -12, body: '#bae6fd', roof: '#0284c7' },
          { x: -16, z: 14, body: '#fbcfe8', roof: '#be185d' },
          { x: 16, z: 14, body: '#bbf7d0', roof: '#15803d' },
        ].map((st, si) => (
          <RigidBody key={si} type="fixed" position={[st.x, 0, st.z]}>
            <mesh position={[0, 3.2, 0]} castShadow receiveShadow>
              <boxGeometry args={[16, 6.4, 12]} />
              <meshStandardMaterial color={st.body} roughness={0.75} />
            </mesh>
            <mesh position={[0, 5.2, 6.8]} rotation={[0.25, 0, 0]}>
              <boxGeometry args={[14, 0.35, 2.8]} />
              <meshStandardMaterial color={st.roof} roughness={0.65} />
            </mesh>
          </RigidBody>
        ))}
        {/* Outdoor Red/White Cafe Parasols */}
        {[-6, 0, 6].map((ux, ui) => (
          <group key={ui} position={[ux, 0, 2]}>
            <mesh position={[0, 1.5, 0]}>
              <cylinderGeometry args={[0.12, 0.12, 3, 6]} />
              <meshStandardMaterial color="#334155" />
            </mesh>
            <mesh position={[0, 3.1, 0]} castShadow>
              <coneGeometry args={[2.1, 1.1, 8]} />
              <meshStandardMaterial color={ui % 2 === 0 ? '#ef4444' : '#f8fafc'} roughness={0.65} />
            </mesh>
          </group>
        ))}
      </group>

      {/* 4) Verdant Central Public Park & Fountain (210, -210) */}
      <group position={[210, 2, -210]}>
        <mesh position={[0, 0.12, 0]} receiveShadow>
          <boxGeometry args={[86, 0.24, 86]} />
          <meshStandardMaterial color="#22c55e" roughness={0.92} />
        </mesh>
        <mesh position={[0, 0.26, 0]} receiveShadow>
          <boxGeometry args={[82, 0.08, 8]} />
          <meshStandardMaterial color="#e2e8f0" roughness={0.85} />
        </mesh>
        <mesh position={[0, 0.26, 0]} receiveShadow>
          <boxGeometry args={[8, 0.08, 82]} />
          <meshStandardMaterial color="#e2e8f0" roughness={0.85} />
        </mesh>
        {/* Central Turquoise Fountain */}
        <RigidBody type="fixed" position={[0, 0, 0]}>
          <mesh position={[0, 0.8, 0]} castShadow>
            <cylinderGeometry args={[7.2, 7.6, 1.6, 20]} />
            <meshStandardMaterial color="#f1f5f9" roughness={0.6} />
          </mesh>
          <mesh position={[0, 1.5, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <circleGeometry args={[6.4, 20]} />
            <meshBasicMaterial color="#38bdf8" />
          </mesh>
          <mesh position={[0, 3.4, 0]}>
            <cylinderGeometry args={[0.8, 1.8, 3.8, 12]} />
            <meshStandardMaterial color="#bae6fd" transparent opacity={0.78} />
          </mesh>
        </RigidBody>
        {/* Colorful Stylized Park Trees */}
        {[
          [-26, -26, '#22c55e'],
          [26, -26, '#84cc16'],
          [-26, 26, '#f472b6'],
          [26, 26, '#22c55e'],
          [-16, -28, '#4ade80'],
          [16, 28, '#a3e635'],
        ].map(([tx, tz, col], ti) => (
          <group key={ti} position={[tx as number, 0.2, tz as number]}>
            <mesh position={[0, 2.2, 0]} castShadow>
              <cylinderGeometry args={[0.45, 0.65, 4.4, 7]} />
              <meshStandardMaterial color="#78350f" roughness={0.95} />
            </mesh>
            <mesh position={[0, 6.2, 0]} castShadow>
              <dodecahedronGeometry args={[3.4, 1]} />
              <meshStandardMaterial color={col as string} roughness={0.85} />
            </mesh>
          </group>
        ))}
      </group>

      {/* 5) Sunrise Residential Colony (-210, 210) */}
      <group position={[-210, 2, 210]}>
        <mesh position={[0, 0.12, 0]} receiveShadow>
          <boxGeometry args={[86, 0.24, 86]} />
          <meshStandardMaterial color="#4ade80" roughness={0.92} />
        </mesh>
        <mesh position={[0, 0.25, 0]} receiveShadow>
          <boxGeometry args={[82, 0.08, 7]} />
          <meshStandardMaterial color="#64748b" roughness={0.85} />
        </mesh>
        {[
          { x: -24, z: -22, wall: '#fef3c7', roof: '#dc2626' },
          { x: 0, z: -22, wall: '#e0f2fe', roof: '#2563eb' },
          { x: 24, z: -22, wall: '#fce7f3', roof: '#9333ea' },
          { x: -24, z: 22, wall: '#dcfce7', roof: '#15803d' },
          { x: 0, z: 22, wall: '#f8fafc', roof: '#ea580c' },
          { x: 24, z: 22, wall: '#ffedd5', roof: '#b45309' },
        ].map((villa, vi) => (
          <RigidBody key={vi} type="fixed" position={[villa.x, 0, villa.z]}>
            <mesh position={[0, 3.0, 0]} castShadow receiveShadow>
              <boxGeometry args={[12, 6, 11]} />
              <meshStandardMaterial color={villa.wall} roughness={0.82} />
            </mesh>
            <mesh position={[0, 7.6, 0]} rotation={[0, Math.PI / 4, 0]} castShadow>
              <coneGeometry args={[9.5, 3.6, 4]} />
              <meshStandardMaterial color={villa.roof} roughness={0.78} />
            </mesh>
            {/* White Picket Yard Border */}
            <mesh position={[0, 0.75, 7.8]}>
              <boxGeometry args={[14, 1.1, 0.3]} />
              <meshStandardMaterial color="#f8fafc" roughness={0.7} />
            </mesh>
          </RigidBody>
        ))}
      </group>

      {/* 6) Skyline Amusement Park w/ Animated Ferris Wheel & Carousel (520, 210) */}
      <group position={[520, 2, 210]}>
        <mesh position={[0, 0.12, 0]} receiveShadow>
          <boxGeometry args={[98, 0.24, 98]} />
          <meshStandardMaterial color="#fef08a" roughness={0.86} />
        </mesh>
        {/* Ferris Wheel Support A-Frame */}
        <RigidBody type="fixed" position={[12, 0, -10]}>
          <mesh position={[-5, 13, 0]} rotation={[0, 0, -0.22]} castShadow>
            <cylinderGeometry args={[0.6, 0.9, 28, 8]} />
            <meshStandardMaterial color="#e11d48" metalness={0.5} roughness={0.4} />
          </mesh>
          <mesh position={[5, 13, 0]} rotation={[0, 0, 0.22]} castShadow>
            <cylinderGeometry args={[0.6, 0.9, 28, 8]} />
            <meshStandardMaterial color="#e11d48" metalness={0.5} roughness={0.4} />
          </mesh>
        </RigidBody>
        {/* Spinning Ferris Wheel Rim & Colorful Gondolas */}
        <group ref={ferrisWheelRef} position={[12, 25, -10]}>
          <mesh>
            <torusGeometry args={[19, 0.75, 10, 28]} />
            <meshStandardMaterial color="#06b6d4" emissive="#0891b2" emissiveIntensity={0.4} />
          </mesh>
          <mesh>
            <torusGeometry args={[12, 0.4, 8, 20]} />
            <meshStandardMaterial color="#f59e0b" />
          </mesh>
          {Array.from({ length: 12 }).map((_, gi) => {
            const ang = (gi / 12) * Math.PI * 2;
            const gx = Math.cos(ang) * 19;
            const gy = Math.sin(ang) * 19;
            const cols = ['#ef4444', '#facc15', '#22c55e', '#3b82f6', '#ec4899', '#a855f7'];
            return (
              <mesh key={gi} position={[gx, gy, 0]} castShadow>
                <boxGeometry args={[2.6, 2.8, 2.6]} />
                <meshStandardMaterial color={cols[gi % cols.length]} roughness={0.45} />
              </mesh>
            );
          })}
        </group>
        {/* Spinning Carnival Carousel Pavilion */}
        <group ref={carouselRef} position={[-22, 0, 14]}>
          <mesh position={[0, 0.6, 0]} receiveShadow>
            <cylinderGeometry args={[10, 10.5, 1.2, 16]} />
            <meshStandardMaterial color="#ec4899" roughness={0.6} />
          </mesh>
          <mesh position={[0, 4.2, 0]}>
            <cylinderGeometry args={[0.9, 1.1, 7, 10]} />
            <meshStandardMaterial color="#facc15" metalness={0.5} />
          </mesh>
          <mesh position={[0, 9.2, 0]} castShadow>
            <coneGeometry args={[11.2, 4.2, 12]} />
            <meshStandardMaterial color="#8b5cf6" roughness={0.55} />
          </mesh>
        </group>
        {/* Thrill Drop Tower & Neon Roller-Coaster Arch */}
        <RigidBody type="fixed" position={[-18, 0, -24]}>
          <mesh position={[0, 17, 0]} castShadow>
            <boxGeometry args={[3.2, 34, 3.2]} />
            <meshStandardMaterial color="#f59e0b" roughness={0.4} metalness={0.4} />
          </mesh>
          <mesh position={[0, 34.5, 0]}>
            <sphereGeometry args={[2.6, 12, 12]} />
            <meshBasicMaterial color="#06b6d4" />
          </mesh>
        </RigidBody>
        <mesh position={[20, 0, 20]} rotation={[0, Math.PI / 4, 0]}>
          <torusGeometry args={[14, 0.85, 8, 22, Math.PI]} />
          <meshStandardMaterial color="#ef4444" roughness={0.4} />
        </mesh>
      </group>

      {/* Vibrant Cherry Blossom & Deciduous Urban Street Trees */}
      {urbanBlossomTrees.map((ut, idx) => (
        <group key={`ubt-${idx}`} position={[ut.x, ut.y, ut.z]} scale={ut.scale}>
          <mesh position={[0, 2.1, 0]} castShadow>
            <cylinderGeometry args={[0.38, 0.56, 4.2, 7]} />
            <meshStandardMaterial color="#78350f" roughness={0.95} />
          </mesh>
          <mesh position={[0, 5.4, 0]} castShadow>
            <dodecahedronGeometry args={[3.1, 1]} />
            <meshStandardMaterial color={ut.color} roughness={0.82} />
          </mesh>
        </group>
      ))}

      {/* 7) Dedicated Stunt Parks, Paved Launch Runways & Glowing Sky Stunt Rings */}
      {STUNT_RAMPS.map((rmp) => {
        const pitch = Math.atan2(rmp.height, rmp.length);
        const hyp = Math.hypot(rmp.length, rmp.height);
        const baseTerrainY = getTerrainHeight(rmp.x, rmp.z);
        return (
          <group key={rmp.id} position={[rmp.x, baseTerrainY, rmp.z]} rotation={[0, rmp.rotY, 0]}>
            {/* Flat Paved Approach Runway leading cleanly up to Ramp Entry */}
            <mesh position={[0, 0.21, -rmp.runwayLength * 0.5 - rmp.length * 0.42]} receiveShadow>
              <boxGeometry args={[rmp.width + 2.5, 0.16, rmp.runwayLength]} />
              <meshStandardMaterial color="#1e293b" roughness={0.82} />
            </mesh>
            {/* Runway Yellow Edge Markings + Illuminated Center Launch Boost Chevrons */}
            {[-1, 1].map((sx) => (
              <mesh
                key={sx}
                position={[sx * (rmp.width * 0.5 + 0.6), 0.31, -rmp.runwayLength * 0.5 - rmp.length * 0.42]}
                rotation={[-Math.PI / 2, 0, 0]}
                renderOrder={30}
              >
                <planeGeometry args={[0.45, rmp.runwayLength - 2]} />
                <meshBasicMaterial color="#facc15" polygonOffset polygonOffsetFactor={-30} polygonOffsetUnits={-12} />
              </mesh>
            ))}
            {[0.25, 0.5, 0.78].map((frac, fi) => (
              <mesh
                key={fi}
                position={[0, 0.32, -rmp.runwayLength * frac - rmp.length * 0.42]}
                rotation={[-Math.PI / 2, 0, 0]}
                renderOrder={31}
              >
                <planeGeometry args={[rmp.width * 0.42, 4.2]} />
                <meshBasicMaterial color={rmp.color} polygonOffset polygonOffsetFactor={-32} polygonOffsetUnits={-12} />
              </mesh>
            ))}

            {/* Flush Wedge Ramp Collider (starts seamlessly on top of runway!) */}
            <RigidBody
              type="fixed"
              position={[0, rmp.height * 0.42, 0]}
              rotation={[-pitch, 0, 0]}
              friction={0.95}
            >
              <CuboidCollider position={[0, -0.35, 0]} args={[rmp.width * 0.5, 0.35, hyp * 0.5]} />
              <mesh castShadow receiveShadow>
                <boxGeometry args={[rmp.width, 0.42, hyp]} />
                <meshStandardMaterial
                  color={rmp.color}
                  emissive={rmp.color}
                  emissiveIntensity={0.45}
                  roughness={0.42}
                />
              </mesh>
              <mesh position={[0, 0.23, 0]}>
                <boxGeometry args={[rmp.width * 0.35, 0.05, hyp * 0.9]} />
                <meshBasicMaterial color="#fef08a" />
              </mesh>
            </RigidBody>

            {/* Glowing Golden Aerial Stunt Bonus Ring at Peak Arc */}
            <mesh position={[0, rmp.height + 5.2, rmp.length * 0.95]}>
              <torusGeometry args={[4.4, 0.36, 10, 28]} />
              <meshStandardMaterial color="#facc15" emissive="#f59e0b" emissiveIntensity={1.6} />
            </mesh>
          </group>
        );
      })}

      {/* Pacific Airstrip Control Tower */}
      <group position={[1162, getTerrainHeight(1162, 480), 480]}>
        <RigidBody type="fixed" position={[0, 13, 0]}>
          <mesh castShadow receiveShadow>
            <cylinderGeometry args={[3.2, 4.8, 26, 10]} />
            <meshStandardMaterial color="#e2e8f0" roughness={0.65} />
          </mesh>
          <mesh position={[0, 15, 0]} castShadow>
            <cylinderGeometry args={[7.2, 5.4, 4.5, 10]} />
            <meshPhysicalMaterial color="#38bdf8" roughness={0.1} metalness={0.35} clearcoat={1} />
          </mesh>
          <mesh position={[0, 18.2, 0]} castShadow>
            <coneGeometry args={[8, 2.6, 10]} />
            <meshStandardMaterial color="#ef4444" roughness={0.5} />
          </mesh>
        </RigidBody>
      </group>

      {/* Roadside Animated-Shutter Service Garages (Flush beside Highways for Easy Repair & Modify) */}
      {WORLD_LANDMARKS.filter((lm) => lm.kind === 'garage').map((gLm) => (
        <AnimatedServiceGarage key={gLm.id} landmark={gLm} />
      ))}

      {/* 7. INDUSTRIAL FACTORIES (PITCHED ROOFS, VENTS), STORAGE TANKS, PIPELINES & POWER PYLONS */}
      {industrialStructures.map((ind, idx) => (
        <RigidBody key={idx} type="fixed" position={[ind.x, 2 + ind.h * 0.5, ind.z]}>
          <mesh castShadow receiveShadow>
            <boxGeometry args={[ind.w, ind.h, ind.d]} />
            <meshStandardMaterial map={brickTex} color="#525866" roughness={0.82} metalness={0.22} />
          </mesh>
          {/* Pitched Factory Roof & Ridge Clerestory Monitor Vent (Reference Image #2) */}
          <mesh position={[0, ind.h * 0.5 + 1.8, 0]} castShadow>
            <boxGeometry args={[ind.w + 1.4, 3.6, ind.d * 0.72]} />
            <meshStandardMaterial color="#6b3428" roughness={0.78} metalness={0.35} />
          </mesh>
          <mesh position={[0, ind.h * 0.5 + 4.2, 0]} castShadow>
            <boxGeometry args={[ind.w * 0.7, 1.8, ind.d * 0.28]} />
            <meshStandardMaterial color="#4b5563" roughness={0.75} metalness={0.4} />
          </mesh>
          <mesh position={[ind.w * 0.32, ind.h * 0.5 + 11, -ind.d * 0.25]} castShadow>
            <cylinderGeometry args={[1.4, 2.0, 22, 12]} />
            <meshStandardMaterial color="#272c35" roughness={0.85} />
          </mesh>
        </RigidBody>
      ))}

      {/* Horizontal Cylindrical Storage Tanks & Overhead Industrial Pipe Rack (Reference Image #2) */}
      {[
        { x: -692, z: 72 },
        { x: -692, z: 96 },
        { x: -692, z: 120 },
        { x: -855, z: -115 },
        { x: -855, z: -92 },
      ].map((t, idx) => {
        const ty = getTerrainHeight(t.x, t.z);
        return (
          <RigidBody key={`tank-${idx}`} type="fixed" position={[t.x, ty + 4.4, t.z]}>
            <mesh castShadow receiveShadow rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[4.2, 4.2, 15, 18]} />
              <meshStandardMaterial color="#cbd5e1" roughness={0.38} metalness={0.62} />
            </mesh>
            <mesh position={[-4.5, -3.2, 0]}>
              <boxGeometry args={[1.4, 2.6, 7.6]} />
              <meshStandardMaterial color="#475569" roughness={0.9} />
            </mesh>
            <mesh position={[4.5, -3.2, 0]}>
              <boxGeometry args={[1.4, 2.6, 7.6]} />
              <meshStandardMaterial color="#475569" roughness={0.9} />
            </mesh>
          </RigidBody>
        );
      })}

      {/* Overhead Industrial Pipeline Bridge inside Factory Courtyard (clear of ALL roads!) */}
      <group position={[-895, getTerrainHeight(-895, -80), -80]}>
        <RigidBody type="fixed" position={[-12, 3.8, 0]}>
          <mesh castShadow>
            <cylinderGeometry args={[0.32, 0.35, 7.6, 8]} />
            <meshStandardMaterial color="#475569" metalness={0.7} roughness={0.4} />
          </mesh>
        </RigidBody>
        <RigidBody type="fixed" position={[12, 3.8, 0]}>
          <mesh castShadow>
            <cylinderGeometry args={[0.32, 0.35, 7.6, 8]} />
            <meshStandardMaterial color="#475569" metalness={0.7} roughness={0.4} />
          </mesh>
        </RigidBody>
        <mesh position={[0, 7.2, -0.35]} rotation={[0, 0, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[0.38, 0.38, 28, 12]} />
          <meshStandardMaterial color="#94a3b8" metalness={0.68} roughness={0.36} />
        </mesh>
        <mesh position={[0, 7.2, 0.45]} rotation={[0, 0, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[0.28, 0.28, 28, 12]} />
          <meshStandardMaterial color="#64748b" metalness={0.68} roughness={0.36} />
        </mesh>
      </group>

      {/* High-Voltage Steel Lattice Electrical Power Pylons (Reference Image #2) */}
      {powerPylons.map((p, idx) => (
        <RigidBody
          key={`pylon-${idx}`}
          type="fixed"
          position={[p.x, p.y, p.z]}
          rotation={[0, p.rotY, 0]}
          colliders={false}
        >
          <CuboidCollider position={[0, 4, 0]} args={[2.2, 4, 2.2]} />
          {[
            [-1.8, -1.8, 0.14, -0.14],
            [1.8, -1.8, -0.14, -0.14],
            [-1.8, 1.8, 0.14, 0.14],
            [1.8, 1.8, -0.14, 0.14],
          ].map(([lx, lz, rz, rx], li) => (
            <mesh key={li} position={[lx * 0.55, 16, lz * 0.55]} rotation={[rx * 0.5, 0, rz * 0.5]}>
              <boxGeometry args={[0.28, 32, 0.28]} />
              <meshStandardMaterial color="#334155" metalness={0.72} roughness={0.42} />
            </mesh>
          ))}
          {[15, 22, 28].map((armY, ai) => (
            <mesh key={ai} position={[0, armY, 0]}>
              <boxGeometry args={[10 - ai * 1.5, 0.35, 0.55]} />
              <meshStandardMaterial color="#334155" metalness={0.72} roughness={0.42} />
            </mesh>
          ))}
          <mesh position={[0, 33.5, 0]}>
            <coneGeometry args={[0.9, 4.2, 4]} />
            <meshStandardMaterial color="#475569" metalness={0.7} roughness={0.45} />
          </mesh>
        </RigidBody>
      ))}

      {/* Concrete Jersey Highway Barriers */}
      {jerseyBarriers.map((b, idx) => (
        <RigidBody key={`jb-${idx}`} type="fixed" position={[b.x, b.y + 0.55, b.z]} rotation={[0, b.rotY, 0]}>
          <mesh castShadow receiveShadow>
            <boxGeometry args={[0.75, 1.1, 7.6]} />
            <meshStandardMaterial color="#9ca3af" roughness={0.9} metalness={0.04} />
          </mesh>
        </RigidBody>
      ))}

      {/* Commercial Retail Shops & Strip Plazas */}
      {retailShops.map((shop, idx) => {
        const sy = getTerrainHeight(shop.x, shop.z);
        return (
          <RigidBody
            key={`shop-${idx}`}
            type="fixed"
            position={[shop.x, sy, shop.z]}
            rotation={[0, shop.rotY, 0]}
          >
            <mesh position={[0, shop.h * 0.5, 0]} castShadow receiveShadow>
              <boxGeometry args={[shop.w, shop.h, shop.d]} />
              <meshStandardMaterial map={brickTex} color="#cbd5e1" roughness={0.72} />
            </mesh>
            {/* Glazed Storefront Windows */}
            <mesh position={[0, shop.h * 0.35, shop.d * 0.5 + 0.05]}>
              <planeGeometry args={[shop.w * 0.82, shop.h * 0.48]} />
              <meshStandardMaterial
                color="#0f172a"
                emissive={isNight ? '#fef08a' : '#1e3a8a'}
                emissiveIntensity={isNight ? 0.55 : 0.15}
                roughness={0.12}
                metalness={0.85}
              />
            </mesh>
            {/* Striped Storefront Awning */}
            <mesh position={[0, shop.h * 0.65, shop.d * 0.5 + 1.1]} rotation={[0.25, 0, 0]} castShadow>
              <boxGeometry args={[shop.w * 0.88, 0.25, 2.2]} />
              <meshStandardMaterial color={shop.awning} roughness={0.6} />
            </mesh>
            {/* Illuminated Shop Fascia Sign */}
            <mesh position={[0, shop.h * 0.86, shop.d * 0.5 + 0.12]}>
              <boxGeometry args={[shop.w * 0.72, 0.85, 0.18]} />
              <meshStandardMaterial color="#0f172a" emissive={shop.sign} emissiveIntensity={0.85} />
            </mesh>
          </RigidBody>
        );
      })}

      {/* Suburban Residential Homes, Country Cottages & Alpine Cabins */}
      {residentialHomes.map((hm, idx) => (
        <RigidBody
          key={`home-${idx}`}
          type="fixed"
          position={[hm.x, hm.y, hm.z]}
          rotation={[0, hm.rotY, 0]}
        >
          {/* Yard Concrete Pad */}
          <mesh position={[0, 0.1, 0]} receiveShadow>
            <boxGeometry args={[hm.w + 6, 0.2, hm.d + 6]} />
            <meshStandardMaterial color="#4b5563" roughness={0.9} />
          </mesh>
          {/* Two-Story House Body */}
          <mesh position={[0, 3.1, 0]} castShadow receiveShadow>
            <boxGeometry args={[hm.w, 6.2, hm.d]} />
            <meshStandardMaterial color={hm.wall} roughness={0.85} />
          </mesh>
          {/* Pitched Gables Roof */}
          <mesh position={[0, 7.6, 0]} rotation={[0, Math.PI / 4, 0]} castShadow>
            <coneGeometry args={[Math.max(hm.w, hm.d) * 0.78, 3.4, 4]} />
            <meshStandardMaterial color={hm.roof} roughness={0.82} />
          </mesh>
          {/* Garage Door & Warm Lit Windows */}
          <mesh position={[-hm.w * 0.22, 1.6, hm.d * 0.5 + 0.06]}>
            <planeGeometry args={[3.6, 2.7]} />
            <meshStandardMaterial color="#64748b" roughness={0.65} metalness={0.25} />
          </mesh>
          <mesh position={[hm.w * 0.24, 3.9, hm.d * 0.5 + 0.06]}>
            <planeGeometry args={[2.2, 1.5]} />
            <meshStandardMaterial
              color="#1e293b"
              emissive={isNight ? '#fde68a' : '#000000'}
              emissiveIntensity={isNight ? 0.7 : 0}
              roughness={0.18}
              metalness={0.75}
            />
          </mesh>
          {/* Chimney */}
          <mesh position={[hm.w * 0.28, 7.4, -hm.d * 0.2]} castShadow>
            <boxGeometry args={[1.1, 3.0, 1.1]} />
            <meshStandardMaterial color="#7f1d1d" roughness={0.9} />
          </mesh>
        </RigidBody>
      ))}

      {[
        { x: -560, z: 60, tex: containerTexRed },
        { x: -560, z: 75, tex: containerTexBlue },
        { x: -585, z: 60, tex: containerTexAmber },
        { x: 1210, z: -220, tex: containerTexRed },
        { x: 1210, z: -240, tex: containerTexBlue },
        { x: 1235, z: -230, tex: containerTexAmber },
      ].map((c, idx) => (
        <RigidBody key={idx} type="fixed" position={[c.x, 4.5, c.z]}>
          <mesh castShadow receiveShadow>
            <boxGeometry args={[14, 5, 6]} />
            <meshStandardMaterial map={c.tex} roughness={0.65} metalness={0.35} />
          </mesh>
        </RigidBody>
      ))}

      {/* Coastal Lighthouse */}
      <group position={[getCoastlineX(420) - 35, 2, 420]}>
        <RigidBody type="fixed" position={[0, 14, 0]}>
          <mesh castShadow>
            <cylinderGeometry args={[2.8, 4.2, 28, 14]} />
            <meshStandardMaterial color="#e2e8f0" roughness={0.55} />
          </mesh>
        </RigidBody>
        <mesh position={[0, 29.5, 0]}>
          <sphereGeometry args={[2.4, 12, 12]} />
          <meshBasicMaterial color="#fef08a" />
        </mesh>
      </group>

      {/* 8. COUNTRYSIDE FARMS, RED BARN, WHITE PICKET PASTURE & WINDMILLS (SOLID COLLIDERS) */}
      {[
        { x: -1240, z: -140, ref: windmillBladeRef },
        { x: -1380, z: 160, ref: windmillBlade2Ref },
      ].map((wm, idx) => (
        <group key={idx} position={[wm.x, getTerrainHeight(wm.x, wm.z), wm.z]}>
          <RigidBody type="fixed" position={[0, 14, 0]}>
            <mesh castShadow>
              <cylinderGeometry args={[1.1, 2.2, 28, 12]} />
              <meshStandardMaterial color="#b91c1c" roughness={0.55} />
            </mesh>
          </RigidBody>
          <group ref={wm.ref} position={[0, 27, 1.4]}>
            {[0, 1, 2, 3].map((b) => (
              <mesh key={b} rotation={[0, 0, (b * Math.PI) / 2]} position={[0, 0, 0]}>
                <boxGeometry args={[1.1, 14, 0.25]} />
                <meshStandardMaterial color="#f8fafc" />
              </mesh>
            ))}
          </group>
          <RigidBody type="fixed" position={[24, 5, -18]}>
            <mesh castShadow receiveShadow>
              <boxGeometry args={[16, 10, 22]} />
              <meshStandardMaterial color="#991b1b" roughness={0.85} />
            </mesh>
            <mesh position={[0, 6.2, 0]} castShadow>
              <cylinderGeometry args={[0.8, 12.2, 4.4, 4]} />
              <meshStandardMaterial color="#1e3a8a" roughness={0.75} />
            </mesh>
          </RigidBody>
          {/* White Picket Pasture Fences */}
          <RigidBody type="fixed" position={[24, 0.8, -32]}>
            <mesh>
              <boxGeometry args={[32, 1.4, 0.35]} />
              <meshStandardMaterial color="#f8fafc" roughness={0.75} />
            </mesh>
          </RigidBody>
        </group>
      ))}

      {/* 9. DESERT SANDSTONE MESAS */}
      {desertMesas.map((m, idx) => (
        <RigidBody
          key={idx}
          type="fixed"
          position={[m.x, getTerrainHeight(m.x, m.z) + m.h * 0.42, m.z]}
        >
          <mesh castShadow receiveShadow>
            <cylinderGeometry args={[m.rTop, m.rBot, m.h, 9]} />
            <meshStandardMaterial color="#7c3d25" roughness={0.95} />
          </mesh>
        </RigidBody>
      ))}

      {/* 10. REALISTIC ORGANIC DUAL-TIER CONIFERS, SNOW CAPS, GRANITE ROCKS & CHUNK-CULLED COLLIDERS */}
      <RigidBody type="fixed" colliders={false}>
        {activeTreeColliders.map((t, idx) => (
          <CuboidCollider
            key={`tc-${idx}`}
            position={[t.x, t.y + 2.5 * t.scale, t.z]}
            args={[0.5 * t.scale, 2.5 * t.scale, 0.5 * t.scale]}
          />
        ))}
        {activeRockColliders.map((r, idx) => (
          <CuboidCollider
            key={`rc-${idx}`}
            position={[r.x, r.y, r.z]}
            args={[r.sx * 0.72, r.sy * 0.72, r.sz * 0.72]}
          />
        ))}
      </RigidBody>
      <instancedMesh
        ref={pineLowerRef}
        args={[undefined, undefined, treeTransforms.length]}
        castShadow
        receiveShadow
      >
        <dodecahedronGeometry args={[3.1, 1]} />
        <meshStandardMaterial color="#16a34a" roughness={0.86} />
      </instancedMesh>
      <instancedMesh
        ref={pineUpperRef}
        args={[undefined, undefined, treeTransforms.length]}
        castShadow
        receiveShadow
      >
        <dodecahedronGeometry args={[2.4, 1]} />
        <meshStandardMaterial color="#4ade80" roughness={0.86} />
      </instancedMesh>
      <instancedMesh
        ref={trunkMeshRef}
        args={[undefined, undefined, treeTransforms.length]}
        castShadow
      >
        <cylinderGeometry args={[0.38, 0.62, 4.2, 7]} />
        <meshStandardMaterial color="#3f2a1d" roughness={0.96} />
      </instancedMesh>
      <instancedMesh
        ref={snowPineCapRef}
        args={[undefined, undefined, Math.max(1, snowyTrees.length)]}
        receiveShadow
      >
        <dodecahedronGeometry args={[2.1, 1]} />
        <meshStandardMaterial color="#e2e8f0" roughness={0.78} />
      </instancedMesh>
      <instancedMesh
        ref={rockMeshRef}
        args={[undefined, undefined, rockTransforms.length]}
        castShadow
        receiveShadow
      >
        <dodecahedronGeometry args={[1, 0]} />
        <meshStandardMaterial color="#4b5563" roughness={0.95} />
      </instancedMesh>

      {/* GPS Map Destination Sky Beacon */}
      <mesh ref={gpsBeaconRef} visible={false}>
        <cylinderGeometry args={[1.6, 2.2, 95, 16, 1, true]} />
        <meshBasicMaterial color="#fbbf24" transparent opacity={0.38} side={THREE.DoubleSide} />
      </mesh>

      {/* Ambient Sidewalk Pedestrians & Knockable Stunt Traffic Cones */}
      <instancedMesh ref={pedestrianInstRef} args={[undefined, undefined, pedestrians.length]} castShadow>
        <capsuleGeometry args={[0.26, 1.05, 4, 8]} />
        <meshStandardMaterial color="#38bdf8" roughness={0.75} />
      </instancedMesh>
      <instancedMesh ref={coneInstRef} args={[undefined, undefined, trafficCones.length]} castShadow>
        <coneGeometry args={[0.28, 0.85, 8]} />
        <meshStandardMaterial color="#f97316" roughness={0.55} />
      </instancedMesh>

      {/* World Boundary Safety Colliders (5.4km x 5.4km) */}
      <RigidBody type="fixed">
        <CuboidCollider position={[0, 20, -(WORLD_HALF_SIZE + 10)]} args={[WORLD_HALF_SIZE + 20, 50, 10]} />
        <CuboidCollider position={[0, 20, WORLD_HALF_SIZE + 10]} args={[WORLD_HALF_SIZE + 20, 50, 10]} />
        <CuboidCollider position={[-(WORLD_HALF_SIZE + 10), 20, 0]} args={[10, 50, WORLD_HALF_SIZE + 20]} />
        <CuboidCollider position={[WORLD_HALF_SIZE + 10, 20, 0]} args={[10, 50, WORLD_HALF_SIZE + 20]} />
      </RigidBody>
    </group>
  );
}
