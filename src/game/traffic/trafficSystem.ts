import {
  ROAD_NETWORK,
  clamp,
  getBridgeCorridorAt,
  getClosestRoad,
  getDriveableSurfaceHeight,
  getRiverCenterZ,
  type RoadSegmentDef,
} from '../world/worldMap';

export type TrafficVehicleKind =
  | 'compact'
  | 'coupe'
  | 'sedan'
  | 'suv'
  | 'jeep'
  | 'bike'
  | 'bus'
  | 'truck'
  | 'delivery'
  | 'police';

export interface TrafficVehicleState {
  id: string;
  segmentIndex: number;
  nodeIndex: number;
  direction: 1 | -1;
  laneSide: 1 | -1;
  extraLaneOffset: number;
  x: number;
  y: number;
  z: number;
  heading: number;
  speed: number;
  cruiseSpeed: number;
  kind: TrafficVehicleKind;
  color: string;
  health: number;
  maxHealth: number;
  alive: boolean;
  respawnTimer: number;
  chasingPlayer: boolean;
  wheelSpin: number;
  braking: boolean;
  stunTimer: number;
  knockVx: number;
  knockVz: number;
  spinRate: number;
}

export interface TrafficIntersection {
  id: string;
  x: number;
  z: number;
}

export const CITY_SIGNAL_INTERSECTIONS: TrafficIntersection[] = [
  { id: 'int-0-0', x: 0, z: 0 },
  { id: 'int-140-0', x: 140, z: 0 },
  { id: 'int-n140-0', x: -140, z: 0 },
  { id: 'int-0-140', x: 0, z: 140 },
  { id: 'int-0-n140', x: 0, z: -140 },
  { id: 'int-140-140', x: 140, z: 140 },
  { id: 'int-n140-140', x: -140, z: 140 },
  { id: 'int-140-n140', x: 140, z: -140 },
  { id: 'int-n140-n140', x: -140, z: -140 },
];

export type LightColor = 'green' | 'yellow' | 'red';

export function getTrafficSignalState(
  timeSec: number,
  intersectionIndex = 0
): { ns: LightColor; ew: LightColor } {
  const phase = (timeSec + intersectionIndex * 4) % 16;
  if (phase < 6.2) return { ns: 'green', ew: 'red' };
  if (phase < 8.0) return { ns: 'yellow', ew: 'red' };
  if (phase < 14.2) return { ns: 'red', ew: 'green' };
  return { ns: 'red', ew: 'yellow' };
}

// Realistic automotive paint colors (muted metallics, grays, whites, dark blues, burgundy)
const REALISTIC_CAR_COLORS = [
  '#e4e4e7', // Pearl White
  '#1f2937', // Graphite Gray
  '#475569', // Metallic Slate
  '#1e3a8a', // Deep Navy
  '#7f1d1d', // Burgundy Metallic
  '#0f172a', // Obsidian Black
  '#94a3b8', // Silver Metallic
  '#14532d', // British Racing Green
  '#78350f', // Bronze Metallic
  '#374151', // Gunmetal
];

export function getTrafficMass(kind: TrafficVehicleKind): number {
  switch (kind) {
    case 'bus':
      return 7500;
    case 'truck':
      return 9200;
    case 'delivery':
      return 3400;
    case 'suv':
    case 'jeep':
      return 2150;
    case 'police':
      return 1820;
    case 'sedan':
      return 1520;
    case 'coupe':
      return 1380;
    case 'compact':
      return 1150;
    case 'bike':
      return 420;
  }
}

export function getTrafficSlotSpec(idx: number): {
  kind: TrafficVehicleKind;
  color: string;
  w: number;
  h: number;
  l: number;
} {
  let kind: TrafficVehicleKind = 'sedan';
  const mod = idx % 16;
  if (mod === 0 || mod === 11) kind = 'police';
  else if (mod === 3) kind = 'bus';
  else if (mod === 6 || mod === 14) kind = 'truck';
  else if (mod === 4 || mod === 12) kind = 'delivery';
  else if (mod === 2) kind = 'suv';
  else if (mod === 8) kind = 'jeep';
  else if (mod === 15) kind = 'bike';
  else if (mod === 5 || mod === 13) kind = 'coupe';
  else if (mod === 7 || mod === 10) kind = 'compact';

  const color = REALISTIC_CAR_COLORS[idx % REALISTIC_CAR_COLORS.length];

  switch (kind) {
    case 'bus':
      return { kind, color: '#cbd5e1', w: 2.38, h: 2.65, l: 8.8 };
    case 'truck':
      return { kind, color: '#9a3412', w: 2.4, h: 2.55, l: 7.4 };
    case 'delivery':
      return { kind, color: '#e2e8f0', w: 2.12, h: 2.15, l: 5.4 };
    case 'jeep':
      return { kind, color: idx % 3 === 0 ? '#2b5b75' : '#f4f4f5', w: 2.04, h: 1.7, l: 4.55 };
    case 'suv':
      return { kind, color, w: 2.02, h: 1.56, l: 4.6 };
    case 'bike':
      return { kind, color: idx % 2 === 0 ? '#16a34a' : '#dc2626', w: 0.85, h: 1.12, l: 2.25 };
    case 'coupe':
      return { kind, color, w: 1.92, h: 1.16, l: 4.35 };
    case 'compact':
      return { kind, color, w: 1.78, h: 1.32, l: 3.85 };
    case 'police':
      return { kind, color: '#111827', w: 1.94, h: 1.3, l: 4.55 };
    case 'sedan':
    default:
      return { kind, color, w: 1.88, h: 1.28, l: 4.45 };
  }
}

const ELIGIBLE_TRAFFIC_SEGMENTS = ROAD_NETWORK.map((seg, idx) => ({ seg, idx })).filter(
  ({ seg }) => seg.kind !== 'drag' && seg.kind !== 'dirt' && seg.points.length >= 2
);

function getSegmentWaypoint(
  seg: RoadSegmentDef,
  nodeIndex: number,
  laneSide: 1 | -1,
  extraOffset = 0
): { x: number; y: number; z: number; heading: number } {
  const pts = seg.points;
  const p = pts[nodeIndex];
  const nextIdx = (nodeIndex + 1) % pts.length;
  const prevIdx = (nodeIndex - 1 + pts.length) % pts.length;
  const a = nodeIndex === pts.length - 1 && !seg.closed ? pts[prevIdx] : p;
  const b = nodeIndex === pts.length - 1 && !seg.closed ? p : pts[nextIdx];

  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz) || 1;
  const nx = -dz / len;
  const nz = dx / len;
  const offset = (Math.min(4.6, seg.width * 0.24) + extraOffset) * laneSide;
  const dirX = laneSide === 1 ? dx : -dx;
  const dirZ = laneSide === 1 ? dz : -dz;

  return {
    x: p.x + nx * offset,
    y: p.y,
    z: p.z + nz * offset,
    heading: Math.atan2(dirX, dirZ),
  };
}

function findNearestRoadSpawnNearPlayer(
  playerX: number,
  playerZ: number,
  minDist = 85,
  maxDist = 370
): { segmentIndex: number; nodeIndex: number; laneSide: 1 | -1 } {
  const candidates: Array<{ segmentIndex: number; nodeIndex: number }> = [];

  for (const entry of ELIGIBLE_TRAFFIC_SEGMENTS) {
    const pts = entry.seg.points;
    for (let n = 0; n < pts.length; n++) {
      const d = Math.hypot(pts[n].x - playerX, pts[n].z - playerZ);
      if (d >= minDist && d <= maxDist) {
        candidates.push({ segmentIndex: entry.idx, nodeIndex: n });
      }
    }
  }

  if (candidates.length > 0) {
    const pick = candidates[Math.floor(Math.random() * candidates.length)];
    return {
      segmentIndex: pick.segmentIndex,
      nodeIndex: pick.nodeIndex,
      laneSide: Math.random() > 0.5 ? 1 : -1,
    };
  }

  const fallback =
    ELIGIBLE_TRAFFIC_SEGMENTS[Math.floor(Math.random() * ELIGIBLE_TRAFFIC_SEGMENTS.length)];
  return {
    segmentIndex: fallback.idx,
    nodeIndex: Math.floor(Math.random() * fallback.seg.points.length),
    laneSide: Math.random() > 0.5 ? 1 : -1,
  };
}

export function createInitialTrafficPool(count: number): TrafficVehicleState[] {
  const pool: TrafficVehicleState[] = [];
  const nearbySegments = ELIGIBLE_TRAFFIC_SEGMENTS.filter((e) =>
    e.seg.points.some((p) => Math.hypot(p.x, p.z) < 540)
  );
  const sourceList = nearbySegments.length > 0 ? nearbySegments : ELIGIBLE_TRAFFIC_SEGMENTS;

  for (let i = 0; i < count; i++) {
    const entry = sourceList[i % sourceList.length];
    const seg = entry.seg;
    const nodeIndex = Math.floor((i * 2) % seg.points.length);
    const laneSide: 1 | -1 = i % 2 === 0 ? 1 : -1;
    const direction: 1 | -1 = laneSide === 1 ? 1 : -1;
    // Spread along segments so multiple cars don't stack on exact node
    const wp = getSegmentWaypoint(seg, nodeIndex, laneSide, ((i % 3) - 1) * 0.25);
    const spec = getTrafficSlotSpec(i);

    const maxHealth =
      spec.kind === 'bus' ? 180 : spec.kind === 'truck' ? 170 : spec.kind === 'police' ? 130 : 95;
    const cruiseSpeed =
      spec.kind === 'bus'
        ? 11.5
        : spec.kind === 'truck'
          ? 12.2
          : spec.kind === 'delivery'
            ? 14
            : spec.kind === 'coupe'
              ? 18
              : spec.kind === 'police'
                ? 21
                : 14.5 + (i % 5) * 1.1;

    const jitterAlong = ((i * 19) % 70) - 35;
    const x = wp.x + Math.sin(wp.heading) * jitterAlong;
    const z = wp.z + Math.cos(wp.heading) * jitterAlong;
    const surf = getDriveableSurfaceHeight(x, z);

    pool.push({
      id: `traffic-${i}`,
      segmentIndex: entry.idx,
      nodeIndex,
      direction,
      laneSide,
      extraLaneOffset: 0,
      x,
      y: surf.height + 0.04,
      z,
      heading: wp.heading,
      speed: cruiseSpeed * 0.7,
      cruiseSpeed,
      kind: spec.kind,
      color: spec.color,
      health: maxHealth,
      maxHealth,
      alive: true,
      respawnTimer: 0,
      chasingPlayer: false,
      wheelSpin: 0,
      braking: false,
      stunTimer: 0,
      knockVx: 0,
      knockVz: 0,
      spinRate: 0,
    });
  }
  return pool;
}

export function applyTrafficCrashImpact(
  v: TrafficVehicleState,
  impactVx: number,
  impactVz: number,
  impactSpeedKmh: number
): void {
  if (!v.alive) return;
  const factor = v.kind === 'bus' || v.kind === 'truck' ? 0.35 : 0.72;
  v.knockVx = impactVx * factor;
  v.knockVz = impactVz * factor;
  const rawStun = clamp(impactSpeedKmh / 65, 0.7, 2.4);
  v.stunTimer = Math.max(v.stunTimer, v.kind === 'police' ? Math.min(rawStun, 0.55) : rawStun);
  v.spinRate =
    (Math.random() > 0.5 ? 1 : -1) *
    clamp(impactSpeedKmh / 65, 0.5, v.kind === 'police' ? 1.8 : 3.8);
  v.braking = true;
  const dmgScale = v.kind === 'police' ? 0.22 : 0.36;
  v.health = Math.max(0, v.health - Math.round(impactSpeedKmh * dmgScale));
  if (v.health <= 0) {
    v.alive = false;
    v.respawnTimer = 14;
  }
}

function normalizeAngleDiff(target: number, current: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

export function stepTrafficPool(
  pool: TrafficVehicleState[],
  dt: number,
  playerX: number,
  playerZ: number,
  wantedLevel: number,
  simTimeSec = 0
): void {
  const safeDt = Math.min(dt, 0.05);

  for (let i = 0; i < pool.length; i++) {
    const v = pool[i];

    if (!v.alive) {
      v.respawnTimer -= safeDt;
      if (v.respawnTimer <= 0) {
        const spawn = findNearestRoadSpawnNearPlayer(playerX, playerZ, 110, 360);
        const seg = ROAD_NETWORK[spawn.segmentIndex];
        const wp = getSegmentWaypoint(seg, spawn.nodeIndex, spawn.laneSide);
        v.segmentIndex = spawn.segmentIndex;
        v.nodeIndex = spawn.nodeIndex;
        v.laneSide = spawn.laneSide;
        v.direction = spawn.laneSide === 1 ? 1 : -1;
        v.x = wp.x;
        v.y = wp.y + 0.04;
        v.z = wp.z;
        v.heading = wp.heading;
        v.health = v.maxHealth;
        v.alive = true;
        v.stunTimer = 0;
        v.knockVx = 0;
        v.knockVz = 0;
        v.speed = v.cruiseSpeed * 0.6;
        v.chasingPlayer = false;
      }
      continue;
    }

    // Stunned / crashed physics spin-out before resuming AI driving (keep safely inside bridge guardrails!)
    if (v.stunTimer > 0) {
      v.stunTimer = Math.max(0, v.stunTimer - safeDt);
      v.x += v.knockVx * safeDt;
      v.z += v.knockVz * safeDt;
      v.heading += v.spinRate * safeDt;
      v.knockVx *= Math.exp(-3.2 * safeDt);
      v.knockVz *= Math.exp(-3.2 * safeDt);
      v.spinRate *= Math.exp(-3.5 * safeDt);
      const stunBridge = getBridgeCorridorAt(v.x, v.z, 6);
      if (stunBridge && v.y > 0.6) {
        const minBx = stunBridge.centerX - stunBridge.halfWidth + 1.8;
        const maxBx = stunBridge.centerX + stunBridge.halfWidth - 1.8;
        if (v.x < minBx || v.x > maxBx) {
          v.x = clamp(v.x, minBx, maxBx);
          v.knockVx = -v.knockVx * 0.4;
        }
      }
      const surf = getDriveableSurfaceHeight(v.x, v.z);
      v.y = surf.height + 0.04;
      continue;
    }

    const distToPlayer = Math.hypot(playerX - v.x, playerZ - v.z);
    v.chasingPlayer = v.kind === 'police' && wantedLevel > 0 && distToPlayer < 480;

    if (!v.chasingPlayer && distToPlayer > 490) {
      const spawn = findNearestRoadSpawnNearPlayer(playerX, playerZ, 140, 390);
      const seg = ROAD_NETWORK[spawn.segmentIndex];
      const wp = getSegmentWaypoint(seg, spawn.nodeIndex, spawn.laneSide);
      if (Math.hypot(wp.x - playerX, wp.z - playerZ) > 90) {
        v.segmentIndex = spawn.segmentIndex;
        v.nodeIndex = spawn.nodeIndex;
        v.laneSide = spawn.laneSide;
        v.direction = spawn.laneSide === 1 ? 1 : -1;
        v.x = wp.x;
        v.y = wp.y + 0.04;
        v.z = wp.z;
        v.heading = wp.heading;
        v.speed = v.cruiseSpeed * 0.75;
        continue;
      }
    }

    let targetX = v.x;
    let targetZ = v.z;
    let desiredSpeed = v.cruiseSpeed;

    if (v.chasingPlayer) {
      // Spread police units in tactical flanking offsets so cruisers do NOT overlap on exact player center
      const pRiverZ = getRiverCenterZ(playerX);
      const vRiverZ = getRiverCenterZ(v.x);
      const playerNorthOfRiver = playerZ < pRiverZ - 35;
      const policeSouthOfRiver = v.z > vRiverZ + 35;
      const playerSouthOfRiver = playerZ > pRiverZ + 35;
      const policeNorthOfRiver = v.z < vRiverZ - 35;
      const crossingRiverNeeded =
        (playerNorthOfRiver && policeSouthOfRiver) || (playerSouthOfRiver && policeNorthOfRiver);

      if (crossingRiverNeeded) {
        // Route via nearest river bridge deck center instead of driving into river walls or underwater
        const bridgeXs = [-1360, -780, 0, 960];
        let bestBx = 0;
        let bestBDist = Infinity;
        for (const bx of bridgeXs) {
          const d = Math.abs(v.x - bx);
          if (d < bestBDist) {
            bestBDist = d;
            bestBx = bx;
          }
        }
        const approachingDeck = Math.abs(v.x - bestBx) > 9;
        targetX = bestBx + ((i % 3) - 1) * 3.0;
        targetZ = approachingDeck ? (policeSouthOfRiver ? vRiverZ + 185 : vRiverZ - 185) : playerZ;
      } else {
        const flankSlot = (i % 5) - 2;
        const dxP = playerX - v.x;
        const dzP = playerZ - v.z;
        const lenP = Math.hypot(dxP, dzP) || 1;
        const perpX = -dzP / lenP;
        const perpZ = dxP / lenP;
        targetX = playerX + perpX * flankSlot * 3.4;
        targetZ = playerZ + perpZ * flankSlot * 3.4;
      }

      desiredSpeed = 24 + wantedLevel * 2.2;
      if (distToPlayer < 13) desiredSpeed = 14;
      if (distToPlayer < 6.2) desiredSpeed = 3.5;

      // Also check distance ahead against ALL vehicles (including sibling police!) so chasing police don't drive inside each other
      for (let j = 0; j < pool.length; j++) {
        if (i === j || !pool[j].alive) continue;
        const other = pool[j];
        const dx = other.x - v.x;
        const dz = other.z - v.z;
        const d = Math.hypot(dx, dz);
        if (d < 11.5) {
          const angle = Math.atan2(dx, dz);
          if (Math.abs(normalizeAngleDiff(angle, v.heading)) < 0.6) {
            desiredSpeed = d < 6.2 ? 1.5 : Math.min(desiredSpeed, Math.max(4, other.speed * 0.85));
          }
        }
      }
    } else {
      const seg = ROAD_NETWORK[v.segmentIndex];
      const pts = seg.points;
      let nextIdx = v.nodeIndex + v.direction;
      if (nextIdx >= pts.length || nextIdx < 0) {
        if (seg.closed) {
          nextIdx = (nextIdx + pts.length) % pts.length;
        } else {
          v.direction = v.direction === 1 ? -1 : 1;
          v.laneSide = v.laneSide === 1 ? -1 : 1;
          nextIdx = clamp(v.nodeIndex + v.direction, 0, pts.length - 1);
        }
      }

      const wp = getSegmentWaypoint(seg, nextIdx, v.laneSide, v.extraLaneOffset);
      targetX = wp.x;
      targetZ = wp.z;

      const distWp = Math.hypot(targetX - v.x, targetZ - v.z);
      if (distWp < 12) {
        v.nodeIndex = nextIdx;
        if (Math.random() < 0.35) {
          const pCur = pts[nextIdx];
          const curFwdX = Math.sin(v.heading);
          const curFwdZ = Math.cos(v.heading);
          for (let sIdx = 0; sIdx < ELIGIBLE_TRAFFIC_SEGMENTS.length; sIdx++) {
            const cand = ELIGIBLE_TRAFFIC_SEGMENTS[sIdx];
            if (cand.idx === v.segmentIndex || cand.seg.elevated) continue;
            const cPts = cand.seg.points;
            const matchIdx = cPts.findIndex(
              (pt) => Math.hypot(pt.x - pCur.x, pt.z - pCur.z) < 16
            );
            if (matchIdx < 0) continue;

            // Evaluate +1 and -1 outgoing direction so cars strictly preserve right-hand lane flow without U-turns
            let bestDir: 1 | -1 | null = null;
            let bestDot = 0.28; // disallow sharp >74 deg reverse/U-turns at junctions
            for (const dirTest of [1, -1] as const) {
              const adjIdx = matchIdx + dirTest;
              if (!cand.seg.closed && (adjIdx < 0 || adjIdx >= cPts.length)) continue;
              const adjPt = cPts[(adjIdx + cPts.length) % cPts.length];
              const tdx = adjPt.x - pCur.x;
              const tdz = adjPt.z - pCur.z;
              const tLen = Math.hypot(tdx, tdz) || 1;
              const dot = (tdx / tLen) * curFwdX + (tdz / tLen) * curFwdZ;
              if (dot > bestDot) {
                bestDot = dot;
                bestDir = dirTest;
              }
            }
            if (bestDir !== null) {
              v.segmentIndex = cand.idx;
              v.nodeIndex = matchIdx;
              v.direction = bestDir;
              v.laneSide = bestDir;
              break;
            }
          }
        }
      }

      // Stop at Red/Yellow Signals
      const fwdX = Math.sin(v.heading);
      const fwdZ = Math.cos(v.heading);
      for (let k = 0; k < CITY_SIGNAL_INTERSECTIONS.length; k++) {
        const inter = CITY_SIGNAL_INTERSECTIONS[k];
        const dx = inter.x - v.x;
        const dz = inter.z - v.z;
        const d = Math.hypot(dx, dz);
        if (d > 11 && d < 30) {
          const dotAhead = (dx / d) * fwdX + (dz / d) * fwdZ;
          if (dotAhead > 0.72) {
            const sig = getTrafficSignalState(simTimeSec, k);
            const isMovingNS = Math.abs(fwdZ) >= Math.abs(fwdX);
            const activeLight = isMovingNS ? sig.ns : sig.ew;
            if (activeLight === 'red' || activeLight === 'yellow') {
              desiredSpeed = 0;
              break;
            }
            desiredSpeed = Math.min(desiredSpeed, 11);
          }
        }
      }

      // Brake for player car ahead
      if (distToPlayer < 18) {
        const toPlayerAngle = Math.atan2(playerX - v.x, playerZ - v.z);
        if (Math.abs(normalizeAngleDiff(toPlayerAngle, v.heading)) < 0.65) {
          desiredSpeed = distToPlayer < 10 ? 0 : Math.min(desiredSpeed, 6);
        }
      }

      // Maintain safe distance in lane or subtly overtake on wide 22m+ boulevards
      v.extraLaneOffset = lerpVal(v.extraLaneOffset, 0, safeDt * 1.8);
      const specV = getTrafficSlotSpec(i);
      for (let j = 0; j < pool.length; j++) {
        if (i === j || !pool[j].alive) continue;
        const other = pool[j];
        const dx = other.x - v.x;
        const dz = other.z - v.z;
        const d = Math.hypot(dx, dz);
        if (d < 23) {
          const angle = Math.atan2(dx, dz);
          const sameHeading = Math.abs(normalizeAngleDiff(other.heading, v.heading)) < 0.95;
          if (Math.abs(normalizeAngleDiff(angle, v.heading)) < 0.56 && (sameHeading || d < 9.5)) {
            const specO = getTrafficSlotSpec(j);
            const stopDist = (specV.l + specO.l) * 0.5 + 5.2;
            if (seg.width >= 22 && d > stopDist + 2 && other.speed < v.cruiseSpeed * 0.55 && sameHeading) {
              v.extraLaneOffset = 1.9;
            } else {
              desiredSpeed =
                d <= stopDist ? 0 : Math.min(desiredSpeed, Math.max(0, other.speed * 0.72));
            }
          }
        }
      }
    }

    const targetHeading = Math.atan2(targetX - v.x, targetZ - v.z);
    const diff = normalizeAngleDiff(targetHeading, v.heading);
    const turnRate = v.chasingPlayer ? 3.4 : 2.6;
    v.heading += clamp(diff, -turnRate * safeDt, turnRate * safeDt);

    v.braking = desiredSpeed < v.speed - 1.5 || desiredSpeed === 0;
    const accel = desiredSpeed > v.speed ? 11 : 24;
    v.speed += clamp(desiredSpeed - v.speed, -accel * safeDt, accel * safeDt);

    v.x += Math.sin(v.heading) * v.speed * safeDt;
    v.z += Math.cos(v.heading) * v.speed * safeDt;
    v.wheelSpin += (v.speed / 0.38) * safeDt;

    // Keep traffic & pursuing police strictly off river walls / inside bridge deck lanes BEFORE sampling Y
    const bridgeCorr = getBridgeCorridorAt(v.x, v.z, 8);
    if (bridgeCorr) {
      if (v.y > 0.6 || !v.chasingPlayer) {
        // On/approaching bridge deck: keep strictly inside concrete guardrails so Y samples road deck/ramp
        v.x = clamp(
          v.x,
          bridgeCorr.centerX - bridgeCorr.halfWidth + 1.8,
          bridgeCorr.centerX + bridgeCorr.halfWidth - 1.8
        );
      } else {
        // Underneath near river bank while chasing: push clear of bridge piers
        const sideSign = v.x >= bridgeCorr.centerX ? 1 : -1;
        v.x = bridgeCorr.centerX + sideSign * (bridgeCorr.halfWidth + 6.5);
      }
    }

    // Slow down non-chasing NPCs if deflected off road edges and let them rejoin cleanly
    if (!v.chasingPlayer) {
      const roadSnap = getClosestRoad(v.x, v.z, true);
      if (roadSnap && roadSnap.distance > roadSnap.width * 0.55) {
        const pull = clamp((roadSnap.distance - roadSnap.width * 0.45) * 0.12, 0, 0.8);
        v.speed = Math.min(v.speed, v.cruiseSpeed * (1 - pull * 0.25));
      }
    }

    const surfaceInfo = getDriveableSurfaceHeight(v.x, v.z);
    v.y = surfaceInfo.height + 0.04;
  }

  // Pairwise physical separation across ALL active traffic/police vehicles (zero ghost overlapping!)
  for (let i = 0; i < pool.length; i++) {
    const a = pool[i];
    if (!a.alive) continue;
    const specA = getTrafficSlotSpec(i);
    const radA = Math.max(specA.w * 0.62, specA.l * 0.49);

    for (let j = i + 1; j < pool.length; j++) {
      const b = pool[j];
      if (!b.alive) continue;
      if (Math.abs(a.y - b.y) > 3.2) continue;

      const specB = getTrafficSlotSpec(j);
      const radB = Math.max(specB.w * 0.62, specB.l * 0.49);
      const minSep = radA + radB + 0.35;

      const dx = a.x - b.x;
      const dz = a.z - b.z;
      const distSq = dx * dx + dz * dz;
      if (distSq >= minSep * minSep) continue;

      const dist = Math.sqrt(distSq) || 0.01;
      const overlap = minSep - dist;
      const nx = distSq > 1e-5 ? dx / dist : Math.sin(a.heading);
      const nz = distSq > 1e-5 ? dz / dist : Math.cos(a.heading);
      const push = overlap * 0.54;

      a.x += nx * push;
      a.z += nz * push;
      b.x -= nx * push;
      b.z -= nz * push;

      // Brake trailing car instead of pushing lanes sideways into oncoming traffic
      const dotA = (b.x - a.x) * Math.sin(a.heading) + (b.z - a.z) * Math.cos(a.heading);
      const dotB = (a.x - b.x) * Math.sin(b.heading) + (a.z - b.z) * Math.cos(b.heading);
      if (dotA > 0.2) a.speed = Math.min(a.speed, Math.max(0, b.speed * 0.45));
      if (dotB > 0.2) b.speed = Math.min(b.speed, Math.max(0, a.speed * 0.45));

      for (const veh of [a, b]) {
        const br = getBridgeCorridorAt(veh.x, veh.z, 5);
        if (br && veh.y > 0.6) {
          veh.x = clamp(
            veh.x,
            br.centerX - br.halfWidth + 1.8,
            br.centerX + br.halfWidth - 1.8
          );
        }
        const sf = getDriveableSurfaceHeight(veh.x, veh.z);
        veh.y = sf.height + 0.04;
      }
    }
  }
}

function lerpVal(a: number, b: number, t: number): number {
  return a + (b - a) * clamp(t, 0, 1);
}
