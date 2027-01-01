import {
  domainWarpedFbm2D,
  erodedFbmPerlin2D,
  fbmSimplex2D,
  ridgedMultifractal2D,
  simplex2D,
} from './noise';
import { buildCentripetalSplinePoints, sampleRoadFrames, type SampledRoadFrame } from './roadSplines';

export type BiomeId =
  | 'city'
  | 'river'
  | 'industrial'
  | 'coastal'
  | 'snow'
  | 'hill'
  | 'forest'
  | 'countryside'
  | 'desert';

export type SurfaceType = 'asphalt' | 'ice' | 'sand' | 'dirt' | 'grass' | 'concrete' | 'wood';

export type RoadKind =
  | 'highway'
  | 'city'
  | 'bridge'
  | 'tunnel'
  | 'mountain'
  | 'snow'
  | 'dirt'
  | 'drag';

export interface Vec2 {
  x: number;
  z: number;
}

export interface RoadNode {
  x: number;
  y: number;
  z: number;
}

export interface RoadSegmentDef {
  id: string;
  name: string;
  kind: RoadKind;
  width: number;
  points: RoadNode[];
  closed?: boolean;
  /** Bridges and elevated flyovers stay above terrain rather than flattening terrain to them */
  elevated?: boolean;
}

export interface BridgeSpec {
  id: string;
  name: string;
  start: RoadNode;
  end: RoadNode;
  width: number;
  deckY: number;
  style: 'suspension' | 'arch' | 'viaduct' | 'wood';
}

export interface TunnelSpec {
  id: string;
  name: string;
  start: RoadNode;
  end: RoadNode;
  width: number;
  height: number;
  biome: 'hill' | 'snow';
}

export const FREE_DRIVE_START = { x: -245, z: 4.6, heading: Math.PI / 2 };
export const WORLD_HALF_SIZE = 2700;
export const CHUNK_SIZE = 300;
export const CHUNK_GRID_COUNT = (WORLD_HALF_SIZE * 2) / CHUNK_SIZE; // 18 x 18 = 324 chunks (5.4km x 5.4km)
export const WATER_LEVEL = 0;

export interface StuntRampDef {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  rotY: number;
  width: number;
  length: number;
  height: number;
  runwayLength: number;
  color: string;
  kind: 'mega_jump' | 'canyon_leap' | 'pier_launch' | 'alpine_ski' | 'drift_pad';
  rewardHint: number;
}

export interface WorldLandmark {
  id: string;
  name: string;
  kind: 'garage' | 'shop' | 'landmark' | 'park' | 'amusement' | 'colony' | 'mall' | 'market';
  x: number;
  z: number;
  biome: BiomeId;
  description: string;
  /** Facing angle (radians, 0 = +Z) from the garage apron out toward the adjoining street */
  rotY?: number;
  /** World coords of the street-side apron directly in front of the rolling shutter door */
  entryX?: number;
  entryZ?: number;
}

/**
 * Garages are built DIRECTLY flush beside main roads with drive-in street aprons and
 * animated rolling shutter doors facing straight toward the highway lanes.
 */
export const WORLD_LANDMARKS: WorldLandmark[] = [
  {
    id: 'lm-downtown-garage',
    name: 'Downtown Auto Customs',
    kind: 'garage',
    x: 22,
    z: -68,
    entryX: 14,
    entryZ: -68,
    rotY: -Math.PI / 2,
    biome: 'city',
    description: 'Roadside downtown service bay — shutter opens on approach for repair, custom paint & heat clear.',
  },
  {
    id: 'lm-industrial-garage',
    name: 'Westside Customs & Repair',
    kind: 'garage',
    x: -758,
    z: 68,
    entryX: -766,
    entryZ: 68,
    rotY: -Math.PI / 2,
    biome: 'industrial',
    description: 'Flush on Freight Corridor — full body repair, tuning workshop & drops Police heat.',
  },
  {
    id: 'lm-desert-garage',
    name: 'Scorpion Oasis Garage',
    kind: 'garage',
    x: 22,
    z: 924,
    entryX: 14,
    entryZ: 924,
    rotY: -Math.PI / 2,
    biome: 'desert',
    description: 'Highway I-95 roadside bay — repairs armor, opens tuning & clears Wanted stars.',
  },
  {
    id: 'lm-coastal-garage',
    name: 'Harbor Port Garage',
    kind: 'garage',
    x: 1301,
    z: 320,
    entryX: 1293,
    entryZ: 320,
    rotY: -Math.PI / 2,
    biome: 'coastal',
    description: 'On Pacific Coast Highway — animated shutter service bay, customizer & heat clear.',
  },
  {
    id: 'lm-alpine-garage',
    name: 'Frostpeak Alpine Garage',
    kind: 'garage',
    x: 0,
    z: -1382,
    entryX: 0,
    entryZ: -1392,
    rotY: Math.PI,
    biome: 'snow',
    description: 'Roadside alpine circuit station — winter repairs & performance upgrades.',
  },
  {
    id: 'lm-grand-mall',
    name: 'Grand Central Mall',
    kind: 'mall',
    x: 210,
    z: 70,
    biome: 'city',
    description: 'Multi-level downtown shopping mall, plazas and parking deck.',
  },
  {
    id: 'lm-street-market',
    name: 'Horizon Market & Cafes',
    kind: 'market',
    x: 70,
    z: 210,
    biome: 'city',
    description: 'Colorful open street market, diner corners and outdoor cafe terraces.',
  },
  {
    id: 'lm-sunrise-colonies',
    name: 'Sunrise Residential Colony',
    kind: 'colony',
    x: -210,
    z: 210,
    biome: 'city',
    description: 'Tree-lined housing colony with pitched-roof villas, gardens & white picket fences.',
  },
  {
    id: 'lm-public-park',
    name: 'Verdant Central Park',
    kind: 'park',
    x: 210,
    z: -210,
    biome: 'city',
    description: 'City green park with central turquoise fountain plaza, blossom trees & walkways.',
  },
  {
    id: 'lm-amusement-park',
    name: 'Skyline Amusement Park',
    kind: 'amusement',
    x: 520,
    z: 232,
    biome: 'city',
    description: 'Giant spinning Ferris wheel, carousel pavilion, drop tower & pedestrian boardwalk plaza.',
  },
  {
    id: 'lm-civic-hospital',
    name: 'Civic Dome & Metro Hospital',
    kind: 'landmark',
    x: -210,
    z: -210,
    biome: 'city',
    description: 'Columned civic dome landmark alongside the Metro Hospital helipad.',
  },
  {
    id: 'lm-frostpeak-lodge',
    name: 'Frostpeak Alpine Peaks',
    kind: 'landmark',
    x: 180,
    z: -1460,
    biome: 'snow',
    description: 'Snowy alpine ski village and high-altitude pine pass.',
  },
  {
    id: 'lm-sunvalley-market',
    name: 'Sunvalley Farm & Windmill',
    kind: 'shop',
    x: -1480,
    z: -120,
    biome: 'countryside',
    description: 'Countryside farmstead with red barn, spinning windmill & village market.',
  },
  {
    id: 'lm-redwood-lake',
    name: 'Redwood Timber Lake',
    kind: 'landmark',
    x: -1120,
    z: -960,
    biome: 'forest',
    description: 'Clear forest lakes, wooden cabins and scenic off-road trails.',
  },
  {
    id: 'lm-red-canyon',
    name: 'Red Canyon Outer Loop',
    kind: 'landmark',
    x: 0,
    z: 1960,
    biome: 'desert',
    description: 'Southern canyon dunes, stunt runway jumps & desert highway.',
  },
  {
    id: 'lm-alpine-glacier',
    name: 'Highland Crest Scenic Pass',
    kind: 'landmark',
    x: 180,
    z: -2160,
    biome: 'snow',
    description: 'High mountain ridge overlooking the entire alpine valley.',
  },
];

/**
 * Dedicated Stunt Parks & Paved Launch Runways (never placed inside regular AI traffic lanes!).
 * Every zone has a full paved approach runway, speed boost pads, jump ramp, and sky ring bonus,
 * and appears directly on both World Map and Circular Minimap.
 */
export const STUNT_RAMPS: StuntRampDef[] = [
  {
    id: 'ramp-downtown-runway',
    name: 'Metro Skyline Stunt Runway',
    x: 210,
    y: 2.0,
    z: -336,
    rotY: Math.PI / 2,
    width: 11,
    length: 20,
    height: 3.6,
    runwayLength: 76,
    color: '#8b5cf6',
    kind: 'mega_jump',
    rewardHint: 300,
  },
  {
    id: 'ramp-amusement',
    name: 'Carnival Pier Sky Runway',
    x: 425,
    y: 2.0,
    z: 210,
    rotY: Math.PI / 2,
    width: 11,
    length: 20,
    height: 3.8,
    runwayLength: 72,
    color: '#f59e0b',
    kind: 'mega_jump',
    rewardHint: 320,
  },
  {
    id: 'ramp-harbor',
    name: 'Pacific Airstrip Mega Jump',
    x: 1120,
    y: 2.2,
    z: 520,
    rotY: 0,
    width: 13,
    length: 24,
    height: 4.5,
    runwayLength: 110,
    color: '#06b6d4',
    kind: 'pier_launch',
    rewardHint: 400,
  },
  {
    id: 'ramp-desert-canyon',
    name: 'Scorpion Gorge Canyon Runway',
    x: -140,
    y: 14.0,
    z: 1475,
    rotY: Math.PI / 2,
    width: 12,
    length: 24,
    height: 4.6,
    runwayLength: 88,
    color: '#ef4444',
    kind: 'canyon_leap',
    rewardHint: 420,
  },
  {
    id: 'ramp-industrial',
    name: 'Freight Yard Vault Strip',
    x: -635,
    y: 2.0,
    z: 215,
    rotY: Math.PI,
    width: 10,
    length: 19,
    height: 3.5,
    runwayLength: 68,
    color: '#10b981',
    kind: 'mega_jump',
    rewardHint: 280,
  },
  {
    id: 'ramp-alpine',
    name: 'Frostpeak Alpine Air Runway',
    x: 185,
    y: 51.0,
    z: -1505,
    rotY: -Math.PI / 2,
    width: 11,
    length: 22,
    height: 4.2,
    runwayLength: 80,
    color: '#38bdf8',
    kind: 'alpine_ski',
    rewardHint: 380,
  },
];

// Deterministic fast 2D noise delegates to Simplex / Perlin engine
function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function valueNoise2D(x: number, z: number): number {
  return simplex2D(x, z) * 0.5 + 0.5;
}

export function fbm2D(x: number, z: number, octaves = 4): number {
  return fbmSimplex2D(x, z, octaves);
}

export function getRiverCenterZ(x: number): number {
  return -560 + Math.sin(x * 0.0028) * 58 + Math.cos(x * 0.0012) * 28;
}

export function getRiverHalfWidth(x: number): number {
  const mouthExpand = clamp((x - 950) / 500, 0, 1) * 55;
  return 54 + mouthExpand + Math.sin(x * 0.006) * 8;
}

export function getCoastlineX(z: number): number {
  return 1780 + Math.sin(z * 0.0022) * 58 + Math.cos(z * 0.0055) * 22;
}

export const FOREST_LAKES = [
  { x: -1120, z: -960, radius: 92, waterY: 2.2 },
  { x: -780, z: -1120, radius: 68, waterY: 2.6 },
];

/**
 * Determine primary biome at world coordinates (x, z).
 */
export function getBiomeAt(x: number, z: number): BiomeId {
  const riverZ = getRiverCenterZ(x);
  const riverHalfW = getRiverHalfWidth(x);
  if (x < getCoastlineX(z) + 40 && Math.abs(z - riverZ) < riverHalfW + 14) {
    return 'river';
  }

  if (z < -1260 && x > -1020 && x < 1060) return 'snow';
  if (x > 1060) return 'coastal';
  if (z > 440) return 'desert';

  if (z >= -1260 && z < -620) {
    if (x >= -460 && x <= 620) return 'hill';
    if (x < -460) return 'forest';
    return 'countryside';
  }
  if (z < -1260 && x <= -1020) return 'forest';

  // Central belt (-620 .. 440)
  if (x >= -430 && x <= 430 && z >= -420 && z <= 440) {
    return 'city';
  }
  if (x < -430 && x >= -1140 && z >= -420 && z <= 440) {
    return 'industrial';
  }
  if (x < -1140 || (x > 430 && x <= 1060 && z < -200)) {
    return 'countryside';
  }
  if (x > 430 && x <= 1060) {
    return 'city';
  }
  return 'countryside';
}

export const BIOME_DISPLAY_NAMES: Record<BiomeId, string> = {
  city: 'Metropolitan Downtown',
  river: 'Grand River & Bridges',
  industrial: 'Westside Industrial Zone',
  coastal: 'Pacific Coast & Port',
  snow: 'Frostpeak Alpine Range',
  hill: 'Emerald Hill Station',
  forest: 'Redwood Timberlands',
  countryside: 'Sunvalley Countryside',
  desert: 'Scorpion Red Desert',
};

// =========================================================================
// BRIDGES & TUNNELS
// =========================================================================

export const BRIDGES: BridgeSpec[] = [
  {
    id: 'bridge-central-suspension',
    name: 'Apex Golden Suspension Bridge',
    start: { x: 0, y: 2.0, z: -420 },
    end: { x: 0, y: 2.0, z: -700 },
    width: 22,
    deckY: 11.5,
    style: 'suspension',
  },
  {
    id: 'bridge-west-arch',
    name: 'Timberline Steel Arch Bridge',
    start: { x: -780, y: 2.5, z: -400 },
    end: { x: -780, y: 2.5, z: -720 },
    width: 20,
    deckY: 9.5,
    style: 'arch',
  },
  {
    id: 'bridge-east-viaduct',
    name: 'Harbor Bay Viaduct Bridge',
    start: { x: 960, y: 2.0, z: -420 },
    end: { x: 960, y: 2.0, z: -740 },
    width: 22,
    deckY: 10.5,
    style: 'viaduct',
  },
  {
    id: 'bridge-country-wood',
    name: 'Millbrook Crossing',
    start: { x: -1360, y: 3.0, z: -460 },
    end: { x: -1360, y: 3.0, z: -690 },
    width: 14,
    deckY: 7.5,
    style: 'wood',
  },
];

export const TUNNELS: TunnelSpec[] = [];

// =========================================================================
// SMOOTH INTERCONNECTED ROAD NETWORK (Clean curves, zero dead-end stubs!)
// =========================================================================

function smoothCurvePoints(pts: RoadNode[], subPerSeg = 4, closed = false): RoadNode[] {
  return buildCentripetalSplinePoints(pts, subPerSeg, closed);
}

export const ROAD_NETWORK: RoadSegmentDef[] = [
  // Central North-South Spine
  {
    id: 'ns-spine-south',
    name: 'Grand Central Avenue South',
    kind: 'city',
    width: 22,
    points: [
      { x: 0, y: 5, z: 960 },
      { x: 0, y: 3, z: 540 },
      { x: 0, y: 2, z: 420 },
      { x: 0, y: 2, z: 280 },
      { x: 0, y: 2, z: 140 },
      { x: 0, y: 2, z: 0 },
      { x: 0, y: 2, z: -140 },
      { x: 0, y: 2, z: -280 },
      { x: 0, y: 2, z: -420 },
    ],
  },
  {
    id: 'ns-bridge-central',
    name: 'Apex Golden Suspension Bridge',
    kind: 'bridge',
    width: 22,
    elevated: true,
    points: [
      { x: 0, y: 2, z: -420 },
      { x: 0, y: 11.5, z: -500 },
      { x: 0, y: 11.5, z: -620 },
      { x: 0, y: 2, z: -700 },
    ],
  },
  {
    id: 'ns-hill-ascent',
    name: 'Hill Station Expressway',
    kind: 'mountain',
    width: 18,
    points: smoothCurvePoints(
      [
        { x: 0, y: 2, z: -700 },
        { x: 0, y: 8, z: -820 },
        { x: 0, y: 18, z: -980 },
        { x: 0, y: 27, z: -1150 },
        { x: -165, y: 36, z: -1235 },
        { x: -240, y: 42, z: -1370 },
      ],
      3
    ),
  },
  // Clean non-self-intersecting Frostpeak Alpine Circuit
  {
    id: 'snow-summit-loop',
    name: 'Frostpeak Alpine Circuit',
    kind: 'snow',
    width: 16,
    closed: true,
    points: smoothCurvePoints(
      [
        { x: -240, y: 42, z: -1370 },
        { x: 0, y: 42, z: -1405 },
        { x: 180, y: 42, z: -1450 },
        { x: 520, y: 36, z: -1290 },
        { x: 960, y: 30, z: -1280 },
        { x: 850, y: 46, z: -1520 },
        { x: 520, y: 54, z: -1620 },
        { x: -340, y: 56, z: -1660 },
        { x: -840, y: 46, z: -1560 },
        { x: -940, y: 32, z: -1360 },
        { x: -580, y: 35, z: -1340 },
      ],
      3,
      true
    ),
  },

  // East-West Cross-World Boulevard
  {
    id: 'ew-boulevard',
    name: 'Horizon Crosstown Boulevard',
    kind: 'highway',
    width: 22,
    points: [
      { x: -2380, y: 5, z: 0 },
      { x: -1480, y: 4, z: 0 },
      { x: -1100, y: 3, z: 0 },
      { x: -780, y: 2.5, z: 0 },
      { x: -420, y: 2, z: 0 },
      { x: -280, y: 2, z: 0 },
      { x: -140, y: 2, z: 0 },
      { x: 0, y: 2, z: 0 },
      { x: 140, y: 2, z: 0 },
      { x: 280, y: 2, z: 0 },
      { x: 420, y: 2, z: 0 },
      { x: 820, y: 2, z: 0 },
      { x: 1120, y: 2.1, z: 0 },
      { x: 1280, y: 2, z: 0 },
      { x: 1620, y: 2.2, z: 0 },
    ],
  },

  // City Grid Streets (crisp 90-degree metro avenues intersecting cleanly)
  {
    id: 'city-ring-road',
    name: 'Metro Inner Beltway',
    kind: 'city',
    width: 18,
    closed: true,
    points: [
      { x: -280, y: 2, z: -280 },
      { x: 280, y: 2, z: -280 },
      { x: 280, y: 2, z: 280 },
      { x: -280, y: 2, z: 280 },
    ],
  },
  {
    id: 'city-ave-west',
    name: 'West Midtown Street',
    kind: 'city',
    width: 16,
    points: [
      { x: -140, y: 2, z: -280 },
      { x: -140, y: 2, z: 280 },
    ],
  },
  {
    id: 'city-ave-east',
    name: 'East Midtown Street',
    kind: 'city',
    width: 16,
    points: [
      { x: 140, y: 2, z: -280 },
      { x: 140, y: 2, z: 280 },
    ],
  },
  {
    id: 'city-st-north',
    name: 'North Commerce Ave',
    kind: 'city',
    width: 16,
    points: [
      { x: -380, y: 2, z: -140 },
      { x: 380, y: 2, z: -140 },
    ],
  },
  {
    id: 'city-st-south',
    name: 'Market & Amusement Avenue',
    kind: 'city',
    width: 16,
    points: smoothCurvePoints(
      [
        { x: -380, y: 2, z: 140 },
        { x: 0, y: 2, z: 140 },
        { x: 280, y: 2, z: 140 },
        { x: 520, y: 2, z: 144 },
        { x: 700, y: 2, z: 128 },
        { x: 820, y: 2, z: 0 },
      ],
      3
    ),
  },
  // Smooth Curved Inter-Biome Southern Highway Loop
  {
    id: 'grand-highway-south',
    name: 'Desert Interstate 95',
    kind: 'highway',
    width: 24,
    points: smoothCurvePoints(
      [
        { x: -780, y: 2.5, z: 0 },
        { x: -780, y: 4, z: 540 },
        { x: -420, y: 6, z: 860 },
        { x: 0, y: 5, z: 960 },
        { x: 480, y: 6, z: 880 },
        { x: 960, y: 4, z: 640 },
        { x: 1280, y: 2.5, z: 320 },
      ],
      4
    ),
  },
  {
    id: 'coastal-highway',
    name: 'Pacific Coast Highway',
    kind: 'highway',
    width: 20,
    points: smoothCurvePoints(
      [
        { x: 1280, y: 2.5, z: 1240 },
        { x: 1280, y: 2.5, z: 320 },
        { x: 1280, y: 2, z: 0 },
        { x: 1260, y: 2.5, z: -420 },
        { x: 960, y: 2, z: -420 },
      ],
      3
    ),
  },
  {
    id: 'bridge-east-viaduct-road',
    name: 'Harbor Bay Viaduct',
    kind: 'bridge',
    width: 20,
    elevated: true,
    points: [
      { x: 960, y: 2, z: -420 },
      { x: 960, y: 10.5, z: -500 },
      { x: 960, y: 10.5, z: -640 },
      { x: 960, y: 2, z: -740 },
    ],
  },
  {
    id: 'northeast-foothills-hwy',
    name: 'Sunrise Foothills Highway',
    kind: 'highway',
    width: 18,
    points: smoothCurvePoints(
      [
        { x: 960, y: 2, z: -740 },
        { x: 980, y: 12, z: -1020 },
        { x: 960, y: 30, z: -1280 },
      ],
      3
    ),
  },
  {
    id: 'bridge-west-arch-road',
    name: 'Timberline Steel Arch Bridge',
    kind: 'bridge',
    width: 20,
    elevated: true,
    points: [
      { x: -780, y: 2.5, z: -400 },
      { x: -780, y: 9.5, z: -490 },
      { x: -780, y: 9.5, z: -630 },
      { x: -780, y: 2.5, z: -720 },
    ],
  },
  {
    id: 'industrial-north-south',
    name: 'Industrial Freight Corridor',
    kind: 'highway',
    width: 20,
    points: [
      { x: -780, y: 2.5, z: 0 },
      { x: -780, y: 2.5, z: -400 },
    ],
  },
  {
    id: 'forest-highway',
    name: 'Redwood Scenic Parkway',
    kind: 'mountain',
    width: 16,
    points: smoothCurvePoints(
      [
        { x: -780, y: 2.5, z: -720 },
        { x: -940, y: 8, z: -960 },
        { x: -940, y: 32, z: -1360 },
      ],
      4
    ),
  },

  // Countryside Loop + Millbrook Wood Bridge (smoothed turns)
  {
    id: 'countryside-loop',
    name: 'Sunvalley Farm Road',
    kind: 'city',
    width: 14,
    points: smoothCurvePoints(
      [
        { x: -1100, y: 3, z: 0 },
        { x: -1480, y: 4, z: 0 },
        { x: -1480, y: 5, z: -320 },
        { x: -1360, y: 3, z: -460 },
      ],
      3
    ),
  },
  {
    id: 'bridge-country-wood-road',
    name: 'Millbrook Bridge',
    kind: 'bridge',
    width: 14,
    elevated: true,
    points: [
      { x: -1360, y: 3, z: -460 },
      { x: -1360, y: 7.5, z: -530 },
      { x: -1360, y: 7.5, z: -620 },
      { x: -1360, y: 3, z: -690 },
    ],
  },
  {
    id: 'forest-dirt-trail',
    name: 'Woodland Off-Road Trail',
    kind: 'dirt',
    width: 12,
    points: smoothCurvePoints(
      [
        { x: -1360, y: 3, z: -690 },
        { x: -1360, y: 8, z: -980 },
        { x: -1220, y: 8.5, z: -975 },
        { x: -940, y: 8, z: -960 },
      ],
      3
    ),
  },

  // Desert Dune Off-Road Rally Trail
  {
    id: 'desert-rally-trail',
    name: 'Scorpion Canyon Trail',
    kind: 'dirt',
    width: 14,
    points: smoothCurvePoints(
      [
        { x: -420, y: 6, z: 860 },
        { x: -640, y: 11, z: 1240 },
        { x: -140, y: 14, z: 1475 },
        { x: 520, y: 12, z: 1360 },
        { x: 960, y: 7, z: 1080 },
        { x: 1280, y: 2.5, z: 1240 },
      ],
      4
    ),
  },

  // Hill Switchback Scenic Road
  {
    id: 'hill-switchback',
    name: 'Emerald Peak Switchbacks',
    kind: 'mountain',
    width: 14,
    points: smoothCurvePoints(
      [
        { x: 0, y: 8, z: -820 },
        { x: 320, y: 24, z: -860 },
        { x: 460, y: 38, z: -1020 },
        { x: 260, y: 46, z: -1120 },
        { x: 520, y: 36, z: -1290 },
      ],
      4
    ),
  },

  // Coastal Drag Strip & Stunt Airstrip (Clean orthogonal T-junction south end)
  {
    id: 'coastal-drag-strip',
    name: 'Pacific Airstrip & Drag Runway',
    kind: 'drag',
    width: 24,
    points: [
      { x: 1120, y: 2.1, z: 0 },
      { x: 1120, y: 2.2, z: 520 },
      { x: 1120, y: 2.5, z: 1080 },
      { x: 1120, y: 2.5, z: 1240 },
      { x: 1280, y: 2.5, z: 1240 },
    ],
  },

  // Outer 5.4km Horizon Loops (connected end-to-end with zero dead stubs!)
  {
    id: 'outer-snow-glacier',
    name: 'Glacier Ridge High Pass',
    kind: 'snow',
    width: 16,
    points: smoothCurvePoints(
      [
        { x: -340, y: 56, z: -1660 },
        { x: -580, y: 60, z: -2060 },
        { x: 180, y: 62, z: -2180 },
        { x: 980, y: 54, z: -2020 },
        { x: 520, y: 54, z: -1620 },
      ],
      4
    ),
  },
  {
    id: 'outer-desert-canyon',
    name: 'Red Canyon Outer Loop',
    kind: 'highway',
    width: 18,
    points: smoothCurvePoints(
      [
        { x: -140, y: 14, z: 1475 },
        { x: -860, y: 16, z: 1880 },
        { x: 0, y: 18, z: 2240 },
        { x: 880, y: 14, z: 1920 },
        { x: 520, y: 12, z: 1360 },
      ],
      4
    ),
  },
  {
    id: 'outer-west-countryside',
    name: 'Sunvalley West Expressway',
    kind: 'dirt',
    width: 14,
    points: smoothCurvePoints(
      [
        { x: -2380, y: 5, z: 0 },
        { x: -2240, y: 9, z: -920 },
        { x: -1360, y: 8, z: -980 },
      ],
      4
    ),
  },
  {
    id: 'outer-west-south-trail',
    name: 'Badlands Dirt Connector',
    kind: 'dirt',
    width: 14,
    points: smoothCurvePoints(
      [
        { x: -2380, y: 5, z: 0 },
        { x: -2140, y: 10, z: 980 },
        { x: -860, y: 16, z: 1880 },
      ],
      4
    ),
  },
  {
    id: 'outer-coastal-bluff',
    name: 'Pacific Boardwalk Loop',
    kind: 'city',
    width: 16,
    points: smoothCurvePoints(
      [
        { x: 1260, y: 2.5, z: -420 },
        { x: 1620, y: 2.2, z: -340 },
        { x: 1620, y: 2.2, z: 0 },
        { x: 1620, y: 2.2, z: 860 },
        { x: 1280, y: 2.5, z: 1240 },
      ],
      4
    ),
  },
];

// =========================================================================
// ROAD DISTANCE & HEIGHT PROJECTION
// =========================================================================

export interface ClosestRoadInfo {
  distance: number;
  segment: RoadSegmentDef;
  projectedY: number;
  width: number;
  tangentX: number;
  tangentZ: number;
  /** Signed lateral distance from road centerline (+ = right side) */
  lateralOffset: number;
  /** Superelevation bank angle in radians */
  bankAngle: number;
}

interface CachedRoadSpline {
  seg: RoadSegmentDef;
  frames: SampledRoadFrame[];
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

let roadSplineCache: CachedRoadSpline[] | null = null;

export function getRoadBankMaxAngle(kind: RoadKind, elevated?: boolean): number {
  if (elevated || kind === 'city' || kind === 'bridge' || kind === 'tunnel' || kind === 'drag') {
    return 0;
  }
  if (kind === 'mountain' || kind === 'snow') return 0.052; // ~3.0 deg switchback camber
  if (kind === 'highway') return 0.04;
  return 0.024;
}

export function getRoadSplineCache(): CachedRoadSpline[] {
  if (roadSplineCache) return roadSplineCache;
  roadSplineCache = ROAD_NETWORK.map((seg) => {
    const stepDist = seg.elevated ? 20 : 12;
    const frames = sampleRoadFrames(
      seg.points,
      Boolean(seg.closed),
      stepDist,
      getRoadBankMaxAngle(seg.kind, seg.elevated)
    );
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const f of frames) {
      if (f.x < minX) minX = f.x;
      if (f.x > maxX) maxX = f.x;
      if (f.z < minZ) minZ = f.z;
      if (f.z > maxZ) maxZ = f.z;
    }
    return { seg, frames, minX: minX - 60, maxX: maxX + 60, minZ: minZ - 60, maxZ: maxZ + 60 };
  });
  return roadSplineCache;
}

function closestPointOnFrameSegment2D(
  px: number,
  pz: number,
  a: SampledRoadFrame,
  b: SampledRoadFrame
): { distSq: number; y: number; tx: number; tz: number; lateral: number; bankAngle: number } {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) {
    const ox = px - a.x;
    const oz = pz - a.z;
    return {
      distSq: ox * ox + oz * oz,
      y: a.y,
      tx: a.tx,
      tz: a.tz,
      lateral: ox * a.rx + oz * a.rz,
      bankAngle: a.bankAngle,
    };
  }
  const t = clamp(((px - a.x) * dx + (pz - a.z) * dz) / lenSq, 0, 1);
  const cx = a.x + dx * t;
  const cz = a.z + dz * t;
  const ox = px - cx;
  const oz = pz - cz;
  const invLen = 1 / Math.sqrt(lenSq);
  const tx = dx * invLen;
  const tz = dz * invLen;
  const rx = -tz;
  const rz = tx;
  return {
    distSq: ox * ox + oz * oz,
    y: lerp(a.y, b.y, t),
    tx,
    tz,
    lateral: ox * rx + oz * rz,
    bankAngle: lerp(a.bankAngle, b.bankAngle, t),
  };
}

function closestPointOnSegment2D(
  px: number,
  pz: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number
): { distSq: number; y: number; tx: number; tz: number } {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) {
    const ox = px - ax;
    const oz = pz - az;
    return { distSq: ox * ox + oz * oz, y: ay, tx: 0, tz: 1 };
  }
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / lenSq, 0, 1);
  const cx = ax + dx * t;
  const cz = az + dz * t;
  const ox = px - cx;
  const oz = pz - cz;
  const invLen = 1 / Math.sqrt(lenSq);
  return {
    distSq: ox * ox + oz * oz,
    y: lerp(ay, by, t),
    tx: dx * invLen,
    tz: dz * invLen,
  };
}

export function getClosestRoad(
  x: number,
  z: number,
  includeElevated = true
): ClosestRoadInfo | null {
  const splines = getRoadSplineCache();
  let bestDistSq = Infinity;
  let bestSegment: RoadSegmentDef | null = null;
  let bestY = 0;
  let bestTx = 0;
  let bestTz = 1;
  let bestLateral = 0;
  let bestBank = 0;

  for (let s = 0; s < splines.length; s++) {
    const entry = splines[s];
    const seg = entry.seg;
    if (!includeElevated && seg.elevated) continue;
    if (x < entry.minX || x > entry.maxX || z < entry.minZ || z > entry.maxZ) continue;

    const frames = entry.frames;
    const count = seg.closed ? frames.length : frames.length - 1;
    for (let i = 0; i < count; i++) {
      const a = frames[i];
      const b = frames[(i + 1) % frames.length];
      const minX = Math.min(a.x, b.x) - 45;
      const maxX = Math.max(a.x, b.x) + 45;
      const minZ = Math.min(a.z, b.z) - 45;
      const maxZ = Math.max(a.z, b.z) + 45;
      if (x < minX || x > maxX || z < minZ || z > maxZ) continue;

      const hit = closestPointOnFrameSegment2D(x, z, a, b);
      if (hit.distSq < bestDistSq) {
        bestDistSq = hit.distSq;
        bestSegment = seg;
        bestY = hit.y;
        bestTx = hit.tx;
        bestTz = hit.tz;
        bestLateral = hit.lateral;
        bestBank = hit.bankAngle;
      }
    }
  }

  if (!bestSegment) return null;
  return {
    distance: Math.sqrt(bestDistSq),
    segment: bestSegment,
    projectedY: bestY,
    width: bestSegment.width,
    tangentX: bestTx,
    tangentZ: bestTz,
    lateralOffset: bestLateral,
    bankAngle: bestBank,
  };
}

/**
 * Pure analytical terrain heightmap at (x, z) using multi-octave Perlin/Simplex FBM,
 * domain warping, ridged multifractals, and slope erosion damping — while keeping urban
 * hubs and ground roads smoothly contoured with banked shoulders.
 */
export function getTerrainHeight(x: number, z: number): number {
  const nWarp = domainWarpedFbm2D(x * 0.00125, z * 0.00125, 0.78, 4);
  const nErode = erodedFbmPerlin2D(x * 0.0038 + 14.3, z * 0.0038 - 7.9, 4);
  const nMicro = fbmSimplex2D(x * 0.011 - 5.1, z * 0.011 + 3.4, 2);

  // Subtle organic coordinate warp outside urban hubs so biome foothills feel natural
  const edgeWarpX = simplex2D(x * 0.0009, z * 0.0009) * 95;
  const edgeWarpZ = simplex2D(x * 0.0009 + 31.2, z * 0.0009 - 19.4) * 95;
  const wx = x + edgeWarpX * 0.65;
  const wz = z + edgeWarpZ * 0.65;

  const snowMask =
    clamp((-wz - 1220) / 280, 0, 1) *
    clamp((wx + 1140) / 300, 0, 1) *
    clamp((1180 - wx) / 300, 0, 1);
  const hillMask =
    clamp((wx + 530) / 220, 0, 1) *
    clamp((650 - wx) / 220, 0, 1) *
    clamp((-wz - 640) / 220, 0, 1) *
    clamp((wz + 1320) / 220, 0, 1);
  const desertMask = clamp((wz - 420) / 260, 0, 1) * clamp((1120 - wx) / 280, 0, 1);
  const forestMask =
    clamp((-wx - 450) / 220, 0, 1) *
    clamp((-wz - 640) / 200, 0, 1) *
    clamp((wz + 1340) / 220, 0, 1);
  const cityFlatMask =
    clamp((460 - Math.abs(x)) / 140, 0, 1) * clamp((450 - Math.abs(z)) / 140, 0, 1);
  const indFlatMask =
    clamp((-420 - x) / 120, 0, 1) *
    clamp((x + 1140) / 120, 0, 1) *
    clamp((450 - Math.abs(z)) / 140, 0, 1);

  let h = 3.2 + nWarp * 7.8 + nErode * 2.8 + nMicro * 0.55;

  const urbanWeight = Math.max(cityFlatMask, indFlatMask);
  h = lerp(h, 2.0, urbanWeight);

  if (desertMask > 0.001) {
    // Windward asymmetric sand dunes + eroded sandstone outcrops
    const dunePhase = x * 0.0175 + z * 0.0055 + nWarp * 2.6;
    const barchan = Math.pow(0.5 + 0.5 * Math.sin(dunePhase), 1.35) * 2 - 1;
    const dunes = barchan * 6.2 + Math.abs(nWarp) * 19 + nErode * 4.5 + 4.8;
    h = lerp(h, dunes, desertMask);
  }

  if (forestMask > 0.001) {
    const forestH = 7.5 + nWarp * 15 + nErode * 5.8 + nMicro * 1.1;
    h = lerp(h, forestH, forestMask);
  }

  if (hillMask > 0.001) {
    const hillRidge = ridgedMultifractal2D(x * 0.0019 + 4.7, z * 0.0019 - 2.3, 3);
    const hillH = 21 + hillRidge * 38 + nErode * 8.5 + nMicro * 1.2;
    h = lerp(h, hillH, hillMask);
  }

  if (snowMask > 0.001) {
    const alpineRidge = ridgedMultifractal2D(x * 0.0021 - 4.2, z * 0.0021 + 8.1, 4);
    const snowH = 38 + alpineRidge * 84 + nErode * 9.5 + nMicro * 1.4;
    h = lerp(h, snowH, snowMask);
  }

  // Carve River Channel underneath bridges with smooth eroded banks
  const riverZ = getRiverCenterZ(x);
  const riverHalfW = getRiverHalfWidth(x);
  const distRiver = Math.abs(z - riverZ);
  if (distRiver < riverHalfW + 34) {
    const bankT = clamp((distRiver - riverHalfW) / 34, 0, 1);
    const riverbed = -6.4 + nErode * 0.9;
    h = lerp(riverbed, h, smoothstep(bankT));
  }

  // Carve Forest Lakes
  for (const lake of FOREST_LAKES) {
    const dx = x - lake.x;
    const dz = z - lake.z;
    const dist = Math.sqrt(dx * dx + dz * dz);
    if (dist < lake.radius + 30) {
      const t = smoothstep(clamp((dist - lake.radius) / 30, 0, 1));
      h = lerp(lake.waterY - 3.4, h, t);
    }
  }

  // Carve Eastern Ocean Coastline with coastal headland relief
  const coastX = getCoastlineX(z);
  if (x > coastX - 90) {
    const beachT = clamp((x - (coastX - 90)) / 145, 0, 1);
    const seaBed = lerp(2.6, -9.8, smoothstep(beachT)) + nMicro * 0.35;
    if (x > coastX - 25) {
      h = seaBed;
    } else {
      const blend = smoothstep(clamp((x - (coastX - 90)) / 65, 0, 1));
      h = lerp(h, seaBed, blend);
    }
  }

  // Flatten terrain smoothly onto ground roads & banked shoulders (zero mountain/snow clipping)
  const closestRoad = getClosestRoad(x, z, false);
  if (closestRoad) {
    const halfW = closestRoad.width * 0.5 + 5.5;
    const isSteepBiomeRoad =
      closestRoad.segment.kind === 'snow' || closestRoad.segment.kind === 'mountain';
    const shoulderWidth = isSteepBiomeRoad ? 26 : 16;
    const shoulder = halfW + shoulderWidth;
    if (closestRoad.distance < shoulder) {
      const clampedLat = clamp(closestRoad.lateralOffset, -halfW, halfW);
      const bankLift = clampedLat * Math.sin(closestRoad.bankAngle);
      const u = clamp((closestRoad.distance - halfW) / shoulderWidth, 0, 1);
      // Quintic C2 smootherstep keeps zero slope directly outside the carved roadbed
      const quintic = u * u * u * (u * (u * 6 - 15) + 10);
      const roadBlend = 1 - quintic;
      h = lerp(h, closestRoad.projectedY + bankLift, roadBlend);
    }
  }

  return h;
}

/**
 * Returns the highest driveable surface (ground terrain OR bridge/flyover deck) at (x, z).
 */
export function getDriveableSurfaceHeight(x: number, z: number): {
  height: number;
  surface: SurfaceType;
  road: ClosestRoadInfo | null;
} {
  const terrainY = getTerrainHeight(x, z);
  const anyRoad = getClosestRoad(x, z, true);

  if (anyRoad && anyRoad.distance <= anyRoad.width * 0.56) {
    const kind = anyRoad.segment.kind;
    let surface: SurfaceType = 'asphalt';
    if (kind === 'snow') surface = 'ice';
    else if (kind === 'dirt') surface = 'dirt';
    else if (kind === 'bridge') surface = anyRoad.segment.id.includes('wood') ? 'wood' : 'asphalt';
    else if (kind === 'drag') surface = 'concrete';

    const finalY = anyRoad.segment.elevated
      ? Math.max(terrainY, anyRoad.projectedY)
      : terrainY;

    return { height: finalY, surface, road: anyRoad };
  }

  const biome = getBiomeAt(x, z);
  let surface: SurfaceType = 'grass';
  if (biome === 'snow') surface = 'ice';
  else if (biome === 'desert') surface = 'sand';
  else if (biome === 'coastal') surface = x > getCoastlineX(z) - 140 ? 'sand' : 'grass';
  else if (biome === 'city' || biome === 'industrial') surface = 'concrete';

  return { height: terrainY, surface, road: anyRoad };
}

export function getSurfaceGripMultiplier(surface: SurfaceType, offroadGripStat: number): number {
  switch (surface) {
    case 'asphalt':
    case 'concrete':
      return 1.0;
    case 'wood':
      return 0.92;
    case 'dirt':
      return clamp(0.84 * offroadGripStat, 0.68, 1.08);
    case 'grass':
      return clamp(0.8 * offroadGripStat, 0.62, 1.04);
    case 'sand':
      return clamp(0.72 * offroadGripStat, 0.56, 1.0);
    case 'ice':
      return clamp(0.64 * (0.72 + offroadGripStat * 0.28), 0.54, 0.84);
  }
}

// =========================================================================
// ROAD NETWORK BRIDGE HELPERS & SHORTEST-PATH GPS ROUTER
// =========================================================================

export interface BridgeEnvelopeMatch {
  bridge: BridgeSpec;
  centerX: number;
  deckY: number;
  halfWidth: number;
  startZ: number;
  endZ: number;
}

export function getBridgeCorridorAt(x: number, z: number, margin = 4): BridgeEnvelopeMatch | null {
  for (const br of BRIDGES) {
    const cx = (br.start.x + br.end.x) * 0.5;
    const minZ = Math.min(br.start.z, br.end.z) + 6;
    const maxZ = Math.max(br.start.z, br.end.z) - 6;
    const hw = br.width * 0.5;
    if (z >= minZ && z <= maxZ && Math.abs(x - cx) <= hw + margin) {
      return {
        bridge: br,
        centerX: cx,
        deckY: br.deckY,
        halfWidth: hw,
        startZ: minZ,
        endZ: maxZ,
      };
    }
  }
  return null;
}

interface NavNode {
  id: number;
  x: number;
  z: number;
  edges: Array<{ to: number; dist: number }>;
}

let cachedNavGraph: NavNode[] | null = null;

function buildRoadNavGraph(): NavNode[] {
  if (cachedNavGraph) return cachedNavGraph;

  const nodes: NavNode[] = [];
  const addNode = (x: number, z: number): number => {
    for (let i = 0; i < nodes.length; i++) {
      if (Math.hypot(nodes[i].x - x, nodes[i].z - z) < 18) {
        return i;
      }
    }
    const id = nodes.length;
    nodes.push({ id, x, z, edges: [] });
    return id;
  };

  const addEdge = (a: number, b: number) => {
    if (a === b) return;
    const d = Math.hypot(nodes[a].x - nodes[b].x, nodes[a].z - nodes[b].z);
    if (!nodes[a].edges.some((e) => e.to === b)) {
      nodes[a].edges.push({ to: b, dist: d });
    }
    if (!nodes[b].edges.some((e) => e.to === a)) {
      nodes[b].edges.push({ to: a, dist: d });
    }
  };

  const segmentEdges: Array<{ a: number; b: number }> = [];
  for (const seg of ROAD_NETWORK) {
    const pts = seg.points;
    const count = seg.closed ? pts.length : pts.length - 1;
    for (let i = 0; i < count; i++) {
      const p0 = pts[i];
      const p1 = pts[(i + 1) % pts.length];
      const segLen = Math.hypot(p1.x - p0.x, p1.z - p0.z);
      const subSteps = Math.max(1, Math.round(segLen / 120));
      let prevId = addNode(p0.x, p0.z);
      for (let s = 1; s <= subSteps; s++) {
        const t = s / subSteps;
        const nx = lerp(p0.x, p1.x, t);
        const nz = lerp(p0.z, p1.z, t);
        const nextId = addNode(nx, nz);
        addEdge(prevId, nextId);
        segmentEdges.push({ a: prevId, b: nextId });
        prevId = nextId;
      }
    }
  }

  for (let i = 0; i < segmentEdges.length; i++) {
    const a1 = nodes[segmentEdges[i].a];
    const b1 = nodes[segmentEdges[i].b];
    for (let j = i + 1; j < segmentEdges.length; j++) {
      const a2 = nodes[segmentEdges[j].a];
      const b2 = nodes[segmentEdges[j].b];
      if (a1.id === a2.id || a1.id === b2.id || b1.id === a2.id || b1.id === b2.id) continue;

      const den = (a1.x - b1.x) * (a2.z - b2.z) - (a1.z - b1.z) * (a2.x - b2.x);
      if (Math.abs(den) < 1e-4) continue;
      const t = ((a1.x - a2.x) * (a2.z - b2.z) - (a1.z - a2.z) * (a2.x - b2.x)) / den;
      const u = -((a1.x - b1.x) * (a1.z - a2.z) - (a1.z - b1.z) * (a1.x - a2.x)) / den;
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
        const ix = lerp(a1.x, b1.x, t);
        const iz = lerp(a1.z, b1.z, t);
        const xNode = addNode(ix, iz);
        addEdge(xNode, a1.id);
        addEdge(xNode, b1.id);
        addEdge(xNode, a2.id);
        addEdge(xNode, b2.id);
      }
    }
  }

  for (let n = 0; n < nodes.length; n++) {
    const nd = nodes[n];
    for (let e = 0; e < segmentEdges.length; e++) {
      const ea = nodes[segmentEdges[e].a];
      const eb = nodes[segmentEdges[e].b];
      const hit = closestPointOnSegment2D(nd.x, nd.z, ea.x, 0, ea.z, eb.x, 0, eb.z);
      if (hit.distSq < 28 * 28) {
        addEdge(n, ea.id);
        addEdge(n, eb.id);
      }
    }
  }

  cachedNavGraph = nodes;
  return nodes;
}

function snapToNavGraph(graph: NavNode[], x: number, z: number): { nearestId: number; snapPt: Vec2 } {
  let bestDistSq = Infinity;
  let bestPt: Vec2 = { x, z };
  let bestA = 0;
  let bestB = 0;

  for (let i = 0; i < graph.length; i++) {
    const na = graph[i];
    for (const edge of na.edges) {
      if (edge.to <= i) continue;
      const nb = graph[edge.to];
      const dx = nb.x - na.x;
      const dz = nb.z - na.z;
      const lenSq = dx * dx + dz * dz;
      const t = lenSq > 1e-6 ? clamp(((x - na.x) * dx + (z - na.z) * dz) / lenSq, 0, 1) : 0;
      const px = na.x + dx * t;
      const pz = na.z + dz * t;
      const dSq = (x - px) * (x - px) + (z - pz) * (z - pz);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestPt = { x: px, z: pz };
        bestA = na.id;
        bestB = nb.id;
      }
    }
  }

  const distToA = Math.hypot(bestPt.x - graph[bestA].x, bestPt.z - graph[bestA].z);
  const distToB = Math.hypot(bestPt.x - graph[bestB].x, bestPt.z - graph[bestB].z);
  return { nearestId: distToA <= distToB ? bestA : bestB, snapPt: bestPt };
}

export interface RoadNavigationResult {
  points: Vec2[];
  totalDistanceM: number;
  viaRoad: boolean;
}

export function computeRoadNavigationPath(
  startX: number,
  startZ: number,
  destX: number,
  destZ: number
): RoadNavigationResult {
  const directDist = Math.hypot(destX - startX, destZ - startZ);
  if (directDist < 65) {
    return {
      points: [
        { x: startX, z: startZ },
        { x: destX, z: destZ },
      ],
      totalDistanceM: Math.round(directDist),
      viaRoad: false,
    };
  }

  const graph = buildRoadNavGraph();
  const startSnap = snapToNavGraph(graph, startX, startZ);
  const endSnap = snapToNavGraph(graph, destX, destZ);

  const n = graph.length;
  const dist = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const visited = new Uint8Array(n);

  dist[startSnap.nearestId] = 0;

  for (let iter = 0; iter < n; iter++) {
    let u = -1;
    let bestD = Infinity;
    for (let i = 0; i < n; i++) {
      if (!visited[i] && dist[i] < bestD) {
        bestD = dist[i];
        u = i;
      }
    }
    if (u === -1 || u === endSnap.nearestId) break;
    visited[u] = 1;

    for (const edge of graph[u].edges) {
      if (visited[edge.to]) continue;
      const alt = dist[u] + edge.dist;
      if (alt < dist[edge.to]) {
        dist[edge.to] = alt;
        prev[edge.to] = u;
      }
    }
  }

  if (!Number.isFinite(dist[endSnap.nearestId])) {
    return {
      points: [
        { x: startX, z: startZ },
        { x: destX, z: destZ },
      ],
      totalDistanceM: Math.round(directDist),
      viaRoad: false,
    };
  }

  const chain: Vec2[] = [];
  let cur = endSnap.nearestId;
  while (cur !== -1) {
    chain.push({ x: graph[cur].x, z: graph[cur].z });
    cur = prev[cur];
  }
  chain.reverse();

  if (chain.length >= 2) {
    const sDx = chain[1].x - chain[0].x;
    const sDz = chain[1].z - chain[0].z;
    if ((startSnap.snapPt.x - chain[0].x) * sDx + (startSnap.snapPt.z - chain[0].z) * sDz > 0) {
      chain.shift();
    }
  }
  if (chain.length >= 2) {
    const last = chain.length - 1;
    const eDx = chain[last - 1].x - chain[last].x;
    const eDz = chain[last - 1].z - chain[last].z;
    if ((endSnap.snapPt.x - chain[last].x) * eDx + (endSnap.snapPt.z - chain[last].z) * eDz > 0) {
      chain.pop();
    }
  }

  const pts: Vec2[] = [
    { x: startX, z: startZ },
    startSnap.snapPt,
    ...chain,
    endSnap.snapPt,
    { x: destX, z: destZ },
  ];
  let totalM = 0;
  for (let i = 1; i < pts.length; i++) {
    totalM += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
  }

  return {
    points: pts,
    totalDistanceM: Math.round(totalM),
    viaRoad: true,
  };
}

function buildExpandedRoadsideGarages(existing: WorldLandmark[]): WorldLandmark[] {
  const out: WorldLandmark[] = [];
  const splines = getRoadSplineCache();
  const namesByBiome: Record<BiomeId, string[]> = {
    city: ['Metro Tune & Wash', 'Apex Pit Garage', 'Midtown Motors Bay', 'Skyline Auto Works'],
    industrial: ['Freight Dock Customs', 'Foundry Pit Stop', 'Heavy Duty Repairs', 'Rustbelt Garage'],
    desert: ['Canyon Speed Shop', 'Mesa Service Bay', 'Oasis Pit Garage', 'Redrock Motors'],
    coastal: ['Pacific Tire & Tune', 'Boardwalk Customs', 'Harbor Bay Motors', 'Lagoon Pit Garage'],
    snow: ['Glacier Tuning Station', 'Alpine Pass Service', 'Summit Auto Care', 'Frostpeak Pit Bay'],
    hill: ['Emerald Peak Garage', 'Switchback Customs', 'Overlook Pit Stop', 'Ridge Auto Works'],
    forest: ['Timberline Motors', 'Redwood Service Bay', 'Pines Pit Garage', 'Lumberjack Customs'],
    countryside: ['Sunvalley Auto Barn', 'Millbrook Customs', 'Meadow Pit Stop', 'Farmstead Garage'],
    river: ['Riverside Auto Bay', 'Bridgehead Customs', 'Valley View Motors', 'Crossing Pit Garage'],
  };

  let seq = 1;
  const minSpacingPasses = [155, 110];
  for (const minSep of minSpacingPasses) {
    for (const entry of splines) {
      const { seg, frames } = entry;
      if (seg.elevated || seg.kind === 'bridge' || seg.kind === 'tunnel' || seg.kind === 'drag') {
        continue;
      }
      const stepFrames = Math.max(4, Math.floor(frames.length / 5));
      for (let fi = 2; fi < frames.length - 2; fi += stepFrames) {
        if (out.length >= 42) return out;
        const f = frames[fi];
        const side: 1 | -1 = (fi + seq) % 2 === 0 ? 1 : -1;
        const setback = seg.width * 0.5 + 11.8;
        const gx = Math.round(f.x + f.rx * side * setback);
        const gz = Math.round(f.z + f.rz * side * setback);

        // Preserve open space around existing downtown test landmark (lm-downtown-garage test check at 4,-68)
        if (Math.hypot(gx - 4, gz + 68) < 42) continue;

        const gy = getTerrainHeight(gx, gz);
        if (gy < WATER_LEVEL + 1.4) continue;

        const slopeMax = Math.max(
          Math.abs(getTerrainHeight(gx + 6, gz) - gy),
          Math.abs(getTerrainHeight(gx - 6, gz) - gy),
          Math.abs(getTerrainHeight(gx, gz + 6) - gy),
          Math.abs(getTerrainHeight(gx, gz - 6) - gy)
        );
        if (slopeMax > 1.25) continue;

        const closestRoad = getClosestRoad(gx, gz, true);
        if (closestRoad && closestRoad.distance < closestRoad.width * 0.5 + 9.8) continue;

        if (BRIDGES.some((b) => Math.hypot(gx - b.start.x, gz - b.start.z) < 55 || Math.hypot(gx - b.end.x, gz - b.end.z) < 55)) {
          continue;
        }
        if (STUNT_RAMPS.some((r) => Math.hypot(gx - r.x, gz - r.z) < 55)) continue;
        if (
          existing.some(
            (lm) =>
              Math.hypot(gx - lm.x, gz - lm.z) < (lm.kind === 'garage' ? minSep : 54)
          )
        ) {
          continue;
        }
        if (out.some((g) => Math.hypot(gx - g.x, gz - g.z) < minSep)) continue;

        const toRoadX = -side * f.rx;
        const toRoadZ = -side * f.rz;
        const rotY = Math.atan2(toRoadX, toRoadZ);
        const biome = getBiomeAt(gx, gz);
        const poolNames = namesByBiome[biome];
        const title = `${poolNames[seq % poolNames.length]} #${seq}`;

        out.push({
          id: `lm-garage-roadside-${seq}`,
          name: title,
          kind: 'garage',
          x: gx,
          z: gz,
          entryX: Math.round(gx + toRoadX * 8),
          entryZ: Math.round(gz + toRoadZ * 8),
          rotY,
          biome,
          description: 'Roadside drive-in garage — shutter opens on entry to repair, customize & clear Wanted stars.',
        });
        seq++;
      }
    }
  }
  return out;
}

WORLD_LANDMARKS.push(...buildExpandedRoadsideGarages(WORLD_LANDMARKS));
