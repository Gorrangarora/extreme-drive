import { readFile } from 'node:fs/promises';
import { Mesh } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';

describe('Instanced boulevard assets', () => {
  it.each([
    { name: 'Marina', parts: ['Glazing', 'Frame'], limit: 900 },
    { name: 'Solstice', parts: ['Glazing', 'Frame'], limit: 900 },
    { name: 'RoyalPalm', parts: ['Bark', 'Fronds'], limit: 4000 },
  ])('loads $name with the expected origin, attributes and triangle budget', async ({ name, parts, limit }) => {
    const bytes = await readFile('public/models/world/' + name + '.glb');
    const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
    let triangles = 0;
    for (const part of parts) {
      const mesh = scene.getObjectByName(part);
      if (!(mesh instanceof Mesh)) throw new Error('Missing ' + part);
      const g = mesh.geometry;
      for (const key of ['position', 'normal', name === 'RoyalPalm' ? 'color' : 'uv']) {
        expect(g.getAttribute(key).array.every(Number.isFinite)).toBe(true);
      }
      triangles += (g.index?.count ?? g.attributes.position.count) / 3;
      g.computeBoundingBox();
      expect(g.boundingBox.min.y).toBeLessThan(part === 'Fronds' ? 6 : 0);
      expect(g.boundingBox.max.y).toBeGreaterThan(name === 'RoyalPalm' ? 6.5 : 0.48);
    }
    expect(triangles).toBeLessThan(limit);
  });
});
