/** Four-channel ABS: each wheel has its own speed, slip ratio and brake pressure. */
export interface AbsState {
  wheelSpeed: number[]; // m/s at the tread
  pressure: number[]; // 0..1
  active: boolean;
}

const SUBSTEPS = 8;
const PEAK_SLIP = 0.12;
const WHEEL_RESPONSE = 8; // how quickly tyre and brake forces change wheel speed

/** Normalised tyre friction: rises to 1 at peak slip, falls to 0.75 when locked. */
export function tyreFriction(slip: number): number {
  return slip <= PEAK_SLIP ? slip / PEAK_SLIP : 1 - 0.25 * ((slip - PEAK_SLIP) / (1 - PEAK_SLIP));
}

export function createAbsState(speed: number): AbsState {
  return { wheelSpeed: [speed, speed, speed, speed], pressure: [1, 1, 1, 1], active: false };
}

/**
 * Returns the achieved deceleration (m/s²).
 * demand: deceleration the brakes try to apply. peak: the most the tyres can give.
 * loads: suspension force per wheel (front-left, front-right, rear-left, rear-right).
 */
export function solveAbs(state: AbsState, speed: number, demand: number, peak: number, loads: number[], dt: number): number {
  const total = loads.reduce((a, b) => a + b, 0);
  if (total <= 0 || speed <= 0) return 0;
  const h = dt / SUBSTEPS;
  let decel = 0;
  state.active = false;

  for (let step = 0; step < SUBSTEPS; step++) {
    for (let i = 0; i < 4; i++) {
      const share = loads[i] / total;
      if (share <= 0) {
        state.wheelSpeed[i] = speed;
        continue;
      }
      const slip = Math.min(1, Math.max(0, (speed - state.wheelSpeed[i]) / speed));
      if (slip > 0.18) {
        state.pressure[i] = Math.max(0.1, state.pressure[i] - 8 * h);
        state.active = true;
      } else if (slip < 0.1) {
        state.pressure[i] = Math.min(1, state.pressure[i] + 5 * h);
      }
      const tyre = tyreFriction(slip) * peak * share;
      const brake = state.pressure[i] * demand * (i < 2 ? 0.31 : 0.19); // 62% front bias
      const change = ((tyre - brake) / Math.max(share * 4, 0.2)) * WHEEL_RESPONSE * h;
      state.wheelSpeed[i] = Math.min(speed, Math.max(0, state.wheelSpeed[i] + change));
      decel += tyre;
    }
  }
  return decel / SUBSTEPS;
}
