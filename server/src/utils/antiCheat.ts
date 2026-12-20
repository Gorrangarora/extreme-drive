export interface MovementSample {
  x: number;
  y: number;
  z: number;
  timestampMs: number;
}

export const SERVER_WORLD_HALF_SIZE = 2700;

/**
 * Authoritative anti-cheat sanity check against speed-hacks / teleportation.
 * Allows generous buffer for nitro bursts, lag spikes, and collisions while rejecting blatant impossible jumps.
 */
export function validateMovementDelta(
  prev: MovementSample,
  next: MovementSample,
  maxAllowedSpeedMs = 135 // ~486 km/h ceiling including nitro + downhill
): { valid: boolean; clampedX: number; clampedY: number; clampedZ: number; speedMs: number } {
  const dtSec = Math.max(0.016, (next.timestampMs - prev.timestampMs) / 1000);
  const dx = next.x - prev.x;
  const dy = next.y - prev.y;
  const dz = next.z - prev.z;
  const dist = Math.hypot(dx, dy, dz);
  const speedMs = dist / dtSec;

  // Reject NaN/Inf or out-of-world coordinates (matches 5.4km WORLD_HALF_SIZE = 2700)
  if (
    !Number.isFinite(next.x) ||
    !Number.isFinite(next.y) ||
    !Number.isFinite(next.z) ||
    Math.abs(next.x) > SERVER_WORLD_HALF_SIZE ||
    Math.abs(next.z) > SERVER_WORLD_HALF_SIZE ||
    next.y < -30 ||
    next.y > 400
  ) {
    return {
      valid: false,
      clampedX: prev.x,
      clampedY: prev.y,
      clampedZ: prev.z,
      speedMs,
    };
  }

  const maxStep = maxAllowedSpeedMs * dtSec + 8; // +8m jitter tolerance
  if (dist > maxStep) {
    const scale = maxStep / dist;
    return {
      valid: false,
      clampedX: prev.x + dx * scale,
      clampedY: prev.y + dy * scale,
      clampedZ: prev.z + dz * scale,
      speedMs,
    };
  }

  return {
    valid: true,
    clampedX: next.x,
    clampedY: next.y,
    clampedZ: next.z,
    speedMs,
  };
}

export function validateWeaponFireRate(
  lastFireMs: number,
  nowMs: number,
  weapon: 'mg' | 'missile' | 'mine'
): boolean {
  const minInterval = weapon === 'mg' ? 55 : weapon === 'missile' ? 450 : 600;
  return nowMs - lastFireMs >= minInterval;
}

export function applyAuthoritativeDamage(
  armor: number,
  health: number,
  damage: number
): { nextArmor: number; nextHealth: number; destroyed: boolean } {
  const safeDamage = Math.max(0, Math.min(120, damage));
  const absorbed = Math.min(armor, safeDamage * 0.72);
  const nextArmor = Math.max(0, Math.round(armor - absorbed));
  const nextHealth = Math.max(0, Math.round(health - (safeDamage - absorbed)));
  return {
    nextArmor,
    nextHealth,
    destroyed: nextHealth <= 0,
  };
}
