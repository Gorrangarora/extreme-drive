import os from 'node:os';
import { NextResponse } from 'next/server';
import {
  buildEmptyTelemetryPacket,
  clampControllerInput,
  isValidPairCode,
  normalizePairCode,
  type ControllerAction,
  type ControllerInputPacket,
  type ControllerTelemetryPacket,
} from '@/game/controller/controllerProtocol';

export const dynamic = 'force-dynamic';

interface IceCandidateRecord {
  candidate: RTCIceCandidateInit;
  ts: number;
}

interface ControllerSessionRecord {
  code: string;
  createdAt: number;
  hostLastSeenAt: number;
  padLastSeenAt: number;
  padDeviceName: string;
  latestInput: ControllerInputPacket;
  pendingActions: ControllerAction[];
  telemetry: ControllerTelemetryPacket;
  offer: RTCSessionDescriptionInit | null;
  answer: RTCSessionDescriptionInit | null;
  hostIce: IceCandidateRecord[];
  padIce: IceCandidateRecord[];
}

const SESSION_TTL_MS = 15 * 60 * 1000;
const PEER_ACTIVE_MS = 4000;

declare global {
  var __extremeDriveControllerSessions: Map<string, ControllerSessionRecord> | undefined;
}

function getSessionMap(): Map<string, ControllerSessionRecord> {
  if (!globalThis.__extremeDriveControllerSessions) {
    globalThis.__extremeDriveControllerSessions = new Map<string, ControllerSessionRecord>();
  }
  return globalThis.__extremeDriveControllerSessions;
}

function pruneExpiredSessions(now: number): void {
  const map = getSessionMap();
  for (const [code, session] of map.entries()) {
    const newest = Math.max(session.createdAt, session.hostLastSeenAt, session.padLastSeenAt);
    if (now - newest > SESSION_TTL_MS) {
      map.delete(code);
    }
  }
}

function getOrCreateSession(code: string, now: number): ControllerSessionRecord {
  const map = getSessionMap();
  const existing = map.get(code);
  if (existing) return existing;

  const created: ControllerSessionRecord = {
    code,
    createdAt: now,
    hostLastSeenAt: 0,
    padLastSeenAt: 0,
    padDeviceName: 'Mobile Emulator',
    latestInput: clampControllerInput({}),
    pendingActions: [],
    telemetry: buildEmptyTelemetryPacket(),
    offer: null,
    answer: null,
    hostIce: [],
    padIce: [],
  };
  map.set(code, created);
  return created;
}

function scoreLanIpv4(addr: string): number {
  if (addr.startsWith('192.168.')) return 0;
  if (addr.startsWith('10.')) return 1;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(addr)) return 2;
  return 3;
}

function listLanIpv4Hosts(): string[] {
  const nets = os.networkInterfaces();
  const found: string[] = [];
  for (const entries of Object.values(nets)) {
    if (!entries) continue;
    for (const info of entries) {
      if (info.family === 'IPv4' && !info.internal && info.address) {
        if (!found.includes(info.address)) {
          found.push(info.address);
        }
      }
    }
  }
  found.sort((a, b) => scoreLanIpv4(a) - scoreLanIpv4(b) || a.localeCompare(b));
  return found;
}

function sessionStatusSnapshot(session: ControllerSessionRecord, now: number) {
  return {
    hostConnected: session.hostLastSeenAt > 0 && now - session.hostLastSeenAt <= PEER_ACTIVE_MS,
    padConnected: session.padLastSeenAt > 0 && now - session.padLastSeenAt <= PEER_ACTIVE_MS,
    padDeviceName: session.padDeviceName,
  };
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  if (searchParams.get('info') === '1') {
    const lanHosts = listLanIpv4Hosts();
    return NextResponse.json({
      ok: true,
      lanHosts,
      preferredHost: lanHosts[0] ?? null,
    });
  }

  const code = normalizePairCode(searchParams.get('code') ?? '');
  if (!isValidPairCode(code)) {
    return NextResponse.json({ ok: false, error: 'Valid pairing code is required' }, { status: 400 });
  }

  const now = Date.now();
  pruneExpiredSessions(now);
  const session = getSessionMap().get(code);
  if (!session) {
    return NextResponse.json({
      ok: true,
      code,
      found: false,
      hostConnected: false,
      padConnected: false,
      padDeviceName: 'Mobile Emulator',
      offer: null,
      answer: null,
      hostIce: [],
      padIce: [],
      telemetry: buildEmptyTelemetryPacket(),
    });
  }

  const role = searchParams.get('role');
  const drainIce = searchParams.get('drainIce') === '1';
  if (role === 'host') session.hostLastSeenAt = now;
  if (role === 'pad') session.padLastSeenAt = now;

  const hostIce = role === 'pad' && drainIce ? session.hostIce.splice(0) : session.hostIce;
  const padIce = role === 'host' && drainIce ? session.padIce.splice(0) : session.padIce;

  return NextResponse.json({
    ok: true,
    code,
    found: true,
    ...sessionStatusSnapshot(session, now),
    offer: session.offer,
    answer: session.answer,
    hostIce: hostIce.map((c) => c.candidate),
    padIce: padIce.map((c) => c.candidate),
    telemetry: session.telemetry,
  });
}

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON body' }, { status: 400 });
  }

  const code = normalizePairCode(typeof body.code === 'string' ? body.code : '');
  if (!isValidPairCode(code)) {
    return NextResponse.json({ ok: false, error: 'Valid pairing code is required' }, { status: 400 });
  }

  const action = typeof body.action === 'string' ? body.action : '';
  const now = Date.now();
  pruneExpiredSessions(now);
  const session = getOrCreateSession(code, now);

  if (action === 'host_register') {
    session.hostLastSeenAt = now;
    if (body.reset === true) {
      session.offer = null;
      session.answer = null;
      session.hostIce = [];
      session.padIce = [];
      session.pendingActions = [];
    }
    return NextResponse.json({
      ok: true,
      code,
      ...sessionStatusSnapshot(session, now),
    });
  }

  if (action === 'pad_connect') {
    session.padLastSeenAt = now;
    if (typeof body.deviceName === 'string' && body.deviceName.trim()) {
      session.padDeviceName = body.deviceName.trim().slice(0, 40);
    }
    return NextResponse.json({
      ok: true,
      code,
      ...sessionStatusSnapshot(session, now),
      offer: session.offer,
      telemetry: session.telemetry,
    });
  }

  if (action === 'pad_input') {
    session.padLastSeenAt = now;
    const rawInput = (typeof body.input === 'object' && body.input ? body.input : {}) as Partial<ControllerInputPacket>;
    const clamped = clampControllerInput(rawInput);
    session.latestInput = clamped;
    if (clamped.action && session.pendingActions.length < 16) {
      session.pendingActions.push(clamped.action);
    }
    return NextResponse.json({
      ok: true,
      code,
      ...sessionStatusSnapshot(session, now),
      telemetry: session.telemetry,
    });
  }

  if (action === 'host_telemetry') {
    session.hostLastSeenAt = now;
    if (typeof body.telemetry === 'object' && body.telemetry) {
      session.telemetry = body.telemetry as ControllerTelemetryPacket;
    }
    const drainedActions = session.pendingActions.splice(0);
    const padActive = now - session.padLastSeenAt <= 600;
    const input: ControllerInputPacket = padActive
      ? session.latestInput
      : {
          ...session.latestInput,
          throttle: 0,
          steer: 0,
          handbrake: false,
          nitro: false,
          firing: false,
          horn: false,
        };

    return NextResponse.json({
      ok: true,
      code,
      ...sessionStatusSnapshot(session, now),
      input,
      actions: drainedActions,
      answer: session.answer,
      padIce: session.padIce.splice(0).map((c) => c.candidate),
    });
  }

  if (action === 'signal_offer') {
    session.hostLastSeenAt = now;
    session.offer = (body.sdp as RTCSessionDescriptionInit) ?? null;
    session.answer = null;
    session.padIce = [];
    return NextResponse.json({ ok: true });
  }

  if (action === 'signal_answer') {
    session.padLastSeenAt = now;
    session.answer = (body.sdp as RTCSessionDescriptionInit) ?? null;
    return NextResponse.json({ ok: true });
  }

  if (action === 'signal_ice') {
    const role = body.role === 'host' ? 'host' : 'pad';
    const candidate = body.candidate as RTCIceCandidateInit | undefined;
    if (!candidate) {
      return NextResponse.json({ ok: false, error: 'Missing candidate' }, { status: 400 });
    }
    if (role === 'host') {
      session.hostLastSeenAt = now;
      if (session.hostIce.length < 48) session.hostIce.push({ candidate, ts: now });
    } else {
      session.padLastSeenAt = now;
      if (session.padIce.length < 48) session.padIce.push({ candidate, ts: now });
    }
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ ok: false, error: `Unknown controller action: ${action}` }, { status: 400 });
}
