import * as THREE from 'three';

export interface StationMaterials {
  brushedTitanium: THREE.MeshPhysicalMaterial;
  darkTitanium: THREE.MeshPhysicalMaterial;
  carbonComposite: THREE.MeshPhysicalMaterial;
  ceramicShield: THREE.MeshPhysicalMaterial;
  darkCeramicTiles: THREE.MeshPhysicalMaterial;
  goldKapton: THREE.MeshPhysicalMaterial;
  silverFoil: THREE.MeshPhysicalMaterial;
  tintedGlass: THREE.MeshPhysicalMaterial;
  solarCell: THREE.MeshPhysicalMaterial;
  radiatorWhite: THREE.MeshPhysicalMaterial;
  coolantConduit: THREE.MeshStandardMaterial;
  amberIndicator: THREE.MeshStandardMaterial;
  cyanFiber: THREE.MeshStandardMaterial;
  fastenerSteel: THREE.MeshStandardMaterial;
  dispose: () => void;
}

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s += 0x6d2b79f5;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function tileableNoise2D(x: number, y: number, period: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);

  const hash = (ix: number, iy: number) => {
    const px = ((ix % period) + period) % period;
    const py = ((iy % period) + period) % period;
    let h = Math.imul(px * 374761393 + py * 668265263 + seed * 1442695041, 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967295;
  };

  const a = hash(xi, yi);
  const b = hash(xi + 1, yi);
  const c = hash(xi, yi + 1);
  const d = hash(xi + 1, yi + 1);

  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbmTileable(u: number, v: number, baseFreq: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let freq = baseFreq;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * tileableNoise2D(u * freq, v * freq, freq, seed + i * 97);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

function heightToNormalTexture(
  heights: Float32Array,
  size: number,
  strength: number,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1
): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const at = (x: number, y: number) => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return heights[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const hL = at(x - 1, y);
      const hR = at(x + 1, y);
      const hD = at(x, y - 1);
      const hU = at(x, y + 1);

      const dx = (hR - hL) * strength;
      const dy = (hU - hD) * strength;
      let nx = -dx;
      let ny = -dy;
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
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function heightToBumpTexture(
  heights: Float32Array,
  size: number,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1
): THREE.DataTexture {
  let minH = Infinity;
  let maxH = -Infinity;
  const len = heights.length;
  for (let i = 0; i < len; i++) {
    const h = heights[i];
    if (h < minH) minH = h;
    if (h > maxH) maxH = h;
  }
  const invSpan = maxH > minH ? 255 / (maxH - minH) : 0;
  const data = new Uint8Array(len * 4);

  for (let i = 0; i < len; i++) {
    const v = Math.max(0, Math.min(255, Math.round((heights[i] - minH) * invSpan)));
    const idx = i * 4;
    data[idx] = v;
    data[idx + 1] = v;
    data[idx + 2] = v;
    data[idx + 3] = 255;
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

interface WorleyGrid {
  n: number;
  px: Float32Array;
  py: Float32Array;
  tx: Float32Array;
  ty: Float32Array;
  pz: Float32Array;
}

function buildWorleyGrid(n: number, seed: number): WorleyGrid {
  const rng = createRng(seed);
  const count = n * n;
  const px = new Float32Array(count);
  const py = new Float32Array(count);
  const tx = new Float32Array(count);
  const ty = new Float32Array(count);
  const pz = new Float32Array(count);

  for (let cy = 0; cy < n; cy++) {
    for (let cx = 0; cx < n; cx++) {
      const i = cy * n + cx;
      px[i] = cx + 0.14 + 0.72 * rng();
      py[i] = cy + 0.14 + 0.72 * rng();
      tx[i] = (rng() - 0.5) * 2.0;
      ty[i] = (rng() - 0.5) * 2.0;
      pz[i] = (rng() - 0.5) * 0.35;
    }
  }
  return { n, px, py, tx, ty, pz };
}

/**
 * Samples a seamlessly tileable Worley Voronoi facet + sharp crease height.
 * Returns [height, creaseStrength].
 */
function sampleWorleyCrinkle(
  grid: WorleyGrid,
  u: number,
  v: number,
  creaseSharpness: number
): [number, number] {
  const n = grid.n;
  const gx = u * n;
  const gy = v * n;
  const baseCx = Math.floor(gx);
  const baseCy = Math.floor(gy);

  let dSq1 = 1e9;
  let dSq2 = 1e9;
  let bestDx = 0;
  let bestDy = 0;
  let bestIdx = 0;

  for (let oy = -1; oy <= 1; oy++) {
    const cyRaw = baseCy + oy;
    const wy = ((cyRaw % n) + n) % n;
    const offY = cyRaw - wy;
    const rowOff = wy * n;

    for (let ox = -1; ox <= 1; ox++) {
      const cxRaw = baseCx + ox;
      const wx = ((cxRaw % n) + n) % n;
      const offX = cxRaw - wx;
      const idx = rowOff + wx;

      const dx = gx - (grid.px[idx] + offX);
      const dy = gy - (grid.py[idx] + offY);
      const dSq = dx * dx + dy * dy;

      if (dSq < dSq1) {
        dSq2 = dSq1;
        dSq1 = dSq;
        bestDx = dx;
        bestDy = dy;
        bestIdx = idx;
      } else if (dSq < dSq2) {
        dSq2 = dSq;
      }
    }
  }

  const d1 = Math.sqrt(dSq1);
  const d2 = Math.sqrt(dSq2);
  const edge = d2 - d1;
  const crease = Math.exp(-edge * creaseSharpness);
  const interiorFade = 1.0 - Math.exp(-edge * (creaseSharpness * 1.4));
  const facetTilt =
    (bestDx * grid.tx[bestIdx] + bestDy * grid.ty[bestIdx]) * 0.28 * interiorFade +
    grid.pz[bestIdx] * 0.14 * interiorFade;

  return [0.5 + facetTilt + crease * 0.42, crease];
}

/**
 * Heat-tinted & anodized aerospace aluminum / gunmetal titanium plating
 * with crisp recessed panel seams, countersunk fastener dimples, and
 * gently varied roughness to break up surface highlights as the station rotates.
 */
function createHeatTintedMetalMaps(
  anisotropy: number,
  variant: 'aluminum' | 'gunmetal'
): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  normalMap: THREE.DataTexture;
} {
  const size = 512;
  const [cColor, ctxColor] = makeCanvas(size);
  const [cRough, ctxRough] = makeCanvas(size);
  const heights = new Float32Array(size * size);
  const rng = createRng(variant === 'aluminum' ? 101 : 202);

  const isAl = variant === 'aluminum';
  ctxColor.fillStyle = isAl ? '#aeb8c4' : '#363e4c';
  ctxColor.fillRect(0, 0, size, size);

  ctxRough.fillStyle = isAl ? '#7c7c7c' : '#868686';
  ctxRough.fillRect(0, 0, size, size);

  // Subtle per-panel coating & heat-tint temper bands (4x4 machined plates)
  const panels = 4;
  const step = size / panels;

  for (let py = 0; py < panels; py++) {
    for (let px = 0; px < panels; px++) {
      const x0 = px * step;
      const y0 = py * step;
      const panelBias = (rng() - 0.5) * (isAl ? 12 : 8);

      // Slight panel-to-panel anodized tone shift
      const rBase = (isAl ? 174 : 54) + panelBias;
      const gBase = (isAl ? 184 : 62) + panelBias;
      const bBase = (isAl ? 196 : 76) + panelBias;
      ctxColor.fillStyle = `rgb(${Math.round(rBase)}, ${Math.round(gBase)}, ${Math.round(bBase)})`;
      ctxColor.fillRect(x0, y0, step, step);

      // Per-panel roughness variation (breaks up specular across panels)
      const rRough = Math.round((isAl ? 116 : 126) + (rng() - 0.5) * 38);
      ctxRough.fillStyle = `rgb(${rRough}, ${rRough}, ${rRough})`;
      ctxRough.fillRect(x0, y0, step, step);

      // Authentic heat-tint temper zone (warm straw/bronze to cool titanium oxide blue)
      const hx = x0 + step * (0.25 + rng() * 0.5);
      const hy = y0 + step * (0.25 + rng() * 0.5);
      const hr = step * (0.55 + rng() * 0.45);
      const heatGrad = ctxColor.createRadialGradient(hx, hy, hr * 0.08, hx, hy, hr);
      if (isAl) {
        heatGrad.addColorStop(0, 'rgba(182, 146, 98, 0.20)');
        heatGrad.addColorStop(0.42, 'rgba(126, 118, 162, 0.16)');
        heatGrad.addColorStop(0.76, 'rgba(92, 130, 174, 0.16)');
        heatGrad.addColorStop(1, 'rgba(188, 197, 208, 0)');
      } else {
        heatGrad.addColorStop(0, 'rgba(164, 114, 62, 0.24)');
        heatGrad.addColorStop(0.45, 'rgba(96, 86, 142, 0.20)');
        heatGrad.addColorStop(0.8, 'rgba(64, 108, 162, 0.18)');
        heatGrad.addColorStop(1, 'rgba(58, 66, 80, 0)');
      }
      ctxColor.fillStyle = heatGrad;
      ctxColor.fillRect(x0, y0, step, step);
    }
  }

  // Fine directional machining brush streaks + roughness breakup
  for (let i = 0; i < 1600; i++) {
    const y = rng() * size;
    const x = rng() * size;
    const w = 22 + rng() * 88;
    const bright = rng() > 0.5;
    ctxColor.fillStyle = bright
      ? isAl
        ? 'rgba(255,255,255,0.032)'
        : 'rgba(210,225,245,0.035)'
      : 'rgba(12,16,24,0.035)';
    ctxColor.fillRect(x, y, w, 1);
    ctxColor.fillRect(x - size, y, w, 1);

    ctxRough.fillStyle = bright ? 'rgba(205,205,205,0.09)' : 'rgba(95,95,95,0.09)';
    ctxRough.fillRect(x, y, w, 1);
    ctxRough.fillRect(x - size, y, w, 1);
  }

  // Heightfield: machining micro-grooves + recessed panel seams + countersunk fastener dimples
  for (let y = 0; y < size; y++) {
    const v = y / size;
    const rowJitter = (tileableNoise2D(0.5, v * 128, 128, 71) - 0.5) * 0.08;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      let h = 0.8 + rowJitter + (fbmTileable(u, v, 8, 3, 44) - 0.5) * 0.08;

      const lx = x % step;
      const ly = y % step;
      const dx = Math.min(lx, step - lx);
      const dy = Math.min(ly, step - ly);
      const edgeDist = Math.min(dx, dy);

      // Clean chamfered seam valley at panel boundaries
      if (edgeDist < 2.2) {
        h -= (2.2 - edgeDist) * 0.22;
      }

      // Countersunk corner fastener dimples
      const corners = [
        [10, 10],
        [step - 10, 10],
        [10, step - 10],
        [step - 10, step - 10],
      ];
      for (let k = 0; k < 4; k++) {
        const d = Math.hypot(lx - corners[k][0], ly - corners[k][1]);
        if (d < 3.2) {
          h -= (1 - d / 3.2) * 0.24;
        }
      }

      heights[y * size + x] = h;
    }
  }

  // Softened anodized seam lines & corner rivet shading on color + matte seams in roughness
  ctxColor.strokeStyle = isAl ? 'rgba(44, 52, 64, 0.26)' : 'rgba(18, 22, 28, 0.46)';
  ctxColor.lineWidth = 1.5;
  ctxRough.strokeStyle = '#c8c8c8';
  ctxRough.lineWidth = 2.5;

  for (let i = 0; i <= panels; i++) {
    const p = i * step;
    ctxColor.beginPath();
    ctxColor.moveTo(0, p);
    ctxColor.lineTo(size, p);
    ctxColor.moveTo(p, 0);
    ctxColor.lineTo(p, size);
    ctxColor.stroke();

    ctxRough.beginPath();
    ctxRough.moveTo(0, p);
    ctxRough.lineTo(size, p);
    ctxRough.moveTo(p, 0);
    ctxRough.lineTo(p, size);
    ctxRough.stroke();
  }

  // Tiny anodized fastener rings at panel corners
  for (let py = 0; py < panels; py++) {
    for (let px = 0; px < panels; px++) {
      const x0 = px * step;
      const y0 = py * step;
      for (const [cx, cy] of [
        [x0 + 10, y0 + 10],
        [x0 + step - 10, y0 + 10],
        [x0 + 10, y0 + step - 10],
        [x0 + step - 10, y0 + step - 10],
      ]) {
        ctxColor.fillStyle = isAl ? 'rgba(65, 76, 92, 0.42)' : 'rgba(20, 24, 32, 0.58)';
        ctxColor.beginPath();
        ctxColor.arc(cx, cy, 2.0, 0, Math.PI * 2);
        ctxColor.fill();
      }
    }
  }

  return {
    map: finalizeTexture(cColor, true, anisotropy, 1, 1),
    roughnessMap: finalizeTexture(cRough, false, anisotropy, 1, 1),
    normalMap: heightToNormalTexture(heights, size, 2.4, anisotropy, 1, 1),
  };
}

function createCarbonCompositeMaps(anisotropy: number): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  normalMap: THREE.DataTexture;
} {
  const size = 256;
  const [cColor, ctxColor] = makeCanvas(size);
  const [cRough, ctxRough] = makeCanvas(size);
  const heights = new Float32Array(size * size);

  ctxColor.fillStyle = '#151921';
  ctxColor.fillRect(0, 0, size, size);
  ctxRough.fillStyle = '#b4b4b4';
  ctxRough.fillRect(0, 0, size, size);

  const cell = 8;
  const count = size / cell;
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      const phase = (row + col) % 4;
      const isWarp = phase < 2;
      const x = col * cell;
      const y = row * cell;

      if (isWarp) {
        ctxColor.fillStyle = '#242b38';
        ctxColor.fillRect(x, y, cell, cell - 1);
        ctxRough.fillStyle = '#a2a2a2';
        ctxRough.fillRect(x, y, cell, cell - 1);
      } else {
        ctxColor.fillStyle = '#191f2a';
        ctxColor.fillRect(x, y, cell - 1, cell);
        ctxRough.fillStyle = '#c4c4c4';
        ctxRough.fillRect(x, y, cell - 1, cell);
      }
    }
  }

  for (let y = 0; y < size; y++) {
    const row = Math.floor(y / cell);
    const ly = (y % cell) / cell;
    for (let x = 0; x < size; x++) {
      const col = Math.floor(x / cell);
      const lx = (x % cell) / cell;
      const isWarp = (row + col) % 4 < 2;
      const crest = isWarp ? Math.sin(ly * Math.PI) : Math.sin(lx * Math.PI);
      heights[y * size + x] = crest * 0.45 + (fbmTileable(x / size, y / size, 16, 2, 19) - 0.5) * 0.08;
    }
  }

  return {
    map: finalizeTexture(cColor, true, anisotropy, 4, 4),
    roughnessMap: finalizeTexture(cRough, false, anisotropy, 4, 4),
    normalMap: heightToNormalTexture(heights, size, 2.2, anisotropy, 4, 4),
  };
}

/**
 * Chalky, porous, rough ceramic thermal tiles (both chalky white MMOD/Beta-cloth
 * and dark porous PICA-X ventral shielding).
 */
function createChalkyPorousCeramicMaps(
  anisotropy: number,
  variant: 'white' | 'dark'
): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  normalMap: THREE.DataTexture;
} {
  const size = 512;
  const [cColor, ctxColor] = makeCanvas(size);
  const [cRough, ctxRough] = makeCanvas(size);
  const heights = new Float32Array(size * size);
  const rng = createRng(variant === 'white' ? 303 : 404);

  const isWhite = variant === 'white';
  const baseRgb = isWhite ? [240, 241, 243] : [30, 35, 44];
  const seamHex = isWhite ? '#b9c0c9' : '#11151c';

  ctxColor.fillStyle = seamHex;
  ctxColor.fillRect(0, 0, size, size);
  ctxRough.fillStyle = '#f2f2f2';
  ctxRough.fillRect(0, 0, size, size);

  const rows = 10;
  const cols = 6;
  const tileH = size / rows;
  const tileW = size / cols;

  // Tile body fills with subtle mineral variation
  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (tileW * 0.5);
    for (let c = -1; c <= cols; c++) {
      const x = c * tileW + offset;
      const y = r * tileH;
      const delta = Math.round((rng() - 0.5) * (isWhite ? 10 : 6));
      ctxColor.fillStyle = `rgb(${baseRgb[0] + delta}, ${baseRgb[1] + delta}, ${baseRgb[2] + delta})`;
      ctxColor.fillRect(x + 1.5, y + 1.5, tileW - 3, tileH - 3);

      const rv = Math.round((isWhite ? 236 : 224) + (rng() - 0.5) * 18);
      ctxRough.fillStyle = `rgb(${rv}, ${rv}, ${rv})`;
      ctxRough.fillRect(x + 1.5, y + 1.5, tileW - 3, tileH - 3);
    }
  }

  // Chalky mineral pores & fibrous ceramic grain in color, roughness, and heightfield
  const imgColor = ctxColor.getImageData(0, 0, size, size);
  const imgRough = ctxRough.getImageData(0, 0, size, size);
  const dC = imgColor.data;
  const dR = imgRough.data;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const row = Math.floor(y / tileH);
    const ly = y - row * tileH;
    const rowOffset = (row % 2) * (tileW * 0.5);

    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = (y * size + x) * 4;

      const gx = ((x - rowOffset) % tileW + tileW) % tileW;
      const edgeX = Math.min(gx, tileW - gx);
      const edgeY = Math.min(ly, tileH - ly);
      const isSeam = edgeX < 1.6 || edgeY < 1.6;

      // Multi-scale porous grain + fine pinholes
      const macroGrain = fbmTileable(u, v, 16, 3, isWhite ? 511 : 611);
      const microGrain = tileableNoise2D(u * 128, v * 128, 128, isWhite ? 711 : 811);
      const pore = microGrain < 0.16 ? (0.16 - microGrain) * 2.8 : 0;

      let h = 0.72 + (macroGrain - 0.5) * 0.24 + (microGrain - 0.5) * 0.22 - pore * 0.45;
      if (isSeam) {
        h -= 0.36;
      }
      heights[y * size + x] = h;

      if (!isSeam) {
        const shadeDelta = Math.round((macroGrain - 0.5) * (isWhite ? 14 : 10) - pore * (isWhite ? 26 : 12));
        dC[idx] = Math.max(0, Math.min(255, dC[idx] + shadeDelta));
        dC[idx + 1] = Math.max(0, Math.min(255, dC[idx + 1] + shadeDelta));
        dC[idx + 2] = Math.max(0, Math.min(255, dC[idx + 2] + shadeDelta));

        const rDelta = Math.round((microGrain - 0.5) * 18 + pore * 16);
        const rVal = Math.max(200, Math.min(255, dR[idx] + rDelta));
        dR[idx] = rVal;
        dR[idx + 1] = rVal;
        dR[idx + 2] = rVal;
      }
    }
  }

  ctxColor.putImageData(imgColor, 0, 0);
  ctxRough.putImageData(imgRough, 0, 0);

  return {
    map: finalizeTexture(cColor, true, anisotropy, 2, 2),
    roughnessMap: finalizeTexture(cRough, false, anisotropy, 2, 2),
    normalMap: heightToNormalTexture(heights, size, 3.1, anisotropy, 2, 2),
  };
}

/**
 * 3D Crinkled Metallic MLI Foil Wrapping (Gold Kapton & Aluminized Silver Mylar).
 * Uses 1024x1024 multi-scale Voronoi polygonal foil facets + sharp crease ridges
 * to produce a crisp bumpMap, subtle blanket seams (reduced striping), low roughness,
 * and controlled-brightness metallic albedo.
 */
function createCrinkledFoilMaps(
  anisotropy: number,
  variant: 'gold' | 'silver'
): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.DataTexture;
} {
  const size = 1024;
  const [cColor, ctxColor] = makeCanvas(size);
  const [cRough, ctxRough] = makeCanvas(size);
  const heights = new Float32Array(size * size);

  const imgColor = ctxColor.createImageData(size, size);
  const imgRough = ctxRough.createImageData(size, size);
  const dC = imgColor.data;
  const dR = imgRough.data;

  const isGold = variant === 'gold';
  const seedBase = isGold ? 901 : 955;
  const macroGrid = buildWorleyGrid(8, seedBase);
  const mesoGrid = buildWorleyGrid(18, seedBase + 47);

  // Subtle broad MLI quilting (reduced from 5x5@repeat2 = 10 down to 2@repeat1 = 2)
  const quiltFreq = 2;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;

      // Multi-scale crisp polygonal foil crinkle facets
      const [hMacro, cMacro] = sampleWorleyCrinkle(macroGrid, u, v, 14.0);
      const [hMeso, cMeso] = sampleWorleyCrinkle(mesoGrid, u, v, 17.5);
      const microNoise = tileableNoise2D(u * 40, v * 40, 40, seedBase + 113);
      const microRidge = 1.0 - Math.abs(microNoise * 2.0 - 1.0);

      // Gentle broad blanket pillowing & soft organic seam (no bold diagonal stripes)
      const du = (u + v) * quiltFreq;
      const dv = (u - v) * quiltFreq;
      const fu = du - Math.floor(du);
      const fv = dv - Math.floor(dv);
      const pillow = Math.pow(Math.sin(fu * Math.PI) * Math.sin(fv * Math.PI), 0.65);

      const edgeDist = Math.min(fu, 1 - fu, fv, 1 - fv);
      const seamLine = edgeDist < 0.018 ? (1 - edgeDist / 0.018) * (0.45 + 0.55 * cMacro) : 0;

      const h =
        hMacro * 0.52 +
        hMeso * 0.34 +
        microRidge * 0.14 +
        pillow * 0.16 -
        seamLine * 0.14;
      heights[y * size + x] = h;

      // Controlled-brightness metallic albedo with subtle crease & facet variation
      const creaseStrength = Math.min(1, cMacro * 0.65 + cMeso * 0.45);
      const toneDelta = (hMacro - 0.5) * 0.18 + pillow * 0.06 - creaseStrength * 0.12 - seamLine * 0.12;
      const idx = (y * size + x) * 4;

      if (isGold) {
        // Rich, authentic amber-gold Kapton foil (reduced glare/brightness)
        const r = Math.max(122, Math.min(208, Math.round(176 + toneDelta * 58)));
        const g = Math.max(70, Math.min(138, Math.round(112 + toneDelta * 44)));
        const b = Math.max(10, Math.min(42, Math.round(22 + toneDelta * 16)));
        dC[idx] = r;
        dC[idx + 1] = g;
        dC[idx + 2] = b;
        dC[idx + 3] = 255;
      } else {
        // Controlled-brightness aluminized silver Mylar foil (no blinding whiteout)
        const lum = Math.max(104, Math.min(180, Math.round(148 + toneDelta * 52)));
        dC[idx] = Math.round(lum * 0.96);
        dC[idx + 1] = Math.round(lum * 0.99);
        dC[idx + 2] = Math.min(255, Math.round(lum * 1.04));
        dC[idx + 3] = 255;
      }

      // Low-roughness variation: mirror-crisp foil facets (~0.55..0.75 * material.roughness),
      // slightly rougher only right inside sharp crease folds (~0.92..1.0)
      const roughFactor = 0.58 + creaseStrength * 0.34 + seamLine * 0.14 + (1 - microRidge) * 0.08;
      const rByte = Math.max(128, Math.min(255, Math.round(roughFactor * 255)));
      dR[idx] = rByte;
      dR[idx + 1] = rByte;
      dR[idx + 2] = rByte;
      dR[idx + 3] = 255;
    }
  }

  ctxColor.putImageData(imgColor, 0, 0);
  ctxRough.putImageData(imgRough, 0, 0);

  return {
    map: finalizeTexture(cColor, true, anisotropy, 1, 1),
    roughnessMap: finalizeTexture(cRough, false, anisotropy, 1, 1),
    bumpMap: heightToBumpTexture(heights, size, anisotropy, 1, 1),
  };
}

function createSolarCellMaps(anisotropy: number): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  normalMap: THREE.DataTexture;
} {
  const size = 1024;
  const [cColor, ctxColor] = makeCanvas(size);
  const [cRough, ctxRough] = makeCanvas(size);
  const heights = new Float32Array(size * size);

  ctxColor.fillStyle = '#070b14';
  ctxColor.fillRect(0, 0, size, size);
  ctxRough.fillStyle = '#ececec';
  ctxRough.fillRect(0, 0, size, size);

  const cols = 4;
  const rows = 8;
  const cw = size / cols;
  const ch = size / rows;
  const padX = 7;
  const padY = 5;
  const chamfer = 10;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = c * cw + padX;
      const y = r * ch + padY;
      const w = cw - padX * 2;
      const h = ch - padY * 2;

      const jitter = ((r * 7 + c * 13) % 5) - 2;
      const bShift = jitter * 3;
      const roughJitter = 204 + jitter * 8;

      const drawChamferedWafer = (ctx: CanvasRenderingContext2D) => {
        ctx.beginPath();
        ctx.moveTo(x + chamfer, y);
        ctx.lineTo(x + w - chamfer, y);
        ctx.lineTo(x + w, y + chamfer);
        ctx.lineTo(x + w, y + h - chamfer);
        ctx.lineTo(x + w - chamfer, y + h);
        ctx.lineTo(x + chamfer, y + h);
        ctx.lineTo(x, y + h - chamfer);
        ctx.lineTo(x, y + chamfer);
        ctx.closePath();
      };

      drawChamferedWafer(ctxColor);
      ctxColor.fillStyle = `rgb(${12 + Math.max(0, bShift)}, ${30 + bShift}, ${72 + bShift})`;
      ctxColor.fill();

      drawChamferedWafer(ctxRough);
      ctxRough.fillStyle = `rgb(${roughJitter}, ${roughJitter}, ${roughJitter})`;
      ctxRough.fill();

      ctxColor.save();
      drawChamferedWafer(ctxColor);
      ctxColor.clip();

      ctxColor.fillStyle = 'rgba(120, 152, 200, 0.14)';
      for (let fy = y + 10; fy < y + h - 6; fy += 10) {
        ctxColor.fillRect(x + 4, fy, w - 8, 1.5);
      }

      ctxColor.fillStyle = 'rgba(155, 178, 210, 0.34)';
      ctxColor.fillRect(x + w * 0.33 - 1, y, 2, h);
      ctxColor.fillRect(x + w * 0.67 - 1, y, 2, h);

      ctxColor.strokeStyle = 'rgba(26, 48, 86, 0.75)';
      ctxColor.lineWidth = 2;
      drawChamferedWafer(ctxColor);
      ctxColor.stroke();

      ctxColor.restore();

      ctxColor.fillStyle = 'rgba(138, 92, 52, 0.55)';
      ctxColor.fillRect(x + w * 0.33 - 3, y - 3, 6, 4);
      ctxColor.fillRect(x + w * 0.67 - 3, y - 3, 6, 4);
    }
  }

  // Heightfield for crisp wafer bevel relief
  for (let py = 0; py < size; py++) {
    const ly = py % ch;
    const inY = ly >= padY && ly <= ch - padY;
    const dy = Math.min(ly - padY, ch - padY - ly);
    for (let px = 0; px < size; px++) {
      const lx = px % cw;
      const inX = lx >= padX && lx <= cw - padX;
      const dx = Math.min(lx - padX, cw - padX - lx);
      let hv = 0.15;
      if (inX && inY && dx + dy >= chamfer) {
        const edge = Math.min(dx, dy);
        hv = edge < 3 ? 0.45 + (edge / 3) * 0.4 : 0.85;
      }
      heights[py * size + px] = hv;
    }
  }

  return {
    map: finalizeTexture(cColor, true, anisotropy, 1, 1),
    roughnessMap: finalizeTexture(cRough, false, anisotropy, 1, 1),
    normalMap: heightToNormalTexture(heights, size, 2.0, anisotropy, 1, 1),
  };
}

export function createStationMaterials(
  renderer: THREE.WebGLRenderer,
  isSoftwareGl: boolean
): StationMaterials {
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const aniso = Math.min(maxAniso || 1, 16);

  const textures: THREE.Texture[] = [];
  const materials: THREE.Material[] = [];

  const aluminumMaps = createHeatTintedMetalMaps(aniso, 'aluminum');
  textures.push(aluminumMaps.map, aluminumMaps.roughnessMap, aluminumMaps.normalMap);

  const gunmetalMaps = createHeatTintedMetalMaps(aniso, 'gunmetal');
  textures.push(gunmetalMaps.map, gunmetalMaps.roughnessMap, gunmetalMaps.normalMap);

  const carbonMaps = createCarbonCompositeMaps(aniso);
  textures.push(carbonMaps.map, carbonMaps.roughnessMap, carbonMaps.normalMap);

  const whiteCeramicMaps = createChalkyPorousCeramicMaps(aniso, 'white');
  textures.push(whiteCeramicMaps.map, whiteCeramicMaps.roughnessMap, whiteCeramicMaps.normalMap);

  const darkCeramicMaps = createChalkyPorousCeramicMaps(aniso, 'dark');
  textures.push(darkCeramicMaps.map, darkCeramicMaps.roughnessMap, darkCeramicMaps.normalMap);

  const goldFoilMaps = createCrinkledFoilMaps(aniso, 'gold');
  textures.push(goldFoilMaps.map, goldFoilMaps.roughnessMap, goldFoilMaps.bumpMap);

  const silverFoilMaps = createCrinkledFoilMaps(aniso, 'silver');
  textures.push(silverFoilMaps.map, silverFoilMaps.roughnessMap, silverFoilMaps.bumpMap);

  const solarMaps = createSolarCellMaps(aniso);
  textures.push(solarMaps.map, solarMaps.roughnessMap, solarMaps.normalMap);

  // Heat-tinted, anodized aerospace aluminum-titanium plating
  const brushedTitanium = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: aluminumMaps.map,
    roughnessMap: aluminumMaps.roughnessMap,
    normalMap: aluminumMaps.normalMap,
    normalScale: new THREE.Vector2(1.0, 1.0),
    metalness: 0.92,
    roughness: 0.56,
    anisotropy: 0.72,
    iridescence: 0.2,
    iridescenceIOR: 1.42,
    iridescenceThicknessRange: [140, 320],
    clearcoat: 0,
    envMapIntensity: 0.78,
  });

  // Heat-treated dark coated titanium / Inconel structural frames
  const darkTitanium = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: gunmetalMaps.map,
    roughnessMap: gunmetalMaps.roughnessMap,
    normalMap: gunmetalMaps.normalMap,
    normalScale: new THREE.Vector2(1.0, 1.0),
    metalness: 0.88,
    roughness: 0.58,
    anisotropy: 0.58,
    iridescence: 0.24,
    iridescenceIOR: 1.45,
    iridescenceThicknessRange: [160, 340],
    clearcoat: 0,
    envMapIntensity: 0.76,
  });

  // Dry matte CFRP carbon composite weave
  const carbonComposite = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: carbonMaps.map,
    roughnessMap: carbonMaps.roughnessMap,
    normalMap: carbonMaps.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    metalness: 0.14,
    roughness: 0.92,
    clearcoat: 0,
    envMapIntensity: 0.48,
  });

  // Chalky, porous, rough white ceramic thermal shield
  const ceramicShield = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: whiteCeramicMaps.map,
    roughnessMap: whiteCeramicMaps.roughnessMap,
    normalMap: whiteCeramicMaps.normalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    metalness: 0.0,
    roughness: 0.98,
    specularIntensity: 0.08,
    clearcoat: 0,
    envMapIntensity: 0.36,
  });

  // Porous dark matte PICA-X thermal protection tiles
  const darkCeramicTiles = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: darkCeramicMaps.map,
    roughnessMap: darkCeramicMaps.roughnessMap,
    normalMap: darkCeramicMaps.normalMap,
    normalScale: new THREE.Vector2(1.1, 1.1),
    metalness: 0.04,
    roughness: 0.96,
    specularIntensity: 0.1,
    clearcoat: 0,
    envMapIntensity: 0.4,
  });

  // Crisp 3D crinkled metallic gold Kapton MLI foil wrapping (exact metallic + low roughness)
  const goldKapton = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: goldFoilMaps.map,
    roughnessMap: goldFoilMaps.roughnessMap,
    bumpMap: goldFoilMaps.bumpMap,
    bumpScale: 0.028,
    metalness: 1.0,
    roughness: 0.18,
    clearcoat: 0,
    envMapIntensity: 1.02,
  });

  // Crisp 3D crinkled metallic silver aluminized Mylar MLI foil wrapping (exact metallic + low roughness)
  const silverFoil = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: silverFoilMaps.map,
    roughnessMap: silverFoilMaps.roughnessMap,
    bumpMap: silverFoilMaps.bumpMap,
    bumpScale: 0.028,
    metalness: 1.0,
    roughness: 0.16,
    clearcoat: 0,
    envMapIntensity: 0.94,
  });

  const tintedGlass = new THREE.MeshPhysicalMaterial({
    color: 0x0a1624,
    metalness: 0.08,
    roughness: 0.08,
    transmission: isSoftwareGl ? 0 : 0.72,
    transparent: true,
    opacity: isSoftwareGl ? 0.58 : 0.94,
    ior: 1.54,
    thickness: 0.65,
    clearcoat: 0.55,
    clearcoatRoughness: 0.1,
    depthWrite: false,
    envMapIntensity: 0.95,
  });

  const solarCell = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: solarMaps.map,
    roughnessMap: solarMaps.roughnessMap,
    normalMap: solarMaps.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    metalness: 0.12,
    roughness: 0.6,
    specularIntensity: 0.26,
    specularColor: new THREE.Color(0x5b7db1),
    clearcoat: 0.05,
    clearcoatRoughness: 0.55,
    envMapIntensity: 0.42,
  });

  // Chalky matte porous thermal radiator panels
  const radiatorWhite = new THREE.MeshPhysicalMaterial({
    color: 0xf8f9fa,
    map: whiteCeramicMaps.map,
    roughnessMap: whiteCeramicMaps.roughnessMap,
    normalMap: whiteCeramicMaps.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    metalness: 0.02,
    roughness: 0.95,
    specularIntensity: 0.1,
    clearcoat: 0,
    envMapIntensity: 0.36,
  });

  const coolantConduit = new THREE.MeshStandardMaterial({
    color: 0xa6b4c4,
    roughnessMap: aluminumMaps.roughnessMap,
    metalness: 0.9,
    roughness: 0.52,
    envMapIntensity: 0.78,
  });

  const amberIndicator = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: new THREE.Color(0xf59e0b),
    emissiveIntensity: 0.85,
    roughness: 0.38,
    metalness: 0.15,
  });

  const cyanFiber = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: new THREE.Color(0x38bdf8),
    emissiveIntensity: 0.85,
    roughness: 0.36,
    metalness: 0.15,
  });

  const fastenerSteel = new THREE.MeshStandardMaterial({
    color: 0xb2bcc8,
    metalness: 0.94,
    roughness: 0.24,
    envMapIntensity: 0.76,
  });

  materials.push(
    brushedTitanium,
    darkTitanium,
    carbonComposite,
    ceramicShield,
    darkCeramicTiles,
    goldKapton,
    silverFoil,
    tintedGlass,
    solarCell,
    radiatorWhite,
    coolantConduit,
    amberIndicator,
    cyanFiber,
    fastenerSteel
  );

  return {
    brushedTitanium,
    darkTitanium,
    carbonComposite,
    ceramicShield,
    darkCeramicTiles,
    goldKapton,
    silverFoil,
    tintedGlass,
    solarCell,
    radiatorWhite,
    coolantConduit,
    amberIndicator,
    cyanFiber,
    fastenerSteel,
    dispose: () => {
      textures.forEach((t) => t.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
