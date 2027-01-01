import { Room, type Client } from 'colyseus';
import { z } from 'zod';
import { RaceRoomState, PlayerState } from '../schemas/GameState.js';
import { validateMovementDelta, type MovementSample } from '../utils/antiCheat.js';

const MoveSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  z: z.number().finite(),
  heading: z.number().finite(),
  speedKmh: z.number().finite().min(0).max(520),
});

const ProgressSchema = z.object({
  lap: z.number().finite().int().min(1).max(20),
  checkpointIndex: z.number().finite().int().min(0).max(100),
  finished: z.boolean(),
  finishTimeMs: z.number().finite().int().min(0).max(3600000),
});

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export class RaceRoom extends Room<{ state: RaceRoomState }> {
  state = new RaceRoomState();
  maxClients = 8;
  patchRate = 50; // 20Hz authoritative snapshots
  maxMessagesPerSecond = 80;

  private lastSamples = new Map<string, MovementSample>();
  private raceStartedAtMs = 0;

  onCreate(options: Record<string, unknown>) {
    this.state.roomCode = typeof options.roomCode === 'string' && options.roomCode
      ? options.roomCode.toUpperCase()
      : generateRoomCode();
    this.state.roomName = typeof options.roomName === 'string' && options.roomName
      ? options.roomName.slice(0, 40)
      : 'Apex Online Grand Prix';
    this.state.trackId = typeof options.trackId === 'string' && options.trackId
      ? options.trackId
      : 'circuit-metro-gp';
    this.state.isPrivate = Boolean(options.isPrivate);
    this.state.phase = 'lobby';

    this.setMetadata({
      mode: 'racing',
      roomCode: this.state.roomCode,
      roomName: this.state.roomName,
      trackId: this.state.trackId,
      isPrivate: this.state.isPrivate,
      phase: this.state.phase,
    });

    this.onMessage('ready', (client, payload: { ready?: boolean; vehicleId?: string; paintColor?: string }) => {
      const p = this.state.players.get(client.sessionId);
      if (!p) return;
      if (typeof payload?.ready === 'boolean') p.ready = payload.ready;
      if (typeof payload?.vehicleId === 'string') p.vehicleId = payload.vehicleId.slice(0, 32);
      if (typeof payload?.paintColor === 'string') p.paintColor = payload.paintColor.slice(0, 16);
      this.checkStartRace();
    });

    this.onMessage('start_race', (client) => {
      if (client.sessionId === this.state.hostSessionId && this.state.phase === 'lobby') {
        this.beginCountdown();
      }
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

      this.lastSamples.set(client.sessionId, {
        x: p.x,
        y: p.y,
        z: p.z,
        timestampMs: now,
      });
    });

    this.onMessage('progress', (client, raw) => {
      if (this.state.phase !== 'racing') return;
      const p = this.state.players.get(client.sessionId);
      if (!p || p.finished) return;
      const parsed = ProgressSchema.safeParse(raw);
      if (!parsed.success) return;

      p.lap = parsed.data.lap;
      p.checkpointIndex = parsed.data.checkpointIndex;
      if (parsed.data.finished) {
        p.finished = true;
        p.finishTimeMs = Math.max(3000, Date.now() - this.raceStartedAtMs);
        this.checkAllFinished();
      }
    });

    this.setSimulationInterval(() => {
      if (this.state.phase === 'racing') {
        this.state.elapsedMs = Date.now() - this.raceStartedAtMs;
      }
    }, 100);
  }

  onJoin(client: Client, options: Record<string, unknown> = {}) {
    const p = new PlayerState();
    p.sessionId = client.sessionId;
    p.name = typeof options.username === 'string' && options.username.trim()
      ? options.username.trim().slice(0, 20)
      : `Driver_${client.sessionId.slice(0, 4)}`;
    p.vehicleId = typeof options.vehicleId === 'string' ? options.vehicleId.slice(0, 32) : 'car-sierra-red';
    p.paintColor = typeof options.paintColor === 'string' ? options.paintColor.slice(0, 16) : '#e11d48';
    p.connected = true;

    const index = this.state.players.size;
    p.x = (index % 2 === 0 ? -3.5 : 3.5);
    p.z = Math.floor(index / 2) * 9;

    if (!this.state.hostSessionId) {
      this.state.hostSessionId = client.sessionId;
    }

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
    if (this.state.hostSessionId === client.sessionId) {
      const next = Array.from(this.state.players.keys())[0] ?? '';
      this.state.hostSessionId = next;
    }
  }

  private checkStartRace() {
    if (this.state.phase !== 'lobby' || this.state.players.size < 1) return;
    let allReady = true;
    this.state.players.forEach((p) => {
      if (!p.ready) allReady = false;
    });
    if (allReady) {
      this.beginCountdown();
    }
  }

  private beginCountdown() {
    if (this.state.phase !== 'lobby') return;
    this.state.phase = 'countdown';
    this.state.countdownSec = 3;
    this.setMetadata({
      mode: 'racing',
      roomCode: this.state.roomCode,
      roomName: this.state.roomName,
      trackId: this.state.trackId,
      isPrivate: this.state.isPrivate,
      phase: 'countdown',
    });

    const timer = this.clock.setInterval(() => {
      if (this.state.countdownSec > 1) {
        this.state.countdownSec -= 1;
      } else {
        timer.clear();
        this.state.countdownSec = 0;
        this.state.phase = 'racing';
        this.raceStartedAtMs = Date.now();
        this.setMetadata({
          mode: 'racing',
          roomCode: this.state.roomCode,
          roomName: this.state.roomName,
          trackId: this.state.trackId,
          isPrivate: this.state.isPrivate,
          phase: 'racing',
        });
      }
    }, 1000);
  }

  private checkAllFinished() {
    let everyoneFinished = true;
    this.state.players.forEach((p) => {
      if (!p.finished) everyoneFinished = false;
    });
    if (everyoneFinished) {
      this.state.phase = 'finished';
    }
  }
}
