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
  marsTex: THREE.CanvasTexture;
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

export function createSurfaceRegolithTexture(kind: 'moon' | 'mars'): THREE.CanvasTexture {
  const canvas = getCachedCanvas(`regolith_hd_${kind}`, () => {
    const size = 1024;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;

    ctx.fillStyle = kind === 'moon' ? '#6d7582' : '#96452b';
    ctx.fillRect(0, 0, size, size);

    for (let i = 0; i < 720; i++) {
      const x = (i * 193) % size;
      const y = (i * 307) % size;
      const r = 12 + (i % 44);
      const shade = (i % 5) - 2;
      if (kind === 'moon') {
        const v = 106 + shade * 11;
        ctx.fillStyle = `rgba(${v}, ${v + 3}, ${v + 7}, 0.16)`;
      } else {
        ctx.fillStyle = `rgba(${146 + shade * 12}, ${68 + shade * 8}, ${42 + shade * 5}, 0.16)`;
      }
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    for (let crIdx = 0; crIdx < 40; crIdx++) {
      const cx = (crIdx * 263) % size;
      const cy = (crIdx * 419) % size;
      const cr = 10 + (crIdx % 26);
      ctx.fillStyle = 'rgba(12, 16, 24, 0.16)';
      ctx.beginPath();
      ctx.arc(cx, cy, cr, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx + 2, cy + 2, cr, -0.4, Math.PI * 0.85);
      ctx.stroke();
    }
    return c;
  });
  return wrapCanvasTexture(canvas, { repeat: true, srgb: true });
}

export function createSurfaceBumpTexture(): THREE.CanvasTexture {
  const canvas = getCachedCanvas('bump_hd', () => {
    const size = 512;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 900; i++) {
      const x = (i * 103) % size;
      const y = (i * 179) % size;
      const v = 96 + ((i * 29) % 72);
      ctx.fillStyle = `rgba(${v},${v},${v},0.28)`;
      ctx.beginPath();
      ctx.arc(x, y, 3 + (i % 10), 0, Math.PI * 2);
      ctx.fill();
    }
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
  const canvas = getCachedCanvas('earth_hd', () => {
    const w = 1024;
    const h = 512;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;

    // Deep ocean gradient
    const ocean = ctx.createLinearGradient(0, 0, 0, h);
    ocean.addColorStop(0, '#c8dff2');
    ocean.addColorStop(0.1, '#103c73');
    ocean.addColorStop(0.5, '#0a2d5c');
    ocean.addColorStop(0.9, '#103c73');
    ocean.addColorStop(1, '#dcebf7');
    ctx.fillStyle = ocean;
    ctx.fillRect(0, 0, w, h);

    // Continental landmasses
    const blobs = [
      { x: 220, y: 170, rx: 95, ry: 58, col: '#2d5c3b' },
      { x: 270, y: 295, rx: 52, ry: 78, col: '#356643' },
      { x: 520, y: 155, rx: 78, ry: 48, col: '#3b6a47' },
      { x: 540, y: 255, rx: 64, ry: 82, col: '#84744e' },
      { x: 685, y: 175, rx: 120, ry: 68, col: '#3a6646' },
      { x: 760, y: 315, rx: 54, ry: 36, col: '#8a6245' },
    ];
    for (const b of blobs) {
      ctx.fillStyle = b.col;
      ctx.beginPath();
      ctx.ellipse(b.x, b.y, b.rx, b.ry, 0.18, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(134, 118, 86, 0.35)';
      ctx.beginPath();
      ctx.ellipse(b.x + 12, b.y - 6, b.rx * 0.55, b.ry * 0.45, -0.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Swirling atmospheric cloud bands (kept balanced so zero glare)
    for (let i = 0; i < 42; i++) {
      const cx = (i * 173) % w;
      const cy = 48 + ((i * 89) % (h - 96));
      const cw = 70 + (i % 6) * 26;
      const ch = 8 + (i % 4) * 5;
      ctx.fillStyle = `rgba(241, 245, 249, ${0.18 + (i % 4) * 0.08})`;
      ctx.beginPath();
      ctx.ellipse(cx, cy, cw, ch, ((i % 5) - 2) * 0.08, 0, Math.PI * 2);
      ctx.fill();
    }
    return c;
  });
  return wrapCanvasTexture(canvas, { srgb: true });
}

export function createEarthCloudsTexture(): THREE.CanvasTexture {
  const canvas = getCachedCanvas('earth_clouds_hd', () => {
    const w = 1024;
    const h = 512;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, w, h);

    for (let i = 0; i < 110; i++) {
      const cx = (i * 197 + 40) % w;
      const cy = 36 + ((i * 83) % (h - 72));
      const cw = 48 + (i % 7) * 28;
      const ch = 10 + (i % 4) * 6;
      const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, cw);
      grad.addColorStop(0, `rgba(248, 250, 252, ${0.42 + (i % 3) * 0.12})`);
      grad.addColorStop(0.6, 'rgba(226, 232, 240, 0.16)');
      grad.addColorStop(1, 'rgba(226, 232, 240, 0)');
      ctx.fillStyle = grad;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(((i % 7) - 3) * 0.11);
      ctx.scale(1, ch / cw);
      ctx.beginPath();
      ctx.arc(0, 0, cw, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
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

export function createSceneTexturePack(): SceneTexturePack {
  return {
    hullTex: createHullPlatingTexture(),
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
    marsTex: createSurfaceRegolithTexture('mars'),
    bumpTex: createSurfaceBumpTexture(),
  };
}

function addRichStarfield(
  envRoot: THREE.Group,
  textures: SceneTexturePack,
  opts: { hemisphereOnly?: boolean; density?: number; brightness?: number } = {}
) {
  const hemisphereOnly = opts.hemisphereOnly ?? false;
  const starCount = opts.density ?? 1250;
  const brightness = opts.brightness ?? 1.0;

  // Fine background stars + brighter hero stars
  const starPos = new Float32Array(starCount * 3);
  const starCol = new Float32Array(starCount * 3);
  const heroCount = Math.floor(starCount * 0.16);
  const heroPos = new Float32Array(heroCount * 3);
  const heroCol = new Float32Array(heroCount * 3);
  const c = new THREE.Color();

  for (let i = 0; i < starCount; i++) {
    const r = 108 + (i % 52);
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
      heroPos[i * 3] = px * 0.94;
      heroPos[i * 3 + 1] = py * 0.94;
      heroPos[i * 3 + 2] = pz * 0.94;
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
        size: 1.05,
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
        size: 2.35,
        vertexColors: true,
        sizeAttenuation: true,
        transparent: true,
        opacity: 0.92 * brightness,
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
    const spread = (((i * 73) % 100) / 100 - 0.5) * 28;
    const r = 135;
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
        size: 6.2,
        vertexColors: true,
        sizeAttenuation: true,
        transparent: true,
        opacity: 0.12 * brightness,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    )
  );
}

function createAtmosphereShaderMat(limbHex: number, power = 3.2, intensity = 0.72) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(limbHex) },
      uPower: { value: power },
      uIntensity: { value: intensity },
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
      varying vec3 vNormalWorld;
      varying vec3 vViewDir;
      void main() {
        float rim = pow(clamp(1.0 - max(0.0, dot(vNormalWorld, vViewDir)), 0.0, 1.0), uPower);
        gl_FragColor = vec4(uColor, rim * uIntensity);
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
    createSkyDomeShader(0x020611, 0x050d20, 0x091630)
  );
  bgRoot.add(skyDome);

  addRichStarfield(bgRoot, textures, { hemisphereOnly: false, density: 1350, brightness: 0.92 });
}

export function buildOrbitalEnvironment(envRoot: THREE.Group, textures: SceneTexturePack) {
  // Subtle crisp orbital space dust/distant stars (planet itself is rendered in blurred bgScene)
  addRichStarfield(envRoot, textures, { hemisphereOnly: false, density: 420, brightness: 0.45 });
}

export function buildSurfaceEnvironment(
  envRoot: THREE.Group,
  env: Exclude<EnvironmentType, 'orbit'>,
  textures: SceneTexturePack
) {
  // Rich Sky Dome Shader for Moon vs Mars
  const skyDome = new THREE.Mesh(
    new THREE.SphereGeometry(215, 36, 24),
    env === 'moon'
      ? createSkyDomeShader(0x02050d, 0x071022, 0x18253d)
      : createSkyDomeShader(0x160b14, 0x4b2219, 0xa85231)
  );
  envRoot.add(skyDome);

  addRichStarfield(envRoot, textures, {
    hemisphereOnly: true,
    density: env === 'moon' ? 1450 : 720,
    brightness: env === 'moon' ? 1.15 : 0.48,
  });

  if (env === 'moon') {
    // 3D Earthrise with cloud deck + atmospheric halo in the crisp lunar sky
    const earthInSky = new THREE.Mesh(
      new THREE.SphereGeometry(8.4, 42, 32),
      new THREE.MeshStandardMaterial({
        map: textures.earthTex,
        roughness: 0.72,
        metalness: 0.05,
        emissive: 0x0e3466,
        emissiveIntensity: 0.46,
      })
    );
    earthInSky.position.set(34, 30, -90);
    earthInSky.rotation.y = 1.15;
    envRoot.add(earthInSky);

    const earthClouds = new THREE.Mesh(
      new THREE.SphereGeometry(8.52, 36, 28),
      new THREE.MeshStandardMaterial({
        map: textures.earthCloudsTex,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      })
    );
    earthClouds.position.copy(earthInSky.position);
    envRoot.add(earthClouds);

    const earthGlow = new THREE.Mesh(
      new THREE.SphereGeometry(8.85, 36, 28),
      createAtmosphereShaderMat(0x38bdf8, 2.8, 0.9)
    );
    earthGlow.position.copy(earthInSky.position);
    envRoot.add(earthGlow);

    // Subtle distant solar flare disc low over lunar ridge
    const sunCore = new THREE.Mesh(
      new THREE.SphereGeometry(2.4, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0xfff7ed })
    );
    sunCore.position.set(-76, 18, -110);
    envRoot.add(sunCore);
  } else {
    // Martian dual moons Phobos + Deimos and warm solar scatter glow
    const phobos = new THREE.Mesh(
      new THREE.DodecahedronGeometry(2.9, 1),
      new THREE.MeshStandardMaterial({
        map: textures.moonTex,
        color: 0xc4a48f,
        roughness: 0.94,
        emissive: 0x2c1a14,
        emissiveIntensity: 0.25,
      })
    );
    phobos.scale.set(1.28, 0.9, 1.05);
    phobos.position.set(42, 28, -88);
    envRoot.add(phobos);

    const deimos = new THREE.Mesh(
      new THREE.DodecahedronGeometry(1.4, 1),
      new THREE.MeshStandardMaterial({
        map: textures.moonTex,
        color: 0xd6bfa8,
        roughness: 0.94,
      })
    );
    deimos.position.set(-34, 42, -96);
    envRoot.add(deimos);

    const martianSun = new THREE.Mesh(
      new THREE.SphereGeometry(2.8, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0xfde68a })
    );
    martianSun.position.set(-68, 14, -108);
    envRoot.add(martianSun);
  }

  // Sculpted high-detail cratered & dune terrain
  const groundGeo = new THREE.PlaneGeometry(260, 260, 112, 112);
  groundGeo.rotateX(-Math.PI / 2);
  const pos = groundGeo.attributes.position;

  const craters = [
    { x: -24, z: -20, r: 8.5, depth: 1.55 },
    { x: 26, z: -18, r: 7.2, depth: 1.3 },
    { x: -30, z: 18, r: 9.5, depth: 1.7 },
    { x: 24, z: 24, r: 6.5, depth: 1.15 },
    { x: 0, z: -34, r: 10.5, depth: 1.9 },
    { x: -42, z: -4, r: 12.0, depth: 2.2 },
    { x: 40, z: 6, r: 9.0, depth: 1.65 },
    { x: -16, z: 36, r: 6.2, depth: 1.0 },
    { x: 48, z: -34, r: 11.5, depth: 2.0 },
  ];

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const distFromCenter = Math.hypot(x, z);
    const padBlend = THREE.MathUtils.smoothstep(distFromCenter, 11.5, 22.0);

    let y =
      Math.sin(x * 0.1) * Math.cos(z * 0.095) * 0.95 +
      Math.cos(x * 0.24 - z * 0.21) * 0.3 +
      (env === 'mars' ? Math.sin(x * 0.38 + z * 0.14) * 0.22 : 0) +
      Math.max(0, distFromCenter - 32) * 0.075;

    for (const cr of craters) {
      const d = Math.hypot(x - cr.x, z - cr.z);
      if (d < cr.r * 1.4) {
        const t = d / cr.r;
        if (t < 1.0) y -= (1 - t * t) * cr.depth;
        const rim = Math.exp(-Math.pow((t - 1.0) / 0.2, 2)) * cr.depth * 0.32;
        y += rim;
      }
    }

    pos.setY(i, -2.55 + y * padBlend);
  }
  groundGeo.computeVertexNormals();

  const surfaceTex = env === 'moon' ? textures.moonTex : textures.marsTex;
  surfaceTex.repeat.set(24, 24);
  textures.bumpTex.repeat.set(28, 28);

  const ground = new THREE.Mesh(
    groundGeo,
    new THREE.MeshStandardMaterial({
      map: surfaceTex,
      bumpMap: textures.bumpTex,
      bumpScale: 0.16,
      roughness: 0.93,
      metalness: 0.03,
    })
  );
  ground.receiveShadow = true;
  envRoot.add(ground);

  // Instanced angular boulders/rocks scattered across terrain outside landing apron
  const rockCount = 90;
  const rockGeo = new THREE.DodecahedronGeometry(0.65, 0);
  const rockMat = new THREE.MeshStandardMaterial({
    map: surfaceTex,
    color: env === 'moon' ? 0x94a3b8 : 0xa14d33,
    roughness: 0.94,
    metalness: 0.04,
  });
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < rockCount; i++) {
    const angle = i * 2.39996;
    const rad = 14 + ((i * 19) % 58);
    const rx = Math.cos(angle) * rad;
    const rz = Math.sin(angle) * rad;
    const scaleBase = 0.38 + (i % 6) * 0.24;
    dummy.position.set(rx, -2.38 + scaleBase * 0.22, rz);
    dummy.rotation.set((i % 5) * 0.6, (i % 7) * 0.8, (i % 4) * 0.5);
    dummy.scale.set(scaleBase * 1.25, scaleBase * 0.72, scaleBase);
    dummy.updateMatrix();
    rocks.setMatrixAt(i, dummy.matrix);
  }
  rocks.castShadow = true;
  rocks.receiveShadow = true;
  rocks.computeBoundingSphere();
  envRoot.add(rocks);

  // Sintered regolith habitat apron + perimeter landing/hazard beacons
  const padMat = new THREE.MeshStandardMaterial({
    color: env === 'moon' ? 0x334155 : 0x4a2920,
    roughness: 0.82,
    metalness: 0.18,
  });
  const padSlab = new THREE.Mesh(new THREE.CylinderGeometry(11.6, 12.2, 0.14, 12), padMat);
  padSlab.position.set(0, -2.52, 0);
  padSlab.receiveShadow = true;
  envRoot.add(padSlab);

  const beaconGlowMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.4,
  });
  const beaconPoleMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    metalness: 0.75,
    roughness: 0.35,
  });
  for (let b = 0; b < 8; b++) {
    const ang = (b / 8) * Math.PI * 2 + Math.PI / 8;
    const bx = Math.cos(ang) * 11.4;
    const bz = Math.sin(ang) * 11.4;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 0.55, 8), beaconPoleMat);
    post.position.set(bx, -2.25, bz);
    envRoot.add(post);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), beaconGlowMat);
    bulb.position.set(bx, -1.94, bz);
    envRoot.add(bulb);
  }

  // Surface Outpost Infrastructure outside habitat pad (Solar Farm, Comms Tower, Rover, ISRU Tanks)
  const alloyMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.35, metalness: 0.82 });
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.8 });
  const goldFoil = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.25, metalness: 0.88 });
  const solarMat = new THREE.MeshStandardMaterial({ map: textures.solarTex, roughness: 0.18, metalness: 0.76 });
  const dishMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.35, metalness: 0.25 });

  // 1. Surface Solar Power Farm (back-left)
  for (let p = 0; p < 3; p++) {
    const sx = -18 + p * 3.4;
    const sz = -13.5;
    const tripod = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.28, 1.8, 8), darkMetal);
    tripod.position.set(sx, -1.65, sz);
    envRoot.add(tripod);
    const wing = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.08, 4.2), solarMat);
    wing.position.set(sx, -0.75, sz);
    wing.rotation.x = 0.48;
    wing.castShadow = true;
    envRoot.add(wing);
  }

  // 2. Surface Deep-Space & Internet Relay Tower (back-right)
  const towerGroup = new THREE.Group();
  towerGroup.position.set(17.5, -2.55, -13.0);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.32, 6.2, 8), alloyMat);
  mast.position.y = 3.1;
  mast.castShadow = true;
  towerGroup.add(mast);
  const towerDish = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 0.25, 0.45, 24), dishMat);
  towerDish.position.set(0, 5.4, 0.35);
  towerDish.rotation.x = 0.75;
  towerGroup.add(towerDish);
  const phasedPanel = new THREE.Mesh(
    new THREE.BoxGeometry(1.1, 1.1, 0.1),
    new THREE.MeshStandardMaterial({ map: textures.phasedArrayTex, roughness: 0.25, metalness: 0.7 })
  );
  phasedPanel.position.set(0.65, 3.8, 0.2);
  phasedPanel.rotation.y = -0.5;
  phasedPanel.rotation.x = -0.3;
  towerGroup.add(phasedPanel);
  const strobe = new THREE.Mesh(
    new THREE.SphereGeometry(0.14, 10, 8),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
  );
  strobe.position.y = 6.32;
  towerGroup.add(strobe);
  envRoot.add(towerGroup);

  // 3. Parked 6-Wheel Surface Exploration Rover (front-right perimeter)
  const roverGroup = new THREE.Group();
  roverGroup.position.set(14.5, -2.5, 8.8);
  roverGroup.rotation.y = -0.65;
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.65, 1.45), goldFoil);
  chassis.position.y = 0.85;
  chassis.castShadow = true;
  roverGroup.add(chassis);
  const cab = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.7, 1.3), alloyMat);
  cab.position.set(0.45, 1.38, 0);
  roverGroup.add(cab);
  const visor = new THREE.Mesh(
    new THREE.BoxGeometry(0.15, 0.42, 1.12),
    new THREE.MeshStandardMaterial({ color: 0x0ea5e9, emissive: 0x0284c7, emissiveIntensity: 0.4, roughness: 0.15 })
  );
  visor.position.set(1.02, 1.4, 0);
  roverGroup.add(visor);
  for (const wx of [-0.9, 0, 0.9]) {
    for (const wz of [-0.85, 0.85]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.24, 14), darkMetal);
      wheel.rotation.x = Math.PI / 2;
      wheel.position.set(wx, 0.36, wz);
      roverGroup.add(wheel);
    }
  }
  envRoot.add(roverGroup);

  // 4. ISRU Oxygen / Propellant Storage Tanks (left flank)
  for (let tIdx = 0; tIdx < 2; tIdx++) {
    const tank = new THREE.Mesh(new THREE.SphereGeometry(1.15, 22, 18), alloyMat);
    tank.position.set(-16.5, -1.2, 5.5 + tIdx * 3.1);
    tank.castShadow = true;
    envRoot.add(tank);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.78, 0.7, 14), darkMetal);
    collar.position.set(-16.5, -2.2, 5.5 + tIdx * 3.1);
    envRoot.add(collar);
  }

  // Distant mountain ridges / crater rim peaks framing the horizon
  const ridgeCount = 24;
  const ridgeGeo = new THREE.ConeGeometry(17, 13, 6);
  const ridgeMat = new THREE.MeshStandardMaterial({
    map: surfaceTex,
    color: env === 'moon' ? 0x64748b : 0x87402a,
    roughness: 0.96,
  });
  const ridges = new THREE.InstancedMesh(ridgeGeo, ridgeMat, ridgeCount);
  for (let i = 0; i < ridgeCount; i++) {
    const a = (i / ridgeCount) * Math.PI * 2;
    const rad = 104 + (i % 4) * 8;
    dummy.position.set(Math.cos(a) * rad, -0.6 + (i % 4) * 0.7, Math.sin(a) * rad);
    dummy.rotation.y = i * 0.65;
    dummy.scale.set(1.25 + (i % 3) * 0.35, 0.72 + (i % 4) * 0.32, 0.9);
    dummy.updateMatrix();
    ridges.setMatrixAt(i, dummy.matrix);
  }
  ridges.computeBoundingSphere();
  envRoot.add(ridges);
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
