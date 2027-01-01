// Original instancing-ready building and palm assets. Run with node scripts/build_boulevard.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import * as T from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

globalThis.FileReader ??= class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend();
  }
};
const dir = 'public/models/world';
mkdirSync(dir, { recursive: true });
async function save(name, parts) {
  const scene = new T.Scene();
  for (const [key, geometry] of Object.entries(parts)) {
    const mesh = new T.Mesh(geometry, new T.MeshStandardMaterial({
      vertexColors: !!geometry.attributes.color, side: T.DoubleSide,
      roughness: key === 'Glazing' ? .19 : .78,
    }));
    mesh.name = key;
    scene.add(mesh);
  }
  const bytes = await new GLTFExporter().parseAsync(scene, { binary: true });
  writeFileSync(dir + '/' + name + '.glb', Buffer.from(bytes));
}

// Normalized to the game's tower lot. Recess the glazing behind wraparound
// spandrels and alternating full-height sun fins, with a projecting crown.
for (const style of ['Marina', 'Solstice']) {
  const ribs = [];
  function beam(x,y,z,w,h,d) {
    ribs.push(new T.BoxGeometry(w,h,d).translate(x,y,z));
  }
  const horizontal = style === 'Marina';
  for (let i = 0; i <= 16; i++) {
    const size = horizontal && !(i % 4) ? 1.036 : 1.003;
    beam(0, (i / 16 - .5) * .99, 0, size, horizontal ? .008 : .004, size);
  }
  for (const s of [-1,1]) {
    for (let i = 0; i <= 10; i++) {
      const a = (i / 10 - .5) * .978;
      const depth = horizontal ? .019 : i % 2 ? .026 : .051;
      beam(a,0,s*.494,.009,1,depth);
      beam(s*.494,0,a,depth,1,.009);
    }
  }
  beam(0,.5,0,1.045,.01,1.045);
  beam(0,.514,0,.986,.018,.986);
  await save(style, { Glazing: new T.BoxGeometry(.986,1,.986), Frame: mergeGeometries(ribs) });
}

// Ring scars alternate diameter and shade, tapered towards the growing tip.
const bark = [], foliage = [];
const point = (out, p, c, k) => out.push(...p, c.r*k, c.g*k, c.b*k);
const sand = new T.Color('#956e48');
for (let i = 0; i < 68; i++) {
  function ring(j, a) {
    const t = j / 68;
    const r = .22 - .095*t + .09*Math.exp(-t*18) + .020*(j%2) + .055*t**10;
    point(bark, [.18*t*t + r*Math.sin(a), -.18 + 7.12*t, r*Math.cos(a)], sand,
      (.68 + .32*(j%2)) * (1 + .14*Math.sin(j*14)));
  }
  for (let n = 0; n < 9; n++) {
    const a = n*2*Math.PI/9, b = (n+1)*2*Math.PI/9;
    ring(i,a); ring(i,b); ring(i+1,a);
    ring(i+1,a); ring(i,b); ring(i+1,b);
  }
}
for (let k = 0; k < 21; k++) {
  const angle = k*2.39996, c = Math.cos(angle), s = Math.sin(angle);
  const age = k/20, length = 1.25 + 2.15*Math.sin(age*2.45);
  const green = new T.Color('#aec448').lerp(new T.Color('#23502c'), age);
  if (k >= 18) green.lerp(new T.Color('#916137'), .62);
  function blade(t, width, drop, light) {
    const r = length * t;
    const y = 6.79 + (2.8-age)*t - (1.1+age*3.25)*t*t - drop;
    point(foliage, [.18 + r*c - s*width,y,r*s + c*width], green, light*(.5+.68*t));
  }
  for (let j = 0; j < 20; j++) {
    const t = j/20, u = t+.05;
    const width = (.12+.39*Math.sin(t*Math.PI))*(.88+.12*Math.sin(j*31+k));
    blade(t,-.028,0,1); blade(u,-.028,0,1); blade(t,.028,0,1);
    blade(t,.028,0,1); blade(u,-.028,0,1); blade(u,.028,0,1);
    for (const side of [-1,1]) {
      // Folded leaflets with irregular splits and pointed, drooping tips.
      blade(t,0,0,1); blade(u,0,0,1); blade(t+.084,side*width,.49*width,.88);
      blade(t,0,0,1); blade(t+.084,side*width,.49*width,.88);
      blade(t+.035,side*width*.68,.22*width,.68);
    }
  }
}
function colored(data) {
  const g = new T.BufferGeometry(), pos = [], color = [];
  for (let i = 0; i < data.length; i += 6) {
    pos.push(...data.slice(i,i+3)); color.push(...data.slice(i+3,i+6));
  }
  g.setAttribute('position', new T.Float32BufferAttribute(pos,3));
  g.setAttribute('color', new T.Float32BufferAttribute(color,3));
  g.computeVertexNormals();
  return g;
}
await save('RoyalPalm', { Bark: colored(bark), Fronds: colored(foliage) });
