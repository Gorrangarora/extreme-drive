import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { Client } from '@colyseus/sdk';

const TEST_NEXT_PORT = 3099;
const TEST_COLYSEUS_PORT = 2599;

function waitForOutput(proc, pattern, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    let buffer = '';
    const timer = setTimeout(() => {
      reject(new Error(`Timeout waiting for "${pattern}". Output:\n${buffer}`));
    }, timeoutMs);

    const onData = (chunk) => {
      buffer += chunk.toString();
      if (buffer.includes(pattern)) {
        clearTimeout(timer);
        resolve(buffer);
      }
    };
    proc.stdout.on('data', onData);
    proc.stderr.on('data', onData);
    proc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Process exited early with code ${code}. Output:\n${buffer}`));
    });
  });
}

async function main() {
  console.log('1) Starting temporary Colyseus server on port', TEST_COLYSEUS_PORT);
  const colyseusProc = spawn(process.execPath, ['server/dist/index.js'], {
    env: {
      ...process.env,
      PORT: String(TEST_COLYSEUS_PORT),
      ALLOWED_ORIGINS: `http://localhost:${TEST_NEXT_PORT},http://localhost:3000`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  console.log('2) Starting temporary Next.js server on port', TEST_NEXT_PORT);
  const nextProc = spawn(
    process.execPath,
    ['node_modules/next/dist/bin/next', 'start', '-p', String(TEST_NEXT_PORT)],
    {
      env: {
        ...process.env,
        NEXT_PUBLIC_MULTIPLAYER_URL: `http://localhost:${TEST_COLYSEUS_PORT}`,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );

  try {
    await Promise.all([
      waitForOutput(colyseusProc, `listening on ws://localhost:${TEST_COLYSEUS_PORT}`),
      waitForOutput(nextProc, 'Ready in'),
    ]);
    console.log('   Both servers booted cleanly!');

    // Verify Next.js pages, APIs & all 7 GLB binary models
    const pageRes = await fetch(`http://localhost:${TEST_NEXT_PORT}/`);
    assert.equal(pageRes.status, 200, 'Home page should return 200');
    const html = await pageRes.text();
    assert.ok(html.includes('EXTREME'), 'Home HTML should contain EXTREME DRIVE');

    const healthRes = await fetch(`http://localhost:${TEST_NEXT_PORT}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = await healthRes.json();
    assert.equal(healthJson.ok, true);

    const lbRes = await fetch(`http://localhost:${TEST_NEXT_PORT}/api/leaderboard`);
    assert.equal(lbRes.status, 200);

    const cars = [
      'car_sierra_sedan_red',
      'car_sierra_sedan_green',
      'car_sierra_sedan_white',
      'car_sierra_sedan_blue',
      'suv_bronco_grey',
      'suv_bronco_blue_offroad',
      'suv_bronco_black',
      'bike_hornet_naked_red',
      'bike_bullet_classic_black',
    ];
    for (const carFile of cars) {
      const glbRes = await fetch(`http://localhost:${TEST_NEXT_PORT}/models/cars/${carFile}.glb`);
      assert.equal(glbRes.status, 200, `${carFile}.glb should return 200`);
      const buf = Buffer.from(await glbRes.arrayBuffer());
      assert.equal(buf.toString('ascii', 0, 4), 'glTF', `${carFile}.glb must start with glTF header`);
    }
    console.log('   Next.js HTML, API routes, and car-module GLB binaries verified!');

    // Verify Colyseus HTTP health & live room matchmaking
    const mpHealth = await fetch(`http://localhost:${TEST_COLYSEUS_PORT}/health`);
    assert.equal(mpHealth.status, 200);

    const sdkA = new Client(`http://localhost:${TEST_COLYSEUS_PORT}`);
    const sdkB = new Client(`http://localhost:${TEST_COLYSEUS_PORT}`);

    // Test RaceRoom flow
    const raceA = await sdkA.create('race_room', {
      username: 'TesterA',
      vehicleId: 'car-sierra-red',
      trackId: 'circuit-metro-gp',
      isPrivate: false,
    });
    if (!raceA.state?.roomCode) {
      await new Promise((r) => raceA.onStateChange.once(r));
    }
    const roomCode = raceA.state.roomCode;
    assert.ok(roomCode && roomCode.length === 6, 'RaceRoom should generate 6-char roomCode');

    const byCodeRes = await fetch(
      `http://localhost:${TEST_COLYSEUS_PORT}/api/rooms/by-code/${roomCode}`
    );
    assert.equal(byCodeRes.status, 200);
    const byCodeJson = await byCodeRes.json();
    assert.equal(byCodeJson.room.roomId, raceA.roomId);

    const raceB = await sdkB.joinById(raceA.roomId, {
      username: 'TesterB',
      vehicleId: 'car-sierra-blue',
    });

    raceA.send('move', { x: 10, y: 2.5, z: 20, heading: 1.2, speedKmh: 120 });
    raceA.send('start_race', {});
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(raceA.state.players.size, 2, 'Both players should sync in RaceRoom');
    assert.equal(raceB.state.phase, 'countdown', 'Host start_race should trigger countdown');

    await raceA.leave(true);
    await raceB.leave(true);
    console.log('   Colyseus RaceRoom matchmaking, roomCode lookup, and state sync verified!');

    // Test CombatRoom flow
    const combatA = await sdkA.create('combat_room', {
      username: 'FighterA',
      arenaId: 'apex-colosseum',
      variant: 'ffa',
    });
    const combatB = await sdkB.joinById(combatA.roomId, {
      username: 'FighterB',
    });

    combatA.send('start_combat', {});
    // Wait for 3s countdown -> active
    await new Promise((r) => setTimeout(r, 3400));
    assert.equal(combatA.state.phase, 'active', 'CombatRoom should enter active phase');

    const initialHealthB = combatA.state.players.get(combatB.sessionId).health;
    combatA.send('hit', { targetSessionId: combatB.sessionId, damage: 60 });
    await new Promise((r) => setTimeout(r, 250));
    const afterHealthB = combatA.state.players.get(combatB.sessionId).health;
    const afterArmorB = combatA.state.players.get(combatB.sessionId).armor;
    assert.ok(
      afterHealthB < initialHealthB || afterArmorB < 100,
      'Authoritative combat hit should reduce victim armor/health'
    );

    await combatA.leave(true);
    await combatB.leave(true);
    console.log('   Colyseus CombatRoom active phase & authoritative hit validation verified!');
    console.log('ALL E2E CHECKS PASSED!');
  } finally {
    colyseusProc.kill();
    nextProc.kill();
  }
}

main().catch((err) => {
  console.error('E2E verification failed:', err);
  process.exit(1);
});
