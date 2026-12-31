'use client';

import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { useGameStore } from '../../engine/store';
import { liveTelemetry } from '../../engine/telemetry';
import { getAsphaltMaps } from '../../engine/asphaltMaps';
import { FOREST_LAKES, ROAD_NETWORK, WATER_LEVEL, getRiverCenterZ, getRiverHalfWidth } from '../../world/worldMap';

// One texel per metre. The red channel covers flat downtown roads and green covers
// the level bridge span. Sloped approaches retain the wet physical road material.
function roadMask() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1280;
  const ctx = canvas.getContext('2d')!;
  ctx.translate(640, 768);
  ctx.fillStyle = 'black';
  ctx.fillRect(-640, -768, 1280, 1280);
  for (const road of ROAD_NETWORK) {
    const bridge = road.id === 'ns-bridge-central';
    if (!bridge && (road.elevated || road.kind === 'dirt' || road.kind === 'snow')) continue;
    ctx.strokeStyle = bridge ? '#00ff00' : '#ff0000';
    ctx.lineWidth = road.width - 0.6;
    const n = road.points.length;
    for (let i = 0; i < (road.closed ? n : n - 1); i++) {
      const a = road.points[i];
      const b = road.points[(i + 1) % n];
      if (a.y !== b.y || a.y !== (bridge ? 11.5 : 2)) continue;
      ctx.beginPath();
      ctx.moveTo(a.x, a.z);
      ctx.lineTo(b.x, b.z);
      ctx.stroke();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = false;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  return texture;
}

const shader = {
  name: 'WetRoad',
  uniforms: {
    roadMask: { value: null }, grain: { value: null }, surface: { value: 0 }, strength: { value: 1 },
    color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null } },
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
    uniform sampler2D roadMask;
    uniform sampler2D grain;
    uniform float surface;
    uniform float strength;
    varying vec4 vUv;
    varying vec3 vWorld;
    void main() {
      vec4 uv = vUv;
      float mask = 1.;
      if (surface > 0.) {
        vec2 m = texture2D(roadMask, (vWorld.xz + vec2(640.,768.)) / 1280.).rg;
        mask = surface > 1.5 ? m.g : m.r;
        if (mask < 0.01) discard;
      }
      vec2 ripple = texture2D(grain, vWorld.xz * 0.065).rg - 0.5;
      vec2 pools = texture2D(grain, vWorld.xz * 0.0018).rg - 0.5;
      uv.xy += (ripple * 0.014 + pools * 0.008) * uv.w;
      if (surface > 0.) mask *= smoothstep(-0.35, 0.1, pools.x + 0.16);
      vec3 v = normalize(cameraPosition - vWorld);
      float fresnel = 0.08 + 0.55 * pow(1.0 - max(v.y, 0.0), 4.0);
      float fade = 1.0 - smoothstep(60.0, 120.0, distance(cameraPosition, vWorld));
      gl_FragColor = vec4(texture2DProj(tDiffuse, uv).rgb, strength * fresnel * fade * mask);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
};

/** Lower resolution on HIGH to keep the secondary render affordable. */
export function WetRoadReflection() {
  const quality = useGameStore((s) => s.graphicsQuality);
  if (quality !== 'ULTRA' && quality !== 'HIGH') return null;
  return <PlanarReflection size={quality === 'ULTRA' ? 512 : 320} />;
}

function PlanarReflection({ size }: { size: number }) {
  const camera = useThree((s) => s.camera);
  const mask = useMemo(() => roadMask(), []);
  useEffect(() => () => mask.dispose(), [mask]);
  useEffect(() => {
    // Keep the expensive reflected view out of the three rearview cameras.
    camera.layers.enable(1);
    return () => camera.layers.disable(1);
  }, [camera]);
  const mirror = useMemo(() => {
    const r = new Reflector(new THREE.PlaneGeometry(260, 260), {
      textureWidth: size, textureHeight: size, multisample: 0, shader,
    });
    r.layers.set(1);
    r.rotation.x = -Math.PI / 2;
    const m = r.material as THREE.ShaderMaterial;
    m.transparent = true;
    m.depthWrite = false;
    m.uniforms.roadMask.value = mask;
    m.uniforms.grain.value = getAsphaltMaps().normalMap;
    // Reuse the last projection between updates. Avoid a second full scene pass at rest.
    const render = r.onBeforeRender;
    let frame = 0;
    r.onBeforeRender = (...args) => {
      const stride = liveTelemetry.speedKmh < 1 ? 5 : size === 320 ? 3 : 2;
      if (frame++ % stride === 0) render.apply(r, args);
    };
    return r;
  }, [size, mask]);
  useEffect(() => () => { mirror.geometry.dispose(); mirror.dispose(); }, [mirror]);

  useFrame(() => {
    const { x, y, z } = liveTelemetry;
    const wet = useGameStore.getState().weather === 'rain';
    const sea = x > 1550;
    const boulevard = Math.abs(z) < 21 && Math.abs(x) < 340;
    const city = (wet || boulevard) && Math.abs(x) < 350 && Math.abs(z) < 425 && Math.abs(y - 2) < 1.1;
    const deck = wet && Math.abs(x) < 16 && Math.abs(z + 560) < 68 && Math.abs(y - 11.5) < 1.4;
    const lake = FOREST_LAKES.find((l) => Math.hypot(x - l.x, z - l.z) < l.radius + 80);
    const river = !deck && x < 1550 && Math.abs(z - getRiverCenterZ(x)) < getRiverHalfWidth(x) + 80;
    mirror.visible = sea || city || deck || river || !!lake;
    if (!mirror.visible) return;
    const m = mirror.material as THREE.ShaderMaterial;
    m.uniforms.strength.value = city && !wet ? 0.46 : 1;
    m.uniforms.surface.value = deck ? 2 : city ? 1 : 0;
    mirror.scale.setScalar(lake ? (lake.radius * 2) / 260 : 1);
    if (lake) mirror.position.set(lake.x, lake.waterY + 0.03, lake.z);
    else if (river) mirror.position.set(x, WATER_LEVEL + 0.07, getRiverCenterZ(x));
    else mirror.position.set(sea ? Math.max(x, 1790) : x, sea ? 0 : deck ? 11.6 : 2.1, z);
  });

  return <primitive object={mirror} />;
}
