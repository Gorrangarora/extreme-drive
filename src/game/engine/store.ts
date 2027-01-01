import { resume } from './resume';
import { liveTelemetry } from './telemetry';
import { sanitizeSave } from './saveSanitize';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import {
  generatePairCode,
  type ControllerTransportKind,
} from '../controller/controllerProtocol';
import {
  VEHICLES,
  type VehicleCustomization,
  createDefaultCustomization,
  computeEffectiveStats,
} from '../vehicles/catalog';
import type { CombatVariant } from '../combat/arenas';

import { resetTelemetry } from './telemetry';
import { getTrackById } from '../racing/tracks';

type MenuPage = 'home' | 'driver' | 'drive' | 'racing' | 'arena';

export type GameScreen =
  | 'menu'
  | 'loading'
  | 'playing'
  | 'garage'
  | 'multiplayer'
  | 'leaderboards'
  | 'profile'
  | 'settings';

export type GameMode = 'open_world' | 'racing' | 'combat';
export type GraphicsQuality = 'LOW' | 'MEDIUM' | 'HIGH' | 'ULTRA';
export type WeatherMode = 'clear' | 'rain' | 'snow' | 'fog';
export type WeaponSlot = 'mg' | 'missile' | 'mine';
export type CameraStyle = 'chase' | 'far' | 'hood' | 'bumper' | 'cockpit' | 'side';
export type RadioStation = 'off' | 'synthwave' | 'apex_bass' | 'chill';
export type PhotoFilter = 'natural' | 'noir' | 'cyber' | 'golden';

export function getColorFilterCss(filter: PhotoFilter): string {
  switch (filter) {
    case 'golden':
      return 'sepia(0.32) saturate(1.36) brightness(1.04) contrast(1.03)';
    case 'noir':
      return 'grayscale(1) contrast(1.2)';
    case 'cyber':
      return 'saturate(1.6) hue-rotate(15deg) contrast(1.1)';
    default:
      return 'none';
  }
}
export type TouchControlMode = 'buttons' | 'wheel' | 'tilt';

export interface KeybindMap {
  accelerate: string;
  brake: string;
  steerLeft: string;
  steerRight: string;
  handbrake: string;
  nitro: string;
  fire: string;
  horn: string;
  camera: string;
  headlights: string;
  weapons: string;
}

export const DEFAULT_KEYBINDS: KeybindMap = {
  accelerate: 'KeyW',
  brake: 'KeyS',
  steerLeft: 'KeyA',
  steerRight: 'KeyD',
  handbrake: 'Space',
  nitro: 'ShiftLeft',
  fire: 'KeyF',
  horn: 'KeyB',
  camera: 'KeyC',
  headlights: 'KeyH',
  weapons: 'KeyV',
};

export interface GraphicsPresetConfig {
  dpr: [number, number];
  shadows: boolean;
  shadowMapSize: number;
  chunkViewRadius: number; // in chunks (300m each)
  trafficCount: number;
  particleScale: number;
  postProcessing: boolean;
  bloom: boolean;
  farClip: number;
}

export const GRAPHICS_PRESETS: Record<GraphicsQuality, GraphicsPresetConfig> = {
  LOW: {
    dpr: [0.7, 0.9],
    shadows: false,
    shadowMapSize: 512,
    chunkViewRadius: 1,
    trafficCount: 10,
    particleScale: 0.2,
    postProcessing: false,
    bloom: false,
    farClip: 680,
  },
  MEDIUM: {
    dpr: [0.85, 1.0],
    shadows: false,
    shadowMapSize: 512,
    chunkViewRadius: 2,
    trafficCount: 14,
    particleScale: 0.45,
    postProcessing: false,
    bloom: false,
    farClip: 860,
  },
  HIGH: {
    dpr: [0.82, 1],
    shadows: true,
    shadowMapSize: 1024,
    chunkViewRadius: 2,
    trafficCount: 14,
    particleScale: 0.55,
    postProcessing: false,
    bloom: false,
    farClip: 720,
  },
  ULTRA: {
    dpr: [0.85, 1.25],
    shadows: true,
    shadowMapSize: 2048,
    chunkViewRadius: 3,
    trafficCount: 28,
    particleScale: 1.0,
    postProcessing: true,
    bloom: true,
    farClip: 1350,
  },
};

export interface KillFeedItem {
  id: string;
  text: string;
  timestamp: number;
  accent: 'red' | 'cyan' | 'amber' | 'emerald';
}

export interface RaceResultEntry {
  id: string;
  name: string;
  position: number;
  timeMs: number;
  isPlayer: boolean;
  vehicleId: string;
  rewardCredits: number;
}

export interface CombatResultEntry {
  id: string;
  name: string;
  kills: number;
  deaths: number;
  damageDealt: number;
  score: number;
  team?: 'red' | 'blue';
  isPlayer: boolean;
}

export interface AuthUserSummary {
  id: string;
  email?: string;
  username: string;
  isGuest: boolean;
}

interface GameStoreState {
  // Navigation
  screen: GameScreen;
  menuPage: MenuPage;
  setMenuPage: (page: MenuPage) => void;
  runId: number;
  freeWeather: WeatherMode;
  mode: GameMode;
  paused: boolean;
  garageReturnToPlaying: boolean;
  loadingProgress: number;
  loadingLabel: string;

  // Settings & Vehicle Controls
  graphicsQuality: GraphicsQuality;
  preferredQuality: GraphicsQuality | null;
  cameraStyle: CameraStyle;
  showMirrors: boolean;
  showWeapons: boolean;
  headlightsMode: 'auto' | 'on' | 'off';
  steeringSensitivity: number;
  masterVolume: number;
  engineVolume: number;
  sfxVolume: number;
  radioVolume: number;
  radioStation: RadioStation;
  muted: boolean;
  keybinds: KeybindMap;
  photoMode: boolean;
  photoFilter: PhotoFilter;
  touchControlMode: TouchControlMode;

  // Environment
  timeOfDay: number;
  autoDayNight: boolean;
  reducedMotion: boolean;
  weather: WeatherMode;
  autoWeather: boolean;

  // Player Profile & Garage
  user: AuthUserSummary;
  credits: number;
  xp: number;
  selectedVehicleId: string;
  unlockedVehicles: string[];
  customizations: Record<string, VehicleCustomization>;

  // Combat & Vehicle Status
  health: number;
  maxHealth: number;
  armor: number;
  maxArmor: number;
  activeWeapon: WeaponSlot;
  mgAmmo: number;
  missileAmmo: number;
  mineAmmo: number;
  wantedLevel: number; // 0..5
  wantedEvadePct: number; // 0..100 cooldown when outrunning police
  kills: number;
  deaths: number;
  killFeed: KillFeedItem[];

  // Racing Mode State
  selectedTrackId: string;
  isMultiplayerRace: boolean;
  raceStatus: 'idle' | 'lobby' | 'countdown' | 'racing' | 'finished';
  raceCountdown: number;
  raceLap: number;
  raceTotalLaps: number;
  raceCheckpoint: number;
  raceTotalCheckpoints: number;
  racePosition: number;
  raceTotalRacers: number;
  raceElapsedMs: number;
  raceDistanceRemainingM: number;
  raceLastSplitDeltaMs: number | null;
  bestLapMsByTrack: Record<string, number>;
  raceResults: RaceResultEntry[];

  // Combat Arena Mode State
  selectedArenaId: string;
  combatVariant: CombatVariant;
  isMultiplayerCombat: boolean;
  combatStatus: 'idle' | 'lobby' | 'countdown' | 'active' | 'finished';
  combatTimeRemainingSec: number;
  combatScore: number;
  combatAliveCount: number;
  combatResults: CombatResultEntry[];
  respawnTimerSec: number;

  // Multiplayer Connection Info
  multiplayerRoomId: string | null;
  multiplayerRoomCode: string | null;
  multiplayerConnected: boolean;
  multiplayerError: string | null;
  multiplayerPlayerCount: number;

  // Mobile Phone Emulator Controller Pairing
  controllerModalOpen: boolean;
  controllerCode: string;
  controllerConnected: boolean;
  controllerTransport: ControllerTransportKind;
  controllerPingMs: number;

  // Actions
  setScreen: (screen: GameScreen) => void;
  setPaused: (paused: boolean) => void;
  setLoading: (progress: number, label: string) => void;
  startMode: (
    mode: GameMode,
    options?: {
      trackId?: string;
      arenaId?: string;
      combatVariant?: CombatVariant;
      multiplayer?: boolean;
      roomId?: string;
      roomCode?: string;
    }
  ) => void;

  setGraphicsQuality: (q: GraphicsQuality) => void;
  cycleCameraStyle: () => void;
  setCameraStyle: (style: CameraStyle) => void;
  toggleMirrors: () => void;
  toggleWeapons: () => void;
  toggleHeadlights: () => void;
  openInWorldGarage: () => void;
  exitGarage: () => void;
  setAudioSettings: (patch: Partial<{ masterVolume: number; engineVolume: number; sfxVolume: number; radioVolume: number; radioStation: RadioStation; muted: boolean }>) => void;
  cycleRadioStation: () => void;
  setKeybind: (action: keyof KeybindMap, code: string) => void;
  resetKeybinds: () => void;
  setPhotoMode: (enabled: boolean) => void;
  setPhotoFilter: (filter: PhotoFilter) => void;
  setTouchControlMode: (mode: TouchControlMode) => void;
  recordTrackBestTime: (trackId: string, timeMs: number) => void;
  setSteeringSensitivity: (val: number) => void;

  setTimeOfDay: (h: number) => void;
  setAutoDayNight: (v: boolean) => void;
  setReducedMotion: (v: boolean) => void;
  setWeather: (w: WeatherMode) => void;
  setAutoWeather: (v: boolean) => void;

  selectVehicle: (id: string) => void;
  unlockVehicle: (id: string, cost: number) => boolean;
  updateCustomization: (vehicleId: string, patch: Partial<VehicleCustomization>) => void;
  upgradeVehicleStat: (
    vehicleId: string,
    stat: keyof VehicleCustomization['upgrades'],
    cost: number
  ) => boolean;

  setUser: (user: AuthUserSummary) => void;
  addCredits: (amount: number, xpAmount?: number) => void;

  setActiveWeapon: (w: WeaponSlot) => void;
  setCombatVitals: (patch: Partial<{
    health: number;
    maxHealth: number;
    armor: number;
    maxArmor: number;
    mgAmmo: number;
    missileAmmo: number;
    mineAmmo: number;
    wantedLevel: number;
    wantedEvadePct: number;
    kills: number;
    deaths: number;
    respawnTimerSec: number;
  }>) => void;
  pushKillFeed: (text: string, accent?: KillFeedItem['accent']) => void;

  setRaceState: (patch: Partial<{
    raceStatus: GameStoreState['raceStatus'];
    raceCountdown: number;
    raceLap: number;
    raceTotalLaps: number;
    raceCheckpoint: number;
    raceTotalCheckpoints: number;
    racePosition: number;
    raceTotalRacers: number;
    raceElapsedMs: number;
    raceDistanceRemainingM: number;
    raceLastSplitDeltaMs: number | null;
    raceResults: RaceResultEntry[];
  }>) => void;

  setCombatArenaState: (patch: Partial<{
    combatStatus: GameStoreState['combatStatus'];
    combatTimeRemainingSec: number;
    combatScore: number;
    combatAliveCount: number;
    combatResults: CombatResultEntry[];
  }>) => void;

  setMultiplayerState: (patch: Partial<{
    multiplayerRoomId: string | null;
    multiplayerRoomCode: string | null;
    multiplayerConnected: boolean;
    multiplayerError: string | null;
    multiplayerPlayerCount: number;
  }>) => void;

  setControllerModalOpen: (open: boolean) => void;
  regenerateControllerCode: () => void;
  setControllerStatus: (patch: Partial<{
    controllerConnected: boolean;
    controllerTransport: ControllerTransportKind;
    controllerPingMs: number;
  }>) => void;
}

const initialCustomizations: Record<string, VehicleCustomization> = {};
for (const v of VEHICLES) {
  initialCustomizations[v.id] = createDefaultCustomization(v.id);
}

export const useGameStore = create<GameStoreState>()(
  persist(
    (set, get) => ({
      screen: 'menu',
      menuPage: 'home',
      setMenuPage: (menuPage) => set({ menuPage }),
      runId: 0,
      freeWeather: 'clear',
      mode: 'open_world',
      paused: false,
      garageReturnToPlaying: false,
      loadingProgress: 100,
      loadingLabel: 'Ready',

      preferredQuality: null,
      graphicsQuality:
        typeof navigator !== 'undefined' && /Android|iPhone|iPad/i.test(navigator.userAgent) ? 'MEDIUM' : 'HIGH',
      cameraStyle: 'chase',
      showMirrors: false,
      showWeapons: false,
      headlightsMode: 'auto',
      steeringSensitivity: 1.0,
      masterVolume: 0.78,
      engineVolume: 0.75,
      sfxVolume: 0.85,
      radioVolume: 0.45,
      radioStation: 'off',
      muted: false,
      keybinds: { ...DEFAULT_KEYBINDS },
      photoMode: false,
      photoFilter: 'golden',
      touchControlMode: 'buttons',

      timeOfDay: 14.5,
      autoDayNight: true,
      reducedMotion: false,
      weather: 'clear',
      autoWeather: true,

      user: {
        id: 'local-driver',
        username: 'ApexDriver',
        isGuest: true,
      },
      credits: 12000,
      xp: 0,
      selectedVehicleId: 'hypercar-valkyrie-cyan',
      unlockedVehicles: VEHICLES.map((v) => v.id),
      customizations: initialCustomizations,

      health: 115,
      maxHealth: 115,
      armor: 85,
      maxArmor: 85,
      activeWeapon: 'mg',
      mgAmmo: 9999,
      missileAmmo: 9999,
      mineAmmo: 9999,
      wantedLevel: 0,
      wantedEvadePct: 0,
      kills: 0,
      deaths: 0,
      killFeed: [],

      selectedTrackId: 'circuit-metro-gp',
      isMultiplayerRace: false,
      raceStatus: 'idle',
      raceCountdown: 3,
      raceLap: 1,
      raceTotalLaps: 3,
      raceCheckpoint: 0,
      raceTotalCheckpoints: 12,
      racePosition: 1,
      raceTotalRacers: 6,
      raceElapsedMs: 0,
      raceDistanceRemainingM: 0,
      raceLastSplitDeltaMs: null,
      bestLapMsByTrack: {},
      raceResults: [],

      selectedArenaId: 'apex-colosseum',
      combatVariant: 'ffa',
      isMultiplayerCombat: false,
      combatStatus: 'idle',
      combatTimeRemainingSec: 180,
      combatScore: 0,
      combatAliveCount: 6,
      combatResults: [],
      respawnTimerSec: 0,

      multiplayerRoomId: null,
      multiplayerRoomCode: null,
      multiplayerConnected: false,
      multiplayerError: null,
      multiplayerPlayerCount: 1,

      controllerModalOpen: false,
      controllerCode: generatePairCode(),
      controllerConnected: false,
      controllerTransport: 'none',
      controllerPingMs: 0,

      setScreen: (screen) => set((s) => screen === 'menu'
        ? { screen, graphicsQuality: s.preferredQuality ?? s.graphicsQuality, preferredQuality: null }
        : { screen }),
      setPaused: (paused) => set({ paused }),
      setLoading: (loadingProgress, loadingLabel) => set({ loadingProgress, loadingLabel }),

      startMode: (mode, options) => {
        const state = get();
        const def = VEHICLES.find((v) => v.id === state.selectedVehicleId) ?? VEHICLES[0];
        const custom = state.customizations[def.id];
        const { maxHealth, maxArmor } = computeEffectiveStats(def, custom);

        const track = mode === 'racing' ? getTrackById(options?.trackId ?? state.selectedTrackId) : null;
        const freeWeather = state.mode === 'open_world' ? state.weather : state.freeWeather;
        resetTelemetry(Boolean(options?.multiplayer));
        resume.spot = null; // a new drive starts at the normal spawn
        set({
          mode,
          menuPage: 'home',
          runId: state.runId + 1,
          loadingProgress: 0,
          loadingLabel: track?.name ?? (mode === 'combat' ? 'Arena' : def.id === 'jeep-expedition' ? 'Jeep Expedition' : 'Free Drive'),
          photoMode: false,
          killFeed: [],
          raceDistanceRemainingM: 0,
          raceLastSplitDeltaMs: null,
          showWeapons: mode === 'combat',
          freeWeather,
          weather: track?.weatherPreset ?? freeWeather,
          screen: 'playing',
          paused: false,
          health: maxHealth,
          maxHealth,
          armor: maxArmor,
          maxArmor,
          timeOfDay: track?.timeOfDay ?? 7.5,
          mgAmmo: 9999,
          missileAmmo: 9999,
          mineAmmo: 9999,
          garageReturnToPlaying: false,
          wantedLevel: 0,
          wantedEvadePct: 0,
          kills: 0,
          deaths: 0,
          respawnTimerSec: 0,
          selectedTrackId: options?.trackId ?? state.selectedTrackId,
          selectedArenaId: options?.arenaId ?? state.selectedArenaId,
          combatVariant: options?.combatVariant ?? state.combatVariant,
          isMultiplayerRace: mode === 'racing' ? Boolean(options?.multiplayer) : false,
          isMultiplayerCombat: mode === 'combat' ? Boolean(options?.multiplayer) : false,
          multiplayerRoomId: options?.roomId ?? null,
          multiplayerRoomCode: options?.roomCode ?? null,
          raceStatus: mode === 'racing' ? 'countdown' : 'idle',
          raceCountdown: 3,
          raceLap: 1,
          raceCheckpoint: 0,
          raceElapsedMs: 0,
          raceResults: [],
          combatStatus: mode === 'combat' ? 'countdown' : 'idle',
          combatTimeRemainingSec: 180,
          combatScore: 0,
          combatResults: [],
        });
      },

      setGraphicsQuality: (graphicsQuality) => set({ graphicsQuality, preferredQuality: null }),
      cycleCameraStyle: () =>
        set((s) => {
          const order: CameraStyle[] = ['chase', 'far', 'hood', 'bumper', 'cockpit', 'side'];
          const next = order[(order.indexOf(s.cameraStyle) + 1) % order.length];
          return { cameraStyle: next };
        }),
      setCameraStyle: (cameraStyle) => set({ cameraStyle }),
      toggleMirrors: () => set((s) => ({ showMirrors: !s.showMirrors })),
      toggleWeapons: () => set((s) => ({ showWeapons: !s.showWeapons })),
      toggleHeadlights: () =>
        set((s) => ({
          headlightsMode: s.headlightsMode === 'auto' ? 'on' : s.headlightsMode === 'on' ? 'off' : 'auto',
        })),
      openInWorldGarage: () => (resume.spot = { x: liveTelemetry.x, y: liveTelemetry.y, z: liveTelemetry.z, heading: liveTelemetry.heading }, set({ screen: 'garage', paused: true, garageReturnToPlaying: true })),
      exitGarage: () =>
        set((s) => {
          if (!s.garageReturnToPlaying) return { screen: 'menu' };
          const car = VEHICLES.find(v => v.id === s.selectedVehicleId) ?? VEHICLES[0];
          const { maxHealth, maxArmor } = computeEffectiveStats(car, s.customizations[car.id]);
          return {
            screen: 'playing', paused: false, garageReturnToPlaying: false,
            maxHealth, maxArmor, health: maxHealth, armor: maxArmor,
          };
        }),
      setAudioSettings: (patch) => set((s) => ({ ...s, ...patch })),
      cycleRadioStation: () =>
        set((s) => {
          const order: RadioStation[] = ['off', 'synthwave', 'apex_bass', 'chill'];
          const next = order[(order.indexOf(s.radioStation) + 1) % order.length];
          return { radioStation: next };
        }),
      setKeybind: (action, code) =>
        set((s) => ({ keybinds: { ...s.keybinds, [action]: code } })),
      resetKeybinds: () => set({ keybinds: { ...DEFAULT_KEYBINDS } }),
      setPhotoMode: (photoMode) => set({ photoMode, paused: photoMode }),
      setPhotoFilter: (photoFilter) => set({ photoFilter }),
      setTouchControlMode: (touchControlMode) => set({ touchControlMode }),
      recordTrackBestTime: (trackId, timeMs) =>
        set((s) => {
          const prev = s.bestLapMsByTrack[trackId];
          if (prev !== undefined && prev <= timeMs) return s;
          return {
            bestLapMsByTrack: { ...s.bestLapMsByTrack, [trackId]: timeMs },
          };
        }),
      setSteeringSensitivity: (steeringSensitivity) => set({ steeringSensitivity }),

      setTimeOfDay: (timeOfDay) => set({ timeOfDay: ((timeOfDay % 24) + 24) % 24 }),
      setAutoDayNight: (autoDayNight) => set({ autoDayNight }),
      setReducedMotion: (reducedMotion) => set({ reducedMotion }),
      setWeather: (weather) => set({ weather, autoWeather: false }),
      setAutoWeather: (autoWeather) => set({ autoWeather }),

      selectVehicle: (selectedVehicleId) => set({ selectedVehicleId }),
      unlockVehicle: (id, cost) => {
        const s = get();
        if (s.unlockedVehicles.includes(id)) {
          set({ selectedVehicleId: id });
          return true;
        }
        if (s.credits < cost) return false;
        set({
          credits: s.credits - cost,
          unlockedVehicles: [...s.unlockedVehicles, id],
          selectedVehicleId: id,
        });
        return true;
      },
      updateCustomization: (vehicleId, patch) =>
        set((s) => {
          const current = s.customizations[vehicleId] ?? createDefaultCustomization(vehicleId);
          return {
            customizations: {
              ...s.customizations,
              [vehicleId]: {
                ...current,
                ...patch,
                upgrades: patch.upgrades ? { ...current.upgrades, ...patch.upgrades } : current.upgrades,
              },
            },
          };
        }),
      upgradeVehicleStat: (vehicleId, stat, cost) => {
        const s = get();
        const current = s.customizations[vehicleId] ?? createDefaultCustomization(vehicleId);
        const level = current.upgrades[stat];
        if (level >= 5 || s.credits < cost) return false;
        set({
          credits: s.credits - cost,
          customizations: {
            ...s.customizations,
            [vehicleId]: {
              ...current,
              upgrades: {
                ...current.upgrades,
                [stat]: level + 1,
              },
            },
          },
        });
        return true;
      },

      setUser: (user) => set({ user }),
      addCredits: (amount, xpAmount = 0) =>
        set((s) => ({ credits: Math.max(0, s.credits + amount), xp: s.xp + xpAmount })),

      setActiveWeapon: (activeWeapon) => set({ activeWeapon }),
      setCombatVitals: (patch) => set((s) => ({ ...s, ...patch })),
      pushKillFeed: (text, accent = 'cyan') =>
        set((s) => ({
          killFeed: [
            { id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, text, timestamp: Date.now(), accent },
            ...s.killFeed,
          ].slice(0, 5),
        })),

      setRaceState: (patch) => set((s) => ({ ...s, ...patch })),
      setCombatArenaState: (patch) => set((s) => ({ ...s, ...patch })),
      setMultiplayerState: (patch) => set((s) => ({ ...s, ...patch })),

      setControllerModalOpen: (controllerModalOpen) => set({ controllerModalOpen }),
      regenerateControllerCode: () =>
        set({
          controllerCode: generatePairCode(),
          controllerConnected: false,
          controllerTransport: 'none',
          controllerPingMs: 0,
        }),
      setControllerStatus: (patch) => set((s) => ({ ...s, ...patch })),
    }),
    {
      name: 'extreme-drive-save-v1',
      storage: createJSONStorage(() => {
        // Telemetry and the race clock update much more often than the save data.
        const storage = typeof window !== 'undefined' ? window.localStorage : null;
        let lastSaved: string | null = null;
        return {
          getItem(key) {
            lastSaved = storage?.getItem(key) ?? null;
            return lastSaved;
          },
          setItem(key, value) {
            if (value === lastSaved) return;
            storage?.setItem(key, value);
            lastSaved = value;
          },
          removeItem(key) {
            storage?.removeItem(key);
            lastSaved = null;
          },
        };
      }),
      merge: (persisted, current) => {
        // Damaged values ko pehle theek karo, phir defaults jodo
        const safe = sanitizeSave(persisted, current, Object.keys(GRAPHICS_PRESETS));
        return {
          ...safe,
          unlockedVehicles: [...new Set([...safe.unlockedVehicles, 'jeep-expedition'])],
          customizations: { ...current.customizations, ...safe.customizations },
        };
      },
      partialize: (s) => ({
        credits: s.credits,
        xp: s.xp,
        selectedVehicleId: s.selectedVehicleId,
        unlockedVehicles: s.unlockedVehicles,
        customizations: s.customizations,
        graphicsQuality: s.preferredQuality ?? s.graphicsQuality,
        steeringSensitivity: s.steeringSensitivity,
        autoDayNight: s.autoDayNight,
        reducedMotion: s.reducedMotion,
        masterVolume: s.masterVolume,
        engineVolume: s.engineVolume,
        sfxVolume: s.sfxVolume,
        radioVolume: s.radioVolume,
        radioStation: s.radioStation,
        muted: s.muted,
        keybinds: s.keybinds,
        photoFilter: s.photoFilter,
        bestLapMsByTrack: s.bestLapMsByTrack,
        touchControlMode: s.touchControlMode,
      }),
    }
  )
);
