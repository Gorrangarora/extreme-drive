'use client';

import { useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Car,
  Check,
  Disc,
  Lock,
  Palette,
  RotateCw,
  Shield,
  Wrench,
  Wind,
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
import { pushVehicleCustomizationToCloud } from '../engine/cloudSync';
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
  const [mobileSection, setMobileSection] = useState<'fleet' | 'custom'>('custom');
  const [categoryFilter, setCategoryFilter] = useState<'all' | VehicleCategory>('all');
  const [cameraPreset, setCameraPreset] = useState<ShowroomCameraPreset>('hero');
  const [presetNonce, setPresetNonce] = useState(0);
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

  const exitGarageAndSync = () => {
    void pushVehicleCustomizationToCloud(activeVehicle.id, custom);
    if (garageReturnToPlaying) exitGarage();
    else setScreen('menu');
  };

  const upgradeLabels: Array<{
    key: keyof VehicleCustomization['upgrades'];
    label: string;
    costBase: number;
  }> = [
    { key: 'engine', label: 'Engine & Turbo', costBase: 750 },
    { key: 'handling', label: 'Suspension & Grip', costBase: 600 },
    { key: 'brakes', label: 'Carbon Brakes', costBase: 500 },
    { key: 'nitro', label: 'Nitrous Oxide', costBase: 680 },
    { key: 'armor', label: 'Composite Armor', costBase: 720 },
    { key: 'weapons', label: 'Weapon Hardpoints', costBase: 850 },
  ];

  const fleetSection = (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="flex flex-wrap gap-1 rounded-xl border border-slate-800 bg-slate-900/90 p-1.5">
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
                ? 'bg-cyan-500 text-slate-950'
                : 'bg-slate-800/80 text-slate-400 hover:text-white'
            }`}
          >
            {cat === 'all' ? `All (${VEHICLES.length})` : cat}
          </button>
        ))}
      </div>

      <div className="flex flex-1 min-h-0 flex-col gap-2 overflow-y-auto pr-1">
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
              className={`rounded-xl border p-2.5 text-left transition ${
                selected
                  ? 'bg-cyan-500/20 border-cyan-400 shadow-lg'
                  : 'bg-slate-900/85 border-slate-800 hover:border-slate-600'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className={`rounded px-1.5 py-0.5 text-[9px] font-black ${vTier.badgeClass}`}>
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
              <div className="mt-1 font-black text-sm text-white truncate">{v.name}</div>
              <div className="mt-0.5 text-[11px] text-slate-400 line-clamp-1">{v.tagline}</div>
            </button>
          );
        })}
      </div>
    </div>
  );

  const customSection = (
    <div className="flex h-full min-h-0 flex-col gap-3 overflow-y-auto pr-0.5">
      <div>
        <div className="flex items-center justify-between gap-2">
          <div className="text-base xl:text-lg font-black uppercase tracking-tight truncate">
            {activeVehicle.name}
          </div>
          <span className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-black ${tier.badgeClass}`}>
            CLASS {tier.label}
          </span>
        </div>

        <div className="mt-2 grid grid-cols-2 gap-1.5 text-xs">
          <div className="rounded-lg border border-slate-800 bg-slate-900/90 p-2">
            <div className="flex items-center justify-between text-[10px] font-bold text-slate-400">
              <span>TOP SPEED</span>
              <span className="font-mono text-cyan-300">{effectiveStats.displayMaxKmh} KM/H</span>
            </div>
            <div className="mt-1 h-1.5 rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-cyan-400 transition-all"
                style={{ width: `${Math.min(100, (effectiveStats.displayMaxKmh / 150) * 100)}%` }}
              />
            </div>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-900/90 p-2">
            <div className="flex items-center justify-between text-[10px] font-bold text-slate-400">
              <span>ACCEL / GRIP</span>
              <span className="font-mono text-emerald-300">
                {effectiveStats.acceleration.toFixed(0)} / {effectiveStats.handling.toFixed(2)}
              </span>
            </div>
            <div className="mt-1 h-1.5 rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-emerald-400 transition-all"
                style={{ width: `${Math.min(100, (effectiveStats.acceleration / 50) * 100)}%` }}
              />
            </div>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-900/90 p-2">
            <div className="flex items-center justify-between text-[10px] font-bold text-slate-400">
              <span>HULL / ARMOR</span>
              <span className="font-mono text-sky-300">
                {effectiveStats.maxHealth} / {effectiveStats.maxArmor}
              </span>
            </div>
            <div className="mt-1 h-1.5 rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-sky-400 transition-all"
                style={{ width: `${Math.min(100, (effectiveStats.maxArmor / 240) * 100)}%` }}
              />
            </div>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-900/90 p-2">
            <div className="flex items-center justify-between text-[10px] font-bold text-slate-400">
              <span>NITRO BOOST</span>
              <span className="font-mono text-amber-300">
                {Math.round(effectiveStats.nitroPower * 100)}%
              </span>
            </div>
            <div className="mt-1 h-1.5 rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-amber-400 transition-all"
                style={{ width: `${Math.min(100, ((effectiveStats.nitroPower - 1) / 0.5) * 100)}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Customization Category Tabs */}
      <div className="grid grid-cols-4 gap-1 rounded-xl border border-slate-800 bg-slate-900 p-1 text-xs font-bold shrink-0">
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
            }}
            className={`flex flex-col items-center gap-0.5 rounded-lg py-1.5 transition ${
              tab === id ? 'bg-cyan-500 text-slate-950 font-black' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        ))}
      </div>

      {/* Paint & Factory Editions */}
      {tab === 'paint' && (
        <div className="space-y-3">
          {activeVehicle.factoryVariants.length > 0 && (
            <div>
              <div className="text-[10px] font-bold tracking-wider text-slate-400 uppercase mb-1.5">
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
                      className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 text-left text-[11px] font-bold transition ${
                        isActiveTrim
                          ? 'border-cyan-400 bg-cyan-500/20 text-white'
                          : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      <span
                        className="h-3.5 w-3.5 shrink-0 rounded-full border border-white/40"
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
            <div className="flex items-center justify-between text-[10px] font-bold tracking-wider text-slate-400 uppercase mb-1.5">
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
                      ? 'border-white scale-110'
                      : 'border-slate-700 hover:scale-105'
                  }`}
                  style={{ backgroundColor: p.hex }}
                />
              ))}
            </div>
          </div>

          <div>
            <div className="text-[10px] font-bold tracking-wider text-slate-400 uppercase mb-1.5">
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
                  className={`rounded-lg py-1.5 text-[11px] font-bold uppercase tracking-wider transition ${
                    custom.finish === f.id
                      ? 'bg-cyan-500 text-slate-950 font-black'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="text-[10px] font-bold tracking-wider text-slate-400 uppercase mb-1.5">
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
                      : 'border-slate-700'
                  }`}
                  style={{ backgroundColor: ac }}
                />
              ))}
            </div>
          </div>

          <div>
            <div className="text-[10px] font-bold tracking-wider text-slate-400 uppercase mb-1.5">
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

      {/* Wheels & Rim Finish */}
      {tab === 'wheels' && (
        <div className="space-y-3">
          <div>
            <div className="text-[10px] font-bold tracking-wider text-slate-400 uppercase mb-1.5">
              Wheel Architecture
            </div>
            <div className="space-y-1.5">
              {WHEEL_OPTIONS.map((ws) => (
                <button
                  key={ws.id}
                  onClick={() => {
                    audioEngine.playUiClick();
                    updateCustomization(activeVehicle.id, { wheelStyle: ws.id });
                  }}
                  className={`w-full flex items-center justify-between rounded-lg border px-3 py-2 text-left transition ${
                    custom.wheelStyle === ws.id
                      ? 'border-cyan-400 bg-cyan-500/20 text-white'
                      : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-600'
                  }`}
                >
                  <div>
                    <div className="text-xs font-black uppercase">{ws.label}</div>
                    <div className="text-[10px] text-slate-400">{ws.sub}</div>
                  </div>
                  {custom.wheelStyle === ws.id && <Check className="h-4 w-4 text-cyan-300" />}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="text-[10px] font-bold tracking-wider text-slate-400 uppercase mb-1.5">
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
                      : 'border-slate-700'
                  }`}
                  style={{ backgroundColor: wc }}
                />
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Spoiler & Aero Kit */}
      {tab === 'spoiler' && (
        <div className="space-y-2">
          <div className="text-[10px] font-bold tracking-wider text-slate-400 uppercase mb-1">
            Rear Spoiler &amp; Aero Kit
          </div>
          {(
            [
              {
                id: 'gt_wing',
                label: 'Carbon GT Wing',
                desc: 'Dual-plane carbon wing + front splitter & rear diffuser',
              },
              {
                id: 'lip',
                label: 'Sport Trunk Lip',
                desc: 'Low-profile trunk lip + carbon aero kit',
              },
              {
                id: 'ducktail',
                label: 'Aero Ducktail',
                desc: 'Angled ducktail + lower carbon aero skirt',
              },
              {
                id: 'combat_rack',
                label: 'Armored Combat Rack',
                desc: 'Reinforced steel cargo & defense brace',
              },
              {
                id: 'none',
                label: 'Clean Stock Deck',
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
              className={`w-full rounded-xl border px-3 py-2 text-left transition ${
                custom.spoiler === sp.id
                  ? 'border-cyan-400 bg-cyan-500/20 text-white'
                  : 'border-slate-800 bg-slate-900 text-slate-200 hover:border-slate-600'
              }`}
            >
              <div className="flex items-center justify-between text-xs font-bold">
                <span>{sp.label}</span>
                {custom.spoiler === sp.id && <Check className="h-3.5 w-3.5 text-cyan-300" />}
              </div>
              <div className="mt-0.5 text-[10px] text-slate-400">{sp.desc}</div>
            </button>
          ))}
        </div>
      )}

      {/* Performance & Weapon Upgrades */}
      {tab === 'upgrades' && (
        <div className="space-y-2.5">
          {upgradeLabels.map((u) => {
            const level = custom.upgrades[u.key];
            const cost = u.costBase * (level + 1);
            const maxed = level >= 5;
            return (
              <div key={u.key} className="rounded-xl border border-slate-800 bg-slate-900 p-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold flex items-center gap-1.5">
                    {u.key === 'armor' && <Shield className="h-3.5 w-3.5 text-sky-400" />}
                    {u.label}
                  </span>
                  <span className="font-mono text-cyan-400 font-bold">LVL {level}/5</span>
                </div>
                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <div className="flex gap-1 flex-1">
                    {Array.from({ length: 5 }).map((_, i) => (
                      <div
                        key={i}
                        className={`h-2 flex-1 rounded-sm ${
                          i < level ? 'bg-cyan-400' : 'bg-slate-800'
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
                    className="rounded-lg bg-emerald-500 hover:bg-emerald-400 px-2.5 py-1 text-[11px] font-black text-slate-950 disabled:opacity-40 transition"
                  >
                    {maxed ? 'MAX' : `$${cost}`}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#1d2229] text-white select-none">
      {/* Top Header */}
      <header className="relative z-20 flex shrink-0 items-center justify-between border-b border-slate-800/90 bg-slate-950/95 px-4 sm:px-6 py-3 backdrop-blur-md">
        <button
          onClick={() => {
            audioEngine.playUiClick();
            exitGarageAndSync();
          }}
          className="flex items-center gap-2 rounded-xl bg-slate-900 border border-slate-700 px-3 sm:px-4 py-2 text-xs sm:text-sm font-bold hover:bg-slate-800 transition"
        >
          <ArrowLeft className="h-4 w-4 text-cyan-400" />
          <span className="hidden sm:inline">
            {garageReturnToPlaying ? 'Return to World' : 'Back to Menu'}
          </span>
          <span className="sm:hidden">Back</span>
        </button>

        <div className="text-center">
          <h1 className="text-base sm:text-xl font-black tracking-widest uppercase text-white">
            Custom Garage
          </h1>
          <p className="hidden sm:block text-[11px] text-cyan-400">
            Drag to Rotate • Scroll to Zoom • {VEHICLES.length} Vehicles
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              audioEngine.playUiClick();
              toggleWeapons();
            }}
            className={`rounded-xl border px-2.5 sm:px-3 py-2 text-xs font-black uppercase tracking-wider transition ${
              showWeapons
                ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-white'
            }`}
          >
            Weapons: {showWeapons ? 'ON' : 'OFF'}
          </button>
          <div className="rounded-xl bg-slate-900 border border-emerald-500/40 px-3 sm:px-4 py-2 font-mono text-xs sm:text-sm font-black text-emerald-400">
            ${credits.toLocaleString()}
          </div>
        </div>
      </header>

      {/* Main 3-Pane Workspace: Dedicated Center 3D Car Stage so Sidebars Never Clip the Car */}
      <div className="flex flex-1 min-h-0 flex-col md:flex-row overflow-hidden">
        {/* Desktop Left Sidebar: Vehicle Selector */}
        <aside className="hidden md:flex md:w-60 lg:w-64 shrink-0 flex-col border-r border-slate-800/90 bg-slate-950/92 p-3 min-h-0">
          {fleetSection}
        </aside>

        {/* Unobstructed Full-Car 3D Viewport */}
        <main className="relative h-[40vh] min-h-[230px] md:h-full md:flex-1 min-w-0 bg-[#1d2229]">
          <ShowcaseCanvas
            interactive
            cameraPreset={cameraPreset}
            presetNonce={presetNonce}
            autoRotate={autoRotate}
          />

          {/* Minimal Top-Center Full-Car Camera Controls (Zero Overlap with Tires/Bumpers) */}
          <div className="pointer-events-auto absolute top-2.5 left-1/2 -translate-x-1/2 z-10 flex items-center gap-1 rounded-xl border border-white/12 bg-slate-950/75 px-2.5 py-1.5 backdrop-blur-md shadow-lg whitespace-nowrap">
            <Camera className="h-3.5 w-3.5 text-cyan-400 mr-0.5 hidden sm:block" />
            {(
              [
                { id: 'hero', label: '3/4' },
                { id: 'front', label: 'Front' },
                { id: 'side', label: 'Side' },
                { id: 'rear', label: 'Rear' },
              ] as Array<{ id: ShowroomCameraPreset; label: string }>
            ).map((cam) => (
              <button
                key={cam.id}
                onClick={() => {
                  audioEngine.playUiClick();
                  setCameraPreset(cam.id);
                  setPresetNonce((n) => n + 1);
                  if (cam.id !== 'hero') setAutoRotate(false);
                }}
                className={`rounded-lg px-2 py-1 text-[10px] font-bold uppercase tracking-wider transition ${
                  cameraPreset === cam.id
                    ? 'bg-cyan-500 text-slate-950 font-black'
                    : 'bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                {cam.label}
              </button>
            ))}
            <span className="mx-0.5 h-3.5 w-px bg-white/15" />
            <button
              onClick={() => {
                audioEngine.playUiClick();
                setAutoRotate((r) => !r);
              }}
              className={`flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-bold uppercase tracking-wider transition ${
                autoRotate
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                  : 'bg-white/5 text-slate-400 hover:text-white'
              }`}
            >
              <RotateCw
                className={`h-3 w-3 ${autoRotate ? 'animate-spin' : ''}`}
                style={{ animationDuration: '4s' }}
              />
              Spin
            </button>
          </div>
        </main>

        {/* Desktop Right Sidebar: Stats & Customization */}
        <aside className="hidden md:flex md:w-72 lg:w-80 shrink-0 flex-col border-l border-slate-800/90 bg-slate-950/92 p-3.5 min-h-0">
          {customSection}
        </aside>

        {/* Mobile/Small Screen Drawer Below Unobstructed 3D Car View */}
        <section className="flex flex-1 min-h-0 flex-col border-t border-slate-800 bg-slate-950/95 p-3 md:hidden">
          <div className="mb-2.5 grid grid-cols-2 gap-1.5 rounded-xl border border-slate-800 bg-slate-900 p-1 shrink-0">
            <button
              onClick={() => {
                audioEngine.playUiClick();
                setMobileSection('fleet');
              }}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-black uppercase ${
                mobileSection === 'fleet' ? 'bg-cyan-500 text-slate-950' : 'text-slate-400'
              }`}
            >
              <Car className="h-3.5 w-3.5" />
              Vehicles ({VEHICLES.length})
            </button>
            <button
              onClick={() => {
                audioEngine.playUiClick();
                setMobileSection('custom');
              }}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-black uppercase ${
                mobileSection === 'custom' ? 'bg-cyan-500 text-slate-950' : 'text-slate-400'
              }`}
            >
              <Wrench className="h-3.5 w-3.5" />
              Customize
            </button>
          </div>
          <div className="flex-1 min-h-0">{mobileSection === 'fleet' ? fleetSection : customSection}</div>
        </section>
      </div>
    </div>
  );
}
