import { readFile } from 'node:fs/promises';
import { Box3, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { expect, it } from 'vitest';
import { getVehicleById } from '../game/vehicles/catalog';

it('keeps the Jeep spare fixed and aligns all four axle pivots with physics', async () => {
  const car = getVehicleById('jeep-expedition');
  const bytes = await readFile('public' + car.glbPath);
  expect(bytes.length).toBeLessThan(10 * 1024 * 1024);
  const json = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)));
  expect(json.images).toHaveLength(13);
  expect(json.asset.extras.author).toContain('mortalityrexotable');
  for (const name of ['Wheel_FL','Wheel_FR','Wheel_RL','Wheel_RR','Spare']) {
    const id = json.nodes.findIndex((n: { name: string }) => n.name === name);
    expect(json.scenes[0].nodes).toContain(id);
    const node = json.nodes[id];
    if (name === 'Spare') continue;
    const [x,y,z] = node.translation;
    expect(x).toBeCloseTo((name.endsWith('L') ? 1 : -1) * car.dimensions.trackWidth, 2);
    expect(y).toBeCloseTo(car.dimensions.wheelRadius, 2);
    expect(z).toBeCloseTo((name[6] === 'F' ? 1 : -1) * car.dimensions.wheelBase, 2);
    const primitive = json.meshes[node.mesh].primitives[0];
    const bounds = json.accessors[primitive.attributes.POSITION];
    expect(bounds.min[1] + y).toBeCloseTo(0, 3);
  }
});

it('fits the apartment inside its reserved lot and preserves the three material batches', async () => {
  const bytes = await readFile('public/models/world/Apartment.glb');
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
  expect(scene.children.map(o => o.name).sort()).toEqual(['Glass','Metal','Stone']);
  const bounds = new Box3().setFromObject(scene);
  const size = bounds.getSize(new Vector3());
  expect(bounds.min.y).toBeCloseTo(0, 3);
  expect(size.x).toBeCloseTo(29.33, 1);
  expect(size.y).toBeCloseTo(32.76, 1);
  expect(size.z).toBeCloseTo(27.3, 1);
});
