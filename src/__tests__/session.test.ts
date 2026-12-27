import { createAiRacers, stepAiRacers } from '../game/racing/raceEngine';
import { beforeEach, describe, expect, it } from 'vitest';
import { useGameStore } from '../game/engine/store';
import { liveTelemetry, resetTelemetry } from '../game/engine/telemetry';
import { RACE_TRACKS } from '../game/racing/tracks';

const state = useGameStore.getState;
const rainy = RACE_TRACKS.find((track) => track.weatherPreset === 'rain')!;

describe('Starting a driving session', () => {
  beforeEach(() => {
    useGameStore.setState(useGameStore.getInitialState(), true);
    resetTelemetry(false);
  });

  it('resets the same track, including the car and stale controls', () => {
    state().startMode('racing', { trackId: rainy.id });
    const first = state().runId;
    state().setRaceState({ raceStatus: 'finished', raceElapsedMs: 17000, raceLastSplitDeltaMs: -420 });
    state().pushKillFeed('Finish');
    state().setLoading(100, 'Ready');
    liveTelemetry.speedKmh = 180;
    liveTelemetry.touchInput.throttle = 1;
    liveTelemetry.pendingBoostImpulse = 8;
    state().startMode('racing');
    expect(state()).toMatchObject({
      runId: first + 1,
      selectedTrackId: rainy.id,
      raceStatus: 'countdown',
      raceElapsedMs: 0,
      raceLastSplitDeltaMs: null,
      loadingProgress: 0,
      killFeed: [],
    });
    expect(liveTelemetry).toMatchObject({
      speedKmh: 0,
      touchInput: { throttle: 0 },
      pendingBoostImpulse: 0,
    });
  });

  it('restores the chosen graphics preset after an automatic downgrade', () => {
    state().setGraphicsQuality('HIGH');
    state().startMode('open_world');
    useGameStore.setState({ preferredQuality: 'HIGH', graphicsQuality: 'MEDIUM' });
    state().setScreen('menu');
    expect(state().graphicsQuality).toBe('HIGH');
  });

  it('keeps the free drive session and applies the new armor after a roadside stop', () => {
    state().startMode('open_world');
    const { runId, selectedVehicleId, maxArmor, credits } = state();
    liveTelemetry.x = 740;
    liveTelemetry.z = -392;
    state().openInWorldGarage();
    expect(state()).toMatchObject({ screen: 'garage', paused: true });
    expect(state().upgradeVehicleStat(selectedVehicleId, 'armor', 1440)).toBe(true);
    state().exitGarage();
    expect(state()).toMatchObject({ screen: 'playing', paused: false, runId, credits: credits - 1440 });
    expect(state().maxArmor).toBeGreaterThan(maxArmor);
    expect(state().armor).toBe(state().maxArmor);
    expect(liveTelemetry).toMatchObject({ x: 740, z: -392 });
  });

  it('keeps free drive weather separate from the event conditions', () => {
    state().startMode('open_world');
    state().setWeather('snow');
    state().startMode('racing', { trackId: rainy.id });
    expect(state()).toMatchObject({ weather: 'rain', timeOfDay: rainy.timeOfDay });
    state().startMode('combat');
    expect(state().showWeapons).toBe(true);
    state().startMode('open_world');
    expect(state()).toMatchObject({ weather: 'snow', showWeapons: false });
  });
});

it('requires a return to the start line to finish a circuit', () => {
  const track = RACE_TRACKS.find((t) => t.isCircuit)!;
  const [car] = createAiRacers(track, 1);
  car.lap = track.laps;
  car.checkpointIndex = track.checkpoints.length - 1;
  const hitGate = (time: number) => {
    const target = track.checkpoints[car.checkpointIndex];
    car.x = target.x;
    car.z = target.z;
    stepAiRacers([car], track, 0.016, time);
  };
  hitGate(80000);
  expect(car.finished).toBe(false);
  expect(car.checkpointIndex).toBe(0);
  hitGate(90000);
  expect(car.finishTimeMs).toBe(90000);
});
