import { createDefaultCustomization, getVehicleById } from '../vehicles/catalog';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Keep a saved value only when it has the same shape as the default. */
function repair(saved: unknown, fallback: unknown): unknown {
  if (typeof fallback === 'number') {
    return typeof saved === 'number' && Number.isFinite(saved) && saved >= 0 ? saved : fallback;
  }
  if (Array.isArray(fallback)) {
    return Array.isArray(saved) ? saved.filter((v) => typeof v === 'string') : fallback;
  }
  if (isObj(fallback)) {
    if (!isObj(saved)) return fallback;
    const out: Obj = { ...fallback };
    for (const [key, value] of Object.entries(saved)) {
      if (key in fallback) out[key] = repair(value, fallback[key]);
      else if (typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value)) out[key] = value; // optional fields such as factoryGlbPath
    }
    return out;
  }
  return typeof saved === typeof fallback ? saved : fallback;
}

const knownCar = (id: unknown): id is string => typeof id === 'string' && getVehicleById(id)?.id === id;

/** Merge a possibly damaged save over the current defaults. */
export function sanitizeSave<T extends object>(persisted: unknown, current: T, qualities: readonly string[]): T {
  if (!isObj(persisted)) return current;
  const base = current as Obj;
  const out: Obj = { ...base };
  for (const [key, value] of Object.entries(persisted)) {
    if (!(key in base) || typeof base[key] === 'function') continue;
    if (key === 'customizations') {
      const cars: Obj = {};
      if (isObj(value)) {
        for (const [id, custom] of Object.entries(value)) {
          if (knownCar(id)) cars[id] = repair(custom, createDefaultCustomization(id));
        }
      }
      out[key] = cars;
    } else if (key === 'bestLapMsByTrack') {
      out[key] = isObj(value)
        ? Object.fromEntries(Object.entries(value).filter(([, ms]) => typeof ms === 'number' && Number.isFinite(ms) && ms > 0))
        : {};
    } else if (key === 'selectedVehicleId') {
      if (knownCar(value)) out[key] = value;
    } else if (key === 'graphicsQuality') {
      if (qualities.includes(value as string)) out[key] = value;
    } else {
      out[key] = repair(value, base[key]);
    }
  }
  return out as T;
}
