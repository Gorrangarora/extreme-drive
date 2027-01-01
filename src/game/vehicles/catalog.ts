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

export interface VehicleFactoryVariant {
  id: string;
  label: string;
  glbPath: string;
  paintColor: string;
  accentColor: string;
  wheelColor?: string;
}

export interface VehicleDefinition {
  id: string;
  name: string;
  modelPrefix: string;
  category: VehicleCategory;
  tagline: string;
  price: number;
  unlockedByDefault: boolean;
  glbPath: string;
  defaultColor: string;
  accentColor: string;
  factoryVariants: VehicleFactoryVariant[];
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
  cockpitAnchor?: {
    dashY: number;
    dashZ: number;
    driverX: number;
    eyeY: number;
    eyeZ: number;
    headlightY: number;
    openTop?: boolean;
  };
}

export type VehicleFinish = 'metallic' | 'matte' | 'gloss' | 'chrome' | 'iridescent' | 'carbon';
export type HandlingPreset = 'balanced' | 'grip' | 'drift';

export interface VehicleCustomization {
  vehicleId: string;
  factoryGlbPath?: string;
  paintColor: string;
  accentColor: string;
  finish: VehicleFinish;
  wheelStyle: WheelStyle;
  wheelColor: string;
  spoiler: SpoilerStyle;
  neonColor: string;
  handlingPreset?: HandlingPreset;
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
  { name: 'Cyber Cyan', hex: '#06b6d4' },
  { name: 'Solaris Red', hex: '#be191e' },
  { name: 'Apex Orange', hex: '#ea580c' },
  { name: 'Solar Yellow', hex: '#eab308' },
  { name: 'Phantom Violet', hex: '#7c3aed' },
  { name: 'Miami Blue', hex: '#0284c7' },
  { name: 'Cobalt Blue', hex: '#234696' },
  { name: 'Racing Green', hex: '#124e3a' },
  { name: 'Venom Green', hex: '#28aa2d' },
  { name: 'Magenta Pulse', hex: '#db2777' },
  { name: 'Alpine White', hex: '#f1f5f9' },
  { name: 'Champagne Gold', hex: '#d4a028' },
  { name: 'Stone Grey', hex: '#94a3b8' },
  { name: 'Graphite Slate', hex: '#334155' },
  { name: 'Royal Maroon', hex: '#69121e' },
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

const JEEP_WILLYS_DIMENSIONS: VehicleDefinition['dimensions'] = {
  length: 3.77,
  width: 1.76,
  height: 1.65,
  wheelRadius: 0.36,
  wheelWidth: 0.2,
  wheelBase: 1.0,
  trackWidth: 0.745,
};

const SUPERCAR_WEDGE_DIMENSIONS: VehicleDefinition['dimensions'] = {
  length: 4.71,
  width: 2.06,
  height: 1.27,
  wheelRadius: 0.34,
  wheelWidth: 0.28,
  wheelBase: 1.32,
  trackWidth: 0.84,
};

const GT_FASTBACK_DIMENSIONS: VehicleDefinition['dimensions'] = {
  length: 4.89,
  width: 2.15,
  height: 1.38,
  wheelRadius: 0.34,
  wheelWidth: 0.28,
  wheelBase: 1.4,
  trackWidth: 0.8,
};

const COUPE_MODERN_DIMENSIONS: VehicleDefinition['dimensions'] = {
  length: 4.42,
  width: 1.96,
  height: 1.32,
  wheelRadius: 0.33,
  wheelWidth: 0.26,
  wheelBase: 1.22,
  trackWidth: 0.8,
};

const ROADSTER_DIMENSIONS: VehicleDefinition['dimensions'] = {
  length: 4.43,
  width: 1.99,
  height: 1.25,
  wheelRadius: 0.31,
  wheelWidth: 0.23,
  wheelBase: 1.21,
  trackWidth: 0.79,
};

const ATV_QUAD_DIMENSIONS: VehicleDefinition['dimensions'] = {
  length: 2.09,
  width: 1.32,
  height: 1.1,
  wheelRadius: 0.29,
  wheelWidth: 0.22,
  wheelBase: 0.62,
  trackWidth: 0.47,
};

const BEACH_BUGGY_DIMENSIONS: VehicleDefinition['dimensions'] = {
  length: 3.22,
  width: 1.48,
  height: 1.32,
  wheelRadius: 0.31,
  wheelWidth: 0.23,
  wheelBase: 0.89,
  trackWidth: 0.54,
};

const SANDRAIL_DIMENSIONS: VehicleDefinition['dimensions'] = {
  length: 3.05,
  width: 1.75,
  height: 1.5,
  wheelRadius: 0.415,
  wheelWidth: 0.3,
  wheelBase: 1.075,
  trackWidth: 0.61,
};

const VALKYRIE_DIMENSIONS: VehicleDefinition['dimensions'] = {
  length: 4.82,
  width: 2.1,
  height: 1.24,
  wheelRadius: 0.35,
  wheelWidth: 0.3,
  wheelBase: 1.4,
  trackWidth: 0.87,
};

const STRATOS_DIMENSIONS: VehicleDefinition['dimensions'] = {
  length: 4.4,
  width: 2.04,
  height: 1.38,
  wheelRadius: 0.34,
  wheelWidth: 0.27,
  wheelBase: 1.26,
  trackWidth: 0.84,
};

const HELLFIRE_DIMENSIONS: VehicleDefinition['dimensions'] = {
  length: 4.94,
  width: 2.14,
  height: 1.38,
  wheelRadius: 0.35,
  wheelWidth: 0.29,
  wheelBase: 1.44,
  trackWidth: 0.86,
};

const TITAN_X6_DIMENSIONS: VehicleDefinition['dimensions'] = {
  length: 5.12,
  width: 2.22,
  height: 1.82,
  wheelRadius: 0.44,
  wheelWidth: 0.34,
  wheelBase: 1.52,
  trackWidth: 0.9,
};

/**
 * 16 distinct vehicle models (1 canonical vehicle per unique model prefix).
 * Color/trim editions for each chassis live inside `factoryVariants` so switching cars
 * always changes to a completely different vehicle instead of cycling duplicate colors.
 */
export const VEHICLES: VehicleDefinition[] = [
  {
    id: 'hypercar-valkyrie-cyan',
    name: 'Valkyrie Hyper-GT',
    modelPrefix: 'hypercar_valkyrie_gt',
    category: 'supercar',
    tagline: 'Sculpted Le Mans carbon-aero hypercar with swan-neck GT wing, Venturi tunnels & 285 km/h top pace.',
    price: 0,
    unlockedByDefault: true,
    glbPath: '/models/cars/hypercar_valkyrie_gt_cyan.glb',
    defaultColor: '#06b6d4',
    accentColor: '#111827',
    factoryVariants: [
      { id: 'cyan', label: 'Cyber Cyan', glbPath: '/models/cars/hypercar_valkyrie_gt_cyan.glb', paintColor: '#06b6d4', accentColor: '#111827' },
      { id: 'gold', label: 'Champagne Gold', glbPath: '/models/cars/hypercar_valkyrie_gt_gold.glb', paintColor: '#d4a028', accentColor: '#18181b' },
      { id: 'crimson', label: 'Corsa Crimson', glbPath: '/models/cars/hypercar_valkyrie_gt_crimson.glb', paintColor: '#dc2626', accentColor: '#f8fafc' },
    ],
    dimensions: VALKYRIE_DIMENSIONS,
    stats: {
      topSpeedKmh: 285,
      displayMaxKmh: 150,
      acceleration: 44,
      handling: 1.38,
      braking: 48,
      nitroCapacity: 142,
      nitroPower: 1.44,
      mass: 1210,
      maxHealth: 118,
      maxArmor: 92,
      suspensionRest: 0.22,
      suspensionStiffness: 50,
      driftFactor: 0.99,
      offroadGrip: 0.66,
    },
    weaponMount: { mgOffset: [0.46, 0.7, 1.62], missileOffset: [0, 1.24, -0.35] },
    cockpitAnchor: { dashY: 0.8, dashZ: 0.72, driverX: 0.32, eyeY: 0.98, eyeZ: 0.04, headlightY: 0.49 },
  },
  {
    id: 'rally-stratos-white',
    name: 'Stratos Apex Rally',
    modelPrefix: 'rally_stratos_apex',
    category: 'racing',
    tagline: 'Widebody WRC tarmac & gravel rally beast with quad bumper pod lights and ferocious cornering grip.',
    price: 0,
    unlockedByDefault: true,
    glbPath: '/models/cars/rally_stratos_apex_white.glb',
    defaultColor: '#f1f5f9',
    accentColor: '#ef4444',
    factoryVariants: [
      { id: 'white', label: 'Martini White', glbPath: '/models/cars/rally_stratos_apex_white.glb', paintColor: '#f1f5f9', accentColor: '#ef4444' },
      { id: 'blue', label: 'WRC Blue', glbPath: '/models/cars/rally_stratos_apex_blue.glb', paintColor: '#1d4ed8', accentColor: '#facc15' },
      { id: 'carbon', label: 'Stealth Carbon', glbPath: '/models/cars/rally_stratos_apex_carbon.glb', paintColor: '#27272a', accentColor: '#22d3ee' },
    ],
    dimensions: STRATOS_DIMENSIONS,
    stats: {
      topSpeedKmh: 256,
      displayMaxKmh: 150,
      acceleration: 39.5,
      handling: 1.36,
      braking: 44,
      nitroCapacity: 132,
      nitroPower: 1.38,
      mass: 1260,
      maxHealth: 136,
      maxArmor: 105,
      suspensionRest: 0.28,
      suspensionStiffness: 46,
      driftFactor: 0.98,
      offroadGrip: 0.98,
    },
    weaponMount: { mgOffset: [0.44, 0.88, 1.46], missileOffset: [0, 1.4, -0.3] },
    cockpitAnchor: { dashY: 0.92, dashZ: 0.65, driverX: 0.32, eyeY: 1.12, eyeZ: 0.08, headlightY: 0.66 },
  },
  {
    id: 'muscle-hellfire-purple',
    name: 'Hellfire V8 Interceptor',
    modelPrefix: 'muscle_hellfire_v8',
    category: 'muscle',
    tagline: 'Supercharged widebody V8 muscle interceptor with twin hood scoops, halo quads & brutal torque.',
    price: 0,
    unlockedByDefault: true,
    glbPath: '/models/cars/muscle_hellfire_v8_purple.glb',
    defaultColor: '#7c3aed',
    accentColor: '#f1f5f9',
    factoryVariants: [
      { id: 'purple', label: 'Phantom Violet', glbPath: '/models/cars/muscle_hellfire_v8_purple.glb', paintColor: '#7c3aed', accentColor: '#f1f5f9' },
      { id: 'orange', label: 'Inferno Orange', glbPath: '/models/cars/muscle_hellfire_v8_orange.glb', paintColor: '#ea580c', accentColor: '#18181b' },
      { id: 'gunmetal', label: 'Satin Gunmetal', glbPath: '/models/cars/muscle_hellfire_v8_gunmetal.glb', paintColor: '#3f3f46', accentColor: '#ef4444' },
    ],
    dimensions: HELLFIRE_DIMENSIONS,
    stats: {
      topSpeedKmh: 264,
      displayMaxKmh: 150,
      acceleration: 40.5,
      handling: 1.24,
      braking: 41,
      nitroCapacity: 134,
      nitroPower: 1.4,
      mass: 1580,
      maxHealth: 162,
      maxArmor: 126,
      suspensionRest: 0.27,
      suspensionStiffness: 45,
      driftFactor: 1.0,
      offroadGrip: 0.74,
    },
    weaponMount: { mgOffset: [0.46, 0.96, 1.58], missileOffset: [0, 1.4, -0.26] },
    cockpitAnchor: { dashY: 0.96, dashZ: 0.65, driverX: 0.32, eyeY: 1.15, eyeZ: 0.1, headlightY: 0.66 },
  },
  {
    id: 'cyber-titan-slate',
    name: 'Titan X6 Armored',
    modelPrefix: 'cyber_titan_x6',
    category: 'combat',
    tagline: 'Heavy tactical combat interceptor with reinforced ram bumper, roof LED bar & maximum ballistic armor.',
    price: 0,
    unlockedByDefault: true,
    glbPath: '/models/cars/cyber_titan_x6_slate.glb',
    defaultColor: '#334155',
    accentColor: '#06b6d4',
    factoryVariants: [
      { id: 'slate', label: 'Tactical Slate', glbPath: '/models/cars/cyber_titan_x6_slate.glb', paintColor: '#334155', accentColor: '#06b6d4' },
      { id: 'sand', label: 'Desert Ops', glbPath: '/models/cars/cyber_titan_x6_sand.glb', paintColor: '#b49a67', accentColor: '#18181b' },
      { id: 'crimson', label: 'Crimson Strike', glbPath: '/models/cars/cyber_titan_x6_crimson.glb', paintColor: '#991b1b', accentColor: '#f59e0b' },
    ],
    dimensions: TITAN_X6_DIMENSIONS,
    stats: {
      topSpeedKmh: 218,
      displayMaxKmh: 142,
      acceleration: 33.5,
      handling: 1.08,
      braking: 36,
      nitroCapacity: 136,
      nitroPower: 1.34,
      mass: 2420,
      maxHealth: 225,
      maxArmor: 210,
      suspensionRest: 0.4,
      suspensionStiffness: 35,
      driftFactor: 0.89,
      offroadGrip: 1.06,
    },
    weaponMount: { mgOffset: [0.54, 1.24, 1.66], missileOffset: [0, 1.9, -0.55] },
    cockpitAnchor: { dashY: 1.26, dashZ: 0.96, driverX: 0.36, eyeY: 1.54, eyeZ: 0.2, headlightY: 0.9 },
  },
  {
    id: 'car-sierra-red',
    name: 'Sierra GT Turbo',
    modelPrefix: 'car_sierra_sedan',
    category: 'sedan',
    tagline: 'Turbocharged 90s sport sedan with balanced cornering grip and crisp throttle response.',
    price: 0,
    unlockedByDefault: true,
    glbPath: '/models/cars/car_sierra_sedan_red.glb',
    defaultColor: '#be191e',
    accentColor: '#18181b',
    factoryVariants: [
      { id: 'red', label: 'Solaris Red', glbPath: '/models/cars/car_sierra_sedan_red.glb', paintColor: '#be191e', accentColor: '#18181b' },
      { id: 'blue', label: 'Pursuit Blue', glbPath: '/models/cars/car_sierra_sedan_blue.glb', paintColor: '#234696', accentColor: '#18181b' },
      { id: 'green', label: 'Racing Green', glbPath: '/models/cars/car_sierra_sedan_green.glb', paintColor: '#124e3a', accentColor: '#18181b' },
      { id: 'white', label: 'Alpine White', glbPath: '/models/cars/car_sierra_sedan_white.glb', paintColor: '#e8e8eb', accentColor: '#18181b' },
    ],
    dimensions: SIERRA_DIMENSIONS,
    stats: {
      topSpeedKmh: 234,
      displayMaxKmh: 146,
      acceleration: 33,
      handling: 1.2,
      braking: 37,
      nitroCapacity: 116,
      nitroPower: 1.32,
      mass: 1380,
      maxHealth: 120,
      maxArmor: 88,
      suspensionRest: 0.28,
      suspensionStiffness: 42,
      driftFactor: 0.95,
      offroadGrip: 0.76,
    },
    weaponMount: SIERRA_WEAPONS,
  },
  {
    id: 'supercar-wedge-yellow',
    name: 'Apex Wedge V12',
    modelPrefix: 'sports_supercar_wedge',
    category: 'supercar',
    tagline: 'Razor-sharp mid-engine wedge supercar with active rear wing and blistering top speed.',
    price: 0,
    unlockedByDefault: true,
    glbPath: '/models/cars/sports_supercar_wedge_yellow.glb',
    defaultColor: '#f5c30f',
    accentColor: '#18181b',
    factoryVariants: [
      { id: 'yellow', label: 'Solar Yellow', glbPath: '/models/cars/sports_supercar_wedge_yellow.glb', paintColor: '#f5c30f', accentColor: '#18181b' },
      { id: 'red', label: 'Corsa Red', glbPath: '/models/cars/sports_supercar_wedge_red.glb', paintColor: '#c81419', accentColor: '#18181b' },
      { id: 'orange', label: 'Evo Orange', glbPath: '/models/cars/sports_supercar_wedge_orange.glb', paintColor: '#eb6e14', accentColor: '#18181b' },
    ],
    dimensions: SUPERCAR_WEDGE_DIMENSIONS,
    stats: {
      topSpeedKmh: 274,
      displayMaxKmh: 150,
      acceleration: 41.5,
      handling: 1.34,
      braking: 45,
      nitroCapacity: 135,
      nitroPower: 1.4,
      mass: 1270,
      maxHealth: 112,
      maxArmor: 84,
      suspensionRest: 0.22,
      suspensionStiffness: 49,
      driftFactor: 0.98,
      offroadGrip: 0.64,
    },
    weaponMount: { mgOffset: [0.44, 0.72, 1.56], missileOffset: [0, 1.18, -0.38] },
    cockpitAnchor: { dashY: 0.84, dashZ: 0.75, driverX: 0.32, eyeY: 1.0, eyeZ: 0.05, headlightY: 0.5 },
  },
  {
    id: 'gt-fastback-blue',
    name: 'Stallion GT Fastback',
    modelPrefix: 'sports_gt_fastback',
    category: 'muscle',
    tagline: 'Twin-striped V8 fastback muscle coupe with hood blower and effortless drift balance.',
    price: 0,
    unlockedByDefault: true,
    glbPath: '/models/cars/sports_gt_fastback_blue.glb',
    defaultColor: '#1e4696',
    accentColor: '#f0f0f0',
    factoryVariants: [
      { id: 'blue', label: 'Cobalt + White', glbPath: '/models/cars/sports_gt_fastback_blue.glb', paintColor: '#1e4696', accentColor: '#f0f0f0' },
      { id: 'red', label: 'Boss Red + Black', glbPath: '/models/cars/sports_gt_fastback_red.glb', paintColor: '#b9191e', accentColor: '#19191c' },
      { id: 'black', label: 'Midnight + Gold', glbPath: '/models/cars/sports_gt_fastback_black.glb', paintColor: '#1a1a1e', accentColor: '#d2aa28' },
    ],
    dimensions: GT_FASTBACK_DIMENSIONS,
    stats: {
      topSpeedKmh: 254,
      displayMaxKmh: 150,
      acceleration: 36.5,
      handling: 1.19,
      braking: 39,
      nitroCapacity: 126,
      nitroPower: 1.36,
      mass: 1555,
      maxHealth: 150,
      maxArmor: 112,
      suspensionRest: 0.28,
      suspensionStiffness: 44,
      driftFactor: 1.0,
      offroadGrip: 0.73,
    },
    weaponMount: { mgOffset: [0.44, 0.98, 1.56], missileOffset: [0, 1.4, -0.25] },
    cockpitAnchor: { dashY: 0.96, dashZ: 0.6, driverX: 0.32, eyeY: 1.14, eyeZ: 0.12, headlightY: 0.66 },
  },
  {
    id: 'coupe-modern-red',
    name: 'Eclipse RS Coupe',
    modelPrefix: 'sports_coupe_modern',
    category: 'racing',
    tagline: 'Sculpted modern sports coupe with ducktail aero spoiler and razor-clean apex control.',
    price: 0,
    unlockedByDefault: true,
    glbPath: '/models/cars/sports_coupe_modern_red.glb',
    defaultColor: '#be1923',
    accentColor: '#18181b',
    factoryVariants: [
      { id: 'red', label: 'Crimson Corsa', glbPath: '/models/cars/sports_coupe_modern_red.glb', paintColor: '#be1923', accentColor: '#18181b' },
      { id: 'silver', label: 'Alloy Silver', glbPath: '/models/cars/sports_coupe_modern_silver.glb', paintColor: '#a8acb4', accentColor: '#18181b' },
      { id: 'teal', label: 'Coastal Teal', glbPath: '/models/cars/sports_coupe_modern_teal.glb', paintColor: '#28828c', accentColor: '#18181b' },
    ],
    dimensions: COUPE_MODERN_DIMENSIONS,
    stats: {
      topSpeedKmh: 248,
      displayMaxKmh: 150,
      acceleration: 35.8,
      handling: 1.29,
      braking: 41,
      nitroCapacity: 124,
      nitroPower: 1.35,
      mass: 1335,
      maxHealth: 116,
      maxArmor: 88,
      suspensionRest: 0.25,
      suspensionStiffness: 45,
      driftFactor: 0.96,
      offroadGrip: 0.72,
    },
    weaponMount: { mgOffset: [0.42, 0.88, 1.42], missileOffset: [0, 1.34, -0.34] },
    cockpitAnchor: { dashY: 0.94, dashZ: 0.65, driverX: 0.32, eyeY: 1.1, eyeZ: 0.08, headlightY: 0.78 },
  },
  {
    id: 'roadster-red',
    name: 'Riviera 280 Roadster',
    modelPrefix: 'convertible_roadster',
    category: 'sports',
    tagline: 'Open-top twin-seat coastal spider with tan leather cockpit and agile drift balance.',
    price: 0,
    unlockedByDefault: true,
    glbPath: '/models/cars/convertible_roadster_red.glb',
    defaultColor: '#be1c20',
    accentColor: '#c8965a',
    factoryVariants: [
      { id: 'red', label: 'Scarlet Spider', glbPath: '/models/cars/convertible_roadster_red.glb', paintColor: '#be1c20', accentColor: '#c8965a' },
      { id: 'cream', label: 'Boulevard Cream', glbPath: '/models/cars/convertible_roadster_cream.glb', paintColor: '#e4dcbe', accentColor: '#c8965a' },
      { id: 'green', label: 'British Green', glbPath: '/models/cars/convertible_roadster_green.glb', paintColor: '#18543c', accentColor: '#c8965a' },
    ],
    dimensions: ROADSTER_DIMENSIONS,
    stats: {
      topSpeedKmh: 232,
      displayMaxKmh: 147,
      acceleration: 33.2,
      handling: 1.27,
      braking: 38,
      nitroCapacity: 117,
      nitroPower: 1.32,
      mass: 1190,
      maxHealth: 106,
      maxArmor: 80,
      suspensionRest: 0.26,
      suspensionStiffness: 42,
      driftFactor: 0.97,
      offroadGrip: 0.74,
    },
    weaponMount: { mgOffset: [0.42, 0.88, 1.38], missileOffset: [0, 1.0, -1.32] },
    cockpitAnchor: { dashY: 0.92, dashZ: 0.35, driverX: 0.3, eyeY: 1.1, eyeZ: -0.08, headlightY: 0.66, openTop: true },
  },
  {
    id: 'suv-bronco-blue-offroad',
    name: 'Bronco Trail 4x4',
    modelPrefix: 'suv_bronco',
    category: 'suv',
    tagline: 'Lifted full-size 4x4 Bronco with mud tires, tailgate spare, and heavy crash armor.',
    price: 0,
    unlockedByDefault: true,
    glbPath: '/models/cars/suv_bronco_blue_offroad.glb',
    defaultColor: '#3e7084',
    accentColor: '#d4a028',
    factoryVariants: [
      { id: 'blue-offroad', label: 'Baja Blue Offroad', glbPath: '/models/cars/suv_bronco_blue_offroad.glb', paintColor: '#3e7084', accentColor: '#d4a028', wheelColor: '#c89628' },
      { id: 'grey', label: 'Stone Grey', glbPath: '/models/cars/suv_bronco_grey.glb', paintColor: '#aab0ac', accentColor: '#18181b', wheelColor: '#e4e4e7' },
      { id: 'black', label: 'Recon Black', glbPath: '/models/cars/suv_bronco_black.glb', paintColor: '#1e1e22', accentColor: '#334155', wheelColor: '#e4e4e7' },
    ],
    dimensions: BRONCO_OFFROAD_DIMENSIONS,
    stats: {
      topSpeedKmh: 206,
      displayMaxKmh: 136,
      acceleration: 29,
      handling: 1.01,
      braking: 33,
      nitroCapacity: 128,
      nitroPower: 1.27,
      mass: 2240,
      maxHealth: 185,
      maxArmor: 165,
      suspensionRest: 0.4,
      suspensionStiffness: 33,
      driftFactor: 0.87,
      offroadGrip: 1.05,
    },
    weaponMount: BRONCO_WEAPONS,
  },
  {
    id: 'jeep-willys-olive',
    name: 'Trailblazer Willys 4x4',
    modelPrefix: 'jeep_open_willys',
    category: 'offroad',
    tagline: 'Iconic open-top military utility jeep with rollcage, jerry cans, and unstoppable climb grip.',
    price: 0,
    unlockedByDefault: true,
    glbPath: '/models/cars/jeep_open_willys_olive.glb',
    defaultColor: '#566038',
    accentColor: '#3a3426',
    factoryVariants: [
      { id: 'olive', label: 'Military Olive', glbPath: '/models/cars/jeep_open_willys_olive.glb', paintColor: '#566038', accentColor: '#3a3426' },
      { id: 'sand', label: 'Desert Sand', glbPath: '/models/cars/jeep_open_willys_sand.glb', paintColor: '#c4aa73', accentColor: '#3a3426' },
      { id: 'red', label: 'Rescue Red', glbPath: '/models/cars/jeep_open_willys_red.glb', paintColor: '#aa201e', accentColor: '#3a3426' },
    ],
    dimensions: JEEP_WILLYS_DIMENSIONS,
    stats: {
      topSpeedKmh: 188,
      displayMaxKmh: 134,
      acceleration: 29.5,
      handling: 1.1,
      braking: 34,
      nitroCapacity: 118,
      nitroPower: 1.28,
      mass: 1460,
      maxHealth: 168,
      maxArmor: 138,
      suspensionRest: 0.35,
      suspensionStiffness: 38,
      driftFactor: 0.89,
      offroadGrip: 1.0,
    },
    weaponMount: { mgOffset: [0.42, 1.05, 1.15], missileOffset: [0, 1.64, -0.96] },
    cockpitAnchor: { dashY: 1.06, dashZ: 0.14, driverX: 0.3, eyeY: 1.38, eyeZ: -0.3, headlightY: 0.94, openTop: true },
  },
  {
    id: 'buggy-beach-orange',
    name: 'Dune Manx Surf',
    modelPrefix: 'buggy_beach',
    category: 'offroad',
    tagline: 'Lightweight fiberglass beach buggy with exposed flat-four engine and playful sand slides.',
    price: 0,
    unlockedByDefault: true,
    glbPath: '/models/cars/buggy_beach_orange.glb',
    defaultColor: '#f07814',
    accentColor: '#ecece6',
    factoryVariants: [
      { id: 'orange', label: 'Surf Orange', glbPath: '/models/cars/buggy_beach_orange.glb', paintColor: '#f07814', accentColor: '#ecece6' },
      { id: 'turquoise', label: 'Lagoon Teal', glbPath: '/models/cars/buggy_beach_turquoise.glb', paintColor: '#1ea0aa', accentColor: '#ecece6' },
      { id: 'yellow', label: 'Sunburst Yellow', glbPath: '/models/cars/buggy_beach_yellow.glb', paintColor: '#f5cd1e', accentColor: '#ecece6' },
    ],
    dimensions: BEACH_BUGGY_DIMENSIONS,
    stats: {
      topSpeedKmh: 198,
      displayMaxKmh: 138,
      acceleration: 34.5,
      handling: 1.25,
      braking: 35.5,
      nitroCapacity: 120,
      nitroPower: 1.32,
      mass: 755,
      maxHealth: 112,
      maxArmor: 78,
      suspensionRest: 0.3,
      suspensionStiffness: 38,
      driftFactor: 0.97,
      offroadGrip: 0.98,
    },
    weaponMount: { mgOffset: [0.34, 0.74, 0.98], missileOffset: [0, 1.32, -0.78] },
    cockpitAnchor: { dashY: 0.78, dashZ: 0.3, driverX: 0.26, eyeY: 1.06, eyeZ: -0.1, headlightY: 0.66, openTop: true },
  },
  {
    id: 'sandrail-red',
    name: 'Sandstorm Rail 900',
    modelPrefix: 'buggy_dune_sandrail',
    category: 'combat',
    tagline: 'Tubular space-frame assault sandrail with huge rear paddle tires and heavy roll-cage armor.',
    price: 0,
    unlockedByDefault: true,
    glbPath: '/models/cars/buggy_dune_sandrail_red.glb',
    defaultColor: '#c31e1e',
    accentColor: '#c89628',
    factoryVariants: [
      { id: 'red', label: 'Assault Red', glbPath: '/models/cars/buggy_dune_sandrail_red.glb', paintColor: '#c31e1e', accentColor: '#c89628' },
      { id: 'yellow', label: 'Baja Trophy', glbPath: '/models/cars/buggy_dune_sandrail_yellow.glb', paintColor: '#f0c314', accentColor: '#c89628' },
      { id: 'blue', label: 'Interceptor Blue', glbPath: '/models/cars/buggy_dune_sandrail_blue.glb', paintColor: '#1e50aa', accentColor: '#c89628' },
    ],
    dimensions: SANDRAIL_DIMENSIONS,
    stats: {
      topSpeedKmh: 222,
      displayMaxKmh: 146,
      acceleration: 37.5,
      handling: 1.24,
      braking: 38.5,
      nitroCapacity: 128,
      nitroPower: 1.37,
      mass: 980,
      maxHealth: 162,
      maxArmor: 138,
      suspensionRest: 0.36,
      suspensionStiffness: 38,
      driftFactor: 0.96,
      offroadGrip: 1.0,
    },
    weaponMount: { mgOffset: [0.3, 0.78, 1.06], missileOffset: [0, 1.48, -0.2] },
    cockpitAnchor: { dashY: 0.82, dashZ: 0.48, driverX: 0.24, eyeY: 1.12, eyeZ: 0.05, headlightY: 0.66, openTop: true },
  },
  {
    id: 'atv-quad-red',
    name: 'Outlaw 450 Quad',
    modelPrefix: 'atv_quad',
    category: 'offroad',
    tagline: 'Nimble 4x4 trail quad with long-travel coilovers for stunts, beaches, and forest shortcuts.',
    price: 0,
    unlockedByDefault: true,
    glbPath: '/models/cars/atv_quad_red.glb',
    defaultColor: '#be1c1e',
    accentColor: '#c89628',
    factoryVariants: [
      { id: 'red', label: 'Outlaw Red', glbPath: '/models/cars/atv_quad_red.glb', paintColor: '#be1c1e', accentColor: '#c89628' },
      { id: 'green', label: 'Ranger Green', glbPath: '/models/cars/atv_quad_green.glb', paintColor: '#3c6432', accentColor: '#c89628' },
      { id: 'yellow', label: 'Baja Yellow', glbPath: '/models/cars/atv_quad_yellow.glb', paintColor: '#f0be14', accentColor: '#c89628' },
    ],
    dimensions: ATV_QUAD_DIMENSIONS,
    stats: {
      topSpeedKmh: 178,
      displayMaxKmh: 125,
      acceleration: 34.5,
      handling: 1.29,
      braking: 35.5,
      nitroCapacity: 116,
      nitroPower: 1.29,
      mass: 420,
      maxHealth: 96,
      maxArmor: 62,
      suspensionRest: 0.27,
      suspensionStiffness: 36,
      driftFactor: 0.94,
      offroadGrip: 1.0,
    },
    weaponMount: { mgOffset: [0.28, 0.86, 0.68], missileOffset: [0, 0.92, -0.78] },
    cockpitAnchor: { dashY: 0.96, dashZ: 0.44, driverX: 0, eyeY: 1.22, eyeZ: -0.05, headlightY: 0.64, openTop: true },
  },
  {
    id: 'bike-hornet-green',
    name: 'Hornet 650R Naked',
    modelPrefix: 'bike_hornet_naked',
    category: 'bike',
    tagline: 'Track-tuned naked streetfighter motorcycle with gold upside-down forks and rapid sprint.',
    price: 0,
    unlockedByDefault: true,
    glbPath: '/models/cars/bike_hornet_naked_green.glb',
    defaultColor: '#28aa2d',
    accentColor: '#d4a028',
    factoryVariants: [
      { id: 'green', label: 'Venom Green', glbPath: '/models/cars/bike_hornet_naked_green.glb', paintColor: '#28aa2d', accentColor: '#d4a028' },
      { id: 'red', label: 'Street Red', glbPath: '/models/cars/bike_hornet_naked_red.glb', paintColor: '#a01414', accentColor: '#d4a028' },
      { id: 'olive', label: 'Scrambler Olive', glbPath: '/models/cars/bike_hornet_naked_olive.glb', paintColor: '#60662a', accentColor: '#d4a028' },
    ],
    dimensions: HORNET_DIMENSIONS,
    stats: {
      topSpeedKmh: 244,
      displayMaxKmh: 150,
      acceleration: 38,
      handling: 1.35,
      braking: 39,
      nitroCapacity: 130,
      nitroPower: 1.35,
      mass: 355,
      maxHealth: 86,
      maxArmor: 46,
      suspensionRest: 0.25,
      suspensionStiffness: 41,
      driftFactor: 0.97,
      offroadGrip: 0.84,
    },
    weaponMount: BIKE_WEAPONS,
  },
  {
    id: 'bike-bullet-black',
    name: 'Bullet 350 Classic',
    modelPrefix: 'bike_bullet_classic',
    category: 'bike',
    tagline: 'Iconic classic cruiser motorcycle with chrome wire-spoked rims and heritage headlamp.',
    price: 0,
    unlockedByDefault: true,
    glbPath: '/models/cars/bike_bullet_classic_black.glb',
    defaultColor: '#161618',
    accentColor: '#d4d4d8',
    factoryVariants: [
      { id: 'black', label: 'Jet Black', glbPath: '/models/cars/bike_bullet_classic_black.glb', paintColor: '#161618', accentColor: '#d4d4d8' },
      { id: 'maroon', label: 'Royal Maroon', glbPath: '/models/cars/bike_bullet_classic_maroon.glb', paintColor: '#69121e', accentColor: '#d4d4d8' },
      { id: 'armygreen', label: 'Signals Olive', glbPath: '/models/cars/bike_bullet_classic_armygreen.glb', paintColor: '#3e523a', accentColor: '#d4d4d8' },
      { id: 'blue', label: 'Cobalt Roadster', glbPath: '/models/cars/bike_bullet_classic_blue.glb', paintColor: '#1e3773', accentColor: '#d4d4d8' },
    ],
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
  {
    id: 'jeep-expedition',
    name: 'Jeep Expedition',
    modelPrefix: 'jeep_expedition',
    category: 'offroad',
    tagline: 'Short-wheelbase 4×4 with a rear-mounted spare and all-terrain tires.',
    price: 0,
    unlockedByDefault: true,
    glbPath: '/models/cars/jeep_expedition.glb',
    defaultColor: '#ffffff',
    accentColor: '#363639',
    factoryVariants: [
      { id: 'original', label: 'Original', glbPath: '/models/cars/jeep_expedition.glb', paintColor: '#ffffff', accentColor: '#363639' },
      { id: 'desert', label: 'Sand tint', glbPath: '/models/cars/jeep_expedition.glb', paintColor: '#ebb879', accentColor: '#363639' },
      { id: 'slate', label: 'Slate tint', glbPath: '/models/cars/jeep_expedition.glb', paintColor: '#7790a7', accentColor: '#363639' },
    ],
    dimensions: {
      length: 3.87, width: 1.99, height: 1.97, wheelRadius: 0.376,
      wheelWidth: 0.293, wheelBase: 1.117, trackWidth: 0.776,
    },
    stats: {
      topSpeedKmh: 178, displayMaxKmh: 138, acceleration: 27.5, handling: 1.03,
      braking: 35, nitroCapacity: 104, nitroPower: 1.25, mass: 1680,
      maxHealth: 175, maxArmor: 138, suspensionRest: 0.35,
      suspensionStiffness: 39, driftFactor: 0.9, offroadGrip: 1.08,
    },
    weaponMount: { mgOffset: [0.48, 1.19, 1.23], missileOffset: [0, 2.06, -0.91] },
    cockpitAnchor: { dashY: 1.16, dashZ: 0.17, driverX: 0.35, eyeY: 1.53, eyeZ: -0.21, headlightY: 1.02, openTop: false },
  },
];

const LEGACY_VEHICLE_ID_MAP: Record<string, string> = {
  'car-sierra-blue': 'car-sierra-red',
  'car-sierra-green': 'car-sierra-red',
  'car-sierra-white': 'car-sierra-red',
  'suv-bronco-grey': 'suv-bronco-blue-offroad',
  'suv-bronco-black': 'suv-bronco-blue-offroad',
  'bike-hornet-red': 'bike-hornet-green',
  'bike-hornet-olive': 'bike-hornet-green',
  'bike-bullet-maroon': 'bike-bullet-black',
  'bike-bullet-armygreen': 'bike-bullet-black',
  'bike-bullet-blue': 'bike-bullet-black',
  'supercar-wedge-red': 'supercar-wedge-yellow',
  'supercar-wedge-orange': 'supercar-wedge-yellow',
  'gt-fastback-red': 'gt-fastback-blue',
  'gt-fastback-black': 'gt-fastback-blue',
  'coupe-modern-silver': 'coupe-modern-red',
  'coupe-modern-teal': 'coupe-modern-red',
  'roadster-cream': 'roadster-red',
  'roadster-green': 'roadster-red',
  'jeep-willys-sand': 'jeep-willys-olive',
  'jeep-willys-red': 'jeep-willys-olive',
  'atv-quad-green': 'atv-quad-red',
  'atv-quad-yellow': 'atv-quad-red',
  'buggy-beach-turquoise': 'buggy-beach-orange',
  'buggy-beach-yellow': 'buggy-beach-orange',
  'sandrail-yellow': 'sandrail-red',
  'sandrail-blue': 'sandrail-red',
};

export function normalizeVehicleId(id: string): string {
  return LEGACY_VEHICLE_ID_MAP[id] ?? id;
}

export function getVehicleById(id: string): VehicleDefinition {
  const canonicalId = normalizeVehicleId(id);
  return VEHICLES.find((v) => v.id === canonicalId) ?? VEHICLES[0];
}

// Paint variants share the detailed chassis. Keep the compact factory
// files available for the traffic batching path and existing saved builds.
export function playerModelPath(def: VehicleDefinition) {
  return def.id === 'jeep-expedition' ? def.glbPath : '/models/fleet/' + def.modelPrefix + '.glb';
}

export function createDefaultCustomization(vehicleId: string): VehicleCustomization {
  const def = getVehicleById(vehicleId);
  return {
    vehicleId: def.id,
    factoryGlbPath: def.glbPath,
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
    handlingPreset: 'balanced',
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
  const preset = custom?.handlingPreset ?? 'balanced';
  const handlingPresetMult = preset === 'grip' ? 1.18 : preset === 'drift' ? 0.84 : 1.0;
  const driftPresetMult = preset === 'drift' ? 0.72 : preset === 'grip' ? 1.2 : 1.0; // multiplies handbrake grip
  return {
    ...base.stats,
    // Fast real physics top speed while keeping speedometer readout realistic (<= 150 km/h)
    topSpeedKmh: Math.round(base.stats.topSpeedKmh * (1 + u.engine * 0.03)),
    displayMaxKmh: Math.min(150, Math.round(base.stats.displayMaxKmh * (1 + u.engine * 0.02))),
    acceleration: base.stats.acceleration * (1 + u.engine * 0.07),
    handling: base.stats.handling * (1 + u.handling * 0.055) * handlingPresetMult,
    driftFactor: base.stats.driftFactor * driftPresetMult,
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
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- callers still pass stats
export function computeDisplaySpeedKmh(realSpeedMs: number, _stats?: VehicleStats): number {
  return Math.round(Math.abs(realSpeedMs) * 3.6);
}
