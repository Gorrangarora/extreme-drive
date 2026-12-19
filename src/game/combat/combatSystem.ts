import { WORLD_LANDMARKS, clamp, type WorldLandmark } from '../world/worldMap';

export interface LockTargetCandidate {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  health: number;
  maxHealth: number;
  isFriendly?: boolean;
}

export interface LockResult {
  targetId: string | null;
  targetName: string;
  distance: number;
  healthPct: number;
  score: number;
}

/**
 * Selects the highest-priority auto-locking missile target within forward targeting cone & range.
 */
export function findBestMissileTarget(
  originX: number,
  originY: number,
  originZ: number,
  heading: number,
  candidates: LockTargetCandidate[],
  maxRange = 240,
  coneCosThreshold = 0.52
): LockResult {
  const fwdX = Math.sin(heading);
  const fwdZ = Math.cos(heading);

  let best: LockResult = {
    targetId: null,
    targetName: '',
    distance: 0,
    healthPct: 1,
    score: -Infinity,
  };

  for (const c of candidates) {
    if (c.isFriendly || c.health <= 0) continue;
    const dx = c.x - originX;
    const dy = c.y - originY;
    const dz = c.z - originZ;
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (dist < 6 || dist > maxRange) continue;

    const horizLen = Math.hypot(dx, dz) || 1;
    const dot = (dx / horizLen) * fwdX + (dz / horizLen) * fwdZ;
    if (dot < coneCosThreshold) continue;

    // Favor centered targets closer to the player
    const score = dot * 120 - dist * 0.35;
    if (score > best.score) {
      best = {
        targetId: c.id,
        targetName: c.name,
        distance: dist,
        healthPct: clamp(c.health / Math.max(1, c.maxHealth), 0, 1),
        score,
      };
    }
  }

  return best;
}

export interface DamageOutcome {
  nextArmor: number;
  nextHealth: number;
  destroyed: boolean;
}

export function applyCombatDamage(
  currentArmor: number,
  currentHealth: number,
  incomingDamage: number
): DamageOutcome {
  const dmg = Math.max(0, incomingDamage);
  const armorAbsorb = Math.min(currentArmor, dmg * 0.72);
  const nextArmor = Math.max(0, currentArmor - armorAbsorb);
  const healthDamage = dmg - armorAbsorb;
  const nextHealth = Math.max(0, currentHealth - healthDamage);

  return {
    nextArmor: Math.round(nextArmor),
    nextHealth: Math.round(nextHealth),
    destroyed: nextHealth <= 0,
  };
}

export interface WantedEvasionOutcome {
  nextWantedLevel: number;
  nextTimer: number;
  evadePct: number;
  evading: boolean;
  cleared: boolean;
}

/**
 * Advances GTA-style wanted evasion cooldown based on nearest police cruiser distance.
 * Outside police search radius (90m) the player steadily cools down heat; inside 75m heat stalls.
 */
export function stepWantedEvasion(
  wantedLevel: number,
  evadeTimerSec: number,
  nearestPoliceDist: number,
  dt: number
): WantedEvasionOutcome {
  if (wantedLevel <= 0) {
    return { nextWantedLevel: 0, nextTimer: 0, evadePct: 0, evading: false, cleared: false };
  }

  const requiredSec = 7 + wantedLevel * 2.5;
  const isOutOfSight = nearestPoliceDist > 90;
  let nextTimer = evadeTimerSec;

  if (isOutOfSight) {
    nextTimer += dt;
  } else if (nearestPoliceDist < 70) {
    nextTimer = Math.max(0, nextTimer - dt * 2.5);
  }

  if (nextTimer >= requiredSec) {
    return {
      nextWantedLevel: 0,
      nextTimer: 0,
      evadePct: 100,
      evading: false,
      cleared: true,
    };
  }

  return {
    nextWantedLevel: wantedLevel,
    nextTimer,
    evadePct: Math.round(clamp((nextTimer / requiredSec) * 100, 0, 99)),
    evading: isOutOfSight,
    cleared: false,
  };
}

export interface GarageProximityInfo {
  landmark: WorldLandmark;
  distance: number;
  isInside: boolean;
}

export function getGarageProximity(playerX: number, playerZ: number): GarageProximityInfo | null {
  let closest: GarageProximityInfo | null = null;
  for (const lm of WORLD_LANDMARKS) {
    if (lm.kind !== 'garage') continue;
    const distInside = Math.hypot(playerX - lm.x, playerZ - lm.z);
    const doorX = lm.entryX ?? lm.x;
    const doorZ = lm.entryZ ?? lm.z + 5;
    const distApproach = Math.min(distInside, Math.hypot(playerX - doorX, playerZ - doorZ));
    if (distApproach <= 32 && (!closest || distApproach < closest.distance)) {
      closest = {
        landmark: lm,
        distance: distApproach,
        isInside: distInside <= 7.8 || Math.hypot(playerX - doorX, playerZ - doorZ) <= 5.5,
      };
    }
  }
  return closest;
}

export function findNearbyGarageBay(playerX: number, playerZ: number): WorldLandmark | null {
  const info = getGarageProximity(playerX, playerZ);
  return info && info.isInside ? info.landmark : null;
}
