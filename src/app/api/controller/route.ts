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
  padConnectSeq: number;
  padDeviceName: string;
  latestInput: ControllerInputPacket;
  pendingActions: ControllerAction[];
  telemetry: ControllerTelemetryPacket;
  offer: RTCSessionDescriptionInit | null;
  answer: RTCSessionDescriptionInit | null;
  hostIce: IceCandidateRecord[];
  padIce: IceCandidateRecord[];
}

type SseListener = (eventName: string, payload: Record<string, unknown>) => void;

const SESSION_TTL_MS = 15 * 60 * 1000;
const PEER_ACTIVE_MS = 4000;

async function redisSyncSession(code: string, session?: ControllerSessionRecord): Promise<ControllerSessionRecord | null> {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  try {
    const key = `ed_ctrl_${code}`;
    if (session) {
      await fetch(`${url}/set/${encodeURIComponent(key)}?EX=900`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(session),
      });
      return session;
    }
    const res = await fetch(`${url}/get/${encodeURIComponent(key)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { result?: string };
    return data.result ? (JSON.parse(data.result) as ControllerSessionRecord) : null;
  } catch {
    return null;
  }
}

declare global {
  var __extremeDriveControllerSessions: Map<string, ControllerSessionRecord> | undefined;
  var __extremeDriveControllerListeners: Map<string, Set<SseListener>> | undefined;
}

function getSessionMap(): Map<string, ControllerSessionRecord> {
  if (!globalThis.__extremeDriveControllerSessions) {
    globalThis.__extremeDriveControllerSessions = new Map<string, ControllerSessionRecord>();
  }
  return globalThis.__extremeDriveControllerSessions;
}

function getListenerMap(): Map<string, Set<SseListener>> {
  if (!globalThis.__extremeDriveControllerListeners) {
    globalThis.__extremeDriveControllerListeners = new Map<string, Set<SseListener>>();
  }
  return globalThis.__extremeDriveControllerListeners;
}

function pushToPeer(
  code: string,
  targetRole: 'host' | 'pad',
  eventName: string,
  payload: Record<string, unknown>
): void {
  const listeners = getListenerMap().get(`${code}:${targetRole}`);
  if (!listeners || listeners.size === 0) return;
  for (const fn of listeners) {
    try {
      fn(eventName, payload);
    } catch {
      // closed stream handled on cancel/abort
    }
  }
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
    padConnectSeq: 0,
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
    padConnectSeq: session.padConnectSeq,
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
      redisBacked: Boolean(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN),
    });
  }

  const code = normalizePairCode(searchParams.get('code') ?? '');
  if (!isValidPairCode(code)) {
    return NextResponse.json({ ok: false, error: 'Valid pairing code is required' }, { status: 400 });
  }

  const now = Date.now();
  pruneExpiredSessions(now);
  if (!getSessionMap().has(code)) {
    const remote = await redisSyncSession(code);
    if (remote) getSessionMap().set(code, remote);
  }
  const roleParam = searchParams.get('role');
  const role: 'host' | 'pad' = roleParam === 'host' ? 'host' : 'pad';

  if (searchParams.get('ping') === '1') {
    const s = getSessionMap().get(code);
    if (s) {
      if (role === 'host') s.hostLastSeenAt = now;
      else s.padLastSeenAt = now;
    }
    return NextResponse.json({
      ok: true,
      code,
      hostConnected: s ? s.hostLastSeenAt > 0 && now - s.hostLastSeenAt <= PEER_ACTIVE_MS : false,
      padConnected: s ? s.padLastSeenAt > 0 && now - s.padLastSeenAt <= PEER_ACTIVE_MS : false,
    });
  }

  // Server-Sent Events push stream for near-zero latency without polling intervals
  if (searchParams.get('stream') === '1') {
    const session = getOrCreateSession(code, now);
    if (role === 'host') session.hostLastSeenAt = now;
    else session.padLastSeenAt = now;

    const key = `${code}:${role}`;
    const encoder = new TextEncoder();
    let cleanupRef: (() => void) | null = null;

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const writeEvent = (eventName: string, payload: Record<string, unknown>) => {
          controller.enqueue(encoder.encode(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`));
        };

        const listener: SseListener = (eventName, payload) => {
          writeEvent(eventName, payload);
        };

        let set = getListenerMap().get(key);
        if (!set) {
          set = new Set<SseListener>();
          getListenerMap().set(key, set);
        }
        set.add(listener);

        const hbTimer = setInterval(() => {
          try {
            const s = getSessionMap().get(code);
            if (s) {
              const t = Date.now();
              if (role === 'host') s.hostLastSeenAt = t;
              else s.padLastSeenAt = t;
            }
            controller.enqueue(encoder.encode(': keepalive\n\n'));
          } catch {
            cleanup();
          }
        }, 12000);

        const cleanup = () => {
          clearInterval(hbTimer);
          const curSet = getListenerMap().get(key);
          curSet?.delete(listener);
          if (curSet && curSet.size === 0) {
            getListenerMap().delete(key);
          }
        };
        cleanupRef = cleanup;

        request.signal?.addEventListener('abort', cleanup, { once: true });

        // Push immediate initial snapshot (keep recent hostIce available across phone reloads/races)
        const snap = sessionStatusSnapshot(session, Date.now());
        writeEvent('init', {
          code,
          ...snap,
          offer: role === 'pad' ? session.offer : null,
          answer: role === 'host' ? session.answer : null,
          hostIce: role === 'pad' ? session.hostIce.map((c) => c.candidate) : [],
          padIce: role === 'host' ? session.padIce.splice(0).map((c) => c.candidate) : [],
          telemetry: session.telemetry,
        });
      },
      cancel() {
        cleanupRef?.();
      },
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      },
    });
  }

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

  const drainIce = searchParams.get('drainIce') === '1';
  if (roleParam === 'host') session.hostLastSeenAt = now;
  if (roleParam === 'pad') session.padLastSeenAt = now;

  // Preserve recent hostIce across phone scans/reloads until signal_offer replaces them
  const hostIce = role === 'pad' ? session.hostIce : [];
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
  if (!getSessionMap().has(code)) {
    const remote = await redisSyncSession(code);
    if (remote) getSessionMap().set(code, remote);
  }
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
    const snap = sessionStatusSnapshot(session, now);
    pushToPeer(code, 'pad', 'peer_status', snap);
    void redisSyncSession(code, session);
    return NextResponse.json({ ok: true, code, ...snap });
  }

  if (action === 'pad_connect') {
    session.padLastSeenAt = now;
    session.padConnectSeq += 1;
    session.answer = null;
    session.padIce = [];
    if (typeof body.deviceName === 'string' && body.deviceName.trim()) {
      session.padDeviceName = body.deviceName.trim().slice(0, 40);
    }
    const snap = sessionStatusSnapshot(session, now);
    pushToPeer(code, 'host', 'peer_status', snap);
    return NextResponse.json({
      ok: true,
      code,
      ...snap,
      offer: session.offer,
      hostIce: session.hostIce.map((c) => c.candidate),
      telemetry: session.telemetry,
    });
  }

  if (action === 'pad_input') {
    session.padLastSeenAt = now;
    const rawInput = (typeof body.input === 'object' && body.input ? body.input : {}) as Partial<ControllerInputPacket>;
    const clamped = clampControllerInput(rawInput);
    session.latestInput = clamped;

    const hostSseListeners = getListenerMap().get(`${code}:host`);
    if (hostSseListeners && hostSseListeners.size > 0) {
      pushToPeer(code, 'host', 'pad_input', {
        input: clamped,
        padDeviceName: session.padDeviceName,
      });
    } else if (clamped.action && session.pendingActions.length < 16) {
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
      pushToPeer(code, 'pad', 'hud_telemetry', { telemetry: session.telemetry });
    }
    const drainedActions = session.pendingActions.splice(0);
    const padActive = now - session.padLastSeenAt <= 450;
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
    session.hostIce = [];
    session.padIce = [];
    if (session.offer) {
      pushToPeer(code, 'pad', 'rtc_offer', { sdp: session.offer });
    }
    void redisSyncSession(code, session);
    return NextResponse.json({ ok: true });
  }

  if (action === 'signal_answer') {
    session.padLastSeenAt = now;
    session.answer = (body.sdp as RTCSessionDescriptionInit) ?? null;
    if (session.answer) {
      pushToPeer(code, 'host', 'rtc_answer', { sdp: session.answer });
    }
    void redisSyncSession(code, session);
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
      pushToPeer(code, 'pad', 'rtc_ice', { candidate });
    } else {
      session.padLastSeenAt = now;
      if (session.padIce.length < 48) session.padIce.push({ candidate, ts: now });
      pushToPeer(code, 'host', 'rtc_ice', { candidate });
    }
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ ok: false, error: `Unknown controller action: ${action}` }, { status: 400 });
}
