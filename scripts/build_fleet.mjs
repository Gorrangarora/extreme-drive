// Build one detailed, paintable GLB per vehicle. The compact traffic files remain unchanged.
// Run node scripts/build_fleet.mjs [model prefix] from the repository root.
import fs from 'node:fs';
import sharp from 'sharp';
import * as T from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { mergeGeometries, mergeVertices, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

globalThis.FileReader ??= class {
  async readAsArrayBuffer(blob) { this.result = await blob.arrayBuffer(); this.onloadend(); }
};
const out = 'public/models/fleet';
fs.mkdirSync(out, { recursive:true });
const tau = 2*Math.PI;
const cars = [...fs.readFileSync('src/game/vehicles/catalog.ts','utf8').matchAll(
  /^    modelPrefix: '([^']+)',[\s\S]*?^    glbPath: '([^']+)'/gm
)].filter(([,key])=>key !== 'jeep_expedition' && key.startsWith(process.argv[2] ?? ''));
if (!cars.length) throw Error('No matching chassis');

// [registration, plate x/y/z, lamp center x/y/z, lamp width, height, design]
const fit = {
  hypercar_valkyrie_gt: ['VX 712',0,.315,-2.428,.699,.597,-2.416,.343,.062,'matrix'],
  rally_stratos_apex: ['RS 037',0,.525,-2.165,.58,.82,-2.176,.39,.127,'round'],
  muscle_hellfire_v8: ['HF 808',0,.54,-2.45,.587,.82,-2.45,.44,.15,'triple'],
  cyber_titan_x6: ['TX 606',0,.48,-2.538,.82,1.04,-2.49,.18,.344,'stack'],
  car_sierra_sedan: ['SR 209',0,.56,-2.267,.54,.76,-2.25,.50,.155,'classic'],
  sports_supercar_wedge: ['WD 755',0,.47,-2.275,.554,.74,-2.266,.415,.099,'matrix'],
  sports_gt_fastback: ['GT 500',0,.50,-2.45,.60,.84,-2.366,.46,.15,'triple'],
  sports_coupe_modern: ['CM 314',0,.55,-2.182,.51,.843,-2.17,.37,.094,'matrix'],
  convertible_roadster: ['RD 902',0,.38,-2.202,.55,.80,-2.163,.34,.14,'round'],
  suv_bronco: ['TR 414',-.35,.55,-2.456,.77,.98,-2.43,.164,.33,'stack'],
  jeep_open_willys: ['WL 441',0,.45,-1.85,.57,.82,-1.75,.138,.138,'single'],
  buggy_beach: ['BC 601',0,.34,-1.611,.46,.62,-1.526,.115,.115,'single'],
  buggy_dune_sandrail: ['DN 404',0,.70,-1.412,.408,.72,-1.241,.095,.095,'single'],
  atv_quad: ['QD 202',0,.62,-1.058,.145,.70,-1.05,.117,.074,'matrix'],
  bike_hornet_naked: ['HN 750',0,.53,-1.152,0,.91,-1.15,.137,.055,'matrix'],
  bike_bullet_classic: ['BC 350',0,.47,-1.069,0,.60,-1.026,.074,.074,'single'],
};

function box(w,h,d,x,y,z,r=0,tilt=0) {
  const g = r ? new RoundedBoxGeometry(w,h,d,1,r) : new T.BoxGeometry(w,h,d);
  return g.rotateZ(tilt).translate(x,y,z);
}
function ring(r,t,x,y,z) {
  return new T.TorusGeometry(r,t,6,32).translate(x,y,z);
}
function disc(r,d,x,y,z) {
  return new T.CylinderGeometry(r,r,d,32).rotateX(Math.PI/2).translate(x,y,z);
}
function join(parts) {
  const meshes = parts.map(part=>{
    const g=part.index ? part.toNonIndexed() : part;
    for(const a of Object.keys(g.attributes)) if(!['position','normal','uv'].includes(a)) g.deleteAttribute(a);
    if(!g.attributes.uv) g.setAttribute('uv',new T.BufferAttribute(new Float32Array(g.attributes.position.count*2),2));
    return g;
  });
  return mergeVertices(mergeGeometries(meshes),.00001);
}
function accents(root,key) {
  const [code,px,py,pz,lx,ly,lz,w,h,style]=fit[key];
  const small = key.startsWith('bike') || key==='atv_quad';
  const metal=[],trim=[],red=[],white=[];
  const panel=(name,parts,color,metalness,roughness,light=0)=>{
    if(!parts.length) return;
    const m=new T.MeshStandardMaterial({color,metalness,roughness,side:T.DoubleSide});
    if(light) { m.emissive.set(color); m.emissiveIntensity=light; }
    const node=new T.Mesh(join(parts),m);
    node.name=name;
    root.add(node);
  };
  // Retain the center brake bar on full-width light designs.
  const old=root.getObjectByName('Body_tail');
  if(old) old.removeFromParent();
  if(['hypercar_valkyrie_gt','sports_supercar_wedge','muscle_hellfire_v8','sports_coupe_modern'].includes(key)) {
    const y=key==='hypercar_valkyrie_gt'?.664:ly;
    const width=key==='hypercar_valkyrie_gt'?1.715:lx*2;
    trim.push(box(width,.052,.036,0,y,lz+.013,.011));
    red.push(box(width-.025,.019,.016,0,y,lz-.01,.006));
  }
  for(const sign of lx ? [-1,1] : [1]) {
    const x=lx*sign;
    trim.push(box(w+.022,h+.018,.061,x,ly,lz+.022,.012));
    if(style==='round'||style==='single'){
      const radius=h*.375;
      for(const offset of style==='round'?[-.23,.23]:[0]){
        const cx=x+offset*w;
        metal.push(ring(radius+.01,.005,cx,ly,lz-.012));
        red.push(ring(radius,.009,cx,ly,lz-.016),disc(radius*.56,.01,cx,ly,lz-.013));
      }
    } else if(style==='stack'||style==='classic'){
      const n=style==='classic'?4:6;
      for(let j=0;j<n;j++){
        const dest=j===1?white:red;
        dest.push(box(w*.87,h*.66/n,.016,x,ly+((j+.5)/n-.5)*h,lz-.012));
      }
    } else {
      const n=style==='triple'?3:9;
      for(let j=0;j<n;j++){
        red.push(box(w*.63/n,h*.76,.017,x+((j+.5)/n-.5)*w*.93,ly,lz-.014,0,sign*-.23));
      }
    }
  }
  const pw=small?.192:key==='hypercar_valkyrie_gt'?.31:.435, ph=small?.087:pw*.264;
  trim.push(box(pw+.039,ph+.028,.044,px,py,pz+.014,.009));
  for(const side of [-1,1]) metal.push(disc(.006,.006,px+side*pw*.459,py,pz-.014));
  const plate = new T.Mesh(new T.PlaneGeometry(pw,ph).rotateY(Math.PI).translate(px,py,pz-.01),
    new T.MeshStandardMaterial({roughness:.39,metalness:.22}));
  const plateUV=plate.geometry.attributes.uv;
  for(let i=0;i<plateUV.count;i++)plateUV.setY(i,1-plateUV.getY(i));
  plate.name='Registration'; root.add(plate);

  // Molded rear valances, exhaust liners, shoulder reflectors and grille slats.
  const road = {
    rally_stratos_apex:[-2.15,.345,.765,2.155,.435],
    muscle_hellfire_v8:[-2.428,.367,.832,2.456,.475],
    car_sierra_sedan:[-2.247,.35,.735,2.246,.414],
    sports_supercar_wedge:[-2.257,.298,.772,2.26,.327],
    sports_gt_fastback:[-2.355,.48,.77,2.383,.62],
    sports_coupe_modern:[-2.16,.345,.762,2.177,.378],
    convertible_roadster:[-2.17,.283,.73,2.173,.607],
    hypercar_valkyrie_gt:[-2.418,.23,.78,2.363,.275],
  }[key];
  if(road){
    const [z,y,span,nose,grille]=road;
    const valance=key!=='sports_gt_fastback'&&key!=='hypercar_valkyrie_gt';
    if(valance) {
      trim.push(box(span*2,.153,.125,0,y,z+.034,.046));
      for(const side of [-1,1]){
        const x=span*side*.771;
        metal.push(ring(.052,.008,x,y,z-.048));
        trim.push(disc(.048,.042,x,y,z-.034));
        red.push(box(.126,.018,.018,side*span*.81,y+.099,z,.005));
        for(let i=0;i<3;i++) trim.push(box(.014,.093,.147,side*(.087+i*.11),y-.073,z+.008,0,-side*.16));
      }
    }
    trim.push(box(.86,.142,.076,0,grille,nose-.021,.025));
    for(let i=-2;i<=2;i++) metal.push(box(.789,.006,.011,0,grille+i*.023,nose+.018));
    for(const side of [-1,1]) {
      trim.push(box(.22,.085,.065,.59*side,grille,nose-.031,.02));
      white.push(box(.145,.012,.012,.59*side,grille+.015,nose+.002));
    }
  }
  panel('SatinTrim',trim,'#181b21',.38,.38);
  panel('Brightwork',metal,'#a9acaf',.91,.2);
  panel('Body_tail',red,'#ec0b17',.1,.19,1.15);
  panel('Optics',white,'#fff2d8',.17,.18,.45);
  return code;
}

// Create a rounded shoulder, bead and separate tread surface with continuous
// circumferential UVs. Wheels sharing a size reuse a single mesh buffer.
function tire(radius,width,rough,bike) {
  const points=[],uv=[],indices=[];
  const bead=bike?.73:rough?.535:.648;
  const profile=[[bead,-.8],[bead,-.96],[bead+.04,-1],[.80,-1.025],[.91,-.983],
    [.965,-.9],[.993,-.77],[1,-.44],[1,.44],[.993,.77],[.965,.9],[.91,.983],
    [.8,1.025],[bead+.04,1],[bead,.96],[bead,.8],[bead,-.8]];
  const segments=64;
  for(let a=0;a<=segments;a++){
    const theta=a/segments*tau;
    profile.forEach(([r,z],j)=>{
      const rr=radius*(bike&&r>.8 ? r-.125*Math.abs(z)**3 : r);
      points.push(rr*Math.cos(theta),rr*Math.sin(theta),z*width/2);
      uv.push(a/segments*8,j/16);
      if(j===0||a===0) return;
      const b=a*profile.length+j, c=b-profile.length;
      indices.push(c-1,b-1,c,b-1,b,c);
    });
  }
  const geo=new T.BufferGeometry();
  geo.setIndex(indices);
  geo.setAttribute('position',new T.Float32BufferAttribute(points,3));
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geo.computeVertexNormals();
  return geo;
}

// Bake short-range ambient occlusion into the geometry, before paint is
// selected. Sample in world space so trim and neighbouring parts cast shade.
function bake(scene) {
  scene.updateMatrixWorld(true);
  const solid=[];
  scene.traverse(m=>{
    if(!m.isMesh || m.name==='Body_glass') return;
    const g=m.geometry.index?m.geometry.toNonIndexed():m.geometry.clone();
    for(const a in g.attributes) if(a!=='position') g.deleteAttribute(a);
    solid.push(g.applyMatrix4(m.matrixWorld));
  });
  const tree=new MeshBVH(mergeGeometries(solid));
  const directions=Array.from({length:30},(_,i)=>{
    const z=(i+.5)/15-1, r=Math.sqrt(1-z*z);
    return new T.Vector3(r*Math.cos(i*2.39996),z,r*Math.sin(i*2.39996));
  });
  const ray=new T.Ray(),normal=new T.Vector3();
  scene.traverse(m=>{
    if(!m.isMesh||!/^Body_(paint2?|black|bumper|seat|dash|engine)$/.test(m.name)) return;
    const g=m.geometry, p=g.attributes.position, normals=g.attributes.normal;
    const colors=new Uint8Array(p.count*3);
    const matrix=new T.Matrix3().getNormalMatrix(m.matrixWorld);
    for(let i=0;i<p.count;i++){
      normal.fromBufferAttribute(normals,i).applyNormalMatrix(matrix);
      ray.origin.fromBufferAttribute(p,i).applyMatrix4(m.matrixWorld).addScaledVector(normal,.003);
      let sum=0, blocked=0;
      for(const d of directions){
        const weight=normal.dot(d);
        if(weight<=0)continue;
        sum+=weight;
        ray.direction.copy(d);
        const hit=tree.raycastFirst(ray,T.DoubleSide,.001,.24);
        if(hit)blocked+=weight*(1-hit.distance/.24);
      }
      const shade=1-.72*blocked/Math.max(.01,sum);
      colors.fill(Math.round(255*shade),3*i,3*i+3);
    }
    g.setAttribute('color',new T.BufferAttribute(colors,3,true));
    m.material.vertexColors=true;
  });
}

function texels(size,sample) {
  const pixels=Buffer.alloc(size*size*3);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const rgb=sample(x,y);
    for(let i=0;i<3;i++) pixels[3*(y*size+x)+i]=Math.max(0,Math.min(255,rgb[i]));
  }
  return sharp(pixels,{raw:{width:size,height:size,channels:3}}).png().toBuffer();
}
async function surfaces(rough) {
  const dist=(x,n)=>Math.abs(x-n*Math.round(x/n));
  function tread(x,y) {
    const d=dist(y-120,256);
    if(d>50) return dist(d-73,32)<2 ? .63:.8;
    const across=dist(x+(d%24)*.43,rough?32:16);
    const gap=rough?4:1.6;
    return dist(d-12,24)<gap || across<gap ? .15:1;
  }
  const noise=(x,y)=>((Math.imul(x+17,73856093)^Math.imul(y+49,19349663))&255)/255;
  return {
    rubber:await texels(256,(x,y)=>{
      const v=13+36*tread(x,y)+noise(x,y)*9;
      return [v,v+1,v+3];
    }),
    ridges:await texels(256,(x,y)=>{
      const n=new T.Vector3(tread(x-1,y)-tread(x+1,y),tread(x,y+1)-tread(x,y-1),1.2).normalize();
      return n.toArray().map(a=>128+127*a);
    }),
    lacquer:await texels(128,(x,y)=>{
      const grain=noise(x,y);
      return [255,174+grain*66,217+38*grain];
    }),
    leather:await texels(128,(x,y)=>{
      const v=dist(x,32)<1.5&&y%8<5?245:dist(x,32)<3?90:162+noise(x,y)*48;
      return [v,v,v];
    }),
  };
}
const fabrics=await Promise.all([surfaces(false),surfaces(true)]);

async function exportCar(scene,key,code,rough) {
  const bytes=Buffer.from(await new GLTFExporter().parseAsync(scene,{binary:true}));
  const end=20+bytes.readUInt32LE(12);
  const doc=JSON.parse(bytes.subarray(20,end));
  const chunks=[bytes.subarray(end+8)];
  let offset=chunks[0].length;
  const plate=await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="512" height="144">
    <rect width="512" height="144" rx="10" fill="#dfded4"/>
    <rect width="38" height="144" fill="#123576"/>
    <path d="M10 48H28 M10 57H28 M10 66H28" stroke="#fff" stroke-width="5"/>
    <text x="275" y="110" font-family="Arial" font-weight="bold" font-size="110" letter-spacing="5" fill="#18191d" text-anchor="middle">${code}</text>
    </svg>`)).png().toBuffer();
  doc.images=[]; doc.textures=[];
  doc.samplers=[{wrapS:10497,wrapT:10497,magFilter:9729,minFilter:9987}];
  const maps={};
  for(const [name,buffer] of Object.entries({...fabrics[Number(rough)],plate})){
    const view=doc.bufferViews.push({buffer:0,byteOffset:offset,byteLength:buffer.length})-1;
    const source=doc.images.push({name,mimeType:'image/png',bufferView:view})-1;
    maps[name]={index:doc.textures.push({source,sampler:0})-1};
    const pad=Buffer.alloc((4-buffer.length%4)%4);
    chunks.push(buffer,pad);
    offset+=buffer.length+pad.length;
  }
  for(const mat of doc.materials){
    const p=mat.pbrMetallicRoughness??={};
    if(mat.name==='Rubber'){
      p.baseColorTexture=maps.rubber;
      mat.normalTexture=maps.ridges;
    }
    if(mat.name==='Registration')p.baseColorTexture=maps.plate;
    if(mat.name==='Body_seat')p.baseColorTexture=maps.leather;
    if(mat.name==='Body_paint'||mat.name==='Body_paint2')p.metallicRoughnessTexture=maps.lacquer;
  }
  doc.buffers[0].byteLength=offset;
  const json=Buffer.from(JSON.stringify(doc));
  const header=Buffer.concat([json,Buffer.alloc((4-json.length%4)%4,32)]);
  const glb=Buffer.concat([Buffer.from(new Uint32Array([0x46546c67,2,28+header.length+offset,header.length,0x4e4f534a]).buffer),
    header,Buffer.from(new Uint32Array([offset,0x004e4942]).buffer),...chunks]);
  fs.writeFileSync(out+'/'+key+'.glb',glb);
  console.log(key,glb.length);
}

for(const [,key,path] of cars) {
  const {scene}=await new GLTFLoader().parseAsync(Uint8Array.from(fs.readFileSync('public'+path)).buffer,'');
  const rough=/bronco|willys|buggy|quad|titan/.test(key);
  const bike=key.startsWith('bike');
  const tires=new Map();
  const rubber=new T.MeshStandardMaterial({roughness:.84});
  rubber.name='Rubber';
  const code=accents(scene,key);
  scene.traverse(m=>{
    if(!m.isMesh)return;
    if(m.name.endsWith('_tyre')){
      m.geometry.computeBoundingBox();
      const size=m.geometry.boundingBox.getSize(new T.Vector3());
      const r=m.parent.name==='Spare'?size.x/2:m.parent.position.y;
      const dims=r+':'+size.z;
      if(!tires.has(dims))tires.set(dims,tire(r,size.z,rough,bike));
      m.geometry=tires.get(dims);
      m.material=rubber;
      return;
    }
    if(!m.geometry.attributes.normal) m.geometry.computeVertexNormals();
    m.material=m.material.clone();
    m.material.name=m.name;
    // Smooth the low-poly source panels without blending across sharp seams.
    if(/^Body_(paint|glass|paint2|seat|black)$/.test(m.name)){
      const g=m.geometry;
      if(!g.index||!g.attributes.uv) m.geometry=mergeVertices(toCreasedNormals(g,Math.PI*.217),.00001);
      const {position:p,normal:n}=m.geometry.attributes;
      const uv=new Float32Array(p.count*2);
      for(let i=0;i<p.count;i++){
        const a=Math.abs(n.getX(i)),b=Math.abs(n.getY(i)),c=Math.abs(n.getZ(i));
        uv[i*2]=(a>b&&a>c?p.getZ(i):p.getX(i))*1.7;
        uv[i*2+1]=(b>a&&b>c?p.getZ(i):p.getY(i))*1.7;
      }
      m.geometry.setAttribute('uv',new T.BufferAttribute(uv,2));
    }
  });
  bake(scene);
  await exportCar(scene,key,code,rough);
}
