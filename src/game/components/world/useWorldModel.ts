'use client';

import { useEffect, useState } from 'react';
import { Mesh, type BufferGeometry } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

type ModelName = 'Marina' | 'Solstice' | 'RoyalPalm' | 'Apartment';
type Parts = Record<string, BufferGeometry>;
const cache = new Map<ModelName, Promise<Parts>>();

// Load once per page without suspending the world, collision bodies or input.
function load(name: ModelName) {
  let pending = cache.get(name);
  if (!pending) {
    pending = new GLTFLoader().loadAsync('/models/world/' + name + '.glb').then(({ scene }) => {
      const parts: Parts = {};
      scene.traverse(node => {
        if (node instanceof Mesh) parts[node.name] = node.geometry;
      });
      return parts;
    });
    cache.set(name, pending);
  }
  return pending;
}

export function useWorldModel(name: ModelName, enabled: boolean) {
  const [parts, setParts] = useState<Parts>();
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    load(name).then(value => {
      if (active) setParts(value);
    }).catch(() => cache.delete(name));
    return () => { active = false; };
  }, [name, enabled]);
  return enabled ? parts : undefined;
}
