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
  hullRoughnessTex: THREE.DataTexture;
  linerTex: THREE.CanvasTexture;
  linerNormalTex: THREE.DataTexture;
  brushedMetalTex: THREE.CanvasTexture;
  brushedMetalNormalTex: THREE.DataTexture;
  darkAlloyTex: THREE.CanvasTexture;
  brassTex: THREE.CanvasTexture;
  marbleTex: THREE.CanvasTexture;
  cushionTex: THREE.CanvasTexture;
  cushionNormalTex: THREE.DataTexture;
  linenTex: THREE.CanvasTexture;
  treadBeltTex: THREE.CanvasTexture;
  cargoBagTex: THREE.CanvasTexture;
  shieldQuiltTex: THREE.CanvasTexture;
  batteryBladeTex: THREE.CanvasTexture;
  airlockDoorTex: THREE.CanvasTexture;
  floorTex: THREE.CanvasTexture;
  goldFoilTex: THREE.CanvasTexture;
  goldFoilBumpTex: THREE.DataTexture;
  solarTex: THREE.CanvasTexture;
  phasedArrayTex: THREE.CanvasTexture;
  medTex: THREE.CanvasTexture;
  workScreenTex: THREE.CanvasTexture;
  ecgScreenTex: THREE.CanvasTexture;
  exerciseScreenTex: THREE.CanvasTexture;
  eclssScreenTex: THREE.CanvasTexture;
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
  return wrapCanvasTexture(getHullPixelAssets().albedoCanvas, { repeat: true, srgb: true });
}

export function createAcousticLinerTexture(): THREE.CanvasTexture {
  const canvas = getCachedCanvas('liner_metallic_wall_v1', () => {
    const size = 512;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;

    // Medium-slate brushed metallic interior bulkhead plates (non-reflective, brightly readable)
    ctx.fillStyle = '#55677e';
    ctx.fillRect(0, 0, size, size);

    const panelW = 128;
    const panelH = 128;
    for (let y = 0; y < size; y += panelH) {
      for (let x = 0; x < size; x += panelW) {
        const tone = (((x * 7 + y * 13) % 11) - 5) * 1.6;
        const g = ctx.createLinearGradient(x, y, x + panelW, y + panelH);
        g.addColorStop(0, `rgb(${Math.round(92 + tone)}, ${Math.round(110 + tone)}, ${Math.round(132 + tone)})`);
        g.addColorStop(0.5, `rgb(${Math.round(80 + tone)}, ${Math.round(97 + tone)}, ${Math.round(118 + tone)})`);
        g.addColorStop(1, `rgb(${Math.round(70 + tone)}, ${Math.round(86 + tone)}, ${Math.round(106 + tone)})`);
        ctx.fillStyle = g;
        ctx.fillRect(x + 2, y + 2, panelW - 4, panelH - 4);

        // Recessed stiffener rib channel inside each bulkhead bay
        ctx.fillStyle = 'rgba(28, 39, 54, 0.28)';
        ctx.fillRect(x + 14, y + 18, 12, panelH - 36);
        ctx.fillRect(x + panelW - 26, y + 18, 12, panelH - 36);

        // Subtle machined edge chamfer & deep panel seam
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 3, y + 3, panelW - 6, panelH - 6);
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.72)';
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 1, y + 1, panelW - 2, panelH - 2);

        // Countersunk perimeter rivets
        ctx.fillStyle = 'rgba(148, 163, 184, 0.34)';
        for (const rx of [x + 10, x + panelW * 0.5, x + panelW - 10]) {
          for (const ry of [y + 10, y + panelH - 10]) {
            ctx.beginPath();
            ctx.arc(rx, ry, 1.8, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }

    // Fine directional horizontal brushed metal micro-streaks
    for (let i = 0; i < 1600; i++) {
      const bx = (i * 173) % size;
      const by = (i * 61) % size;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(203, 213, 225, 0.045)' : 'rgba(15, 23, 42, 0.06)';
      ctx.fillRect(bx, by, 26 + (i % 44), 1);
    }
    return c;
  });
  return wrapCanvasTexture(canvas, { repeat: true, srgb: true });
}

export function createDeckFloorTexture(): THREE.CanvasTexture {
  const canvas = getCachedCanvas('floor_metallic_v3', () => {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 1024;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#6c7787';
    ctx.fillRect(0, 0, 1024, 1024);

    for (let y = 0; y < 1024; y += 128) {
      for (let x = 0; x < 1024; x += 128) {
        const seed = ((x * 5 + y * 11) % 13) - 6;
        const base = 116 + seed;
        const grad = ctx.createLinearGradient(x, y, x + 128, y + 128);
        grad.addColorStop(0, `rgb(${base + 12}, ${base + 17}, ${base + 24})`);
        grad.addColorStop(0.55, `rgb(${base}, ${base + 5}, ${base + 12})`);
        grad.addColorStop(1, `rgb(${base - 10}, ${base - 6}, ${base + 2})`);
        ctx.fillStyle = grad;
        ctx.fillRect(x + 2, y + 2, 124, 124);

        ctx.strokeStyle = 'rgba(226, 232, 240, 0.32)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x + 3.5, y + 3.5, 121, 121);

        ctx.strokeStyle = 'rgba(24, 34, 48, 0.65)';
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 1, y + 1, 126, 126);

        // Subtle brushed deck fastener dots & traction ribs
        ctx.fillStyle = 'rgba(40, 52, 68, 0.42)';
        for (let py = y + 20; py < y + 112; py += 22) {
          for (let px = x + 20; px < x + 112; px += 22) {
            ctx.fillRect(px, py, 7, 2.5);
          }
        }
      }
    }

    for (let i = 0; i < 1800; i++) {
      const bx = (i * 179) % 1024;
      const by = (i * 67) % 1024;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.045)' : 'rgba(15,23,42,0.045)';
      ctx.fillRect(bx, by, 32 + (i % 48), 1);
    }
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
  const canvas = getCachedCanvas('solar_hd_v2', () => {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 512;
    const ctx = c.getContext('2d')!;
    const bg = ctx.createLinearGradient(0, 0, 1024, 512);
    bg.addColorStop(0, '#0c234d');
    bg.addColorStop(0.5, '#17407d');
    bg.addColorStop(1, '#0b1e42');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 1024, 512);

    // Subtle silicon wafer sheen variation per cell
    for (let y = 0; y < 512; y += 64) {
      for (let x = 0; x < 1024; x += 64) {
        const tint = ((x * 3 + y * 5) % 13) - 6;
        ctx.fillStyle = `rgba(${22 + tint}, ${66 + tint * 2}, ${134 + tint * 3}, 0.55)`;
        ctx.fillRect(x + 2, y + 2, 60, 60);
      }
    }

    // Crisp silver tabbing busbars
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2.5;
    for (let x = 0; x <= 1024; x += 64) {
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
    ctx.strokeStyle = 'rgba(241, 245, 249, 0.34)';
    ctx.lineWidth = 1;
    for (let x = 16; x < 1024; x += 16) {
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

export function createTelemetryScreenTexture(
  kind: 'work' | 'ecg' | 'exercise' | 'eclss'
): THREE.CanvasTexture {
  const canvas = getCachedCanvas(`screen_hd_v2_${kind}`, () => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 320;
    const ctx = c.getContext('2d')!;
    const bg = ctx.createLinearGradient(0, 0, 0, 320);
    bg.addColorStop(0, '#040d1a');
    bg.addColorStop(1, '#07172b');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 512, 320);

    // Subtle glass scanlines
    ctx.fillStyle = 'rgba(148, 163, 184, 0.04)';
    for (let sy = 4; sy < 320; sy += 4) {
      ctx.fillRect(0, sy, 512, 1);
    }
    ctx.strokeStyle = '#1e3a5f';
    ctx.lineWidth = 4;
    ctx.strokeRect(6, 6, 500, 308);

    // Top status header bar
    ctx.fillStyle = '#0c223d';
    ctx.fillRect(14, 14, 484, 28);

    if (kind === 'ecg') {
      ctx.strokeStyle = 'rgba(34, 197, 94, 0.14)';
      ctx.lineWidth = 1;
      for (let gx = 24; gx < 500; gx += 24) {
        ctx.beginPath();
        ctx.moveTo(gx, 48);
        ctx.lineTo(gx, 304);
        ctx.stroke();
      }
      for (let gy = 48; gy < 304; gy += 24) {
        ctx.beginPath();
        ctx.moveTo(16, gy);
        ctx.lineTo(496, gy);
        ctx.stroke();
      }
      // Lead I ECG green waveform
      ctx.strokeStyle = '#22c55e';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(20, 128);
      for (let x = 20; x < 340; x += 56) {
        ctx.lineTo(x + 14, 128);
        ctx.lineTo(x + 22, 102);
        ctx.lineTo(x + 28, 162);
        ctx.lineTo(x + 36, 68);
        ctx.lineTo(x + 44, 140);
        ctx.lineTo(x + 56, 128);
      }
      ctx.stroke();
      // Pleth SpO2 cyan trace
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(20, 232);
      for (let x = 20; x < 340; x += 48) {
        ctx.quadraticCurveTo(x + 16, 184, x + 28, 224);
        ctx.quadraticCurveTo(x + 36, 206, x + 48, 232);
      }
      ctx.stroke();
      // Right-hand vital tiles
      ctx.fillStyle = '#22c55e';
      ctx.fillRect(366, 62, 118, 44);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(366, 122, 118, 44);
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(366, 182, 118, 44);
      ctx.fillStyle = '#0f2942';
      ctx.fillRect(366, 240, 118, 48);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(24, 21, 142, 14);
      ctx.fillStyle = '#22c55e';
      ctx.fillRect(390, 21, 94, 14);
    } else if (kind === 'exercise') {
      // Telemetry fitness zone histogram + pace curve
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(24, 21, 156, 14);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(388, 21, 96, 14);

      const zoneColors = ['#38bdf8', '#22c55e', '#f59e0b', '#ef4444'];
      for (let b = 0; b < 8; b++) {
        const bh = 58 + ((b * 37) % 116);
        ctx.fillStyle = zoneColors[b % zoneColors.length];
        ctx.fillRect(30 + b * 36, 276 - bh, 24, bh);
      }
      // Target cadence curve
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(28, 120);
      ctx.bezierCurveTo(110, 68, 210, 144, 310, 82);
      ctx.stroke();

      // Right-hand HR / Wattage readout blocks
      ctx.fillStyle = '#0d2642';
      ctx.fillRect(344, 58, 140, 230);
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(358, 74, 112, 40);
      ctx.fillStyle = '#22c55e';
      ctx.fillRect(358, 130, 112, 40);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(358, 186, 86, 22);
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(358, 224, 102, 22);
    } else if (kind === 'eclss') {
      // Environmental life-support O2 / CO2 / Pressure gauges
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(24, 21, 168, 14);
      ctx.fillStyle = '#10b981';
      ctx.fillRect(382, 21, 102, 14);

      for (const [gx, col] of [
        [108, '#38bdf8'],
        [256, '#10b981'],
        [404, '#f59e0b'],
      ] as const) {
        ctx.strokeStyle = '#1e3a5f';
        ctx.lineWidth = 10;
        ctx.beginPath();
        ctx.arc(gx, 136, 52, Math.PI * 0.78, Math.PI * 2.22);
        ctx.stroke();
        ctx.strokeStyle = col;
        ctx.lineWidth = 10;
        ctx.beginPath();
        ctx.arc(gx, 136, 52, Math.PI * 0.78, Math.PI * 1.85);
        ctx.stroke();
        ctx.fillStyle = col;
        ctx.fillRect(gx - 28, 130, 56, 14);
      }
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = '#0d2642';
        ctx.fillRect(28 + i * 118, 222, 104, 62);
        ctx.fillStyle = i === 2 ? '#f59e0b' : '#10b981';
        ctx.fillRect(38 + i * 118, 258, 84, 14);
      }
    } else {
      // Crisp mission telemetry UI grid + orbital track + system meters
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
      ctx.lineWidth = 1;
      for (let gx = 32; gx < 310; gx += 32) {
        ctx.beginPath();
        ctx.moveTo(gx, 48);
        ctx.lineTo(gx, 296);
        ctx.stroke();
      }
      for (let gy = 56; gy < 296; gy += 32) {
        ctx.beginPath();
        ctx.moveTo(20, gy);
        ctx.lineTo(310, gy);
        ctx.stroke();
      }
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.ellipse(166, 168, 118, 66, -0.24, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#0ea5e9';
      ctx.beginPath();
      ctx.arc(166, 168, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.arc(266, 130, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(24, 21, 188, 14);
      ctx.fillStyle = '#10b981';
      ctx.fillRect(408, 21, 76, 14);
      for (let i = 0; i < 5; i++) {
        ctx.fillStyle = '#0d2642';
        ctx.fillRect(328, 56 + i * 48, 160, 34);
        ctx.fillStyle = i % 2 === 0 ? '#38bdf8' : '#10b981';
        ctx.fillRect(336, 64 + i * 48, 56 + ((i * 29) % 86), 18);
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

const cachedNormalBuffers: Partial<Record<string, Uint8Array>> = {};

function buildNormalDataTextureFromHeight(
  cacheKey: string,
  height: Float32Array,
  size: number,
  strength: number
): THREE.DataTexture {
  let data = cachedNormalBuffers[cacheKey];
  if (!data) {
    data = new Uint8Array(size * size * 4);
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
    cachedNormalBuffers[cacheKey] = data;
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
  return buildNormalDataTextureFromHeight('mars', assets.heightField, assets.size, 3.8);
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
  return buildNormalDataTextureFromHeight('rock', assets.heightField, assets.size, 4.4);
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
  return buildNormalDataTextureFromHeight('concrete', assets.heightField, assets.size, 3.2);
}

interface HullPixelAssets {
  albedoCanvas: HTMLCanvasElement;
  heightField: Float32Array;
  roughnessData: Uint8Array;
  size: number;
}

let cachedHullPixelAssets: HullPixelAssets | null = null;

function getHullPixelAssets(): HullPixelAssets {
  if (cachedHullPixelAssets) return cachedHullPixelAssets;
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const px = img.data;
  const heightField = new Float32Array(size * size);
  const roughnessData = new Uint8Array(size * size * 4);

  const panelW = 128;
  const panelH = 64;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const row = Math.floor(y / panelH);
    const py = y % panelH;
    const rowShift = (row % 2) * (panelW / 2);

    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const sx = (x + rowShift) % size;
      const col = Math.floor(sx / panelW);
      const lx = sx % panelW;

      const panelHash = hash2D(col, row, 16, 409);
      const brushFine = tileValueNoise(u * 2, v * 16, 64, 131);
      const brushStreak = tileValueNoise(u, v * 28, 32, 277);
      const patina = tileFbm(u, v, 6, 3, 503);

      // Panel seam groove & 3D directional chamfer bevel
      const isGroove = lx < 2 || lx >= panelW - 1 || py < 2 || py >= panelH - 1;
      const isBrightBevel = !isGroove && (lx === 2 || py === 2);
      const isDarkBevel = !isGroove && (lx === panelW - 2 || py === panelH - 2);

      // Flush countersunk machined rivets along top & bottom edges of each panel
      let rivetState = 0; // 0=none, 1=head, -1=socket
      if (!isGroove && (py <= 8 || py >= panelH - 8)) {
        const targetY = py <= 8 ? 5.5 : panelH - 5.5;
        for (const rx of [10, 38, 64, 90, 118]) {
          const d2 = (lx - rx) * (lx - rx) + (py - targetY) * (py - targetY);
          if (d2 <= 1.6) {
            rivetState = 1;
            break;
          } else if (d2 <= 3.6) {
            rivetState = -1;
            break;
          }
        }
      }

      let h = 0.62 + (brushFine - 0.5) * 0.05 + (brushStreak - 0.5) * 0.04;
      if (isGroove) h = 0.14;
      else if (isBrightBevel) h = 0.88;
      else if (isDarkBevel) h = 0.36;
      else if (rivetState === 1) h = 0.96;
      else if (rivetState === -1) h = 0.32;
      heightField[idx] = h;

      // Light ice-blue anodized aerospace hull plating (distinct against dark space, matte-satin finish)
      const plateTone = (panelHash - 0.5) * 16 + (patina - 0.5) * 10;
      const brushDelta = (brushFine - 0.5) * 10 + (brushStreak - 0.5) * 8;
      let r = 158 + plateTone * 0.85 + brushDelta;
      let g = 192 + plateTone * 0.95 + brushDelta;
      let b = 228 + plateTone * 1.05 + brushDelta;

      if (isGroove) {
        r *= 0.56;
        g *= 0.6;
        b *= 0.66;
      } else if (isBrightBevel) {
        r += 22;
        g += 24;
        b += 26;
      } else if (isDarkBevel) {
        r *= 0.82;
        g *= 0.84;
        b *= 0.88;
      } else if (rivetState === 1) {
        r += 24;
        g += 24;
        b += 24;
      } else if (rivetState === -1) {
        r *= 0.72;
        g *= 0.75;
        b *= 0.8;
      }

      const p4 = idx * 4;
      px[p4] = Math.max(0, Math.min(255, Math.round(r)));
      px[p4 + 1] = Math.max(0, Math.min(255, Math.round(g)));
      px[p4 + 2] = Math.max(0, Math.min(255, Math.round(b)));
      px[p4 + 3] = 255;

      const rough = isGroove
        ? 0.92
        : rivetState === 1
        ? 0.68
        : Math.max(0.68, Math.min(0.86, 0.76 + (panelHash - 0.5) * 0.08 + (brushStreak - 0.5) * 0.06));
      const rByte = Math.round(rough * 255);
      roughnessData[p4] = rByte;
      roughnessData[p4 + 1] = rByte;
      roughnessData[p4 + 2] = rByte;
      roughnessData[p4 + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  cachedHullPixelAssets = { albedoCanvas: c, heightField, roughnessData, size };
  return cachedHullPixelAssets;
}

function createHullNormalTexture(): THREE.DataTexture {
  const assets = getHullPixelAssets();
  return buildNormalDataTextureFromHeight('hull', assets.heightField, assets.size, 2.9);
}

function createHullRoughnessTexture(): THREE.DataTexture {
  const assets = getHullPixelAssets();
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

let cachedLinerHeightField: Float32Array | null = null;

function createLinerNormalTexture(): THREE.DataTexture {
  const size = 256;
  if (!cachedLinerHeightField) {
    const h = new Float32Array(size * size);
    const panelSize = 64;
    for (let y = 0; y < size; y++) {
      const py = y % panelSize;
      for (let x = 0; x < size; x++) {
        const px = x % panelSize;
        const isSeam = px < 2 || px >= panelSize - 1 || py < 2 || py >= panelSize - 1;
        const isBevel = !isSeam && (px === 2 || py === 2 || px === panelSize - 2 || py === panelSize - 2);
        const isRib =
          !isSeam &&
          py >= 9 &&
          py <= panelSize - 10 &&
          ((px >= 7 && px <= 13) || (px >= panelSize - 14 && px <= panelSize - 8));
        const grain = (hash2D(x, Math.floor(y / 2), size, 307) - 0.5) * 0.06;
        let val = 0.64 + grain;
        if (isSeam) val = 0.14;
        else if (isBevel) val = 0.78;
        else if (isRib) val = 0.42;
        h[y * size + x] = Math.max(0, Math.min(1, val));
      }
    }
    cachedLinerHeightField = h;
  }
  return buildNormalDataTextureFromHeight('liner_metal_v1', cachedLinerHeightField, size, 2.6);
}

interface BrushedMetalPixelAssets {
  albedoCanvas: HTMLCanvasElement;
  heightField: Float32Array;
  size: number;
}

let cachedBrushedMetalAssets: BrushedMetalPixelAssets | null = null;

function getBrushedMetalAssets(): BrushedMetalPixelAssets {
  if (cachedBrushedMetalAssets) return cachedBrushedMetalAssets;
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
    const py = y % 128;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const lx = x % 256;
      const idx = y * size + x;
      const streak = tileValueNoise(u * 1.5, v * 32, 48, 521);
      const micro = tileValueNoise(u * 4, v * 48, 96, 631);
      const broad = tileFbm(u, v, 4, 3, 743);
      const seam = lx < 2 || py < 2;
      const delta = (streak - 0.5) * 26 + (micro - 0.5) * 14 + (broad - 0.5) * 12;
      const tone = seam ? 98 : 178 + delta;

      heightField[idx] = seam ? 0.18 : Math.max(0, Math.min(1, 0.62 + (streak - 0.5) * 0.22 + (micro - 0.5) * 0.1));
      const p4 = idx * 4;
      px[p4] = Math.max(0, Math.min(255, Math.round(tone * 0.96)));
      px[p4 + 1] = Math.max(0, Math.min(255, Math.round(tone * 0.99)));
      px[p4 + 2] = Math.max(0, Math.min(255, Math.round(tone * 1.03)));
      px[p4 + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  cachedBrushedMetalAssets = { albedoCanvas: c, heightField, size };
  return cachedBrushedMetalAssets;
}

function createBrushedMetalTexture(): THREE.CanvasTexture {
  return wrapCanvasTexture(getBrushedMetalAssets().albedoCanvas, { repeat: true, srgb: true });
}

function createBrushedMetalNormalTexture(): THREE.DataTexture {
  const assets = getBrushedMetalAssets();
  return buildNormalDataTextureFromHeight('brushed_metal', assets.heightField, assets.size, 1.8);
}

function createDarkAlloyTexture(): THREE.CanvasTexture {
  const canvas = getCachedCanvas('dark_alloy_hd_v1', () => {
    const size = 256;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(size, size);
    const px = img.data;
    for (let y = 0; y < size; y++) {
      const v = y / size;
      const py = y % 128;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const lx = x % 128;
        const bead = tileValueNoise(u, v, 72, 419);
        const streak = tileValueNoise(u, v * 16, 32, 509);
        const seam = lx < 2 || py < 2;
        const base = seam ? 28 : 54 + (bead - 0.5) * 14 + (streak - 0.5) * 10;
        const p4 = (y * size + x) * 4;
        px[p4] = Math.max(0, Math.min(255, Math.round(base * 0.88)));
        px[p4 + 1] = Math.max(0, Math.min(255, Math.round(base)));
        px[p4 + 2] = Math.max(0, Math.min(255, Math.round(base * 1.18)));
        px[p4 + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return c;
  });
  return wrapCanvasTexture(canvas, { repeat: true, srgb: true });
}

function createBrassTexture(): THREE.CanvasTexture {
  const canvas = getCachedCanvas('brass_hd_v1', () => {
    const size = 256;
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
        const streak = tileValueNoise(u * 2, v * 28, 48, 811);
        const patina = tileFbm(u, v, 5, 3, 887);
        const d = (streak - 0.5) * 24 + (patina - 0.5) * 18;
        const p4 = (y * size + x) * 4;
        px[p4] = Math.max(0, Math.min(255, Math.round(196 + d)));
        px[p4 + 1] = Math.max(0, Math.min(255, Math.round(150 + d * 0.8)));
        px[p4 + 2] = Math.max(0, Math.min(255, Math.round(64 + d * 0.45)));
        px[p4 + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return c;
  });
  return wrapCanvasTexture(canvas, { repeat: true, srgb: true });
}

function createMarbleTexture(): THREE.CanvasTexture {
  const canvas = getCachedCanvas('marble_stone_hd_v1', () => {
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
        const warpX = tileFbm(u, v, 3, 4, 313) * 0.34;
        const warpY = tileFbm(u + 0.31, v + 0.17, 3, 4, 467) * 0.34;
        const cloud = tileFbm(u + warpX * 0.5, v + warpY * 0.5, 4, 4, 599);

        // Primary diagonal branching mineral veins + secondary hairline fissures
        const band1 = Math.sin((u * 2.0 + v * 1.4 + warpX * 2.6 + warpY * 1.8) * Math.PI * 2);
        const veinMain = Math.pow(1.0 - Math.abs(band1), 10.0);
        const band2 = Math.sin((u * 3.0 - v * 2.2 + warpY * 3.2) * Math.PI * 2);
        const veinFine = Math.pow(1.0 - Math.abs(band2), 14.0) * 0.65;
        const mineralSpeck = (tileValueNoise(u, v, 64, 719) - 0.5) * 6;

        // Soft warm alabaster-slate marble base with charcoal & warm taupe veins
        let r = 198 + (cloud - 0.5) * 26 + mineralSpeck;
        let g = 200 + (cloud - 0.5) * 24 + mineralSpeck;
        let b = 203 + (cloud - 0.5) * 22 + mineralSpeck;

        const veinStrength = Math.min(1, veinMain * 0.78 + veinFine * 0.45);
        r = r * (1 - veinStrength) + 74 * veinStrength;
        g = g * (1 - veinStrength) + 80 * veinStrength;
        b = b * (1 - veinStrength) + 92 * veinStrength;

        // Subtle warm golden-taupe accent trace inside main vein core
        const warmCore = Math.pow(veinMain, 2.4) * 0.32;
        r += warmCore * 48;
        g += warmCore * 28;
        b -= warmCore * 10;

        const p4 = (y * size + x) * 4;
        px[p4] = Math.max(0, Math.min(255, Math.round(r)));
        px[p4 + 1] = Math.max(0, Math.min(255, Math.round(g)));
        px[p4 + 2] = Math.max(0, Math.min(255, Math.round(b)));
        px[p4 + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return c;
  });
  return wrapCanvasTexture(canvas, { repeat: true, srgb: true });
}

interface CushionPixelAssets {
  albedoCanvas: HTMLCanvasElement;
  heightField: Float32Array;
  size: number;
}

let cachedCushionAssets: CushionPixelAssets | null = null;

function getCushionAssets(): CushionPixelAssets {
  if (cachedCushionAssets) return cachedCushionAssets;
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const px = img.data;
  const heightField = new Float32Array(size * size);
  const cell = 64;

  for (let y = 0; y < size; y++) {
    const py = y % cell;
    const ny = (py / cell) * Math.PI;
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const pxCoord = x % cell;
      const nx = (pxCoord / cell) * Math.PI;
      const u = x / size;
      const idx = y * size + x;

      // Woven fabric warp/weft crosshatch + tufted cushion swell
      const weave = 0.5 + 0.5 * Math.sin(x * 1.45) * Math.sin(y * 1.45);
      const slub = tileValueNoise(u, v, 32, 337);
      const puff = Math.pow(Math.sin(nx) * Math.sin(ny), 0.42);
      const seam = pxCoord < 2 || pxCoord >= cell - 1 || py < 2 || py >= cell - 1;
      const h = seam ? 0.16 : 0.34 + puff * 0.54 + weave * 0.12;
      heightField[idx] = h;

      const delta = (puff - 0.65) * 18 + (weave - 0.5) * 12 + (slub - 0.5) * 10 - (seam ? 18 : 0);
      const p4 = idx * 4;
      px[p4] = Math.max(0, Math.min(255, Math.round(35 + delta)));
      px[p4 + 1] = Math.max(0, Math.min(255, Math.round(56 + delta * 1.1)));
      px[p4 + 2] = Math.max(0, Math.min(255, Math.round(86 + delta * 1.3)));
      px[p4 + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  cachedCushionAssets = { albedoCanvas: c, heightField, size };
  return cachedCushionAssets;
}

function createCushionTexture(): THREE.CanvasTexture {
  return wrapCanvasTexture(getCushionAssets().albedoCanvas, { repeat: true, srgb: true });
}

function createCushionNormalTexture(): THREE.DataTexture {
  const assets = getCushionAssets();
  return buildNormalDataTextureFromHeight('cushion_fabric_v1', assets.heightField, assets.size, 2.4);
}

function createLinenTexture(): THREE.CanvasTexture {
  const canvas = getCachedCanvas('linen_fabric_v1', () => {
    const size = 256;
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
        const warp = Math.sin(x * 1.6);
        const weft = Math.sin(y * 1.6);
        const fold = Math.sin(v * Math.PI * 4) * 5;
        const slub = (tileValueNoise(u, v, 24, 619) - 0.5) * 12;
        const delta = warp * 4 + weft * 4 + fold + slub;
        const p4 = (y * size + x) * 4;
        px[p4] = Math.max(0, Math.min(255, Math.round(196 + delta)));
        px[p4 + 1] = Math.max(0, Math.min(255, Math.round(204 + delta)));
        px[p4 + 2] = Math.max(0, Math.min(255, Math.round(214 + delta)));
        px[p4 + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    // Subtle stitched hem lines
    ctx.strokeStyle = 'rgba(100, 116, 139, 0.25)';
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.5;
    ctx.strokeRect(8, 8, size - 16, size - 16);
    return c;
  });
  return wrapCanvasTexture(canvas, { repeat: true, srgb: true });
}

function createTreadBeltTexture(): THREE.CanvasTexture {
  const canvas = getCachedCanvas('tread_belt_v1', () => {
    const size = 256;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#151c26';
    ctx.fillRect(0, 0, size, size);

    // Vulcanized rubber tread slats & safety yellow edge stripes
    for (let x = 0; x < size; x += 16) {
      ctx.fillStyle = '#1e2736';
      ctx.fillRect(x + 2, 18, 10, size - 36);
      ctx.fillStyle = '#0c1118';
      ctx.fillRect(x + 12, 18, 4, size - 36);
    }
    ctx.fillStyle = '#d97706';
    ctx.fillRect(0, 6, size, 6);
    ctx.fillRect(0, size - 12, size, 6);
    ctx.fillStyle = 'rgba(226, 232, 240, 0.32)';
    ctx.fillRect(0, size * 0.5 - 2, size, 4);
    return c;
  });
  return wrapCanvasTexture(canvas, { repeat: true, srgb: true });
}

function createCargoBagTexture(): THREE.CanvasTexture {
  const canvas = getCachedCanvas('cargo_bag_ripstop_v1', () => {
    const size = 256;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#cfd7e2';
    ctx.fillRect(0, 0, size, size);

    // Ripstop nylon cross-grid
    ctx.strokeStyle = 'rgba(30, 41, 59, 0.16)';
    ctx.lineWidth = 1;
    for (let i = 0; i < size; i += 16) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(size, i);
      ctx.stroke();
    }
    // Reinforced stitched panel seams & cargo manifest label patch
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.36)';
    ctx.lineWidth = 3;
    ctx.strokeRect(10, 10, size - 20, size - 20);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.24)';
    ctx.fillRect(28, 36, size - 56, 18);
    ctx.fillStyle = 'rgba(248, 250, 252, 0.52)';
    ctx.fillRect(88, 92, 80, 44);
    ctx.fillStyle = 'rgba(51, 65, 85, 0.48)';
    ctx.fillRect(98, 106, 60, 6);
    ctx.fillRect(98, 118, 42, 5);
    return c;
  });
  return wrapCanvasTexture(canvas, { srgb: true });
}

function createShieldQuiltTexture(): THREE.CanvasTexture {
  const canvas = getCachedCanvas('shield_quilt_dark_v1', () => {
    const size = 256;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#384556';
    ctx.fillRect(0, 0, size, size);

    // Dark Kevlar / boron-polyethylene storm-shield quilted cells (zero white)
    const cell = 64;
    for (let y = 0; y < size; y += cell) {
      for (let x = 0; x < size; x += cell) {
        const g = ctx.createRadialGradient(x + 32, y + 28, 4, x + 32, y + 32, 42);
        g.addColorStop(0, '#4f5f75');
        g.addColorStop(0.7, '#3c495b');
        g.addColorStop(1, '#293444');
        ctx.fillStyle = g;
        ctx.fillRect(x + 2, y + 2, cell - 4, cell - 4);
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.72)';
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 1, y + 1, cell - 2, cell - 2);
      }
    }
    return c;
  });
  return wrapCanvasTexture(canvas, { repeat: true, srgb: true });
}

function createBatteryBladeTexture(): THREE.CanvasTexture {
  const canvas = getCachedCanvas('battery_blade_v1', () => {
    const size = 256;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#2e3a4a';
    ctx.fillRect(0, 0, size, size);

    // PDU module faceplates + cooling louver slots + status LEDs
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 4;
    ctx.strokeRect(8, 8, size - 16, size - 16);
    for (let lx = 24; lx < 168; lx += 14) {
      ctx.fillStyle = '#111827';
      ctx.fillRect(lx, 34, 8, size - 68);
    }
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(184, 34, 52, size - 68);
    ctx.fillStyle = '#22c55e';
    ctx.fillRect(194, 54, 14, 14);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(214, 54, 14, 14);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(194, 88, 34, 8);
    return c;
  });
  return wrapCanvasTexture(canvas, { srgb: true });
}

function createAirlockDoorTexture(): THREE.CanvasTexture {
  const canvas = getCachedCanvas('airlock_door_v1', () => {
    const size = 256;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#2a3544';
    ctx.fillRect(0, 0, size, size);

    const cx = 128;
    const cy = 128;
    const rad = ctx.createRadialGradient(cx, cy, 12, cx, cy, 118);
    rad.addColorStop(0, '#475569');
    rad.addColorStop(0.65, '#334155');
    rad.addColorStop(1, '#1e293b');
    ctx.fillStyle = rad;
    ctx.beginPath();
    ctx.arc(cx, cy, 116, 0, Math.PI * 2);
    ctx.fill();

    // Concentric O-ring seal groove & radial locking sectors
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(cx, cy, 98, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 4;
    ctx.setLineDash([14, 10]);
    ctx.beginPath();
    ctx.arc(cx, cy, 82, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 28, cy + Math.sin(a) * 28);
      ctx.lineTo(cx + Math.cos(a) * 94, cy + Math.sin(a) * 94);
      ctx.stroke();
    }
    return c;
  });
  return wrapCanvasTexture(canvas, { srgb: true });
}

interface GoldFoilPixelAssets {
  canvas: HTMLCanvasElement;
  height: Float32Array;
  size: number;
}

let cachedGoldFoilAssets: GoldFoilPixelAssets | null = null;

function getGoldFoilAssets(): GoldFoilPixelAssets {
  if (cachedGoldFoilAssets) return cachedGoldFoilAssets;
  const size = 512;
  const height = new Float32Array(size * size);
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const n1 = tileFbm(u, v, 10, 3, 911);
      const n2 = tileValueNoise(u * 1.4 + n1 * 0.2, v * 1.4 - n1 * 0.2, 24, 977);
      const n3 = tileValueNoise(u, v, 48, 613);
      const ridge1 = Math.pow(1 - Math.abs(n1 * 2 - 1), 1.85);
      const ridge2 = Math.pow(1 - Math.abs(n2 * 2 - 1), 2.1);
      const h = ridge1 * 0.52 + ridge2 * 0.34 + n3 * 0.14;
      height[y * size + x] = h;
      const tone = (h - 0.45) * 64;
      const idx = (y * size + x) * 4;
      d[idx] = Math.max(155, Math.min(248, Math.round(212 + tone)));
      d[idx + 1] = Math.max(110, Math.min(198, Math.round(158 + tone * 0.82)));
      d[idx + 2] = Math.max(24, Math.min(82, Math.round(46 + tone * 0.48)));
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  cachedGoldFoilAssets = { canvas: c, height, size };
  return cachedGoldFoilAssets;
}

function createGoldFoilTexture(): THREE.CanvasTexture {
  return wrapCanvasTexture(getGoldFoilAssets().canvas, { repeat: true, srgb: true });
}

let cachedGoldFoilBumpBytes: Uint8Array | null = null;

function createGoldFoilBumpTexture(): THREE.DataTexture {
  const { height, size } = getGoldFoilAssets();
  if (!cachedGoldFoilBumpBytes) {
    const data = new Uint8Array(size * size * 4);
    for (let i = 0; i < size * size; i++) {
      const b = Math.max(0, Math.min(255, Math.round(height[i] * 255)));
      const idx = i * 4;
      data[idx] = b;
      data[idx + 1] = b;
      data[idx + 2] = b;
      data[idx + 3] = 255;
    }
    cachedGoldFoilBumpBytes = data;
  }
  const tex = new THREE.DataTexture(cachedGoldFoilBumpBytes, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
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
  return buildNormalDataTextureFromHeight('moon', assets.heightField, assets.size, 1.35);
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

const trackedTexturePacks = new WeakMap<SceneTexturePack, THREE.Texture[]>();

export function createSceneTexturePack(
  onAssetLoaded?: () => void,
  maxAniso = 1
): SceneTexturePack {
  const pack = {} as SceneTexturePack;
  const created: THREE.Texture[] = [];
  trackedTexturePacks.set(pack, created);

  const defineLazy = <K extends keyof SceneTexturePack>(
    key: K,
    build: () => SceneTexturePack[K],
    aniso = maxAniso
  ) => {
    let instance: SceneTexturePack[K] | null = null;
    Object.defineProperty(pack, key, {
      enumerable: true,
      configurable: true,
      get() {
        if (!instance) {
          instance = build();
          if (aniso > 1) {
            instance.anisotropy = aniso;
          }
          created.push(instance);
        }
        return instance;
      },
    });
  };

  defineLazy('hullTex', () => createHullPlatingTexture());
  defineLazy('hullNormalTex', () => createHullNormalTexture());
  defineLazy('hullRoughnessTex', () => createHullRoughnessTexture());
  defineLazy('linerTex', () => createAcousticLinerTexture());
  defineLazy('linerNormalTex', () => createLinerNormalTexture());
  defineLazy('brushedMetalTex', () => createBrushedMetalTexture());
  defineLazy('brushedMetalNormalTex', () => createBrushedMetalNormalTexture());
  defineLazy('darkAlloyTex', () => createDarkAlloyTexture());
  defineLazy('brassTex', () => createBrassTexture());
  defineLazy('marbleTex', () => createMarbleTexture());
  defineLazy('cushionTex', () => createCushionTexture());
  defineLazy('cushionNormalTex', () => createCushionNormalTexture());
  defineLazy('linenTex', () => createLinenTexture());
  defineLazy('treadBeltTex', () => createTreadBeltTexture());
  defineLazy('cargoBagTex', () => createCargoBagTexture());
  defineLazy('shieldQuiltTex', () => createShieldQuiltTexture());
  defineLazy('batteryBladeTex', () => createBatteryBladeTexture());
  defineLazy('airlockDoorTex', () => createAirlockDoorTexture());
  defineLazy('floorTex', () => createDeckFloorTexture());
  defineLazy('goldFoilTex', () => createGoldFoilTexture());
  defineLazy('goldFoilBumpTex', () => createGoldFoilBumpTexture());
  defineLazy('solarTex', () => createSolarTexture());
  defineLazy('phasedArrayTex', () => createPhasedArrayTexture());
  defineLazy('medTex', () => createMedicalCrossTexture());
  defineLazy('workScreenTex', () => createTelemetryScreenTexture('work'));
  defineLazy('ecgScreenTex', () => createTelemetryScreenTexture('ecg'));
  defineLazy('exerciseScreenTex', () => createTelemetryScreenTexture('exercise'));
  defineLazy('eclssScreenTex', () => createTelemetryScreenTexture('eclss'));
  defineLazy('bathTileTex', () => createBathTileTexture());
  defineLazy('earthTex', () => createEarthTexture());
  defineLazy('earthCloudsTex', () => createEarthCloudsTexture());
  defineLazy('starSpriteTex', () => createStarSpriteTexture(), 1);
  defineLazy('moonTex', () => createSurfaceRegolithTexture('moon'), Math.min(2, maxAniso));
  defineLazy('moonNormalTex', () => createMoonNormalTexture(), Math.min(2, maxAniso));
  defineLazy('moonRoughnessTex', () => createMoonRoughnessTexture(), Math.min(2, maxAniso));
  defineLazy('marsTex', () => createSurfaceRegolithTexture('mars'));
  defineLazy('marsNormalTex', () => createMarsNormalTexture());
  defineLazy('marsRoughnessTex', () => createMarsRoughnessTexture());
  defineLazy('rockTex', () => createRockAlbedoTexture());
  defineLazy('rockNormalTex', () => createRockNormalTexture());
  defineLazy('concreteTex', () => createConcretePadTexture());
  defineLazy('concreteNormalTex', () => createConcretePadNormalTexture());
  defineLazy('marsBackdropTex', () => createMarsBackdropCanvasTexture(onAssetLoaded));
  defineLazy('bumpTex', () => createSurfaceBumpTexture(), 1);

  return pack;
}

export function disposeSceneTexturePack(pack: SceneTexturePack): void {
  const created = trackedTexturePacks.get(pack);
  if (!created) return;
  for (const tex of created) {
    tex.dispose();
  }
  created.length = 0;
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
      map: textures.brushedMetalTex,
      color: 0xbac6d4,
      normalMap: textures.hullNormalTex,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.64,
      metalness: 0.56,
      envMapIntensity: 0.08,
    }),
    whiteCeramicMat: new THREE.MeshStandardMaterial({
      map: textures.hullTex,
      normalMap: textures.hullNormalTex,
      normalScale: new THREE.Vector2(0.7, 0.7),
      color: env === 'mars' ? 0xd9cfc4 : 0xd6dde6,
      roughness: 0.72,
      metalness: 0.14,
      envMapIntensity: 0.06,
    }),
    darkMetal: new THREE.MeshStandardMaterial({
      map: textures.darkAlloyTex,
      color: 0x3b485b,
      normalMap: textures.hullNormalTex,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughness: 0.68,
      metalness: 0.52,
      envMapIntensity: 0.07,
    }),
    tireRubberMat: new THREE.MeshStandardMaterial({
      map: env === 'mars' ? textures.rockTex : null,
      normalMap: textures.rockNormalTex,
      normalScale: new THREE.Vector2(0.55, 0.55),
      color: env === 'mars' ? 0x4b3830 : 0x1e242c,
      roughness: 0.92,
      metalness: 0.06,
      envMapIntensity: 0.04,
    }),
    goldFoil: new THREE.MeshStandardMaterial({
      map: textures.goldFoilTex,
      bumpMap: textures.goldFoilBumpTex,
      bumpScale: 0.02,
      color: 0xffffff,
      roughness: 0.56,
      metalness: 0.62,
      envMapIntensity: 0.08,
    }),
    solarMat: new THREE.MeshStandardMaterial({
      map: textures.solarTex,
      roughness: 0.76,
      metalness: 0.14,
      envMapIntensity: 0.05,
    }),
    dishMat: new THREE.MeshStandardMaterial({
      map: textures.brushedMetalTex,
      color: 0xc2ccd8,
      roughness: 0.68,
      metalness: 0.28,
      envMapIntensity: 0.06,
      side: THREE.DoubleSide,
    }),
    phasedMat: new THREE.MeshStandardMaterial({
      map: textures.phasedArrayTex,
      roughness: 0.64,
      metalness: 0.36,
      envMapIntensity: 0.06,
    }),
    glassMat: new THREE.MeshPhysicalMaterial({
      color: 0x0b1a2d,
      emissive: 0x09243d,
      emissiveIntensity: 0.35,
      roughness: 0.18,
      metalness: 0.12,
      clearcoat: 0.14,
      clearcoatRoughness: 0.25,
      envMapIntensity: 0.08,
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

const cachedSurfaceTerrainGeos: Partial<Record<Exclude<EnvironmentType, 'orbit'>, THREE.BufferGeometry>> = {};

function getCachedSurfaceTerrainGeometry(env: Exclude<EnvironmentType, 'orbit'>): THREE.BufferGeometry {
  if (!cachedSurfaceTerrainGeos[env]) {
    const terrainSize = 340;
    const terrainSegs = 180;
    const geo = new THREE.PlaneGeometry(terrainSize, terrainSize, terrainSegs, terrainSegs);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      pos.setY(i, surfaceHeightAt(x, z, env));
    }
    geo.computeVertexNormals();
    cachedSurfaceTerrainGeos[env] = geo;
  }
  return cachedSurfaceTerrainGeos[env]!.clone();
}

  // 2. High-detail sculpted regolith terrain with world-space multi-scale PBR shading
  const groundGeo = getCachedSurfaceTerrainGeometry(env);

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
  const ringMat = new THREE.MeshPhysicalMaterial({
    map: textures.brushedMetalTex,
    color: 0x89b3de,
    roughness: 0.78,
    metalness: 0.16,
    specularIntensity: 0.03,
    clearcoat: 0,
    envMapIntensity: 0,
  });
  const titaniumMat = new THREE.MeshPhysicalMaterial({
    map: textures.brushedMetalTex,
    normalMap: textures.brushedMetalNormalTex,
    normalScale: new THREE.Vector2(0.55, 0.55),
    color: 0xcfe5fc,
    roughness: 0.76,
    metalness: 0.16,
    specularIntensity: 0.04,
    clearcoat: 0,
    envMapIntensity: 0,
  });
  const kaptonGoldMat = new THREE.MeshPhysicalMaterial({
    map: textures.goldFoilTex,
    bumpMap: textures.goldFoilBumpTex,
    bumpScale: 0.022,
    color: 0xffffff,
    roughness: 0.68,
    metalness: 0.22,
    specularIntensity: 0.05,
    clearcoat: 0,
    envMapIntensity: 0,
  });
  const phasedMat = new THREE.MeshPhysicalMaterial({
    map: textures.phasedArrayTex,
    roughness: 0.8,
    metalness: 0.12,
    specularIntensity: 0.03,
    clearcoat: 0,
    envMapIntensity: 0,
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
      new THREE.MeshStandardMaterial({
        map: textures.brushedMetalTex,
        color: 0xd4e8fc,
        roughness: 0.76,
        metalness: 0.16,
        envMapIntensity: 0,
        side: THREE.DoubleSide,
      })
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
  textures: SceneTexturePack,
  options?: {
    width?: number;
    shape?: string;
    upperGroup?: THREE.Group;
    lowerGroup?: THREE.Group;
  }
) {
  const modWidth = options?.width ?? modHeight;
  const shape = options?.shape ?? 'cylindrical';
  const upperTarget = options?.upperGroup ?? modGroup;
  const lowerTarget = options?.lowerGroup ?? modGroup;
  const isBox = shape === 'rectangular' || shape === 'square';
  const isSphere = shape === 'spherical';

  const ringMat = new THREE.MeshStandardMaterial({
    map: textures.brushedMetalTex,
    color: 0x89b3de,
    roughness: 0.78,
    metalness: 0.16,
    envMapIntensity: 0,
  });
  const titaniumMat = new THREE.MeshStandardMaterial({
    map: textures.brushedMetalTex,
    normalMap: textures.brushedMetalNormalTex,
    normalScale: new THREE.Vector2(0.6, 0.6),
    color: 0xcfe5fc,
    roughness: 0.76,
    metalness: 0.16,
    envMapIntensity: 0,
  });
  const kaptonGoldMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.goldFoilTex,
    bumpMap: textures.goldFoilBumpTex,
    bumpScale: 0.025,
    roughness: 0.68,
    metalness: 0.22,
    envMapIntensity: 0,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    map: textures.brassTex,
    color: 0xe3b85a,
    roughness: 0.7,
    metalness: 0.22,
    envMapIntensity: 0,
  });
  const solarMat = new THREE.MeshStandardMaterial({
    map: textures.solarTex,
    roughness: 0.84,
    metalness: 0.08,
    envMapIntensity: 0,
  });

  const radius = Math.min(modWidth, modHeight) * 0.5;
  const rSphere = Math.min(modLength, modWidth, modHeight) * 0.5;
  const topY = isBox ? modHeight * 0.5 + 0.08 : isSphere ? rSphere : modHeight * 0.5;

  const surfaceYAt = (x: number, z: number): number => {
    if (isSphere) {
      const sq = Math.max(0.4, rSphere * rSphere - x * x - z * z);
      return Math.sqrt(sq) - 0.06;
    }
    return topY;
  };

  // 1. Upper Angled Lattice Truss Mast + Dual Parallel Solar Array Wings
  const mastBaseX = -modLength * 0.15;
  const mastBaseZ = isBox ? -Math.min(0.9, modWidth * 0.15) : -0.26;
  const mastBaseY = surfaceYAt(mastBaseX, mastBaseZ) - 0.04;
  const mastTopX = -modLength * 0.22;
  const mastTopY = topY + (isBox ? 2.15 : 2.25);
  const mastTopZ = mastBaseZ - 0.95;

  const mastGroup = new THREE.Group();
  const addStrut = (
    target: THREE.Group,
    a: THREE.Vector3,
    b: THREE.Vector3,
    r: number,
    mat: THREE.Material
  ) => {
    const dir = b.clone().sub(a);
    const len = dir.length();
    if (len < 0.01) return;
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 8), mat);
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    target.add(mesh);
  };

  // 3-chord open lattice truss boom with diagonal lacing
  const mastSpan = new THREE.Vector3(
    mastTopX - mastBaseX,
    mastTopY - mastBaseY,
    mastTopZ - mastBaseZ
  );
  const mastFwd = mastSpan.clone().normalize();
  const mastSide = new THREE.Vector3()
    .crossVectors(mastFwd, new THREE.Vector3(0, 1, 0))
    .normalize()
    .multiplyScalar(0.11);
  const mastUp = new THREE.Vector3()
    .crossVectors(mastSide, mastFwd)
    .normalize()
    .multiplyScalar(0.11);
  const chordOffsets = [mastSide.clone(), mastSide.clone().negate(), mastUp.clone()];
  const bays = 8;
  for (const off of chordOffsets) {
    addStrut(
      mastGroup,
      new THREE.Vector3(mastBaseX, mastBaseY, mastBaseZ).add(off),
      new THREE.Vector3(mastTopX, mastTopY, mastTopZ).add(off),
      0.018,
      titaniumMat
    );
  }
  for (let i = 0; i < bays; i++) {
    const t0 = i / bays;
    const t1 = (i + 1) / bays;
    const p0 = new THREE.Vector3(mastBaseX, mastBaseY, mastBaseZ).addScaledVector(mastSpan, t0);
    const p1 = new THREE.Vector3(mastBaseX, mastBaseY, mastBaseZ).addScaledVector(mastSpan, t1);
    for (let c = 0; c < chordOffsets.length; c++) {
      const nextC = (c + 1) % chordOffsets.length;
      addStrut(
        mastGroup,
        p0.clone().add(chordOffsets[c]),
        p0.clone().add(chordOffsets[nextC]),
        0.012,
        ringMat
      );
      addStrut(
        mastGroup,
        p0.clone().add(chordOffsets[c]),
        p1.clone().add(chordOffsets[nextC]),
        0.011,
        titaniumMat
      );
    }
  }
  upperTarget.add(mastGroup);

  // Dual upper parallel photovoltaic wings attached near top of truss mast
  const wingLen = Math.min(5.5, modLength * 0.46);
  for (const [wyOff, wzOff] of [
    [-0.24, 0.34],
    [0.28, -0.34],
  ]) {
    const wx = mastTopX + 0.12;
    const wy = mastTopY + wyOff;
    const wz = mastTopZ + wzOff;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(wingLen + 0.16, 0.045, 0.78), titaniumMat);
    frame.position.set(wx, wy, wz);
    frame.rotation.x = 0.86;
    upperTarget.add(frame);

    const cells = new THREE.Mesh(new THREE.BoxGeometry(wingLen - 0.04, 0.06, 0.68), solarMat);
    cells.position.copy(frame.position);
    cells.rotation.copy(frame.rotation);
    upperTarget.add(cells);

    for (const tip of [-wingLen / 2 - 0.05, wingLen / 2 + 0.05]) {
      const endBar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.075, 0.82), brassMat);
      endBar.position.set(wx + tip, wy, wz);
      endBar.rotation.copy(frame.rotation);
      upperTarget.add(endBar);
    }
  }

  // 2. Foreground Lower Articulated Twin-Panel Solar Wing (always outside & forward of the hull)
  const lowerWingX = isSphere ? 0 : -modLength * 0.12;
  const lowerWingLen = Math.min(5.6, modLength * 0.48);
  const hingeY = isBox
    ? -modHeight * 0.5 + 0.12
    : isSphere
    ? -rSphere * 0.56
    : -radius * 0.52;
  const hullFrontZ = isBox
    ? modWidth * 0.5 + 0.06
    : isSphere
    ? Math.sqrt(Math.max(0.4, rSphere * rSphere - hingeY * hingeY - lowerWingX * lowerWingX)) + 0.06
    : Math.sqrt(Math.max(0.4, radius * radius - hingeY * hingeY)) + 0.08;

  // Hull-mounted structural hinge beam connecting lower solar array cleanly to the satellite body
  const mountRail = new THREE.Mesh(
    new THREE.BoxGeometry(Math.min(3.1, lowerWingLen * 0.62), 0.1, 0.18),
    ringMat
  );
  mountRail.position.set(lowerWingX, hingeY - 0.04, hullFrontZ);
  lowerTarget.add(mountRail);

  const farStrutZ = hullFrontZ + 2.08;
  const farStrutY = hingeY - 0.92;
  for (const hx of [-1.2, 1.2]) {
    const startPt = new THREE.Vector3(lowerWingX + hx, hingeY - 0.04, hullFrontZ);
    const endPt = new THREE.Vector3(lowerWingX + hx, farStrutY, farStrutZ);
    addStrut(lowerTarget, startPt, endPt, 0.038, titaniumMat);

    const hingeJoint = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.18, 12), brassMat);
    hingeJoint.rotation.z = Math.PI / 2;
    hingeJoint.position.copy(startPt);
    lowerTarget.add(hingeJoint);
  }
  for (let pIdx = 0; pIdx < 2; pIdx++) {
    const pz = hullFrontZ + 1.12 + pIdx * 0.82;
    const py = hingeY - 0.45 - pIdx * 0.48;
    const panelFrame = new THREE.Mesh(
      new THREE.BoxGeometry(lowerWingLen + 0.16, 0.048, 0.84),
      titaniumMat
    );
    panelFrame.position.set(lowerWingX, py, pz);
    panelFrame.rotation.x = 0.78;
    lowerTarget.add(panelFrame);

    const panelCells = new THREE.Mesh(
      new THREE.BoxGeometry(lowerWingLen - 0.06, 0.064, 0.74),
      solarMat
    );
    panelCells.position.copy(panelFrame.position);
    panelCells.rotation.copy(panelFrame.rotation);
    lowerTarget.add(panelCells);

    for (const tip of [-lowerWingLen / 2 - 0.04, lowerWingLen / 2 + 0.04]) {
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.078, 0.88), brassMat);
      cap.position.set(lowerWingX + tip, py, pz);
      cap.rotation.copy(panelFrame.rotation);
      lowerTarget.add(cap);
    }
  }

  // 3. Dorsal Gold Kapton Avionics Saddle + Sculpted Gold Parabolic Dish + Twin Small Dorsal Solar Panels
  const dishX = modLength * 0.05;
  const dishZ = isBox ? -Math.min(0.6, modWidth * 0.1) : -0.14;
  const dishBaseY = surfaceYAt(dishX, dishZ);

  const avionicsSaddle = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.24, 0.7), kaptonGoldMat);
  avionicsSaddle.position.set(dishX - 0.26, dishBaseY + 0.08, dishZ);
  upperTarget.add(avionicsSaddle);

  const saddleRail = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.06, 0.76), titaniumMat);
  saddleRail.position.set(dishX - 0.26, dishBaseY - 0.02, dishZ);
  upperTarget.add(saddleRail);

  const dishMast = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.52, 12), ringMat);
  dishMast.position.set(dishX + 0.1, dishBaseY + 0.34, dishZ);
  upperTarget.add(dishMast);

  const dishGroup = new THREE.Group();
  dishGroup.position.set(dishX + 0.1, dishBaseY + 0.64, dishZ);
  dishGroup.rotation.x = 0.38;
  dishGroup.rotation.z = 0.26;

  const lathePts: THREE.Vector2[] = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    lathePts.push(new THREE.Vector2(t * 0.86, t * t * 0.29));
  }
  const dishMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.goldFoilTex,
    bumpMap: textures.goldFoilBumpTex,
    bumpScale: 0.032,
    roughness: 0.68,
    metalness: 0.22,
    envMapIntensity: 0,
    side: THREE.DoubleSide,
  });
  const parabola = new THREE.Mesh(new THREE.LatheGeometry(lathePts, 36), dishMat);
  parabola.castShadow = true;
  dishGroup.add(parabola);

  const rimRing = new THREE.Mesh(new THREE.TorusGeometry(0.86, 0.024, 8, 36), titaniumMat);
  rimRing.rotation.x = Math.PI / 2;
  rimRing.position.y = 0.29;
  dishGroup.add(rimRing);

  const subReflector = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 0.12, 16), brassMat);
  subReflector.position.y = 0.56;
  dishGroup.add(subReflector);

  for (let s = 0; s < 3; s++) {
    const ang = (s / 3) * Math.PI * 2;
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.64, 6), titaniumMat);
    strut.position.set(Math.cos(ang) * 0.33, 0.32, Math.sin(ang) * 0.33);
    strut.lookAt(0, 0.56, 0);
    strut.rotateX(Math.PI / 2);
    dishGroup.add(strut);
  }
  upperTarget.add(dishGroup);

  // Twin small dorsal solar/comms panels next to the dish
  for (const px of [dishX + 1.04, dishX + 1.84]) {
    const pBaseY = surfaceYAt(px, -0.52);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.66, 8), ringMat);
    stem.position.set(px, pBaseY + 0.33, -0.52);
    upperTarget.add(stem);

    const miniFrame = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.04, 0.68), titaniumMat);
    miniFrame.position.set(px, pBaseY + 0.74, -0.68);
    miniFrame.rotation.x = 0.84;
    upperTarget.add(miniFrame);

    const miniCells = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.052, 0.6), solarMat);
    miniCells.position.copy(miniFrame.position);
    miniCells.rotation.copy(miniFrame.rotation);
    upperTarget.add(miniCells);
  }
}

/**
 * High-realism aerospace compartment dioramas with metallic frames, brass equipment cages,
 * stainless galley appliances, glass shower enclosure, medical bed & monitors, and zero painted signs.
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
  const opacity = 1.0;
  const transparent = false;

  // Color-tinted floor baseplate + crisp 4-sided perimeter boundary curb + corner posts
  const padBaseHex = new THREE.Color(0x283648).lerp(baseColor, 0.24).getHex();
  const padMat = new THREE.MeshStandardMaterial({
    color: padBaseHex,
    roughness: 0.55,
    metalness: 0.22,
    transparent: true,
    opacity: 0.42,
  });
  const pad = new THREE.Mesh(
    new THREE.BoxGeometry(Math.max(0.25, outerL - 0.08), 0.014, Math.max(0.25, outerW - 0.08)),
    padMat
  );
  pad.position.y = 0.01;
  pad.receiveShadow = true;
  pad.userData = { zoneId: zone.id, moduleId: zone.moduleId, isZonePad: true };
  outerGroup.add(pad);

  // Crisp 4-sided raised metallic boundary frame + zone color inlay strip + corner posts
  const curbFrameMat = new THREE.MeshStandardMaterial({
    color: 0x627c9c,
    roughness: 0.68,
    metalness: 0.22,
    envMapIntensity: 0,
  });
  const curbAccentMat = new THREE.MeshStandardMaterial({
    color: baseColor.clone(),
    emissive: baseColor.clone(),
    emissiveIntensity: 0.28,
    roughness: 0.46,
    metalness: 0.14,
    envMapIntensity: 0,
  });
  const curbThick = 0.044;
  const curbH = 0.046;
  const fullEdgeL = Math.max(0.3, outerL - 0.02);
  const fullEdgeW = Math.max(0.3, outerW - 0.02);

  for (const sz of [-fullEdgeW / 2 + curbThick / 2, fullEdgeW / 2 - curbThick / 2]) {
    const curb = new THREE.Mesh(
      new THREE.BoxGeometry(fullEdgeL, curbH, curbThick),
      curbFrameMat
    );
    curb.position.set(0, curbH / 2 + 0.004, sz);
    outerGroup.add(curb);

    const accent = new THREE.Mesh(
      new THREE.BoxGeometry(fullEdgeL - 0.04, 0.016, 0.022),
      curbAccentMat
    );
    accent.position.set(0, curbH + 0.012, sz);
    outerGroup.add(accent);
  }
  const sideCurbSpan = Math.max(0.12, fullEdgeW - curbThick * 2 - 0.004);
  for (const sx of [-fullEdgeL / 2 + curbThick / 2, fullEdgeL / 2 - curbThick / 2]) {
    const curb = new THREE.Mesh(
      new THREE.BoxGeometry(curbThick, curbH, sideCurbSpan),
      curbFrameMat
    );
    curb.position.set(sx, curbH / 2 + 0.004, 0);
    outerGroup.add(curb);

    const accent = new THREE.Mesh(
      new THREE.BoxGeometry(0.022, 0.016, sideCurbSpan - 0.02),
      curbAccentMat
    );
    accent.position.set(sx, curbH + 0.012, 0);
    outerGroup.add(accent);
  }
  for (const cx of [-fullEdgeL / 2 + 0.03, fullEdgeL / 2 - 0.03]) {
    for (const cz of [-fullEdgeW / 2 + 0.03, fullEdgeW / 2 - 0.03]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.095, 0.06), curbAccentMat);
      post.position.set(cx, 0.052, cz);
      outerGroup.add(post);
    }
  }

  // Invisible raycast target
  const proxyH = Math.min(H, 1.45);
  const hitProxy = new THREE.Mesh(
    new THREE.BoxGeometry(Math.max(0.4, outerL - 0.04), proxyH, Math.max(0.4, outerW - 0.04)),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  hitProxy.position.y = proxyH / 2;
  hitProxy.userData = { zoneId: zone.id, moduleId: zone.moduleId };
  outerGroup.add(hitProxy);

  // Permanent wireframe outline (toggled instantaneously on selection / conflict without scene rebuild)
  const edgeColor = isSelected ? 0x38bdf8 : 0xef4444;
  const boxOutline = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(outerL + 0.02, H - 0.04, outerW + 0.02)),
    new THREE.LineBasicMaterial({
      color: edgeColor,
      transparent: true,
      opacity: 0.94,
    })
  );
  boxOutline.position.y = (H - 0.04) / 2 + 0.02;
  boxOutline.visible = isSelected || hasCritical || hasWarning;
  boxOutline.userData = { ignoreRaycast: true, isZoneOutline: true };
  outerGroup.add(boxOutline);

  // Smart aisle-facing room rotation (local -Z = back bulkhead, local +Z = open cutaway front)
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

  // Bright, fast MeshStandardMaterial interior components (zero WebGL physical shader stall)
  const brushedSteel = new THREE.MeshStandardMaterial({
    map: textures.brushedMetalTex,
    normalMap: textures.brushedMetalNormalTex,
    normalScale: new THREE.Vector2(0.55, 0.55),
    color: 0xd8e4f2,
    roughness: 0.64,
    metalness: 0.22,
    envMapIntensity: 0,
    transparent,
    opacity,
  });
  const darkAlloy = new THREE.MeshStandardMaterial({
    map: textures.darkAlloyTex,
    color: 0x5c728c,
    roughness: 0.72,
    metalness: 0.2,
    envMapIntensity: 0,
    transparent,
    opacity,
  });
  const brassCageMat = new THREE.MeshStandardMaterial({
    map: textures.brassTex,
    color: 0xe3b85a,
    roughness: 0.62,
    metalness: 0.26,
    envMapIntensity: 0,
    transparent,
    opacity,
  });
  // Non-reflective metallic wall panels (zero reflection, brightly readable)
  const metalWallMat = new THREE.MeshStandardMaterial({
    map: textures.linerTex,
    normalMap: textures.linerNormalTex,
    normalScale: new THREE.Vector2(0.85, 0.85),
    color: 0xffffff,
    roughness: 0.86,
    metalness: 0.18,
    envMapIntensity: 0,
    transparent,
    opacity,
  });
  const softTrim = new THREE.MeshStandardMaterial({
    map: textures.brushedMetalTex,
    color: 0xa4b5c8,
    roughness: 0.72,
    metalness: 0.2,
    envMapIntensity: 0,
    transparent,
    opacity,
  });
  const marbleMat = new THREE.MeshStandardMaterial({
    map: textures.marbleTex,
    color: 0xffffff,
    roughness: 0.45,
    metalness: 0.04,
    envMapIntensity: 0,
    transparent,
    opacity,
  });
  const glassPaneMat = new THREE.MeshStandardMaterial({
    color: 0xdbeafe,
    roughness: 0.26,
    metalness: 0.04,
    envMapIntensity: 0,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });
  const cyanScreen = new THREE.MeshStandardMaterial({
    map: textures.workScreenTex,
    emissive: 0x2563eb,
    emissiveIntensity: 0.52,
    roughness: 0.28,
    metalness: 0.08,
    envMapIntensity: 0,
    transparent,
    opacity,
  });
  const ecgScreen = new THREE.MeshStandardMaterial({
    map: textures.ecgScreenTex,
    emissive: 0x059669,
    emissiveIntensity: 0.54,
    roughness: 0.28,
    metalness: 0.08,
    envMapIntensity: 0,
    transparent,
    opacity,
  });
  const exerciseScreen = new THREE.MeshStandardMaterial({
    map: textures.exerciseScreenTex,
    emissive: 0xd97706,
    emissiveIntensity: 0.48,
    roughness: 0.28,
    metalness: 0.08,
    envMapIntensity: 0,
    transparent,
    opacity,
  });
  const eclssScreen = new THREE.MeshStandardMaterial({
    map: textures.eclssScreenTex,
    emissive: 0x0284c7,
    emissiveIntensity: 0.5,
    roughness: 0.28,
    metalness: 0.08,
    envMapIntensity: 0,
    transparent,
    opacity,
  });
  const warmGlowMat = new THREE.MeshStandardMaterial({
    color: 0xfef3c7,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.65,
    roughness: 0.28,
    transparent,
    opacity,
  });
  const cushionNavy = new THREE.MeshStandardMaterial({
    map: textures.cushionTex,
    normalMap: textures.cushionNormalTex,
    normalScale: new THREE.Vector2(0.95, 0.95),
    color: 0xffffff,
    roughness: 0.9,
    metalness: 0.02,
    envMapIntensity: 0,
    transparent,
    opacity,
  });
  const pillowMat = new THREE.MeshStandardMaterial({
    map: textures.linenTex,
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0.0,
    envMapIntensity: 0,
    transparent,
    opacity,
  });
  const ceramicMat = new THREE.MeshStandardMaterial({
    color: 0xe6eef6,
    roughness: 0.46,
    metalness: 0.04,
    envMapIntensity: 0,
    transparent,
    opacity,
  });
  const bathTileMat = new THREE.MeshStandardMaterial({
    map: textures.bathTileTex,
    roughness: 0.46,
    metalness: 0.06,
    envMapIntensity: 0,
    transparent,
    opacity,
  });

  const innerL = Math.max(0.5, L - 0.04);
  const innerW = Math.max(0.5, W - 0.04);

  // Subtle brushed metal floor perimeter rail (clean corner termination without Z-fighting)
  const railH = 0.032;
  const backFloorRail = new THREE.Mesh(new THREE.BoxGeometry(innerL, railH, 0.036), darkAlloy);
  backFloorRail.position.set(0, railH / 2 + 0.004, -innerW / 2 + 0.02);
  group.add(backFloorRail);

  const sideRailLen = Math.max(0.12, innerW - 0.044);
  for (const sx of [-innerL / 2 + 0.02, innerL / 2 - 0.02]) {
    const sideRail = new THREE.Mesh(new THREE.BoxGeometry(0.036, railH, sideRailLen), darkAlloy);
    sideRail.position.set(sx, railH / 2 + 0.004, 0.022);
    group.add(sideRail);
  }

  // Helper: brass/gold protective tubular equipment cage
  const addBrassCage = (cw: number, ch: number, cd: number, cx = 0, cz = 0) => {
    const barR = 0.018;
    for (const px of [-cw / 2, cw / 2]) {
      for (const pz of [-cd / 2, cd / 2]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(barR, barR, ch, 8), brassCageMat);
        post.position.set(cx + px, ch / 2 + 0.01, cz + pz);
        group.add(post);
      }
    }
    for (const ry of [ch * 0.45, ch]) {
      for (const pz of [-cd / 2, cd / 2]) {
        const xBar = new THREE.Mesh(new THREE.CylinderGeometry(barR, barR, cw, 8), brassCageMat);
        xBar.rotation.z = Math.PI / 2;
        xBar.position.set(cx, ry + 0.01, cz + pz);
        group.add(xBar);
      }
      for (const px of [-cw / 2, cw / 2]) {
        const zBar = new THREE.Mesh(new THREE.CylinderGeometry(barR, barR, cd, 8), brassCageMat);
        zBar.rotation.x = Math.PI / 2;
        zBar.position.set(cx + px, ry + 0.01, cz);
        group.add(zBar);
      }
    }
  };

  // Non-reflective metallic back bulkhead panel strip for grounded compartments
  const addRearBulkhead = (panelH: number) => {
    const rearWall = new THREE.Mesh(
      new THREE.BoxGeometry(Math.max(0.2, innerL - 0.08), panelH, 0.045),
      metalWallMat
    );
    rearWall.position.set(0, panelH / 2 + 0.01, -innerW / 2 + 0.068);
    group.add(rearWall);
    const rearTrim = new THREE.Mesh(
      new THREE.BoxGeometry(Math.max(0.22, innerL - 0.06), 0.035, 0.06),
      brushedSteel
    );
    rearTrim.position.set(0, panelH + 0.03, -innerW / 2 + 0.068);
    group.add(rearTrim);
  };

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
      // Base & roof plinth slabs overhang the inset walls cleanly with vertical gap (zero Z-fighting corners)
      const baseH = 0.1;
      const roofH = 0.06;
      const baseShell = new THREE.Mesh(new THREE.BoxGeometry(spanX, baseH, spanZ), brushedSteel);
      baseShell.position.set(cx, py - 0.3, cz);
      group.add(baseShell);

      const roofShell = new THREE.Mesh(new THREE.BoxGeometry(spanX, roofH, spanZ), metalWallMat);
      roofShell.position.set(cx, py + 0.35, cz);
      group.add(roofShell);

      const wallInset = 0.014;
      const wallThick = 0.054;
      const wallH = 0.566;
      const wallY = py + 0.035;
      const innerSpanX = Math.max(0.24, spanX - wallInset * 2);
      const sideDepth = Math.max(0.2, spanZ - wallInset * 2 - wallThick - 0.004);
      const backZ = cz - spanZ / 2 + wallInset + wallThick / 2;
      const sideZ = cz + (wallThick + 0.004) / 2;

      const backPanel = new THREE.Mesh(
        new THREE.BoxGeometry(innerSpanX, wallH, wallThick),
        metalWallMat
      );
      backPanel.position.set(cx, wallY, backZ);
      group.add(backPanel);

      for (const endX of [-1, 1]) {
        const sideWall = new THREE.Mesh(
          new THREE.BoxGeometry(wallThick, wallH, sideDepth),
          brushedSteel
        );
        sideWall.position.set(
          cx + endX * (spanX / 2 - wallInset - wallThick / 2),
          wallY,
          sideZ
        );
        group.add(sideWall);
      }

      const cavW = Math.max(0.26, innerSpanX - wallThick * 2 - 0.016);
      const cavD = Math.max(0.26, sideDepth - 0.02);
      const cavZ = sideZ + 0.006;

      if (pillowAxis === 'x') {
        const mattress = new THREE.Mesh(new THREE.BoxGeometry(cavW, 0.125, cavD), cushionNavy);
        mattress.position.set(cx, py - 0.185, cavZ);
        group.add(mattress);

        const blanket = new THREE.Mesh(
          new THREE.BoxGeometry(Math.max(0.2, cavW - 0.36), 0.042, Math.max(0.22, cavD - 0.03)),
          pillowMat
        );
        blanket.position.set(cx + 0.14, py - 0.098, cavZ);
        group.add(blanket);

        const pillow = new THREE.Mesh(
          new THREE.BoxGeometry(Math.min(0.3, cavW * 0.24), 0.086, Math.max(0.22, cavD * 0.64)),
          pillowMat
        );
        pillow.position.set(cx - cavW * 0.34, py - 0.076, cavZ);
        group.add(pillow);

        const sconce = new THREE.Mesh(new THREE.BoxGeometry(cavW * 0.42, 0.032, 0.045), warmGlowMat);
        sconce.position.set(cx, py + 0.282, backZ + wallThick / 2 + 0.028);
        group.add(sconce);

        if (envType === 'orbit') {
          const restraint = new THREE.Mesh(
            new THREE.BoxGeometry(0.1, 0.022, Math.max(0.2, cavD * 0.78)),
            darkAlloy
          );
          restraint.position.set(cx + 0.14, py - 0.062, cavZ);
          group.add(restraint);
        }
      } else {
        const mattress = new THREE.Mesh(new THREE.BoxGeometry(cavW, 0.125, cavD), cushionNavy);
        mattress.position.set(cx, py - 0.185, cavZ);
        group.add(mattress);

        const blanket = new THREE.Mesh(
          new THREE.BoxGeometry(Math.max(0.22, cavW - 0.03), 0.042, Math.max(0.2, cavD - 0.36)),
          pillowMat
        );
        blanket.position.set(cx, py - 0.098, cavZ + 0.14);
        group.add(blanket);

        const pillow = new THREE.Mesh(
          new THREE.BoxGeometry(Math.max(0.22, cavW * 0.64), 0.086, Math.min(0.3, cavD * 0.24)),
          pillowMat
        );
        pillow.position.set(cx, py - 0.076, cavZ - cavD * 0.34);
        group.add(pillow);

        const sconce = new THREE.Mesh(new THREE.BoxGeometry(cavW * 0.42, 0.032, 0.045), warmGlowMat);
        sconce.position.set(cx, py + 0.282, backZ + wallThick / 2 + 0.028);
        group.add(sconce);

        if (envType === 'orbit') {
          const restraint = new THREE.Mesh(
            new THREE.BoxGeometry(Math.max(0.2, cavW * 0.78), 0.022, 0.1),
            darkAlloy
          );
          restraint.position.set(cx, py - 0.062, cavZ + 0.14);
          group.add(restraint);
        }
      }
    };

    const addLadder = (lx: number, lz: number) => {
      for (const railX of [-0.13, 0.13]) {
        const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 1.62, 8), brushedSteel);
        rail.position.set(lx + railX, 0.85, lz);
        group.add(rail);
      }
      for (let r = 0; r < 4; r++) {
        const rung = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.26, 8), brushedSteel);
        rung.rotation.z = Math.PI / 2;
        rung.position.set(lx, 0.34 + r * 0.36, lz);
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
        const spanZ = Math.min(0.92, cellD - (grid.levels === 2 ? 0.13 : 0.1));
        for (let r = 0; r < grid.rows; r++) {
          const cz = -availW / 2 + cellD / 2 + r * cellD;
          for (let c = 0; c < grid.cols; c++) {
            const cx = -availL / 2 + cellW / 2 + c * cellW;
            for (let lv = 0; lv < grid.levels; lv++) {
              const py = lv === 0 ? 0.5 : 1.52;
              addBunkPod(cx, py, cz, spanX, spanZ, 'x');
            }
            if (grid.levels === 2) {
              addLadder(cx, Math.min(W / 2 - 0.055, cz + spanZ / 2 + 0.042));
            }
          }
        }
      } else if (grid.orientation === 'transverseAlcoveX') {
        const cellW = availL / grid.cols;
        const cellD = availW / grid.rows;
        const spanX = Math.min(1.08, cellW - 0.08);
        const spanZ = Math.min(1.74, cellD - (grid.levels === 2 ? 0.13 : 0.1));
        for (let r = 0; r < grid.rows; r++) {
          const cz = -availW / 2 + cellD / 2 + r * cellD;
          for (let c = 0; c < grid.cols; c++) {
            const cx = -availL / 2 + cellW / 2 + c * cellW;
            for (let lv = 0; lv < grid.levels; lv++) {
              const py = lv === 0 ? 0.5 : 1.52;
              addBunkPod(cx, py, cz, spanX, spanZ, 'z');
            }
            if (grid.levels === 2) {
              addLadder(cx, Math.min(W / 2 - 0.055, cz + spanZ / 2 + 0.042));
            }
          }
        }
      } else {
        const cellW = availL / grid.rows;
        const cellD = availW / grid.cols;
        const spanX = Math.min(1.78, cellW - 0.1);
        const spanZ = Math.min(1.04, cellD - (grid.levels === 2 ? 0.13 : 0.08));
        for (let r = 0; r < grid.rows; r++) {
          const cx = -availL / 2 + cellW / 2 + r * cellW;
          for (let c = 0; c < grid.cols; c++) {
            const cz = -availW / 2 + cellD / 2 + c * cellD;
            for (let lv = 0; lv < grid.levels; lv++) {
              const py = lv === 0 ? 0.5 : 1.52;
              addBunkPod(cx, py, cz, spanX, spanZ, 'x');
            }
            if (grid.levels === 2) {
              addLadder(cx, Math.min(W / 2 - 0.055, cz + spanZ / 2 + 0.042));
            }
          }
        }
      }
    }
  } else if (zone.type === 'food') {
    // Full Stainless Steel Aerospace Galley + Overhead Pantry Lockers + Prep/Dining Counter
    const cz = -W * 0.22;
    const totalGalleyL = Math.min(L * 0.92, 3.1);
    const fridgeW = 0.6;
    const counterL = Math.max(1.1, totalGalleyL - fridgeW - 0.1);
    const counterX = -fridgeW * 0.45;
    const fridgeX = counterX + counterL / 2 + fridgeW / 2 + 0.05;

    addRearBulkhead(Math.min(H - 0.25, 1.85));

    // Stainless Refrigerator / Freezer Tower
    const fridgeH = Math.min(H - 0.22, 1.86);
    const fridgeBody = new THREE.Mesh(new THREE.BoxGeometry(fridgeW, fridgeH, 0.62), brushedSteel);
    fridgeBody.position.set(fridgeX, fridgeH / 2 + 0.01, cz);
    fridgeBody.castShadow = true;
    group.add(fridgeBody);

    const seam = new THREE.Mesh(new THREE.BoxGeometry(fridgeW + 0.01, 0.02, 0.02), darkAlloy);
    seam.position.set(fridgeX, fridgeH * 0.4, cz + 0.31);
    group.add(seam);
    for (const hy of [fridgeH * 0.66, fridgeH * 0.22]) {
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.34, 8), darkAlloy);
      handle.position.set(fridgeX - fridgeW * 0.35, hy, cz + 0.33);
      group.add(handle);
    }

    // Stainless Base Cabinets + Brushed Countertop + Dual Sink + Cooktop + Oven
    const cabinet = new THREE.Mesh(new THREE.BoxGeometry(counterL, 0.82, 0.62), brushedSteel);
    cabinet.position.set(counterX, 0.42, cz);
    cabinet.castShadow = true;
    group.add(cabinet);

    const doorCount = Math.max(2, Math.floor(counterL / 0.54));
    const doorW = (counterL - 0.1) / doorCount;
    for (let dIdx = 0; dIdx < doorCount; dIdx++) {
      const dx = counterX - counterL / 2 + 0.05 + doorW / 2 + dIdx * doorW;
      const doorFace = new THREE.Mesh(new THREE.BoxGeometry(doorW - 0.04, 0.64, 0.03), softTrim);
      doorFace.position.set(dx, 0.42, cz + 0.315);
      group.add(doorFace);
      const knob = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.02, 0.025), darkAlloy);
      knob.position.set(dx, 0.66, cz + 0.335);
      group.add(knob);
    }

    const counterTop = new THREE.Mesh(new THREE.BoxGeometry(counterL + 0.06, 0.055, 0.68), marbleMat);
    counterTop.position.set(counterX, 0.855, cz);
    group.add(counterTop);

    // Recessed Sink + Chrome Gooseneck Tap
    const sinkRim = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.025, 0.36), darkAlloy);
    sinkRim.position.set(counterX + counterL * 0.22, 0.89, cz);
    group.add(sinkRim);
    const faucetStem = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.02, 0.24, 10), brushedSteel);
    faucetStem.position.set(counterX + counterL * 0.22, 1.0, cz - 0.15);
    group.add(faucetStem);
    const faucetSpout = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.14, 10), brushedSteel);
    faucetSpout.rotation.x = Math.PI / 2;
    faucetSpout.position.set(counterX + counterL * 0.22, 1.12, cz - 0.08);
    group.add(faucetSpout);

    // Cooktop + Stainless Stockpot + Galley Rehydration Oven
    const cooktop = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.022, 0.4), darkAlloy);
    cooktop.position.set(counterX - counterL * 0.22, 0.89, cz);
    group.add(cooktop);
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.095, 0.13, 14), brushedSteel);
    pot.position.set(counterX - counterL * 0.22, 0.96, cz);
    group.add(pot);

    // Overhead Food Pantry Cabinets + Warm-Lit Rehydration Oven
    const upperCab = new THREE.Mesh(new THREE.BoxGeometry(counterL * 0.96, 0.52, 0.38), brushedSteel);
    upperCab.position.set(counterX, 1.56, cz - 0.1);
    group.add(upperCab);
    const ovenGlass = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.28, 0.03), warmGlowMat);
    ovenGlass.position.set(counterX - counterL * 0.22, 1.54, cz + 0.1);
    group.add(ovenGlass);
    const pantryGlass = new THREE.Mesh(new THREE.BoxGeometry(counterL * 0.44, 0.34, 0.03), glassPaneMat);
    pantryGlass.position.set(counterX + counterL * 0.2, 1.56, cz + 0.1);
    group.add(pantryGlass);

    // Foreground Prep Island / Marble Mess Table with Meal Trays & Mugs
    const tblL = Math.min(L * 0.62, 1.6);
    const tblZ = W * 0.24;
    const tableTop = new THREE.Mesh(new THREE.BoxGeometry(tblL, 0.055, 0.58), marbleMat);
    tableTop.position.set(0, 0.78, tblZ);
    tableTop.castShadow = true;
    group.add(tableTop);
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.15, 0.74, 12), darkAlloy);
    ped.position.set(0, 0.38, tblZ);
    group.add(ped);

    for (const tx of [-tblL * 0.26, tblL * 0.26]) {
      const tray = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.02, 0.22), softTrim);
      tray.position.set(tx, 0.82, tblZ);
      group.add(tray);
      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.045, 0.05, 12), ceramicMat);
      bowl.position.set(tx - 0.06, 0.85, tblZ);
      group.add(bowl);
      const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.055, 16), cushionNavy);
      seat.position.set(tx, 0.48, tblZ + 0.36);
      group.add(seat);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.05, 0.46, 10), brushedSteel);
      post.position.set(tx, 0.24, tblZ + 0.36);
      group.add(post);
    }
  } else if (zone.type === 'hygiene') {
    // Curved Glass Cylinder Shower (right) + Ceramic Toilet (center) + Marble-Top Vanity Sink (left)
    const stallH = Math.min(H - 0.2, 1.92);
    const showerR = Math.min(L * 0.22, W * 0.32, 0.46);
    const showerX = L * 0.27;
    const showerZ = -W * 0.04;

    addRearBulkhead(Math.min(H - 0.28, 1.78));

    // Circular Chrome Base Tray + Curved Clear Glass Shower Enclosure
    const showerTray = new THREE.Mesh(new THREE.CylinderGeometry(showerR, showerR + 0.03, 0.08, 24), bathTileMat);
    showerTray.position.set(showerX, 0.05, showerZ);
    group.add(showerTray);

    const showerGlass = new THREE.Mesh(
      new THREE.CylinderGeometry(showerR - 0.02, showerR - 0.02, stallH - 0.12, 24, 1, true, -Math.PI * 0.2, Math.PI * 1.45),
      glassPaneMat
    );
    showerGlass.position.set(showerX, 0.09 + (stallH - 0.12) / 2, showerZ);
    group.add(showerGlass);

    const showerRingTop = new THREE.Mesh(new THREE.TorusGeometry(showerR - 0.02, 0.02, 8, 24), brushedSteel);
    showerRingTop.rotation.x = Math.PI / 2;
    showerRingTop.position.set(showerX, stallH - 0.03, showerZ);
    group.add(showerRingTop);

    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 1.15, 10), brushedSteel);
    pipe.position.set(showerX, 1.05, showerZ - showerR * 0.72);
    group.add(pipe);
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.045, 0.05, 14), brushedSteel);
    head.rotation.x = 0.42;
    head.position.set(showerX, 1.65, showerZ - showerR * 0.56);
    group.add(head);

    // Compact Vacuum Toilet Module
    const toiletX = -L * 0.04;
    const toiletZ = -W * 0.14;
    const toiletBase = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.19, 0.4, 16), ceramicMat);
    toiletBase.position.set(toiletX, 0.21, toiletZ);
    group.add(toiletBase);
    const toiletSeat = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.032, 10, 20), softTrim);
    toiletSeat.rotation.x = Math.PI / 2;
    toiletSeat.position.set(toiletX, 0.42, toiletZ);
    group.add(toiletSeat);
    const cistern = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.48, 0.16), brushedSteel);
    cistern.position.set(toiletX, 0.6, toiletZ - 0.17);
    group.add(cistern);

    // Metallic Vanity Sink with Veined Marble Slab + Lit Mirror Cabinet
    const vanX = -L * 0.3;
    const vanZ = -W * 0.14;
    const vanity = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.74, 0.44), brushedSteel);
    vanity.position.set(vanX, 0.38, vanZ);
    group.add(vanity);
    const vanityMarble = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.05, 0.48), marbleMat);
    vanityMarble.position.set(vanX, 0.775, vanZ);
    group.add(vanityMarble);
    const basin = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.12, 0.09, 18), ceramicMat);
    basin.position.set(vanX, 0.84, vanZ);
    group.add(basin);
    const tap = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.15, 10), brushedSteel);
    tap.position.set(vanX, 0.94, vanZ - 0.13);
    group.add(tap);
    const mirrorFrame = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.54, 0.03), darkAlloy);
    mirrorFrame.position.set(vanX, 1.32, vanZ - 0.2);
    group.add(mirrorFrame);
    const mirrorGlass = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.48, 0.012), glassPaneMat);
    mirrorGlass.position.set(vanX, 1.32, vanZ - 0.18);
    group.add(mirrorGlass);
  } else if (zone.type === 'work') {
    const deskLen = Math.min(L - 0.16, Math.max(1.2, L * 0.9));
    const deskDepth = Math.min(0.72, W * 0.46);
    const deskZ = -W * 0.16;

    addRearBulkhead(Math.min(H - 0.25, 1.8));

    const deskTop = new THREE.Mesh(new THREE.BoxGeometry(deskLen, 0.055, deskDepth), brushedSteel);
    deskTop.position.set(0, 0.76, deskZ);
    deskTop.castShadow = true;
    group.add(deskTop);

    for (const lx of [-deskLen / 2 + 0.1, deskLen / 2 - 0.1]) {
      const legCol = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.74, 0.09), darkAlloy);
      legCol.position.set(lx, 0.37, deskZ - deskDepth * 0.28);
      group.add(legCol);
    }

    // Bank of telemetry screens (curved mission control array)
    const monitorCount = Math.max(2, Math.min(4, Math.floor(deskLen / 0.55)));
    const mSpan = deskLen * 0.84;
    for (let mIdx = 0; mIdx < monitorCount; mIdx++) {
      const mx = -mSpan / 2 + (mIdx + 0.5) * (mSpan / monitorCount);
      const yaw = (0.5 - (mIdx + 0.5) / monitorCount) * 0.24;
      const scrFrame = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.29, 0.024), darkAlloy);
      scrFrame.position.set(mx, 1.12, deskZ - deskDepth * 0.24);
      scrFrame.rotation.y = yaw;
      group.add(scrFrame);

      const scrPanel = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.25, 0.01), cyanScreen);
      scrPanel.position.copy(scrFrame.position);
      scrPanel.rotation.copy(scrFrame.rotation);
      scrPanel.translateZ(0.016);
      group.add(scrPanel);

      const upperPanel = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.22, 0.02), darkAlloy);
      upperPanel.position.set(mx, 1.44, deskZ - deskDepth * 0.28);
      upperPanel.rotation.x = 0.2;
      upperPanel.rotation.y = yaw;
      group.add(upperPanel);

      const upperDisplay = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.18, 0.01), cyanScreen);
      upperDisplay.position.copy(upperPanel.position);
      upperDisplay.rotation.copy(upperPanel.rotation);
      upperDisplay.translateZ(0.014);
      group.add(upperDisplay);
    }

    const stationCount = Math.max(1, Math.min(2, Math.floor(deskLen / 1.1)));
    const stSpacing = deskLen / stationCount;
    for (let sIdx = 0; sIdx < stationCount; sIdx++) {
      const sx = -deskLen / 2 + stSpacing / 2 + sIdx * stSpacing;
      const kb = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.02, 0.16), darkAlloy);
      kb.position.set(sx, 0.8, deskZ + deskDepth * 0.16);
      group.add(kb);

      const cz = deskZ + deskDepth / 2 + 0.34;
      const seatBase = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.055, 16), cushionNavy);
      seatBase.position.set(sx, 0.46, cz);
      group.add(seatBase);

      const chairBack = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.36, 0.055), cushionNavy);
      chairBack.position.set(sx, 0.7, cz + 0.17);
      chairBack.rotation.x = -0.14;
      group.add(chairBack);

      const chairStem = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.04, 0.42, 10), brushedSteel);
      chairStem.position.set(sx, 0.24, cz);
      group.add(chairStem);

      const starFoot = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.025, 12), brushedSteel);
      starFoot.position.set(sx, 0.02, cz);
      group.add(starFoot);
    }
  } else if (zone.type === 'exercise') {
    const cageL = Math.max(0.9, L - 0.16);
    const cageW = Math.max(0.75, W - 0.16);
    const cageH = Math.min(H - 0.4, 1.15);
    addBrassCage(cageL, cageH, cageW, 0, 0);

    const exZ = 0;
    const deckLen = Math.min(L * 0.72, 1.68);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(deckLen, 0.1, 0.78), darkAlloy);
    deck.position.set(0, 0.08, exZ);
    deck.castShadow = true;
    group.add(deck);

    const belt = new THREE.Mesh(
      new THREE.BoxGeometry(deckLen * 0.88, 0.025, 0.6),
      new THREE.MeshStandardMaterial({
        map: textures.treadBeltTex,
        color: 0xffffff,
        roughness: 0.92,
        metalness: 0.04,
        envMapIntensity: 0,
        transparent,
        opacity,
      })
    );
    belt.position.set(0, 0.144, exZ);
    group.add(belt);

    const frontX = -deckLen * 0.42;
    for (const sideZ of [-0.32, 0.32]) {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.036, 1.08, 10), brushedSteel);
      mast.position.set(frontX + 0.05, 0.62, exZ + sideZ);
      mast.rotation.z = -0.16;
      group.add(mast);

      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.88, 10), brushedSteel);
      rail.rotation.z = Math.PI / 2;
      rail.position.set(frontX + 0.48, 0.88, exZ + sideZ);
      group.add(rail);
    }

    const consoleHousing = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.28, 0.46), darkAlloy);
    consoleHousing.position.set(frontX + 0.14, 1.14, exZ);
    consoleHousing.rotation.z = -0.42;
    group.add(consoleHousing);
    const consoleScr = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.22, 0.4), exerciseScreen);
    consoleScr.position.set(frontX + 0.19, 1.15, exZ);
    consoleScr.rotation.z = -0.42;
    group.add(consoleScr);
  } else if (zone.type === 'medical') {
    addRearBulkhead(Math.min(H - 0.25, 1.82));

    // Stainless Medical Exam Bed with Quilted Navy Cushion & Linen Drape
    const bedL = Math.min(L * 0.72, 1.88);
    const base = new THREE.Mesh(new THREE.BoxGeometry(bedL, 0.42, 0.8), brushedSteel);
    base.position.set(0, 0.3, 0.12);
    base.castShadow = true;
    group.add(base);

    const mattress = new THREE.Mesh(new THREE.BoxGeometry(bedL - 0.06, 0.12, 0.74), cushionNavy);
    mattress.position.set(0, 0.575, 0.12);
    group.add(mattress);

    const blanket = new THREE.Mesh(new THREE.BoxGeometry(bedL * 0.54, 0.04, 0.72), pillowMat);
    blanket.position.set(bedL * 0.16, 0.658, 0.12);
    group.add(blanket);

    const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.54), pillowMat);
    pillow.position.set(-bedL * 0.32, 0.678, 0.12);
    group.add(pillow);

    for (const rz of [-0.4, 0.4]) {
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.05, 10), brushedSteel);
      rail.rotation.z = Math.PI / 2;
      rail.position.set(0, 0.74, 0.12 + rz);
      group.add(rail);
    }

    // Stainless Medical Supply Cabinets + Clinical Diagnostic & ECG Monitors
    const cab = new THREE.Mesh(new THREE.BoxGeometry(L * 0.82, 0.72, 0.34), brushedSteel);
    cab.position.set(0, 0.37, -innerW / 2 + 0.26);
    group.add(cab);

    const diagMonitor = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.38, 0.05), darkAlloy);
    diagMonitor.position.set(-L * 0.2, 1.24, -innerW / 2 + 0.12);
    group.add(diagMonitor);
    const diagPanel = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.32, 0.015), cyanScreen);
    diagPanel.position.set(-L * 0.2, 1.24, -innerW / 2 + 0.15);
    group.add(diagPanel);

    const ecgHousing = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.38, 0.05), darkAlloy);
    ecgHousing.position.set(L * 0.2, 1.24, -innerW / 2 + 0.12);
    group.add(ecgHousing);
    const ecgPanel = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.32, 0.015), ecgScreen);
    ecgPanel.position.set(L * 0.2, 1.24, -innerW / 2 + 0.15);
    group.add(ecgPanel);

    // Overhead Articulated Surgical Exam Lamp
    const lampArm = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.62, 8), brushedSteel);
    lampArm.position.set(0, 1.62, 0.12);
    group.add(lampArm);
    const lampHead = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.07, 18), brushedSteel);
    lampHead.position.set(0, 1.32, 0.12);
    group.add(lampHead);
  } else if (zone.type === 'storage') {
    // Brass/Gold Tubular Cargo Cage with Ripstop Nylon Expedition Cargo Bags
    const cageL = Math.max(0.85, L - 0.14);
    const cageW = Math.max(0.7, W - 0.14);
    const cageH = Math.min(H - 0.35, 1.18);
    addBrassCage(cageL, cageH, cageW, 0, 0);

    const cols = Math.max(2, Math.min(3, Math.floor(cageL / 0.56)));
    const bagColors = [0x3b638f, 0x4b5c70, 0x8d99a8, 0x2c4b75, 0x6b7c93];
    const colSpan = (cageL - 0.16) / cols;

    for (let i = 0; i < cols; i++) {
      const sx = -cageL / 2 + 0.08 + colSpan * (i + 0.5);
      for (let tier = 0; tier < 2; tier++) {
        const sy = 0.24 + tier * 0.44;
        const bag = new THREE.Mesh(
          new THREE.BoxGeometry(colSpan * 0.84, 0.36, Math.min(cageW * 0.78, 0.76)),
          new THREE.MeshStandardMaterial({
            map: textures.cargoBagTex,
            color: bagColors[(i + tier) % bagColors.length],
            roughness: 0.86,
            metalness: 0.04,
            envMapIntensity: 0.02,
            transparent,
            opacity,
          })
        );
        bag.position.set(sx, sy, 0);
        bag.castShadow = true;
        group.add(bag);

        const strap = new THREE.Mesh(
          new THREE.BoxGeometry(colSpan * 0.87, 0.035, 0.12),
          darkAlloy
        );
        strap.position.set(sx, sy + 0.06, 0);
        group.add(strap);
      }
    }
  } else if (zone.type === 'life_support') {
    // Brass Safety Frame + Dual Pressurized Brushed Steel Tanks + ECLSS Manifold & Telemetry Gauge
    const cageL = Math.max(0.75, L - 0.14);
    const cageW = Math.max(0.7, W - 0.14);
    const cageH = Math.min(H - 0.38, 1.15);
    addBrassCage(cageL, cageH, cageW, 0, 0);

    const tankH = Math.min(H - 0.42, 1.35);
    const tankColors = [0xaab7c7, 0x67a5e8];
    for (const [idx, tx] of [-cageL * 0.24, cageL * 0.12].entries()) {
      const tankMat = new THREE.MeshStandardMaterial({
        map: textures.brushedMetalTex,
        normalMap: textures.brushedMetalNormalTex,
        normalScale: new THREE.Vector2(0.5, 0.5),
        color: tankColors[idx],
        roughness: 0.62,
        metalness: 0.24,
        envMapIntensity: 0,
        transparent,
        opacity,
      });
      const tank = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.18, tankH * 0.78, 20),
        tankMat
      );
      tank.position.set(tx, (tankH * 0.78) / 2 + 0.08, -cageW * 0.1);
      tank.castShadow = true;
      group.add(tank);

      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.18, 18, 12), tankMat);
      dome.position.set(tx, tankH * 0.78 + 0.08, -cageW * 0.1);
      group.add(dome);

      const valve = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.12, 10), brassCageMat);
      valve.position.set(tx, tankH * 0.78 + 0.28, -cageW * 0.1);
      group.add(valve);
    }

    const scrubberBox = new THREE.Mesh(new THREE.BoxGeometry(0.36, Math.min(1.18, H - 0.45), 0.42), darkAlloy);
    scrubberBox.position.set(cageL * 0.32, 0.6, 0);
    group.add(scrubberBox);
    const gauge = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.24, 0.03), eclssScreen);
    gauge.position.set(cageL * 0.32, 0.94, 0.22);
    group.add(gauge);
  } else if (zone.type === 'power') {
    // Brass Safety Frame + Gunmetal Li-Ion Battery Blades & Copper Busbar PDU Rack
    const cageL = Math.max(0.75, L - 0.14);
    const cageW = Math.max(0.7, W - 0.14);
    const cageH = Math.min(H - 0.38, 1.15);
    addBrassCage(cageL, cageH, cageW, 0, 0);

    const rackH = Math.min(H - 0.35, 1.48);
    const rack = new THREE.Mesh(new THREE.BoxGeometry(cageL * 0.72, rackH, cageW * 0.62), darkAlloy);
    rack.position.y = rackH / 2 + 0.02;
    rack.castShadow = true;
    group.add(rack);

    const bladeFaceMat = new THREE.MeshStandardMaterial({
      map: textures.batteryBladeTex,
      color: 0xffffff,
      roughness: 0.66,
      metalness: 0.44,
      envMapIntensity: 0.05,
      transparent,
      opacity,
    });

    for (let i = 0; i < 4; i++) {
      const blade = new THREE.Mesh(
        new THREE.BoxGeometry(cageL * 0.64, 0.18, cageW * 0.66),
        i % 2 === 0 ? bladeFaceMat : brushedSteel
      );
      blade.position.y = 0.26 + i * (rackH * 0.22);
      group.add(blade);
    }

    const busBar = new THREE.Mesh(new THREE.BoxGeometry(0.06, rackH * 0.82, cageW * 0.68), brassCageMat);
    busBar.position.set(-cageL * 0.22, rackH * 0.48, 0);
    group.add(busBar);
  } else if (zone.type === 'radiation_shelter') {
    // Brass Perimeter Cage + Dark Quilted Boron-Polyethylene Radiation Storm Shield Blocks (zero white)
    const cageL = Math.max(0.85, L - 0.14);
    const cageW = Math.max(0.75, W - 0.14);
    const cageH = Math.min(H - 0.35, 1.18);
    addBrassCage(cageL, cageH, cageW, 0, 0);

    const shieldMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.shieldQuiltTex,
      roughness: 0.86,
      metalness: 0.06,
      envMapIntensity: 0,
      transparent,
      opacity,
    });

    const coreL = cageL * 0.78;
    const coreW = cageW * 0.72;
    const coreBase = new THREE.Mesh(new THREE.BoxGeometry(coreL, 0.56, coreW), shieldMat);
    coreBase.position.y = 0.3;
    coreBase.castShadow = true;
    group.add(coreBase);

    const upperShield = new THREE.Mesh(new THREE.BoxGeometry(coreL * 0.92, 0.48, coreW * 0.88), metalWallMat);
    upperShield.position.y = 0.824;
    upperShield.castShadow = true;
    group.add(upperShield);

    for (const bx of [-coreL * 0.32, 0, coreL * 0.32]) {
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.98, coreW + 0.03), darkAlloy);
      strap.position.set(bx, 0.54, 0);
      group.add(strap);
    }
  } else {
    // Airlock & EVA Suit Lock: Heavy Machined Titanium Pressure Hatch + Handwheel
    const arch = new THREE.Mesh(new THREE.BoxGeometry(L * 0.78, Math.min(H - 0.22, 1.85), W * 0.64), brushedSteel);
    arch.position.y = Math.min(H - 0.22, 1.85) / 2;
    group.add(arch);
    const portal = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.14, 24), brassCageMat);
    portal.rotation.x = Math.PI / 2;
    portal.position.set(0, 0.95, W * 0.33);
    group.add(portal);
    const hatchDoorMat = new THREE.MeshStandardMaterial({
      map: textures.airlockDoorTex,
      color: 0xffffff,
      roughness: 0.64,
      metalness: 0.48,
      envMapIntensity: 0.05,
      transparent,
      opacity,
    });
    const hatchInner = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.16, 20), hatchDoorMat);
    hatchInner.rotation.x = Math.PI / 2;
    hatchInner.position.set(0, 0.95, W * 0.34);
    group.add(hatchInner);
    const lockWheel = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.025, 10, 20), brushedSteel);
    lockWheel.position.set(0, 0.95, W * 0.44);
    group.add(lockWheel);
  }

  // Collect unique zone materials once so conflict focus & selection toggle in <1ms without scene rebuild
  const matMetaMap = new Map<
    THREE.Material,
    {
      origOpacity: number;
      origTransparent: boolean;
      origDepthWrite: boolean;
      origEmissiveIntensity: number;
    }
  >();
  outerGroup.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.userData?.isZonePad) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (!mat || !mat.visible || matMetaMap.has(mat)) continue;
      const stdMat = mat as THREE.MeshStandardMaterial;
      matMetaMap.set(mat, {
        origOpacity: mat.opacity,
        origTransparent: mat.transparent,
        origDepthWrite: mat.depthWrite,
        origEmissiveIntensity: typeof stdMat.emissiveIntensity === 'number' ? stdMat.emissiveIntensity : 0,
      });
    }
  });
  outerGroup.userData = {
    zoneId: zone.id,
    moduleId: zone.moduleId,
    padMesh: pad,
    padBaseHex,
    outlineLine: boxOutline,
    zoneMaterials: Array.from(matMetaMap.entries()).map(([mat, meta]) => ({ mat, ...meta })),
  };

  return outerGroup;
}
