'use client';

import { useEffect, useState, type PointerEvent } from 'react';
import { ChevronLeft, ChevronRight, CircleGauge, Crosshair, RotateCcw } from 'lucide-react';
import { useGameStore } from '../engine/store';
import { liveTelemetry } from '../engine/telemetry';
import { triggerHapticImpact } from '../engine/haptics';

function hold(press: () => void, release: () => void) {
  return {
    onPointerDown(e: PointerEvent<HTMLButtonElement>) {
      e.currentTarget.setPointerCapture(e.pointerId);
      triggerHapticImpact('light');
      press();
    },
    onLostPointerCapture: release,
    onPointerCancel: release,
  };
}

export function TouchControls({ armed }: { armed: boolean }) {
  const mode = useGameStore((s) => s.touchControlMode);
  const [angle, setAngle] = useState(0);
  const input = liveTelemetry.touchInput;
  useEffect(() => {
    function stop() {
      Object.assign(input, { steer: 0, throttle: 0, handbrake: false, nitro: false, firing: false });
    }
    window.addEventListener('blur', stop);
    return () => {
      window.removeEventListener('blur', stop);
      stop();
    };
  }, [input, mode]);

  useEffect(() => {
    if (mode !== 'tilt') return;
    function tilt(e: DeviceOrientationEvent) {
      const axis = window.innerWidth > window.innerHeight ? e.beta : e.gamma;
      const value = Math.max(-1, Math.min(1, -(axis ?? 0) / 32));
      input.steer = Math.abs(value) < 0.06 ? 0 : value;
    }
    window.addEventListener('deviceorientation', tilt);
    return () => window.removeEventListener('deviceorientation', tilt);
  }, [input, mode]);

  const axis = (key: 'steer' | 'throttle', value: number) =>
    hold(
      () => {
        input[key] = value;
      },
      () => {
        if (input[key] === value) input[key] = 0;
      },
    );
  const press = (key: 'nitro' | 'handbrake' | 'firing') =>
    hold(
      () => {
        input[key] = true;
      },
      () => {
        input[key] = false;
      },
    );
  return (
    <div className="touch-drive">
      <div>
        {mode === 'buttons' ? (
          <>
            <button aria-label="Steer left" {...axis('steer', 1)}>
              <ChevronLeft />
            </button>
            <button aria-label="Steer right" {...axis('steer', -1)}>
              <ChevronRight />
            </button>
          </>
        ) : mode === 'wheel' ? (
          <button
            aria-label="Steering wheel"
            className="ed-wheel"
            {...hold(
              () => {},
              () => {
                input.steer = 0;
                setAngle(0);
              },
            )}
            onPointerMove={(e) => {
              if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
              const box = e.currentTarget.getBoundingClientRect();
              input.steer = Math.max(-1, Math.min(1, 1 - (2 * (e.clientX - box.left)) / box.width));
              setAngle(-input.steer * 95);
            }}
          >
            <CircleGauge size={56} style={{ transform: 'rotate(' + angle + 'deg)' }} />
          </button>
        ) : (
          <span>Tilt to steer</span>
        )}
      </div>
      <div className="ed-pedals">
        <button
          type="button"
          aria-label="Flip car"
          onClick={() => {
            triggerHapticImpact('light');
            if (liveTelemetry.pendingControllerActions.length < 4) {
              liveTelemetry.pendingControllerActions.push('reset_car');
            }
          }}
        >
          <RotateCcw size={16} />
        </button>
        {armed && (
          <button aria-label="Fire" {...press('firing')}>
            <Crosshair />
          </button>
        )}
        <button {...press('handbrake')}>Drift</button>
        <button {...press('nitro')}>Boost</button>
        <button {...axis('throttle', -1)}>Brake</button>
        <button {...axis('throttle', 1)}>Gas</button>
      </div>
    </div>
  );
}
