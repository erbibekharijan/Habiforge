import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { soundEngine } from '../audio/soundEngine';
import { ModuleId, STATION_MODULES } from '../data/modules';
import { createStationMaterials } from '../three/materials';
import { createSpaceEnvironment } from '../three/spaceEnvironment';
import { buildOrbitalStation } from '../three/stationBuilder';

interface OrbitalViewportProps {
  launching: boolean;
}

type CyclePhase = 'assembled' | 'scattering' | 'scattered' | 'assembling';

interface CalloutItem {
  id: ModuleId;
  index: string;
  anchorX: number;
  anchorY: number;
  elbowX: number;
  elbowY: number;
  cardX: number;
  cardY: number;
  side: 'left' | 'right';
  visible: boolean;
  opacity: number;
}

const CARD_WIDTH = 178;
const CARD_HEIGHT = 28;
const CARD_GAP = 6;

function cubicInOut(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export const OrbitalViewport: React.FC<OrbitalViewportProps> = ({ launching }) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const launchingRef = useRef(launching);
  launchingRef.current = launching;

  const [hoveredId, setHoveredId] = useState<ModuleId | null>(null);
  const [selectedId, setSelectedId] = useState<ModuleId | null>(null);
  const [contextLost, setContextLost] = useState(false);

  const hoveredIdRef = useRef<ModuleId | null>(null);
  const selectedIdRef = useRef<ModuleId | null>(null);
  hoveredIdRef.current = hoveredId;
  selectedIdRef.current = selectedId;

  // Imperative DOM refs for zero-React-rerender 60fps callout updates
  const cardRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const lineRefs = useRef<Record<string, SVGPolylineElement | null>>({});
  const dotRefs = useRef<Record<string, SVGRectElement | null>>({});
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    const pixelRatio = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
      alpha: false,
    });
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.98;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const handleContextRestored = () => {
      setContextLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const bgScene = new THREE.Scene();
    bgScene.background = new THREE.Color(0x04060a);

    const scene = new THREE.Scene();
    scene.background = null;

    // Zero environment reflections on the satellite outer body
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0;
    roomEnv.dispose();
    pmremGenerator.dispose();

    // Balanced orbital lighting so the light-blue satellite stands out crisply from dark space with zero glare
    const keyLight = new THREE.DirectionalLight(0xfff8ee, 1.32);
    keyLight.position.set(8.6, 9.8, 7.6);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 26;
    keyLight.shadow.camera.left = -5.2;
    keyLight.shadow.camera.right = 5.2;
    keyLight.shadow.camera.top = 5.2;
    keyLight.shadow.camera.bottom = -5.2;
    keyLight.shadow.bias = -0.0002;
    keyLight.shadow.normalBias = 0.012;
    keyLight.shadow.radius = 3.4;
    scene.add(keyLight);
    scene.add(keyLight.target);

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.58);
    rimLight.position.set(-9.5, -3.5, -8.5);
    scene.add(rimLight);

    const fillLight = new THREE.DirectionalLight(0xbfdbfe, 0.42);
    fillLight.position.set(-5.5, -7.5, 5.5);
    scene.add(fillLight);

    const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x3b587a, 0.62);
    scene.add(hemiLight);

    // Camera & OrbitControls
    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 400);
    camera.position.set(5.8, 3.6, 7.2);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enablePan = false;
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.055;
    controls.rotateSpeed = 0.72;
    controls.zoomSpeed = 0.9;
    controls.minDistance = 4.6;
    controls.maxDistance = 24.0;
    controls.target.set(0, 0.05, 0);
    controls.update();

    // Scene contents: background isolated in bgScene for optical blur, hero station sharp in scene
    const spaceEnv = createSpaceEnvironment();
    spaceEnv.setPixelRatio(pixelRatio);
    bgScene.add(spaceEnv.root);

    const materials = createStationMaterials(renderer, isSoftwareGl);
    const station = buildOrbitalStation(materials);
    scene.add(station.root);

    // Isotropic circular optical background blur pipeline (0.75x GPU only; keeps blurred stars round)
    let bgW = Math.max(384, Math.floor(width * pixelRatio * 0.75));
    let bgH = Math.max(384, Math.floor(height * pixelRatio * 0.75));
    const rtOpts: THREE.RenderTargetOptions = {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    };
    const bgRtA = !isSoftwareGl ? new THREE.WebGLRenderTarget(bgW, bgH, rtOpts) : null;
    const bgRtB = !isSoftwareGl ? new THREE.WebGLRenderTarget(bgW, bgH, rtOpts) : null;
    const quadGeo = new THREE.PlaneGeometry(2, 2);
    const blurMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        uTexel: { value: new THREE.Vector2(1 / bgW, 1 / bgH) },
        uRadius: { value: 2.2 },
        uAngleOffset: { value: 0.0 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform vec2 uTexel;
        uniform float uRadius;
        uniform float uAngleOffset;
        varying vec2 vUv;
        void main() {
          vec4 sum = texture2D(tDiffuse, vUv) * 0.16;
          float totalW = 0.16;
          for (int i = 0; i < 4; i++) {
            float a = uAngleOffset + float(i) * 1.5707963;
            vec2 dir = vec2(cos(a), sin(a)) * uTexel * (uRadius * 0.48);
            sum += texture2D(tDiffuse, vUv + dir) * 0.11;
            totalW += 0.11;
          }
          for (int i = 0; i < 8; i++) {
            float a = uAngleOffset + 0.392699 + float(i) * 0.785398;
            vec2 dir = vec2(cos(a), sin(a)) * uTexel * uRadius;
            sum += texture2D(tDiffuse, vUv + dir) * 0.05;
            totalW += 0.05;
          }
          gl_FragColor = sum / totalW;
        }
      `,
      depthTest: false,
      depthWrite: false,
    });
    const bgPresentMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        varying vec2 vUv;
        void main() {
          gl_FragColor = texture2D(tDiffuse, vUv);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
      depthTest: false,
      depthWrite: false,
    });
    const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const quadMesh = new THREE.Mesh(quadGeo, blurMat);
    const quadScene = new THREE.Scene();
    quadScene.add(quadMesh);

    if (!isSoftwareGl) {
      renderer.compile(bgScene, camera);
      renderer.compile(scene, camera);
    }

    // Raycasting & hover state (Zero Sound While Orbiting POV)
    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    const pointerNdc = new THREE.Vector2();
    let userInteracting = false;
    let pointerDown = false;
    let dragCooldownUntil = 0;
    let pointerDownX = 0;
    let pointerDownY = 0;

    const onControlsStart = () => {
      userInteracting = true;
      if (hoveredIdRef.current !== null) {
        hoveredIdRef.current = null;
        setHoveredId(null);
      }
      renderer.domElement.style.cursor = 'grabbing';
    };

    const onControlsEnd = () => {
      userInteracting = false;
      dragCooldownUntil = performance.now() + 180;
      renderer.domElement.style.cursor = 'grab';
    };

    controls.addEventListener('start', onControlsStart);
    controls.addEventListener('end', onControlsEnd);
    renderer.domElement.style.cursor = 'grab';

    const onPointerDown = (e: PointerEvent) => {
      soundEngine.unlock();
      pointerDown = true;
      pointerDownX = e.clientX;
      pointerDownY = e.clientY;
    };

    const onPointerUp = (e: PointerEvent) => {
      pointerDown = false;
      const dist = Math.hypot(e.clientX - pointerDownX, e.clientY - pointerDownY);
      if (dist > 6) {
        dragCooldownUntil = performance.now() + 180;
        return;
      }

      // Deliberate non-drag click
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(station.colliders, false);
      if (hits.length > 0) {
        const hitId = hits[0].object.userData.moduleId as ModuleId;
        soundEngine.playTick(true);
        setSelectedId((prev) => (prev === hitId ? null : hitId));
      } else {
        setSelectedId(null);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (
        userInteracting ||
        pointerDown ||
        e.buttons !== 0 ||
        performance.now() < dragCooldownUntil ||
        launchingRef.current
      ) {
        if (hoveredIdRef.current !== null) {
          hoveredIdRef.current = null;
          setHoveredId(null);
        }
        return;
      }

      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(station.colliders, false);
      const nextId = hits.length > 0 ? (hits[0].object.userData.moduleId as ModuleId) : null;

      renderer.domElement.style.cursor = nextId ? 'pointer' : 'grab';

      if (nextId !== hoveredIdRef.current) {
        hoveredIdRef.current = nextId;
        setHoveredId(nextId);
        if (nextId !== null) {
          soundEngine.playTick(false);
        }
      }
    };

    const onPointerLeave = () => {
      pointerDown = false;
      if (hoveredIdRef.current !== null) {
        hoveredIdRef.current = null;
        setHoveredId(null);
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);

    const onKeyDown = () => {
      soundEngine.unlock();
    };
    window.addEventListener('keydown', onKeyDown, { passive: true });

    // Resize handling
    let viewWidth = width;
    let viewHeight = height;
    const onResize = () => {
      if (!container) return;
      viewWidth = container.clientWidth || window.innerWidth;
      viewHeight = container.clientHeight || window.innerHeight;
      const pr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
      camera.aspect = viewWidth / viewHeight;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(pr);
      renderer.setSize(viewWidth, viewHeight);
      spaceEnv.setPixelRatio(pr);
      if (bgRtA && bgRtB) {
        bgW = Math.max(384, Math.floor(viewWidth * pr * 0.75));
        bgH = Math.max(384, Math.floor(viewHeight * pr * 0.75));
        bgRtA.setSize(bgW, bgH);
        bgRtB.setSize(bgW, bgH);
      }
    };
    window.addEventListener('resize', onResize);

    // Auto-cycle state machine
    let cyclePhase: CyclePhase = 'assembled';
    let phaseTimer = 0;
    let assemblyT = 1;
    const latchedInCycle = new Array(STATION_MODULES.length).fill(true);

    // Pre-allocated math objects (Zero GC inside loop)
    const _vecAnchor = new THREE.Vector3();
    const _vecCenter = new THREE.Vector3();
    const _diveTargetPos = new THREE.Vector3(0.15, 0.25, 1.35);
    const _diveLookAt = new THREE.Vector3(0, 0.05, 0);
    const _camDist = new THREE.Vector3();

    const calloutItems: CalloutItem[] = STATION_MODULES.map((m) => ({
      id: m.id,
      index: m.index,
      anchorX: 0,
      anchorY: 0,
      elbowX: 0,
      elbowY: 0,
      cardX: 0,
      cardY: 0,
      side: 'left',
      visible: false,
      opacity: 0,
    }));

    const leftCluster: CalloutItem[] = [];
    const rightCluster: CalloutItem[] = [];

    const clock = new THREE.Clock();
    let frameId = 0;
    let disposed = false;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const tick = () => {
      if (disposed) return;

      const delta = Math.min(clock.getDelta(), 0.08);
      const elapsed = clock.getElapsedTime();

      // Advance Auto Cycle state machine
      if (!launchingRef.current) {
        if (cyclePhase === 'assembled') {
          phaseTimer += delta;
          assemblyT = 1;
          if (phaseTimer >= 2.8) {
            cyclePhase = 'scattering';
            phaseTimer = 0;
            soundEngine.playScatterSweep();
          }
        } else if (cyclePhase === 'scattering') {
          assemblyT = Math.max(0, assemblyT - delta * 0.44);
          if (assemblyT <= 0) {
            assemblyT = 0;
            cyclePhase = 'scattered';
            phaseTimer = 0;
            for (let i = 0; i < latchedInCycle.length; i++) {
              latchedInCycle[i] = false;
            }
          }
        } else if (cyclePhase === 'scattered') {
          phaseTimer += delta;
          assemblyT = 0;
          if (phaseTimer >= 5.2) {
            cyclePhase = 'assembling';
            phaseTimer = 0;
          }
        } else if (cyclePhase === 'assembling') {
          assemblyT = Math.min(1, assemblyT + delta * 0.36);
          if (assemblyT >= 1) {
            assemblyT = 1;
            cyclePhase = 'assembled';
            phaseTimer = 0;
          }
        }
      }

      // Station gentle rotation, orbital sun sweep & float
      const motionScale = prefersReducedMotion ? 0.25 : 1;
      station.root.rotation.y = elapsed * 0.095 * motionScale;
      station.root.position.y = Math.sin(elapsed * 0.55) * 0.045 * motionScale;

      // Subtle orbital sun azimuth/elevation shift so bevels, shadows, and reflections evolve realistically
      const sunAz = 0.74 + Math.sin(elapsed * 0.11 * motionScale) * 0.32;
      const sunEl = 9.4 + Math.cos(elapsed * 0.09 * motionScale) * 1.4;
      keyLight.position.set(Math.cos(sunAz) * 11.4, sunEl, Math.sin(sunAz) * 11.4);
      keyLight.target.position.copy(station.root.position);
      keyLight.target.updateMatrixWorld();

      // Update each module's staggered assembly position, micro-scatter, and CAD guides
      let totalScatter = 0;
      for (let i = 0; i < station.modules.length; i++) {
        const mod = station.modules[i];
        const [winStart, winEnd] = mod.spec.assemblyWindow;
        const rawLocalAssembly = clamp01((assemblyT - winStart) / (winEnd - winStart));
        const easedAssembly = cubicInOut(rawLocalAssembly);
        const localScatter = 1 - easedAssembly;
        totalScatter += localScatter;

        if (cyclePhase === 'assembling' && rawLocalAssembly >= 0.985 && !latchedInCycle[i]) {
          latchedInCycle[i] = true;
          soundEngine.playMechanicalLatch(i);
        }

        const [ax, ay, az] = mod.spec.assembledPos;
        const [sx, sy, sz] = mod.spec.scatterOffset;
        mod.group.position.set(
          ax + sx * localScatter,
          ay + sy * localScatter,
          az + sz * localScatter
        );

        const [rx, ry, rz] = mod.spec.scatterRot;
        mod.group.rotation.set(rx * localScatter, ry * localScatter, rz * localScatter);

        mod.updateSubScatter(localScatter, elapsed);
        station.updateGuides(i, localScatter);

        const isActive =
          hoveredIdRef.current === mod.spec.id || selectedIdRef.current === mod.spec.id;
        mod.setHighlight(isActive);
      }

      const overallScatter = totalScatter / station.modules.length;

      // Camera dive vs OrbitControls + Dynamic Scroll-Zoom FOV
      if (launchingRef.current) {
        controls.enabled = false;
        const diveAlpha = 1 - Math.exp(-5.5 * delta);
        camera.position.lerp(_diveTargetPos, diveAlpha);
        camera.lookAt(_diveLookAt);
        camera.fov = THREE.MathUtils.damp(camera.fov, 64, 5.5, delta);
        camera.updateProjectionMatrix();
      } else {
        controls.enabled = true;
        controls.update();

        _camDist.copy(camera.position).sub(controls.target);
        const dist = _camDist.length();
        const zoomT = clamp01((dist - 9.5) / (24.0 - 9.5));
        const targetFov = THREE.MathUtils.lerp(40, 54, zoomT);
        if (Math.abs(camera.fov - targetFov) > 0.02) {
          camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 7, delta);
          camera.updateProjectionMatrix();
        }
      }

      spaceEnv.update(elapsed, delta);
      station.root.updateMatrixWorld(true);
      camera.updateMatrixWorld(true);

      // Project CAD callout anchor points & resolve collisions (imperative DOM update)
      _vecCenter.copy(station.root.position).project(camera);
      const centerScreenX = ((_vecCenter.x + 1) * 0.5) * viewWidth;

      leftCluster.length = 0;
      rightCluster.length = 0;

      const isCompact = viewWidth < 768;
      const sideMargin = isCompact ? 12 : 16;
      const topClamp = 88;
      const bottomClamp = Math.max(topClamp + 40, viewHeight - 96 - CARD_HEIGHT);

      for (let i = 0; i < station.modules.length; i++) {
        const mod = station.modules[i];
        const item = calloutItems[i];
        mod.anchor.getWorldPosition(_vecAnchor);
        _vecAnchor.project(camera);

        const inFront = _vecAnchor.z < 1;
        const sx = ((_vecAnchor.x + 1) * 0.5) * viewWidth;
        const sy = ((-_vecAnchor.y + 1) * 0.5) * viewHeight;

        const isFocused =
          hoveredIdRef.current === mod.spec.id || selectedIdRef.current === mod.spec.id;
        const showCallout =
          !launchingRef.current &&
          inFront &&
          (overallScatter > 0.38 || isFocused);

        item.anchorX = sx;
        item.anchorY = sy;
        item.visible = showCallout;

        if (!showCallout) {
          item.opacity = THREE.MathUtils.damp(item.opacity, 0, 14, delta);
          continue;
        }

        const targetOpacity =
          overallScatter > 0.38
            ? clamp01((overallScatter - 0.38) / 0.24)
            : isFocused
              ? 1
              : 0;
        item.opacity = THREE.MathUtils.damp(item.opacity, targetOpacity, 12, delta);

        const isLeft = sx < centerScreenX;
        item.side = isLeft ? 'left' : 'right';

        if (isLeft) {
          item.cardX = sideMargin;
          leftCluster.push(item);
        } else {
          item.cardX = Math.max(sideMargin, viewWidth - sideMargin - CARD_WIDTH);
          rightCluster.push(item);
        }

        item.cardY = Math.max(topClamp, Math.min(bottomClamp, sy - CARD_HEIGHT * 0.5));
      }

      // 3-pass vertical collision-separation pass for left & right callout clusters
      const resolveCluster = (cluster: CalloutItem[]) => {
        if (cluster.length <= 1) return;
        cluster.sort((a, b) => a.cardY - b.cardY);
        const minStep = CARD_HEIGHT + CARD_GAP;

        for (let pass = 0; pass < 3; pass++) {
          for (let i = 0; i < cluster.length - 1; i++) {
            const a = cluster[i];
            const b = cluster[i + 1];
            const overlap = a.cardY + minStep - b.cardY;
            if (overlap > 0) {
              a.cardY -= overlap * 0.5;
              b.cardY += overlap * 0.5;
            }
          }
          // Clamp within viewport safe zone
          if (cluster[0].cardY < topClamp) {
            cluster[0].cardY = topClamp;
          }
          for (let i = 1; i < cluster.length; i++) {
            if (cluster[i].cardY < cluster[i - 1].cardY + minStep) {
              cluster[i].cardY = cluster[i - 1].cardY + minStep;
            }
          }
          const last = cluster[cluster.length - 1];
          if (last.cardY > bottomClamp) {
            last.cardY = bottomClamp;
            for (let i = cluster.length - 2; i >= 0; i--) {
              if (cluster[i].cardY > cluster[i + 1].cardY - minStep) {
                cluster[i].cardY = cluster[i + 1].cardY - minStep;
              }
            }
          }
        }
      };

      resolveCluster(leftCluster);
      resolveCluster(rightCluster);

      // Apply transforms to DOM buttons & SVG elbow leader lines
      for (let i = 0; i < calloutItems.length; i++) {
        const item = calloutItems[i];
        const cardEl = cardRefs.current[item.id];
        const lineEl = lineRefs.current[item.id];
        const dotEl = dotRefs.current[item.id];

        const hideOnMobile = isCompact && hoveredIdRef.current !== item.id && selectedIdRef.current !== item.id;
        const effectiveOpacity = hideOnMobile ? 0 : item.opacity;

        if (cardEl) {
          cardEl.style.transform = `translate3d(${item.cardX.toFixed(1)}px, ${item.cardY.toFixed(1)}px, 0)`;
          cardEl.style.opacity = effectiveOpacity.toFixed(3);
          cardEl.style.pointerEvents = effectiveOpacity > 0.25 ? 'auto' : 'none';
        }

        const cardEdgeX =
          item.side === 'left' ? item.cardX + CARD_WIDTH : item.cardX;
        const cardMidY = item.cardY + CARD_HEIGHT * 0.5;
        const elbowX =
          item.side === 'left'
            ? cardEdgeX + Math.max(12, Math.min(28, (item.anchorX - cardEdgeX) * 0.38))
            : cardEdgeX - Math.max(12, Math.min(28, (cardEdgeX - item.anchorX) * 0.38));

        if (lineEl) {
          lineEl.setAttribute(
            'points',
            `${item.anchorX.toFixed(1)},${item.anchorY.toFixed(1)} ${elbowX.toFixed(1)},${cardMidY.toFixed(1)} ${cardEdgeX.toFixed(1)},${cardMidY.toFixed(1)}`
          );
          lineEl.style.opacity = (effectiveOpacity * 0.85).toFixed(3);
        }

        if (dotEl) {
          dotEl.setAttribute('x', (item.anchorX - 3).toFixed(1));
          dotEl.setAttribute('y', (item.anchorY - 3).toFixed(1));
          dotEl.style.opacity = effectiveOpacity.toFixed(3);
        }
      }

      if (bgRtA && bgRtB) {
        renderer.autoClear = true;
        renderer.setRenderTarget(bgRtA);
        renderer.render(bgScene, camera);

        quadMesh.material = blurMat;
        blurMat.uniforms.tDiffuse.value = bgRtA.texture;
        blurMat.uniforms.uTexel.value.set(1 / bgW, 1 / bgH);
        blurMat.uniforms.uRadius.value = 2.4;
        blurMat.uniforms.uAngleOffset.value = 0.0;
        renderer.setRenderTarget(bgRtB);
        renderer.render(quadScene, quadCam);

        blurMat.uniforms.tDiffuse.value = bgRtB.texture;
        blurMat.uniforms.uRadius.value = 1.65;
        blurMat.uniforms.uAngleOffset.value = 0.392699;
        renderer.setRenderTarget(bgRtA);
        renderer.render(quadScene, quadCam);

        quadMesh.material = bgPresentMat;
        bgPresentMat.uniforms.tDiffuse.value = bgRtA.texture;
        renderer.setRenderTarget(null);
        renderer.render(quadScene, quadCam);

        renderer.autoClear = false;
        renderer.clearDepth();
        renderer.render(scene, camera);
      } else {
        renderer.autoClear = true;
        renderer.setRenderTarget(null);
        renderer.render(bgScene, camera);
        renderer.autoClear = false;
        renderer.clearDepth();
        renderer.render(scene, camera);
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    if (isSoftwareGl) {
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);

      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKeyDown);

      controls.removeEventListener('start', onControlsStart);
      controls.removeEventListener('end', onControlsEnd);
      controls.dispose();

      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);

      station.dispose();
      materials.dispose();
      spaceEnv.dispose();
      bgRtA?.dispose();
      bgRtB?.dispose();
      quadGeo.dispose();
      blurMat.dispose();
      bgPresentMat.dispose();
      envTarget.dispose();
      renderer.dispose();

      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#04060A]">
      {/* Isolated WebGL canvas container */}
      <div ref={mountRef} className="absolute inset-0" />

      {contextLost && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-[#04060A]/90">
          <p className="font-mono-cad text-xs tracking-wide text-slate-400">
            Restoring 3D orbital viewport...
          </p>
        </div>
      )}

      {/* Projected SVG CAD Leader Lines & 6x6 Anchor Squares */}
      <svg
        ref={svgRef}
        className="pointer-events-none absolute inset-0 z-10 h-full w-full"
        aria-hidden="true"
      >
        {STATION_MODULES.map((mod) => {
          const isActive = hoveredId === mod.id || selectedId === mod.id;
          return (
            <g key={mod.id}>
              <polyline
                ref={(el) => {
                  lineRefs.current[mod.id] = el;
                }}
                fill="none"
                stroke={isActive ? mod.accent : 'rgba(226, 232, 240, 0.42)'}
                strokeWidth={isActive ? 1.4 : 1}
                style={{ opacity: 0 }}
              />
              <rect
                ref={(el) => {
                  dotRefs.current[mod.id] = el;
                }}
                width={6}
                height={6}
                fill={isActive ? mod.accent : '#F1F5F9'}
                stroke="#04060A"
                strokeWidth={1}
                style={{ opacity: 0 }}
              />
            </g>
          );
        })}
      </svg>

      {/* Projected Module Callout Tags (Compact single-line CAD tags; no viewport clutter) */}
      <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden">
        {STATION_MODULES.map((mod) => {
          const isActive = hoveredId === mod.id || selectedId === mod.id;
          return (
            <button
              key={mod.id}
              type="button"
              ref={(el) => {
                cardRefs.current[mod.id] = el;
              }}
              onMouseEnter={(e) => {
                if (e.buttons !== 0) return;
                setHoveredId(mod.id);
                soundEngine.playTick(false);
              }}
              onMouseLeave={() => {
                setHoveredId((prev) => (prev === mod.id ? null : prev));
              }}
              onClick={() => {
                soundEngine.unlock();
                soundEngine.playTick(true);
                setSelectedId((prev) => (prev === mod.id ? null : mod.id));
              }}
              style={{
                width: `${CARD_WIDTH}px`,
                height: `${CARD_HEIGHT}px`,
                opacity: 0,
              }}
              className={`absolute top-0 left-0 flex cursor-pointer items-center gap-2 border px-2.5 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/50 ${
                isActive
                  ? 'border-white/45 bg-[#080C14]/95'
                  : 'border-white/14 bg-[#06090F]/88 hover:border-white/30'
              }`}
            >
              <span
                className="font-mono-cad shrink-0 text-[10px] font-medium tracking-wide"
                style={{ color: mod.accent }}
              >
                {mod.index}
              </span>
              <span className="font-display truncate text-[11px] font-medium leading-none text-slate-100">
                {mod.title}
              </span>
            </button>
          );
        })}
      </div>

      {/* Single Compact Focused Module Detail Readout (only shown on hover/select) */}
      {(() => {
        const focusedId = selectedId ?? hoveredId;
        const focusedMod = focusedId ? STATION_MODULES.find((m) => m.id === focusedId) : null;
        if (!focusedMod || launching) return null;
        return (
          <div className="pointer-events-none fixed top-5 right-5 z-30 max-w-[260px] border border-white/18 bg-[#070B12]/94 px-3.5 py-2.5 sm:top-7 sm:right-8">
            <div className="flex items-baseline gap-2">
              <span
                className="font-mono-cad text-[10px] font-semibold tracking-wider"
                style={{ color: focusedMod.accent }}
              >
                {focusedMod.index}
              </span>
              <span className="font-display text-xs font-semibold text-slate-100">
                {focusedMod.title}
              </span>
            </div>
            <p className="mt-1 text-[11px] leading-snug text-slate-400">
              {focusedMod.description}
            </p>
          </div>
        );
      })()}
    </div>
  );
};
