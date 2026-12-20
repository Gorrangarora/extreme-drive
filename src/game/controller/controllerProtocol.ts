export type ControllerAction =
  | 'cycle_camera'
  | 'toggle_headlights'
  | 'toggle_weapons'
  | 'toggle_mirrors'
  | 'cycle_weapon'
  | 'reset_car'
  | 'toggle_pause';

export type ControllerTransportKind = 'none' | 'webrtc' | 'colyseus' | 'supabase' | 'http';

export interface ControllerInputPacket {
  throttle: number; // -1..1 (brake/reverse to full gas)
  steer: number; // -1..1 (right to left in world steer axis)
  handbrake: boolean;
  nitro: boolean;
  firing: boolean;
  horn: boolean;
  seq: number;
  ts: number;
  action?: ControllerAction;
}

export interface ControllerTelemetryPacket {
  speedKmh: number;
  gear: string;
  rpm: number;
  nitro: number;
  health: number;
  maxHealth: number;
  armor: number;
  maxArmor: number;
  wantedLevel: number;
  activeWeapon: 'mg' | 'missile' | 'mine';
  mode: 'open_world' | 'racing' | 'combat';
  biome: string;
  headlightsOn: boolean;
  mirrorsOn: boolean;
  weaponsVisible: boolean;
  vehicleName: string;
  paused: boolean;
  ts: number;
}

const VALID_ACTIONS = new Set<ControllerAction>([
  'cycle_camera',
  'toggle_headlights',
  'toggle_weapons',
  'toggle_mirrors',
  'cycle_weapon',
  'reset_car',
  'toggle_pause',
]);

export function generatePairCode(): string {
  const n = Math.floor(100000 + Math.random() * 900000);
  return String(n);
}

export function normalizePairCode(raw: string): string {
  return raw.replace(/[^0-9A-Za-z]/g, '').toUpperCase().slice(0, 8);
}

export function isValidPairCode(code: string): boolean {
  return /^[0-9A-Z]{4,8}$/.test(code);
}

export function clampControllerInput(raw: Partial<ControllerInputPacket>): ControllerInputPacket {
  const num = (v: unknown, lo: number, hi: number): number => {
    const n = typeof v === 'number' && Number.isFinite(v) ? v : 0;
    return Math.max(lo, Math.min(hi, n));
  };
  const action =
    typeof raw.action === 'string' && VALID_ACTIONS.has(raw.action as ControllerAction)
      ? (raw.action as ControllerAction)
      : undefined;

  return {
    throttle: num(raw.throttle, -1, 1),
    steer: num(raw.steer, -1, 1),
    handbrake: Boolean(raw.handbrake),
    nitro: Boolean(raw.nitro),
    firing: Boolean(raw.firing),
    horn: Boolean(raw.horn),
    seq: typeof raw.seq === 'number' && Number.isFinite(raw.seq) ? raw.seq : 0,
    ts: typeof raw.ts === 'number' && Number.isFinite(raw.ts) ? raw.ts : Date.now(),
    ...(action ? { action } : {}),
  };
}

export function buildEmptyTelemetryPacket(): ControllerTelemetryPacket {
  return {
    speedKmh: 0,
    gear: 'N',
    rpm: 950,
    nitro: 100,
    health: 100,
    maxHealth: 100,
    armor: 80,
    maxArmor: 80,
    wantedLevel: 0,
    activeWeapon: 'mg',
    mode: 'open_world',
    biome: 'city',
    headlightsOn: false,
    mirrorsOn: true,
    weaponsVisible: true,
    vehicleName: 'Sierra GT Turbo',
    paused: false,
    ts: Date.now(),
  };
}
