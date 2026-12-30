'use client';

import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useGameStore } from '../engine/store';
import { liveTelemetry } from '../engine/telemetry';
import { getVehicleById } from '../vehicles/catalog';

/**
 * Renders live Dr. Driving style Back Mirror + Left/Right Side Mirrors directly on the WebGL viewport
 * only when enabled via store.showMirrors, keeping default backbuffer rendering untouched otherwise.
 */
export function LiveMirrorsRenderer() {
  const showMirrors = useGameStore((s) => s.showMirrors);
  if (!showMirrors) return null;
  return <ActiveMirrorsRenderer />;
}

function ActiveMirrorsRenderer() {
  const { gl, scene, camera, size } = useThree();
  const quality = useGameStore((s) => s.graphicsQuality);
  const selectedVehicleId = useGameStore((s) => s.selectedVehicleId);
  const def = useMemo(() => getVehicleById(selectedVehicleId), [selectedVehicleId]);

  const resources = useMemo(() => {
    const createTarget = (w: number, h: number) => {
      const rt = new THREE.WebGLRenderTarget(w, h, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        format: THREE.RGBAFormat,
        depthBuffer: true,
      });
      // Flip X on texture UVs so rear view behaves like an authentic car mirror
      rt.texture.wrapS = THREE.RepeatWrapping;
      rt.texture.repeat.x = -1;
      rt.texture.offset.x = 1;
      return rt;
    };

    const rtRear = createTarget(320, 112);
    const rtLeft = createTarget(160, 108);
    const rtRight = createTarget(160, 108);

    const camRear = new THREE.PerspectiveCamera(62, 320 / 112, 0.4, 260);
    const camLeft = new THREE.PerspectiveCamera(56, 160 / 108, 0.4, 220);
    const camRight = new THREE.PerspectiveCamera(56, 160 / 108, 0.4, 220);

    const orthoCam = new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1);
    const overlayScene = new THREE.Scene();

    const addMirrorQuad = (
      texture: THREE.Texture,
      cx: number,
      cy: number,
      w: number,
      h: number,
      borderColor: string
    ) => {
      const bezel = new THREE.Mesh(
        new THREE.PlaneGeometry(w + 0.012, h + 0.018),
        new THREE.MeshBasicMaterial({ color: borderColor, depthTest: false, depthWrite: false })
      );
      bezel.position.set(cx, cy, -0.2);

      const glass = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({ map: texture, depthTest: false, depthWrite: false })
      );
      glass.position.set(cx, cy, -0.1);
      overlayScene.add(bezel, glass);
    };

    // Positioned cleanly below the top HUD button strip so controls never overlap mirrors
    addMirrorQuad(rtRear.texture, 0.5, 0.805, 0.22, 0.105, '#0f172a');
    addMirrorQuad(rtLeft.texture, 0.315, 0.78, 0.11, 0.095, '#1e293b');
    addMirrorQuad(rtRight.texture, 0.685, 0.78, 0.11, 0.095, '#1e293b');

    return { rtRear, rtLeft, rtRight, camRear, camLeft, camRight, orthoCam, overlayScene };
  }, []);

  useEffect(() => {
    return () => {
      resources.rtRear.dispose();
      resources.rtLeft.dispose();
      resources.rtRight.dispose();
    };
  }, [resources]);

  const nextCapture = useRef(0);
  const captureStep = useRef(0);
  useFrame(({ clock }) => {
    const state = useGameStore.getState();
    if (state.paused || state.screen !== 'playing') {
      if (quality !== 'ULTRA') {
        gl.setRenderTarget(null);
        gl.render(scene, camera);
      }
      return;
    }

    const prevTarget = gl.getRenderTarget();
    const prevAutoClear = gl.autoClear;
    const prevShadowEnabled = gl.shadowMap.enabled;

    if (clock.elapsedTime >= nextCapture.current) {
      nextCapture.current = clock.elapsedTime + 1 / 24 - 0.001;
      const px = liveTelemetry.x;
      const py = liveTelemetry.y;
      const pz = liveTelemetry.z;
      const h = liveTelemetry.heading;

      const fwdX = Math.sin(h);
      const fwdZ = Math.cos(h);
      const rightX = -fwdZ;
      const rightZ = fwdX;

      const halfL = def.dimensions.length * 0.5;
      const halfW = def.dimensions.width * 0.5;
      const topY = py + def.dimensions.height + 0.35;
      const wingY = py + def.dimensions.height * 0.78;

      // 1. Center Rearview Camera
      resources.camRear.position.set(
        px - fwdX * (halfL + 0.3),
        topY,
        pz - fwdZ * (halfL + 0.3)
      );
      resources.camRear.lookAt(
        px - fwdX * 45,
        py + def.dimensions.height * 0.65,
        pz - fwdZ * 45
      );

      // 2. Left Side Mirror Camera
      resources.camLeft.position.set(
        px + rightX * (halfW + 0.22),
        wingY,
        pz + rightZ * (halfW + 0.22)
      );
      resources.camLeft.lookAt(
        px - fwdX * 36 + rightX * 8.5,
        wingY - 0.1,
        pz - fwdZ * 36 + rightZ * 8.5
      );

      // 3. Right Side Mirror Camera
      resources.camRight.position.set(
        px - rightX * (halfW + 0.22),
        wingY,
        pz - rightZ * (halfW + 0.22)
      );
      resources.camRight.lookAt(
        px - fwdX * 36 - rightX * 8.5,
        wingY - 0.1,
        pz - fwdZ * 36 - rightZ * 8.5
      );

      gl.shadowMap.enabled = false;
      gl.autoClear = true;

      // One mirror per capture: rear, left, rear, right
      const step = captureStep.current++ % 4;
      const [target, mirrorCam] =
        step === 1 ? [resources.rtLeft, resources.camLeft]
        : step === 3 ? [resources.rtRight, resources.camRight]
        : [resources.rtRear, resources.camRear];
      gl.setRenderTarget(target);
      gl.clear();
      gl.render(scene, mirrorCam);




    }

    if (quality !== 'ULTRA') {
      gl.shadowMap.enabled = prevShadowEnabled;
      gl.setRenderTarget(null);
      gl.autoClear = true;
      gl.setViewport(0, 0, size.width, size.height);
      gl.setScissorTest(false);
      gl.render(scene, camera);
    }

    gl.setRenderTarget(null);
    gl.autoClear = false;
    gl.setViewport(0, 0, size.width, size.height);
    gl.setScissorTest(false);
    gl.clearDepth();
    gl.render(resources.overlayScene, resources.orthoCam);

    gl.shadowMap.enabled = prevShadowEnabled;
    gl.autoClear = prevAutoClear;
    if (prevTarget) gl.setRenderTarget(prevTarget);
  }, 10);

  return null;
}
