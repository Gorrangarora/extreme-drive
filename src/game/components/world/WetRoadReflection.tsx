'use client';

import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { useGameStore } from '../../engine/store';
import { liveTelemetry } from '../../engine/telemetry';
import { FOREST_LAKES } from '../../world/worldMap';

const shader = {
  name: 'WetRoad',
  uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null } },
  vertexShader: `
    uniform mat4 textureMatrix;
    varying vec4 vUv;
    varying vec3 vWorld;
    void main() {
      vUv = textureMatrix * vec4(position, 1.0);
      vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
      gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
    }`,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    varying vec4 vUv;
    varying vec3 vWorld;
    void main() {
      vec4 uv = vUv;
      uv.xy += vec2(sin(vWorld.x * 2.3), cos(vWorld.z * 2.1)) * 0.004 * uv.w;
      vec3 v = normalize(cameraPosition - vWorld);
      float fresnel = 0.08 + 0.55 * pow(1.0 - max(v.y, 0.0), 4.0);
      float fade = 1.0 - smoothstep(60.0, 120.0, distance(cameraPosition, vWorld));
      gl_FragColor = vec4(texture2DProj(tDiffuse, uv).rgb, fresnel * fade);
    }`,
};

/** Planar reflection for wet downtown streets and the eastern ocean (HIGH and ULTRA). */
export function WetRoadReflection() {
  const quality = useGameStore((s) => s.graphicsQuality);
  const size = quality === 'ULTRA' ? 1024 : 512;
  const mirror = useMemo(() => {
    const r = new Reflector(new THREE.PlaneGeometry(260, 260), { textureWidth: size, textureHeight: size, shader });
    r.rotation.x = -Math.PI / 2;
    const m = r.material as THREE.ShaderMaterial;
    m.transparent = true;
    m.depthWrite = false;
    return r;
  }, [size]);
  useEffect(() => () => { mirror.geometry.dispose(); mirror.dispose(); }, [mirror]);

  useFrame(() => {
    const { x, y, z } = liveTelemetry;
    const { weather } = useGameStore.getState();
    const sea = x > 1550;
    const wetCity = weather === 'rain' && Math.abs(x) < 330 && Math.abs(z) < 330 && Math.abs(y - 2) < 0.8;
    const lake = FOREST_LAKES.find((l) => Math.hypot(x - l.x, z - l.z) < l.radius + 80);
    mirror.visible = (quality === 'HIGH' || quality === 'ULTRA') && (sea || wetCity || !!lake);
    mirror.scale.setScalar(lake ? (lake.radius * 2) / 260 : 1);
    if (lake) mirror.position.set(lake.x, lake.waterY + 0.03, lake.z);
    else mirror.position.set(sea ? Math.max(x, 1790) : x, sea ? 0 : 2.1, z);
  });

  return <primitive object={mirror} />;
}
