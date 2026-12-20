'use client';

import { useState } from 'react';
import { ArrowLeft, Check, Lock, Wrench, Palette, Disc, Wind } from 'lucide-react';
import {
  PAINT_PALETTE,
  VEHICLES,
  computeEffectiveStats,
  type SpoilerStyle,
  type VehicleCategory,
  type VehicleCustomization,
  type WheelStyle,
} from '../vehicles/catalog';
import { useGameStore } from '../engine/store';
import ShowcaseCanvas from '../components/ShowcaseCanvas';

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
  const activeVehicle = VEHICLES.find((v) => v.id === selectedVehicleId) ?? VEHICLES[0];
  const filteredVehicles =
    categoryFilter === 'all' ? VEHICLES : VEHICLES.filter((v) => v.category === categoryFilter);
  const custom = customizations[activeVehicle.id];
  const effectiveStats = computeEffectiveStats(activeVehicle, custom);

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

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-slate-950 text-white">
      {/* Interactive 3D Car Showcase */}
      <div className="absolute inset-0">
        <ShowcaseCanvas interactive />
      </div>

      {/* Top Header */}
      <div className="relative z-10 flex items-center justify-between px-6 py-4 bg-gradient-to-b from-slate-950/90 to-transparent">
        <button
          onClick={() => (garageReturnToPlaying ? exitGarage() : setScreen('menu'))}
          className="flex items-center gap-2 rounded-xl bg-slate-900/90 border border-slate-700 px-4 py-2 text-sm font-bold hover:bg-slate-800"
        >
          <ArrowLeft className="h-4 w-4 text-cyan-400" />{' '}
          {garageReturnToPlaying ? 'Return to World' : 'Back to Menu'}
        </button>

        <div className="text-center">
          <h1 className="text-xl font-black tracking-widest uppercase text-white">
            Custom Garage
          </h1>
          <p className="text-xs text-cyan-400">Drag to rotate • Scroll to zoom</p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={toggleWeapons}
            className={`rounded-xl border px-3 py-2 text-xs font-black uppercase tracking-wider transition ${
              showWeapons
                ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                : 'bg-slate-900/90 border-slate-700 text-slate-400'
            }`}
          >
            Weapons: {showWeapons ? 'ON' : 'OFF'}
          </button>
          <div className="rounded-xl bg-slate-900/90 border border-emerald-500/40 px-4 py-2 font-mono text-sm font-black text-emerald-400">
            ${credits.toLocaleString()}
          </div>
        </div>
      </div>

      {/* Left: Vehicle Selector List */}
      <div className="relative z-10 flex h-[calc(100vh-80px)] justify-between px-6 pb-6 pointer-events-none">
        <div className="pointer-events-auto w-72 sm:w-80 flex flex-col gap-2 pr-1">
          <div className="flex flex-wrap gap-1 rounded-xl border border-slate-800 bg-slate-950/90 p-1.5 backdrop-blur-md">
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
                onClick={() => setCategoryFilter(cat)}
                className={`rounded-lg px-2 py-1 text-[10px] font-black uppercase tracking-wider transition ${
                  categoryFilter === cat
                    ? 'bg-cyan-500 text-slate-950'
                    : 'bg-slate-900 text-slate-400 hover:text-white'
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
              return (
                <button
                  key={v.id}
                  onClick={() => {
                    if (owned) selectVehicle(v.id);
                    else unlockVehicle(v.id, v.price);
                  }}
                  className={`rounded-xl border p-3 text-left transition backdrop-blur-md ${
                    selected
                      ? 'bg-cyan-500/20 border-cyan-400 shadow-lg'
                      : 'bg-slate-900/80 border-slate-800 hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-400">
                      {v.category}
                    </span>
                    {owned ? (
                      selected && <Check className="h-4 w-4 text-cyan-300" />
                    ) : (
                      <span className="flex items-center gap-1 text-xs font-bold text-amber-400">
                        <Lock className="h-3 w-3" /> ${v.price.toLocaleString()}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 font-black text-sm">{v.name}</div>
                  <div className="mt-1 text-[11px] text-slate-400 line-clamp-2">{v.tagline}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Stats + Customization & Upgrades */}
        <div className="pointer-events-auto w-88 flex flex-col gap-3 rounded-2xl bg-slate-950/88 backdrop-blur-lg border border-slate-800 p-4 overflow-y-auto">
          <div>
            <div className="text-lg font-black">{activeVehicle.name}</div>
            <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-lg bg-slate-900 p-2">
                <span className="text-slate-400 block text-[10px]">TOP SPEED</span>
                <span className="font-mono font-black text-cyan-300">
                  {effectiveStats.displayMaxKmh} KM/H
                </span>
              </div>
              <div className="rounded-lg bg-slate-900 p-2">
                <span className="text-slate-400 block text-[10px]">ACCEL / GRIP</span>
                <span className="font-mono font-black text-emerald-300">
                  {effectiveStats.acceleration.toFixed(1)} / {effectiveStats.handling.toFixed(2)}
                </span>
              </div>
              <div className="rounded-lg bg-slate-900 p-2">
                <span className="text-slate-400 block text-[10px]">HULL / ARMOR</span>
                <span className="font-mono font-black text-sky-300">
                  {effectiveStats.maxHealth} / {effectiveStats.maxArmor}
                </span>
              </div>
              <div className="rounded-lg bg-slate-900 p-2">
                <span className="text-slate-400 block text-[10px]">NITRO BOOST</span>
                <span className="font-mono font-black text-amber-300">
                  {Math.round(effectiveStats.nitroPower * 100)}%
                </span>
              </div>
            </div>
          </div>

          {/* Tabs */}
          <div className="grid grid-cols-4 gap-1 rounded-xl bg-slate-900 p-1 text-xs font-bold">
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
                onClick={() => setTab(id)}
                className={`flex flex-col items-center gap-0.5 rounded-lg py-1.5 transition ${
                  tab === id ? 'bg-cyan-500 text-slate-950' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>

          {/* Paint Tab */}
          {tab === 'paint' && (
            <div className="space-y-3">
              {activeVehicle.factoryVariants.length > 0 && (
                <div>
                  <div className="text-[11px] font-bold text-slate-400 uppercase mb-1.5">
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
                          onClick={() =>
                            updateCustomization(activeVehicle.id, {
                              factoryGlbPath: fv.glbPath,
                              paintColor: fv.paintColor,
                              accentColor: fv.accentColor,
                              ...(fv.wheelColor ? { wheelColor: fv.wheelColor } : {}),
                            })
                          }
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
                <div className="text-[11px] font-bold text-slate-400 uppercase mb-1.5">
                  Body Paint
                </div>
                <div className="grid grid-cols-5 gap-2">
                  {PAINT_PALETTE.map((p) => (
                    <button
                      key={p.hex}
                      title={p.name}
                      onClick={() => updateCustomization(activeVehicle.id, { paintColor: p.hex })}
                      className={`h-8 rounded-lg border-2 transition ${
                        custom.paintColor === p.hex ? 'border-white scale-105' : 'border-slate-700'
                      }`}
                      style={{ backgroundColor: p.hex }}
                    />
                  ))}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-bold text-slate-400 uppercase mb-1.5">
                  Finish Type
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {(['metallic', 'gloss', 'matte', 'chrome'] as const).map((f) => (
                    <button
                      key={f}
                      onClick={() => updateCustomization(activeVehicle.id, { finish: f })}
                      className={`rounded-lg py-1.5 text-xs font-bold uppercase ${
                        custom.finish === f
                          ? 'bg-cyan-500 text-slate-950'
                          : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-bold text-slate-400 uppercase mb-1.5">
                  Underglow Neon
                </div>
                <div className="flex gap-2">
                  {['#06b6d4', '#e11d48', '#10b981', '#eab308', '#a855f7'].map((n) => (
                    <button
                      key={n}
                      onClick={() => updateCustomization(activeVehicle.id, { neonColor: n })}
                      className={`h-7 flex-1 rounded-md border-2 ${
                        custom.neonColor === n ? 'border-white' : 'border-transparent'
                      }`}
                      style={{ backgroundColor: n }}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Wheels Tab */}
          {tab === 'wheels' && (
            <div className="space-y-3">
              <div>
                <div className="text-[11px] font-bold text-slate-400 uppercase mb-1.5">
                  Wheel Style
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {(['sport', 'deep_dish', 'offroad', 'aero', 'armored'] as WheelStyle[]).map((ws) => (
                    <button
                      key={ws}
                      onClick={() => updateCustomization(activeVehicle.id, { wheelStyle: ws })}
                      className={`rounded-lg py-2 px-3 text-xs font-bold uppercase ${
                        custom.wheelStyle === ws
                          ? 'bg-cyan-500 text-slate-950'
                          : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {ws.replace('_', ' ')}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-bold text-slate-400 uppercase mb-1.5">
                  Rim Finish
                </div>
                <div className="flex gap-2">
                  {['#d4d4d8', '#18181b', '#eab308', '#dc2626', '#38bdf8'].map((wc) => (
                    <button
                      key={wc}
                      onClick={() => updateCustomization(activeVehicle.id, { wheelColor: wc })}
                      className={`h-8 flex-1 rounded-lg border-2 ${
                        custom.wheelColor === wc ? 'border-white' : 'border-slate-700'
                      }`}
                      style={{ backgroundColor: wc }}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Spoiler Tab */}
          {tab === 'spoiler' && (
            <div className="space-y-2">
              <div className="text-[11px] font-bold text-slate-400 uppercase mb-1">
                Rear Spoiler &amp; Aero Kit
              </div>
              {(
                [
                  { id: 'gt_wing', label: 'Carbon GT Wing' },
                  { id: 'lip', label: 'Sport Trunk Lip' },
                  { id: 'ducktail', label: 'Aero Ducktail' },
                  { id: 'combat_rack', label: 'Armored Combat Rack' },
                  { id: 'none', label: 'Clean Stock Deck' },
                ] as Array<{ id: SpoilerStyle; label: string }>
              ).map((sp) => (
                <button
                  key={sp.id}
                  onClick={() => updateCustomization(activeVehicle.id, { spoiler: sp.id })}
                  className={`w-full rounded-xl px-3 py-2.5 text-left text-xs font-bold ${
                    custom.spoiler === sp.id
                      ? 'bg-cyan-500 text-slate-950'
                      : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                  }`}
                >
                  {sp.label}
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
                  <div key={u.key} className="rounded-xl bg-slate-900 p-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold">{u.label}</span>
                      <span className="font-mono text-cyan-400">LVL {level}/5</span>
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
                        onClick={() => upgradeVehicleStat(activeVehicle.id, u.key, cost)}
                        className="rounded-lg bg-emerald-500 px-2.5 py-1 text-[11px] font-black text-slate-950 disabled:opacity-40"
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
      </div>
    </div>
  );
}
