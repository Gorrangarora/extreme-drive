export type VehicleCategory =
  | 'supercar'
  | 'sports'
  | 'muscle'
  | 'sedan'
  | 'suv'
  | 'offroad'
  | 'racing'
  | 'combat'
  | 'bike';

export type WheelStyle = 'sport' | 'deep_dish' | 'offroad' | 'aero' | 'armored';
export type SpoilerStyle = 'none' | 'lip' | 'gt_wing' | 'ducktail' | 'combat_rack';

export interface VehicleStats {
  topSpeedKmh: number; // Real physical world traversal top speed (fast & exhilarating)
  displayMaxKmh: number; // Realistic speedometer dial cap (<= 150 km/h)
  acceleration: number; // m/s^2 base force scaling
  handling: number; // steering authority & lateral grip
  braking: number;
  nitroCapacity: number;
  nitroPower: number;
  mass: number; // kg
  maxHealth: number;
  maxArmor: number;
  suspensionRest: number;
  suspensionStiffness: number;
  driftFactor: number;
  offroadGrip: number;
}

export interface VehicleDefinition {
  id: string;
  name: string;
  category: VehicleCategory;
  tagline: string;
  price: number;
  unlockedByDefault: boolean;
  glbPath: string;
  defaultColor: string;
  accentColor: string;
  dimensions: {
    length: number;
    width: number;
    height: number;
    wheelRadius: number;
    wheelWidth: number;
    wheelBase: number; // half-Z distance from center to front/rear axle
    trackWidth: number; // half-X distance from center to left/right wheel
  };
  stats: VehicleStats;
  weaponMount: {
    mgOffset: [number, number, number];
    missileOffset: [number, number, number];
  };
}

export interface VehicleCustomization {
  vehicleId: string;
  paintColor: string;
  accentColor: string;
  finish: 'metallic' | 'matte' | 'gloss' | 'chrome';
  wheelStyle: WheelStyle;
  wheelColor: string;
  spoiler: SpoilerStyle;
  neonColor: string;
  upgrades: {
    engine: number; // 0..5
    handling: number; // 0..5
    brakes: number; // 0..5
    nitro: number; // 0..5
    armor: number; // 0..5
    weapons: number; // 0..5
  };
}

export const PAINT_PALETTE = [
  { name: 'Solaris Red', hex: '#be191e' },
  { name: 'Racing Green', hex: '#124e3a' },
  { name: 'Alpine White', hex: '#e8e8eb' },
  { name: 'Cobalt Blue', hex: '#234696' },
  { name: 'Ocean Steel', hex: '#3e7084' },
  { name: 'Venom Green', hex: '#28aa2d' },
  { name: 'Signal Olive', hex: '#3e523a' },
  { name: 'Royal Maroon', hex: '#69121e' },
  { name: 'Stone Grey', hex: '#aab0ac' },
  { name: 'Obsidian Black', hex: '#18181b' },
] as const;

const SIERRA_DIMENSIONS: VehicleDefinition['dimensions'] = {
  length: 4.56,
  width: 2.03,
  height: 1.41,
  wheelRadius: 0.29,
  wheelWidth: 0.19,
  wheelBase: 1.31,
  trackWidth: 0.7,
};

const SIERRA_WEAPONS: VehicleDefinition['weaponMount'] = {
  mgOffset: [0.46, 0.86, 1.48],
  missileOffset: [0, 1.46, -0.22],
};

const BRONCO_BASE_DIMENSIONS: VehicleDefinition['dimensions'] = {
  length: 5.2,
  width: 2.2,
  height: 1.94,
  wheelRadius: 0.37,
  wheelWidth: 0.29,
  wheelBase: 1.48,
  trackWidth: 0.8,
};

const BRONCO_OFFROAD_DIMENSIONS: VehicleDefinition['dimensions'] = {
  length: 5.23,
  width: 2.2,
  height: 1.94,
  wheelRadius: 0.43,
  wheelWidth: 0.32,
  wheelBase: 1.48,
  trackWidth: 0.79,
};

const BRONCO_WEAPONS: VehicleDefinition['weaponMount'] = {
  mgOffset: [0.52, 1.24, 1.62],
  missileOffset: [0, 1.96, -0.55],
};

const HORNET_DIMENSIONS: VehicleDefinition['dimensions'] = {
  length: 2.19,
  width: 0.94,
  height: 1.27,
  wheelRadius: 0.32,
  wheelWidth: 0.14,
  wheelBase: 0.72,
  trackWidth: 0.36,
};

const BULLET_DIMENSIONS: VehicleDefinition['dimensions'] = {
  length: 2.13,
  width: 1.09,
  height: 1.35,
  wheelRadius: 0.33,
  wheelWidth: 0.12,
  wheelBase: 0.68,
  trackWidth: 0.35,
};

const BIKE_WEAPONS: VehicleDefinition['weaponMount'] = {
  mgOffset: [0.17, 0.84, 0.44],
  missileOffset: [0, 0.92, -0.72],
};

export const VEHICLES: VehicleDefinition[] = [
  // ======================== SIERRA SEDAN / SPORT SERIES ========================
  {
    id: 'car-sierra-red',
    name: 'Sierra GT Turbo',
    category: 'sports',
    tagline: 'Turbocharged 90s sport sedan with balanced cornering grip and crisp throttle response.',
    price: 0,
    unlockedByDefault: true,
    glbPath: '/models/cars/car_sierra_sedan_red.glb',
    defaultColor: '#be191e',
    accentColor: '#18181b',
    dimensions: SIERRA_DIMENSIONS,
    stats: {
      topSpeedKmh: 228,
      displayMaxKmh: 145,
      acceleration: 32,
      handling: 1.18,
      braking: 36,
      nitroCapacity: 112,
      nitroPower: 1.3,
      mass: 1380,
      maxHealth: 115,
      maxArmor: 85,
      suspensionRest: 0.28,
      suspensionStiffness: 42,
      driftFactor: 0.94,
      offroadGrip: 0.74,
    },
    weaponMount: SIERRA_WEAPONS,
  },
  {
    id: 'car-sierra-blue',
    name: 'Sierra Pursuit AWD',
    category: 'racing',
    tagline: 'All-wheel-drive cobalt track pursuit sedan built for high-speed highway intercepts.',
    price: 4200,
    unlockedByDefault: true,
    glbPath: '/models/cars/car_sierra_sedan_blue.glb',
    defaultColor: '#234696',
    accentColor: '#18181b',
    dimensions: SIERRA_DIMENSIONS,
    stats: {
      topSpeedKmh: 242,
      displayMaxKmh: 150,
      acceleration: 34,
      handling: 1.24,
      braking: 38,
      nitroCapacity: 120,
      nitroPower: 1.34,
      mass: 1410,
      maxHealth: 120,
      maxArmor: 90,
      suspensionRest: 0.26,
      suspensionStiffness: 44,
      driftFactor: 0.96,
      offroadGrip: 0.78,
    },
    weaponMount: SIERRA_WEAPONS,
  },
  {
    id: 'car-sierra-green',
    name: 'Sierra 90s GLX',
    category: 'sedan',
    tagline: 'Classic British Racing Green 4-door saloon with sunroof, chrome trim, and composed ride.',
    price: 0,
    unlockedByDefault: true,
    glbPath: '/models/cars/car_sierra_sedan_green.glb',
    defaultColor: '#124e3a',
    accentColor: '#d4d4d8',
    dimensions: SIERRA_DIMENSIONS,
    stats: {
      topSpeedKmh: 198,
      displayMaxKmh: 132,
      acceleration: 26,
      handling: 1.06,
      braking: 32,
      nitroCapacity: 95,
      nitroPower: 1.22,
      mass: 1450,
      maxHealth: 125,
      maxArmor: 85,
      suspensionRest: 0.3,
      suspensionStiffness: 38,
      driftFactor: 0.9,
      offroadGrip: 0.72,
    },
    weaponMount: SIERRA_WEAPONS,
  },
  {
    id: 'car-sierra-white',
    name: 'Sierra Alpine Touring',
    category: 'sedan',
    tagline: 'Alpine white continental touring saloon tuned for smooth cruising and long-range sprints.',
    price: 2400,
    unlockedByDefault: true,
    glbPath: '/models/cars/car_sierra_sedan_white.glb',
    defaultColor: '#e8e8eb',
    accentColor: '#18181b',
    dimensions: SIERRA_DIMENSIONS,
    stats: {
      topSpeedKmh: 206,
      displayMaxKmh: 136,
      acceleration: 28,
      handling: 1.1,
      braking: 34,
      nitroCapacity: 100,
      nitroPower: 1.24,
      mass: 1420,
      maxHealth: 120,
      maxArmor: 85,
      suspensionRest: 0.29,
      suspensionStiffness: 39,
      driftFactor: 0.92,
      offroadGrip: 0.73,
    },
    weaponMount: SIERRA_WEAPONS,
  },

  // ======================== BRONCO 4X4 SUV / OFF-ROAD / COMBAT ========================
  {
    id: 'suv-bronco-grey',
    name: 'Bronco Urban 4x4',
    category: 'suv',
    tagline: 'Stone grey full-size 4x4 SUV with halo LED headlamps, hardtop roof, and tailgate spare.',
    price: 4800,
    unlockedByDefault: true,
    glbPath: '/models/cars/suv_bronco_grey.glb',
    defaultColor: '#aab0ac',
    accentColor: '#18181b',
    dimensions: BRONCO_BASE_DIMENSIONS,
    stats: {
      topSpeedKmh: 192,
      displayMaxKmh: 130,
      acceleration: 25.5,
      handling: 0.96,
      braking: 30,
      nitroCapacity: 115,
      nitroPower: 1.24,
      mass: 2150,
      maxHealth: 160,
      maxArmor: 135,
      suspensionRest: 0.36,
      suspensionStiffness: 34,
      driftFactor: 0.86,
      offroadGrip: 0.96,
    },
    weaponMount: BRONCO_WEAPONS,
  },
  {
    id: 'suv-bronco-blue-offroad',
    name: 'Bronco Trail Crawler',
    category: 'offroad',
    tagline: 'Lifted trail Bronco with deep-lug mud tires, gold alloy rims, tow hooks, and tan leather cabin.',
    price: 6200,
    unlockedByDefault: true,
    glbPath: '/models/cars/suv_bronco_blue_offroad.glb',
    defaultColor: '#3e7084',
    accentColor: '#d4a028',
    dimensions: BRONCO_OFFROAD_DIMENSIONS,
    stats: {
      topSpeedKmh: 202,
      displayMaxKmh: 134,
      acceleration: 28.5,
      handling: 1.0,
      braking: 32,
      nitroCapacity: 125,
      nitroPower: 1.26,
      mass: 2240,
      maxHealth: 175,
      maxArmor: 150,
      suspensionRest: 0.4,
      suspensionStiffness: 32,
      driftFactor: 0.88,
      offroadGrip: 1.06,
    },
    weaponMount: BRONCO_WEAPONS,
  },
  {
    id: 'suv-bronco-black',
    name: 'Bronco Recon Enforcer',
    category: 'combat',
    tagline: 'Stealth obsidian 4x4 combat cruiser built to absorb impacts and win car arena brawls.',
    price: 7800,
    unlockedByDefault: true,
    glbPath: '/models/cars/suv_bronco_black.glb',
    defaultColor: '#1e1e22',
    accentColor: '#334155',
    dimensions: BRONCO_BASE_DIMENSIONS,
    stats: {
      topSpeedKmh: 210,
      displayMaxKmh: 138,
      acceleration: 30,
      handling: 1.02,
      braking: 34,
      nitroCapacity: 130,
      nitroPower: 1.28,
      mass: 2420,
      maxHealth: 205,
      maxArmor: 185,
      suspensionRest: 0.36,
      suspensionStiffness: 36,
      driftFactor: 0.86,
      offroadGrip: 0.98,
    },
    weaponMount: BRONCO_WEAPONS,
  },

  // ======================== HORNET 650 NAKED SPORT BIKES ========================
  {
    id: 'bike-hornet-red',
    name: 'Hornet 650R Naked',
    category: 'bike',
    tagline: 'Aggressive streetfighter motorcycle with upside-down gold forks and blistering acceleration.',
    price: 4600,
    unlockedByDefault: true,
    glbPath: '/models/cars/bike_hornet_naked_red.glb',
    defaultColor: '#a01414',
    accentColor: '#d4a028',
    dimensions: HORNET_DIMENSIONS,
    stats: {
      topSpeedKmh: 238,
      displayMaxKmh: 148,
      acceleration: 36.5,
      handling: 1.32,
      braking: 38,
      nitroCapacity: 125,
      nitroPower: 1.32,
      mass: 360,
      maxHealth: 85,
      maxArmor: 45,
      suspensionRest: 0.25,
      suspensionStiffness: 40,
      driftFactor: 0.96,
      offroadGrip: 0.8,
    },
    weaponMount: BIKE_WEAPONS,
  },
  {
    id: 'bike-hornet-green',
    name: 'Hornet 650R Venom',
    category: 'bike',
    tagline: 'Track-tuned venom green naked bike built for threading downtown traffic and canyon hairpins.',
    price: 5200,
    unlockedByDefault: true,
    glbPath: '/models/cars/bike_hornet_naked_green.glb',
    defaultColor: '#28aa2d',
    accentColor: '#d4a028',
    dimensions: HORNET_DIMENSIONS,
    stats: {
      topSpeedKmh: 244,
      displayMaxKmh: 150,
      acceleration: 38,
      handling: 1.35,
      braking: 39,
      nitroCapacity: 130,
      nitroPower: 1.35,
      mass: 350,
      maxHealth: 85,
      maxArmor: 45,
      suspensionRest: 0.25,
      suspensionStiffness: 41,
      driftFactor: 0.97,
      offroadGrip: 0.82,
    },
    weaponMount: BIKE_WEAPONS,
  },
  {
    id: 'bike-hornet-olive',
    name: 'Hornet 650R Scrambler',
    category: 'bike',
    tagline: 'Tactical olive scrambler edition with rugged suspension stability for dirt trails and stunts.',
    price: 5400,
    unlockedByDefault: true,
    glbPath: '/models/cars/bike_hornet_naked_olive.glb',
    defaultColor: '#60662a',
    accentColor: '#d4a028',
    dimensions: HORNET_DIMENSIONS,
    stats: {
      topSpeedKmh: 232,
      displayMaxKmh: 144,
      acceleration: 35.5,
      handling: 1.3,
      braking: 37,
      nitroCapacity: 122,
      nitroPower: 1.3,
      mass: 370,
      maxHealth: 90,
      maxArmor: 52,
      suspensionRest: 0.27,
      suspensionStiffness: 38,
      driftFactor: 0.95,
      offroadGrip: 0.94,
    },
    weaponMount: BIKE_WEAPONS,
  },

  // ======================== BULLET 350 CLASSIC CRUISER BIKES ========================
  {
    id: 'bike-bullet-black',
    name: 'Bullet 350 Classic',
    category: 'bike',
    tagline: 'Iconic jet-black single-cylinder thumper with chrome wire-spoked rims and heritage headlamp.',
    price: 3400,
    unlockedByDefault: true,
    glbPath: '/models/cars/bike_bullet_classic_black.glb',
    defaultColor: '#161618',
    accentColor: '#d4d4d8',
    dimensions: BULLET_DIMENSIONS,
    stats: {
      topSpeedKmh: 184,
      displayMaxKmh: 122,
      acceleration: 28,
      handling: 1.18,
      braking: 30,
      nitroCapacity: 100,
      nitroPower: 1.24,
      mass: 390,
      maxHealth: 95,
      maxArmor: 55,
      suspensionRest: 0.26,
      suspensionStiffness: 34,
      driftFactor: 0.91,
      offroadGrip: 0.86,
    },
    weaponMount: BIKE_WEAPONS,
  },
  {
    id: 'bike-bullet-maroon',
    name: 'Bullet 350 Heritage',
    category: 'bike',
    tagline: 'Royal maroon teardrop tank cruiser finished with polished chrome tank badges and exhaust.',
    price: 3600,
    unlockedByDefault: true,
    glbPath: '/models/cars/bike_bullet_classic_maroon.glb',
    defaultColor: '#69121e',
    accentColor: '#d4d4d8',
    dimensions: BULLET_DIMENSIONS,
    stats: {
      topSpeedKmh: 188,
      displayMaxKmh: 125,
      acceleration: 29,
      handling: 1.2,
      braking: 31,
      nitroCapacity: 105,
      nitroPower: 1.25,
      mass: 390,
      maxHealth: 95,
      maxArmor: 55,
      suspensionRest: 0.26,
      suspensionStiffness: 34,
      driftFactor: 0.92,
      offroadGrip: 0.86,
    },
    weaponMount: BIKE_WEAPONS,
  },
  {
    id: 'bike-bullet-armygreen',
    name: 'Bullet 350 Signals',
    category: 'bike',
    tagline: 'Field-ready army green Signals edition engineered for rural countryside trails and coastal passes.',
    price: 3900,
    unlockedByDefault: true,
    glbPath: '/models/cars/bike_bullet_classic_armygreen.glb',
    defaultColor: '#3e523a',
    accentColor: '#d4d4d8',
    dimensions: BULLET_DIMENSIONS,
    stats: {
      topSpeedKmh: 186,
      displayMaxKmh: 124,
      acceleration: 28.5,
      handling: 1.19,
      braking: 31,
      nitroCapacity: 105,
      nitroPower: 1.24,
      mass: 395,
      maxHealth: 102,
      maxArmor: 62,
      suspensionRest: 0.27,
      suspensionStiffness: 33,
      driftFactor: 0.91,
      offroadGrip: 0.92,
    },
    weaponMount: BIKE_WEAPONS,
  },
  {
    id: 'bike-bullet-blue',
    name: 'Bullet 350 Roadster',
    category: 'bike',
    tagline: 'Deep cobalt roadster with chrome spokes, high bars, and effortless highway torque.',
    price: 3800,
    unlockedByDefault: true,
    glbPath: '/models/cars/bike_bullet_classic_blue.glb',
    defaultColor: '#1e3773',
    accentColor: '#d4d4d8',
    dimensions: BULLET_DIMENSIONS,
    stats: {
      topSpeedKmh: 192,
      displayMaxKmh: 128,
      acceleration: 29.5,
      handling: 1.22,
      braking: 32,
      nitroCapacity: 108,
      nitroPower: 1.26,
      mass: 388,
      maxHealth: 95,
      maxArmor: 55,
      suspensionRest: 0.26,
      suspensionStiffness: 35,
      driftFactor: 0.92,
      offroadGrip: 0.87,
    },
    weaponMount: BIKE_WEAPONS,
  },
];

export function getVehicleById(id: string): VehicleDefinition {
  return VEHICLES.find((v) => v.id === id) ?? VEHICLES[0];
}

export function createDefaultCustomization(vehicleId: string): VehicleCustomization {
  const def = getVehicleById(vehicleId);
  return {
    vehicleId: def.id,
    paintColor: def.defaultColor,
    accentColor: def.accentColor,
    finish: 'metallic',
    wheelStyle:
      def.category === 'offroad' || def.category === 'suv'
        ? 'offroad'
        : def.category === 'combat'
          ? 'armored'
          : 'sport',
    wheelColor: def.id === 'suv-bronco-blue-offroad' ? '#c89628' : '#e4e4e7',
    spoiler:
      def.category === 'racing'
        ? 'gt_wing'
        : def.category === 'combat'
          ? 'combat_rack'
          : 'none',
    neonColor: '#06b6d4',
    upgrades: {
      engine: 1,
      handling: 1,
      brakes: 1,
      nitro: 1,
      armor: 1,
      weapons: 1,
    },
  };
}

export function computeEffectiveStats(
  base: VehicleDefinition,
  custom?: VehicleCustomization
): VehicleStats {
  const u = custom?.upgrades ?? {
    engine: 0,
    handling: 0,
    brakes: 0,
    nitro: 0,
    armor: 0,
    weapons: 0,
  };
  return {
    ...base.stats,
    // Fast real physics top speed while keeping speedometer readout realistic (<= 150 km/h)
    topSpeedKmh: Math.round(base.stats.topSpeedKmh * (1 + u.engine * 0.03)),
    displayMaxKmh: Math.min(150, Math.round(base.stats.displayMaxKmh * (1 + u.engine * 0.02))),
    acceleration: base.stats.acceleration * (1 + u.engine * 0.065),
    handling: base.stats.handling * (1 + u.handling * 0.05),
    braking: base.stats.braking * (1 + u.brakes * 0.06),
    nitroCapacity: base.stats.nitroCapacity * (1 + u.nitro * 0.08),
    nitroPower: Math.min(1.45, base.stats.nitroPower + u.nitro * 0.025),
    maxHealth: Math.round(base.stats.maxHealth * (1 + u.armor * 0.08)),
    maxArmor: Math.round(base.stats.maxArmor * (1 + u.armor * 0.12)),
  };
}

/**
 * Scales real physical velocity (m/s) down proportionally into the realistic 0..150 km/h HUD gauge
 * without sacrificing snappy real-world car speed!
 */
export function computeDisplaySpeedKmh(realSpeedMs: number, stats: VehicleStats): number {
  const realKmh = Math.abs(realSpeedMs) * 3.6;
  const maxPhysicsKmh = Math.max(120, stats.topSpeedKmh);
  const ratio = Math.min(1.06, realKmh / maxPhysicsKmh);
  return Math.min(150, Math.round(ratio * stats.displayMaxKmh));
}
