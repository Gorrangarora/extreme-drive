'use client';

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { damageHits } from '../engine/damage';
import * as THREE from 'three';
import { useGLTF } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  getVehicleById,
  playerModelPath,
  type VehicleCustomization,
  type SpoilerStyle,
} from '../vehicles/catalog';
import { clamp } from '../world/worldMap';
import { liveTelemetry } from '../engine/telemetry';
import { useGameStore } from '../engine/store';
import {
  getBrakeRotorTexture,
  getCarbonFiberTexture,
  getNeonUnderglowTexture,
} from '../engine/textures';
import { getFlakeMap } from '../engine/asphaltMaps';
import { alignLinkBetween, solveTwoBoneIK } from '../physics/ikSolver';
import { createCarShadowMaterial } from '../engine/carShadowShader';

// Preload starter vehicle plus crisp lightweight traffic GLBs so traffic never suspends the world
const TRAFFIC_PRELOAD_PATHS = [
  '/models/fleet/hypercar_valkyrie_gt.glb',
  '/models/cars/car_sierra_sedan_red.glb',
  '/models/cars/sports_coupe_modern_red.glb',
  '/models/cars/sports_gt_fastback_blue.glb',
  '/models/cars/convertible_roadster_red.glb',
  '/models/cars/sports_supercar_wedge_yellow.glb',
  '/models/cars/suv_bronco_blue_offroad.glb',
  '/models/cars/jeep_open_willys_olive.glb',
  '/models/cars/buggy_beach_orange.glb',
  '/models/cars/buggy_dune_sandrail_red.glb',
  '/models/cars/bike_bullet_classic_black.glb',
  '/models/cars/bike_hornet_naked_green.glb',
  '/models/cars/atv_quad_red.glb',
] as const;

for (const glb of TRAFFIC_PRELOAD_PATHS) {
  useGLTF.preload(glb);
}

const UP_AXIS = new THREE.Vector3(0, 1, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const DEFAULT_QUAT = new THREE.Quaternion();

interface VehicleModelProps {
  vehicleId: string;
  customization?: Partial<VehicleCustomization>;
  paintColorOverride?: string;
  wheelSpinRef?: React.MutableRefObject<number>;
  steerAngleRef?: React.MutableRefObject<number>;
  pitchRef?: React.MutableRefObject<number>;
  rollRef?: React.MutableRefObject<number>;
  wheelTravelRef?: React.MutableRefObject<[number, number, number, number]>;
  nitroActiveRef?: React.MutableRefObject<boolean>;
  brakingRef?: React.MutableRefObject<boolean>;
  headlightsOn?: boolean;
  showWeapons?: boolean;
  isInteriorView?: boolean;
  damagePct?: number;
  directionalDamage?: boolean;
  trafficMode?: boolean;
  teamBadgeColor?: string;
  castShadow?: boolean;
  neon?: boolean;
}

function getFinishParams(finish: VehicleCustomization['finish'] = 'metallic') {
  switch (finish) {
    case 'matte':
      return { roughness: 0.68, metalness: 0.18, clearcoat: 0.1, clearcoatRoughness: 0.55, iridescence: 0 };
    case 'gloss':
      return { roughness: 0.11, metalness: 0.34, clearcoat: 1.0, clearcoatRoughness: 0.04, iridescence: 0 };
    case 'chrome':
      return { roughness: 0.06, metalness: 0.94, clearcoat: 1.0, clearcoatRoughness: 0.02, iridescence: 0 };
    case 'iridescent':
      return { roughness: 0.14, metalness: 0.66, clearcoat: 1.0, clearcoatRoughness: 0.04, iridescence: 1.0 };
    case 'carbon':
      return { roughness: 0.24, metalness: 0.45, clearcoat: 0.9, clearcoatRoughness: 0.08, iridescence: 0 };
    case 'metallic':
    default:
      return { roughness: 0.2, metalness: 0.48, clearcoat: 0.95, clearcoatRoughness: 0.07, iridescence: 0 };
  }
}

function buildCustomRimOverlay(
  style: VehicleCustomization['wheelStyle'],
  rimHex: string,
  accentHex: string,
  wheelRadius: number,
  wheelWidth: number,
  rotorTex: THREE.CanvasTexture | null,
  carbonTex: THREE.CanvasTexture | null
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'CustomRimOverlay';

  const zFace = wheelWidth * 0.48;
  const rimR = wheelRadius * (style === 'offroad' || style === 'armored' ? 0.57 : 0.69);

  const rimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(rimHex),
    metalness: style === 'armored' ? 0.48 : style === 'deep_dish' ? 0.92 : 0.82,
    roughness: style === 'offroad' ? 0.32 : style === 'deep_dish' ? 0.1 : 0.18,
    envMapIntensity: 1.75,
  });

  const darkMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#18181b'),
    metalness: 0.55,
    roughness: 0.42,
    map: style === 'aero' ? carbonTex : null,
  });

  const caliperMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(accentHex === '#18181b' || accentHex === '#111827' ? '#ef4444' : accentHex),
    metalness: 0.45,
    roughness: 0.3,
  });

  const rotorMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#cbd5e1'),
    map: rotorTex,
    metalness: 0.82,
    roughness: 0.28,
    emissive: new THREE.Color('#ea580c'),
    emissiveIntensity: 0,
  });

  // Drilled brake rotor + caliper tucked behind spokes
  const rotor = new THREE.Mesh(new THREE.CylinderGeometry(rimR * 0.78, rimR * 0.78, 0.018, 24), rotorMat);
  rotor.name = 'BrakeRotor';
  rotor.rotation.x = Math.PI / 2;
  rotor.position.z = zFace - 0.042;
  group.add(rotor);

  const caliper = new THREE.Mesh(new THREE.BoxGeometry(rimR * 0.26, rimR * 0.42, 0.042), caliperMat);
  caliper.position.set(rimR * 0.52, rimR * 0.14, zFace - 0.03);
  caliper.rotation.z = -0.25;
  group.add(caliper);

  // Outer rim barrel lip
  const lip = new THREE.Mesh(
    new THREE.TorusGeometry(rimR * 0.94, rimR * (style === 'deep_dish' ? 0.1 : 0.07), 10, 28),
    rimMat
  );
  lip.position.z = zFace + (style === 'deep_dish' ? 0.012 : 0.002);
  group.add(lip);

  // Hub center cap
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(rimR * 0.18, rimR * 0.21, 0.03, 16), rimMat);
  hub.rotation.x = Math.PI / 2;
  hub.position.z = zFace + 0.006;
  group.add(hub);

  if (style === 'aero') {
    // Carbon aero turbofan disc + cooling vanes
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(rimR * 0.92, rimR * 0.92, 0.016, 28), darkMat);
    disc.rotation.x = Math.PI / 2;
    disc.position.z = zFace + 0.004;
    group.add(disc);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const fin = new THREE.Mesh(new THREE.BoxGeometry(rimR * 0.34, 0.014, 0.016), rimMat);
      fin.position.set(Math.cos(a) * rimR * 0.62, Math.sin(a) * rimR * 0.62, zFace + 0.012);
      fin.rotation.z = a + 0.35;
      group.add(fin);
    }
  } else if (style === 'armored') {
    // Riveted tactical armored wheel plate
    const shield = new THREE.Mesh(new THREE.CylinderGeometry(rimR * 0.86, rimR * 0.86, 0.02, 8), darkMat);
    shield.rotation.x = Math.PI / 2;
    shield.position.z = zFace + 0.005;
    group.add(shield);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.026, 6), rimMat);
      bolt.rotation.x = Math.PI / 2;
      bolt.position.set(Math.cos(a) * rimR * 0.68, Math.sin(a) * rimR * 0.68, zFace + 0.012);
      group.add(bolt);
    }
  } else if (style === 'offroad') {
    // 6-spoke chunky offroad + beadlock bolts
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const sp = new THREE.Mesh(new THREE.BoxGeometry(rimR * 0.84, 0.042, 0.022), rimMat);
      sp.position.set(Math.cos(a) * rimR * 0.45, Math.sin(a) * rimR * 0.45, zFace + 0.002);
      sp.rotation.z = a;
      group.add(sp);
    }
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.018, 6), darkMat);
      bolt.rotation.x = Math.PI / 2;
      bolt.position.set(Math.cos(a) * rimR * 0.92, Math.sin(a) * rimR * 0.92, zFace + 0.012);
      group.add(bolt);
    }
  } else if (style === 'deep_dish') {
    // Stepped deep dish barrel + 5 sculpted star spokes
    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(rimR * 0.91, rimR * 0.86, 0.06, 24, 1, true),
      rimMat
    );
    barrel.rotation.x = Math.PI / 2;
    barrel.position.z = zFace - 0.015;
    group.add(barrel);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const sp = new THREE.Mesh(new THREE.BoxGeometry(rimR * 0.82, 0.036, 0.022), rimMat);
      sp.position.set(Math.cos(a) * rimR * 0.42, Math.sin(a) * rimR * 0.42, zFace - 0.012);
      sp.rotation.z = a;
      group.add(sp);
    }
  } else {
    // 'sport' — forged 10-spoke split Y-spoke racing wheel
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      for (const offset of [-0.14, 0.14]) {
        const sp = new THREE.Mesh(new THREE.BoxGeometry(rimR * 0.84, 0.018, 0.02), rimMat);
        const midA = a + offset * 0.5;
        sp.position.set(Math.cos(midA) * rimR * 0.46, Math.sin(midA) * rimR * 0.46, zFace + 0.004);
        sp.rotation.z = a + offset;
        group.add(sp);
      }
    }
  }

  // One mesh per material (rotor stays separate for brake glow) to cut draw calls
  const batches = new Map<THREE.Material, THREE.BufferGeometry[]>();
  for (const part of [...group.children] as THREE.Mesh[]) {
    if (part.name === 'BrakeRotor') continue;
    part.updateMatrix();
    const mat = part.material as THREE.Material;
    batches.set(mat, [...(batches.get(mat) ?? []), part.geometry.clone().applyMatrix4(part.matrix)]);
    part.geometry.dispose();
    group.remove(part);
  }
  batches.forEach((geos, mat) => {
    group.add(new THREE.Mesh(mergeGeometries(geos), mat));
    geos.forEach((g) => g.dispose());
  });

  return group;
}

interface BakedTrafficModel {
  paintGeo: THREE.BufferGeometry | null;
  accentGeo: THREE.BufferGeometry | null;
  glassGeo: THREE.BufferGeometry | null;
  trimGeo: THREE.BufferGeometry | null;
}

const BAKED_TRAFFIC_CACHE = new Map<string, BakedTrafficModel>();
const TRAFFIC_PAINT_MAT_CACHE = new Map<string, THREE.MeshStandardMaterial>();
const TRAFFIC_GLASS_MAT = new THREE.MeshStandardMaterial({
  color: '#1e293b',
  roughness: 0.12,
  metalness: 0.65,
  transparent: true,
  opacity: 0.62,
});
const TRAFFIC_TRIM_MAT = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.64,
  metalness: 0.24,
});

function getTrafficPaintMat(hex: string): THREE.MeshStandardMaterial {
  let m = TRAFFIC_PAINT_MAT_CACHE.get(hex);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color: hex,
      roughness: 0.24,
      metalness: 0.52,
      envMapIntensity: 1.2,
    });
    TRAFFIC_PAINT_MAT_CACHE.set(hex, m);
  }
  return m;
}

function extractBucketGeo(
  mesh: THREE.Mesh,
  matToRoot: THREE.Matrix4,
  withVertexColor: boolean,
  overrideHex?: string
): THREE.BufferGeometry | null {
  const src = mesh.geometry;
  if (!src?.attributes?.position) return null;
  const g = src.index ? src.toNonIndexed() : src.clone();
  for (const attr of Object.keys(g.attributes)) {
    if (attr !== 'position' && attr !== 'normal') {
      g.deleteAttribute(attr);
    }
  }
  g.applyMatrix4(matToRoot);
  if (!g.attributes.normal) g.computeVertexNormals();
  if (withVertexColor) {
    const count = g.attributes.position.count;
    const col = new THREE.Color(overrideHex ?? '#334155');
    if (!overrideHex) {
      const m = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      if (m && 'color' in m && (m as THREE.MeshStandardMaterial).color) {
        col.copy((m as THREE.MeshStandardMaterial).color);
      }
    }
    const cols = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      cols[i * 3] = col.r;
      cols[i * 3 + 1] = col.g;
      cols[i * 3 + 2] = col.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  }
  return g;
}

function getBakedTrafficModel(modelPath: string, scene: THREE.Group): BakedTrafficModel {
  const cached = BAKED_TRAFFIC_CACHE.get(modelPath);
  if (cached) return cached;

  scene.updateMatrixWorld(true);
  const rootInv = scene.matrixWorld.clone().invert();
  const matToRoot = new THREE.Matrix4();

  const paintParts: THREE.BufferGeometry[] = [];
  const accentParts: THREE.BufferGeometry[] = [];
  const glassParts: THREE.BufferGeometry[] = [];
  const trimParts: THREE.BufferGeometry[] = [];

  scene.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    matToRoot.multiplyMatrices(rootInv, mesh.matrixWorld);
    if (mesh.name === 'Body_paint') {
      const piece = extractBucketGeo(mesh, matToRoot, false);
      if (piece) paintParts.push(piece);
    } else if (mesh.name === 'Body_paint2') {
      const piece = extractBucketGeo(mesh, matToRoot, false);
      if (piece) accentParts.push(piece);
    } else if (mesh.name === 'Body_glass') {
      const piece = extractBucketGeo(mesh, matToRoot, false);
      if (piece) glassParts.push(piece);
    } else {
      const override = mesh.name.includes('_tyre') ? '#1c1d22' : undefined;
      const piece = extractBucketGeo(mesh, matToRoot, true, override);
      if (piece) trimParts.push(piece);
    }
  });

  const mergeAndDispose = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry | null => {
    if (parts.length === 0) return null;
    const merged = mergeGeometries(parts, false);
    for (const p of parts) p.dispose();
    return merged ?? null;
  };

  const baked: BakedTrafficModel = {
    paintGeo: mergeAndDispose(paintParts),
    accentGeo: mergeAndDispose(accentParts),
    glassGeo: mergeAndDispose(glassParts),
    trimGeo: mergeAndDispose(trimParts),
  };
  BAKED_TRAFFIC_CACHE.set(modelPath, baked);
  return baked;
}

const BAKED_BIKE_RIDER_GEO_CACHE = new Map<string, THREE.BufferGeometry>();

function getBakedBikeRiderGeo(isBullet: boolean, isAtv: boolean): THREE.BufferGeometry {
  const key = `${isBullet ? 'b' : 's'}:${isAtv ? 'a' : 'n'}`;
  const cached = BAKED_BIKE_RIDER_GEO_CACHE.get(key);
  if (cached) return cached;

  const pieces: THREE.BufferGeometry[] = [];
  const pushPiece = (geo: THREE.BufferGeometry, x: number, y: number, z: number, hex: string) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    for (const attr of Object.keys(g.attributes)) {
      if (attr !== 'position' && attr !== 'normal') g.deleteAttribute(attr);
    }
    g.translate(x, y, z);
    if (!g.attributes.normal) g.computeVertexNormals();
    const col = new THREE.Color(hex);
    const n = g.attributes.position.count;
    const cols = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      cols[i * 3] = col.r;
      cols[i * 3 + 1] = col.g;
      cols[i * 3 + 2] = col.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    pieces.push(g);
  };

  const baseY = isAtv ? 0.68 : isBullet ? 0.72 : 0.77;
  const baseZ = isAtv ? -0.18 : isBullet ? -0.2 : -0.15;
  const jacket = isBullet ? '#451a03' : '#1e293b';

  pushPiece(new THREE.BoxGeometry(0.28, 0.36, 0.24), 0, baseY + 0.16, baseZ, jacket);
  pushPiece(new THREE.BoxGeometry(0.11, 0.32, 0.16), -0.16, baseY - 0.16, baseZ + 0.1, '#1e3a5f');
  pushPiece(new THREE.BoxGeometry(0.11, 0.32, 0.16), 0.16, baseY - 0.16, baseZ + 0.1, '#1e3a5f');
  pushPiece(new THREE.SphereGeometry(0.135, 10, 8), 0, baseY + 0.56, baseZ + 0.04, isBullet ? '#18181b' : '#f1f5f9');

  const merged = mergeGeometries(pieces, false);
  for (const p of pieces) p.dispose();
  BAKED_BIKE_RIDER_GEO_CACHE.set(key, merged);
  return merged;
}

function TrafficVehicleMesh({
  vehicleId,
  paintColorOverride,
  customization,
}: Pick<VehicleModelProps, 'vehicleId' | 'paintColorOverride' | 'customization'>) {
  const def = getVehicleById(vehicleId);
  const modelPath = customization?.factoryGlbPath ?? def.glbPath;
  const gltf = useGLTF(modelPath);
  const baked = useMemo(() => getBakedTrafficModel(modelPath, gltf.scene), [modelPath, gltf.scene]);
  const paintHex = paintColorOverride ?? customization?.paintColor ?? def.defaultColor;
  const paintMat = useMemo(() => getTrafficPaintMat(paintHex), [paintHex]);
  const accentMat = useMemo(() => getTrafficPaintMat(def.accentColor), [def.accentColor]);
  const isAtvOrBike = def.category === 'bike' || def.id.startsWith('atv-quad');
  const riderGeo = useMemo(
    () => (isAtvOrBike ? getBakedBikeRiderGeo(def.id.startsWith('bike-bullet'), def.id.startsWith('atv-quad')) : null),
    [isAtvOrBike, def.id]
  );

  return (
    <group>
      {baked.paintGeo && <mesh geometry={baked.paintGeo} material={paintMat} />}
      {baked.accentGeo && <mesh geometry={baked.accentGeo} material={accentMat} />}
      {baked.glassGeo && <mesh geometry={baked.glassGeo} material={TRAFFIC_GLASS_MAT} />}
      {baked.trimGeo && <mesh geometry={baked.trimGeo} material={TRAFFIC_TRIM_MAT} />}
      {riderGeo && <mesh geometry={riderGeo} material={TRAFFIC_TRIM_MAT} />}
    </group>
  );
}

export function VehicleModel(props: VehicleModelProps) {
  if (props.trafficMode) {
    return (
      <TrafficVehicleMesh
        vehicleId={props.vehicleId}
        paintColorOverride={props.paintColorOverride}
        customization={props.customization}
      />
    );
  }
  return <HeroVehicleModel {...props} />;
}

function HeroVehicleModel({
  vehicleId,
  customization,
  paintColorOverride,
  wheelSpinRef,
  steerAngleRef,
  pitchRef,
  rollRef,
  wheelTravelRef,
  nitroActiveRef,
  brakingRef,
  headlightsOn,
  showWeapons = true,
  isInteriorView = false,
  damagePct = 0,
  directionalDamage = false,
  trafficMode = false,
  teamBadgeColor,
  castShadow = true,
  neon = true,
}: VehicleModelProps) {
  const def = useMemo(() => getVehicleById(vehicleId), [vehicleId]);
  const gltf = useGLTF(playerModelPath(def));
  const weather = useGameStore((s) => s.weather);

  const bodyTiltGroupRef = useRef<THREE.Group>(null);
  const flameLeftRef = useRef<THREE.Group>(null);
  const flameRightRef = useRef<THREE.Group>(null);
  const steeringWheelRef = useRef<THREE.Group>(null);
  const wiperRef = useRef<THREE.Mesh>(null);
  const rpmGaugeFillRef = useRef<THREE.Mesh>(null);
  const mgBarrelsLeftRef = useRef<THREE.Group>(null);
  const mgBarrelsRightRef = useRef<THREE.Group>(null);
  const occupantHeadRef = useRef<THREE.Group>(null);

  const carbonTex = useMemo(() => (typeof document !== 'undefined' ? getCarbonFiberTexture() : null), []);
  const rotorTex = useMemo(() => (typeof document !== 'undefined' ? getBrakeRotorTexture() : null), []);
  const underglowTex = useMemo(() => (typeof document !== 'undefined' ? getNeonUnderglowTexture() : null), []);

  const tmpSpinQuatRef = useRef(new THREE.Quaternion());
  const tmpSteerQuatRef = useRef(new THREE.Quaternion());
  const shadowMeshRef = useRef<THREE.Mesh>(null);
  const shadowMat = useMemo(
    () =>
      createCarShadowMaterial(
        def.dimensions.width * 0.5,
        def.dimensions.length * 0.5,
        def.category === 'bike'
      ),
    [def.dimensions.width, def.dimensions.length, def.category]
  );
  const shadowWorldQuat = useMemo(() => new THREE.Quaternion(), []);
  const shadowShiftVec = useMemo(() => new THREE.Vector3(), []);
  useEffect(() => () => shadowMat.dispose(), [shadowMat]);

  // Articulated 2-Bone & Strut Suspension IK linkage mesh refs (4 corners x 5 mechanical links)
  const ikLinkRefs = useRef<
    Array<{
      lowerArm: THREE.Mesh | null;
      upperArm: THREE.Mesh | null;
      shockBody: THREE.Mesh | null;
      pistonRod: THREE.Mesh | null;
      tieRod: THREE.Mesh | null;
    }>
  >(
    Array.from({ length: 4 }, () => ({
      lowerArm: null,
      upperArm: null,
      shockBody: null,
      pistonRod: null,
      tieRod: null,
    }))
  );

  const ikScratch = useMemo(
    () => ({
      hub: new THREE.Vector3(),
      lowerInboard: new THREE.Vector3(),
      lowerBall: new THREE.Vector3(),
      shockTop: new THREE.Vector3(),
      rockerJoint: new THREE.Vector3(),
      rockerEnd: new THREE.Vector3(),
      pole: new THREE.Vector3(),
      midPt: new THREE.Vector3(),
      rackAnchor: new THREE.Vector3(),
      tieKnuckle: new THREE.Vector3(),
      cylGeo: new THREE.CylinderGeometry(0.022, 0.022, 1, 7),
      armMat: new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.78, roughness: 0.34 }),
      strutMat: new THREE.MeshStandardMaterial({ color: '#dc2626', metalness: 0.45, roughness: 0.38 }),
      pistonMat: new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.92, roughness: 0.14 }),
    }),
    []
  );
  useEffect(() => {
    return () => {
      ikScratch.cylGeo.dispose();
      ikScratch.armMat.dispose();
      ikScratch.strutMat.dispose();
      ikScratch.pistonMat.dispose();
    };
  }, [ikScratch]);

  const taillightMatRefs = useRef<THREE.MeshStandardMaterial[]>([]);
  const headlightMatRefs = useRef<THREE.MeshStandardMaterial[]>([]);
  const indicatorMatRefs = useRef<THREE.MeshStandardMaterial[]>([]);
  const rotorMatRefs = useRef<THREE.MeshStandardMaterial[]>([]);
  const brakeHeatRef = useRef(0);

  const paintColor = paintColorOverride ?? customization?.paintColor ?? def.defaultColor;
  const finish = customization?.finish ?? 'metallic';
  const factoryWheelHex = def.id === 'suv-bronco-blue-offroad' ? '#c89628' : '#e4e4e7';
  const wheelColor = customization?.wheelColor ?? factoryWheelHex;
  const wheelStyle = customization?.wheelStyle ?? 'sport';
  const spoiler: SpoilerStyle = customization?.spoiler ?? 'none';
  const neonColor = customization?.neonColor ?? '#06b6d4';

  const clonedScene = useMemo(() => {
    const clone = gltf.scene.clone(true);
    clone.traverse((obj) => {
      obj.userData.basePos = obj.position.clone();
      obj.userData.baseRot = obj.rotation.clone();
      obj.userData.baseQuat = obj.quaternion.clone();
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = castShadow;
        mesh.receiveShadow = true;
        if (Array.isArray(mesh.material)) {
          mesh.material = mesh.material.map((m) => m.clone());
        } else if (mesh.material) {
          mesh.material = mesh.material.clone();
        }
      }
    });
    return clone;
  }, [gltf.scene, castShadow]);

  useEffect(() => {
    return () => {
      clonedScene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          if (Array.isArray(m.material)) m.material.forEach((mm) => mm.dispose());
          else m.material?.dispose();
        }
      });
    };
  }, [clonedScene]);

  const wheelRefs = useMemo(() => {
    return {
      fl: clonedScene.getObjectByName('Wheel_FL') ?? clonedScene.getObjectByName('Wheel_F'),
      fr: clonedScene.getObjectByName('Wheel_FR'),
      rl: clonedScene.getObjectByName('Wheel_RL') ?? clonedScene.getObjectByName('Wheel_R'),
      rr: clonedScene.getObjectByName('Wheel_RR'),
    };
  }, [clonedScene]);

  // Apply PBR Paint, Clearcoat, Iridescent/Carbon Finish, Custom 3D Wheel Overlays & Cockpit Filtering
  useLayoutEffect(() => {
    const { roughness, metalness, clearcoat, clearcoatRoughness, iridescence } = getFinishParams(finish);
    const basePaint = new THREE.Color(paintColor);
    if (damagePct > 0.25) {
      basePaint.lerp(new THREE.Color('#27272a'), clamp((damagePct - 0.25) * 0.8, 0, 0.7));
    }
    const accentHex = customization?.accentColor ?? def.accentColor;

    taillightMatRefs.current = [];
    headlightMatRefs.current = [];
    indicatorMatRefs.current = [];
    rotorMatRefs.current = [];

    const usesRimOverlay = def.category !== 'bike' && def.id !== 'jeep-expedition';
    const createdOverlays: THREE.Group[] = [];

    // Remove any previous custom rim overlays before rebuilding
    for (const w of [wheelRefs.fl, wheelRefs.fr, wheelRefs.rl, wheelRefs.rr]) {
      if (!w) continue;
      const old = w.getObjectByName('CustomRimOverlay');
      if (old) w.remove(old);
    }

    clonedScene.traverse((obj) => {
      const bp = obj.userData.basePos as THREE.Vector3 | undefined;
      const br = obj.userData.baseRot as THREE.Euler | undefined;
      if (bp && !obj.name.startsWith('Wheel_')) obj.position.copy(bp);
      if (br && !obj.name.startsWith('Wheel_')) obj.rotation.copy(br);

      // Cockpit interior view hides window tint and static GLB dash/seat on 4-wheelers
      if (
        isInteriorView &&
        (obj.name === 'Body_glass' ||
          (def.category !== 'bike' && (obj.name === 'Body_dash' || obj.name === 'Body_seat')))
      ) {
        obj.visible = false;
      } else {
        obj.visible = true;
      }

      // Visible progressive structural crash damage (crumpled bumper, skewed plate, buckled trim)
      if (damagePct > 0.18 && !isInteriorView && !directionalDamage) {
        const sev = clamp((damagePct - 0.18) / 0.82, 0, 1);
        if (obj.name === 'Body_bumper') {
          obj.rotation.z += sev * 0.08;
          obj.rotation.x += sev * 0.06;
          obj.position.y -= sev * 0.05;
        } else if (obj.name === 'Body_plate') {
          obj.rotation.z -= sev * 0.18;
          obj.position.y -= sev * 0.03;
        } else if (obj.name === 'Body_chrome' && damagePct > 0.35) {
          obj.rotation.z += sev * 0.04;
        }
      }

      if (!(obj as THREE.Mesh).isMesh) return;
      const mesh = obj as THREE.Mesh;
      const mat = mesh.material as THREE.MeshStandardMaterial;
      if (!mat) return;

      if (mesh.name === 'JeepPaint') {
        mat.color.copy(basePaint);
        mat.envMapIntensity = 1.35;
        mat.roughness = Math.min(1, 0.76 + damagePct * 0.24);
      } else if (mesh.name.includes('_tyre')) {
        mat.roughness = 0.82;
        mat.metalness = 0;
        mat.envMapIntensity = 0.4;
      } else if (mesh.name === 'Body_paint') {
        const prevMat = mesh.material as THREE.Material;
        if (trafficMode) {
          mesh.material = new THREE.MeshStandardMaterial({
            color: basePaint,
            roughness: 0.24,
            metalness: 0.52,
            envMapIntensity: 1.25,
          });
        } else {
          const scratchRough = damagePct > 0.25 ? (damagePct - 0.2) * 0.55 : 0;
          const isCarbon = finish === 'carbon';
          mesh.material = new THREE.MeshPhysicalMaterial({
            color: isCarbon ? new THREE.Color('#ffffff').lerp(basePaint, 0.35) : basePaint,
            map: isCarbon ? carbonTex : null,
            vertexColors: mat.vertexColors,
            roughnessMap: mat.roughnessMap,
            metalnessMap: mat.metalnessMap,
            roughness: clamp(roughness + scratchRough, 0.05, 0.95),
            metalness: metalness * (1 - damagePct * 0.45),
            clearcoat: clearcoat * (1 - damagePct * 0.75),
            clearcoatRoughness,
            iridescence: iridescence * (1 - damagePct * 0.8),
            iridescenceIOR: 1.48,
            ...({ iridescenceThicknessMinimum: 140, iridescenceThicknessMaximum: 520 } as object),
            envMapIntensity: finish === 'matte' ? 1.05 : 1.78,
            side: THREE.DoubleSide,
          });
          // Metallic flake sparkle (only where the model has UVs)
          if (finish === 'metallic' && mesh.geometry.attributes.uv) {
            const paint = mesh.material as THREE.MeshPhysicalMaterial;
            paint.normalMap = getFlakeMap();
            paint.normalScale.set(0.09, 0.09);
            paint.clearcoatNormalScale.set(0, 0);
          }
        }
        prevMat?.dispose();
      } else if (mesh.name === 'Body_paint2') {
        const prevMat = mesh.material as THREE.Material;
        const stripeCol = new THREE.Color(accentHex);
        mesh.material = trafficMode
          ? new THREE.MeshStandardMaterial({
              color: stripeCol,
              roughness: 0.28,
              metalness: 0.45,
            })
          : new THREE.MeshPhysicalMaterial({
              color: stripeCol,
              vertexColors: mat.vertexColors,
              roughnessMap: mat.roughnessMap,
              metalnessMap: mat.metalnessMap,
              roughness: clamp(roughness + 0.04, 0.06, 0.9),
              metalness: metalness * 0.78,
              clearcoat: clearcoat * (1 - damagePct * 0.6),
              clearcoatRoughness,
              envMapIntensity: 1.65,
              side: THREE.DoubleSide,
            });
        prevMat?.dispose();
      } else if (mesh.name === 'Body_glass') {
        if (!trafficMode) {
          const prevMat = mesh.material as THREE.Material;
          const shattered = damagePct > 0.45;
          mesh.material = new THREE.MeshPhysicalMaterial({
            color: shattered ? '#64748b' : '#0f172a',
            roughness: shattered ? 0.4 : 0.04,
            metalness: shattered ? 0.08 : 0.22,
            clearcoat: shattered ? 0.2 : 1.0,
            clearcoatRoughness: shattered ? 0.35 : 0.02,
            reflectivity: 0.98,
            ior: 1.52,
            envMapIntensity: 1.9,
            transparent: true,
            opacity: shattered ? 0.72 : 0.58,
            side: THREE.DoubleSide,
          });
          prevMat?.dispose();
        }
      } else if (
        !trafficMode &&
        usesRimOverlay &&
        mesh.name.startsWith('Wheel_') &&
        !mesh.name.includes('_tyre')
      ) {
        // Hide stock wheel rim/hub meshes on player/hero 4-wheelers and replace with custom forged rims
        mesh.visible = false;
      } else if (
        mesh.name.includes('_alloy') ||
        mesh.name.includes('_gold') ||
        mesh.name.includes('_wwhite') ||
        mesh.name.includes('_rim') ||
        (mesh.name.startsWith('Wheel_') && mesh.name.includes('_chrome'))
      ) {
        if (wheelColor.toLowerCase() !== factoryWheelHex.toLowerCase()) {
          mat.color.set(wheelColor);
        }
        mat.metalness = 0.8;
        mat.roughness = 0.2;
        mat.envMapIntensity = 1.65;
      } else if (mesh.name === 'Body_seat' && ['convertible_roadster', 'buggy_beach'].includes(def.modelPrefix)) {
        mat.color.set(accentHex);
      } else if (mesh.name === 'Body_tail') {
        if (!mat.emissive || mat.emissive.getHex() === 0) {
          mat.emissive = new THREE.Color('#991b1b');
        }
        taillightMatRefs.current.push(mat);
      } else if (mesh.name === 'Body_head') {
        if (!mat.emissive || mat.emissive.getHex() === 0) {
          mat.emissive = new THREE.Color('#fef3c7');
        }
        headlightMatRefs.current.push(mat);
      } else if (mesh.name === 'Body_amber') {
        if (!mat.emissive || mat.emissive.getHex() === 0) {
          mat.emissive = new THREE.Color('#d97706');
        }
        indicatorMatRefs.current.push(mat);
      }
    });

    if (usesRimOverlay && !trafficMode) {
      for (const w of [wheelRefs.fl, wheelRefs.fr, wheelRefs.rl, wheelRefs.rr]) {
        if (!w) continue;
        const overlay = buildCustomRimOverlay(
          wheelStyle,
          wheelColor,
          accentHex,
          def.dimensions.wheelRadius,
          def.dimensions.wheelWidth,
          rotorTex,
          carbonTex
        );
        w.add(overlay);
        const rMesh = overlay.getObjectByName('BrakeRotor') as THREE.Mesh | undefined;
        if (rMesh?.material) {
          rotorMatRefs.current.push(rMesh.material as THREE.MeshStandardMaterial);
        }
        createdOverlays.push(overlay);
      }
    }

    return () => {
      for (const grp of createdOverlays) {
        grp.parent?.remove(grp);
        grp.traverse((c) => {
          if ((c as THREE.Mesh).isMesh) {
            const cm = c as THREE.Mesh;
            cm.geometry?.dispose();
            if (Array.isArray(cm.material)) cm.material.forEach((mm) => mm.dispose());
            else cm.material?.dispose();
          }
        });
      }
    };
  }, [
    directionalDamage, trafficMode, clonedScene,
    paintColor,
    finish,
    wheelColor,
    factoryWheelHex,
    wheelStyle,
    damagePct,
    isInteriorView,
    customization?.accentColor,
    def.accentColor,
    def.id,
    def.modelPrefix,
    def.category,
    def.dimensions.wheelRadius,
    def.dimensions.wheelWidth,
    wheelRefs,
    carbonTex,
    rotorTex,
  ]);

  // Crash dents appear where the car was actually hit
  const dentKey = Math.round(damagePct * 100);
  useEffect(() => {
    if (dentKey <= 0 || !directionalDamage) return;
    clonedScene.updateWorldMatrix(true, true);
    const toRoot = clonedScene.matrixWorld.clone().invert();
    const parts: Array<{ mesh: THREE.Mesh; rel: THREE.Matrix4 }> = [];
    const box = new THREE.Box3();
    clonedScene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || !mesh.name.startsWith('Body_')) return;
      const rel = toRoot.clone().multiply(mesh.matrixWorld);
      mesh.geometry.computeBoundingBox();
      box.union(mesh.geometry.boundingBox!.clone().applyMatrix4(rel));
      parts.push({ mesh, rel });
    });
    if (!parts.length) return;
    const mid = box.getCenter(new THREE.Vector3());
    const half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    const severity = Math.min(1, 0.35 + dentKey / 100);
    const v = new THREE.Vector3();
    const dented = parts.map(({ mesh, rel }) => {
      const original = mesh.geometry; // shared with the model cache, so never edit it
      const geo = original.clone();
      const src = original.attributes.position;
      const back = rel.clone().invert();
      const out = new Float32Array(src.count * 3);
      for (let n = 0; n < src.count; n++) {
        v.fromBufferAttribute(src, n).applyMatrix4(rel);
        const nx = (v.x - mid.x) / half.x;
        const nz = (v.z - mid.z) / half.z;
        let w = 0;
        for (const hit of damageHits) w = Math.max(w, (1 - Math.hypot(nx - hit.x, nz - hit.z) / (0.5 + hit.s * 0.6)) * (0.35 + 0.65 * hit.s));
        const crumple = 0.7 + 0.3 * Math.sin(v.x * 19 + v.y * 23 + v.z * 17);
        const push = w * w * severity * crumple * 0.28;
        v.x += (mid.x - v.x) * push;
        v.z += (mid.z - v.z) * push;
        v.applyMatrix4(back).toArray(out, n * 3);
      }
      geo.setAttribute('position', new THREE.BufferAttribute(out, 3));
      geo.computeVertexNormals();
      mesh.geometry = geo;
      return [mesh, original] as const;
    });
    return () => {
      for (const [mesh, original] of dented) {
        mesh.geometry.dispose();
        mesh.geometry = original;
      }
    };
  }, [clonedScene, dentKey, directionalDamage]);

  useFrame((state, delta) => {
    if (trafficMode) return;

    const spin = wheelSpinRef?.current ?? 0;
    const steer = steerAngleRef?.current ?? 0;
    const isNitro = nitroActiveRef?.current ?? false;
    const isBraking = brakingRef?.current ?? false;
    const lightsActive = headlightsOn ?? (liveTelemetry.isNight || weather === 'rain' || weather === 'fog');
    const travel = wheelTravelRef?.current;

    for (const tMat of taillightMatRefs.current) {
      tMat.emissiveIntensity = isBraking ? 5.5 : lightsActive ? 1.4 : 0.25;
    }

    const targetHeat = isBraking && liveTelemetry.speedKmh > 35 ? 1 : 0;
    brakeHeatRef.current = THREE.MathUtils.lerp(
      brakeHeatRef.current,
      targetHeat,
      targetHeat > brakeHeatRef.current ? Math.min(1, delta * 3.5) : Math.min(1, delta * 1.4)
    );
    for (const rMat of rotorMatRefs.current) {
      rMat.emissiveIntensity = brakeHeatRef.current * 1.85;
    }

    // Broken/flickering headlamp when heavily damaged
    const hlFlicker =
      damagePct > 0.72 ? 0.08 : damagePct > 0.48 && Math.sin(state.clock.elapsedTime * 34) > 0.15 ? 0.15 : 1;
    for (let hi = 0; hi < headlightMatRefs.current.length; hi++) {
      headlightMatRefs.current[hi].emissiveIntensity = (lightsActive ? 3.8 : 0.55) * hlFlicker;
    }

    // Spin twin 6-barrel rotary miniguns while firing
    if (showWeapons && liveTelemetry.isFiringMg) {
      if (mgBarrelsLeftRef.current) mgBarrelsLeftRef.current.rotation.z += delta * 36;
      if (mgBarrelsRightRef.current) mgBarrelsRightRef.current.rotation.z -= delta * 36;
    }

    if (steeringWheelRef.current) {
      steeringWheelRef.current.rotation.z = -steer * (def.category === 'bike' ? 0.45 : 2.1);
    }
    if (occupantHeadRef.current) {
      occupantHeadRef.current.rotation.y = steer * 0.28;
    }

    if (wiperRef.current) {
      wiperRef.current.rotation.z =
        weather === 'rain' ? Math.sin(state.clock.elapsedTime * 6.5) * 0.55 : 0.48;
    }

    if (rpmGaugeFillRef.current) {
      const rpmPct = clamp((liveTelemetry.rpm - 800) / 7600, 0.06, 1);
      rpmGaugeFillRef.current.scale.x = rpmPct;
    }

    // Turn indicator pulse on hard cornering
    const blinkOn = Math.sin(state.clock.elapsedTime * 11) > 0;
    const indIntensity = Math.abs(steer) > 0.35 && blinkOn ? 2.6 : 0.35;
    for (const iMat of indicatorMatRefs.current) {
      iMat.emissiveIntensity = indIntensity;
    }

    // Animate car-module GLB wheels while preserving their native glTF baseQuat axle orientation
    const animateWheel = (
      wheel: THREE.Object3D | undefined,
      travelOffset: number | undefined,
      steerRad: number,
      axleSign: 1 | -1
    ) => {
      if (!wheel) return;
      const basePos = wheel.userData.basePos as THREE.Vector3 | undefined;
      const baseQuat = (wheel.userData.baseQuat as THREE.Quaternion | undefined) ?? DEFAULT_QUAT;
      const baseY = basePos ? basePos.y : def.dimensions.wheelRadius;
      wheel.position.y = Math.max(baseY * 0.82, baseY + (travelOffset ?? 0));

      tmpSpinQuatRef.current.setFromAxisAngle(Z_AXIS, spin * axleSign);
      wheel.quaternion.copy(baseQuat).multiply(tmpSpinQuatRef.current);
      if (steerRad !== 0) {
        tmpSteerQuatRef.current.setFromAxisAngle(UP_AXIS, steerRad);
        wheel.quaternion.premultiply(tmpSteerQuatRef.current);
      }
    };

    const frontSteer = steer * 0.44;
    animateWheel(wheelRefs.fl, travel?.[0], frontSteer, 1);
    animateWheel(wheelRefs.fr, travel?.[1], frontSteer, -1);
    animateWheel(wheelRefs.rl, travel?.[2], 0, 1);
    animateWheel(wheelRefs.rr, travel?.[3], 0, -1);

    // Solve 2-Bone & Telescoping Strut + Steering Tie-Rod IK for all 4 corners (visual-only)
    if (!trafficMode && def.category !== 'bike') {
      const wheelList = [wheelRefs.fl, wheelRefs.fr, wheelRefs.rl, wheelRefs.rr];
      for (let wi = 0; wi < 4; wi++) {
        const w = wheelList[wi];
        const links = ikLinkRefs.current[wi];
        if (!w || !links) continue;
        const basePos = w.userData.basePos as THREE.Vector3 | undefined;
        if (!basePos) continue;

        const side = Math.sign(w.position.x || basePos.x || (wi % 2 === 0 ? 1 : -1));
        const isFront = wi < 2;
        const hubX = w.position.x;
        const hubY = w.position.y;
        const hubZ = w.position.z;
        const halfSpan = Math.abs(hubX) * 0.46;

        ikScratch.hub.set(hubX - side * 0.08, hubY, hubZ);
        ikScratch.lowerInboard.set(hubX - side * halfSpan, basePos.y - 0.04, hubZ);
        ikScratch.lowerBall.set(hubX - side * 0.07, hubY - 0.05, hubZ);
        ikScratch.shockTop.set(hubX - side * (halfSpan * 0.85), basePos.y + 0.36, hubZ);
        ikScratch.pole.set(side * 0.2, 0.98, 0).normalize();

        // Analytic 2-Bone pushrod/rocker linkage solving target on wheel carrier
        const pushLen = Math.max(0.22, halfSpan * 0.72);
        solveTwoBoneIK(
          ikScratch.shockTop,
          ikScratch.hub,
          ikScratch.pole,
          pushLen,
          pushLen,
          ikScratch.rockerJoint,
          ikScratch.rockerEnd
        );

        if (links.lowerArm) {
          alignLinkBetween(links.lowerArm, ikScratch.lowerInboard, ikScratch.lowerBall, 1.15);
        }
        if (links.upperArm) {
          alignLinkBetween(links.upperArm, ikScratch.rockerJoint, ikScratch.rockerEnd, 0.85);
        }
        ikScratch.midPt.copy(ikScratch.shockTop).lerp(ikScratch.hub, 0.48);
        if (links.shockBody) {
          alignLinkBetween(links.shockBody, ikScratch.shockTop, ikScratch.midPt, 1.55);
        }
        if (links.pistonRod) {
          alignLinkBetween(links.pistonRod, ikScratch.midPt, ikScratch.hub, 0.8);
        }
        if (links.tieRod && isFront) {
          const rackShift = -frontSteer * 0.14;
          const knuckleFwd = Math.cos(frontSteer) * -0.14;
          const knuckleLat = Math.sin(frontSteer) * -0.14;
          ikScratch.rackAnchor.set(hubX - side * halfSpan + rackShift, basePos.y + 0.01, hubZ - 0.14);
          ikScratch.tieKnuckle.set(hubX - side * 0.06 + knuckleLat, hubY + 0.01, hubZ + knuckleFwd);
          alignLinkBetween(links.tieRod, ikScratch.rackAnchor, ikScratch.tieKnuckle, 0.75);
        }
      }
    }

    if (bodyTiltGroupRef.current) {
      let stuntPitch = 0;
      let stuntRoll = 0;
      let stuntSquashY = 0;
      if (wheelTravelRef && liveTelemetry.stuntAnimAt > 0) {
        const elapsedMs = performance.now() - liveTelemetry.stuntAnimAt;
        if (elapsedMs >= 0 && elapsedMs < 920) {
          const p = elapsedMs / 920;
          const spring = Math.exp(-p * 4.4) * Math.sin(p * Math.PI * 3.4);
          if (
            liveTelemetry.stuntAnimType === 'air' ||
            liveTelemetry.stuntAnimType === 'flip' ||
            liveTelemetry.stuntAnimType === 'ring'
          ) {
            stuntSquashY = clamp(-spring * 0.14, -0.12, 0.1);
            stuntPitch = -spring * 0.08;
            stuntRoll = spring * 0.05;
          } else {
            stuntRoll = spring * 0.075;
            stuntSquashY = Math.abs(spring) * 0.05;
          }
        }
      }

      const targetPitch = (pitchRef?.current ?? 0) + stuntPitch;
      const leanBias =
        def.category === 'bike'
          ? -steer * clamp(liveTelemetry.speedKmh / 100, 0, 1) * 0.36
          : 0;
      const targetRoll = (rollRef?.current ?? 0) + leanBias + stuntRoll;
      bodyTiltGroupRef.current.rotation.x = THREE.MathUtils.lerp(
        bodyTiltGroupRef.current.rotation.x,
        targetPitch,
        0.16
      );
      bodyTiltGroupRef.current.rotation.z = THREE.MathUtils.lerp(
        bodyTiltGroupRef.current.rotation.z,
        targetRoll,
        0.16
      );
      bodyTiltGroupRef.current.position.y = THREE.MathUtils.lerp(
        bodyTiltGroupRef.current.position.y,
        stuntSquashY,
        0.24
      );
    }

    if (flameLeftRef.current && flameRightRef.current) {
      const flicker = isNitro ? 0.85 + Math.sin(state.clock.elapsedTime * 55) * 0.35 : 0;
      flameLeftRef.current.scale.set(1, flicker, 1);
      flameRightRef.current.scale.set(1, flicker, 1);
      flameLeftRef.current.visible = isNitro;
      flameRightRef.current.visible = isNitro;
    }

    // Update procedural SDF Car Contact + Directional Sun Shadow Shader
    if (shadowMeshRef.current && !isInteriorView) {
      const sunAngle = ((liveTelemetry.timeOfDay - 6) / 24) * Math.PI * 2;
      const sunElev = Math.max(0.28, Math.sin(sunAngle));
      const daylight = THREE.MathUtils.clamp((Math.sin(sunAngle) + 0.2) / 0.85, 0, 1);
      const stretch = clamp(0.45 / sunElev, 0.22, 0.95) * (0.35 + 0.65 * daylight);
      shadowShiftVec.set(-Math.cos(sunAngle), 0, -0.18).normalize().multiplyScalar(stretch);
      if (shadowMeshRef.current.parent) {
        shadowMeshRef.current.parent.getWorldQuaternion(shadowWorldQuat);
        shadowShiftVec.applyQuaternion(shadowWorldQuat.invert());
      }
      shadowMat.uniforms.uLocalSunShift.value.set(shadowShiftVec.x, -shadowShiftVec.z);
      shadowMat.uniforms.uOpacity.value = 0.48 + daylight * 0.36;
      const avgTravel = travel
        ? (travel[0] + travel[1] + travel[2] + travel[3]) * 0.25
        : 0;
      shadowMat.uniforms.uAirSoftness.value = clamp(-avgTravel * 4.2, 0, 0.85);
    }
  });

  const halfL = def.dimensions.length * 0.5;
  const trunkY = def.dimensions.height * 0.62;
  const spoilerTwist = damagePct > 0.5 ? (damagePct - 0.5) * 0.35 : 0;
  const isBronco = def.id.startsWith('suv-bronco');
  const isAtvOrBike = def.category === 'bike' || def.id.startsWith('atv-quad');
  const dashAnchorY =
    def.cockpitAnchor?.dashY ?? (def.category === 'bike' ? 0.92 : isBronco ? 1.32 : 1.01);
  const dashAnchorZ =
    def.cockpitAnchor?.dashZ ?? (def.category === 'bike' ? 0.42 : isBronco ? 1.18 : 0.88);
  const driverSideX =
    def.cockpitAnchor?.driverX ?? (def.category === 'bike' ? 0 : isBronco ? 0.36 : 0.3);
  const isBulletBike = def.id.startsWith('bike-bullet');
  const isAtvQuad = def.id.startsWith('atv-quad');
  const driverEyeY = def.cockpitAnchor?.eyeY ?? clamp(def.dimensions.height * 0.72, 0.96, 1.48);
  const driverEyeZ = def.cockpitAnchor?.eyeZ ?? 0.02;
  const jacketColor = isBulletBike
    ? '#451a03'
    : def.category === 'bike'
      ? '#1e293b'
      : paintColor === '#0f172a'
        ? '#1d4ed8'
        : '#1f2937';

  const [mgX, mgY, mgZ] = def.weaponMount.mgOffset;
  const [msX, msY, msZ] = def.weaponMount.missileOffset;

  return (
    <group>
      <group ref={bodyTiltGroupRef}>
        <primitive object={clonedScene} />

        {/* Articulated Human Motorcycle / Bullet / ATV Rider or Seated Car Driver */}
        {!isInteriorView && isAtvOrBike && (
          <group
            name="motorcycle_rider"
            position={[
              0,
              isAtvQuad ? 0.68 : isBulletBike ? 0.72 : 0.77,
              isAtvQuad ? -0.18 : isBulletBike ? -0.2 : -0.15,
            ]}
          >
            {/* Pelvis & Riding Boots on Pegs */}
            <mesh position={[0, 0, 0]} castShadow={castShadow}>
              <boxGeometry args={[0.26, 0.14, 0.24]} />
              <meshStandardMaterial color="#1e293b" roughness={0.85} />
            </mesh>
            {[-1, 1].map((side) => {
              const hipX = side * (isAtvQuad ? 0.19 : 0.13);
              return (
                <group key={`leg-${side}`}>
                  <mesh
                    position={[hipX, -0.12, 0.14]}
                    rotation={[0.92, side * -0.12, side * -0.14]}
                    castShadow={castShadow}
                  >
                    <capsuleGeometry args={[0.068, 0.22, 4, 8]} />
                    <meshStandardMaterial color="#1e3a5f" roughness={0.88} />
                  </mesh>
                  <mesh
                    position={[hipX * 1.32, -0.32, 0.1]}
                    rotation={[-0.26, 0, 0]}
                    castShadow={castShadow}
                  >
                    <capsuleGeometry args={[0.056, 0.24, 4, 8]} />
                    <meshStandardMaterial color="#111827" roughness={0.75} />
                  </mesh>
                  <mesh position={[hipX * 1.34, -0.45, 0.16]}>
                    <boxGeometry args={[0.09, 0.08, 0.18]} />
                    <meshStandardMaterial color="#09090b" roughness={0.65} />
                  </mesh>
                </group>
              );
            })}

            {/* Torso Leaning Over Fuel Tank & Extended Arms Gripping Handlebars */}
            <group position={[0, 0.08, 0.02]} rotation={[isBulletBike ? 0.18 : isAtvQuad ? 0.22 : 0.36, 0, 0]}>
              <mesh position={[0, 0.22, 0]} castShadow={castShadow}>
                <capsuleGeometry args={[0.145, 0.28, 4, 8]} />
                <meshStandardMaterial color={jacketColor} roughness={0.62} />
              </mesh>
              <mesh position={[0, 0.34, 0.02]}>
                <boxGeometry args={[0.38, 0.1, 0.18]} />
                <meshStandardMaterial color={jacketColor} roughness={0.6} />
              </mesh>
              {[-1, 1].map((side) => (
                <group key={`arm-${side}`} position={[side * 0.2, 0.31, 0.02]}>
                  <mesh
                    position={[side * 0.02, -0.04, 0.19]}
                    rotation={[1.18, 0, side * -0.14]}
                    castShadow={castShadow}
                  >
                    <capsuleGeometry args={[0.046, 0.34, 4, 8]} />
                    <meshStandardMaterial color={jacketColor} roughness={0.65} />
                  </mesh>
                  <mesh position={[side * 0.05, -0.08, 0.38]}>
                    <sphereGeometry args={[0.045, 8, 8]} />
                    <meshStandardMaterial color="#18181b" roughness={0.55} />
                  </mesh>
                </group>
              ))}

              {/* Rider Helmet & Tinted Visor (Cruiser Jet Helmet on Bullet, Sport Integral on Hornet) */}
              <group ref={occupantHeadRef} position={[0, 0.52, 0.03]}>
                <mesh castShadow={castShadow}>
                  <sphereGeometry args={[0.135, 14, 12]} />
                  <meshPhysicalMaterial
                    color={isBulletBike ? '#18181b' : '#f1f5f9'}
                    roughness={0.2}
                    metalness={0.35}
                    clearcoat={0.9}
                  />
                </mesh>
                <mesh position={[0, 0.015, 0.105]} rotation={[0.1, 0, 0]}>
                  <boxGeometry args={[0.18, 0.085, 0.08]} />
                  <meshPhysicalMaterial
                    color={isBulletBike ? '#b45309' : '#0f172a'}
                    roughness={0.08}
                    metalness={0.85}
                    clearcoat={1}
                  />
                </mesh>
                {!isBulletBike && (
                  <mesh position={[0, 0.11, -0.05]} rotation={[-0.2, 0, 0]}>
                    <boxGeometry args={[0.06, 0.03, 0.12]} />
                    <meshStandardMaterial color={def.accentColor} roughness={0.4} />
                  </mesh>
                )}
              </group>
            </group>
          </group>
        )}

        {!isInteriorView && !isAtvOrBike && (
          <group name="car_driver" position={[driverSideX, driverEyeY - 0.04, driverEyeZ]}>
            <group ref={occupantHeadRef} position={[0, 0, 0]}>
              <mesh castShadow={castShadow}>
                <sphereGeometry args={[0.105, 12, 10]} />
                <meshStandardMaterial color="#d4a373" roughness={0.72} />
              </mesh>
              <mesh position={[0, 0.04, -0.02]}>
                <sphereGeometry args={[0.108, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55]} />
                <meshStandardMaterial color="#1f2937" roughness={0.85} />
              </mesh>
              <mesh position={[0, 0.015, 0.095]}>
                <boxGeometry args={[0.13, 0.035, 0.03]} />
                <meshStandardMaterial color="#09090b" roughness={0.2} metalness={0.8} />
              </mesh>
            </group>
            <mesh position={[0, -0.24, -0.04]} rotation={[0.12, 0, 0]}>
              <capsuleGeometry args={[0.125, 0.24, 4, 8]} />
              <meshStandardMaterial color={jacketColor} roughness={0.7} />
            </mesh>
            {[-1, 1].map((side) => (
              <mesh
                key={`carm-${side}`}
                position={[side * 0.14, -0.18, 0.12]}
                rotation={[1.15, 0, side * -0.15]}
              >
                <capsuleGeometry args={[0.038, 0.25, 4, 8]} />
                <meshStandardMaterial color={jacketColor} roughness={0.7} />
              </mesh>
            ))}
          </group>
        )}

        {/* Articulated Mechanical Suspension & Steering Tie-Rod IK Rig (Visual Only) */}
        {!trafficMode && def.category !== 'bike' && !isInteriorView && (
          <group name="suspension_ik_rig">
            {[0, 1, 2, 3].map((wi) => (
              <group key={`ik-${wi}`}>
                <mesh
                  ref={(m) => {
                    ikLinkRefs.current[wi].lowerArm = m;
                  }}
                  geometry={ikScratch.cylGeo}
                  material={ikScratch.armMat}
                />
                <mesh
                  ref={(m) => {
                    ikLinkRefs.current[wi].upperArm = m;
                  }}
                  geometry={ikScratch.cylGeo}
                  material={ikScratch.armMat}
                />
                <mesh
                  ref={(m) => {
                    ikLinkRefs.current[wi].shockBody = m;
                  }}
                  geometry={ikScratch.cylGeo}
                  material={ikScratch.strutMat}
                />
                <mesh
                  ref={(m) => {
                    ikLinkRefs.current[wi].pistonRod = m;
                  }}
                  geometry={ikScratch.cylGeo}
                  material={ikScratch.pistonMat}
                />
                {wi < 2 && (
                  <mesh
                    ref={(m) => {
                      ikLinkRefs.current[wi].tieRod = m;
                    }}
                    geometry={ikScratch.cylGeo}
                    material={ikScratch.pistonMat}
                  />
                )}
              </group>
            ))}
          </group>
        )}

        {/* Toggleable Hood Twin 6-Barrel Rotary Miniguns & Roof Homing Missile Pod */}
        {showWeapons && (
          <group name="mounted_weapons_suite">
            {[-1, 1].map((side) => {
              const isLeft = side > 0;
              const bx = isLeft ? mgX : -mgX;
              const mgScale = isAtvOrBike ? 0.65 : 1;
              return (
                <group
                  key={`mg-${side}`}
                  position={[bx, mgY, mgZ]}
                  scale={[mgScale, mgScale, mgScale]}
                >
                  <mesh position={[0, -0.02, -0.06]} castShadow={castShadow}>
                    <boxGeometry args={[0.12, 0.06, 0.24]} />
                    <meshStandardMaterial color="#18181b" metalness={0.65} roughness={0.45} />
                  </mesh>
                  <mesh position={[0, 0.03, 0.02]} castShadow={castShadow}>
                    <boxGeometry args={[0.11, 0.09, 0.22]} />
                    <meshStandardMaterial color="#334155" metalness={0.82} roughness={0.32} />
                  </mesh>
                  <mesh position={[side * 0.08, 0.02, -0.02]}>
                    <boxGeometry args={[0.065, 0.1, 0.14]} />
                    <meshStandardMaterial color="#3f6212" roughness={0.65} />
                  </mesh>
                  <group
                    ref={isLeft ? mgBarrelsLeftRef : mgBarrelsRightRef}
                    position={[0, 0.035, 0.3]}
                  >
                    {[0, 1, 2, 3, 4, 5].map((bi) => {
                      const a = (bi / 6) * Math.PI * 2;
                      return (
                        <mesh
                          key={bi}
                          position={[Math.cos(a) * 0.022, Math.sin(a) * 0.022, 0]}
                          rotation={[Math.PI / 2, 0, 0]}
                        >
                          <cylinderGeometry args={[0.007, 0.007, 0.42, 6]} />
                          <meshStandardMaterial color="#94a3b8" metalness={0.88} roughness={0.22} />
                        </mesh>
                      );
                    })}
                    <mesh position={[0, 0, 0.16]} rotation={[Math.PI / 2, 0, 0]}>
                      <cylinderGeometry args={[0.038, 0.038, 0.04, 12]} />
                      <meshStandardMaterial color="#111827" metalness={0.75} roughness={0.35} />
                    </mesh>
                  </group>
                </group>
              );
            })}

            {!isInteriorView && (
              <group
                position={[msX, msY, msZ]}
                scale={isAtvOrBike ? [0.46, 0.46, 0.5] : [1, 1, 1]}
              >
                <mesh position={[0, -0.03, 0]} castShadow={castShadow}>
                  <boxGeometry args={[0.52, 0.07, 0.64]} />
                  <meshStandardMaterial color="#18181b" metalness={0.6} roughness={0.45} />
                </mesh>
                {[-0.14, 0.14].map((tx, ti) =>
                  [0.06, 0.16].map((ty, ri) => (
                    <group key={`tube-${ti}-${ri}`} position={[tx, ty, 0.04]}>
                      <mesh rotation={[Math.PI / 2, 0, 0]} castShadow={castShadow}>
                        <cylinderGeometry args={[0.044, 0.044, 0.72, 12]} />
                        <meshStandardMaterial color="#334155" metalness={0.82} roughness={0.3} />
                      </mesh>
                      <mesh position={[0, 0, 0.36]} rotation={[Math.PI / 2, 0, 0]}>
                        <cylinderGeometry args={[0.028, 0.02, 0.07, 10]} />
                        <meshStandardMaterial color="#dc2626" emissive="#7f1d1d" emissiveIntensity={0.6} />
                      </mesh>
                    </group>
                  ))
                )}
              </group>
            )}
          </group>
        )}

        {/* Dynamic Spoiler & Carbon Aero Kit (4-wheel cars, coupes & SUVs) */}
        {!isAtvOrBike && !def.cockpitAnchor?.openTop && spoiler === 'gt_wing' && (
          <group position={[0, trunkY + 0.14, -halfL + 0.3]} rotation={[0, 0, spoilerTwist]}>
            {/* Primary Carbon Upper Wing Element */}
            <mesh castShadow={castShadow} position={[0, 0.2, 0]} rotation={[-0.08, 0, 0]}>
              <boxGeometry args={[def.dimensions.width * 0.88, 0.038, 0.28]} />
              <meshPhysicalMaterial
                color="#d4d4d8"
                map={carbonTex}
                roughness={0.2}
                metalness={0.55}
                clearcoat={0.95}
              />
            </mesh>
            {/* Secondary Lower Flap */}
            <mesh castShadow={castShadow} position={[0, 0.13, 0.08]}>
              <boxGeometry args={[def.dimensions.width * 0.84, 0.024, 0.12]} />
              <meshPhysicalMaterial color="#18181b" roughness={0.28} metalness={0.7} clearcoat={0.7} />
            </mesh>
            {/* Wing Endplates */}
            <mesh position={[-def.dimensions.width * 0.44, 0.17, 0]}>
              <boxGeometry args={[0.028, 0.22, 0.34]} />
              <meshPhysicalMaterial color={paintColor} roughness={0.2} metalness={0.6} clearcoat={0.9} />
            </mesh>
            <mesh position={[def.dimensions.width * 0.44, 0.17, 0]}>
              <boxGeometry args={[0.028, 0.22, 0.34]} />
              <meshPhysicalMaterial color={paintColor} roughness={0.2} metalness={0.6} clearcoat={0.9} />
            </mesh>
            {/* Swan-Neck Struts */}
            <mesh position={[-0.42, 0.04, 0.06]} rotation={[0.25, 0, 0]}>
              <boxGeometry args={[0.042, 0.32, 0.15]} />
              <meshStandardMaterial color="#18181b" roughness={0.35} metalness={0.85} />
            </mesh>
            <mesh position={[0.42, 0.04, 0.06]} rotation={[0.25, 0, 0]}>
              <boxGeometry args={[0.042, 0.32, 0.15]} />
              <meshStandardMaterial color="#18181b" roughness={0.35} metalness={0.85} />
            </mesh>
          </group>
        )}

        {!isAtvOrBike && !def.cockpitAnchor?.openTop && spoiler === 'lip' && (
          <mesh castShadow={castShadow} position={[0, trunkY + 0.05, -halfL + 0.16]} rotation={[0, 0, spoilerTwist]}>
            <boxGeometry args={[def.dimensions.width * 0.78, 0.06, 0.14]} />
            <meshPhysicalMaterial color={paintColor} roughness={0.18} metalness={0.65} clearcoat={1} />
          </mesh>
        )}

        {!isAtvOrBike && !def.cockpitAnchor?.openTop && spoiler === 'ducktail' && (
          <mesh castShadow={castShadow} position={[0, trunkY + 0.09, -halfL + 0.18]} rotation={[-0.35, 0, spoilerTwist]}>
            <boxGeometry args={[def.dimensions.width * 0.8, 0.14, 0.16]} />
            <meshPhysicalMaterial color={paintColor} roughness={0.18} metalness={0.65} clearcoat={1} />
          </mesh>
        )}

        {!isAtvOrBike && spoiler === 'combat_rack' && (
          <group position={[0, trunkY + 0.16, -halfL + 0.44]}>
            <mesh castShadow={castShadow}>
              <boxGeometry args={[def.dimensions.width * 0.74, 0.1, 0.3]} />
              <meshStandardMaterial color="#3f3f46" roughness={0.5} metalness={0.8} />
            </mesh>
          </group>
        )}

        {/* Carbon Front Aero Splitter & Rear Diffuser when Aero Kit Equipped */}
        {!isAtvOrBike &&
          spoiler !== 'none' &&
          spoiler !== 'combat_rack' &&
          (def.category === 'supercar' ||
            def.category === 'racing' ||
            def.category === 'muscle' ||
            def.category === 'sports' ||
            def.category === 'sedan') && (
            <group>
              <mesh position={[0, 0.13, halfL - 0.04]} castShadow={castShadow}>
                <boxGeometry args={[def.dimensions.width * 0.86, 0.032, 0.24]} />
                <meshPhysicalMaterial
                  color="#d4d4d8"
                  map={carbonTex}
                  roughness={0.22}
                  metalness={0.45}
                  clearcoat={0.9}
                />
              </mesh>
              <mesh position={[0, 0.16, -halfL + 0.06]} castShadow={castShadow}>
                <boxGeometry args={[def.dimensions.width * 0.76, 0.08, 0.22]} />
                <meshPhysicalMaterial
                  color="#d4d4d8"
                  map={carbonTex}
                  roughness={0.25}
                  metalness={0.4}
                  clearcoat={0.8}
                />
              </mesh>
            </group>
          )}

        {/* Dual-Layer Nitro Exhaust Plasma Cones */}
        <group
          ref={flameLeftRef}
          position={[-0.36, def.dimensions.wheelRadius * 0.75, -halfL - 0.28]}
          rotation={[Math.PI / 2, 0, 0]}
          visible={false}
        >
          <mesh>
            <coneGeometry args={[0.11, 1.05, 12]} />
            <meshBasicMaterial color="#38bdf8" transparent opacity={0.88} blending={THREE.AdditiveBlending} depthWrite={false} />
          </mesh>
          <mesh position={[0, 0.14, 0]}>
            <coneGeometry args={[0.055, 0.65, 10]} />
            <meshBasicMaterial color="#ffffff" transparent opacity={0.95} blending={THREE.AdditiveBlending} depthWrite={false} />
          </mesh>
        </group>
        <group
          ref={flameRightRef}
          position={[0.36, def.dimensions.wheelRadius * 0.75, -halfL - 0.28]}
          rotation={[Math.PI / 2, 0, 0]}
          visible={false}
        >
          <mesh>
            <coneGeometry args={[0.11, 1.05, 12]} />
            <meshBasicMaterial color="#38bdf8" transparent opacity={0.88} blending={THREE.AdditiveBlending} depthWrite={false} />
          </mesh>
          <mesh position={[0, 0.14, 0]}>
            <coneGeometry args={[0.055, 0.65, 10]} />
            <meshBasicMaterial color="#ffffff" transparent opacity={0.95} blending={THREE.AdditiveBlending} depthWrite={false} />
          </mesh>
        </group>

        {/* Radial Ground Underglow Pool & Side Neon Rocker LED Strips */}
        <mesh visible={neon} position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[def.dimensions.width * 1.35, def.dimensions.length * 1.08]} />
          <meshBasicMaterial
            color={neonColor}
            map={underglowTex}
            transparent
            opacity={0.55}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
          />
        </mesh>
        {neon && !isAtvOrBike && (
          <>
            <mesh position={[def.dimensions.width * 0.46, 0.11, 0]}>
              <boxGeometry args={[0.025, 0.025, def.dimensions.length * 0.56]} />
              <meshBasicMaterial color={neonColor} />
            </mesh>
            <mesh position={[-def.dimensions.width * 0.46, 0.11, 0]}>
              <boxGeometry args={[0.025, 0.025, def.dimensions.length * 0.56]} />
              <meshBasicMaterial color={neonColor} />
            </mesh>
          </>
        )}

        {/* Interior Cockpit Dashboard Rig (Cars, Broncos & Bikes) */}
        {isInteriorView && (
          <group position={[0, dashAnchorY, dashAnchorZ]}>
            {def.category !== 'bike' && (
              <>
                <mesh position={[0, -0.05, 0.2]}>
                  <boxGeometry args={[def.dimensions.width * 0.74, 0.14, 0.44]} />
                  <meshStandardMaterial color="#111827" roughness={0.82} />
                </mesh>
                <mesh position={[0, 0.025, -0.02]}>
                  <boxGeometry args={[def.dimensions.width * 0.7, 0.02, 0.03]} />
                  <meshStandardMaterial color="#64748b" metalness={0.85} roughness={0.25} />
                </mesh>
                <mesh position={[-0.08, 0.065, 0.03]}>
                  <boxGeometry args={[0.26, 0.13, 0.04]} />
                  <meshStandardMaterial color="#0f172a" roughness={0.3} metalness={0.5} />
                </mesh>
                <mesh position={[-0.08, 0.065, 0.008]} rotation={[0, Math.PI, 0]}>
                  <planeGeometry args={[0.22, 0.1]} />
                  <meshBasicMaterial color="#0ea5e9" />
                </mesh>
                <mesh position={[driverSideX, 0.125, 0.11]}>
                  <boxGeometry args={[0.32, 0.11, 0.12]} />
                  <meshStandardMaterial color="#090d16" roughness={0.8} />
                </mesh>
                <mesh position={[def.dimensions.width * 0.39, 0.28, 0.04]} rotation={[-0.38, 0, 0.14]}>
                  <boxGeometry args={[0.044, 0.62, 0.048]} />
                  <meshStandardMaterial color="#1e293b" roughness={0.75} />
                </mesh>
                <mesh position={[-def.dimensions.width * 0.39, 0.28, 0.04]} rotation={[-0.38, 0, -0.14]}>
                  <boxGeometry args={[0.044, 0.62, 0.048]} />
                  <meshStandardMaterial color="#1e293b" roughness={0.75} />
                </mesh>
                <mesh ref={wiperRef} position={[0.1, 0.05, 0.42]} rotation={[0, 0, 0.48]}>
                  <boxGeometry args={[0.42, 0.018, 0.015]} />
                  <meshStandardMaterial color="#0f172a" />
                </mesh>
              </>
            )}

            <mesh position={[driverSideX, 0.115, 0.05]}>
              <boxGeometry args={[0.28, 0.085, 0.03]} />
              <meshStandardMaterial color="#090d16" emissive="#0369a1" emissiveIntensity={0.55} />
            </mesh>
            <mesh
              ref={rpmGaugeFillRef}
              position={[driverSideX, 0.132, 0.033]}
              rotation={[0, Math.PI, 0]}
            >
              <planeGeometry args={[0.22, 0.02]} />
              <meshBasicMaterial color="#22d3ee" />
            </mesh>
            <mesh
              position={[driverSideX - 0.07, 0.095, 0.033]}
              rotation={[0, Math.PI, 0]}
            >
              <circleGeometry args={[0.021, 16]} />
              <meshBasicMaterial color="#38bdf8" />
            </mesh>
            <mesh
              position={[driverSideX + 0.07, 0.095, 0.033]}
              rotation={[0, Math.PI, 0]}
            >
              <circleGeometry args={[0.021, 16]} />
              <meshBasicMaterial color="#f59e0b" />
            </mesh>

            <group
              ref={steeringWheelRef}
              position={[driverSideX, 0.075, -0.05]}
              rotation={[0.22, 0, 0]}
            >
              <mesh>
                <torusGeometry args={[0.155, 0.021, 10, 26]} />
                <meshStandardMaterial color="#111827" roughness={0.62} />
              </mesh>
              <mesh position={[0, 0.155, 0]}>
                <boxGeometry args={[0.032, 0.044, 0.045]} />
                <meshStandardMaterial color="#ef4444" roughness={0.45} />
              </mesh>
              <mesh>
                <boxGeometry args={[0.28, 0.034, 0.02]} />
                <meshStandardMaterial color="#334155" metalness={0.75} roughness={0.32} />
              </mesh>
              <mesh position={[0, -0.055, 0]}>
                <boxGeometry args={[0.04, 0.12, 0.02]} />
                <meshStandardMaterial color="#dc2626" metalness={0.45} roughness={0.4} />
              </mesh>
              <mesh>
                <cylinderGeometry args={[0.045, 0.045, 0.032, 16]} />
                <meshStandardMaterial color="#0f172a" roughness={0.5} metalness={0.5} />
              </mesh>
            </group>
          </group>
        )}

        {/* Team Indicator Halo */}
        {teamBadgeColor && (
          <mesh position={[0, def.dimensions.height + 0.45, 0]}>
            <octahedronGeometry args={[0.24, 0]} />
            <meshBasicMaterial color={teamBadgeColor} />
          </mesh>
        )}
      </group>

      {/* Level Ground-Projected Custom GLSL Car Contact & Cast Shadow Shader */}
      {!isInteriorView && (
        <mesh
          ref={shadowMeshRef}
          position={[0, 0.025, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          renderOrder={11}
          material={shadowMat}
        >
          <planeGeometry args={[def.dimensions.width * 2.25, def.dimensions.length * 1.9]} />
        </mesh>
      )}
    </group>
  );
}
