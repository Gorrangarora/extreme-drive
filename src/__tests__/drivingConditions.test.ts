import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { Box3, Mesh, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'meshoptimizer';
import { getVehicleById } from '../game/vehicles/catalog';
import { solveVehicleDynamics, smoothSteering } from '../game/physics/vehiclePhysics';
import type { SurfaceType } from '../game/world/worldMap';

const car = getVehicleById('hypercar-valkyrie-cyan');
const dt = 1 / 60;
function decelerate(speed: number, surface: SurfaceType, rain: boolean, handbrake = false) {
  return solveVehicleDynamics({
    dt, stats: car.stats, input: { throttle: -Math.sign(speed), steer: 0, handbrake, nitro: false },
    forwardSpeed: speed, lateralSpeed: 0, grounded: true, surface, nitroAmount: 0,
    sensitivity: 1, isRaining: rain,
  }).forwardAccel;
}

function brakingDistance(surface: SurfaceType, rain: boolean) {
  let speed = 30;
  let distance = 0;
  for (let i = 0; i < 600 && speed > 1.2; i++) {
    const next = speed + decelerate(speed, surface, rain) * dt;
    distance += (speed + next) * 0.5 * dt;
    speed = next;
  }
  expect(speed).toBeLessThanOrEqual(1.2);
  return distance;
}

describe('Vehicle response', () => {
  function corner(forwardSpeed: number, wheelbase = 2.7, throttle = 0, rain = false) {
    return solveVehicleDynamics({
      dt, stats: car.stats, input: { throttle, steer: 1, handbrake: false, nitro: false },
      forwardSpeed, lateralSpeed: 9, grounded: true, surface: 'asphalt', nitroAmount: 0,
      sensitivity: 1, wheelbase, isRaining: rain,
    });
  }

  it('turns tighter on a short wheelbase and reverses yaw when backing up', () => {
    expect(corner(0).yawRate).toBe(0);
    expect(corner(4, 2).yawRate).toBeGreaterThan(corner(4, 3).yawRate);
    expect(corner(-4).yawRate).toBeCloseTo(-corner(4).yawRate);
  });

  it('shares tire grip between braking and cornering and limits wet yaw', () => {
    const dry = corner(32);
    expect(dry.lateralForce).toBeLessThan(0);
    expect(Math.abs(corner(32, 2.7, -1).lateralForce)).toBeLessThan(Math.abs(dry.lateralForce));
    expect(corner(32, 2.7, 0, true).yawRate).toBeLessThan(dry.yawRate);
    expect(corner(55).yawRate).toBeLessThan(dry.yawRate);
  });

  it('lengthens braking distance on wet pavement and ice without penalizing ice twice', () => {
    const dry = brakingDistance('asphalt', false);
    const wet = brakingDistance('asphalt', true);
    expect(wet / dry).toBeCloseTo(1.25, 2);
    expect(brakingDistance('concrete', true)).toBeCloseTo(wet);
    expect(brakingDistance('wood', true)).toBeGreaterThan(wet);
    expect(brakingDistance('ice', false)).toBeGreaterThan(wet);
    expect(brakingDistance('ice', true)).toEqual(brakingDistance('ice', false));
    expect(decelerate(-10, 'asphalt', true)).toBeLessThan(decelerate(-10, 'asphalt', false));
  });

  it('stops on the handbrake without reversing through zero', () => {
    for (const v of [-0.3, 0, 0.3]) {
      expect(v + dt * decelerate(v, 'asphalt', false, true)).toBeCloseTo(0);
    }
  });

  it('softens high-speed turn-in and keeps steering consistent across step sizes', () => {
    const half = smoothSteering(0, 1, 55, dt / 2);
    const high = smoothSteering(0, 1, 55, dt);
    expect(smoothSteering(half, 1, 55, dt / 2)).toBeCloseTo(high, 6);
    expect(high).toBeLessThan(smoothSteering(0, 1, 5, dt));
    expect(1 - smoothSteering(1, 0, 55, dt)).toBeGreaterThan(high);
  });
});

describe('Valkyrie asset contract', () => {
  it.each(['gold', 'cyan', 'crimson'])('loads the %s body, lights and independent wheels', async (paint) => {
    const file = await readFile('public/models/cars/hypercar_valkyrie_gt_' + paint + '.glb');
    expect(file.byteLength).toBeLessThan(1024 * 1024);
    const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(Uint8Array.from(file).buffer, '');
    for (const name of ['Body_paint', 'Body_glass', 'Body_head', 'Body_tail', 'Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR']) {
      expect(scene.getObjectByName(name), name).toBeDefined();
    }
    scene.traverse((obj) => {
      if (!(obj instanceof Mesh)) return;
      for (const key of ['position', 'normal', 'uv']) {
        expect(obj.geometry.getAttribute(key).array.every(Number.isFinite)).toBe(true);
      }
    });
    const bounds = new Box3().setFromObject(scene);
    const size = bounds.getSize(new Vector3());
    expect(size.z).toBeGreaterThan(4.6);
    expect(size.z).toBeLessThan(5);
    expect(size.x).toBeLessThan(2.3);
    expect(bounds.min.y).toBeCloseTo(0, 2);
  });
});
