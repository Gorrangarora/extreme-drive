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

export function getAsphaltTexture(): THREE.CanvasTexture {
  const key = 'asphalt-real-v4';
  if (cache.has(key)) return cache.get(key)!;
  const [canvas, ctx] = createCanvas(512);
  ctx.fillStyle = '#242933';
  ctx.fillRect(0, 0, 512, 512);

  // Fine asphalt stone aggregate
  for (let i = 0; i < 12000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const v = 32 + Math.floor(Math.random() * 24);
    ctx.fillStyle = `rgb(${v},${v + 3},${v + 8})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Worn rubber tire tracks
  ctx.fillStyle = 'rgba(14, 17, 23, 0.22)';
  ctx.fillRect(82, 0, 44, 512);
  ctx.fillRect(156, 0, 44, 512);
  ctx.fillRect(312, 0, 44, 512);
  ctx.fillRect(386, 0, 44, 512);

  // Crisp highway yellow divider & shoulder lines
  ctx.fillStyle = '#facc15';
  ctx.fillRect(246, 0, 6, 512);
  ctx.fillRect(260, 0, 6, 512);

  ctx.fillStyle = 'rgba(241, 245, 249, 0.88)';
  for (let y = 16; y < 512; y += 84) {
    ctx.fillRect(128, y, 7, 42);
    ctx.fillRect(378, y, 7, 42);
  }

  ctx.fillStyle = 'rgba(248, 250, 252, 0.92)';
  ctx.fillRect(12, 0, 10, 512);
  ctx.fillRect(490, 0, 10, 512);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  cache.set(key, tex);
  return tex;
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
        // Daytime crisp cerulean sky-tinted architectural glass
        ctx.fillStyle = rand > 0.68 ? '#38bdf8' : rand > 0.32 ? '#0284c7' : '#0369a1';
        ctx.globalAlpha = 0.92;
      }
      ctx.fillRect(c * w + 5, r * h + 7, w - 10, h - 10);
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
