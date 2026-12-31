'use client';

import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { RigidBody, CuboidCollider, useBeforePhysicsStep, useRapier, type RapierRigidBody } from '@react-three/rapier';
import {
  BRIDGES,
  CHUNK_SIZE,
  ROAD_NETWORK,
  STUNT_RAMPS,
  WORLD_HALF_SIZE,
  WORLD_LANDMARKS,
  getClosestRoad,
  getCoastlineX,
  getRoadBankMaxAngle,
  getTerrainHeight,
  type RoadSegmentDef,
} from '../../world/worldMap';
import { sampleRoadFrames } from '../../world/roadSplines';
import {
  getApartmentFacadeTexture,
  getAsphaltTexture,
  getBrickFacadeTexture,
  getContainerTexture,
  getSidewalkTexture,
  getSkyscraperWindowTexture,
} from '../../engine/textures';
import { useGameStore } from '../../engine/store';
import { liveTelemetry } from '../../engine/telemetry';
import { StreetLighting, SuspensionCables, suspensionDeckY } from './BridgeDetails';
import { InstancedBuildings } from './InstancedBuildings';
import { InstancedHouses, isBoxClearOfAllRoads } from './InstancedHouses';
import { WaterSystem } from './WaterSystem';
import { getAsphaltMaps } from '../../engine/asphaltMaps';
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
  const stepDist = seg.elevated ? 20 : 12;
  const maxBank = getRoadBankMaxAngle(seg.kind, seg.elevated);
  const frames = sampleRoadFrames(seg.points, Boolean(seg.closed), stepDist, maxBank);
  const n = frames.length;
  const halfW = seg.width * 0.5;
  const shoulderW = seg.elevated ? 0.35 : 1.8;
  const yLift = 0.045 + layerTier * 0.001; // unique per-road clearance above terrain with zero Z-fighting
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const rows: Array<Array<[number, number, number]>> = [];
  const vCoords: number[] = [];
  let accumV = 0;

  const limit = seg.closed ? n + 1 : n;
  for (let i = 0; i < limit; i++) {
    const f = frames[i % n];
    const bankSin = Math.sin(f.bankAngle);

    // Keep left (+rx,+rz) -> right (-rx,-rz) order so (next - curr) x (right - left) points +Y upward
    const lx = f.x + f.rx * halfW;
    const lz = f.z + f.rz * halfW;
    const rx = f.x - f.rx * halfW;
    const rz = f.z - f.rz * halfW;
    const slx = f.x + f.rx * (halfW + shoulderW);
    const slz = f.z + f.rz * (halfW + shoulderW);
    const srx = f.x - f.rx * (halfW + shoulderW);
    const srz = f.z - f.rz * (halfW + shoulderW);

    let centerY: number;
    let leftY: number;
    let rightY: number;
    let leftShoulderY: number;
    let rightShoulderY: number;

    if (seg.elevated) {
      centerY = f.y + yLift;
      leftY = f.y + yLift;
      rightY = f.y + yLift;
      leftShoulderY = f.y + yLift - 0.14;
      rightShoulderY = f.y + yLift - 0.14;
    } else {
      const bankOffset = halfW * bankSin;
      const tC = getTerrainHeight(f.x, f.z);
      const tL = getTerrainHeight(lx, lz);
      const tR = getTerrainHeight(rx, rz);
      const baseC = Math.max(tC, (tL + tR) * 0.5);
      centerY = baseC + yLift + 0.025; // subtle asphalt crown
      leftY = Math.max(tL + yLift, f.y - bankOffset + yLift);
      rightY = Math.max(tR + yLift, f.y + bankOffset + yLift);
      leftShoulderY = getTerrainHeight(slx, slz) - 0.16;
      rightShoulderY = getTerrainHeight(srx, srz) - 0.16;
    }

    rows.push([
      [slx, leftShoulderY, slz],
      [lx, leftY, lz],
      [f.x, centerY, f.z],
      [rx, rightY, rz],
      [srx, rightShoulderY, srz],
    ]);

    if (i > 0) {
      const fPrev = frames[(i - 1) % n];
      accumV += Math.hypot(f.x - fPrev.x, f.z - fPrev.z) / 18;
    }
    vCoords.push(accumV);
  }

  for (let i = 0; i < limit; i++) {
    const row = rows[i];
    positions.push(...row[0], ...row[1], ...row[2], ...row[3], ...row[4]);
    const v = vCoords[i];
    uvs.push(0.0, v, 0.03, v, 0.5, v, 0.97, v, 1.0, v);
  }

  // 4 quad strips across 5 vertices per row (consistent upward winding)
  for (let i = 0; i < limit - 1; i++) {
    const r0 = i * 5;
    const r1 = (i + 1) * 5;
    for (let col = 0; col < 4; col++) {
      const a = r0 + col;
      const b = r0 + col + 1;
      const c = r1 + col;
      const d = r1 + col + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

let cachedIntersectionApronTex: THREE.CanvasTexture | null = null;
function getIntersectionApronTexture(): THREE.CanvasTexture {
  if (cachedIntersectionApronTex) return cachedIntersectionApronTex;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#2d3644';
  ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 650; i++) {
    const x = Math.floor(((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1 * 128);
    const y = Math.floor(((Math.sin(i * 78.233) * 23421.631) % 1 + 1) % 1 * 128);
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.06)';
    ctx.fillRect(x, y, 2, 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cachedIntersectionApronTex = tex;
  return tex;
}

function GarageShutterCollider({
  x,
  baseY,
  z,
  rotY,
  shutterQuat,
  openRatioRef,
}: {
  x: number;
  baseY: number;
  z: number;
  rotY: number;
  shutterQuat: THREE.Quaternion;
  openRatioRef: React.MutableRefObject<number>;
}) {
  const { world } = useRapier();
  const bodyRef = useRef<RapierRigidBody | null>(null);
  const lastOpenRef = useRef(-1);

  useEffect(() => {
    return () => {
      bodyRef.current = null;
    };
  }, []);

  useBeforePhysicsStep(() => {
    const body = bodyRef.current;
    if (!body || !body.isValid() || !world.getRigidBody(body.handle)) return;
    const open = openRatioRef.current;
    if (Math.abs(open - lastOpenRef.current) < 0.002) return;
    const nextY = baseY + open * 4.2;
    if (!Number.isFinite(x) || !Number.isFinite(nextY) || !Number.isFinite(z)) return;
    lastOpenRef.current = open;
    body.setNextKinematicTranslation({ x, y: nextY, z });
    body.setNextKinematicRotation({
      x: shutterQuat.x,
      y: shutterQuat.y,
      z: shutterQuat.z,
      w: shutterQuat.w,
    });
  });

  return (
    <RigidBody
      ref={(rb) => {
        bodyRef.current = rb;
      }}
      name="garage-shutter"
      type="kinematicPosition"
      colliders={false}
      position={[x, baseY, z]}
      rotation={[0, rotY, 0]}
    >
      <CuboidCollider args={[5.4, 2.2, 0.48]} />
    </RigidBody>
  );
}

function AnimatedServiceGarage({
  landmark,
  isPhysicsActive,
}: {
  landmark: (typeof WORLD_LANDMARKS)[number];
  isPhysicsActive: boolean;
}) {
  const shutterRef = useRef<THREE.Mesh>(null);
  const beaconMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const openRatioRef = useRef(0);

  const gy = useMemo(() => getTerrainHeight(landmark.x, landmark.z), [landmark.x, landmark.z]);
  const rotY = landmark.rotY ?? 0;
  const shutterQuat = useMemo(
    () => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY),
    [rotY]
  );
  const worldShutterBaseX = landmark.x + Math.sin(rotY) * 5.45;
  const worldShutterBaseZ = landmark.z + Math.cos(rotY) * 5.45;

  useFrame((_, delta) => {
    if (!isPhysicsActive) return;
    const dt = Math.min(delta, 0.05);
    const prox = getGarageProximity(liveTelemetry.x, liveTelemetry.z);
    const isNearThis = Boolean(prox && prox.landmark.id === landmark.id);
    // Open smoothly when pulling up near doorway (<=16m) or when inside bay ready to exit; stay locked shut otherwise
    const targetOpen = isNearThis && (prox!.distance <= 16 || prox!.isInside) ? 1 : 0;
    openRatioRef.current = THREE.MathUtils.lerp(openRatioRef.current, targetOpen, 1 - Math.exp(-5.5 * dt));

    const open = openRatioRef.current;
    if (shutterRef.current) {
      // Full height 4.4m rolls upward smoothly into header housing
      shutterRef.current.scale.y = Math.max(0.06, 1 - open * 0.92);
      shutterRef.current.position.y = 2.25 + open * 1.95;
    }
    if (beaconMatRef.current) {
      beaconMatRef.current.color.set(
        isNearThis && prox?.isInside ? '#f59e0b' : isNearThis ? '#22d3ee' : '#10b981'
      );
    }
  });

  return (
    <>
      {isPhysicsActive && (
        <GarageShutterCollider
          x={worldShutterBaseX}
          baseY={gy + 2.25}
          z={worldShutterBaseZ}
          rotY={rotY}
          shutterQuat={shutterQuat}
          openRatioRef={openRatioRef}
        />
      )}
      <group position={[landmark.x, gy, landmark.z]} rotation={[0, rotY, 0]}>
        {/* Smooth Flush Roadside Drive-In Apron Pad leading off Highway (with hillside foundation skirt) */}
        <mesh position={[0, -0.74, 5.5]} receiveShadow>
          <boxGeometry args={[12.5, 1.6, 18]} />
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
        {isPhysicsActive ? (
          <>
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
          </>
        ) : (
          <>
            <mesh position={[-6.2, 3.2, -1]}>
              <boxGeometry args={[1.4, 6.4, 13]} />
              <meshStandardMaterial color="#1f2937" roughness={0.58} metalness={0.45} />
            </mesh>
            <mesh position={[6.2, 3.2, -1]}>
              <boxGeometry args={[1.4, 6.4, 13]} />
              <meshStandardMaterial color="#1f2937" roughness={0.58} metalness={0.45} />
            </mesh>
            <mesh position={[0, 3.2, -7.2]}>
              <boxGeometry args={[13.8, 6.4, 1.2]} />
              <meshStandardMaterial color="#1e293b" roughness={0.6} metalness={0.4} />
            </mesh>
          </>
        )}
        {/* Garage Roof Deck + Neon Signboard Canopy + Emerald Skyline Beacon */}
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
        <mesh position={[0, 22, -0.5]}>
          <cylinderGeometry args={[0.26, 0.26, 30, 6]} />
          <meshBasicMaterial color="#10b981" transparent opacity={0.28} depthWrite={false} />
        </mesh>

        {/* Interior Diagnostic Tool Cabinets */}
        <mesh position={[-4.6, 1.2, -3.5]}>
          <boxGeometry args={[1.0, 2.2, 4.2]} />
          <meshStandardMaterial color="#9e4032" roughness={0.48} metalness={0.36} />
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
    </>
  );
}

function seededRand(seed: number): number {
  const x = Math.sin(seed * 91.3458) * 47453.5453;
  return x - Math.floor(x);
}

function RoutePanel({ destination, side }: { destination: string; side: number }) {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 192;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#006259';
    ctx.fillRect(0, 0, 1024, 192);
    ctx.strokeStyle = '#edfff7';
    ctx.lineWidth = 6;
    ctx.strokeRect(9, 9, 1006, 174);
    ctx.fillStyle = '#edfff7';
    ctx.font = 'bold 86px Arial';
    ctx.textAlign = 'center';
    ctx.fillText(destination, 512, 128, 732);
    for (const x of [90, 934]) {
      ctx.beginPath();
      ctx.moveTo(x, 150);
      ctx.lineTo(x, 47);
      ctx.moveTo(x - 32, 83);
      ctx.lineTo(x, 47);
      ctx.lineTo(x + 32, 83);
      ctx.lineWidth = 13;
      ctx.stroke();
    }
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    return map;
  }, [destination]);
  useEffect(() => () => texture.dispose(), [texture]);
  return (
    <mesh position={[0, 8.2, side * 0.32]} rotation={[0, side > 0 ? 0 : Math.PI, 0]}>
      <planeGeometry args={[12, 2.2]} />
      <meshBasicMaterial map={texture} toneMapped={false} />
    </mesh>
  );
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
  const freeDrive = useGameStore(s => s.mode === 'open_world');
  const isNight = useGameStore((s) => s.timeOfDay < 6.2 || s.timeOfDay > 18.5);
  const isRaining = useGameStore((s) => s.weather === 'rain');
  const inChunkRange = (x: number, z: number, r = 820) =>
    Math.abs(x - chunkCenterX) <= r && Math.abs(z - chunkCenterZ) <= r;

  const asphaltTex = useMemo(() => getAsphaltTexture(), []);
  const sidewalkTex = useMemo(() => getSidewalkTexture(), []);
  const windowTex0 = useMemo(() => getSkyscraperWindowTexture(isNight, 0), [isNight]);
  const windowTex1 = useMemo(() => getSkyscraperWindowTexture(isNight, 1), [isNight]);
  const apartmentTex = useMemo(() => getApartmentFacadeTexture(isNight), [isNight]);
  const brickTex = useMemo(() => getBrickFacadeTexture(), []);
  const containerTexRed = useMemo(() => getContainerTexture('#7f1d1d'), []);
  const containerTexBlue = useMemo(() => getContainerTexture('#1e3a8a'), []);
  const containerTexAmber = useMemo(() => getContainerTexture('#92400e'), []);

  const roadGeometries = useMemo(
    () =>
      ROAD_NETWORK.map((seg, idx) => {
        const tier = getRoadLayerTier(seg, idx);
        return { seg, tier, geo: buildRoadRibbonGeometry(seg, tier) };
      }),
    []
  );

  // Seamless T-junction & 4-way intersection asphalt pads eliminating white/yellow line conflicts across turns
  const intersectionApronsGeo = useMemo(() => {
    const pads: Array<{ x: number; z: number; hw: number; hd: number }> = [];
    for (const gx of [-280, -140, 0, 140, 280]) {
      for (const gz of [-280, -140, 0, 140, 280]) {
        const hw = gx === 0 ? 12 : 9.2;
        const hd = gz === 0 ? 12 : 9.2;
        pads.push({ x: gx, z: gz, hw, hd });
      }
    }
    const extraJunctions: Array<[number, number, number, number]> = [
      [-380, -140, 9.2, 9.2],
      [380, -140, 9.2, 9.2],
      [-380, 140, 9.2, 9.2],
      [820, 0, 10.5, 11.5],
      [1120, 0, 12.5, 11.5],
      [1280, 0, 11.5, 11.5],
      [1280, 320, 12.5, 12.5],
      [1280, 1240, 12.5, 12.5],
      [-780, 0, 12.5, 12.5],
      [-1100, 0, 10, 11.5],
      [-1480, 0, 10, 11.5],
      [-420, 860, 12, 12],
      [0, -820, 10, 10],
      [-240, -1370, 9.5, 9.5],
      [960, -1280, 9.5, 9.5],
      [-940, -1360, 9, 9],
      [520, -1290, 9, 9],
      [-1360, -980, 8, 8],
      [-940, -960, 8.5, 8.5],
      [520, -1620, 8.5, 8.5],
      [-340, -1660, 8.5, 8.5],
      [-140, 1475, 10.5, 10.5],
      [520, 1360, 10.5, 10.5],
    ];
    for (const [x, z, hw, hd] of extraJunctions) {
      pads.push({ x, z, hw, hd });
    }

    const pos: number[] = [];
    const uvs: number[] = [];
    const idx: number[] = [];
    let vOff = 0;

    for (const p of pads) {
      const cy = getTerrainHeight(p.x, p.z) + 0.092;
      const yNW = Math.max(getTerrainHeight(p.x - p.hw, p.z - p.hd) + 0.092, cy - 0.12);
      const yNE = Math.max(getTerrainHeight(p.x + p.hw, p.z - p.hd) + 0.092, cy - 0.12);
      const ySE = Math.max(getTerrainHeight(p.x + p.hw, p.z + p.hd) + 0.092, cy - 0.12);
      const ySW = Math.max(getTerrainHeight(p.x - p.hw, p.z + p.hd) + 0.092, cy - 0.12);

      // 5 vertices: center + 4 corners forming clean upward-facing fan triangles (zero terrain cut-through)
      pos.push(
        p.x, cy, p.z,
        p.x - p.hw, yNW, p.z - p.hd,
        p.x - p.hw, ySW, p.z + p.hd,
        p.x + p.hw, ySE, p.z + p.hd,
        p.x + p.hw, yNE, p.z - p.hd
      );
      uvs.push(0.5, 0.5, 0, 0, 0, 2, 2, 2, 2, 0);
      idx.push(
        vOff + 0, vOff + 1, vOff + 2,
        vOff + 0, vOff + 2, vOff + 3,
        vOff + 0, vOff + 3, vOff + 4,
        vOff + 0, vOff + 4, vOff + 1
      );
      vOff += 5;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  }, []);

  const apronTex = useMemo(() => getIntersectionApronTexture(), []);

  // Smooth spline-sampled continuous bridge deck + outer guardrail trimeshes (zero step seams)
  const elevatedBridgeMeshes = useMemo(() => {
    const out: Array<{
      key: string;
      deckGeo: THREE.BufferGeometry;
      railGeo: THREE.BufferGeometry;
    }> = [];

    const buildRibbonSlab = (
      frames: ReturnType<typeof sampleRoadFrames>,
      latLeft: number,
      latRight: number,
      topOff: (i: number) => number,
      botOff: number
    ): THREE.BufferGeometry => {
      const n = frames.length;
      const pos: number[] = [];
      const idx: number[] = [];
      for (let i = 0; i < n; i++) {
        const f = frames[i];
        const yTop = f.y + topOff(i);
        const yBot = f.y + botOff;
        const lx = f.x + f.rx * latLeft;
        const lz = f.z + f.rz * latLeft;
        const rx = f.x + f.rx * latRight;
        const rz = f.z + f.rz * latRight;
        // 4 ring corners per cross-section: TL(0), TR(1), BR(2), BL(3)
        pos.push(lx, yTop, lz, rx, yTop, rz, rx, yBot, rz, lx, yBot, lz);
      }
      for (let i = 0; i < n - 1; i++) {
        const r0 = i * 4;
        const r1 = (i + 1) * 4;
        // Top, Right, Bottom, Left faces
        idx.push(r0 + 0, r1 + 0, r0 + 1, r0 + 1, r1 + 0, r1 + 1);
        idx.push(r0 + 1, r1 + 1, r0 + 2, r0 + 2, r1 + 1, r1 + 2);
        idx.push(r0 + 2, r1 + 2, r0 + 3, r0 + 3, r1 + 2, r1 + 3);
        idx.push(r0 + 3, r1 + 3, r0 + 0, r0 + 0, r1 + 3, r1 + 0);
      }
      // Front/Back caps
      idx.push(0, 1, 2, 0, 2, 3);
      const e = (n - 1) * 4;
      idx.push(e + 0, e + 2, e + 1, e + 0, e + 3, e + 2);

      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      return g;
    };

    for (const seg of ROAD_NETWORK) {
      if (!seg.elevated) continue;
      const frames = sampleRoadFrames(seg.points, false, 20, 0);
      if (frames.length < 2) continue;

      const halfW = seg.width * 0.5;
      // Top flush beneath visual ribbon; gentle -0.18m apron taper at very first & last frame
      const deckGeo = buildRibbonSlab(
        frames,
        halfW + 0.4,
        -(halfW + 0.4),
        (i) => (i === 0 || i === frames.length - 1 ? -0.12 : 0.01),
        -0.75
      );

      // Left & Right continuous outer guardrails strictly outside drivable deck width
      const leftRail = buildRibbonSlab(frames, halfW + 0.92, halfW + 0.25, () => 1.15, -0.75);
      const rightRail = buildRibbonSlab(frames, -(halfW + 0.25), -(halfW + 0.92), () => 1.15, -0.75);

      // Merge left and right rails into one indexed BufferGeometry cleanly
      const lPos = leftRail.getAttribute('position') as THREE.BufferAttribute;
      const rPos = rightRail.getAttribute('position') as THREE.BufferAttribute;
      const lIdx = leftRail.getIndex()!;
      const rIdx = rightRail.getIndex()!;
      const mergedPos = new Float32Array(lPos.array.length + rPos.array.length);
      mergedPos.set(lPos.array, 0);
      mergedPos.set(rPos.array, lPos.array.length);
      const vertOff = lPos.count;
      const mergedIdx: number[] = [];
      for (let i = 0; i < lIdx.count; i++) mergedIdx.push(lIdx.getX(i));
      for (let i = 0; i < rIdx.count; i++) mergedIdx.push(rIdx.getX(i) + vertOff);
      leftRail.dispose();
      rightRail.dispose();

      const railGeo = new THREE.BufferGeometry();
      railGeo.setAttribute('position', new THREE.BufferAttribute(mergedPos, 3));
      railGeo.setIndex(mergedIdx);
      railGeo.computeVertexNormals();

      out.push({ key: seg.id, deckGeo, railGeo });
    }
    return out;
  }, []);

  useEffect(() => {
    return () => {
      roadGeometries.forEach((r) => r.geo.dispose());
      intersectionApronsGeo.dispose();
      elevatedBridgeMeshes.forEach((b) => {
        b.deckGeo.dispose();
        b.railGeo.dispose();
      });
    };
  }, [roadGeometries, intersectionApronsGeo, elevatedBridgeMeshes]);

  // Diverse Architectural City Skyline & Apartment Districts (varies silhouettes, facades, roofs & heights)
  const buildings = useMemo(() => {
    const items: Array<{
      x: number;
      z: number;
      w: number;
      h: number;
      d: number;
      style: number;
      roofKind: 'gable' | 'garden' | 'stepped' | 'spire';
      roofColor: string;
      hasSpire: boolean;
      podiumTint: string;
      towerTint: string;
    }> = [];
    const podiumTints = ['#e2e8f0', '#f1f5f9', '#d6d3d1', '#fef3c7', '#e5e7eb'];
    const towerTints = [
      '#f8fafc',
      '#bae6fd',
      '#fde68a',
      '#fed7aa',
      '#e2e8f0',
      '#d1fae5',
      '#e7e5e4',
      '#fbcfe8',
    ];
    const roofColors = ['#991b1b', '#b45309', '#475569', '#334155', '#3f6212'];
    const reservedDistricts = [
      { x: 0, z: 0, r: 44 },
      { x: 22, z: -68, r: 28 }, // Downtown roadside garage + apron
      { x: 210, z: 70, r: 55 }, // Mall
      { x: 70, z: 210, r: 50 }, // Street market
      { x: -210, z: 210, r: 58 }, // Residential colony
      { x: 210, z: -210, r: 62 }, // Central Park
      { x: -210, z: -210, r: 60 }, // Civic Dome & Hospital
      { x: 520, z: 210, r: 78 }, // Amusement park
      { x: 210, z: -336, r: 68 }, // Downtown Stunt Runway
    ];

    // Proper 140m x 140m block centers inside Downtown & East Midtown; corner & mid-block towers
    // positioned strictly inside block sidewalk boundaries without ever overlapping roads or corners.
    const blockXCenters = [-420, -350, -210, -70, 70, 210, 350, 490, 630, 770];
    const blockZCenters = [-350, -210, -70, 70, 210, 350];
    const lotOffsets: Array<[number, number, boolean]> = [
      [-32, -32, false],
      [32, -32, false],
      [-32, 32, false],
      [32, 32, false],
      [0, -34, true],
      [0, 34, true],
      [-34, 0, true],
      [34, 0, true],
    ];

    let seed = 1;
    for (const bx of blockXCenters) {
      for (const bz of blockZCenters) {
        if (Math.abs(bx) === 350 && Math.abs(bz) === 350) continue;
        if (bz === 350 && Math.abs(bx) <= 140) continue;

        for (const [ox, oz, isMidLot] of lotOffsets) {
          seed++;
          if (isMidLot && Math.hypot(bx, bz) > 460 && seed % 2 === 0) continue;
          const x = bx + ox + (seededRand(seed * 3) - 0.5) * 3.5;
          const z = bz + oz + (seededRand(seed * 5) - 0.5) * 3.5;
          const w = (isMidLot ? 20 : 24) + Math.round(seededRand(seed * 7) * 11);
          const d = (isMidLot ? 20 : 24) + Math.round(seededRand(seed * 11) * 11);

          if (
            reservedDistricts.some(
              (rd) => Math.hypot(x - rd.x, z - rd.z) < rd.r + Math.max(w, d) * 0.42
            )
          ) {
            continue;
          }
          if (
            WORLD_LANDMARKS.some(
              (lm) => Math.hypot(x - lm.x, z - lm.z) < 28 + Math.max(w, d) * 0.5
            )
          ) {
            continue;
          }
          if (STUNT_RAMPS.some((rmp) => Math.hypot(x - rmp.x, z - rmp.z) < 52)) continue;
          if (!isBoxClearOfAllRoads(x, z, w * 0.5 + 3.2, d * 0.5 + 3.2, 0, 2.2)) continue;
          if (
            items.some(
              (b) => Math.hypot(x - b.x, z - b.z) < Math.max(w, d) * 0.5 + Math.max(b.w, b.d) * 0.48 + 3
            )
          ) {
            continue;
          }

          const distCenter = Math.hypot(x, z);
          const style = distCenter < 200 ? seed % 3 : seed % 4;
          const h =
            style === 2 || style === 3
              ? 18 + seededRand(seed * 13) * 26
              : distCenter < 185
                ? 48 + seededRand(seed * 13) * 62
                : distCenter < 310
                  ? 30 + seededRand(seed * 13) * 38
                  : 18 + seededRand(seed * 13) * 24;
          const roofKind: 'gable' | 'garden' | 'stepped' | 'spire' =
            style === 2 && h < 34
              ? 'gable'
              : style === 3 && seed % 2 === 0
                ? 'garden'
                : h > 78 && seed % 2 === 0
                  ? 'spire'
                  : 'stepped';

          items.push({
            x,
            z,
            w,
            h,
            d,
            style,
            roofKind,
            roofColor: roofColors[seed % roofColors.length],
            hasSpire: roofKind === 'spire',
            podiumTint: podiumTints[seed % podiumTints.length],
            towerTint: towerTints[seed % towerTints.length],
          });
        }
      }
    }
    return items;
  }, []);

  const streetLampPostRef = useRef<THREE.InstancedMesh>(null);
  const streetLampArmRef = useRef<THREE.InstancedMesh>(null);
  const streetLampBulbRef = useRef<THREE.InstancedMesh>(null);
  const signalPoleRef = useRef<THREE.InstancedMesh>(null);
  const signalArmRef = useRef<THREE.InstancedMesh>(null);
  const signalHeadRef = useRef<THREE.InstancedMesh>(null);
  const signalNsBulbRef = useRef<THREE.InstancedMesh>(null);
  const signalEwBulbRef = useRef<THREE.InstancedMesh>(null);
  const crosswalkRef = useRef<THREE.InstancedMesh>(null);
  const lastSignalColorSyncRef = useRef(-1);
  const windmillBladeRef = useRef<THREE.Group>(null);
  const windmillBlade2Ref = useRef<THREE.Group>(null);
  const ferrisWheelRef = useRef<THREE.Group>(null);
  const carouselRef = useRef<THREE.Group>(null);

  const lightRoads = useGameStore((s) => s.graphicsQuality === 'ULTRA');
  const roadDetailMaps = lightRoads;
  const streetLampPositions = useMemo(() => {
    const candidates: Array<{ x: number; y: number; z: number; rotY: number }> = [];
    for (let d = -340; d <= 340; d += 52) {
      if (Math.abs(d) < 28 || Math.abs(Math.abs(d) - 140) < 28 || Math.abs(Math.abs(d) - 280) < 28) {
        continue;
      }
      candidates.push({ x: -15.4, y: getTerrainHeight(-15.4, d), z: d, rotY: Math.PI / 2 });
      candidates.push({ x: 15.4, y: getTerrainHeight(15.4, d), z: d, rotY: -Math.PI / 2 });
      candidates.push({ x: d, y: getTerrainHeight(d, -15.4), z: -15.4, rotY: 0 });
      candidates.push({ x: d, y: getTerrainHeight(d, 15.4), z: 15.4, rotY: Math.PI });
    }
    const lamps = candidates.filter(
      (l) =>
        isClearOfRoad(l.x, l.z, 3.0) &&
        !WORLD_LANDMARKS.some((lm) => lm.kind === 'garage' && Math.hypot(l.x - lm.x, l.z - lm.z) < 18)
    );
    for (const br of BRIDGES) {
      if (br.style !== 'suspension') continue;
      const centerZ = (br.start.z + br.end.z) / 2;
      for (let d = -126; d <= 126; d += 28) {
        for (const side of [-1, 1]) {
          lamps.push({
            x: br.start.x + side * (br.width / 2 + 1.02), y: suspensionDeckY(br, d),
            z: centerZ + d, rotY: -side * Math.PI / 2,
          });
        }
      }
    }
    return lamps;
  }, []);

  const activeStreetLampColliders = useMemo(
    () =>
      streetLampPositions.filter(
        (l) =>
          Math.abs(l.x - chunkCenterX) <= 460 && Math.abs(l.z - chunkCenterZ) <= 460
      ),
    [streetLampPositions, chunkCenterX, chunkCenterZ]
  );

  const gpsBeaconRef = useRef<THREE.Mesh>(null);
  const coneInstRef = useRef<THREE.InstancedMesh>(null);
  const propDummyRef = useRef(new THREE.Object3D());

  // 136 Instanced Corner Traffic Light Poles & Heads across 34 Intersections (only 5 draw calls!)
  const signalMasts = useMemo(() => {
    const out: Array<{ intIdx: number; x: number; y: number; z: number; rotY: number }> = [];
    const corners: Array<[number, number, number]> = [
      [13.8, 13.8, 0],
      [-13.8, 13.8, Math.PI / 2],
      [-13.8, -13.8, Math.PI],
      [13.8, -13.8, -Math.PI / 2],
    ];
    CITY_SIGNAL_INTERSECTIONS.forEach((inter, intIdx) => {
      for (const [ox, oz, rotY] of corners) {
        const sx = inter.x + ox;
        const sz = inter.z + oz;
        out.push({ intIdx, x: sx, y: getTerrainHeight(sx, sz), z: sz, rotY });
      }
    });
    return out;
  }, []);

  const crosswalkStripes = useMemo(() => {
    const out: Array<{ x: number; y: number; z: number; rotY: number }> = [];
    for (const inter of CITY_SIGNAL_INTERSECTIONS) {
      const y = getTerrainHeight(inter.x, inter.z) + 0.11;
      for (const off of [-12, 12]) {
        for (const s of [-5, -2.5, 0, 2.5, 5]) {
          out.push({ x: inter.x + s, y, z: inter.z + off, rotY: 0 });
          out.push({ x: inter.x + off, y: y + 0.015, z: inter.z + s, rotY: Math.PI / 2 });
        }
      }
    }
    return out;
  }, []);

  const activeSignalColliders = useMemo(
    () =>
      signalMasts.filter(
        (m) => Math.abs(m.x - chunkCenterX) <= 440 && Math.abs(m.z - chunkCenterZ) <= 440
      ),
    [signalMasts, chunkCenterX, chunkCenterZ]
  );

  const visibleGarages = useMemo(
    () =>
      WORLD_LANDMARKS.filter((lm) => lm.kind === 'garage').map((lm) => ({
        lm,
        dist: Math.hypot(lm.x - chunkCenterX, lm.z - chunkCenterZ),
      })),
    [chunkCenterX, chunkCenterZ]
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

    if (
      signalPoleRef.current &&
      signalArmRef.current &&
      signalHeadRef.current &&
      signalNsBulbRef.current &&
      signalEwBulbRef.current
    ) {
      const initCol = new THREE.Color();
      signalMasts.forEach((m, idx) => {
        const c = Math.cos(m.rotY);
        const s = Math.sin(m.rotY);
        dummy.position.set(m.x, m.y + 4.2, m.z);
        dummy.rotation.set(0, m.rotY, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        signalPoleRef.current!.setMatrixAt(idx, dummy.matrix);

        // Cantilever arm reaching inward (-2.6 X local)
        dummy.position.set(m.x - 2.6 * c, m.y + 7.8, m.z + 2.6 * s);
        dummy.rotation.set(0, m.rotY, Math.PI / 2);
        dummy.updateMatrix();
        signalArmRef.current!.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(m.x - 3.0 * c, m.y + 7.45, m.z + 3.0 * s);
        dummy.rotation.set(0, m.rotY, 0);
        dummy.updateMatrix();
        signalHeadRef.current!.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(m.x - 4.0 * c, m.y + 7.1, m.z + 4.0 * s);
        dummy.updateMatrix();
        signalNsBulbRef.current!.setMatrixAt(idx, dummy.matrix);
        signalNsBulbRef.current!.setColorAt(idx, initCol.set('#16a34a'));

        dummy.position.set(m.x - 2.0 * c, m.y + 7.1, m.z + 2.0 * s);
        dummy.updateMatrix();
        signalEwBulbRef.current!.setMatrixAt(idx, dummy.matrix);
        signalEwBulbRef.current!.setColorAt(idx, initCol.set('#dc2626'));
      });
      signalPoleRef.current.instanceMatrix.needsUpdate = true;
      signalArmRef.current.instanceMatrix.needsUpdate = true;
      signalHeadRef.current.instanceMatrix.needsUpdate = true;
      signalNsBulbRef.current.instanceMatrix.needsUpdate = true;
      signalEwBulbRef.current.instanceMatrix.needsUpdate = true;
      if (signalNsBulbRef.current.instanceColor) signalNsBulbRef.current.instanceColor.needsUpdate = true;
      if (signalEwBulbRef.current.instanceColor) signalEwBulbRef.current.instanceColor.needsUpdate = true;
    }

    if (crosswalkRef.current) {
      crosswalkStripes.forEach((st, idx) => {
        dummy.position.set(st.x, st.y, st.z);
        dummy.rotation.set(-Math.PI / 2, 0, st.rotY);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        crosswalkRef.current!.setMatrixAt(idx, dummy.matrix);
      });
      crosswalkRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [streetLampPositions, signalMasts, crosswalkStripes]);

  useFrame((state, delta) => {
    if (windmillBladeRef.current) windmillBladeRef.current.rotation.z += delta * 0.9;
    if (windmillBlade2Ref.current) windmillBlade2Ref.current.rotation.z += delta * 0.75;
    if (ferrisWheelRef.current) ferrisWheelRef.current.rotation.z += delta * 0.28;
    if (carouselRef.current) carouselRef.current.rotation.y += delta * 0.9;

    if (
      signalNsBulbRef.current &&
      signalEwBulbRef.current &&
      Math.abs(state.clock.elapsedTime - lastSignalColorSyncRef.current) > 0.25
    ) {
      lastSignalColorSyncRef.current = state.clock.elapsedTime;
      const c = new THREE.Color();
      for (let i = 0; i < signalMasts.length; i++) {
        const sig = getTrafficSignalState(state.clock.elapsedTime, signalMasts[i].intIdx);
        signalNsBulbRef.current.setColorAt(
          i,
          c.set(sig.ns === 'green' ? '#16a34a' : sig.ns === 'yellow' ? '#d97706' : '#dc2626')
        );
        signalEwBulbRef.current.setColorAt(
          i,
          c.set(sig.ew === 'green' ? '#16a34a' : sig.ew === 'yellow' ? '#d97706' : '#dc2626')
        );
      }
      if (signalNsBulbRef.current.instanceColor) signalNsBulbRef.current.instanceColor.needsUpdate = true;
      if (signalEwBulbRef.current.instanceColor) signalEwBulbRef.current.instanceColor.needsUpdate = true;
    }

    if (streetLampBulbRef.current) {
      const mat = streetLampBulbRef.current.material as THREE.MeshBasicMaterial;
      mat.color.set(liveTelemetry.isNight ? '#fde68a' : '#64748b').multiplyScalar(liveTelemetry.isNight ? 4 : 1);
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
              normalMap={!isDirt && roadDetailMaps ? getAsphaltMaps().normalMap : null}
              normalScale={isRaining ? [0.21, 0.21] : [0.45, 0.45]}
              roughnessMap={!isDirt && roadDetailMaps ? getAsphaltMaps().roughnessMap : null}
              color={isDirt ? '#5c4331' : isSnow ? '#cbd5e1' : isRaining ? '#94a3b8' : '#ffffff'}
              roughness={isRaining && !isDirt ? 0.46 : isSnow ? 0.42 : seg.id === 'ew-boulevard' ? 0.61 : 0.88}
              metalness={0.03}
              envMapIntensity={isRaining && !isDirt ? 0.72 : 0.52}
              polygonOffset
              polygonOffsetFactor={-1}
              polygonOffsetUnits={-(tier + 2) * 2}
            />
          </mesh>
        );
      })}

      {/* 1B. SEAMLESS INTERSECTION & T-JUNCTION APRONS (ZERO DIAGONAL LINE CONFLICTS) */}
      <mesh geometry={intersectionApronsGeo} renderOrder={95} receiveShadow>
        <meshStandardMaterial
          map={apronTex}
          normalMap={roadDetailMaps ? getAsphaltMaps().normalMap : null}
          normalScale={isRaining ? [0.18, 0.18] : [0.35, 0.35]}
          roughnessMap={roadDetailMaps ? getAsphaltMaps().roughnessMap : null}
          color={isRaining ? '#7c8ba1' : '#b8c2d0'}
          roughness={isRaining ? 0.46 : 0.88}
          metalness={0.03}
          envMapIntensity={0.55}
          polygonOffset
          polygonOffsetFactor={-3}
          polygonOffsetUnits={-120}
        />
      </mesh>

      {/* 2. SEAMLESS SPLINE-SAMPLED BRIDGE DECKS & OUTER GUARDRAILS (ZERO STEP SEAMS) */}
      {elevatedBridgeMeshes.map((b) => (
        <RigidBody
          key={b.key}
          name="bridge-deck"
          type="fixed"
          colliders="trimesh"
          friction={0.95}
          restitution={0.05}
        >
          <mesh geometry={b.deckGeo} receiveShadow castShadow>
            <meshStandardMaterial color="#475569" roughness={0.85} />
          </mesh>
          <mesh geometry={b.railGeo} castShadow>
            <meshStandardMaterial color="#cbd5e1" roughness={0.65} />
          </mesh>
        </RigidBody>
      ))}

      {/* 3. ICONIC BRIDGES (TOWERS CLEAR OF LANES & PIERS STRICTLY BENEATH DECK UNDERSIDE) */}
      {BRIDGES.map((br) => {
        const cx = (br.start.x + br.end.x) * 0.5;
        const cz = (br.start.z + br.end.z) * 0.5;
        if (!inChunkRange(cx, cz, 860)) return null;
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
              <SuspensionCables bridge={br} />
              {[-68, 68].map((tz, i) => (
                <group key={i} position={[0, 0, tz]}>
                  <RigidBody type="fixed" position={[-(br.width * 0.5 + 1.9), 24, 0]}>
                    <mesh castShadow>
                      <boxGeometry args={[2.2, 54, 2.2]} />
                      <meshStandardMaterial color="#9e4032" roughness={0.48} metalness={0.36} />
                    </mesh>
                  </RigidBody>
                  <RigidBody type="fixed" position={[br.width * 0.5 + 1.9, 24, 0]}>
                    <mesh castShadow>
                      <boxGeometry args={[2.2, 54, 2.2]} />
                      <meshStandardMaterial color="#9e4032" roughness={0.48} metalness={0.36} />
                    </mesh>
                  </RigidBody>
                  <mesh position={[0, 48, 0]} castShadow>
                    <boxGeometry args={[br.width + 5.6, 2.4, 2.2]} />
                    <meshStandardMaterial color="#9e4032" roughness={0.48} metalness={0.36} />
                  </mesh>
                </group>
              ))}
              {[-82, -36, 36, 82].map((pz, idx) => {
                const topY = sampleDeckY(pz) - 1.65;
                const bottomY = -7;
                const h = Math.max(2, topY - bottomY);
                return (
                  <mesh key={idx} position={[0, bottomY + h * 0.5, pz]}>
                    <boxGeometry args={[br.width * 0.72, h, 3.6]} />
                    <meshStandardMaterial color="#64748b" roughness={0.85} />
                  </mesh>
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
              const topY = sampleDeckY(pz) - 1.65;
              const bottomY = -7;
              const h = Math.max(2, topY - bottomY);
              return (
                <mesh key={i} position={[0, bottomY + h * 0.5, pz]}>
                  <boxGeometry args={[br.width * 0.65, h, 3.6]} />
                  <meshStandardMaterial
                    color={br.style === 'wood' ? '#78482a' : '#64748b'}
                    roughness={0.88}
                  />
                </mesh>
              );
            })}
          </group>
        );
      })}

      {/* 4. DEPTH-AWARE GERSTNER WATER SHADER */}
      <WaterSystem />

      {/* 6. 136 INSTANCED TRAFFIC SIGNAL GANTRIES + CHUNK-CULLED POLES + ZEBRA CROSSWALKS */}
      <RigidBody type="fixed" colliders={false}>
        {activeSignalColliders.map((m) => (
          <CuboidCollider key={`sig-col-${m.x}-${m.z}`} position={[m.x, m.y + 4.2, m.z]} args={[0.26, 4.2, 0.26]} />
        ))}
      </RigidBody>
      <instancedMesh ref={signalPoleRef} args={[undefined, undefined, signalMasts.length]} castShadow>
        <cylinderGeometry args={[0.2, 0.26, 8.4, 8]} />
        <meshStandardMaterial color="#1f2937" metalness={0.75} roughness={0.35} />
      </instancedMesh>
      <instancedMesh ref={signalArmRef} args={[undefined, undefined, signalMasts.length]}>
        <cylinderGeometry args={[0.1, 0.12, 5.4, 6]} />
        <meshStandardMaterial color="#1f2937" metalness={0.75} roughness={0.35} />
      </instancedMesh>
      <instancedMesh ref={signalHeadRef} args={[undefined, undefined, signalMasts.length]}>
        <boxGeometry args={[3.4, 0.65, 0.55]} />
        <meshStandardMaterial color="#0f172a" roughness={0.6} />
      </instancedMesh>
      <instancedMesh ref={signalNsBulbRef} args={[undefined, undefined, signalMasts.length]}>
        <sphereGeometry args={[0.35, 8, 8]} />
        <meshBasicMaterial />
      </instancedMesh>
      <instancedMesh ref={signalEwBulbRef} args={[undefined, undefined, signalMasts.length]}>
        <sphereGeometry args={[0.35, 8, 8]} />
        <meshBasicMaterial />
      </instancedMesh>
      <instancedMesh ref={crosswalkRef} args={[undefined, undefined, crosswalkStripes.length]} renderOrder={30}>
        <planeGeometry args={[1.1, 2.6]} />
        <meshStandardMaterial
          color="#e2e8f0"
          roughness={0.85}
          polygonOffset
          polygonOffsetFactor={-1}
          polygonOffsetUnits={-100}
        />
      </instancedMesh>

      {/* PHYSICAL STREET LIGHT POLES + CANTILEVER ARMS + BULBS (Chunk-Culled Colliders) */}
      <RigidBody type="fixed" colliders={false}>
        {activeStreetLampColliders.map((l) => (
          <CuboidCollider key={`lamp-col-${l.x}-${l.z}`} position={[l.x, l.y + 3.8, l.z]} args={[0.26, 3.8, 0.26]} />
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
      {lightRoads && <StreetLighting lamps={streetLampPositions} />}
      <instancedMesh ref={streetLampBulbRef} args={[undefined, undefined, streetLampPositions.length]}>
        <boxGeometry args={[0.36, 0.14, 0.6]} />
        <meshBasicMaterial color="#fde68a" />
      </instancedMesh>

      {/* Highway Overhead Directional Gantry Signs (distance-culled outside downtown) */}
      {inChunkRange(0, 0, 920) && [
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
          <RoutePanel side={-1} destination={idx === 0 ? 'Downtown' : idx === 1 ? 'East Midtown' : 'Pacific Coast'} />
          <RoutePanel side={1} destination={idx === 0 ? 'Frostpeak' : idx === 1 ? 'West Hills' : 'Downtown'} />
          <mesh position={[0, 8.2, 0]}>
            <boxGeometry args={[12, 2.2, 0.15]} />
            <meshStandardMaterial color="#15803d" roughness={0.45} />
          </mesh>
        </group>
      ))}

      {/* Downtown Shopping Parking Plaza with Parked Cars */}
      {inChunkRange(210, 70, 760) && <group position={[210, 2.08, 70]}>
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
      </group>}

      <InstancedBuildings
        buildings={buildings}
        isNight={isNight}
        brick={brickTex}
        win0={windowTex0}
        win1={windowTex1}
        apartment={apartmentTex}
        sidewalk={sidewalkTex}
        playerChunkX={playerChunkX}
        playerChunkZ={playerChunkZ}
      />
      <InstancedHouses
        buildings={buildings}
        playerChunkX={playerChunkX}
        playerChunkZ={playerChunkZ}
      />

      {/* 6B. VIBRANT ORIGINAL CITY DISTRICTS (PER-DISTRICT CHUNK-CULLED) */}
      {/* 1) Civic Dome & Metro Hospital Helipad (-210, -210) */}
      {inChunkRange(-210, -210, 420) && (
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
      )}

          {/* 2) Grand Central Shopping Mall (210, 70) */}
      {inChunkRange(210, 70, 420) && (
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
                <meshStandardMaterial color="#38bdf8" roughness={0.14} metalness={0.38} envMapIntensity={1.2} />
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
      )}

          {/* 3) Horizon Street Market & Cafe Umbrellas (70, 210) */}
      {inChunkRange(70, 210, 420) && (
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
      )}

          {/* 4) Verdant Central Public Park & Fountain (210, -210) */}
      {inChunkRange(210, -210, 420) && (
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
      )}

          {/* 5) Sunrise Residential Colony (-210, 210) */}
      {inChunkRange(-210, 210, 420) && (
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
      )}

      {/* 6) Skyline Amusement Park w/ Paved Road Crossing & Pedestrian Frontage Walk (520, 232) */}
      {inChunkRange(520, 232, 460) && (
        <group position={[520, 2, 232]}>
          <mesh position={[0, 0.12, 0]} receiveShadow>
            <boxGeometry args={[90, 0.24, 74]} />
            <meshStandardMaterial color="#475569" roughness={0.88} />
          </mesh>
          {/* Dedicated Roadway Crossing Zebra Stripes & Frontage Plaza Curb Separating Cars From Rides */}
          <mesh position={[0, 0.16, -64]} receiveShadow>
            <boxGeometry args={[32, 0.18, 52]} />
            <meshStandardMaterial color="#334155" roughness={0.86} />
          </mesh>
          {[-12, -8, -4, 0, 4, 8, 12].map((zx) => (
            <mesh key={zx} position={[zx, 0.27, -76]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={31}>
              <planeGeometry args={[1.6, 5.4]} />
              <meshBasicMaterial color="#e2e8f0" />
            </mesh>
          ))}
          {/* Protective Perimeter Curb & Bollards keeping vehicles outside Ferris Wheel / Carousel */}
          <RigidBody type="fixed" colliders={false}>
            <CuboidCollider position={[-28, 0.7, -37.2]} args={[15, 0.7, 0.45]} />
            <CuboidCollider position={[28, 0.7, -37.2]} args={[15, 0.7, 0.45]} />
            <CuboidCollider position={[-45.2, 0.7, 0]} args={[0.45, 0.7, 37]} />
            <CuboidCollider position={[45.2, 0.7, 0]} args={[0.45, 0.7, 37]} />
            <CuboidCollider position={[0, 0.7, 37.2]} args={[45, 0.7, 0.45]} />
          </RigidBody>
          {[-38, -28, -18, 18, 28, 38].map((bx) => (
            <mesh key={bx} position={[bx, 0.55, -37.2]} castShadow>
              <cylinderGeometry args={[0.28, 0.34, 1.1, 8]} />
              <meshStandardMaterial color="#f59e0b" roughness={0.5} />
            </mesh>
          ))}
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
      )}

      {/* 7) Dedicated Stunt Parks, Paved Launch Runways & Glowing Sky Stunt Rings */}
      {freeDrive && STUNT_RAMPS.map((rmp) => {
        if (!inChunkRange(rmp.x, rmp.z, 520)) return null;
        const pitch = Math.atan2(rmp.height, rmp.length);
        const hyp = Math.hypot(rmp.length, rmp.height);
        const baseTerrainY = getTerrainHeight(rmp.x, rmp.z);
        return (
          <group key={rmp.id} position={[rmp.x, baseTerrainY, rmp.z]} rotation={[0, rmp.rotY, 0]}>
            {/* Solid Grounded Causeway Foundation beneath Runway + Approach */}
            <mesh position={[0, -6.9, -rmp.runwayLength * 0.5 - rmp.length * 0.2]} receiveShadow>
              <boxGeometry args={[rmp.width + 2.6, 14.0, rmp.runwayLength + rmp.length * 0.55]} />
              <meshStandardMaterial color="#334155" roughness={0.92} />
            </mesh>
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
              name="stunt-ramp"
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
      {inChunkRange(1162, 480, 820) && (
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
      )}

      {/* VisibleGarages scoped cleanly with physics active within 420m */}
      {visibleGarages.map(({ lm, dist }) =>
        dist <= 620 ? (
          <AnimatedServiceGarage key={lm.id} landmark={lm} isPhysicsActive={dist <= 400} />
        ) : null
      )}

      {/* 7. INDUSTRIAL FACTORIES (PITCHED ROOFS, VENTS), STORAGE TANKS, PIPELINES & POWER PYLONS */}
      {industrialStructures.map((ind, idx) =>
        inChunkRange(ind.x, ind.z, 840) ? (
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
        ) : null
      )}

      {/* Horizontal Cylindrical Storage Tanks & Overhead Industrial Pipe Rack (Reference Image #2) */}
      {inChunkRange(-780, 20, 820) && [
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
      {inChunkRange(-895, -80, 800) && (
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
      )}

      {/* High-Voltage Steel Lattice Electrical Power Pylons (Reference Image #2) */}
      {powerPylons.map((p, idx) =>
        inChunkRange(p.x, p.z, 840) ? (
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
        ) : null
      )}

      {/* Concrete Jersey Highway Barriers */}
      <RigidBody type="fixed" colliders={false}>
        {jerseyBarriers.map((b, i) => (
          <CuboidCollider key={i} position={[b.x, b.y + 0.55, b.z]} rotation={[0, b.rotY, 0]} args={[0.375, 0.55, 3.8]} />
        ))}
      </RigidBody>
      <instancedMesh
        args={[undefined, undefined, jerseyBarriers.length]}
        castShadow
        receiveShadow
        ref={(mesh) => {
          if (!mesh) return;
          const o = new THREE.Object3D();
          jerseyBarriers.forEach((b, i) => {
            o.position.set(b.x, b.y + 0.55, b.z);
            o.rotation.set(0, b.rotY, 0);
            o.updateMatrix();
            mesh.setMatrixAt(i, o.matrix);
          });
          mesh.instanceMatrix.needsUpdate = true;
          mesh.computeBoundingSphere();
        }}
      >
        <boxGeometry args={[0.75, 1.1, 7.6]} />
        <meshStandardMaterial color="#9ca3af" roughness={0.9} metalness={0.04} />
      </instancedMesh>

      {/* Commercial Retail Shops & Strip Plazas */}
      {retailShops.map((shop, idx) => {
        if (!inChunkRange(shop.x, shop.z, 380)) return null;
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
      {residentialHomes.map((hm, idx) =>
        inChunkRange(hm.x, hm.z, 380) ? (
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
        ) : null
      )}

      {[
        { x: -560, z: 60, tex: containerTexRed },
        { x: -560, z: 75, tex: containerTexBlue },
        { x: -585, z: 60, tex: containerTexAmber },
        { x: 1210, z: -220, tex: containerTexRed },
        { x: 1210, z: -240, tex: containerTexBlue },
        { x: 1235, z: -230, tex: containerTexAmber },
      ].map((c, idx) =>
        inChunkRange(c.x, c.z, 760) ? (
          <RigidBody key={idx} type="fixed" position={[c.x, 4.5, c.z]}>
            <mesh castShadow receiveShadow>
              <boxGeometry args={[14, 5, 6]} />
              <meshStandardMaterial map={c.tex} roughness={0.65} metalness={0.35} />
            </mesh>
          </RigidBody>
        ) : null
      )}

      {/* Coastal Lighthouse */}
      {inChunkRange(getCoastlineX(420) - 35, 420, 860) && (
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
      )}

      {/* 8. COUNTRYSIDE FARMS, RED BARN, WHITE PICKET PASTURE & WINDMILLS (SOLID COLLIDERS) */}
      {[
        { x: -1240, z: -140, ref: windmillBladeRef },
        { x: -1380, z: 160, ref: windmillBlade2Ref },
      ].map((wm, idx) =>
        inChunkRange(wm.x, wm.z, 860) ? (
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
        ) : null
      )}

      {/* 9. DESERT SANDSTONE MESAS */}
      {desertMesas.map((m, idx) =>
        inChunkRange(m.x, m.z, 920) ? (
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
        ) : null
      )}

      {/* GPS Map Destination Sky Beacon */}
      <mesh ref={gpsBeaconRef} visible={false}>
        <cylinderGeometry args={[1.6, 2.2, 95, 16, 1, true]} />
        <meshBasicMaterial color="#fbbf24" transparent opacity={0.38} side={THREE.DoubleSide} />
      </mesh>

      {/* Knockable Stunt Traffic Cones (Pedestrians & Signal Police handled by CrowdAndPolice) */}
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
