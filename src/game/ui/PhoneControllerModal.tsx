'use client';

import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  ExternalLink,
  Gamepad2,
  QrCode,
  RefreshCw,
  Smartphone,
  Wifi,
  X,
} from 'lucide-react';
import { useGameStore } from '@/game/engine/store';
import { isMultiplayerConfigured } from '@/game/multiplayer/colyseusClient';
import { isSupabaseConfigured } from '@/lib/supabase';

interface ControllerNetworkInfo {
  ok: boolean;
  lanHosts?: string[];
  preferredHost?: string | null;
}

/**
 * Displays a scannable QR barcode + 6-digit pairing code so players can connect a phone
 * as a wireless handheld racing emulator controller.
 */
export function PhoneControllerModal() {
  const open = useGameStore((s) => s.controllerModalOpen);
  const code = useGameStore((s) => s.controllerCode);
  const connected = useGameStore((s) => s.controllerConnected);
  const transport = useGameStore((s) => s.controllerTransport);
  const pingMs = useGameStore((s) => s.controllerPingMs);
  const setOpen = useGameStore((s) => s.setControllerModalOpen);
  const regenerateCode = useGameStore((s) => s.regenerateControllerCode);

  const [lanHosts, setLanHosts] = useState<string[]>([]);
  const [selectedHost, setSelectedHost] = useState<string>('');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  const isLocalBrowserHost = useMemo(() => {
    if (typeof window === 'undefined') return true;
    const h = window.location.hostname;
    return h === 'localhost' || h === '127.0.0.1';
  }, []);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void fetch('/api/controller?info=1')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: ControllerNetworkInfo | null) => {
        if (cancelled || !data?.ok || !Array.isArray(data.lanHosts)) return;
        setLanHosts(data.lanHosts);
        setSelectedHost((prev) => {
          if (prev && data.lanHosts?.includes(prev)) return prev;
          return data.preferredHost || data.lanHosts?.[0] || '';
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [open]);

  const targetUrl = useMemo(() => {
    if (typeof window === 'undefined') {
      return `${currentOrigin}/controller?code=${code}`;
    }
    const loc = window.location;
    if (isLocalBrowserHost && selectedHost) {
      const portPart = loc.port ? `:${loc.port}` : '';
      return `${loc.protocol}//${selectedHost}${portPart}/controller?code=${code}`;
    }
    return `${loc.origin}/controller?code=${code}`;
  }, [code, currentOrigin, isLocalBrowserHost, selectedHost]);

  const localEmulatorUrl = `/controller?code=${code}`;

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void QRCode.toDataURL(targetUrl, {
      width: 320,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#020617',
        light: '#f8fafc',
      },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [open, targetUrl]);

  if (!open) return null;

  const isPublicHttpDeploy = !isLocalBrowserHost && !isMultiplayerConfigured() && !isSupabaseConfigured();

  const handleCopy = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(targetUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-md">
      <div className="relative w-full max-w-2xl overflow-hidden rounded-3xl border border-white/15 bg-gradient-to-br from-slate-900 via-slate-950 to-slate-900 p-6 text-white shadow-2xl">
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label="Close mobile controller pairing modal"
          className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-white/5 text-slate-300 transition hover:bg-white/15 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="mb-5 flex items-center gap-3 pr-10">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-cyan-500 text-slate-950 shadow-lg shadow-emerald-500/25">
            <Gamepad2 className="h-6 w-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-black uppercase tracking-wider text-white">
                Mobile Gaming Emulator
              </h2>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                  connected
                    ? 'border border-emerald-400/40 bg-emerald-500/20 text-emerald-300'
                    : 'border border-amber-400/35 bg-amber-500/15 text-amber-300'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    connected ? 'animate-pulse bg-emerald-400' : 'bg-amber-400'
                  }`}
                />
                {connected
                  ? `Connected (${transport.toUpperCase()}${pingMs > 0 ? ` · ${pingMs}ms` : ''})`
                  : 'Waiting For Phone'}
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Scan the QR barcode on your phone to turn it into a wireless console controller.
            </p>
          </div>
        </div>

        <div className="grid gap-6 md:grid-cols-[240px_1fr]">
          {/* QR Code Panel */}
          <div className="flex flex-col items-center justify-center rounded-2xl border border-white/10 bg-slate-950/75 p-4">
            <div className="relative overflow-hidden rounded-2xl border-2 border-cyan-400/40 bg-slate-50 p-2 shadow-inner">
              {qrDataUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={qrDataUrl}
                  alt={`QR Code for pairing controller ${code}`}
                  className="h-48 w-48 object-contain"
                />
              ) : (
                <div className="flex h-48 w-48 items-center justify-center text-slate-500">
                  <QrCode className="h-12 w-12 animate-pulse" />
                </div>
              )}
            </div>

            <div className="mt-3 flex items-center gap-2">
              <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400">
                Pair Code
              </span>
              <span className="rounded-lg border border-cyan-400/35 bg-cyan-500/10 px-2.5 py-1 font-mono text-base font-black tracking-[0.24em] text-cyan-300">
                {code}
              </span>
              <button
                type="button"
                onClick={regenerateCode}
                title="Generate New QR & Pair Code"
                className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-slate-300 transition hover:bg-white/15 hover:text-white"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Pairing Controls & Instructions */}
          <div className="flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3 text-xs text-slate-300">
                <div className="mb-1.5 flex items-center gap-1.5 font-bold uppercase tracking-wider text-cyan-300">
                  <Smartphone className="h-3.5 w-3.5" /> How To Play From Your Phone
                </div>
                <ol className="space-y-1 text-[11px] leading-relaxed text-slate-300">
                  <li>1. Connect your phone to the same Wi-Fi (or use an online link).</li>
                  <li>2. Point your phone camera at the QR barcode or open the URL below.</li>
                  <li>3. Steer with the Analog Thumbstick, D-Pad, or Gyro Tilt + Pedals!</li>
                </ol>
              </div>

              {isLocalBrowserHost && lanHosts.length > 0 && (
                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    <Wifi className="h-3 w-3 text-emerald-400" />
                    PC Wi-Fi / LAN IP Address For QR Code
                  </label>
                  <select
                    value={selectedHost}
                    onChange={(e) => setSelectedHost(e.target.value)}
                    className="w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-xs font-semibold text-white outline-none focus:border-cyan-400"
                  >
                    {lanHosts.map((ip) => (
                      <option key={ip} value={ip}>
                        {ip} {ip.startsWith('192.168.') ? '(Recommended Wi-Fi LAN)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Controller Emulator URL
                </div>
                <div className="flex items-center gap-2">
                  <input
                    readOnly
                    value={targetUrl}
                    className="w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2 font-mono text-[11px] text-cyan-200 outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs font-bold text-white transition hover:bg-white/20"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>

              {isLocalBrowserHost && (
                <div className="rounded-xl border border-cyan-400/25 bg-cyan-500/10 px-3 py-2 text-[11px] text-cyan-200">
                  Phone emulator opens in <strong>horizontal landscape</strong> by default. For phone tilt{' '}
                  <strong>Gyro</strong> sensors over Wi-Fi, open via HTTPS (or USB <code className="font-mono">localhost</code>);{' '}
                  Stick, D-Pad &amp; Drag Wheel work directly on local HTTP.
                </div>
              )}

              {isPublicHttpDeploy && (
                <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                  Note: For remote cellular connections over Vercel, configure{' '}
                  <code className="font-mono">NEXT_PUBLIC_MULTIPLAYER_URL</code> or{' '}
                  <code className="font-mono">NEXT_PUBLIC_SUPABASE_URL</code>. Localhost Wi-Fi pairing works directly!
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  window.open(localEmulatorUrl, 'ExtremeDriveEmulator', 'width=940,height=470');
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-400/35 bg-cyan-500/15 px-3.5 py-2 text-xs font-bold uppercase tracking-wider text-cyan-200 transition hover:bg-cyan-500/25"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Test Emulator In Window
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-500 px-5 py-2 text-xs font-black uppercase tracking-wider text-slate-950 transition hover:brightness-110"
              >
                {connected ? 'Play Now' : 'Done'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
