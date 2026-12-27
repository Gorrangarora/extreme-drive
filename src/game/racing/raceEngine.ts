import type { RaceTrackDefinition } from './tracks';
import { clamp, getDriveableSurfaceHeight } from '../world/worldMap';

export interface RacerProgress {
  id: string;
  name: string;
  vehicleId: string;
  paintColor: string;
  isPlayer: boolean;
  isAI: boolean;
  lap: number; // 1-indexed
  checkpointIndex: number; // next checkpoint index to hit
  checkpointsCleared: number; // monotonic total
  finished: boolean;
  finishTimeMs: number;
  x: number;
  y: number;
  z: number;
  heading: number;
  speed: number;
  topSpeedMs: number;
  skill: number; // 0.82..1.05
  wheelSpin: number;
}

export function createAiRacers(
  track: RaceTrackDefinition,
  count: number
): RacerProgress[] {
  const aiProfiles = [
    { name: 'Vortex [AI]', vehicleId: 'supercar-wedge-yellow', color: '#f5c30f', skill: 1.02 },
    { name: 'Kira [AI]', vehicleId: 'gt-fastback-blue', color: '#1e4696', skill: 0.98 },
    { name: 'Blaze [AI]', vehicleId: 'coupe-modern-red', color: '#28828c', skill: 0.95 },
    { name: 'Torque [AI]', vehicleId: 'roadster-red', color: '#be1c20', skill: 0.91 },
    { name: 'Nomad [AI]', vehicleId: 'suv-bronco-blue-offroad', color: '#3e7084', skill: 0.88 },
  ];

  const startCp = track.checkpoints[0];
  const fwdX = Math.sin(track.startHeading);
  const fwdZ = Math.cos(track.startHeading);
  const rightX = Math.cos(track.startHeading);
  const rightZ = -Math.sin(track.startHeading);

  const list: RacerProgress[] = [];
  for (let i = 0; i < count; i++) {
    const profile = aiProfiles[i % aiProfiles.length];
    const row = Math.floor((i + 1) / 2);
    const col = (i + 1) % 2 === 0 ? -1 : 1;
    const x = startCp.x - fwdX * (row * 9 + 4) + rightX * col * 3.6;
    const z = startCp.z - fwdZ * (row * 9 + 4) + rightZ * col * 3.6;
    const { height } = getDriveableSurfaceHeight(x, z);

    list.push({
      id: `ai-racer-${i}`,
      name: profile.name,
      vehicleId: profile.vehicleId,
      paintColor: profile.color,
      isPlayer: false,
      isAI: true,
      lap: 1,
      checkpointIndex: 1 % track.checkpoints.length,
      checkpointsCleared: 0,
      finished: false,
      finishTimeMs: 0,
      x,
      y: height + 0.6,
      z,
      heading: track.startHeading,
      speed: 0,
      topSpeedMs: (track.category === 'drag' ? 62 : track.category === 'snow' ? 46 : 56) * profile.skill,
      skill: profile.skill,
      wheelSpin: 0,
    });
  }
  return list;
}

function normalizeAngle(a: number): number {
  let out = a;
  while (out > Math.PI) out -= Math.PI * 2;
  while (out < -Math.PI) out += Math.PI * 2;
  return out;
}

export function stepAiRacers(
  racers: RacerProgress[],
  track: RaceTrackDefinition,
  dt: number,
  elapsedMs: number
): void {
  const safeDt = Math.min(dt, 0.05);
  const cps = track.checkpoints;

  for (let i = 0; i < racers.length; i++) {
    const r = racers[i];
    if (!r.isAI || r.finished) continue;

    const targetCp = cps[r.checkpointIndex];
    const nextCp = cps[(r.checkpointIndex + 1) % cps.length];
    const dx = targetCp.x - r.x;
    const dz = targetCp.z - r.z;
    const dist = Math.hypot(dx, dz);

    // Corner apex lookahead when approaching a checkpoint
    const blendNext = dist < 35 ? clamp((35 - dist) / 35, 0, 0.45) : 0;
    const aimX = targetCp.x + (nextCp.x - targetCp.x) * blendNext;
    const aimZ = targetCp.z + (nextCp.z - targetCp.z) * blendNext;

    // Lateral overtaking & slipstream drafting check against rival AI cars
    let slipstreamBoost = 1.0;
    let avoidSteer = 0;
    const fwdX = Math.sin(r.heading);
    const fwdZ = Math.cos(r.heading);
    const rightX = -fwdZ;
    const rightZ = fwdX;

    for (let j = 0; j < racers.length; j++) {
      if (i === j) continue;
      const other = racers[j];
      const odx = other.x - r.x;
      const odz = other.z - r.z;
      const od = Math.hypot(odx, odz);
      if (od > 0.5 && od < 18) {
        const fwdDot = (odx / od) * fwdX + (odz / od) * fwdZ;
        if (fwdDot > 0.72) {
          slipstreamBoost = 1.08;
          const sideDot = odx * rightX + odz * rightZ;
          if (od < 9) {
            avoidSteer = sideDot >= 0 ? -0.35 : 0.35;
          }
        }
      }
    }

    const desiredHeading = Math.atan2(aimX - r.x, aimZ - r.z) + avoidSteer;
    const angleDiff = normalizeAngle(desiredHeading - r.heading);
    const traction = track.weatherPreset === 'rain' ? 0.8 : 1;
    const turnLimit = 2.8 * safeDt * Math.sqrt(traction);
    r.heading += clamp(angleDiff, -turnLimit, turnLimit);

    // Slow down gently for tight turns, accelerate with slipstream on straights
    const turnPenalty = Math.abs(angleDiff) > 0.45 ? 0.64 * Math.sqrt(traction) : 1.0;
    const targetSpeed = r.topSpeedMs * turnPenalty * slipstreamBoost;
    const accel = targetSpeed > r.speed ? 16.5 * r.skill * Math.sqrt(traction) : 24 * traction;
    r.speed += clamp(targetSpeed - r.speed, -accel * safeDt, accel * safeDt);

    r.x += Math.sin(r.heading) * r.speed * safeDt;
    r.z += Math.cos(r.heading) * r.speed * safeDt;
    r.wheelSpin += (r.speed / 0.36) * safeDt;

    const { height } = getDriveableSurfaceHeight(r.x, r.z);
    r.y = height + 0.6;

    if (dist < targetCp.radius * 0.95) {
      r.checkpointsCleared += 1;
      const nextIndex = r.checkpointIndex + 1;
      const endOfLap = track.isCircuit ? r.checkpointIndex === 0 : nextIndex === cps.length;
      if (endOfLap) {
        if (!track.isCircuit || r.lap >= track.laps) {
          r.finished = true;
          r.finishTimeMs = elapsedMs;
        } else {
          r.lap += 1;
          r.checkpointIndex = 1;
        }
      } else {
        r.checkpointIndex = nextIndex % cps.length;
      }
    }
  }
}

export function computeRaceStandings(
  racers: Array<{
    id: string;
    finished: boolean;
    finishTimeMs: number;
    checkpointsCleared: number;
    x: number;
    z: number;
    checkpointIndex: number;
  }>,
  track: RaceTrackDefinition
): string[] {
  const cps = track.checkpoints;
  return [...racers]
    .sort((a, b) => {
      if (a.finished && b.finished) return a.finishTimeMs - b.finishTimeMs;
      if (a.finished) return -1;
      if (b.finished) return 1;
      if (a.checkpointsCleared !== b.checkpointsCleared) {
        return b.checkpointsCleared - a.checkpointsCleared;
      }
      const cpA = cps[a.checkpointIndex % cps.length];
      const cpB = cps[b.checkpointIndex % cps.length];
      const distA = Math.hypot(cpA.x - a.x, cpA.z - a.z);
      const distB = Math.hypot(cpB.x - b.x, cpB.z - b.z);
      return distA - distB;
    })
    .map((r) => r.id);
}
