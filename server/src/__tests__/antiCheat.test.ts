import { describe, expect, it } from 'vitest';
import {
  applyAuthoritativeDamage,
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
});
