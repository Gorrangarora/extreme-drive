'use client';

import { useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Check,
  Disc,
  Lock,
  Palette,
  RotateCw,
  Shield,
  Sparkles,
  Wind,
  Wrench,
} from 'lucide-react';
import {
  PAINT_PALETTE,
  VEHICLES,
  computeEffectiveStats,
  type SpoilerStyle,
  type VehicleCategory,
  type VehicleCustomization,
  type VehicleFinish,
  type WheelStyle,
} from '../vehicles/catalog';
import { useGameStore } from '../engine/store';
import { audioEngine } from '../engine/audio';
import ShowcaseCanvas, { type ShowroomCameraPreset } from '../components/ShowcaseCanvas';

function getPerformanceTier(topSpeedKmh: number, maxArmor: number): { label: string; badgeClass: string } {
  if (topSpeedKmh >= 270) return { label: 'S+', badgeClass: 'bg-amber-400 text-slate-950' };
  if (topSpeedKmh >= 245) return { label: 'S', badgeClass: 'bg-rose-500 text-white' };
  if (topSpeedKmh >= 220 || maxArmor >= 160) return { label: 'A', badgeClass: 'bg-cyan-400 text-slate-950' };
  return { label: 'B', badgeClass: 'bg-emerald-400 text-slate-950' };
}

const WHEEL_OPTIONS: Array<{ id: WheelStyle; label: string; sub: string }> = [
  { id: 'sport', label: 'Sport Y-Spoke', sub: 'Forged 10-spoke racing rim' },
  { id: 'deep_dish', label: 'Deep Dish', sub: 'Stepped polished lip + 5-star' },
  { id: 'offroad', label: 'Offroad Beadlock', sub: '12-bolt trail lock + 6-spoke' },
  { id: 'aero', label: 'Aero Turbofan', sub: 'Carbon cooling disc + vanes' },
  { id: 'armored', label: 'Armored Shield', sub: 'Riveted tactical combat hub' },
];

const FINISH_OPTIONS: Array<{ id: VehicleFinish; label: string }> = [
  { id: 'metallic', label: 'Metallic' },
  { id: 'gloss', label: 'Gloss' },
  { id: 'matte', label: 'Matte' },
  { id: 'chrome', label: 'Chrome' },
  { id: 'iridescent', label: 'Pearl' },
  { id: 'carbon', label: 'Carbon' },
];

export function GaragePanel() {
  const setScreen = useGameStore((s) => s.setScreen);
  const garageReturnToPlaying = useGameStore((s) => s.garageReturnToPlaying);
  const exitGarage = useGameStore((s) => s.exitGarage);
  const credits = useGameStore((s) => s.credits);
  const selectedVehicleId = useGameStore((s) => s.selectedVehicleId);
  const unlockedVehicles = useGameStore((s) => s.unlockedVehicles);
  const customizations = useGameStore((s) => s.customizations);
  const showWeapons = useGameStore((s) => s.showWeapons);
  const toggleWeapons = useGameStore((s) => s.toggleWeapons);
  const selectVehicle = useGameStore((s) => s.selectVehicle);
  const unlockVehicle = useGameStore((s) => s.unlockVehicle);
  const updateCustomization = useGameStore((s) => s.updateCustomization);
  const upgradeVehicleStat = useGameStore((s) => s.upgradeVehicleStat);

  const [tab, setTab] = useState<'paint' | 'wheels' | 'spoiler' | 'upgrades'>('paint');
  const [categoryFilter, setCategoryFilter] = useState<'all' | VehicleCategory>('all');
  const [cameraPreset, setCameraPreset] = useState<ShowroomCameraPreset>('hero');
  const [autoRotate, setAutoRotate] = useState(true);

  const activeVehicle = VEHICLES.find((v) => v.id === selectedVehicleId) ?? VEHICLES[0];
  const filteredVehicles =
    categoryFilter === 'all' ? VEHICLES : VEHICLES.filter((v) => v.category === categoryFilter);
  const custom = customizations[activeVehicle.id];
  const effectiveStats = computeEffectiveStats(activeVehicle, custom);
  const tier = getPerformanceTier(effectiveStats.topSpeedKmh, effectiveStats.maxArmor);
  const activePaintName =
    PAINT_PALETTE.find((p) => p.hex.toLowerCase() === custom.paintColor.toLowerCase())?.name ??
    custom.paintColor;

  const upgradeLabels: Array<{
    key: keyof VehicleCustomization['upgrades'];
    label: string;
    costBase: number;
  }> = [
    { key: 'engine', label: 'Engine & Twin-Turbo', costBase: 750 },
    { key: 'handling', label: 'Coilover Suspension', costBase: 600 },
    { key: 'brakes', label: 'Carbon-Ceramic Brakes', costBase: 500 },
    { key: 'nitro', label: 'Nitrous Oxide System', costBase: 680 },
    { key: 'armor', label: 'Ballistic Composite Armor', costBase: 720 },
    { key: 'weapons', label: 'Weapon Hardpoints', costBase: 850 },
  ];

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#090c12] text-white select-none">
      {/* Interactive 3D Car Showcase */}
      <div className="absolute inset-0">
        <ShowcaseCanvas interactive cameraPreset={cameraPreset} autoRotate={autoRotate} />
      </div>
      <div className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/80 to-transparent" />

      {/* Top Header */}
      <header className="relative z-10 flex items-center justify-between border-b border-white/10 bg-black/40 px-6 py-3.5 backdrop-blur-md">
        <button
          onClick={() => {
            audioEngine.playUiClick();
            if (garageReturnToPlaying) exitGarage();
            else setScreen('menu');
          }}
          className="flex items-center gap-2 rounded-xl border border-white/15 bg-slate-900/85 px-4 py-2 text-xs font-black uppercase tracking-wider hover:border-cyan-400/50 hover:bg-slate-800 transition"
        >
          <ArrowLeft className="h-4 w-4 text-cyan-400" />
          {garageReturnToPlaying ? 'Return to World' : 'Back to Showroom'}
        </button>

        <div className="text-center">
          <div className="flex items-center justify-center gap-2">
            <Sparkles className="h-4 w-4 text-cyan-400" />
            <h1 className="text-lg font-black italic tracking-[0.22em] uppercase text-white">
              Apex Custom Studio
            </h1>
          </div>
          <p className="text-[11px] font-medium text-slate-400">
            Drag to Orbit • Scroll to Zoom • {VEHICLES.length} Unique Chassis
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={() => {
              audioEngine.playUiClick();
              toggleWeapons();
            }}
            className={`rounded-xl border px-3.5 py-2 text-xs font-black uppercase tracking-wider transition ${
              showWeapons
                ? 'border-amber-400/60 bg-amber-500/20 text-amber-300'
                : 'border-white/15 bg-slate-900/85 text-slate-400 hover:text-white'
            }`}
          >
            Weapons: {showWeapons ? 'ON' : 'OFF'}
          </button>
          <div className="rounded-xl border border-emerald-400/40 bg-emerald-500/10 px-4 py-2 font-mono text-sm font-black text-emerald-300 shadow-[0_0_16px_rgba(16,185,129,0.18)]">
            ${credits.toLocaleString()}
          </div>
        </div>
      </header>

      {/* Main Workspace: Left Fleet List, Center Camera Pill, Right Customization Studio */}
      <div className="relative z-10 flex h-[calc(100vh-68px)] items-stretch justify-between px-5 py-4 pointer-events-none">
        {/* Left: Vehicle Selector List */}
        <div className="pointer-events-auto flex w-72 sm:w-80 flex-col gap-2.5 rounded-2xl border border-white/10 bg-slate-950/78 p-3 backdrop-blur-xl shadow-2xl">
          <div className="flex flex-wrap gap-1">
            {(
              [
                'all',
                'supercar',
                'racing',
                'muscle',
                'sports',
                'sedan',
                'suv',
                'offroad',
                'combat',
                'bike',
              ] as const
            ).map((cat) => (
              <button
                key={cat}
                onClick={() => {
                  audioEngine.playUiClick();
                  setCategoryFilter(cat);
                }}
                className={`rounded-lg px-2 py-1 text-[10px] font-black uppercase tracking-wider transition ${
                  categoryFilter === cat
                    ? 'bg-cyan-400 text-slate-950 shadow-[0_0_12px_rgba(34,211,238,0.4)]'
                    : 'bg-white/5 text-slate-400 hover:bg-white/10 hover:text-white'
                }`}
              >
                {cat === 'all' ? `All (${VEHICLES.length})` : cat}
              </button>
            ))}
          </div>

          <div className="flex flex-1 flex-col gap-2 overflow-y-auto pr-1">
            {filteredVehicles.map((v) => {
              const owned = unlockedVehicles.includes(v.id);
              const selected = v.id === selectedVehicleId;
              const vTier = getPerformanceTier(v.stats.topSpeedKmh, v.stats.maxArmor);
              const vCustom = customizations[v.id];
              return (
                <button
                  key={v.id}
                  onClick={() => {
                    audioEngine.playUiClick();
                    if (owned) selectVehicle(v.id);
                    else unlockVehicle(v.id, v.price);
                  }}
                  className={`group rounded-xl border p-3 text-left transition ${
                    selected
                      ? 'border-cyan-400 bg-gradient-to-r from-cyan-500/20 to-slate-900/90 shadow-[0_0_20px_rgba(6,182,212,0.18)]'
                      : 'border-white/8 bg-white/[0.03] hover:border-white/25 hover:bg-white/[0.07]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[9px] font-black ${vTier.badgeClass}`}
                      >
                        {vTier.label}
                      </span>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-400">
                        {v.category}
                      </span>
                    </div>
                    {owned ? (
                      <div className="flex items-center gap-1.5">
                        <span
                          className="h-2.5 w-2.5 rounded-full border border-white/40"
                          style={{ backgroundColor: vCustom?.paintColor ?? v.defaultColor }}
                        />
                        {selected && <Check className="h-3.5 w-3.5 text-cyan-300" />}
                      </div>
                    ) : (
                      <span className="flex items-center gap-1 text-xs font-bold text-amber-400">
                        <Lock className="h-3 w-3" /> ${v.price.toLocaleString()}
                      </span>
                    )}
                  </div>
                  <div className="mt-1 font-black text-sm tracking-tight text-white">{v.name}</div>
                  <div className="mt-0.5 text-[11px] text-slate-400 line-clamp-2">{v.tagline}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Center-Bottom: Showroom Camera Angle & Turntable Controls */}
        <div className="pointer-events-auto hidden md:flex items-end pb-1">
          <div className="flex items-center gap-1.5 rounded-2xl border border-white/12 bg-slate-950/80 px-3 py-2 backdrop-blur-xl shadow-2xl">
            <Camera className="h-3.5 w-3.5 text-cyan-400 mr-1" />
            {(
              [
                { id: 'hero', label: 'Hero 3/4' },
                { id: 'front', label: 'Front' },
                { id: 'side', label: 'Profile' },
                { id: 'rear', label: 'Rear' },
                { id: 'wheels', label: 'Wheels' },
              ] as Array<{ id: ShowroomCameraPreset; label: string }>
            ).map((cam) => (
              <button
                key={cam.id}
                onClick={() => {
                  audioEngine.playUiClick();
                  setCameraPreset(cam.id);
                  if (cam.id !== 'hero') setAutoRotate(false);
                }}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider transition ${
                  cameraPreset === cam.id
                    ? 'bg-cyan-400 text-slate-950'
                    : 'bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                {cam.label}
              </button>
            ))}
            <span className="mx-1 h-4 w-px bg-white/15" />
            <button
              onClick={() => {
                audioEngine.playUiClick();
                setAutoRotate((r) => !r);
              }}
              className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider transition ${
                autoRotate
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                  : 'bg-white/5 text-slate-400 hover:text-white'
              }`}
            >
              <RotateCw className={`h-3 w-3 ${autoRotate ? 'animate-spin' : ''}`} style={{ animationDuration: '4s' }} />
              Spin
            </button>
          </div>
        </div>

        {/* Right: Stats + Customization & Upgrades */}
        <div className="pointer-events-auto flex w-88 sm:w-96 flex-col gap-3 rounded-2xl border border-white/10 bg-slate-950/82 p-4 backdrop-blur-xl shadow-2xl overflow-y-auto">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="text-lg font-black italic uppercase tracking-tight">
                {activeVehicle.name}
              </div>
              <span className={`rounded-md px-2 py-0.5 text-xs font-black ${tier.badgeClass}`}>
                CLASS {tier.label}
              </span>
            </div>

            <div className="mt-2.5 grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-xl border border-white/8 bg-white/[0.04] p-2.5">
                <div className="flex items-center justify-between text-[10px] font-bold text-slate-400">
                  <span>TOP SPEED</span>
                  <span className="font-mono text-cyan-300">{effectiveStats.displayMaxKmh} KM/H</span>
                </div>
                <div className="mt-1.5 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-sky-300 transition-all"
                    style={{ width: `${Math.min(100, (effectiveStats.displayMaxKmh / 150) * 100)}%` }}
                  />
                </div>
              </div>

              <div className="rounded-xl border border-white/8 bg-white/[0.04] p-2.5">
                <div className="flex items-center justify-between text-[10px] font-bold text-slate-400">
                  <span>ACCEL / GRIP</span>
                  <span className="font-mono text-emerald-300">
                    {effectiveStats.acceleration.toFixed(0)} / {effectiveStats.handling.toFixed(2)}
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-teal-300 transition-all"
                    style={{ width: `${Math.min(100, (effectiveStats.acceleration / 50) * 100)}%` }}
                  />
                </div>
              </div>

              <div className="rounded-xl border border-white/8 bg-white/[0.04] p-2.5">
                <div className="flex items-center justify-between text-[10px] font-bold text-slate-400">
                  <span>HULL / ARMOR</span>
                  <span className="font-mono text-sky-300">
                    {effectiveStats.maxHealth} / {effectiveStats.maxArmor}
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-sky-400 to-indigo-400 transition-all"
                    style={{ width: `${Math.min(100, (effectiveStats.maxArmor / 240) * 100)}%` }}
                  />
                </div>
              </div>

              <div className="rounded-xl border border-white/8 bg-white/[0.04] p-2.5">
                <div className="flex items-center justify-between text-[10px] font-bold text-slate-400">
                  <span>NITRO BOOST</span>
                  <span className="font-mono text-amber-300">
                    {Math.round(effectiveStats.nitroPower * 100)}%
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-amber-400 to-orange-400 transition-all"
                    style={{ width: `${Math.min(100, ((effectiveStats.nitroPower - 1) / 0.5) * 100)}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Studio Tabs */}
          <div className="grid grid-cols-4 gap-1 rounded-xl border border-white/10 bg-black/50 p-1 text-xs font-bold">
            {(
              [
                { id: 'paint', label: 'Paint', Icon: Palette },
                { id: 'wheels', label: 'Wheels', Icon: Disc },
                { id: 'spoiler', label: 'Aero', Icon: Wind },
                { id: 'upgrades', label: 'Tune', Icon: Wrench },
              ] as const
            ).map(({ id, label, Icon }) => (
              <button
                key={id}
                onClick={() => {
                  audioEngine.playUiClick();
                  setTab(id);
                  if (id === 'wheels') setCameraPreset('wheels');
                  else if (id === 'spoiler') setCameraPreset('rear');
                  else setCameraPreset('hero');
                }}
                className={`flex flex-col items-center gap-0.5 rounded-lg py-1.5 transition ${
                  tab === id
                    ? 'bg-cyan-400 text-slate-950 font-black shadow'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>

          {/* Paint & Finish Studio */}
          {tab === 'paint' && (
            <div className="space-y-3.5">
              {activeVehicle.factoryVariants.length > 0 && (
                <div>
                  <div className="text-[10px] font-black tracking-widest text-slate-400 uppercase mb-1.5">
                    Factory Editions ({activeVehicle.factoryVariants.length})
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {activeVehicle.factoryVariants.map((fv) => {
                      const isActiveTrim =
                        (custom.factoryGlbPath ?? activeVehicle.glbPath) === fv.glbPath &&
                        custom.paintColor.toLowerCase() === fv.paintColor.toLowerCase();
                      return (
                        <button
                          key={fv.id}
                          onClick={() => {
                            audioEngine.playUiClick();
                            updateCustomization(activeVehicle.id, {
                              factoryGlbPath: fv.glbPath,
                              paintColor: fv.paintColor,
                              accentColor: fv.accentColor,
                              ...(fv.wheelColor ? { wheelColor: fv.wheelColor } : {}),
                            });
                          }}
                          className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 text-left text-[11px] font-bold transition ${
                            isActiveTrim
                              ? 'border-cyan-400 bg-cyan-500/20 text-white'
                              : 'border-white/10 bg-white/[0.04] text-slate-300 hover:border-white/25'
                          }`}
                        >
                          <span
                            className="h-3.5 w-3.5 shrink-0 rounded-full border border-white/50 shadow-inner"
                            style={{ backgroundColor: fv.paintColor }}
                          />
                          <span className="truncate">{fv.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <div className="flex items-center justify-between text-[10px] font-black tracking-widest text-slate-400 uppercase mb-1.5">
                  <span>Body Paint</span>
                  <span className="text-cyan-300">{activePaintName}</span>
                </div>
                <div className="grid grid-cols-8 gap-1.5">
                  {PAINT_PALETTE.map((p) => (
                    <button
                      key={p.hex}
                      title={p.name}
                      onClick={() => {
                        audioEngine.playUiClick();
                        updateCustomization(activeVehicle.id, { paintColor: p.hex });
                      }}
                      className={`h-7 rounded-lg border-2 transition ${
                        custom.paintColor.toLowerCase() === p.hex.toLowerCase()
                          ? 'border-white scale-110 shadow-[0_0_10px_rgba(255,255,255,0.45)]'
                          : 'border-white/15 hover:scale-105'
                      }`}
                      style={{ backgroundColor: p.hex }}
                    />
                  ))}
                </div>
              </div>

              <div>
                <div className="text-[10px] font-black tracking-widest text-slate-400 uppercase mb-1.5">
                  Finish Coat
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {FINISH_OPTIONS.map((f) => (
                    <button
                      key={f.id}
                      onClick={() => {
                        audioEngine.playUiClick();
                        updateCustomization(activeVehicle.id, { finish: f.id });
                      }}
                      className={`rounded-lg py-1.5 text-[11px] font-black uppercase tracking-wider transition ${
                        custom.finish === f.id
                          ? 'bg-cyan-400 text-slate-950'
                          : 'bg-white/[0.06] text-slate-300 hover:bg-white/12'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-[10px] font-black tracking-widest text-slate-400 uppercase mb-1.5">
                  Stripe &amp; Brake Caliper Accent
                </div>
                <div className="flex gap-1.5">
                  {['#f8fafc', '#18181b', '#ef4444', '#06b6d4', '#facc15', '#a855f7'].map((ac) => (
                    <button
                      key={ac}
                      onClick={() => {
                        audioEngine.playUiClick();
                        updateCustomization(activeVehicle.id, { accentColor: ac });
                      }}
                      className={`h-7 flex-1 rounded-lg border-2 transition ${
                        custom.accentColor.toLowerCase() === ac.toLowerCase()
                          ? 'border-white scale-105'
                          : 'border-white/15'
                      }`}
                      style={{ backgroundColor: ac }}
                    />
                  ))}
                </div>
              </div>

              <div>
                <div className="text-[10px] font-black tracking-widest text-slate-400 uppercase mb-1.5">
                  Underglow Neon
                </div>
                <div className="flex gap-1.5">
                  {['#06b6d4', '#e11d48', '#10b981', '#eab308', '#a855f7', '#3b82f6'].map((n) => (
                    <button
                      key={n}
                      onClick={() => {
                        audioEngine.playUiClick();
                        updateCustomization(activeVehicle.id, { neonColor: n });
                      }}
                      className={`h-7 flex-1 rounded-lg border-2 transition ${
                        custom.neonColor === n ? 'border-white scale-105' : 'border-transparent'
                      }`}
                      style={{ backgroundColor: n }}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Wheels & Brakes Studio */}
          {tab === 'wheels' && (
            <div className="space-y-3.5">
              <div>
                <div className="text-[10px] font-black tracking-widest text-slate-400 uppercase mb-1.5">
                  Forged Wheel Architecture
                </div>
                <div className="space-y-1.5">
                  {WHEEL_OPTIONS.map((ws) => (
                    <button
                      key={ws.id}
                      onClick={() => {
                        audioEngine.playUiClick();
                        updateCustomization(activeVehicle.id, { wheelStyle: ws.id });
                      }}
                      className={`w-full flex items-center justify-between rounded-xl border px-3 py-2 text-left transition ${
                        custom.wheelStyle === ws.id
                          ? 'border-cyan-400 bg-cyan-500/20 text-white'
                          : 'border-white/10 bg-white/[0.04] text-slate-300 hover:border-white/25'
                      }`}
                    >
                      <div>
                        <div className="text-xs font-black uppercase tracking-wide">{ws.label}</div>
                        <div className="text-[10px] text-slate-400">{ws.sub}</div>
                      </div>
                      {custom.wheelStyle === ws.id && <Check className="h-4 w-4 text-cyan-300" />}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-black tracking-widest text-slate-400 uppercase mb-1.5">
                  Rim Finish
                </div>
                <div className="flex gap-2">
                  {['#e4e4e7', '#18181b', '#c89628', '#dc2626', '#38bdf8', '#a855f7'].map((wc) => (
                    <button
                      key={wc}
                      onClick={() => {
                        audioEngine.playUiClick();
                        updateCustomization(activeVehicle.id, { wheelColor: wc });
                      }}
                      className={`h-8 flex-1 rounded-lg border-2 transition ${
                        custom.wheelColor.toLowerCase() === wc.toLowerCase()
                          ? 'border-white scale-105'
                          : 'border-white/15'
                      }`}
                      style={{ backgroundColor: wc }}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Aero & Bodykit Studio */}
          {tab === 'spoiler' && (
            <div className="space-y-2">
              <div className="text-[10px] font-black tracking-widest text-slate-400 uppercase mb-1">
                Carbon Aero Kit &amp; Rear Wing
              </div>
              {(
                [
                  {
                    id: 'gt_wing',
                    label: 'Dual-Plane Carbon GT Wing',
                    desc: 'Swan-neck carbon wing + front splitter + rear diffuser',
                  },
                  {
                    id: 'lip',
                    label: 'Sport Carbon Lip Kit',
                    desc: 'Low-profile trunk lip + carbon splitter & diffuser',
                  },
                  {
                    id: 'ducktail',
                    label: 'Aero Ducktail Pack',
                    desc: 'Aggressive angled ducktail + carbon aero skirt',
                  },
                  {
                    id: 'combat_rack',
                    label: 'Armored Tactical Rack',
                    desc: 'Reinforced steel cargo & defense brace',
                  },
                  {
                    id: 'none',
                    label: 'Clean Factory Deck',
                    desc: 'Pure factory body lines without add-on aero',
                  },
                ] as Array<{ id: SpoilerStyle; label: string; desc: string }>
              ).map((sp) => (
                <button
                  key={sp.id}
                  onClick={() => {
                    audioEngine.playUiClick();
                    updateCustomization(activeVehicle.id, { spoiler: sp.id });
                  }}
                  className={`w-full rounded-xl border px-3 py-2.5 text-left transition ${
                    custom.spoiler === sp.id
                      ? 'border-cyan-400 bg-cyan-500/20 text-white'
                      : 'border-white/10 bg-white/[0.04] text-slate-200 hover:border-white/25'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs font-black uppercase">
                    <span>{sp.label}</span>
                    {custom.spoiler === sp.id && <Check className="h-3.5 w-3.5 text-cyan-300" />}
                  </div>
                  <div className="mt-0.5 text-[10px] text-slate-400">{sp.desc}</div>
                </button>
              ))}
            </div>
          )}

          {/* Performance & Weapon Upgrades Tab */}
          {tab === 'upgrades' && (
            <div className="space-y-2.5">
              {upgradeLabels.map((u) => {
                const level = custom.upgrades[u.key];
                const cost = u.costBase * (level + 1);
                const maxed = level >= 5;
                return (
                  <div
                    key={u.key}
                    className="rounded-xl border border-white/8 bg-white/[0.04] p-2.5"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold flex items-center gap-1.5">
                        {u.key === 'armor' && <Shield className="h-3.5 w-3.5 text-sky-400" />}
                        {u.label}
                      </span>
                      <span className="font-mono text-cyan-300 font-bold">STAGE {level}/5</span>
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <div className="flex gap-1 flex-1">
                        {Array.from({ length: 5 }).map((_, i) => (
                          <div
                            key={i}
                            className={`h-2 flex-1 rounded-sm transition ${
                              i < level
                                ? 'bg-gradient-to-r from-cyan-400 to-sky-300 shadow-[0_0_8px_rgba(34,211,238,0.45)]'
                                : 'bg-slate-800'
                            }`}
                          />
                        ))}
                      </div>
                      <button
                        disabled={maxed || credits < cost}
                        onClick={() => {
                          audioEngine.playUiClick();
                          upgradeVehicleStat(activeVehicle.id, u.key, cost);
                        }}
                        className="rounded-lg bg-emerald-400 hover:bg-emerald-300 px-3 py-1 text-[11px] font-black text-slate-950 disabled:opacity-40 transition"
                      >
                        {maxed ? 'MAXED' : `$${cost}`}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
