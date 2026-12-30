// Lossless meshopt compression for public/models/cars. Names and transforms are unchanged.
import { readdir, stat, copyFile, mkdir } from 'node:fs/promises';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

const dir = 'public/models/cars';
const backup = 'models-backup';
await mkdir(backup, { recursive: true });
let before = 0;
let after = 0;
for (const name of await readdir(dir)) {
  if (!name.endsWith('.glb')) continue;
  const path = `${dir}/${name}`;
  const size = (await stat(path)).size;
  const doc = await io.read(path);
  if (doc.getRoot().listExtensionsUsed().some((e) => e.extensionName === 'EXT_meshopt_compression')) continue;
  await copyFile(path, `${backup}/${name}`);
  doc.createExtension(EXTMeshoptCompression).setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  await io.write(path, doc);
  before += size;
  after += (await stat(path)).size;
}
console.log(`Compressed: ${(before / 1e6).toFixed(1)} MB -> ${(after / 1e6).toFixed(1)} MB`);
