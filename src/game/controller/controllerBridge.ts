import { Client, type Room } from '@colyseus/sdk';
import { getMultiplayerBaseUrl, isMultiplayerConfigured } from '@/game/multiplayer/colyseusClient';
import { getSupabaseBrowserClient, isSupabaseConfigured } from '@/lib/supabase';
import {
  buildEmptyTelemetryPacket,
  clampControllerInput,
  createPingStabilizer,
  normalizePairCode,
  type ControllerAction,
  type ControllerInputPacket,
  type ControllerTelemetryPacket,
  type ControllerTransportKind,
} from './controllerProtocol';

export interface ControllerLinkStatus {
  hostConnected: boolean;
  padConnected: boolean;
  transport: ControllerTransportKind;
  pingMs: number;
  deviceName: string;
}

export interface HostControllerSessionHandle {
  disconnect: () => void;
}

export interface PhoneControllerClientHandle {
  sendInput: (packet: Partial<ControllerInputPacket>) => void;
  sendAction: (action: ControllerAction) => void;
  disconnect: () => void;
}

const RTC_CONFIG: RTCConfiguration = {
  iceCandidatePoolSize: 2,
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }],
};

/**
 * Resolves the Colyseus endpoint even on local HTTP LAN (`localhost` / `192.168.x.x`)
 * where `NEXT_PUBLIC_MULTIPLAYER_URL` may be omitted from the Next.js build.
 */
function resolveColyseusUrlForCurrentOrigin(): string | null {
  if (typeof window === 'undefined') {
    return isMultiplayerConfigured() ? getMultiplayerBaseUrl() : null;
  }

  if (isMultiplayerConfigured()) {
    const raw = getMultiplayerBaseUrl();
    try {
      const parsed = new URL(raw);
      const curHost = window.location.hostname;
      if (
        (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') &&
        curHost &&
        curHost !== 'localhost' &&
        curHost !== '127.0.0.1' &&
        window.location.protocol === 'http:'
      ) {
        parsed.hostname = curHost;
        return parsed.toString().replace(/\/$/, '');
      }
      return raw;
    } catch {
      return raw;
    }
  }

  // Automatic local/Wi-Fi LAN Colyseus port probe when served over plain HTTP
  if (window.location.protocol === 'http:' && window.location.hostname) {
    return `ws://${window.location.hostname}:2567`;
  }
  return null;
}

function getPreferredTransport(flags: {
  rtcOpen: boolean;
  colyseusPad: boolean;
  supabasePad: boolean;
  httpPad: boolean;
}): ControllerTransportKind {
  if (flags.rtcOpen) return 'webrtc';
  if (flags.colyseusPad) return 'colyseus';
  if (flags.supabasePad) return 'supabase';
  if (flags.httpPad) return 'http';
  return 'none';
}

/**
 * Starts the desktop host controller receiver over WebRTC DataChannel, Colyseus,
 * Supabase Broadcast, and SSE-pushed /api/controller relay for minimal latency.
 */
export function startHostControllerSession(options: {
  pairCode: string;
  onInput: (packet: ControllerInputPacket, source: ControllerTransportKind) => void;
  onAction: (action: ControllerAction) => void;
  onStatus: (status: ControllerLinkStatus) => void;
  getTelemetry: () => ControllerTelemetryPacket;
}): HostControllerSessionHandle {
  const pairCode = normalizePairCode(options.pairCode);
  let disposed = false;

  let rtcOpen = false;
  let colyseusPad = false;
  let supabasePad = false;
  let httpPad = false;
  const sessionStartedAt = performance.now();
  const pingStabilizer = createPingStabilizer();
  let httpPingInFlight = false;
  let lastPadSeq = 0;
  let lastColyseusPadSeq = 0;
  let lastOfferAt = 0;
  let lastAppliedAnswerSdp: string | null = null;
  let deviceName = 'Mobile Emulator';
  let pollTimer: number | null = null;
  let wsTelemetryTimer: number | null = null;
  let pingTimer: number | null = null;
  let rtcRetryTimer: number | null = null;

  let colyseusRoom: Room | null = null;
  let supabaseChannel: ReturnType<NonNullable<ReturnType<typeof getSupabaseBrowserClient>>['channel']> | null = null;
  let sse: EventSource | null = null;
  let pc: RTCPeerConnection | null = null;
  let dc: RTCDataChannel | null = null;
  let remoteDescApplied = false;
  const pendingCandidates: RTCIceCandidateInit[] = [];
  let lastEmittedKey = '';

  const emitStatus = () => {
    if (disposed) return;
    const padConnected = rtcOpen || colyseusPad || supabasePad || httpPad;
    if (!padConnected && pingStabilizer.getValue() > 0) {
      pingStabilizer.reset('none');
    }
    const transport = getPreferredTransport({ rtcOpen, colyseusPad, supabasePad, httpPad });
    const pingMs = padConnected ? pingStabilizer.getValue() : 0;
    const key = `${padConnected ? 1 : 0}|${transport}|${pingMs}|${deviceName}`;
    if (key === lastEmittedKey) return;
    lastEmittedKey = key;
    options.onStatus({
      hostConnected: true,
      padConnected,
      transport,
      pingMs,
      deviceName,
    });
  };

  const recordPing = (rttMs: number, source: ControllerTransportKind) => {
    const active = getPreferredTransport({ rtcOpen, colyseusPad, supabasePad, httpPad });
    if (active !== 'none' && source !== active) return;
    pingStabilizer.record(rttMs, source);
    emitStatus();
  };

  const sendActivePing = () => {
    if (disposed) return;
    const active = getPreferredTransport({ rtcOpen, colyseusPad, supabasePad, httpPad });
    if (active === 'webrtc' && dc && dc.readyState === 'open') {
      try {
        dc.send(JSON.stringify({ type: 'ping', ts: performance.now() }));
      } catch {
        // ignore
      }
    } else if (active === 'colyseus' && colyseusRoom && colyseusPad) {
      try {
        colyseusRoom.send('ping', { ts: performance.now() });
      } catch {
        // ignore
      }
    } else if (active === 'supabase' && supabaseChannel && supabasePad) {
      void supabaseChannel.send({
        type: 'broadcast',
        event: 'host_ping',
        payload: { ts: performance.now() },
      });
    } else if (
      active === 'http' &&
      !httpPingInFlight &&
      performance.now() - sessionStartedAt >= 900
    ) {
      httpPingInFlight = true;
      const t0 = performance.now();
      void fetch(`/api/controller?code=${encodeURIComponent(pairCode)}&role=host&ping=1`, {
        cache: 'no-store',
      })
        .then((res) => {
          if (res.ok && !disposed) {
            recordPing(performance.now() - t0, 'http');
          }
        })
        .catch(() => undefined)
        .finally(() => {
          httpPingInFlight = false;
        });
    }
  };

  const handlePacket = (raw: Partial<ControllerInputPacket>, source: ControllerTransportKind) => {
    if (disposed) return;
    const clamped = clampControllerInput(raw);
    options.onInput(clamped, source);
    if (clamped.action) {
      options.onAction(clamped.action);
    }
  };

  const sendRtcSignaling = (kind: 'offer' | 'ice', payload: unknown) => {
    if (disposed) return;
    if (colyseusRoom) {
      try {
        colyseusRoom.send('rtc_signal', { kind, payload });
      } catch {
        // ignore
      }
    }
    if (supabaseChannel) {
      void supabaseChannel.send({
        type: 'broadcast',
        event: 'rtc_signal',
        payload: { from: 'host', kind, payload },
      });
    }
    if (kind === 'offer') {
      void fetch('/api/controller', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: pairCode, action: 'signal_offer', sdp: payload }),
      }).catch(() => undefined);
    } else if (kind === 'ice') {
      void fetch('/api/controller', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: pairCode,
          action: 'signal_ice',
          role: 'host',
          candidate: payload,
        }),
      }).catch(() => undefined);
    }
  };

  const applyAnswer = async (answer: RTCSessionDescriptionInit | null | undefined) => {
    if (
      !answer?.sdp ||
      !pc ||
      remoteDescApplied ||
      pc.signalingState !== 'have-local-offer' ||
      answer.sdp === lastAppliedAnswerSdp
    ) {
      return;
    }
    remoteDescApplied = true;
    lastAppliedAnswerSdp = answer.sdp;
    await pc.setRemoteDescription(answer).catch(() => undefined);
    for (const c of pendingCandidates.splice(0)) {
      await pc.addIceCandidate(c).catch(() => undefined);
    }
  };

  const applyPadIce = async (cand: RTCIceCandidateInit | null | undefined) => {
    if (!cand || !pc) return;
    if (remoteDescApplied) {
      await pc.addIceCandidate(cand).catch(() => undefined);
    } else {
      pendingCandidates.push(cand);
    }
  };

  const setupWebRtcOffer = async () => {
    if (disposed || typeof RTCPeerConnection === 'undefined') return;
    lastOfferAt = performance.now();
    lastAppliedAnswerSdp = null;
    try {
      dc?.close();
    } catch {
      // ignore
    }
    try {
      pc?.close();
    } catch {
      // ignore
    }
    rtcOpen = false;
    remoteDescApplied = false;
    pendingCandidates.length = 0;

    try {
      pc = new RTCPeerConnection(RTC_CONFIG);
      dc = pc.createDataChannel('ed-ctrl', { ordered: false, maxRetransmits: 0 });
      dc.onopen = () => {
        rtcOpen = true;
        emitStatus();
        window.setTimeout(sendActivePing, 120);
      };
      dc.onclose = () => {
        rtcOpen = false;
        emitStatus();
      };
      dc.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as {
            type?: string;
            input?: Partial<ControllerInputPacket>;
            ts?: number;
          };
          if (msg.type === 'pad_input' && msg.input) {
            handlePacket(msg.input, 'webrtc');
          } else if (msg.type === 'ping') {
            dc?.send(JSON.stringify({ type: 'pong', ts: msg.ts ?? performance.now() }));
          } else if (msg.type === 'pong' && typeof msg.ts === 'number') {
            recordPing(performance.now() - msg.ts, 'webrtc');
          }
        } catch {
          // ignore
        }
      };

      pc.onicecandidate = (ev) => {
        if (ev.candidate && !disposed) {
          sendRtcSignaling('ice', ev.candidate.toJSON());
        }
      };
      pc.oniceconnectionstatechange = () => {
        if (!pc || disposed) return;
        if (pc.iceConnectionState === 'failed' || pc.iceConnectionState === 'closed') {
          rtcOpen = false;
          emitStatus();
          if ((httpPad || colyseusPad || supabasePad) && performance.now() - lastOfferAt > 2500) {
            if (rtcRetryTimer) window.clearTimeout(rtcRetryTimer);
            rtcRetryTimer = window.setTimeout(() => {
              if (!disposed && !rtcOpen) void setupWebRtcOffer();
            }, 1400);
          }
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      if (disposed) return;
      sendRtcSignaling('offer', offer);
    } catch {
      // fallback transports stay active
    }
  };

  const triggerFreshOfferForPad = () => {
    if (disposed || performance.now() - lastOfferAt < 750) return;
    if (rtcRetryTimer) window.clearTimeout(rtcRetryTimer);
    rtcRetryTimer = window.setTimeout(() => {
      if (!disposed) void setupWebRtcOffer();
    }, 60);
  };

  // Real stabilized echo RTT ping over active transport (never uses cross-device clock subtraction)
  pingTimer = window.setInterval(sendActivePing, 1200);

  // Instant SSE stream + backup HTTP telemetry push
  const initHttpAndSse = async () => {
    try {
      await fetch('/api/controller', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: pairCode, action: 'host_register', reset: true }),
      });
    } catch {
      // ignore
    }
    await setupWebRtcOffer();

    if (typeof EventSource !== 'undefined' && !disposed) {
      sse = new EventSource(
        `/api/controller?stream=1&role=host&code=${encodeURIComponent(pairCode)}`
      );
      sse.addEventListener('init', (ev) => {
        if (disposed) return;
        try {
          const data = JSON.parse((ev as MessageEvent).data) as {
            padConnected?: boolean;
            padConnectSeq?: number;
            padDeviceName?: string;
            answer?: RTCSessionDescriptionInit | null;
            padIce?: RTCIceCandidateInit[];
          };
          httpPad = Boolean(data.padConnected);
          if (typeof data.padConnectSeq === 'number' && data.padConnectSeq > lastPadSeq) {
            lastPadSeq = data.padConnectSeq;
            if (httpPad) triggerFreshOfferForPad();
          }
          if (data.padDeviceName) deviceName = data.padDeviceName;
          void applyAnswer(data.answer);
          if (Array.isArray(data.padIce)) {
            for (const c of data.padIce) void applyPadIce(c);
          }
          emitStatus();
        } catch {
          // ignore
        }
      });
      sse.addEventListener('peer_status', (ev) => {
        if (disposed) return;
        try {
          const data = JSON.parse((ev as MessageEvent).data) as {
            padConnected?: boolean;
            padConnectSeq?: number;
            padDeviceName?: string;
          };
          const prevPad = httpPad;
          httpPad = Boolean(data.padConnected);
          if (data.padDeviceName) deviceName = data.padDeviceName;
          const seqAdvanced =
            typeof data.padConnectSeq === 'number' && data.padConnectSeq > lastPadSeq;
          if (seqAdvanced) {
            lastPadSeq = data.padConnectSeq!;
          }
          if (httpPad && (seqAdvanced || (!prevPad && !rtcOpen))) {
            triggerFreshOfferForPad();
          }
          emitStatus();
        } catch {
          // ignore
        }
      });
      sse.addEventListener('pad_input', (ev) => {
        if (disposed) return;
        try {
          const data = JSON.parse((ev as MessageEvent).data) as {
            input?: Partial<ControllerInputPacket>;
            padDeviceName?: string;
          };
          httpPad = true;
          if (data.padDeviceName) deviceName = data.padDeviceName;
          if (data.input && !rtcOpen && !colyseusPad && !supabasePad) {
            handlePacket(data.input, 'http');
          }
          emitStatus();
        } catch {
          // ignore
        }
      });
      sse.addEventListener('rtc_answer', (ev) => {
        try {
          const data = JSON.parse((ev as MessageEvent).data) as { sdp?: RTCSessionDescriptionInit };
          void applyAnswer(data.sdp);
        } catch {
          // ignore
        }
      });
      sse.addEventListener('rtc_ice', (ev) => {
        try {
          const data = JSON.parse((ev as MessageEvent).data) as { candidate?: RTCIceCandidateInit };
          void applyPadIce(data.candidate);
        } catch {
          // ignore
        }
      });
    }

    // Periodic lightweight telemetry push + keepalive fallback (180ms when SSE open, 60ms otherwise)
    const tickHttp = async () => {
      if (disposed) return;
      const sseOpen = sse?.readyState === EventSource.OPEN;
      const hasRealtime = rtcOpen || colyseusPad || supabasePad || sseOpen;
      try {
        const res = await fetch('/api/controller', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code: pairCode,
            action: 'host_telemetry',
            telemetry: options.getTelemetry(),
          }),
        });
        if (res.ok && !disposed) {
          const data = (await res.json()) as {
            padConnected?: boolean;
            padConnectSeq?: number;
            padDeviceName?: string;
            input?: Partial<ControllerInputPacket>;
            actions?: ControllerAction[];
            answer?: RTCSessionDescriptionInit | null;
            padIce?: RTCIceCandidateInit[];
          };
          httpPad = Boolean(data.padConnected);
          if (data.padDeviceName) deviceName = data.padDeviceName;
          if (typeof data.padConnectSeq === 'number' && data.padConnectSeq > lastPadSeq) {
            lastPadSeq = data.padConnectSeq;
            if (httpPad) triggerFreshOfferForPad();
          }
          if (httpPad && data.input && !rtcOpen && !colyseusPad && !supabasePad && !sseOpen) {
            handlePacket(data.input, 'http');
          }
          if (Array.isArray(data.actions)) {
            for (const act of data.actions) options.onAction(act);
          }
          void applyAnswer(data.answer);
          if (Array.isArray(data.padIce)) {
            for (const c of data.padIce) void applyPadIce(c);
          }
          emitStatus();
        }
      } catch {
        // ignore
      }
      if (!disposed) {
        pollTimer = window.setTimeout(tickHttp, hasRealtime ? (httpPad ? 160 : 450) : 70);
      }
    };
    pollTimer = window.setTimeout(tickHttp, 90);
  };

  const initColyseus = async () => {
    const endpoint = resolveColyseusUrlForCurrentOrigin();
    if (!endpoint || disposed) return;
    try {
      const client = new Client(endpoint);
      const room = await client.joinOrCreate('controller_room', { pairCode, role: 'host' });
      if (disposed) {
        void room.leave();
        return;
      }
      colyseusRoom = room;
      room.onMessage('pad_input', (payload: Partial<ControllerInputPacket>) => {
        colyseusPad = true;
        handlePacket(payload, 'colyseus');
        emitStatus();
      });
      room.onMessage('rtc_signal', (sig: { kind?: string; payload?: unknown }) => {
        if (sig.kind === 'answer') {
          void applyAnswer(sig.payload as RTCSessionDescriptionInit);
        } else if (sig.kind === 'ice') {
          void applyPadIce(sig.payload as RTCIceCandidateInit);
        }
      });
      room.onMessage(
        'peer_status',
        (st: { padConnected?: boolean; padJoinSeq?: number; padDeviceName?: string }) => {
          const prev = colyseusPad;
          colyseusPad = Boolean(st.padConnected);
          if (st.padDeviceName) deviceName = st.padDeviceName;
          const joinSeqAdvanced =
            typeof st.padJoinSeq === 'number' && st.padJoinSeq > lastColyseusPadSeq;
          if (joinSeqAdvanced) {
            lastColyseusPadSeq = st.padJoinSeq!;
          }
          if (colyseusPad && (joinSeqAdvanced || !prev)) {
            window.setTimeout(sendActivePing, 120);
            triggerFreshOfferForPad();
          }
          emitStatus();
        }
      );
      room.onMessage('pong', (p: { ts?: number }) => {
        if (typeof p.ts === 'number') {
          recordPing(performance.now() - p.ts, 'colyseus');
        }
      });
      room.onLeave(() => {
        colyseusPad = false;
        emitStatus();
      });
    } catch {
      // Optional local/cloud WS server unavailable
    }
  };

  const initSupabase = () => {
    if (!isSupabaseConfigured() || disposed) return;
    const sb = getSupabaseBrowserClient();
    if (!sb) return;
    const ch = sb.channel(`ed-controller-${pairCode}`, {
      config: { broadcast: { self: false } },
    });
    ch.on('broadcast', { event: 'pad_hello' }, ({ payload }) => {
      supabasePad = true;
      const p = payload as { deviceName?: string } | undefined;
      if (p?.deviceName) deviceName = p.deviceName;
      void ch.send({
        type: 'broadcast',
        event: 'host_hello',
        payload: { pairCode, ts: Date.now() },
      });
      if (!rtcOpen) {
        triggerFreshOfferForPad();
      } else if (pc?.localDescription) {
        sendRtcSignaling('offer', pc.localDescription);
      }
      emitStatus();
    });
    ch.on('broadcast', { event: 'pad_input' }, ({ payload }) => {
      supabasePad = true;
      handlePacket(payload as Partial<ControllerInputPacket>, 'supabase');
      emitStatus();
    });
    ch.on('broadcast', { event: 'rtc_signal' }, ({ payload }) => {
      const msg = payload as { from?: string; kind?: string; payload?: unknown } | undefined;
      if (!msg || msg.from !== 'pad') return;
      if (msg.kind === 'answer') void applyAnswer(msg.payload as RTCSessionDescriptionInit);
      else if (msg.kind === 'ice') void applyPadIce(msg.payload as RTCIceCandidateInit);
    });
    ch.on('broadcast', { event: 'pad_ping' }, ({ payload }) => {
      const p = payload as { ts?: number } | undefined;
      if (typeof p?.ts === 'number') {
        void ch.send({ type: 'broadcast', event: 'host_pong', payload: { ts: p.ts } });
      }
    });
    ch.on('broadcast', { event: 'host_pong' }, ({ payload }) => {
      const p = payload as { ts?: number } | undefined;
      if (typeof p?.ts === 'number') {
        recordPing(performance.now() - p.ts, 'supabase');
      }
    });
    ch.on('broadcast', { event: 'pad_bye' }, () => {
      supabasePad = false;
      emitStatus();
    });
    ch.subscribe();
    supabaseChannel = ch;
  };

  // Push live HUD telemetry at ~14Hz over WebRTC / Colyseus / Supabase
  wsTelemetryTimer = window.setInterval(() => {
    if (disposed) return;
    const telemetry = options.getTelemetry();
    if (dc && dc.readyState === 'open') {
      try {
        dc.send(JSON.stringify({ type: 'hud_telemetry', telemetry }));
      } catch {
        // ignore
      }
    }
    if (colyseusRoom && colyseusPad) {
      try {
        colyseusRoom.send('hud_telemetry', telemetry);
      } catch {
        // ignore
      }
    }
    if (supabaseChannel && supabasePad) {
      void supabaseChannel.send({
        type: 'broadcast',
        event: 'hud_telemetry',
        payload: telemetry,
      });
    }
  }, 70);

  void initHttpAndSse();
  void initColyseus();
  initSupabase();
  emitStatus();

  return {
    disconnect: () => {
      disposed = true;
      if (pollTimer !== null) window.clearTimeout(pollTimer);
      if (wsTelemetryTimer !== null) window.clearInterval(wsTelemetryTimer);
      if (pingTimer !== null) window.clearInterval(pingTimer);
      if (rtcRetryTimer !== null) window.clearTimeout(rtcRetryTimer);
      try {
        sse?.close();
      } catch {
        // ignore
      }
      try {
        dc?.close();
      } catch {
        // ignore
      }
      try {
        pc?.close();
      } catch {
        // ignore
      }
      if (colyseusRoom) {
        void colyseusRoom.leave();
      }
      if (supabaseChannel) {
        void supabaseChannel.unsubscribe();
      }
    },
  };
}

/**
 * Connects a mobile browser emulator client to the paired desktop host using
 * zero-delay edge dispatch + SSE / Colyseus / Supabase / WebRTC DataChannel.
 */
export function connectPhoneControllerClient(options: {
  pairCode: string;
  deviceName?: string;
  onTelemetry: (telemetry: ControllerTelemetryPacket) => void;
  onStatus: (status: ControllerLinkStatus) => void;
}): PhoneControllerClientHandle {
  const pairCode = normalizePairCode(options.pairCode);
  const deviceName = options.deviceName || 'Mobile Emulator';
  let disposed = false;

  let rtcOpen = false;
  let colyseusHost = false;
  let supabaseHost = false;
  let httpHost = false;
  const sessionStartedAt = performance.now();
  const pingStabilizer = createPingStabilizer();
  let httpPingInFlight = false;

  let colyseusRoom: Room | null = null;
  let supabaseChannel: ReturnType<NonNullable<ReturnType<typeof getSupabaseBrowserClient>>['channel']> | null = null;
  let sse: EventSource | null = null;
  let pc: RTCPeerConnection | null = null;
  let dc: RTCDataChannel | null = null;
  let currentOfferSdp: string | null = null;
  let hasRemoteDesc = false;
  const pendingHostIce: RTCIceCandidateInit[] = [];
  const seenIceKeys = new Set<string>();

  let latestPacket: ControllerInputPacket = clampControllerInput({});
  let seq = 0;
  let lastSentAt = 0;
  let lastHttpSentAt = 0;
  let pollTimer: number | null = null;
  let keepaliveTimer: number | null = null;
  let pingTimer: number | null = null;
  let pendingAnalogFlush: number | null = null;
  let lastEmittedKey = '';

  const emitStatus = () => {
    if (disposed) return;
    const hostConnected = rtcOpen || colyseusHost || supabaseHost || httpHost;
    if (!hostConnected && pingStabilizer.getValue() > 0) {
      pingStabilizer.reset('none');
    }
    const transport = getPreferredTransport({
      rtcOpen,
      colyseusPad: colyseusHost,
      supabasePad: supabaseHost,
      httpPad: httpHost,
    });
    const pingMs = hostConnected ? pingStabilizer.getValue() : 0;
    const key = `${hostConnected ? 1 : 0}|${transport}|${pingMs}|${deviceName}`;
    if (key === lastEmittedKey) return;
    lastEmittedKey = key;
    options.onStatus({
      hostConnected,
      padConnected: true,
      transport,
      pingMs,
      deviceName,
    });
  };

  const recordPing = (rttMs: number, source: ControllerTransportKind) => {
    const active = getPreferredTransport({
      rtcOpen,
      colyseusPad: colyseusHost,
      supabasePad: supabaseHost,
      httpPad: httpHost,
    });
    if (active !== 'none' && source !== active) return;
    pingStabilizer.record(rttMs, source);
    emitStatus();
  };

  const sendActivePing = () => {
    if (disposed) return;
    const active = getPreferredTransport({
      rtcOpen,
      colyseusPad: colyseusHost,
      supabasePad: supabaseHost,
      httpPad: httpHost,
    });
    if (active === 'webrtc' && dc && dc.readyState === 'open') {
      try {
        dc.send(JSON.stringify({ type: 'ping', ts: performance.now() }));
      } catch {
        // ignore
      }
    } else if (active === 'colyseus' && colyseusRoom && colyseusHost) {
      try {
        colyseusRoom.send('ping', { ts: performance.now() });
      } catch {
        // ignore
      }
    } else if (active === 'supabase' && supabaseChannel && supabaseHost) {
      void supabaseChannel.send({
        type: 'broadcast',
        event: 'pad_ping',
        payload: { ts: performance.now() },
      });
    } else if (
      active === 'http' &&
      !httpPingInFlight &&
      performance.now() - sessionStartedAt >= 900
    ) {
      httpPingInFlight = true;
      const t0 = performance.now();
      void fetch(`/api/controller?code=${encodeURIComponent(pairCode)}&role=pad&ping=1`, {
        cache: 'no-store',
      })
        .then((res) => {
          if (res.ok && !disposed) {
            recordPing(performance.now() - t0, 'http');
          }
        })
        .catch(() => undefined)
        .finally(() => {
          httpPingInFlight = false;
        });
    }
  };

  const sendRtcSignaling = (kind: 'answer' | 'ice', payload: unknown) => {
    if (disposed) return;
    if (colyseusRoom) {
      try {
        colyseusRoom.send('rtc_signal', { kind, payload });
      } catch {
        // ignore
      }
    }
    if (supabaseChannel) {
      void supabaseChannel.send({
        type: 'broadcast',
        event: 'rtc_signal',
        payload: { from: 'pad', kind, payload },
      });
    }
    if (kind === 'answer') {
      void fetch('/api/controller', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: pairCode, action: 'signal_answer', sdp: payload }),
      }).catch(() => undefined);
    } else if (kind === 'ice') {
      void fetch('/api/controller', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: pairCode,
          action: 'signal_ice',
          role: 'pad',
          candidate: payload,
        }),
      }).catch(() => undefined);
    }
  };

  const addHostIce = (cand: RTCIceCandidateInit | null | undefined) => {
    if (!cand || disposed) return;
    const key = `${cand.candidate ?? ''}|${cand.sdpMid ?? ''}|${cand.sdpMLineIndex ?? ''}`;
    if (seenIceKeys.has(key)) return;
    seenIceKeys.add(key);
    if (hasRemoteDesc && pc && pc.remoteDescription) {
      void pc.addIceCandidate(cand).catch(() => undefined);
    } else if (pendingHostIce.length < 48) {
      pendingHostIce.push(cand);
    }
  };

  const acceptOffer = async (offer: RTCSessionDescriptionInit | null | undefined) => {
    if (!offer?.sdp || disposed || typeof RTCPeerConnection === 'undefined') return;
    if (offer.sdp === currentOfferSdp && pc && pc.signalingState !== 'closed') return;

    currentOfferSdp = offer.sdp;
    hasRemoteDesc = false;
    rtcOpen = false;
    seenIceKeys.clear();
    pendingHostIce.length = 0;

    try {
      dc?.close();
    } catch {
      // ignore
    }
    try {
      pc?.close();
    } catch {
      // ignore
    }

    try {
      const nextPc = new RTCPeerConnection(RTC_CONFIG);
      pc = nextPc;
      nextPc.ondatachannel = (ev) => {
        dc = ev.channel;
        dc.onopen = () => {
          rtcOpen = true;
          emitStatus();
          window.setTimeout(sendActivePing, 120);
        };
        dc.onclose = () => {
          rtcOpen = false;
          emitStatus();
        };
        dc.onmessage = (msgEv) => {
          try {
            const parsed = JSON.parse(String(msgEv.data)) as {
              type?: string;
              telemetry?: ControllerTelemetryPacket;
              ts?: number;
            };
            if (parsed.type === 'hud_telemetry' && parsed.telemetry) {
              options.onTelemetry(parsed.telemetry);
            } else if (parsed.type === 'ping') {
              dc?.send(JSON.stringify({ type: 'pong', ts: parsed.ts ?? performance.now() }));
            } else if (parsed.type === 'pong' && typeof parsed.ts === 'number') {
              recordPing(performance.now() - parsed.ts, 'webrtc');
            }
          } catch {
            // ignore
          }
        };
      };

      nextPc.onicecandidate = (ev) => {
        if (ev.candidate && !disposed) {
          sendRtcSignaling('ice', ev.candidate.toJSON());
        }
      };

      await nextPc.setRemoteDescription(offer);
      if (disposed || pc !== nextPc) return;
      hasRemoteDesc = true;
      for (const c of pendingHostIce.splice(0)) {
        await nextPc.addIceCandidate(c).catch(() => undefined);
      }

      const answer = await nextPc.createAnswer();
      await nextPc.setLocalDescription(answer);
      if (!disposed && pc === nextPc) {
        sendRtcSignaling('answer', answer);
      }
    } catch {
      currentOfferSdp = null;
      hasRemoteDesc = false;
    }
  };

  const initHttpAndSse = async () => {
    try {
      const res = await fetch('/api/controller', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: pairCode, action: 'pad_connect', deviceName }),
      });
      if (res.ok && !disposed) {
        const data = (await res.json()) as {
          hostConnected?: boolean;
          offer?: RTCSessionDescriptionInit | null;
          hostIce?: RTCIceCandidateInit[];
          telemetry?: ControllerTelemetryPacket;
        };
        httpHost = Boolean(data.hostConnected);
        if (data.telemetry) options.onTelemetry(data.telemetry);
        if (Array.isArray(data.hostIce)) {
          for (const c of data.hostIce) addHostIce(c);
        }
        if (data.offer) void acceptOffer(data.offer);
        emitStatus();
      }
    } catch {
      // ignore
    }

    if (typeof EventSource !== 'undefined' && !disposed) {
      sse = new EventSource(
        `/api/controller?stream=1&role=pad&code=${encodeURIComponent(pairCode)}`
      );
      sse.addEventListener('init', (ev) => {
        try {
          const data = JSON.parse((ev as MessageEvent).data) as {
            hostConnected?: boolean;
            offer?: RTCSessionDescriptionInit | null;
            hostIce?: RTCIceCandidateInit[];
            telemetry?: ControllerTelemetryPacket;
          };
          httpHost = Boolean(data.hostConnected);
          if (data.telemetry) options.onTelemetry(data.telemetry);
          if (Array.isArray(data.hostIce)) {
            for (const c of data.hostIce) addHostIce(c);
          }
          if (data.offer) void acceptOffer(data.offer);
          emitStatus();
        } catch {
          // ignore
        }
      });
      sse.addEventListener('hud_telemetry', (ev) => {
        try {
          const data = JSON.parse((ev as MessageEvent).data) as {
            telemetry?: ControllerTelemetryPacket;
          };
          httpHost = true;
          if (data.telemetry && !rtcOpen && !colyseusHost && !supabaseHost) {
            options.onTelemetry(data.telemetry);
          }
          emitStatus();
        } catch {
          // ignore
        }
      });
      sse.addEventListener('rtc_offer', (ev) => {
        try {
          const data = JSON.parse((ev as MessageEvent).data) as { sdp?: RTCSessionDescriptionInit };
          void acceptOffer(data.sdp);
        } catch {
          // ignore
        }
      });
      sse.addEventListener('rtc_ice', (ev) => {
        try {
          const data = JSON.parse((ev as MessageEvent).data) as { candidate?: RTCIceCandidateInit };
          if (data.candidate) addHostIce(data.candidate);
        } catch {
          // ignore
        }
      });
    }

    const tick = async () => {
      if (disposed) return;
      const hasRealtime = rtcOpen || colyseusHost || supabaseHost || sse?.readyState === EventSource.OPEN;
      try {
        const res = await fetch(
          `/api/controller?code=${encodeURIComponent(pairCode)}&role=pad&drainIce=1`
        );
        if (res.ok && !disposed) {
          const data = (await res.json()) as {
            hostConnected?: boolean;
            offer?: RTCSessionDescriptionInit | null;
            hostIce?: RTCIceCandidateInit[];
            telemetry?: ControllerTelemetryPacket;
          };
          httpHost = Boolean(data.hostConnected);
          if (data.telemetry && !rtcOpen && !colyseusHost && !supabaseHost) {
            options.onTelemetry(data.telemetry);
          }
          if (Array.isArray(data.hostIce)) {
            for (const c of data.hostIce) addHostIce(c);
          }
          if (data.offer) void acceptOffer(data.offer);
          emitStatus();
        }
      } catch {
        // ignore
      }
      if (!disposed) {
        pollTimer = window.setTimeout(tick, hasRealtime ? 1400 : 220);
      }
    };
    pollTimer = window.setTimeout(tick, 220);
  };

  const initColyseus = async () => {
    const endpoint = resolveColyseusUrlForCurrentOrigin();
    if (!endpoint || disposed) return;
    try {
      const client = new Client(endpoint);
      const room = await client.joinOrCreate('controller_room', {
        pairCode,
        role: 'pad',
        deviceName,
      });
      if (disposed) {
        void room.leave();
        return;
      }
      colyseusRoom = room;
      room.onMessage('hud_telemetry', (t: ControllerTelemetryPacket) => {
        colyseusHost = true;
        options.onTelemetry(t);
        emitStatus();
      });
      room.onMessage('rtc_signal', (sig: { kind?: string; payload?: unknown }) => {
        if (sig.kind === 'offer') {
          void acceptOffer(sig.payload as RTCSessionDescriptionInit);
        } else if (sig.kind === 'ice') {
          addHostIce(sig.payload as RTCIceCandidateInit);
        }
      });
      room.onMessage('peer_status', (st: { hostConnected?: boolean }) => {
        const prev = colyseusHost;
        colyseusHost = Boolean(st.hostConnected);
        if (colyseusHost && !prev) {
          window.setTimeout(sendActivePing, 120);
        }
        emitStatus();
      });
      room.onMessage('pong', (p: { ts?: number }) => {
        if (typeof p.ts === 'number') {
          recordPing(performance.now() - p.ts, 'colyseus');
        }
      });
      room.onLeave(() => {
        colyseusHost = false;
        emitStatus();
      });
    } catch {
      // Optional WS server unavailable
    }
  };

  const initSupabase = () => {
    if (!isSupabaseConfigured() || disposed) return;
    const sb = getSupabaseBrowserClient();
    if (!sb) return;
    const ch = sb.channel(`ed-controller-${pairCode}`, {
      config: { broadcast: { self: false } },
    });
    ch.on('broadcast', { event: 'host_hello' }, () => {
      supabaseHost = true;
      emitStatus();
      window.setTimeout(sendActivePing, 120);
    });
    ch.on('broadcast', { event: 'host_pong' }, ({ payload }) => {
      const p = payload as { ts?: number } | undefined;
      if (typeof p?.ts === 'number') {
        recordPing(performance.now() - p.ts, 'supabase');
      }
    });
    ch.on('broadcast', { event: 'host_ping' }, ({ payload }) => {
      const p = payload as { ts?: number } | undefined;
      if (typeof p?.ts === 'number') {
        void ch.send({ type: 'broadcast', event: 'pad_pong', payload: { ts: p.ts } });
      }
    });
    ch.on('broadcast', { event: 'hud_telemetry' }, ({ payload }) => {
      supabaseHost = true;
      options.onTelemetry(payload as ControllerTelemetryPacket);
      emitStatus();
    });
    ch.on('broadcast', { event: 'rtc_signal' }, ({ payload }) => {
      const msg = payload as { from?: string; kind?: string; payload?: unknown } | undefined;
      if (!msg || msg.from !== 'host') return;
      if (msg.kind === 'offer') {
        void acceptOffer(msg.payload as RTCSessionDescriptionInit);
      } else if (msg.kind === 'ice') {
        addHostIce(msg.payload as RTCIceCandidateInit);
      }
    });
    ch.subscribe((status) => {
      if (status === 'SUBSCRIBED' && !disposed) {
        void ch.send({
          type: 'broadcast',
          event: 'pad_hello',
          payload: { pairCode, deviceName, ts: Date.now() },
        });
      }
    });
    supabaseChannel = ch;
  };

  const dispatchPacket = (pkt: ControllerInputPacket, immediate = false) => {
    if (disposed) return;
    lastSentAt = Date.now();

    if (dc && dc.readyState === 'open') {
      try {
        dc.send(JSON.stringify({ type: 'pad_input', input: pkt }));
        return;
      } catch {
        // fallback below
      }
    }
    if (colyseusRoom && colyseusHost) {
      try {
        colyseusRoom.send('pad_input', pkt);
        return;
      } catch {
        // fallback below
      }
    }
    if (supabaseChannel && supabaseHost) {
      void supabaseChannel.send({
        type: 'broadcast',
        event: 'pad_input',
        payload: pkt,
      });
      return;
    }

    const now = performance.now();
    if (!immediate && now - lastHttpSentAt < 20) return;
    lastHttpSentAt = now;
    void fetch('/api/controller', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: pairCode,
        action: 'pad_input',
        input: pkt,
      }),
    })
      .then(async (res) => {
        if (res.ok && !disposed) {
          const data = (await res.json()) as {
            hostConnected?: boolean;
            telemetry?: ControllerTelemetryPacket;
          };
          httpHost = Boolean(data.hostConnected);
          if (data.telemetry && sse?.readyState !== EventSource.OPEN) {
            options.onTelemetry(data.telemetry);
          }
          emitStatus();
        }
      })
      .catch(() => undefined);
  };

  // Real stabilized echo ping over active channel at steady 1.2s cadence
  pingTimer = window.setInterval(sendActivePing, 1200);

  // Light keepalive pump (only fires if controls stay held or idle > 220ms)
  keepaliveTimer = window.setInterval(() => {
    if (disposed) return;
    const hasActive =
      Math.abs(latestPacket.throttle) > 0.01 ||
      Math.abs(latestPacket.steer) > 0.01 ||
      latestPacket.handbrake ||
      latestPacket.nitro ||
      latestPacket.firing ||
      latestPacket.horn;
    const now = Date.now();
    if ((hasActive && now - lastSentAt >= 65) || now - lastSentAt >= 260) {
      seq += 1;
      dispatchPacket({ ...latestPacket, seq, ts: now, action: undefined }, false);
    }
  }, 70);

  void initHttpAndSse();
  void initColyseus();
  initSupabase();
  options.onTelemetry(buildEmptyTelemetryPacket());
  emitStatus();

  return {
    sendInput: (partial) => {
      const prev = latestPacket;
      const next = clampControllerInput({
        ...latestPacket,
        ...partial,
        action: undefined,
        ts: Date.now(),
      });
      latestPacket = next;

      // Instant 0ms transmission whenever digital pedals/buttons change or steer hits 0
      const digitalChanged =
        Math.sign(next.throttle) !== Math.sign(prev.throttle) ||
        next.handbrake !== prev.handbrake ||
        next.nitro !== prev.nitro ||
        next.firing !== prev.firing ||
        next.horn !== prev.horn ||
        (Math.abs(next.steer) < 0.01 && Math.abs(prev.steer) >= 0.01);

      if (digitalChanged) {
        if (pendingAnalogFlush !== null) {
          window.clearTimeout(pendingAnalogFlush);
          pendingAnalogFlush = null;
        }
        seq += 1;
        dispatchPacket({ ...next, seq }, true);
        return;
      }

      // Immediate throttled stream at ~60Hz during continuous stick/gyro steering drags
      const elapsed = Date.now() - lastSentAt;
      const minGap = rtcOpen || colyseusHost ? 16 : 22;
      if (elapsed >= minGap) {
        if (pendingAnalogFlush !== null) {
          window.clearTimeout(pendingAnalogFlush);
          pendingAnalogFlush = null;
        }
        seq += 1;
        dispatchPacket({ ...next, seq }, false);
      } else if (pendingAnalogFlush === null) {
        pendingAnalogFlush = window.setTimeout(() => {
          pendingAnalogFlush = null;
          if (!disposed) {
            seq += 1;
            dispatchPacket({ ...latestPacket, seq }, false);
          }
        }, minGap - elapsed);
      }
    },
    sendAction: (action) => {
      seq += 1;
      dispatchPacket(
        {
          ...latestPacket,
          seq,
          ts: Date.now(),
          action,
        },
        true
      );
    },
    disconnect: () => {
      disposed = true;
      if (pollTimer !== null) window.clearTimeout(pollTimer);
      if (keepaliveTimer !== null) window.clearInterval(keepaliveTimer);
      if (pingTimer !== null) window.clearInterval(pingTimer);
      if (pendingAnalogFlush !== null) window.clearTimeout(pendingAnalogFlush);
      try {
        sse?.close();
      } catch {
        // ignore
      }
      if (supabaseChannel) {
        void supabaseChannel.send({ type: 'broadcast', event: 'pad_bye', payload: { pairCode } });
        void supabaseChannel.unsubscribe();
      }
      try {
        dc?.close();
      } catch {
        // ignore
      }
      try {
        pc?.close();
      } catch {
        // ignore
      }
      if (colyseusRoom) {
        void colyseusRoom.leave();
      }
    },
  };
}
