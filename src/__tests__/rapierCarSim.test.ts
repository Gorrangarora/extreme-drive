import { describe, expect, it } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { VEHICLES, computeDisplaySpeedKmh } from '../game/vehicles/catalog';
import {
  enforceVehiclePostStepGroundGuard,
  solveVehiclePairCollision,
  stepRapierVehicleBody,
  type RapierCarSimState,
} from '../game/physics/vehiclePhysics';
import { getTerrainHeight } from '../game/world/worldMap';

describe('Rapier WASM Vehicle Simulation Stability', () => {
  it('stays grounded across all 12 unique vehicles with fast real speed and <= 150 km/h display scaling', async () => {
    await RAPIER.init();

    for (const def of VEHICLES) {
      const world = new RAPIER.World({ x: 0, y: -20, z: 0 });
      world.timestep = 1 / 60;

      const floorBody = world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed().setTranslation(0, 1.5, 0)
      );
      world.createCollider(RAPIER.ColliderDesc.cuboid(500, 0.5, 500), floorBody);

      const stats = def.stats;
      const carBody = world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(0, 2.18, 42)
          .setLinearDamping(0.14)
          .setAngularDamping(1.2)
      );
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(
          def.dimensions.width * 0.45,
          def.dimensions.height * 0.34,
          def.dimensions.length * 0.46
        )
          .setTranslation(0, def.dimensions.wheelRadius * 0.85 + def.dimensions.height * 0.34, 0)
          .setMass(stats.mass)
          .setFriction(0.08)
          .setRestitution(0.08),
        carBody
      );

      expect(carBody.mass()).toBeCloseTo(stats.mass, 0);

      const simState: RapierCarSimState = {
        prevCompressions: [0, 0, 0, 0],
        wasGrounded: [false, false, false, false],
        wheelTravel: [0, 0, 0, 0],
        nitroAmount: stats.nitroCapacity,
        wheelSpin: 0,
        pitchVisual: 0,
        rollVisual: 0,
        forwardSpeed: 0,
        isDrifting: false,
        isNitroActive: false,
      };

      // Idle settle 1.5s
      for (let f = 0; f < 90; f++) {
        stepRapierVehicleBody({
          rapier: RAPIER,
          world,
          body: carBody,
          def,
          stats,
          input: { throttle: 0, steer: 0, handbrake: false, nitro: false },
          simState,
          dt: 1 / 60,
          gravity: 20,
          sensitivity: 1,
          useTerrainFallback: false,
          isRaining: false,
        });
        world.step();

        const y = carBody.translation().y;
        expect(y).toBeGreaterThan(1.85);
        expect(y).toBeLessThan(2.55);
      }
      expect(Math.abs(carBody.linvel().y)).toBeLessThan(0.18);

      // Drive + Steer + Nitro for 2.5s
      const startZ = carBody.translation().z;
      for (let f = 0; f < 150; f++) {
        stepRapierVehicleBody({
          rapier: RAPIER,
          world,
          body: carBody,
          def,
          stats,
          input: { throttle: 1, steer: f > 50 ? 0.45 : 0, handbrake: false, nitro: true },
          simState,
          dt: 1 / 60,
          gravity: 20,
          sensitivity: 1,
          useTerrainFallback: false,
          isRaining: false,
        });
        world.step();

        const y = carBody.translation().y;
        expect(y).toBeGreaterThan(1.85);
        expect(y).toBeLessThan(2.65);
      }

      expect(carBody.translation().z).toBeGreaterThan(startZ + 28);
      expect(Math.abs(carBody.linvel().y)).toBeLessThan(0.55);
      const speedMs = Math.hypot(carBody.linvel().x, carBody.linvel().z);
      const displayKmh = computeDisplaySpeedKmh(speedMs, stats);
      expect(displayKmh).toBe(Math.round(Math.abs(speedMs) * 3.6));
      world.free();
    }
  });

  it('drives smoothly on real terrain trimesh geometry without jumping', async () => {
    await RAPIER.init();
    const world = new RAPIER.World({ x: 0, y: -20, z: 0 });
    world.timestep = 1 / 60;

    // Build exact 300x300 city center TerrainChunk trimesh
    const geo = new THREE.PlaneGeometry(300, 300, 36, 36);
    geo.rotateX(-Math.PI / 2);
    const posAttr = geo.attributes.position;
    for (let i = 0; i < posAttr.count; i++) {
      const wx = posAttr.getX(i);
      const wz = posAttr.getZ(i);
      posAttr.setY(i, getTerrainHeight(wx, wz));
    }
    const vertices = new Float32Array(posAttr.array);
    const indices = new Uint32Array(geo.index!.array);
    const terrainBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    world.createCollider(RAPIER.ColliderDesc.trimesh(vertices, indices), terrainBody);

    const def = VEHICLES[0];
    const stats = def.stats;
    const carBody = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(0, 2.18, 42)
        .setLinearDamping(0.14)
        .setAngularDamping(1.2)
    );
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(
        def.dimensions.width * 0.45,
        def.dimensions.height * 0.34,
        def.dimensions.length * 0.46
      )
        .setTranslation(0, def.dimensions.wheelRadius * 0.85 + def.dimensions.height * 0.34, 0)
        .setMass(stats.mass)
        .setFriction(0.08)
        .setRestitution(0.08),
      carBody
    );

    const simState: RapierCarSimState = {
      prevCompressions: [0, 0, 0, 0],
      wasGrounded: [false, false, false, false],
      wheelTravel: [0, 0, 0, 0],
      nitroAmount: stats.nitroCapacity,
      wheelSpin: 0,
      pitchVisual: 0,
      rollVisual: 0,
      forwardSpeed: 0,
      isDrifting: false,
      isNitroActive: false,
    };

    for (let f = 0; f < 180; f++) {
      stepRapierVehicleBody({
        rapier: RAPIER,
        world,
        body: carBody,
        def,
        stats,
        input: { throttle: f > 30 ? 1 : 0, steer: 0, handbrake: false, nitro: false },
        simState,
        dt: 1 / 60,
        gravity: 20,
        sensitivity: 1,
        useTerrainFallback: true,
        isRaining: false,
      });
      world.step();

      const y = carBody.translation().y;
      expect(y).toBeGreaterThan(1.8);
      expect(y).toBeLessThan(2.5);
    }

    world.free();
  });

  it('recovers cleanly from high-speed crashes and depressed terrain penetration without sinking', async () => {
    await RAPIER.init();
    const world = new RAPIER.World({ x: 0, y: -20, z: 0 });
    world.timestep = 1 / 60;

    // Ground trimesh + rigid concrete barrier wall along X axis
    const geo = new THREE.PlaneGeometry(300, 300, 44, 44);
    geo.rotateX(-Math.PI / 2);
    const posAttr = geo.attributes.position;
    for (let i = 0; i < posAttr.count; i++) {
      posAttr.setY(i, getTerrainHeight(posAttr.getX(i), posAttr.getZ(i)));
    }
    const terrainBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    world.createCollider(
      RAPIER.ColliderDesc.trimesh(
        new Float32Array(posAttr.array),
        new Uint32Array(geo.index!.array)
      ),
      terrainBody
    );

    const wallBody = world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(0, 3.5, 80)
    );
    world.createCollider(RAPIER.ColliderDesc.cuboid(25, 2.0, 1.5), wallBody);

    const def = VEHICLES[1];
    const stats = def.stats;
    const carBody = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setCcdEnabled(true)
        .setTranslation(0, 2.18, 25)
        .setLinearDamping(0.14)
        .setAngularDamping(1.7)
    );
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(
        def.dimensions.width * 0.45,
        def.dimensions.height * 0.34,
        def.dimensions.length * 0.46
      )
        .setTranslation(0, def.dimensions.wheelRadius * 0.85 + def.dimensions.height * 0.34, 0)
        .setMass(stats.mass)
        .setFriction(0.08)
        .setRestitution(0.08),
      carBody
    );

    const simState: RapierCarSimState = {
      prevCompressions: [0, 0, 0, 0],
      wasGrounded: [false, false, false, false],
      wheelTravel: [0, 0, 0, 0],
      nitroAmount: stats.nitroCapacity,
      wheelSpin: 0,
      pitchVisual: 0,
      rollVisual: 0,
      forwardSpeed: 0,
      isDrifting: false,
      isNitroActive: false,
    };

    // Accelerate full speed + nitro into rigid concrete barrier at z=80 with slight turn
    for (let f = 0; f < 220; f++) {
      stepRapierVehicleBody({
        rapier: RAPIER,
        world,
        body: carBody,
        def,
        stats,
        input: { throttle: 1, steer: f > 80 ? 0.3 : 0, handbrake: false, nitro: true },
        simState,
        dt: 1 / 60,
        gravity: 20,
        sensitivity: 1,
        useTerrainFallback: true,
        isRaining: false,
      });
      world.step();

      const p = carBody.translation();
      const terrainY = getTerrainHeight(p.x, p.z);
      expect(p.y).toBeGreaterThanOrEqual(terrainY - 0.05);
      expect(p.y).toBeLessThan(6.0);
    }

    // Force an artificial half-buried penetration + 75 deg roll facing East
    const cur = carBody.translation();
    const gY = getTerrainHeight(cur.x, cur.z);
    const tiltedEast = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.25, Math.PI / 2, 1.3));
    carBody.setTranslation({ x: cur.x, y: gY - 0.55, z: cur.z }, true);
    carBody.setRotation(
      { x: tiltedEast.x, y: tiltedEast.y, z: tiltedEast.z, w: tiltedEast.w },
      true
    );

    for (let f = 0; f < 45; f++) {
      stepRapierVehicleBody({
        rapier: RAPIER,
        world,
        body: carBody,
        def,
        stats,
        input: { throttle: 0, steer: 0, handbrake: false, nitro: false },
        simState,
        dt: 1 / 60,
        gravity: 20,
        sensitivity: 1,
        useTerrainFallback: true,
        isRaining: false,
      });
      world.step();
    }

    const recovered = carBody.translation();
    const rot = carBody.rotation();
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(
      new THREE.Quaternion(rot.x, rot.y, rot.z, rot.w)
    );
    expect(recovered.y).toBeGreaterThanOrEqual(getTerrainHeight(recovered.x, recovered.z) - 0.03);
    expect(up.y).toBeGreaterThan(0.85);

    world.free();
  });

  it('prevents sky launch and under-earth tunneling on Heightfield hills and high-speed police rams', async () => {
    await RAPIER.init();
    const world = new RAPIER.World({ x: 0, y: -20, z: 0 });
    world.timestep = 1 / 60;

    // Real Rapier Heightfield chunk centered on hilly terrain (0, -900)
    const segments = 44;
    const cols = segments + 1;
    const chunkSize = 300;
    const cx = 0;
    const cz = -900;
    const hMat = new Float32Array(cols * cols);
    for (let ix = 0; ix < cols; ix++) {
      const wx = cx - chunkSize * 0.5 + (ix / segments) * chunkSize;
      for (let iz = 0; iz < cols; iz++) {
        const wz = cz - chunkSize * 0.5 + (iz / segments) * chunkSize;
        hMat[ix * cols + iz] = getTerrainHeight(wx, wz);
      }
    }
    const hfBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(cx, 0, cz));
    world.createCollider(
      RAPIER.ColliderDesc.heightfield(segments, segments, hMat, { x: chunkSize, y: 1, z: chunkSize }),
      hfBody
    );

    const def = VEHICLES[0];
    const stats = def.stats;
    const startTerrainY = getTerrainHeight(0, -820);
    const carBody = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setCcdEnabled(true)
        .setTranslation(0, startTerrainY + 0.2, -820)
        .setLinearDamping(0.14)
        .setAngularDamping(1.7)
    );
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(
        def.dimensions.width * 0.45,
        def.dimensions.height * 0.34,
        def.dimensions.length * 0.46
      )
        .setTranslation(0, def.dimensions.wheelRadius * 0.85 + def.dimensions.height * 0.34, 0)
        .setMass(stats.mass)
        .setFriction(0.08)
        .setRestitution(0.08),
      carBody
    );

    const simState: RapierCarSimState = {
      prevCompressions: [0, 0, 0, 0],
      wasGrounded: [false, false, false, false],
      wheelTravel: [0, 0, 0, 0],
      nitroAmount: stats.nitroCapacity,
      wheelSpin: 0,
      pitchVisual: 0,
      rollVisual: 0,
      forwardSpeed: 0,
      isDrifting: false,
      isNitroActive: false,
    };

    // Simulated police cruiser charging head-on at high speed from (0.8, -755) toward player on hills
    let policeX = 0.8;
    let policeZ = -755;
    let policeVx = 0;
    let policeVz = -38;
    let collisionsDetected = 0;

    for (let f = 0; f < 180; f++) {
      stepRapierVehicleBody({
        rapier: RAPIER,
        world,
        body: carBody,
        def,
        stats,
        input: { throttle: 1, steer: 0, handbrake: false, nitro: true },
        simState,
        dt: 1 / 60,
        gravity: 20,
        sensitivity: 1,
        useTerrainFallback: true,
        isRaining: false,
      });

      const pPos = carBody.translation();
      const pLin = carBody.linvel();
      const pAng = carBody.angvel();
      const pRot = carBody.rotation();
      const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(
        new THREE.Quaternion(pRot.x, pRot.y, pRot.z, pRot.w)
      );
      const heading = Math.atan2(fwd.x, fwd.z);

      policeX += policeVx * (1 / 60);
      policeZ += policeVz * (1 / 60);
      const policeY = getTerrainHeight(policeX, policeZ);

      const hit = solveVehiclePairCollision({
        x1: pPos.x,
        y1: pPos.y,
        z1: pPos.z,
        vx1: pLin.x,
        vz1: pLin.z,
        heading1: heading,
        mass1: stats.mass,
        width1: def.dimensions.width,
        length1: def.dimensions.length,
        x2: policeX,
        y2: policeY,
        z2: policeZ,
        vx2: policeVx,
        vz2: policeVz,
        heading2: 0,
        mass2: 1820,
        width2: 1.98,
        length2: 4.55,
      });

      if (hit) {
        collisionsDetected++;
        carBody.setTranslation({ x: pPos.x + hit.push1X, y: pPos.y, z: pPos.z + hit.push1Z }, true);
        carBody.setLinvel({ x: hit.nextVx1, y: pLin.y, z: hit.nextVz1 }, true);
        carBody.setAngvel({ x: pAng.x, y: pAng.y + hit.yawDelta1, z: pAng.z }, true);
        policeX += hit.push2X;
        policeZ += hit.push2Z;
        policeVx = hit.nextVx2;
        policeVz = hit.nextVz2;
      }

      world.step();

      enforceVehiclePostStepGroundGuard({
        body: carBody,
        useTerrainFallback: true,
        maxUpwardSpeed: 13.5,
        wheelBase: def.dimensions.wheelBase,
        trackWidth: def.dimensions.trackWidth,
      });

      const postPos = carBody.translation();
      const postLin = carBody.linvel();
      const postRot = carBody.rotation();
      const postQuat = new THREE.Quaternion(postRot.x, postRot.y, postRot.z, postRot.w);
      const gY = getTerrainHeight(postPos.x, postPos.z);
      // Center and ALL 4 wheel footprints MUST NEVER sink into earth after high-speed collision!
      expect(postPos.y).toBeGreaterThanOrEqual(gY - 0.02);
      for (const [wx, wz] of [
        [def.dimensions.trackWidth, def.dimensions.wheelBase],
        [-def.dimensions.trackWidth, def.dimensions.wheelBase],
        [def.dimensions.trackWidth, -def.dimensions.wheelBase],
        [-def.dimensions.trackWidth, -def.dimensions.wheelBase],
      ]) {
        const wWorld = new THREE.Vector3(wx, 0, wz).applyQuaternion(postQuat).add(postPos);
        expect(wWorld.y).toBeGreaterThanOrEqual(getTerrainHeight(wWorld.x, wWorld.z) - 0.03);
      }
      expect(postPos.y).toBeLessThan(gY + 2.4);
      expect(Math.abs(postLin.y)).toBeLessThan(14.0);
    }

    expect(collisionsDetected).toBeGreaterThan(0);
    world.free();
  });
});
