import * as THREE from 'three';
import { ZONE_CATALOG } from '@/src/data/zoneCatalog';
import { computeSleepBerthGrid } from '@/src/engine/capacityEngine';
import {
  computeSmartCompartmentFacingDeg,
  getEffectiveDimensions,
} from '@/src/engine/geometryEngine';
import { EnvironmentType, ModuleSpec, ZoneSpec } from '@/src/types/habitat';

export interface SceneTexturePack {
  hullTex: THREE.CanvasTexture;
  hullNormalTex: THREE.DataTexture;
  linerTex: THREE.CanvasTexture;
  floorTex: THREE.CanvasTexture;
  solarTex: THREE.CanvasTexture;
  phasedArrayTex: THREE.CanvasTexture;
  medTex: THREE.CanvasTexture;
  workScreenTex: THREE.CanvasTexture;
  ecgScreenTex: THREE.CanvasTexture;
  bathTileTex: THREE.CanvasTexture;
  earthTex: THREE.CanvasTexture;
  earthCloudsTex: THREE.CanvasTexture;
  starSpriteTex: THREE.CanvasTexture;
  moonTex: THREE.CanvasTexture;
  moonNormalTex: THREE.DataTexture;
  moonRoughnessTex: THREE.DataTexture;
  marsTex: THREE.CanvasTexture;
  marsNormalTex: THREE.DataTexture;
  marsRoughnessTex: THREE.DataTexture;
  rockTex: THREE.CanvasTexture;
  rockNormalTex: THREE.DataTexture;
  concreteTex: THREE.CanvasTexture;
  concreteNormalTex: THREE.DataTexture;
  marsBackdropTex: THREE.Texture;
  bumpTex: THREE.CanvasTexture;
}

const cachedCanvases: Partial<Record<string, HTMLCanvasElement>> = {};

function getCachedCanvas(key: string, build: () => HTMLCanvasElement): HTMLCanvasElement {
  if (!cachedCanvases[key]) {
    cachedCanvases[key] = build();
  }
  return cachedCanvases[key]!;
}

function wrapCanvasTexture(
  canvas: HTMLCanvasElement,
  opts: { repeat?: boolean; srgb?: boolean } = {}
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  if (opts.repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  if (opts.srgb !== false) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  return tex;
}

export function createHullPlatingTexture(): THREE.CanvasTexture {
  const canvas = getCachedCanvas('hull_hd', () => {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 1024;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#c4cdd9';
    ctx.fillRect(0, 0, 1024, 1024);

    for (let y = 0; y < 1024; y += 128) {
      for (let x = 0; x < 1024; x += 256) {
        const shade = 186 + ((x * 7 + y * 13) % 22);
        const grad = ctx.createLinearGradient(x, y, x + 256, y + 128);
        grad.addColorStop(0, `rgb(${shade + 8}, ${shade + 13}, ${shade + 20})`);
        grad.addColorStop(1, `rgb(${shade - 8}, ${shade - 3}, ${shade + 5})`);
        ctx.fillStyle = grad;
        ctx.fillRect(x + 3, y + 3, 250, 122);

        // Micro-bevel highlight & crisp seam
        ctx.strokeStyle = 'rgba(255,255,255,0.28)';
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 5, y + 5, 246, 118);

        ctx.strokeStyle = 'rgba(15, 23, 42, 0.58)';
        ctx.lineWidth = 3;
        ctx.strokeRect(x + 1.5, y + 1.5, 253, 125);

        // Flush titanium rivets & access ports
        ctx.fillStyle = 'rgba(30, 41, 59, 0.65)';
        for (const rx of [x + 14, x + 128, x + 240]) {
          ctx.beginPath();
          ctx.arc(rx, y + 12, 2.5, 0, Math.PI * 2);
          ctx.arc(rx, y + 114, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
        if ((x / 256 + y / 128) % 3 === 0) {
          ctx.strokeStyle = 'rgba(245, 158, 11, 0.6)';
          ctx.lineWidth = 2.5;
          ctx.strokeRect(x + 26, y + 24, 48, 28);
          ctx.fillStyle = 'rgba(245, 158, 11, 0.25)';
          ctx.fillRect(x + 30, y + 28, 40, 20);
        }
      }
    }
    return c;
  });
  return wrapCanvasTexture(canvas, { repeat: true, srgb: true });
}

export function createAcousticLinerTexture(): THREE.CanvasTexture {
  const canvas = getCachedCanvas('liner_hd', () => {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 1024;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#e8eef6';
    ctx.fillRect(0, 0, 1024, 1024);

    for (let y = 0; y < 1024; y += 128) {
      for (let x = 0; x < 1024; x += 128) {
        const grad = ctx.createLinearGradient(x, y, x + 128, y + 128);
        grad.addColorStop(0, '#f4f8fc');
        grad.addColorStop(1, '#d3dce8');
        ctx.fillStyle = grad;
        ctx.fillRect(x + 4, y + 4, 120, 120);
        ctx.strokeStyle = 'rgba(100, 116, 139, 0.42)';
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 2, y + 2, 124, 124);
        // Micro-perforations for acoustic dampening realism
        ctx.fillStyle = 'rgba(71, 85, 105, 0.28)';
        for (let py = y + 22; py <= y + 106; py += 28) {
          for (let px = x + 22; px <= x + 106; px += 28) {
            ctx.beginPath();
            ctx.arc(px, py, 2, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }
    return c;
  });
  return wrapCanvasTexture(canvas, { repeat: true, srgb: true });
}

export function createDeckFloorTexture(): THREE.CanvasTexture {
  const canvas = getCachedCanvas('floor_hd', () => {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 1024;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#182235';
    ctx.fillRect(0, 0, 1024, 1024);

    for (let y = 0; y < 1024; y += 128) {
      for (let x = 0; x < 1024; x += 128) {
        ctx.fillStyle = '#1e2b42';
        ctx.fillRect(x + 3, y + 3, 122, 122);
        ctx.strokeStyle = 'rgba(71, 85, 105, 0.55)';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(x + 1.5, y + 1.5, 125, 125);
        ctx.fillStyle = 'rgba(15, 23, 42, 0.65)';
        for (let py = y + 20; py < y + 112; py += 22) {
          for (let px = x + 20; px < x + 112; px += 22) {
            ctx.fillRect(px, py, 7, 7);
          }
        }
      }
    }

    ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
    ctx.fillRect(0, 448, 1024, 128);
    ctx.fillStyle = 'rgba(56, 189, 248, 0.48)';
    ctx.fillRect(0, 444, 1024, 5);
    ctx.fillRect(0, 574, 1024, 5);
    return c;
  });
  return wrapCanvasTexture(canvas, { repeat: true, srgb: true });
}

export function createBathTileTexture(): THREE.CanvasTexture {
  const canvas = getCachedCanvas('bath_tile_hd', () => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#e2edf7';
    ctx.fillRect(0, 0, 512, 512);
    for (let y = 0; y < 512; y += 64) {
      for (let x = 0; x < 512; x += 64) {
        ctx.fillStyle = (x / 64 + y / 64) % 2 === 0 ? '#f1f5f9' : '#e0f2fe';
        ctx.fillRect(x + 2, y + 2, 60, 60);
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 1, y + 1, 62, 62);
      }
    }
    return c;
  });
  return wrapCanvasTexture(canvas, { repeat: true, srgb: true });
}

export function createSolarTexture(): THREE.CanvasTexture {
  const canvas = getCachedCanvas('solar_hd', () => {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 512;
    const ctx = c.getContext('2d')!;
    const bg = ctx.createLinearGradient(0, 0, 1024, 512);
    bg.addColorStop(0, '#071a3d');
    bg.addColorStop(0.5, '#0c2a5c');
    bg.addColorStop(1, '#071733');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 1024, 512);

    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3;
    for (let x = 0; x <= 1024; x += 128) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 512);
      ctx.stroke();
    }
    for (let y = 0; y <= 512; y += 64) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(1024, y);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.36)';
    ctx.lineWidth = 1.5;
    for (let x = 32; x < 1024; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 512);
      ctx.stroke();
    }
    return c;
  });
  return wrapCanvasTexture(canvas, { srgb: true });
}

export function createMedicalCrossTexture(): THREE.CanvasTexture {
  const canvas = getCachedCanvas('med_hd', () => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#f1f5f9';
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 10;
    ctx.strokeRect(10, 10, 492, 492);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(208, 88, 96, 336);
    ctx.fillRect(88, 208, 336, 96);
    return c;
  });
  return wrapCanvasTexture(canvas, { srgb: true });
}

export function createTelemetryScreenTexture(kind: 'work' | 'ecg'): THREE.CanvasTexture {
  const canvas = getCachedCanvas(`screen_hd_${kind}`, () => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 320;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#051020';
    ctx.fillRect(0, 0, 512, 320);
    ctx.strokeStyle = '#1e3a5f';
    ctx.lineWidth = 4;
    ctx.strokeRect(6, 6, 500, 308);

    if (kind === 'ecg') {
      ctx.strokeStyle = 'rgba(34, 197, 94, 0.16)';
      ctx.lineWidth = 1;
      for (let gx = 32; gx < 512; gx += 32) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, 320);
        ctx.stroke();
      }
      ctx.strokeStyle = '#22c55e';
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.moveTo(20, 168);
      for (let x = 20; x < 490; x += 56) {
        ctx.lineTo(x + 16, 168);
        ctx.lineTo(x + 24, 134);
        ctx.lineTo(x + 32, 212);
        ctx.lineTo(x + 40, 82);
        ctx.lineTo(x + 48, 184);
        ctx.lineTo(x + 56, 168);
      }
      ctx.stroke();
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(28, 28, 140, 18);
      ctx.fillStyle = '#22c55e';
      ctx.fillRect(360, 28, 110, 18);
    } else {
      // Crisp telemetry UI grid + orbital track + system meters
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.ellipse(172, 156, 116, 64, -0.25, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#0ea5e9';
      ctx.beginPath();
      ctx.arc(172, 156, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(28, 28, 190, 16);
      for (let i = 0; i < 6; i++) {
        ctx.fillStyle = i % 2 === 0 ? '#38bdf8' : '#10b981';
        ctx.fillRect(336, 44 + i * 42, 54 + ((i * 29) % 92), 20);
      }
    }
    return c;
  });
  return wrapCanvasTexture(canvas, { srgb: true });
}

// Fast deterministic tileable integer-lattice hash & fBm noise helpers
function hash2D(ix: number, iy: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  let n = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  n = ((n ^ (n >>> 13)) * 1274126177) | 0;
  n = n ^ (n >>> 16);
  return (n >>> 0) / 4294967295;
}

function tileValueNoise(u: number, v: number, period: number, seed: number): number {
  const fx = u * period;
  const fy = v * period;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const sx = tx * tx * tx * (tx * (tx * 6 - 15) + 10);
  const sy = ty * ty * ty * (ty * (ty * 6 - 15) + 10);
  const n00 = hash2D(x0, y0, period, seed);
  const n10 = hash2D(x0 + 1, y0, period, seed);
  const n01 = hash2D(x0, y0 + 1, period, seed);
  const n11 = hash2D(x0 + 1, y0 + 1, period, seed);
  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

function tileFbm(u: number, v: number, basePeriod: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let p = basePeriod;
  for (let o = 0; o < octaves; o++) {
    sum += tileValueNoise(u, v, p, seed + o * 31) * amp;
    norm += amp;
    amp *= 0.5;
    p *= 2;
  }
  return sum / norm;
}

function buildNormalDataTextureFromHeight(
  height: Float32Array,
  size: number,
  strength: number
): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;

      const tl = height[ym * size + xm];
      const t = height[ym * size + x];
      const tr = height[ym * size + xp];
      const l = height[y * size + xm];
      const r = height[y * size + xp];
      const bl = height[yp * size + xm];
      const b = height[yp * size + x];
      const br = height[yp * size + xp];

      const dX = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dY = (bl + 2 * b + br) - (tl + 2 * t + tr);

      let nx = -dX * strength;
      let ny = -dY * strength;
      let nz = 1.0;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;

      const idx = (y * size + x) * 4;
      data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

interface MarsPixelAssets {
  albedoCanvas: HTMLCanvasElement;
  heightField: Float32Array;
  roughnessData: Uint8Array;
  size: number;
}

let cachedMarsPixelAssets: MarsPixelAssets | null = null;

function getMarsPixelAssets(): MarsPixelAssets {
  if (cachedMarsPixelAssets) return cachedMarsPixelAssets;
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const px = img.data;
  const heightField = new Float32Array(size * size);
  const roughnessData = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;

      // Multi-scale periodic fBm for natural soil & mineral patches
      const macro = tileFbm(u, v, 4, 4, 17);
      const mid = tileFbm(u, v, 12, 3, 73);
      const grit = tileValueNoise(u, v, 96, 199);
      const micro = tileValueNoise(u, v, 256, 311);

      // Domain-warped wind-carved Martian sand ripples (periodic on both axes)
      const warp = (macro - 0.5) * 0.35 + (mid - 0.5) * 0.14;
      const ripplePhase = (v * 14.0 + u * 2.0 + warp * 5.0) * Math.PI * 2;
      const ripple = 0.5 + 0.5 * Math.sin(ripplePhase);
      // Asymmetric sharp ripple crest
      const rippleRidge = Math.pow(ripple, 1.55);

      // Fine basalt pebbles & mineral speckles
      const pebbleSeed = hash2D(x, y, size, 907);
      const isDarkBasalt = pebbleSeed > 0.968;
      const isBrightDust = pebbleSeed < 0.032;

      // Subtle crust crack network
      const ridgeDiff = Math.abs(tileFbm(u + 0.03, v - 0.02, 10, 3, 419) - 0.5);
      const crackMask = ridgeDiff < 0.022 ? (1.0 - ridgeDiff / 0.022) : 0.0;

      // Composite physical height [0..1]
      let h =
        macro * 0.36 +
        mid * 0.24 +
        rippleRidge * 0.26 +
        grit * 0.1 +
        micro * 0.04 -
        crackMask * 0.14;
      if (isDarkBasalt) h += 0.16;
      h = Math.max(0, Math.min(1, h));
      heightField[idx] = h;

      // Rich dusty terracotta-ochre Martian regolith palette matching reference image
      let r = 132 + macro * 54 + rippleRidge * 36 + (grit - 0.5) * 26;
      let g = 70 + macro * 35 + rippleRidge * 28 + (grit - 0.5) * 18;
      let b = 42 + macro * 21 + rippleRidge * 18 + (grit - 0.5) * 13;

      // Sun-baked ochre sand drift accumulation in smoother mid-bands
      const sandMask = Math.max(0, Math.min(1, (macro - 0.42) * 2.2));
      r = r * (1 - sandMask * 0.35) + 202 * (sandMask * 0.35);
      g = g * (1 - sandMask * 0.35) + 128 * (sandMask * 0.35);
      b = b * (1 - sandMask * 0.35) + 79 * (sandMask * 0.35);

      if (crackMask > 0) {
        r *= 1 - crackMask * 0.28;
        g *= 1 - crackMask * 0.28;
        b *= 1 - crackMask * 0.26;
      }
      if (isDarkBasalt) {
        r = 62 + micro * 24;
        g = 52 + micro * 18;
        b = 46 + micro * 16;
      } else if (isBrightDust) {
        r = Math.min(255, r + 26);
        g = Math.min(255, g + 20);
        b = Math.min(255, b + 14);
      }

      const p4 = idx * 4;
      px[p4] = Math.max(0, Math.min(255, Math.round(r)));
      px[p4 + 1] = Math.max(0, Math.min(255, Math.round(g)));
      px[p4 + 2] = Math.max(0, Math.min(255, Math.round(b)));
      px[p4 + 3] = 255;

      // Roughness: loose powdery dust is ultra-matte (~0.96), exposed basalt grit slightly less (~0.78)
      const rough = isDarkBasalt
        ? 0.74
        : Math.max(0.76, Math.min(0.98, 0.96 - rippleRidge * 0.08 - (grit - 0.5) * 0.1));
      const rByte = Math.round(rough * 255);
      roughnessData[p4] = rByte;
      roughnessData[p4 + 1] = rByte;
      roughnessData[p4 + 2] = rByte;
      roughnessData[p4 + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  cachedMarsPixelAssets = { albedoCanvas: c, heightField, roughnessData, size };
  return cachedMarsPixelAssets;
}

function createMarsNormalTexture(): THREE.DataTexture {
  const assets = getMarsPixelAssets();
  return buildNormalDataTextureFromHeight(assets.heightField, assets.size, 3.8);
}

function createMarsRoughnessTexture(): THREE.DataTexture {
  const assets = getMarsPixelAssets();
  const tex = new THREE.DataTexture(assets.roughnessData, assets.size, assets.size, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

interface RockPixelAssets {
  albedoCanvas: HTMLCanvasElement;
  heightField: Float32Array;
  size: number;
}

let cachedRockPixelAssets: RockPixelAssets | null = null;

function getRockPixelAssets(): RockPixelAssets {
  if (cachedRockPixelAssets) return cachedRockPixelAssets;
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const px = img.data;
  const heightField = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;

      // Stratified sedimentary banding + angular fracture fissures + vesicular basalt pits
      const warp = tileFbm(u, v, 4, 3, 55) * 0.16;
      const strata = 0.5 + 0.5 * Math.sin((v * 10.0 + warp * 6.0) * Math.PI * 2);
      const sharpFissure = Math.abs(tileFbm(u, v, 8, 4, 211) - 0.5);
      const fracture = sharpFissure < 0.04 ? 1.0 - sharpFissure / 0.04 : 0.0;
      const pores = tileValueNoise(u, v, 72, 601);
      const micro = tileValueNoise(u, v, 192, 733);

      const h = Math.max(
        0,
        Math.min(1, 0.35 * strata + 0.35 * pores + 0.18 * micro + 0.12 * (1.0 - fracture) - fracture * 0.25)
      );
      heightField[idx] = h;

      // Dark Martian basalt with dusty ochre mineral veins & rust crevices
      let r = 74 + strata * 34 + pores * 22 + (micro - 0.5) * 18;
      let g = 58 + strata * 22 + pores * 16 + (micro - 0.5) * 14;
      let b = 50 + strata * 15 + pores * 12 + (micro - 0.5) * 11;

      if (fracture > 0) {
        // Iron-oxide dust settled in rock fissures
        r = r * (1 - fracture * 0.45) + 158 * (fracture * 0.45);
        g = g * (1 - fracture * 0.45) + 92 * (fracture * 0.45);
        b = b * (1 - fracture * 0.45) + 56 * (fracture * 0.45);
      }

      const p4 = idx * 4;
      px[p4] = Math.max(0, Math.min(255, Math.round(r)));
      px[p4 + 1] = Math.max(0, Math.min(255, Math.round(g)));
      px[p4 + 2] = Math.max(0, Math.min(255, Math.round(b)));
      px[p4 + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  cachedRockPixelAssets = { albedoCanvas: c, heightField, size };
  return cachedRockPixelAssets;
}

function createRockAlbedoTexture(): THREE.CanvasTexture {
  return wrapCanvasTexture(getRockPixelAssets().albedoCanvas, { repeat: true, srgb: true });
}

function createRockNormalTexture(): THREE.DataTexture {
  const assets = getRockPixelAssets();
  return buildNormalDataTextureFromHeight(assets.heightField, assets.size, 4.4);
}

interface ConcretePixelAssets {
  albedoCanvas: HTMLCanvasElement;
  heightField: Float32Array;
  size: number;
}

let cachedConcretePixelAssets: ConcretePixelAssets | null = null;

function getConcretePixelAssets(): ConcretePixelAssets {
  if (cachedConcretePixelAssets) return cachedConcretePixelAssets;
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const px = img.data;
  const heightField = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const n1 = tileFbm(u, v, 6, 4, 881);
      const grit = tileValueNoise(u, v, 128, 919);

      // Crisp expansion joint grid (4x4 slabs)
      const gx = (u * 4) % 1;
      const gy = (v * 4) % 1;
      const seam = gx < 0.018 || gx > 0.982 || gy < 0.018 || gy > 0.982 ? 1.0 : 0.0;

      const h = Math.max(0, Math.min(1, 0.55 * n1 + 0.35 * grit - seam * 0.42));
      heightField[idx] = h;

      let val = 112 + n1 * 34 + (grit - 0.5) * 26;
      if (seam > 0) val *= 0.62;
      const p4 = idx * 4;
      px[p4] = Math.max(0, Math.min(255, Math.round(val)));
      px[p4 + 1] = Math.max(0, Math.min(255, Math.round(val * 0.94)));
      px[p4 + 2] = Math.max(0, Math.min(255, Math.round(val * 0.9)));
      px[p4 + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  cachedConcretePixelAssets = { albedoCanvas: c, heightField, size };
  return cachedConcretePixelAssets;
}

function createConcretePadTexture(): THREE.CanvasTexture {
  return wrapCanvasTexture(getConcretePixelAssets().albedoCanvas, { repeat: true, srgb: true });
}

function createConcretePadNormalTexture(): THREE.DataTexture {
  const assets = getConcretePixelAssets();
  return buildNormalDataTextureFromHeight(assets.heightField, assets.size, 3.2);
}

function createHullNormalTexture(): THREE.DataTexture {
  const size = 512;
  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const py = y % 64;
    for (let x = 0; x < size; x++) {
      const px = x % 128;
      let val = 0.65;
      // Panel seam groove
      if (px < 2 || px > 125 || py < 2 || py > 61) val = 0.25;
      // Micro-bevel edge
      else if (px < 5 || px > 122 || py < 5 || py > 58) val = 0.82;
      // Flush rivets at x = 7, 64, 120 and y = 6, 57
      for (const rx of [7, 64, 120]) {
        for (const ry of [6, 57]) {
          if ((px - rx) * (px - rx) + (py - ry) * (py - ry) <= 3) {
            val = 0.95;
          }
        }
      }
      h[y * size + x] = val;
    }
  }
  return buildNormalDataTextureFromHeight(h, size, 2.4);
}

interface MoonPixelAssets {
  albedoCanvas: HTMLCanvasElement;
  heightField: Float32Array;
  roughnessData: Uint8Array;
  size: number;
}

let cachedMoonPixelAssets: MoonPixelAssets | null = null;

function getMoonPixelAssets(): MoonPixelAssets {
  if (cachedMoonPixelAssets) return cachedMoonPixelAssets;
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const px = img.data;
  const heightField = new Float32Array(size * size);
  const roughnessData = new Uint8Array(size * size * 4);
  const craterDelta = new Float32Array(size * size);
  const ejectaMask = new Float32Array(size * size);

  // Stamp 48 deterministic tile-wrapped micro-impact craters into the regolith heightfield
  for (let cr = 0; cr < 48; cr++) {
    const cx = ((cr * 197 + 31) % size);
    const cy = ((cr * 313 + 79) % size);
    const r = 4 + (cr % 5) * 4 + (cr % 11 === 0 ? 9 : 0);
    const depth = 0.18 + (cr % 4) * 0.06;
    const outer = Math.ceil(r * 1.45);
    for (let dy = -outer; dy <= outer; dy++) {
      const py = ((cy + dy) % size + size) % size;
      for (let dx = -outer; dx <= outer; dx++) {
        const pxCoord = ((cx + dx) % size + size) % size;
        const d = Math.hypot(dx, dy);
        const t = d / r;
        if (t > 1.45) continue;
        const idx = py * size + pxCoord;
        if (t < 1.0) {
          craterDelta[idx] -= (1.0 - t * t) * depth;
        }
        const rim = Math.exp(-Math.pow((t - 1.0) / 0.22, 2)) * depth * 0.45;
        craterDelta[idx] += rim;
        ejectaMask[idx] = Math.min(1, ejectaMask[idx] + rim * 2.2);
      }
    }
  }

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;

      const macro = tileFbm(u, v, 4, 4, 1972);
      const mid = tileFbm(u, v, 9, 3, 89);
      const grit = tileValueNoise(u, v, 36, 241);

      let h =
        0.36 +
        macro * 0.28 +
        mid * 0.16 +
        grit * 0.06 +
        craterDelta[idx];
      h = Math.max(0, Math.min(1, h));
      heightField[idx] = h;

      // Soft, dusty charcoal-slate lunar regolith palette (smooth & slightly diffused)
      let lum =
        54 +
        macro * 22 +
        mid * 13 +
        (grit - 0.5) * 10 +
        ejectaMask[idx] * 14 +
        craterDelta[idx] * 26;
      lum = Math.max(18, Math.min(136, Math.round(lum)));

      const p4 = idx * 4;
      px[p4] = lum;
      px[p4 + 1] = lum;
      px[p4 + 2] = Math.min(140, lum + 2);
      px[p4 + 3] = 255;

      const rough = Math.max(0.88, Math.min(0.99, 0.97 - (grit - 0.5) * 0.05));
      const rByte = Math.round(rough * 255);
      roughnessData[p4] = rByte;
      roughnessData[p4 + 1] = rByte;
      roughnessData[p4 + 2] = rByte;
      roughnessData[p4 + 3] = 255;
    }
  }

  // Periodic 2-pass separable box blur on heightField for soft powdery crater edges
  const tempH = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const row = y * size;
    for (let x = 0; x < size; x++) {
      let sum = 0;
      for (let k = -2; k <= 2; k++) {
        sum += heightField[row + ((x + k + size) % size)];
      }
      tempH[row + x] = sum / 5;
    }
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sum = 0;
      for (let k = -2; k <= 2; k++) {
        sum += tempH[((y + k + size) % size) * size + x];
      }
      heightField[y * size + x] = sum / 5;
    }
  }

  const rawCanvas = document.createElement('canvas');
  rawCanvas.width = size;
  rawCanvas.height = size;
  rawCanvas.getContext('2d')!.putImageData(img, 0, 0);

  // Seamless 3x3 wrapped Gaussian blur on albedo so Moon surface reads softly out-of-focus
  ctx.save();
  ctx.filter = 'blur(3.2px)';
  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      ctx.drawImage(rawCanvas, ox * size, oy * size);
    }
  }
  ctx.restore();

  cachedMoonPixelAssets = { albedoCanvas: c, heightField, roughnessData, size };
  return cachedMoonPixelAssets;
}

function createMoonNormalTexture(): THREE.DataTexture {
  const assets = getMoonPixelAssets();
  return buildNormalDataTextureFromHeight(assets.heightField, assets.size, 1.35);
}

function createMoonRoughnessTexture(): THREE.DataTexture {
  const assets = getMoonPixelAssets();
  const tex = new THREE.DataTexture(assets.roughnessData, assets.size, assets.size, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export function createSurfaceRegolithTexture(kind: 'moon' | 'mars'): THREE.CanvasTexture {
  if (kind === 'mars') {
    return wrapCanvasTexture(getMarsPixelAssets().albedoCanvas, { repeat: true, srgb: true });
  }
  return wrapCanvasTexture(getMoonPixelAssets().albedoCanvas, { repeat: true, srgb: true });
}

export function createSurfaceBumpTexture(): THREE.CanvasTexture {
  const canvas = getCachedCanvas('bump_hd', () => {
    const size = 512;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(size, size);
    const px = img.data;
    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const n = tileFbm(u, v, 10, 4, 151);
        const grit = tileValueNoise(u, v, 128, 307);
        const val = Math.max(0, Math.min(255, Math.round((n * 0.65 + grit * 0.35) * 255)));
        const idx = (y * size + x) * 4;
        px[idx] = val;
        px[idx + 1] = val;
        px[idx + 2] = val;
        px[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return c;
  });
  return wrapCanvasTexture(canvas, { repeat: true, srgb: false });
}

export function createStarSpriteTexture(): THREE.CanvasTexture {
  const canvas = getCachedCanvas('star_sprite_hd', () => {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
    grad.addColorStop(0.18, 'rgba(240, 249, 255, 0.92)');
    grad.addColorStop(0.45, 'rgba(186, 230, 253, 0.26)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
    return c;
  });
  return wrapCanvasTexture(canvas, { srgb: true });
}

export function createEarthTexture(): THREE.CanvasTexture {
  const canvas = getCachedCanvas('earth_hd_v2', () => {
    const w = 512;
    const h = 256;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(w, h);
    const px = img.data;

    for (let y = 0; y < h; y++) {
      const v = y / h;
      const lat = (v - 0.5) * Math.PI; // -pi/2 .. +pi/2
      const absLat = Math.abs(v - 0.5) * 2.0; // 0 equator .. 1 poles
      for (let x = 0; x < w; x++) {
        const u = x / w;

        // Multi-scale fractal continents + coastal detail
        const warpU = u + (tileFbm(u, v, 3, 3, 101) - 0.5) * 0.16;
        const warpV = v + (tileFbm(u, v, 3, 3, 211) - 0.5) * 0.14;
        const cont = tileFbm(warpU, warpV, 2, 5, 42);
        const detail = tileFbm(u, v, 8, 4, 313);
        const elevation = cont * 0.78 + detail * 0.22;

        const polarIce = absLat + (detail - 0.5) * 0.16 > 0.84;
        const seaLevel = 0.525;
        let r = 10;
        let g = 42;
        let b = 92;

        if (polarIce) {
          r = 218;
          g = 228;
          b = 238;
        } else if (elevation > seaLevel) {
          const landH = (elevation - seaLevel) / (1 - seaLevel);
          const arid = Math.max(0, Math.min(1, 1.0 - Math.abs(absLat - 0.28) * 3.2)) * tileFbm(u, v, 4, 3, 509);
          const mountain = Math.max(0, Math.min(1, (landH - 0.42) * 2.4));

          // Forest green -> arid ochre desert -> alpine brown/grey
          r = 44 + arid * 108 + mountain * 58 + (detail - 0.5) * 22;
          g = 78 + arid * 56 + mountain * 44 + (detail - 0.5) * 18;
          b = 46 + arid * 28 + mountain * 42 + (detail - 0.5) * 14;
          if (landH > 0.74) {
            r = 186;
            g = 194;
            b = 202;
          }
        } else {
          // Deep abyssal blue -> turquoise continental shelf
          const shelf = Math.max(0, Math.min(1, (elevation - (seaLevel - 0.08)) / 0.08));
          const oceanVar = (detail - 0.5) * 10;
          r = 9 + shelf * 18 + oceanVar * 0.4;
          g = 36 + shelf * 58 + oceanVar * 0.8;
          b = 88 + shelf * 64 + oceanVar;
        }

        const idx = (y * w + x) * 4;
        px[idx] = Math.max(0, Math.min(255, Math.round(r * Math.cos(lat * 0.12))));
        px[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
        px[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
        px[idx + 3] = 255;
      }
    }

    ctx.putImageData(img, 0, 0);
    return c;
  });
  return wrapCanvasTexture(canvas, { repeat: true, srgb: true });
}

export function createEarthCloudsTexture(): THREE.CanvasTexture {
  const canvas = getCachedCanvas('earth_clouds_hd_v2', () => {
    const w = 512;
    const h = 256;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(w, h);
    const px = img.data;

    for (let y = 0; y < h; y++) {
      const v = y / h;
      for (let x = 0; x < w; x++) {
        const u = x / w;
        // Domain-warped cyclonic trade-wind cloud streaks
        const swirl = tileFbm(u, v, 3, 3, 701) - 0.5;
        const wisp = tileFbm(u + swirl * 0.24, v + swirl * 0.12, 6, 4, 823);
        const fine = tileFbm(u * 1.5 - swirl * 0.1, v, 14, 3, 947);
        const density = Math.max(0, Math.min(1, (wisp * 0.72 + fine * 0.28 - 0.46) * 2.45));
        const alpha = Math.round(Math.pow(density, 1.25) * 238);

        const idx = (y * w + x) * 4;
        px[idx] = 244;
        px[idx + 1] = 248;
        px[idx + 2] = 252;
        px[idx + 3] = alpha;
      }
    }

    ctx.putImageData(img, 0, 0);
    return c;
  });
  return wrapCanvasTexture(canvas, { repeat: true, srgb: true });
}

export function createPhasedArrayTexture(): THREE.CanvasTexture {
  const canvas = getCachedCanvas('phased_array_hd', () => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 512, 512);

    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2;
    for (let y = 16; y < 496; y += 32) {
      for (let x = 16; x < 496; x += 32) {
        ctx.fillStyle = (x + y) % 64 === 0 ? '#1e293b' : '#162238';
        ctx.fillRect(x + 2, y + 2, 28, 28);
        ctx.strokeRect(x + 2, y + 2, 28, 28);
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(x + 16, y + 16, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, 504, 504);
    return c;
  });
  return wrapCanvasTexture(canvas, { srgb: true });
}

let cachedMarsBackdropImg: HTMLImageElement | null = null;
let marsBackdropLoading = false;
const marsBackdropWaiters = new Set<() => void>();

function createMarsBackdropCanvasTexture(onAssetLoaded?: () => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#a47d60');
  grad.addColorStop(0.55, '#d6b08a');
  grad.addColorStop(0.75, '#b6734d');
  grad.addColorStop(1, '#8c492b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.MirroredRepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;

  const applyLoadedImage = (img: HTMLImageElement, shouldNotify: boolean) => {
    const targetW = Math.min(2048, img.naturalWidth || 1024);
    const targetH = Math.min(1152, img.naturalHeight || 576);
    c.width = targetW;
    c.height = targetH;
    const drawCtx = c.getContext('2d');
    if (drawCtx) {
      drawCtx.drawImage(img, 0, 0, targetW, targetH);
    }
    tex.needsUpdate = true;
    if (shouldNotify) {
      onAssetLoaded?.();
    }
  };

  if (cachedMarsBackdropImg && cachedMarsBackdropImg.complete && cachedMarsBackdropImg.naturalWidth > 0) {
    applyLoadedImage(cachedMarsBackdropImg, false);
  } else {
    const notify = () => {
      if (cachedMarsBackdropImg) {
        applyLoadedImage(cachedMarsBackdropImg, true);
      }
    };
    marsBackdropWaiters.add(notify);
    if (!marsBackdropLoading && typeof Image !== 'undefined') {
      marsBackdropLoading = true;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        cachedMarsBackdropImg = img;
        marsBackdropWaiters.forEach((cb) => cb());
        marsBackdropWaiters.clear();
      };
      img.onerror = () => {
        marsBackdropWaiters.clear();
      };
      img.src = '/assets/aistudio/image_40678f82.png';
    }
  }

  return tex;
}

export function createSceneTexturePack(onAssetLoaded?: () => void): SceneTexturePack {
  return {
    hullTex: createHullPlatingTexture(),
    hullNormalTex: createHullNormalTexture(),
    linerTex: createAcousticLinerTexture(),
    floorTex: createDeckFloorTexture(),
    solarTex: createSolarTexture(),
    phasedArrayTex: createPhasedArrayTexture(),
    medTex: createMedicalCrossTexture(),
    workScreenTex: createTelemetryScreenTexture('work'),
    ecgScreenTex: createTelemetryScreenTexture('ecg'),
    bathTileTex: createBathTileTexture(),
    earthTex: createEarthTexture(),
    earthCloudsTex: createEarthCloudsTexture(),
    starSpriteTex: createStarSpriteTexture(),
    moonTex: createSurfaceRegolithTexture('moon'),
    moonNormalTex: createMoonNormalTexture(),
    moonRoughnessTex: createMoonRoughnessTexture(),
    marsTex: createSurfaceRegolithTexture('mars'),
    marsNormalTex: createMarsNormalTexture(),
    marsRoughnessTex: createMarsRoughnessTexture(),
    rockTex: createRockAlbedoTexture(),
    rockNormalTex: createRockNormalTexture(),
    concreteTex: createConcretePadTexture(),
    concreteNormalTex: createConcretePadNormalTexture(),
    marsBackdropTex: createMarsBackdropCanvasTexture(onAssetLoaded),
    bumpTex: createSurfaceBumpTexture(),
  };
}

function addRichStarfield(
  envRoot: THREE.Group,
  textures: SceneTexturePack,
  opts: { hemisphereOnly?: boolean; density?: number; brightness?: number; minRadius?: number } = {}
) {
  const hemisphereOnly = opts.hemisphereOnly ?? false;
  const starCount = opts.density ?? 1250;
  const brightness = opts.brightness ?? 1.0;
  const minRadius = opts.minRadius ?? 108;
  const radiusScale = minRadius / 108;

  // Fine background stars + brighter hero stars
  const starPos = new Float32Array(starCount * 3);
  const starCol = new Float32Array(starCount * 3);
  const heroCount = Math.floor(starCount * 0.16);
  const heroPos = new Float32Array(heroCount * 3);
  const heroCol = new Float32Array(heroCount * 3);
  const c = new THREE.Color();

  for (let i = 0; i < starCount; i++) {
    const r = minRadius + (i % 52) * radiusScale;
    const theta = (i * 137.508 * Math.PI) / 180;
    const phi = hemisphereOnly
      ? Math.acos(1 - ((i + 0.5) / starCount) * 0.9)
      : Math.acos(1 - 2 * ((i + 0.5) / starCount));
    const px = r * Math.sin(phi) * Math.cos(theta);
    const py = hemisphereOnly ? Math.abs(r * Math.cos(phi)) + 6 : r * Math.cos(phi);
    const pz = r * Math.sin(phi) * Math.sin(theta);
    starPos[i * 3] = px;
    starPos[i * 3 + 1] = py;
    starPos[i * 3 + 2] = pz;

    if (i % 6 === 0) c.setHex(0x93c5fd);
    else if (i % 9 === 0) c.setHex(0xfde68a);
    else if (i % 13 === 0) c.setHex(0xfdba74);
    else c.setHex(0xf8fafc);
    starCol[i * 3] = c.r;
    starCol[i * 3 + 1] = c.g;
    starCol[i * 3 + 2] = c.b;

    if (i < heroCount) {
      heroPos[i * 3] = px * 0.96;
      heroPos[i * 3 + 1] = py * 0.96;
      heroPos[i * 3 + 2] = pz * 0.96;
      heroCol[i * 3] = c.r;
      heroCol[i * 3 + 1] = c.g;
      heroCol[i * 3 + 2] = c.b;
    }
  }

  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute('color', new THREE.BufferAttribute(starCol, 3));
  envRoot.add(
    new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({
        map: textures.starSpriteTex,
        size: 1.05 * radiusScale,
        vertexColors: true,
        sizeAttenuation: true,
        transparent: true,
        opacity: 0.85 * brightness,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    )
  );

  const heroGeo = new THREE.BufferGeometry();
  heroGeo.setAttribute('position', new THREE.BufferAttribute(heroPos, 3));
  heroGeo.setAttribute('color', new THREE.BufferAttribute(heroCol, 3));
  envRoot.add(
    new THREE.Points(
      heroGeo,
      new THREE.PointsMaterial({
        map: textures.starSpriteTex,
        size: 1.65 * radiusScale,
        vertexColors: true,
        sizeAttenuation: true,
        transparent: true,
        opacity: 0.68 * brightness,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    )
  );

  // Subtle diagonal Milky Way galactic band across the sky dome
  const bandCount = 340;
  const bandPos = new Float32Array(bandCount * 3);
  const bandCol = new Float32Array(bandCount * 3);
  for (let i = 0; i < bandCount; i++) {
    const a = (i / bandCount) * Math.PI * 2;
    const spread = (((i * 73) % 100) / 100 - 0.5) * 28 * radiusScale;
    const r = 135 * radiusScale;
    const x = Math.cos(a) * r;
    const yRaw = Math.sin(a) * r * 0.48 + spread;
    const y = hemisphereOnly ? Math.abs(yRaw) + 8 : yRaw;
    const z = Math.sin(a) * r * 0.88;
    bandPos[i * 3] = x;
    bandPos[i * 3 + 1] = y;
    bandPos[i * 3 + 2] = z;
    if (i % 2 === 0) c.setHex(0x60a5fa);
    else c.setHex(0xa78bfa);
    bandCol[i * 3] = c.r;
    bandCol[i * 3 + 1] = c.g;
    bandCol[i * 3 + 2] = c.b;
  }
  const bandGeo = new THREE.BufferGeometry();
  bandGeo.setAttribute('position', new THREE.BufferAttribute(bandPos, 3));
  bandGeo.setAttribute('color', new THREE.BufferAttribute(bandCol, 3));
  envRoot.add(
    new THREE.Points(
      bandGeo,
      new THREE.PointsMaterial({
        map: textures.starSpriteTex,
        size: 5.4 * radiusScale,
        vertexColors: true,
        sizeAttenuation: true,
        transparent: true,
        opacity: 0.055 * brightness,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    )
  );
}

function createAtmosphereShaderMat(
  limbHex: number,
  power = 3.2,
  intensity = 0.72,
  sunDir?: THREE.Vector3
) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(limbHex) },
      uPower: { value: power },
      uIntensity: { value: intensity },
      uSunDir: { value: sunDir ? sunDir.clone().normalize() : new THREE.Vector3(0, 1, 0) },
      uUseSunMask: { value: sunDir ? 1.0 : 0.0 },
    },
    vertexShader: `
      varying vec3 vNormalWorld;
      varying vec3 vViewDir;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uPower;
      uniform float uIntensity;
      uniform vec3 uSunDir;
      uniform float uUseSunMask;
      varying vec3 vNormalWorld;
      varying vec3 vViewDir;
      void main() {
        vec3 n = normalize(vNormalWorld);
        float rim = pow(clamp(1.0 - max(0.0, dot(n, normalize(vViewDir))), 0.0, 1.0), uPower);
        float sunMask = mix(1.0, smoothstep(-0.18, 0.38, dot(n, uSunDir)), uUseSunMask);
        gl_FragColor = vec4(uColor, rim * uIntensity * sunMask);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    blending: THREE.AdditiveBlending,
  });
}

function createSkyDomeShader(topHex: number, midHex: number, horizonHex: number) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTop: { value: new THREE.Color(topHex) },
      uMid: { value: new THREE.Color(midHex) },
      uHorizon: { value: new THREE.Color(horizonHex) },
    },
    vertexShader: `
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uTop;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      varying vec3 vLocalPos;
      void main() {
        float h = normalize(vLocalPos).y;
        float t1 = smoothstep(-0.08, 0.24, h);
        float t2 = smoothstep(0.18, 0.78, h);
        vec3 col = mix(uHorizon, uMid, t1);
        col = mix(col, uTop, t2);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
  });
}

/**
 * Dedicated 3D Orbital Backdrop Scene (deep cosmos dome + multi-scale starfield,
 * kept free of distracting foreground/background planets behind the station silhouette).
 */
export function buildOrbitalBackdropScene(
  bgRoot: THREE.Group,
  textures: SceneTexturePack
): void {
  const skyDome = new THREE.Mesh(
    new THREE.SphereGeometry(220, 32, 24),
    createSkyDomeShader(0x010308, 0x030712, 0x050b18)
  );
  bgRoot.add(skyDome);

  addRichStarfield(bgRoot, textures, { hemisphereOnly: false, density: 1200, brightness: 0.48 });
}

export function buildOrbitalEnvironment(envRoot: THREE.Group, textures: SceneTexturePack) {
  // Subtle crisp orbital space dust/distant stars (planet itself is rendered in blurred bgScene)
  addRichStarfield(envRoot, textures, { hemisphereOnly: false, density: 380, brightness: 0.32 });
}

const SURFACE_CRATERS = [
  { x: -24, z: 20, r: 8.5, depth: 1.45 },
  { x: 28, z: -22, r: 7.4, depth: 1.25 },
  { x: -34, z: 18, r: 9.2, depth: 1.65 },
  { x: 26, z: 25, r: 6.5, depth: 1.1 },
  { x: 2, z: -38, r: 10.5, depth: 1.8 },
  { x: -46, z: -2, r: 12.0, depth: 2.1 },
  { x: 42, z: 8, r: 9.0, depth: 1.55 },
  { x: -16, z: 38, r: 6.2, depth: 1.0 },
  { x: 48, z: -34, r: 11.5, depth: 1.9 },
];

const MOON_EXTRA_CRATERS = [
  { x: -32, z: 10, r: 12.2, depth: 3.35 },
  { x: 24, z: -10, r: 8.2, depth: 2.0 },
  { x: -6, z: -31, r: 9.8, depth: 2.45 },
  { x: 32, z: 16, r: 8.6, depth: 2.1 },
  { x: -12, z: 24, r: 5.4, depth: 1.35 },
  { x: 16, z: -28, r: 6.8, depth: 1.65 },
];

export function surfaceHeightAt(
  x: number,
  z: number,
  env: Exclude<EnvironmentType, 'orbit'>
): number {
  const distFromCenter = Math.hypot(x, z);
  const mainPadBlend = THREE.MathUtils.smoothstep(distFromCenter, 12.2, 21.5);
  const spaceportDist = Math.hypot(x + 20.5, z + 17.5);
  const spaceportBlend = THREE.MathUtils.smoothstep(spaceportDist, 5.8, 12.5);
  const solarDist = Math.hypot(x + 14.0, z + 8.8);
  const solarBlend = env === 'moon' ? THREE.MathUtils.smoothstep(solarDist, 6.2, 11.0) : 1.0;
  const flatBlend = mainPadBlend * spaceportBlend * solarBlend;

  let y =
    Math.sin(x * 0.085) * Math.cos(z * 0.082) * 0.92 +
    Math.cos(x * 0.21 - z * 0.19) * 0.28 +
    (env === 'mars'
      ? Math.sin(x * 0.36 + z * 0.14) * 0.24 +
        Math.cos(x * 0.68 - z * 0.52) * 0.08 +
        Math.sin(x * 0.045 - z * 0.052) * 1.45
      : Math.sin(x * 0.048 + z * 0.055) * 1.15 +
        Math.cos(x * 0.42 - z * 0.31) * 0.18) +
    Math.max(0, distFromCenter - 46) * (env === 'mars' ? 0.055 : 0.045);

  const craters = env === 'moon' ? [...SURFACE_CRATERS, ...MOON_EXTRA_CRATERS] : SURFACE_CRATERS;
  for (const cr of craters) {
    const d = Math.hypot(x - cr.x, z - cr.z);
    if (d < cr.r * 1.4) {
      const t = d / cr.r;
      if (t < 1.0) y -= (1 - t * t) * cr.depth;
      const rim = Math.exp(-Math.pow((t - 1.0) / 0.2, 2)) * cr.depth * 0.32;
      y += rim;
    }
  }

  return -2.55 + y * flatBlend;
}

interface OutpostSharedMats {
  alloyMat: THREE.MeshStandardMaterial;
  whiteCeramicMat: THREE.MeshStandardMaterial;
  darkMetal: THREE.MeshStandardMaterial;
  tireRubberMat: THREE.MeshStandardMaterial;
  goldFoil: THREE.MeshStandardMaterial;
  solarMat: THREE.MeshStandardMaterial;
  dishMat: THREE.MeshStandardMaterial;
  phasedMat: THREE.MeshStandardMaterial;
  glassMat: THREE.MeshPhysicalMaterial;
  hazardMat: THREE.MeshStandardMaterial;
  amberEmissive: THREE.MeshStandardMaterial;
  cyanEmissive: THREE.MeshStandardMaterial;
  lampEmissive: THREE.MeshStandardMaterial;
  ceramicInsulatorMat: THREE.MeshStandardMaterial;
  cableMat: THREE.MeshStandardMaterial;
  concreteMat: THREE.MeshStandardMaterial;
}

function createOutpostSharedMats(
  textures: SceneTexturePack,
  env: Exclude<EnvironmentType, 'orbit'>
): OutpostSharedMats {
  textures.concreteTex.repeat.set(3, 3);
  textures.concreteNormalTex.repeat.set(3, 3);
  textures.hullNormalTex.repeat.set(2, 2);

  return {
    alloyMat: new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      normalMap: textures.hullNormalTex,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.34,
      metalness: 0.84,
    }),
    whiteCeramicMat: new THREE.MeshStandardMaterial({
      map: textures.hullTex,
      normalMap: textures.hullNormalTex,
      normalScale: new THREE.Vector2(0.7, 0.7),
      color: env === 'mars' ? 0xe7dfd6 : 0xe9eef4,
      roughness: 0.56,
      metalness: 0.16,
    }),
    darkMetal: new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      normalMap: textures.hullNormalTex,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughness: 0.44,
      metalness: 0.8,
    }),
    tireRubberMat: new THREE.MeshStandardMaterial({
      map: env === 'mars' ? textures.rockTex : null,
      normalMap: textures.rockNormalTex,
      normalScale: new THREE.Vector2(0.55, 0.55),
      color: env === 'mars' ? 0x4b3830 : 0x1e242c,
      roughness: 0.9,
      metalness: 0.08,
    }),
    goldFoil: new THREE.MeshStandardMaterial({
      color: 0xe69516,
      normalMap: textures.bumpTex,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.24,
      metalness: 0.92,
    }),
    solarMat: new THREE.MeshStandardMaterial({
      map: textures.solarTex,
      roughness: 0.18,
      metalness: 0.78,
    }),
    dishMat: new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.32,
      metalness: 0.25,
      side: THREE.DoubleSide,
    }),
    phasedMat: new THREE.MeshStandardMaterial({
      map: textures.phasedArrayTex,
      roughness: 0.24,
      metalness: 0.72,
    }),
    glassMat: new THREE.MeshPhysicalMaterial({
      color: 0x0b1a2d,
      emissive: 0x09243d,
      emissiveIntensity: 0.35,
      roughness: 0.1,
      metalness: 0.15,
      clearcoat: 0.85,
      clearcoatRoughness: 0.1,
    }),
    hazardMat: new THREE.MeshStandardMaterial({
      color: 0xd97706,
      roughness: 0.48,
      metalness: 0.3,
    }),
    amberEmissive: new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.0,
      roughness: 0.25,
    }),
    cyanEmissive: new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.85,
      roughness: 0.2,
    }),
    lampEmissive: new THREE.MeshStandardMaterial({
      color: 0xfffbeb,
      emissive: 0xffe4b5,
      emissiveIntensity: 0.8,
      roughness: 0.15,
    }),
    ceramicInsulatorMat: new THREE.MeshStandardMaterial({
      color: 0x93c5fd,
      roughness: 0.25,
      metalness: 0.1,
    }),
    cableMat: new THREE.MeshStandardMaterial({
      color: 0x111827,
      roughness: 0.65,
      metalness: 0.35,
    }),
    concreteMat: new THREE.MeshStandardMaterial({
      map: textures.concreteTex,
      normalMap: textures.concreteNormalTex,
      normalScale: new THREE.Vector2(0.85, 0.85),
      color: env === 'mars' ? 0x4d3a30 : 0x4b5563,
      roughness: 0.92,
      metalness: 0.06,
      envMapIntensity: env === 'mars' ? 0.22 : 0.45,
    }),
  };
}

/**
 * Realistic composite off-road wheel (wide tread cylinder + 10 tread cleats + recessed hub + lug collar)
 */
function buildOffroadWheel(
  radius: number,
  width: number,
  mats: OutpostSharedMats
): THREE.Group {
  const wg = new THREE.Group();
  const tire = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, width, 20),
    mats.tireRubberMat
  );
  tire.rotation.x = Math.PI / 2;
  tire.castShadow = true;
  wg.add(tire);

  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.56, radius * 0.56, width + 0.03, 14),
    mats.alloyMat
  );
  hub.rotation.x = Math.PI / 2;
  wg.add(hub);

  const axleCap = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.24, radius * 0.28, width + 0.06, 10),
    mats.goldFoil
  );
  axleCap.rotation.x = Math.PI / 2;
  wg.add(axleCap);

  const cleatGeo = new THREE.BoxGeometry(0.06, 0.04, width * 0.96);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const cleat = new THREE.Mesh(cleatGeo, mats.darkMetal);
    cleat.position.set(Math.cos(a) * radius, Math.sin(a) * radius, 0);
    cleat.rotation.z = a + Math.PI / 2;
    wg.add(cleat);
  }
  return wg;
}

/**
 * Realistic Industrial Electric Utility Pole (footing, flange, tapered mast, rungs,
 * cross-arm, diagonal braces, 3 ceramic insulators, step-down transformer & conduit)
 */
function buildPowerPole(
  mats: OutpostSharedMats,
  x: number,
  z: number,
  env: Exclude<EnvironmentType, 'orbit'>,
  yaw: number
): { group: THREE.Group; insulatorTips: THREE.Vector3[] } {
  const yGround = surfaceHeightAt(x, z, env);
  const g = new THREE.Group();
  g.position.set(x, yGround, z);
  g.rotation.y = yaw;

  const footing = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 0.36, 8), mats.concreteMat);
  footing.position.y = 0.14;
  footing.receiveShadow = true;
  g.add(footing);

  const baseFlange = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.25, 0.12, 12), mats.darkMetal);
  baseFlange.position.y = 0.36;
  g.add(baseFlange);

  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.15, 5.2, 12), mats.alloyMat);
  mast.position.y = 2.95;
  mast.castShadow = true;
  g.add(mast);

  // Structural collar bands + climbing rungs
  for (const ry of [1.4, 2.4, 3.4, 4.4]) {
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.08, 12), mats.darkMetal);
    collar.position.y = ry;
    g.add(collar);
  }
  for (let r = 0; r < 6; r++) {
    const rung = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.028, 0.028), mats.darkMetal);
    rung.position.set(0, 1.8 + r * 0.48, 0.12);
    g.add(rung);
  }

  // Step-down transformer drum + cooling fins + telemetry LED
  const xfmr = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.62, 14), mats.darkMetal);
  xfmr.position.set(0, 3.85, 0.28);
  xfmr.castShadow = true;
  g.add(xfmr);
  const xfmrCap = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.06, 14), mats.alloyMat);
  xfmrCap.position.set(0, 4.18, 0.28);
  g.add(xfmrCap);
  const xfmrLed = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 8), mats.amberEmissive);
  xfmrLed.position.set(0.16, 3.95, 0.45);
  g.add(xfmrLed);

  // Armored conduit pipe along mast
  const conduit = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 3.6, 8), mats.goldFoil);
  conduit.position.set(0.11, 2.0, 0.06);
  g.add(conduit);

  // Steel cross-arm + diagonal brace struts
  const crossArm = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.1, 0.11), mats.darkMetal);
  crossArm.position.set(0, 5.25, 0);
  crossArm.castShadow = true;
  g.add(crossArm);

  for (const side of [-1, 1] as const) {
    const brace = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.72, 0.04), mats.alloyMat);
    brace.position.set(side * 0.45, 4.98, 0);
    brace.rotation.z = side * 0.78;
    g.add(brace);
  }

  // 3 Ribbed ceramic high-voltage insulators
  const localTips: THREE.Vector3[] = [];
  for (const ix of [-0.9, 0, 0.9]) {
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.028, 0.22, 8), mats.darkMetal);
    pin.position.set(ix, 5.4, 0);
    g.add(pin);
    for (let disc = 0; disc < 2; disc++) {
      const bell = new THREE.Mesh(
        new THREE.CylinderGeometry(0.065, 0.08, 0.055, 10),
        mats.ceramicInsulatorMat
      );
      bell.position.set(ix, 5.38 + disc * 0.075, 0);
      g.add(bell);
    }
    localTips.push(new THREE.Vector3(ix, 5.52, 0));
  }

  g.updateMatrixWorld(true);
  const insulatorTips = localTips.map((pt) => pt.clone().applyMatrix4(g.matrixWorld));
  return { group: g, insulatorTips };
}

/**
 * Realistic Aerospace Floodlight Tower ("Light Torch"):
 * 3-leg stabilized outrigger base, battery pack, telescoping steel mast,
 * dual finned LED floodlight heads, protective cages, volumetric beam cones & PointLight
 */
function buildLightTorchTower(
  mats: OutpostSharedMats,
  x: number,
  z: number,
  env: Exclude<EnvironmentType, 'orbit'>,
  lookAtTarget: THREE.Vector3,
  withPointLight: boolean
): THREE.Group {
  const yGround = surfaceHeightAt(x, z, env);
  const g = new THREE.Group();
  g.position.set(x, yGround, z);
  const dx = lookAtTarget.x - x;
  const dz = lookAtTarget.z - z;
  g.rotation.y = Math.atan2(dx, dz);

  // Heavy generator/battery skid base + hazard bumper
  const powerBox = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.48, 0.62), mats.hazardMat);
  powerBox.position.y = 0.34;
  powerBox.castShadow = true;
  g.add(powerBox);

  const batteryLid = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.08, 0.56), mats.darkMetal);
  batteryLid.position.y = 0.6;
  g.add(batteryLid);

  // 3 Outrigger stabilizing legs & leveling footpads
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 6;
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.72), mats.darkMetal);
    leg.position.set(Math.sin(a) * 0.44, 0.14, Math.cos(a) * 0.44);
    leg.rotation.y = a;
    leg.rotation.x = 0.18;
    g.add(leg);
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.05, 10), mats.alloyMat);
    pad.position.set(Math.sin(a) * 0.74, 0.03, Math.cos(a) * 0.74);
    g.add(pad);
  }

  // Dual-stage telescoping mast + locking collar
  const lowerMast = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.08, 2.2, 10), mats.darkMetal);
  lowerMast.position.y = 1.65;
  lowerMast.castShadow = true;
  g.add(lowerMast);

  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.14, 12), mats.hazardMat);
  collar.position.y = 2.7;
  g.add(collar);

  const upperMast = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 1.85, 10), mats.alloyMat);
  upperMast.position.y = 3.55;
  upperMast.castShadow = true;
  g.add(upperMast);

  // Articulated yoke crossbar + dual finned LED floodlight heads + glowing beam cones
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 4.48, 0);
  headPivot.rotation.x = 0.44;
  g.add(headPivot);

  const yokeBar = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.07, 0.08), mats.darkMetal);
  headPivot.add(yokeBar);

  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xffe8bd,
    transparent: true,
    opacity: 0.025,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });

  for (const hx of [-0.28, 0.28]) {
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.24, 0.22), mats.darkMetal);
    housing.position.set(hx, 0.08, 0.06);
    headPivot.add(housing);

    const visorHood = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.03, 0.16), mats.hazardMat);
    visorHood.position.set(hx, 0.2, 0.16);
    headPivot.add(visorHood);

    const lens = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.18, 0.04), mats.lampEmissive);
    lens.position.set(hx, 0.08, 0.17);
    headPivot.add(lens);

    const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 1.35, 4.2, 14, 1, true), beamMat);
    cone.rotation.x = -Math.PI / 2;
    cone.position.set(hx, 0.08, 2.28);
    headPivot.add(cone);
  }

  if (withPointLight) {
    const torchLight = new THREE.PointLight(0xffdfb0, 0.55, 11, 1.6);
    torchLight.position.set(0, 4.15, 0.85);
    g.add(torchLight);
  }

  return g;
}

/**
 * Realistic Dual-Axis Tracking Surface Solar Array
 */
function buildSurfaceSolarArray(
  mats: OutpostSharedMats,
  x: number,
  z: number,
  env: Exclude<EnvironmentType, 'orbit'>,
  yaw: number
): THREE.Group {
  const yGround = surfaceHeightAt(x, z, env);
  const g = new THREE.Group();
  g.position.set(x, yGround, z);
  g.rotation.y = yaw;

  const footing = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.54, 0.34, 8), mats.concreteMat);
  footing.position.y = 0.15;
  footing.receiveShadow = true;
  g.add(footing);

  const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 1.45, 12), mats.darkMetal);
  pedestal.position.y = 1.0;
  pedestal.castShadow = true;
  g.add(pedestal);

  const yawDrive = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.2, 14), mats.goldFoil);
  yawDrive.position.y = 1.72;
  g.add(yawDrive);

  // Hydraulic tilt actuator strut
  const actuator = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.85, 8), mats.alloyMat);
  actuator.position.set(0, 1.45, 0.35);
  actuator.rotation.x = 0.55;
  g.add(actuator);

  // Tilted photovoltaic wing frame + inverter box + dual cell blankets
  const wingPivot = new THREE.Group();
  wingPivot.position.set(0, 1.88, 0);
  wingPivot.rotation.x = 0.46;
  g.add(wingPivot);

  const trussBack = new THREE.Mesh(new THREE.BoxGeometry(3.15, 0.1, 0.24), mats.darkMetal);
  trussBack.position.y = -0.06;
  wingPivot.add(trussBack);

  const inverterBox = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.22, 0.38), mats.alloyMat);
  inverterBox.position.set(0, -0.18, 0);
  wingPivot.add(inverterBox);

  const frame = new THREE.Mesh(new THREE.BoxGeometry(3.26, 0.06, 4.35), mats.alloyMat);
  frame.castShadow = true;
  wingPivot.add(frame);

  for (const pz of [-1.06, 1.06]) {
    const panel = new THREE.Mesh(new THREE.BoxGeometry(3.08, 0.08, 2.02), mats.solarMat);
    panel.position.set(0, 0.015, pz);
    panel.castShadow = true;
    wingPivot.add(panel);
  }

  return g;
}

/**
 * Realistic Crewed Mars Lander / Ascent Space Vehicle on dedicated sintered pad
 */
function buildMarsSpaceVehicle(
  mats: OutpostSharedMats,
  x: number,
  z: number,
  env: Exclude<EnvironmentType, 'orbit'>
): THREE.Group {
  const yGround = surfaceHeightAt(x, z, env);
  const g = new THREE.Group();
  g.position.set(x, yGround, z);
  g.rotation.y = 0.52;

  // Dedicated secondary sintered-regolith launch/landing pad + hazard beacons
  const launchPad = new THREE.Mesh(new THREE.CylinderGeometry(4.8, 5.3, 0.16, 16), mats.concreteMat);
  launchPad.position.y = 0.06;
  launchPad.receiveShadow = true;
  g.add(launchPad);

  const padRing = new THREE.Mesh(new THREE.TorusGeometry(4.2, 0.06, 8, 28), mats.hazardMat);
  padRing.rotation.x = Math.PI / 2;
  padRing.position.y = 0.15;
  g.add(padRing);

  for (let b = 0; b < 6; b++) {
    const a = (b / 6) * Math.PI * 2;
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 8), mats.amberEmissive);
    beacon.position.set(Math.cos(a) * 4.55, 0.22, Math.sin(a) * 4.55);
    g.add(beacon);
  }

  // Vehicle hull sitting on 4 splayed landing legs (deck height ~1.5m above pad)
  const hullLift = 1.42;

  // Conical-ogive ascent & crew cabin (LatheGeometry)
  const cabinPts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(1.48, 0.05),
    new THREE.Vector2(1.54, 0.85),
    new THREE.Vector2(1.38, 1.95),
    new THREE.Vector2(1.02, 3.05),
    new THREE.Vector2(0.58, 3.65),
    new THREE.Vector2(0.0, 3.7),
  ];
  const cabin = new THREE.Mesh(new THREE.LatheGeometry(cabinPts, 28), mats.whiteCeramicMat);
  cabin.position.y = hullLift + 0.82;
  cabin.castShadow = true;
  g.add(cabin);

  // Dark PICA-X heat-shield belly skirt
  const shield = new THREE.Mesh(new THREE.CylinderGeometry(1.56, 1.68, 0.56, 28), mats.darkMetal);
  shield.position.y = hullLift + 0.56;
  shield.castShadow = true;
  g.add(shield);

  // Crinkled gold Kapton MLI aft descent stage
  const serviceBay = new THREE.Mesh(new THREE.CylinderGeometry(1.46, 1.38, 0.72, 24), mats.goldFoil);
  serviceBay.position.y = hullLift + 0.02;
  serviceBay.castShadow = true;
  g.add(serviceBay);

  // Dorsal docking adapter & S-band telemetry whip
  const dockCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.54, 0.28, 20), mats.alloyMat);
  dockCollar.position.y = hullLift + 4.58;
  g.add(dockCollar);
  const topAntenna = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.03, 0.85, 8), mats.alloyMat);
  topAntenna.position.set(0.32, hullLift + 4.85, -0.2);
  g.add(topAntenna);

  // Cockpit panoramic windows with metallic frame & warm amber interior glow
  for (const wx of [-0.42, 0.42]) {
    const winFrame = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.36, 0.14), mats.darkMetal);
    winFrame.position.set(wx, hullLift + 3.2, 1.08);
    winFrame.rotation.x = -0.38;
    winFrame.rotation.y = wx * 0.35;
    g.add(winFrame);

    const winGlass = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.28, 0.16), mats.glassMat);
    winGlass.position.copy(winFrame.position);
    winGlass.rotation.copy(winFrame.rotation);
    g.add(winGlass);
  }

  // Side EVA hatch + boarding ladder down to pad
  const evaHatch = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.05, 0.68), mats.alloyMat);
  evaHatch.position.set(1.42, hullLift + 1.48, 0);
  g.add(evaHatch);
  for (const railZ of [-0.22, 0.22]) {
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 2.3, 8), mats.alloyMat);
    rail.position.set(1.66, 1.15, railZ);
    rail.rotation.z = -0.18;
    g.add(rail);
  }
  for (let r = 0; r < 6; r++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.03, 0.44), mats.hazardMat);
    step.position.set(1.8 - r * 0.06, 0.35 + r * 0.34, 0);
    g.add(step);
  }

  // 4 Quad RCS thruster pods around upper cabin
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const pod = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.34, 0.24), mats.darkMetal);
    pod.position.set(Math.cos(a) * 1.46, hullLift + 2.35, Math.sin(a) * 1.46);
    pod.rotation.y = -a;
    g.add(pod);
  }

  // 3 Gimbaled Rocket Descent Engine Bells
  const bellPts = [
    new THREE.Vector2(0.08, 0.45),
    new THREE.Vector2(0.14, 0.35),
    new THREE.Vector2(0.26, 0.14),
    new THREE.Vector2(0.32, 0.0),
  ];
  const bellGeo = new THREE.LatheGeometry(bellPts, 18);
  for (let e = 0; e < 3; e++) {
    const a = (e / 3) * Math.PI * 2;
    const bell = new THREE.Mesh(bellGeo, mats.darkMetal);
    bell.position.set(Math.cos(a) * 0.52, hullLift - 0.72, Math.sin(a) * 0.52);
    g.add(bell);
  }

  // 4 Splayed articulated landing legs + hydraulic shock struts + titanium footpads
  for (let l = 0; l < 4; l++) {
    const a = (l / 4) * Math.PI * 2 + Math.PI / 4;
    const legGroup = new THREE.Group();
    legGroup.rotation.y = a;

    const upperStrut = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 2.25, 10), mats.alloyMat);
    upperStrut.position.set(1.92, 0.96, 0);
    upperStrut.rotation.z = 0.58;
    upperStrut.castShadow = true;
    legGroup.add(upperStrut);

    const lowerBrace = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 1.55, 8), mats.darkMetal);
    lowerBrace.position.set(1.75, 0.65, 0);
    lowerBrace.rotation.z = 1.05;
    legGroup.add(lowerBrace);

    const damper = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.45, 10), mats.goldFoil);
    damper.position.set(2.15, 0.62, 0);
    damper.rotation.z = 0.58;
    legGroup.add(damper);

    const footpad = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.52, 0.14, 14), mats.darkMetal);
    footpad.position.set(2.55, 0.18, 0);
    legGroup.add(footpad);

    g.add(legGroup);
  }

  return g;
}

/**
 * Realistic Heavy 6x6 Mars Cargo Utility Truck (armored cab, panoramic windshield,
 * roof lightbar, flatbed cargo deck, hydraulic crane arm, canisters & supply crates)
 */
function buildMarsCargoTruck(
  mats: OutpostSharedMats,
  x: number,
  z: number,
  env: Exclude<EnvironmentType, 'orbit'>,
  yaw: number
): THREE.Group {
  const yGround = surfaceHeightAt(x, z, env);
  const g = new THREE.Group();
  g.position.set(x, yGround, z);
  g.rotation.y = yaw;

  // Steel ladder frame chassis + bumpers
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(5.1, 0.28, 1.72), mats.darkMetal);
  chassis.position.y = 0.72;
  chassis.castShadow = true;
  g.add(chassis);

  const bullbar = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.42, 1.88), mats.alloyMat);
  bullbar.position.set(2.62, 0.78, 0);
  g.add(bullbar);

  // Armored forward crew cab + sloped nose + panoramic glass
  const cabBody = new THREE.Mesh(new THREE.BoxGeometry(1.65, 1.18, 1.86), mats.whiteCeramicMat);
  cabBody.position.set(1.72, 1.42, 0);
  cabBody.castShadow = true;
  g.add(cabBody);

  const cabVisor = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.54, 1.64), mats.glassMat);
  cabVisor.position.set(2.52, 1.56, 0);
  cabVisor.rotation.z = 0.18;
  g.add(cabVisor);

  // Dual LED headlights + roof amber hazard lightbar
  for (const hz of [-0.62, 0.62]) {
    const headlamp = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, 0.24), mats.lampEmissive);
    headlamp.position.set(2.58, 1.04, hz);
    g.add(headlamp);
  }
  const lightBar = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 1.2), mats.amberEmissive);
  lightBar.position.set(1.9, 2.08, 0);
  g.add(lightBar);

  // Rear flatbed cargo deck + side guard rails
  const bed = new THREE.Mesh(new THREE.BoxGeometry(3.15, 0.16, 1.98), mats.alloyMat);
  bed.position.set(-0.92, 0.94, 0);
  bed.castShadow = true;
  g.add(bed);

  for (const rz of [-0.94, 0.94]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(3.05, 0.26, 0.08), mats.hazardMat);
    rail.position.set(-0.92, 1.14, rz);
    g.add(rail);
  }

  // Hydraulic cargo crane arm + pressurized supply canisters & equipment crates
  const cranePost = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 1.1, 10), mats.hazardMat);
  cranePost.position.set(0.35, 1.48, -0.72);
  g.add(cranePost);
  const craneBoom = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.14, 0.14), mats.hazardMat);
  craneBoom.position.set(-0.25, 2.02, -0.72);
  craneBoom.rotation.z = 0.22;
  g.add(craneBoom);

  for (const cz of [-0.36, 0.36]) {
    const canister = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 1.45, 14), mats.goldFoil);
    canister.rotation.z = Math.PI / 2;
    canister.position.set(-0.55, 1.32, cz);
    canister.castShadow = true;
    g.add(canister);
  }
  const crate = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.72, 1.38), mats.darkMetal);
  crate.position.set(-1.82, 1.38, 0);
  crate.castShadow = true;
  g.add(crate);

  // 6 Wide off-road wheels + axle suspension bogies
  for (const wx of [-1.75, -0.55, 1.75]) {
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 2.04, 10), mats.darkMetal);
    axle.rotation.x = Math.PI / 2;
    axle.position.set(wx, 0.48, 0);
    g.add(axle);
    for (const wz of [-1.05, 1.05]) {
      const wheel = buildOffroadWheel(0.48, 0.36, mats);
      wheel.position.set(wx, 0.48, wz);
      g.add(wheel);
    }
  }

  return g;
}

/**
 * Realistic 6-Wheel Pressurized Exploration Rover (rocker-bogie arms, cupola visor,
 * robotic sample arm, RTG finned core, high-gain dish & stereo mastcam)
 */
function buildMarsRover(
  mats: OutpostSharedMats,
  x: number,
  z: number,
  env: Exclude<EnvironmentType, 'orbit'>,
  yaw: number
): THREE.Group {
  const yGround = surfaceHeightAt(x, z, env);
  const g = new THREE.Group();
  g.position.set(x, yGround, z);
  g.rotation.y = yaw;

  const bellyFrame = new THREE.Mesh(new THREE.BoxGeometry(2.75, 0.38, 1.52), mats.goldFoil);
  bellyFrame.position.y = 0.76;
  bellyFrame.castShadow = true;
  g.add(bellyFrame);

  const hull = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.74, 1.56), mats.whiteCeramicMat);
  hull.position.set(0.1, 1.24, 0);
  hull.castShadow = true;
  g.add(hull);

  // Panoramic cupola cockpit nose + twin headlamps
  const nose = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.76, 0.68, 14), mats.whiteCeramicMat);
  nose.rotation.z = Math.PI / 2;
  nose.position.set(1.26, 1.22, 0);
  g.add(nose);

  const visor = new THREE.Mesh(new THREE.SphereGeometry(0.64, 18, 14, -Math.PI * 0.38, Math.PI * 0.76, 0.35, 1.4), mats.glassMat);
  visor.position.set(1.18, 1.28, 0);
  g.add(visor);

  for (const hz of [-0.46, 0.46]) {
    const headlamp = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.08, 10), mats.lampEmissive);
    headlamp.rotation.z = Math.PI / 2;
    headlamp.position.set(1.6, 0.94, hz);
    g.add(headlamp);
  }

  // Rear finned RTG power pack
  const rtg = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.72, 12), mats.darkMetal);
  rtg.rotation.z = 0.38;
  rtg.position.set(-1.35, 1.18, 0);
  g.add(rtg);

  // Roof stereo mastcam + high-gain dish
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.75, 8), mats.alloyMat);
  mast.position.set(0.75, 1.92, 0.42);
  g.add(mast);
  const camHead = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.34), mats.whiteCeramicMat);
  camHead.position.set(0.78, 2.3, 0.42);
  g.add(camHead);
  const camEye = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.06, 10), mats.cyanEmissive);
  camEye.rotation.z = Math.PI / 2;
  camEye.position.set(0.91, 2.3, 0.42);
  g.add(camEye);

  const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.08, 0.14, 16), mats.dishMat);
  dish.position.set(-0.45, 1.82, -0.25);
  dish.rotation.x = 0.45;
  g.add(dish);

  // Articulated front robotic sampling arm
  const armUpper = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.08, 0.08), mats.alloyMat);
  armUpper.position.set(1.75, 0.78, 0.35);
  armUpper.rotation.z = -0.35;
  g.add(armUpper);
  const drillHead = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.03, 0.22, 8), mats.hazardMat);
  drillHead.position.set(2.15, 0.54, 0.35);
  g.add(drillHead);

  // 6 Rocker-bogie wheels & suspension struts
  for (const side of [-1, 1]) {
    const bogieBar = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.07, 0.08), mats.alloyMat);
    bogieBar.position.set(0, 0.65, side * 0.88);
    g.add(bogieBar);
  }
  for (const wx of [-0.95, 0, 0.95]) {
    for (const wz of [-0.95, 0.95]) {
      const wheel = buildOffroadWheel(0.38, 0.28, mats);
      wheel.position.set(wx, 0.38, wz);
      g.add(wheel);
    }
  }

  return g;
}

/**
 * Realistic Surface Satellite & Deep-Space Relay Ground Station
 */
function buildSurfaceCommsStation(
  mats: OutpostSharedMats,
  x: number,
  z: number,
  env: Exclude<EnvironmentType, 'orbit'>
): THREE.Group {
  const yGround = surfaceHeightAt(x, z, env);
  const g = new THREE.Group();
  g.position.set(x, yGround, z);

  // Reinforced sintered pad + equipment shelter cabinet
  const basePad = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.22, 3.2), mats.concreteMat);
  basePad.position.y = 0.09;
  basePad.receiveShadow = true;
  g.add(basePad);

  const shelter = new THREE.Mesh(new THREE.BoxGeometry(1.45, 1.12, 1.2), mats.whiteCeramicMat);
  shelter.position.set(-0.62, 0.72, -0.45);
  shelter.castShadow = true;
  g.add(shelter);

  const acUnit = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.56, 0.36), mats.darkMetal);
  acUnit.position.set(-1.38, 0.68, -0.45);
  g.add(acUnit);

  const shelterLed = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.06, 0.04), mats.cyanEmissive);
  shelterLed.position.set(-0.62, 1.05, 0.16);
  g.add(shelterLed);

  // Main comms lattice pedestal + azimuth-elevation yoke
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.34, 4.6, 10), mats.alloyMat);
  mast.position.set(0.55, 2.45, 0.35);
  mast.castShadow = true;
  g.add(mast);

  const yoke = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.42, 0.48), mats.goldFoil);
  yoke.position.set(0.55, 4.82, 0.35);
  g.add(yoke);

  // Sculpted Parabolic Ka-Band Satellite Dish (LatheGeometry) + tripod feed struts
  const dishGroup = new THREE.Group();
  dishGroup.position.set(0.55, 5.05, 0.35);
  dishGroup.rotation.x = 0.78;
  dishGroup.rotation.y = -0.35;

  const dishPts: THREE.Vector2[] = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    dishPts.push(new THREE.Vector2(t * 1.65, t * t * 0.58));
  }
  const parabola = new THREE.Mesh(new THREE.LatheGeometry(dishPts, 32), mats.dishMat);
  parabola.castShadow = true;
  dishGroup.add(parabola);

  const subReflector = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 0.2, 16), mats.goldFoil);
  subReflector.position.y = 1.05;
  dishGroup.add(subReflector);

  for (let s = 0; s < 3; s++) {
    const a = (s / 3) * Math.PI * 2;
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.15, 6), mats.darkMetal);
    strut.position.set(Math.cos(a) * 0.6, 0.58, Math.sin(a) * 0.6);
    strut.lookAt(0, 1.05, 0);
    strut.rotateX(Math.PI / 2);
    dishGroup.add(strut);
  }
  g.add(dishGroup);

  // Flat-panel phased-array broadband terminal + mast strobe
  const phasedPanel = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.1, 0.92), mats.phasedMat);
  phasedPanel.position.set(-0.4, 2.05, 0.65);
  phasedPanel.rotation.x = 0.52;
  phasedPanel.rotation.z = -0.25;
  g.add(phasedPanel);

  const strobe = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), mats.cyanEmissive);
  strobe.position.set(0.55, 5.65, 0.35);
  g.add(strobe);

  return g;
}

/**
 * Realistic ISRU Cryogenic Propellant & LOX/CH4 Tank Farm
 */
function buildISRUPlant(
  mats: OutpostSharedMats,
  x: number,
  z: number,
  env: Exclude<EnvironmentType, 'orbit'>
): THREE.Group {
  const yGround = surfaceHeightAt(x, z, env);
  const g = new THREE.Group();
  g.position.set(x, yGround, z);

  const skid = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.22, 5.8), mats.concreteMat);
  skid.position.y = 0.1;
  skid.receiveShadow = true;
  g.add(skid);

  // 2 Vertical domed cryogenic tanks
  const vTankPts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.86, 0.18),
    new THREE.Vector2(0.95, 0.55),
    new THREE.Vector2(0.95, 2.45),
    new THREE.Vector2(0.75, 2.95),
    new THREE.Vector2(0.24, 3.22),
    new THREE.Vector2(0.0, 3.25),
  ];
  const vTankGeo = new THREE.LatheGeometry(vTankPts, 24);
  for (const tz of [-1.45, 1.35]) {
    const tank = new THREE.Mesh(vTankGeo, mats.whiteCeramicMat);
    tank.position.set(-0.3, 0.55, tz);
    tank.castShadow = true;
    g.add(tank);

    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.92, 0.5, 14), mats.darkMetal);
    skirt.position.set(-0.3, 0.42, tz);
    g.add(skirt);

    const goldRing = new THREE.Mesh(new THREE.TorusGeometry(0.96, 0.04, 8, 24), mats.goldFoil);
    goldRing.rotation.x = Math.PI / 2;
    goldRing.position.set(-0.3, 2.0, tz);
    g.add(goldRing);
  }

  // Horizontal buffer tank + valve manifold + interconnecting stainless transfer pipe
  const hTank = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 2.4, 18), mats.alloyMat);
  hTank.rotation.x = Math.PI / 2;
  hTank.position.set(0.85, 0.92, 0);
  hTank.castShadow = true;
  g.add(hTank);

  const pipeCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.3, 1.25, -1.45),
    new THREE.Vector3(0.45, 1.25, -0.7),
    new THREE.Vector3(0.45, 1.25, 0.7),
    new THREE.Vector3(-0.3, 1.25, 1.35),
    new THREE.Vector3(1.4, 0.35, 0.8),
  ]);
  const pipe = new THREE.Mesh(new THREE.TubeGeometry(pipeCurve, 24, 0.055, 8, false), mats.alloyMat);
  g.add(pipe);

  return g;
}

function createMarsAtmosphericSkyShader(sunDir: THREE.Vector3): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTop: { value: new THREE.Color(0x1a1312) },
      uMid: { value: new THREE.Color(0x34231b) },
      uHorizon: { value: new THREE.Color(0x523424) },
      uSunDir: { value: sunDir.clone().normalize() },
    },
    vertexShader: `
      varying vec3 vLocalDir;
      void main() {
        vLocalDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uTop;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      uniform vec3 uSunDir;
      varying vec3 vLocalDir;
      void main() {
        vec3 dir = normalize(vLocalDir);
        float h = clamp(dir.y, -0.2, 1.0);
        float t1 = smoothstep(-0.04, 0.22, h);
        float t2 = smoothstep(0.16, 0.78, h);
        vec3 col = mix(uHorizon, uMid, t1);
        col = mix(col, uTop, t2);

        // Soft Mie forward-scattering dust aureole around low Martian sun
        float sunCos = max(0.0, dot(dir, uSunDir));
        float mieWide = pow(sunCos, 6.0) * 0.06;
        float mieTight = pow(sunCos, 48.0) * 0.1;
        col += vec3(0.92, 0.72, 0.50) * (mieWide + mieTight);

        // Minimal atmospheric horizon glow band so foreground habitat silhouette reads cleanly
        float horizonGlow = exp(-pow((h - 0.03) / 0.11, 2.0)) * 0.11;
        col += vec3(0.86, 0.48, 0.28) * horizonGlow;

        // High-altitude faint dusty cirrus wisps
        float wisp = sin(dir.x * 18.0 + dir.z * 9.0) * cos(dir.z * 14.0 - dir.y * 22.0);
        col += vec3(0.018, 0.014, 0.01) * wisp * smoothstep(0.08, 0.45, h) * (1.0 - smoothstep(0.45, 0.85, h));

        gl_FragColor = vec4(col, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
  });
}

function buildTerracedMesaGeometry(): THREE.LatheGeometry {
  const profile = [
    new THREE.Vector2(0.0, 9.6),
    new THREE.Vector2(6.8, 9.4),
    new THREE.Vector2(8.6, 7.2),
    new THREE.Vector2(10.8, 6.7),
    new THREE.Vector2(12.2, 4.3),
    new THREE.Vector2(15.2, 3.6),
    new THREE.Vector2(19.6, 0.0),
  ];
  const geo = new THREE.LatheGeometry(profile, 28);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const r = Math.hypot(x, z);
    const ang = Math.atan2(z, x);

    const ridge =
      1.0 +
      0.19 * Math.sin(ang * 3.0 + 0.6) +
      0.11 * Math.cos(ang * 7.0 - y * 0.32) +
      0.06 * Math.sin(ang * 11.0 + 1.4);
    x *= ridge;
    z *= ridge;
    if (r > 1.5 && y > 0.2) {
      y += 0.32 * Math.sin(ang * 5.0 + r * 0.12);
    }
    pos.setXYZ(i, x, y, z);

    // Sedimentary cliff strata vertex colors (deepened so distant mesas don't steal focus)
    const strataBand = 0.92 + 0.08 * Math.sin(y * 4.2 + ang * 0.5);
    if (y < 2.2) c.setHex(0x6b432c); // wind-blown talus apron
    else if (y < 4.4) c.setHex(0x452417); // lower ironstone cliff
    else if (y < 6.7) c.setHex(0x5b301e); // mid terracotta terrace
    else if (y < 8.6) c.setHex(0x381f15); // upper dark caprock
    else c.setHex(0x724a31); // flat mesa top
    colors[i * 3] = c.r * strataBand;
    colors[i * 3 + 1] = c.g * strataBand;
    colors[i * 3 + 2] = c.b * strataBand;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

function buildStratifiedSlabGeometry(): THREE.CylinderGeometry {
  const geo = new THREE.CylinderGeometry(0.92, 1.24, 0.34, 7, 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ang = Math.atan2(z, x);
    const warp = 1.0 + 0.24 * Math.sin(ang * 3.0 + y * 5.0) + 0.12 * Math.cos(ang * 5.0);
    pos.setXYZ(i, x * warp, y + 0.04 * Math.sin(x * 4.5 + z * 3.2), z * warp);
  }
  geo.computeVertexNormals();
  return geo;
}

function buildLunarHillGeometry(): THREE.LatheGeometry {
  const profile = [
    new THREE.Vector2(0.0, 8.6),
    new THREE.Vector2(5.4, 8.2),
    new THREE.Vector2(10.8, 6.4),
    new THREE.Vector2(16.2, 3.6),
    new THREE.Vector2(22.4, 0.0),
  ];
  const geo = new THREE.LatheGeometry(profile, 30);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const r = Math.hypot(x, z);
    const ang = Math.atan2(z, x);

    const ridge =
      1.0 +
      0.16 * Math.sin(ang * 2.0 + 0.5) +
      0.09 * Math.cos(ang * 5.0 - y * 0.24) +
      0.04 * Math.sin(ang * 9.0);
    x *= ridge;
    z *= ridge;
    if (r > 1.2 && y > 0.2) {
      y += 0.42 * Math.sin(ang * 4.0 + r * 0.14);
    }
    pos.setXYZ(i, x, y, z);

    const shade = 0.34 + (y / 8.6) * 0.16 + 0.04 * Math.sin(ang * 3.0 + y);
    c.setRGB(shade, shade, shade * 1.01);
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

function createPhasedEarthMaterial(
  earthTex: THREE.Texture,
  cloudsTex: THREE.Texture,
  earthSunDir: THREE.Vector3
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uEarthTex: { value: earthTex },
      uCloudsTex: { value: cloudsTex },
      uSunDir: { value: earthSunDir.clone().normalize() },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalWorld;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform sampler2D uEarthTex;
      uniform sampler2D uCloudsTex;
      uniform vec3 uSunDir;
      varying vec2 vUv;
      varying vec3 vNormalWorld;
      varying vec3 vViewDir;
      void main() {
        vec3 n = normalize(vNormalWorld);
        vec3 v = normalize(vViewDir);
        float ndl = dot(n, uSunDir);
        float diffuse = smoothstep(-0.06, 0.24, ndl) * (0.12 + 0.78 * max(0.0, ndl));

        vec3 groundCol = texture2D(uEarthTex, vUv).rgb;
        vec4 cloudSample = texture2D(uCloudsTex, vUv + vec2(0.06, 0.0));
        float cloudAlpha = cloudSample.a * 0.82;
        vec3 litSurface = mix(groundCol, vec3(0.90, 0.94, 0.98), cloudAlpha);

        // Subtle solar glint over cloud-free ocean water
        float isOcean = smoothstep(0.0, 0.12, groundCol.b - max(groundCol.r, groundCol.g * 0.92));
        vec3 halfVec = normalize(uSunDir + v);
        float oceanGlint = pow(max(0.0, dot(n, halfVec)), 36.0) * isOcean * (1.0 - cloudAlpha) * smoothstep(0.0, 0.25, ndl);

        // Rayleigh blue limb + warm sunset terminator scatter
        float rim = pow(clamp(1.0 - max(0.0, dot(n, v)), 0.0, 1.0), 3.0);
        float terminatorBand = exp(-pow(ndl / 0.11, 2.0)) * 0.16;
        vec3 limbScatter = vec3(0.24, 0.56, 0.96) * rim * (0.04 + 0.72 * max(0.0, ndl + 0.12));
        vec3 twilight = vec3(0.85, 0.44, 0.22) * terminatorBand;

        // Crisp dark night side so unlit hemisphere melts naturally into pitch-black space
        vec3 finalCol = litSurface * (0.004 + diffuse * 0.86) + vec3(0.75, 0.85, 1.0) * oceanGlint * 0.28 + limbScatter + twilight;
        gl_FragColor = vec4(finalCol, 1.0);
      }
    `,
  });
}

export function buildSurfaceEnvironment(
  envRoot: THREE.Group,
  env: Exclude<EnvironmentType, 'orbit'>,
  textures: SceneTexturePack
) {
  const marsSunPos = new THREE.Vector3(-56, 22, -112);

  // 1. Sky Dome + Celestial Horizon (Pitch-Black Airless Void on Moon / Dusty Mie Sky on Mars)
  const skyDome = new THREE.Mesh(
    new THREE.SphereGeometry(380, 36, 24),
    env === 'moon'
      ? createSkyDomeShader(0x000001, 0x000103, 0x010308)
      : createMarsAtmosphericSkyShader(marsSunPos)
  );
  envRoot.add(skyDome);

  if (env === 'moon') {
    addRichStarfield(envRoot, textures, {
      hemisphereOnly: true,
      density: 1350,
      brightness: 0.45,
      minRadius: 285,
    });

    // High-contrast Phased Earth placed strictly in deep sky beyond lunar terrain & hills
    const earthSunDir = new THREE.Vector3(-0.74, 0.28, 0.61).normalize();
    const earthInSky = new THREE.Mesh(
      new THREE.SphereGeometry(15.2, 64, 48),
      createPhasedEarthMaterial(textures.earthTex, textures.earthCloudsTex, earthSunDir)
    );
    earthInSky.position.set(-64, 43, -245);
    earthInSky.rotation.y = 1.15;
    earthInSky.rotation.z = -0.22;
    envRoot.add(earthInSky);

    const earthGlow = new THREE.Mesh(
      new THREE.SphereGeometry(16.0, 48, 36),
      createAtmosphereShaderMat(0x4ea8ff, 3.8, 0.46, earthSunDir)
    );
    earthGlow.position.copy(earthInSky.position);
    envRoot.add(earthGlow);
  } else {
    // Seamless 360-degree Mars Horizon Panorama matching /assets/aistudio/image_40678f82.png
    const panoramaMat = new THREE.ShaderMaterial({
      uniforms: {
        uTex: { value: textures.marsBackdropTex },
        uSkyZenith: { value: new THREE.Color(0x241915) },
        uHorizonMist: { value: new THREE.Color(0x452d20) },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D uTex;
        uniform vec3 uSkyZenith;
        uniform vec3 uHorizonMist;
        varying vec2 vUv;
        void main() {
          vec2 pUv = vec2(vUv.x * 2.0, mix(0.44, 0.94, vUv.y));
          vec3 texCol = texture2D(uTex, pUv).rgb * 0.42;
          float botFade = smoothstep(0.0, 0.1, vUv.y);
          float topFade = smoothstep(0.45, 0.92, vUv.y);
          vec3 col = mix(uHorizonMist, texCol, botFade);
          col = mix(col, uSkyZenith, topFade * 0.62);
          float alpha = (1.0 - smoothstep(0.68, 0.98, vUv.y));
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.BackSide,
    });
    const panoramaCyl = new THREE.Mesh(
      new THREE.CylinderGeometry(204, 204, 108, 64, 1, true),
      panoramaMat
    );
    panoramaCyl.position.y = 33;
    panoramaCyl.rotation.y = 0.65;
    envRoot.add(panoramaCyl);

    // Faint daytime Martian moon (Phobos) + hazy solar disc & radial halo
    const phobos = new THREE.Mesh(
      new THREE.SphereGeometry(1.15, 14, 12),
      new THREE.MeshStandardMaterial({
        color: 0x9c8674,
        roughness: 0.95,
        emissive: 0x4d3c30,
        emissiveIntensity: 0.16,
      })
    );
    phobos.position.set(36, 38, -112);
    envRoot.add(phobos);

    const martianSun = new THREE.Mesh(
      new THREE.SphereGeometry(1.9, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0xd4b693 })
    );
    martianSun.position.copy(marsSunPos);
    envRoot.add(martianSun);

    const sunHaloSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: textures.starSpriteTex,
        color: 0xd6a674,
        transparent: true,
        opacity: 0.18,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    sunHaloSprite.position.copy(marsSunPos);
    sunHaloSprite.scale.set(20, 20, 1);
    envRoot.add(sunHaloSprite);

    // Subtle, minimal atmospheric background glow behind the habitat/satellite
    const bgGlowSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: textures.starSpriteTex,
        color: 0xd98b5f,
        transparent: true,
        opacity: 0.12,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    bgGlowSprite.position.set(0, 2.2, -26);
    bgGlowSprite.scale.set(42, 16, 1);
    envRoot.add(bgGlowSprite);
  }

  // 2. High-detail sculpted regolith terrain with world-space multi-scale PBR shading
  const terrainSize = 340;
  const terrainSegs = 180;
  const groundGeo = new THREE.PlaneGeometry(terrainSize, terrainSize, terrainSegs, terrainSegs);
  groundGeo.rotateX(-Math.PI / 2);
  const pos = groundGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, surfaceHeightAt(x, z, env));
  }
  groundGeo.computeVertexNormals();

  const surfaceTex = env === 'moon' ? textures.moonTex : textures.marsTex;
  surfaceTex.repeat.set(38, 38);
  if (env === 'mars') {
    textures.marsNormalTex.repeat.set(38, 38);
    textures.marsRoughnessTex.repeat.set(38, 38);
  } else {
    textures.moonNormalTex.repeat.set(38, 38);
    textures.moonRoughnessTex.repeat.set(38, 38);
  }

  const groundMat =
    env === 'mars'
      ? new THREE.MeshStandardMaterial({
          map: surfaceTex,
          normalMap: textures.marsNormalTex,
          normalScale: new THREE.Vector2(1.45, 1.45),
          roughnessMap: textures.marsRoughnessTex,
          roughness: 0.95,
          metalness: 0.02,
          envMapIntensity: 0.2,
        })
      : new THREE.MeshStandardMaterial({
          map: surfaceTex,
          normalMap: textures.moonNormalTex,
          normalScale: new THREE.Vector2(0.52, 0.52),
          roughnessMap: textures.moonRoughnessTex,
          roughness: 0.98,
          metalness: 0.01,
          envMapIntensity: 0.18,
        });

  groundMat.customProgramCacheKey = () => `${env}-terrain-pbr-v5`;
  groundMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vHfWorldPos;
         varying vec3 vHfWorldNorm;
         varying float vHfViewDist;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vHfWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
         vHfWorldNorm = normalize(mat3(modelMatrix) * objectNormal);
         vHfViewDist = length((viewMatrix * vec4(vHfWorldPos, 1.0)).xyz);`
      );

    const envSpecificColorLogic =
      env === 'mars'
        ? `vec3 dustOchre = vec3(0.24, 0.105, 0.05);
           vec3 ironRock = vec3(0.09, 0.04, 0.022);
           diffuseColor.rgb *= (0.76 + 0.42 * macroN) * (0.88 + 0.24 * microN) * 0.48;
           diffuseColor.rgb = mix(diffuseColor.rgb, dustOchre, smoothstep(0.54, 0.85, macroN) * 0.28);
           diffuseColor.rgb = mix(diffuseColor.rgb, ironRock, rockExposure * 0.55);
           float outerFade = smoothstep(14.0, 90.0, length(vHfWorldPos.xz));
           diffuseColor.rgb *= mix(1.0, 0.68, outerFade);`
        : `vec3 anorthositeDust = vec3(0.18, 0.19, 0.21);
           vec3 mareBasalt = vec3(0.055, 0.06, 0.07);
           diffuseColor.rgb *= (0.68 + 0.30 * macroN) * (0.94 + 0.10 * microN) * 0.65;
           diffuseColor.rgb = mix(diffuseColor.rgb, anorthositeDust, smoothstep(0.52, 0.86, macroN) * 0.28);
           diffuseColor.rgb = mix(diffuseColor.rgb, mareBasalt, rockExposure * 0.56);
           // Soft depth-of-field blur & distant surface softening so foreground satellite stands out
           float farBlurT = smoothstep(14.0, 68.0, vHfViewDist);
           diffuseColor.rgb = mix(diffuseColor.rgb, mix(mareBasalt, anorthositeDust, 0.42), farBlurT * 0.34);`;

    const envMapSampling =
      env === 'moon'
        ? `#ifdef USE_MAP
           float lodBias = mix(1.5, 3.2, smoothstep(12.0, 64.0, vHfViewDist));
           vec3 blurSample = (
             texture2D(map, vMapUv, lodBias).rgb +
             texture2D(map, vMapUv + vec2(0.008, 0.005), lodBias).rgb +
             texture2D(map, vMapUv - vec2(0.008, 0.005), lodBias).rgb +
             texture2D(map, vMapUv + vec2(-0.005, 0.008), lodBias).rgb
           ) * 0.25;
           vec2 rotUv = vec2(
             vHfWorldPos.x * 0.068 - vHfWorldPos.z * 0.052,
             vHfWorldPos.x * 0.052 + vHfWorldPos.z * 0.068
           );
           vec3 altSample = texture2D(map, rotUv, lodBias + 0.4).rgb;
           diffuseColor.rgb = mix(blurSample, altSample, 0.45);
         #endif`
        : `#ifdef USE_MAP
           vec2 rotUv = vec2(
             vHfWorldPos.x * 0.068 - vHfWorldPos.z * 0.052,
             vHfWorldPos.x * 0.052 + vHfWorldPos.z * 0.068
           );
           vec3 altSample = texture2D(map, rotUv).rgb;
           diffuseColor.rgb = mix(diffuseColor.rgb, altSample, 0.42);
         #endif`;

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vHfWorldPos;
         varying vec3 vHfWorldNorm;
         varying float vHfViewDist;
         float hfHash(vec2 p) {
           return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
         }
         float hfNoise(vec2 p) {
           vec2 i = floor(p);
           vec2 f = fract(p);
           vec2 u = f * f * (3.0 - 2.0 * f);
           return mix(
             mix(hfHash(i + vec2(0.0, 0.0)), hfHash(i + vec2(1.0, 0.0)), u.x),
             mix(hfHash(i + vec2(0.0, 1.0)), hfHash(i + vec2(1.0, 1.0)), u.x),
             u.y
           );
         }
         float hfFbm(vec2 p) {
           float s = 0.0;
           float a = 0.5;
           for (int i = 0; i < 4; i++) {
             s += hfNoise(p) * a;
             p *= 2.03;
             a *= 0.5;
           }
           return s;
         }
         float hfSegDist(vec2 p, vec2 a, vec2 b) {
           vec2 pa = p - a;
           vec2 ba = b - a;
           float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
           return length(pa - ba * h);
         }`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
         ${envMapSampling}
         float macroN = hfFbm(vHfWorldPos.xz * 0.036);
         float microN = hfFbm(vHfWorldPos.xz * 0.24);
         float slope = 1.0 - clamp(vHfWorldNorm.y, 0.0, 1.0);
         float rockExposure = smoothstep(0.045, 0.24, slope);

         ${envSpecificColorLogic}

         // Dual-rut rover & cargo truck wheel tracks in the regolith
         float dRover = hfSegDist(vHfWorldPos.xz, vec2(6.8, 3.8), vec2(13.8, 8.8));
         float dTruck = hfSegDist(vHfWorldPos.xz, vec2(9.2, -1.0), vec2(14.8, -2.4));
         float dSpace = hfSegDist(vHfWorldPos.xz, vec2(-8.2, -7.2), vec2(-17.8, -15.2));
         float rutRover = exp(-pow((dRover - 0.58) / 0.14, 2.0));
         float rutTruck = exp(-pow((dTruck - 0.72) / 0.17, 2.0));
         float rutSpace = exp(-pow((dSpace - 0.76) / 0.2, 2.0));
         float treadRipple = 0.84 + 0.16 * sin((vHfWorldPos.x + vHfWorldPos.z) * 16.0);
         float trackMask = clamp(max(rutRover, max(rutTruck, rutSpace)) * treadRipple, 0.0, 1.0);
         diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.58, trackMask * 0.8);`
      );
  };

  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.receiveShadow = true;
  envRoot.add(ground);

  const dummy = new THREE.Object3D();
  const rockColor = new THREE.Color();
  const marsRockPalette = [0x28211f, 0x352924, 0x453127, 0x523425, 0x3c302a, 0x2f2521];
  const moonRockPalette = [0x5e646d, 0x4b5059, 0x3a3e46, 0x2a2e35, 0x6c727c, 0x42474f];

  textures.rockTex.repeat.set(2, 2);
  textures.rockNormalTex.repeat.set(2, 2);

  // 3A. Exposed Stratified Bedrock Slabs (both Mars & Moon foreground ledges)
  {
    const slabCount = 115;
    const slabGeo = buildStratifiedSlabGeometry();
    const slabMat = new THREE.MeshStandardMaterial({
      map: env === 'mars' ? textures.rockTex : textures.moonTex,
      normalMap: env === 'mars' ? textures.rockNormalTex : textures.moonNormalTex,
      normalScale: env === 'moon' ? new THREE.Vector2(0.55, 0.55) : new THREE.Vector2(1.35, 1.35),
      roughness: env === 'moon' ? 0.97 : 0.95,
      metalness: 0.03,
      envMapIntensity: env === 'moon' ? 0.2 : 0.22,
    });
    const slabs = new THREE.InstancedMesh(slabGeo, slabMat, slabCount);
    let placedSlabs = 0;
    for (let i = 0; i < slabCount * 2 && placedSlabs < slabCount; i++) {
      const angle = i * 2.39996 + 0.4;
      const rad = 13.8 + ((i * 23.3) % 72);
      const sx = Math.cos(angle) * rad;
      const sz = Math.sin(angle) * rad;
      if (Math.hypot(sx + 20.5, sz + 17.5) < 6.5) continue;
      if (Math.hypot(sx - 14.8, sz + 2.4) < 3.8) continue;
      if (Math.hypot(sx - 13.8, sz - 8.8) < 3.0) continue;
      if (Math.hypot(sx + 16.5, sz - 6.2) < 4.4) continue;
      if (Math.hypot(sx - 18.2, sz + 13.5) < 4.8) continue;

      const sc = 0.72 + (i % 5) * 0.34;
      const gy = surfaceHeightAt(sx, sz, env);
      dummy.position.set(sx, gy + 0.03, sz);
      dummy.rotation.set(((i % 5) - 2) * 0.08, (i % 9) * 0.7, ((i % 7) - 3) * 0.07);
      dummy.scale.set(sc * 1.45, sc * (0.48 + (i % 3) * 0.14), sc * 1.15);
      dummy.updateMatrix();
      slabs.setMatrixAt(placedSlabs, dummy.matrix);
      const pal = env === 'moon' ? moonRockPalette : marsRockPalette;
      rockColor.setHex(pal[(placedSlabs + 2) % pal.length]);
      slabs.setColorAt(placedSlabs, rockColor);
      placedSlabs++;
    }
    slabs.count = placedSlabs;
    slabs.instanceMatrix.needsUpdate = true;
    if (slabs.instanceColor) slabs.instanceColor.needsUpdate = true;
    slabs.castShadow = true;
    slabs.receiveShadow = true;
    slabs.computeBoundingSphere();
    envRoot.add(slabs);
  }

  // 3B. Instanced angular anorthosite/basalt boulders & outcrops
  const rockCount = 240;
  const rockGeo = new THREE.IcosahedronGeometry(0.65, 1);
  const rockPos = rockGeo.attributes.position;
  for (let i = 0; i < rockPos.count; i++) {
    const vx = rockPos.getX(i);
    const vy = rockPos.getY(i);
    const vz = rockPos.getZ(i);
    const j = 1.0 + 0.28 * Math.sin(vx * 5.6 + vy * 3.9) * Math.cos(vz * 5.1);
    rockPos.setXYZ(i, vx * j, vy * (0.72 + 0.28 * j), vz * j);
  }
  rockGeo.computeVertexNormals();

  const rockMat = new THREE.MeshStandardMaterial({
    map: env === 'mars' ? textures.rockTex : textures.moonTex,
    normalMap: env === 'mars' ? textures.rockNormalTex : textures.moonNormalTex,
    normalScale: env === 'moon' ? new THREE.Vector2(0.6, 0.6) : new THREE.Vector2(1.4, 1.4),
    roughness: env === 'moon' ? 0.97 : 0.94,
    metalness: 0.04,
    envMapIntensity: env === 'moon' ? 0.2 : 0.22,
  });
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);

  let placedRocks = 0;
  const rockCoords: Array<{ x: number; z: number }> = [];
  for (let i = 0; i < rockCount * 2 && placedRocks < rockCount; i++) {
    const angle = i * 2.39996;
    const rad = 13.6 + ((i * 19.7) % 74);
    const rx = Math.cos(angle) * rad;
    const rz = Math.sin(angle) * rad;
    if (Math.hypot(rx + 20.5, rz + 17.5) < 6.4) continue;
    if (Math.hypot(rx - 14.8, rz + 2.4) < 3.6) continue;
    if (Math.hypot(rx - 13.8, rz - 8.8) < 2.8) continue;
    if (Math.hypot(rx + 16.5, rz - 6.2) < 4.2) continue;
    if (Math.hypot(rx - 18.2, rz + 13.5) < 4.6) continue;

    const scaleBase = 0.28 + (i % 7) * 0.19;
    const gy = surfaceHeightAt(rx, rz, env);
    dummy.position.set(rx, gy + scaleBase * 0.2, rz);
    dummy.rotation.set((i % 5) * 0.6, (i % 7) * 0.85, (i % 4) * 0.5);
    dummy.scale.set(scaleBase * 1.35, scaleBase * 0.66, scaleBase * 1.05);
    dummy.updateMatrix();
    rocks.setMatrixAt(placedRocks, dummy.matrix);

    const pal = env === 'moon' ? moonRockPalette : marsRockPalette;
    rockColor.setHex(pal[placedRocks % pal.length]);
    rocks.setColorAt(placedRocks, rockColor);
    rockCoords.push({ x: rx, z: rz });
    placedRocks++;
  }
  rocks.count = placedRocks;
  rocks.instanceMatrix.needsUpdate = true;
  if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
  rocks.castShadow = true;
  rocks.receiveShadow = true;
  rocks.computeBoundingSphere();
  envRoot.add(rocks);

  // 3C. Fine Clustered Gravel & Cobble Scatter around boulders (900 pieces, 1 draw call)
  if (rockCoords.length > 0) {
    const pebbleCount = 900;
    const pebbleGeo = new THREE.DodecahedronGeometry(0.14, 0);
    const pebbles = new THREE.InstancedMesh(pebbleGeo, rockMat, pebbleCount);
    let placedPebbles = 0;
    for (let i = 0; i < pebbleCount; i++) {
      const anchor = rockCoords[i % rockCoords.length];
      const ang = (i * 1.913) % (Math.PI * 2);
      const offsetR = 0.45 + ((i * 0.73) % 3.2);
      const px = anchor.x + Math.cos(ang) * offsetR;
      const pz = anchor.z + Math.sin(ang) * offsetR;
      if (Math.hypot(px, pz) < 12.2) continue;
      if (Math.hypot(px + 20.5, pz + 17.5) < 5.6) continue;

      const gy = surfaceHeightAt(px, pz, env);
      const ps = 0.45 + (i % 5) * 0.26;
      dummy.position.set(px, gy + ps * 0.04, pz);
      dummy.rotation.set(i * 0.5, i * 1.1, i * 0.3);
      dummy.scale.set(ps * 1.3, ps * 0.65, ps);
      dummy.updateMatrix();
      pebbles.setMatrixAt(placedPebbles, dummy.matrix);
      const pal = env === 'moon' ? moonRockPalette : marsRockPalette;
      rockColor.setHex(pal[placedPebbles % pal.length]);
      pebbles.setColorAt(placedPebbles, rockColor);
      placedPebbles++;
    }
    pebbles.count = placedPebbles;
    pebbles.instanceMatrix.needsUpdate = true;
    if (pebbles.instanceColor) pebbles.instanceColor.needsUpdate = true;
    pebbles.receiveShadow = true;
    pebbles.computeBoundingSphere();
    envRoot.add(pebbles);
  }

  // 4. Rolling Lunar Highland Ridges (Moon) or Terraced Stratified Mesas (Mars)
  const mesaCount = 26;
  const mesaGeo = env === 'moon' ? buildLunarHillGeometry() : buildTerracedMesaGeometry();
  const mesaMat = new THREE.MeshStandardMaterial({
    map: env === 'mars' ? textures.rockTex : textures.moonTex,
    normalMap: env === 'mars' ? textures.rockNormalTex : textures.moonNormalTex,
    normalScale: env === 'moon' ? new THREE.Vector2(0.55, 0.55) : new THREE.Vector2(1.25, 1.25),
    vertexColors: true,
    roughness: env === 'moon' ? 0.98 : 0.96,
    metalness: 0.02,
    envMapIntensity: env === 'moon' ? 0.18 : 0.2,
  });
  const mesas = new THREE.InstancedMesh(mesaGeo, mesaMat, mesaCount);
  for (let i = 0; i < mesaCount; i++) {
    const a = (i / mesaCount) * Math.PI * 2 + (i % 2) * 0.14;
    const rad = 104 + (i % 4) * 11;
    const mx = Math.cos(a) * rad;
    const mz = Math.sin(a) * rad;
    const gy = surfaceHeightAt(mx, mz, env);
    dummy.position.set(mx, gy - (env === 'moon' ? 1.2 : 0.8), mz);
    dummy.rotation.set(0, i * 0.72, 0);
    dummy.scale.set(
      1.25 + (i % 3) * 0.45,
      (env === 'moon' ? 0.78 : 0.95) + (i % 4) * 0.32,
      1.0 + (i % 2) * 0.3
    );
    dummy.updateMatrix();
    mesas.setMatrixAt(i, dummy.matrix);
  }
  mesas.instanceMatrix.needsUpdate = true;
  mesas.computeBoundingSphere();
  envRoot.add(mesas);

  // 5. Sintered regolith main habitat apron + beveled curb ring + perimeter hazard bollards
  const mats = createOutpostSharedMats(textures, env);
  const padSlab = new THREE.Mesh(new THREE.CylinderGeometry(11.6, 12.6, 0.18, 24), mats.concreteMat);
  padSlab.position.set(0, -2.51, 0);
  padSlab.receiveShadow = true;
  envRoot.add(padSlab);

  const apronCurb = new THREE.Mesh(new THREE.TorusGeometry(11.6, 0.12, 8, 32), mats.hazardMat);
  apronCurb.rotation.x = Math.PI / 2;
  apronCurb.position.set(0, -2.43, 0);
  envRoot.add(apronCurb);

  for (let b = 0; b < 8; b++) {
    const ang = (b / 8) * Math.PI * 2 + Math.PI / 8;
    const bx = Math.cos(ang) * 11.4;
    const bz = Math.sin(ang) * 11.4;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.085, 0.56, 8), mats.darkMetal);
    post.position.set(bx, -2.25, bz);
    envRoot.add(post);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), mats.amberEmissive);
    bulb.position.set(bx, -1.94, bz);
    envRoot.add(bulb);
  }

  // 6. Dual-Axis Tracking Solar Power Farm (back-left)
  for (let p = 0; p < 4; p++) {
    const sx = -19.5 + p * 3.8;
    const sz = -8.8;
    envRoot.add(buildSurfaceSolarArray(mats, sx, sz, env, 0.18));
  }

  // 7. Electric Utility Poles + Overhead Catenary Power Lines connecting Solar -> Pad -> Comms -> Spaceport
  const poleSpecs = [
    { x: -16.8, z: -4.2, yaw: 0.45 },
    { x: -12.6, z: -9.8, yaw: 0.15 },
    { x: -4.8, z: -13.4, yaw: 0.05 },
    { x: 6.4, z: -13.6, yaw: -0.15 },
    { x: 14.5, z: -10.8, yaw: -0.55 },
  ];
  const builtPoles = poleSpecs.map((ps) => {
    const built = buildPowerPole(mats, ps.x, ps.z, env, ps.yaw);
    envRoot.add(built.group);
    return built;
  });

  for (let i = 0; i < builtPoles.length - 1; i++) {
    const aTips = builtPoles[i].insulatorTips;
    const bTips = builtPoles[i + 1].insulatorTips;
    for (let wire = 0; wire < 3; wire++) {
      const p0 = aTips[wire];
      const p2 = bTips[wire];
      const pMid = p0.clone().lerp(p2, 0.5);
      pMid.y -= 0.48; // realistic catenary cable sag
      const cableCurve = new THREE.CatmullRomCurve3([p0, pMid, p2]);
      const cableMesh = new THREE.Mesh(
        new THREE.TubeGeometry(cableCurve, 14, 0.018, 6, false),
        mats.cableMat
      );
      envRoot.add(cableMesh);
    }
  }

  // 8. Aerospace Floodlight Towers ("Light Torches") illuminating airlock, cargo bay & spaceport
  const torchConfigs = [
    { x: -10.2, z: 7.4, look: new THREE.Vector3(-4, -2.5, 2), light: true },
    { x: 10.6, z: 6.8, look: new THREE.Vector3(13.8, -2.5, 8.8), light: true },
    { x: 11.4, z: -6.8, look: new THREE.Vector3(14.8, -2.5, -2.4), light: false },
    { x: -14.8, z: -14.8, look: new THREE.Vector3(-20.5, -2.5, -17.5), light: false },
  ];
  for (const tc of torchConfigs) {
    envRoot.add(buildLightTorchTower(mats, tc.x, tc.z, env, tc.look, tc.light));
  }

  // 9. Realistic Satellite & Deep-Space Relay Ground Station (back-right)
  envRoot.add(buildSurfaceCommsStation(mats, 18.2, -13.5, env));

  // 10. Crewed Mars Lander / Ascent Space Vehicle on dedicated launch/landing pad (back-left)
  envRoot.add(buildMarsSpaceVehicle(mats, -20.5, -17.5, env));

  // 11. Heavy 6x6 Mars Cargo Utility Truck (right service lane)
  envRoot.add(buildMarsCargoTruck(mats, 14.8, -2.4, env, -0.42));

  // 12. 6-Wheel Pressurized Exploration Rover (front-right perimeter)
  envRoot.add(buildMarsRover(mats, 13.8, 8.8, env, -0.68));

  // 13. ISRU Cryogenic Oxygen / Propellant Storage Plant (left flank)
  envRoot.add(buildISRUPlant(mats, -16.5, 6.2, env));
}

/**
 * Compact surface satellite uplink dish, broadband phased-array terminal,
 * and meteorological wind/dust mast mounted on the primary surface habitat module.
 */
export function buildSurfaceCommsRoofArray(
  modGroup: THREE.Group,
  modLength: number,
  modHeight: number,
  textures: SceneTexturePack
) {
  const ringMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.32, metalness: 0.86 });
  const titaniumMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.25, metalness: 0.88 });
  const kaptonGoldMat = new THREE.MeshStandardMaterial({ color: 0xe69516, roughness: 0.22, metalness: 0.92 });
  const phasedMat = new THREE.MeshStandardMaterial({
    map: textures.phasedArrayTex,
    roughness: 0.22,
    metalness: 0.72,
  });
  const topY = modHeight * 0.5;

  // Compact dorsal comms rail + phased array + Ka-band dish
  const rail = new THREE.Mesh(new THREE.BoxGeometry(modLength * 0.44, 0.16, 0.3), titaniumMat);
  rail.position.set(0, topY + 0.22, -0.45);
  modGroup.add(rail);

  const aesa = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.06, 0.62), phasedMat);
  aesa.position.set(-0.55, topY + 0.45, -0.45);
  aesa.rotation.x = -0.35;
  modGroup.add(aesa);

  const dishMast = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.065, 0.72, 10), ringMat);
  dishMast.position.set(0.85, topY + 0.55, -0.45);
  modGroup.add(dishMast);

  const dishGroup = new THREE.Group();
  dishGroup.position.set(0.85, topY + 0.95, -0.45);
  dishGroup.rotation.x = -0.52;
  dishGroup.rotation.z = -0.22;
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    pts.push(new THREE.Vector2(t * 0.64, t * t * 0.22));
  }
  dishGroup.add(
    new THREE.Mesh(
      new THREE.LatheGeometry(pts, 24),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.28, metalness: 0.24, side: THREE.DoubleSide })
    )
  );
  const feed = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.1, 12), kaptonGoldMat);
  feed.position.y = 0.42;
  dishGroup.add(feed);
  modGroup.add(dishGroup);

  const metMast = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.03, 0.88, 8), titaniumMat);
  metMast.position.set(-modLength * 0.28, topY + 0.6, -0.4);
  modGroup.add(metMast);
}

/**
 * Attaches high-detail orbital station exterior hardware:
 * Backbone truss, articulated split solar blankets, louvered thermal radiators,
 * parabolic Ka-band dish with tripod feed horn, flat-panel phased-array internet beamformer,
 * optical laser inter-satellite link turret, and aerospace nav strobes.
 */
export function buildOrbitalSatelliteHardware(
  modGroup: THREE.Group,
  modLength: number,
  modHeight: number,
  textures: SceneTexturePack
) {
  const ringMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.3, metalness: 0.88 });
  const titaniumMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.25, metalness: 0.88 });
  const kaptonGoldMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.22, metalness: 0.92 });
  const hullWhiteMat = new THREE.MeshStandardMaterial({ map: textures.hullTex, color: 0xe2e8f0, roughness: 0.28, metalness: 0.75 });
  const radiatorMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.32, metalness: 0.18 });
  const phasedMat = new THREE.MeshStandardMaterial({
    map: textures.phasedArrayTex,
    roughness: 0.22,
    metalness: 0.72,
    emissive: 0x0ea5e9,
    emissiveIntensity: 0.18,
  });
  const solarMat = new THREE.MeshStandardMaterial({
    map: textures.solarTex,
    roughness: 0.15,
    metalness: 0.8,
  });

  const topY = modHeight * 0.5;

  // 1. Dorsal Integrated Truss Spine + Gold MLI Avionics Pods
  const trussMain = new THREE.Mesh(new THREE.BoxGeometry(modLength * 0.72, 0.26, 0.34), titaniumMat);
  trussMain.position.set(0, topY + 0.32, -0.55);
  modGroup.add(trussMain);

  const avionicsBox = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.42, 0.68), kaptonGoldMat);
  avionicsBox.position.set(-0.3, topY + 0.52, -0.55);
  modGroup.add(avionicsBox);

  // 2. Articulated Split Solar Array Wings with Rotary Alpha/Beta Gimbals & Crossbars
  for (const side of [-1, 1]) {
    const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.095, 5.2, 12), ringMat);
    boom.position.set(-1.6, topY + 1.55, side * 1.9);
    boom.rotation.x = side * 0.36;
    modGroup.add(boom);

    const rotaryJoint = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.42, 16), kaptonGoldMat);
    rotaryJoint.position.set(-1.6, topY + 1.0, side * 1.1);
    rotaryJoint.rotation.x = Math.PI / 2;
    modGroup.add(rotaryJoint);

    for (const wingOffset of [-0.62, 0.62]) {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.05, 1.08), titaniumMat);
      frame.position.set(-1.6, topY + 2.8 + wingOffset * 0.15, side * (2.75 + wingOffset * 0.58));
      frame.rotation.x = side * 0.36;
      modGroup.add(frame);

      const blanket = new THREE.Mesh(new THREE.BoxGeometry(6.0, 0.075, 0.96), solarMat);
      blanket.position.copy(frame.position);
      blanket.rotation.copy(frame.rotation);
      modGroup.add(blanket);

      // Spreader bar tips
      for (const tipX of [-2.95, 2.95]) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.09, 1.14), kaptonGoldMat);
        bar.position.set(-1.6 + tipX, frame.position.y, frame.position.z);
        bar.rotation.copy(frame.rotation);
        modGroup.add(bar);
      }
    }
  }

  // 3. Multi-Segment Louvered Thermal Radiators
  for (const rOff of [-0.55, 0.55]) {
    const radBoom = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 1.8, 8), ringMat);
    radBoom.position.set(modLength * 0.28 + rOff * 0.25, topY + 0.72, -1.05);
    modGroup.add(radBoom);
    const radPanel = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.055, 1.55), radiatorMat);
    radPanel.position.set(modLength * 0.28 + rOff * 1.05, topY + 1.62, -1.05);
    radPanel.rotation.x = -0.42;
    modGroup.add(radPanel);
  }

  // 4. Sculpted High-Gain Parabolic Ka-Band Dish + Tripod Feed Struts (LatheGeometry)
  const dishX = 1.55;
  const dishZ = -0.68;
  const dishMast = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 1.15, 12), ringMat);
  dishMast.position.set(dishX, topY + 0.55, dishZ);
  modGroup.add(dishMast);

  const gimbalYoke = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.24, 0.34), kaptonGoldMat);
  gimbalYoke.position.set(dishX, topY + 1.12, dishZ);
  modGroup.add(gimbalYoke);

  const dishGroup = new THREE.Group();
  dishGroup.position.set(dishX, topY + 1.28, dishZ);
  dishGroup.rotation.x = -0.45;
  dishGroup.rotation.z = -0.18;

  const lathePts: THREE.Vector2[] = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    const r = t * 0.96;
    const y = t * t * 0.34;
    lathePts.push(new THREE.Vector2(r, y));
  }
  const parabola = new THREE.Mesh(
    new THREE.LatheGeometry(lathePts, 32),
    new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.28,
      metalness: 0.25,
      side: THREE.DoubleSide,
    })
  );
  dishGroup.add(parabola);

  const subReflector = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.14, 16), kaptonGoldMat);
  subReflector.position.y = 0.62;
  dishGroup.add(subReflector);

  for (let s = 0; s < 3; s++) {
    const ang = (s / 3) * Math.PI * 2;
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.72, 6), titaniumMat);
    strut.position.set(Math.cos(ang) * 0.36, 0.34, Math.sin(ang) * 0.36);
    strut.lookAt(0, 0.62, 0);
    strut.rotateX(Math.PI / 2);
    dishGroup.add(strut);
  }
  modGroup.add(dishGroup);

  // 5. Flat-Panel Broadband Satellite Internet Phased-Array Terminal (Starlink/AESA style)
  const netMast = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.85, 10), ringMat);
  netMast.position.set(0.25, topY + 0.5, -0.58);
  modGroup.add(netMast);

  const aesaHousing = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.09, 0.82), hullWhiteMat);
  aesaHousing.position.set(0.25, topY + 0.96, -0.58);
  aesaHousing.rotation.x = -0.38;
  aesaHousing.rotation.z = 0.12;
  modGroup.add(aesaHousing);

  const aesaFace = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.02, 0.72), phasedMat);
  aesaFace.position.set(0.25, topY + 1.015, -0.55);
  aesaFace.rotation.copy(aesaHousing.rotation);
  modGroup.add(aesaFace);

  // 6. Optical Laser Inter-Satellite Link (OISL) Turret + Cyan Optical Ring
  const laserTurret = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 0.28, 16), titaniumMat);
  laserTurret.position.set(-0.45, topY + 0.84, -0.55);
  modGroup.add(laserTurret);
  const laserLens = new THREE.Mesh(
    new THREE.SphereGeometry(0.13, 16, 12),
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 1.1,
      roughness: 0.1,
      metalness: 0.9,
    })
  );
  laserLens.position.set(-0.45, topY + 0.98, -0.55);
  modGroup.add(laserLens);

  // 7. S-Band Telemetry Whip Antennas & Port/Starboard Nav Strobes
  for (const ax of [-modLength * 0.36, modLength * 0.36]) {
    const whip = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.024, 0.95, 8), titaniumMat);
    whip.position.set(ax, topY + 0.55, -0.45);
    modGroup.add(whip);
  }
  const portLight = new THREE.Mesh(
    new THREE.SphereGeometry(0.08, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0xef4444 })
  );
  portLight.position.set(-modLength * 0.44, topY + 0.18, -1.85);
  modGroup.add(portLight);

  const stbdLight = new THREE.Mesh(
    new THREE.SphereGeometry(0.08, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0x22c55e })
  );
  stbdLight.position.set(-modLength * 0.44, topY + 0.18, 1.85);
  modGroup.add(stbdLight);
}

/**
 * Commercial-grade interior compartment dioramas with recognizable equipment,
 * kitchen/galley fixtures, full bathroom/hygiene pod, multi-screen flight desks, and medical bay.
 */
export function buildDetailedZoneDiorama(
  zone: ZoneSpec,
  envType: EnvironmentType,
  isSelected: boolean,
  hasCritical: boolean,
  hasWarning: boolean,
  dimHealthy: boolean,
  textures: SceneTexturePack,
  options?: { moduleHeight?: number; stackMinHeightM?: number; moduleSpec?: ModuleSpec }
): THREE.Group {
  const outerGroup = new THREE.Group();
  outerGroup.userData = { zoneId: zone.id, moduleId: zone.moduleId };

  const { effLength: outerL, effWidth: outerW, effHeight: H } = getEffectiveDimensions(zone);
  const cat = ZONE_CATALOG[zone.type];
  const baseColor = new THREE.Color(cat.color);
  const opacity = dimHealthy && !hasCritical && !hasWarning && !isSelected ? 0.22 : 1.0;
  const transparent = opacity < 1.0;

  const padMat = new THREE.MeshStandardMaterial({
    color: hasCritical ? 0xef4444 : hasWarning ? 0xf59e0b : baseColor,
    roughness: 0.45,
    metalness: 0.22,
    transparent: true,
    opacity: transparent ? 0.14 : 0.3,
  });
  const pad = new THREE.Mesh(
    new THREE.BoxGeometry(Math.max(0.25, outerL - 0.18), 0.016, Math.max(0.25, outerW - 0.18)),
    padMat
  );
  pad.position.y = 0.012;
  pad.receiveShadow = true;
  pad.userData = { zoneId: zone.id, moduleId: zone.moduleId };
  outerGroup.add(pad);

  // Snug invisible raycast target sized to the compartment interior enclosure
  const proxyH = Math.min(H, 1.45);
  const hitProxy = new THREE.Mesh(
    new THREE.BoxGeometry(Math.max(0.4, outerL - 0.04), proxyH, Math.max(0.4, outerW - 0.04)),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  hitProxy.position.y = proxyH / 2;
  hitProxy.userData = { zoneId: zone.id, moduleId: zone.moduleId };
  outerGroup.add(hitProxy);

  // Show bounding wireframe ONLY when selected or carrying a warning/critical highlight
  if (isSelected || hasCritical || hasWarning) {
    const edgeColor = isSelected ? 0x38bdf8 : hasCritical ? 0xef4444 : 0xf59e0b;
    const boxOutline = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(outerL + 0.02, H - 0.04, outerW + 0.02)),
      new THREE.LineBasicMaterial({
        color: edgeColor,
        transparent: true,
        opacity: 0.92,
      })
    );
    boxOutline.position.y = (H - 0.04) / 2 + 0.02;
    boxOutline.userData = { ignoreRaycast: true };
    outerGroup.add(boxOutline);
  }

  // Smart aisle-facing room rotation (local -Z = back wall, local +Z = doorway entrance)
  const facingDeg = computeSmartCompartmentFacingDeg(zone, options?.moduleSpec);
  const swapAxes = facingDeg === 90 || facingDeg === 270;
  const L = swapAxes ? outerW : outerL;
  const W = swapAxes ? outerL : outerW;

  const group = new THREE.Group();
  group.rotation.y =
    facingDeg === 90
      ? Math.PI / 2
      : facingDeg === 180
      ? Math.PI
      : facingDeg === 270
      ? -Math.PI / 2
      : 0;
  outerGroup.add(group);

  // Clean physical compartment perimeter curb + architectural partition walls (zero coplanar overlaps)
  const curbColor = isSelected
    ? 0x38bdf8
    : hasCritical
    ? 0xef4444
    : hasWarning
    ? 0xf59e0b
    : 0x475569;
  const curbMat = new THREE.MeshStandardMaterial({
    color: curbColor,
    emissive: isSelected || hasCritical || hasWarning ? curbColor : 0x000000,
    emissiveIntensity: isSelected || hasCritical || hasWarning ? 0.35 : 0,
    roughness: 0.38,
    metalness: 0.65,
    transparent,
    opacity,
  });
  const partitionWallMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.48,
    metalness: 0.16,
    transparent,
    opacity: transparent ? 0.25 : 0.94,
  });
  const wallCapMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.32,
    metalness: 0.78,
    transparent,
    opacity,
  });

  const wallH = Math.min(H * 0.52, 1.05);
  const wallT = 0.044;
  const postW = 0.07;
  const postH = wallH + 0.072;
  const innerL = Math.max(0.5, L - 0.04);
  const innerW = Math.max(0.5, W - 0.04);
  const spanL = Math.max(0.1, innerL - postW * 2 - 0.004);
  const spanW = Math.max(0.1, innerW - postW * 2 - 0.004);

  // Back partition wall + dark coping rail strictly between corner posts
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(spanL, wallH, wallT), partitionWallMat);
  backWall.position.set(0, wallH / 2 + 0.005, -innerW / 2 + postW / 2);
  group.add(backWall);
  const backRail = new THREE.Mesh(
    new THREE.BoxGeometry(spanL, 0.036, wallT + 0.014),
    wallCapMat
  );
  backRail.position.set(0, wallH + 0.023, -innerW / 2 + postW / 2);
  group.add(backRail);

  // Left & Right compartment divider walls + top rails strictly between corner posts
  for (const sideX of [-1, 1]) {
    const sx = sideX * (innerL / 2 - postW / 2);
    const sideWall = new THREE.Mesh(new THREE.BoxGeometry(wallT, wallH, spanW), partitionWallMat);
    sideWall.position.set(sx, wallH / 2 + 0.005, 0);
    group.add(sideWall);
    const sideRail = new THREE.Mesh(
      new THREE.BoxGeometry(wallT + 0.014, 0.036, spanW),
      wallCapMat
    );
    sideRail.position.set(sx, wallH + 0.023, 0);
    group.add(sideRail);
  }

  // Front threshold framing stubs (leaves a wide central doorway opening into the room)
  const doorwayWidth = Math.min(spanL * 0.64, 1.12);
  const stubLen = Math.max(0.05, (spanL - doorwayWidth) / 2);
  for (const sideX of [-1, 1]) {
    const stubX = sideX * (innerL / 2 - postW - 0.002 - stubLen / 2);
    const stub = new THREE.Mesh(
      new THREE.BoxGeometry(stubLen, wallH * 0.72, wallT),
      partitionWallMat
    );
    stub.position.set(stubX, (wallH * 0.72) / 2 + 0.005, innerW / 2 - postW / 2);
    group.add(stub);
    const stubCap = new THREE.Mesh(
      new THREE.BoxGeometry(stubLen, 0.036, wallT + 0.014),
      wallCapMat
    );
    stubCap.position.set(stubX, wallH * 0.72 + 0.023, innerW / 2 - postW / 2);
    group.add(stubCap);
  }

  // Corner pilasters cleanly taller and wider than wall planes (zero Z-fighting)
  for (const cx of [-innerL / 2 + postW / 2, innerL / 2 - postW / 2]) {
    for (const cz of [-innerW / 2 + postW / 2, innerW / 2 - postW / 2]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(postW, postH, postW), curbMat);
      post.position.set(cx, postH / 2 + 0.004, cz);
      group.add(post);
    }
  }
  const frontThreshold = new THREE.Mesh(new THREE.BoxGeometry(spanL, 0.022, 0.04), curbMat);
  frontThreshold.position.set(0, 0.016, innerW / 2 - postW / 2);
  group.add(frontThreshold);

  const shellWhite = new THREE.MeshStandardMaterial({
    color: 0xedf2f7,
    roughness: 0.3,
    metalness: 0.14,
    transparent,
    opacity,
  });
  const softTrim = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.45,
    metalness: 0.12,
    transparent,
    opacity,
  });
  const darkAlloy = new THREE.MeshStandardMaterial({
    color: 0x243044,
    roughness: 0.28,
    metalness: 0.84,
    transparent,
    opacity,
  });
  const brushedSteel = new THREE.MeshStandardMaterial({
    color: 0xaab7c8,
    roughness: 0.22,
    metalness: 0.88,
    transparent,
    opacity,
  });
  const glassPaneMat = new THREE.MeshStandardMaterial({
    color: 0xbae6fd,
    roughness: 0.15,
    metalness: 0.25,
    transparent: true,
    opacity: transparent ? 0.15 : 0.42,
  });
  const cyanScreen = new THREE.MeshStandardMaterial({
    map: textures.workScreenTex,
    emissive: 0x0ea5e9,
    emissiveIntensity: dimHealthy && !isSelected ? 0.15 : 0.65,
    roughness: 0.16,
    transparent,
    opacity,
  });
  const ecgScreen = new THREE.MeshStandardMaterial({
    map: textures.ecgScreenTex,
    emissive: 0x10b981,
    emissiveIntensity: dimHealthy && !isSelected ? 0.15 : 0.65,
    roughness: 0.16,
    transparent,
    opacity,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: baseColor,
    roughness: 0.42,
    metalness: 0.22,
    transparent,
    opacity,
  });
  const cushionBlue = new THREE.MeshStandardMaterial({
    color: 0x2563eb,
    roughness: 0.68,
    metalness: 0.06,
    transparent,
    opacity,
  });
  const pillowMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.7,
    transparent,
    opacity,
  });
  const bathTileMat = new THREE.MeshStandardMaterial({
    map: textures.bathTileTex,
    roughness: 0.25,
    metalness: 0.1,
    transparent,
    opacity,
  });

  if (zone.type === 'sleep') {
    const grid = computeSleepBerthGrid(
      L,
      W,
      H,
      zone.berthConfig,
      { berthStackMinHeightM: options?.stackMinHeightM ?? 2.3 },
      options?.moduleHeight
    );

    const addBunkPod = (
      cx: number,
      py: number,
      cz: number,
      spanX: number,
      spanZ: number,
      pillowAxis: 'x' | 'z'
    ) => {
      const baseShell = new THREE.Mesh(
        new THREE.BoxGeometry(spanX, 0.14, spanZ),
        shellWhite
      );
      baseShell.position.set(cx, py - 0.31, cz);
      group.add(baseShell);

      const roofShell = new THREE.Mesh(
        new THREE.BoxGeometry(spanX, 0.08, spanZ),
        shellWhite
      );
      roofShell.position.set(cx, py + 0.35, cz);
      group.add(roofShell);

      if (pillowAxis === 'x') {
        const backPanel = new THREE.Mesh(
          new THREE.BoxGeometry(spanX, 0.66, 0.07),
          softTrim
        );
        backPanel.position.set(cx, py + 0.02, cz - spanZ / 2 + 0.035);
        group.add(backPanel);

        for (const endX of [-1, 1]) {
          const endWall = new THREE.Mesh(
            new THREE.BoxGeometry(0.07, 0.66, spanZ),
            shellWhite
          );
          endWall.position.set(cx + endX * ((spanX - 0.07) / 2), py + 0.02, cz);
          group.add(endWall);
        }

        const mattress = new THREE.Mesh(
          new THREE.BoxGeometry(Math.max(0.4, spanX - 0.18), 0.13, Math.max(0.35, spanZ - 0.14)),
          cushionBlue
        );
        mattress.position.set(cx, py - 0.16, cz + 0.02);
        group.add(mattress);

        const pillow = new THREE.Mesh(
          new THREE.BoxGeometry(0.32, 0.09, Math.max(0.25, spanZ * 0.62)),
          pillowMat
        );
        pillow.position.set(cx - Math.max(0.2, spanX - 0.34) * 0.32, py - 0.06, cz + 0.02);
        group.add(pillow);

        const sconce = new THREE.Mesh(
          new THREE.BoxGeometry(spanX * 0.4, 0.045, 0.05),
          cyanScreen
        );
        sconce.position.set(cx, py + 0.27, cz - spanZ * 0.28);
        group.add(sconce);

        if (envType === 'orbit') {
          const restraint = new THREE.Mesh(
            new THREE.BoxGeometry(0.12, 0.05, spanZ * 0.78),
            darkAlloy
          );
          restraint.position.set(cx + 0.08, py - 0.08, cz + 0.02);
          group.add(restraint);
        }
      } else {
        // Transverse pod oriented head-to-toe along Z
        for (const endX of [-1, 1]) {
          const sideWall = new THREE.Mesh(
            new THREE.BoxGeometry(0.06, 0.66, spanZ),
            shellWhite
          );
          sideWall.position.set(cx + endX * ((spanX - 0.06) / 2), py + 0.02, cz);
          group.add(sideWall);
        }

        const headPanel = new THREE.Mesh(
          new THREE.BoxGeometry(spanX - 0.06, 0.66, 0.07),
          softTrim
        );
        headPanel.position.set(cx, py + 0.02, cz - spanZ / 2 + 0.035);
        group.add(headPanel);

        const mattress = new THREE.Mesh(
          new THREE.BoxGeometry(Math.max(0.35, spanX - 0.14), 0.13, Math.max(0.4, spanZ - 0.16)),
          cushionBlue
        );
        mattress.position.set(cx, py - 0.16, cz + 0.02);
        group.add(mattress);

        const pillow = new THREE.Mesh(
          new THREE.BoxGeometry(Math.max(0.25, spanX * 0.62), 0.09, 0.32),
          pillowMat
        );
        pillow.position.set(cx, py - 0.06, cz - Math.max(0.2, spanZ - 0.34) * 0.32);
        group.add(pillow);

        const sconce = new THREE.Mesh(
          new THREE.BoxGeometry(spanX * 0.42, 0.045, 0.05),
          cyanScreen
        );
        sconce.position.set(cx, py + 0.27, cz - spanZ * 0.32);
        group.add(sconce);

        if (envType === 'orbit') {
          const restraint = new THREE.Mesh(
            new THREE.BoxGeometry(spanX * 0.78, 0.05, 0.12),
            darkAlloy
          );
          restraint.position.set(cx, py - 0.08, cz + 0.06);
          group.add(restraint);
        }
      }
    };

    const addLadder = (lx: number, lz: number) => {
      for (const railX of [-0.14, 0.14]) {
        const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.7, 10), brushedSteel);
        rail.position.set(lx + railX, 0.9, lz);
        group.add(rail);
      }
      for (let r = 0; r < 4; r++) {
        const rung = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.3, 10), brushedSteel);
        rung.rotation.z = Math.PI / 2;
        rung.position.set(lx, 0.35 + r * 0.36, lz);
        group.add(rung);
      }
    };

    if (grid.validBerths > 0) {
      const innerPadX = 0.08;
      const innerPadZ = 0.08;
      const availL = Math.max(0.5, L - innerPadX * 2);
      const availW = Math.max(0.5, W - innerPadZ * 2);

      if (grid.orientation === 'longitudinalX') {
        const cellW = availL / grid.cols;
        const cellD = availW / grid.rows;
        const spanX = Math.min(1.9, cellW - 0.08);
        const spanZ = Math.min(0.95, cellD - 0.1);
        for (let r = 0; r < grid.rows; r++) {
          const cz = -availW / 2 + cellD / 2 + r * cellD;
          for (let c = 0; c < grid.cols; c++) {
            const cx = -availL / 2 + cellW / 2 + c * cellW;
            for (let lv = 0; lv < grid.levels; lv++) {
              const py = lv === 0 ? 0.5 : 1.52;
              addBunkPod(cx, py, cz, spanX, spanZ, 'x');
            }
            if (grid.levels === 2) {
              addLadder(cx, Math.min(W / 2 - 0.08, cz + spanZ / 2 + 0.05));
            }
          }
        }
      } else if (grid.orientation === 'transverseAlcoveX') {
        const cellW = availL / grid.cols;
        const cellD = availW / grid.rows;
        const spanX = Math.min(1.08, cellW - 0.08);
        const spanZ = Math.min(1.78, cellD - 0.1);
        for (let r = 0; r < grid.rows; r++) {
          const cz = -availW / 2 + cellD / 2 + r * cellD;
          for (let c = 0; c < grid.cols; c++) {
            const cx = -availL / 2 + cellW / 2 + c * cellW;
            for (let lv = 0; lv < grid.levels; lv++) {
              const py = lv === 0 ? 0.5 : 1.52;
              addBunkPod(cx, py, cz, spanX, spanZ, 'z');
            }
            if (grid.levels === 2) {
              addLadder(cx, Math.min(W / 2 - 0.08, cz + spanZ / 2 + 0.05));
            }
          }
        }
      } else {
        // transverseAlcoveZ: cols along Z, rows along X
        const cellW = availL / grid.rows;
        const cellD = availW / grid.cols;
        const spanX = Math.min(1.78, cellW - 0.1);
        const spanZ = Math.min(1.08, cellD - 0.08);
        for (let r = 0; r < grid.rows; r++) {
          const cx = -availL / 2 + cellW / 2 + r * cellW;
          for (let c = 0; c < grid.cols; c++) {
            const cz = -availW / 2 + cellD / 2 + c * cellD;
            for (let lv = 0; lv < grid.levels; lv++) {
              const py = lv === 0 ? 0.5 : 1.52;
              addBunkPod(cx, py, cz, spanX, spanZ, 'x');
            }
            if (grid.levels === 2) {
              addLadder(cx, Math.min(W / 2 - 0.08, cz + spanZ / 2 + 0.05));
            }
          }
        }
      }
    }
  } else if (zone.type === 'food') {
    // Unmistakable Aerospace Galley & Dining Mess: Fridge/Freezer + Countertop + Sink & Gooseneck Tap + Oven + Dining Table & Trays
    const cz = -W * 0.25;
    const totalGalleyL = Math.min(L * 0.9, 3.0);
    const fridgeW = 0.62;
    const counterL = Math.max(1.1, totalGalleyL - fridgeW - 0.12);
    const counterX = -fridgeW * 0.45;
    const fridgeX = counterX + counterL / 2 + fridgeW / 2 + 0.06;

    // 1. Tall Stainless Refrigerator / Freezer Tower on right
    const fridgeH = Math.min(H - 0.18, 1.92);
    const fridgeBody = new THREE.Mesh(
      new THREE.BoxGeometry(fridgeW, fridgeH, 0.66),
      brushedSteel
    );
    fridgeBody.position.set(fridgeX, fridgeH / 2, cz);
    fridgeBody.castShadow = true;
    group.add(fridgeBody);

    // Split fridge/freezer door seam & vertical handles
    const seam = new THREE.Mesh(new THREE.BoxGeometry(fridgeW + 0.01, 0.02, 0.02), darkAlloy);
    seam.position.set(fridgeX, fridgeH * 0.38, cz + 0.33);
    group.add(seam);
    for (const hy of [fridgeH * 0.65, fridgeH * 0.2]) {
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.36, 8), darkAlloy);
      handle.position.set(fridgeX - fridgeW * 0.36, hy, cz + 0.36);
      group.add(handle);
    }

    // 2. Kitchen Base Cabinets + Countertop + Recessed Dual Sink + Gooseneck Faucet
    const cabinet = new THREE.Mesh(new THREE.BoxGeometry(counterL, 0.86, 0.66), shellWhite);
    cabinet.position.set(counterX, 0.43, cz);
    cabinet.castShadow = true;
    group.add(cabinet);

    const doorCount = Math.max(2, Math.floor(counterL / 0.55));
    const doorW = (counterL - 0.12) / doorCount;
    for (let d = 0; d < doorCount; d++) {
      const dx = counterX - counterL / 2 + 0.06 + doorW / 2 + d * doorW;
      const doorFace = new THREE.Mesh(new THREE.BoxGeometry(doorW - 0.04, 0.68, 0.03), softTrim);
      doorFace.position.set(dx, 0.43, cz + 0.335);
      group.add(doorFace);
      const knob = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.02, 0.03), brushedSteel);
      knob.position.set(dx, 0.68, cz + 0.36);
      group.add(knob);
    }

    const counterTop = new THREE.Mesh(new THREE.BoxGeometry(counterL + 0.06, 0.06, 0.72), brushedSteel);
    counterTop.position.set(counterX, 0.89, cz);
    group.add(counterTop);

    // Recessed Stainless Sink Basin + Gooseneck Faucet
    const sinkRim = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.03, 0.38), darkAlloy);
    sinkRim.position.set(counterX + counterL * 0.22, 0.925, cz);
    group.add(sinkRim);
    const faucetStem = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.26, 10), brushedSteel);
    faucetStem.position.set(counterX + counterL * 0.22, 1.05, cz - 0.16);
    group.add(faucetStem);
    const faucetSpout = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.16, 10), brushedSteel);
    faucetSpout.rotation.x = Math.PI / 2;
    faucetSpout.position.set(counterX + counterL * 0.22, 1.18, cz - 0.08);
    group.add(faucetSpout);

    // Induction Hotplate + Kettle/Pot on left counter
    const cooktop = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.025, 0.42), darkAlloy);
    cooktop.position.set(counterX - counterL * 0.22, 0.93, cz);
    group.add(cooktop);
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.1, 0.14, 14), brushedSteel);
    pot.position.set(counterX - counterL * 0.22, 1.01, cz);
    group.add(pot);

    // Upper Rehydration Microwave Oven & Glass-Front Food Pantry
    const upperCab = new THREE.Mesh(new THREE.BoxGeometry(counterL * 0.94, 0.56, 0.42), shellWhite);
    upperCab.position.set(counterX, 1.66, cz - 0.1);
    group.add(upperCab);
    const ovenGlass = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.3, 0.04), cyanScreen);
    ovenGlass.position.set(counterX - counterL * 0.22, 1.64, cz + 0.12);
    group.add(ovenGlass);
    const pantryGlass = new THREE.Mesh(new THREE.BoxGeometry(counterL * 0.42, 0.36, 0.03), glassPaneMat);
    pantryGlass.position.set(counterX + counterL * 0.2, 1.66, cz + 0.12);
    group.add(pantryGlass);

    // 3. Dining Mess Table with Meal Trays, Hydration Pouches, & Ergonomic Stools
    const tblL = Math.min(L * 0.64, 1.65);
    const tblZ = W * 0.22;
    const tableTop = new THREE.Mesh(new THREE.BoxGeometry(tblL, 0.06, 0.66), shellWhite);
    tableTop.position.set(0, 0.82, tblZ);
    tableTop.castShadow = true;
    group.add(tableTop);
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.16, 0.78, 12), darkAlloy);
    ped.position.set(0, 0.39, tblZ);
    group.add(ped);

    // Meal trays & hydration mugs on table
    for (const tx of [-tblL * 0.26, tblL * 0.26]) {
      const tray = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.025, 0.24), brushedSteel);
      tray.position.set(tx, 0.865, tblZ);
      group.add(tray);
      const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.09, 10), accentMat);
      mug.position.set(tx + 0.12, 0.92, tblZ - 0.06);
      group.add(mug);

      const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.06, 16), accentMat);
      seat.position.set(tx, 0.52, tblZ + 0.42);
      group.add(seat);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.055, 0.5, 10), darkAlloy);
      post.position.set(tx, 0.25, tblZ + 0.42);
      group.add(post);
    }
  } else if (zone.type === 'hygiene') {
    // Unmistakable Aerospace Bathroom / Hygiene Bay: Frosted Shower Booth + Toilet Module + Vanity Sink & Illuminated Mirror
    const stallH = Math.min(H - 0.15, 2.02);
    const showerW = Math.min(L * 0.42, 0.98);
    const showerD = Math.min(W * 0.68, 1.05);
    const showerX = -L * 0.26;

    // 1. Tiled Wet Shower Enclosure with Frosted Glass Door & Chrome Showerhead
    const showerTray = new THREE.Mesh(new THREE.BoxGeometry(showerW, 0.08, showerD), bathTileMat);
    showerTray.position.set(showerX, 0.046, -W * 0.06);
    group.add(showerTray);

    const showerBack = new THREE.Mesh(
      new THREE.BoxGeometry(showerW, stallH - 0.08, 0.06),
      bathTileMat
    );
    showerBack.position.set(showerX, 0.086 + (stallH - 0.08) / 2, -W * 0.06 - showerD / 2 + 0.03);
    group.add(showerBack);

    const showerSide = new THREE.Mesh(
      new THREE.BoxGeometry(0.055, stallH - 0.08, Math.max(0.2, showerD - 0.12)),
      glassPaneMat
    );
    showerSide.position.set(showerX + showerW / 2 - 0.03, 0.086 + (stallH - 0.08) / 2, -W * 0.06);
    group.add(showerSide);

    const showerDoor = new THREE.Mesh(
      new THREE.BoxGeometry(Math.max(0.2, showerW - 0.1), stallH - 0.14, 0.036),
      glassPaneMat
    );
    showerDoor.position.set(showerX - 0.02, 0.086 + (stallH - 0.14) / 2, -W * 0.06 + showerD / 2 - 0.02);
    group.add(showerDoor);

    // Chrome Shower Pipe & Showerhead
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.25, 10), brushedSteel);
    pipe.position.set(showerX, 1.15, -W * 0.06 - showerD / 2 + 0.1);
    group.add(pipe);
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.05, 0.06, 14), brushedSteel);
    head.rotation.x = 0.45;
    head.position.set(showerX, 1.78, -W * 0.06 - showerD / 2 + 0.18);
    group.add(head);

    // 2. White Ceramic / Composite Vacuum Toilet Module
    const toiletX = L * 0.05;
    const toiletZ = -W * 0.14;
    const toiletBase = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.42, 16), pillowMat);
    toiletBase.position.set(toiletX, 0.21, toiletZ);
    group.add(toiletBase);
    const toiletSeat = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.035, 10, 20), softTrim);
    toiletSeat.rotation.x = Math.PI / 2;
    toiletSeat.position.set(toiletX, 0.43, toiletZ);
    group.add(toiletSeat);
    const cistern = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.52, 0.18), pillowMat);
    cistern.position.set(toiletX, 0.62, toiletZ - 0.18);
    group.add(cistern);
    const privacyWall = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.45, 0.72), shellWhite);
    privacyWall.position.set(toiletX + 0.26, 0.72, toiletZ + 0.05);
    group.add(privacyWall);

    // 3. Vanity Cabinet + Oval Wash Basin + Curved Tap + LED Mirror + Towel Rail
    const vanX = L * 0.3;
    const vanZ = -W * 0.16;
    const vanity = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.82, 0.48), shellWhite);
    vanity.position.set(vanX, 0.41, vanZ);
    group.add(vanity);
    const basin = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.13, 0.12, 18), pillowMat);
    basin.position.set(vanX, 0.86, vanZ);
    group.add(basin);
    const tap = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.018, 0.16, 10), brushedSteel);
    tap.position.set(vanX, 0.96, vanZ - 0.14);
    group.add(tap);
    const mirrorFrame = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.58, 0.035), darkAlloy);
    mirrorFrame.position.set(vanX, 1.4, vanZ - 0.22);
    group.add(mirrorFrame);
    const mirrorGlass = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.52, 0.012), cyanScreen);
    mirrorGlass.position.set(vanX, 1.4, vanZ - 0.195);
    group.add(mirrorGlass);
    const towelBar = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.38, 8), brushedSteel);
    towelBar.rotation.z = Math.PI / 2;
    towelBar.position.set(vanX, 0.66, vanZ + 0.26);
    group.add(towelBar);
  } else if (zone.type === 'work') {
    const deskLen = Math.min(L - 0.18, Math.max(1.2, L * 0.88));
    const deskDepth = Math.min(0.76, W * 0.48);
    const deskZ = -W * 0.18;

    const deskTop = new THREE.Mesh(new THREE.BoxGeometry(deskLen, 0.06, deskDepth), shellWhite);
    deskTop.position.set(0, 0.78, deskZ);
    deskTop.castShadow = true;
    group.add(deskTop);

    const trimLip = new THREE.Mesh(new THREE.BoxGeometry(deskLen + 0.02, 0.03, 0.04), accentMat);
    trimLip.position.set(0, 0.76, deskZ + deskDepth / 2);
    group.add(trimLip);

    for (const lx of [-deskLen / 2 + 0.12, deskLen / 2 - 0.12]) {
      const legCol = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.74, 0.1), darkAlloy);
      legCol.position.set(lx, 0.37, deskZ - deskDepth * 0.28);
      group.add(legCol);

      const footSkid = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.05, deskDepth * 0.86), darkAlloy);
      footSkid.position.set(lx, 0.036, deskZ);
      group.add(footSkid);
    }

    const sideDrawer = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.38, deskDepth * 0.76), softTrim);
    sideDrawer.position.set(-deskLen * 0.3, 0.54, deskZ);
    group.add(sideDrawer);

    const stationCount = Math.max(1, Math.min(2, Math.floor(deskLen / 1.15)));
    const stSpacing = deskLen / stationCount;

    for (let sIdx = 0; sIdx < stationCount; sIdx++) {
      const sx = -deskLen / 2 + stSpacing / 2 + sIdx * stSpacing;

      const vesaPost = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.42, 10), brushedSteel);
      vesaPost.position.set(sx, 0.99, deskZ - deskDepth * 0.3);
      group.add(vesaPost);

      for (const mSide of [-1, 1]) {
        const scrFrame = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.28, 0.024), darkAlloy);
        scrFrame.position.set(sx + mSide * 0.24, 1.15, deskZ - deskDepth * 0.22);
        scrFrame.rotation.y = -mSide * 0.18;
        group.add(scrFrame);

        const scrPanel = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.24, 0.01), cyanScreen);
        scrPanel.position.copy(scrFrame.position);
        scrPanel.rotation.copy(scrFrame.rotation);
        scrPanel.translateZ(0.017);
        group.add(scrPanel);
      }

      const kb = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.02, 0.16), darkAlloy);
      kb.position.set(sx - 0.06, 0.82, deskZ + deskDepth * 0.16);
      group.add(kb);

      const cz = deskZ + deskDepth / 2 + 0.36;
      const seatBase = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.06, 16), cushionBlue);
      seatBase.position.set(sx, 0.48, cz);
      group.add(seatBase);

      const chairBack = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.38, 0.06), darkAlloy);
      chairBack.position.set(sx, 0.72, cz + 0.18);
      chairBack.rotation.x = -0.14;
      group.add(chairBack);

      const chairStem = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.44, 10), brushedSteel);
      chairStem.position.set(sx, 0.24, cz);
      group.add(chairStem);

      const starFoot = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.03, 12), darkAlloy);
      starFoot.position.set(sx, 0.02, cz);
      group.add(starFoot);
    }

    const scopeBase = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.06, 12), darkAlloy);
    scopeBase.position.set(deskLen * 0.4, 0.84, deskZ + 0.08);
    group.add(scopeBase);
    const scopeTube = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.24, 10), brushedSteel);
    scopeTube.position.set(deskLen * 0.4, 0.98, deskZ + 0.08);
    scopeTube.rotation.z = 0.25;
    group.add(scopeTube);
  } else if (zone.type === 'exercise') {
    const exZ = -W * 0.06;
    const deckLen = Math.min(L * 0.62, 1.78);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(deckLen, 0.11, 0.82), darkAlloy);
    deck.position.set(-L * 0.14, 0.08, exZ);
    deck.castShadow = true;
    group.add(deck);

    const belt = new THREE.Mesh(
      new THREE.BoxGeometry(deckLen * 0.88, 0.025, 0.64),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.92, transparent, opacity })
    );
    belt.position.set(-L * 0.14, 0.145, exZ);
    group.add(belt);

    const frontX = -L * 0.14 - deckLen * 0.44;
    for (const sideZ of [-0.34, 0.34]) {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.038, 1.18, 10), brushedSteel);
      mast.position.set(frontX + 0.06, 0.68, exZ + sideZ);
      mast.rotation.z = -0.18;
      group.add(mast);

      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.96, 10), accentMat);
      rail.rotation.z = Math.PI / 2;
      rail.position.set(frontX + 0.52, 0.96, exZ + sideZ);
      group.add(rail);
    }

    const crossbar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.72, 10), darkAlloy);
    crossbar.rotation.x = Math.PI / 2;
    crossbar.position.set(frontX + 0.14, 1.18, exZ);
    group.add(crossbar);

    const consoleHousing = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.3, 0.5), darkAlloy);
    consoleHousing.position.set(frontX + 0.16, 1.24, exZ);
    consoleHousing.rotation.z = -0.45;
    group.add(consoleHousing);

    const consoleScr = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.24, 0.44), cyanScreen);
    consoleScr.position.set(frontX + 0.21, 1.25, exZ);
    consoleScr.rotation.z = -0.45;
    group.add(consoleScr);

    if (L >= 2.1) {
      const bikeX = L * 0.28;
      const bikeBase = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.08, 0.38), darkAlloy);
      bikeBase.position.set(bikeX, 0.05, exZ);
      group.add(bikeBase);

      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.1, 20), brushedSteel);
      wheel.rotation.x = Math.PI / 2;
      wheel.position.set(bikeX - 0.18, 0.34, exZ);
      group.add(wheel);

      const framePost = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.68, 10), shellWhite);
      framePost.position.set(bikeX + 0.16, 0.42, exZ);
      framePost.rotation.z = -0.2;
      group.add(framePost);

      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.07, 0.18), cushionBlue);
      seat.position.set(bikeX + 0.2, 0.78, exZ);
      group.add(seat);

      const handlePost = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.56, 10), brushedSteel);
      handlePost.position.set(bikeX - 0.16, 0.64, exZ);
      handlePost.rotation.z = 0.2;
      group.add(handlePost);

      const handleBar = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.42, 10), accentMat);
      handleBar.rotation.x = Math.PI / 2;
      handleBar.position.set(bikeX - 0.22, 0.9, exZ);
      group.add(handleBar);
    }
  } else if (zone.type === 'medical') {
    const base = new THREE.Mesh(new THREE.BoxGeometry(Math.min(L * 0.68, 1.85), 0.48, 0.84), shellWhite);
    base.position.set(0, 0.34, 0.14);
    base.castShadow = true;
    group.add(base);

    const mattress = new THREE.Mesh(new THREE.BoxGeometry(Math.min(L * 0.64, 1.78), 0.13, 0.78), cushionBlue);
    mattress.position.set(0, 0.64, 0.14);
    group.add(mattress);

    const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.09, 0.56), pillowMat);
    pillow.position.set(-Math.min(L * 0.22, 0.64), 0.73, 0.14);
    group.add(pillow);

    // Side safety rails & IV drip pole
    for (const rz of [-0.42, 0.42]) {
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 1.1, 10), brushedSteel);
      rail.rotation.z = Math.PI / 2;
      rail.position.set(0, 0.8, 0.14 + rz);
      group.add(rail);
    }
    const ivPole = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.024, 1.75, 10), brushedSteel);
    ivPole.position.set(-Math.min(L * 0.32, 0.88), 0.9, -0.28);
    group.add(ivPole);
    const ivBag = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.2, 0.06), glassPaneMat);
    ivBag.position.set(-Math.min(L * 0.32, 0.88) + 0.1, 1.62, -0.28);
    group.add(ivBag);

    const crossPanel = new THREE.Mesh(
      new THREE.BoxGeometry(0.92, 0.92, 0.08),
      new THREE.MeshStandardMaterial({ map: textures.medTex, roughness: 0.3, transparent, opacity })
    );
    crossPanel.position.set(-L * 0.18, 1.38, -W * 0.36);
    group.add(crossPanel);

    const ecgMonitor = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.46, 0.08), ecgScreen);
    ecgMonitor.position.set(L * 0.24, 1.42, -W * 0.34);
    group.add(ecgMonitor);

    const lampArm = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.68, 8), brushedSteel);
    lampArm.position.set(0, 1.75, 0.14);
    group.add(lampArm);
    const lampHead = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.08, 18), shellWhite);
    lampHead.position.set(0, 1.4, 0.14);
    group.add(lampHead);
  } else if (zone.type === 'storage') {
    const cols = Math.max(1, Math.min(3, Math.floor(L / 0.82)));
    const rackH = Math.min(H - 0.18, 1.95);
    const bagColors = [0x38bdf8, 0xf59e0b, 0xe2e8f0, 0x64748b];

    for (let i = 0; i < cols; i++) {
      const sx = -L / 2 + 0.38 + i * ((L - 0.42) / cols);
      for (const px of [-0.28, 0.28]) {
        for (const pz of [-W * 0.3, W * 0.3]) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.05, rackH, 0.05), darkAlloy);
          post.position.set(sx + px, rackH / 2, pz);
          group.add(post);
        }
      }
      for (let sh = 0; sh < 3; sh++) {
        const sy = 0.25 + sh * (rackH * 0.3);
        const shelf = new THREE.Mesh(
          new THREE.BoxGeometry(0.62, 0.04, Math.min(W * 0.7, 1.05)),
          brushedSteel
        );
        shelf.position.set(sx, sy, 0);
        group.add(shelf);

        const bag = new THREE.Mesh(
          new THREE.BoxGeometry(0.52, 0.34, Math.min(W * 0.58, 0.88)),
          new THREE.MeshStandardMaterial({
            color: bagColors[(i + sh) % bagColors.length],
            roughness: 0.6,
            transparent,
            opacity,
          })
        );
        bag.position.set(sx, sy + 0.19, 0);
        bag.castShadow = true;
        group.add(bag);

        const strap = new THREE.Mesh(
          new THREE.BoxGeometry(0.54, 0.04, 0.14),
          darkAlloy
        );
        strap.position.set(sx, sy + 0.24, 0);
        group.add(strap);
      }
    }
  } else if (zone.type === 'life_support') {
    for (const tx of [-L * 0.22, L * 0.14]) {
      const tank = new THREE.Mesh(
        new THREE.CylinderGeometry(0.28, 0.28, Math.min(H - 0.35, 1.75), 20),
        shellWhite
      );
      tank.position.set(tx, Math.min(H - 0.35, 1.75) / 2 + 0.1, -W * 0.12);
      tank.castShadow = true;
      group.add(tank);

      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.29, 0.14, 20), accentMat);
      band.position.set(tx, 1.15, -W * 0.12);
      group.add(band);
    }
    const consoleBox = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.35, 0.48), darkAlloy);
    consoleBox.position.set(L * 0.32, 0.68, W * 0.1);
    group.add(consoleBox);
    const gauge = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.34, 0.04), cyanScreen);
    gauge.position.set(L * 0.32, 1.12, W * 0.35);
    group.add(gauge);
  } else if (zone.type === 'power') {
    const rack = new THREE.Mesh(
      new THREE.BoxGeometry(L * 0.72, Math.min(H - 0.2, 1.9), W * 0.58),
      darkAlloy
    );
    rack.position.y = Math.min(H - 0.2, 1.9) / 2;
    group.add(rack);
    for (let i = 0; i < 4; i++) {
      const blade = new THREE.Mesh(
        new THREE.BoxGeometry(L * 0.62, 0.24, W * 0.64),
        i % 2 === 0 ? brushedSteel : accentMat
      );
      blade.position.y = 0.35 + i * 0.36;
      group.add(blade);
    }
  } else {
    // Airlock & EVA Suit Lock or Radiation Shelter
    const arch = new THREE.Mesh(
      new THREE.BoxGeometry(L * 0.78, Math.min(H - 0.15, 2.0), W * 0.68),
      shellWhite
    );
    arch.position.y = Math.min(H - 0.15, 2.0) / 2;
    group.add(arch);
    const portal = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.44, 0.16, 24), accentMat);
    portal.rotation.x = Math.PI / 2;
    portal.position.set(0, 1.05, W * 0.35);
    group.add(portal);
    const lockWheel = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.03, 10, 20), brushedSteel);
    lockWheel.position.set(0, 1.05, W * 0.44);
    group.add(lockWheel);
  }

  return outerGroup;
}
