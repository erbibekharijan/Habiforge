import * as THREE from 'three';
import { ZONE_CATALOG } from '../data/zoneCatalog';
import { computeSleepBerthGrid } from '../engine/capacityEngine';
import { computeSmartCompartmentFacingDeg, getEffectiveFootprint, getModuleUsableEnvelope } from '../engine/geometryEngine';
import {
  HabitatModule,
  MissionEnvironment,
  RuleProfile,
  View3DStyle,
  Zone,
} from '../types/habitat';

export interface CachedTextures {
  hullRibbed: THREE.CanvasTexture;
  acousticLiner: THREE.CanvasTexture;
  deckGrid: THREE.CanvasTexture;
  hygieneTile: THREE.CanvasTexture;
  solarCell: THREE.CanvasTexture;
  phasedDish: THREE.CanvasTexture;
  medCross: THREE.CanvasTexture;
  telemetryDisplay: THREE.CanvasTexture;
  ecgMonitor: THREE.CanvasTexture;
  earthColor: THREE.CanvasTexture;
  earthClouds: THREE.CanvasTexture;
  starSprite: THREE.CanvasTexture;
  moonColor: THREE.CanvasTexture;
  moonBump: THREE.CanvasTexture;
  marsColor: THREE.CanvasTexture;
  marsBump: THREE.CanvasTexture;
  landingPad: THREE.CanvasTexture;
  dispose: () => void;
}

function makeC(w: number, h = w): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function toTex(
  c: HTMLCanvasElement,
  isColor: boolean,
  aniso: number,
  rx = 1,
  ry = 1
): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return t;
}

let sharedTextureCache: CachedTextures | null = null;

export function getCachedTextures(anisotropy: number): CachedTextures {
  if (sharedTextureCache) return sharedTextureCache;
  const aniso = Math.min(anisotropy || 1, 8);

  // 1. Ribbed aerospace hull panels (solid finish)
  const hullRibbed = (() => {
    const [c, ctx] = makeC(256);
    ctx.fillStyle = '#dce2ea';
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 32) {
      ctx.fillStyle = 'rgba(40,48,60,0.22)';
      ctx.fillRect(0, y, 256, 2);
    }
    for (let x = 0; x < 256; x += 64) {
      ctx.fillStyle = 'rgba(30,40,54,0.24)';
      ctx.fillRect(x, 0, 2, 256);
    }
    return toTex(c, true, aniso, 2, 2);
  })();

  // 2. Acoustic liner weave
  const acousticLiner = (() => {
    const [c, ctx] = makeC(128);
    ctx.fillStyle = '#252b38';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#31394a';
    for (let y = 0; y < 128; y += 8) {
      for (let x = 0; x < 128; x += 8) {
        if ((x + y) % 16 === 0) ctx.fillRect(x, y, 6, 6);
      }
    }
    return toTex(c, true, aniso, 4, 4);
  })();

  // 3. Non-slip deck grid floor
  const deckGrid = (() => {
    const [c, ctx] = makeC(256);
    ctx.fillStyle = '#181c24';
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = 'rgba(148,163,184,0.16)';
    ctx.lineWidth = 2;
    for (let i = 0; i <= 256; i += 32) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 256);
      ctx.moveTo(0, i);
      ctx.lineTo(256, i);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(245,158,11,0.12)';
    ctx.fillRect(0, 124, 256, 8);
    return toTex(c, true, aniso, 4, 2);
  })();

  // 4. Hygiene ceramic tile
  const hygieneTile = (() => {
    const [c, ctx] = makeC(128);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 2;
    for (let i = 0; i <= 128; i += 16) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 128);
      ctx.moveTo(0, i);
      ctx.lineTo(128, i);
      ctx.stroke();
    }
    return toTex(c, true, aniso, 2, 2);
  })();

  // 5. Anti-reflective blue photovoltaic solar cell array
  const solarCell = (() => {
    const [c, ctx] = makeC(512);
    ctx.fillStyle = '#070b14';
    ctx.fillRect(0, 0, 512, 512);
    for (let r = 0; r < 8; r++) {
      for (let col = 0; col < 4; col++) {
        const x = col * 128 + 5;
        const y = r * 64 + 4;
        const w = 118;
        const h = 56;
        ctx.fillStyle = '#0e204a';
        ctx.fillRect(x, y, w, h);
        ctx.fillStyle = 'rgba(130,162,208,0.28)';
        ctx.fillRect(x + w * 0.33, y, 1.5, h);
        ctx.fillRect(x + w * 0.67, y, 1.5, h);
      }
    }
    return toTex(c, true, aniso, 2, 1);
  })();

  // 6. White phased-array dish
  const phasedDish = (() => {
    const [c, ctx] = makeC(256);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 2;
    for (let r = 24; r < 124; r += 24) {
      ctx.beginPath();
      ctx.arc(128, 128, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    return toTex(c, true, aniso);
  })();

  // 7. Red medical cross emblem
  const medCross = (() => {
    const [c, ctx] = makeC(128);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(48, 22, 32, 84);
    ctx.fillRect(22, 48, 84, 32);
    return toTex(c, true, aniso);
  })();

  // 8. Dual telemetry command display
  const telemetryDisplay = (() => {
    const [c, ctx] = makeC(256, 128);
    ctx.fillStyle = '#070b14';
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.strokeRect(8, 8, 112, 112);
    ctx.strokeRect(136, 8, 112, 112);
    ctx.fillStyle = 'rgba(56,189,248,0.28)';
    ctx.beginPath();
    ctx.arc(64, 64, 32, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f59e0b';
    for (let i = 0; i < 6; i++) {
      ctx.fillRect(148, 22 + i * 16, 40 + ((i * 19) % 48), 7);
    }
    return toTex(c, true, aniso);
  })();

  // 9. Green ECG vital monitor
  const ecgMonitor = (() => {
    const [c, ctx] = makeC(128);
    ctx.fillStyle = '#050b09';
    ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(8, 72);
    ctx.lineTo(36, 72);
    ctx.lineTo(48, 32);
    ctx.lineTo(62, 102);
    ctx.lineTo(76, 56);
    ctx.lineTo(90, 72);
    ctx.lineTo(120, 72);
    ctx.stroke();
    return toTex(c, true, aniso);
  })();

  // 10. Marbled Earth sphere texture
  const earthColor = (() => {
    const [c, ctx] = makeC(512, 256);
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, '#dbeafe');
    grad.addColorStop(0.14, '#0c4a6e');
    grad.addColorStop(0.5, '#075985');
    grad.addColorStop(0.86, '#0c4a6e');
    grad.addColorStop(1, '#dbeafe');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 256);
    ctx.fillStyle = '#2d6a4f';
    for (let i = 0; i < 24; i++) {
      const cx = (i * 83) % 512;
      const cy = 44 + ((i * 47) % 168);
      ctx.beginPath();
      ctx.ellipse(cx, cy, 24 + (i % 4) * 14, 14 + (i % 3) * 10, i * 0.4, 0, Math.PI * 2);
      ctx.fill();
    }
    return toTex(c, true, aniso);
  })();

  // 11. Earth wispy cloud layer
  const earthClouds = (() => {
    const [c, ctx] = makeC(512, 256);
    ctx.clearRect(0, 0, 512, 256);
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    for (let i = 0; i < 55; i++) {
      const cx = (i * 71) % 512;
      const cy = 20 + ((i * 39) % 216);
      ctx.beginPath();
      ctx.ellipse(cx, cy, 26 + (i % 5) * 9, 6 + (i % 3) * 4, 0.15, 0, Math.PI * 2);
      ctx.fill();
    }
    return toTex(c, true, aniso);
  })();

  // 12. 64px soft radial star sprite
  const starSprite = (() => {
    const [c, ctx] = makeC(64);
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.3, 'rgba(220,238,255,0.7)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    return toTex(c, true, aniso);
  })();

  // 13 & 14. Cratered Moon regolith + bump
  const moonColor = (() => {
    const [c, ctx] = makeC(512);
    ctx.fillStyle = '#5c606b';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 90; i++) {
      const x = (i * 113) % 512;
      const y = (i * 179) % 512;
      const r = 8 + (i % 6) * 7;
      ctx.fillStyle = 'rgba(30,33,40,0.35)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(180,188,200,0.22)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    return toTex(c, true, aniso, 4, 4);
  })();

  const moonBump = (() => {
    const [c, ctx] = makeC(512);
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 90; i++) {
      const x = (i * 113) % 512;
      const y = (i * 179) % 512;
      const r = 8 + (i % 6) * 7;
      ctx.fillStyle = '#383838';
      ctx.beginPath();
      ctx.arc(x, y, r * 0.85, 0, Math.PI * 2);
      ctx.fill();
    }
    return toTex(c, false, aniso, 4, 4);
  })();

  // 15 & 16. Dusty Mars regolith + bump
  const marsColor = (() => {
    const [c, ctx] = makeC(512);
    ctx.fillStyle = '#8a432b';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 80; i++) {
      const x = (i * 97) % 512;
      const y = (i * 149) % 512;
      const r = 10 + (i % 5) * 9;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(165,86,52,0.28)' : 'rgba(65,28,16,0.28)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    return toTex(c, true, aniso, 4, 4);
  })();

  const marsBump = (() => {
    const [c, ctx] = makeC(512);
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 80; i++) {
      const x = (i * 97) % 512;
      const y = (i * 149) % 512;
      ctx.fillStyle = i % 2 === 0 ? '#a8a8a8' : '#555555';
      ctx.beginPath();
      ctx.arc(x, y, 10 + (i % 5) * 9, 0, Math.PI * 2);
      ctx.fill();
    }
    return toTex(c, false, aniso, 4, 4);
  })();

  // Landing pad texture
  const landingPad = (() => {
    const [c, ctx] = makeC(256);
    ctx.fillStyle = '#272a32';
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 8;
    ctx.setLineDash([16, 12]);
    ctx.strokeRect(14, 14, 228, 228);
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(128, 128, 64, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#f59e0b';
    ctx.font = 'bold 54px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('H', 128, 130);
    return toTex(c, true, aniso);
  })();

  sharedTextureCache = {
    hullRibbed,
    acousticLiner,
    deckGrid,
    hygieneTile,
    solarCell,
    phasedDish,
    medCross,
    telemetryDisplay,
    ecgMonitor,
    earthColor,
    earthClouds,
    starSprite,
    moonColor,
    moonBump,
    marsColor,
    marsBump,
    landingPad,
    dispose: () => {
      // keep shared cache alive across tab switches
    },
  };
  return sharedTextureCache;
}

export function buildMissionEnvironmentGroup(
  env: MissionEnvironment,
  tex: CachedTextures
): { group: THREE.Group; update: (elapsed: number) => void } {
  const group = new THREE.Group();

  // Starfield for all environments (brighter in orbit)
  const starCount = env === 'orbit' ? 1400 : 800;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const u = Math.random();
    const v = Math.random();
    const th = 2 * Math.PI * u;
    const ph = Math.acos(2 * v - 1);
    const r = 90 + Math.random() * 80;
    starPos[i * 3] = r * Math.sin(ph) * Math.cos(th);
    starPos[i * 3 + 1] = env === 'orbit' ? r * Math.cos(ph) : Math.abs(r * Math.cos(ph)) + 4;
    starPos[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  const starMat = new THREE.PointsMaterial({
    size: 0.75,
    map: tex.starSprite,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  group.add(new THREE.Points(starGeo, starMat));

  if (env === 'orbit') {
    const earthGroup = new THREE.Group();
    earthGroup.position.set(0, -34, -18);

    const earthMesh = new THREE.Mesh(
      new THREE.SphereGeometry(24, 48, 36),
      new THREE.MeshStandardMaterial({
        map: tex.earthColor,
        roughness: 0.72,
        metalness: 0.08,
      })
    );
    earthGroup.add(earthMesh);

    const cloudMesh = new THREE.Mesh(
      new THREE.SphereGeometry(24.28, 48, 36),
      new THREE.MeshStandardMaterial({
        map: tex.earthClouds,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
      })
    );
    earthGroup.add(cloudMesh);

    const atmoMesh = new THREE.Mesh(
      new THREE.SphereGeometry(25.1, 36, 28),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.14,
        side: THREE.BackSide,
      })
    );
    earthGroup.add(atmoMesh);
    group.add(earthGroup);

    return {
      group,
      update: (elapsed: number) => {
        earthMesh.rotation.y = elapsed * 0.014;
        cloudMesh.rotation.y = elapsed * 0.019;
      },
    };
  }

  // Surface environments: Moon & Mars
  const isMars = env === 'mars';
  const groundMat = new THREE.MeshStandardMaterial({
    map: isMars ? tex.marsColor : tex.moonColor,
    bumpMap: isMars ? tex.marsBump : tex.moonBump,
    bumpScale: 0.18,
    roughness: 0.92,
    metalness: 0.04,
  });
  const ground = new THREE.Mesh(new THREE.CircleGeometry(95, 64), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.18;
  ground.receiveShadow = true;
  group.add(ground);

  if (isMars) {
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(110, 32, 24),
      new THREE.MeshBasicMaterial({
        color: 0x3b1e16,
        side: THREE.BackSide,
        transparent: true,
        opacity: 0.48,
      })
    );
    group.add(sky);
  }

  // Landing Pad
  const pad = new THREE.Mesh(
    new THREE.BoxGeometry(6.5, 0.16, 6.5),
    new THREE.MeshStandardMaterial({ map: tex.landingPad, roughness: 0.75 })
  );
  pad.position.set(-14, -0.1, -11);
  pad.receiveShadow = true;
  group.add(pad);

  // Exterior Solar Array Farm
  const panelMat = new THREE.MeshStandardMaterial({
    map: tex.solarCell,
    roughness: 0.46,
    metalness: 0.16,
    envMapIntensity: 0.5,
  });
  const mastMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    metalness: 0.8,
    roughness: 0.3,
  });
  for (let i = 0; i < 3; i++) {
    const x = 12 + i * 3.4;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 1.5, 10), mastMat);
    post.position.set(x, 0.55, -10);
    group.add(post);

    const wing = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.06, 4.2), panelMat);
    wing.position.set(x, 1.35, -10);
    wing.rotation.x = 0.42;
    group.add(wing);
  }

  // Telemetry Dish
  const dishBase = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.6, 1.4, 12), mastMat);
  dishBase.position.set(13, 0.5, 8);
  group.add(dishBase);
  const dishBowl = new THREE.Mesh(
    new THREE.SphereGeometry(1.4, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.35),
    new THREE.MeshStandardMaterial({ map: tex.phasedDish, side: THREE.DoubleSide, roughness: 0.4 })
  );
  dishBowl.position.set(13, 1.6, 8);
  dishBowl.rotation.x = 0.7;
  group.add(dishBowl);

  // ISRU Propellant Tanks
  const tankMat = new THREE.MeshStandardMaterial({
    color: 0xdbeafe,
    metalness: 0.82,
    roughness: 0.28,
  });
  for (let i = 0; i < 2; i++) {
    const tank = new THREE.Mesh(new THREE.CapsuleGeometry(0.65, 1.8, 8, 16), tankMat);
    tank.position.set(-12.5 + i * 2.1, 1.4, 9.5);
    group.add(tank);
  }

  // 6-Wheel Rover
  const rover = new THREE.Group();
  rover.position.set(-8.5, 0.32, 9.5);
  rover.rotation.y = 0.5;
  const chassis = new THREE.Mesh(
    new THREE.BoxGeometry(2.2, 0.55, 1.4),
    new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.6, roughness: 0.35 })
  );
  chassis.position.y = 0.35;
  rover.add(chassis);
  const wheelGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.2, 14);
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x27272a, roughness: 0.85 });
  for (const wx of [-0.85, 0, 0.85]) {
    for (const wz of [-0.75, 0.75]) {
      const w = new THREE.Mesh(wheelGeo, wheelMat);
      w.rotation.x = Math.PI / 2;
      w.position.set(wx, 0.1, wz);
      rover.add(w);
    }
  }
  group.add(rover);

  // Navigation Beacons
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.2,
  });
  for (const [bx, bz] of [
    [-10, -7],
    [10, -7],
    [10, 7],
    [-10, 7],
  ]) {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 0.8, 8), beaconMat);
    b.position.set(bx, 0.22, bz);
    group.add(b);
  }

  return {
    group,
    update: () => {},
  };
}

export function buildOrbitalSatelliteHardware(
  mod: HabitatModule,
  tex: CachedTextures
): THREE.Group {
  const hw = new THREE.Group();
  const panelMat = new THREE.MeshStandardMaterial({
    map: tex.solarCell,
    metalness: 0.16,
    roughness: 0.46,
    envMapIntensity: 0.5,
  });
  const trussMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    metalness: 0.72,
    roughness: 0.48,
    envMapIntensity: 0.65,
  });
  const kaptonMat = new THREE.MeshStandardMaterial({
    color: 0xd98e16,
    metalness: 0.9,
    roughness: 0.34,
    envMapIntensity: 0.78,
  });

  const zOffset = mod.width * 0.5 + 0.35;
  for (const side of [-1, 1] as const) {
    const gimbal = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.6, 12), kaptonMat);
    gimbal.rotation.x = Math.PI / 2;
    gimbal.position.set(0, mod.height * 0.35, side * zOffset);
    hw.add(gimbal);

    const wing = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.05, 5.4), panelMat);
    wing.position.set(0, mod.height * 0.35, side * (zOffset + 3.0));
    wing.rotation.z = 0.12;
    hw.add(wing);

    const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 5.6, 8), trussMat);
    boom.rotation.x = Math.PI / 2;
    boom.position.set(0, mod.height * 0.35, side * (zOffset + 2.9));
    hw.add(boom);
  }

  // Dorsal thermal radiator panels
  const radMat = new THREE.MeshStandardMaterial({
    color: 0xedf1f6,
    metalness: 0.06,
    roughness: 0.8,
    envMapIntensity: 0.52,
  });
  const rad = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.06, 1.5), radMat);
  rad.position.set(-mod.length * 0.18, mod.height * 0.58, -mod.width * 0.42);
  rad.rotation.x = -0.35;
  hw.add(rad);

  return hw;
}

export function buildModuleHullMesh(
  mod: HabitatModule,
  style: View3DStyle,
  tex: CachedTextures,
  isDamaged: boolean
): { group: THREE.Group; deckY: number } {
  const group = new THREE.Group();
  const env = getModuleUsableEnvelope(mod);
  const deckY = mod.shape === 'cylindrical' || mod.shape === 'spherical' ? 0.05 : 0.05;

  const outerMat = new THREE.MeshPhysicalMaterial({
    color: isDamaged ? 0x991b1b : 0xffffff,
    map: tex.hullRibbed,
    metalness: 0.42,
    roughness: 0.6,
    clearcoat: 0,
    envMapIntensity: 0.58,
    side: THREE.DoubleSide,
  });
  const innerMat = new THREE.MeshStandardMaterial({
    color: 0x2d3544,
    map: tex.acousticLiner,
    roughness: 0.86,
    metalness: 0.08,
    envMapIntensity: 0.45,
    side: THREE.DoubleSide,
  });
  const deckMat = new THREE.MeshStandardMaterial({
    map: tex.deckGrid,
    roughness: 0.72,
    metalness: 0.14,
    envMapIntensity: 0.5,
  });
  const kaptonMat = new THREE.MeshStandardMaterial({
    color: 0xd98e16,
    metalness: 0.9,
    roughness: 0.34,
    envMapIntensity: 0.78,
  });

  const roofLiftY = style === 'exploded' ? 2.6 : 0;

  // Deck Floor
  if (mod.shape === 'spherical') {
    const floor = new THREE.Mesh(
      new THREE.CylinderGeometry(env.halfL, env.halfL, 0.12, 36),
      deckMat
    );
    floor.position.y = -0.06;
    floor.receiveShadow = true;
    group.add(floor);
  } else {
    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(env.halfL * 2, 0.12, env.halfW * 2),
      deckMat
    );
    floor.position.y = -0.06;
    floor.receiveShadow = true;
    group.add(floor);
  }

  // Structural shell based on shape & view style
  if (mod.shape === 'cylindrical') {
    const r = env.radius ?? mod.width / 2;
    const cyCenterY = -env.deckOffsetY;

    // Lower cradle always visible
    const lowerArc = new THREE.Mesh(
      new THREE.CylinderGeometry(r, r, mod.length, 32, 1, true, Math.PI * 0.55, Math.PI * 0.9),
      outerMat
    );
    lowerArc.rotation.z = Math.PI / 2;
    lowerArc.position.y = cyCenterY;
    group.add(lowerArc);

    // Structural ribs
    const ribCount = Math.max(3, Math.floor(mod.length / 2.6));
    for (let i = 0; i < ribCount; i++) {
      const rx = -mod.length / 2 + ((i + 0.5) / ribCount) * mod.length;
      const rib = new THREE.Mesh(
        new THREE.TorusGeometry(r + 0.03, 0.055, 10, 32, style === 'cutaway' ? Math.PI * 1.15 : Math.PI * 2),
        kaptonMat
      );
      rib.rotation.y = Math.PI / 2;
      if (style === 'cutaway') rib.rotation.z = -Math.PI * 0.58;
      rib.position.set(rx, cyCenterY, 0);
      group.add(rib);
    }

    if (style !== 'cutaway') {
      const upperArc = new THREE.Mesh(
        new THREE.CylinderGeometry(r, r, mod.length, 32, 1, true, -Math.PI * 0.55, Math.PI * 1.1),
        outerMat
      );
      upperArc.rotation.z = Math.PI / 2;
      upperArc.position.y = cyCenterY + roofLiftY;
      upperArc.castShadow = true;
      group.add(upperArc);

      // End domes
      for (const side of [-1, 1] as const) {
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.72, 0.35, 24), outerMat);
        cap.rotation.z = side * (Math.PI / 2);
        cap.position.set(side * (mod.length / 2 + 0.16), cyCenterY + roofLiftY * 0.5, 0);
        group.add(cap);
      }
    }
  } else if (mod.shape === 'spherical') {
    const r = env.radius ?? mod.width / 2;
    const spCenterY = -env.deckOffsetY;

    const lowerBowl = new THREE.Mesh(
      new THREE.SphereGeometry(r, 32, 20, 0, Math.PI * 2, Math.PI * 0.48, Math.PI * 0.52),
      outerMat
    );
    lowerBowl.position.y = spCenterY;
    group.add(lowerBowl);

    if (style !== 'cutaway') {
      const upperDome = new THREE.Mesh(
        new THREE.SphereGeometry(r, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.48),
        outerMat
      );
      upperDome.position.y = spCenterY + roofLiftY;
      group.add(upperDome);
    }
  } else {
    // Rectangular / Square / Modular pressurized hull
    const wallH = mod.height;
    const hL = env.halfL;
    const hW = env.halfW;

    if (style === 'exterior') {
      const shell = new THREE.Mesh(
        new THREE.BoxGeometry(hL * 2 + 0.14, wallH, hW * 2 + 0.14),
        outerMat
      );
      shell.position.y = wallH / 2;
      shell.castShadow = true;
      group.add(shell);
    } else {
      const cutWallH = style === 'cutaway' ? Math.min(1.15, wallH * 0.4) : wallH;
      const wallThickness = 0.12;

      // North & South partial walls
      for (const side of [-1, 1] as const) {
        const wall = new THREE.Mesh(
          new THREE.BoxGeometry(hL * 2, cutWallH, wallThickness),
          innerMat
        );
        wall.position.set(0, cutWallH / 2, side * (hW + wallThickness / 2));
        group.add(wall);
      }
      // West & East partial walls
      for (const side of [-1, 1] as const) {
        const wall = new THREE.Mesh(
          new THREE.BoxGeometry(wallThickness, cutWallH, hW * 2),
          innerMat
        );
        wall.position.set(side * (hL + wallThickness / 2), cutWallH / 2, 0);
        group.add(wall);
      }

      if (style === 'exploded') {
        const roof = new THREE.Mesh(
          new THREE.BoxGeometry(hL * 2 + 0.18, 0.16, hW * 2 + 0.18),
          outerMat
        );
        roof.position.y = wallH + roofLiftY;
        group.add(roof);

        // Exploded alignment guide lines
        const guideMat = new THREE.LineDashedMaterial({
          color: 0xf59e0b,
          dashSize: 0.18,
          gapSize: 0.12,
          transparent: true,
          opacity: 0.55,
        });
        for (const [gx, gz] of [
          [-hL, -hW],
          [hL, -hW],
          [-hL, hW],
          [hL, hW],
        ]) {
          const gGeo = new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(gx, wallH, gz),
            new THREE.Vector3(gx, wallH + roofLiftY, gz),
          ]);
          const line = new THREE.Line(gGeo, guideMat);
          line.computeLineDistances();
          group.add(line);
        }
      }
    }

    // Corner gold Kapton docking trim rings on modular ends
    if (mod.shape === 'modular') {
      for (const side of [-1, 1] as const) {
        const collar = new THREE.Mesh(
          new THREE.BoxGeometry(0.18, Math.min(2.4, wallH * 0.65), 1.9),
          kaptonMat
        );
        collar.position.set(side * (hL + 0.08), 1.15, 0);
        group.add(collar);
      }
    }
  }

  return { group, deckY };
}

export function buildZoneDiorama(
  zone: Zone,
  mod: HabitatModule,
  tex: CachedTextures,
  rules: RuleProfile,
  options: {
    selected: boolean;
    hovered: boolean;
    hasViolation: boolean;
    dimmed: boolean;
    isAffectedBySim: boolean;
  }
): THREE.Group {
  const group = new THREE.Group();
  const cat = ZONE_CATALOG[zone.type];
  const { effLen, effWid } = getEffectiveFootprint(zone);
  const facingDeg = computeSmartCompartmentFacingDeg(zone, mod);

  group.position.set(zone.x, zone.y, zone.z);

  const baseColor = new THREE.Color(cat.color);
  const padMat = new THREE.MeshStandardMaterial({
    color: options.hasViolation || options.isAffectedBySim ? 0xef4444 : baseColor,
    transparent: true,
    opacity: options.dimmed ? 0.12 : options.selected ? 0.36 : options.hovered ? 0.28 : 0.18,
    roughness: 0.6,
  });

  // Footprint floor plate
  const pad = new THREE.Mesh(new THREE.BoxGeometry(effLen, 0.04, effWid), padMat);
  pad.position.y = 0.02;
  group.add(pad);

  // Crisp perimeter border frame
  const edgeGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(effLen, 0.05, effWid));
  const edgeMat = new THREE.LineBasicMaterial({
    color: options.isAffectedBySim
      ? 0xf43f5e
      : options.selected
        ? 0x38bdf8
        : options.hasViolation
          ? 0xf43f5e
          : baseColor,
    transparent: true,
    opacity: options.dimmed ? 0.25 : 0.92,
  });
  const border = new THREE.LineSegments(edgeGeo, edgeMat);
  border.position.y = 0.03;
  group.add(border);

  // Furniture sub-assembly oriented toward interior aisle
  const furn = new THREE.Group();
  furn.rotation.y = THREE.MathUtils.degToRad(-facingDeg);
  const fw = zone.length * 0.88;
  const fd = zone.width * 0.86;
  const fh = Math.min(zone.height, 2.2);

  const metalMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    metalness: 0.72,
    roughness: 0.32,
    transparent: options.dimmed,
    opacity: options.dimmed ? 0.22 : 1,
  });
  const darkMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    metalness: 0.45,
    roughness: 0.5,
    transparent: options.dimmed,
    opacity: options.dimmed ? 0.22 : 1,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: baseColor,
    roughness: 0.42,
    metalness: 0.25,
    transparent: options.dimmed,
    opacity: options.dimmed ? 0.22 : 1,
  });

  switch (zone.type) {
    case 'sleep': {
      const grid = computeSleepBerthGrid(zone, mod.height, true, rules);
      const cols = Math.max(1, grid.cols);
      const rows = Math.max(1, grid.rows);
      const levels = grid.levels;
      const cellX = (effLen * 0.88) / cols;
      const cellZ = (effWid * 0.86) / rows;

      // Reset furn rotation for sleep so grid aligns directly with effLen/effWid
      furn.rotation.y = 0;

      const mattressMat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        roughness: 0.72,
        transparent: options.dimmed,
        opacity: options.dimmed ? 0.22 : 1,
      });
      const lampMat = new THREE.MeshStandardMaterial({
        color: 0xfef08a,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.55,
      });

      for (let lvl = 0; lvl < levels; lvl++) {
        const by = 0.26 + lvl * 1.05;
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const bx = -effLen * 0.44 + cellX * (c + 0.5);
            const bz = -effWid * 0.43 + cellZ * (r + 0.5);

            const frame = new THREE.Mesh(
              new THREE.BoxGeometry(cellX * 0.9, 0.14, cellZ * 0.82),
              darkMat
            );
            frame.position.set(bx, by, bz);
            furn.add(frame);

            const mattress = new THREE.Mesh(
              new THREE.BoxGeometry(cellX * 0.82, 0.12, cellZ * 0.72),
              mattressMat
            );
            mattress.position.set(bx, by + 0.1, bz);
            furn.add(mattress);

            const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.05, 0.05), lampMat);
            lamp.position.set(bx - cellX * 0.28, by + 0.42, bz - cellZ * 0.3);
            furn.add(lamp);
          }
        }
      }
      break;
    }
    case 'food': {
      // Galley counter along back wall + dining table
      const counter = new THREE.Mesh(new THREE.BoxGeometry(fw * 0.9, 0.92, 0.55), metalMat);
      counter.position.set(0, 0.46, -fd * 0.32);
      furn.add(counter);

      const dispenser = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.52, 0.32), accentMat);
      dispenser.position.set(-fw * 0.25, 1.18, -fd * 0.32);
      furn.add(dispenser);

      const table = new THREE.Mesh(new THREE.BoxGeometry(fw * 0.65, 0.08, 0.72), metalMat);
      table.position.set(0, 0.78, fd * 0.2);
      furn.add(table);

      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 0.74, 10), darkMat);
      leg.position.set(0, 0.39, fd * 0.2);
      furn.add(leg);
      break;
    }
    case 'work': {
      // Command console desk + dual telemetry screen
      const desk = new THREE.Mesh(new THREE.BoxGeometry(fw * 0.88, 0.78, 0.62), darkMat);
      desk.position.set(0, 0.39, -fd * 0.24);
      furn.add(desk);

      const screen = new THREE.Mesh(
        new THREE.BoxGeometry(fw * 0.76, 0.56, 0.06),
        new THREE.MeshStandardMaterial({
          map: tex.telemetryDisplay,
          emissive: 0x0ea5e9,
          emissiveMap: tex.telemetryDisplay,
          emissiveIntensity: 0.45,
        })
      );
      screen.position.set(0, 1.15, -fd * 0.36);
      furn.add(screen);

      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.45, 0.48), accentMat);
      seat.position.set(0, 0.44, fd * 0.24);
      furn.add(seat);
      break;
    }
    case 'exercise': {
      // Flywheel treadmill + resistive exercise rack
      const base = new THREE.Mesh(new THREE.BoxGeometry(fw * 0.78, 0.18, 0.95), darkMat);
      base.position.set(-fw * 0.1, 0.11, 0);
      furn.add(base);

      const belt = new THREE.Mesh(new THREE.BoxGeometry(fw * 0.65, 0.04, 0.76), accentMat);
      belt.position.set(-fw * 0.1, 0.22, 0);
      furn.add(belt);

      const tower = new THREE.Mesh(new THREE.BoxGeometry(0.28, 1.65, 0.85), metalMat);
      tower.position.set(fw * 0.32, 0.84, 0);
      furn.add(tower);
      break;
    }
    case 'medical': {
      // Examination bed + ECG monitor + med cabinet
      const bed = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.65, 0.82), metalMat);
      bed.position.set(-fw * 0.1, 0.34, 0);
      furn.add(bed);

      const emblem = new THREE.Mesh(
        new THREE.BoxGeometry(0.46, 0.46, 0.06),
        new THREE.MeshStandardMaterial({ map: tex.medCross })
      );
      emblem.position.set(0, 1.38, -fd * 0.4);
      furn.add(emblem);

      const ecg = new THREE.Mesh(
        new THREE.BoxGeometry(0.45, 0.36, 0.28),
        new THREE.MeshStandardMaterial({ map: tex.ecgMonitor, emissive: 0x10b981, emissiveIntensity: 0.35 })
      );
      ecg.position.set(fw * 0.32, 1.05, -fd * 0.25);
      furn.add(ecg);
      break;
    }
    case 'hygiene': {
      const wall = new THREE.Mesh(
        new THREE.BoxGeometry(fw * 0.9, fh * 0.85, 0.08),
        new THREE.MeshStandardMaterial({ map: tex.hygieneTile, roughness: 0.35 })
      );
      wall.position.set(0, fh * 0.42, -fd * 0.42);
      furn.add(wall);

      const wc = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.2, 0.52, 12), metalMat);
      wc.position.set(-fw * 0.22, 0.26, 0);
      furn.add(wc);

      const sink = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.88, 0.36), metalMat);
      sink.position.set(fw * 0.22, 0.44, -fd * 0.18);
      furn.add(sink);
      break;
    }
    case 'storage': {
      for (const sx of [-fw * 0.28, fw * 0.28]) {
        const rack = new THREE.Mesh(new THREE.BoxGeometry(fw * 0.38, fh * 0.82, fd * 0.72), darkMat);
        rack.position.set(sx, fh * 0.41, 0);
        furn.add(rack);
        for (let b = 0; b < 3; b++) {
          const bag = new THREE.Mesh(new THREE.BoxGeometry(fw * 0.32, 0.36, fd * 0.62), accentMat);
          bag.position.set(sx, 0.32 + b * 0.52, 0);
          furn.add(bag);
        }
      }
      break;
    }
    case 'life_support': {
      const rack = new THREE.Mesh(new THREE.BoxGeometry(fw * 0.85, fh * 0.88, fd * 0.72), darkMat);
      rack.position.set(0, fh * 0.44, 0);
      furn.add(rack);
      for (let i = -1; i <= 1; i++) {
        const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, fh * 0.7, 12), accentMat);
        cyl.position.set(i * 0.42, fh * 0.44, fd * 0.15);
        furn.add(cyl);
      }
      break;
    }
    case 'power': {
      const bus = new THREE.Mesh(new THREE.BoxGeometry(fw * 0.84, fh * 0.82, fd * 0.7), darkMat);
      bus.position.set(0, fh * 0.41, 0);
      furn.add(bus);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(fw * 0.7, 0.14, fd * 0.76), accentMat);
      bar.position.set(0, fh * 0.68, 0);
      furn.add(bar);
      break;
    }
    case 'airlock': {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.09, 12, 24), accentMat);
      ring.position.set(0, 1.05, fd * 0.35);
      furn.add(ring);
      const locker = new THREE.Mesh(new THREE.BoxGeometry(fw * 0.78, fh * 0.82, 0.42), metalMat);
      locker.position.set(0, fh * 0.41, -fd * 0.28);
      furn.add(locker);
      break;
    }
    case 'radiation_shelter': {
      const shieldWall = new THREE.Mesh(
        new THREE.BoxGeometry(fw * 0.9, fh * 0.85, fd * 0.82),
        new THREE.MeshStandardMaterial({
          color: 0xa78bfa,
          transparent: true,
          opacity: options.dimmed ? 0.15 : 0.48,
          roughness: 0.4,
        })
      );
      shieldWall.position.set(0, fh * 0.42, 0);
      furn.add(shieldWall);
      break;
    }
  }

  group.add(furn);
  return group;
}
