'use client';

import { Client, Callbacks, type Room } from '@colyseus/sdk';
import { useGameStore } from '../engine/store';
import { liveTelemetry, type RemoteRacerBlip } from '../engine/telemetry';
import { combatVFXState, spawnExplosion } from '../components/CombatVFX';
import { audioEngine } from '../engine/audio';

export interface PublicRoomSummary {
  roomId: string;
  name: string;
  clients: number;
  maxClients: number;
  metadata: {
    mode?: string;
    roomCode?: string;
    roomName?: string;
    trackId?: string;
    arenaId?: string;
    variant?: string;
    phase?: string;
    isPrivate?: boolean;
  };
}

export function isMultiplayerConfigured(): boolean {
  const envUrl = process.env.NEXT_PUBLIC_MULTIPLAYER_URL;
  if (envUrl && !envUrl.includes('your-colyseus-server')) {
    return true;
  }
  if (typeof window !== 'undefined') {
    const h = window.location.hostname;
    return h === 'localhost' || h === '127.0.0.1';
  }
  return false;
}

export function getMultiplayerBaseUrl(): string {
  const envUrl = process.env.NEXT_PUBLIC_MULTIPLAYER_URL;
  if (envUrl && !envUrl.includes('your-colyseus-server')) return envUrl;
  return 'http://localhost:2567';
}

class MultiplayerController {
  private client: Client | null = null;
  public activeRoom: Room | null = null;
  private moveIntervalId: ReturnType<typeof setInterval> | null = null;
  private lastReconnectToken: string | null = null;

  private getClient(): Client {
    if (!this.client) {
      this.client = new Client(getMultiplayerBaseUrl());
    }
    return this.client;
  }

  public async checkServerHealth(): Promise<{ online: boolean; error?: string }> {
    if (!isMultiplayerConfigured()) {
      return {
        online: false,
        error:
          'Online multiplayer server is not configured on this standalone Vercel site. Play Open World, AI Racing, and AI Smash Arena offline or set NEXT_PUBLIC_MULTIPLAYER_URL.',
      };
    }
    try {
      const res = await fetch(`${getMultiplayerBaseUrl()}/health`, {
        method: 'GET',
        signal: AbortSignal.timeout(3000),
      });
      if (!res.ok) return { online: false, error: `HTTP ${res.status}` };
      return { online: true };
    } catch {
      return {
        online: false,
        error: `Multiplayer server unreachable at ${getMultiplayerBaseUrl()}`,
      };
    }
  }

  public async fetchPublicRooms(): Promise<{
    online: boolean;
    rooms: PublicRoomSummary[];
    error?: string;
  }> {
    if (!isMultiplayerConfigured()) {
      return {
        online: false,
        rooms: [],
        error:
          'Standalone Vercel deployment mode: host the persistent server/ directory separately and set NEXT_PUBLIC_MULTIPLAYER_URL for live WebSocket rooms. Open World, AI Racing, and AI Smash & Crash Arena work immediately!',
      };
    }
    try {
      const res = await fetch(`${getMultiplayerBaseUrl()}/api/rooms`, {
        method: 'GET',
        signal: AbortSignal.timeout(3500),
      });
      if (!res.ok) {
        return { online: false, rooms: [], error: `Server returned HTTP ${res.status}` };
      }
      const data = (await res.json()) as { ok: boolean; rooms: PublicRoomSummary[] };
      return { online: true, rooms: data.rooms ?? [] };
    } catch {
      return {
        online: false,
        rooms: [],
        error: `Could not reach multiplayer server at ${getMultiplayerBaseUrl()}`,
      };
    }
  }

  public async joinRoomByCode(code: string): Promise<PublicRoomSummary> {
    const clean = code.trim().toUpperCase();
    const res = await fetch(`${getMultiplayerBaseUrl()}/api/rooms/by-code/${encodeURIComponent(clean)}`);
    if (!res.ok) {
      throw new Error('Room code not found or expired.');
    }
    const data = (await res.json()) as { ok: boolean; room?: PublicRoomSummary; error?: string };
    if (!data.ok || !data.room) {
      throw new Error(data.error || 'Room not found.');
    }
    return data.room;
  }

  public async createOrJoinRoom(params: {
    roomType: 'race_room' | 'combat_room' | 'open_world_room';
    action: 'create' | 'joinOrCreate' | 'joinById';
    roomId?: string;
    options?: Record<string, unknown>;
  }): Promise<Room> {
    await this.leaveActiveRoom();

    const store = useGameStore.getState();
    const custom = store.customizations[store.selectedVehicleId];
    const joinOptions = {
      username: store.user.username,
      vehicleId: store.selectedVehicleId,
      paintColor: custom?.paintColor ?? '#e11d48',
      ...params.options,
    };

    const client = this.getClient();
    let room: Room;
    if (params.action === 'create') {
      room = await client.create(params.roomType, joinOptions);
    } else if (params.action === 'joinById' && params.roomId) {
      room = await client.joinById(params.roomId, joinOptions);
    } else {
      room = await client.joinOrCreate(params.roomType, joinOptions);
    }

    this.attachRoomListeners(room, params.roomType);
    // Ensure initial Schema state frame has arrived before returning room
    if (!room.state || (params.roomType !== 'open_world_room' && !(room.state as { roomCode?: string }).roomCode)) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 1200);
        room.onStateChange.once(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
    return room;
  }

  public async tryReconnect(): Promise<boolean> {
    if (!this.lastReconnectToken) return false;
    try {
      const room = await this.getClient().reconnect(this.lastReconnectToken);
      const kind =
        room.name === 'combat_room'
          ? 'combat_room'
          : room.name === 'open_world_room'
            ? 'open_world_room'
            : 'race_room';
      this.attachRoomListeners(room, kind);
      return true;
    } catch {
      return false;
    }
  }

  private attachRoomListeners(
    room: Room,
    roomType: 'race_room' | 'combat_room' | 'open_world_room'
  ) {
    this.activeRoom = room;
    this.lastReconnectToken = room.reconnectionToken;

    const store = useGameStore.getState();
    store.setMultiplayerState({
      multiplayerRoomId: room.roomId,
      multiplayerConnected: true,
      multiplayerError: null,
    });

    const syncEntities = () => {
      const state = room.state as {
        roomCode?: string;
        phase?: string;
        countdownSec?: number;
        timeRemainingSec?: number;
        winnerName?: string;
        players?: Map<string, Record<string, unknown>>;
      };
      if (!state) return;

      const remotes: RemoteRacerBlip[] = [];
      let totalPlayers = 0;

      state.players?.forEach((p, sid) => {
        totalPlayers += 1;
        if (sid === room.sessionId) {
          if (roomType === 'combat_room') {
            useGameStore.getState().setCombatVitals({
              health: Number(p.health ?? 120),
              armor: Number(p.armor ?? 80),
              kills: Number(p.kills ?? 0),
              deaths: Number(p.deaths ?? 0),
              respawnTimerSec: p.alive === false ? 3 : 0,
            });
            useGameStore.getState().setCombatArenaState({
              combatScore: Number(p.score ?? 0),
            });
          }
          return;
        }

        remotes.push({
          id: sid,
          name: String(p.name ?? 'Player'),
          x: Number(p.x ?? 0),
          y: Number(p.y ?? 2.5),
          z: Number(p.z ?? 0),
          heading: Number(p.heading ?? 0),
          speedKmh: Number(p.speedKmh ?? 0),
          health: Number(p.health ?? 120),
          maxHealth: Number(p.maxHealth ?? 120),
          armor: Number(p.armor ?? 80),
          maxArmor: Number(p.maxArmor ?? 80),
          team: p.team === 'red' || p.team === 'blue' ? p.team : undefined,
          lap: Number(p.lap ?? 1),
          checkpointIndex: Number(p.checkpointIndex ?? 0),
          finished: Boolean(p.finished),
          finishTimeMs: Number(p.finishTimeMs ?? 0),
          vehicleId: String(p.vehicleId ?? 'car-sierra-red'),
          paintColor: String(p.paintColor ?? '#2563eb'),
          alive: p.alive !== false,
        });
      });

      liveTelemetry.remoteEntities = remotes;
      useGameStore.getState().setMultiplayerState({
        multiplayerRoomCode: state.roomCode ?? null,
        multiplayerPlayerCount: totalPlayers,
      });

      if (roomType === 'race_room' && state.phase) {
        useGameStore.getState().setRaceState({
          raceStatus: state.phase as 'idle' | 'lobby' | 'countdown' | 'racing' | 'finished',
          raceCountdown: Number(state.countdownSec ?? 0),
        });
      } else if (roomType === 'combat_room' && state.phase) {
        useGameStore.getState().setCombatArenaState({
          combatStatus: state.phase as 'idle' | 'lobby' | 'countdown' | 'active' | 'finished',
          combatTimeRemainingSec: Number(state.timeRemainingSec ?? 180),
        });
      }
    };

    try {
      const callbacks = Callbacks.get(room);
      callbacks.onAdd('players', () => syncEntities());
      callbacks.onRemove('players', () => syncEntities());
    } catch {
      // Fallback to state change listener
    }

    room.onStateChange(() => {
      syncEntities();
    });

    room.onMessage('peer_status', () => {}); // controller presence, not used here
    room.onMessage('weapon_fx', (fx: Record<string, unknown>) => {
      const weapon = fx.weapon;
      const x = Number(fx.x ?? 0);
      const y = Number(fx.y ?? 2);
      const z = Number(fx.z ?? 0);
      const dx = Number(fx.dx ?? 0);
      const dz = Number(fx.dz ?? 1);
      if (weapon === 'mg') {
        combatVFXState.tracers.push({
          id: `net-tr-${Date.now()}-${Math.random()}`,
          x,
          y,
          z,
          vx: dx * 165,
          vy: 0,
          vz: dz * 165,
          life: 1.0,
          ownerId: String(fx.ownerId ?? 'remote'),
        });
      } else if (weapon === 'missile') {
        combatVFXState.missiles.push({
          id: `net-msl-${Date.now()}-${Math.random()}`,
          x,
          y,
          z,
          vx: dx * 70,
          vy: 1,
          vz: dz * 70,
          targetId: typeof fx.targetId === 'string' ? fx.targetId : null,
          life: 4.0,
          ownerId: String(fx.ownerId ?? 'remote'),
          damage: 0,
        });
      } else if (weapon === 'mine') {
        combatVFXState.mines.push({
          id: `net-mine-${Date.now()}-${Math.random()}`,
          x,
          y,
          z,
          ownerId: String(fx.ownerId ?? 'remote'),
          armTimer: 0.7,
          life: 30,
        });
      }
    });

    room.onMessage('player_wrecked', (evt: { victimName?: string; attackerName?: string; x?: number; y?: number; z?: number }) => {
      spawnExplosion(Number(evt.x ?? 0), Number(evt.y ?? 2), Number(evt.z ?? 0), 1.9);
      audioEngine.playExplosion();
      useGameStore
        .getState()
        .pushKillFeed(`${evt.attackerName ?? 'Player'} wrecked ${evt.victimName ?? 'Rival'}!`, 'red');
    });

    room.onLeave((code) => {
      if (this.moveIntervalId) {
        clearInterval(this.moveIntervalId);
        this.moveIntervalId = null;
      }
      useGameStore.getState().setMultiplayerState({
        multiplayerConnected: false,
        multiplayerError: code > 1000 ? `Disconnected (code ${code})` : null,
      });
    });

    // Send 20Hz local player telemetry packets
    this.moveIntervalId = setInterval(() => {
      if (!this.activeRoom) return;
      this.activeRoom.send('move', {
        x: liveTelemetry.x,
        y: liveTelemetry.y,
        z: liveTelemetry.z,
        heading: liveTelemetry.heading,
        speedKmh: liveTelemetry.speedKmh,
      });
    }, 50);
  }

  public sendReady(ready = true): void {
    const store = useGameStore.getState();
    this.activeRoom?.send('ready', {
      ready,
      vehicleId: store.selectedVehicleId,
      paintColor: store.customizations[store.selectedVehicleId]?.paintColor ?? '#e11d48',
    });
  }

  public sendStartMatch(): void {
    this.activeRoom?.send(this.activeRoom.name === 'combat_room' ? 'start_combat' : 'start_race', {});
  }

  public sendRaceProgress(lap: number, checkpointIndex: number, finished: boolean, finishTimeMs: number): void {
    this.activeRoom?.send('progress', { lap, checkpointIndex, finished, finishTimeMs });
  }

  public sendWeaponFire(weapon: 'mg' | 'missile' | 'mine', payload: Record<string, unknown>): void {
    this.activeRoom?.send('fire', { weapon, ...payload });
  }

  public sendRemoteHit(targetSessionId: string, damage: number): void {
    this.activeRoom?.send('hit', { targetSessionId, damage });
  }

  public async leaveActiveRoom(): Promise<void> {
    if (this.moveIntervalId) {
      clearInterval(this.moveIntervalId);
      this.moveIntervalId = null;
    }
    if (this.activeRoom) {
      try {
        await this.activeRoom.leave(true);
      } catch {
        // ignore close errors
      }
      this.activeRoom = null;
    }
    liveTelemetry.remoteEntities = [];
    useGameStore.getState().setMultiplayerState({
      multiplayerRoomId: null,
      multiplayerRoomCode: null,
      multiplayerConnected: false,
    });
  }
}

export const multiplayerClient = new MultiplayerController();
