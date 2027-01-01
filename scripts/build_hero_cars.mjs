/**
 * Generates 4 brand-new sculpted high-detail hero vehicle chassis (x3 factory editions = 12 GLBs)
 * into public/models/cars/ using Three.js + GLTFExporter.
 *
 * Coordinate system (matches VehicleModel.tsx & Rapier):
 *   +Z = Forward, +Y = Up (ground at Y = 0), +X = Left
 */
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

if (typeof globalThis.FileReader === 'undefined') {
  globalThis.FileReader = class {
    async readAsArrayBuffer(blob) {
      this.result = await blob.arrayBuffer();
      if (this.onloadend) this.onloadend();
      if (this.onload) this.onload({ target: this });
    }
  };
}

const OUT_DIR = path.resolve(process.cwd(), 'public/models/cars');
fs.mkdirSync(OUT_DIR, { recursive: true });

function makeMat(hex, metalness = 0.2, roughness = 0.5, opts = {}) {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(hex),
    metalness,
    roughness,
    side: THREE.DoubleSide,
    ...opts,
  });
}

function makeBaseMats(paintHex, accentHex = '#18181b', seatHex = '#1f2937') {
  return {
    paint: makeMat(paintHex, 0.45, 0.24),
    paint2: makeMat(accentHex, 0.35, 0.3),
    glass: makeMat('#111827', 0.1, 0.06, { transparent: true, opacity: 0.48 }),
    black: makeMat('#14161b', 0.15, 0.65),
    bumper: makeMat('#27272a', 0.2, 0.55),
    chrome: makeMat('#e2e8f0', 0.92, 0.12),
    tyre: makeMat('#121316', 0.02, 0.92),
    alloy: makeMat('#d4d4d8', 0.85, 0.2),
    brake: makeMat('#64748b', 0.78, 0.35),
    head: makeMat('#fefce8', 0.05, 0.1, { emissive: new THREE.Color('#fef3c7'), emissiveIntensity: 1.4 }),
    tail: makeMat('#dc2626', 0.05, 0.15, { emissive: new THREE.Color('#ef4444'), emissiveIntensity: 1.2 }),
    amber: makeMat('#f59e0b', 0.05, 0.2, { emissive: new THREE.Color('#f59e0b'), emissiveIntensity: 1.1 }),
    plate: makeMat('#e5e7eb', 0.05, 0.45),
    dash: makeMat('#1e293b', 0.1, 0.75),
    seat: makeMat(seatHex, 0.05, 0.82),
  };
}

/**
 * Smooth automotive body lofter along Z (rear -> front).
 * Automatically carves wheel well arches on the outer flanks around frontZ & rearZ so wheels
 * never clip through the lower rocker sill!
 */
function buildSculptedBody({
  stations, // Array of { z, yBot, yTop, hw, crown = 0.06, tumble = 0.12, power = 3.2 }
  radialSegs = 36,
  arches = [], // Array of { z, yCenter, radius, carveDepth }
}) {
  const cols = radialSegs;
  const rows = stations.length;
  const positions = [];
  const indices = [];

  for (let i = 0; i < rows; i++) {
    const st = stations[i];
    const p = st.power ?? 3.2;
    const crown = st.crown ?? 0.05;
    const tumble = st.tumble ?? 0.12;
    const yMid = (st.yBot + st.yTop) * 0.5;
    const halfH = (st.yTop - st.yBot) * 0.5;

    for (let j = 0; j < cols; j++) {
      const th = (j / cols) * Math.PI * 2;
      const c = Math.cos(th);
      const s = Math.sin(th);

      // Superellipse cross-section
      const sx = Math.sign(c) * Math.pow(Math.abs(c), 2 / p);
      const sy = Math.sign(s) * Math.pow(Math.abs(s), 2 / p);

      let x = sx * st.hw * (1 - tumble * Math.max(0, sy));
      let y = yMid + sy * halfH;

      // Subtle aerodynamic roof/hood crown along centerline
      if (sy > 0.2) {
        const centerFactor = 1 - Math.min(1, Math.abs(sx));
        y += crown * centerFactor * sy;
      }

      // Smoothly lift outer lower edges over wheel arches
      if (sy < 0.15 && Math.abs(sx) > 0.62) {
        for (const arch of arches) {
          const dz = st.z - arch.z;
          const R = arch.radius;
          if (Math.abs(dz) < R) {
            const archY = arch.yCenter + Math.sqrt(Math.max(0, R * R - dz * dz));
            const outerWeight = THREE.MathUtils.clamp((Math.abs(sx) - 0.62) / 0.34, 0, 1);
            y = Math.max(y, THREE.MathUtils.lerp(y, archY, outerWeight));
          }
        }
      }

      positions.push(x, y, st.z);
    }
  }

  for (let i = 0; i < rows - 1; i++) {
    for (let j = 0; j < cols; j++) {
      const nextJ = (j + 1) % cols;
      const a = i * cols + j;
      const b = i * cols + nextJ;
      const c = (i + 1) * cols + nextJ;
      const d = (i + 1) * cols + j;
      indices.push(a, b, c, a, c, d);
    }
  }

  // Cap rear & front ends
  const rearCenterIdx = positions.length / 3;
  const rSt = stations[0];
  positions.push(0, (rSt.yBot + rSt.yTop) * 0.5, rSt.z);
  for (let j = 0; j < cols; j++) {
    indices.push(rearCenterIdx, (j + 1) % cols, j);
  }

  const frontCenterIdx = positions.length / 3;
  const fSt = stations[rows - 1];
  positions.push(0, (fSt.yBot + fSt.yTop) * 0.5, fSt.z);
  const base = (rows - 1) * cols;
  for (let j = 0; j < cols; j++) {
    indices.push(frontCenterIdx, base + j, base + ((j + 1) % cols));
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  if (rows > 12) {
    const uv = [];
    for (let i = 0; i < positions.length; i += 3) {
      uv.push(positions[i] * .5 + positions[i+1] * .25, positions[i+2] * .4);
    }
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  }
  geo.computeVertexNormals();
  return geo;
}

function makeBox(w, h, d, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  return g;
}

function makeCyl(rt, rb, h, segs = 24, axis = 'y', x = 0, y = 0, z = 0) {
  const g = new THREE.CylinderGeometry(rt, rb, h, segs);
  if (axis === 'x') g.rotateZ(Math.PI / 2);
  else if (axis === 'z') g.rotateX(Math.PI / 2);
  g.translate(x, y, z);
  return g;
}

function makeTube(p0, p1, radius, segs = 10) {
  const v0 = new THREE.Vector3(...p0);
  const v1 = new THREE.Vector3(...p1);
  const dir = v1.clone().sub(v0);
  const len = dir.length();
  const g = new THREE.CylinderGeometry(radius, radius, len, segs);
  const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  g.applyQuaternion(quat);
  const mid = v0.add(v1).multiplyScalar(0.5);
  g.translate(mid.x, mid.y, mid.z);
  return g;
}

function mirrorX(geo) {
  const g = geo.clone();
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    pos.setX(i, -pos.getX(i));
  }
  const idx = g.index;
  if (idx) {
    for (let i = 0; i < idx.count; i += 3) {
      const b = idx.getX(i + 1);
      const c = idx.getX(i + 2);
      idx.setX(i + 1, c);
      idx.setX(i + 2, b);
    }
  }
  else {
    // Rounded boxes and extrusions have unindexed triangles. Reverse their
    // winding together with UVs, then reflect the original smooth normals.
    for (const attr of Object.values(g.attributes)) {
      for (let i = 0; i < attr.count; i += 3) {
        for (let k = 0; k < attr.itemSize; k++) {
          const a = (i + 1) * attr.itemSize + k;
          const b = a + attr.itemSize;
          [attr.array[a], attr.array[b]] = [attr.array[b], attr.array[a]];
        }
      }
    }
  }
  const normal = g.attributes.normal;
  for (let i = 0; i < normal.count; i++) normal.setX(i, -normal.getX(i));
  return g;
}

function buildFenderArchFlare(zCenter, yCenter, rInner, rOuter, xInner, xOuter, aStart = 0.05, aEnd = Math.PI - 0.05) {
  const shape = new THREE.Shape();
  const segs = 20;
  for (let i = 0; i <= segs; i++) {
    const a = aStart + (i / segs) * (aEnd - aStart);
    const px = Math.cos(a) * rOuter;
    const py = Math.sin(a) * rOuter;
    if (i === 0) shape.moveTo(px, py);
    else shape.lineTo(px, py);
  }
  for (let i = segs; i >= 0; i--) {
    const a = aStart + (i / segs) * (aEnd - aStart);
    shape.lineTo(Math.cos(a) * rInner, Math.sin(a) * rInner);
  }
  shape.closePath();

  const width = xOuter - xInner;
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.015,
    bevelSegments: 2,
  });
  // Extrude is in XY extruded along +Z -> rotate so shape XY sits in YZ plane and depth goes along +X
  g.rotateY(Math.PI / 2);
  g.translate(xInner, yCenter, zCenter);
  g.computeVertexNormals();
  return g;
}

function buildWheelParts(r, width, style = 'sport') {
  const parts = { tyre: [], alloy: [], brake: [], tail: [] };

  // Tire carcass + chamfered shoulders
  parts.tyre.push(makeCyl(r * 0.99, r * 0.99, width * 0.88, 36, 'z'));
  parts.tyre.push(makeCyl(r * 0.95, r * 0.99, width * 0.08, 36, 'z', 0, 0, width * 0.46));
  parts.tyre.push(makeCyl(r * 0.99, r * 0.95, width * 0.08, 36, 'z', 0, 0, -width * 0.46));

  if (style === 'offroad') {
    const lugs = 22;
    for (let i = 0; i < lugs; i++) {
      const a = (i / lugs) * Math.PI * 2;
      const g = makeBox(0.055, 0.045, width * 0.96, Math.cos(a) * (r - 0.01), Math.sin(a) * (r - 0.01), 0, 0, 0, a);
      parts.tyre.push(g);
    }
  }

  const zFace = width * 0.46;
  const rimR = style === 'offroad' ? r * 0.56 : r * 0.72;

  // Rim barrel + outer lip
  const barrel = new THREE.TorusGeometry(rimR * 0.95, rimR * 0.08, 12, 36);
  barrel.translate(0, 0, zFace);
  parts.alloy.push(barrel);

  // Ventilated brake rotor
  parts.brake.push(makeCyl(rimR * 0.82, rimR * 0.82, 0.022, 28, 'z', 0, 0, zFace - 0.04));

  // Red performance brake caliper
  parts.tail.push(makeBox(rimR * 0.28, rimR * 0.42, 0.05, rimR * 0.58, rimR * 0.12, zFace - 0.025, 0, 0, -0.25));

  // Sculpted Y-spokes / star spokes
  const spokeCount = style === 'offroad' ? 6 : style === 'rally' ? 12 : 10;
  for (let i = 0; i < spokeCount; i++) {
    const a = (i / spokeCount) * Math.PI * 2;
    const spokeLen = rimR * 0.84;
    const spokeW = style === 'offroad' ? 0.05 : 0.026;
    const sp = makeBox(spokeLen, spokeW, 0.026, Math.cos(a) * spokeLen * 0.48, Math.sin(a) * spokeLen * 0.48, zFace + 0.005, 0, 0, a);
    parts.alloy.push(sp);
  }
  // Center lock hub cap
  parts.alloy.push(makeCyl(rimR * 0.2, rimR * 0.24, 0.036, 18, 'z', 0, 0, zFace + 0.01));

  return parts;
}

function buildInterior(m, { dashZ, dashY, seatZ, seatY, trackX, steerZ, steerY, steerTilt = -0.45 }) {
  m.add('dash', makeBox(trackX * 1.9, 0.16, 0.46, 0, dashY, dashZ));
  m.add('dash', makeBox(0.36, 0.14, 0.24, trackX * 0.52, dashY + 0.08, dashZ - 0.06));
  for (const sg of [1, -1]) {
    const sx = sg * trackX * 0.54;
    m.add('seat', makeBox(0.46, 0.11, 0.48, sx, seatY, seatZ));
    m.add('seat', makeBox(0.44, 0.58, 0.11, sx, seatY + 0.28, seatZ - 0.22, -0.22, 0, 0));
    m.add('seat', makeBox(0.26, 0.18, 0.1, sx, seatY + 0.62, seatZ - 0.28));
  }
  const sw = new THREE.TorusGeometry(0.155, 0.018, 10, 24);
  sw.rotateX(steerTilt);
  sw.translate(trackX * 0.54, steerY, steerZ);
  m.add('black', sw);
  m.add('black', makeTube([trackX * 0.54, steerY, steerZ], [trackX * 0.54, steerY - 0.14, steerZ + 0.22], 0.02, 8));
}

class CarBuilder {
  constructor(name, mats) {
    this.name = name;
    this.mats = mats;
    this.bodyParts = {};
    this.wheels = [];
  }

  add(key, geo, sym = false) {
    if (!this.bodyParts[key]) this.bodyParts[key] = [];
    this.bodyParts[key].push(geo);
    if (sym) {
      this.bodyParts[key].push(mirrorX(geo));
    }
  }

  addWheel(nodeName, pos, rotY, partsMap) {
    this.wheels.push({ nodeName, pos, rotY, partsMap });
  }

  toScene() {
    const scene = new THREE.Scene();

    for (const [key, geos] of Object.entries(this.bodyParts)) {
      if (!geos.length) continue;
      const normalized = geos.map((g) => (g.index ? g.toNonIndexed() : g));
      for (const g of normalized) {
        if (!g.attributes.normal) g.computeVertexNormals();
        if (!g.attributes.uv) {
          const count = g.attributes.position.count;
          g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2));
        }
      }
      const triangles = mergeGeometries(normalized, false);
      const merged = this.name === 'valkyrie' ? mergeVertices(triangles, 1e-6) : triangles;
      if (merged === triangles) merged.computeVertexNormals();
      const mesh = new THREE.Mesh(merged, this.mats[key] ?? this.mats.black);
      mesh.name = `Body_${key}`;
      scene.add(mesh);
    }

    for (const w of this.wheels) {
      const group = new THREE.Group();
      group.name = w.nodeName;
      group.position.set(...w.pos);
      group.rotation.y = w.rotY;

      for (const [key, geos] of Object.entries(w.partsMap)) {
        if (!geos.length) continue;
        const normalized = geos.map((g) => (g.index ? g.toNonIndexed() : g));
        for (const g of normalized) {
          if (!g.attributes.normal) g.computeVertexNormals();
          if (!g.attributes.uv) {
            const count = g.attributes.position.count;
            g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2));
          }
        }
        const triangles = mergeGeometries(normalized, false);
        const merged = this.name === 'valkyrie' ? mergeVertices(triangles, 1e-6) : triangles;
        if (merged === triangles) merged.computeVertexNormals();
        const mesh = new THREE.Mesh(merged, this.mats[key] ?? this.mats.black);
        mesh.name = `${w.nodeName}_${key}`;
        group.add(mesh);
      }

      scene.add(group);
    }

    return scene;
  }
}

// ============================================================================
// 1. VALKYRIE HYPER-GT (Mid-Engine Le Mans Hypercar)
// ============================================================================
// Interpolate the body sections with slope limits so the nose and tail stay
// inside the authored dimensions and the cockpit flows through its apex.
function loftSections(points, steps) {
  const out = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i], b = points[i + 1];
    const span = b.z - a.z;
    for (let j = 0; j < steps; j++) {
      const t = j / steps;
      const sample = { z: a.z + t * span };
      for (const key of ['yBot', 'yTop', 'hw', 'crown', 'tumble', 'power']) {
        const slope = (p, q) => (q[key] - p[key]) / (q.z - p.z);
        const limit = (l, r) => l * r <= 0 ? 0 : 2 * l * r / (l + r);
        const m = slope(a, b);
        const left = i ? limit(slope(points[i-1], a), m) : m;
        const right = points[i+2] ? limit(m, slope(b, points[i+2])) : m;
        sample[key] = THREE.MathUtils.lerp(a[key], b[key], t*t*(3-2*t))
          + span*t*(1-t)*((1-t)*left-t*right);
      }
      out.push(sample);
    }
  }
  return [...out, points.at(-1)];
}

function fairing(w, h, d, x, y, z, pitch = 0, yaw = 0, roll = 0) {
  const geo = new RoundedBoxGeometry(w, h, d, 1, Math.min(w,h,d) * .36);
  return geo.rotateX(pitch).rotateY(yaw).rotateZ(roll).translate(x,y,z);
}

function buildValkyrie(paint, accent) {
  const m = new CarBuilder('valkyrie', makeBaseMats(paint, accent));
  const fz = 1.40, rz = -1.38, r = 0.35, tw = 0.30, tx = 0.87;
  const arches = [
    { z: fz, yCenter: r, radius: r + 0.065 },
    { z: rz, yCenter: r, radius: r + 0.065 },
  ];

  // Sculpted low-slung hypercar hull
  const body = buildSculptedBody({
    arches,
    radialSegs: 56,
    stations: loftSections([
      { z: -2.36, yBot: 0.24, yTop: 0.72, hw: 0.92, crown: 0.03, tumble: 0.08, power: 3.4 },
      { z: -2.10, yBot: 0.14, yTop: 0.84, hw: 1.02, crown: 0.05, tumble: 0.14, power: 3.2 },
      { z: -1.38, yBot: 0.12, yTop: 0.88, hw: 1.04, crown: 0.06, tumble: 0.16, power: 3.0 },
      { z: -0.45, yBot: 0.12, yTop: 0.84, hw: 0.98, crown: 0.05, tumble: 0.18, power: 3.0 },
      { z: 0.55, yBot: 0.12, yTop: 0.78, hw: 0.96, crown: 0.05, tumble: 0.18, power: 3.0 },
      { z: 1.40, yBot: 0.12, yTop: 0.81, hw: 1.02, crown: 0.04, tumble: 0.18, power: 3.0 },
      { z: 2.02, yBot: 0.14, yTop: 0.56, hw: 0.92, crown: 0.03, tumble: 0.22, power: 2.8 },
      { z: 2.38, yBot: 0.18, yTop: 0.42, hw: 0.80, crown: 0.02, tumble: 0.25, power: 2.6 },
    ], 5),
  });
  m.add('paint', body);

  // Teardrop glass cockpit canopy + roof carbon intake
  const canopy = buildSculptedBody({
    radialSegs: 48,
    stations: loftSections([
      { z: -1.15, yBot: 0.76, yTop: 0.84, hw: 0.62, crown: 0.04, tumble: 0.22, power: 2.6 },
      { z: -0.55, yBot: 0.76, yTop: 1.14, hw: 0.66, crown: 0.06, tumble: 0.24, power: 2.6 },
      { z: 0.15, yBot: 0.76, yTop: 1.16, hw: 0.66, crown: 0.06, tumble: 0.24, power: 2.6 },
      { z: 1.08, yBot: 0.66, yTop: 0.76, hw: 0.72, crown: 0.03, tumble: 0.22, power: 2.6 },
    ], 5),
  });
  m.add('glass', canopy);
  m.add('paint', fairing(.9, .064, .73, 0, 1.193, -.18));
  // Curved windscreen rails and rear buttresses tie the glass to the fenders.
  for (const profile of [
    [[.42,1.19,.14],[.49,1.09,.49],[.57,.93,.79],[.64,.77,1.04]],
    [[.42,1.18,-.49],[.56,1.12,-.65],[.71,.97,-.91],[.84,.82,-1.36]],
  ]) {
    const curve = new THREE.CatmullRomCurve3(profile.map(p=>new THREE.Vector3(...p)));
    m.add('paint', new THREE.TubeGeometry(curve, 14, .034, 8, false), true);
  }
  // Roof snorkel scoop + dorsal fin
  m.add('black', fairing(0.22, 0.12, 0.62, 0, 1.24, -0.52));
  m.add('paint2', fairing(.054,.115,1.12,0,1.053,-1.18,-.33));
  for (let i=0;i<5;i++) m.add('black',fairing(.33,.024,.055,.32,.946-i*.007,-1.27-i*.108,.23),true);

  // Front carbon splitter + aero canards
  m.add('black', fairing(1.88, 0.04, 0.34, 0, 0.14, 2.28));
  m.add('paint2', fairing(1.76, 0.016, 0.05, 0, 0.155, 2.43));
  m.add('black', fairing(0.05, 0.16, 0.26, 0.94, 0.20, 2.22), true);

  // Side sculpted Venturi skirts & intakes
  m.add('black', fairing(0.14, 0.07, 2.0, 0.96, 0.16, 0.0), true);
  m.add('black',fairing(.115,.28,.62,.957,.472,-.752,0,-.09),true);
  for (let i=0;i<3;i++) m.add('paint2',fairing(.035,.022,.48,1.008,.38+i*.074,-.75,.11,-.09),true);
  m.add('paint2', fairing(0.04, 0.04, 1.65, 0.99, 0.20, 0.05), true);

  // Fender arch flares
  m.add('paint', buildFenderArchFlare(fz, r, r + 0.05, r + 0.12, 0.88, 1.03), true);
  m.add('paint', buildFenderArchFlare(rz, r, r + 0.05, r + 0.13, 0.90, 1.06), true);

  // Aggressive cyber-blade LED headlights
  m.add('black', fairing(0.42, 0.10, 0.22, 0.62, 0.48, 2.10, 0.2, 0, 0), true);
  m.add('head', fairing(0.36, 0.032, 0.26, 0.62, 0.49, 2.14, 0.22, 0, 0), true);
  m.add('head', fairing(0.032, 0.11, 0.16, 0.78, 0.44, 2.19), true);

  // Full-width horizon LED taillight bar + lower diffuser + quad exhausts
  m.add('black',fairing(1.78,.16,.082,0,.62,-2.355));
  m.add('tail',fairing(1.72,.026,.032,0,.664,-2.395));
  for(let i=0;i<7;i++) m.add('tail',fairing(.045,.048,.028,.535+i*.051,.596,-2.399,0,0,-.24),true);
  m.add('black',fairing(1.42,.18,.04,0,.425,-2.36));
  for(let i=0;i<5;i++) m.add('paint2',fairing(.015,.115,.027,.34+i*.07,.425,-2.386,0,0,-.25),true);
  m.add('black', fairing(1.72, 0.16, 0.30, 0, 0.21, -2.28));
  for (const fx of [-0.62, -0.32, 0, 0.32, 0.62]) {
    m.add('black', fairing(0.04, 0.18, 0.26, fx, 0.20, -2.30));
  }
  for (const ex of [-0.22, -0.09, 0.09, 0.22]) {
    m.add('chrome', makeCyl(.052,.052,.13,20,'z',ex,.44,-2.36));
    m.add('black', makeCyl(.043,.043,.012,20,'z',ex,.44,-2.426));
  }

  // Swan-neck carbon rear wing
  // Rear heat shield, louvered cooling ducts and diffuser strakes. Keep all
  // details in the existing material batches so draw count stays constant.
  for (let i = 0; i < 9; i++) {
    m.add('bumper', makeBox(.42,.009,.021,.52,.35+i*.018,-2.405,.21),true);
  }
  for (let i = 0; i < 4; i++) {
    const x = .35 + i * .124;
    m.add('paint2',makeBox(.019,.145,.195,x,.207,-2.367,-.18,0,-.15),true);
    m.add('paint',makeBox(.012,.11,.012,x+.009,.207,-2.463,0,0,-.15),true);
  }
  m.add('paint2',makeBox(.59,.054,.024,0,.57,-2.404));
  for (const angle of [-.48,.48]) {
    m.add('chrome',makeBox(.012,.046,.009,Math.sign(angle)*.012,.572,-2.42,0,0,angle));
  }
  m.add('tail',makeBox(.27,.016,.015,0,1.115,-2.304));
  m.add('paint',makeBox(.03,.012,.348,.944,1.195,-2.14),true);
  m.add('bumper',makeBox(.77,.016,.32,0,.884,-1.923,.083));
  for (let i = 0; i < 6; i++) {
    m.add('black',makeBox(.74,.016,.04,0,.91-i*.004,-1.79-i*.05,.35));
  }
  m.add('black', fairing(1.86, 0.045, 0.32, 0, 1.12, -2.14, -0.08, 0, 0));
  m.add('paint2', fairing(0.03, 0.18, 0.36, 0.94, 1.12, -2.14), true);
  m.add('black', fairing(0.04, 0.32, 0.18, 0.42, 0.95, -2.06, 0.25, 0, 0), true);

  // Side mirrors & center racing stripe
  m.add('black',makeTube([.74,.74,.7],[1,.855,.69],.02),true);
  m.add('paint',fairing(.21,.083,.14,1.013,.86,.695,0,-.2),true);
  m.add('chrome',fairing(.155,.05,.01,1.024,.86,.625,0,-.2),true);
  m.add('paint2', fairing(0.28, 0.015, 1.35, 0, 0.62, 1.48, 0.16, 0, 0));

  buildInterior(m, { dashZ: 0.72, dashY: 0.76, seatZ: -0.18, seatY: 0.42, trackX: 0.56, steerZ: 0.48, steerY: 0.82 });

  const wParts = buildWheelParts(r, tw, 'sport');
  m.addWheel('Wheel_FL', [tx, r, fz], Math.PI / 2, wParts);
  m.addWheel('Wheel_FR', [-tx, r, fz], -Math.PI / 2, wParts);
  m.addWheel('Wheel_RL', [tx, r, rz], Math.PI / 2, wParts);
  m.addWheel('Wheel_RR', [-tx, r, rz], -Math.PI / 2, wParts);
  return m;
}

// ============================================================================
// 2. STRATOS APEX RALLY (Widebody WRC / Group-B Rally Coupe)
// ============================================================================
function buildStratosRally(paint, accent) {
  const m = new CarBuilder('stratos_rally', makeBaseMats(paint, accent));
  const fz = 1.28, rz = -1.24, r = 0.34, tw = 0.27, tx = 0.84;
  const arches = [
    { z: fz, yCenter: r, radius: r + 0.07 },
    { z: rz, yCenter: r, radius: r + 0.07 },
  ];

  const body = buildSculptedBody({
    arches,
    radialSegs: 36,
    stations: [
      { z: -2.14, yBot: 0.26, yTop: 0.94, hw: 0.86, crown: 0.04, tumble: 0.10, power: 4.0 },
      { z: -1.85, yBot: 0.20, yTop: 0.98, hw: 0.96, crown: 0.05, tumble: 0.12, power: 3.8 },
      { z: -1.24, yBot: 0.18, yTop: 0.98, hw: 0.98, crown: 0.05, tumble: 0.12, power: 3.8 },
      { z: -0.20, yBot: 0.18, yTop: 0.96, hw: 0.94, crown: 0.05, tumble: 0.14, power: 3.8 },
      { z: 0.72, yBot: 0.18, yTop: 0.92, hw: 0.93, crown: 0.05, tumble: 0.14, power: 3.8 },
      { z: 1.28, yBot: 0.18, yTop: 0.86, hw: 0.97, crown: 0.05, tumble: 0.16, power: 3.6 },
      { z: 1.85, yBot: 0.20, yTop: 0.74, hw: 0.90, crown: 0.04, tumble: 0.18, power: 3.4 },
      { z: 2.16, yBot: 0.24, yTop: 0.62, hw: 0.82, crown: 0.02, tumble: 0.20, power: 3.2 },
    ],
  });
  m.add('paint', body);

  // Greenhouse + roof scoop
  const cab = buildSculptedBody({
    radialSegs: 28,
    stations: [
      { z: -1.55, yBot: 0.92, yTop: 1.00, hw: 0.72, crown: 0.04, tumble: 0.18, power: 3.4 },
      { z: -0.82, yBot: 0.92, yTop: 1.34, hw: 0.70, crown: 0.05, tumble: 0.18, power: 3.4 },
      { z: 0.22, yBot: 0.92, yTop: 1.34, hw: 0.68, crown: 0.05, tumble: 0.18, power: 3.4 },
      { z: 0.85, yBot: 0.86, yTop: 0.94, hw: 0.74, crown: 0.03, tumble: 0.18, power: 3.4 },
    ],
  });
  m.add('glass', cab);
  m.add('paint', makeBox(1.06, 0.05, 0.98, 0, 1.35, -0.30));
  m.add('black', makeBox(0.26, 0.09, 0.36, 0, 1.40, 0.06)); // roof vent scoop

  // Boxed rally widebody fender flares
  m.add('paint', buildFenderArchFlare(fz, r, r + 0.05, r + 0.13, 0.84, 1.01), true);
  m.add('paint', buildFenderArchFlare(rz, r, r + 0.05, r + 0.13, 0.84, 1.02), true);

  // Mudflaps
  m.add('paint2', makeBox(0.28, 0.22, 0.025, 0.85, 0.16, rz - 0.38), true);
  m.add('paint2', makeBox(0.26, 0.20, 0.025, 0.85, 0.15, fz - 0.36), true);

  // Quad rally bumper pod spotlights + main LED headlights
  m.add('black', makeBox(1.66, 0.18, 0.22, 0, 0.44, 2.08));
  m.add('head', makeBox(0.32, 0.09, 0.08, 0.56, 0.68, 2.13), true);
  for (const lx of [-0.30, -0.10, 0.10, 0.30]) {
    m.add('black', makeCyl(0.085, 0.085, 0.08, 18, 'z', lx, 0.58, 2.18));
    m.add('head', makeCyl(0.07, 0.07, 0.02, 18, 'z', lx, 0.58, 2.22));
  }

  // Dual-plane WRC rear wing + rear tail lights + titanium exhaust
  m.add('paint2', makeBox(1.68, 0.045, 0.28, 0, 1.24, -1.96, -0.06, 0, 0));
  m.add('black', makeBox(1.62, 0.035, 0.20, 0, 1.08, -1.96));
  m.add('paint', makeBox(0.04, 0.30, 0.32, 0.83, 1.15, -1.96), true);
  m.add('tail', makeBox(0.38, 0.11, 0.06, 0.58, 0.82, -2.14), true);
  m.add('chrome', makeCyl(0.06, 0.06, 0.20, 18, 'z', -0.45, 0.26, -2.16));

  // Side rally livery stripe + hood NACA vent
  m.add('paint2', makeBox(0.02, 0.16, 2.20, 0.96, 0.56, -0.05), true);
  m.add('black', makeBox(0.56, 0.04, 0.32, 0, 0.91, 1.32));
  m.add('paint', makeBox(0.16, 0.08, 0.12, 0.82, 0.98, 0.56), true);

  buildInterior(m, { dashZ: 0.65, dashY: 0.90, seatZ: -0.18, seatY: 0.52, trackX: 0.58, steerZ: 0.42, steerY: 0.96 });

  const wParts = buildWheelParts(r, tw, 'rally');
  m.addWheel('Wheel_FL', [tx, r, fz], Math.PI / 2, wParts);
  m.addWheel('Wheel_FR', [-tx, r, fz], -Math.PI / 2, wParts);
  m.addWheel('Wheel_RL', [tx, r, rz], Math.PI / 2, wParts);
  m.addWheel('Wheel_RR', [-tx, r, rz], -Math.PI / 2, wParts);
  return m;
}

// ============================================================================
// 3. HELLFIRE V8 INTERCEPTOR (Widebody Modern Muscle Beast)
// ============================================================================
function buildHellfireMuscle(paint, accent) {
  const m = new CarBuilder('hellfire_muscle', makeBaseMats(paint, accent));
  const fz = 1.44, rz = -1.36, r = 0.35, tw = 0.29, tx = 0.86;
  const arches = [
    { z: fz, yCenter: r, radius: r + 0.065 },
    { z: rz, yCenter: r, radius: r + 0.065 },
  ];

  const body = buildSculptedBody({
    arches,
    radialSegs: 38,
    stations: [
      { z: -2.42, yBot: 0.28, yTop: 0.96, hw: 0.92, crown: 0.04, tumble: 0.10, power: 4.2 },
      { z: -2.05, yBot: 0.20, yTop: 1.02, hw: 1.03, crown: 0.05, tumble: 0.12, power: 4.0 },
      { z: -1.36, yBot: 0.18, yTop: 1.04, hw: 1.05, crown: 0.05, tumble: 0.14, power: 4.0 },
      { z: -0.25, yBot: 0.18, yTop: 1.00, hw: 0.99, crown: 0.04, tumble: 0.16, power: 4.0 },
      { z: 0.80, yBot: 0.18, yTop: 1.00, hw: 0.99, crown: 0.05, tumble: 0.15, power: 4.0 },
      { z: 1.44, yBot: 0.18, yTop: 0.96, hw: 1.04, crown: 0.05, tumble: 0.15, power: 4.0 },
      { z: 2.15, yBot: 0.20, yTop: 0.86, hw: 0.96, crown: 0.04, tumble: 0.16, power: 3.8 },
      { z: 2.44, yBot: 0.24, yTop: 0.74, hw: 0.88, crown: 0.02, tumble: 0.18, power: 3.6 },
    ],
  });
  m.add('paint', body);

  // Fastback roofline + glass
  const cab = buildSculptedBody({
    radialSegs: 28,
    stations: [
      { z: -1.85, yBot: 0.96, yTop: 1.04, hw: 0.74, crown: 0.04, tumble: 0.18, power: 3.6 },
      { z: -0.78, yBot: 0.96, yTop: 1.35, hw: 0.70, crown: 0.05, tumble: 0.20, power: 3.6 },
      { z: 0.20, yBot: 0.96, yTop: 1.35, hw: 0.68, crown: 0.05, tumble: 0.20, power: 3.6 },
      { z: 0.92, yBot: 0.92, yTop: 1.02, hw: 0.74, crown: 0.03, tumble: 0.20, power: 3.6 },
    ],
  });
  m.add('glass', cab);
  m.add('paint', makeBox(1.06, 0.05, 0.96, 0, 1.36, -0.28));

  // Power dome + dual supercharger hood scoops
  m.add('paint', makeBox(0.68, 0.07, 1.15, 0, 0.98, 1.48, 0.07, 0, 0));
  m.add('black', makeBox(0.46, 0.08, 0.42, 0, 1.03, 1.42));
  m.add('paint2', makeBox(0.18, 0.015, 1.35, 0.20, 1.00, 1.56, 0.08, 0, 0), true);
  m.add('paint2', makeBox(0.18, 0.015, 0.88, 0.20, 1.39, -0.28), true);

  // Recessed muscle grille + quad halo headlights
  m.add('black', makeBox(1.58, 0.22, 0.10, 0, 0.64, 2.41));
  for (const hx of [0.46, 0.66]) {
    m.add('head', makeCyl(0.068, 0.068, 0.03, 20, 'z', hx, 0.66, 2.44));
    m.add('head', makeCyl(0.068, 0.068, 0.03, 20, 'z', -hx, 0.66, 2.44));
  }
  m.add('amber', makeBox(0.14, 0.04, 0.06, 0.88, 0.56, 2.28), true);

  // Widebody fender flares + ducktail spoiler + quad exhausts
  m.add('paint', buildFenderArchFlare(fz, r, r + 0.05, r + 0.13, 0.86, 1.04), true);
  m.add('paint', buildFenderArchFlare(rz, r, r + 0.05, r + 0.14, 0.88, 1.07), true);
  m.add('black', makeBox(1.82, 0.04, 0.24, 0, 0.20, 2.40));
  m.add('black', makeBox(1.52, 0.12, 0.16, 0, 1.04, -2.30, -0.35, 0, 0));
  m.add('tail', makeBox(1.58, 0.11, 0.05, 0, 0.82, -2.42));
  for (const ex of [0.54, 0.68]) {
    m.add('chrome', makeCyl(0.045, 0.045, 0.16, 16, 'z', ex, 0.28, -2.42), true);
  }
  m.add('paint', makeBox(0.16, 0.08, 0.12, 0.88, 1.02, 0.68), true);

  buildInterior(m, { dashZ: 0.65, dashY: 0.94, seatZ: -0.12, seatY: 0.52, trackX: 0.58, steerZ: 0.40, steerY: 0.98 });

  const wParts = buildWheelParts(r, tw, 'sport');
  m.addWheel('Wheel_FL', [tx, r, fz], Math.PI / 2, wParts);
  m.addWheel('Wheel_FR', [-tx, r, fz], -Math.PI / 2, wParts);
  m.addWheel('Wheel_RL', [tx, r, rz], Math.PI / 2, wParts);
  m.addWheel('Wheel_RR', [-tx, r, rz], -Math.PI / 2, wParts);
  return m;
}

// ============================================================================
// 4. TITAN X6 ARMORED (Futuristic Tactical Combat Interceptor SUV)
// ============================================================================
function buildTitanArmored(paint, accent) {
  const m = new CarBuilder('titan_armored', makeBaseMats(paint, accent));
  const fz = 1.52, rz = -1.48, r = 0.44, tw = 0.34, tx = 0.90;
  const arches = [
    { z: fz, yCenter: r, radius: r + 0.09 },
    { z: rz, yCenter: r, radius: r + 0.09 },
  ];

  const body = buildSculptedBody({
    arches,
    radialSegs: 32,
    stations: [
      { z: -2.46, yBot: 0.44, yTop: 1.24, hw: 0.96, crown: 0.03, tumble: 0.06, power: 6.5 },
      { z: -2.10, yBot: 0.34, yTop: 1.32, hw: 1.06, crown: 0.04, tumble: 0.06, power: 6.5 },
      { z: -1.48, yBot: 0.34, yTop: 1.32, hw: 1.08, crown: 0.04, tumble: 0.06, power: 6.5 },
      { z: 0.0, yBot: 0.34, yTop: 1.30, hw: 1.06, crown: 0.04, tumble: 0.06, power: 6.5 },
      { z: 1.02, yBot: 0.34, yTop: 1.26, hw: 1.05, crown: 0.04, tumble: 0.06, power: 6.5 },
      { z: 1.52, yBot: 0.34, yTop: 1.22, hw: 1.08, crown: 0.04, tumble: 0.08, power: 6.0 },
      { z: 2.25, yBot: 0.38, yTop: 1.14, hw: 1.00, crown: 0.03, tumble: 0.10, power: 5.5 },
      { z: 2.48, yBot: 0.48, yTop: 1.02, hw: 0.92, crown: 0.02, tumble: 0.12, power: 5.0 },
    ],
  });
  m.add('paint', body);

  // Armored tactical cabin
  const cab = buildSculptedBody({
    radialSegs: 28,
    stations: [
      { z: -2.15, yBot: 1.24, yTop: 1.72, hw: 0.88, crown: 0.03, tumble: 0.08, power: 6.0 },
      { z: -0.90, yBot: 1.24, yTop: 1.76, hw: 0.88, crown: 0.03, tumble: 0.08, power: 6.0 },
      { z: 0.45, yBot: 1.22, yTop: 1.76, hw: 0.86, crown: 0.03, tumble: 0.08, power: 6.0 },
      { z: 1.14, yBot: 1.18, yTop: 1.28, hw: 0.90, crown: 0.02, tumble: 0.08, power: 6.0 },
    ],
  });
  m.add('glass', cab);
  m.add('black', makeBox(1.56, 0.08, 2.38, 0, 1.77, -0.82));
  // Armored A/B/C pillars + roof lightbar
  m.add('black', makeBox(0.10, 0.56, 0.10, 0.84, 1.48, -0.25), true);
  m.add('black', makeBox(0.10, 0.56, 0.14, 0.84, 1.48, -1.35), true);
  m.add('black', makeBox(1.42, 0.10, 0.16, 0, 1.84, 0.36));
  m.add('head', makeBox(1.26, 0.055, 0.04, 0, 1.84, 0.45));

  // Heavy ram bull-bar + armored grille + accent armor trim
  m.add('black', makeBox(1.94, 0.28, 0.28, 0, 0.54, 2.46));
  m.add('black', makeBox(1.20, 0.36, 0.14, 0, 0.84, 2.54));
  m.add('paint2', makeBox(1.16, 0.06, 0.06, 0, 0.72, 2.58));
  m.add('head', makeBox(0.32, 0.10, 0.06, 0.68, 0.90, 2.47), true);
  m.add('amber', makeBox(0.12, 0.08, 0.06, 0.88, 0.84, 2.44), true);

  // Armored wheel flares + side running boards + rear thruster exhausts
  m.add('black', buildFenderArchFlare(fz, r, r + 0.06, r + 0.15, 0.92, 1.12), true);
  m.add('black', buildFenderArchFlare(rz, r, r + 0.06, r + 0.15, 0.92, 1.12), true);
  m.add('black', makeBox(0.18, 0.08, 2.05, 1.04, 0.34, 0.02), true);
  m.add('paint2', makeBox(0.04, 0.12, 1.95, 1.09, 0.76, 0.02), true);
  m.add('tail', makeBox(0.18, 0.34, 0.06, 0.82, 1.04, -2.45), true);
  m.add('chrome', makeCyl(0.08, 0.08, 0.22, 16, 'z', 0.52, 0.48, -2.46), true);
  // Rear tailgate spare armor pod
  m.add('black', makeCyl(0.36, 0.36, 0.24, 24, 'z', 0, 0.98, -2.52));
  m.add('paint2', makeCyl(0.18, 0.18, 0.26, 18, 'z', 0, 0.98, -2.52));

  buildInterior(m, { dashZ: 0.96, dashY: 1.24, seatZ: 0.18, seatY: 0.80, trackX: 0.64, steerZ: 0.68, steerY: 1.28 });

  const wParts = buildWheelParts(r, tw, 'offroad');
  m.addWheel('Wheel_FL', [tx, r, fz], Math.PI / 2, wParts);
  m.addWheel('Wheel_FR', [-tx, r, fz], -Math.PI / 2, wParts);
  m.addWheel('Wheel_RL', [tx, r, rz], Math.PI / 2, wParts);
  m.addWheel('Wheel_RR', [-tx, r, rz], -Math.PI / 2, wParts);
  return m;
}

const TARGETS = [
  ['hypercar_valkyrie_gt_cyan', () => buildValkyrie('#06b6d4', '#111827')],
  ['hypercar_valkyrie_gt_gold', () => buildValkyrie('#d4a028', '#18181b')],
  ['hypercar_valkyrie_gt_crimson', () => buildValkyrie('#dc2626', '#f8fafc')],
  ['rally_stratos_apex_white', () => buildStratosRally('#f1f5f9', '#ef4444')],
  ['rally_stratos_apex_blue', () => buildStratosRally('#1d4ed8', '#facc15')],
  ['rally_stratos_apex_carbon', () => buildStratosRally('#27272a', '#22d3ee')],
  ['muscle_hellfire_v8_purple', () => buildHellfireMuscle('#7c3aed', '#f1f5f9')],
  ['muscle_hellfire_v8_orange', () => buildHellfireMuscle('#ea580c', '#18181b')],
  ['muscle_hellfire_v8_gunmetal', () => buildHellfireMuscle('#3f3f46', '#ef4444')],
  ['cyber_titan_x6_slate', () => buildTitanArmored('#334155', '#06b6d4')],
  ['cyber_titan_x6_sand', () => buildTitanArmored('#b49a67', '#18181b')],
  ['cyber_titan_x6_crimson', () => buildTitanArmored('#991b1b', '#f59e0b')],
];

const exporter = new GLTFExporter();
for (const [name, fn] of TARGETS) {
  if (process.argv[2] && !name.startsWith(process.argv[2])) continue;
  const builder = fn();
  const scene = builder.toScene();
  await new Promise((resolve, reject) => {
    exporter.parse(
      scene,
      (res) => {
        const outPath = path.join(OUT_DIR, `${name}.glb`);
        fs.writeFileSync(outPath, Buffer.from(res));
        let tris = 0;
        scene.traverse((o) => {
          if (o.isMesh && o.geometry) {
            const g = o.geometry;
            tris += g.index ? g.index.count / 3 : g.attributes.position.count / 3;
          }
        });
        console.log(`Generated ${name}.glb (${Math.round(res.byteLength / 1024)} KB, ${Math.round(tris)} tris)`);
        resolve();
      },
      reject,
      { binary: true }
    );
  });
}
