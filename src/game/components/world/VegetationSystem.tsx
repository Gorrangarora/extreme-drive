'use client';

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useWorldModel } from './useWorldModel';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { CuboidCollider, RigidBody } from '@react-three/rapier';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  BRIDGES,
  CHUNK_GRID_COUNT,
  CHUNK_SIZE,
  FOREST_LAKES,
  STUNT_RAMPS,
  TUNNELS,
  WATER_LEVEL,
  WORLD_HALF_SIZE,
  WORLD_LANDMARKS,
  clamp,
  getBiomeAt,
  getClosestRoad,
  getRiverCenterZ,
  getRiverHalfWidth,
  getRoadSplineCache,
  getTerrainHeight,
} from '../../world/worldMap';
import { generatePoissonDisk2D } from '../../world/poissonScatter';
import { useGameStore } from '../../engine/store';
import { liveTelemetry } from '../../engine/telemetry';

type TreeSpecies = 'conifer' | 'snow_conifer' | 'broadleaf' | 'blossom';

interface TreeItem {
  x: number;
  y: number;
  z: number;
  scale: number;
  rotY: number;
  species: TreeSpecies;
  tint: string;
}

interface PalmItem {
  x: number;
  y: number;
  z: number;
  scale: number;
  rotY: number;
  lean: number;
}

interface CactusItem {
  x: number;
  y: number;
  z: number;
  scale: number;
  rotY: number;
}

interface RockItem {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  rot: number;
  variant: 0 | 1 | 2;
  tint: string;
}

interface BushItem {
  x: number;
  y: number;
  z: number;
  scale: number;
  rotY: number;
  tint: string;
}

interface GrassItem {
  x: number;
  y: number;
  z: number;
  scaleXZ: number;
  scaleY: number;
  rotY: number;
  tint: string;
}

interface ChunkVegBucket {
  key: string;
  cx: number;
  cz: number;
  trees: TreeItem[];
  conifers: TreeItem[];
  wideConifers: TreeItem[];
  snowCaps: TreeItem[];
  broadleafs: TreeItem[];
  birches: TreeItem[];
  palms: PalmItem[];
  cacti: CactusItem[];
  rocks: RockItem[];
  bushes: BushItem[];
  grass: GrassItem[];
}

const SHARED_WIND_UNIFORMS = {
  uWindTime: { value: 0 },
  uWindStrength: { value: 1 },
};

function injectVegetationWindShader(
  mat: THREE.MeshStandardMaterial,
  opts: {
    yMin: number;
    yMax: number;
    swayAmp: number;
    flutterAmp: number;
    backlight?: boolean;
  }
) {
  mat.userData.skipSurfaceDetail = true;
  mat.customProgramCacheKey = () =>
    `ed-veg-wind-${opts.yMin}-${opts.yMax}-${opts.swayAmp}-${opts.flutterAmp}-${opts.backlight ? 1 : 0}`;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = SHARED_WIND_UNIFORMS.uWindTime;
    shader.uniforms.uWindStrength = SHARED_WIND_UNIFORMS.uWindStrength;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uWindTime;
        uniform float uWindStrength;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec3 vegBase = vec3(0.0);
        #ifdef USE_INSTANCING
          vegBase = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        #else
          vegBase = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        #endif
        float hSpan = max(0.05, float(${opts.yMax.toFixed(2)}) - float(${opts.yMin.toFixed(2)}));
        float hNorm = clamp((position.y - float(${opts.yMin.toFixed(2)})) / hSpan, 0.0, 1.0);
        float bend = hNorm * hNorm;
        float gustPhase = vegBase.x * 0.052 + vegBase.z * 0.036 + uWindTime * 1.85;
        float crossPhase = vegBase.z * 0.095 - vegBase.x * 0.041 + uWindTime * 2.75;
        float gust = sin(gustPhase) * 0.65 + sin(crossPhase) * 0.35;
        float flutter = sin(uWindTime * 5.6 + vegBase.x * 1.7 + vegBase.z * 1.3 + position.y * 2.4) * float(${opts.flutterAmp.toFixed(3)}) * hNorm;
        transformed.x += (gust * float(${opts.swayAmp.toFixed(3)}) + flutter) * bend * uWindStrength;
        transformed.z += (cos(crossPhase * 0.85) * float(${(opts.swayAmp * 0.6).toFixed(3)}) + flutter * 0.7) * bend * uWindStrength;`
      );

    if (opts.backlight) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
          float leafBack = pow(max(dot(-normalize(vViewPosition), directionalLights[0].direction), 0.0), 3.6);
          reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * leafBack * 0.32;
        #endif`
      );
    }
  };
}

function buildCrossedGrassGeometry(): THREE.BufferGeometry {
  const blades: THREE.BufferGeometry[] = [];
  for (let b = 0; b < 3; b++) {
    const yaw = (b / 3) * Math.PI + (b % 2) * 0.2;
    const tilt = 0.14 + (b % 2) * 0.1;
    const offsetX = Math.cos(yaw * 2.1) * 0.22;
    const offsetZ = Math.sin(yaw * 2.1) * 0.22;
    const g = new THREE.PlaneGeometry(0.24, 1.05, 1, 2);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const py = pos.getY(i) + 0.525;
      const frac = clamp(py / 1.05, 0, 1);
      pos.setX(i, pos.getX(i) * (1 - frac * 0.8));
      pos.setY(i, py);
      pos.setZ(i, frac * frac * tilt * 0.42);
    }
    g.rotateY(yaw);
    g.translate(offsetX, 0, offsetZ);
    g.computeVertexNormals();
    blades.push(g);
  }
  const merged = mergeGeometries(blades, false);
  blades.forEach((g) => g.dispose());
  return merged ?? new THREE.PlaneGeometry(0.3, 0.9);
}

function buildPalmCrownGeometry(): THREE.BufferGeometry {
  // Two tiers of arched fronds, with split leaflets and a lighter upper canopy.
  const vertices: number[] = [], colors: number[] = [];
  const geo = new THREE.BufferGeometry();
  for (let k = 0; k < 14; k++) {
    const angle = k * 2.39996;
    const upper = k >= 9;
    const length = (upper ? 2.1 : 2.95) + 0.28 * Math.sin(k * 7);
    const tint = new THREE.Color(upper ? '#98bc49' : k % 2 ? '#487939' : '#376536');
    const vertex = (t: number, side: number) => {
      const r = t * length;
      const width = side * (0.055 + Math.sin(Math.PI * t) * 0.36);
      const y = 6.78 + t * (upper ? 3.2 : 2.45) - t * t * (upper ? 2.45 : 3.65);
      vertices.push(Math.sin(angle) * r + Math.cos(angle) * width,
        y - Math.abs(width) * 0.72, Math.cos(angle) * r - Math.sin(angle) * width);
      const light = 0.55 + t * 0.75;
      colors.push(tint.r * light, tint.g * light, tint.b * light);
    };
    for (let j = 0; j < 10; j++) {
      const t = j / 10;
      for (const side of [-1, 1]) {
        vertex(t, 0); vertex(t + 0.1, 0); vertex(t + 0.12, side);
        vertex(t, 0); vertex(t + 0.12, side); vertex(t + 0.045, side);
      }
    }
  }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

function buildSaguaroGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const main = new THREE.CylinderGeometry(0.24, 0.3, 4.2, 6);
  main.translate(0, 2.1, 0);
  parts.push(main);

  const armL = new THREE.CylinderGeometry(0.16, 0.19, 1.4, 5);
  armL.rotateZ(Math.PI * 0.38);
  armL.translate(-0.55, 2.35, 0);
  parts.push(armL);

  const armLTip = new THREE.CylinderGeometry(0.15, 0.17, 1.2, 5);
  armLTip.translate(-1.02, 3.05, 0);
  parts.push(armLTip);

  const armR = new THREE.CylinderGeometry(0.15, 0.18, 1.2, 5);
  armR.rotateZ(-Math.PI * 0.4);
  armR.translate(0.5, 2.85, 0.1);
  parts.push(armR);

  const armRTip = new THREE.CylinderGeometry(0.14, 0.16, 1.0, 5);
  armRTip.translate(0.95, 3.42, 0.1);
  parts.push(armRTip);

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged ?? new THREE.CylinderGeometry(0.25, 0.3, 4, 6);
}

function quickRand(seed: number): number {
  const v = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return v - Math.floor(v);
}

function isAreaProtectedFromVeg(x: number, z: number, extraRoadClear: number, allowSidewalkStrip = false): boolean {
  if (Math.abs(x) > WORLD_HALF_SIZE - 55 || Math.abs(z) > WORLD_HALF_SIZE - 55) return true;

  // Protected city core tower blocks (allow sidewalk strip & city park only)
  if (Math.abs(x) < 425 && Math.abs(z) < 425) {
    const inCityPark = Math.hypot(x - 210, z + 210) < 38 || Math.hypot(x + 210, z + 210) < 38;
    if (!allowSidewalkStrip && !inCityPark) return true;
  }

  // Protected industrial factory & container yard
  if (x >= -1120 && x <= -430 && Math.abs(z) < 385 && !allowSidewalkStrip) return true;

  const road = getClosestRoad(x, z, true);
  if (road && road.distance < road.width * 0.5 + extraRoadClear) return true;

  if (STUNT_RAMPS.some((r) => Math.hypot(x - r.x, z - r.z) < 46)) return true;
  if (WORLD_LANDMARKS.some((lm) => Math.hypot(x - lm.x, z - lm.z) < 28)) return true;

  for (const br of BRIDGES) {
    const cx = (br.start.x + br.end.x) * 0.5;
    const cz = (br.start.z + br.end.z) * 0.5;
    if (Math.abs(x - cx) < br.width + 20 && Math.abs(z - cz) < 170) return true;
  }
  for (const tn of TUNNELS) {
    const cx = (tn.start.x + tn.end.x) * 0.5;
    const cz = (tn.start.z + tn.end.z) * 0.5;
    if (Math.hypot(x - cx, z - cz) < 130) return true;
  }

  const dRiver = Math.abs(z - getRiverCenterZ(x));
  if (dRiver < getRiverHalfWidth(x) + 10) return true;
  if (FOREST_LAKES.some((l) => Math.hypot(x - l.x, z - l.z) < l.radius + 8)) return true;

  return false;
}

const chunkBucketCache = new Map<string, ChunkVegBucket>();

const CONIFER_FOLIAGE_TINTS = ['#d8e2c3', '#c8d6af', '#e1ebd0', '#bac99e', '#ccd9b6'];
const BROADLEAF_TINTS = ['#9eb567', '#89a354', '#799449', '#b0bf6d', '#6e8c45'];

function createPineBarkTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#3d2c20';
  ctx.fillRect(0, 0, 64, 128);
  for (let i = 0; i < 42; i++) {
    ctx.fillStyle = i % 3 === 0 ? '#271b13' : i % 3 === 1 ? '#533d2e' : '#463325';
    const x = (i * 19) % 64;
    const w = 2 + (i % 4);
    ctx.fillRect(x, 0, w, 128);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 3);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createPineBoughTexture(snowDusted = false): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, size, size);

  // Woody central twig stem (bottom-center toward apex)
  ctx.strokeStyle = '#3f2e21';
  ctx.lineCap = 'round';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(128, 250);
  ctx.lineTo(128, 22);
  ctx.stroke();

  const prng = (n: number) => {
    const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return v - Math.floor(v);
  };

  // Organic lateral pine branchlets + dense bristled needle silhouettes
  const levels = 11;
  for (let lv = 0; lv < levels; lv++) {
    const t = lv / (levels - 1); // 0 bottom .. 1 tip
    const yBase = 236 - t * 204;
    const span = (1 - t * 0.78) * 108 + 10;

    for (const side of [-1, 1]) {
      const seed = lv * 13 + (side > 0 ? 7 : 3);
      const branchLen = span * (0.72 + prng(seed) * 0.36);
      const endX = 128 + side * branchLen;
      const endY = yBase - branchLen * 0.16 + prng(seed + 1) * 16;

      // Sub-branch woody rib
      ctx.strokeStyle = '#3b2b1e';
      ctx.lineWidth = Math.max(1.5, 4 - t * 2.4);
      ctx.beginPath();
      ctx.moveTo(128, yBase);
      ctx.quadraticCurveTo(128 + side * branchLen * 0.55, yBase + 6, endX, endY);
      ctx.stroke();

      // Clusters of fine pine needles radiating along branchlet
      const needleCount = Math.floor(26 - t * 14);
      for (let k = 0; k < needleCount; k++) {
        const frac = (k + 0.3) / needleCount;
        const nx = 128 + side * branchLen * frac + (prng(seed * 7 + k) - 0.5) * 8;
        const ny = yBase + (endY - yBase) * frac + (prng(seed * 11 + k) - 0.5) * 8;
        const nLen = 11 + prng(seed * 17 + k) * 15 * (1 - t * 0.45);
        const angleBase = side > 0 ? -Math.PI * 0.18 : -Math.PI * 0.82;

        for (let b = -2; b <= 2; b++) {
          const ang = angleBase + b * 0.34 + (prng(seed + k * 5 + b) - 0.5) * 0.25;
          const colPick = prng(seed + k * 3 + b);
          if (snowDusted && colPick > 0.56 && b <= 0) {
            ctx.strokeStyle = colPick > 0.82 ? '#edf2f7' : '#cbd5e1';
          } else {
            ctx.strokeStyle =
              colPick < 0.28
                ? '#2d3b1b'
                : colPick < 0.62
                  ? '#3f5226'
                  : colPick < 0.86
                    ? '#4f632e'
                    : '#5f7337';
          }
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.moveTo(nx, ny);
          ctx.lineTo(nx + Math.cos(ang) * nLen, ny + Math.sin(ang) * nLen);
          ctx.stroke();
        }
      }
    }
  }

  // Top crown leader tuft
  for (let i = 0; i < 24; i++) {
    const ang = -Math.PI * 0.5 + ((i - 12) / 12) * 0.9;
    const len = 14 + prng(i * 19) * 12;
    ctx.strokeStyle = snowDusted && i % 3 === 0 ? '#e2e8f0' : i % 2 === 0 ? '#3f5226' : '#536731';
    ctx.lineWidth = 2.3;
    ctx.beginPath();
    ctx.moveTo(128, 28);
    ctx.lineTo(128 + Math.cos(ang) * len, 28 + Math.sin(ang) * len);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createBroadleafTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, size, size);
  const prng = (n: number) => {
    const v = Math.sin(n * 91.34 + 19.7) * 47453.5453;
    return v - Math.floor(v);
  };

  for (let i = 0; i < 165; i++) {
    const r = Math.sqrt(prng(i * 3)) * 102;
    const a = prng(i * 5) * Math.PI * 2;
    const x = 128 + Math.cos(a) * r;
    const y = 128 + Math.sin(a) * r * 0.92;
    const rx = 8 + prng(i * 7) * 11;
    const ry = 6 + prng(i * 11) * 9;
    const shade = prng(i * 13);
    ctx.fillStyle =
      shade < 0.25 ? '#365314' : shade < 0.6 ? '#4d7c0f' : shade < 0.85 ? '#65a30d' : '#84cc16';
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, prng(i * 17) * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Multi-tier feathered conifer pine canopy matching Skyrim-style towering spruce/pine trees.
 * Uses outward drooping branch whorls + crossed crown spire cards in one merged InstancedMesh.
 */
function buildRealisticWidePineGeometry(): THREE.BufferGeometry {
  const cards: THREE.BufferGeometry[] = [];
  const tiers = [2.6, 4.7, 6.8, 8.9, 10.9];
  for (let ti = 0; ti < tiers.length; ti++) {
    const yTier = tiers[ti];
    const hNorm = clamp((yTier - 2.0) / 9.8, 0, 1);
    const boughLen = THREE.MathUtils.lerp(4.2, 1.45, Math.pow(hNorm, 0.72));
    const boughW = THREE.MathUtils.lerp(3.65, 1.45, hNorm);
    const blades = 4;
    for (let k = 0; k < blades; k++) {
      const yaw = ti * 0.91 + (k / blades) * Math.PI * 2;
      const g = new THREE.PlaneGeometry(boughW, boughLen, 1, 1);
      const pos = g.attributes.position;
      for (let vi = 0; vi < pos.count; vi++) {
        const px = pos.getX(vi);
        const py = pos.getY(vi) + boughLen * 0.5;
        const frac = py / Math.max(0.01, boughLen);
        pos.setX(vi, px);
        pos.setY(vi, -frac * frac * 0.95 - frac * 0.28);
        pos.setZ(vi, py * 0.94);
      }
      g.rotateZ(((k % 3) - 1) * 0.18);
      g.rotateY(yaw);
      g.translate(0, yTier, 0);
      g.computeVertexNormals();
      cards.push(g);
    }
  }
  const tip = new THREE.PlaneGeometry(2.1, 3.3, 1, 1);
  tip.translate(0, 11.3, 0);
  tip.computeVertexNormals();
  cards.push(tip);
  const merged = mergeGeometries(cards, false);
  cards.forEach((c) => c.dispose());
  return merged ?? new THREE.ConeGeometry(2.5, 7, 5);
}

function createStoneCrackTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#c8c8cc';
  ctx.fillRect(0, 0, 128, 128);
  const prng = (n: number) => {
    const v = Math.sin(n * 91.7 + 43.1) * 43758.54;
    return v - Math.floor(v);
  };
  for (let i = 0; i < 650; i++) {
    const x = prng(i * 3) * 128;
    const y = prng(i * 5) * 128;
    const v = 135 + Math.floor(prng(i * 7) * 90);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x, y, 2 + prng(i * 11) * 4, 2 + prng(i * 13) * 3);
  }
  ctx.strokeStyle = 'rgba(40,44,48,0.45)';
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 24; i++) {
    const x = prng(i * 17) * 128;
    const y = prng(i * 19) * 128;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (prng(i * 23) - 0.5) * 36, y + (prng(i * 29) - 0.5) * 28);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates 3 distinct sculpted craggy stone & mossy cluster formations matching reference boulders.
 */
function buildMossyRockVariant(variant: 0 | 1 | 2): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const makeCrag = (radius: number, sx: number, sy: number, sz: number, ox: number, oy: number, oz: number, seed: number) => {
    const g = new THREE.DodecahedronGeometry(radius, 1);
    const nonIdx = g.index ? g.toNonIndexed() : g;
    if (nonIdx !== g) g.dispose();
    const pos = nonIdx.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const len = Math.hypot(vx, vy, vz) || 1;
      const nx = vx / len;
      const ny = vy / len;
      const nz = vz / len;
      const n1 = Math.sin(nx * 4.7 + nz * 3.9 + seed) * Math.cos(ny * 5.3 + seed * 1.7);
      const n2 = Math.abs(Math.sin(nx * 9.2 - ny * 7.4 + seed * 2.3));
      const strata = Math.sin(ny * 8.5 + nx * 2.2) * 0.08;
      const rScale = 1 + n1 * 0.24 - n2 * 0.14 + strata;
      pos.setXYZ(
        i,
        ox + vx * rScale * sx,
        oy + Math.max(-radius * sy * 0.45, vy * rScale * sy),
        oz + vz * rScale * sz
      );
    }
    nonIdx.computeVertexNormals();
    return nonIdx;
  };

  if (variant === 0) {
    // Broad jagged mossy boulder with flanking base rocks
    parts.push(makeCrag(1.0, 1.25, 0.88, 1.08, 0, 0.1, 0, 1.2));
    parts.push(makeCrag(0.48, 1.05, 0.85, 0.9, -0.78, -0.18, 0.56, 3.7));
    parts.push(makeCrag(0.42, 0.95, 0.82, 1.02, 0.72, -0.22, 0.58, 5.1));
  } else if (variant === 1) {
    // Stacked granite cliff ledges
    parts.push(makeCrag(0.92, 1.38, 0.52, 1.15, 0, -0.12, 0, 7.4));
    parts.push(makeCrag(0.84, 1.24, 0.48, 0.95, -0.14, 0.46, 0.08, 9.8));
    parts.push(makeCrag(0.68, 1.32, 0.42, 0.84, 0.08, 0.92, -0.06, 12.1));
  } else {
    // Dark craggy monolithic outcrop
    parts.push(makeCrag(1.05, 1.12, 1.08, 0.96, 0, 0.2, 0, 15.6));
    parts.push(makeCrag(0.56, 1.2, 0.7, 0.92, 0.65, -0.15, -0.45, 19.3));
  }

  const merged = mergeGeometries(parts, false) ?? new THREE.DodecahedronGeometry(1, 1);
  parts.forEach((p) => p.dispose());

  // Bake natural granite crevices + lush mossy top cap shading into vertex colors
  const posAttr = merged.attributes.position;
  const normAttr = merged.attributes.normal;
  const colors = new Float32Array(posAttr.count * 3);
  for (let i = 0; i < posAttr.count; i++) {
    const px = posAttr.getX(i);
    const py = posAttr.getY(i);
    const pz = posAttr.getZ(i);
    const ny = normAttr.getY(i);
    const patchNoise = Math.sin(px * 4.4 + pz * 3.8 + variant * 2.1) * 0.5 + 0.5;
    const mossMask = clamp((ny - 0.34) * 2.6 + patchNoise * 0.38 - 0.16, 0, 1);
    const crevice = clamp((py + 0.5) * 0.45 + 0.52, 0.34, 1.0);
    // Stone base grey-charcoal (#4d5157) -> sunlit stone (#8b8f94)
    const sr = 0.44 * crevice;
    const sg = 0.46 * crevice;
    const sb = 0.48 * crevice;
    // Moss lush olive-emerald (#4d7c0f -> #84cc16)
    const mr = 0.32 + patchNoise * 0.18;
    const mg = 0.54 + patchNoise * 0.22;
    const mb = 0.11 + patchNoise * 0.05;
    colors[i * 3] = sr * (1 - mossMask) + mr * mossMask;
    colors[i * 3 + 1] = sg * (1 - mossMask) + mg * mossMask;
    colors[i * 3 + 2] = sb * (1 - mossMask) + mb * mossMask;
  }
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return merged;
}

function buildRealisticPineCanopyGeometry(upperSnowOnly = false): THREE.BufferGeometry {
  const cards: THREE.BufferGeometry[] = [];
  const tiers = upperSnowOnly ? [8.1, 10.2, 12.1] : [3.2, 5.4, 7.6, 9.8, 11.9];
  const minY = 2.6;
  const maxY = 13.6;

  for (let ti = 0; ti < tiers.length; ti++) {
    const yTier = tiers[ti];
    const hNorm = clamp((yTier - minY) / (maxY - minY), 0, 1);
    const boughLen = THREE.MathUtils.lerp(3.45, 1.05, Math.pow(hNorm, 0.85));
    const boughW = THREE.MathUtils.lerp(2.95, 1.15, hNorm);
    const blades = hNorm > 0.72 ? 3 : 4;
    const twistOffset = ti * 0.78;

    for (let k = 0; k < blades; k++) {
      const yaw = twistOffset + (k / blades) * Math.PI * 2 + (k % 2) * 0.14;
      const g = new THREE.PlaneGeometry(boughW, boughLen, 1, 1);
      // Shift bottom edge to y=0, extend radially outward with natural branch droop
      const pos = g.attributes.position;
      for (let vi = 0; vi < pos.count; vi++) {
        const px = pos.getX(vi);
        const py = pos.getY(vi) + boughLen * 0.5;
        const frac = py / Math.max(0.01, boughLen);
        const outDist = py * 0.92;
        const droopY = -frac * frac * 0.78 * (1 - hNorm * 0.5) - frac * 0.35;
        pos.setX(vi, px);
        pos.setY(vi, droopY);
        pos.setZ(vi, outDist);
      }
      g.rotateZ(((k % 3) - 1) * 0.16);
      g.rotateY(yaw);
      g.translate(0, yTier, 0);
      g.computeVertexNormals();
      cards.push(g);
    }
  }

  // Two crossed vertical apex cards forming the slender pine crown top
  for (let a = 0; a < 2; a++) {
    const tip = new THREE.PlaneGeometry(1.8, 3.6, 1, 1);
    tip.rotateY(a * (Math.PI * 0.5) + 0.35);
    tip.translate(0, 12.6, 0);
    tip.computeVertexNormals();
    cards.push(tip);
  }

  const merged = mergeGeometries(cards, false);
  cards.forEach((c) => c.dispose());
  return merged ?? new THREE.ConeGeometry(2.2, 7.5, 5);
}

function buildFarConiferLodGeometry(): THREE.BufferGeometry {
  const bot = new THREE.ConeGeometry(2.45, 5.8, 5);
  bot.translate(0, 6.2, 0);
  const top = new THREE.ConeGeometry(1.75, 5.4, 5);
  top.translate(0, 10.1, 0);
  const bNon = bot.toNonIndexed();
  const tNon = top.toNonIndexed();
  bot.dispose();
  top.dispose();
  const merged = mergeGeometries([bNon, tNon], false) ?? bNon;
  bNon.dispose();
  tNon.dispose();
  return merged;
}

function buildRealisticBroadleafGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const offsets: Array<[number, number, number, number, number]> = [
    [0, 5.7, 0, 5.2, 4.4],
    [0.85, 5.1, 0.55, 4.1, 3.6],
    [-0.9, 5.3, -0.45, 4.1, 3.5],
    [0.25, 6.9, -0.2, 3.7, 3.2],
  ];
  offsets.forEach(([ox, oy, oz, w, h], idx) => {
    for (let k = 0; k < 2; k++) {
      const g = new THREE.PlaneGeometry(w, h);
      g.rotateX(((idx + k) % 3 - 1) * 0.24);
      g.rotateY(idx * 0.78 + k * (Math.PI * 0.5));
      g.translate(ox, oy, oz);
      g.computeVertexNormals();
      parts.push(g);
    }
  });
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged ?? new THREE.DodecahedronGeometry(2.75, 0);
}

/**
 * Generates high-density (10x+) Poisson-Disk forest, roadside avenue, palm, boulder,
 * bush, and grass scatter strictly scoped per 300m x 300m chunk and cached lazily!
 */
export function getOrCreateChunkBucket(cx: number, cz: number): ChunkVegBucket {
  const key = `${cx}-${cz}`;
  const hit = chunkBucketCache.get(key);
  if (hit) return hit;

  const bucket: ChunkVegBucket = {
    key,
    cx,
    cz,
    trees: [],
    conifers: [],
    wideConifers: [],
    snowCaps: [],
    broadleafs: [],
    birches: [],
    palms: [],
    cacti: [],
    rocks: [],
    bushes: [],
    grass: [],
  };

  const minX = -WORLD_HALF_SIZE + cx * CHUNK_SIZE + 4;
  const maxX = minX + CHUNK_SIZE - 8;
  const minZ = -WORLD_HALF_SIZE + cz * CHUNK_SIZE + 4;
  const maxZ = minZ + CHUNK_SIZE - 8;
  const bounds = { minX, maxX, minZ, maxZ };
  const chunkSeed = (cx * 73856093) ^ (cz * 19349663);

  const centerBiome = getBiomeAt((minX + maxX) * 0.5, (minZ + maxZ) * 0.5);
  const isDenseWoods = centerBiome === 'forest' || centerBiome === 'hill' || centerBiome === 'snow';
  const treeSpacing = isDenseWoods ? 10.5 : centerBiome === 'desert' ? 28 : 13.5;
  const treeCap = isDenseWoods ? 220 : centerBiome === 'desert' ? 35 : 165;

  const pushTree = (x: number, z: number, seedVal: number) => {
    const y = getTerrainHeight(x, z);
    if (y < WATER_LEVEL + 1.0) return;
    const biome = getBiomeAt(x, z);

    if (biome === 'desert') {
      if (seedVal > 0.25 && y < 24) {
        bucket.cacti.push({
          x,
          y,
          z,
          scale: 0.78 + seedVal * 0.68,
          rotY: seedVal * Math.PI * 2,
        });
      }
      return;
    }

    if (biome === 'coastal' && y < 6.8) {
      bucket.palms.push({
        x,
        y,
        z,
        scale: 0.8 + seedVal * 0.45,
        rotY: seedVal * Math.PI * 2,
        lean: 0.06 + seedVal * 0.14,
      });
      return;
    }

    const scale = 0.75 + seedVal * 0.82;
    const rotY = (seedVal * 13.7) % (Math.PI * 2);

    if (biome === 'snow' || (biome === 'hill' && y > 45)) {
      const isWide = seedVal > 0.65;
      const t: TreeItem = {
        x,
        y,
        z,
        scale,
        rotY,
        species: 'snow_conifer',
        tint: '#c4d4ac',
      };
      bucket.trees.push(t);
      if (isWide) bucket.wideConifers.push(t);
      else bucket.conifers.push(t);
      bucket.snowCaps.push(t);
    } else if (biome === 'forest' || biome === 'hill' || biome === 'river') {
      const isBroad = seedVal > 0.72 && biome !== 'hill';
      const isBirch = seedVal > 0.86;
      const isWide = seedVal > 0.42 && !isBroad;
      const t: TreeItem = {
        x,
        y,
        z,
        scale,
        rotY,
        species: isBroad ? 'broadleaf' : 'conifer',
        tint: isBirch
          ? '#d9a441'
          : isBroad
            ? BROADLEAF_TINTS[Math.floor(seedVal * BROADLEAF_TINTS.length) % BROADLEAF_TINTS.length]
            : CONIFER_FOLIAGE_TINTS[Math.floor(seedVal * CONIFER_FOLIAGE_TINTS.length) % CONIFER_FOLIAGE_TINTS.length],
      };
      bucket.trees.push(t);
      if (isBirch) bucket.birches.push(t);
      else if (isBroad) bucket.broadleafs.push(t);
      else if (isWide) bucket.wideConifers.push(t);
      else bucket.conifers.push(t);
    } else {
      const inCity = biome === 'city';
      const isBirch = !inCity && seedVal > 0.78;
      const t: TreeItem = {
        x,
        y,
        z,
        scale: scale * (inCity ? 0.86 : 1.0),
        rotY,
        species: inCity ? 'blossom' : seedVal > 0.44 ? 'broadleaf' : 'conifer',
        tint: isBirch
          ? '#eab308'
          : seedVal > 0.44 || inCity
            ? BROADLEAF_TINTS[Math.floor(seedVal * BROADLEAF_TINTS.length) % BROADLEAF_TINTS.length]
            : CONIFER_FOLIAGE_TINTS[Math.floor(seedVal * CONIFER_FOLIAGE_TINTS.length) % CONIFER_FOLIAGE_TINTS.length],
      };
      bucket.trees.push(t);
      if (isBirch) bucket.birches.push(t);
      else if (t.species === 'conifer') bucket.conifers.push(t);
      else bucket.broadleafs.push(t);
    }
  };

  // 1. Dense Per-Chunk Poisson-Disk Woodland & Countryside Trees (10x+ world tree density)
  const treeSeeds = generatePoissonDisk2D(bounds, treeSpacing, {
    seed: chunkSeed ^ 0x1a2b,
    k: 16,
    maxSamples: treeCap,
    accept: (x, z) => !isAreaProtectedFromVeg(x, z, 7.2, false) && getTerrainHeight(x, z) > WATER_LEVEL + 1.1,
  });
  for (const s of treeSeeds) {
    pushTree(s.x, s.z, s.seed);
  }

  // Paired avenue palms. Assign by world coordinates to avoid gaps at chunk seams.
  for (const z of [-13.6, 13.6]) {
    if (z < minZ - 4 || z >= maxZ + 4) continue;
    for (let block = -3; block < 5; block++) {
      for (let i = 0; i < 6; i++) {
        const x = block * 140 + 20 + i * 20;
        if (x < minX - 4 || x >= maxX + 4) continue;
        const seed = quickRand(x * 31 + z);
        bucket.palms.push({ x, z, y: 2, scale: 1.24 + seed * 0.55,
          rotY: seed * Math.PI * 2, lean: 0.015 + seed * 0.06 });
      }
    }
  }

  // 2. Roadside Avenue & Highway Tree Rows right outside shoulders inside this chunk!
  const splines = getRoadSplineCache();
  let roadSeedIdx = Math.abs(chunkSeed) % 1000;
  for (const entry of splines) {
    const { seg, frames } = entry;
    if (seg.elevated || seg.kind === 'bridge' || seg.kind === 'tunnel') continue;
    if (maxX < entry.minX || minX > entry.maxX || maxZ < entry.minZ || minZ > entry.maxZ) continue;

    const frameStep = seg.kind === 'city' ? 2 : 2; // every ~24m along road
    for (let fi = 0; fi < frames.length; fi += frameStep) {
      const f = frames[fi];
      if (seg.id === 'ew-boulevard' && f.x > -420 && f.x < 700) continue;
      if (f.x < minX - 18 || f.x > maxX + 18 || f.z < minZ - 18 || f.z > maxZ + 18) continue;
      for (const side of [-1, 1]) {
        roadSeedIdx++;
        const rVal = quickRand(roadSeedIdx);
        if (seg.kind === 'city' && rVal > 0.72) continue;
        const offset = seg.width * 0.5 + 4.8 + rVal * 2.2;
        const tx = f.x + f.rx * side * offset;
        const tz = f.z + f.rz * side * offset;
        if (tx < minX || tx >= maxX || tz < minZ || tz >= maxZ) continue;
        if (isAreaProtectedFromVeg(tx, tz, 3.6, true)) continue;
        if (bucket.trees.some((prev) => Math.hypot(prev.x - tx, prev.z - tz) < 8.5)) continue;
        pushTree(tx, tz, quickRand(roadSeedIdx * 7));
      }
    }
  }

  // 3. Coastal Beach Palms supplement
  if (centerBiome === 'coastal' || maxX > 1100) {
    const palmPts = generatePoissonDisk2D(bounds, 14, {
      seed: chunkSeed ^ 0x44f1,
      k: 12,
      maxSamples: 90,
      accept: (x, z) =>
        getBiomeAt(x, z) === 'coastal' &&
        !isAreaProtectedFromVeg(x, z, 5.2, false) &&
        getTerrainHeight(x, z) > 0.6 &&
        getTerrainHeight(x, z) < 6.4,
    });
    for (const s of palmPts) {
      if (bucket.palms.some((p) => Math.hypot(p.x - s.x, p.z - s.z) < 8)) continue;
      bucket.palms.push({
        x: s.x,
        y: getTerrainHeight(s.x, s.z),
        z: s.z,
        scale: 0.8 + s.seed * 0.45,
        rotY: s.seed * Math.PI * 2,
        lean: 0.06 + s.seed * 0.14,
      });
    }
  }

  // 4. Sculpted Multi-Variant Mossy Boulders & Granite Clusters
  const rockPts = generatePoissonDisk2D(bounds, 34, {
    seed: chunkSeed ^ 0x77b2,
    k: 10,
    maxSamples: 26,
    accept: (x, z) => !isAreaProtectedFromVeg(x, z, 11.5, false) && getTerrainHeight(x, z) > 1.2,
  });
  for (let ri = 0; ri < rockPts.length; ri++) {
    const r = rockPts[ri];
    const biome = getBiomeAt(r.x, r.z);
    const y = getTerrainHeight(r.x, r.z);
    const s = 1.2 + r.seed * 2.9;
    const variant = (ri % 3) as 0 | 1 | 2;
    bucket.rocks.push({
      x: r.x,
      y: y + s * 0.16,
      z: r.z,
      sx: s * (0.9 + r.seed * 0.48),
      sy: s * (0.72 + r.seed * 0.42),
      sz: s * (0.9 + (1 - r.seed) * 0.48),
      rot: r.seed * Math.PI * 2,
      variant,
      tint:
        biome === 'desert'
          ? '#d98a5f'
          : biome === 'snow'
            ? '#cbd5e1'
            : '#e8e8e4',
    });
  }

  // 5. Understory Bushes
  const bushPts = generatePoissonDisk2D(bounds, 16, {
    seed: chunkSeed ^ 0x51c9,
    k: 10,
    maxSamples: 85,
    accept: (x, z) => {
      const bm = getBiomeAt(x, z);
      if (bm === 'snow' || bm === 'city' || bm === 'industrial') return false;
      return !isAreaProtectedFromVeg(x, z, 6.2, false) && getTerrainHeight(x, z) > 0.9;
    },
  });
  for (const b of bushPts) {
    const biome = getBiomeAt(b.x, b.z);
    bucket.bushes.push({
      x: b.x,
      y: getTerrainHeight(b.x, b.z),
      z: b.z,
      scale: 0.65 + b.seed * 0.85,
      rotY: b.seed * Math.PI * 2,
      tint: biome === 'desert' ? '#78716c' : biome === 'forest' ? '#166534' : '#3f6212',
    });
  }

  // 6. Immediate Foreground Grass Tufts (mounted only on chunk dist === 0 for high FPS)
  if (centerBiome !== 'snow' && centerBiome !== 'desert' && centerBiome !== 'industrial') {
    const grassPalette = ['#3f8f29', '#4d9b36', '#65a30d', '#347d24'];
    const grassPts = generatePoissonDisk2D(bounds, 16, {
      seed: chunkSeed ^ 0x92d4,
      k: 8,
      maxSamples: 55,
      accept: (x, z) =>
        !isAreaProtectedFromVeg(x, z, 5.2, false) &&
        getTerrainHeight(x, z) > 0.8 &&
        getTerrainHeight(x, z) < 38,
    });
    for (const g of grassPts) {
      bucket.grass.push({
        x: g.x,
        y: getTerrainHeight(g.x, g.z),
        z: g.z,
        scaleXZ: 1.15 + g.seed * 0.8,
        scaleY: 0.72 + g.seed * 0.75,
        rotY: g.seed * Math.PI * 2,
        tint: grassPalette[Math.floor(g.seed * grassPalette.length) % grassPalette.length],
      });
    }
  }

  chunkBucketCache.set(key, bucket);
  return bucket;
}

interface VegResources {
  trunkGeo: THREE.BufferGeometry;
  pineCanopyGeo: THREE.BufferGeometry;
  widePineGeo: THREE.BufferGeometry;
  farConiferGeo: THREE.BufferGeometry;
  snowCapGeo: THREE.BufferGeometry;
  broadCrownGeo: THREE.BufferGeometry;
  palmTrunkGeo: THREE.BufferGeometry;
  palmCrownGeo: THREE.BufferGeometry;
  cactusGeo: THREE.BufferGeometry;
  rockGeo0: THREE.BufferGeometry;
  rockGeo1: THREE.BufferGeometry;
  rockGeo2: THREE.BufferGeometry;
  bushGeo: THREE.BufferGeometry;
  grassGeo: THREE.BufferGeometry;

  barkTex: THREE.CanvasTexture | null;
  pineTex: THREE.CanvasTexture | null;
  snowPineTex: THREE.CanvasTexture | null;
  broadTex: THREE.CanvasTexture | null;
  stoneTex: THREE.CanvasTexture | null;

  trunkMat: THREE.MeshStandardMaterial;
  coniferMat: THREE.MeshStandardMaterial;
  farConiferMat: THREE.MeshStandardMaterial;
  snowCapMat: THREE.MeshStandardMaterial;
  broadLeafMat: THREE.MeshStandardMaterial;
  barkMat: THREE.MeshStandardMaterial;
  palmTrunkMat: THREE.MeshStandardMaterial;
  palmCrownMat: THREE.MeshStandardMaterial;
  cactusMat: THREE.MeshStandardMaterial;
  rockMat: THREE.MeshStandardMaterial;
  bushMat: THREE.MeshStandardMaterial;
  grassMat: THREE.MeshStandardMaterial;
}

function useSharedVegetationResources(): VegResources {
  const res = useMemo<VegResources>(() => {
    // Tall slender trunks embedded -0.65m below origin so trunks never float on steep snow ridges!
    const trunkGeo = new THREE.CylinderGeometry(0.08, 0.44, 13.6, 5);
    trunkGeo.translate(0, 6.15, 0);
    const pineCanopyGeo = buildRealisticPineCanopyGeometry(false);
    const widePineGeo = buildRealisticWidePineGeometry();
    const farConiferGeo = buildFarConiferLodGeometry();
    const snowCapGeo = buildRealisticPineCanopyGeometry(true);
    const broadCrownGeo = buildRealisticBroadleafGeometry();
    const palmTrunkGeo = new THREE.CylinderGeometry(0.18, 0.34, 7.0, 5);
    palmTrunkGeo.translate(0, 3.4, 0);
    const palmCrownGeo = buildPalmCrownGeometry();
    const cactusGeo = buildSaguaroGeometry();
    const rockGeo0 = buildMossyRockVariant(0);
    const rockGeo1 = buildMossyRockVariant(1);
    const rockGeo2 = buildMossyRockVariant(2);
    const bushGeo = new THREE.DodecahedronGeometry(0.95, 0);
    const grassGeo = buildCrossedGrassGeometry();

    const barkTex = createPineBarkTexture();
    const pineTex = createPineBoughTexture(false);
    const snowPineTex = createPineBoughTexture(true);
    const broadTex = createBroadleafTexture();
    const stoneTex = createStoneCrackTexture();

    const trunkMat = new THREE.MeshStandardMaterial({
      color: '#5a4230',
      map: barkTex ?? undefined,
      roughness: 0.96,
    });
    const coniferMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: pineTex ?? undefined,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
      roughness: 0.88,
    });
    const farConiferMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.9,
    });
    const snowCapMat = new THREE.MeshStandardMaterial({
      color: '#f1f5f9',
      map: snowPineTex ?? undefined,
      alphaTest: 0.44,
      side: THREE.DoubleSide,
      roughness: 0.78,
    });
    const broadLeafMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: broadTex ?? undefined,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
      roughness: 0.85,
    });
    const palmTrunkMat = new THREE.MeshStandardMaterial({ color: '#8b6b45', roughness: 0.94 });
    const palmCrownMat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.78 });
    const cactusMat = new THREE.MeshStandardMaterial({ color: '#3f7d3a', roughness: 0.86 });
    const rockMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: stoneTex ?? undefined,
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.04,
    });
    const bushMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.88 });
    const grassMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.84,
      side: THREE.DoubleSide,
    });

    injectVegetationWindShader(coniferMat, {
      yMin: 1.5,
      yMax: 13.6,
      swayAmp: 0.34,
      flutterAmp: 0.055,
      backlight: true,
    });
    injectVegetationWindShader(snowCapMat, {
      yMin: 1.5,
      yMax: 13.6,
      swayAmp: 0.3,
      flutterAmp: 0.04,
      backlight: true,
    });
    injectVegetationWindShader(broadLeafMat, {
      yMin: 2.2,
      yMax: 9.2,
      swayAmp: 0.24,
      flutterAmp: 0.055,
      backlight: true,
    });
    injectVegetationWindShader(palmCrownMat, {
      yMin: 5.5,
      yMax: 7.4,
      swayAmp: 0.36,
      flutterAmp: 0.08,
      backlight: true,
    });
    injectVegetationWindShader(bushMat, {
      yMin: -0.4,
      yMax: 0.95,
      swayAmp: 0.14,
      flutterAmp: 0.045,
      backlight: true,
    });
    injectVegetationWindShader(grassMat, {
      yMin: 0.0,
      yMax: 1.05,
      swayAmp: 0.28,
      flutterAmp: 0.07,
      backlight: true,
    });

    return {
      trunkGeo,
      pineCanopyGeo,
      widePineGeo,
      farConiferGeo,
      snowCapGeo,
      broadCrownGeo,
      palmTrunkGeo,
      palmCrownGeo,
      cactusGeo,
      rockGeo0,
      rockGeo1,
      rockGeo2,
      bushGeo,
      grassGeo,
      barkTex,
      pineTex,
      snowPineTex,
      broadTex,
      stoneTex,
      trunkMat,
      coniferMat,
      farConiferMat,
      snowCapMat,
      broadLeafMat,
      barkMat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.93 }),
      palmTrunkMat,
      palmCrownMat,
      cactusMat,
      rockMat,
      bushMat,
      grassMat,
    };
  }, []);

  useEffect(() => {
    return () => {
      Object.values(res).forEach((item) => item?.dispose());
    };
  }, [res]);

  return res;
}

function InstancedVegBatch({
  matrices,
  colors,
  geometry,
  material,
  castShadow = false,
  receiveShadow = true,
}: {
  matrices: THREE.Matrix4[];
  colors?: string[];
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  castShadow?: boolean;
  receiveShadow?: boolean;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh || matrices.length === 0) return;
    const c = new THREE.Color();
    for (let i = 0; i < matrices.length; i++) {
      mesh.setMatrixAt(i, matrices[i]);
      if (colors) mesh.setColorAt(i, c.set(colors[i]));
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [matrices, colors, geometry, material]);

  if (matrices.length === 0) return null;
  return (
    <instancedMesh
      ref={ref}
      args={[geometry, material, matrices.length]}
      castShadow={castShadow}
      receiveShadow={receiveShadow}
      frustumCulled
    />
  );
}

function VegetationChunk({
  bucket,
  dist,
  enableGrass,
  enableBushes,
  enableShadows,
  res,
}: {
  bucket: ChunkVegBucket;
  dist: number;
  enableGrass: boolean;
  enableBushes: boolean;
  enableShadows: boolean;
  res: VegResources;
}) {
  const detailed = useWorldModel('RoyalPalm', enableGrass && dist <= 1 && bucket.palms.length > 0);
  const isPhysicsChunk = dist === 0;
  const isMid = dist <= 1;

  const built = useMemo(() => {
    const dummy = new THREE.Object3D();

    const trunkMats: THREE.Matrix4[] = [];
    const pineCanopyMats: THREE.Matrix4[] = [];
    const widePineMats: THREE.Matrix4[] = [];
    const wideConiferCols: string[] = [];
    const coniferCols: string[] = [];
    const snowCapMats: THREE.Matrix4[] = [];
    const broadMats: THREE.Matrix4[] = [];
    const broadCols: string[] = [];

    const treeStep = dist === 0 ? 1 : isMid ? (enableShadows ? 1 : 2) : 4;
    for (let ti = 0; ti < bucket.trees.length; ti += treeStep) {
      const t = bucket.trees[ti];
      const trunkScaleXZ = t.scale * 0.92;
      const trunkScaleY = t.scale * (t.species === 'broadleaf' || t.species === 'blossom' ? 0.56 : 1.0);
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, t.rotY, 0);
      dummy.scale.set(trunkScaleXZ, trunkScaleY, trunkScaleXZ);
      dummy.updateMatrix();
      trunkMats.push(dummy.matrix.clone());
    }
    for (let ci = 0; ci < bucket.conifers.length; ci += treeStep) {
      const c = bucket.conifers[ci];
      dummy.position.set(c.x, c.y, c.z);
      dummy.rotation.set(0, c.rotY, 0);
      dummy.scale.setScalar(c.scale);
      dummy.updateMatrix();
      pineCanopyMats.push(dummy.matrix.clone());
      coniferCols.push(c.tint);
    }
    for (let wi = 0; wi < bucket.wideConifers.length; wi += treeStep) {
      const wc = bucket.wideConifers[wi];
      dummy.position.set(wc.x, wc.y, wc.z);
      dummy.rotation.set(0, wc.rotY, 0);
      dummy.scale.setScalar(wc.scale * 0.96);
      dummy.updateMatrix();
      widePineMats.push(dummy.matrix.clone());
      wideConiferCols.push(wc.tint);
    }
    if (dist === 0 || enableShadows) {
      for (const sc of bucket.snowCaps) {
        dummy.position.set(sc.x, sc.y + 0.06, sc.z);
        dummy.rotation.set(0, sc.rotY, 0);
        dummy.scale.setScalar(sc.scale * 1.02);
        dummy.updateMatrix();
        snowCapMats.push(dummy.matrix.clone());
      }
    }
    const broadList = bucket.broadleafs.concat(bucket.birches);
    for (let bi = 0; bi < broadList.length; bi += treeStep) {
      const b = broadList[bi];
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, b.rotY, 0);
      dummy.scale.set(b.scale * 1.08, b.scale * 0.95, b.scale * 1.08);
      dummy.updateMatrix();
      broadMats.push(dummy.matrix.clone());
      broadCols.push(b.tint);
    }

    const palmTrunkMats: THREE.Matrix4[] = [];
    const palmCrownMats: THREE.Matrix4[] = [];
    for (const p of bucket.palms) {
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(p.lean, p.rotY, 0, 'YXZ');
      dummy.scale.setScalar(p.scale);
      dummy.updateMatrix();
      palmTrunkMats.push(dummy.matrix.clone());

      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(p.lean, p.rotY, 0, 'YXZ');
      dummy.scale.setScalar(p.scale);
      dummy.updateMatrix();
      palmCrownMats.push(dummy.matrix.clone());
    }

    const cactusMats: THREE.Matrix4[] = [];
    const rockMats0: THREE.Matrix4[] = [];
    const rockCols0: string[] = [];
    const rockMats1: THREE.Matrix4[] = [];
    const rockCols1: string[] = [];
    const rockMats2: THREE.Matrix4[] = [];
    const rockCols2: string[] = [];
    if (isMid) {
      for (const ct of bucket.cacti) {
        dummy.position.set(ct.x, ct.y, ct.z);
        dummy.rotation.set(0, ct.rotY, 0);
        dummy.scale.setScalar(ct.scale);
        dummy.updateMatrix();
        cactusMats.push(dummy.matrix.clone());
      }

      for (const r of bucket.rocks) {
        dummy.position.set(r.x, r.y, r.z);
        dummy.rotation.set(0.08, r.rot, 0.06);
        dummy.scale.set(r.sx, r.sy, r.sz);
        dummy.updateMatrix();
        const matC = dummy.matrix.clone();
        if (r.variant === 0 || (!enableShadows && dist > 0 && r.variant === 2)) {
          rockMats0.push(matC);
          rockCols0.push(r.tint);
        } else if (r.variant === 1) {
          rockMats1.push(matC);
          rockCols1.push(r.tint);
        } else {
          rockMats2.push(matC);
          rockCols2.push(r.tint);
        }
      }
    }

    const bushMats: THREE.Matrix4[] = [];
    const bushCols: string[] = [];
    if (isMid && enableBushes) {
      for (const bs of bucket.bushes) {
        dummy.position.set(bs.x, bs.y + 0.45 * bs.scale, bs.z);
        dummy.rotation.set(0, bs.rotY, 0);
        dummy.scale.set(bs.scale * 1.15, bs.scale * 0.78, bs.scale * 1.15);
        dummy.updateMatrix();
        bushMats.push(dummy.matrix.clone());
        bushCols.push(bs.tint);
      }
    }

    const grassMats: THREE.Matrix4[] = [];
    const grassCols: string[] = [];
    if (isPhysicsChunk && enableGrass) {
      for (const g of bucket.grass) {
        dummy.position.set(g.x, g.y - 0.04, g.z);
        dummy.rotation.set(0, g.rotY, 0);
        dummy.scale.set(g.scaleXZ, g.scaleY, g.scaleXZ);
        dummy.updateMatrix();
        grassMats.push(dummy.matrix.clone());
        grassCols.push(g.tint);
      }
    }

    return {
      trunkMats,
      pineCanopyMats,
      widePineMats,
      wideConiferCols,
      coniferCols,
      snowCapMats,
      broadMats,
      broadCols,
      palmTrunkMats,
      palmCrownMats,
      cactusMats,
      rockMats0,
      rockCols0,
      rockMats1,
      rockCols1,
      rockMats2,
      rockCols2,
      bushMats,
      bushCols,
      grassMats,
      grassCols,
    };
  }, [bucket, dist, isMid, isPhysicsChunk, enableBushes, enableGrass, enableShadows]);

  const shadowTrees = enableShadows && isMid;

  return (
    <group>
      {/* Colliders strictly limited to player's active chunk for <0.3ms Rapier broadphase */}
      {isPhysicsChunk &&
        (bucket.trees.length > 0 || bucket.rocks.length > 0 || bucket.palms.length > 0) && (
          <RigidBody type="fixed" colliders={false}>
            {bucket.trees.map((t, i) => (
              <CuboidCollider
                key={`tc-${i}`}
                position={[t.x, t.y + 2.4 * t.scale, t.z]}
                args={[0.46 * t.scale, 2.4 * t.scale, 0.46 * t.scale]}
              />
            ))}
            {bucket.palms.map((p, i) => (
              <CuboidCollider
                key={`pc-${i}`}
                position={[p.x, p.y + 3.2 * p.scale, p.z]}
                args={[0.36 * p.scale, 3.2 * p.scale, 0.36 * p.scale]}
              />
            ))}
            {bucket.rocks.map((r, i) => (
              <CuboidCollider
                key={`rc-${i}`}
                position={[r.x, r.y, r.z]}
                args={[r.sx * 0.72, r.sy * 0.72, r.sz * 0.72]}
              />
            ))}
          </RigidBody>
        )}

      <InstancedVegBatch
        matrices={built.trunkMats}
        geometry={res.trunkGeo}
        material={res.trunkMat}
        castShadow={shadowTrees}
      />
      <InstancedVegBatch
        matrices={built.pineCanopyMats}
        colors={built.coniferCols}
        geometry={isMid ? res.pineCanopyGeo : res.farConiferGeo}
        material={isMid ? res.coniferMat : res.farConiferMat}
        castShadow={shadowTrees}
      />
      <InstancedVegBatch
        matrices={built.widePineMats}
        colors={built.wideConiferCols}
        geometry={isMid ? res.widePineGeo : res.farConiferGeo}
        material={isMid ? res.coniferMat : res.farConiferMat}
        castShadow={shadowTrees}
      />
      <InstancedVegBatch
        matrices={built.snowCapMats}
        geometry={res.snowCapGeo}
        material={res.snowCapMat}
      />
      <InstancedVegBatch
        matrices={built.broadMats}
        colors={built.broadCols}
        geometry={isMid ? res.broadCrownGeo : res.farConiferGeo}
        material={isMid ? res.broadLeafMat : res.farConiferMat}
        castShadow={shadowTrees}
      />
      <InstancedVegBatch
        matrices={built.palmTrunkMats}
        geometry={detailed?.Bark ?? res.palmTrunkGeo}
        material={detailed?.Bark ? res.barkMat : res.palmTrunkMat}
        castShadow={shadowTrees}
      />
      <InstancedVegBatch
        matrices={built.palmCrownMats}
        geometry={detailed?.Fronds ?? res.palmCrownGeo}
        material={res.palmCrownMat}
        castShadow={shadowTrees}
      />
      <InstancedVegBatch
        matrices={built.cactusMats}
        geometry={res.cactusGeo}
        material={res.cactusMat}
        castShadow={shadowTrees}
      />
      <InstancedVegBatch
        matrices={built.rockMats0}
        colors={built.rockCols0}
        geometry={res.rockGeo0}
        material={res.rockMat}
      />
      <InstancedVegBatch
        matrices={built.rockMats1}
        colors={built.rockCols1}
        geometry={res.rockGeo1}
        material={res.rockMat}
      />
      <InstancedVegBatch
        matrices={built.rockMats2}
        colors={built.rockCols2}
        geometry={res.rockGeo2}
        material={res.rockMat}
      />
      <InstancedVegBatch
        matrices={built.bushMats}
        colors={built.bushCols}
        geometry={res.bushGeo}
        material={res.bushMat}
      />
      <InstancedVegBatch
        matrices={built.grassMats}
        colors={built.grassCols}
        geometry={res.grassGeo}
        material={res.grassMat}
        receiveShadow={false}
      />
    </group>
  );
}

/**
 * 10x density Poisson-Disk & Roadside Avenue vegetation streamed per 300m chunk with GPU wind shaders.
 */
export function VegetationSystem({
  playerChunkX,
  playerChunkZ,
  viewRadius,
}: {
  playerChunkX: number;
  playerChunkZ: number;
  viewRadius: number;
}) {
  const weather = useGameStore((s) => s.weather);
  const quality = useGameStore((s) => s.graphicsQuality);
  const res = useSharedVegetationResources();

  useFrame((_, delta) => {
    const dt = useGameStore.getState().paused ? 0 : Math.min(delta, 0.05);
    SHARED_WIND_UNIFORMS.uWindTime.value += dt;
    const speedGust = 1 + clamp(liveTelemetry.speedKmh / 140, 0, 0.45);
    const weatherGust = weather === 'rain' ? 1.55 : weather === 'snow' ? 1.35 : 0.95;
    SHARED_WIND_UNIFORMS.uWindStrength.value = weatherGust * speedGust;
  });

  const activeBuckets = useMemo(() => {
    const out: Array<{ bucket: ChunkVegBucket; dist: number }> = [];
    for (let dz = -viewRadius; dz <= viewRadius; dz++) {
      for (let dx = -viewRadius; dx <= viewRadius; dx++) {
        const cx = playerChunkX + dx;
        const cz = playerChunkZ + dz;
        if (cx < 0 || cx >= CHUNK_GRID_COUNT || cz < 0 || cz >= CHUNK_GRID_COUNT) continue;
        const bucket = getOrCreateChunkBucket(cx, cz);
        out.push({ bucket, dist: Math.max(Math.abs(dx), Math.abs(dz)) });
      }
    }
    out.sort((a, b) => a.dist - b.dist);
    return out;
  }, [playerChunkX, playerChunkZ, viewRadius]);

  const enableGrass = quality === 'HIGH' || quality === 'ULTRA';
  const enableBushes = quality !== 'LOW';
  const enableShadows = enableGrass;

  return (
    <group>
      {activeBuckets.map(({ bucket, dist }) => (
        <VegetationChunk
          key={bucket.key}
          bucket={bucket}
          dist={dist}
          enableGrass={enableGrass}
          enableBushes={enableBushes}
          enableShadows={enableShadows}
          res={res}
        />
      ))}
    </group>
  );
}
