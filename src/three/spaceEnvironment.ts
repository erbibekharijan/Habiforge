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

function createStarfieldShader(softFalloff: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: 1 },
      uFalloff: { value: softFalloff },
    },
    vertexShader: `
      attribute float aSize;
      attribute float aPhase;
      attribute float aBrightness;
      varying float vTwinkle;
      varying float vBrightness;
      uniform float uTime;
      uniform float uPixelRatio;

      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        vTwinkle = 0.82 + 0.18 * sin(uTime * 1.35 + aPhase);
        vBrightness = aBrightness;
        gl_PointSize = aSize * uPixelRatio;
      }
    `,
    fragmentShader: `
      varying float vTwinkle;
      varying float vBrightness;
      uniform float uFalloff;
      void main() {
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d = length(uv);
        if (d >= 0.49) discard;
        // Pure isotropic radial Gaussian dot (zero square cross or hard edge)
        float gaussian = exp(-d * d * uFalloff);
        float edgeFade = smoothstep(0.49, 0.24, d);
        float alpha = clamp(gaussian * edgeFade * vTwinkle * vBrightness, 0.0, 1.0);
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(0.94, 0.97, 1.0, alpha);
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

  // Helper for angularly separated, non-clumping star distributions across depth bands
  const buildSpacedStarLayer = (opts: {
    count: number;
    minR: number;
    maxR: number;
    minSize: number;
    maxSize: number;
    minBright: number;
    maxBright: number;
    minDotCos: number;
    falloff: number;
  }) => {
    const dirs: THREE.Vector3[] = [];
    const positions = new Float32Array(opts.count * 3);
    const sizes = new Float32Array(opts.count);
    const phases = new Float32Array(opts.count);
    const brightness = new Float32Array(opts.count);
    const candidate = new THREE.Vector3();

    for (let i = 0; i < opts.count; i++) {
      let accepted = false;
      for (let attempt = 0; attempt < 28; attempt++) {
        const u = Math.random();
        const v = Math.random();
        const theta = 2 * Math.PI * u;
        const phi = Math.acos(2 * v - 1);
        candidate.set(
          Math.sin(phi) * Math.cos(theta),
          Math.cos(phi),
          Math.sin(phi) * Math.sin(theta)
        );
        if (opts.minDotCos >= 1) {
          accepted = true;
          break;
        }
        let tooClose = false;
        for (let k = 0; k < dirs.length; k++) {
          if (candidate.dot(dirs[k]) > opts.minDotCos) {
            tooClose = true;
            break;
          }
        }
        if (!tooClose) {
          accepted = true;
          break;
        }
      }
      if (!accepted && dirs.length > 0) {
        // Fallback still uses last random candidate so count stays deterministic
      }
      dirs.push(candidate.clone());
      const r = opts.minR + Math.random() * (opts.maxR - opts.minR);
      positions[i * 3] = candidate.x * r;
      positions[i * 3 + 1] = candidate.y * r;
      positions[i * 3 + 2] = candidate.z * r;
      sizes[i] = opts.minSize + Math.random() * (opts.maxSize - opts.minSize);
      phases[i] = Math.random() * Math.PI * 2;
      brightness[i] = opts.minBright + Math.random() * (opts.maxBright - opts.minBright);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geo.setAttribute('aBrightness', new THREE.BufferAttribute(brightness, 1));
    const mat = createStarfieldShader(opts.falloff);
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    root.add(pts);
    geometries.push(geo);
    materials.push(mat);
    return mat;
  };

  // 1a. Very distant deep-space pinpoint stars (far back, faint, uncluttered)
  const deepStarMat = buildSpacedStarLayer({
    count: 420,
    minR: 220,
    maxR: 330,
    minSize: 3.0,
    maxSize: 4.8,
    minBright: 0.16,
    maxBright: 0.36,
    minDotCos: 0.9992,
    falloff: 26.0,
  });

  // 1b. Mid-distance well-separated stars (spaced apart, soft round falloff)
  const midStarMat = buildSpacedStarLayer({
    count: 155,
    minR: 150,
    maxR: 215,
    minSize: 5.2,
    maxSize: 8.2,
    minBright: 0.36,
    maxBright: 0.62,
    minDotCos: 0.994,
    falloff: 21.0,
  });

  // 1c. Sparse soft-blurred foreground round bokeh dots (wide angular separation, gentle dot blur)
  const bokehStarMat = buildSpacedStarLayer({
    count: 42,
    minR: 108,
    maxR: 145,
    minSize: 9.5,
    maxSize: 15.5,
    minBright: 0.42,
    maxBright: 0.72,
    minDotCos: 0.975,
    falloff: 16.5,
  });

  // 2. Subtle cosmic dust arc (240 faint radial particles along tilted plane)
  const dustCount = 240;
  const dustPos = new Float32Array(dustCount * 3);
  const tilt = 0.52;
  const cosT = Math.cos(tilt);
  const sinT = Math.sin(tilt);
  for (let i = 0; i < dustCount; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 175 + Math.random() * 65;
    const x0 = Math.cos(a) * r;
    const y0 = (Math.random() - 0.5) * 24;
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
    size: 4.5,
    map: dustTex,
    transparent: true,
    opacity: 0.045,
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
      deepStarMat.uniforms.uTime.value = elapsed;
      midStarMat.uniforms.uTime.value = elapsed;
      bokehStarMat.uniforms.uTime.value = elapsed;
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
      deepStarMat.uniforms.uPixelRatio.value = pr;
      midStarMat.uniforms.uPixelRatio.value = pr;
      bokehStarMat.uniforms.uPixelRatio.value = pr;
    },
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
    },
  };
}
