'use client';

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  Camera,
  Crosshair,
  Eye,
  Flame,
  Gamepad2,
  Gauge,
  Lightbulb,
  Maximize2,
  Minimize2,
  Pause,
  RotateCcw,
  Shield,
  Smartphone,
  Swords,
  Vibrate,
  Volume2,
  Wifi,
} from 'lucide-react';
import {
  connectPhoneControllerClient,
  type ControllerLinkStatus,
  type PhoneControllerClientHandle,
} from '@/game/controller/controllerBridge';
import {
  buildEmptyTelemetryPacket,
  isValidPairCode,
  normalizePairCode,
  type ControllerAction,
  type ControllerTelemetryPacket,
} from '@/game/controller/controllerProtocol';

type SteerMode = 'stick' | 'dpad' | 'gyro';

interface OrientationPermissionCtor {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

export default function MobileControllerEmulatorPage() {
  const [pairCodeInput, setPairCodeInput] = useState('');
  const [activeCode, setActiveCode] = useState<string | null>(null);
  const [linkStatus, setLinkStatus] = useState<ControllerLinkStatus>({
    hostConnected: false,
    padConnected: false,
    transport: 'none',
    pingMs: 0,
    deviceName: 'Mobile Emulator',
  });
  const [telemetry, setTelemetry] = useState<ControllerTelemetryPacket>(buildEmptyTelemetryPacket);
  const [steerMode, setSteerMode] = useState<SteerMode>('stick');
  const [hapticsEnabled, setHapticsEnabled] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [gyroNeedsPermission, setGyroNeedsPermission] = useState(false);
  const [gyroTiltDeg, setGyroTiltDeg] = useState(0);

  // Live analog/digital states mirrored to bridge + UI highlights
  const [stickUi, setStickUi] = useState({ x: 0, y: 0, active: false });
  const [pedalsUi, setPedalsUi] = useState({
    gas: false,
    brake: false,
    drift: false,
    nitro: false,
    fire: false,
    horn: false,
    dpadLeft: false,
    dpadRight: false,
    dpadUp: false,
    dpadDown: false,
  });

  const clientRef = useRef<PhoneControllerClientHandle | null>(null);
  const inputRef = useRef({
    stickSteer: 0,
    dpadSteer: 0,
    gyroSteer: 0,
    dpadThrottle: 0,
    gas: false,
    brake: false,
    handbrake: false,
    nitro: false,
    firing: false,
    horn: false,
  });
  const stickPointerIdRef = useRef<number | null>(null);
  const stickBaseRef = useRef<HTMLDivElement | null>(null);
  const gyroZeroRef = useRef<number | null>(null);

  const vibrate = useCallback(
    (ms = 14) => {
      if (!hapticsEnabled || typeof navigator === 'undefined' || !navigator.vibrate) return;
      try {
        navigator.vibrate(ms);
      } catch {
        // unsupported browser
      }
    },
    [hapticsEnabled]
  );

  const flushInputs = useCallback(() => {
    const s = inputRef.current;
    let steer = 0;
    if (steerMode === 'stick') steer = s.stickSteer;
    else if (steerMode === 'dpad') steer = s.dpadSteer;
    else steer = s.gyroSteer;

    let throttle = 0;
    if (s.gas && !s.brake) throttle = 1;
    else if (s.brake && !s.gas) throttle = -1;
    else if (s.dpadThrottle !== 0) throttle = s.dpadThrottle;

    clientRef.current?.sendInput({
      throttle,
      steer,
      handbrake: s.handbrake,
      nitro: s.nitro,
      firing: s.firing,
      horn: s.horn,
    });
  }, [steerMode]);

  // Auto-read ?code= query parameter on client mount
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const urlCode = normalizePairCode(params.get('code') ?? '');
    if (isValidPairCode(urlCode)) {
      setPairCodeInput(urlCode);
      setActiveCode(urlCode);
    }
  }, []);

  // Connect controller client whenever activeCode changes
  useEffect(() => {
    if (!activeCode) return;
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    const deviceLabel = /iPhone|iPad/i.test(ua)
      ? 'iPhone Emulator'
      : /Android/i.test(ua)
        ? 'Android Emulator'
        : 'Browser Emulator';

    const handle = connectPhoneControllerClient({
      pairCode: activeCode,
      deviceName: deviceLabel,
      onTelemetry: (next) => setTelemetry(next),
      onStatus: (st) => setLinkStatus(st),
    });
    clientRef.current = handle;

    return () => {
      handle.disconnect();
      clientRef.current = null;
    };
  }, [activeCode]);

  // Clear stuck inputs on tab hide / window blur
  useEffect(() => {
    const resetAll = () => {
      inputRef.current = {
        stickSteer: 0,
        dpadSteer: 0,
        gyroSteer: 0,
        dpadThrottle: 0,
        gas: false,
        brake: false,
        handbrake: false,
        nitro: false,
        firing: false,
        horn: false,
      };
      setStickUi({ x: 0, y: 0, active: false });
      setPedalsUi({
        gas: false,
        brake: false,
        drift: false,
        nitro: false,
        fire: false,
        horn: false,
        dpadLeft: false,
        dpadRight: false,
        dpadUp: false,
        dpadDown: false,
      });
      flushInputs();
    };
    window.addEventListener('blur', resetAll);
    const onVisibility = () => {
      if (document.hidden) resetAll();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('blur', resetAll);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [flushInputs]);

  // Gyroscope tilt listener
  useEffect(() => {
    if (steerMode !== 'gyro' || typeof window === 'undefined') {
      inputRef.current.gyroSteer = 0;
      return;
    }

    const ctor = window.DeviceOrientationEvent as unknown as OrientationPermissionCtor | undefined;
    if (ctor && typeof ctor.requestPermission === 'function' && gyroZeroRef.current === null) {
      setGyroNeedsPermission(true);
    }

    const onOrientation = (ev: DeviceOrientationEvent) => {
      const isLandscape = window.innerWidth > window.innerHeight;
      const rawTilt = isLandscape ? (ev.beta ?? 0) : (ev.gamma ?? 0);
      if (gyroZeroRef.current === null) {
        gyroZeroRef.current = rawTilt;
      }
      const delta = rawTilt - gyroZeroRef.current;
      setGyroTiltDeg(Math.round(delta));
      // Tilting left (negative delta) => steer +1 (left), right => -1 (right)
      const normalized = Math.max(-1, Math.min(1, -delta / 32));
      const deadzoned = Math.abs(normalized) < 0.08 ? 0 : normalized;
      inputRef.current.gyroSteer = deadzoned;
      flushInputs();
    };

    window.addEventListener('deviceorientation', onOrientation);
    return () => {
      window.removeEventListener('deviceorientation', onOrientation);
      inputRef.current.gyroSteer = 0;
      flushInputs();
    };
  }, [steerMode, flushInputs]);

  const handleEnableGyroPermission = async () => {
    const ctor = window.DeviceOrientationEvent as unknown as OrientationPermissionCtor | undefined;
    if (ctor && typeof ctor.requestPermission === 'function') {
      try {
        const res = await ctor.requestPermission();
        if (res === 'granted') {
          setGyroNeedsPermission(false);
          gyroZeroRef.current = null;
        }
      } catch {
        // user dismissed prompt
      }
    } else {
      setGyroNeedsPermission(false);
      gyroZeroRef.current = null;
    }
  };

  const triggerAction = (action: ControllerAction) => {
    vibrate(18);
    clientRef.current?.sendAction(action);
  };

  // Analog thumbstick pointer handlers (multi-touch safe via pointerId + setPointerCapture)
  const updateStickFromPointer = (clientX: number, clientY: number) => {
    const el = stickBaseRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = rect.width * 0.36;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    const normX = Math.max(-1, Math.min(1, dx / maxR));
    const normY = Math.max(-1, Math.min(1, dy / maxR));
    // Left drag (normX < 0) => steer > 0 (left), right drag (normX > 0) => steer < 0 (right)
    const steer = Math.abs(normX) < 0.06 ? 0 : -normX;
    inputRef.current.stickSteer = steer;
    setStickUi({ x: normX, y: normY, active: true });
    flushInputs();
  };

  const handleStickDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (stickPointerIdRef.current !== null) return;
    stickPointerIdRef.current = e.pointerId;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    vibrate(12);
    updateStickFromPointer(e.clientX, e.clientY);
  };

  const handleStickMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (stickPointerIdRef.current !== e.pointerId) return;
    updateStickFromPointer(e.clientX, e.clientY);
  };

  const handleStickUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (stickPointerIdRef.current !== e.pointerId) return;
    stickPointerIdRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    inputRef.current.stickSteer = 0;
    setStickUi({ x: 0, y: 0, active: false });
    flushInputs();
  };

  const makeHoldButtonHandlers = (
    key: 'gas' | 'brake' | 'drift' | 'nitro' | 'fire' | 'horn',
    onToggle: (pressed: boolean) => void
  ) => ({
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      vibrate(key === 'fire' || key === 'nitro' ? 18 : 10);
      onToggle(true);
      setPedalsUi((prev) => ({ ...prev, [key]: true }));
      flushInputs();
    },
    onPointerUp: (e: ReactPointerEvent<HTMLElement>) => {
      e.preventDefault();
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      onToggle(false);
      setPedalsUi((prev) => ({ ...prev, [key]: false }));
      flushInputs();
    },
    onPointerCancel: () => {
      onToggle(false);
      setPedalsUi((prev) => ({ ...prev, [key]: false }));
      flushInputs();
    },
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });

  const toggleFullscreenLandscape = async () => {
    if (typeof document === 'undefined') return;
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
        setIsFullscreen(true);
        const ori = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
        if (ori?.lock) {
          await ori.lock('landscape').catch(() => undefined);
        }
      } else {
        await document.exitFullscreen();
        setIsFullscreen(false);
      }
    } catch {
      // unsupported by mobile browser
    }
  };

  // Manual code entry screen if no code provided yet
  if (!activeCode) {
    return (
      <div className="flex min-h-screen w-full flex-col items-center justify-center bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950 p-6 text-white">
        <div className="w-full max-w-md rounded-3xl border border-white/15 bg-slate-900/90 p-6 shadow-2xl">
          <div className="mb-5 flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-cyan-500 text-slate-950 shadow-lg">
              <Gamepad2 className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-lg font-black uppercase tracking-wider">Extreme Drive Emulator</h1>
              <p className="text-xs text-slate-400">
                Enter the 6-digit pairing code shown on your desktop game screen.
              </p>
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const normalized = normalizePairCode(pairCodeInput);
              if (isValidPairCode(normalized)) {
                setActiveCode(normalized);
              }
            }}
            className="space-y-4"
          >
            <input
              type="text"
              inputMode="numeric"
              value={pairCodeInput}
              onChange={(e) => setPairCodeInput(normalizePairCode(e.target.value))}
              placeholder="123456"
              maxLength={8}
              className="w-full rounded-2xl border border-cyan-400/35 bg-slate-950 px-4 py-4 text-center font-mono text-2xl font-black tracking-[0.3em] text-cyan-300 outline-none focus:border-cyan-400"
            />
            <button
              type="submit"
              disabled={!isValidPairCode(normalizePairCode(pairCodeInput))}
              className="w-full rounded-2xl bg-gradient-to-r from-emerald-500 to-cyan-500 py-3.5 text-sm font-black uppercase tracking-widest text-slate-950 shadow-lg transition hover:brightness-110 disabled:opacity-40"
            >
              Pair & Launch Gamepad
            </button>
          </form>
        </div>
      </div>
    );
  }

  const rpmPct = Math.min(100, Math.max(8, Math.round((telemetry.rpm / 8200) * 100)));
  const hpPct = Math.max(0, Math.min(100, Math.round((telemetry.health / Math.max(1, telemetry.maxHealth)) * 100)));
  const nitroPct = Math.max(0, Math.min(100, Math.round(telemetry.nitro)));

  return (
    <div
      className="fixed inset-0 flex select-none flex-col justify-between overflow-hidden bg-gradient-to-b from-zinc-900 via-slate-950 to-zinc-950 p-2 text-white touch-none sm:p-3"
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Top Handheld Console Bezel Strip */}
      <header className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/15 bg-black/55 px-3 py-1.5 backdrop-blur-md">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-500 to-cyan-500 text-slate-950">
            <Gamepad2 className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-white">
              Extreme Pad
              <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300">
                #{activeCode}
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-wider text-slate-400">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  linkStatus.hostConnected ? 'animate-pulse bg-emerald-400' : 'bg-amber-400'
                }`}
              />
              {linkStatus.hostConnected
                ? `ONLINE · ${linkStatus.transport.toUpperCase()}${
                    linkStatus.pingMs > 0 ? ` · ${linkStatus.pingMs}ms` : ''
                  }`
                : 'SEARCHING FOR PC HOST...'}
            </div>
          </div>
        </div>

        {/* Center Live Console Telemetry Cluster */}
        <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-slate-900/80 px-3 py-1">
          <div className="flex items-baseline gap-1">
            <span className="font-mono text-2xl font-black leading-none text-cyan-300">
              {telemetry.speedKmh}
            </span>
            <span className="text-[9px] font-bold uppercase text-slate-400">km/h</span>
          </div>
          <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-amber-400/40 bg-amber-500/15 font-mono text-sm font-black text-amber-300">
            {telemetry.gear}
          </div>
          <div className="hidden w-24 space-y-1 sm:block">
            <div className="flex items-center justify-between text-[8px] font-bold uppercase text-slate-400">
              <span>RPM</span>
              <span className="text-cyan-300">NOS {nitroPct}%</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full bg-gradient-to-r from-emerald-400 via-amber-400 to-rose-500 transition-all duration-75"
                style={{ width: `${rpmPct}%` }}
              />
            </div>
            <div className="h-1 overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full bg-gradient-to-r from-cyan-400 to-blue-500 transition-all duration-100"
                style={{ width: `${nitroPct}%` }}
              />
            </div>
          </div>
          <div className="hidden items-center gap-2 text-[10px] font-bold md:flex">
            <span className="flex items-center gap-1 text-emerald-300">
              <Shield className="h-3 w-3" /> {hpPct}%
            </span>
            <span className="rounded bg-white/10 px-1.5 py-0.5 uppercase text-slate-200">
              {telemetry.biome}
            </span>
            {telemetry.wantedLevel > 0 && (
              <span className="rounded bg-rose-600/30 px-1.5 py-0.5 text-rose-300">
                ★{telemetry.wantedLevel}
              </span>
            )}
          </div>
        </div>

        {/* Right Steering & Utility Mode Controls */}
        <div className="flex items-center gap-1.5">
          {(['stick', 'dpad', 'gyro'] as SteerMode[]).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                vibrate(14);
                inputRef.current.stickSteer = 0;
                inputRef.current.dpadSteer = 0;
                inputRef.current.gyroSteer = 0;
                inputRef.current.dpadThrottle = 0;
                setStickUi({ x: 0, y: 0, active: false });
                setPedalsUi((p) => ({
                  ...p,
                  dpadLeft: false,
                  dpadRight: false,
                  dpadUp: false,
                  dpadDown: false,
                }));
                setSteerMode(m);
                flushInputs();
              }}
              className={`rounded-lg px-2 py-1 text-[10px] font-black uppercase tracking-wider transition ${
                steerMode === m
                  ? 'bg-cyan-500 text-slate-950 shadow'
                  : 'border border-white/15 bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              {m}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setHapticsEnabled((v) => !v)}
            title="Toggle Vibration"
            className={`flex h-7 w-7 items-center justify-center rounded-lg border transition ${
              hapticsEnabled
                ? 'border-emerald-400/40 bg-emerald-500/20 text-emerald-300'
                : 'border-white/15 bg-white/5 text-slate-400'
            }`}
          >
            <Vibrate className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={toggleFullscreenLandscape}
            title="Fullscreen Landscape"
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-slate-200 hover:bg-white/15"
          >
            {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => setActiveCode(null)}
            title="Switch Pairing Code"
            className="rounded-lg border border-white/15 bg-white/5 px-2 py-1 text-[10px] font-bold uppercase text-slate-300 hover:bg-white/15"
          >
            Pair
          </button>
        </div>
      </header>

      {/* Main Handheld Grip Deck */}
      <main className="my-auto grid flex-1 grid-cols-12 items-center gap-2 py-2">
        {/* LEFT CONSOLE GRIP — Steering + Shoulder Triggers */}
        <section className="col-span-5 flex h-full flex-col justify-between rounded-3xl border border-white/10 bg-white/[0.03] p-2.5 shadow-inner sm:p-3">
          {/* L-Shoulder Action Strip */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => triggerAction('cycle_camera')}
              className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-slate-900/90 px-2.5 py-1.5 text-[10px] font-black uppercase text-slate-200 active:scale-95 active:bg-cyan-500 active:text-slate-950"
            >
              <Camera className="h-3 w-3" /> Cam
            </button>
            <button
              type="button"
              onClick={() => triggerAction('toggle_headlights')}
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[10px] font-black uppercase active:scale-95 ${
                telemetry.headlightsOn
                  ? 'border-amber-400/50 bg-amber-500/20 text-amber-200'
                  : 'border-white/15 bg-slate-900/90 text-slate-300'
              }`}
            >
              <Lightbulb className="h-3 w-3" /> Lights
            </button>
            <button
              type="button"
              onClick={() => triggerAction('toggle_mirrors')}
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[10px] font-black uppercase active:scale-95 ${
                telemetry.mirrorsOn
                  ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-200'
                  : 'border-white/15 bg-slate-900/90 text-slate-300'
              }`}
            >
              <Eye className="h-3 w-3" /> Mirrors
            </button>
            <button
              type="button"
              onClick={() => triggerAction('reset_car')}
              className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-slate-900/90 px-2.5 py-1.5 text-[10px] font-black uppercase text-slate-200 active:scale-95"
            >
              <RotateCcw className="h-3 w-3" /> Flip
            </button>
            <button
              type="button"
              onClick={() => triggerAction('toggle_pause')}
              className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-slate-900/90 px-2.5 py-1.5 text-[10px] font-black uppercase text-slate-200 active:scale-95"
            >
              <Pause className="h-3 w-3" /> Menu
            </button>
          </div>

          {/* Primary Steering Surface */}
          <div className="flex flex-1 items-center justify-center">
            {steerMode === 'stick' && (
              <div
                ref={stickBaseRef}
                onPointerDown={handleStickDown}
                onPointerMove={handleStickMove}
                onPointerUp={handleStickUp}
                onPointerCancel={handleStickUp}
                onContextMenu={(e) => e.preventDefault()}
                className="relative flex h-40 w-40 touch-none items-center justify-center rounded-full border-2 border-cyan-400/35 bg-gradient-to-br from-slate-900 to-black shadow-[inset_0_0_28px_rgba(34,211,238,0.18)] sm:h-48 sm:w-48"
              >
                <div className="pointer-events-none absolute inset-4 rounded-full border border-dashed border-white/10" />
                <div className="pointer-events-none absolute left-3 text-[10px] font-black text-white/30">
                  L
                </div>
                <div className="pointer-events-none absolute right-3 text-[10px] font-black text-white/30">
                  R
                </div>
                <div
                  className={`pointer-events-none flex h-16 w-16 items-center justify-center rounded-full border-2 shadow-2xl transition-colors sm:h-20 sm:w-20 ${
                    stickUi.active
                      ? 'border-cyan-300 bg-gradient-to-br from-cyan-400 to-blue-600 shadow-cyan-500/40'
                      : 'border-white/25 bg-gradient-to-br from-slate-700 to-slate-900'
                  }`}
                  style={{
                    transform: `translate(${stickUi.x * 52}px, ${stickUi.y * 28}px)`,
                  }}
                >
                  <div className="h-5 w-5 rounded-full border border-white/35 bg-white/15" />
                </div>
              </div>
            )}

            {steerMode === 'dpad' && (
              <div className="grid grid-cols-3 gap-2">
                <div />
                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    try {
                      e.currentTarget.setPointerCapture(e.pointerId);
                    } catch {
                      // ignore
                    }
                    vibrate(10);
                    inputRef.current.dpadThrottle = 1;
                    setPedalsUi((p) => ({ ...p, dpadUp: true }));
                    flushInputs();
                  }}
                  onPointerUp={(e) => {
                    try {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    } catch {
                      // ignore
                    }
                    inputRef.current.dpadThrottle = 0;
                    setPedalsUi((p) => ({ ...p, dpadUp: false }));
                    flushInputs();
                  }}
                  onPointerCancel={() => {
                    inputRef.current.dpadThrottle = 0;
                    setPedalsUi((p) => ({ ...p, dpadUp: false }));
                    flushInputs();
                  }}
                  className={`flex h-14 w-14 touch-none items-center justify-center rounded-2xl border text-xs font-black ${
                    pedalsUi.dpadUp
                      ? 'border-emerald-300 bg-emerald-500 text-slate-950'
                      : 'border-white/20 bg-slate-900 text-white'
                  }`}
                >
                  GAS
                </button>
                <div />

                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    try {
                      e.currentTarget.setPointerCapture(e.pointerId);
                    } catch {
                      // ignore
                    }
                    vibrate(10);
                    inputRef.current.dpadSteer = 1;
                    setPedalsUi((p) => ({ ...p, dpadLeft: true }));
                    flushInputs();
                  }}
                  onPointerUp={(e) => {
                    try {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    } catch {
                      // ignore
                    }
                    inputRef.current.dpadSteer = 0;
                    setPedalsUi((p) => ({ ...p, dpadLeft: false }));
                    flushInputs();
                  }}
                  onPointerCancel={() => {
                    inputRef.current.dpadSteer = 0;
                    setPedalsUi((p) => ({ ...p, dpadLeft: false }));
                    flushInputs();
                  }}
                  className={`flex h-16 w-16 touch-none items-center justify-center rounded-2xl border text-lg font-black ${
                    pedalsUi.dpadLeft
                      ? 'border-cyan-300 bg-cyan-500 text-slate-950'
                      : 'border-white/20 bg-slate-900 text-white'
                  }`}
                >
                  ◀
                </button>
                <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-white/10 bg-black/50 text-[10px] font-bold text-slate-500">
                  PAD
                </div>
                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    try {
                      e.currentTarget.setPointerCapture(e.pointerId);
                    } catch {
                      // ignore
                    }
                    vibrate(10);
                    inputRef.current.dpadSteer = -1;
                    setPedalsUi((p) => ({ ...p, dpadRight: true }));
                    flushInputs();
                  }}
                  onPointerUp={(e) => {
                    try {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    } catch {
                      // ignore
                    }
                    inputRef.current.dpadSteer = 0;
                    setPedalsUi((p) => ({ ...p, dpadRight: false }));
                    flushInputs();
                  }}
                  onPointerCancel={() => {
                    inputRef.current.dpadSteer = 0;
                    setPedalsUi((p) => ({ ...p, dpadRight: false }));
                    flushInputs();
                  }}
                  className={`flex h-16 w-16 touch-none items-center justify-center rounded-2xl border text-lg font-black ${
                    pedalsUi.dpadRight
                      ? 'border-cyan-300 bg-cyan-500 text-slate-950'
                      : 'border-white/20 bg-slate-900 text-white'
                  }`}
                >
                  ▶
                </button>

                <div />
                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    try {
                      e.currentTarget.setPointerCapture(e.pointerId);
                    } catch {
                      // ignore
                    }
                    vibrate(10);
                    inputRef.current.dpadThrottle = -1;
                    setPedalsUi((p) => ({ ...p, dpadDown: true }));
                    flushInputs();
                  }}
                  onPointerUp={(e) => {
                    try {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    } catch {
                      // ignore
                    }
                    inputRef.current.dpadThrottle = 0;
                    setPedalsUi((p) => ({ ...p, dpadDown: false }));
                    flushInputs();
                  }}
                  onPointerCancel={() => {
                    inputRef.current.dpadThrottle = 0;
                    setPedalsUi((p) => ({ ...p, dpadDown: false }));
                    flushInputs();
                  }}
                  className={`flex h-14 w-14 touch-none items-center justify-center rounded-2xl border text-xs font-black ${
                    pedalsUi.dpadDown
                      ? 'border-rose-300 bg-rose-500 text-white'
                      : 'border-white/20 bg-slate-900 text-white'
                  }`}
                >
                  REV
                </button>
                <div />
              </div>
            )}

            {steerMode === 'gyro' && (
              <div className="flex w-full max-w-[210px] flex-col items-center gap-3 rounded-2xl border border-cyan-400/30 bg-slate-950/90 p-4 text-center">
                <Smartphone
                  className="h-10 w-10 text-cyan-300 transition-transform duration-75"
                  style={{ transform: `rotate(${Math.max(-40, Math.min(40, gyroTiltDeg))}deg)` }}
                />
                <div className="text-xs font-black uppercase tracking-wider text-white">
                  Tilt Wheel ({gyroTiltDeg}°)
                </div>
                {gyroNeedsPermission ? (
                  <button
                    type="button"
                    onClick={handleEnableGyroPermission}
                    className="rounded-xl bg-cyan-500 px-3 py-1.5 text-[11px] font-black uppercase text-slate-950"
                  >
                    Allow Motion Sensor
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      gyroZeroRef.current = null;
                      vibrate(14);
                    }}
                    className="rounded-xl border border-white/20 bg-white/10 px-3 py-1.5 text-[10px] font-bold uppercase text-slate-200"
                  >
                    Recenter Gyro
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="text-center text-[10px] font-bold uppercase tracking-widest text-slate-500">
            {telemetry.vehicleName}
          </div>
        </section>

        {/* CENTER CONSOLE MINI STATUS STRIP */}
        <section className="col-span-2 hidden h-full flex-col items-center justify-center gap-3 sm:flex">
          <div className="flex flex-col items-center rounded-2xl border border-white/10 bg-black/45 px-2.5 py-3 text-center">
            <Gauge className="mb-1 h-4 w-4 text-cyan-300" />
            <div className="text-[9px] font-bold uppercase text-slate-400">Mode</div>
            <div className="text-[10px] font-black uppercase text-white">
              {telemetry.mode.replace('_', ' ')}
            </div>
          </div>

          <button
            type="button"
            onClick={() => triggerAction('cycle_weapon')}
            className="flex flex-col items-center rounded-2xl border border-rose-400/30 bg-rose-500/10 px-2.5 py-2.5 text-center active:scale-95"
          >
            <Crosshair className="mb-1 h-4 w-4 text-rose-300" />
            <div className="text-[8px] font-bold uppercase text-rose-200">Weapon</div>
            <div className="text-[10px] font-black uppercase text-white">{telemetry.activeWeapon}</div>
          </button>

          <button
            type="button"
            onClick={() => triggerAction('toggle_weapons')}
            className={`flex flex-col items-center rounded-2xl border px-2.5 py-2 text-center active:scale-95 ${
              telemetry.weaponsVisible
                ? 'border-amber-400/40 bg-amber-500/15 text-amber-200'
                : 'border-white/15 bg-white/5 text-slate-400'
            }`}
          >
            <Swords className="mb-1 h-3.5 w-3.5" />
            <div className="text-[8px] font-black uppercase">
              {telemetry.weaponsVisible ? 'Arms On' : 'Arms Off'}
            </div>
          </button>

          <div className="flex items-center gap-1 text-[9px] font-bold uppercase text-slate-500">
            <Wifi className="h-3 w-3 text-emerald-400" />
            {telemetry.paused ? 'PAUSED' : 'LIVE'}
          </div>
        </section>

        {/* RIGHT CONSOLE GRIP — Combat Actions + Gas & Brake Pedals */}
        <section className="col-span-7 flex h-full flex-col justify-between rounded-3xl border border-white/10 bg-white/[0.03] p-2.5 shadow-inner sm:col-span-5 sm:p-3">
          {/* R-Shoulder Combat & Action Triggers */}
          <div className="grid grid-cols-4 gap-1.5">
            <button
              type="button"
              {...makeHoldButtonHandlers('nitro', (p) => {
                inputRef.current.nitro = p;
              })}
              className={`flex items-center justify-center gap-1 rounded-xl border py-2 text-[10px] font-black uppercase transition ${
                pedalsUi.nitro
                  ? 'border-cyan-300 bg-cyan-400 text-slate-950 shadow-lg shadow-cyan-500/40'
                  : 'border-cyan-400/35 bg-cyan-500/15 text-cyan-200'
              }`}
            >
              <Flame className="h-3.5 w-3.5" /> Nitro
            </button>

            <button
              type="button"
              {...makeHoldButtonHandlers('fire', (p) => {
                inputRef.current.firing = p;
              })}
              className={`flex items-center justify-center gap-1 rounded-xl border py-2 text-[10px] font-black uppercase transition ${
                pedalsUi.fire
                  ? 'border-rose-300 bg-rose-500 text-white shadow-lg shadow-rose-500/40'
                  : 'border-rose-400/35 bg-rose-500/15 text-rose-200'
              }`}
            >
              <Crosshair className="h-3.5 w-3.5" /> Fire
            </button>

            <button
              type="button"
              {...makeHoldButtonHandlers('drift', (p) => {
                inputRef.current.handbrake = p;
              })}
              className={`flex items-center justify-center gap-1 rounded-xl border py-2 text-[10px] font-black uppercase transition ${
                pedalsUi.drift
                  ? 'border-amber-300 bg-amber-400 text-slate-950 shadow-lg shadow-amber-500/40'
                  : 'border-amber-400/35 bg-amber-500/15 text-amber-200'
              }`}
            >
              Drift
            </button>

            <button
              type="button"
              {...makeHoldButtonHandlers('horn', (p) => {
                inputRef.current.horn = p;
              })}
              className={`flex items-center justify-center gap-1 rounded-xl border py-2 text-[10px] font-black uppercase transition ${
                pedalsUi.horn
                  ? 'border-indigo-300 bg-indigo-400 text-slate-950'
                  : 'border-indigo-400/35 bg-indigo-500/15 text-indigo-200'
              }`}
            >
              <Volume2 className="h-3.5 w-3.5" /> Horn
            </button>
          </div>

          {/* Mobile weapon quick switch strip */}
          <div className="my-1.5 flex items-center justify-between gap-1.5 sm:hidden">
            <button
              type="button"
              onClick={() => triggerAction('cycle_weapon')}
              className="flex-1 rounded-lg border border-white/15 bg-white/5 py-1 text-[10px] font-black uppercase text-rose-300"
            >
              Wep: {telemetry.activeWeapon}
            </button>
            <button
              type="button"
              onClick={() => triggerAction('toggle_weapons')}
              className="flex-1 rounded-lg border border-white/15 bg-white/5 py-1 text-[10px] font-black uppercase text-amber-300"
            >
              {telemetry.weaponsVisible ? 'Hide Arms' : 'Show Arms'}
            </button>
          </div>

          {/* Brake & Accelerator Racing Pedals */}
          <div className="grid flex-1 grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              {...makeHoldButtonHandlers('brake', (p) => {
                inputRef.current.brake = p;
              })}
              className={`flex touch-none flex-col items-center justify-center rounded-2xl border-2 transition ${
                pedalsUi.brake
                  ? 'scale-[0.98] border-rose-300 bg-gradient-to-t from-rose-600 to-rose-400 text-white shadow-xl shadow-rose-500/35'
                  : 'border-rose-400/35 bg-gradient-to-t from-rose-950/85 to-slate-900/95 text-rose-200'
              }`}
            >
              <span className="text-lg font-black uppercase tracking-wider sm:text-xl">BRK / REV</span>
              <span className="text-[10px] font-bold uppercase opacity-75">Reverse / Slow</span>
            </button>

            <button
              type="button"
              {...makeHoldButtonHandlers('gas', (p) => {
                inputRef.current.gas = p;
              })}
              className={`flex touch-none flex-col items-center justify-center rounded-2xl border-2 transition ${
                pedalsUi.gas
                  ? 'scale-[0.98] border-emerald-200 bg-gradient-to-t from-emerald-500 to-cyan-400 text-slate-950 shadow-xl shadow-emerald-500/40'
                  : 'border-emerald-400/40 bg-gradient-to-t from-emerald-950/85 to-slate-900/95 text-emerald-200'
              }`}
            >
              <span className="text-xl font-black uppercase tracking-wider sm:text-2xl">GAS</span>
              <span className="text-[10px] font-bold uppercase opacity-75">Accelerate</span>
            </button>
          </div>
        </section>
      </main>
    </div>
  );
}
