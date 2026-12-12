import * as THREE from 'three';

export interface SpaceEnvironment {
  root: THREE.Group;
  update: (elapsed: number, delta: number) => void;
  setPixelRatio: (pr: number) => void;
  dispose: () => void;
}

interface AsteroidOrbit {
  sprite: THREE.Sprite;
  radius: number;
  angle: number;
  speed: number;
  yBase: number;
  yAmp: number;
  rotSpeed: number;
}

interface MeteoroidStreak {
  mesh: THREE.Mesh;
  origin: THREE.Vector3;
  dir: THREE.Vector3;
  speed: number;
  cycle: number;
  phase: number;
  material: THREE.MeshBasicMaterial;
}

function createStarfieldShader(isHeroGlint: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: 1 },
    },
    vertexShader: `
      attribute float aSize;
      attribute float aPhase;
      varying float vTwinkle;
      uniform float uTime;
      uniform float uPixelRatio;

      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        vTwinkle = 0.78 + 0.22 * sin(uTime * 1.65 + aPhase);
        gl_PointSize = aSize * uPixelRatio;
      }
    `,
    fragmentShader: isHeroGlint
      ? `
        varying float vTwinkle;
        void main() {
          vec2 uv = gl_PointCoord - vec2(0.5);
          float d = length(uv);
          float core = smoothstep(0.38, 0.05, d);
          float crossH = exp(-abs(uv.y) * 26.0) * smoothstep(0.5, 0.0, abs(uv.x));
          float crossV = exp(-abs(uv.x) * 26.0) * smoothstep(0.5, 0.0, abs(uv.y));
          float glow = exp(-d * 7.0) * 0.38;
          float alpha = clamp((core + (crossH + crossV) * 0.55 + glow) * vTwinkle * 0.72, 0.0, 1.0);
          if (alpha < 0.01) discard;
          gl_FragColor = vec4(0.96, 0.98, 1.0, alpha);
        }
      `
      : `
        varying float vTwinkle;
        void main() {
          vec2 uv = gl_PointCoord - vec2(0.5);
          float d = length(uv);
          float core = smoothstep(0.46, 0.14, d);
          float glow = exp(-d * 6.0) * 0.48;
          float alpha = clamp((core + glow) * vTwinkle * 0.76, 0.0, 1.0);
          if (alpha < 0.01) discard;
          gl_FragColor = vec4(0.96, 0.98, 1.0, alpha);
        }
      `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
}

function createSoftRadialDustTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSoftPlanetTexture(options: {
  lit: string;
  mid: string;
  shadow: string;
  hasRings?: boolean;
}): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const off = document.createElement('canvas');
  off.width = size;
  off.height = size;
  const octx = off.getContext('2d')!;

  const cx = size / 2;
  const cy = size / 2;
  const r = options.hasRings ? size * 0.24 : size * 0.34;

  // Planet body
  octx.save();
  octx.beginPath();
  octx.arc(cx, cy, r, 0, Math.PI * 2);
  octx.clip();

  const grad = octx.createRadialGradient(
    cx - r * 0.42,
    cy - r * 0.38,
    r * 0.08,
    cx + r * 0.25,
    cy + r * 0.25,
    r * 1.45
  );
  grad.addColorStop(0, options.lit);
  grad.addColorStop(0.45, options.mid);
  grad.addColorStop(0.86, options.shadow);
  grad.addColorStop(1, '#04060a');
  octx.fillStyle = grad;
  octx.fillRect(cx - r, cy - r, r * 2, r * 2);

  // Subtle atmospheric bands
  octx.globalAlpha = 0.18;
  for (let i = -5; i <= 5; i++) {
    octx.fillStyle = i % 2 === 0 ? options.lit : options.shadow;
    octx.fillRect(cx - r, cy + i * (r * 0.17), r * 2, r * 0.07);
  }
  octx.restore();

  // Sunlit rim halo
  octx.save();
  octx.strokeStyle = options.lit;
  octx.globalAlpha = 0.42;
  octx.lineWidth = 4;
  octx.beginPath();
  octx.arc(cx, cy, r + 1, Math.PI * 0.85, Math.PI * 1.68);
  octx.stroke();
  octx.restore();

  // Optional tilted concentric rings + Cassini gap
  if (options.hasRings) {
    octx.save();
    octx.translate(cx, cy);
    octx.rotate(-0.34);
    octx.scale(1, 0.28);

    const drawRingBand = (innerR: number, outerR: number, alpha: number) => {
      octx.beginPath();
      octx.arc(0, 0, outerR, 0, Math.PI * 2);
      octx.arc(0, 0, innerR, 0, Math.PI * 2, true);
      octx.fillStyle = options.lit;
      octx.globalAlpha = alpha;
      octx.fill();
    };
    drawRingBand(r * 1.32, r * 1.62, 0.35);
    // Cassini gap between 1.62 and 1.70
    drawRingBand(r * 1.7, r * 2.02, 0.5);
    drawRingBand(r * 2.06, r * 2.18, 0.22);
    octx.restore();
  }

  // Blur + radial feather mask
  ctx.save();
  ctx.filter = 'blur(9px)';
  ctx.drawImage(off, 0, 0);
  ctx.restore();

  ctx.save();
  ctx.globalCompositeOperation = 'destination-in';
  const mask = ctx.createRadialGradient(cx, cy, r * 0.5, cx, cy, size * 0.48);
  mask.addColorStop(0, 'rgba(255,255,255,1)');
  mask.addColorStop(0.7, 'rgba(255,255,255,0.85)');
  mask.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = mask;
  ctx.fillRect(0, 0, size, size);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSoftAsteroidTexture(seed: number): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const off = document.createElement('canvas');
  off.width = size;
  off.height = size;
  const octx = off.getContext('2d')!;

  const cx = size / 2;
  const cy = size / 2;
  const vertices = 11;
  octx.beginPath();
  for (let i = 0; i < vertices; i++) {
    const a = (i / vertices) * Math.PI * 2;
    const wobble =
      0.66 +
      0.24 * Math.sin(a * 3 + seed * 2.1) +
      0.14 * Math.cos(a * 5 - seed * 1.7);
    const rad = size * 0.3 * wobble;
    const x = cx + Math.cos(a) * rad;
    const y = cy + Math.sin(a) * rad;
    if (i === 0) octx.moveTo(x, y);
    else octx.lineTo(x, y);
  }
  octx.closePath();

  const grad = octx.createLinearGradient(cx - 32, cy - 32, cx + 34, cy + 34);
  grad.addColorStop(0, '#7c8ba1');
  grad.addColorStop(0.55, '#3b4658');
  grad.addColorStop(1, '#111620');
  octx.fillStyle = grad;
  octx.fill();

  ctx.save();
  ctx.filter = 'blur(5px)';
  ctx.drawImage(off, 0, 0);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createMeteorStreakTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 32;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const off = document.createElement('canvas');
  off.width = w;
  off.height = h;
  const octx = off.getContext('2d')!;

  const g = octx.createLinearGradient(0, h / 2, w, h / 2);
  g.addColorStop(0, 'rgba(220, 238, 255, 0)');
  g.addColorStop(0.65, 'rgba(180, 218, 255, 0.38)');
  g.addColorStop(0.92, 'rgba(245, 250, 255, 0.95)');
  g.addColorStop(1, 'rgba(255, 255, 255, 0)');

  octx.fillStyle = g;
  octx.fillRect(0, h * 0.35, w, h * 0.3);

  ctx.save();
  ctx.filter = 'blur(2.5px)';
  ctx.drawImage(off, 0, 0);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createSpaceEnvironment(): SpaceEnvironment {
  const root = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  // 1. 2,200 pinpoint white stars (r = 105..275)
  const starCount = 2200;
  const starPos = new Float32Array(starCount * 3);
  const starSizes = new Float32Array(starCount);
  const starPhases = new Float32Array(starCount);
  for (let i = 0; i < starCount; i++) {
    const u = Math.random();
    const v = Math.random();
    const theta = 2 * Math.PI * u;
    const phi = Math.acos(2 * v - 1);
    const r = 105 + Math.random() * 170;
    starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPos[i * 3 + 1] = r * Math.cos(phi);
    starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    starSizes[i] = 1.3 + Math.random() * 3.4;
    starPhases[i] = Math.random() * Math.PI * 2;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute('aSize', new THREE.BufferAttribute(starSizes, 1));
  starGeo.setAttribute('aPhase', new THREE.BufferAttribute(starPhases, 1));
  const starMat = createStarfieldShader(false);
  const stars = new THREE.Points(starGeo, starMat);
  stars.frustumCulled = false;
  root.add(stars);
  geometries.push(starGeo);
  materials.push(starMat);

  // 1b. 140 hero glint stars (r = 115..260)
  const glintCount = 140;
  const glintPos = new Float32Array(glintCount * 3);
  const glintSizes = new Float32Array(glintCount);
  const glintPhases = new Float32Array(glintCount);
  for (let i = 0; i < glintCount; i++) {
    const u = Math.random();
    const v = Math.random();
    const theta = 2 * Math.PI * u;
    const phi = Math.acos(2 * v - 1);
    const r = 115 + Math.random() * 145;
    glintPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    glintPos[i * 3 + 1] = r * Math.cos(phi);
    glintPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    glintSizes[i] = 4.4 + Math.random() * 3.2;
    glintPhases[i] = Math.random() * Math.PI * 2;
  }
  const glintGeo = new THREE.BufferGeometry();
  glintGeo.setAttribute('position', new THREE.BufferAttribute(glintPos, 3));
  glintGeo.setAttribute('aSize', new THREE.BufferAttribute(glintSizes, 1));
  glintGeo.setAttribute('aPhase', new THREE.BufferAttribute(glintPhases, 1));
  const glintMat = createStarfieldShader(true);
  const glints = new THREE.Points(glintGeo, glintMat);
  glints.frustumCulled = false;
  root.add(glints);
  geometries.push(glintGeo);
  materials.push(glintMat);

  // 2. Faint cosmic dust arc (600 particles along 0.52 rad tilted plane)
  const dustCount = 600;
  const dustPos = new Float32Array(dustCount * 3);
  const tilt = 0.52;
  const cosT = Math.cos(tilt);
  const sinT = Math.sin(tilt);
  for (let i = 0; i < dustCount; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 165 + Math.random() * 60;
    const x0 = Math.cos(a) * r;
    const y0 = (Math.random() - 0.5) * 26;
    const z0 = Math.sin(a) * r;
    dustPos[i * 3] = x0;
    dustPos[i * 3 + 1] = y0 * cosT - z0 * sinT;
    dustPos[i * 3 + 2] = y0 * sinT + z0 * cosT;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dustTex = createSoftRadialDustTexture();
  const dustMat = new THREE.PointsMaterial({
    color: 0x3b5075,
    size: 4.8,
    map: dustTex,
    transparent: true,
    opacity: 0.06,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const dust = new THREE.Points(dustGeo, dustMat);
  dust.frustumCulled = false;
  root.add(dust);
  geometries.push(dustGeo);
  materials.push(dustMat);
  textures.push(dustTex);

  // 3. Three soft-focus distant planet image billboards (2D Sprites)
  const planetDefs = [
    {
      pos: [-92, -22, -125] as const,
      scale: 30,
      opacity: 0.32,
      lit: '#98bddf',
      mid: '#3a597a',
      shadow: '#0e1726',
      hasRings: false,
    },
    {
      pos: [56, 36, -138] as const,
      scale: 34,
      opacity: 0.3,
      lit: '#c9d2de',
      mid: '#56647a',
      shadow: '#111622',
      hasRings: true,
    },
    {
      pos: [48, -32, 145] as const,
      scale: 22,
      opacity: 0.26,
      lit: '#b5947a',
      mid: '#544038',
      shadow: '#120e0d',
      hasRings: false,
    },
  ];

  planetDefs.forEach((def) => {
    const tex = createSoftPlanetTexture({
      lit: def.lit,
      mid: def.mid,
      shadow: def.shadow,
      hasRings: def.hasRings,
    });
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      opacity: def.opacity,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.position.set(def.pos[0], def.pos[1], def.pos[2]);
    sprite.scale.set(def.scale, def.scale, 1);
    root.add(sprite);
    textures.push(tex);
    materials.push(mat);
  });

  // 4. 38 soft-blurred 2D distant asteroid silhouettes (zero 3D rock meshes)
  const asteroidTex = [
    createSoftAsteroidTexture(1.3),
    createSoftAsteroidTexture(2.7),
    createSoftAsteroidTexture(4.1),
  ];
  textures.push(...asteroidTex);
  const asteroids: AsteroidOrbit[] = [];
  for (let i = 0; i < 38; i++) {
    const mat = new THREE.SpriteMaterial({
      map: asteroidTex[i % 3],
      transparent: true,
      opacity: 0.16 + Math.random() * 0.12,
      depthWrite: false,
      rotation: Math.random() * Math.PI * 2,
    });
    const sprite = new THREE.Sprite(mat);
    const radius = 88 + Math.random() * 65;
    const angle = Math.random() * Math.PI * 2;
    const yBase = (Math.random() - 0.5) * 58;
    const s = 1.6 + Math.random() * 2.2;
    sprite.scale.set(s, s, 1);
    sprite.position.set(Math.cos(angle) * radius, yBase, Math.sin(angle) * radius);
    root.add(sprite);
    materials.push(mat);
    asteroids.push({
      sprite,
      radius,
      angle,
      speed: (0.008 + Math.random() * 0.012) * (i % 2 === 0 ? 1 : -1),
      yBase,
      yAmp: 0.6 + Math.random() * 1.4,
      rotSpeed: (Math.random() - 0.5) * 0.25,
    });
  }

  // 5. 5 distant drifting meteoroid streaks
  const meteorTex = createMeteorStreakTexture();
  textures.push(meteorTex);
  const meteorGeo = new THREE.PlaneGeometry(6.5, 0.34);
  geometries.push(meteorGeo);
  const meteors: MeteoroidStreak[] = [];

  for (let i = 0; i < 5; i++) {
    const mat = new THREE.MeshBasicMaterial({
      map: meteorTex,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(meteorGeo, mat);
    const a = (i / 5) * Math.PI * 2 + 0.4;
    const r = 96 + Math.random() * 56;
    const origin = new THREE.Vector3(
      Math.cos(a) * r,
      (Math.random() - 0.5) * 44,
      Math.sin(a) * r
    );
    const tangent = new THREE.Vector3(-Math.sin(a), (Math.random() - 0.5) * 0.35, Math.cos(a)).normalize();
    mesh.position.copy(origin);
    mesh.lookAt(0, 0, 0);
    // Align local +X along tangent
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), tangent);
    mesh.quaternion.copy(q);

    root.add(mesh);
    materials.push(mat);
    meteors.push({
      mesh,
      origin,
      dir: tangent,
      speed: 22 + Math.random() * 14,
      cycle: 6 + Math.random() * 5,
      phase: Math.random() * 10,
      material: mat,
    });
  }

  return {
    root,
    update: (elapsed: number, delta: number) => {
      starMat.uniforms.uTime.value = elapsed;
      glintMat.uniforms.uTime.value = elapsed;
      root.rotation.y = elapsed * 0.004;

      for (let i = 0; i < asteroids.length; i++) {
        const a = asteroids[i];
        a.angle += a.speed * delta;
        a.sprite.position.set(
          Math.cos(a.angle) * a.radius,
          a.yBase + Math.sin(elapsed * 0.3 + i) * a.yAmp,
          Math.sin(a.angle) * a.radius
        );
        a.sprite.material.rotation += a.rotSpeed * delta;
      }

      for (let i = 0; i < meteors.length; i++) {
        const m = meteors[i];
        const t = ((elapsed + m.phase) % m.cycle) / m.cycle;
        const dist = (t - 0.5) * m.speed * 1.4;
        m.mesh.position.copy(m.origin).addScaledVector(m.dir, dist);
        m.material.opacity = Math.sin(t * Math.PI) * 0.3;
      }
    },
    setPixelRatio: (pr: number) => {
      starMat.uniforms.uPixelRatio.value = pr;
      glintMat.uniforms.uPixelRatio.value = pr;
    },
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
    },
  };
}
