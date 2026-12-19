export type CombatVariant = 'ffa' | 'team' | 'last_car_standing';

export type PickupKind = 'missiles' | 'ammo' | 'mines' | 'repair' | 'nitro' | 'overdrive';

export interface ArenaPickupSpawn {
  id: string;
  kind: PickupKind;
  x: number;
  y: number;
  z: number;
}

export interface ArenaRamp {
  x: number;
  y: number;
  z: number;
  width: number;
  length: number;
  height: number;
  rotY: number;
}

export interface ArenaObstacle {
  x: number;
  y: number;
  z: number;
  width: number;
  height: number;
  depth: number;
  color: string;
}

export interface ArenaBoostPad {
  id: string;
  x: number;
  y: number;
  z: number;
  rotY: number;
}

export interface CombatArenaDefinition {
  id: string;
  name: string;
  description: string;
  radius: number;
  floorColor: string;
  wallColor: string;
  accentColor: string;
  spawnPoints: Array<{ x: number; y: number; z: number; heading: number }>;
  pickups: ArenaPickupSpawn[];
  ramps: ArenaRamp[];
  obstacles: ArenaObstacle[];
  boostPads: ArenaBoostPad[];
}

function buildRingSpawns(radius: number, count: number): Array<{ x: number; y: number; z: number; heading: number }> {
  const out: Array<{ x: number; y: number; z: number; heading: number }> = [];
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2;
    const x = Math.sin(angle) * radius;
    const z = Math.cos(angle) * radius;
    const heading = angle + Math.PI; // face inward toward center
    out.push({ x, y: 1.5, z, heading });
  }
  return out;
}

export const COMBAT_ARENAS: CombatArenaDefinition[] = [
  {
    id: 'apex-colosseum',
    name: 'Apex Steel Colosseum',
    description: 'High-impact circular battle dome with central jump deck, heavy cover pillars and weapon caches.',
    radius: 145,
    floorColor: '#1e293b',
    wallColor: '#0f172a',
    accentColor: '#f97316',
    spawnPoints: buildRingSpawns(110, 8),
    pickups: [
      { id: 'p-center-overdrive', kind: 'overdrive', x: 0, y: 5.5, z: 0 },
      { id: 'p-n-missiles', kind: 'missiles', x: 0, y: 1.5, z: -65 },
      { id: 'p-s-missiles', kind: 'missiles', x: 0, y: 1.5, z: 65 },
      { id: 'p-e-repair', kind: 'repair', x: 65, y: 1.5, z: 0 },
      { id: 'p-w-repair', kind: 'repair', x: -65, y: 1.5, z: 0 },
      { id: 'p-ne-mines', kind: 'mines', x: 48, y: 1.5, z: -48 },
      { id: 'p-nw-nitro', kind: 'nitro', x: -48, y: 1.5, z: -48 },
      { id: 'p-se-ammo', kind: 'ammo', x: 48, y: 1.5, z: 48 },
      { id: 'p-sw-mines', kind: 'mines', x: -48, y: 1.5, z: 48 },
    ],
    ramps: [
      { x: 0, y: 0, z: 24, width: 14, length: 18, height: 4.2, rotY: 0 },
      { x: 0, y: 0, z: -24, width: 14, length: 18, height: 4.2, rotY: Math.PI },
      { x: 24, y: 0, z: 0, width: 14, length: 18, height: 4.2, rotY: -Math.PI / 2 },
      { x: -24, y: 0, z: 0, width: 14, length: 18, height: 4.2, rotY: Math.PI / 2 },
    ],
    obstacles: [
      // Central raised Smash-Kart Overpass Deck
      { x: 0, y: 2.0, z: 0, width: 32, height: 4.0, depth: 32, color: '#334155' },
      // Colorful Smash-Kart arena bumper pillars
      { x: 68, y: 3.5, z: -68, width: 12, height: 7, depth: 12, color: '#ea580c' },
      { x: -68, y: 3.5, z: -68, width: 12, height: 7, depth: 12, color: '#2563eb' },
      { x: 68, y: 3.5, z: 68, width: 12, height: 7, depth: 12, color: '#16a34a' },
      { x: -68, y: 3.5, z: 68, width: 12, height: 7, depth: 12, color: '#ca8a04' },
    ],
    boostPads: [
      { id: 'bp-n', x: 0, y: 0.08, z: -88, rotY: 0 },
      { id: 'bp-s', x: 0, y: 0.08, z: 88, rotY: Math.PI },
      { id: 'bp-e', x: 88, y: 0.08, z: 0, rotY: -Math.PI / 2 },
      { id: 'bp-w', x: -88, y: 0.08, z: 0, rotY: Math.PI / 2 },
    ],
  },
  {
    id: 'cargo-container-yard',
    name: 'Smash Kart Docks Yard',
    description: 'Vibrant Smash-Kart style battle docks with mystery item crates, jump ramps, boost pads & shipping cover.',
    radius: 165,
    floorColor: '#27272a',
    wallColor: '#18181b',
    accentColor: '#06b6d4',
    spawnPoints: buildRingSpawns(130, 8),
    pickups: [
      { id: 'cy-c-missiles', kind: 'missiles', x: 0, y: 1.5, z: 0 },
      { id: 'cy-n-repair', kind: 'repair', x: 0, y: 1.5, z: -85 },
      { id: 'cy-s-repair', kind: 'repair', x: 0, y: 1.5, z: 85 },
      { id: 'cy-e-mines', kind: 'mines', x: 85, y: 1.5, z: 0 },
      { id: 'cy-w-nitro', kind: 'nitro', x: -85, y: 1.5, z: 0 },
      { id: 'cy-ne-ammo', kind: 'ammo', x: 62, y: 1.5, z: -62 },
      { id: 'cy-sw-overdrive', kind: 'overdrive', x: -62, y: 1.5, z: 62 },
    ],
    ramps: [
      { x: 35, y: 0, z: 0, width: 10, length: 16, height: 3.6, rotY: Math.PI / 2 },
      { x: -35, y: 0, z: 0, width: 10, length: 16, height: 3.6, rotY: -Math.PI / 2 },
    ],
    obstacles: [
      { x: -42, y: 2.5, z: -42, width: 16, height: 5, depth: 6, color: '#dc2626' },
      { x: 42, y: 2.5, z: -42, width: 16, height: 5, depth: 6, color: '#2563eb' },
      { x: -42, y: 2.5, z: 42, width: 16, height: 5, depth: 6, color: '#eab308' },
      { x: 42, y: 2.5, z: 42, width: 16, height: 5, depth: 6, color: '#059669' },
      { x: 0, y: 2.5, z: -48, width: 6, height: 5, depth: 18, color: '#ea580c' },
      { x: 0, y: 2.5, z: 48, width: 6, height: 5, depth: 18, color: '#0284c7' },
    ],
    boostPads: [
      { id: 'bp-cy-1', x: -75, y: 0.08, z: -75, rotY: Math.PI * 0.25 },
      { id: 'bp-cy-2', x: 75, y: 0.08, z: 75, rotY: -Math.PI * 0.75 },
    ],
  },
];

export function getArenaById(id: string): CombatArenaDefinition {
  return COMBAT_ARENAS.find((a) => a.id === id) ?? COMBAT_ARENAS[0];
}
