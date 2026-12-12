import * as THREE from 'three';

export interface StationMaterials {
  brushedTitanium: THREE.MeshPhysicalMaterial;
  darkTitanium: THREE.MeshPhysicalMaterial;
  carbonComposite: THREE.MeshPhysicalMaterial;
  ceramicShield: THREE.MeshPhysicalMaterial;
  darkCeramicTiles: THREE.MeshPhysicalMaterial;
  goldKapton: THREE.MeshPhysicalMaterial;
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

function createBrushedTitaniumMaps(anisotropy: number): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const size = 512;
  const [cColor, ctxColor] = makeCanvas(size);
  const [cRough, ctxRough] = makeCanvas(size);

  ctxColor.fillStyle = '#c8d1dc';
  ctxColor.fillRect(0, 0, size, size);
  ctxRough.fillStyle = '#565656';
  ctxRough.fillRect(0, 0, size, size);

  // Anisotropic brushed metal streaks
  for (let i = 0; i < 2400; i++) {
    const y = Math.random() * size;
    const x = Math.random() * size;
    const w = 36 + Math.random() * 140;
    const bright = Math.random() > 0.5;
    ctxColor.fillStyle = bright ? 'rgba(255,255,255,0.06)' : 'rgba(20,28,38,0.05)';
    ctxColor.fillRect(x, y, w, 1);
    ctxColor.fillRect(x - size, y, w, 1);

    ctxRough.fillStyle = bright ? 'rgba(130,130,130,0.08)' : 'rgba(50,50,50,0.08)';
    ctxRough.fillRect(x, y, w, 1);
    ctxRough.fillRect(x - size, y, w, 1);
  }

  // Machined aerospace panel seams & rivet corners
  ctxColor.strokeStyle = 'rgba(42, 52, 66, 0.38)';
  ctxColor.lineWidth = 1.5;
  ctxRough.strokeStyle = '#9a9a9a';
  ctxRough.lineWidth = 2;

  const step = size / 4;
  for (let i = 0; i <= 4; i++) {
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

  // Subtle panel bevel highlight
  ctxColor.strokeStyle = 'rgba(248, 250, 252, 0.25)';
  ctxColor.lineWidth = 1;
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 4; j++) {
      ctxColor.strokeRect(i * step + 2, j * step + 2, step - 4, step - 4);
    }
  }

  return {
    map: finalizeTexture(cColor, true, anisotropy, 2, 2),
    roughnessMap: finalizeTexture(cRough, false, anisotropy, 2, 2),
  };
}

function createCarbonCompositeMaps(anisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 256;
  const [cColor, ctxColor] = makeCanvas(size);
  const [cBump, ctxBump] = makeCanvas(size);

  ctxColor.fillStyle = '#151921';
  ctxColor.fillRect(0, 0, size, size);
  ctxBump.fillStyle = '#404040';
  ctxBump.fillRect(0, 0, size, size);

  const cell = 8;
  const count = size / cell;
  // 2x2 diagonal twill carbon weave
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      const phase = (row + col) % 4;
      const isWarp = phase < 2;
      const x = col * cell;
      const y = row * cell;

      if (isWarp) {
        const g = ctxColor.createLinearGradient(x, y, x + cell, y);
        g.addColorStop(0, '#141820');
        g.addColorStop(0.5, '#2b3342');
        g.addColorStop(1, '#141820');
        ctxColor.fillStyle = g;
        ctxColor.fillRect(x, y, cell, cell - 1);

        ctxBump.fillStyle = '#b4b4b4';
        ctxBump.fillRect(x + 1, y, cell - 2, cell - 1);
      } else {
        const g = ctxColor.createLinearGradient(x, y, x, y + cell);
        g.addColorStop(0, '#10141b');
        g.addColorStop(0.5, '#222936');
        g.addColorStop(1, '#10141b');
        ctxColor.fillStyle = g;
        ctxColor.fillRect(x, y, cell - 1, cell);

        ctxBump.fillStyle = '#828282';
        ctxBump.fillRect(x, y + 1, cell - 1, cell - 2);
      }
    }
  }

  return {
    map: finalizeTexture(cColor, true, anisotropy, 4, 4),
    bumpMap: finalizeTexture(cBump, false, anisotropy, 4, 4),
  };
}

function createCeramicTileMaps(
  anisotropy: number,
  baseHex: string,
  seamHex: string,
  highlightHex: string
): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 512;
  const [cColor, ctxColor] = makeCanvas(size);
  const [cBump, ctxBump] = makeCanvas(size);

  ctxColor.fillStyle = seamHex;
  ctxColor.fillRect(0, 0, size, size);
  ctxBump.fillStyle = '#202020';
  ctxBump.fillRect(0, 0, size, size);

  const rows = 12;
  const cols = 6;
  const tileH = size / rows;
  const tileW = size / cols;

  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (tileW * 0.5);
    for (let c = -1; c <= cols; c++) {
      const x = c * tileW + offset;
      const y = r * tileH;
      const shadeJitter = (Math.random() - 0.5) * 0.08;

      ctxColor.fillStyle = baseHex;
      ctxColor.fillRect(x + 2, y + 2, tileW - 4, tileH - 4);

      if (shadeJitter > 0) {
        ctxColor.fillStyle = `rgba(255,255,255,${shadeJitter.toFixed(3)})`;
      } else {
        ctxColor.fillStyle = `rgba(0,0,0,${Math.abs(shadeJitter).toFixed(3)})`;
      }
      ctxColor.fillRect(x + 2, y + 2, tileW - 4, tileH - 4);

      ctxColor.strokeStyle = highlightHex;
      ctxColor.lineWidth = 1;
      ctxColor.strokeRect(x + 2.5, y + 2.5, tileW - 5, tileH - 5);

      const bVal = 195 + Math.floor(Math.random() * 35);
      ctxBump.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
      ctxBump.fillRect(x + 2, y + 2, tileW - 4, tileH - 4);
    }
  }

  return {
    map: finalizeTexture(cColor, true, anisotropy, 2, 2),
    bumpMap: finalizeTexture(cBump, false, anisotropy, 2, 2),
  };
}

function createGoldKaptonBump(anisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  // Crinkled triangular-facet MLI foil pattern
  const grid = 8;
  const step = size / grid;
  const pts: Array<Array<[number, number]>> = [];
  for (let y = 0; y <= grid; y++) {
    const row: Array<[number, number]> = [];
    for (let x = 0; x <= grid; x++) {
      const jx = x === 0 || x === grid ? 0 : (Math.random() - 0.5) * step * 0.55;
      const jy = y === 0 || y === grid ? 0 : (Math.random() - 0.5) * step * 0.55;
      row.push([x * step + jx, y * step + jy]);
    }
    pts.push(row);
  }

  for (let y = 0; y < grid; y++) {
    for (let x = 0; x < grid; x++) {
      const p00 = pts[y][x];
      const p10 = pts[y][x + 1];
      const p01 = pts[y + 1][x];
      const p11 = pts[y + 1][x + 1];

      const v1 = 90 + Math.floor(Math.random() * 140);
      ctx.fillStyle = `rgb(${v1},${v1},${v1})`;
      ctx.beginPath();
      ctx.moveTo(p00[0], p00[1]);
      ctx.lineTo(p10[0], p10[1]);
      ctx.lineTo(p11[0], p11[1]);
      ctx.closePath();
      ctx.fill();

      const v2 = 85 + Math.floor(Math.random() * 145);
      ctx.fillStyle = `rgb(${v2},${v2},${v2})`;
      ctx.beginPath();
      ctx.moveTo(p00[0], p00[1]);
      ctx.lineTo(p11[0], p11[1]);
      ctx.lineTo(p01[0], p01[1]);
      ctx.closePath();
      ctx.fill();
    }
  }

  return finalizeTexture(canvas, false, anisotropy, 3, 3);
}

function createSolarCellMaps(anisotropy: number): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const size = 512;
  const [cColor, ctxColor] = makeCanvas(size);
  const [cRough, ctxRough] = makeCanvas(size);

  // Deep photovoltaic indigo silicon substrate
  ctxColor.fillStyle = '#0c1630';
  ctxColor.fillRect(0, 0, size, size);
  ctxRough.fillStyle = '#242424';
  ctxRough.fillRect(0, 0, size, size);

  const cols = 4;
  const rows = 8;
  const cw = size / cols;
  const ch = size / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = c * cw;
      const y = r * ch;

      // Subtle silicon wafer sheen variation
      const grad = ctxColor.createLinearGradient(x, y, x + cw, y + ch);
      grad.addColorStop(0, '#0f1f44');
      grad.addColorStop(0.5, '#132856');
      grad.addColorStop(1, '#0b1836');
      ctxColor.fillStyle = grad;
      ctxColor.fillRect(x + 4, y + 3, cw - 8, ch - 6);

      // Fine silver horizontal collector fingers
      ctxColor.fillStyle = 'rgba(186, 210, 235, 0.28)';
      for (let fy = y + 8; fy < y + ch - 4; fy += 7) {
        ctxColor.fillRect(x + 5, fy, cw - 10, 1);
      }

      // Twin vertical silver busbars per cell
      ctxColor.fillStyle = 'rgba(215, 226, 240, 0.65)';
      ctxColor.fillRect(x + cw * 0.33, y + 3, 1.5, ch - 6);
      ctxColor.fillRect(x + cw * 0.67, y + 3, 1.5, ch - 6);

      // Copper interconnect border traces
      ctxColor.strokeStyle = 'rgba(198, 128, 62, 0.55)';
      ctxColor.lineWidth = 1.5;
      ctxColor.strokeRect(x + 3.5, y + 2.5, cw - 7, ch - 5);

      ctxRough.strokeStyle = '#686868';
      ctxRough.lineWidth = 3;
      ctxRough.strokeRect(x + 2, y + 2, cw - 4, ch - 4);
    }
  }

  return {
    map: finalizeTexture(cColor, true, anisotropy, 1, 1),
    roughnessMap: finalizeTexture(cRough, false, anisotropy, 1, 1),
  };
}

export function createStationMaterials(
  renderer: THREE.WebGLRenderer,
  isSoftwareGl: boolean
): StationMaterials {
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const aniso = Math.min(maxAniso || 1, 8);

  const textures: THREE.Texture[] = [];
  const materials: THREE.Material[] = [];

  const titaniumMaps = createBrushedTitaniumMaps(aniso);
  textures.push(titaniumMaps.map, titaniumMaps.roughnessMap);

  const carbonMaps = createCarbonCompositeMaps(aniso);
  textures.push(carbonMaps.map, carbonMaps.bumpMap);

  const lightCeramicMaps = createCeramicTileMaps(
    aniso,
    '#dfe5ec',
    '#8792a1',
    'rgba(255,255,255,0.35)'
  );
  textures.push(lightCeramicMaps.map, lightCeramicMaps.bumpMap);

  const darkCeramicMaps = createCeramicTileMaps(
    aniso,
    '#28303c',
    '#141922',
    'rgba(148,163,184,0.16)'
  );
  textures.push(darkCeramicMaps.map, darkCeramicMaps.bumpMap);

  const kaptonBump = createGoldKaptonBump(aniso);
  textures.push(kaptonBump);

  const solarMaps = createSolarCellMaps(aniso);
  textures.push(solarMaps.map, solarMaps.roughnessMap);

  const brushedTitanium = new THREE.MeshPhysicalMaterial({
    color: 0xcbd4df,
    map: titaniumMaps.map,
    roughnessMap: titaniumMaps.roughnessMap,
    metalness: 0.92,
    roughness: 0.34,
    anisotropy: 0.85,
    clearcoat: 0.14,
    clearcoatRoughness: 0.25,
    envMapIntensity: 1.25,
  });

  const darkTitanium = new THREE.MeshPhysicalMaterial({
    color: 0x3b4452,
    map: titaniumMaps.map,
    roughnessMap: titaniumMaps.roughnessMap,
    metalness: 0.88,
    roughness: 0.38,
    anisotropy: 0.75,
    clearcoat: 0.12,
    envMapIntensity: 1.15,
  });

  const carbonComposite = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: carbonMaps.map,
    bumpMap: carbonMaps.bumpMap,
    bumpScale: 0.015,
    metalness: 0.25,
    roughness: 0.56,
    clearcoat: 0.22,
    clearcoatRoughness: 0.32,
    envMapIntensity: 1.0,
  });

  const ceramicShield = new THREE.MeshPhysicalMaterial({
    color: 0xe2e7ee,
    map: lightCeramicMaps.map,
    bumpMap: lightCeramicMaps.bumpMap,
    bumpScale: 0.018,
    metalness: 0.06,
    roughness: 0.72,
    envMapIntensity: 0.88,
  });

  const darkCeramicTiles = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: darkCeramicMaps.map,
    bumpMap: darkCeramicMaps.bumpMap,
    bumpScale: 0.02,
    metalness: 0.1,
    roughness: 0.76,
    envMapIntensity: 0.92,
  });

  const goldKapton = new THREE.MeshPhysicalMaterial({
    color: 0xdca029,
    bumpMap: kaptonBump,
    bumpScale: 0.032,
    metalness: 0.96,
    roughness: 0.22,
    clearcoat: 0.45,
    clearcoatRoughness: 0.18,
    envMapIntensity: 1.45,
  });

  const tintedGlass = new THREE.MeshPhysicalMaterial({
    color: 0x0a1624,
    metalness: 0.08,
    roughness: 0.06,
    transmission: isSoftwareGl ? 0 : 0.72,
    transparent: true,
    opacity: isSoftwareGl ? 0.58 : 0.94,
    ior: 1.54,
    thickness: 0.65,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    depthWrite: false,
    envMapIntensity: 1.4,
  });

  const solarCell = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: solarMaps.map,
    roughnessMap: solarMaps.roughnessMap,
    metalness: 0.65,
    roughness: 0.16,
    clearcoat: 0.85,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.35,
  });

  const radiatorWhite = new THREE.MeshPhysicalMaterial({
    color: 0xd8dfe8,
    metalness: 0.28,
    roughness: 0.42,
    clearcoat: 0.12,
    envMapIntensity: 0.95,
  });

  const coolantConduit = new THREE.MeshStandardMaterial({
    color: 0x9aa9b8,
    metalness: 0.9,
    roughness: 0.2,
    envMapIntensity: 1.25,
  });

  const amberIndicator = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: new THREE.Color(0xf59e0b),
    emissiveIntensity: 0.85,
    roughness: 0.28,
    metalness: 0.2,
  });

  const cyanFiber = new THREE.MeshStandardMaterial({
    color: 0x7dd3fc,
    emissive: new THREE.Color(0x7dd3fc),
    emissiveIntensity: 0.9,
    roughness: 0.25,
    metalness: 0.2,
  });

  const fastenerSteel = new THREE.MeshStandardMaterial({
    color: 0xb6c1ce,
    metalness: 0.95,
    roughness: 0.24,
    envMapIntensity: 1.2,
  });

  materials.push(
    brushedTitanium,
    darkTitanium,
    carbonComposite,
    ceramicShield,
    darkCeramicTiles,
    goldKapton,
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
