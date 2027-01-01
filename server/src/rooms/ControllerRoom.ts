import { Room, type Client } from 'colyseus';
import { z } from 'zod';

const JoinRoleSchema = z.object({
  pairCode: z.string().min(4).max(8),
  role: z.enum(['host', 'pad']),
  deviceName: z.string().max(40).optional(),
});

const PadInputSchema = z.object({
  throttle: z.number().finite().min(-1).max(1),
  steer: z.number().finite().min(-1).max(1),
  handbrake: z.boolean(),
  nitro: z.boolean(),
  firing: z.boolean(),
  horn: z.boolean(),
  seq: z.number().finite().optional().default(0),
  ts: z.number().finite().optional(),
  action: z
    .enum([
      'cycle_camera',
      'toggle_headlights',
      'toggle_weapons',
      'toggle_mirrors',
      'cycle_weapon',
      'reset_car',
      'toggle_pause',
    ])
    .optional(),
});

const TelemetrySchema = z.object({
  speedKmh: z.number().finite(),
  gear: z.string(),
  rpm: z.number().finite(),
  nitro: z.number().finite(),
  health: z.number().finite(),
  maxHealth: z.number().finite(),
  armor: z.number().finite(),
  maxArmor: z.number().finite(),
  wantedLevel: z.number().finite(),
  activeWeapon: z.enum(['mg', 'missile', 'mine']),
  mode: z.enum(['open_world', 'racing', 'combat']),
  biome: z.string(),
  headlightsOn: z.boolean(),
  mirrorsOn: z.boolean().optional().default(true),
  weaponsVisible: z.boolean(),
  vehicleName: z.string(),
  paused: z.boolean(),
  ts: z.number().finite(),
});

/**
 * Low-latency WebSocket relay room pairing one desktop host with one mobile
 * controller emulator by 6-digit pairing code.
 */
export class ControllerRoom extends Room {
  maxClients = 4;
  maxMessagesPerSecond = 120;

  private pairCode = '';
  private hostClient: Client | null = null;
  private padClient: Client | null = null;
  private padJoinSeq = 0;
  private padDeviceName = 'Mobile Emulator';
  private clientRoles = new Map<string, 'host' | 'pad'>();

  onCreate(options: Record<string, unknown> = {}) {
    const code = typeof options.pairCode === 'string' ? options.pairCode.toUpperCase().slice(0, 8) : '';
    this.pairCode = code;
    this.setMetadata({ mode: 'controller', pairCode: code });

    this.onMessage('pad_input', (client, raw) => {
      if (this.clientRoles.get(client.sessionId) !== 'pad') return;
      const parsed = PadInputSchema.safeParse(raw);
      if (!parsed.success) return;
      this.hostClient?.send('pad_input', parsed.data);
    });

    this.onMessage('hud_telemetry', (client, raw) => {
      if (this.clientRoles.get(client.sessionId) !== 'host') return;
      const parsed = TelemetrySchema.safeParse(raw);
      if (!parsed.success) return;
      this.padClient?.send('hud_telemetry', parsed.data);
    });

    this.onMessage('ping', (client, payload: { ts?: number }) => {
      client.send('pong', { ts: typeof payload?.ts === 'number' ? payload.ts : Date.now() });
    });

    this.onMessage('rtc_signal', (client, payload: Record<string, unknown>) => {
      const role = this.clientRoles.get(client.sessionId);
      if (role === 'host') {
        this.padClient?.send('rtc_signal', payload);
      } else if (role === 'pad') {
        this.hostClient?.send('rtc_signal', payload);
      }
    });
  }

  onJoin(client: Client, options: Record<string, unknown> = {}) {
    const parsed = JoinRoleSchema.safeParse({
      pairCode: typeof options.pairCode === 'string' ? options.pairCode.toUpperCase() : this.pairCode,
      role: options.role,
      deviceName: typeof options.deviceName === 'string' ? options.deviceName.slice(0, 40) : undefined,
    });
    const role: 'host' | 'pad' = parsed.success ? parsed.data.role : 'pad';

    if (role === 'host') {
      if (this.hostClient && this.hostClient.sessionId !== client.sessionId) {
        this.clientRoles.delete(this.hostClient.sessionId);
        this.hostClient.leave(4000, 'Replaced by newer host connection');
      }
      this.hostClient = client;
    } else {
      if (this.padClient && this.padClient.sessionId !== client.sessionId) {
        this.clientRoles.delete(this.padClient.sessionId);
        this.padClient.leave(4000, 'Replaced by newer phone controller');
      }
      this.padClient = client;
      this.padJoinSeq += 1;
      if (parsed.success && parsed.data.deviceName) {
        this.padDeviceName = parsed.data.deviceName;
      }
    }

    this.clientRoles.set(client.sessionId, role);
    this.broadcastPeerStatus();
  }

  onLeave(client: Client) {
    const role = this.clientRoles.get(client.sessionId);
    this.clientRoles.delete(client.sessionId);

    if (role === 'host' && this.hostClient?.sessionId === client.sessionId) {
      this.hostClient = null;
    } else if (role === 'pad' && this.padClient?.sessionId === client.sessionId) {
      this.padClient = null;
    }
    this.broadcastPeerStatus();
  }

  private broadcastPeerStatus() {
    this.broadcast('peer_status', {
      pairCode: this.pairCode,
      hostConnected: Boolean(this.hostClient),
      padConnected: Boolean(this.padClient),
      padJoinSeq: this.padJoinSeq,
      padDeviceName: this.padDeviceName,
    });
  }
}
