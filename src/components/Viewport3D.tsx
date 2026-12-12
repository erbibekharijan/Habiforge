import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { ZONE_CATALOG } from '@/src/data/zoneCatalog';
import {
  boxesOverlap3D,
  getEffectiveDimensions,
  getHatchLocalClearanceBox,
  getModuleUsableEnvelope,
  getZoneLocalBounds3D,
  isZoneInsideModule,
} from '@/src/engine/geometryEngine';
import { evaluateEgressRoutes } from '@/src/engine/routeEngine';
import {
  buildDetailedZoneDiorama,
  buildOrbitalBackdropScene,
  buildOrbitalSatelliteHardware,
  buildSurfaceCommsRoofArray,
  buildSurfaceEnvironment,
  createSceneTexturePack,
  disposeSceneTexturePack,
  SceneTexturePack,
} from '@/src/engine/sceneBuilders3D';
import { UITheme, View3DStyle, ViewportTool } from '@/src/store/useHabitatStore';
import {
  HabitatDesign,
  ModuleSpec,
  ScoreSummary,
  ZoneSpec,
  ZoneType,
} from '@/src/types/habitat';

export interface ViewportContextMenuRequest {
  x: number;
  y: number;
  zoneId?: string;
  moduleId?: string;
  worldCoords?: { x: number; z: number };
}

interface Viewport3DProps {
  design: HabitatDesign;
  score: ScoreSummary;
  view3DStyle: View3DStyle;
  showLabels3D: boolean;
  showGrid?: boolean;
  theme?: UITheme;
  conflictFocusOnly: boolean;
  isEditMode: boolean;
  toolMode?: ViewportTool;
  insideMode?: boolean;
  gridSnap: boolean;
  selectedModuleId: string | null;
  selectedZoneId: string | null;
  cameraResetNonce: number;
  compact?: boolean;
  onSelectModule: (id: string | null) => void;
  onSelectZone: (id: string | null) => void;
  onSelectHatch: (id: string | null) => void;
  onUpdateZone: (zoneId: string, patch: Partial<ZoneSpec>, recordHistory?: boolean) => void;
  onDropNewZone?: (type: ZoneType, moduleId: string, coords: { x: number; z: number }) => void;
  onRequestContextMenu?: (menu: ViewportContextMenuRequest) => void;
}

interface ProjectedLabel {
  zoneId: string;
  name: string;
  subLabel: string;
  color: string;
  status: 'ok' | 'warn' | 'crit';
  x: number;
  y: number;
  visible: boolean;
}

const _vec3 = new THREE.Vector3();
const _walkFwd = new THREE.Vector3();
const _walkRight = new THREE.Vector3();
const _walkMove = new THREE.Vector3();
const _walkLook = new THREE.Vector3();
const _worldUp = new THREE.Vector3(0, 1, 0);

export const Viewport3D: React.FC<Viewport3DProps> = ({
  design,
  score,
  view3DStyle,
  showLabels3D,
  showGrid = true,
  theme = 'dark',
  conflictFocusOnly,
  isEditMode,
  toolMode = 'move',
  insideMode = false,
  gridSnap,
  selectedModuleId,
  selectedZoneId,
  cameraResetNonce,
  compact = false,
  onSelectModule,
  onSelectZone,
  onSelectHatch,
  onUpdateZone,
  onDropNewZone,
  onRequestContextMenu,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [labels, setLabels] = useState<ProjectedLabel[]>([]);
  const [dragFeedback, setDragFeedback] = useState<{
    status: 'valid' | 'invalid';
    message: string;
  } | null>(null);

  const propsRef = useRef({
    design,
    score,
    view3DStyle,
    showLabels3D,
    theme,
    conflictFocusOnly,
    isEditMode,
    toolMode,
    insideMode,
    gridSnap,
    selectedModuleId,
    onSelectModule,
    onSelectZone,
    onSelectHatch,
    onUpdateZone,
    onDropNewZone,
    onRequestContextMenu,
  });
  propsRef.current = {
    design,
    score,
    view3DStyle,
    showLabels3D,
    theme,
    conflictFocusOnly,
    isEditMode,
    toolMode,
    insideMode,
    gridSnap,
    selectedModuleId,
    onSelectModule,
    onSelectZone,
    onSelectHatch,
    onUpdateZone,
    onDropNewZone,
    onRequestContextMenu,
  };

  const sceneCtxRef = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    habitatRoot: THREE.Group;
    envRoot: THREE.Group;
    gridGroup: THREE.Group;
    hemiLight: THREE.HemisphereLight;
    keyLight: THREE.DirectionalLight;
    rimLight: THREE.DirectionalLight;
    moduleLight: THREE.PointLight;
    requestRender: () => void;
    moduleOffsets: Map<string, { targetX: number; currX: number; group: THREE.Group }>;
    zoneGroups: Map<string, THREE.Group>;
    dragOutline: THREE.LineSegments;
    textures: SceneTexturePack;
  } | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl && !compact,
      alpha: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;
    renderer.setPixelRatio(isSoftwareGl || compact ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl && !compact;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(container.clientWidth || 960, container.clientHeight || 600);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();

    // Always generate RoomEnvironment IBL so metals look richly reflective in both main and compact previews
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.88;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(
      40,
      (container.clientWidth || 960) / (container.clientHeight || 600),
      0.1,
      780
    );
    camera.position.set(1.8, 8.6, 19.8);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.enableZoom = true;
    controls.zoomSpeed = 1.0;
    controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };
    controls.minDistance = 3.2;
    controls.maxDistance = 48;
    controls.target.set(0, 0.3, 0);

    // Three-point aerospace studio lighting + GPU softbox specular catch-light along curved metal hull
    const hemi = new THREE.HemisphereLight(0xe2e8f0, 0x0b1220, compact ? 1.15 : 0.78);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff7ed, 2.55);
    keyLight.position.set(16, 20, 18);
    keyLight.castShadow = !isSoftwareGl && !compact;
    if (keyLight.castShadow) {
      keyLight.shadow.mapSize.set(2048, 2048);
      keyLight.shadow.camera.left = -18;
      keyLight.shadow.camera.right = 18;
      keyLight.shadow.camera.top = 12;
      keyLight.shadow.camera.bottom = -12;
      keyLight.shadow.camera.near = 4;
      keyLight.shadow.camera.far = 55;
      keyLight.shadow.bias = -0.0004;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 1.35);
    rimLight.position.set(-16, 10, -14);
    scene.add(rimLight);

    const interiorLight = new THREE.PointLight(0xfffbeb, 1.65, 48, 0.95);
    interiorLight.position.set(0, 2.4, 7.2);
    scene.add(interiorLight);

    const moduleLight = new THREE.PointLight(0xf8fafc, 1.45, 24, 0.95);
    moduleLight.position.set(0, 1.8, 0.6);
    scene.add(moduleLight);

    if (!isSoftwareGl && !compact) {
      RectAreaLightUniformsLib.init();
      const studioSoftbox = new THREE.RectAreaLight(0xf8fafc, 2.8, 22, 5.5);
      studioSoftbox.position.set(0, 10.5, 6.2);
      studioSoftbox.lookAt(0, 0, 0);
      scene.add(studioSoftbox);
    }

    const envRoot = new THREE.Group();
    const gridGroup = new THREE.Group();
    gridGroup.userData = { ignoreRaycast: true };
    const habitatRoot = new THREE.Group();
    scene.add(envRoot);
    scene.add(gridGroup);
    scene.add(habitatRoot);

    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let disposed = false;

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const textures = createSceneTexturePack(() => requestRender(), maxAniso);

    const moduleOffsets = new Map<string, { targetX: number; currX: number; group: THREE.Group }>();
    const zoneGroups = new Map<string, THREE.Group>();
    const dragOutline = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)),
      new THREE.LineBasicMaterial({ color: 0x36b58a, transparent: true, opacity: 0.95 })
    );
    dragOutline.visible = false;
    dragOutline.userData = { ignoreRaycast: true };
    scene.add(dragOutline);

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function updateProjectedLabels(isDraggingNow = false) {
      const {
        design: d,
        score: s,
        showLabels3D: show,
        view3DStyle: style,
        insideMode: inside,
        conflictFocusOnly: conflictOnly,
      } = propsRef.current;
      const camDist = camera.position.distanceTo(controls.target);
      // Automatically tuck labels away when zoomed close, inside, or dragging so text never obscures the interior
      if (!show || !container || isDraggingNow || inside || camDist < 8.5) {
        setLabels((prev) => (prev.length === 0 ? prev : []));
        return;
      }
      const w = container.clientWidth || 960;
      const h = container.clientHeight || 600;
      const proj = new THREE.Vector3();
      const next: ProjectedLabel[] = [];

      for (const zone of d.zones) {
        const mod = d.modules.find((m) => m.id === zone.moduleId);
        if (!mod) continue;

        const isCrit =
          s.overlappingZoneIds.includes(zone.id) ||
          s.outOfBoundsZoneIds.includes(zone.id) ||
          s.issues.some((i) => i.severity === 'critical' && i.affectedIds.includes(zone.id));
        const isWarn = s.issues.some(
          (i) => i.severity !== 'critical' && i.affectedIds.includes(zone.id)
        );
        if (conflictOnly && !isCrit && !isWarn) continue;

        const envBox = getModuleUsableEnvelope(mod);
        const modEntry = moduleOffsets.get(mod.id);
        const modX = modEntry ? modEntry.currX : mod.x;
        const yLift = style === 'exploded' ? 0.5 : 0;

        const isFrontRow = zone.z > 0.25;
        const labelHeight = isFrontRow
          ? Math.min(zone.height, 1.38)
          : Math.min(zone.height, 2.2) + 0.18;

        proj.set(
          modX + zone.x,
          mod.y + envBox.deckOffsetFromCenterY + zone.y + labelHeight + yLift,
          mod.z + zone.z
        );
        proj.project(camera);

        if (proj.z > 1) continue;
        const sx = ((proj.x + 1) / 2) * w;
        const sy = ((-proj.y + 1) / 2) * h;

        const cat = ZONE_CATALOG[zone.type];

        next.push({
          zoneId: zone.id,
          name: cat.shortLabel,
          subLabel: '',
          color: cat.color,
          status: isCrit ? 'crit' : isWarn ? 'warn' : 'ok',
          x: Math.round(sx),
          y: Math.round(sy),
          visible: sx > 28 && sx < w - 28 && sy > 44 && sy < h - 24,
        });
      }
      setLabels(next);
    }

    const clampInsideCamera = () => {
      if (!propsRef.current.insideMode) return;
      const d = propsRef.current.design;
      if (d.modules.length === 0) return;

      // Preserve the current look offset so boundary clamping never twists OrbitControls
      const lookOffset = _walkLook.copy(controls.target).sub(camera.position);

      // Compute combined multi-module workspace bounds so users can pass freely through
      // internal partitions, bulkheads, and across connected modules/compartments.
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;

      for (const m of d.modules) {
        const envBox = getModuleUsableEnvelope(m);
        const modX = moduleOffsets.get(m.id)?.currX ?? m.x;
        const deckY = m.y + envBox.deckOffsetFromCenterY;
        const pad = 0.7;
        minX = Math.min(minX, modX - m.length / 2 - pad);
        maxX = Math.max(maxX, modX + m.length / 2 + pad);
        minZ = Math.min(minZ, m.z - m.width / 2 - pad);
        maxZ = Math.max(maxZ, m.z + m.width / 2 + pad);
        minY = Math.min(minY, deckY + 0.18);
        maxY = Math.max(maxY, deckY + Math.max(2.0, envBox.maxHeight + 0.75));
      }

      camera.position.x = THREE.MathUtils.clamp(camera.position.x, minX, maxX);
      camera.position.y = THREE.MathUtils.clamp(camera.position.y, minY, maxY);
      camera.position.z = THREE.MathUtils.clamp(camera.position.z, minZ, maxZ);
      controls.target.copy(camera.position).add(lookOffset);
    };

    const pressedMoveKeys = new Set<string>();
    const walkVelocity = new THREE.Vector3();
    const clock = new THREE.Clock();

    function requestRender() {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        const dt = Math.min(0.05, clock.getDelta() || 0.016);

        let walking = false;
        if (propsRef.current.insideMode && !compact) {
          _walkMove.set(0, 0, 0);
          camera.getWorldDirection(_walkFwd);
          _walkFwd.y = 0;
          if (_walkFwd.lengthSq() > 1e-6) {
            _walkFwd.normalize();
          } else {
            _walkFwd.set(0, 0, -1);
          }
          _walkRight.crossVectors(_walkFwd, _worldUp).normalize();

          if (pressedMoveKeys.has('KeyW')) _walkMove.add(_walkFwd);
          if (pressedMoveKeys.has('KeyS')) _walkMove.sub(_walkFwd);
          if (pressedMoveKeys.has('KeyD')) _walkMove.add(_walkRight);
          if (pressedMoveKeys.has('KeyA')) _walkMove.sub(_walkRight);
          if (_walkMove.lengthSq() > 1e-6) {
            _walkMove.normalize().multiplyScalar(3.2);
          }

          let vert = 0;
          if (pressedMoveKeys.has('Space')) vert += 1;
          if (pressedMoveKeys.has('ShiftLeft') || pressedMoveKeys.has('ShiftRight')) vert -= 1;
          _walkMove.y = vert * 2.4;

          const blend = 1 - Math.exp(-14 * dt);
          walkVelocity.lerp(_walkMove, blend);
          if (walkVelocity.lengthSq() > 0.00008) {
            camera.position.addScaledVector(walkVelocity, dt);
            controls.target.addScaledVector(walkVelocity, dt);
            walking = true;
          } else if (pressedMoveKeys.size === 0) {
            walkVelocity.set(0, 0, 0);
          }
        } else {
          if (pressedMoveKeys.size > 0) pressedMoveKeys.clear();
          if (walkVelocity.lengthSq() > 0) walkVelocity.set(0, 0, 0);
        }

        let animatingOffsets = false;
        moduleOffsets.forEach((entry) => {
          if (Math.abs(entry.currX - entry.targetX) > 0.01) {
            entry.currX = THREE.MathUtils.damp(entry.currX, entry.targetX, 8, dt);
            entry.group.position.x = entry.currX;
            animatingOffsets = true;
          } else {
            entry.currX = entry.targetX;
            entry.group.position.x = entry.targetX;
          }
        });

        controls.update();
        clampInsideCamera();
        renderer.autoClear = true;
        renderer.setRenderTarget(null);
        renderer.render(scene, camera);
        updateProjectedLabels(Boolean(activeDrag));

        const done = () => {
          renderBusy = false;
          if (renderDirty || animatingOffsets || walking || pressedMoveKeys.size > 0) {
            requestRender();
          }
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    controls.addEventListener('change', requestRender);

    // Raycaster for frontmost-only click selection & hull-clamped dragging
    const raycaster = new THREE.Raycaster();
    raycaster.params.Line.threshold = 0.04;
    const pointer = new THREE.Vector2();
    let downPos = { x: 0, y: 0 };
    let rightDownPos = { x: 0, y: 0 };
    let activeDrag: {
      zone: ZoneSpec;
      mod: ModuleSpec;
      deckPlane: THREE.Plane;
      offsetVec: THREE.Vector3;
      origPos: { moduleId: string; x: number; y: number; z: number };
      origDeckY: number;
      lastTried: { moduleId: string; x: number; z: number };
      isDropValid: boolean;
      moved: boolean;
      lastFeedbackKey: string;
    } | null = null;

    const updatePointer = (e: MouseEvent | PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const pickFrontmostTarget = (): {
      zoneId?: string;
      hatchId?: string;
      moduleId?: string;
    } | null => {
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(habitatRoot.children, true);
      for (const hit of hits) {
        if ((hit.object as THREE.Line).isLine || hit.object.userData?.ignoreRaycast) {
          continue;
        }
        let obj: THREE.Object3D | null = hit.object;
        let zoneId: string | undefined;
        let hatchId: string | undefined;
        let moduleId: string | undefined;
        while (obj && obj !== habitatRoot) {
          if (!hatchId && obj.userData?.hatchId) hatchId = obj.userData.hatchId;
          if (!zoneId && obj.userData?.zoneId) zoneId = obj.userData.zoneId;
          if (!moduleId && obj.userData?.moduleId) moduleId = obj.userData.moduleId;
          obj = obj.parent;
        }
        // Always stop at the closest opaque hit directly under the cursor
        if (hatchId || zoneId || moduleId) {
          return { hatchId, zoneId, moduleId };
        }
        return null;
      }
      return null;
    };

    const clampDragCoordsToModule = (
      zone: ZoneSpec,
      mod: ModuleSpec,
      rawX: number,
      rawZ: number,
      snapFn: (v: number) => number
    ): { x: number; z: number } => {
      const { effLength, effWidth } = getEffectiveDimensions(zone);
      const envBox = getModuleUsableEnvelope(mod);
      const maxOffX = Math.max(0, envBox.halfLength - effLength / 2 - 0.02);
      const maxOffZ = Math.max(0, envBox.halfWidth - effWidth / 2 - 0.02);

      let cx = THREE.MathUtils.clamp(snapFn(rawX), -maxOffX, maxOffX);
      let cz = THREE.MathUtils.clamp(snapFn(rawZ), -maxOffZ, maxOffZ);
      cx = THREE.MathUtils.clamp(cx, -maxOffX, maxOffX);
      cz = THREE.MathUtils.clamp(cz, -maxOffZ, maxOffZ);

      if (mod.shape === 'spherical') {
        const r = Math.min(mod.length, mod.width, mod.height) / 2;
        const yMid = envBox.deckOffsetFromCenterY + zone.y + zone.height * 0.5;
        const maxAllowedR = Math.max(0.2, Math.sqrt(Math.max(0.2, r * r - yMid * yMid)) - 0.02);
        const cornerMax = Math.hypot(Math.abs(cx) + effLength / 2, Math.abs(cz) + effWidth / 2);
        if (cornerMax > maxAllowedR && Math.hypot(cx, cz) > 0.001) {
          let lo = 0;
          let hi = 1;
          for (let k = 0; k < 12; k++) {
            const mid = (lo + hi) / 2;
            const tx = Math.abs(cx * mid) + effLength / 2;
            const tz = Math.abs(cz * mid) + effWidth / 2;
            if (Math.hypot(tx, tz) <= maxAllowedR) lo = mid;
            else hi = mid;
          }
          cx = Number((cx * lo).toFixed(2));
          cz = Number((cz * lo).toFixed(2));
        }
      }
      return { x: cx, z: cz };
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button === 2) {
        rightDownPos = { x: e.clientX, y: e.clientY };
        return;
      }
      if (e.button !== 0) return;

      downPos = { x: e.clientX, y: e.clientY };
      updatePointer(e);

      const canDragZones = propsRef.current.isEditMode && propsRef.current.toolMode === 'move';
      if (!canDragZones) return;

      const picked = pickFrontmostTarget();
      if (!picked?.zoneId) return;

      const d = propsRef.current.design;
      const zone = d.zones.find((item) => item.id === picked.zoneId);
      const mod = d.modules.find((m) => m.id === zone?.moduleId);
      if (!zone || !mod || zone.locked) return;

      const envBox = getModuleUsableEnvelope(mod);
      const deckY = mod.y + envBox.deckOffsetFromCenterY;
      const deckPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -deckY);
      const intersectPt = new THREE.Vector3();
      if (raycaster.ray.intersectPlane(deckPlane, intersectPt)) {
        const modEntry = moduleOffsets.get(mod.id);
        const modX = modEntry ? modEntry.currX : mod.x;
        const zoneWorldX = modX + zone.x;
        const zoneWorldZ = mod.z + zone.z;
        activeDrag = {
          zone: { ...zone },
          mod: { ...mod },
          deckPlane,
          offsetVec: new THREE.Vector3(
            zoneWorldX - intersectPt.x,
            0,
            zoneWorldZ - intersectPt.z
          ),
          origPos: { moduleId: zone.moduleId, x: zone.x, y: zone.y, z: zone.z },
          origDeckY: envBox.deckOffsetFromCenterY,
          lastTried: { moduleId: zone.moduleId, x: zone.x, z: zone.z },
          isDropValid: true,
          moved: false,
          lastFeedbackKey: '',
        };
        controls.enabled = false;
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!activeDrag) return;
      updatePointer(e);
      raycaster.setFromCamera(pointer, camera);
      const hitPt = new THREE.Vector3();
      if (!raycaster.ray.intersectPlane(activeDrag.deckPlane, hitPt)) return;
      if (
        Math.abs(hitPt.x - activeDrag.mod.x) > 30 ||
        Math.abs(hitPt.z - activeDrag.mod.z) > 30
      ) {
        return;
      }

      activeDrag.moved = true;
      const worldX = hitPt.x + activeDrag.offsetVec.x;
      const worldZ = hitPt.z + activeDrag.offsetVec.z;

      const d = propsRef.current.design;
      let targetMod = activeDrag.mod;
      for (const m of d.modules) {
        const modEntry = moduleOffsets.get(m.id);
        const mx = modEntry ? modEntry.currX : m.x;
        if (
          worldX >= mx - m.length / 2 &&
          worldX <= mx + m.length / 2 &&
          worldZ >= m.z - m.width / 2 &&
          worldZ <= m.z + m.width / 2
        ) {
          targetMod = m;
          break;
        }
      }

      const modEntry = moduleOffsets.get(targetMod.id);
      const targetModX = modEntry ? modEntry.currX : targetMod.x;
      const snap = (v: number) =>
        propsRef.current.gridSnap ? Math.round(v * 4) / 4 : Number(v.toFixed(2));
      const clamped = clampDragCoordsToModule(
        activeDrag.zone,
        targetMod,
        worldX - targetModX,
        worldZ - targetMod.z,
        snap
      );
      const nextX = clamped.x;
      const nextZ = clamped.z;

      const candidate: ZoneSpec = {
        ...activeDrag.zone,
        moduleId: targetMod.id,
        x: nextX,
        z: nextZ,
      };

      const inside = isZoneInsideModule(candidate, targetMod);
      let status: 'valid' | 'invalid' = 'valid';
      let message = 'Clear spot — release to place';

      if (!inside.valid) {
        status = 'invalid';
        message = `${inside.reason ?? 'Outside module hull'} — release to snap back`;
      } else {
        const cb = getZoneLocalBounds3D(candidate);
        for (const other of d.zones) {
          if (other.id === candidate.id || other.moduleId !== targetMod.id) continue;
          if (boxesOverlap3D(cb, getZoneLocalBounds3D(other))) {
            status = 'invalid';
            message = `Overlaps ${other.name} — release to return, keep dragging to empty spot`;
            break;
          }
        }
        if (status === 'valid') {
          const testD: HabitatDesign = {
            ...d,
            zones: d.zones.map((z) => (z.id === candidate.id ? candidate : z)),
          };
          const egress = evaluateEgressRoutes(testD);
          if (egress.obstructions.some((o) => o.obstructingZoneIds.includes(candidate.id))) {
            message = 'Placed (Warning: near hatch doorway clearance)';
          }
        }
      }

      // Translate the Three.js zone group directly without triggering a scene rebuild
      const targetEnv = getModuleUsableEnvelope(targetMod);
      const liftY = status === 'invalid' ? 0.08 : 0.02;
      const zGroup = zoneGroups.get(activeDrag.zone.id);
      if (zGroup && modEntry?.group) {
        if (zGroup.parent !== modEntry.group) {
          modEntry.group.add(zGroup);
        }
        zGroup.position.set(
          nextX,
          targetEnv.deckOffsetFromCenterY + activeDrag.zone.y + liftY,
          nextZ
        );
      }

      const { effLength, effWidth, effHeight } = getEffectiveDimensions(activeDrag.zone);
      dragOutline.visible = true;
      dragOutline.scale.set(effLength + 0.06, effHeight + 0.04, effWidth + 0.06);
      dragOutline.position.set(
        targetModX + nextX,
        targetMod.y + targetEnv.deckOffsetFromCenterY + activeDrag.zone.y + (effHeight + 0.04) / 2 + liftY,
        targetMod.z + nextZ
      );
      const isLightNow = propsRef.current.theme === 'light';
      (dragOutline.material as THREE.LineBasicMaterial).color.setHex(
        status === 'valid'
          ? isLightNow
            ? 0x10b981
            : 0x36b58a
          : isLightNow
          ? 0xdc2626
          : 0xdc6262
      );

      activeDrag.lastTried = { moduleId: targetMod.id, x: nextX, z: nextZ };
      activeDrag.isDropValid = status === 'valid';
      const feedbackKey = `${status}:${message}`;
      if (activeDrag.lastFeedbackKey !== feedbackKey) {
        activeDrag.lastFeedbackKey = feedbackKey;
        setDragFeedback({ status, message });
      }
      requestRender();
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.button === 2) return;
      if (activeDrag) {
        const wasMoved = activeDrag.moved;
        const dropIsValid = activeDrag.isDropValid;
        const dropPos = activeDrag.lastTried;
        const origPos = activeDrag.origPos;
        const origDeckY = activeDrag.origDeckY;
        const zoneId = activeDrag.zone.id;

        dragOutline.visible = false;
        activeDrag = null;
        controls.enabled = true;
        setDragFeedback(null);

        if (wasMoved) {
          if (dropIsValid) {
            propsRef.current.onUpdateZone(zoneId, dropPos, true);
          } else {
            // Snap smoothly back in-place with zero scene teardown
            const zGroup = zoneGroups.get(zoneId);
            const origEntry = moduleOffsets.get(origPos.moduleId);
            if (zGroup && origEntry?.group) {
              if (zGroup.parent !== origEntry.group) {
                origEntry.group.add(zGroup);
              }
              zGroup.position.set(origPos.x, origDeckY + origPos.y, origPos.z);
            }
            requestRender();
          }
          propsRef.current.onSelectZone(zoneId);
          return;
        }
      }

      const dist = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
      if (dist > 6) return;

      updatePointer(e);
      const picked = pickFrontmostTarget();
      if (!picked) {
        propsRef.current.onSelectModule(null);
        return;
      }
      if (picked.hatchId) {
        propsRef.current.onSelectHatch(picked.hatchId);
      } else if (picked.zoneId) {
        propsRef.current.onSelectZone(picked.zoneId);
      } else if (picked.moduleId) {
        propsRef.current.onSelectModule(picked.moduleId);
      }
    };

    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      if (!propsRef.current.onRequestContextMenu) return;
      const dist = Math.hypot(e.clientX - rightDownPos.x, e.clientY - rightDownPos.y);
      if (dist > 6) return;

      updatePointer(e);
      const picked = pickFrontmostTarget();
      const zoneId = picked?.zoneId;
      const moduleId = picked?.moduleId;

      const d = propsRef.current.design;
      if (zoneId) {
        propsRef.current.onSelectZone(zoneId);
      } else if (moduleId) {
        propsRef.current.onSelectModule(moduleId);
      }

      const targetMod =
        d.modules.find((m) => m.id === (moduleId ?? propsRef.current.selectedModuleId)) ??
        d.modules[0];
      let worldCoords: { x: number; z: number } | undefined;
      if (targetMod) {
        const envBox = getModuleUsableEnvelope(targetMod);
        const plane = new THREE.Plane(
          new THREE.Vector3(0, 1, 0),
          -(targetMod.y + envBox.deckOffsetFromCenterY)
        );
        const pt = new THREE.Vector3();
        if (raycaster.ray.intersectPlane(plane, pt)) {
          worldCoords = {
            x: Number(
              Math.max(-envBox.halfLength + 0.8, Math.min(envBox.halfLength - 0.8, pt.x - targetMod.x)).toFixed(2)
            ),
            z: Number(
              Math.max(-envBox.halfWidth + 0.6, Math.min(envBox.halfWidth - 0.6, pt.z - targetMod.z)).toFixed(2)
            ),
          };
        }
      }

      propsRef.current.onRequestContextMenu({
        x: e.clientX,
        y: e.clientY,
        zoneId,
        moduleId: moduleId ?? targetMod?.id,
        worldCoords,
      });
    };

    const isMoveKey = (code: string) =>
      code === 'KeyW' ||
      code === 'KeyS' ||
      code === 'KeyA' ||
      code === 'KeyD' ||
      code === 'Space' ||
      code === 'ShiftLeft' ||
      code === 'ShiftRight';

    const onWalkKeyDown = (e: KeyboardEvent) => {
      if (!propsRef.current.insideMode || compact) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (!isMoveKey(e.code)) return;
      e.preventDefault();
      if (!pressedMoveKeys.has(e.code)) {
        pressedMoveKeys.add(e.code);
        requestRender();
      }
    };

    const onWalkKeyUp = (e: KeyboardEvent) => {
      if (pressedMoveKeys.delete(e.code) && walkVelocity.lengthSq() > 0.0001) {
        requestRender();
      }
    };

    const onWalkBlur = () => {
      pressedMoveKeys.clear();
      walkVelocity.set(0, 0, 0);
    };

    const onContextLost = (e: Event) => e.preventDefault();
    const onContextRestored = () => requestRender();

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('keydown', onWalkKeyDown, { capture: true });
    window.addEventListener('keyup', onWalkKeyUp);
    window.addEventListener('blur', onWalkBlur);
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    let lastObsW = container.clientWidth || 0;
    let lastObsH = container.clientHeight || 0;
    const resizeObs = new ResizeObserver(() => {
      if (!container || disposed) return;
      const w = container.clientWidth || 960;
      const h = container.clientHeight || 600;
      if (w === lastObsW && h === lastObsH) return;
      lastObsW = w;
      lastObsH = h;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
      controls.update();
      renderer.autoClear = true;
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
      updateProjectedLabels(Boolean(activeDrag));
    });
    resizeObs.observe(container);

    sceneCtxRef.current = {
      scene,
      camera,
      controls,
      habitatRoot,
      envRoot,
      gridGroup,
      hemiLight: hemi,
      keyLight,
      rimLight,
      moduleLight,
      requestRender,
      moduleOffsets,
      zoneGroups,
      dragOutline,
      textures,
    };

    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObs.disconnect();
      controls.removeEventListener('change', requestRender);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('keydown', onWalkKeyDown, { capture: true });
      window.removeEventListener('keyup', onWalkKeyUp);
      window.removeEventListener('blur', onWalkBlur);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      controls.dispose();
      envTarget.dispose();
      disposeSceneTexturePack(textures);
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      sceneCtxRef.current = null;
    };
  }, []);

  useEffect(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;
    const { camera, controls, requestRender } = ctx;
    const d = propsRef.current.design;
    const env = d.mission.environment;

    if (insideMode) {
      const targetMod =
        d.modules.find((m) => m.id === propsRef.current.selectedModuleId) ?? d.modules[0];
      if (!targetMod) return;
      const envBox = getModuleUsableEnvelope(targetMod);
      const deckY = targetMod.y + envBox.deckOffsetFromCenterY;
      camera.fov = 58;
      camera.updateProjectionMatrix();
      controls.minDistance = 0.25;
      controls.maxDistance = 2.8;
      controls.minPolarAngle = 0.15;
      controls.maxPolarAngle = Math.PI * 0.85;
      camera.position.set(
        targetMod.x - Math.min(envBox.halfLength * 0.45, 2.0),
        deckY + 1.42,
        targetMod.z + Math.min(0.55, envBox.halfWidth * 0.3)
      );
      controls.target.set(targetMod.x + 0.25, deckY + 1.05, targetMod.z - 0.05);
      controls.update();
      requestRender();
    } else if (cameraResetNonce > 0 || camera.fov !== 40) {
      camera.fov = 40;
      camera.updateProjectionMatrix();
      controls.minDistance = 3.2;
      controls.maxDistance = 48;
      if (env === 'orbit') {
        controls.minPolarAngle = 0;
        controls.maxPolarAngle = Math.PI;
      } else {
        controls.minPolarAngle = 0.12;
        controls.maxPolarAngle = Math.PI * 0.465;
      }
      camera.position.set(1.8, 8.6, 19.8);
      controls.target.set(0, 0.3, 0);
      controls.update();
      requestRender();
    }
  }, [insideMode, cameraResetNonce]);

  useEffect(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;
    ctx.controls.mouseButtons = {
      LEFT: toolMode === 'hand' ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.PAN,
    };
    ctx.controls.update();
  }, [isEditMode, toolMode]);

  useEffect(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;
    const { gridGroup, requestRender } = ctx;
    const isLight = theme === 'light';

    gridGroup.traverse((child) => {
      if ((child as THREE.LineSegments).isLineSegments) {
        const line = child as THREE.LineSegments;
        line.geometry?.dispose();
        if (Array.isArray(line.material)) line.material.forEach((m) => m.dispose());
        else line.material?.dispose();
      }
    });
    gridGroup.clear();

    const gridHelper = new THREE.GridHelper(
      56,
      56,
      isLight ? 0x2b82d9 : 0x2f5a91,
      isLight ? 0xc2d5e8 : 0x15253d
    );
    gridHelper.position.y = -3.05;
    gridHelper.renderOrder = -1;
    gridHelper.userData = { ignoreRaycast: true };
    const mats = Array.isArray(gridHelper.material)
      ? gridHelper.material
      : [gridHelper.material];
    for (const mat of mats) {
      mat.transparent = true;
      mat.opacity = isLight ? 0.55 : 0.62;
      mat.depthWrite = false;
    }
    gridGroup.add(gridHelper);
    gridGroup.visible = showGrid;
    requestRender();
  }, [showGrid, theme]);

  useEffect(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;
    const {
      scene,
      controls,
      envRoot,
      habitatRoot,
      hemiLight,
      keyLight,
      rimLight,
      moduleLight,
      moduleOffsets,
      zoneGroups,
      dragOutline,
      textures,
      requestRender,
    } = ctx;

    const disposeGroup = (grp: THREE.Group) => {
      grp.traverse((child) => {
        if ((child as THREE.Mesh).isMesh || (child as THREE.LineSegments).isLineSegments) {
          const mesh = child as THREE.Mesh;
          mesh.geometry?.dispose();
          if (Array.isArray(mesh.material)) mesh.material.forEach((m) => m.dispose());
          else mesh.material?.dispose();
        } else if ((child as THREE.Sprite).isSprite) {
          (child as THREE.Sprite).material?.dispose();
        }
      });
      grp.clear();
    };

    disposeGroup(envRoot);
    disposeGroup(habitatRoot);
    moduleOffsets.clear();
    zoneGroups.clear();
    dragOutline.visible = false;

    const activeMod = design.modules.find((m) => m.id === selectedModuleId) ?? design.modules[0];
    if (activeMod) {
      const modEnv = getModuleUsableEnvelope(activeMod);
      moduleLight.position.set(
        activeMod.x,
        activeMod.y + modEnv.deckOffsetFromCenterY + 1.85,
        activeMod.z + 0.35
      );
    }

    const env = design.mission.environment;
    if (env === 'orbit') {
      scene.fog = null;
      scene.environmentIntensity = 0.92;
      hemiLight.color.setHex(0xdce6f5);
      hemiLight.groundColor.setHex(0x0b111e);
      hemiLight.intensity = compact ? 0.92 : 0.62;
      keyLight.color.setHex(0xfff7ed);
      keyLight.intensity = 2.45;
      keyLight.position.set(16, 20, 18);
      rimLight.color.setHex(0x93c5fd);
      rimLight.intensity = 1.15;
      rimLight.position.set(-16, 10, -14);
      controls.minPolarAngle = propsRef.current.insideMode ? 0.2 : 0;
      controls.maxPolarAngle = propsRef.current.insideMode ? Math.PI * 0.82 : Math.PI;
      buildOrbitalBackdropScene(envRoot, textures);
    } else if (env === 'mars') {
      scene.fog = new THREE.FogExp2(0x472d21, 0.0045);
      scene.environmentIntensity = 0.76;
      hemiLight.color.setHex(0xb89c84);
      hemiLight.groundColor.setHex(0x2a160e);
      hemiLight.intensity = compact ? 0.7 : 0.48;
      keyLight.color.setHex(0xffe6ca);
      keyLight.intensity = 2.05;
      keyLight.position.set(-22, 13, -36);
      rimLight.color.setHex(0xc98a5b);
      rimLight.intensity = 0.56;
      rimLight.position.set(18, 10, 16);
      controls.minPolarAngle = 0.12;
      controls.maxPolarAngle = propsRef.current.insideMode ? Math.PI * 0.85 : Math.PI * 0.465;
      buildSurfaceEnvironment(envRoot, env, textures);
    } else {
      scene.fog = null;
      scene.environmentIntensity = 0.72;
      hemiLight.color.setHex(0x94a3b8);
      hemiLight.groundColor.setHex(0x04060a);
      hemiLight.intensity = compact ? 0.58 : 0.36;
      keyLight.color.setHex(0xf8fafc);
      keyLight.intensity = 1.95;
      keyLight.position.set(-28, 13, -24);
      rimLight.color.setHex(0x93c5fd);
      rimLight.intensity = 0.52;
      rimLight.position.set(-18, 18, -32);
      controls.minPolarAngle = 0.12;
      controls.maxPolarAngle = propsRef.current.insideMode ? Math.PI * 0.85 : Math.PI * 0.465;
      buildSurfaceEnvironment(envRoot, env, textures);
    }
    controls.update();

    const criticalZoneIds = new Set<string>([
      ...score.overlappingZoneIds,
      ...score.outOfBoundsZoneIds,
    ]);
    const warningZoneIds = new Set<string>();
    for (const issue of score.issues) {
      for (const id of issue.affectedIds) {
        if (issue.severity === 'critical') criticalZoneIds.add(id);
        else warningZoneIds.add(id);
      }
    }
    const blockedHatchSet = new Set(score.blockedHatchIds);

    textures.hullTex.repeat.set(4, 3);
    textures.hullNormalTex.repeat.set(4, 3);
    textures.hullRoughnessTex.repeat.set(4, 3);
    textures.linerTex.repeat.set(6, 4);
    textures.linerNormalTex.repeat.set(6, 4);

    const hullOuterMat = new THREE.MeshPhysicalMaterial({
      map: textures.hullTex,
      normalMap: textures.hullNormalTex,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: textures.hullRoughnessTex,
      color: 0xffffff,
      roughness: 0.36,
      metalness: 0.9,
      anisotropy: 0.78,
      clearcoat: 0.16,
      clearcoatRoughness: 0.24,
      envMapIntensity: 1.35,
    });
    const hullCutMat = new THREE.MeshPhysicalMaterial({
      map: textures.hullTex,
      normalMap: textures.hullNormalTex,
      normalScale: new THREE.Vector2(0.92, 0.92),
      roughnessMap: textures.hullRoughnessTex,
      color: 0xffffff,
      roughness: 0.38,
      metalness: 0.88,
      anisotropy: 0.78,
      clearcoat: 0.14,
      clearcoatRoughness: 0.26,
      envMapIntensity: 1.32,
      side: THREE.DoubleSide,
    });
    const innerLinerMat = new THREE.MeshStandardMaterial({
      map: textures.linerTex,
      normalMap: textures.linerNormalTex,
      normalScale: new THREE.Vector2(0.75, 0.75),
      color: 0xf8fafc,
      emissive: 0x1e293b,
      emissiveIntensity: 0.12,
      roughness: 0.72,
      metalness: 0.04,
      side: THREE.BackSide,
    });
    const ringMat = new THREE.MeshPhysicalMaterial({
      color: 0x3b4758,
      roughness: 0.26,
      metalness: 0.92,
      anisotropy: 0.6,
      envMapIntensity: 1.25,
    });
    const titaniumTrimMat = new THREE.MeshPhysicalMaterial({
      color: 0xc2cedc,
      roughness: 0.2,
      metalness: 0.94,
      anisotropy: 0.72,
      envMapIntensity: 1.35,
    });
    const kaptonGoldMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: textures.goldFoilTex,
      bumpMap: textures.goldFoilBumpTex,
      bumpScale: 0.036,
      roughness: 0.18,
      metalness: 0.96,
      envMapIntensity: 1.45,
    });
    const brassAnodizedMat = new THREE.MeshPhysicalMaterial({
      color: 0xdca83e,
      roughness: 0.22,
      metalness: 0.94,
      anisotropy: 0.55,
      envMapIntensity: 1.35,
    });
    const ledStripMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0xfef3c7,
      emissiveIntensity: 0.85,
      roughness: 0.2,
    });

    design.modules.forEach((mod: ModuleSpec, modIdx: number) => {
      const modGroup = new THREE.Group();
      modGroup.userData = { moduleId: mod.id };

      const explodeShift =
        view3DStyle === 'exploded' ? (modIdx - (design.modules.length - 1) / 2) * 3.4 : 0;
      modGroup.position.set(mod.x, mod.y, mod.z);
      moduleOffsets.set(mod.id, {
        targetX: mod.x + explodeShift,
        currX: mod.x,
        group: modGroup,
      });

      const envBox = getModuleUsableEnvelope(mod);
      const isSelectedMod = selectedModuleId === mod.id && !selectedZoneId;
      const isDamaged = Boolean(mod.damaged || mod.isolated);

      const shellTintMat = isDamaged
        ? new THREE.MeshStandardMaterial({
            color: 0xdc6262,
            emissive: 0x7f1d1d,
            emissiveIntensity: 0.55,
            roughness: 0.45,
            metalness: 0.5,
            side: THREE.DoubleSide,
          })
        : hullCutMat;

      const modZones = design.zones.filter((z) => z.moduleId === mod.id);

      if (mod.shape === 'cylindrical') {
        const radius = Math.min(mod.width, mod.height) / 2;
        const isCutaway = view3DStyle !== 'exterior';
        const thetaStart = Math.PI * 0.37;
        const thetaBottom =
          Math.PI * 2 -
          Math.asin(Math.min(0.92, Math.abs(envBox.deckOffsetFromCenterY) / Math.max(0.1, radius)));
        const thetaLength = thetaBottom - thetaStart;

        const defaultCutStartFrac = modIdx === 0 ? -0.41 : -0.38;
        const defaultCutEndFrac = modIdx === 0 ? 0.34 : 0.41;
        let cutStartX = -mod.length / 2;
        let cutEndX = mod.length / 2;
        if (isCutaway) {
          if (modZones.length > 0) {
            let minZX = Infinity;
            let maxZX = -Infinity;
            for (const z of modZones) {
              const zb = getZoneLocalBounds3D(z);
              if (zb.minX < minZX) minZX = zb.minX;
              if (zb.maxX > maxZX) maxZX = zb.maxX;
            }
            cutStartX = Math.max(-mod.length / 2, Math.min(mod.length * defaultCutStartFrac, minZX - 0.14));
            cutEndX = Math.min(mod.length / 2, Math.max(mod.length * defaultCutEndFrac, maxZX + 0.14));
          } else {
            cutStartX = mod.length * defaultCutStartFrac;
            cutEndX = mod.length * defaultCutEndFrac;
          }
        }

        const leftCollarLen = isCutaway ? Math.max(0, cutStartX - -mod.length / 2) : 0;
        const rightCollarLen = isCutaway ? Math.max(0, mod.length / 2 - cutEndX) : 0;
        const cutLen = isCutaway ? Math.max(0.4, cutEndX - cutStartX) : mod.length;
        const cutMidX = isCutaway ? (cutStartX + cutEndX) / 2 : 0;
        const linerR = radius - 0.095;

        // Closed 360° open-ended metallic hull collars + inner quilted liner at left & right ends
        if (isCutaway && leftCollarLen > 0.12) {
          const leftCollarGeo = new THREE.CylinderGeometry(radius, radius, leftCollarLen, 52, 1, true);
          leftCollarGeo.rotateZ(Math.PI / 2);
          const leftCollar = new THREE.Mesh(
            leftCollarGeo,
            isDamaged ? shellTintMat : hullOuterMat
          );
          leftCollar.position.x = -mod.length / 2 + leftCollarLen / 2;
          leftCollar.castShadow = true;
          leftCollar.receiveShadow = true;
          leftCollar.userData = { moduleId: mod.id };
          modGroup.add(leftCollar);

          const leftCollarLinerGeo = new THREE.CylinderGeometry(linerR, linerR, leftCollarLen, 48, 1, true);
          leftCollarLinerGeo.rotateZ(Math.PI / 2);
          const leftCollarLiner = new THREE.Mesh(
            leftCollarLinerGeo,
            isDamaged ? shellTintMat : innerLinerMat
          );
          leftCollarLiner.position.x = leftCollar.position.x;
          modGroup.add(leftCollarLiner);
        }
        if (isCutaway && rightCollarLen > 0.12) {
          const rightCollarGeo = new THREE.CylinderGeometry(radius, radius, rightCollarLen, 52, 1, true);
          rightCollarGeo.rotateZ(Math.PI / 2);
          const rightCollar = new THREE.Mesh(
            rightCollarGeo,
            isDamaged ? shellTintMat : hullOuterMat
          );
          rightCollar.position.x = mod.length / 2 - rightCollarLen / 2;
          rightCollar.castShadow = true;
          rightCollar.receiveShadow = true;
          rightCollar.userData = { moduleId: mod.id };
          modGroup.add(rightCollar);

          const rightCollarLinerGeo = new THREE.CylinderGeometry(linerR, linerR, rightCollarLen, 48, 1, true);
          rightCollarLinerGeo.rotateZ(Math.PI / 2);
          const rightCollarLiner = new THREE.Mesh(
            rightCollarLinerGeo,
            isDamaged ? shellTintMat : innerLinerMat
          );
          rightCollarLiner.position.x = rightCollar.position.x;
          modGroup.add(rightCollarLiner);
        }

        const cylGeo = new THREE.CylinderGeometry(
          radius,
          radius,
          cutLen,
          52,
          1,
          isCutaway,
          isCutaway ? thetaStart : 0,
          isCutaway ? thetaLength : Math.PI * 2
        );
        cylGeo.rotateZ(Math.PI / 2);
        const cylMesh = new THREE.Mesh(cylGeo, isCutaway ? shellTintMat : hullOuterMat);
        cylMesh.position.x = cutMidX;
        cylMesh.castShadow = true;
        cylMesh.receiveShadow = true;
        cylMesh.userData = { moduleId: mod.id };
        modGroup.add(cylMesh);

        // Quilted interior acoustic liner + thick machined steel cutaway perimeter frame
        if (isCutaway) {
          const linerGeo = new THREE.CylinderGeometry(
            linerR,
            linerR,
            cutLen,
            48,
            1,
            true,
            thetaStart + 0.012,
            thetaLength - 0.024
          );
          linerGeo.rotateZ(Math.PI / 2);
          const linerMesh = new THREE.Mesh(
            linerGeo,
            isDamaged ? shellTintMat : innerLinerMat
          );
          linerMesh.position.x = cutMidX;
          modGroup.add(linerMesh);

          // Upper & lower longitudinal machined steel cutaway edge rim bars sealing the wall thickness
          for (const edgeTheta of [thetaStart, thetaBottom]) {
            const rimR = radius - 0.048;
            const edgeRim = new THREE.Mesh(
              new THREE.BoxGeometry(cutLen + 0.04, 0.065, 0.125),
              titaniumTrimMat
            );
            edgeRim.position.set(cutMidX, rimR * Math.sin(edgeTheta), rimR * Math.cos(edgeTheta));
            edgeRim.rotation.x = -edgeTheta;
            modGroup.add(edgeRim);
          }

          // Vertical curved cutaway jamb faces closing wall cavity at left & right of cutaway opening
          const jambMat = new THREE.MeshPhysicalMaterial({
            color: 0x9aa9bc,
            roughness: 0.25,
            metalness: 0.9,
            side: THREE.DoubleSide,
          });
          for (const jambX of [cutStartX, cutEndX]) {
            const jambFaceGeo = new THREE.RingGeometry(linerR, radius + 0.008, 48, 1, thetaStart, thetaLength);
            jambFaceGeo.rotateY(-Math.PI / 2);
            const jambFace = new THREE.Mesh(jambFaceGeo, jambMat);
            jambFace.position.x = jambX;
            modGroup.add(jambFace);

            const jambArchGeo = new THREE.TorusGeometry(radius + 0.018, 0.046, 12, 48);
            jambArchGeo.rotateY(Math.PI / 2);
            const jambArch = new THREE.Mesh(jambArchGeo, titaniumTrimMat);
            jambArch.position.x = jambX;
            modGroup.add(jambArch);
          }
        }

        // Exterior structural hull frame rings + interior machined steel arch ribs
        const ringCount = Math.max(5, Math.floor(mod.length / 1.75));
        for (let r = 0; r <= ringCount; r++) {
          const rx = -mod.length / 2 + (r / ringCount) * mod.length;
          const inCutBay = isCutaway && rx > cutStartX + 0.18 && rx < cutEndX - 0.18;
          const isEndRing = r === 0 || r === ringCount;
          const outerRingGeo = new THREE.TorusGeometry(
            radius + 0.028,
            isEndRing ? 0.066 : 0.04,
            12,
            48,
            inCutBay ? thetaLength : Math.PI * 2
          );
          outerRingGeo.rotateY(-Math.PI / 2);
          if (inCutBay) outerRingGeo.rotateX(-thetaStart);
          const outerRing = new THREE.Mesh(
            outerRingGeo,
            isEndRing ? titaniumTrimMat : ringMat
          );
          outerRing.position.x = rx;
          modGroup.add(outerRing);

          if (inCutBay) {
            const innerArchGeo = new THREE.TorusGeometry(
              radius - 0.085,
              0.046,
              10,
              44,
              thetaLength - 0.02
            );
            innerArchGeo.rotateY(-Math.PI / 2);
            innerArchGeo.rotateX(-(thetaStart + 0.01));
            const innerArch = new THREE.Mesh(innerArchGeo, titaniumTrimMat);
            innerArch.position.x = rx;
            modGroup.add(innerArch);
          }
        }

        // Flush brushed dorsal equipment spine + warm interior overhead ceiling light diffuser
        const spine = new THREE.Mesh(
          new THREE.BoxGeometry(mod.length - 0.24, 0.1, 0.4),
          ringMat
        );
        spine.position.set(0, radius + 0.025, -0.14);
        modGroup.add(spine);

        if (isCutaway) {
          const ceilingLed = new THREE.Mesh(
            new THREE.BoxGeometry(cutLen - 0.36, 0.04, 0.15),
            ledStripMat
          );
          ceilingLed.position.set(cutMidX, radius * 0.87, -radius * 0.14);
          modGroup.add(ceilingLed);
        }

        // Deep concave recessed circular pressure bulkheads + gold anodized trim bands (left & right ends)
        const recessedBayMat = new THREE.MeshPhysicalMaterial({
          color: 0xbac6d6,
          roughness: 0.25,
          metalness: 0.92,
          anisotropy: 0.6,
          side: THREE.DoubleSide,
          envMapIntensity: 1.3,
        });
        const copperPipeMat = new THREE.MeshPhysicalMaterial({
          color: 0xa44a32,
          roughness: 0.3,
          metalness: 0.88,
        });

        for (const side of [-1, 1]) {
          const endX = side * (mod.length / 2);

          // Sculpted LatheGeometry concave recessed circular docking bay & outer steel flange
          const bayPts = [
            new THREE.Vector2(radius, -0.04),
            new THREE.Vector2(radius * 1.028, -0.02),
            new THREE.Vector2(radius * 1.028, 0.11),
            new THREE.Vector2(radius * 0.9, 0.13),
            new THREE.Vector2(radius * 0.85, -0.26),
            new THREE.Vector2(radius * 0.62, -0.29),
            new THREE.Vector2(radius * 0.56, -0.34),
            new THREE.Vector2(0.0, -0.34),
          ];
          const bayMesh = new THREE.Mesh(new THREE.LatheGeometry(bayPts, 48), recessedBayMat);
          bayMesh.rotation.z = side === -1 ? Math.PI / 2 : -Math.PI / 2;
          bayMesh.position.x = endX;
          bayMesh.castShadow = true;
          bayMesh.receiveShadow = true;
          modGroup.add(bayMesh);

          // Iconic gold anodized end-collar ring wrapping outer end flange
          const goldBand = new THREE.Mesh(
            new THREE.TorusGeometry(radius * 1.015, 0.052, 12, 48),
            brassAnodizedMat
          );
          goldBand.rotation.y = Math.PI / 2;
          goldBand.position.x = endX + side * 0.08;
          modGroup.add(goldBand);

          // Recessed circular docking hatch bezel + dark pressure plate inside concave bay
          const hatchBezel = new THREE.Mesh(
            new THREE.TorusGeometry(radius * 0.56, 0.046, 12, 36),
            titaniumTrimMat
          );
          hatchBezel.rotation.y = Math.PI / 2;
          hatchBezel.position.x = endX - side * 0.28;
          modGroup.add(hatchBezel);

          const hatchPlate = new THREE.Mesh(
            new THREE.CylinderGeometry(radius * 0.54, radius * 0.54, 0.06, 32),
            ringMat
          );
          hatchPlate.rotation.z = side === -1 ? Math.PI / 2 : -Math.PI / 2;
          hatchPlate.position.x = endX - side * 0.31;
          modGroup.add(hatchPlate);

          const innerGoldSeal = new THREE.Mesh(
            new THREE.TorusGeometry(radius * 0.36, 0.03, 10, 28),
            brassAnodizedMat
          );
          innerGoldSeal.rotation.y = Math.PI / 2;
          innerGoldSeal.position.x = endX - side * 0.27;
          modGroup.add(innerGoldSeal);

          // Radial hatch locking spokes inside recessed bay
          for (let sp = 0; sp < 4; sp++) {
            const spoke = new THREE.Mesh(
              new THREE.BoxGeometry(0.04, 0.042, radius * 1.06),
              titaniumTrimMat
            );
            spoke.position.x = endX - side * 0.26;
            spoke.rotation.x = (sp / 4) * Math.PI;
            modGroup.add(spoke);
          }

          // Interior bulkhead cap closing inward view of the bay from inside cutaway/walk mode
          const innerCap = new THREE.Mesh(
            new THREE.CircleGeometry(radius * 0.89, 40),
            ringMat
          );
          innerCap.rotation.y = side === -1 ? Math.PI / 2 : -Math.PI / 2;
          innerCap.position.x = endX - side * 0.36;
          modGroup.add(innerCap);
        }

        // Secondary module left utility manifold piping + pressurized bottles (matching reference)
        if (isCutaway && modIdx > 0 && leftCollarLen > 0.75) {
          const pipeBaseX = cutStartX - 0.18;
          const pipeDeckY = envBox.deckOffsetFromCenterY;
          for (const [bz, bh, br] of [
            [0.24, 0.92, 0.13],
            [-0.22, 0.78, 0.11],
          ]) {
            const bottle = new THREE.Mesh(
              new THREE.CylinderGeometry(br, br, bh, 14),
              titaniumTrimMat
            );
            bottle.position.set(pipeBaseX, pipeDeckY + bh / 2 + 0.02, bz);
            modGroup.add(bottle);

            const cap = new THREE.Mesh(
              new THREE.CylinderGeometry(br * 1.06, br * 1.06, 0.07, 14),
              copperPipeMat
            );
            cap.position.set(pipeBaseX, pipeDeckY + bh + 0.02, bz);
            modGroup.add(cap);
          }
          const manifoldTube = new THREE.Mesh(
            new THREE.TorusGeometry(0.45, 0.036, 8, 20, Math.PI * 0.55),
            copperPipeMat
          );
          manifoldTube.position.set(pipeBaseX + 0.38, pipeDeckY + 0.45, 0.48);
          manifoldTube.rotation.z = Math.PI * 0.95;
          modGroup.add(manifoldTube);
        }
      } else if (mod.shape === 'spherical') {
        const radius = Math.min(mod.length, mod.width, mod.height) / 2;
        const isCutaway = view3DStyle !== 'exterior';
        const sphGeo = new THREE.SphereGeometry(
          radius,
          40,
          30,
          isCutaway ? Math.PI * 0.62 : 0,
          isCutaway ? Math.PI * 1.15 : Math.PI * 2
        );
        const sphMesh = new THREE.Mesh(sphGeo, isCutaway ? shellTintMat : hullOuterMat);
        sphMesh.castShadow = true;
        sphMesh.userData = { moduleId: mod.id };
        modGroup.add(sphMesh);

        if (isCutaway) {
          const linerSph = new THREE.Mesh(
            new THREE.SphereGeometry(radius - 0.1, 36, 28, Math.PI * 0.64, Math.PI * 1.11),
            isDamaged ? shellTintMat : innerLinerMat
          );
          modGroup.add(linerSph);
        }

        const eqRing = new THREE.Mesh(
          new THREE.TorusGeometry(radius + 0.05, 0.09, 12, 48),
          kaptonGoldMat
        );
        eqRing.rotation.x = Math.PI / 2;
        modGroup.add(eqRing);
        const vertRing = new THREE.Mesh(
          new THREE.TorusGeometry(radius + 0.04, 0.06, 10, 44, isCutaway ? Math.PI * 1.2 : Math.PI * 2),
          ringMat
        );
        modGroup.add(vertRing);
      } else {
        const isCutaway = view3DStyle !== 'exterior';
        const boxGeo = new THREE.BoxGeometry(mod.length, mod.height, mod.width);
        if (isCutaway) {
          modGroup.add(
            new THREE.LineSegments(
              new THREE.EdgesGeometry(boxGeo),
              new THREE.LineBasicMaterial({
                color: isDamaged
                  ? theme === 'light'
                    ? 0xdc2626
                    : 0xdc6262
                  : theme === 'light'
                  ? 0x2b82d9
                  : 0x6b9fe8,
                transparent: true,
                opacity: 0.7,
              })
            )
          );
          const backWall = new THREE.Mesh(
            new THREE.BoxGeometry(mod.length, mod.height, 0.16),
            shellTintMat
          );
          backWall.position.z = -mod.width / 2;
          backWall.userData = { moduleId: mod.id };
          modGroup.add(backWall);

          const innerBack = new THREE.Mesh(
            new THREE.BoxGeometry(mod.length - 0.16, mod.height - 0.2, 0.04),
            new THREE.MeshStandardMaterial({ map: textures.linerTex, roughness: 0.6 })
          );
          innerBack.position.z = -mod.width / 2 + 0.1;
          modGroup.add(innerBack);

          // Structural side pilasters
          for (const px of [-mod.length / 2 + 0.12, 0, mod.length / 2 - 0.12]) {
            const pilaster = new THREE.Mesh(
              new THREE.BoxGeometry(0.18, mod.height, 0.24),
              ringMat
            );
            pilaster.position.set(px, 0, -mod.width / 2 + 0.08);
            modGroup.add(pilaster);
          }

          const roofCap = new THREE.Mesh(
            new THREE.BoxGeometry(mod.length, 0.14, mod.width),
            new THREE.MeshStandardMaterial({
              color: 0x94a3b8,
              transparent: true,
              opacity: 0.16,
              roughness: 0.35,
            })
          );
          roofCap.position.y = mod.height / 2 + (view3DStyle === 'exploded' ? 1.15 : 0);
          roofCap.userData = { ignoreRaycast: true };
          modGroup.add(roofCap);
        } else {
          const boxMesh = new THREE.Mesh(boxGeo, hullOuterMat);
          boxMesh.castShadow = true;
          boxMesh.receiveShadow = true;
          boxMesh.userData = { moduleId: mod.id };
          modGroup.add(boxMesh);

          // Corner armor trim ribs
          for (const sx of [-1, 1]) {
            const band = new THREE.Mesh(
              new THREE.BoxGeometry(0.28, mod.height + 0.08, mod.width + 0.08),
              kaptonGoldMat
            );
            band.position.x = sx * (mod.length / 2 - 0.22);
            modGroup.add(band);
          }
        }
      }

      // Deck Floor + Sub-floor utility frame
      textures.floorTex.repeat.set(
        Math.max(1, Math.round(envBox.halfLength * 0.8)),
        Math.max(1, Math.round(envBox.halfWidth * 0.8))
      );
      const deck = new THREE.Mesh(
        new THREE.BoxGeometry(envBox.halfLength * 2 - 0.04, 0.14, envBox.halfWidth * 2 - 0.04),
        new THREE.MeshPhysicalMaterial({
          map: textures.floorTex,
          roughness: 0.36,
          metalness: 0.72,
          anisotropy: 0.4,
        })
      );
      deck.position.y = envBox.deckOffsetFromCenterY - 0.07;
      deck.receiveShadow = true;
      deck.userData = { moduleId: mod.id };
      modGroup.add(deck);

      if (isSelectedMod) {
        modGroup.add(
          new THREE.LineSegments(
            new THREE.EdgesGeometry(
              new THREE.BoxGeometry(mod.length + 0.34, mod.height + 0.34, mod.width + 0.34)
            ),
            new THREE.LineBasicMaterial({ color: theme === 'light' ? 0x2b82d9 : 0x6b9fe8 })
          )
        );
      }

      if (env === 'moon' || env === 'mars') {
        const legHeight = Math.max(0.4, 2.55 + envBox.deckOffsetFromCenterY - 0.1);
        for (const lx of [-mod.length * 0.35, mod.length * 0.35]) {
          for (const lz of [-envBox.halfWidth * 0.74, envBox.halfWidth * 0.74]) {
            const strut = new THREE.Mesh(
              new THREE.CylinderGeometry(0.11, 0.16, legHeight, 12),
              ringMat
            );
            strut.position.set(lx, envBox.deckOffsetFromCenterY - legHeight / 2 - 0.05, lz);
            strut.castShadow = true;
            modGroup.add(strut);

            const collar = new THREE.Mesh(
              new THREE.CylinderGeometry(0.18, 0.18, 0.16, 12),
              kaptonGoldMat
            );
            collar.position.set(lx, envBox.deckOffsetFromCenterY - 0.25, lz);
            modGroup.add(collar);

            const footpad = new THREE.Mesh(
              new THREE.CylinderGeometry(0.36, 0.44, 0.12, 16),
              titaniumTrimMat
            );
            footpad.position.set(lx, envBox.deckOffsetFromCenterY - legHeight, lz);
            modGroup.add(footpad);
          }
        }
        if (modIdx === 0) {
          buildSurfaceCommsRoofArray(modGroup, mod.length, mod.height, textures);
        }
      } else if (modIdx === 0) {
        buildOrbitalSatelliteHardware(modGroup, mod.length, mod.height, textures);
      } else {
        // Secondary module sleek low-profile dorsal spine rail (clean metallic silhouette)
        const subSpine = new THREE.Mesh(
          new THREE.BoxGeometry(mod.length * 0.68, 0.08, 0.26),
          titaniumTrimMat
        );
        subSpine.position.set(0, mod.height * 0.5 + 0.06, -0.18);
        modGroup.add(subSpine);
      }

      // Interior Zones (Detailed 5-12 part dioramas)
      for (const zone of modZones) {
        const hasCrit = criticalZoneIds.has(zone.id);
        const hasWarn = warningZoneIds.has(zone.id);
        const zGroup = buildDetailedZoneDiorama(
          zone,
          env,
          selectedZoneId === zone.id,
          hasCrit,
          hasWarn,
          conflictFocusOnly,
          textures,
          {
            moduleHeight: mod.height,
            stackMinHeightM: design.ruleProfile.thresholds.berthStackMinHeightM,
            moduleSpec: mod,
          }
        );
        zGroup.position.set(zone.x, envBox.deckOffsetFromCenterY + zone.y, zone.z);
        zoneGroups.set(zone.id, zGroup);
        modGroup.add(zGroup);
      }

      // Hatches (clean clickable bulkhead targets without glowing neon green/blue wall slabs)
      const modHatches = design.hatches.filter((h) => h.moduleId === mod.id);
      for (const hatch of modHatches) {
        const isBlocked = blockedHatchSet.has(hatch.id);
        const hatchMat = isBlocked
          ? new THREE.MeshStandardMaterial({
              color: 0xdc6262,
              emissive: 0xdc6262,
              emissiveIntensity: 0.75,
              roughness: 0.35,
              metalness: 0.65,
            })
          : new THREE.MeshBasicMaterial({ visible: false });

        const frame = new THREE.Mesh(
          hatch.wall === 'east' || hatch.wall === 'west'
            ? new THREE.BoxGeometry(0.18, 1.7, hatch.width)
            : new THREE.BoxGeometry(hatch.width, 1.7, 0.18),
          hatchMat
        );
        frame.userData = { hatchId: hatch.id, moduleId: mod.id };
        const hx =
          hatch.wall === 'west'
            ? -envBox.halfLength
            : hatch.wall === 'east'
            ? envBox.halfLength
            : hatch.offset;
        const hz =
          hatch.wall === 'north'
            ? -envBox.halfWidth
            : hatch.wall === 'south'
            ? envBox.halfWidth
            : hatch.offset;
        frame.position.set(hx, envBox.deckOffsetFromCenterY + 0.9, hz);
        modGroup.add(frame);

        if (isBlocked) {
          const cb = getHatchLocalClearanceBox(
            hatch,
            mod,
            design.ruleProfile.thresholds.minHatchClearanceMeters
          );
          const warnBox = new THREE.Mesh(
            new THREE.BoxGeometry(cb.maxX - cb.minX, 0.16, cb.maxZ - cb.minZ),
            new THREE.MeshBasicMaterial({ color: 0xdc6262, transparent: true, opacity: 0.45 })
          );
          warnBox.position.set(
            (cb.minX + cb.maxX) / 2,
            envBox.deckOffsetFromCenterY + 0.1,
            (cb.minZ + cb.maxZ) / 2
          );
          modGroup.add(warnBox);
        }
      }

      habitatRoot.add(modGroup);
    });

    // Connecting Tunnels seating cleanly into recessed module docking bays
    const getOuterExtentAlongDir = (mod: ModuleSpec, u: THREE.Vector3) => {
      if (mod.shape === 'spherical') {
        return Math.min(mod.length, mod.width, mod.height) / 2;
      }
      if (Math.abs(u.x) >= Math.abs(u.z)) {
        return mod.shape === 'cylindrical' ? mod.length / 2 - 0.24 : mod.length / 2;
      }
      return mod.width / 2;
    };

    for (const conn of design.connections) {
      if (conn.status === 'detached' || view3DStyle === 'exploded') continue;
      const mA = design.modules.find((m) => m.id === conn.fromModuleId);
      const mB = design.modules.find((m) => m.id === conn.toModuleId);
      if (!mA || !mB) continue;

      const pA = _vec3.set(mA.x, mA.y, mA.z).clone();
      const pB = new THREE.Vector3(mB.x, mB.y, mB.z);
      const dir = pB.clone().sub(pA);
      const dist = dir.length();
      if (dist < 0.2) continue;

      const u = dir.clone().normalize();
      const extA = getOuterExtentAlongDir(mA, u);
      const extB = getOuterExtentAlongDir(mB, u);
      const startPt = pA.clone().addScaledVector(u, extA);
      const endPt = pB.clone().addScaledVector(u, -extB);
      const clearGap = dist - extA - extB;
      const tunnelLen = Math.max(0.26, clearGap + 0.08);
      const visibleCollarSpan = Math.max(0.42, clearGap - 0.72);

      const isConnFault = conn.status === 'failed' || conn.status === 'blocked';
      const isConnClosed = conn.status === 'closed';
      const tunnelMat = new THREE.MeshPhysicalMaterial({
        map: textures.hullTex,
        normalMap: textures.hullNormalTex,
        normalScale: new THREE.Vector2(0.7, 0.7),
        color: isConnFault ? 0xdc6262 : isConnClosed ? 0xd9a441 : 0xffffff,
        roughness: 0.34,
        metalness: 0.88,
        anisotropy: 0.55,
      });

      const tunnelGroup = new THREE.Group();
      tunnelGroup.position.copy(startPt).lerp(endPt, 0.5);
      tunnelGroup.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), u);

      const tunnelRadius = 0.94;
      const tunnel = new THREE.Mesh(
        new THREE.CylinderGeometry(
          tunnelRadius,
          tunnelRadius,
          tunnelLen,
          36,
          1,
          false
        ),
        tunnelMat
      );
      tunnelGroup.add(tunnel);

      // Central metallic corrugated adapter sleeve + twin gold docking flange collars & clamp lugs
      const bellowsSteps = Math.max(4, Math.round(visibleCollarSpan / 0.26));
      for (let r = 0; r <= bellowsSteps; r++) {
        const yOff = -visibleCollarSpan * 0.5 + (r / bellowsSteps) * visibleCollarSpan;
        const isCollar = r === 0 || r === bellowsSteps;
        const rib = new THREE.Mesh(
          new THREE.TorusGeometry(
            tunnelRadius + (isCollar ? 0.1 : 0.045),
            isCollar ? 0.068 : 0.036,
            10,
            36
          ),
          isCollar ? brassAnodizedMat : ringMat
        );
        rib.rotation.x = Math.PI / 2;
        rib.position.y = yOff;
        tunnelGroup.add(rib);
      }

      const centerBand = new THREE.Mesh(
        new THREE.CylinderGeometry(tunnelRadius + 0.065, tunnelRadius + 0.065, Math.min(0.28, visibleCollarSpan * 0.28), 32),
        kaptonGoldMat
      );
      tunnelGroup.add(centerBand);

      for (let c = 0; c < 6; c++) {
        const ang = (c / 6) * Math.PI * 2;
        const latch = new THREE.Mesh(
          new THREE.BoxGeometry(0.085, visibleCollarSpan * 0.92, 0.1),
          titaniumTrimMat
        );
        latch.position.set(
          Math.cos(ang) * (tunnelRadius + 0.07),
          0,
          Math.sin(ang) * (tunnelRadius + 0.07)
        );
        latch.rotation.y = -ang;
        tunnelGroup.add(latch);
      }

      habitatRoot.add(tunnelGroup);
    }

    requestRender();
  }, [design, score, view3DStyle, conflictFocusOnly, selectedModuleId, selectedZoneId, showLabels3D, theme]);

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const zoneType = e.dataTransfer.getData('application/x-habiforge-zone') as ZoneType;
    if (!zoneType || !propsRef.current.onDropNewZone) return;

    const ctx = sceneCtxRef.current;
    const container = mountRef.current;
    if (!ctx || !container) return;

    const rect = container.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1
    );
    const rc = new THREE.Raycaster();
    rc.setFromCamera(ndc, ctx.camera);

    const targetMod =
      design.modules.find((m) => m.id === selectedModuleId) ?? design.modules[0];
    if (!targetMod) return;
    const envBox = getModuleUsableEnvelope(targetMod);
    const plane = new THREE.Plane(
      new THREE.Vector3(0, 1, 0),
      -(targetMod.y + envBox.deckOffsetFromCenterY)
    );
    const pt = new THREE.Vector3();
    if (rc.ray.intersectPlane(plane, pt)) {
      const lx = Math.max(-envBox.halfLength + 1, Math.min(envBox.halfLength - 1, pt.x - targetMod.x));
      const lz = Math.max(-envBox.halfWidth + 0.8, Math.min(envBox.halfWidth - 0.8, pt.z - targetMod.z));
      propsRef.current.onDropNewZone(zoneType, targetMod.id, {
        x: Number(lx.toFixed(2)),
        z: Number(lz.toFixed(2)),
      });
    } else {
      propsRef.current.onDropNewZone(zoneType, targetMod.id, { x: 0, z: 0 });
    }
  };

  const zoomStep = (factor: number) => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;
    const offset = ctx.camera.position.clone().sub(ctx.controls.target);
    const minD = ctx.controls.minDistance;
    const maxD = ctx.controls.maxDistance;
    const nextLen = Math.max(minD, Math.min(maxD, offset.length() * factor));
    offset.setLength(nextLen);
    ctx.camera.position.copy(ctx.controls.target).add(offset);
    ctx.controls.update();
    ctx.requestRender();
  };

  return (
    <div
      className="relative h-full w-full overflow-hidden"
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDrop}
    >
      {/* Deep-space / surface base backdrop behind WebGL canvas */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-hf-main"
      />

      <div
        ref={mountRef}
        className={`relative z-[1] h-full w-full ${
          toolMode === 'hand'
            ? 'cursor-grab active:cursor-grabbing'
            : isEditMode && toolMode === 'move'
            ? 'cursor-crosshair'
            : 'cursor-grab active:cursor-grabbing'
        }`}
        aria-label="Interactive 3D habitat cutaway viewport"
      />

      {/* 3D Zoom & Reset HUD (matches 2D HUD so camera never gets stuck) */}
      {!compact && (
        <div className="absolute top-4 right-4 z-10 flex items-center gap-1 rounded-[7px] border border-hf-border bg-hf-panel/95 px-2.5 py-1 text-sm text-hf-text">
          <button
            type="button"
            onClick={() => zoomStep(1.22)}
            className="rounded px-2 py-0.5 text-hf-muted hover:bg-hf-elevated hover:text-hf-text"
            title="Zoom out"
          >
            -
          </button>
          <span className="px-1 font-mono text-sm text-hf-muted">
            {insideMode ? 'Inside' : '3D'}
          </span>
          <button
            type="button"
            onClick={() => zoomStep(0.8)}
            className="rounded px-2 py-0.5 text-hf-muted hover:bg-hf-elevated hover:text-hf-text"
            title="Zoom in"
          >
            +
          </button>
        </div>
      )}

      {/* Projected 3D Compartment Callouts (auto-tucked when zoomed close, inside, or dragging) */}
      {showLabels3D && !compact && (
        <div className="pointer-events-none absolute inset-0 z-[2] overflow-hidden">
          {labels
            .filter((l) => l.visible && (!conflictFocusOnly || l.status !== 'ok'))
            .map((lbl) => (
              <button
                key={lbl.zoneId}
                type="button"
                onClick={() => onSelectZone(lbl.zoneId)}
                style={{ left: lbl.x, top: lbl.y }}
                className={`pointer-events-auto absolute -translate-x-1/2 -translate-y-full rounded-[7px] border px-2.5 py-0.5 text-left transition-colors ${
                  selectedZoneId === lbl.zoneId
                    ? 'border-hf-primary bg-white text-slate-900 ring-1 ring-hf-primary'
                    : lbl.status === 'crit' || lbl.status === 'warn'
                    ? 'border-red-400 bg-white/95 text-red-700'
                    : 'border-white/90 bg-white/95 text-slate-900 hover:bg-white'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold leading-tight whitespace-nowrap">
                  <span
                    className="h-1.5 w-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: lbl.status !== 'ok' ? '#EF4444' : lbl.color }}
                  />
                  <span>{lbl.name}</span>
                </div>
              </button>
            ))}
        </div>
      )}

      {/* Inside Walkthrough Key Hint */}
      {insideMode && !compact && (
        <div className="pointer-events-none absolute top-14 right-4 z-10 rounded-[7px] border border-hf-border bg-hf-panel/95 px-2.5 py-1 font-mono text-xs text-hf-muted">
          WASD Move · Space Up · Shift Down · Drag Look
        </div>
      )}

      {/* Live 3D Drag Status Badge */}
      {dragFeedback && (
        <div
          className={`pointer-events-none absolute top-4 left-1/2 z-20 -translate-x-1/2 rounded-[7px] border bg-hf-panel px-3.5 py-2 text-sm font-medium ${
            dragFeedback.status === 'valid'
              ? 'border-hf-success text-hf-success'
              : 'border-hf-danger text-hf-danger'
          }`}
        >
          {dragFeedback.message}
        </div>
      )}
    </div>
  );
};
