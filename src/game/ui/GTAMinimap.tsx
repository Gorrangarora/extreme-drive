'use client';

import { useEffect, useRef } from 'react';
import { liveTelemetry } from '../engine/telemetry';
import { useGameStore } from '../engine/store';
import {
  BIOME_DISPLAY_NAMES,
  ROAD_NETWORK,
  STUNT_RAMPS,
  WORLD_LANDMARKS,
  computeRoadNavigationPath,
  getCoastlineX,
  getRiverCenterZ,
  getRiverHalfWidth,
} from '../world/worldMap';
import { getTrackById } from '../racing/tracks';
import { getArenaById } from '../combat/arenas';

interface GTAMinimapProps {
  onOpenWorldMap?: () => void;
}

export function GTAMinimap({ onOpenWorldMap }: GTAMinimapProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const mode = useGameStore((s) => s.mode);
  const health = useGameStore((s) => s.health);
  const maxHealth = useGameStore((s) => s.maxHealth);
  const armor = useGameStore((s) => s.armor);
  const maxArmor = useGameStore((s) => s.maxArmor);
  const selectedTrackId = useGameStore((s) => s.selectedTrackId);
  const selectedArenaId = useGameStore((s) => s.selectedArenaId);
  const biomeLabel = BIOME_DISPLAY_NAMES[liveTelemetry.biome];

  useEffect(() => {
    let rafId = 0;
    let lastNavAt = 0;
    let lastDrawAt = 0;

    const renderRadar = () => {
      const nowMs = performance.now();
      if (nowMs - lastDrawAt < 33) {
        rafId = requestAnimationFrame(renderRadar);
        return;
      }
      lastDrawAt = nowMs;
      if (liveTelemetry.destination && nowMs - lastNavAt > 450) {
        lastNavAt = nowMs;
        const nav = computeRoadNavigationPath(
          liveTelemetry.x,
          liveTelemetry.z,
          liveTelemetry.destination.x,
          liveTelemetry.destination.z
        );
        liveTelemetry.destination.routePoints = nav.points;
        liveTelemetry.destination.roadDistanceM = nav.totalDistanceM;
      }
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const size = canvas.width;
          const cx = size * 0.5;
          const cy = size * 0.5;
          const radius = cx - 4;

          ctx.clearRect(0, 0, size, size);
          ctx.save();
          ctx.beginPath();
          ctx.arc(cx, cy, radius, 0, Math.PI * 2);
          ctx.clip();

          // Clean GTA V style dark satellite radar base with crisp parcel contrast
          ctx.fillStyle = mode === 'combat' ? '#0f172a' : '#1b2824';
          ctx.fillRect(0, 0, size, size);

          const px = liveTelemetry.x;
          const pz = liveTelemetry.z;
          const heading = liveTelemetry.heading;
          const zoom = mode === 'combat' ? 0.68 : Math.max(0.45, 0.72 - (liveTelemetry.speedKmh / 360) * 0.24);

          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(heading - Math.PI);

          const worldToMap = (wx: number, wz: number): [number, number] => [
            (wx - px) * zoom,
            (wz - pz) * zoom,
          ];

          if (mode === 'combat') {
            const arena = getArenaById(selectedArenaId);
            ctx.strokeStyle = '#f97316';
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            const [ax, az] = worldToMap(0, 0);
            ctx.arc(ax, az, arena.radius * zoom, 0, Math.PI * 2);
            ctx.stroke();

            for (const p of arena.pickups) {
              const [mx, mz] = worldToMap(p.x, p.z);
              ctx.fillStyle =
                p.kind === 'repair' ? '#10b981' : p.kind === 'missiles' ? '#ef4444' : '#38bdf8';
              ctx.fillRect(mx - 2.5, mz - 2.5, 5, 5);
            }
          } else {
            // Regional Terrain Tints on Radar
            const [ax, az] = worldToMap(180, -1750);
            ctx.fillStyle = 'rgba(226, 232, 240, 0.26)';
            ctx.beginPath();
            ctx.ellipse(ax, az, 920 * zoom, 520 * zoom, 0, 0, Math.PI * 2);
            ctx.fill();

            const [dx, dz] = worldToMap(0, 1450);
            ctx.fillStyle = 'rgba(217, 168, 92, 0.24)';
            ctx.beginPath();
            ctx.ellipse(dx, dz, 1100 * zoom, 750 * zoom, 0, 0, Math.PI * 2);
            ctx.fill();

            // Urban downtown tarmac parcel & Green Park parcel on Minimap
            const [cx1, cz1] = worldToMap(-420, -410);
            ctx.fillStyle = 'rgba(148, 163, 184, 0.22)';
            ctx.fillRect(cx1, cz1, 840 * zoom, 820 * zoom);

            const [pkX, pkZ] = worldToMap(152, -268);
            ctx.fillStyle = 'rgba(74, 222, 128, 0.35)';
            ctx.fillRect(pkX, pkZ, 116 * zoom, 116 * zoom);

            // Eastern Ocean
            ctx.fillStyle = 'rgba(14, 116, 144, 0.65)';
            ctx.beginPath();
            for (let z = -2700; z <= 2700; z += 180) {
              const [ox, oz] = worldToMap(getCoastlineX(z), z);
              if (z === -2700) ctx.moveTo(ox, oz);
              else ctx.lineTo(ox, oz);
            }
            const [farOx1, farOz1] = worldToMap(3400, 2700);
            const [farOx2, farOz2] = worldToMap(3400, -2700);
            ctx.lineTo(farOx1, farOz1);
            ctx.lineTo(farOx2, farOz2);
            ctx.closePath();
            ctx.fill();

            // Grand River ribbon
            ctx.strokeStyle = 'rgba(14, 165, 233, 0.68)';
            ctx.lineWidth = Math.max(8, getRiverHalfWidth(px) * 1.8 * zoom);
            ctx.lineCap = 'round';
            ctx.beginPath();
            for (let rx = -2650; rx <= 1900; rx += 120) {
              const [mx, mz] = worldToMap(rx, getRiverCenterZ(rx));
              if (rx === -2650) ctx.moveTo(mx, mz);
              else ctx.lineTo(mx, mz);
            }
            ctx.stroke();

            // Two-Pass Dual-Casing Crisp Street Grid & Highways on Minimap
            for (const pass of [0, 1]) {
              for (const seg of ROAD_NETWORK) {
                const roadW = Math.max(3, seg.width * zoom);
                ctx.lineWidth = pass === 0 ? roadW + 2 : roadW;
                ctx.strokeStyle =
                  pass === 0
                    ? '#090d16'
                    : seg.kind === 'dirt'
                      ? '#9a6b43'
                      : seg.kind === 'bridge'
                        ? '#e2e8f0'
                        : seg.kind === 'highway'
                          ? '#f59e0b'
                          : '#94a3b8';
                ctx.lineJoin = 'round';
                ctx.lineCap = 'round';
                ctx.beginPath();
                seg.points.forEach((pt, idx) => {
                  const [mx, mz] = worldToMap(pt.x, pt.z);
                  if (idx === 0) ctx.moveTo(mx, mz);
                  else ctx.lineTo(mx, mz);
                });
                if (seg.closed) ctx.closePath();
                ctx.stroke();
              }
            }

            // Stunt Parks & Paved Launch Runways directly visible on Minimap
            for (const rmp of STUNT_RAMPS) {
              const [rx, rz] = worldToMap(rmp.x, rmp.z);
              const rSin = Math.sin(rmp.rotY);
              const rCos = Math.cos(rmp.rotY);
              const [ax, az] = worldToMap(rmp.x - rSin * rmp.runwayLength, rmp.z - rCos * rmp.runwayLength);
              if (Math.hypot(rx, rz) > radius + 40) continue;
              ctx.strokeStyle = '#f97316';
              ctx.lineWidth = Math.max(3, rmp.width * zoom * 0.7);
              ctx.beginPath();
              ctx.moveTo(ax, az);
              ctx.lineTo(rx, rz);
              ctx.stroke();

              ctx.fillStyle = '#f59e0b';
              ctx.strokeStyle = '#0f172a';
              ctx.lineWidth = 1.2;
              ctx.beginPath();
              ctx.arc(rx, rz, 4, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
            }

            // Race route & checkpoints
            if (mode === 'racing') {
              const track = getTrackById(selectedTrackId);
              ctx.strokeStyle = 'rgba(34, 211, 238, 0.9)';
              ctx.lineWidth = 3.5;
              ctx.beginPath();
              track.checkpoints.forEach((cp, idx) => {
                const [mx, mz] = worldToMap(cp.x, cp.z);
                if (idx === 0) ctx.moveTo(mx, mz);
                else ctx.lineTo(mx, mz);
              });
              if (track.isCircuit) ctx.closePath();
              ctx.stroke();

              const activeIdx = (useGameStore.getState().raceCheckpoint - 1) % track.checkpoints.length;
              const activeCp = track.checkpoints[Math.max(0, activeIdx)];
              const [cpx, cpz] = worldToMap(activeCp.x, activeCp.z);
              ctx.fillStyle = '#fef08a';
              ctx.beginPath();
              ctx.arc(cpx, cpz, 5.5, 0, Math.PI * 2);
              ctx.fill();
            }

            // Traffic & Police Blips
            const flash = Math.floor(performance.now() / 160) % 2 === 0;
            for (const tv of liveTelemetry.trafficBlips) {
              const [mx, mz] = worldToMap(tv.x, tv.z);
              if (Math.hypot(mx, mz) > radius + 6) continue;
              ctx.fillStyle = tv.isEnemy
                ? flash
                  ? '#ef4444'
                  : '#3b82f6'
                : tv.isPolice
                  ? '#60a5fa'
                  : '#f1f5f9';
              ctx.beginPath();
              ctx.arc(mx, mz, tv.isEnemy ? 4 : 2.3, 0, Math.PI * 2);
              ctx.fill();
            }
          }

          // Remote players / AI opponents
          for (const rem of liveTelemetry.remoteEntities) {
            if (!rem.alive) continue;
            const [mx, mz] = worldToMap(rem.x, rem.z);
            const clampedDist = Math.hypot(mx, mz);
            let drawX = mx;
            let drawZ = mz;
            if (clampedDist > radius - 6) {
              const s = (radius - 6) / clampedDist;
              drawX *= s;
              drawZ *= s;
            }
            ctx.fillStyle = rem.team === 'blue' ? '#3b82f6' : rem.team === 'red' ? '#ef4444' : '#f97316';
            ctx.beginPath();
            ctx.arc(drawX, drawZ, 4.2, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 1;
            ctx.stroke();
          }

          // Roadside Garages ('G') & Landmarks on Radar (rim-clamped when Wanted!)
          if (mode === 'open_world') {
            const wanted = useGameStore.getState().wantedLevel > 0;
            for (const lm of WORLD_LANDMARKS) {
              const isGarage = lm.kind === 'garage';
              const [gx, gz] = worldToMap(lm.x, lm.z);
              const gLen = Math.hypot(gx, gz);
              if (!isGarage && gLen > radius + 16) continue;
              if (isGarage && !wanted && gLen > radius + 24) continue;
              const s = gLen > radius - 9 ? (radius - 9) / gLen : 1;
              if (isGarage) {
                ctx.fillStyle = '#10b981';
                ctx.strokeStyle = '#0f172a';
                ctx.lineWidth = 1.5;
                ctx.beginPath();
                ctx.arc(gx * s, gz * s, 5.5, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();
              } else {
                ctx.fillStyle =
                  lm.kind === 'amusement'
                    ? '#ec4899'
                    : lm.kind === 'park'
                      ? '#22c55e'
                      : '#38bdf8';
                ctx.beginPath();
                ctx.arc(gx * s, gz * s, 3.2, 0, Math.PI * 2);
                ctx.fill();
                ctx.strokeStyle = '#0f172a';
                ctx.lineWidth = 1.2;
                ctx.stroke();
              }
            }
          }

          // Road-Following GPS Route Line & Marker
          if (liveTelemetry.destination) {
            const pts = liveTelemetry.destination.routePoints;
            ctx.save();
            ctx.strokeStyle = '#090d16';
            ctx.lineWidth = 5.4;
            ctx.lineJoin = 'round';
            ctx.lineCap = 'round';
            ctx.beginPath();
            if (pts && pts.length >= 2) {
              pts.forEach((pt, idx) => {
                const [rx, rz] = worldToMap(pt.x, pt.z);
                if (idx === 0) ctx.moveTo(rx, rz);
                else ctx.lineTo(rx, rz);
              });
            } else {
              const [targetX, targetZ] = worldToMap(liveTelemetry.destination.x, liveTelemetry.destination.z);
              ctx.moveTo(0, 0);
              ctx.lineTo(targetX, targetZ);
            }
            ctx.stroke();

            ctx.strokeStyle = '#facc15';
            ctx.lineWidth = 3.2;
            ctx.stroke();
            ctx.restore();

            const [targetX, targetZ] = worldToMap(liveTelemetry.destination.x, liveTelemetry.destination.z);
            const dLen = Math.hypot(targetX, targetZ);
            const clampScale = dLen > radius - 8 ? (radius - 8) / dLen : 1;
            const drawDx = targetX * clampScale;
            const drawDz = targetZ * clampScale;

            ctx.fillStyle = '#facc15';
            ctx.beginPath();
            ctx.arc(drawDx, drawDz, 5.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#0f172a';
            ctx.lineWidth = 1.5;
            ctx.stroke();
          }

          ctx.restore();

          // Player Center Directional Arrow (always points UP)
          ctx.save();
          ctx.translate(cx, cy);
          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = '#0f172a';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(0, -8);
          ctx.lineTo(6.5, 7);
          ctx.lineTo(0, 3.5);
          ctx.lineTo(-6.5, 7);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();

          // North Indicator on Radar Rim
          const northAngle = heading - Math.PI - Math.PI / 2;
          const nx = cx + Math.cos(northAngle) * (radius - 10);
          const ny = cy + Math.sin(northAngle) * (radius - 10);
          ctx.fillStyle = '#0f172a';
          ctx.beginPath();
          ctx.arc(nx, ny, 8.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#f8fafc';
          ctx.font = 'bold 10px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('N', nx, ny + 0.5);

          ctx.restore();
        }
      }
      rafId = requestAnimationFrame(renderRadar);
    };

    rafId = requestAnimationFrame(renderRadar);
    return () => cancelAnimationFrame(rafId);
  }, [mode, selectedTrackId, selectedArenaId]);

  const healthPct = Math.max(0, Math.min(100, (health / Math.max(1, maxHealth)) * 100));
  const armorPct = Math.max(0, Math.min(100, (armor / Math.max(1, maxArmor)) * 100));

  return (
    <div className="pointer-events-auto relative flex flex-col items-start select-none">
      {/* Zone & Map Header */}
      <div className="mb-1.5 flex items-center gap-1.5">
        <span className="rounded-md bg-slate-950/90 border border-white/15 px-2 py-0.5 text-[10px] font-black tracking-widest text-cyan-300 uppercase shadow">
          {biomeLabel}
        </span>
        {mode !== 'combat' && (
          <button
            type="button"
            onClick={onOpenWorldMap}
            title="Open Full Interactive World Map (M)"
            className="flex items-center gap-1 rounded-md bg-slate-950/90 hover:bg-slate-900 border border-cyan-400/75 px-2 py-0.5 text-[10px] font-black tracking-wider text-cyan-300 shadow transition active:scale-95"
          >
            MAP [M]
          </button>
        )}
      </div>

      {/* Circular GTA-style Radar */}
      <button
        type="button"
        onClick={onOpenWorldMap}
        disabled={mode === 'combat'}
        title={mode === 'combat' ? 'Arena Radar' : `${biomeLabel} · Click to open World Map & Set GPS [M]`}
        className={`group relative overflow-hidden rounded-full border-[3px] border-slate-900/95 ring-1 ring-white/25 shadow-[0_12px_32px_rgba(0,0,0,0.75)] transition-transform ${mode !== 'combat' ? 'cursor-pointer hover:ring-cyan-400/75 hover:scale-[1.02]' : 'cursor-default'
          }`}
      >
        <canvas ref={canvasRef} width={186} height={186} className="block h-[138px] w-[138px] sm:h-[164px] sm:w-[164px]" />
      </button>

      {/* Health & Armor Bars + World Map Hint Under Radar */}
      <div className="mt-1.5 flex w-[142px] sm:w-[168px] flex-col gap-1 rounded-lg border border-white/10 bg-slate-950/75 px-2 py-1 backdrop-blur-sm shadow-lg">
        {mode !== 'racing' && (
          <>
            <div className="flex items-center gap-1.5">
              <span className="w-6 text-[9px] font-extrabold text-emerald-400">HP</span>
              <div className="h-2 flex-1 overflow-hidden rounded-full border border-white/15 bg-slate-900 shadow-inner">
                <div
                  className="h-full transition-all duration-150 bg-gradient-to-r from-emerald-500 to-lime-400"
                  style={{ width: `${healthPct}%` }}
                />
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-6 text-[9px] font-extrabold text-sky-400">ARM</span>
              <div className="h-2 flex-1 overflow-hidden rounded-full border border-white/15 bg-slate-900 shadow-inner">
                <div
                  className="h-full transition-all duration-150 bg-gradient-to-r from-sky-500 to-cyan-300"
                  style={{ width: `${armorPct}%` }}
                />
              </div>
            </div>
          </>
        )}
        {mode !== 'combat' && (
          <p className="hidden sm:block text-[8.5px] font-semibold text-slate-300/90 leading-tight">
            Click radar [M] for World Map &amp; GPS
          </p>
        )}
      </div>
    </div>
  );
}
