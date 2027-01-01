'use client';

import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, RotateCcw, RotateCw } from 'lucide-react';
import dynamic from 'next/dynamic';
import {
  PAINT_PALETTE,
  VEHICLES,
  computeEffectiveStats,
  getVehicleById,
  type SpoilerStyle,
  type VehicleCustomization,
  type VehicleFinish,
  type WheelStyle,
} from '../vehicles/catalog';
import { useGameStore } from '../engine/store';
import { pushVehicleCustomizationToCloud } from '../engine/cloudSync';
import { audioEngine } from '../engine/audio';
import { GameLogo } from './GameLogo';

const Studio = dynamic(() => import('../components/Studio'), { ssr: false });
const wheels: Record<WheelStyle, string> = {
  sport: 'Sport Y-spoke',
  deep_dish: 'Deep dish',
  offroad: 'Off-road',
  aero: 'Turbofan',
  armored: 'Armored',
};
const aero: Record<SpoilerStyle, string> = {
  none: 'Factory',
  lip: 'Lip',
  gt_wing: 'GT wing',
  ducktail: 'Ducktail',
  combat_rack: 'Combat rack',
};
const finishes: VehicleFinish[] = ['metallic', 'gloss', 'matte', 'chrome', 'iridescent', 'carbon'];
const tools = ['Collection', 'Paint', 'Wheels', 'Aero', 'Upgrades'] as const;
type Tool = (typeof tools)[number];
type Part = keyof VehicleCustomization['upgrades'];
const parts: Record<Part, [string, number]> = {
  engine: ['Engine', 750],
  handling: ['Handling', 600],
  brakes: ['Brakes', 500],
  nitro: ['Nitrous', 680],
  armor: ['Armor', 720],
  weapons: ['Weapons', 850],
};
const colors = [
  ...PAINT_PALETTE,
  { name: 'Polished silver', hex: '#e4e4e7' },
  { name: 'Brass', hex: '#c89628' },
];
const colorName = (hex: string) => colors.find((c) => c.hex === hex)?.name ?? hex;

export function GaragePanel() {
  const carId = useGameStore((s) => s.selectedVehicleId);
  const fitted = useGameStore((s) => s.customizations[carId]);
  const credits = useGameStore((s) => s.credits);
  const unlocked = useGameStore((s) => s.unlockedVehicles);
  const roadside = useGameStore((s) => s.garageReturnToPlaying);
  const store = useGameStore.getState;
  const [tool, setTool] = useState<Tool>('Collection');
  const [preview, setPreview] = useState<Partial<VehicleCustomization>>({});
  const [part, setPart] = useState<Part>('engine');
  const [paint, setPaint] = useState<'paintColor' | 'accentColor' | 'neonColor'>('paintColor');
  const [rotate, setRotate] = useState(0);
  const [category, setCategory] = useState('All');
  const [locked, setLocked] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const car = getVehicleById(locked ?? carId);
  const fleet = VEHICLES.filter((v) => category === 'All' || v.category === category);
  const editing = Object.keys(preview).some(
    (k) => preview[k as keyof VehicleCustomization] !== fitted[k as keyof VehicleCustomization],
  );
  const custom = locked ? store().customizations[locked] : { ...fitted, ...preview };
  const stats = computeEffectiveStats(car, custom);
  const level = custom.upgrades[part];
  const cost = locked ? car.price : parts[part][1] * (level + 1);
  const upgraded = computeEffectiveStats(car, {
    ...custom,
    upgrades: { ...custom.upgrades, [part]: level + 1 },
  });
  const values: Record<Part, [string, string, string]> = {
    engine: ['Acceleration', stats.acceleration.toFixed(1), upgraded.acceleration.toFixed(1)],
    handling: ['Grip', stats.handling.toFixed(2), upgraded.handling.toFixed(2)],
    brakes: ['Braking', stats.braking.toFixed(1), upgraded.braking.toFixed(1)],
    nitro: ['Capacity', stats.nitroCapacity.toFixed(0), upgraded.nitroCapacity.toFixed(0)],
    armor: ['Protection', String(stats.maxArmor), String(upgraded.maxArmor)],
    weapons: ['Damage', '+' + level * 14 + '%', '+' + (level + 1) * 14 + '%'],
  };
  const [metric, now, next] = values[part];
  const isUpgrade = tool === 'Upgrades';
  const buying = Boolean(locked) || isUpgrade;
  const maxed = isUpgrade && level >= 5;
  const view =
    tool === 'Wheels' && car.category !== 'bike' ? 'wheels' : tool === 'Aero' ? 'rear' : 'body';
  const swatch = tool === 'Wheels' ? 'wheelColor' : paint;

  function open(nextTool: Tool) {
    setNotice('');
    setPreview({});
    setLocked(null);
    setRotate(0);
    setTool(nextTool);
  }
  function back() {
    if (editing || locked) {
      open(tool);
      return;
    }
    if (tool !== 'Collection') {
      open('Collection');
      return;
    }
    store().exitGarage();
  }
  function cycle(dir: number) {
    const index = fleet.findIndex((v) => v.id === car.id);
    const id = fleet[(index + dir + fleet.length) % fleet.length].id;
    choose(id);
  }
  function choose(id: string) {
    setNotice('');
    setRotate(0);
    if (!unlocked.includes(id)) {
      setLocked(id);
      return;
    }
    setLocked(null);
    store().selectVehicle(id);
  }
  function apply() {
    if (locked) {
      if (store().unlockVehicle(locked, cost)) {
        setLocked(null);
        setNotice('Added to collection');
      }
      return;
    }
    if (isUpgrade) {
      if (!store().upgradeVehicleStat(car.id, part, cost)) return;
      setNotice(parts[part][0] + ' fitted · Level ' + (level + 1));
    } else {
      store().updateCustomization(car.id, preview);
      setPreview({});
      setNotice('Changes fitted');
    }
    void pushVehicleCustomizationToCloud(car.id, store().customizations[car.id]);
    audioEngine.playUiClick();
  }
  function patch(change: Partial<VehicleCustomization>) {
    setNotice('');
    setPreview((prev) => ({ ...prev, ...change }));
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.repeat || e.target instanceof HTMLSelectElement) return;
      if (e.code === 'Escape') back();
      if (tool === 'Collection' && ['ArrowLeft', 'ArrowRight'].includes(e.code))
        cycle(e.code === 'ArrowLeft' ? -1 : 1);
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  return (
    <section className="workshop">
      <header>
        <GameLogo />
        <span className="ed-label">Garage</span>
        <span>{credits.toLocaleString('en-US')} CR</span>
      </header>
      <div className="workshop-body">
        <div className="bay">
          <div className="bay-heading">
            <span className="ed-label">{car.category}</span>
            <h1>{car.name}</h1>
          </div>
          <div className="bay-car">
            <Studio
              draft={custom}
              view={view}
              rotation={rotate}
              lights={tool === 'Paint' && paint === 'neonColor'}
              weapons={isUpgrade && part === 'weapons'}
            />
          </div>
          {view !== 'wheels' && (
            <div className="bay-rotate">
              <button aria-label="Rotate left" onClick={() => setRotate((r) => r - 0.52)}>
                <RotateCcw size={18} />
              </button>
              <button onClick={() => setRotate(0)}>Reset view</button>
              <button aria-label="Rotate right" onClick={() => setRotate((r) => r + 0.52)}>
                <RotateCw size={18} />
              </button>
            </div>
          )}
        </div>
        <div className="workbench">
          <div className="tool-list">
            {tools.map((t) => (
              <button
                key={t}
                aria-pressed={tool === t}
                onClick={() => {
                  if (tool !== t) open(t);
                }}
              >
                {t}
              </button>
            ))}
          </div>
          <div key={tool} className="tool-content">
            {tool === 'Collection' && (
              <>
                <div className="tool-line">
                  <label htmlFor="category">{fleet.length} vehicles</label>
                  <select id="category" value={category} onChange={(e) => setCategory(e.target.value)}>
                    {['All', ...new Set(VEHICLES.map((v) => v.category))].map((cat) => (
                      <option key={cat}>{cat}</option>
                    ))}
                  </select>
                </div>
                <div className="fleet-list">
                  {fleet.map((v) => (
                    <button key={v.id} aria-pressed={car.id === v.id} onClick={() => choose(v.id)}>
                      {v.name}
                      {!unlocked.includes(v.id) ? (
                        <span>{v.price} CR</span>
                      ) : carId === v.id ? (
                        <Check size={17} />
                      ) : null}
                    </button>
                  ))}
                </div>
              </>
            )}
            {tool === 'Paint' && (
              <>
                <div className="tool-line">
                  <label htmlFor="factory">Factory paint</label>
                  <select
                    id="factory"
                    value={
                      car.factoryVariants.find(
                        (v) => v.glbPath === custom.factoryGlbPath && v.paintColor === custom.paintColor,
                      )?.id ?? ''
                    }
                    onChange={(e) => {
                      const v = car.factoryVariants.find((x) => x.id === e.target.value);
                      if (v)
                        patch({
                          factoryGlbPath: v.glbPath,
                          paintColor: v.paintColor,
                          accentColor: v.accentColor,
                          wheelColor: v.wheelColor ?? fitted.wheelColor,
                        });
                      setPaint('paintColor');
                    }}
                  >
                    <option value="" disabled>
                      Custom
                    </option>
                    {car.factoryVariants.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="choice-row">
                  {(['paintColor', 'accentColor', 'neonColor'] as const).map((k, i) => (
                    <button key={k} aria-pressed={paint === k} onClick={() => setPaint(k)}>
                      {['Body', 'Trim', 'Underglow'][i]}
                    </button>
                  ))}
                </div>
              </>
            )}
            {tool === 'Wheels' && car.category === 'bike' && <p>This bike uses its factory wheels.</p>}
            {tool === 'Wheels' && car.category !== 'bike' && (
              <div className="choice-row">
                {(Object.keys(wheels) as WheelStyle[]).map((k) => (
                  <button
                    key={k}
                    aria-pressed={custom.wheelStyle === k}
                    onClick={() => patch({ wheelStyle: k })}
                  >
                    {wheels[k]}
                  </button>
                ))}
              </div>
            )}
            {(tool === 'Paint' || (tool === 'Wheels' && car.category !== 'bike')) && (
              <>
                <h2>{colorName(custom[swatch])}</h2>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                  Handling
                  {(['grip', 'balanced', 'drift'] as const).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      aria-pressed={(custom.handlingPreset ?? 'balanced') === preset}
                      onClick={() => patch({ handlingPreset: preset })}
                      style={{ textTransform: 'capitalize', fontWeight: (custom.handlingPreset ?? 'balanced') === preset ? 800 : 400, textDecoration: (custom.handlingPreset ?? 'balanced') === preset ? 'underline' : 'none' }}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                  Custom colour
                  <input
                    type="color"
                    value={custom[swatch]}
                    onChange={(e) => patch({ [swatch]: e.target.value })}
                  />
                </label>
                <div className="swatches">
                  {colors.map((c) => (
                    <button
                      key={c.hex}
                      aria-label={c.name}
                      title={c.name}
                      style={{ background: c.hex }}
                      aria-pressed={custom[swatch] === c.hex}
                      onClick={() => patch({ [swatch]: c.hex })}
                    />
                  ))}
                </div>
                {tool === 'Paint' && (
                  <>
                    <h2>Finish</h2>
                    <div className="choice-row">
                      {finishes.map((f) => (
                        <button
                          key={f}
                          aria-pressed={custom.finish === f}
                          onClick={() => patch({ finish: f })}
                        >
                          {f}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </>
            )}
            {tool === 'Aero' &&
              (car.category === 'bike' || car.id.startsWith('atv-') || car.cockpitAnchor?.openTop ? (
                <p>This vehicle has a fixed body.</p>
              ) : (
                <div className="fleet-list">
                  {(Object.keys(aero) as SpoilerStyle[]).map((k) => (
                    <button
                      key={k}
                      aria-pressed={custom.spoiler === k}
                      onClick={() => patch({ spoiler: k })}
                    >
                      {aero[k]}
                    </button>
                  ))}
                </div>
              ))}
            {isUpgrade && (
              <>
                <div className="choice-row">
                  {(Object.keys(parts) as Part[]).map((k) => (
                    <button
                      key={k}
                      aria-pressed={part === k}
                      onClick={() => {
                        setPart(k);
                        setNotice('');
                      }}
                    >
                      {parts[k][0]}
                    </button>
                  ))}
                </div>
                <h2>
                  {parts[part][0]} · Level {level} / 5
                </h2>
                <p>
                  {metric}{' '}
                  <strong>
                    {now}
                    {!maxed && ' → ' + next}
                  </strong>
                </p>
                {part === 'armor' && (
                  <p>
                    Health{' '}
                    <strong>
                      {stats.maxHealth}
                      {!maxed && ' → ' + upgraded.maxHealth}
                    </strong>
                  </p>
                )}
              </>
            )}
          </div>
          <div className="fitted" role="status">
            {notice ||
              (locked
                ? 'Preview only'
                : editing
                  ? 'Preview · Unsaved'
                  : isUpgrade && !maxed
                    ? 'Upgrade preview'
                    : 'Fitted')}
          </div>
        </div>
      </div>
      <footer>
        <button onClick={back}>
          {editing || locked
            ? 'Cancel preview'
            : tool !== 'Collection'
              ? 'Back'
              : roadside
                ? 'Resume drive'
                : 'Back'}
        </button>
        {tool === 'Collection' && !locked ? (
          <div className="ed-switch">
            <button aria-label="Previous vehicle" onClick={() => cycle(-1)}>
              <ArrowLeft />
            </button>
            <button className="ed-primary" onClick={back}>
              {roadside ? 'Resume' : 'Select'}
            </button>
            <button aria-label="Next vehicle" onClick={() => cycle(1)}>
              <ArrowRight />
            </button>
          </div>
        ) : (
          <button
            className="ed-primary"
            disabled={buying ? maxed || credits < cost : !editing}
            onClick={apply}
          >
            {buying
              ? maxed
                ? 'Max level'
                : credits < cost
                  ? 'Need ' + (cost - credits) + ' CR'
                  : (locked ? 'Buy' : 'Upgrade') + ' · ' + cost + ' CR'
              : 'Fit changes'}
          </button>
        )}
      </footer>
    </section>
  );
}
