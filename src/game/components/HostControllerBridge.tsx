'use client';

import { useEffect } from 'react';
import { startHostControllerSession } from '@/game/controller/controllerBridge';
import { type ControllerTelemetryPacket } from '@/game/controller/controllerProtocol';
import { useGameStore } from '@/game/engine/store';
import { liveTelemetry } from '@/game/engine/telemetry';
import { VEHICLES } from '@/game/vehicles/catalog';

/**
 * Keeps the desktop host controller session listening across menus and active gameplay,
 * feeding incoming phone gamepad inputs into `liveTelemetry` and pushing live vehicle HUD back.
 */
export function HostControllerBridge() {
  const controllerCode = useGameStore((s) => s.controllerCode);
  const setControllerStatus = useGameStore((s) => s.setControllerStatus);

  useEffect(() => {
    const staleTimer = window.setInterval(() => {
      const rc = liveTelemetry.remoteController;
      if (rc.connected && rc.lastPacketAt > 0 && Date.now() - rc.lastPacketAt > 380) {
        rc.throttle = 0;
        rc.steer = 0;
        rc.handbrake = false;
        rc.nitro = false;
        rc.firing = false;
        rc.horn = false;
      }
    }, 80);

    const session = startHostControllerSession({
      pairCode: controllerCode,
      onInput: (pkt) => {
        liveTelemetry.remoteController = {
          connected: true,
          throttle: pkt.throttle,
          steer: pkt.steer,
          handbrake: pkt.handbrake,
          nitro: pkt.nitro,
          firing: pkt.firing,
          horn: pkt.horn,
          lastPacketAt: Date.now(),
        };
      },
      onAction: (action) => {
        if (action === 'toggle_pause') {
          const st = useGameStore.getState();
          if (st.screen === 'playing') {
            st.setPaused(!st.paused);
          }
          return;
        }
        if (action === 'toggle_mirrors') {
          useGameStore.getState().toggleMirrors();
          return;
        }
        if (action === 'toggle_headlights') {
          useGameStore.getState().toggleHeadlights();
          return;
        }
        if (action === 'toggle_weapons') {
          useGameStore.getState().toggleWeapons();
          return;
        }
        if (liveTelemetry.pendingControllerActions.length < 16) {
          liveTelemetry.pendingControllerActions.push(action);
        }
      },
      onStatus: (status) => {
        liveTelemetry.remoteController.connected = status.padConnected;
        if (!status.padConnected) {
          liveTelemetry.remoteController.throttle = 0;
          liveTelemetry.remoteController.steer = 0;
          liveTelemetry.remoteController.handbrake = false;
          liveTelemetry.remoteController.nitro = false;
          liveTelemetry.remoteController.firing = false;
          liveTelemetry.remoteController.horn = false;
        }
        setControllerStatus({
          controllerConnected: status.padConnected,
          controllerTransport: status.transport,
          controllerPingMs: status.pingMs,
        });
      },
      getTelemetry: (): ControllerTelemetryPacket => {
        const st = useGameStore.getState();
        const vehicle = VEHICLES.find((v) => v.id === st.selectedVehicleId) ?? VEHICLES[0];
        return {
          speedKmh: Math.round(liveTelemetry.speedKmh),
          gear: liveTelemetry.gear,
          rpm: Math.round(liveTelemetry.rpm),
          nitro: Math.round(liveTelemetry.nitro),
          health: Math.round(st.health),
          maxHealth: Math.round(st.maxHealth),
          armor: Math.round(st.armor),
          maxArmor: Math.round(st.maxArmor),
          wantedLevel: st.wantedLevel,
          activeWeapon: st.activeWeapon,
          mode: st.mode,
          biome: liveTelemetry.biome || 'City',
          headlightsOn: liveTelemetry.headlightsOn,
          mirrorsOn: st.showMirrors,
          weaponsVisible: st.showWeapons,
          vehicleName: vehicle.name,
          paused: st.paused,
          ts: Date.now(),
        };
      },
    });

    return () => {
      window.clearInterval(staleTimer);
      session.disconnect();
      liveTelemetry.remoteController.connected = false;
      liveTelemetry.remoteController.throttle = 0;
      liveTelemetry.remoteController.steer = 0;
      setControllerStatus({
        controllerConnected: false,
        controllerTransport: 'none',
        controllerPingMs: 0,
      });
    };
  }, [controllerCode, setControllerStatus]);

  return null;
}
