export type ControllerGripMode = 'landscape_ccw' | 'landscape_cw' | 'portrait';

export interface UpVector3 {
  ux: number;
  uy: number;
  uz: number;
}

const DEG_TO_RAD = Math.PI / 180;

/**
 * Converts W3C DeviceOrientation Euler angles (beta, gamma) into the world Up
 * unit vector in device-local coordinates, avoiding Euler gimbal-lock flips
 * when the phone is held nearly upright like a racing wheel.
 */
export function upVectorFromDeviceOrientation(betaDeg: number, gammaDeg: number): UpVector3 {
  const b = betaDeg * DEG_TO_RAD;
  const g = gammaDeg * DEG_TO_RAD;
  return {
    ux: -Math.cos(b) * Math.sin(g),
    uy: Math.sin(b),
    uz: Math.cos(b) * Math.cos(g),
  };
}

/**
 * Converts raw DeviceMotion `accelerationIncludingGravity` readings into an
 * approximately unit-length world Up vector in device-local coordinates.
 */
export function upVectorFromGravity(gx: number, gy: number, gz: number): UpVector3 | null {
  const mag = Math.hypot(gx, gy, gz);
  if (!Number.isFinite(mag) || mag < 2.0) return null;
  return {
    ux: gx / mag,
    uy: gy / mag,
    uz: gz / mag,
  };
}

/**
 * Computes raw steering wheel roll angle (degrees) in [-180, 180] from a device
 * Up vector and physical grip orientation.
 */
export function computeRawWheelAngleDeg(up: UpVector3, grip: ControllerGripMode): number {
  if (grip === 'portrait') {
    // Portrait upright: +X points right, so left tilt raises +X (ux > 0) -> negate for CCW-negative wheel convention
    return -Math.atan2(up.ux, Math.hypot(up.uy, up.uz)) * (180 / Math.PI);
  }
  const axis = grip === 'landscape_cw' ? -up.uy : up.uy;
  const perp = Math.abs(up.ux);
  return Math.atan2(axis, Math.hypot(perp, up.uz)) * (180 / Math.PI);
}

/**
 * Normalizes any angle delta into [-180, +180] degrees to prevent 360-degree jumps.
 */
export function wrapAngleDeltaDeg(deltaDeg: number): number {
  let d = ((deltaDeg + 180) % 360 + 360) % 360 - 180;
  if (d < -180) d += 360;
  return d;
}

/**
 * Maps relative steering wheel tilt angle (deg) to game steer in [-1 (right), +1 (left)].
 */
export function tiltDegToSteer(deltaDeg: number, maxTiltDeg = 32, deadzoneNorm = 0.07): number {
  const norm = Math.max(-1, Math.min(1, -deltaDeg / maxTiltDeg));
  if (Math.abs(norm) < deadzoneNorm) return 0;
  // Smooth re-scaling outside deadzone for crisp center control
  const sign = Math.sign(norm);
  return sign * ((Math.abs(norm) - deadzoneNorm) / (1 - deadzoneNorm));
}

/**
 * Transforms screen-space pointer coordinates into the controller container's
 * local horizontal XY coordinates, handling 90deg CSS landscape rotation cleanly.
 */
export function mapPointerToControllerSpace(
  clientX: number,
  clientY: number,
  rectCenterX: number,
  rectCenterY: number,
  isCssRotatedLandscape: boolean
): { dx: number; dy: number } {
  const sx = clientX - rectCenterX;
  const sy = clientY - rectCenterY;
  if (!isCssRotatedLandscape) {
    return { dx: sx, dy: sy };
  }
  // Container is rotated +90deg clockwise: visual +X aligns with screen +Y, visual +Y aligns with screen -X
  return { dx: sy || 0, dy: -sx || 0 };
}
