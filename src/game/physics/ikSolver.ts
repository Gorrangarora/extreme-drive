/**
 * Analytic 2-Bone IK, Multi-Link FABRIK Solver & Aim-Strut Kinematics.
 * Strictly visual / articulated mechanical animation (never overrides Rapier physics).
 */

import * as THREE from 'three';

export interface IK2BoneResult {
  jointPos: THREE.Vector3;
  endPos: THREE.Vector3;
  upperLen: number;
  lowerLen: number;
}

const _tmpRootToTarget = new THREE.Vector3();
const _tmpDir = new THREE.Vector3();
const _tmpPole = new THREE.Vector3();
const _tmpBend = new THREE.Vector3();

/**
 * Analytic Law-of-Cosines 2-Bone IK Solver with pole vector hinge orientation.
 * Guaranteed NaN-free and clamped safely to prevent hyper-extension popping.
 */
export function solveTwoBoneIK(
  rootPos: THREE.Vector3,
  targetPos: THREE.Vector3,
  poleHint: THREE.Vector3,
  upperLen: number,
  lowerLen: number,
  outJoint = new THREE.Vector3(),
  outEnd = new THREE.Vector3()
): IK2BoneResult {
  _tmpRootToTarget.subVectors(targetPos, rootPos);
  const rawDist = _tmpRootToTarget.length();
  const minReach = Math.max(0.02, Math.abs(upperLen - lowerLen) + 0.015);
  const maxReach = Math.max(minReach + 0.01, upperLen + lowerLen - 0.012);
  const dist = Math.max(minReach, Math.min(maxReach, rawDist));

  if (rawDist > 1e-6) {
    _tmpDir.copy(_tmpRootToTarget).multiplyScalar(1 / rawDist);
  } else {
    _tmpDir.set(0, -1, 0);
  }

  outEnd.copy(rootPos).addScaledVector(_tmpDir, dist);

  // Project poleHint onto plane perpendicular to _tmpDir
  const poleDot = poleHint.dot(_tmpDir);
  _tmpPole.copy(poleHint).addScaledVector(_tmpDir, -poleDot);
  if (_tmpPole.lengthSq() < 1e-6) {
    _tmpPole.set(0, 1, 0).addScaledVector(_tmpDir, -_tmpDir.y);
    if (_tmpPole.lengthSq() < 1e-6) _tmpPole.set(1, 0, 0);
  }
  _tmpPole.normalize();

  // Law of cosines for triangle (upperLen, dist, lowerLen)
  const cosAngle = Math.max(
    -1,
    Math.min(1, (upperLen * upperLen + dist * dist - lowerLen * lowerLen) / (2 * upperLen * dist))
  );
  const sinAngle = Math.sqrt(Math.max(0, 1 - cosAngle * cosAngle));

  _tmpBend
    .copy(_tmpDir)
    .multiplyScalar(upperLen * cosAngle)
    .addScaledVector(_tmpPole, upperLen * sinAngle);

  outJoint.copy(rootPos).add(_tmpBend);

  return {
    jointPos: outJoint,
    endPos: outEnd,
    upperLen,
    lowerLen,
  };
}

/**
 * Forward And Backward Reaching Inverse Kinematics (FABRIK) solver for articulated
 * multi-segment chains (robotic harbor cranes, cables, mechanical arms).
 */
export function solveFABRIK(
  joints: THREE.Vector3[],
  lengths: number[],
  target: THREE.Vector3,
  iterations = 6,
  tolerance = 0.005
): THREE.Vector3[] {
  const n = joints.length;
  if (n < 2) return joints;

  const root = joints[0].clone();
  const totalLen = lengths.reduce((a, b) => a + b, 0);

  if (root.distanceTo(target) >= totalLen) {
    const dir = target.clone().sub(root).normalize();
    for (let i = 1; i < n; i++) {
      joints[i].copy(joints[i - 1]).addScaledVector(dir, lengths[i - 1]);
    }
    return joints;
  }

  for (let iter = 0; iter < iterations; iter++) {
    if (joints[n - 1].distanceTo(target) < tolerance) break;

    // Backward pass: pin end effector to target
    joints[n - 1].copy(target);
    for (let i = n - 2; i >= 0; i--) {
      const dir = joints[i].clone().sub(joints[i + 1]);
      const d = dir.length() || 1e-4;
      joints[i].copy(joints[i + 1]).addScaledVector(dir, lengths[i] / d);
    }

    // Forward pass: re-anchor base at root
    joints[0].copy(root);
    for (let i = 0; i < n - 1; i++) {
      const dir = joints[i + 1].clone().sub(joints[i]);
      const d = dir.length() || 1e-4;
      joints[i + 1].copy(joints[i]).addScaledVector(dir, lengths[i] / d);
    }
  }

  return joints;
}

const _segDelta = new THREE.Vector3();
const _yAxis = new THREE.Vector3(0, 1, 0);

/**
 * Aligns a cylinder / rod mesh whose local length runs along +Y cleanly between `a` and `b`.
 */
export function alignLinkBetween(
  obj: THREE.Object3D,
  a: THREE.Vector3,
  b: THREE.Vector3,
  uniformThickness = 1
): number {
  _segDelta.subVectors(b, a);
  const len = Math.max(1e-4, _segDelta.length());
  obj.position.copy(a).lerp(b, 0.5);
  obj.quaternion.setFromUnitVectors(_yAxis, _segDelta.multiplyScalar(1 / len));
  obj.scale.set(uniformThickness, len, uniformThickness);
  return len;
}
