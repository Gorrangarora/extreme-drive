import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { Mesh, Texture, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { VEHICLES, playerModelPath } from '../game/vehicles/catalog';

it.each(VEHICLES.filter(car => car.id !== 'jeep-expedition'))(
  '$name has a textured player GLB with independent wheels and a compact traffic model',
  async car => {
    const path = playerModelPath(car);
    expect(path).not.toBe(car.glbPath);
    const data = await readFile('public' + path);
    expect(data.byteLength).toBeLessThan(1_500_000);
    const end = 20 + data.readUInt32LE(12);
    const doc = JSON.parse(data.toString('utf8', 20, end));
    expect(doc.images.map((image: { name: string }) => image.name))
      .toEqual(['rubber', 'ridges', 'lacquer', 'leather', 'plate']);
    for (const image of doc.images) {
      const view = doc.bufferViews[image.bufferView];
      const start = end + 8 + view.byteOffset;
      expect(data.readUInt32BE(start)).toBe(0x89504e47);
      expect(start + view.byteLength).toBeLessThanOrEqual(data.length);
    }

    // Node has no DOM image decoder. Check the PNG payloads above, then
    // use placeholders to exercise glTF mesh and material associations.
    const loader = new GLTFLoader().register(() => ({
      name: 'test-textures', loadTexture: async () => new Texture(),
    }));
    const { scene } = await loader.parseAsync(Uint8Array.from(data).buffer, '');
    const paint = scene.getObjectByName('Body_paint') as Mesh;
    expect(paint.geometry.attributes.color.normalized).toBe(true);
    expect(paint.geometry.attributes.uv).toBeDefined();
    expect(scene.getObjectByName('Registration')).toBeDefined();
    expect(scene.getObjectByName('Body_tail')).toBeDefined();
    const wheels = car.category === 'bike' ? ['F','R'] : ['FL','FR','RL','RR'];
    for (const id of wheels) {
      const wheel = scene.getObjectByName('Wheel_' + id)!;
      const tyre = wheel.getObjectByName('Wheel_' + id + '_tyre') as Mesh;
      expect(tyre.geometry.attributes.uv).toBeDefined();
      const axle = new Vector3(0,0,1).applyQuaternion(wheel.quaternion);
      expect(Math.abs(axle.x)).toBeCloseTo(1);
      expect(wheel.position.z * (id.startsWith('F') ? 1 : -1)).toBeGreaterThan(0);
    }
    scene.traverse(node => {
      if (!(node instanceof Mesh)) return;
      expect(node.geometry.attributes.position.array.every(Number.isFinite)).toBe(true);
    });
  },
);
