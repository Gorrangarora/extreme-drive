import { describe, expect, it } from 'vitest';
import { createAbsState, solveAbs } from '../game/physics/abs';

function brake(peak: number) {
  const state = createAbsState(30);
  let speed = 30, maxSlip = 0, cycled = false, time = 0;
  while (speed > 4 && time < 30) {
    speed -= solveAbs(state, speed, 25, peak, [1, 1, 1, 1], 1 / 60) / 60;
    time += 1 / 60;
    cycled ||= state.active;
    maxSlip = Math.max(maxSlip, ...state.wheelSpeed.map((w) => (speed - w) / speed));
  }
  return { time, maxSlip, cycled };
}

describe('ABS', () => {
  it.each([20, 12, 5])('stops without locking the wheels (grip %d)', (peak) => {
    const r = brake(peak);
    expect(r.cycled).toBe(true);
    expect(r.maxSlip).toBeLessThan(0.9);
    expect(r.time).toBeLessThan((26 / peak) * 1.35);
  });
});
