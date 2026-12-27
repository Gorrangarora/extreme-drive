import { getDriveableSurfaceHeight } from '../world/worldMap';

export type TrackCategory =
  | 'circuit'
  | 'street'
  | 'drag'
  | 'sprint'
  | 'mountain'
  | 'offroad'
  | 'snow';

export interface Checkpoint {
  index: number;
  x: number;
  y: number;
  z: number;
  radius: number;
  heading: number; // radians, 0 = +Z, PI = -Z
}

export interface RaceTrackDefinition {
  id: string;
  name: string;
  category: TrackCategory;
  description: string;
  difficulty: 'Easy' | 'Medium' | 'Hard' | 'Extreme';
  isCircuit: boolean;
  laps: number;
  weatherPreset: 'clear' | 'rain' | 'snow' | 'fog';
  timeOfDay: number; // 0..24
  rewardFirst: number;
  rewardSecond: number;
  rewardThird: number;
  startHeading: number;
  checkpoints: Checkpoint[];
}

function makeCheckpoints(
  rawPoints: Array<[number, number]>,
  radius = 18,
  closed = true
): Checkpoint[] {
  return rawPoints.map(([x, z], idx) => {
    const next = rawPoints[(idx + 1) % rawPoints.length];
    const prev = rawPoints[Math.max(0, idx - 1)];
    const target = idx === rawPoints.length - 1 && !closed ? [x + (x - prev[0]), z + (z - prev[1])] : next;
    const dx = target[0] - x;
    const dz = target[1] - z;
    const heading = Math.atan2(dx, dz);
    const { height } = getDriveableSurfaceHeight(x, z);
    return {
      index: idx,
      x,
      y: height,
      z,
      radius,
      heading,
    };
  });
}

export const RACE_TRACKS: RaceTrackDefinition[] = [
  {
    id: 'circuit-metro-gp',
    name: 'Metro Apex Grand Prix',
    category: 'circuit',
    description: 'High-speed downtown circuit weaving around skyscrapers and the inner beltway.',
    difficulty: 'Easy',
    isCircuit: true,
    laps: 3,
    weatherPreset: 'clear',
    timeOfDay: 14.5,
    rewardFirst: 1400,
    rewardSecond: 850,
    rewardThird: 450,
    startHeading: Math.PI,
    checkpoints: makeCheckpoints(
      [
        [0, 140],
        [0, -140],
        [0, -280],
        [280, -280],
        [280, 0],
        [280, 280],
        [-280, 280],
        [-280, 0],
        [-280, -280],
        [-140, -280],
        [-140, 140],
        [-140, 280],
      ],
      19,
      true
    ),
  },
  {
    id: 'street-midnight-bridge',
    name: 'Midnight Bridge Street Run',
    category: 'street',
    description: 'Race through rain across the Apex Suspension Bridge and along the riverfront highway.',
    difficulty: 'Medium',
    isCircuit: true,
    laps: 2,
    weatherPreset: 'rain',
    timeOfDay: 22.5,
    rewardFirst: 2100,
    rewardSecond: 1250,
    rewardThird: 700,
    startHeading: Math.PI,
    checkpoints: makeCheckpoints(
      [
        [0, 0],
        [0, -420],
        [0, -560],
        [0, -700],
        [-420, -700],
        [-780, -720],
        [-780, -560],
        [-780, -400],
        [-780, 0],
        [-420, 0],
      ],
      20,
      true
    ),
  },
  {
    id: 'drag-coastal-strip',
    name: 'Pacific Port 1/2-Mile Drag',
    category: 'drag',
    description: 'Pure straight-line acceleration showdown down the coastal container port strip.',
    difficulty: 'Easy',
    isCircuit: false,
    laps: 1,
    weatherPreset: 'clear',
    timeOfDay: 17.5,
    rewardFirst: 950,
    rewardSecond: 550,
    rewardThird: 300,
    startHeading: 0,
    checkpoints: makeCheckpoints(
      [
        [1120, 140],
        [1120, 320],
        [1120, 520],
        [1120, 740],
        [1120, 940],
      ],
      22,
      false
    ),
  },
  {
    id: 'sprint-city-to-coast',
    name: 'Horizon City-to-Coast Sprint',
    category: 'sprint',
    description: 'Point-to-point cannonball sprint from Downtown Center to the Pacific Port Lighthouse.',
    difficulty: 'Medium',
    isCircuit: false,
    laps: 1,
    weatherPreset: 'clear',
    timeOfDay: 16.0,
    rewardFirst: 1850,
    rewardSecond: 1100,
    rewardThird: 600,
    startHeading: Math.PI / 2,
    checkpoints: makeCheckpoints(
      [
        [0, 0],
        [280, 0],
        [620, 0],
        [980, 0],
        [1280, 0],
        [1280, 320],
        [1280, 680],
        [1280, 1080],
      ],
      22,
      false
    ),
  },
  {
    id: 'mountain-emerald-climb',
    name: 'Emerald Ridge Hillclimb',
    category: 'mountain',
    description: 'Technical mountain sprint climbing through Emerald Tunnel and cliffside switchbacks.',
    difficulty: 'Hard',
    isCircuit: false,
    laps: 1,
    weatherPreset: 'fog',
    timeOfDay: 7.2,
    rewardFirst: 2500,
    rewardSecond: 1500,
    rewardThird: 850,
    startHeading: Math.PI,
    checkpoints: makeCheckpoints(
      [
        [0, -700],
        [0, -820],
        [320, -860],
        [460, -1020],
        [260, -1120],
        [520, -1290],
        [180, -1460],
        [-240, -1370],
      ],
      20,
      false
    ),
  },
  {
    id: 'offroad-desert-rally',
    name: 'Scorpion Dunes Desert Rally',
    category: 'offroad',
    description: 'Dust-kicking rally stage across red sand dunes, desert highways and canyon jumps.',
    difficulty: 'Hard',
    isCircuit: true,
    laps: 2,
    weatherPreset: 'clear',
    timeOfDay: 15.5,
    rewardFirst: 2600,
    rewardSecond: 1600,
    rewardThird: 900,
    startHeading: 0,
    checkpoints: makeCheckpoints(
      [
        [-420, 860],
        [-640, 1240],
        [-120, 1440],
        [520, 1360],
        [960, 1080],
        [1280, 1240],
        [1280, 320],
        [960, 640],
        [480, 880],
        [0, 960],
      ],
      24,
      true
    ),
  },
  {
    id: 'snow-frostpeak-circuit',
    name: 'Frostpeak Alpine Ice Circuit',
    category: 'snow',
    description: 'Extreme low-grip alpine snow circuit through blizzards and mountain tunnels.',
    difficulty: 'Extreme',
    isCircuit: true,
    laps: 2,
    weatherPreset: 'snow',
    timeOfDay: 11.0,
    rewardFirst: 3200,
    rewardSecond: 1900,
    rewardThird: 1100,
    startHeading: Math.PI / 2,
    checkpoints: makeCheckpoints(
      [
        [-240, -1370],
        [180, -1460],
        [520, -1580],
        [850, -1460],
        [960, -1280],
        [520, -1290],
        [180, -1620],
        [-340, -1660],
        [-780, -1560],
        [-940, -1360],
        [-560, -1320],
      ],
      22,
      true
    ),
  },
];

export function getTrackById(id: string): RaceTrackDefinition {
  return RACE_TRACKS.find((t) => t.id === id) ?? RACE_TRACKS[0];
}
