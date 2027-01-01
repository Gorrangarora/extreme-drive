'use client';

import * as THREE from 'three';

const cache = new Map<string, THREE.CanvasTexture>();

function createCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

export function getAsphaltTexture(unmarked = false): THREE.CanvasTexture {
  const key = unmarked ? 'junction-v5' : 'asphalt-v5';
  if (cache.has(key)) return cache.get(key)!;
  const n = 1024;
  const [canvas, ctx] = createCanvas(n);
  let seed = 84217;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  // Periodic stone aggregate, tar patches and rubber in each wheel path.
  const image = ctx.createImageData(n, n);
  const grit = image.data;
  const paths = new Float32Array(n);
  for (let x = 0; x < n; x++) {
    const offset = Math.abs((x % 256) - 128);
    paths[x] = 12 * Math.exp(-(((offset - 39) / 23) ** 2)) + random() * 3;
  }
  for (let y = 0; y < n; y++) {
    const v = y * Math.PI * 2 / n;
    const drift = Math.round(3 * Math.sin(v) + 2 * Math.cos(4 * v));
    for (let x = 0; x < n; x++) {
      const u = x * Math.PI * 2 / n;
      const i = (y * n + x) * 4;
      const grain = (random() + random() - 1) * 34 + (random() > .965 ? 32 : 0);
      const shade = 55 + grain - paths[(x + drift + n) % n] +
        4 * Math.sin(u * 7 + Math.sin(v * 3)) + 3 * Math.sin(u * 19 - v * 2);
      grit[i] = shade;
      grit[i+1] = shade + 2;
      grit[i+2] = shade + 5;
      grit[i+3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  ctx.strokeStyle = '#0d111590';
  for (let i = 0; i < 18; i++) {
    let x = 100 + random() * 820, y = random() * 930;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let j = 0; j < 18; j++) {
      x += random() * 10 - 4;
      y += random() * 6;
      ctx.lineTo(x, y);
    }
    ctx.lineWidth = 0.6 + random() * 1.5;
    ctx.stroke();
  }
  // Snapshot the same aggregate before paint for unmarked crossing aprons.
  const [junction, pavement] = createCanvas(n);
  pavement.drawImage(canvas, 0, 0);
  const apron = new THREE.CanvasTexture(junction);
  apron.wrapS = apron.wrapT = THREE.RepeatWrapping;
  apron.colorSpace = THREE.SRGBColorSpace;
  apron.anisotropy = 8;
  cache.set('junction-v5', apron);
  function stripe(x: number, y: number, length: number, paint: string) {
    ctx.fillStyle = paint;
    ctx.fillRect(x - 4, y, 8, length);
    ctx.fillStyle = '#27272b91';
    for (let i = 0; i < length; i++) {
      ctx.fillRect(x - 4 + random() * 8, y + random() * length, random() * 2, random() * 4);
    }
  }
  for (const x of [504, 520]) stripe(x, 0, n, '#e9af33');
  for (const x of [44, 980]) stripe(x, 0, n, '#deddd4');
  for (const x of [270, 754]) {
    for (let y = 64; y < n; y += 256) stripe(x, y, 126, '#dadbd4');
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  cache.set('asphalt-v5', tex);
  return unmarked ? apron : tex;
}

export function getAsphaltBumpTexture(): THREE.CanvasTexture {
  const key = 'asphalt-bump';
  if (cache.has(key)) return cache.get(key)!;
  const [canvas, ctx] = createCanvas(256);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 9000; i++) {
    const v = 90 + Math.floor(Math.random() * 80);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  cache.set(key, tex);
  return tex;
}

export function getTerrainDetailTexture(): THREE.CanvasTexture {
  const key = 'terrain-detail-v2';
  if (cache.has(key)) return cache.get(key)!;
  const [canvas, ctx] = createCanvas(256);
  ctx.fillStyle = '#d4d4d8';
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 8500; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const v = 165 + Math.floor(Math.random() * 75);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x, y, 2, 2);
  }
  // Organic natural ground blotches
  for (let i = 0; i < 40; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const r = 10 + Math.random() * 24;
    const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, 'rgba(135, 135, 135, 0.28)');
    grad.addColorStop(1, 'rgba(200, 200, 200, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(22, 22);
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}

export function getTerrainBumpTexture(): THREE.CanvasTexture {
  const key = 'terrain-bump';
  if (cache.has(key)) return cache.get(key)!;
  const [canvas, ctx] = createCanvas(256);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 7000; i++) {
    const v = 80 + Math.floor(Math.random() * 96);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 3, 3);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(24, 24);
  cache.set(key, tex);
  return tex;
}

export function getSidewalkTexture(): THREE.CanvasTexture {
  const key = 'sidewalk-v3';
  if (cache.has(key)) return cache.get(key)!;
  const [canvas, ctx] = createCanvas(256);
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2500; i++) {
    const v = 185 + Math.floor(Math.random() * 32);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 256; i += 64) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 256);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(256, i);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}

export function getSkyscraperWindowTexture(nightMode: boolean, style = 0): THREE.CanvasTexture {
  const key = `windows-v4-${nightMode ? 'n' : 'd'}-${style}`;
  if (cache.has(key)) return cache.get(key)!;
  const [canvas, ctx] = createCanvas(512);

  // Clean sunlit modern concrete/sandstone/aluminum curtain walls (matches reference style!)
  const frameColors = ['#e2e8f0', '#cbd5e1', '#f3e8d2'];
  ctx.fillStyle = nightMode ? '#14171f' : frameColors[style % frameColors.length];
  ctx.fillRect(0, 0, 512, 512);

  const cols = style === 2 ? 8 : 10;
  const rows = 16;
  const w = 512 / cols;
  const h = 512 / rows;

  for (let r = 0; r < rows; r++) {
    ctx.fillStyle = nightMode ? '#1c212c' : '#94a3b8';
    ctx.fillRect(0, r * h, 512, style === 1 ? 5 : 4);

    for (let c = 0; c < cols; c++) {
      const rand = Math.random();
      if (nightMode) {
        if (rand > 0.58) {
          ctx.fillStyle = rand > 0.85 ? '#f8fafc' : '#fde047';
          ctx.globalAlpha = 0.78 + Math.random() * 0.2;
        } else {
          ctx.fillStyle = '#0f172a';
          ctx.globalAlpha = 1;
        }
      } else {
        const tint = ctx.createLinearGradient(0, r * h, 0, (r + 1) * h);
        tint.addColorStop(0, '#142933');
        tint.addColorStop(.24, style ? '#537482' : '#465965');
        tint.addColorStop(1, rand > .77 ? '#a89280' : rand > .28 ? '#799baa' : '#324955');
        ctx.fillStyle = tint;
        ctx.globalAlpha = .98;
      }
      ctx.fillRect(c * w + 1, r * h + 3, w - 2, h - 4);
      ctx.fillStyle = '#16242d99';
      ctx.fillRect(c * w + w * .5, r * h + 3, 1.25, h - 4);
      if (!nightMode && rand > .69) {
        ctx.fillStyle = '#e7dacc75';
        for (let i = 0; i < 6; i++) ctx.fillRect(c*w+2, r*h+4+i*2, w*.45, 1);
      }
      ctx.globalAlpha = 1;
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  cache.set(key, tex);
  return tex;
}

export function getBrickFacadeTexture(): THREE.CanvasTexture {
  const key = 'brick-facade';
  if (cache.has(key)) return cache.get(key)!;
  const [canvas, ctx] = createCanvas(256);
  ctx.fillStyle = '#5c4338';
  ctx.fillRect(0, 0, 256, 256);

  for (let row = 0; row < 16; row++) {
    const y = row * 16;
    const offset = (row % 2) * 16;
    for (let col = -1; col < 9; col++) {
      const x = col * 32 + offset;
      const shade = 75 + Math.floor(Math.random() * 32);
      ctx.fillStyle = `rgb(${shade + 22},${shade},${shade - 10})`;
      ctx.fillRect(x + 1, y + 1, 30, 14);
    }
  }

  // Dark residential/commercial windows embedded in brick facade
  ctx.fillStyle = '#1e242d';
  for (let wy = 24; wy < 240; wy += 64) {
    for (let wx = 22; wx < 236; wx += 58) {
      ctx.fillRect(wx, wy, 26, 36);
      ctx.strokeStyle = '#9ca3af';
      ctx.lineWidth = 2;
      ctx.strokeRect(wx, wy, 26, 36);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}

export function getApartmentFacadeTexture(nightMode: boolean): THREE.CanvasTexture {
  const key = `apt-facade-${nightMode ? 'n' : 'd'}`;
  if (cache.has(key)) return cache.get(key)!;
  const [canvas, ctx] = createCanvas(512);

  // Warm sandstone/plaster architectural apartment bays inspired by city reference
  ctx.fillStyle = nightMode ? '#262933' : '#eae4d7';
  ctx.fillRect(0, 0, 512, 512);

  const cols = 6;
  const rows = 8;
  const cw = 512 / cols;
  const rh = 512 / rows;

  for (let r = 0; r < rows; r++) {
    // Horizontal slab molding
    ctx.fillStyle = nightMode ? '#1c1f27' : '#cbd5e1';
    ctx.fillRect(0, r * rh, 512, 6);
    for (let c = 0; c < cols; c++) {
      const wx = c * cw + 12;
      const wy = r * rh + 12;
      const ww = cw - 24;
      const wh = rh - 22;
      // Window recess frame
      ctx.fillStyle = nightMode ? '#111827' : '#64748b';
      ctx.fillRect(wx - 2, wy - 2, ww + 4, wh + 4);
      const lit = (r * 7 + c * 11) % 5 !== 0;
      if (nightMode) {
        ctx.fillStyle = lit ? '#fde68a' : '#0f172a';
      } else {
        ctx.fillStyle = '#334155';
      }
      ctx.fillRect(wx, wy, ww, wh);
      // Center window mullion
      ctx.fillStyle = nightMode ? '#1f2937' : '#e2e8f0';
      ctx.fillRect(wx + ww * 0.5 - 1.5, wy, 3, wh);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  cache.set(key, tex);
  return tex;
}

export function getWaterNormalTexture(): THREE.CanvasTexture {
  const key = 'water-normal';
  if (cache.has(key)) return cache.get(key)!;
  const [canvas, ctx] = createCanvas(256);
  ctx.fillStyle = '#8080ff';
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 420; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const r = 8 + Math.random() * 18;
    const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, 'rgba(155, 165, 255, 0.45)');
    grad.addColorStop(0.5, 'rgba(105, 115, 255, 0.2)');
    grad.addColorStop(1, 'rgba(128, 128, 255, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  cache.set(key, tex);
  return tex;
}

export function getContainerTexture(baseHex: string): THREE.CanvasTexture {
  const key = `container-${baseHex}`;
  if (cache.has(key)) return cache.get(key)!;
  const [canvas, ctx] = createCanvas(128);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 128, 128);

  for (let x = 0; x < 128; x += 8) {
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(x, 0, 3, 128);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(x + 3, 0, 2, 128);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}

export function getCarbonFiberTexture(): THREE.CanvasTexture {
  const key = 'carbon-fiber-weave-v1';
  if (cache.has(key)) return cache.get(key)!;
  const [canvas, ctx] = createCanvas(64);
  ctx.fillStyle = '#111318';
  ctx.fillRect(0, 0, 64, 64);

  const step = 8;
  for (let y = 0; y < 64; y += step) {
    for (let x = 0; x < 64; x += step) {
      const diag = ((x / step + y / step) % 2) === 0;
      const g = ctx.createLinearGradient(x, y, x + step, y + step);
      if (diag) {
        g.addColorStop(0, '#2a2f3a');
        g.addColorStop(0.5, '#191d24');
        g.addColorStop(1, '#0e1116');
      } else {
        g.addColorStop(0, '#101318');
        g.addColorStop(0.5, '#222731');
        g.addColorStop(1, '#161a21');
      }
      ctx.fillStyle = g;
      ctx.fillRect(x, y, step, step);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 16);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  cache.set(key, tex);
  return tex;
}

export function getNeonUnderglowTexture(): THREE.CanvasTexture {
  const key = 'neon-underglow-pool-v1';
  if (cache.has(key)) return cache.get(key)!;
  const [canvas, ctx] = createCanvas(256);
  ctx.clearRect(0, 0, 256, 256);

  const grad = ctx.createRadialGradient(128, 128, 18, 128, 128, 126);
  grad.addColorStop(0, 'rgba(255,255,255,0.92)');
  grad.addColorStop(0.38, 'rgba(255,255,255,0.52)');
  grad.addColorStop(0.72, 'rgba(255,255,255,0.16)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}

export function getBrakeRotorTexture(): THREE.CanvasTexture {
  const key = 'brake-rotor-drilled-v1';
  if (cache.has(key)) return cache.get(key)!;
  const [canvas, ctx] = createCanvas(128);
  ctx.fillStyle = '#71717a';
  ctx.fillRect(0, 0, 128, 128);

  for (let r = 18; r < 62; r += 2) {
    ctx.strokeStyle = r % 4 === 0 ? 'rgba(255,255,255,0.18)' : 'rgba(15,23,42,0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(64, 64, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = '#18181b';
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    for (let ring = 0; ring < 3; ring++) {
      const rr = 30 + ring * 10;
      const aa = a + ring * 0.14;
      ctx.beginPath();
      ctx.arc(64 + Math.cos(aa) * rr, 64 + Math.sin(aa) * rr, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}
