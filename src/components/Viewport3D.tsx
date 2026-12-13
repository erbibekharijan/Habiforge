import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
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
  isActive?: boolean;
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

let cachedIsSoftwareGl: boolean | null = null;
function detectSoftwareGl(): boolean {
  if (cachedIsSoftwareGl !== null) return cachedIsSoftwareGl;
  if (typeof document === 'undefined') return false;
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) {
    cachedIsSoftwareGl = true;
    return true;
  }
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  cachedIsSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  return cachedIsSoftwareGl;
}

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
  isActive = true,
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
    selectedZoneId,
    isActive,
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
    selectedZoneId,
    isActive,
    onSelectModule,
    onSelectZone,
    onSelectHatch,
    onUpdateZone,
    onDropNewZone,
    onRequestContextMenu,
  };

  interface ExplodePartEntry {
    obj: THREE.Object3D;
    basePos: THREE.Vector3;
    offset: THREE.Vector3;
    showOnlyExploded?: boolean;
    scaleYWithExplode?: boolean;
  }

  interface ViewLayerEntry {
    obj: THREE.Object3D;
    layer: 'exterior' | 'cutaway' | 'connected';
  }

  const sceneCtxRef = useRef<{
    scene: THREE.Scene;
    renderer: THREE.WebGLRenderer;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    habitatRoot: THREE.Group;
    envRoot: THREE.Group;
    gridGroup: THREE.Group;
    hemiLight: THREE.HemisphereLight;
    keyLight: THREE.DirectionalLight;
    rimLight: THREE.DirectionalLight;
    frontFillLight: THREE.DirectionalLight;
    moduleLight: THREE.PointLight;
    requestRender: () => void;
    syncSizeAndRenderNow: () => void;
    moduleOffsets: Map<string, { targetX: number; currX: number; group: THREE.Group }>;
    explodeAnim: { curr: number; target: number };
    explodeParts: ExplodePartEntry[];
    viewLayers: ViewLayerEntry[];
    moduleOutlines: Map<string, THREE.LineSegments>;
    zoneGroups: Map<string, THREE.Group>;
    dragOutline: THREE.LineSegments;
    textures: SceneTexturePack;
    applyViewStyle?: (style: View3DStyle) => void;
    applyConflictAndSelection?: () => void;
    updateProjectedLabels?: (isDraggingNow?: boolean) => void;
  } | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();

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
    scene.environmentIntensity = 0;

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

    // Balanced studio lighting without front-facing softbox glare blowout
    const hemi = new THREE.HemisphereLight(0xcbd5e1, 0x0b1220, compact ? 0.92 : 0.68);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff7ed, 1.38);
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

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.58);
    rimLight.position.set(-16, 10, -14);
    scene.add(rimLight);

    const frontFillLight = new THREE.DirectionalLight(0xf8fafc, 0.62);
    frontFillLight.position.set(0, 5.5, 18);
    scene.add(frontFillLight);

    const interiorLight = new THREE.PointLight(0xfffcf5, 1.45, 65, 0.65);
    interiorLight.position.set(0, 2.8, 7.6);
    scene.add(interiorLight);

    const moduleLight = new THREE.PointLight(0xf8fafc, 1.35, 28, 0.75);
    moduleLight.position.set(0, 1.8, 0.6);
    scene.add(moduleLight);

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
    const explodeAnim = { curr: propsRef.current.view3DStyle === 'exploded' ? 1 : 0, target: propsRef.current.view3DStyle === 'exploded' ? 1 : 0 };
    const explodeParts: ExplodePartEntry[] = [];
    const viewLayers: ViewLayerEntry[] = [];
    const moduleOutlines = new Map<string, THREE.LineSegments>();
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
      if (disposed || !propsRef.current.isActive) return;
      if (container && (container.clientWidth === 0 || container.clientHeight === 0)) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed || !propsRef.current.isActive) {
          renderBusy = false;
          return;
        }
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
            entry.currX = THREE.MathUtils.damp(entry.currX, entry.targetX, 9, dt);
            entry.group.position.x = entry.currX;
            animatingOffsets = true;
          } else {
            entry.currX = entry.targetX;
            entry.group.position.x = entry.targetX;
          }
        });

        if (Math.abs(explodeAnim.curr - explodeAnim.target) > 0.004) {
          explodeAnim.curr = THREE.MathUtils.damp(explodeAnim.curr, explodeAnim.target, 9, dt);
          animatingOffsets = true;
        } else {
          explodeAnim.curr = explodeAnim.target;
        }

        for (let i = 0; i < explodeParts.length; i++) {
          const ep = explodeParts[i];
          if (ep.scaleYWithExplode) {
            ep.obj.visible = explodeAnim.curr > 0.02;
            ep.obj.scale.y = Math.max(0.01, explodeAnim.curr);
            ep.obj.position.set(
              ep.basePos.x + ep.offset.x * explodeAnim.curr,
              ep.basePos.y + ep.offset.y * explodeAnim.curr,
              ep.basePos.z + ep.offset.z * explodeAnim.curr
            );
          } else {
            if (ep.showOnlyExploded) {
              ep.obj.visible = explodeAnim.curr > 0.02;
            }
            ep.obj.position.set(
              ep.basePos.x + ep.offset.x * explodeAnim.curr,
              ep.basePos.y + ep.offset.y * explodeAnim.curr,
              ep.basePos.z + ep.offset.z * explodeAnim.curr
            );
          }
        }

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
        let visCheck: THREE.Object3D | null = hit.object;
        let isWorldVisible = true;
        while (visCheck) {
          if (!visCheck.visible) {
            isWorldVisible = false;
            break;
          }
          visCheck = visCheck.parent;
        }
        if (!isWorldVisible) {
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
      if (!propsRef.current.isActive || !propsRef.current.insideMode || compact) return;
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
    const syncSizeAndRenderNow = () => {
      if (!container || disposed || !propsRef.current.isActive) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w <= 0 || h <= 0) return;
      if (w !== lastObsW || h !== lastObsH) {
        lastObsW = w;
        lastObsH = h;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
      }
      controls.update();
      renderer.autoClear = true;
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
      updateProjectedLabels(Boolean(activeDrag));
    };

    const resizeObs = new ResizeObserver(() => {
      if (!container || disposed || !propsRef.current.isActive) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w <= 0 || h <= 0) return;
      if (w === lastObsW && h === lastObsH) return;
      syncSizeAndRenderNow();
    });
    resizeObs.observe(container);

    sceneCtxRef.current = {
      scene,
      renderer,
      camera,
      controls,
      habitatRoot,
      envRoot,
      gridGroup,
      hemiLight: hemi,
      keyLight,
      rimLight,
      frontFillLight,
      moduleLight,
      requestRender,
      syncSizeAndRenderNow,
      moduleOffsets,
      explodeAnim,
      explodeParts,
      viewLayers,
      moduleOutlines,
      zoneGroups,
      dragOutline,
      textures,
      updateProjectedLabels,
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
      disposeSceneTexturePack(textures);
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      sceneCtxRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!isActive) return;
    const ctx = sceneCtxRef.current;
    if (!ctx) return;
    ctx.syncSizeAndRenderNow();
    ctx.requestRender();
  }, [isActive]);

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

  // Effect A: Rebuild environment backdrop ONLY when mission environment changes (never on zone/mode/conflict toggles)
  useEffect(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;
    const {
      scene,
      controls,
      envRoot,
      hemiLight,
      keyLight,
      rimLight,
      frontFillLight,
      textures,
      requestRender,
    } = ctx;

    envRoot.traverse((child) => {
      if ((child as THREE.Mesh).isMesh || (child as THREE.LineSegments).isLineSegments) {
        const mesh = child as THREE.Mesh;
        mesh.geometry?.dispose();
        if (Array.isArray(mesh.material)) mesh.material.forEach((m) => m.dispose());
        else mesh.material?.dispose();
      } else if ((child as THREE.Sprite).isSprite) {
        (child as THREE.Sprite).material?.dispose();
      }
    });
    envRoot.clear();

    const env = design.mission.environment;
    if (env === 'orbit') {
      scene.fog = null;
      scene.environmentIntensity = 0;
      hemiLight.color.setHex(0xe2eeff);
      hemiLight.groundColor.setHex(0x4c6b92);
      hemiLight.intensity = compact ? 1.05 : 0.92;
      keyLight.color.setHex(0xfff9f0);
      keyLight.intensity = 1.32;
      keyLight.position.set(16, 20, 18);
      rimLight.color.setHex(0x93c5fd);
      rimLight.intensity = 0.58;
      rimLight.position.set(-16, 10, -14);
      frontFillLight.intensity = 0.64;
      controls.minPolarAngle = propsRef.current.insideMode ? 0.2 : 0;
      controls.maxPolarAngle = propsRef.current.insideMode ? Math.PI * 0.82 : Math.PI;
      buildOrbitalBackdropScene(envRoot, textures);
    } else if (env === 'mars') {
      scene.fog = new THREE.FogExp2(0x472d21, 0.0045);
      scene.environmentIntensity = 0.05;
      hemiLight.color.setHex(0xd6bca6);
      hemiLight.groundColor.setHex(0x4a2a1c);
      hemiLight.intensity = compact ? 0.88 : 0.74;
      keyLight.color.setHex(0xffe6ca);
      keyLight.intensity = 1.35;
      keyLight.position.set(-22, 13, -36);
      rimLight.color.setHex(0xc98a5b);
      rimLight.intensity = 0.45;
      rimLight.position.set(18, 10, 16);
      frontFillLight.intensity = 0.58;
      controls.minPolarAngle = 0.12;
      controls.maxPolarAngle = propsRef.current.insideMode ? Math.PI * 0.85 : Math.PI * 0.465;
      buildSurfaceEnvironment(envRoot, env, textures);
    } else {
      scene.fog = null;
      scene.environmentIntensity = 0.04;
      hemiLight.color.setHex(0xcbd5e1);
      hemiLight.groundColor.setHex(0x283648);
      hemiLight.intensity = compact ? 0.82 : 0.68;
      keyLight.color.setHex(0xf8fafc);
      keyLight.intensity = 1.32;
      keyLight.position.set(-28, 13, -24);
      rimLight.color.setHex(0x93c5fd);
      rimLight.intensity = 0.44;
      rimLight.position.set(-18, 18, -32);
      frontFillLight.intensity = 0.56;
      controls.minPolarAngle = 0.12;
      controls.maxPolarAngle = propsRef.current.insideMode ? Math.PI * 0.85 : Math.PI * 0.465;
      buildSurfaceEnvironment(envRoot, env, textures);
    }
    controls.update();
    requestRender();
  }, [design.mission.environment, compact]);

  // Effect B: Build habitat modules, zones, hatches, tunnels, exterior/cutaway layers & explode rigs
  useEffect(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;
    const {
      habitatRoot,
      moduleLight,
      moduleOffsets,
      explodeAnim,
      explodeParts,
      viewLayers,
      moduleOutlines,
      zoneGroups,
      dragOutline,
      textures,
      requestRender,
    } = ctx;

    habitatRoot.traverse((child) => {
      if ((child as THREE.Mesh).isMesh || (child as THREE.LineSegments).isLineSegments) {
        const mesh = child as THREE.Mesh;
        mesh.geometry?.dispose();
        if (Array.isArray(mesh.material)) mesh.material.forEach((m) => m.dispose());
        else mesh.material?.dispose();
      } else if ((child as THREE.Sprite).isSprite) {
        (child as THREE.Sprite).material?.dispose();
      }
    });
    habitatRoot.clear();
    moduleOffsets.clear();
    explodeParts.length = 0;
    viewLayers.length = 0;
    moduleOutlines.clear();
    zoneGroups.clear();
    dragOutline.visible = false;

    const env = design.mission.environment;
    const blockedHatchSet = new Set(score.blockedHatchIds);

    textures.hullTex.repeat.set(4, 3);
    textures.hullNormalTex.repeat.set(4, 3);
    textures.hullRoughnessTex.repeat.set(4, 3);
    textures.linerTex.repeat.set(6, 4);
    textures.linerNormalTex.repeat.set(6, 4);
    textures.brushedMetalTex.repeat.set(3, 2);
    textures.brushedMetalNormalTex.repeat.set(3, 2);
    textures.darkAlloyTex.repeat.set(3, 2);

    const hullOuterMat = new THREE.MeshStandardMaterial({
      map: textures.hullTex,
      normalMap: textures.hullNormalTex,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: textures.hullRoughnessTex,
      color: 0xe8f3ff,
      roughness: 0.8,
      metalness: 0.14,
      envMapIntensity: 0,
    });
    const hullCutMat = new THREE.MeshStandardMaterial({
      map: textures.hullTex,
      normalMap: textures.hullNormalTex,
      normalScale: new THREE.Vector2(0.92, 0.92),
      roughnessMap: textures.hullRoughnessTex,
      color: 0xe8f3ff,
      roughness: 0.82,
      metalness: 0.14,
      envMapIntensity: 0,
      side: THREE.DoubleSide,
    });
    const innerLinerMat = new THREE.MeshStandardMaterial({
      map: textures.linerTex,
      normalMap: textures.linerNormalTex,
      normalScale: new THREE.Vector2(0.9, 0.9),
      color: 0xffffff,
      roughness: 0.86,
      metalness: 0.18,
      envMapIntensity: 0,
      side: THREE.BackSide,
    });
    const innerFlatWallMat = new THREE.MeshStandardMaterial({
      map: textures.linerTex,
      normalMap: textures.linerNormalTex,
      normalScale: new THREE.Vector2(0.9, 0.9),
      color: 0xffffff,
      roughness: 0.86,
      metalness: 0.18,
      envMapIntensity: 0,
      side: THREE.DoubleSide,
    });
    const ringMat = new THREE.MeshStandardMaterial({
      map: textures.brushedMetalTex,
      color: 0x89b3de,
      roughness: 0.78,
      metalness: 0.16,
      envMapIntensity: 0,
    });
    const titaniumTrimMat = new THREE.MeshStandardMaterial({
      map: textures.brushedMetalTex,
      normalMap: textures.brushedMetalNormalTex,
      normalScale: new THREE.Vector2(0.7, 0.7),
      color: 0xcfe5fc,
      roughness: 0.76,
      metalness: 0.16,
      envMapIntensity: 0,
    });
    const kaptonGoldMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.goldFoilTex,
      bumpMap: textures.goldFoilBumpTex,
      bumpScale: 0.036,
      roughness: 0.68,
      metalness: 0.22,
      envMapIntensity: 0,
    });
    const brassAnodizedMat = new THREE.MeshStandardMaterial({
      map: textures.brassTex,
      color: 0xe3b85a,
      roughness: 0.7,
      metalness: 0.22,
      envMapIntensity: 0,
    });
    const ledStripMat = new THREE.MeshStandardMaterial({
      color: 0xfef9c3,
      emissive: 0xfef08a,
      emissiveIntensity: 0.85,
      roughness: 0.3,
    });
    const guideRodMat = new THREE.MeshStandardMaterial({
      map: textures.brushedMetalTex,
      color: 0x9ec5ec,
      roughness: 0.65,
      metalness: 0.22,
      envMapIntensity: 0,
    });

    const registerLayer = (obj: THREE.Object3D, layer: 'exterior' | 'cutaway' | 'connected') => {
      viewLayers.push({ obj, layer });
      return obj;
    };
    const registerExplode = (
      obj: THREE.Object3D,
      offset: THREE.Vector3,
      opts?: { showOnlyExploded?: boolean; scaleYWithExplode?: boolean }
    ) => {
      explodeParts.push({
        obj,
        basePos: obj.position.clone(),
        offset,
        showOnlyExploded: opts?.showOnlyExploded,
        scaleYWithExplode: opts?.scaleYWithExplode,
      });
      return obj;
    };

    const currentStyle = propsRef.current.view3DStyle;
    explodeAnim.target = currentStyle === 'exploded' ? 1 : 0;
    explodeAnim.curr = explodeAnim.target;

    design.modules.forEach((mod: ModuleSpec, modIdx: number) => {
      const modGroup = new THREE.Group();
      modGroup.userData = { moduleId: mod.id };

      const explodeShift =
        currentStyle === 'exploded' ? (modIdx - (design.modules.length - 1) / 2) * 3.4 : 0;
      modGroup.position.set(mod.x + explodeShift, mod.y, mod.z);
      moduleOffsets.set(mod.id, {
        targetX: mod.x + explodeShift,
        currX: mod.x + explodeShift,
        group: modGroup,
      });

      const envBox = getModuleUsableEnvelope(mod);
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

      // Groups for exterior vs cutaway layers + animated upper/lower satellite hardware
      const exteriorLayer = registerLayer(new THREE.Group(), 'exterior');
      const cutawayLayer = registerLayer(new THREE.Group(), 'cutaway');
      modGroup.add(exteriorLayer);
      modGroup.add(cutawayLayer);

      const upperHwGroup = new THREE.Group();
      const lowerHwGroup = new THREE.Group();
      modGroup.add(upperHwGroup);
      modGroup.add(lowerHwGroup);

      if (mod.shape === 'cylindrical') {
        const radius = Math.min(mod.width, mod.height) / 2;
        const thetaStart = Math.PI * 0.37;
        const thetaBottom =
          Math.PI * 2 -
          Math.asin(Math.min(0.92, Math.abs(envBox.deckOffsetFromCenterY) / Math.max(0.1, radius)));
        const thetaLength = thetaBottom - thetaStart;

        // Exterior full 360° shell + dorsal spine + end rings
        const cylFullGeo = new THREE.CylinderGeometry(radius, radius, mod.length, 52, 1, false);
        cylFullGeo.rotateZ(Math.PI / 2);
        const cylFullMesh = new THREE.Mesh(cylFullGeo, isDamaged ? shellTintMat : hullOuterMat);
        cylFullMesh.castShadow = true;
        cylFullMesh.receiveShadow = true;
        cylFullMesh.userData = { moduleId: mod.id };
        exteriorLayer.add(cylFullMesh);

        const extRingCount = Math.max(5, Math.floor(mod.length / 1.75));
        for (let r = 0; r <= extRingCount; r++) {
          const rx = -mod.length / 2 + (r / extRingCount) * mod.length;
          const isEndRing = r === 0 || r === extRingCount;
          const fullRingGeo = new THREE.TorusGeometry(
            radius + 0.028,
            isEndRing ? 0.066 : 0.04,
            12,
            48
          );
          fullRingGeo.rotateY(-Math.PI / 2);
          const fullRing = new THREE.Mesh(fullRingGeo, isEndRing ? titaniumTrimMat : ringMat);
          fullRing.position.x = rx;
          exteriorLayer.add(fullRing);
        }
        const extSpine = new THREE.Mesh(
          new THREE.BoxGeometry(mod.length - 0.24, 0.1, 0.4),
          ringMat
        );
        extSpine.position.set(0, radius + 0.025, -0.14);
        exteriorLayer.add(extSpine);

        // Cutaway hull + collars + upper exploded canopy + lower exploded cradle + guide rods
        const defaultCutStartFrac = modIdx === 0 ? -0.41 : -0.38;
        const defaultCutEndFrac = modIdx === 0 ? 0.34 : 0.41;
        let cutStartX = mod.length * defaultCutStartFrac;
        let cutEndX = mod.length * defaultCutEndFrac;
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
        }

        const leftCollarLen = Math.max(0, cutStartX - -mod.length / 2);
        const rightCollarLen = Math.max(0, mod.length / 2 - cutEndX);
        const cutLen = Math.max(0.4, cutEndX - cutStartX);
        const cutMidX = (cutStartX + cutEndX) / 2;
        const linerR = radius - 0.095;

        if (leftCollarLen > 0.12) {
          const leftCollarGeo = new THREE.CylinderGeometry(radius, radius, leftCollarLen, 52, 1, true);
          leftCollarGeo.rotateZ(Math.PI / 2);
          const leftCollar = new THREE.Mesh(leftCollarGeo, isDamaged ? shellTintMat : hullOuterMat);
          leftCollar.position.x = -mod.length / 2 + leftCollarLen / 2;
          leftCollar.castShadow = true;
          leftCollar.receiveShadow = true;
          leftCollar.userData = { moduleId: mod.id };
          cutawayLayer.add(leftCollar);

          const leftCollarLinerGeo = new THREE.CylinderGeometry(linerR, linerR, leftCollarLen, 48, 1, true);
          leftCollarLinerGeo.rotateZ(Math.PI / 2);
          const leftCollarLiner = new THREE.Mesh(leftCollarLinerGeo, isDamaged ? shellTintMat : innerLinerMat);
          leftCollarLiner.position.x = leftCollar.position.x;
          cutawayLayer.add(leftCollarLiner);
        }
        if (rightCollarLen > 0.12) {
          const rightCollarGeo = new THREE.CylinderGeometry(radius, radius, rightCollarLen, 52, 1, true);
          rightCollarGeo.rotateZ(Math.PI / 2);
          const rightCollar = new THREE.Mesh(rightCollarGeo, isDamaged ? shellTintMat : hullOuterMat);
          rightCollar.position.x = mod.length / 2 - rightCollarLen / 2;
          rightCollar.castShadow = true;
          rightCollar.receiveShadow = true;
          rightCollar.userData = { moduleId: mod.id };
          cutawayLayer.add(rightCollar);

          const rightCollarLinerGeo = new THREE.CylinderGeometry(linerR, linerR, rightCollarLen, 48, 1, true);
          rightCollarLinerGeo.rotateZ(Math.PI / 2);
          const rightCollarLiner = new THREE.Mesh(rightCollarLinerGeo, isDamaged ? shellTintMat : innerLinerMat);
          rightCollarLiner.position.x = rightCollar.position.x;
          cutawayLayer.add(rightCollarLiner);
        }

        const cylGeo = new THREE.CylinderGeometry(
          radius,
          radius,
          cutLen,
          52,
          1,
          true,
          thetaStart,
          thetaLength
        );
        cylGeo.rotateZ(Math.PI / 2);
        const cylMesh = new THREE.Mesh(cylGeo, shellTintMat);
        cylMesh.position.x = cutMidX;
        cylMesh.castShadow = true;
        cylMesh.receiveShadow = true;
        cylMesh.userData = { moduleId: mod.id };
        cutawayLayer.add(cylMesh);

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
        const linerMesh = new THREE.Mesh(linerGeo, isDamaged ? shellTintMat : innerLinerMat);
        linerMesh.position.x = cutMidX;
        cutawayLayer.add(linerMesh);

        for (const edgeTheta of [thetaStart, thetaBottom]) {
          const rimR = radius - 0.048;
          const edgeRim = new THREE.Mesh(
            new THREE.BoxGeometry(cutLen + 0.04, 0.065, 0.125),
            titaniumTrimMat
          );
          edgeRim.position.set(cutMidX, rimR * Math.sin(edgeTheta), rimR * Math.cos(edgeTheta));
          edgeRim.rotation.x = -edgeTheta;
          cutawayLayer.add(edgeRim);
        }

        const jambMat = new THREE.MeshStandardMaterial({
          map: textures.brushedMetalTex,
          color: 0xbcd8f6,
          roughness: 0.78,
          metalness: 0.16,
          envMapIntensity: 0,
          side: THREE.DoubleSide,
        });
        for (const jambX of [cutStartX, cutEndX]) {
          const jambFaceGeo = new THREE.RingGeometry(linerR, radius + 0.008, 48, 1, thetaStart, thetaLength);
          jambFaceGeo.rotateY(-Math.PI / 2);
          const jambFace = new THREE.Mesh(jambFaceGeo, jambMat);
          jambFace.position.x = jambX;
          cutawayLayer.add(jambFace);

          const jambArchGeo = new THREE.TorusGeometry(radius + 0.018, 0.046, 12, 48);
          jambArchGeo.rotateY(Math.PI / 2);
          const jambArch = new THREE.Mesh(jambArchGeo, titaniumTrimMat);
          jambArch.position.x = jambX;
          cutawayLayer.add(jambArch);
        }

        const ringCount = Math.max(5, Math.floor(mod.length / 1.75));
        for (let r = 0; r <= ringCount; r++) {
          const rx = -mod.length / 2 + (r / ringCount) * mod.length;
          const inCutBay = rx > cutStartX + 0.18 && rx < cutEndX - 0.18;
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
          const outerRing = new THREE.Mesh(outerRingGeo, isEndRing ? titaniumTrimMat : ringMat);
          outerRing.position.x = rx;
          cutawayLayer.add(outerRing);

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
            cutawayLayer.add(innerArch);
          }
        }

        // Upper dorsal spine & ceiling LED (explodes upward)
        const cylUpperGroup = registerExplode(new THREE.Group(), new THREE.Vector3(0, 1.75, 0));
        const spine = new THREE.Mesh(
          new THREE.BoxGeometry(mod.length - 0.24, 0.1, 0.4),
          ringMat
        );
        spine.position.set(0, radius + 0.025, -0.14);
        cylUpperGroup.add(spine);

        const ceilingLed = new THREE.Mesh(
          new THREE.BoxGeometry(cutLen - 0.36, 0.04, 0.15),
          ledStripMat
        );
        ceilingLed.position.set(cutMidX, radius * 0.87, -radius * 0.14);
        cylUpperGroup.add(ceilingLed);
        cutawayLayer.add(cylUpperGroup);

        // Lower sub-floor cradle rails (explodes downward on guide rods)
        const cylLowerCradle = registerExplode(
          new THREE.Group(),
          new THREE.Vector3(0, -1.55, 0),
          { showOnlyExploded: true }
        );
        for (const kz of [-radius * 0.44, radius * 0.44]) {
          const keelRail = new THREE.Mesh(
            new THREE.BoxGeometry(mod.length * 0.86, 0.14, 0.22),
            ringMat
          );
          keelRail.position.set(0, -radius - 0.06, kz);
          cylLowerCradle.add(keelRail);
        }
        for (const kx of [-mod.length * 0.34, 0, mod.length * 0.34]) {
          const crossSaddle = new THREE.Mesh(
            new THREE.BoxGeometry(0.18, 0.12, radius * 1.1),
            titaniumTrimMat
          );
          crossSaddle.position.set(kx, -radius - 0.08, 0);
          cylLowerCradle.add(crossSaddle);
        }
        cutawayLayer.add(cylLowerCradle);

        const cylRods = registerExplode(new THREE.Group(), new THREE.Vector3(0, 0, 0), {
          showOnlyExploded: true,
          scaleYWithExplode: true,
        });
        const cylRodLen = radius * 2 + 3.35;
        for (const rx of [-mod.length * 0.34, mod.length * 0.34]) {
          for (const rz of [-radius * 0.44, radius * 0.44]) {
            const rod = new THREE.Mesh(
              new THREE.CylinderGeometry(0.028, 0.028, cylRodLen, 8),
              guideRodMat
            );
            rod.position.set(rx, 0.1, rz);
            cylRods.add(rod);
          }
        }
        cutawayLayer.add(cylRods);

        registerExplode(upperHwGroup, new THREE.Vector3(0, 1.75, 0));
        registerExplode(lowerHwGroup, new THREE.Vector3(0, -1.55, 0));

        // Recessed circular docking bulkheads
        const recessedBayMat = new THREE.MeshStandardMaterial({
          map: textures.brushedMetalTex,
          color: 0xc2ddf8,
          roughness: 0.76,
          metalness: 0.16,
          side: THREE.DoubleSide,
          envMapIntensity: 0,
        });
        const copperPipeMat = new THREE.MeshStandardMaterial({
          color: 0xb85a40,
          roughness: 0.68,
          metalness: 0.24,
          envMapIntensity: 0,
        });

        for (const side of [-1, 1]) {
          const endX = side * (mod.length / 2);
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

          const goldBand = new THREE.Mesh(
            new THREE.TorusGeometry(radius * 1.015, 0.052, 12, 48),
            brassAnodizedMat
          );
          goldBand.rotation.y = Math.PI / 2;
          goldBand.position.x = endX + side * 0.08;
          modGroup.add(goldBand);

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

          for (let sp = 0; sp < 4; sp++) {
            const spoke = new THREE.Mesh(
              new THREE.BoxGeometry(0.04, 0.042, radius * 1.06),
              titaniumTrimMat
            );
            spoke.position.x = endX - side * 0.26;
            spoke.rotation.x = (sp / 4) * Math.PI;
            modGroup.add(spoke);
          }

          const innerCap = new THREE.Mesh(
            new THREE.CircleGeometry(radius * 0.89, 40),
            ringMat
          );
          innerCap.rotation.y = side === -1 ? Math.PI / 2 : -Math.PI / 2;
          innerCap.position.x = endX - side * 0.36;
          modGroup.add(innerCap);
        }

        if (modIdx > 0 && leftCollarLen > 0.75) {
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
            cutawayLayer.add(bottle);

            const cap = new THREE.Mesh(
              new THREE.CylinderGeometry(br * 1.06, br * 1.06, 0.07, 14),
              copperPipeMat
            );
            cap.position.set(pipeBaseX, pipeDeckY + bh + 0.02, bz);
            cutawayLayer.add(cap);
          }
          const manifoldTube = new THREE.Mesh(
            new THREE.TorusGeometry(0.45, 0.036, 8, 20, Math.PI * 0.55),
            copperPipeMat
          );
          manifoldTube.position.set(pipeBaseX + 0.38, pipeDeckY + 0.45, 0.48);
          manifoldTube.rotation.z = Math.PI * 0.95;
          cutawayLayer.add(manifoldTube);
        }
      } else if (mod.shape === 'spherical') {
        const radius = Math.min(mod.length, mod.width, mod.height) / 2;

        // Exterior full sphere + equatorial gold collar + meridian rib
        const sphFullMesh = new THREE.Mesh(
          new THREE.SphereGeometry(radius, 42, 32),
          isDamaged ? shellTintMat : hullOuterMat
        );
        sphFullMesh.castShadow = true;
        sphFullMesh.userData = { moduleId: mod.id };
        exteriorLayer.add(sphFullMesh);

        const extEqRing = new THREE.Mesh(
          new THREE.TorusGeometry(radius + 0.05, 0.09, 12, 48),
          kaptonGoldMat
        );
        extEqRing.rotation.x = Math.PI / 2;
        exteriorLayer.add(extEqRing);

        const extVertRing = new THREE.Mesh(
          new THREE.TorusGeometry(radius + 0.04, 0.06, 10, 44),
          ringMat
        );
        exteriorLayer.add(extVertRing);

        // Cutaway & Exploded Sphere:
        // 1) Upper Dome Cap (lifts +2.05m when exploded)
        const upperThetaEnd = Math.PI * 0.27;
        const sphUpperDome = registerExplode(new THREE.Group(), new THREE.Vector3(0, 2.05, 0));
        const upperOuter = new THREE.Mesh(
          new THREE.SphereGeometry(radius, 40, 16, 0, Math.PI * 2, 0, upperThetaEnd),
          shellTintMat
        );
        upperOuter.castShadow = true;
        sphUpperDome.add(upperOuter);

        const upperInner = new THREE.Mesh(
          new THREE.SphereGeometry(radius - 0.1, 36, 14, 0, Math.PI * 2, 0, upperThetaEnd),
          isDamaged ? shellTintMat : innerLinerMat
        );
        sphUpperDome.add(upperInner);

        const upperRimR = radius * Math.sin(upperThetaEnd);
        const upperRimY = radius * Math.cos(upperThetaEnd);
        const upperCollarRing = new THREE.Mesh(
          new THREE.TorusGeometry(upperRimR, 0.06, 12, 48),
          titaniumTrimMat
        );
        upperCollarRing.rotation.x = Math.PI / 2;
        upperCollarRing.position.y = upperRimY;
        sphUpperDome.add(upperCollarRing);
        cutawayLayer.add(sphUpperDome);

        // 2) Middle Rear Cutaway Wall + Equatorial Gold Ring
        const midCutWall = new THREE.Mesh(
          new THREE.SphereGeometry(
            radius,
            40,
            20,
            Math.PI * 0.62,
            Math.PI * 1.15,
            upperThetaEnd,
            Math.PI * 0.39
          ),
          shellTintMat
        );
        midCutWall.castShadow = true;
        midCutWall.userData = { moduleId: mod.id };
        cutawayLayer.add(midCutWall);

        const midInnerWall = new THREE.Mesh(
          new THREE.SphereGeometry(
            radius - 0.1,
            36,
            18,
            Math.PI * 0.64,
            Math.PI * 1.11,
            upperThetaEnd,
            Math.PI * 0.39
          ),
          isDamaged ? shellTintMat : innerLinerMat
        );
        cutawayLayer.add(midInnerWall);

        const eqRing = new THREE.Mesh(
          new THREE.TorusGeometry(radius + 0.05, 0.085, 12, 48),
          kaptonGoldMat
        );
        eqRing.rotation.x = Math.PI / 2;
        cutawayLayer.add(eqRing);

        const vertRing = new THREE.Mesh(
          new THREE.TorusGeometry(radius + 0.04, 0.055, 10, 44, Math.PI * 1.2),
          ringMat
        );
        cutawayLayer.add(vertRing);

        // 3) Lower Hemisphere Satellite Bowl (drops far down -2.5m when exploded!)
        const lowerThetaStart = Math.PI * 0.66;
        const sphLowerDome = registerExplode(new THREE.Group(), new THREE.Vector3(0, -2.5, 0));
        const lowerOuter = new THREE.Mesh(
          new THREE.SphereGeometry(
            radius,
            40,
            16,
            0,
            Math.PI * 2,
            lowerThetaStart,
            Math.PI - lowerThetaStart
          ),
          isDamaged ? shellTintMat : hullOuterMat
        );
        lowerOuter.castShadow = true;
        sphLowerDome.add(lowerOuter);

        const lowerInner = new THREE.Mesh(
          new THREE.SphereGeometry(
            radius - 0.1,
            36,
            14,
            0,
            Math.PI * 2,
            lowerThetaStart,
            Math.PI - lowerThetaStart
          ),
          isDamaged ? shellTintMat : innerLinerMat
        );
        sphLowerDome.add(lowerInner);

        const lowerRimR = radius * Math.sin(lowerThetaStart);
        const lowerRimY = radius * Math.cos(lowerThetaStart);
        const lowerCollarRing = new THREE.Mesh(
          new THREE.TorusGeometry(lowerRimR, 0.068, 12, 48),
          brassAnodizedMat
        );
        lowerCollarRing.rotation.x = Math.PI / 2;
        lowerCollarRing.position.y = lowerRimY;
        sphLowerDome.add(lowerCollarRing);

        // Lower propulsion / utility service pod beneath bottom bowl
        const bottomPod = new THREE.Mesh(
          new THREE.CylinderGeometry(radius * 0.32, radius * 0.24, 0.58, 24),
          ringMat
        );
        bottomPod.position.y = -radius - 0.22;
        sphLowerDome.add(bottomPod);

        const bottomGoldRing = new THREE.Mesh(
          new THREE.TorusGeometry(radius * 0.33, 0.045, 10, 28),
          brassAnodizedMat
        );
        bottomGoldRing.rotation.x = Math.PI / 2;
        bottomGoldRing.position.y = -radius - 0.05;
        sphLowerDome.add(bottomGoldRing);
        cutawayLayer.add(sphLowerDome);

        // 4) Connecting structural vertical guide rods & intermediate ring frames when exploded
        const sphRods = registerExplode(new THREE.Group(), new THREE.Vector3(0, -0.22, 0), {
          showOnlyExploded: true,
          scaleYWithExplode: true,
        });
        const rodCircleR = radius * 0.68;
        const sphRodLen = radius * 1.15 + 4.55;
        for (let i = 0; i < 6; i++) {
          const ang = (i / 6) * Math.PI * 2 + Math.PI / 6;
          const rod = new THREE.Mesh(
            new THREE.CylinderGeometry(0.036, 0.036, sphRodLen, 10),
            guideRodMat
          );
          rod.position.set(Math.cos(ang) * rodCircleR, 0, Math.sin(ang) * rodCircleR);
          sphRods.add(rod);
        }
        for (const ringY of [-radius * 0.55 - 1.05, radius * 0.55 + 0.85]) {
          const frameRing = new THREE.Mesh(
            new THREE.TorusGeometry(rodCircleR, 0.044, 10, 42),
            titaniumTrimMat
          );
          frameRing.rotation.x = Math.PI / 2;
          frameRing.position.y = ringY;
          sphRods.add(frameRing);
        }
        cutawayLayer.add(sphRods);

        registerExplode(upperHwGroup, new THREE.Vector3(0, 2.05, 0));
        registerExplode(lowerHwGroup, new THREE.Vector3(0, -2.5, 0));
      } else {
        // Rectangular & Square modules: proper aerospace roof canopy, end frames, lower skid chassis, & full animated explosion
        const boxGeo = new THREE.BoxGeometry(mod.length, mod.height, mod.width);
        const boxMesh = new THREE.Mesh(boxGeo, isDamaged ? shellTintMat : hullOuterMat);
        boxMesh.castShadow = true;
        boxMesh.receiveShadow = true;
        boxMesh.userData = { moduleId: mod.id };
        exteriorLayer.add(boxMesh);

        for (const sx of [-1, 1]) {
          const band = new THREE.Mesh(
            new THREE.BoxGeometry(0.28, mod.height + 0.08, mod.width + 0.08),
            kaptonGoldMat
          );
          band.position.x = sx * (mod.length / 2 - 0.22);
          exteriorLayer.add(band);
        }

        // Cutaway & Exploded structural frame
        cutawayLayer.add(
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
              opacity: 0.45,
            })
          )
        );

        // Rear solid light-blue wall + metallic inner acoustic liner
        const backWall = new THREE.Mesh(
          new THREE.BoxGeometry(mod.length, mod.height, 0.16),
          shellTintMat
        );
        backWall.position.z = -mod.width / 2;
        backWall.castShadow = true;
        backWall.receiveShadow = true;
        backWall.userData = { moduleId: mod.id };
        cutawayLayer.add(backWall);

        const innerBack = new THREE.Mesh(
          new THREE.BoxGeometry(mod.length - 0.16, mod.height - 0.18, 0.04),
          innerFlatWallMat
        );
        innerBack.position.z = -mod.width / 2 + 0.1;
        cutawayLayer.add(innerBack);

        // Left & Right structural partial end walls & corner columns + gold end trim collars
        const endWallDepth = mod.width * 0.46;
        for (const sx of [-1, 1]) {
          const endX = sx * (mod.length / 2);
          const endWall = new THREE.Mesh(
            new THREE.BoxGeometry(0.16, mod.height, endWallDepth),
            isDamaged ? shellTintMat : hullOuterMat
          );
          endWall.position.set(endX, 0, -mod.width / 2 + endWallDepth / 2);
          endWall.castShadow = true;
          cutawayLayer.add(endWall);

          const endInner = new THREE.Mesh(
            new THREE.BoxGeometry(0.04, mod.height - 0.18, endWallDepth - 0.12),
            innerFlatWallMat
          );
          endInner.position.set(endX - sx * 0.1, 0, -mod.width / 2 + endWallDepth / 2 + 0.04);
          cutawayLayer.add(endInner);

          // Front corner structural pillar
          const frontPost = new THREE.Mesh(
            new THREE.BoxGeometry(0.22, mod.height + 0.04, 0.22),
            titaniumTrimMat
          );
          frontPost.position.set(endX - sx * 0.05, 0, mod.width / 2 - 0.05);
          cutawayLayer.add(frontPost);

          // Recessed side docking collar ring on end walls
          const sideCollar = new THREE.Mesh(
            new THREE.TorusGeometry(Math.min(mod.height * 0.3, 0.95), 0.06, 10, 28),
            brassAnodizedMat
          );
          sideCollar.rotation.y = Math.PI / 2;
          sideCollar.position.set(endX + sx * 0.1, -0.1, -mod.width * 0.22);
          cutawayLayer.add(sideCollar);
        }

        // Structural rear pilasters
        for (const px of [-mod.length / 2 + 0.12, 0, mod.length / 2 - 0.12]) {
          const pilaster = new THREE.Mesh(
            new THREE.BoxGeometry(0.2, mod.height + 0.04, 0.24),
            ringMat
          );
          pilaster.position.set(px, 0, -mod.width / 2 + 0.06);
          cutawayLayer.add(pilaster);
        }

        // 1) Top Ribbed Aerospace Roof Canopy Frame (sits cleanly on top in cutaway, lifts +2.25m in exploded!)
        const boxRoofGroup = registerExplode(new THREE.Group(), new THREE.Vector3(0, 2.25, 0));
        const roofY = mod.height / 2 + 0.06;

        for (const sz of [-mod.width / 2 + 0.08, mod.width / 2 - 0.08]) {
          const longBeam = new THREE.Mesh(
            new THREE.BoxGeometry(mod.length + 0.22, 0.14, 0.22),
            titaniumTrimMat
          );
          longBeam.position.set(0, roofY, sz);
          boxRoofGroup.add(longBeam);
        }
        for (const sx of [-mod.length / 2, mod.length / 2]) {
          const endBeam = new THREE.Mesh(
            new THREE.BoxGeometry(0.22, 0.14, mod.width + 0.18),
            titaniumTrimMat
          );
          endBeam.position.set(sx, roofY, 0);
          boxRoofGroup.add(endBeam);
        }

        const ribCount = Math.max(4, Math.floor(mod.length / 2.4));
        for (let r = 1; r < ribCount; r++) {
          const rx = -mod.length / 2 + (r / ribCount) * mod.length;
          const crossRib = new THREE.Mesh(
            new THREE.BoxGeometry(0.14, 0.11, mod.width + 0.06),
            ringMat
          );
          crossRib.position.set(rx, roofY + 0.01, 0);
          boxRoofGroup.add(crossRib);
        }

        const roofSpine = new THREE.Mesh(
          new THREE.BoxGeometry(mod.length - 0.18, 0.13, Math.min(0.65, mod.width * 0.12)),
          ringMat
        );
        roofSpine.position.set(0, roofY + 0.04, -Math.min(0.45, mod.width * 0.08));
        boxRoofGroup.add(roofSpine);

        for (const sz of [-mod.width / 2 - 0.02, mod.width / 2 + 0.02]) {
          const gRail = new THREE.Mesh(
            new THREE.BoxGeometry(mod.length + 0.24, 0.045, 0.055),
            brassAnodizedMat
          );
          gRail.position.set(0, roofY - 0.06, sz);
          boxRoofGroup.add(gRail);
        }
        for (const sx of [-mod.length / 2 - 0.08, mod.length / 2 + 0.08]) {
          const gSideRail = new THREE.Mesh(
            new THREE.BoxGeometry(0.055, 0.045, mod.width + 0.08),
            brassAnodizedMat
          );
          gSideRail.position.set(sx, roofY - 0.06, 0);
          boxRoofGroup.add(gSideRail);
        }

        const roofLed = new THREE.Mesh(
          new THREE.BoxGeometry(mod.length * 0.72, 0.04, 0.18),
          ledStripMat
        );
        roofLed.position.set(0, roofY - 0.07, 0);
        boxRoofGroup.add(roofLed);

        const skylightGlass = new THREE.Mesh(
          new THREE.BoxGeometry(mod.length - 0.28, 0.03, mod.width - 0.28),
          new THREE.MeshStandardMaterial({
            color: 0x93c5fd,
            transparent: true,
            opacity: 0.14,
            roughness: 0.65,
            depthWrite: false,
            envMapIntensity: 0,
          })
        );
        skylightGlass.position.set(0, roofY + 0.02, 0);
        skylightGlass.userData = { ignoreRaycast: true };
        boxRoofGroup.add(skylightGlass);
        cutawayLayer.add(boxRoofGroup);

        // 2) Lower Sub-Floor Utility Skid Chassis (drops -1.55m when exploded)
        const boxLowerChassis = registerExplode(new THREE.Group(), new THREE.Vector3(0, -1.55, 0));
        const baseY = -mod.height / 2 - 0.12;
        for (const sz of [-mod.width * 0.36, mod.width * 0.36]) {
          const skidBeam = new THREE.Mesh(
            new THREE.BoxGeometry(mod.length + 0.22, 0.16, 0.28),
            ringMat
          );
          skidBeam.position.set(0, baseY, sz);
          boxLowerChassis.add(skidBeam);
        }
        for (const sx of [-mod.length * 0.42, 0, mod.length * 0.42]) {
          const crossBeam = new THREE.Mesh(
            new THREE.BoxGeometry(0.24, 0.14, mod.width + 0.14),
            titaniumTrimMat
          );
          crossBeam.position.set(sx, baseY - 0.02, 0);
          boxLowerChassis.add(crossBeam);
        }
        const frontSillTrim = new THREE.Mesh(
          new THREE.BoxGeometry(mod.length + 0.16, 0.12, 0.16),
          brassAnodizedMat
        );
        frontSillTrim.position.set(0, baseY + 0.06, mod.width / 2 + 0.04);
        boxLowerChassis.add(frontSillTrim);
        cutawayLayer.add(boxLowerChassis);

        // 3) Front Cutaway Portal Frame (slides +1.45m forward when exploded)
        const boxFrontFrame = registerExplode(
          new THREE.Group(),
          new THREE.Vector3(0, 0, 1.45),
          { showOnlyExploded: true }
        );
        const frontZ = mod.width / 2 + 0.05;
        for (const fy of [-mod.height / 2 + 0.08, mod.height / 2 - 0.08]) {
          const tie = new THREE.Mesh(
            new THREE.BoxGeometry(mod.length + 0.08, 0.1, 0.1),
            titaniumTrimMat
          );
          tie.position.set(0, fy, frontZ);
          boxFrontFrame.add(tie);
        }
        for (const fx of [-mod.length / 2, mod.length / 2]) {
          const st = new THREE.Mesh(
            new THREE.BoxGeometry(0.1, mod.height, 0.1),
            brassAnodizedMat
          );
          st.position.set(fx, 0, frontZ);
          boxFrontFrame.add(st);
        }
        cutawayLayer.add(boxFrontFrame);

        // 4) Vertical Corner Connecting Guide Rods (visible when exploded)
        const boxRods = registerExplode(new THREE.Group(), new THREE.Vector3(0, 0.35, 0), {
          showOnlyExploded: true,
          scaleYWithExplode: true,
        });
        const boxRodLen = mod.height + 3.95;
        for (const rx of [-mod.length / 2 + 0.06, mod.length / 2 - 0.06]) {
          for (const rz of [-mod.width / 2 + 0.06, mod.width / 2 - 0.06]) {
            const rod = new THREE.Mesh(
              new THREE.CylinderGeometry(0.036, 0.036, boxRodLen, 10),
              guideRodMat
            );
            rod.position.set(rx, 0, rz);
            boxRods.add(rod);
          }
        }
        cutawayLayer.add(boxRods);

        registerExplode(upperHwGroup, new THREE.Vector3(0, 2.25, 0));
        registerExplode(lowerHwGroup, new THREE.Vector3(0, -1.55, 0));
      }

      // Deck Floor (always visible, bright non-glaring metallic floor)
      textures.floorTex.repeat.set(
        Math.max(1, Math.round(envBox.halfLength * 0.8)),
        Math.max(1, Math.round(envBox.halfWidth * 0.8))
      );
      const deck = new THREE.Mesh(
        new THREE.BoxGeometry(envBox.halfLength * 2 - 0.04, 0.14, envBox.halfWidth * 2 - 0.04),
        new THREE.MeshStandardMaterial({
          map: textures.floorTex,
          color: 0xdce6f2,
          roughness: 0.78,
          metalness: 0.16,
          envMapIntensity: 0,
        })
      );
      deck.position.y = envBox.deckOffsetFromCenterY - 0.07;
      deck.receiveShadow = true;
      deck.userData = { moduleId: mod.id };
      modGroup.add(deck);

      // Per-module bright overhead interior lights (evenly lights front & back rows of zones)
      if (!compact) {
        const ceilingY = envBox.deckOffsetFromCenterY + Math.min(2.15, envBox.maxHeight - 0.15);
        for (const lx of [-envBox.halfLength * 0.42, envBox.halfLength * 0.42]) {
          const fillPt = new THREE.PointLight(0xfffef8, 1.35, 18, 0.75);
          fillPt.position.set(lx, ceilingY, 0.35);
          modGroup.add(fillPt);
        }
      }

      const modOutline = new THREE.LineSegments(
        new THREE.EdgesGeometry(
          new THREE.BoxGeometry(mod.length + 0.34, mod.height + 0.34, mod.width + 0.34)
        ),
        new THREE.LineBasicMaterial({ color: theme === 'light' ? 0x2b82d9 : 0x6b9fe8 })
      );
      modOutline.visible = false;
      modOutline.userData = { ignoreRaycast: true };
      moduleOutlines.set(mod.id, modOutline);
      modGroup.add(modOutline);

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
            lowerHwGroup.add(strut);

            const collar = new THREE.Mesh(
              new THREE.CylinderGeometry(0.18, 0.18, 0.16, 12),
              kaptonGoldMat
            );
            collar.position.set(lx, envBox.deckOffsetFromCenterY - 0.25, lz);
            lowerHwGroup.add(collar);

            const footpad = new THREE.Mesh(
              new THREE.CylinderGeometry(0.36, 0.44, 0.12, 16),
              titaniumTrimMat
            );
            footpad.position.set(lx, envBox.deckOffsetFromCenterY - legHeight, lz);
            lowerHwGroup.add(footpad);
          }
        }
        if (modIdx === 0) {
          buildSurfaceCommsRoofArray(upperHwGroup, mod.length, mod.height, textures);
        }
      } else if (modIdx === 0) {
        buildOrbitalSatelliteHardware(modGroup, mod.length, mod.height, textures, {
          width: mod.width,
          shape: mod.shape,
          upperGroup: upperHwGroup,
          lowerGroup: lowerHwGroup,
        });
      } else {
        const subSpine = new THREE.Mesh(
          new THREE.BoxGeometry(mod.length * 0.68, 0.08, 0.26),
          titaniumTrimMat
        );
        subSpine.position.set(0, mod.height * 0.5 + 0.06, -0.18);
        upperHwGroup.add(subSpine);
      }

      // Interior Zones (built once per design change; conflict & selection update in-place in <1ms)
      for (const zone of modZones) {
        const zGroup = buildDetailedZoneDiorama(
          zone,
          env,
          false,
          false,
          false,
          false,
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

      // Hatches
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

    // Connecting Tunnels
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
      if (conn.status === 'detached') continue;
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
      const tunnelMat = new THREE.MeshStandardMaterial({
        map: textures.hullTex,
        normalMap: textures.hullNormalTex,
        normalScale: new THREE.Vector2(0.7, 0.7),
        color: isConnFault ? 0xdc6262 : isConnClosed ? 0xd9a441 : 0xe8f3ff,
        roughness: 0.8,
        metalness: 0.14,
        envMapIntensity: 0,
      });

      const tunnelGroup = registerLayer(new THREE.Group(), 'connected');
      tunnelGroup.position.copy(startPt).lerp(endPt, 0.5);
      tunnelGroup.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), u);

      const tunnelRadius = 0.94;
      const tunnel = new THREE.Mesh(
        new THREE.CylinderGeometry(tunnelRadius, tunnelRadius, tunnelLen, 36, 1, false),
        tunnelMat
      );
      tunnelGroup.add(tunnel);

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
        new THREE.CylinderGeometry(
          tunnelRadius + 0.065,
          tunnelRadius + 0.065,
          Math.min(0.28, visibleCollarSpan * 0.28),
          32
        ),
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

    // Bind fast in-place handlers for view mode and conflict/selection toggles
    ctx.applyViewStyle = (style: View3DStyle) => {
      for (let i = 0; i < viewLayers.length; i++) {
        const entry = viewLayers[i];
        if (entry.layer === 'exterior') {
          entry.obj.visible = style === 'exterior';
        } else if (entry.layer === 'cutaway') {
          entry.obj.visible = style !== 'exterior';
        } else {
          entry.obj.visible = style !== 'exploded';
        }
      }
      design.modules.forEach((mod, modIdx) => {
        const offsetEntry = moduleOffsets.get(mod.id);
        if (!offsetEntry) return;
        const shift =
          style === 'exploded' ? (modIdx - (design.modules.length - 1) / 2) * 3.4 : 0;
        offsetEntry.targetX = mod.x + shift;
      });
      explodeAnim.target = style === 'exploded' ? 1 : 0;
      requestRender();
    };

    ctx.applyConflictAndSelection = () => {
      const s = propsRef.current.score;
      const conflictOnly = propsRef.current.conflictFocusOnly;
      const selZone = propsRef.current.selectedZoneId;
      const selMod = propsRef.current.selectedModuleId;

      const critSet = new Set<string>([...s.overlappingZoneIds, ...s.outOfBoundsZoneIds]);
      const warnSet = new Set<string>();
      for (const issue of s.issues) {
        for (const id of issue.affectedIds) {
          if (issue.severity === 'critical') critSet.add(id);
          else warnSet.add(id);
        }
      }

      zoneGroups.forEach((zGroup, zoneId) => {
        const isSel = selZone === zoneId;
        const isCrit = critSet.has(zoneId);
        const isWarn = warnSet.has(zoneId);
        const dim = conflictOnly && !isCrit && !isWarn && !isSel;

        const ud = zGroup.userData as {
          padMesh?: THREE.Mesh;
          padBaseHex?: number;
          outlineLine?: THREE.LineSegments;
          zoneMaterials?: Array<{
            mat: THREE.Material;
            origOpacity: number;
            origTransparent: boolean;
            origDepthWrite: boolean;
            origEmissiveIntensity: number;
          }>;
        };

        if (ud.outlineLine) {
          ud.outlineLine.visible = isSel || isCrit || isWarn;
          (ud.outlineLine.material as THREE.LineBasicMaterial).color.setHex(
            isSel ? 0x38bdf8 : 0xef4444
          );
        }

        if (ud.padMesh) {
          const padMat = ud.padMesh.material as THREE.MeshStandardMaterial;
          padMat.color.setHex(
            isCrit || isWarn ? 0xdc6262 : isSel ? 0x38bdf8 : ud.padBaseHex ?? 0x303b4a
          );
          padMat.opacity = dim ? 0.08 : isCrit || isWarn || isSel ? 0.54 : 0.42;
          padMat.depthWrite = false;
        }

        if (ud.zoneMaterials) {
          for (let i = 0; i < ud.zoneMaterials.length; i++) {
            const entry = ud.zoneMaterials[i];
            const mat = entry.mat;
            const nextTransparent = dim || entry.origTransparent;
            if (mat.transparent !== nextTransparent) {
              mat.transparent = nextTransparent;
              mat.needsUpdate = true;
            }
            mat.opacity = dim ? Math.min(0.16, entry.origOpacity * 0.16) : entry.origOpacity;
            mat.depthWrite = dim ? false : entry.origDepthWrite;
            const stdMat = mat as THREE.MeshStandardMaterial;
            if (typeof stdMat.emissiveIntensity === 'number') {
              stdMat.emissiveIntensity = dim
                ? entry.origEmissiveIntensity * 0.12
                : entry.origEmissiveIntensity;
            }
          }
        }
      });

      moduleOutlines.forEach((outline, modId) => {
        outline.visible = selMod === modId && !selZone;
      });

      const activeMod = design.modules.find((m) => m.id === selMod) ?? design.modules[0];
      if (activeMod) {
        const activeEnv = getModuleUsableEnvelope(activeMod);
        moduleLight.position.set(
          activeMod.x,
          activeMod.y + activeEnv.deckOffsetFromCenterY + 1.85,
          activeMod.z + 0.35
        );
      }

      requestRender();
    };

    ctx.applyViewStyle(currentStyle);
    ctx.applyConflictAndSelection();
  }, [design, score, theme, compact]);

  // Effect C: Instant 0ms switch between Exterior / Cutaway / Exploded (with smooth explode animation)
  useEffect(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;
    ctx.applyViewStyle?.(view3DStyle);
  }, [view3DStyle]);

  // Effect D: Instant <1ms Conflict Focus & Selection update (zero scene rebuild)
  useEffect(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;
    ctx.applyConflictAndSelection?.();
  }, [conflictFocusOnly, selectedZoneId, selectedModuleId, score, theme]);

  // Effect E: Instant 3D floating label sync
  useEffect(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;
    ctx.updateProjectedLabels?.(false);
  }, [showLabels3D, conflictFocusOnly, selectedZoneId, view3DStyle]);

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
