import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  domainWarpedFbm2D,
  erodedFbmPerlin2D,
  fbmSimplex2D,
  perlin2D,
  ridgedMultifractal2D,
  simplex2D,
} from '../game/world/noise';
import {
  buildCentripetalSplinePoints,
  evaluateCentripetalCatmullRom,
  sampleRoadFrames,
} from '../game/world/roadSplines';
import { alignLinkBetween, solveFABRIK, solveTwoBoneIK } from '../game/physics/ikSolver';
import { generatePoissonDisk2D } from '../game/world/poissonScatter';
import { generateHouses, isBoxClearOfAllRoads } from '../game/components/world/InstancedHouses';
import { getOrCreateChunkBucket } from '../game/components/world/VegetationSystem';
import {
  ROAD_NETWORK,
  TUNNELS,
  WATER_LEVEL,
  WORLD_LANDMARKS,
  getBiomeAt,
  getClosestRoad,
  getRoadSplineCache,
  getTerrainHeight,
} from '../game/world/worldMap';
import { getColorFilterCss, useGameStore } from '../game/engine/store';
import { createCarShadowMaterial } from '../game/engine/carShadowShader';

describe('AAA Procedural World Systems', () => {
  it('evaluates bounded deterministic Perlin, Simplex, Domain Warped & Ridged noise', () => {
    for (let i = -5; i <= 5; i++) {
      const x = i * 3.7 + 0.31;
      const z = i * -2.9 + 0.67;
      const p = perlin2D(x, z);
      const s = simplex2D(x, z);
      const f = fbmSimplex2D(x, z, 4);
      const e = erodedFbmPerlin2D(x, z, 4);
      const d = domainWarpedFbm2D(x, z, 0.8, 4);
      const r = ridgedMultifractal2D(x, z, 4);

      expect(p).toBeGreaterThanOrEqual(-1.1);
      expect(p).toBeLessThanOrEqual(1.1);
      expect(s).toBeGreaterThanOrEqual(-1.1);
      expect(s).toBeLessThanOrEqual(1.1);
      expect(f).toBeGreaterThanOrEqual(-1.1);
      expect(f).toBeLessThanOrEqual(1.1);
      expect(e).toBeGreaterThanOrEqual(-1.1);
      expect(e).toBeLessThanOrEqual(1.1);
      expect(d).toBeGreaterThanOrEqual(-1.1);
      expect(d).toBeLessThanOrEqual(1.1);
      expect(r).toBeGreaterThanOrEqual(0);
      expect(r).toBeLessThanOrEqual(1.2);
      expect(perlin2D(x, z)).toBe(p); // strictly deterministic
    }
  });

  it('builds C1 smooth Centripetal Catmull-Rom road splines with banked curve frames', () => {
    const ctrl = [
      { x: 0, y: 2, z: 0 },
      { x: 100, y: 6, z: 0 },
      { x: 180, y: 12, z: 90 },
      { x: 180, y: 16, z: 220 },
    ];
    const mid = evaluateCentripetalCatmullRom(ctrl[0], ctrl[1], ctrl[2], ctrl[3], 0.5);
    expect(Number.isFinite(mid.x)).toBe(true);
    expect(Number.isFinite(mid.y)).toBe(true);
    expect(Number.isFinite(mid.z)).toBe(true);

    const smooth = buildCentripetalSplinePoints(ctrl, 4, false);
    expect(smooth.length).toBe(13);
    expect(smooth[0]).toEqual(ctrl[0]);
    expect(smooth[smooth.length - 1]).toEqual(ctrl[ctrl.length - 1]);

    const frames = sampleRoadFrames(smooth, false, 12, 0.05);
    expect(frames.length).toBeGreaterThan(15);
    const maxBank = Math.max(...frames.map((f) => Math.abs(f.bankAngle)));
    expect(maxBank).toBeGreaterThan(0.002);
    expect(maxBank).toBeLessThanOrEqual(0.05);
    // Endpoints taper banking smoothly to ~0
    expect(Math.abs(frames[0].bankAngle)).toBeLessThan(0.02);
  });

  it('solves 2-Bone IK and multi-segment FABRIK without breaking link lengths or NaNs', () => {
    const root = new THREE.Vector3(0, 1, 0);
    const target = new THREE.Vector3(0.9, 0.25, 0);
    const pole = new THREE.Vector3(0, 1, 0);
    const res = solveTwoBoneIK(root, target, pole, 0.8, 0.7);
    expect(res.jointPos.distanceTo(root)).toBeCloseTo(0.8, 2);
    expect(res.endPos.distanceTo(res.jointPos)).toBeCloseTo(0.7, 2);

    const chain = [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 4, 0),
      new THREE.Vector3(0, 8, 0),
      new THREE.Vector3(0, 12, 0),
    ];
    const lens = [4, 4, 4];
    const fabrikTarget = new THREE.Vector3(5, 6, 3);
    solveFABRIK(chain, lens, fabrikTarget, 10, 0.005);
    expect(chain[3].distanceTo(fabrikTarget)).toBeLessThan(0.02);
    expect(chain[0].length()).toBeCloseTo(0, 5);

    const mesh = new THREE.Mesh();
    const len = alignLinkBetween(mesh, root, target, 1);
    expect(len).toBeCloseTo(root.distanceTo(target), 5);
  });

  it('enforces minimum spacing invariants via Bridson Poisson-Disk sampling', () => {
    const minRadius = 15;
    const pts = generatePoissonDisk2D(
      { minX: -120, maxX: 120, minZ: -120, maxZ: 120 },
      minRadius,
      { seed: 42, maxSamples: 300 }
    );
    expect(pts.length).toBeGreaterThan(35);
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        const d = Math.hypot(pts[i].x - pts[j].x, pts[i].z - pts[j].z);
        expect(d).toBeGreaterThanOrEqual(minRadius - 1e-6);
      }
    }
  });

  it('rejects road overlaps via corner-box checks and configures car shadow shader uniforms', () => {
    // Center of NS Grand Spine road x=0,z=50 must reject a building box
    expect(isBoxClearOfAllRoads(0, 50, 16, 16, 0, 2.2)).toBe(false);
    // Corner plot inside block (70, 70) at (101, 101) with 34x34 tower + pad stays strictly clear
    expect(isBoxClearOfAllRoads(101, 101, 20.2, 20.2, 0, 2.2)).toBe(true);

    const mat = createCarShadowMaterial(1.0, 2.2, false);
    expect(mat.uniforms.uHalfSize.value.x).toBeGreaterThan(0.5);
    expect(mat.uniforms.uOpacity.value).toBeGreaterThan(0.5);
    mat.dispose();
  });

  it('removes unwanted city-flyover bridge and generates dense road-clear houses and 10x trees', () => {
    expect(ROAD_NETWORK.some((r) => r.id === 'city-flyover')).toBe(false);

    const houses = generateHouses([]);
    expect(houses.length).toBeGreaterThanOrEqual(500);
    const houseKinds = new Set(houses.map((h) => h.kind));
    expect(houseKinds.size).toBeGreaterThanOrEqual(4);
    for (const h of houses) {
      expect(isBoxClearOfAllRoads(h.x, h.z, h.w * 0.5, h.d * 0.5, h.rotY, 2.0)).toBe(true);
      expect(getTerrainHeight(h.x, h.z)).toBeGreaterThan(WATER_LEVEL + 0.5);
    }

    // Forest chunk (cx=5, cz=6 -> x:-1200..-900, z:-900..-600) + countryside roadside chunk (cx=3, cz=9)
    const forestBucket = getOrCreateChunkBucket(5, 6);
    const roadBucket = getOrCreateChunkBucket(3, 9);
    expect(forestBucket.trees.length + forestBucket.palms.length).toBeGreaterThan(150);
    expect(roadBucket.trees.length + forestBucket.trees.length).toBeGreaterThan(220);
    expect(forestBucket.wideConifers.length).toBeGreaterThan(0);
    expect(new Set(forestBucket.rocks.map((r) => r.variant)).size).toBe(3);
  });

  it('eliminates tunnels, starts in snow biome, avoids north road overlaps, and uses Golden color mode', () => {
    expect(TUNNELS.length).toBe(0);
    expect(getBiomeAt(-40, -1395)).toBe('snow');

    const cache = getRoadSplineCache();
    for (let i = 0; i < cache.length; i++) {
      for (let j = i + 1; j < cache.length; j++) {
        const A = cache[i];
        const B = cache[j];
        if (!A.seg.points.some((p) => p.z < -650) || !B.seg.points.some((p) => p.z < -650)) continue;
        for (let ia = 2; ia < A.frames.length - 2; ia++) {
          for (let ib = 2; ib < B.frames.length - 2; ib++) {
            const fa = A.frames[ia];
            const fb = B.frames[ib];
            const d = Math.hypot(fa.x - fb.x, fa.z - fb.z);
            if (d < 18) {
              expect(Math.abs(fa.y - fb.y)).toBeLessThanOrEqual(0.6);
            }
          }
        }
      }
    }

    const alpineGarage = WORLD_LANDMARKS.find((l) => l.id === 'lm-alpine-garage')!;
    const roadDist = getClosestRoad(alpineGarage.x, alpineGarage.z, true)?.distance ?? 0;
    expect(roadDist).toBeGreaterThanOrEqual(20);

    expect(useGameStore.getState().photoFilter).toBe('golden');
    expect(getColorFilterCss('golden')).toContain('sepia(');
  });
});
