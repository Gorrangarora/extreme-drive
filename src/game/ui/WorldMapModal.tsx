'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Flame, MapPin, Navigation, ShieldCheck, ShoppingBag, Wrench, X, ZoomIn, ZoomOut, RotateCcw } from 'lucide-react';
import { liveTelemetry } from '../engine/telemetry';
import {
  BIOME_DISPLAY_NAMES,
  FOREST_LAKES,
  ROAD_NETWORK,
  STUNT_RAMPS,
  WORLD_HALF_SIZE,
  WORLD_LANDMARKS,
  clamp,
  computeRoadNavigationPath,
  getBiomeAt,
  getCoastlineX,
  getRiverCenterZ,
  getRiverHalfWidth,
  getTerrainHeight,
  type WorldLandmark,
} from '../world/worldMap';
import { audioEngine } from '../engine/audio';

interface WorldMapModalProps {
  open: boolean;
  onClose: () => void;
}

const MAP_RES = 720;

/**
 * Generates a high-detail cartographic satellite relief map ONCE per modal load
 * directly from real analytical terrain heights, slope hillshading, ocean shelves, and roads.
 */
function buildStaticTopographicLayer(): HTMLCanvasElement {
  const off = document.createElement('canvas');
  off.width = MAP_RES;
  off.height = MAP_RES;
  const ctx = off.getContext('2d')!;
  const worldSpan = WORLD_HALF_SIZE * 2;

  const toPx = (wx: number, wz: number): [number, number] => [
    ((wx + WORLD_HALF_SIZE) / worldSpan) * MAP_RES,
    ((wz + WORLD_HALF_SIZE) / worldSpan) * MAP_RES,
  ];

  // 1. Sample 180x180 terrain elevation + slope hillshade + shoreline directly into an ImageData buffer!
  const grid = 180;
  const gridCanvas = document.createElement('canvas');
  gridCanvas.width = grid;
  gridCanvas.height = grid;
  const gCtx = gridCanvas.getContext('2d')!;
  const img = gCtx.createImageData(grid, grid);
  const data = img.data;

  const heights = new Float32Array(grid * grid);
  for (let gz = 0; gz < grid; gz++) {
    const wz = -WORLD_HALF_SIZE + ((gz + 0.5) / grid) * worldSpan;
    for (let gx = 0; gx < grid; gx++) {
      const wx = -WORLD_HALF_SIZE + ((gx + 0.5) / grid) * worldSpan;
      heights[gz * grid + gx] = getTerrainHeight(wx, wz);
    }
  }

  for (let gz = 0; gz < grid; gz++) {
    const wz = -WORLD_HALF_SIZE + ((gz + 0.5) / grid) * worldSpan;
    for (let gx = 0; gx < grid; gx++) {
      const wx = -WORLD_HALF_SIZE + ((gx + 0.5) / grid) * worldSpan;
      const idx = gz * grid + gx;
      const h = heights[idx];
      const hR = heights[gz * grid + Math.min(grid - 1, gx + 1)];
      const hD = heights[Math.min(grid - 1, gz + 1) * grid + gx];
      // NW directional relief hill-shade
      const slopeShade = clamp(1.0 + ((h - hR) * 0.65 + (h - hD) * 0.55) * 0.04, 0.7, 1.28);

      // Organic asymmetrical island peninsula contour (matches GTA-style coastal landmass, zero square borders!)
      const ang = Math.atan2(wz, wx);
      // Taper slightly narrower in southern peninsula and sculpt scenic coves + harbor bay
      const southTaper = wz > 0 ? 1 - (wz / 2700) * 0.14 : 1.0;
      const rx = 2480 * southTaper;
      const rz = 2520;
      const coastalDist = Math.hypot((wx + 120) / rx, wz / rz);
      const coves =
        0.075 * Math.sin(ang * 3 + 0.6) +
        0.048 * Math.cos(ang * 5 - 0.9) +
        0.032 * Math.sin(ang * 8 + 1.4);
      // Indent harbor inlet near Pacific Port (east central coast)
      const harborBite = wx > 1100 && Math.abs(wz + 120) < 620 ? 0.08 * Math.cos(((wz + 120) / 620) * Math.PI * 0.5) : 0;
      const landThreshold = 0.96 + coves - harborBite;
      const outsideIsland = coastalDist > landThreshold || wx > getCoastlineX(wz) + 8;

      let r = 92;
      let g = 148;
      let b = 74;

      if (outsideIsland || h < 0.05) {
        // Bathymetric coastal shelf gradient -> shallow turquoise to deep Pacific azure
        const depth = clamp(-h / 8, 0, 1);
        r = Math.round(14 + (1 - depth) * 28);
        g = Math.round(92 + (1 - depth) * 86);
        b = Math.round(148 + (1 - depth) * 68);
      } else {
        const biome = getBiomeAt(wx, wz);
        if (biome === 'snow') {
          r = h > 48 ? 244 : 212;
          g = h > 48 ? 248 : 226;
          b = h > 48 ? 255 : 238;
        } else if (biome === 'desert') {
          r = h > 20 ? 196 : 222;
          g = h > 20 ? 140 : 184;
          b = h > 20 ? 92 : 122;
        } else if (biome === 'coastal') {
          if (wx > getCoastlineX(wz) - 115) {
            r = 232;
            g = 212;
            b = 154;
          } else {
            r = 98;
            g = 156;
            b = 78;
          }
        } else if (biome === 'forest') {
          r = 66;
          g = 118;
          b = 64;
        } else if (biome === 'hill') {
          r = 104;
          g = 152;
          b = 78;
        } else if (biome === 'industrial') {
          r = 144;
          g = 152;
          b = 164;
        } else if (biome === 'city') {
          r = 116;
          g = 168;
          b = 98;
        } else {
          r = 108;
          g = 166;
          b = 80;
        }

        // Contour isoline rings every 14m elevation in hilly/alpine zones for authentic GTA topo feel
        if (h > 12 && Math.abs((h % 14) - 7) < 0.65) {
          r *= 0.91;
          g *= 0.91;
          b *= 0.91;
        }

        r = clamp(Math.round(r * slopeShade), 0, 255);
        g = clamp(Math.round(g * slopeShade), 0, 255);
        b = clamp(Math.round(b * slopeShade), 0, 255);
      }

      const pIdx = idx * 4;
      data[pIdx] = r;
      data[pIdx + 1] = g;
      data[pIdx + 2] = b;
      data[pIdx + 3] = 255;
    }
  }
  gCtx.putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(gridCanvas, 0, 0, MAP_RES, MAP_RES);

  // 2. City Street Blocks & Specialized Urban Parcels (Mall, Park, Amusement Pier, Colonies, Airstrip)
  const drawParcel = (x1: number, z1: number, x2: number, z2: number, fill: string, stroke?: string) => {
    const [px1, pz1] = toPx(x1, z1);
    const [px2, pz2] = toPx(x2, z2);
    ctx.fillStyle = fill;
    ctx.fillRect(px1, pz1, px2 - px1, pz2 - pz1);
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1;
      ctx.strokeRect(px1, pz1, px2 - px1, pz2 - pz1);
    }
  };

  // Downtown Concrete Urban Core Blocks
  drawParcel(-410, -400, 410, 400, 'rgba(203, 213, 225, 0.72)');
  drawParcel(-1060, -390, -440, 410, 'rgba(148, 163, 184, 0.78)');
  // Specific Landuse Parcels matching World Districts
  drawParcel(152, -268, 268, -152, '#4ade80', '#16a34a'); // Verdant Central Park
  drawParcel(-268, 152, -152, 268, '#86efac', '#22c55e'); // Sunrise Residential Colony
  drawParcel(-268, -268, -152, -152, '#f1f5f9', '#ea580c'); // Civic Dome & Hospital
  drawParcel(155, 16, 265, 124, '#e2e8f0', '#0284c7'); // Grand Central Mall
  drawParcel(440, 140, 600, 280, '#fbcfe8', '#ec4899'); // Amusement Park
  drawParcel(1085, 20, 1155, 980, '#64748b', '#94a3b8'); // Pacific Airstrip Tarmac Apron

  // Winding Grand River + Forest Lakes
  ctx.strokeStyle = '#0ea5e9';
  ctx.lineWidth = Math.max(8, (getRiverHalfWidth(0) * 1.9 / worldSpan) * MAP_RES);
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let rx = -2680; rx <= 2000; rx += 80) {
    const [mx, mz] = toPx(rx, getRiverCenterZ(rx));
    if (rx === -2680) ctx.moveTo(mx, mz);
    else ctx.lineTo(mx, mz);
  }
  ctx.stroke();

  for (const lk of FOREST_LAKES) {
    const [lx, lz] = toPx(lk.x, lk.z);
    ctx.fillStyle = '#0284c7';
    ctx.beginPath();
    ctx.arc(lx, lz, Math.max(6, (lk.radius / worldSpan) * MAP_RES), 0, Math.PI * 2);
    ctx.fill();
  }

  // 3. Crisp Two-Pass Dual-Casing Road Network (Outer Dark Casing + Bright Inner Road Core)
  const strokeRoadList = (casing: boolean) => {
    for (const seg of ROAD_NETWORK) {
      const basePx = Math.max(2.4, (seg.width / worldSpan) * MAP_RES * 1.35);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      if (casing) {
        ctx.strokeStyle = seg.kind === 'dirt' ? '#451a03' : '#0f172a';
        ctx.lineWidth = basePx + 2.4;
      } else {
        ctx.strokeStyle =
          seg.kind === 'dirt'
            ? '#9a6b43'
            : seg.kind === 'bridge'
              ? '#e2e8f0'
              : seg.kind === 'snow'
                ? '#f1f5f9'
                : seg.kind === 'highway'
                  ? '#f59e0b'
                  : seg.kind === 'drag'
                    ? '#475569'
                    : '#cbd5e1';
        ctx.lineWidth = basePx;
      }
      ctx.beginPath();
      seg.points.forEach((pt, idx) => {
        const [mx, mz] = toPx(pt.x, pt.z);
        if (idx === 0) ctx.moveTo(mx, mz);
        else ctx.lineTo(mx, mz);
      });
      if (seg.closed) ctx.closePath();
      ctx.stroke();
    }
  };
  strokeRoadList(true);
  strokeRoadList(false);

  // Subtle Grid Coordinates
  ctx.strokeStyle = 'rgba(15,23,42,0.12)';
  ctx.lineWidth = 1;
  for (let g = -2000; g <= 2000; g += 1000) {
    const [gx] = toPx(g, 0);
    const [, gz] = toPx(0, g);
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, MAP_RES);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, gz);
    ctx.lineTo(MAP_RES, gz);
    ctx.stroke();
  }

  return off;
}

export function WorldMapModal({ open, onClose }: WorldMapModalProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [hoverInfo, setHoverInfo] = useState<{
    x: number;
    z: number;
    biome: string;
    distM: number;
  } | null>(null);
  const [filterTab, setFilterTab] = useState<'all' | 'garage' | 'stunt'>('all');
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, z: 0 });
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; panX: number; panZ: number; moved: boolean }>({
    active: false,
    startX: 0,
    startY: 0,
    panX: 0,
    panZ: 0,
    moved: false,
  });
  const [, setDestTick] = useState(0);
  const selectedDest = liveTelemetry.destination;

  const baseLayer = useMemo(() => (typeof document !== 'undefined' ? buildStaticTopographicLayer() : null), []);

  useEffect(() => {
    if (!open || !baseLayer) return;
    let rafId = 0;
    let lastNavAt = 0;

    const renderMap = () => {
      const nowMs = performance.now();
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
          const W = canvas.width;
          const H = canvas.height;
          const worldSpan = WORLD_HALF_SIZE * 2;
          const centerWx = pan.x;
          const centerWz = pan.z;

          const toPx = (wx: number, wz: number): [number, number] => [
            ((wx - centerWx) / worldSpan) * W * zoom + W * 0.5,
            ((wz - centerWz) / worldSpan) * H * zoom + H * 0.5,
          ];

          ctx.fillStyle = '#0c4a6e';
          ctx.fillRect(0, 0, W, H);

          ctx.save();
          ctx.translate(W * 0.5, H * 0.5);
          ctx.scale(zoom, zoom);
          ctx.translate((-centerWx / worldSpan) * W - W * 0.5, (-centerWz / worldSpan) * H - H * 0.5);
          ctx.drawImage(baseLayer, 0, 0, W, H);
          ctx.restore();

          // Stunt Parks & Paved Runways Overlay (Amber Chevron Diamond Icons)
          for (const rmp of STUNT_RAMPS) {
            const [rx, rz] = toPx(rmp.x, rmp.z);
            const rSin = Math.sin(rmp.rotY);
            const rCos = Math.cos(rmp.rotY);
            const [ax, az] = toPx(rmp.x - rSin * rmp.runwayLength, rmp.z - rCos * rmp.runwayLength);

            ctx.strokeStyle = '#f97316';
            ctx.lineWidth = Math.max(3, 3.5 * zoom);
            ctx.beginPath();
            ctx.moveTo(ax, az);
            ctx.lineTo(rx, rz);
            ctx.stroke();

            ctx.save();
            ctx.translate(rx, rz);
            ctx.rotate(Math.PI / 4);
            ctx.fillStyle = '#f59e0b';
            ctx.strokeStyle = '#0f172a';
            ctx.lineWidth = 1.6;
            ctx.fillRect(-5, -5, 10, 10);
            ctx.strokeRect(-5, -5, 10, 10);
            ctx.restore();
          }

          // GPS Road-Network Navigation Route (Player -> Shortest Road Path -> Locked Destination)
          const [plX, plY] = toPx(liveTelemetry.x, liveTelemetry.z);
          if (liveTelemetry.destination) {
            const pts = liveTelemetry.destination.routePoints;
            if (pts && pts.length >= 2) {
              ctx.save();
              ctx.strokeStyle = '#0f172a';
              ctx.lineWidth = 6.5;
              ctx.lineJoin = 'round';
              ctx.lineCap = 'round';
              ctx.beginPath();
              pts.forEach((pt, idx) => {
                const [rx, ry] = toPx(pt.x, pt.z);
                if (idx === 0) ctx.moveTo(rx, ry);
                else ctx.lineTo(rx, ry);
              });
              ctx.stroke();

              ctx.strokeStyle = '#facc15';
              ctx.lineWidth = 3.6;
              ctx.stroke();
              ctx.restore();
            }
          }

          // Crisp World Landmarks (Garages get bold emerald Wrench badges; Shops/Parks/Mall icons)
          for (const lm of WORLD_LANDMARKS) {
            const [mx, mz] = toPx(lm.x, lm.z);
            if (lm.kind === 'garage') {
              ctx.fillStyle = '#10b981';
              ctx.strokeStyle = '#0f172a';
              ctx.lineWidth = 2;
              ctx.beginPath();
              ctx.arc(mx, mz, 8, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
              ctx.fillStyle = '#022c22';
              ctx.font = 'bold 9px sans-serif';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText('G', mx, mz + 0.5);
            } else {
              ctx.fillStyle =
                lm.kind === 'mall' || lm.kind === 'market' || lm.kind === 'shop'
                  ? '#38bdf8'
                  : lm.kind === 'amusement'
                    ? '#ec4899'
                    : lm.kind === 'park'
                      ? '#22c55e'
                      : lm.kind === 'colony'
                        ? '#a855f7'
                        : '#f59e0b';
              ctx.beginPath();
              ctx.arc(mx, mz, 5.2, 0, Math.PI * 2);
              ctx.fill();
              ctx.strokeStyle = '#0f172a';
              ctx.lineWidth = 1.6;
              ctx.stroke();
            }
          }

          // Traffic & Police Blips
          for (const tv of liveTelemetry.trafficBlips) {
            const [mx, mz] = toPx(tv.x, tv.z);
            ctx.fillStyle = tv.isEnemy ? '#ef4444' : tv.isPolice ? '#3b82f6' : 'rgba(255,255,255,0.72)';
            ctx.beginPath();
            ctx.arc(mx, mz, tv.isEnemy ? 4 : 2.1, 0, Math.PI * 2);
            ctx.fill();
          }

          // Active Locked Destination Pulse
          if (liveTelemetry.destination) {
            const [dx, dy] = toPx(liveTelemetry.destination.x, liveTelemetry.destination.z);
            ctx.strokeStyle = '#facc15';
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.arc(dx, dy, 10 + Math.sin(performance.now() * 0.008) * 3, 0, Math.PI * 2);
            ctx.stroke();
            ctx.fillStyle = '#facc15';
            ctx.beginPath();
            ctx.arc(dx, dy, 5, 0, Math.PI * 2);
            ctx.fill();
          }

          // Region Map Labels
          const labels: Array<{ label: string; x: number; z: number; color: string }> = [
            { label: 'FROSTPEAK ALPS', x: 180, z: -1820, color: '#f8fafc' },
            { label: 'TIMBER FOREST', x: -1250, z: -960, color: '#dcfce7' },
            { label: 'EMERALD HILLS', x: 80, z: -980, color: '#ecfccb' },
            { label: 'DOWNTOWN CITY', x: 0, z: -40, color: '#ffffff' },
            { label: 'AMUSEMENT PIER', x: 560, z: 210, color: '#fbcfe8' },
            { label: 'INDUSTRIAL PORT', x: -790, z: -20, color: '#fde68a' },
            { label: 'SUNVALLEY FARMS', x: -1650, z: 120, color: '#d9f99d' },
            { label: 'SCORPION DESERT', x: 0, z: 1560, color: '#ffedd5' },
            { label: 'PACIFIC COAST', x: 1450, z: 300, color: '#bae6fd' },
            { label: 'GRAND RIVER', x: 240, z: -560, color: '#e0f2fe' },
          ];
          ctx.font = 'bold 10px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          for (const lb of labels) {
            const [lx, ly] = toPx(lb.x, lb.z);
            ctx.fillStyle = 'rgba(15,23,42,0.68)';
            ctx.fillRect(lx - 52, ly - 8, 104, 15);
            ctx.fillStyle = lb.color;
            ctx.fillText(lb.label, lx, ly + 0.5);
          }

          // Player Directional Chevron Arrow
          ctx.save();
          ctx.translate(plX, plY);
          ctx.rotate(-liveTelemetry.heading + Math.PI);
          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = '#06b6d4';
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.moveTo(0, -10);
          ctx.lineTo(7, 8);
          ctx.lineTo(0, 4);
          ctx.lineTo(-7, 8);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      }
      rafId = requestAnimationFrame(renderMap);
    };

    rafId = requestAnimationFrame(renderMap);
    return () => cancelAnimationFrame(rafId);
  }, [open, baseLayer, zoom, pan]);

  if (!open) return null;

  const clientToWorld = (clientX: number, clientY: number): [number, number] | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const u = clamp((clientX - rect.left) / rect.width, 0, 1);
    const v = clamp((clientY - rect.top) / rect.height, 0, 1);
    const worldSpan = WORLD_HALF_SIZE * 2;
    const wx = Math.round(clamp(pan.x + ((u - 0.5) * worldSpan) / zoom, -WORLD_HALF_SIZE, WORLD_HALF_SIZE));
    const wz = Math.round(clamp(pan.z + ((v - 0.5) * worldSpan) / zoom, -WORLD_HALF_SIZE, WORLD_HALF_SIZE));
    return [wx, wz];
  };

  const lockDestination = (x: number, z: number, label: string) => {
    audioEngine.playUiClick();
    const nav = computeRoadNavigationPath(liveTelemetry.x, liveTelemetry.z, x, z);
    liveTelemetry.destination = {
      x,
      z,
      label,
      routePoints: nav.points,
      roadDistanceM: nav.totalDistanceM,
    };
    setDestTick((n) => n + 1);
  };

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (dragRef.current.moved) return;
    const coords = clientToWorld(e.clientX, e.clientY);
    if (!coords) return;
    const [wx, wz] = coords;
    const nearStunt = STUNT_RAMPS.find((r) => Math.hypot(r.x - wx, r.z - wz) < 110 / zoom);
    if (nearStunt) {
      lockDestination(nearStunt.x, nearStunt.z, nearStunt.name);
      return;
    }
    const nearLm = WORLD_LANDMARKS.find((lm) => Math.hypot(lm.x - wx, lm.z - wz) < 120 / zoom);
    if (nearLm) {
      lockDestination(nearLm.x, nearLm.z, nearLm.name);
      return;
    }
    const biomeName = BIOME_DISPLAY_NAMES[getBiomeAt(wx, wz)];
    lockDestination(wx, wz, `GPS Pin (${biomeName})`);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (dragRef.current.active) {
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      if (Math.hypot(dx, dy) > 4) dragRef.current.moved = true;
      const worldPerPx = (WORLD_HALF_SIZE * 2) / (720 * zoom);
      setPan({
        x: clamp(dragRef.current.panX - dx * worldPerPx, -1800, 1800),
        z: clamp(dragRef.current.panZ - dy * worldPerPx, -1800, 1800),
      });
    }
    const coords = clientToWorld(e.clientX, e.clientY);
    if (!coords) return;
    const [wx, wz] = coords;
    setHoverInfo({
      x: wx,
      z: wz,
      biome: BIOME_DISPLAY_NAMES[getBiomeAt(wx, wz)],
      distM: Math.round(Math.hypot(wx - liveTelemetry.x, wz - liveTelemetry.z)),
    });
  };

  return (
    <div className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 backdrop-blur-md p-4">
      <div className="flex flex-col lg:flex-row gap-4 max-w-6xl w-full rounded-2xl bg-slate-900 border border-cyan-500/40 p-4 shadow-2xl">
        {/* Left: Interactive Topographic 5.4km Satellite Map */}
        <div className="flex-1 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-2">
              <Navigation className="h-5 w-5 text-amber-400" />
              <div>
                <h2 className="text-lg font-black tracking-wide uppercase text-white leading-none">
                  Island GPS &amp; Satellite Topographic Map
                </h2>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Click any road, Stunt Runway, or Roadside Garage • Drag to pan when zoomed
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setZoom((z) => Math.max(1, Number((z - 0.6).toFixed(1))))}
                className="rounded-lg bg-slate-800 border border-slate-700 p-1.5 text-slate-200 hover:bg-slate-700"
                title="Zoom Out"
              >
                <ZoomOut className="h-4 w-4" />
              </button>
              <span className="text-xs font-mono font-bold text-cyan-300 w-10 text-center">{zoom.toFixed(1)}x</span>
              <button
                onClick={() => setZoom((z) => Math.min(3.4, Number((z + 0.6).toFixed(1))))}
                className="rounded-lg bg-slate-800 border border-slate-700 p-1.5 text-slate-200 hover:bg-slate-700"
                title="Zoom In"
              >
                <ZoomIn className="h-4 w-4" />
              </button>
              <button
                onClick={() => {
                  setZoom(1);
                  setPan({ x: 0, z: 0 });
                }}
                className="rounded-lg bg-slate-800 border border-slate-700 p-1.5 text-slate-200 hover:bg-slate-700"
                title="Reset View"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
              <button
                onClick={() => {
                  audioEngine.playUiClick();
                  onClose();
                }}
                className="ml-1 rounded-lg bg-slate-800 border border-slate-700 px-3 py-1.5 text-xs font-bold text-slate-200 hover:bg-slate-700 flex items-center gap-1"
              >
                <X className="h-4 w-4" /> Close [M]
              </button>
            </div>
          </div>

          <div className="relative rounded-xl overflow-hidden border border-slate-700 bg-slate-950 aspect-square max-h-[72vh] w-full mx-auto">
            <canvas
              ref={canvasRef}
              width={MAP_RES}
              height={MAP_RES}
              onClick={handleCanvasClick}
              onMouseDown={(e) => {
                dragRef.current = {
                  active: true,
                  startX: e.clientX,
                  startY: e.clientY,
                  panX: pan.x,
                  panZ: pan.z,
                  moved: false,
                };
              }}
              onMouseUp={() => {
                dragRef.current.active = false;
              }}
              onMouseMove={handleMouseMove}
              onMouseLeave={() => {
                dragRef.current.active = false;
                setHoverInfo(null);
              }}
              className="w-full h-full cursor-crosshair block"
            />
            {hoverInfo && (
              <div className="pointer-events-none absolute bottom-2 left-2 rounded-lg bg-slate-950/85 border border-slate-700 px-2.5 py-1 text-[11px] font-mono text-slate-200">
                {hoverInfo.biome} • ({hoverInfo.x}m, {hoverInfo.z}m) • {hoverInfo.distM}m away
              </div>
            )}
          </div>
        </div>

        {/* Right: Active Waypoint + Filtered Quick Landmarks (Garages / Stunt Runways / Locations) */}
        <div className="w-full lg:w-76 flex flex-col gap-3">
          <div className="rounded-xl bg-slate-950/90 border border-slate-800 p-3">
            <div className="text-[10px] font-bold uppercase tracking-wider text-amber-400">
              Active GPS Destination
            </div>
            {selectedDest ? (
              <div className="mt-1.5">
                <div className="text-sm font-black text-white">{selectedDest.label}</div>
                <div className="text-xs font-mono text-slate-400">
                  Target: ({Math.round(selectedDest.x)}m, {Math.round(selectedDest.z)}m) •{' '}
                  {selectedDest.roadDistanceM ??
                    Math.round(
                      Math.hypot(selectedDest.x - liveTelemetry.x, selectedDest.z - liveTelemetry.z)
                    )}
                  m route
                </div>
                <button
                  onClick={() => {
                    audioEngine.playUiClick();
                    liveTelemetry.destination = null;
                    setDestTick((n) => n + 1);
                  }}
                  className="mt-2 w-full rounded-lg bg-red-600/80 py-1.5 text-xs font-bold text-white hover:bg-red-500"
                >
                  Clear GPS Waypoint
                </button>
              </div>
            ) : (
              <p className="mt-1 text-xs text-slate-400">
                Click any spot on map or pick a Stunt Runway / Garage below.
              </p>
            )}
          </div>

          <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-950 p-1 border border-slate-800 text-[11px] font-bold uppercase">
            {(['all', 'garage', 'stunt'] as const).map((t) => (
              <button
                key={t}
                onClick={() => setFilterTab(t)}
                className={`rounded-lg py-1.5 transition ${
                  filterTab === t ? 'bg-cyan-500 text-slate-950' : 'text-slate-400 hover:text-white'
                }`}
              >
                {t === 'all' ? 'City & All' : t === 'garage' ? 'Garages' : 'Stunts'}
              </button>
            ))}
          </div>

          <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3 flex-1 overflow-y-auto max-h-[48vh]">
            <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-400 mb-2 flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5" />
              {filterTab === 'stunt'
                ? 'Dedicated Stunt Parks & Runways'
                : 'Roadside Garages & Landmarks'}
            </div>
            <div className="space-y-1.5">
              {filterTab === 'stunt'
                ? STUNT_RAMPS.map((r) => (
                    <button
                      key={r.id}
                      onClick={() => lockDestination(r.x, r.z, r.name)}
                      className="w-full text-left rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 px-2.5 py-2 transition flex items-start gap-2"
                    >
                      <Flame className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white truncate">{r.name}</div>
                        <div className="text-[10px] text-amber-300/90">
                          {r.runwayLength}m Runway • +${r.rewardHint} Sky Ring
                        </div>
                      </div>
                    </button>
                  ))
                : WORLD_LANDMARKS.filter((lm) => filterTab === 'all' || lm.kind === 'garage').map(
                    (lm: WorldLandmark) => (
                      <button
                        key={lm.id}
                        onClick={() => lockDestination(lm.x, lm.z, lm.name)}
                        className="w-full text-left rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 px-2.5 py-2 transition flex items-start gap-2"
                      >
                        <span className="mt-0.5 shrink-0">
                          {lm.kind === 'garage' ? (
                            <Wrench className="h-4 w-4 text-emerald-400" />
                          ) : lm.kind === 'shop' ? (
                            <ShoppingBag className="h-4 w-4 text-sky-400" />
                          ) : (
                            <MapPin className="h-4 w-4 text-amber-400" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-white truncate">{lm.name}</div>
                          <div className="text-[10px] text-slate-400 leading-tight">{lm.description}</div>
                        </div>
                      </button>
                    )
                  )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
