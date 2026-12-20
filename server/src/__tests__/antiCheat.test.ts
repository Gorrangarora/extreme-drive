import { describe, expect, it } from 'vitest';
import {
  applyAuthoritativeDamage,
  validateCombatHitClaim,
  validateMovementDelta,
  validateWeaponFireRate,
} from '../utils/antiCheat.js';

describe('Multiplayer Anti-Cheat & Authoritative Combat Validation', () => {
  it('accepts normal vehicle movement within velocity envelope', () => {
    const res = validateMovementDelta(
      { x: 0, y: 2, z: 0, timestampMs: 1000 },
      { x: 0, y: 2, z: 4, timestampMs: 1050 }
    );
    expect(res.valid).toBe(true);
    expect(res.clampedZ).toBe(4);
  });

  it('accepts outer-biome coordinates up to 2700m and rejects out-of-world coordinates', () => {
    const outerValid = validateMovementDelta(
      { x: -2375, y: 5, z: -2175, timestampMs: 1000 },
      { x: -2380, y: 5, z: -2180, timestampMs: 1100 }
    );
    expect(outerValid.valid).toBe(true);
    expect(outerValid.clampedX).toBe(-2380);
    expect(outerValid.clampedZ).toBe(-2180);

    const outOfWorld = validateMovementDelta(
      { x: 2690, y: 5, z: 0, timestampMs: 1000 },
      { x: 2750, y: 5, z: 0, timestampMs: 1100 }
    );
    expect(outOfWorld.valid).toBe(false);
    expect(outOfWorld.clampedX).toBe(2690);
  });

  it('clamps blatant teleportation / speed hacking', () => {
    const res = validateMovementDelta(
      { x: 0, y: 2, z: 0, timestampMs: 1000 },
      { x: 0, y: 2, z: 500, timestampMs: 1050 }
    );
    expect(res.valid).toBe(false);
    expect(res.clampedZ).toBeLessThan(30);
  });

  it('enforces minimum weapon cooldown intervals', () => {
    expect(validateWeaponFireRate(1000, 1020, 'mg')).toBe(false);
    expect(validateWeaponFireRate(1000, 1070, 'mg')).toBe(true);
    expect(validateWeaponFireRate(1000, 1200, 'missile')).toBe(false);
    expect(validateWeaponFireRate(1000, 1500, 'missile')).toBe(true);
  });

  it('computes authoritative damage and destruction flag', () => {
    const res = applyAuthoritativeDamage(0, 30, 50);
    expect(res.nextHealth).toBe(0);
    expect(res.destroyed).toBe(true);
  });

  it('rejects spoofed combat hit claims without recent fire or out of range', () => {
    expect(
      validateCombatHitClaim({
        lastFireMs: 0,
        lastHitClaimMs: 0,
        nowMs: 2000,
        distanceM: 40,
        damage: 50,
      }).valid
    ).toBe(false);

    expect(
      validateCombatHitClaim({
        lastFireMs: 1800,
        lastHitClaimMs: 1000,
        nowMs: 2000,
        distanceM: 320,
        damage: 50,
      }).valid
    ).toBe(false);

    const ok = validateCombatHitClaim({
      lastFireMs: 1800,
      lastHitClaimMs: 1000,
      nowMs: 2000,
      distanceM: 45,
      damage: 120,
    });
    expect(ok.valid).toBe(true);
    expect(ok.clampedDamage).toBe(95);
  });
});
