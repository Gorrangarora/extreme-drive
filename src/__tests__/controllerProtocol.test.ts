import { describe, expect, it } from 'vitest';
import {
  buildEmptyTelemetryPacket,
  clampControllerInput,
  createPingStabilizer,
  generatePairCode,
  isValidPairCode,
  normalizePairCode,
} from '../game/controller/controllerProtocol';
import {
  computeRawWheelAngleDeg,
  mapPointerToControllerSpace,
  tiltDegToSteer,
  upVectorFromDeviceOrientation,
  upVectorFromGravity,
  wrapAngleDeltaDeg,
} from '../game/controller/gyroMath';
import { GET, POST } from '../app/api/controller/route';

describe('mobile controller pairing & protocol', () => {
  it('generates and validates 6-digit pairing codes', () => {
    for (let i = 0; i < 20; i++) {
      const code = generatePairCode();
      expect(code).toMatch(/^[0-9]{6}$/);
      expect(isValidPairCode(code)).toBe(true);
    }

    expect(normalizePairCode(' ab-12 9f ')).toBe('AB129F');
    expect(isValidPairCode('AB129F')).toBe(true);
    expect(isValidPairCode('12')).toBe(false);
    expect(isValidPairCode('INVALID-CODE-TOO-LONG')).toBe(false);
  });

  it('clamps analog axes and filters unknown one-shot actions', () => {
    const clamped = clampControllerInput({
      throttle: 9.5,
      steer: -4.2,
      handbrake: true,
      nitro: false,
      firing: true,
      horn: false,
      action: 'cycle_camera',
    });
    expect(clamped.throttle).toBe(1);
    expect(clamped.steer).toBe(-1);
    expect(clamped.handbrake).toBe(true);
    expect(clamped.firing).toBe(true);
    expect(clamped.action).toBe('cycle_camera');

    const badAction = clampControllerInput({
      throttle: Number.NaN,
      steer: Number.POSITIVE_INFINITY,
      action: 'hack_server' as never,
    });
    expect(badAction.throttle).toBe(0);
    expect(badAction.steer).toBe(0);
    expect(badAction.action).toBeUndefined();

    const mirrorAction = clampControllerInput({
      throttle: 0,
      steer: 0,
      action: 'toggle_mirrors',
    });
    expect(mirrorAction.action).toBe('toggle_mirrors');
    expect(buildEmptyTelemetryPacket().mirrorsOn).toBe(true);
  });

  it('stabilizes noisy gamepad RTT samples without jumping on Wi-Fi spikes or flickering on small jitter', () => {
    const filter = createPingStabilizer();
    expect(filter.record(7, 'webrtc')).toBe(7);
    // Small +-2ms jitter stays rock steady
    expect(filter.record(9, 'webrtc')).toBe(7);
    expect(filter.record(6, 'webrtc')).toBe(7);
    // Single isolated tail spikes do not jump displayed ping
    expect(filter.record(240, 'webrtc')).toBe(7);
    expect(filter.record(7, 'webrtc')).toBe(7);
    expect(filter.record(190, 'webrtc')).toBe(7);
    expect(filter.record(8, 'webrtc')).toBe(7);

    // Cold-start first HTTP TLS spike drops cleanly to normal baseline within 3 samples, and multiple tail spikes never cause flicker
    const httpFilter = createPingStabilizer();
    expect(httpFilter.record(280, 'http')).toBe(280);
    expect(httpFilter.record(12, 'http')).toBe(12);
    expect(httpFilter.record(11, 'http')).toBe(12);
    expect(httpFilter.record(220, 'http')).toBe(12);
    expect(httpFilter.record(13, 'http')).toBe(12);
    expect(httpFilter.record(190, 'http')).toBe(12);
    expect(httpFilter.record(11, 'http')).toBe(12);
    expect(httpFilter.record(6, 'webrtc')).toBe(6);
  });

  it('computes gimbal-free gyro wheel angle and rotated landscape touch axes cleanly', () => {
    // Holding phone horizontal (landscape_ccw) upright: gamma=-60, beta=-25 (steer left)
    const upLeft = upVectorFromDeviceOrientation(-25, -60);
    const angleLeft = computeRawWheelAngleDeg(upLeft, 'landscape_ccw');
    expect(angleLeft).toBeCloseTo(-25, 1);
    expect(tiltDegToSteer(angleLeft)).toBeGreaterThan(0.7);

    // Same physical left turn past vertical (gamma=+60, beta=-155): gimbal lock must not flip steering
    const upPastVert = upVectorFromDeviceOrientation(-155, 60);
    const anglePastVert = computeRawWheelAngleDeg(upPastVert, 'landscape_ccw');
    expect(anglePastVert).toBeCloseTo(-25, 1);

    // Gravity accelerometer vector fallback produces matching angle
    const upGrav = upVectorFromGravity(7.7, -4.14, 4.44);
    expect(upGrav).not.toBeNull();
    expect(computeRawWheelAngleDeg(upGrav!, 'landscape_ccw')).toBeCloseTo(-25, 0);

    // Angle wraparound across +-180 boundary
    expect(wrapAngleDeltaDeg(-175 - 175)).toBeCloseTo(10, 5);

    // Rotated +90deg portrait->landscape pointer mapping: dragging upward toward screen top maps to horizontal left (dx < 0)
    const pt = mapPointerToControllerSpace(200, 120, 200, 200, true);
    expect(pt.dx).toBe(-80);
    expect(pt.dy).toBe(0);
  });

  it('serves LAN info and pairs host + phone over /api/controller', async () => {
    const infoRes = await GET(new Request('http://localhost:3000/api/controller?info=1'));
    expect(infoRes.status).toBe(200);
    const infoJson = (await infoRes.json()) as { ok: boolean; lanHosts: string[] };
    expect(infoJson.ok).toBe(true);
    expect(Array.isArray(infoJson.lanHosts)).toBe(true);

    const code = '774422';
    const regRes = await POST(
      new Request('http://localhost:3000/api/controller', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, action: 'host_register', reset: true }),
      })
    );
    expect(regRes.status).toBe(200);
    expect(((await regRes.json()) as { hostConnected: boolean }).hostConnected).toBe(true);

    const padConnRes = await POST(
      new Request('http://localhost:3000/api/controller', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, action: 'pad_connect', deviceName: 'Test Phone' }),
      })
    );
    expect(padConnRes.status).toBe(200);

    const padInputRes = await POST(
      new Request('http://localhost:3000/api/controller', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code,
          action: 'pad_input',
          input: {
            throttle: 0.85,
            steer: -0.4,
            handbrake: false,
            nitro: true,
            firing: false,
            horn: true,
            action: 'toggle_headlights',
          },
        }),
      })
    );
    expect(padInputRes.status).toBe(200);

    const hostPollRes = await POST(
      new Request('http://localhost:3000/api/controller', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code,
          action: 'host_telemetry',
          telemetry: { ...buildEmptyTelemetryPacket(), speedKmh: 98, gear: '4', mirrorsOn: true },
        }),
      })
    );
    expect(hostPollRes.status).toBe(200);
    const pollJson = (await hostPollRes.json()) as {
      padConnected: boolean;
      padDeviceName: string;
      input: { throttle: number; steer: number; nitro: boolean; horn: boolean };
      actions: string[];
    };
    expect(pollJson.padConnected).toBe(true);
    expect(pollJson.padDeviceName).toBe('Test Phone');
    expect(pollJson.input.throttle).toBeCloseTo(0.85);
    expect(pollJson.input.steer).toBeCloseTo(-0.4);
    expect(pollJson.input.nitro).toBe(true);
    expect(pollJson.input.horn).toBe(true);
    expect(pollJson.actions).toEqual(['toggle_headlights']);

    // Drained actions should not repeat on next poll
    const secondPoll = await POST(
      new Request('http://localhost:3000/api/controller', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, action: 'host_telemetry' }),
      })
    );
    const secondJson = (await secondPoll.json()) as { actions: string[] };
    expect(secondJson.actions).toEqual([]);

    // Phone poll via GET receives updated host telemetry including mirrorsOn
    const padPoll = await GET(
      new Request(`http://localhost:3000/api/controller?code=${code}&role=pad`)
    );
    expect(padPoll.status).toBe(200);
    const padJson = (await padPoll.json()) as { telemetry: { speedKmh: number; mirrorsOn: boolean } };
    expect(padJson.telemetry.speedKmh).toBe(98);
    expect(padJson.telemetry.mirrorsOn).toBe(true);

    // Lightweight ping probe returns ok and increments padConnectSeq cleanly on rescan
    const pingRes = await GET(
      new Request(`http://localhost:3000/api/controller?code=${code}&role=pad&ping=1`)
    );
    expect(pingRes.status).toBe(200);
    expect(((await pingRes.json()) as { hostConnected: boolean; padConnected: boolean }).padConnected).toBe(true);

    const rescanRes = await POST(
      new Request('http://localhost:3000/api/controller', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, action: 'pad_connect', deviceName: 'Test Phone' }),
      })
    );
    expect(((await rescanRes.json()) as { padConnectSeq: number }).padConnectSeq).toBeGreaterThanOrEqual(2);

    // SSE stream pushes initial state with mirrorsOn over event-stream
    const sseAc = new AbortController();
    const sseRes = await GET(
      new Request(`http://localhost:3000/api/controller?code=${code}&role=pad&stream=1`, {
        signal: sseAc.signal,
      })
    );
    expect(sseRes.status).toBe(200);
    expect(sseRes.headers.get('content-type')).toContain('text/event-stream');
    const reader = sseRes.body?.getReader();
    expect(reader).toBeDefined();
    const firstChunk = await reader!.read();
    const decoded = new TextDecoder().decode(firstChunk.value);
    expect(decoded).toContain('event: init');
    expect(decoded).toContain('"mirrorsOn":true');
    sseAc.abort();
    await reader?.cancel();
  });
});
