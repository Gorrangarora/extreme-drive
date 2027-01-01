import { describe, expect, it } from 'vitest';
import { sanitizeSave } from '../game/engine/saveSanitize';
import { createDefaultCustomization } from '../game/vehicles/catalog';

const id = 'hypercar-valkyrie-cyan';
const current = { credits: 100, selectedVehicleId: id, customizations: {}, unlockedVehicles: [id], graphicsQuality: 'HIGH' };
const load = (save: unknown) => sanitizeSave(save, current, ['LOW', 'HIGH']);

describe('damaged saves', () => {
  it('falls back to defaults for wrong types', () => {
    const out = load({ credits: null, customizations: null, unlockedVehicles: 'x', selectedVehicleId: 'nope', graphicsQuality: 'MAX' });
    expect(out).toEqual(current);
  });
  it('fills in missing upgrade fields', () => {
    const out = load({ customizations: { [id]: { paintColor: '#ff0000' } } });
    const car = (out.customizations as Record<string, ReturnType<typeof createDefaultCustomization>>)[id];
    expect(car.paintColor).toBe('#ff0000');
    expect(car.upgrades).toEqual(createDefaultCustomization(id).upgrades);
  });
  it('ignores a save that is not an object', () => {
    expect(load(null)).toBe(current);
  });
});
