import { Client, type Room } from '@colyseus/sdk';
import { getMultiplayerBaseUrl, isMultiplayerConfigured } from '@/game/multiplayer/colyseusClient';
import { getSupabaseBrowserClient, isSupabaseConfigured } from '@/lib/supabase';
import {
  buildEmptyTelemetryPacket,
  clampControllerInput,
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
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }],
};

function resolveColyseusUrlForCurrentOrigin(): string | null {
  if (!isMultiplayerConfigured()) return null;
  const raw = getMultiplayerBaseUrl();
  if (typeof window === 'undefined') return raw;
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
 * Starts the desktop host controller receiver over Colyseus, Supabase Broadcast,
 * WebRTC DataChannel, and /api/controller HTTP relay so mobile devices can pair seamlessly.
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
  let pingMs = 0;
  let deviceName = 'Mobile Emulator';
  let lastHttpPoll = 0;
  let lastPeerSeenAt = 0;
  let pollTimer: number | null = null;
  let wsTelemetryTimer: number | null = null;
  let rtcTimeout: number | null = null;

  let colyseusRoom: Room | null = null;
  let supabaseChannel: ReturnType<NonNullable<ReturnType<typeof getSupabaseBrowserClient>>['channel']> | null = null;
  let pc: RTCPeerConnection | null = null;
  let dc: RTCDataChannel | null = null;
  let remoteDescApplied = false;
  const pendingCandidates: RTCIceCandidateInit[] = [];

  const emitStatus = () => {
    if (disposed) return;
    const padConnected = rtcOpen || colyseusPad || supabasePad || httpPad;
    options.onStatus({
      hostConnected: true,
      padConnected,
      transport: getPreferredTransport({ rtcOpen, colyseusPad, supabasePad, httpPad }),
      pingMs,
      deviceName,
    });
  };

  const handlePacket = (raw: Partial<ControllerInputPacket>, source: ControllerTransportKind) => {
    if (disposed) return;
    lastPeerSeenAt = Date.now();
    const clamped = clampControllerInput(raw);
    if (typeof clamped.ts === 'number' && clamped.ts > 0) {
      const rtt = Math.max(2, Math.min(999, Math.abs(Date.now() - clamped.ts)));
      if (rtt < 800) pingMs = pingMs === 0 ? rtt : Math.round(pingMs * 0.75 + rtt * 0.25);
    }
    options.onInput(clamped, source);
    if (clamped.action) {
      options.onAction(clamped.action);
    }
  };

  // 1. Setup WebRTC DataChannel host offer
  const setupWebRtcOffer = async () => {
    if (disposed || typeof RTCPeerConnection === 'undefined') return;
    try {
      pc?.close();
    } catch {
      // ignore
    }
    remoteDescApplied = false;
    pendingCandidates.length = 0;

    try {
      pc = new RTCPeerConnection(RTC_CONFIG);
      dc = pc.createDataChannel('ed-ctrl', { ordered: false, maxRetransmits: 0 });
      dc.onopen = () => {
        rtcOpen = true;
        emitStatus();
      };
      dc.onclose = () => {
        rtcOpen = false;
        emitStatus();
      };
      dc.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as { type?: string; input?: Partial<ControllerInputPacket>; ts?: number };
          if (msg.type === 'pad_input' && msg.input) {
            handlePacket(msg.input, 'webrtc');
          } else if (msg.type === 'ping') {
            dc?.send(JSON.stringify({ type: 'pong', ts: msg.ts ?? Date.now() }));
          }
        } catch {
          // ignore malformed packet
        }
      };

      pc.onicecandidate = (ev) => {
        if (ev.candidate && !disposed) {
          void fetch('/api/controller', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              code: pairCode,
              action: 'signal_ice',
              role: 'host',
              candidate: ev.candidate.toJSON(),
            }),
          }).catch(() => undefined);
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      if (disposed) return;

      await fetch('/api/controller', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: pairCode,
          action: 'signal_offer',
          sdp: offer,
        }),
      });
    } catch {
      // WebRTC unavailable or blocked; WS/HTTP relay remains active
    }
  };

  // 2. Register with /api/controller & poll HTTP relay + ICE signaling
  const initHttpRelay = async () => {
    try {
      await fetch('/api/controller', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: pairCode, action: 'host_register', reset: true }),
      });
    } catch {
      // ignore if unreachable
    }
    await setupWebRtcOffer();

    const tickHttp = async () => {
      if (disposed) return;
      const fastMode = httpPad && !rtcOpen && !colyseusPad && !supabasePad;
      const minGap = fastMode ? 45 : 350;
      const now = Date.now();
      if (now - lastHttpPoll >= minGap) {
        lastHttpPoll = now;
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
              padDeviceName?: string;
              input?: Partial<ControllerInputPacket>;
              actions?: ControllerAction[];
              answer?: RTCSessionDescriptionInit | null;
              padIce?: RTCIceCandidateInit[];
            };
            const prevHttpPad = httpPad;
            httpPad = Boolean(data.padConnected);
            if (data.padDeviceName) deviceName = data.padDeviceName;

            if (httpPad && data.input && !rtcOpen && !colyseusPad && !supabasePad) {
              handlePacket(data.input, 'http');
            }
            if (Array.isArray(data.actions)) {
              for (const act of data.actions) {
                options.onAction(act);
              }
            }
            if (data.answer && pc && !remoteDescApplied && pc.signalingState === 'have-local-offer') {
              remoteDescApplied = true;
              await pc.setRemoteDescription(data.answer).catch(() => undefined);
              for (const c of pendingCandidates.splice(0)) {
                await pc.addIceCandidate(c).catch(() => undefined);
              }
            }
            if (Array.isArray(data.padIce) && pc) {
              for (const cand of data.padIce) {
                if (remoteDescApplied) {
                  await pc.addIceCandidate(cand).catch(() => undefined);
                } else {
                  pendingCandidates.push(cand);
                }
              }
            }
            if (httpPad && !prevHttpPad && !rtcOpen && pc?.connectionState !== 'connected') {
              // Pad just joined — refresh offer if WebRTC didn't finish yet
              if (rtcTimeout) window.clearTimeout(rtcTimeout);
              rtcTimeout = window.setTimeout(() => {
                if (!disposed && !rtcOpen && pc?.signalingState !== 'stable') {
                  void setupWebRtcOffer();
                }
              }, 3500);
            }
            emitStatus();
          }
        } catch {
          // transient error
        }
      }

      if (!disposed) {
        pollTimer = window.setTimeout(tickHttp, 45);
      }
    };

    pollTimer = window.setTimeout(tickHttp, 60);
  };

  // 3. Connect Colyseus controller_room if configured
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
      room.onMessage(
        'peer_status',
        (st: { padConnected?: boolean; padDeviceName?: string }) => {
          colyseusPad = Boolean(st.padConnected);
          if (st.padDeviceName) deviceName = st.padDeviceName;
          emitStatus();
        }
      );
      room.onLeave(() => {
        colyseusPad = false;
        emitStatus();
      });
    } catch {
      // Optional multiplayer backend offline — HTTP/WebRTC/Supabase cover
    }
  };

  // 4. Connect Supabase Realtime Broadcast if configured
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
      emitStatus();
    });
    ch.on('broadcast', { event: 'pad_input' }, ({ payload }) => {
      supabasePad = true;
      handlePacket(payload as Partial<ControllerInputPacket>, 'supabase');
      emitStatus();
    });
    ch.on('broadcast', { event: 'pad_bye' }, () => {
      supabasePad = false;
      emitStatus();
    });
    ch.subscribe();
    supabaseChannel = ch;
  };

  // Push live HUD telemetry back to mobile phone at ~12Hz over WebRTC / Colyseus / Supabase
  wsTelemetryTimer = window.setInterval(() => {
    if (disposed) return;
    const now = Date.now();
    if (colyseusPad && now - lastPeerSeenAt > 12000 && !rtcOpen) {
      // allow colyseus peer_status to decide disconnect
    }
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
  }, 80);

  void initHttpRelay();
  void initColyseus();
  initSupabase();
  emitStatus();

  return {
    disconnect: () => {
      disposed = true;
      if (pollTimer !== null) window.clearTimeout(pollTimer);
      if (wsTelemetryTimer !== null) window.clearInterval(wsTelemetryTimer);
      if (rtcTimeout !== null) window.clearTimeout(rtcTimeout);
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
 * Connects a mobile browser emulator client to the paired desktop host.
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

  let hostConnected = false;
  let rtcOpen = false;
  let colyseusHost = false;
  let supabaseHost = false;
  let httpHost = false;
  let pingMs = 0;

  let colyseusRoom: Room | null = null;
  let supabaseChannel: ReturnType<NonNullable<ReturnType<typeof getSupabaseBrowserClient>>['channel']> | null = null;
  let pc: RTCPeerConnection | null = null;
  let dc: RTCDataChannel | null = null;

  let latestPacket: ControllerInputPacket = clampControllerInput({});
  let seq = 0;
  let dirty = false;
  let lastHttpSentAt = 0;
  let pollTimer: number | null = null;
  let txTimer: number | null = null;
  let webrtcOffered = false;

  const emitStatus = () => {
    if (disposed) return;
    hostConnected = rtcOpen || colyseusHost || supabaseHost || httpHost;
    options.onStatus({
      hostConnected,
      padConnected: true,
      transport: getPreferredTransport({
        rtcOpen,
        colyseusPad: colyseusHost,
        supabasePad: supabaseHost,
        httpPad: httpHost,
      }),
      pingMs,
      deviceName,
    });
  };

  const acceptOffer = async (offer: RTCSessionDescriptionInit) => {
    if (disposed || webrtcOffered || typeof RTCPeerConnection === 'undefined') return;
    webrtcOffered = true;
    try {
      pc = new RTCPeerConnection(RTC_CONFIG);
      pc.ondatachannel = (ev) => {
        dc = ev.channel;
        dc.onopen = () => {
          rtcOpen = true;
          emitStatus();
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
            } else if (parsed.type === 'pong' && typeof parsed.ts === 'number') {
              pingMs = Math.max(1, Date.now() - parsed.ts);
              emitStatus();
            }
          } catch {
            // ignore
          }
        };
      };

      pc.onicecandidate = (ev) => {
        if (ev.candidate && !disposed) {
          void fetch('/api/controller', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              code: pairCode,
              action: 'signal_ice',
              role: 'pad',
              candidate: ev.candidate.toJSON(),
            }),
          }).catch(() => undefined);
        }
      };

      await pc.setRemoteDescription(offer);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      await fetch('/api/controller', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: pairCode,
          action: 'signal_answer',
          sdp: answer,
        }),
      });
    } catch {
      webrtcOffered = false;
    }
  };

  const initHttpAndRtc = async () => {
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
          telemetry?: ControllerTelemetryPacket;
        };
        httpHost = Boolean(data.hostConnected);
        if (data.telemetry) options.onTelemetry(data.telemetry);
        if (data.offer) void acceptOffer(data.offer);
        emitStatus();
      }
    } catch {
      // ignore
    }

    const tick = async () => {
      if (disposed) return;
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
          if (data.offer && !webrtcOffered) {
            void acceptOffer(data.offer);
          }
          if (pc && Array.isArray(data.hostIce) && pc.remoteDescription) {
            for (const c of data.hostIce) {
              await pc.addIceCandidate(c).catch(() => undefined);
            }
          }
          emitStatus();
        }
      } catch {
        // ignore
      }
      if (!disposed) {
        pollTimer = window.setTimeout(tick, rtcOpen || colyseusHost || supabaseHost ? 1200 : 280);
      }
    };

    pollTimer = window.setTimeout(tick, 200);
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
      room.onMessage('peer_status', (st: { hostConnected?: boolean }) => {
        colyseusHost = Boolean(st.hostConnected);
        emitStatus();
      });
      room.onMessage('pong', (p: { ts?: number }) => {
        if (typeof p.ts === 'number') {
          pingMs = Math.max(1, Date.now() - p.ts);
          emitStatus();
        }
      });
      room.onLeave(() => {
        colyseusHost = false;
        emitStatus();
      });
    } catch {
      // Optional multiplayer backend unavailable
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
    });
    ch.on('broadcast', { event: 'hud_telemetry' }, ({ payload }) => {
      supabaseHost = true;
      options.onTelemetry(payload as ControllerTelemetryPacket);
      emitStatus();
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

  const dispatchPacket = (pkt: ControllerInputPacket, forceAction = false) => {
    if (disposed) return;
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

    const now = Date.now();
    if (!forceAction && now - lastHttpSentAt < 34) return;
    lastHttpSentAt = now;
    const startedAt = performance.now();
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
          const rtt = Math.max(2, Math.round(performance.now() - startedAt));
          pingMs = pingMs === 0 ? rtt : Math.round(pingMs * 0.7 + rtt * 0.3);
          const data = (await res.json()) as {
            hostConnected?: boolean;
            telemetry?: ControllerTelemetryPacket;
          };
          httpHost = Boolean(data.hostConnected);
          if (data.telemetry) options.onTelemetry(data.telemetry);
          emitStatus();
        }
      })
      .catch(() => undefined);
  };

  // Continuous 30Hz keepalive + input pump so host sees live connection and analog state
  txTimer = window.setInterval(() => {
    if (disposed) return;
    const hasActiveControls =
      Math.abs(latestPacket.throttle) > 0.01 ||
      Math.abs(latestPacket.steer) > 0.01 ||
      latestPacket.handbrake ||
      latestPacket.nitro ||
      latestPacket.firing ||
      latestPacket.horn;
    const now = Date.now();
    if (dirty || hasActiveControls || now - lastHttpSentAt > 450) {
      dirty = false;
      seq += 1;
      dispatchPacket({ ...latestPacket, seq, ts: now, action: undefined });
    }
  }, 32);

  void initHttpAndRtc();
  void initColyseus();
  initSupabase();
  options.onTelemetry(buildEmptyTelemetryPacket());
  emitStatus();

  return {
    sendInput: (partial) => {
      latestPacket = clampControllerInput({
        ...latestPacket,
        ...partial,
        action: undefined,
        ts: Date.now(),
      });
      dirty = true;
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
      if (txTimer !== null) window.clearInterval(txTimer);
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
