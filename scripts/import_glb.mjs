// Run with node scripts/import_glb.mjs from the project root.
// Keep original Sketchfab attribution in the optimized models.
import fs from 'node:fs';
import sharp from 'sharp';
import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

function read(bytes) {
  const end = 20 + bytes.readUInt32LE(12);
  return [JSON.parse(bytes.subarray(20,end)), bytes.subarray(end+8)];
}
function write(path, doc, data) {
  const json = Buffer.from(JSON.stringify(doc));
  const padded = Buffer.concat([json, Buffer.alloc((4-json.length%4)%4, 32)]);
  const header = Buffer.from(new Uint32Array([0x46546c67,2,28+padded.length+data.length,padded.length,0x4e4f534a]).buffer);
  const bin = Buffer.from(new Uint32Array([data.length,0x004e4942]).buffer);
  fs.writeFileSync(path, Buffer.concat([header,padded,bin,data]));
  console.log(path,fs.statSync(path).size);
}

async function jeep() {
  const [doc, source] = read(fs.readFileSync('GLB/jeep.glb'));
  const chunks = [];
  let offset = 0;
  const views = [];
  function append(data, target) {
    const id = views.push({buffer:0,byteOffset:offset,byteLength:data.length,target})-1;
    const pad = Buffer.alloc((4-data.length%4)%4);
    chunks.push(data,pad);
    offset += data.length + pad.length;
    return id;
  }
  function slice(id) {
    const v = doc.bufferViews[id], start = v.byteOffset ?? 0;
    return source.subarray(start,start+v.byteLength);
  }
  // Preserve all texture slots, including alpha cutouts and tangent-space normal maps.
  for (const [i,image] of doc.images.entries()) {
    const size = [0,4,10].includes(i) ? 2048 : [2,6].includes(i) ? 512 : 1024;
    const bitmap = sharp(slice(image.bufferView)).resize(size,size);
    const bytes = i === 0 ? await bitmap.png({palette:true,quality:96}).toBuffer()
      : await bitmap.jpeg({quality:90,chromaSubsampling:'4:4:4'}).toBuffer();
    image.mimeType = i === 0 ? 'image/png' : 'image/jpeg';
    image.bufferView = append(bytes);
  }
  const accessors = [], meshes = [], nodes = [], roots = [];
  function input(id) {
    const a = doc.accessors[id];
    const array = slice(a.bufferView);
    const width = a.type === 'SCALAR' ? 1 : Number(a.type.at(-1));
    const Type = a.type === 'SCALAR' ? Uint32Array : Float32Array;
    return new Type(array.buffer,array.byteOffset+(a.byteOffset??0),a.count*width);
  }
  function output(values,type,min,max) {
    const indices = type === 'SCALAR';
    const view = append(Buffer.from(values.buffer), indices ? 34963 : 34962);
    return accessors.push({bufferView:view,type,componentType:indices?5123:5126,
      count:values.length/(indices?1:Number(type.at(-1))),min,max})-1;
  }
  const scale = 1.36, lift = .00598, middle = -.0488;
  for (const [mi,mesh] of doc.meshes.entries()) {
    const p = mesh.primitives[0], pos = input(p.attributes.POSITION), indices = input(p.indices);
    const parts = new Map();
    function part(i) {
      if (mi !== 3) return ['JeepPaint','JeepDetails','JeepCabin'][mi];
      if (Math.abs(pos[i*3]) < .39) return 'Spare';
      return 'Wheel_' + (pos[i*3+1] < 0 ? 'F':'R') + (pos[i*3]>0?'L':'R');
    }
    for (let i=0;i<indices.length;i+=3) {
      const key = part(indices[i]);
      if (!parts.has(key)) parts.set(key,[]);
      for(let j=i;j<i+3;j++) {
        if (part(indices[j]) !== key) throw Error('Wheel overlaps another part');
        parts.get(key).push(indices[j]);
      }
    }
    for (const [name,tri] of parts) {
      const wheel = name.startsWith('Wheel_');
      const side = name.endsWith('L') ? 1 : -1;
      const pivot = wheel ? new T.Vector3(side*.5708,.270659+lift,name[6]==='F'?.82135:-.82135).multiplyScalar(scale) : new T.Vector3();
      const axle = new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),wheel?side*Math.PI/2:0);
      const inverse = axle.clone().invert();
      const verts = [...new Set(tri)];
      const remap = new Map(verts.map((v,i)=>[v,i]));
      const attributes = {};
      for (const [attr,id] of Object.entries(p.attributes)) {
        if (/TEXCOORD_/.test(attr) && Number(attr.at(-1)) > [3,0,0,2][mi]) continue;
        const src = input(id), type = doc.accessors[id].type, w = Number(type.at(-1));
        const values = new Float32Array(verts.length*w);
        const bounds = new T.Box3();
        verts.forEach((v,i)=>{
          const n=v*w;
          if (w===2) { values.set(src.subarray(n,n+w),i*w); return; }
          const vec = new T.Vector3(src[n],src[n+2],-src[n+1]);
          if (attr==='POSITION') {
            vec.y+=lift; vec.z+=middle;
            vec.multiplyScalar(scale).sub(pivot);
          }
          vec.applyQuaternion(inverse).toArray(values,i*w);
          if (w===4) values[i*w+3]=src[n+3];
          if (attr==='POSITION') bounds.expandByPoint(vec);
        });
        attributes[attr]=output(values,type,attr==='POSITION'?bounds.min.toArray():undefined,attr==='POSITION'?bounds.max.toArray():undefined);
      }
      const index = output(Uint16Array.from(tri,v=>remap.get(v)),'SCALAR');
      const id = meshes.push({primitives:[{attributes,indices:index,material:p.material}]})-1;
      roots.push(nodes.push({name,mesh:id,translation:pivot.toArray(),rotation:axle.toArray()})-1);
    }
  }
  Object.assign(doc,{meshes,nodes,accessors,scenes:[{nodes:roots}],scene:0,bufferViews:views,buffers:[{byteLength:offset}]});
  write('public/models/cars/jeep_expedition.glb',doc,Buffer.concat(chunks));
}

async function apartment() {
  const bytes=fs.readFileSync('GLB/apartment_building_-_3d_model.glb');
  const {scene}=await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer,'');
  scene.updateMatrixWorld();
  const batches = new Map();
  scene.traverse(mesh=>{
    if (!mesh.isMesh) return;
    const material = Number(mesh.material.name.replace('Material',''));
    const group = [3,11].includes(material)?'Glass':[4,5].includes(material)?'Metal':'Stone';
    const g=mesh.geometry.clone().applyMatrix4(mesh.matrixWorld).scale(.026,.026,.026);
    const tint = new T.Color(['#ecdfca','#ded2bb','#bc9572','#45617a','#292f35','#3d444a','#b78159','#aca8a3','#827b73','#696861','#a17d51','#7a9aab'][material]);
    const colors = new Float32Array(g.attributes.position.count*3);
    for(let i=0;i<colors.length;i+=3) tint.toArray(colors,i);
    g.setAttribute('color',new T.BufferAttribute(colors,3));
    if(!batches.has(group)) batches.set(group,[]);
    batches.get(group).push(g);
  });
  const result = new T.Scene();
  for(const [name,parts] of batches) {
    const mesh = new T.Mesh(mergeGeometries(parts),new T.MeshStandardMaterial({
      vertexColors:true,side:T.DoubleSide,metalness:name==='Stone'?.02:.5,roughness:name==='Stone'?.82:.19
    }));
    mesh.name=name;
    result.add(mesh);
  }
  globalThis.FileReader ??= class {
    async readAsArrayBuffer(blob) {this.result=await blob.arrayBuffer();this.onloadend();}
  };
  const [doc,data]=read(Buffer.from(await new GLTFExporter().parseAsync(result,{binary:true})));
  doc.asset.extras=read(bytes)[0].asset.extras;
  write('public/models/world/Apartment.glb',doc,data);
}
await apartment();
await jeep();
