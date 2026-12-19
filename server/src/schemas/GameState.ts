import { schema, t, type SchemaType } from '@colyseus/schema';

export const PlayerState = schema(
  {
    sessionId: t.string().default(''),
    name: t.string().default('Driver'),
    vehicleId: t.string().default('car-sierra-red'),
    paintColor: t.string().default('#e11d48'),
    team: t.string().default(''),
    ready: t.boolean().default(false),
    connected: t.boolean().default(true),

    x: t.number().default(0),
    y: t.number().default(2.6),
    z: t.number().default(0),
    heading: t.number().default(Math.PI),
    speedKmh: t.number().default(0),

    // Racing fields
    lap: t.number().default(1),
    checkpointIndex: t.number().default(0),
    finished: t.boolean().default(false),
    finishTimeMs: t.number().default(0),

    // Combat fields
    health: t.number().default(120),
    maxHealth: t.number().default(120),
    armor: t.number().default(80),
    maxArmor: t.number().default(80),
    alive: t.boolean().default(true),
    kills: t.number().default(0),
    deaths: t.number().default(0),
    damageDealt: t.number().default(0),
    score: t.number().default(0),
  },
  'PlayerState'
);

export type PlayerState = SchemaType<typeof PlayerState>;

export const RaceRoomState = schema(
  {
    roomCode: t.string().default(''),
    roomName: t.string().default('Apex Grand Prix'),
    trackId: t.string().default('circuit-metro-gp'),
    isPrivate: t.boolean().default(false),
    phase: t.string().default('lobby'), // 'lobby' | 'countdown' | 'racing' | 'finished'
    countdownSec: t.number().default(3),
    elapsedMs: t.number().default(0),
    hostSessionId: t.string().default(''),
    players: t.map(PlayerState),
  },
  'RaceRoomState'
);

export type RaceRoomState = SchemaType<typeof RaceRoomState>;

export const CombatRoomState = schema(
  {
    roomCode: t.string().default(''),
    roomName: t.string().default('Smash & Crash Arena'),
    arenaId: t.string().default('apex-colosseum'),
    variant: t.string().default('ffa'), // 'ffa' | 'team' | 'last_car_standing'
    isPrivate: t.boolean().default(false),
    phase: t.string().default('lobby'), // 'lobby' | 'countdown' | 'active' | 'finished'
    countdownSec: t.number().default(3),
    timeRemainingSec: t.number().default(180),
    hostSessionId: t.string().default(''),
    winnerName: t.string().default(''),
    players: t.map(PlayerState),
  },
  'CombatRoomState'
);

export type CombatRoomState = SchemaType<typeof CombatRoomState>;

export const OpenWorldRoomState = schema(
  {
    roomName: t.string().default('Global Open World'),
    weather: t.string().default('clear'),
    timeOfDay: t.number().default(14.5),
    players: t.map(PlayerState),
  },
  'OpenWorldRoomState'
);

export type OpenWorldRoomState = SchemaType<typeof OpenWorldRoomState>;
