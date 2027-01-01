import { Room, type Client } from 'colyseus';
import { z } from 'zod';
import { OpenWorldRoomState, PlayerState } from '../schemas/GameState.js';
import { validateMovementDelta, type MovementSample } from '../utils/antiCheat.js';

const MoveSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  z: z.number().finite(),
  heading: z.number().finite(),
  speedKmh: z.number().finite().min(0).max(520),
});

export class OpenWorldRoom extends Room<{ state: OpenWorldRoomState }> {
  state = new OpenWorldRoomState();
  maxClients = 16;
  patchRate = 50;
  maxMessagesPerSecond = 80;

  private lastSamples = new Map<string, MovementSample>();

  onCreate(options: Record<string, unknown>) {
    this.state.roomName = typeof options.roomName === 'string' && options.roomName
      ? options.roomName.slice(0, 40)
      : 'Extreme Drive Open World';
    this.setMetadata({
      mode: 'open_world',
      roomName: this.state.roomName,
    });

    this.onMessage('move', (client, raw) => {
      const p = this.state.players.get(client.sessionId);
      if (!p) return;
      const parsed = MoveSchema.safeParse(raw);
      if (!parsed.success) return;

      const now = Date.now();
      const prev = this.lastSamples.get(client.sessionId) ?? {
        x: p.x,
        y: p.y,
        z: p.z,
        timestampMs: now - 50,
      };
      const check = validateMovementDelta(prev, {
        x: parsed.data.x,
        y: parsed.data.y,
        z: parsed.data.z,
        timestampMs: now,
      });

      p.x = check.clampedX;
      p.y = check.clampedY;
      p.z = check.clampedZ;
      p.heading = parsed.data.heading;
      p.speedKmh = parsed.data.speedKmh;
      this.lastSamples.set(client.sessionId, { x: p.x, y: p.y, z: p.z, timestampMs: now });
    });

    this.clock.setInterval(() => {
      this.state.timeOfDay = (this.state.timeOfDay + 0.02) % 24;
    }, 1000);
  }

  onJoin(client: Client, options: Record<string, unknown> = {}) {
    const p = new PlayerState();
    p.sessionId = client.sessionId;
    p.name = typeof options.username === 'string' && options.username.trim()
      ? options.username.trim().slice(0, 20)
      : `Cruiser_${client.sessionId.slice(0, 4)}`;
    p.vehicleId = typeof options.vehicleId === 'string' ? options.vehicleId.slice(0, 32) : 'car-sierra-red';
    p.paintColor = typeof options.paintColor === 'string' ? options.paintColor.slice(0, 16) : '#e11d48';
    p.x = (Math.random() - 0.5) * 20;
    p.y = 2.6;
    p.z = 38 + Math.random() * 14;
    this.state.players.set(client.sessionId, p);
  }

  async onDrop(client: Client) {
    const p = this.state.players.get(client.sessionId);
    if (p) p.connected = false;
    try {
      await this.allowReconnection(client, 15);
      if (p) p.connected = true;
    } catch {
      this.state.players.delete(client.sessionId);
    }
  }

  onLeave(client: Client) {
    this.state.players.delete(client.sessionId);
    this.lastSamples.delete(client.sessionId);
  }
}
