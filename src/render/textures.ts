// Procedural PBR textures — canvas-generated, seeded, seamless (tiling via
// wrapped sampling in the normal-map pass). Zero external assets (RESEARCH §2.8).
// Quality pass: 1024² albedo + normal + roughness (масштаб деталей — фидбек
// «текстуры качественнее»), sRGB on colour maps only (threejs-materials-lighting).

import * as THREE from 'three';
import { Rng } from '../core/rng';

export interface ProceduralTexture {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

const ANISO_DEFAULT = 8;

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('canvas 2d context unavailable');
  return [c, ctx];
}

function finishAlbedo(canvas: HTMLCanvasElement, aniso: number): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  return t;
}

function finishData(canvas: HTMLCanvasElement, aniso: number): THREE.CanvasTexture {
  // normal/roughness are data maps — stay linear (NoColorSpace)
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  return t;
}

/** Sobel-style height → tangent-space normal map (OpenGL convention, seamless). */
function heightToNormal(src: HTMLCanvasElement, strength: number, aniso: number): THREE.CanvasTexture {
  const size = src.width;
  const sctx = src.getContext('2d');
  if (!sctx) throw new Error('canvas 2d context unavailable');
  const srcData = sctx.getImageData(0, 0, size, size).data;

  const [out, octx] = makeCanvas(size);
  const outImg = octx.createImageData(size, size);
  const outData = outImg.data;

  const h = (x: number, y: number): number => {
    const xx = ((x % size) + size) % size;
    const yy = ((y % size) + size) % size;
    const i = (yy * size + xx) * 4;
    return (srcData[i] * 0.299 + srcData[i + 1] * 0.587 + srcData[i + 2] * 0.114) / 255;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (h(x + 1, y) - h(x - 1, y)) * strength;
      const dy = (h(x, y + 1) - h(x, y - 1)) * strength;
      const len = Math.sqrt(dx * dx + dy * dy + 1);
      const i = (y * size + x) * 4;
      outData[i] = Math.round((-dx / len * 0.5 + 0.5) * 255);
      outData[i + 1] = Math.round((-dy / len * 0.5 + 0.5) * 255);
      outData[i + 2] = Math.round((1 / len * 0.5 + 0.5) * 255);
      outData[i + 3] = 255;
    }
  }
  octx.putImageData(outImg, 0, 0);
  return finishData(out, aniso);
}

/**
 * Height → roughness: recesses collect dust (rougher), proud/worn areas polish
 * slightly smoother. Keeps surfaces from reading as uniform plastic.
 */
function heightToRoughness(
  src: HTMLCanvasElement,
  base: number,
  variance: number,
  aniso: number,
): THREE.CanvasTexture {
  const size = src.width;
  const sctx = src.getContext('2d');
  if (!sctx) throw new Error('canvas 2d context unavailable');
  const srcData = sctx.getImageData(0, 0, size, size).data;

  const [out, octx] = makeCanvas(size);
  const outImg = octx.createImageData(size, size);
  const outData = outImg.data;

  for (let i = 0; i < srcData.length; i += 4) {
    const hgt = (srcData[i] * 0.299 + srcData[i + 1] * 0.587 + srcData[i + 2] * 0.114) / 255;
    const r = Math.max(0, Math.min(1, base + (0.5 - hgt) * variance));
    const v = Math.round(r * 255);
    outData[i] = v;
    outData[i + 1] = v;
    outData[i + 2] = v;
    outData[i + 3] = 255;
  }
  octx.putImageData(outImg, 0, 0);
  return finishData(out, aniso);
}

/** Aged cream office wallpaper: fine stripes, faint lattice, stains, grain. */
export function makeWallpaper(seed = 1, aniso = ANISO_DEFAULT): ProceduralTexture {
  const size = 1024;
  const rng = new Rng(seed);
  const [c, ctx] = makeCanvas(size);

  ctx.fillStyle = '#d9cba3';
  ctx.fillRect(0, 0, size, size);

  // vertical stripe pattern (128 px period = same physical scale as before)
  for (let x = 0; x < size; x += 128) {
    ctx.fillStyle = 'rgba(255,252,240,0.055)';
    ctx.fillRect(x, 0, 64, size);
    ctx.fillStyle = 'rgba(96,76,40,0.07)';
    ctx.fillRect(x + 62, 0, 4, size);
    ctx.fillStyle = 'rgba(120,98,54,0.10)';
    ctx.fillRect(x + 96, 0, 2, size);
  }

  // faint diamond lattice (periodic → seamless: 128 px grid)
  ctx.strokeStyle = 'rgba(150,128,84,0.075)';
  ctx.lineWidth = 2;
  for (let k = -size; k < size * 2; k += 128) {
    ctx.beginPath();
    ctx.moveTo(k, 0);
    ctx.lineTo(k + size, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(k, size);
    ctx.lineTo(k + size, 0);
    ctx.stroke();
  }

  // aging blotches — occasional accents, not an all-over film of grime
  for (let i = 0; i < 14; i++) {
    const x = rng.range(0, size);
    const y = rng.range(0, size);
    const r = rng.range(50, 200);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const a = rng.range(0.02, 0.055);
    g.addColorStop(0, rng.chance(0.65) ? `rgba(112,92,52,${a})` : `rgba(246,238,214,${a})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // scuff arcs (chair rubs) — sparse
  for (let i = 0; i < 5; i++) {
    const x = rng.range(0, size);
    const y = rng.range(0, size);
    ctx.strokeStyle = `rgba(90,74,44,${rng.range(0.03, 0.07)})`;
    ctx.lineWidth = rng.range(2, 5);
    ctx.beginPath();
    ctx.arc(x, y, rng.range(30, 90), rng.range(0, Math.PI), rng.range(0, Math.PI * 2));
    ctx.stroke();
  }

  // film grain (albedo)
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rng.float() - 0.5) * 14;
    d[i] += n;
    d[i + 1] += n;
    d[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);

  // height: stripes proud, seams recessed, lattice, grain
  const [hc, hctx] = makeCanvas(size);
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, size, size);
  for (let x = 0; x < size; x += 128) {
    hctx.fillStyle = 'rgba(255,255,255,0.22)';
    hctx.fillRect(x, 0, 64, size);
    hctx.fillStyle = 'rgba(0,0,0,0.34)';
    hctx.fillRect(x + 61, 0, 6, size);
  }
  hctx.strokeStyle = 'rgba(255,255,255,0.10)';
  hctx.lineWidth = 2;
  for (let k = -size; k < size * 2; k += 128) {
    hctx.beginPath();
    hctx.moveTo(k, 0);
    hctx.lineTo(k + size, size);
    hctx.stroke();
    hctx.beginPath();
    hctx.moveTo(k, size);
    hctx.lineTo(k + size, 0);
    hctx.stroke();
  }
  for (let i = 0; i < 16; i++) {
    const x = rng.range(0, size);
    const y = rng.range(0, size);
    const r = rng.range(60, 200);
    const g = hctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(0,0,0,0.10)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    hctx.fillStyle = g;
    hctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const himg = hctx.getImageData(0, 0, size, size);
  const hd = himg.data;
  for (let i = 0; i < hd.length; i += 4) {
    const n = (rng.float() - 0.5) * 22;
    hd[i] += n;
    hd[i + 1] += n;
    hd[i + 2] += n;
  }
  hctx.putImageData(himg, 0, 0);

  return {
    map: finishAlbedo(c, aniso),
    normalMap: heightToNormal(hc, 2.4, aniso),
    roughnessMap: heightToRoughness(hc, 0.92, 0.14, aniso),
  };
}

/** Dense loop-pile office carpet: fibre speckles, 50 cm tile seams, wear. */
export function makeCarpet(seed = 2, aniso = ANISO_DEFAULT): ProceduralTexture {
  const size = 1024;
  const rng = new Rng(seed);
  const [c, ctx] = makeCanvas(size);

  ctx.fillStyle = '#66747c';
  ctx.fillRect(0, 0, size, size);

  // carpet tiles: subtle alternating tone (50 cm = 256 px at 1024/2 m)
  for (let ty = 0; ty < size; ty += 256) {
    for (let tx = 0; tx < size; tx += 256) {
      const shift = ((tx / 256 + ty / 256) % 2) * 2 - 1; // checker ±1
      ctx.fillStyle = shift > 0 ? 'rgba(255,255,255,0.022)' : 'rgba(0,0,0,0.03)';
      ctx.fillRect(tx, ty, 256, 256);
    }
  }

  // large mottling — rare, localised (грязь как декор, не везде)
  for (let i = 0; i < 16; i++) {
    const x = rng.range(0, size);
    const y = rng.range(0, size);
    const r = rng.range(60, 180);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const a = rng.range(0.02, 0.05);
    g.addColorStop(0, rng.chance(0.5) ? `rgba(46,54,58,${a})` : `rgba(128,142,148,${a})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // fibre speckles (×4 density for 4× pixels)
  const shades = ['#4d5a61', '#6d7e86', '#435056', '#7d8f96', '#57666e'];
  for (let i = 0; i < 104000; i++) {
    ctx.fillStyle = shades[(rng.float() * shades.length) | 0];
    const x = (rng.float() * size) | 0;
    const y = (rng.float() * size) | 0;
    ctx.fillRect(x, y, 1 + ((rng.float() * 2) | 0), 1);
  }

  // tile seams (thin dark lines)
  for (let p = 0; p < size; p += 256) {
    ctx.fillStyle = 'rgba(20,26,29,0.5)';
    ctx.fillRect(p, 0, 2, size);
    ctx.fillRect(0, p, size, 2);
  }

  // height: strong fibre noise + recessed seams
  const [hc, hctx] = makeCanvas(size);
  hctx.fillStyle = '#7f7f7f';
  hctx.fillRect(0, 0, size, size);
  const himg = hctx.getImageData(0, 0, size, size);
  const hd = himg.data;
  for (let i = 0; i < hd.length; i += 4) {
    const n = (rng.float() - 0.5) * 70;
    hd[i] += n;
    hd[i + 1] += n;
    hd[i + 2] += n;
  }
  hctx.putImageData(himg, 0, 0);
  hctx.fillStyle = 'rgba(0,0,0,0.6)';
  for (let p = 0; p < size; p += 256) {
    hctx.fillRect(p, 0, 3, size);
    hctx.fillRect(0, p, size, 3);
  }

  return {
    map: finishAlbedo(c, aniso),
    normalMap: heightToNormal(hc, 3.2, aniso),
    roughnessMap: heightToRoughness(hc, 0.97, 0.08, aniso),
  };
}

/** Acoustic drop-ceiling tiles on a T-bar grid + water stains. */
export function makeCeiling(seed = 3, aniso = ANISO_DEFAULT): ProceduralTexture {
  const size = 1024;
  const rng = new Rng(seed);
  const [c, ctx] = makeCanvas(size);

  ctx.fillStyle = '#cec8b9';
  ctx.fillRect(0, 0, size, size);

  // faint mottling
  for (let i = 0; i < 24; i++) {
    const x = rng.range(0, size);
    const y = rng.range(0, size);
    const r = rng.range(60, 180);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(160,152,136,${rng.range(0.04, 0.09)})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // water stains: 1–2 occasional accents (декор, не постоянная грязь)
  for (let i = 0; i < 2; i++) {
    const r = rng.range(60, 130);
    const x = rng.range(r, size - r);
    const y = rng.range(r, size - r);
    const g = ctx.createRadialGradient(x, y, r * 0.35, x, y, r);
    g.addColorStop(0, `rgba(150,130,92,${rng.range(0.05, 0.1)})`);
    g.addColorStop(0.75, `rgba(136,114,76,${rng.range(0.07, 0.13)})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // pinholes
  for (let i = 0; i < 12800; i++) {
    ctx.fillStyle = `rgba(96,90,78,${rng.range(0.12, 0.3)})`;
    ctx.fillRect((rng.float() * size) | 0, (rng.float() * size) | 0, 1, 1);
  }

  // T-bar grid (dark groove + light lip) — 256 px = 0.6 m tiles
  for (let p = 0; p < size; p += 256) {
    ctx.fillStyle = 'rgba(150,143,127,0.9)';
    ctx.fillRect(p - 4, 0, 8, size);
    ctx.fillRect(0, p - 4, size, 8);
    ctx.fillStyle = 'rgba(232,227,214,0.7)';
    ctx.fillRect(p + 4, 0, 4, size);
    ctx.fillRect(0, p + 4, size, 4);
  }

  // height: grooves recessed, pinholes pitted, stains slightly swollen
  const [hc, hctx] = makeCanvas(size);
  hctx.fillStyle = '#8a8a8a';
  hctx.fillRect(0, 0, size, size);
  for (let p = 0; p < size; p += 256) {
    hctx.fillStyle = 'rgba(0,0,0,0.75)';
    hctx.fillRect(p - 6, 0, 12, size);
    hctx.fillRect(0, p - 6, size, 12);
  }
  for (let i = 0; i < 12800; i++) {
    hctx.fillStyle = 'rgba(0,0,0,0.5)';
    hctx.fillRect((rng.float() * size) | 0, (rng.float() * size) | 0, 1, 1);
  }

  return {
    map: finishAlbedo(c, aniso),
    normalMap: heightToNormal(hc, 2.6, aniso),
    roughnessMap: heightToRoughness(hc, 0.9, 0.12, aniso),
  };
}

/** Vertical-grain painted wood for doors: grain, planks, knots. */
export function makeWood(seed = 4, aniso = ANISO_DEFAULT): ProceduralTexture {
  const size = 512;
  const rng = new Rng(seed);
  const [c, ctx] = makeCanvas(size);

  ctx.fillStyle = '#6e5439';
  ctx.fillRect(0, 0, size, size);

  // grain lines
  for (let i = 0; i < 240; i++) {
    const x = rng.range(0, size);
    const w = rng.range(1, 3);
    const light = rng.chance(0.4);
    ctx.fillStyle = light ? `rgba(138,107,72,${rng.range(0.05, 0.14)})` : `rgba(74,54,35,${rng.range(0.06, 0.16)})`;
    ctx.fillRect(x, 0, w, size);
  }

  // knots
  for (let i = 0; i < 4; i++) {
    const x = rng.range(0, size);
    const y = rng.range(0, size);
    const r = rng.range(8, 16);
    const g = ctx.createRadialGradient(x, y, 1, x, y, r);
    g.addColorStop(0, 'rgba(52,36,22,0.8)');
    g.addColorStop(0.5, 'rgba(84,62,38,0.5)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * 1.6, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // plank seams (170 px period kept — wood tiles at 2.5 m)
  for (let p = 170; p < size; p += 170) {
    ctx.fillStyle = 'rgba(40,28,18,0.55)';
    ctx.fillRect(p, 0, 3, size);
    ctx.fillStyle = 'rgba(150,120,84,0.35)';
    ctx.fillRect(p + 3, 0, 1, size);
  }

  const [hc, hctx] = makeCanvas(size);
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 240; i++) {
    const x = rng.range(0, size);
    hctx.fillStyle = rng.chance(0.5) ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.14)';
    hctx.fillRect(x, 0, rng.range(1, 3), size);
  }
  for (let p = 170; p < size; p += 170) {
    hctx.fillStyle = 'rgba(0,0,0,0.6)';
    hctx.fillRect(p, 0, 4, size);
  }

  return {
    map: finishAlbedo(c, aniso),
    normalMap: heightToNormal(hc, 1.6, aniso),
    roughnessMap: heightToRoughness(hc, 0.66, 0.3, aniso),
  };
}

/** Poured concrete: pour lines, tie holes, cracks, stains — underground/industrial. */
export function makeConcrete(seed = 5, aniso = ANISO_DEFAULT): ProceduralTexture {
  const size = 1024;
  const rng = new Rng(seed);
  const [c, ctx] = makeCanvas(size);

  ctx.fillStyle = '#8f8f8c';
  ctx.fillRect(0, 0, size, size);

  // mottling — rare patches (грязь локально, не по всей стене)
  for (let i = 0; i < 26; i++) {
    const x = rng.range(0, size);
    const y = rng.range(0, size);
    const r = rng.range(60, 220);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const a = rng.range(0.03, 0.06);
    g.addColorStop(0, rng.chance(0.5) ? `rgba(70,70,68,${a})` : `rgba(178,176,168,${a})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // speckles
  for (let i = 0; i < 36000; i++) {
    const v = rng.int(60, 170);
    ctx.fillStyle = `rgba(${v},${v},${v - 2},${rng.range(0.1, 0.3)})`;
    ctx.fillRect((rng.float() * size) | 0, (rng.float() * size) | 0, 1, 1);
  }

  // horizontal pour lines (256 px period — divides 1024, seamless)
  for (let p = 0; p < size; p += 256) {
    ctx.fillStyle = 'rgba(60,60,58,0.35)';
    ctx.fillRect(0, p, size, 3);
    ctx.fillStyle = 'rgba(190,188,180,0.25)';
    ctx.fillRect(0, p + 3, size, 2);
  }

  // form-tie holes (512 px grid, offset — seamless)
  for (let gy = 256; gy < size; gy += 512) {
    for (let gx = 256; gx < size; gx += 512) {
      ctx.fillStyle = 'rgba(52,52,50,0.55)';
      ctx.beginPath();
      ctx.arc(gx, gy, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(30,30,28,0.5)';
      ctx.beginPath();
      ctx.arc(gx, gy, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // hairline cracks (jagged polylines)
  for (let i = 0; i < 7; i++) {
    let x = rng.range(0, size);
    let y = rng.range(0, size);
    ctx.strokeStyle = `rgba(48,48,46,${rng.range(0.3, 0.55)})`;
    ctx.lineWidth = rng.range(1, 2.4);
    ctx.beginPath();
    ctx.moveTo(x, y);
    const steps = rng.int(6, 14);
    for (let s = 0; s < steps; s++) {
      x += rng.range(-70, 70);
      y += rng.range(-70, 70);
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  // height
  const [hc, hctx] = makeCanvas(size);
  hctx.fillStyle = '#828282';
  hctx.fillRect(0, 0, size, size);
  const himg = hctx.getImageData(0, 0, size, size);
  const hd = himg.data;
  for (let i = 0; i < hd.length; i += 4) {
    const n = (rng.float() - 0.5) * 30;
    hd[i] += n;
    hd[i + 1] += n;
    hd[i + 2] += n;
  }
  hctx.putImageData(himg, 0, 0);
  hctx.fillStyle = 'rgba(0,0,0,0.5)';
  for (let p = 0; p < size; p += 256) hctx.fillRect(0, p, size, 5);
  for (let gy = 256; gy < size; gy += 512) {
    for (let gx = 256; gx < size; gx += 512) {
      hctx.beginPath();
      hctx.arc(gx, gy, 9, 0, Math.PI * 2);
      hctx.fill();
    }
  }
  hctx.strokeStyle = 'rgba(0,0,0,0.6)';
  hctx.lineWidth = 2;
  const rng2 = new Rng(seed + 77);
  for (let i = 0; i < 7; i++) {
    let x = rng2.range(0, size);
    let y = rng2.range(0, size);
    hctx.beginPath();
    hctx.moveTo(x, y);
    const steps = rng2.int(6, 14);
    for (let s = 0; s < steps; s++) {
      x += rng2.range(-70, 70);
      y += rng2.range(-70, 70);
      hctx.lineTo(x, y);
    }
    hctx.stroke();
  }

  return {
    map: finishAlbedo(c, aniso),
    normalMap: heightToNormal(hc, 2.0, aniso),
    roughnessMap: heightToRoughness(hc, 0.78, 0.4, aniso),
  };
}

/** Soft radial contact shadow (fake AO under columns/props). */
export function makeContactShadow(aniso = ANISO_DEFAULT): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('canvas 2d context unavailable');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(0,0,0,0.5)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.24)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  return t;
}

/** Small engraved door-number plate, e.g. "2-14". */
export function makePlateTexture(text: string, aniso = ANISO_DEFAULT): THREE.CanvasTexture {
  const w = 256;
  const h = 96;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('canvas 2d context unavailable');

  ctx.fillStyle = '#201e19';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#58524a';
  ctx.lineWidth = 6;
  ctx.strokeRect(6, 6, w - 12, h - 12);
  ctx.strokeStyle = 'rgba(0,0,0,0.55)';
  ctx.lineWidth = 2;
  ctx.strokeRect(11, 11, w - 22, h - 22);

  // screws
  ctx.fillStyle = '#7d766c';
  for (const [sx, sy] of [[18, 18], [w - 18, 18], [18, h - 18], [w - 18, h - 18]]) {
    ctx.beginPath();
    ctx.arc(sx, sy, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#5a554d';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(sx - 3, sy);
    ctx.lineTo(sx + 3, sy);
    ctx.stroke();
  }

  ctx.fillStyle = '#ded6c2';
  ctx.font = 'bold 46px "Courier New", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, h / 2 + 2);

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  return t;
}

/**
 * Scale BoxGeometry UVs per face so texels keep a constant size in metres
 * regardless of wall dimensions (face order: +X,-X,+Y,-Y,+Z,-Z; 4 verts each).
 */
export function applyBoxUV(
  geometry: THREE.BufferGeometry,
  width: number,
  height: number,
  depth: number,
  tileMeters: number,
): void {
  const uv = geometry.getAttribute('uv');
  if (!uv) return;
  const faceSizes: Array<[number, number]> = [
    [depth, height],
    [depth, height],
    [width, depth],
    [width, depth],
    [width, height],
    [width, height],
  ];
  for (let face = 0; face < 6; face++) {
    const [fu, fv] = faceSizes[face];
    const su = fu / tileMeters;
    const sv = fv / tileMeters;
    for (let i = 0; i < 4; i++) {
      const idx = face * 4 + i;
      uv.setXY(idx, uv.getX(idx) * su, uv.getY(idx) * sv);
    }
  }
  uv.needsUpdate = true;
}

/** Scale a PlaneGeometry's UVs for constant texel size in metres. */
export function applyPlaneUV(
  geometry: THREE.BufferGeometry,
  width: number,
  depth: number,
  tileMeters: number,
): void {
  const uv = geometry.getAttribute('uv');
  if (!uv) return;
  const su = width / tileMeters;
  const sv = depth / tileMeters;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  uv.needsUpdate = true;
}
