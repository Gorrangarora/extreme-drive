import { Room, type Client } from 'colyseus';
import { z } from 'zod';
import { CombatRoomState, PlayerState } from '../schemas/GameState.js';
import {
  applyAuthoritativeDamage,
  validateCombatHitClaim,
  validateMovementDelta,
  validateWeaponFireRate,
  type MovementSample,
} from '../utils/antiCheat.js';

const MoveSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  z: z.number().finite(),
  heading: z.number().finite(),
  speedKmh: z.number().finite().min(0).max(520),
});

const FireSchema = z.object({
  weapon: z.enum(['mg', 'missile', 'mine']),
  x: z.number().finite(),
  y: z.number().finite(),
  z: z.number().finite(),
  dx: z.number().finite().optional(),
  dz: z.number().finite().optional(),
  targetId: z.string().nullable().optional(),
});

const HitSchema = z.object({
  targetSessionId: z.string().min(1),
  damage: z.number().finite().min(1).max(120),
});

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export class CombatRoom extends Room<{ state: CombatRoomState }> {
  state = new CombatRoomState();
  maxClients = 8;
  patchRate = 50;
  maxMessagesPerSecond = 80;

  private lastSamples = new Map<string, MovementSample>();
  private lastFireAt = new Map<string, number>();
  private lastHitClaimAt = new Map<string, number>();

  onCreate(options: Record<string, unknown>) {
    this.state.roomCode = typeof options.roomCode === 'string' && options.roomCode
      ? options.roomCode.toUpperCase()
      : generateRoomCode();
    this.state.roomName = typeof options.roomName === 'string' && options.roomName
      ? options.roomName.slice(0, 40)
      : 'Smash & Crash Arena';
    this.state.arenaId = typeof options.arenaId === 'string' ? options.arenaId : 'apex-colosseum';
    this.state.variant =
      options.variant === 'team' || options.variant === 'last_car_standing'
        ? options.variant
        : 'ffa';
    this.state.isPrivate = Boolean(options.isPrivate);
    this.state.phase = 'lobby';
    this.state.timeRemainingSec = 180;

    this.setMetadata({
      mode: 'combat',
      roomCode: this.state.roomCode,
      roomName: this.state.roomName,
      arenaId: this.state.arenaId,
      variant: this.state.variant,
      isPrivate: this.state.isPrivate,
      phase: this.state.phase,
    });

    this.onMessage('ready', (client, payload: { ready?: boolean; vehicleId?: string; paintColor?: string }) => {
      const p = this.state.players.get(client.sessionId);
      if (!p) return;
      if (typeof payload?.ready === 'boolean') p.ready = payload.ready;
      if (typeof payload?.vehicleId === 'string') p.vehicleId = payload.vehicleId.slice(0, 32);
      if (typeof payload?.paintColor === 'string') p.paintColor = payload.paintColor.slice(0, 16);

      let allReady = true;
      this.state.players.forEach((pl) => {
        if (!pl.ready) allReady = false;
      });
      if (allReady && this.state.phase === 'lobby') {
        this.beginMatch();
      }
    });

    this.onMessage('start_combat', (client) => {
      if (client.sessionId === this.state.hostSessionId && this.state.phase === 'lobby') {
        this.beginMatch();
      }
    });

    this.onMessage('move', (client, raw) => {
      const p = this.state.players.get(client.sessionId);
      if (!p || !p.alive) return;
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

    this.onMessage('fire', (client, raw) => {
      if (this.state.phase !== 'active') return;
      const p = this.state.players.get(client.sessionId);
      if (!p || !p.alive) return;

      const parsed = FireSchema.safeParse(raw);
      if (!parsed.success) return;

      const now = Date.now();
      const prevFire = this.lastFireAt.get(client.sessionId) ?? 0;
      if (!validateWeaponFireRate(prevFire, now, parsed.data.weapon)) return;
      this.lastFireAt.set(client.sessionId, now);

      this.broadcast(
        'weapon_fx',
        {
          ownerId: client.sessionId,
          ...parsed.data,
        },
        { except: client }
      );
    });

    this.onMessage('hit', (client, raw) => {
      if (this.state.phase !== 'active') return;
      const attacker = this.state.players.get(client.sessionId);
      if (!attacker || !attacker.alive) return;

      const parsed = HitSchema.safeParse(raw);
      if (!parsed.success) return;

      const victim = this.state.players.get(parsed.data.targetSessionId);
      if (!victim || !victim.alive || victim.sessionId === attacker.sessionId) return;
      if (this.state.variant === 'team' && attacker.team && attacker.team === victim.team) return;

      // Authoritative distance, fire-history & rate-limit sanity check
      const dist = Math.hypot(attacker.x - victim.x, attacker.z - victim.z);
      const now = Date.now();
      const hitCheck = validateCombatHitClaim({
        lastFireMs: this.lastFireAt.get(client.sessionId) ?? 0,
        lastHitClaimMs: this.lastHitClaimAt.get(client.sessionId) ?? 0,
        nowMs: now,
        distanceM: dist,
        damage: parsed.data.damage,
      });
      if (!hitCheck.valid) return;
      this.lastHitClaimAt.set(client.sessionId, now);

      const outcome = applyAuthoritativeDamage(victim.armor, victim.health, hitCheck.clampedDamage);
      victim.armor = outcome.nextArmor;
      victim.health = outcome.nextHealth;

      attacker.damageDealt += hitCheck.clampedDamage;
      attacker.score += hitCheck.clampedDamage;

      if (outcome.destroyed) {
        victim.alive = false;
        victim.deaths += 1;
        attacker.kills += 1;
        attacker.score += 250;

        this.broadcast('player_wrecked', {
          victimId: victim.sessionId,
          victimName: victim.name,
          attackerId: attacker.sessionId,
          attackerName: attacker.name,
          x: victim.x,
          y: victim.y,
          z: victim.z,
        });

        if (this.state.variant === 'last_car_standing') {
          this.checkLastCarStanding();
        } else {
          // Respawn after 3.5 seconds
          this.clock.setTimeout(() => {
            if (this.state.phase !== 'active') return;
            const target = this.state.players.get(victim.sessionId);
            if (!target) return;
            const angle = Math.random() * Math.PI * 2;
            target.x = Math.sin(angle) * 100;
            target.y = 1.5;
            target.z = Math.cos(angle) * 100;
            target.health = target.maxHealth;
            target.armor = target.maxArmor;
            target.alive = true;
          }, 3500);
        }
      }
    });

    this.clock.setInterval(() => {
      if (this.state.phase !== 'active') return;
      if (this.state.timeRemainingSec > 1) {
        this.state.timeRemainingSec -= 1;
      } else {
        this.state.timeRemainingSec = 0;
        this.finishMatch();
      }
    }, 1000);
  }

  onJoin(client: Client, options: Record<string, unknown> = {}) {
    const p = new PlayerState();
    p.sessionId = client.sessionId;
    p.name = typeof options.username === 'string' && options.username.trim()
      ? options.username.trim().slice(0, 20)
      : `Fighter_${client.sessionId.slice(0, 4)}`;
    p.vehicleId = typeof options.vehicleId === 'string' ? options.vehicleId.slice(0, 32) : 'suv-bronco-blue-offroad';
    p.paintColor = typeof options.paintColor === 'string' ? options.paintColor.slice(0, 16) : '#10b981';
    p.health = 140;
    p.maxHealth = 140;
    p.armor = 100;
    p.maxArmor = 100;
    p.alive = true;

    const index = this.state.players.size;
    if (this.state.variant === 'team') {
      p.team = index % 2 === 0 ? 'blue' : 'red';
    }
    const angle = (index / 8) * Math.PI * 2;
    p.x = Math.sin(angle) * 105;
    p.y = 1.5;
    p.z = Math.cos(angle) * 105;
    p.heading = angle + Math.PI;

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
    this.lastFireAt.delete(client.sessionId);
    this.lastHitClaimAt.delete(client.sessionId);
    if (this.state.hostSessionId === client.sessionId) {
      this.state.hostSessionId = Array.from(this.state.players.keys())[0] ?? '';
    }
  }

  private beginMatch() {
    if (this.state.phase !== 'lobby') return;
    this.state.phase = 'countdown';
    this.state.countdownSec = 3;
    const timer = this.clock.setInterval(() => {
      if (this.state.countdownSec > 1) {
        this.state.countdownSec -= 1;
      } else {
        timer.clear();
        this.state.countdownSec = 0;
        this.state.phase = 'active';
      }
    }, 1000);
  }

  private checkLastCarStanding() {
    const aliveList: PlayerState[] = [];
    this.state.players.forEach((p) => {
      if (p.alive) aliveList.push(p);
    });
    if (this.state.players.size > 1 && aliveList.length <= 1) {
      this.state.winnerName = aliveList[0]?.name ?? 'Draw';
      this.state.phase = 'finished';
    }
  }

  private finishMatch() {
    let topScore = -1;
    let winner = 'No Winner';
    this.state.players.forEach((p) => {
      if (p.score > topScore) {
        topScore = p.score;
        winner = p.name;
      }
    });
    this.state.winnerName = winner;
    this.state.phase = 'finished';
  }
}
