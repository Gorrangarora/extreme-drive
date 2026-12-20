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

export interface PingStabilizer {
  record: (rawRttMs: number, transport?: ControllerTransportKind) => number;
  reset: (transport?: ControllerTransportKind) => void;
  getValue: () => number;
}

const TRANSPORT_RANK: Record<ControllerTransportKind, number> = {
  none: 0,
  http: 1,
  supabase: 2,
  colyseus: 3,
  webrtc: 4,
};

/**
 * Stabilizes controller RTT readings against single-packet Wi-Fi / browser frame
 * spikes and numeric micro-flicker using spike clamping, rolling lower-median-of-7,
 * gentle EMA smoothing, and deadband hysteresis.
 */
export function createPingStabilizer(): PingStabilizer {
  let samples: number[] = [];
  let ema = 0;
  let displayed = 0;
  let driftCount = 0;
  let activeTransport: ControllerTransportKind = 'none';

  const reset = (nextTransport: ControllerTransportKind = 'none') => {
    samples = [];
    ema = 0;
    displayed = 0;
    driftCount = 0;
    activeTransport = nextTransport;
  };

  const record = (rawRttMs: number, transport: ControllerTransportKind = activeTransport): number => {
    if (!Number.isFinite(rawRttMs) || rawRttMs <= 0) return displayed;

    if (
      activeTransport !== 'none' &&
      transport !== 'none' &&
      transport !== activeTransport &&
      TRANSPORT_RANK[transport] > TRANSPORT_RANK[activeTransport]
    ) {
      // Upgraded to a faster transport (e.g. HTTP -> WebRTC): reset baseline cleanly
      samples = [];
      ema = 0;
      displayed = 0;
      driftCount = 0;
    }
    if (transport !== 'none') activeTransport = transport;

    let sample = Math.max(1, Math.min(600, rawRttMs));
    if (samples.length >= 3 && ema > 0 && sample > Math.max(25, ema * 1.65)) {
      // Strongly clamp Wi-Fi/serverless tail bursts so occasional high packets never swing ping
      sample = Math.max(1, ema * 1.15);
    }

    samples.push(sample);
    if (samples.length > 9) samples.shift();

    const sorted = [...samples].sort((a, b) => a - b);
    const midIdx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.38));
    const filtered = sorted[midIdx];

    if (samples.length <= 3) {
      // Fast warm-up recovery if the very first TLS/serverless packet had a cold start spike
      ema = filtered;
    } else {
      ema = ema === 0 ? filtered : ema * 0.88 + filtered * 0.12;
    }

    const candidate = Math.max(1, Math.round(ema));

    if (displayed === 0) {
      displayed = candidate;
      driftCount = 0;
    } else if (samples.length <= 3 && candidate < displayed * 0.7) {
      // Drop cleanly off a cold-start initial reading as warm packets arrive
      displayed = candidate;
      driftCount = 0;
    } else {
      const deadband = Math.max(4, Math.round(displayed * 0.22));
      if (Math.abs(candidate - displayed) >= deadband) {
        driftCount += 1;
        if (driftCount >= 2) {
          displayed = candidate;
          driftCount = 0;
        }
      } else {
        driftCount = 0;
      }
    }
    return displayed;
  };

  return {
    record,
    reset,
    getValue: () => displayed,
  };
}
