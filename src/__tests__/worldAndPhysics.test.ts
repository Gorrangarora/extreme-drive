import { describe, expect, it } from 'vitest';
import {
  BIOME_DISPLAY_NAMES,
  CHUNK_GRID_COUNT,
  ROAD_NETWORK,
  STUNT_RAMPS,
  WORLD_HALF_SIZE,
  WORLD_LANDMARKS,
  computeRoadNavigationPath,
  getBiomeAt,
  getBridgeCorridorAt,
  getDriveableSurfaceHeight,
  getSurfaceGripMultiplier,
  getTerrainHeight,
} from '../game/world/worldMap';
import {
  VEHICLES,
  computeDisplaySpeedKmh,
  computeEffectiveStats,
  createDefaultCustomization,
  getVehicleById,
} from '../game/vehicles/catalog';
import {
  computeTransmission,
  solveVehicleDynamics,
  solveWheelSuspension,
} from '../game/physics/vehiclePhysics';
import {
  CITY_SIGNAL_INTERSECTIONS,
  applyTrafficCrashImpact,
  createInitialTrafficPool,
  getTrafficSignalState,
  stepTrafficPool,
} from '../game/traffic/trafficSystem';
import {
  applyCombatDamage,
  findBestMissileTarget,
  findNearbyGarageBay,
  getGarageProximity,
  stepWantedEvasion,
} from '../game/combat/combatSystem';
import { audioEngine } from '../game/engine/audio';
import { RACE_TRACKS } from '../game/racing/tracks';
import { computeRaceStandings } from '../game/racing/raceEngine';
import { getVisualTerrainHeight } from '../game/components/world/TerrainChunks';
import { COMBAT_ARENAS } from '../game/combat/arenas';

describe('World Map & 9 Biomes', () => {
  it('covers all 9 requested geographical biomes across the 3.6km open world', () => {
    const sampled = new Set([
      getBiomeAt(0, 0), // city
      getBiomeAt(0, -560), // river
      getBiomeAt(-750, 0), // industrial
      getBiomeAt(1300, 200), // coastal
      getBiomeAt(0, -1500), // snow
      getBiomeAt(150, -980), // hill
      getBiomeAt(-1000, -960), // forest
      getBiomeAt(-1400, -100), // countryside
      getBiomeAt(0, 1100), // desert
    ]);
    expect(sampled.size).toBe(9);
    for (const biome of sampled) {
      expect(BIOME_DISPLAY_NAMES[biome]).toBeDefined();
    }
    // Verify northern corners are not a flat North Pole band (west northern corner stays forest)
    expect(getBiomeAt(-1500, -1500)).toBe('forest');
  });

  it('carves river channel underneath bridge while bridge deck stays elevated', () => {
    const riverBed = getTerrainHeight(0, -560);
    const bridgeDeck = getDriveableSurfaceHeight(0, -560);
    expect(riverBed).toBeLessThan(0);
    expect(bridgeDeck.height).toBeGreaterThan(8);
    expect(bridgeDeck.surface).toBe('asphalt');
  });

  it('applies lower grip on ice/sand compared to asphalt', () => {
    expect(getSurfaceGripMultiplier('ice', 1.0)).toBeLessThan(
      getSurfaceGripMultiplier('asphalt', 1.0)
    );
    expect(getSurfaceGripMultiplier('sand', 1.0)).toBeLessThan(
      getSurfaceGripMultiplier('asphalt', 1.0)
    );
  });

  it('keeps road segments non-overlapping along coastal highway junction', () => {
    const grandSouth = ROAD_NETWORK.find((r) => r.id === 'grand-highway-south');
    const coastal = ROAD_NETWORK.find((r) => r.id === 'coastal-highway');
    expect(grandSouth).toBeDefined();
    expect(coastal).toBeDefined();
    const lastGrand = grandSouth!.points[grandSouth!.points.length - 1];
    expect(lastGrand.x).toBe(1280);
    expect(lastGrand.z).toBe(320);

    const seenSubsegments = new Set<string>();
    for (const seg of ROAD_NETWORK) {
      if (seg.elevated) continue;
      for (let i = 0; i < seg.points.length - 1; i++) {
        const a = seg.points[i];
        const b = seg.points[i + 1];
        const k1 = `${a.x},${a.z}->${b.x},${b.z}`;
        const k2 = `${b.x},${b.z}->${a.x},${a.z}`;
        const canonical = k1 < k2 ? k1 : k2;
        expect(seenSubsegments.has(canonical)).toBe(false);
        seenSubsegments.add(canonical);
      }
    }
  });
});

describe('Vehicles, Upgrades & Driving Physics', () => {
  it('defines 17 unique vehicle models (no duplicate prefixes) with <= 150 km/h speedometer scaling', () => {
    expect(VEHICLES.length).toBe(17);
    const prefixes = new Set(VEHICLES.map((v) => v.modelPrefix));
    expect(prefixes.size).toBe(17);

    const ids = new Set(VEHICLES.map((v) => v.id));
    expect(ids.has('hypercar-valkyrie-cyan')).toBe(true);
    expect(ids.has('rally-stratos-white')).toBe(true);
    expect(ids.has('muscle-hellfire-purple')).toBe(true);
    expect(ids.has('cyber-titan-slate')).toBe(true);
    expect(ids.has('car-sierra-red')).toBe(true);
    expect(ids.has('suv-bronco-blue-offroad')).toBe(true);
    expect(ids.has('bike-hornet-green')).toBe(true);
    expect(ids.has('bike-bullet-black')).toBe(true);
    expect(ids.has('supercar-wedge-yellow')).toBe(true);
    expect(ids.has('gt-fastback-blue')).toBe(true);
    expect(ids.has('coupe-modern-red')).toBe(true);
    expect(ids.has('roadster-red')).toBe(true);
    expect(ids.has('jeep-expedition')).toBe(true);
    expect(ids.has('jeep-willys-olive')).toBe(true);
    expect(ids.has('atv-quad-red')).toBe(true);
    expect(ids.has('buggy-beach-orange')).toBe(true);
    expect(ids.has('sandrail-red')).toBe(true);

    // Legacy variant IDs still resolve cleanly to their unique canonical vehicle model
    expect(getVehicleById('car-sierra-blue').id).toBe('car-sierra-red');
    expect(getVehicleById('suv-bronco-black').id).toBe('suv-bronco-blue-offroad');
    expect(getVehicleById('bike-hornet-red').id).toBe('bike-hornet-green');

    for (const v of VEHICLES) {
      expect(v.factoryVariants.length).toBeGreaterThanOrEqual(3);
      expect(v.stats.topSpeedKmh).toBeGreaterThanOrEqual(170);
      expect(v.stats.displayMaxKmh).toBeLessThanOrEqual(150);
      const maxed = createDefaultCustomization(v.id);
      maxed.upgrades.engine = 5;
      maxed.upgrades.armor = 5;
      const upgraded = computeEffectiveStats(v, maxed);
      expect(upgraded.displayMaxKmh).toBeLessThanOrEqual(150);
      expect(computeDisplaySpeedKmh(upgraded.topSpeedKmh / 3.6, upgraded)).toBe(upgraded.topSpeedKmh);
      expect(upgraded.maxArmor).toBeGreaterThan(v.stats.maxArmor);
    }
  });

  it('computes forward acceleration, nitro boost, drifting and transmission gears', () => {
    const stats = VEHICLES[0].stats;
    const accelStep = solveVehicleDynamics({
      dt: 0.016,
      stats,
      input: { throttle: 1, steer: 0, handbrake: false, nitro: true },
      forwardSpeed: 20,
      lateralSpeed: 0,
      grounded: true,
      surface: 'asphalt',
      nitroAmount: 80,
      sensitivity: 1,
    });
    expect(accelStep.forwardAccel).toBeGreaterThan(15);
    expect(accelStep.isNitroActive).toBe(true);
    expect(accelStep.nextNitro).toBeLessThan(80);

    const driftStep = solveVehicleDynamics({
      dt: 0.016,
      stats,
      input: { throttle: 0.5, steer: 1, handbrake: true, nitro: false },
      forwardSpeed: 25,
      lateralSpeed: 6,
      grounded: true,
      surface: 'asphalt',
      nitroAmount: 50,
      sensitivity: 1,
    });
    expect(driftStep.isDrifting).toBe(true);

    expect(computeTransmission(-5, 150, -1).gear).toBe('R');
    expect(computeTransmission(0, 150, 0).gear).toBe('N');
    expect(computeTransmission(38, 150, 1).gear).not.toBe('N');

    const idleHold = solveVehicleDynamics({
      dt: 0.016,
      stats,
      input: { throttle: 0, steer: 0, handbrake: false, nitro: false },
      forwardSpeed: 0.4,
      lateralSpeed: 0,
      grounded: true,
      surface: 'asphalt',
      nitroAmount: 50,
      sensitivity: 1,
    });
    expect(idleHold.forwardAccel).toBeLessThan(-2);
  });

  it('solves critically damped suspension without negative pull forces', () => {
    const rest = solveWheelSuspension({
      hitDistance: 0.6,
      restLength: 0.42,
      wheelRadius: 0.36,
      prevCompression: 0.18,
      dt: 1 / 60,
      stiffness: 18000,
      damping: 3200,
    });
    expect(rest.grounded).toBe(true);
    expect(rest.force).toBeGreaterThan(0);

    const airborne = solveWheelSuspension({
      hitDistance: null,
      restLength: 0.42,
      wheelRadius: 0.36,
      prevCompression: 0.1,
      dt: 1 / 60,
      stiffness: 18000,
      damping: 3200,
    });
    expect(airborne.grounded).toBe(false);
    expect(airborne.force).toBe(0);
  });
});

describe('Traffic System & Intersection Signals', () => {
  it('spawns all 10 vehicle categories including jeeps and bikes, handles crashes, and cycles traffic signals', () => {
    const pool = createInitialTrafficPool(32);
    expect(pool.length).toBe(32);
    const kinds = new Set(pool.map((v) => v.kind));
    expect(kinds.has('compact')).toBe(true);
    expect(kinds.has('coupe')).toBe(true);
    expect(kinds.has('sedan')).toBe(true);
    expect(kinds.has('suv')).toBe(true);
    expect(kinds.has('jeep')).toBe(true);
    expect(kinds.has('bike')).toBe(true);
    expect(kinds.has('bus')).toBe(true);
    expect(kinds.has('truck')).toBe(true);
    expect(kinds.has('delivery')).toBe(true);
    expect(kinds.has('police')).toBe(true);

    expect(CITY_SIGNAL_INTERSECTIONS.length).toBeGreaterThanOrEqual(9);
    const s0 = getTrafficSignalState(2.0, 0);
    const s1 = getTrafficSignalState(10.0, 0);
    expect(s0.ns).toBe('green');
    expect(s0.ew).toBe('red');
    expect(s1.ns).toBe('red');
    expect(s1.ew).toBe('green');

    const beforeX = pool[0].x;
    const beforeZ = pool[0].z;
    stepTrafficPool(pool, 0.05, 0, 0, 0, 2.0);
    expect(pool[0].x !== beforeX || pool[0].z !== beforeZ).toBe(true);

    // Verify crash impact knocks and damages traffic car
    const victim = pool[1];
    const startHealth = victim.health;
    applyTrafficCrashImpact(victim, 25, 10, 95);
    expect(victim.stunTimer).toBeGreaterThan(0);
    expect(victim.health).toBeLessThan(startHealth);
  });
});

describe('Combat Auto-Locking & Damage', () => {
  it('selects enemy within forward targeting cone and ignores behind targets', () => {
    const res = findBestMissileTarget(0, 2, 0, 0, [
      { id: 'behind', name: 'Behind', x: 0, y: 2, z: -40, health: 100, maxHealth: 100 },
      { id: 'front', name: 'Front', x: 5, y: 2, z: 70, health: 80, maxHealth: 100 },
    ]);
    expect(res.targetId).toBe('front');
    expect(res.healthPct).toBeCloseTo(0.8);
  });

  it('absorbs partial damage via armor before depleting hull health', () => {
    const out = applyCombatDamage(100, 100, 50);
    expect(out.nextArmor).toBeLessThan(100);
    expect(out.nextHealth).toBeGreaterThan(50);
    expect(out.destroyed).toBe(false);
  });
});

describe('Racing Tracks, Standings & Combat Arenas', () => {
  it('contains all 7 track types and 2 combat arenas', () => {
    const categories = new Set(RACE_TRACKS.map((t) => t.category));
    expect(categories.size).toBe(7);
    expect(COMBAT_ARENAS.length).toBeGreaterThanOrEqual(2);
  });

  it('ranks finished racers first, then higher checkpoints cleared', () => {
    const track = RACE_TRACKS[0];
    const order = computeRaceStandings(
      [
        { id: 'p1', finished: false, finishTimeMs: 0, checkpointsCleared: 4, x: 0, z: 0, checkpointIndex: 4 },
        { id: 'p2', finished: true, finishTimeMs: 42000, checkpointsCleared: 12, x: 0, z: 0, checkpointIndex: 0 },
        { id: 'p3', finished: false, finishTimeMs: 0, checkpointsCleared: 7, x: 0, z: 0, checkpointIndex: 7 },
      ],
      track
    );
    expect(order).toEqual(['p2', 'p3', 'p1']);
  });
});

describe('5.4km Map, Wanted Level Removal, Boost Pads & Audio Safeguards', () => {
  it('supports 5.4km world grid and Pay-n-Spray garages across biomes', () => {
    expect(WORLD_HALF_SIZE).toBe(2700);
    expect(CHUNK_GRID_COUNT).toBe(18);
    expect(getBiomeAt(0, -2160)).toBe('snow');
    expect(getBiomeAt(0, 2100)).toBe('desert');

    const garages = WORLD_LANDMARKS.filter((lm) => lm.kind === 'garage');
    expect(garages.length).toBeGreaterThanOrEqual(4);
    const approach = getGarageProximity(garages[0].x - 18, garages[0].z);
    expect(approach?.landmark.id).toBe(garages[0].id);
    expect(approach?.isInside).toBe(false);
    expect(findNearbyGarageBay(garages[0].x, garages[0].z)?.id).toBe(garages[0].id);
    expect(findNearbyGarageBay(200, 200)).toBeNull();
  });

  it('evades wanted stars when staying outside police sight radius', () => {
    let timer = 0;
    let level = 2;
    let cleared = false;
    for (let s = 0; s < 14; s++) {
      const ev = stepWantedEvasion(level, timer, 125, 1.0);
      level = ev.nextWantedLevel;
      timer = ev.nextTimer;
      if (ev.cleared) cleared = true;
    }
    expect(cleared).toBe(true);
    expect(level).toBe(0);
  });

  it('exposes Smash-Kart boost pads and safely silences audio on pause/menu', () => {
    expect(COMBAT_ARENAS.every((a) => a.boostPads.length >= 2)).toBe(true);
    expect(() => audioEngine.silenceGameplay()).not.toThrow();
    expect(() => audioEngine.setHorn(false)).not.toThrow();
  });

  it('routes GPS along real road networks and bridges rather than straight lines', () => {
    const nav = computeRoadNavigationPath(0, 140, 240, -1100);
    expect(nav.viaRoad).toBe(true);
    expect(nav.points.length).toBeGreaterThan(3);
    const directDist = Math.hypot(240 - 0, -1100 - 140);
    expect(nav.totalDistanceM).toBeGreaterThanOrEqual(directDist * 0.99);
  });

  it('keeps chasing police separated without overlapping inside each other and inside bridge lanes', () => {
    const pool = createInitialTrafficPool(24);
    const police = pool.filter((v) => v.kind === 'police');
    expect(police.length).toBeGreaterThanOrEqual(2);
    // Stack two police cars artificially on top of each other near central bridge
    police[0].x = 0;
    police[0].z = -560;
    police[0].y = 11.5;
    police[1].x = 0.2;
    police[1].z = -560.2;
    police[1].y = 11.5;

    for (let s = 0; s < 10; s++) {
      stepTrafficPool(pool, 1 / 60, 0, -420, 3, 2.0 + s * 0.016);
    }

    const sep = Math.hypot(police[0].x - police[1].x, police[0].z - police[1].z);
    expect(sep).toBeGreaterThan(2.5);
    const br = getBridgeCorridorAt(police[0].x, police[0].z, 4);
    if (br) {
      expect(Math.abs(police[0].x - br.centerX)).toBeLessThanOrEqual(br.halfWidth);
    }
  });

  it('includes mall, market, colonies, park, amusement park, 10x roadside garages and 100+ corner signals', () => {
    const kinds = new Set(WORLD_LANDMARKS.map((l) => l.kind));
    expect(kinds.has('garage')).toBe(true);
    expect(kinds.has('mall')).toBe(true);
    expect(kinds.has('market')).toBe(true);
    expect(kinds.has('colony')).toBe(true);
    expect(kinds.has('park')).toBe(true);
    expect(kinds.has('amusement')).toBe(true);
    const allGarages = WORLD_LANDMARKS.filter((l) => l.kind === 'garage');
    expect(allGarages.length).toBeGreaterThanOrEqual(35);
    expect(CITY_SIGNAL_INTERSECTIONS.length).toBeGreaterThanOrEqual(34);
    expect(STUNT_RAMPS.length).toBeGreaterThanOrEqual(6);
    expect(STUNT_RAMPS.every((r) => r.runwayLength >= 60)).toBe(true);
  });

  it('distributes traffic spawns without clumping and overtakes blocked/oncoming vehicles cleanly', () => {
    const pool = createInitialTrafficPool(32, -40, -1395);
    // Verify vehicles are spaced apart cleanly at spawn rather than piled at one node
    for (let i = 0; i < pool.length; i++) {
      for (let j = i + 1; j < pool.length; j++) {
        const d = Math.hypot(pool[i].x - pool[j].x, pool[i].z - pool[j].z);
        expect(d).toBeGreaterThanOrEqual(20);
      }
    }

    // Put lead vehicle dead-stopped right ahead of trailing vehicle and verify overtaking clears stall
    const lead = pool[0];
    const chaser = pool[1];
    lead.segmentIndex = chaser.segmentIndex;
    lead.direction = chaser.direction;
    lead.laneSide = chaser.laneSide;
    lead.heading = chaser.heading;
    lead.x = chaser.x + Math.sin(chaser.heading) * 7.5;
    lead.z = chaser.z + Math.cos(chaser.heading) * 7.5;
    lead.speed = 0;
    lead.cruiseSpeed = 0;

    const pxFocus = chaser.x + 120;
    const pzFocus = chaser.z + 120;
    for (let s = 0; s < 45; s++) {
      stepTrafficPool([chaser, lead], 1 / 60, pxFocus, pzFocus, 0, 2.0 + s * (1 / 60));
    }
    expect(Math.abs(chaser.extraLaneOffset)).toBeGreaterThan(0.4);
    expect(chaser.speed).toBeGreaterThan(4.0);
  });

  it('keeps 44x44 chunk terrain triangles clear below every snow and mountain road surface', () => {
    const chunkSize = 300;
    const segments = 44;
    const cell = chunkSize / segments;
    const getChunkTriHeight = (wx: number, wz: number) => {
      const cx = Math.floor((wx + WORLD_HALF_SIZE) / chunkSize);
      const cz = Math.floor((wz + WORLD_HALF_SIZE) / chunkSize);
      const x0 = -WORLD_HALF_SIZE + cx * chunkSize;
      const z0 = -WORLD_HALF_SIZE + cz * chunkSize;
      const ix = Math.max(0, Math.min(segments - 1, Math.floor((wx - x0) / cell)));
      const iz = Math.max(0, Math.min(segments - 1, Math.floor((wz - z0) / cell)));
      const vx0 = x0 + ix * cell;
      const vz0 = z0 + iz * cell;
      const u = (wx - vx0) / cell;
      const v = (wz - vz0) / cell;
      const h00 = getVisualTerrainHeight(vx0, vz0);
      const h10 = getVisualTerrainHeight(vx0 + cell, vz0);
      const h01 = getVisualTerrainHeight(vx0, vz0 + cell);
      const h11 = getVisualTerrainHeight(vx0 + cell, vz0 + cell);
      // Conservative upper envelope across both possible quad triangulations
      const diagA = u + v <= 1 ? h00 + u * (h10 - h00) + v * (h01 - h00) : h11 + (1 - u) * (h01 - h11) + (1 - v) * (h10 - h11);
      const diagB = u >= v ? h00 + u * (h10 - h00) + v * (h11 - h10) : h00 + u * (h11 - h01) + v * (h01 - h00);
      return Math.max(diagA, diagB);
    };

    for (const seg of ROAD_NETWORK) {
      if (seg.elevated || (seg.kind !== 'snow' && seg.kind !== 'mountain')) continue;
      const pts = seg.points;
      const count = seg.closed ? pts.length : pts.length - 1;
      for (let i = 0; i < count; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const len = Math.hypot(dx, dz) || 1;
        const rx = -dz / len;
        const rz = dx / len;
        for (const t of [0.25, 0.5, 0.75]) {
          const px = a.x + dx * t;
          const pz = a.z + dz * t;
          for (const lat of [-seg.width * 0.42, 0, seg.width * 0.42]) {
            const sx = px + rx * lat;
            const sz = pz + rz * lat;
            const surf = getDriveableSurfaceHeight(sx, sz);
            const triY = getChunkTriHeight(sx, sz);
            // Visual road ribbon floats +0.045..+0.095 above surf.height; terrain triangle must never bury road
            expect(
              triY - surf.height,
              `${seg.id} at (${sx.toFixed(1)}, ${sz.toFixed(1)})`
            ).toBeLessThan(0.06);
          }
        }
      }
    }
  });
});
