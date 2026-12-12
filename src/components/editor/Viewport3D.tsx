import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { resolveEffectiveProfile } from '../../data/rules';
import { ZONE_CATALOG } from '../../data/zoneCatalog';
import {
  getEffectiveFootprint,
  getModuleUsableEnvelope,
  getZoneBox2D,
} from '../../engine/geometryEngine';
import { useHabitatStore } from '../../store/useHabitatStore';
import {
  buildMissionEnvironmentGroup,
  buildModuleHullMesh,
  buildOrbitalSatelliteHardware,
  buildZoneDiorama,
  getCachedTextures,
} from '../../three/sceneBuilders3D';
import { HabitatDesign, ZoneType } from '../../types/habitat';

interface Viewport3DProps {
  designOverride?: HabitatDesign;
  readOnly?: boolean;
  onContextMenuAction?: (payload: {
    clientX: number;
    clientY: number;
    zoneId: string | null;
    moduleId: string;
    worldX: number;
    worldZ: number;
  }) => void;
}

function detectSoftwareWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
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

export const Viewport3D: React.FC<Viewport3DProps> = ({
  designOverride,
  readOnly = false,
  onContextMenuAction,
}) => {
  const storeDesign = useHabitatStore((s) => s.design);
  const storeReport = useHabitatStore((s) => s.report);
  const view3DStyle = useHabitatStore((s) => s.view3DStyle);
  const viewportTool = useHabitatStore((s) => s.viewportTool);
  const insideMode = useHabitatStore((s) => s.insideMode);
  const showLabels3D = useHabitatStore((s) => s.showLabels3D);
  const isolateConflicts = useHabitatStore((s) => s.isolateConflicts);
  const cameraResetNonce = useHabitatStore((s) => s.cameraResetNonce);
  const selectedModuleId = useHabitatStore((s) => s.selectedModuleId);
  const selectedZoneId = useHabitatStore((s) => s.selectedZoneId);
  const hoveredZoneId = useHabitatStore((s) => s.hoveredZoneId);
  const activeSimulation = useHabitatStore((s) => s.activeSimulation);

  const selectZone = useHabitatStore((s) => s.selectZone);
  const selectModule = useHabitatStore((s) => s.selectModule);
  const setHoveredZoneId = useHabitatStore((s) => s.setHoveredZoneId);
  const updateZone = useHabitatStore((s) => s.updateZone);
  const commitZoneHistorySnapshot = useHabitatStore((s) => s.commitZoneHistorySnapshot);
  const addZone = useHabitatStore((s) => s.addZone);

  const activeDesign =
    designOverride ??
    (activeSimulation ? activeSimulation.simulatedDesign : storeDesign);
  const activeReport =
    activeSimulation && !designOverride ? activeSimulation.simulatedReport : storeReport;

  const mountRef = useRef<HTMLDivElement | null>(null);
  const labelRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [dragValid, setDragValid] = useState<{ valid: boolean; message: string } | null>(null);

  const violationZoneIds = useMemo(() => {
    const ids = new Set<string>();
    activeReport.violations.forEach((v) => v.affectedIds.forEach((id) => ids.add(id)));
    return ids;
  }, [activeReport.violations]);

  const affectedSimZoneIds = useMemo(
    () => new Set(activeSimulation?.affectedZoneIds ?? []),
    [activeSimulation]
  );
  const affectedSimModIds = useMemo(
    () => new Set(activeSimulation?.affectedModuleIds ?? []),
    [activeSimulation]
  );

  // Mutable refs for 3D loop & drag without rebuilding scene
  const stateRef = useRef({
    design: activeDesign,
    viewportTool,
    insideMode,
    showLabels3D,
    selectedModuleId,
    selectedZoneId,
    readOnly,
  });
  stateRef.current = {
    design: activeDesign,
    viewportTool,
    insideMode,
    showLabels3D,
    selectedModuleId,
    selectedZoneId,
    readOnly,
  };

  const sceneRefs = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    renderer: THREE.WebGLRenderer;
    habitatGroup: THREE.Group;
    zoneGroups: Map<string, THREE.Group>;
    zoneColliders: THREE.Mesh[];
    moduleFloorPlanes: THREE.Mesh[];
    dragOutline: THREE.LineSegments;
    dragOutlineMat: THREE.LineBasicMaterial;
  } | null>(null);

  const dragStateRef = useRef<{
    active: boolean;
    zoneId: string;
    moduleId: string;
    offsetX: number;
    offsetZ: number;
    prevDesign: HabitatDesign;
    lastValidX: number;
    lastValidZ: number;
    isValid: boolean;
  } | null>(null);

  // Initialize Three.js renderer once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const w = container.clientWidth || 800;
    const h = container.clientHeight || 600;
    const pr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b0c10);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(44, w / h, 0.1, 350);
    camera.position.set(11.5, 9.5, 13.5);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minDistance = 2.4;
    controls.maxDistance = 42;
    controls.maxPolarAngle = Math.PI * 0.85;
    controls.target.set(0, 0.8, 0);
    controls.update();

    // 3-Point Lighting Rig
    const keyLight = new THREE.DirectionalLight(0xfff4e0, 2.2);
    keyLight.position.set(14, 22, 12);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.left = -22;
    keyLight.shadow.camera.right = 22;
    keyLight.shadow.camera.top = 22;
    keyLight.shadow.camera.bottom = -22;
    keyLight.shadow.bias = -0.0004;
    keyLight.shadow.normalBias = 0.015;
    keyLight.shadow.radius = 2.4;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x7cc4ff, 1.25);
    rimLight.position.set(-14, 8, -14);
    scene.add(rimLight);

    const hemiLight = new THREE.HemisphereLight(0x93c5fd, 0x1e293b, 0.55);
    scene.add(hemiLight);

    const habitatGroup = new THREE.Group();
    scene.add(habitatGroup);

    const dragOutlineGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 0.12, 1));
    const dragOutlineMat = new THREE.LineBasicMaterial({ color: 0x10b981 });
    const dragOutline = new THREE.LineSegments(dragOutlineGeo, dragOutlineMat);
    dragOutline.visible = false;
    scene.add(dragOutline);

    sceneRefs.current = {
      scene,
      camera,
      controls,
      renderer,
      habitatGroup,
      zoneGroups: new Map(),
      zoneColliders: [],
      moduleFloorPlanes: [],
      dragOutline,
      dragOutlineMat,
    };

    const keys: Record<string, boolean> = {};
    const onKeyDown = (e: KeyboardEvent) => {
      keys[e.code] = true;
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keys[e.code] = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    const onResize = () => {
      if (!container) return;
      const nw = container.clientWidth || 800;
      const nh = container.clientHeight || 600;
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    };
    window.addEventListener('resize', onResize);

    // Raycast interaction (Zero-teardown 3D dragging)
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const _proj = new THREE.Vector3();

    const getPointer = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    };

    const validateZonePosition = (
      zoneId: string,
      modId: string,
      nx: number,
      nz: number
    ): { valid: boolean; reason: string } => {
      const d = stateRef.current.design;
      const z = d.zones.find((item) => item.id === zoneId);
      const m = d.modules.find((item) => item.id === modId);
      if (!z || !m) return { valid: false, reason: 'Invalid module' };

      const env = getModuleUsableEnvelope(m);
      const { effLen, effWid } = getEffectiveFootprint(z);
      if (
        nx - effLen / 2 < -env.halfL - 0.04 ||
        nx + effLen / 2 > env.halfL + 0.04 ||
        nz - effWid / 2 < -env.halfW - 0.04 ||
        nz + effWid / 2 > env.halfW + 0.04
      ) {
        return { valid: false, reason: 'Outside hull wall bounds' };
      }

      const testZ = { ...z, x: nx, z: nz };
      const b1 = getZoneBox2D(testZ);
      for (const other of d.zones) {
        if (other.id === zoneId || other.moduleId !== modId) continue;
        const b2 = getZoneBox2D(other);
        if (
          Math.min(b1.maxX, b2.maxX) - Math.max(b1.minX, b2.minX) > 0.04 &&
          Math.min(b1.maxZ, b2.maxZ) - Math.max(b1.minZ, b2.minZ) > 0.04
        ) {
          return { valid: false, reason: `Collision with ${other.label}` };
        }
      }
      return { valid: true, reason: 'Valid placement' };
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button === 2) return;
      const sr = sceneRefs.current;
      if (!sr) return;
      getPointer(e.clientX, e.clientY);
      raycaster.setFromCamera(pointer, camera);

      const hits = raycaster.intersectObjects(sr.zoneColliders, false);
      if (hits.length > 0) {
        const hitZoneId = hits[0].object.userData.zoneId as string;
        const hitModId = hits[0].object.userData.moduleId as string;

        if (!stateRef.current.readOnly) {
          selectZone(hitZoneId);
        }

        if (
          !stateRef.current.readOnly &&
          stateRef.current.viewportTool === 'move' &&
          !stateRef.current.insideMode
        ) {
          const z = stateRef.current.design.zones.find((item) => item.id === hitZoneId);
          const m = stateRef.current.design.modules.find((item) => item.id === hitModId);
          if (z && m && !z.locked) {
            const floorHits = raycaster.intersectObjects(sr.moduleFloorPlanes, false);
            const fp = floorHits.find((fh) => fh.object.userData.moduleId === m.id);
            const worldHit = fp ? fp.point : hits[0].point;

            controls.enabled = false;
            dragStateRef.current = {
              active: true,
              zoneId: z.id,
              moduleId: m.id,
              offsetX: worldHit.x - m.x - z.x,
              offsetZ: worldHit.z - m.z - z.z,
              prevDesign: structuredClone(stateRef.current.design),
              lastValidX: z.x,
              lastValidZ: z.z,
              isValid: true,
            };
          }
        }
      } else if (!stateRef.current.readOnly) {
        const floorHits = raycaster.intersectObjects(sr.moduleFloorPlanes, false);
        if (floorHits.length > 0) {
          selectModule(floorHits[0].object.userData.moduleId as string);
        } else {
          selectZone(null);
        }
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const sr = sceneRefs.current;
      if (!sr) return;
      getPointer(e.clientX, e.clientY);
      raycaster.setFromCamera(pointer, camera);

      const ds = dragStateRef.current;
      if (ds?.active) {
        const floorHits = raycaster.intersectObjects(sr.moduleFloorPlanes, false);
        const fp = floorHits.find((fh) => fh.object.userData.moduleId === ds.moduleId) ?? floorHits[0];
        if (!fp) return;

        const mod = stateRef.current.design.modules.find((m) => m.id === ds.moduleId);
        const zone = stateRef.current.design.zones.find((z) => z.id === ds.zoneId);
        if (!mod || !zone) return;

        const rawX = fp.point.x - mod.x - ds.offsetX;
        const rawZ = fp.point.z - mod.z - ds.offsetZ;
        const snap = (v: number) => Math.round(v * 4) / 4;
        const nx = snap(rawX);
        const nz = snap(rawZ);

        const grp = sr.zoneGroups.get(zone.id);
        if (grp) {
          grp.position.set(nx, zone.y, nz);
        }

        const check = validateZonePosition(zone.id, mod.id, nx, nz);
        ds.isValid = check.valid;
        if (check.valid) {
          ds.lastValidX = nx;
          ds.lastValidZ = nz;
        }

        const { effLen, effWid } = getEffectiveFootprint(zone);
        sr.dragOutline.visible = true;
        sr.dragOutline.scale.set(effLen, 1, effWid);
        sr.dragOutline.position.set(mod.x + nx, 0.08, mod.z + nz);
        sr.dragOutlineMat.color.setHex(check.valid ? 0x10b981 : 0xf43f5e);
        setDragValid({ valid: check.valid, message: check.reason });
        return;
      }

      if (e.buttons !== 0) return;
      const hits = raycaster.intersectObjects(sr.zoneColliders, false);
      const nextHover = hits.length > 0 ? (hits[0].object.userData.zoneId as string) : null;
      renderer.domElement.style.cursor = nextHover ? 'pointer' : 'grab';
      if (!stateRef.current.readOnly) {
        setHoveredZoneId(nextHover);
      }
    };

    const onPointerUp = () => {
      const ds = dragStateRef.current;
      const sr = sceneRefs.current;
      if (ds?.active && sr) {
        controls.enabled = true;
        sr.dragOutline.visible = false;
        setDragValid(null);

        const finalX = ds.isValid ? ds.lastValidX : ds.lastValidX;
        const finalZ = ds.isValid ? ds.lastValidZ : ds.lastValidZ;
        const zone = stateRef.current.design.zones.find((z) => z.id === ds.zoneId);
        const grp = sr.zoneGroups.get(ds.zoneId);
        if (grp && zone) {
          grp.position.set(finalX, zone.y, finalZ);
        }
        updateZone(ds.zoneId, { x: finalX, z: finalZ }, true);
        commitZoneHistorySnapshot(ds.prevDesign);
        dragStateRef.current = null;
      }
    };

    const onContextMenu = (e: MouseEvent) => {
      if (stateRef.current.readOnly || !onContextMenuAction) return;
      e.preventDefault();
      const sr = sceneRefs.current;
      if (!sr) return;
      getPointer(e.clientX, e.clientY);
      raycaster.setFromCamera(pointer, camera);

      const zoneHits = raycaster.intersectObjects(sr.zoneColliders, false);
      const floorHits = raycaster.intersectObjects(sr.moduleFloorPlanes, false);

      const modId =
        (zoneHits[0]?.object.userData.moduleId as string | undefined) ??
        (floorHits[0]?.object.userData.moduleId as string | undefined) ??
        stateRef.current.design.modules[0]?.id ??
        '';
      const mod = stateRef.current.design.modules.find((m) => m.id === modId);
      const pt = floorHits[0]?.point ?? zoneHits[0]?.point ?? new THREE.Vector3();

      onContextMenuAction({
        clientX: e.clientX,
        clientY: e.clientY,
        zoneId: (zoneHits[0]?.object.userData.zoneId as string | undefined) ?? null,
        moduleId: modId,
        worldX: mod ? Number((pt.x - mod.x).toFixed(2)) : 0,
        worldZ: mod ? Number((pt.z - mod.z).toFixed(2)) : 0,
      });
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('contextmenu', onContextMenu);

    const clock = new THREE.Clock();
    let frameId = 0;
    let disposed = false;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const st = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (st === gl.UNSIGNALED) frameId = window.setTimeout(poll, 5);
        else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const tick = () => {
      if (disposed) return;
      const dt = Math.min(clock.getDelta(), 0.08);
      const elapsed = clock.getElapsedTime();

      // Inside walkthrough WASD movement
      if (stateRef.current.insideMode) {
        const speed = 3.2 * dt;
        const fwd = new THREE.Vector3();
        camera.getWorldDirection(fwd);
        fwd.y = 0;
        fwd.normalize();
        const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();

        if (keys['KeyW'] || keys['ArrowUp']) {
          camera.position.addScaledVector(fwd, speed);
          controls.target.addScaledVector(fwd, speed);
        }
        if (keys['KeyS'] || keys['ArrowDown']) {
          camera.position.addScaledVector(fwd, -speed);
          controls.target.addScaledVector(fwd, -speed);
        }
        if (keys['KeyA'] || keys['ArrowLeft']) {
          camera.position.addScaledVector(right, -speed);
          controls.target.addScaledVector(right, -speed);
        }
        if (keys['KeyD'] || keys['ArrowRight']) {
          camera.position.addScaledVector(right, speed);
          controls.target.addScaledVector(right, speed);
        }
        if (keys['Space']) {
          camera.position.y += speed * 0.6;
          controls.target.y += speed * 0.6;
        }
        if (keys['ShiftLeft'] || keys['ShiftRight']) {
          camera.position.y = Math.max(0.8, camera.position.y - speed * 0.6);
          controls.target.y = Math.max(0.8, controls.target.y - speed * 0.6);
        }
      }

      controls.update();

      // Env animation callback stored on habitatGroup.userData
      const envUpdate = habitatGroup.userData.envUpdate as ((t: number) => void) | undefined;
      if (envUpdate) envUpdate(elapsed);

      // Update projected HTML zone labels
      const camDist = camera.position.distanceTo(controls.target);
      const showLbl =
        stateRef.current.showLabels3D &&
        camDist < 15 &&
        !stateRef.current.insideMode &&
        !dragStateRef.current?.active;

      const cw = container.clientWidth || w;
      const ch = container.clientHeight || h;

      stateRef.current.design.zones.forEach((z) => {
        const el = labelRefs.current[z.id];
        if (!el) return;
        const mod = stateRef.current.design.modules.find((m) => m.id === z.moduleId);
        if (!mod || !showLbl) {
          el.style.opacity = '0';
          return;
        }
        _proj.set(mod.x + z.x, mod.y + z.y + Math.min(z.height, 1.8) + 0.35, mod.z + z.z);
        _proj.project(camera);
        if (_proj.z > 1) {
          el.style.opacity = '0';
          return;
        }
        const sx = ((_proj.x + 1) * 0.5) * cw;
        const sy = ((-_proj.y + 1) * 0.5) * ch;
        el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
        el.style.opacity = '1';
      });

      renderer.render(scene, camera);

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    };

    if (isSoftwareGl) afterDraw(tick);
    else frameId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('contextmenu', onContextMenu);
      controls.dispose();
      envTarget.dispose();
      dragOutlineGeo.dispose();
      dragOutlineMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      sceneRefs.current = null;
    };
  }, []);

  // Rebuild 3D habitat meshes cleanly when design / view3DStyle / highlights change
  useEffect(() => {
    const sr = sceneRefs.current;
    if (!sr) return;

    while (sr.habitatGroup.children.length > 0) {
      const child = sr.habitatGroup.children[0];
      sr.habitatGroup.remove(child);
    }
    sr.zoneGroups.clear();
    sr.zoneColliders = [];
    sr.moduleFloorPlanes = [];

    const tex = getCachedTextures(sr.renderer.capabilities.getMaxAnisotropy());
    const rules = resolveEffectiveProfile(activeDesign.mission.customThresholds);

    // Environment backdrop
    const envBuilt = buildMissionEnvironmentGroup(activeDesign.mission.environment, tex);
    sr.habitatGroup.add(envBuilt.group);
    sr.habitatGroup.userData.envUpdate = envBuilt.update;

    // Modules & zones
    for (const mod of activeDesign.modules) {
      const modGroup = new THREE.Group();
      modGroup.position.set(mod.x, mod.y, mod.z);

      const isDamaged = mod.status !== 'active' || affectedSimModIds.has(mod.id);
      const { group: hull } = buildModuleHullMesh(mod, view3DStyle, tex, isDamaged);
      modGroup.add(hull);

      if (activeDesign.mission.environment === 'orbit') {
        modGroup.add(buildOrbitalSatelliteHardware(mod, tex));
      }

      // Invisible floor raycast plane for smooth dragging & right-click placement
      const env = getModuleUsableEnvelope(mod);
      const floorPlane = new THREE.Mesh(
        new THREE.PlaneGeometry(env.halfL * 2, env.halfW * 2),
        new THREE.MeshBasicMaterial({ visible: false })
      );
      floorPlane.rotation.x = -Math.PI / 2;
      floorPlane.position.y = 0.02;
      floorPlane.userData.moduleId = mod.id;
      modGroup.add(floorPlane);
      sr.moduleFloorPlanes.push(floorPlane);

      // Hatches
      const modHatches = activeDesign.hatches.filter((h) => h.moduleId === mod.id);
      for (const h of modHatches) {
        const hatchColor =
          h.status !== 'open' ? 0xef4444 : h.kind === 'external_exit' ? 0x10b981 : 0xf59e0b;
        const hatchFrame = new THREE.Mesh(
          new THREE.BoxGeometry(
            h.wallSide === 'north' || h.wallSide === 'south' ? h.width : 0.18,
            Math.min(h.height, 1.8),
            h.wallSide === 'east' || h.wallSide === 'west' ? h.width : 0.18
          ),
          new THREE.MeshStandardMaterial({
            color: hatchColor,
            emissive: hatchColor,
            emissiveIntensity: 0.35,
            roughness: 0.4,
          })
        );
        const hx =
          h.wallSide === 'east'
            ? env.halfL
            : h.wallSide === 'west'
              ? -env.halfL
              : h.offsetAlongWall;
        const hz =
          h.wallSide === 'south'
            ? env.halfW
            : h.wallSide === 'north'
              ? -env.halfW
              : h.offsetAlongWall;
        hatchFrame.position.set(hx, 0.9, hz);
        modGroup.add(hatchFrame);
      }

      // Zones inside module
      if (view3DStyle !== 'exterior') {
        const modZones = activeDesign.zones.filter((z) => z.moduleId === mod.id);
        for (const z of modZones) {
          const hasViolation = violationZoneIds.has(z.id);
          const isAffectedBySim = affectedSimZoneIds.has(z.id);
          const dimmed = isolateConflicts && !hasViolation && !isAffectedBySim;

          const diorama = buildZoneDiorama(z, mod, tex, rules, {
            selected: selectedZoneId === z.id,
            hovered: hoveredZoneId === z.id,
            hasViolation,
            dimmed,
            isAffectedBySim,
          });
          modGroup.add(diorama);
          sr.zoneGroups.set(z.id, diorama);

          const { effLen, effWid } = getEffectiveFootprint(z);
          const colMesh = new THREE.Mesh(
            new THREE.BoxGeometry(effLen, Math.min(z.height, 2.0), effWid),
            new THREE.MeshBasicMaterial({ visible: false })
          );
          colMesh.position.set(0, Math.min(z.height, 2.0) * 0.5, 0);
          colMesh.userData.zoneId = z.id;
          colMesh.userData.moduleId = mod.id;
          diorama.add(colMesh);
          sr.zoneColliders.push(colMesh);
        }
      }

      sr.habitatGroup.add(modGroup);
    }

    // Pressurized inter-module connection tunnels
    for (const conn of activeDesign.connections) {
      const mA = activeDesign.modules.find((m) => m.id === conn.fromModuleId);
      const mB = activeDesign.modules.find((m) => m.id === conn.toModuleId);
      const hA = activeDesign.hatches.find((h) => h.id === conn.fromHatchId);
      const hB = activeDesign.hatches.find((h) => h.id === conn.toHatchId);
      if (!mA || !mB || !hA || !hB) continue;

      const envA = getModuleUsableEnvelope(mA);
      const envB = getModuleUsableEnvelope(mB);

      const pA = new THREE.Vector3(
        mA.x + (hA.wallSide === 'east' ? envA.halfL : hA.wallSide === 'west' ? -envA.halfL : hA.offsetAlongWall),
        0.95,
        mA.z + (hA.wallSide === 'south' ? envA.halfW : hA.wallSide === 'north' ? -envA.halfW : hA.offsetAlongWall)
      );
      const pB = new THREE.Vector3(
        mB.x + (hB.wallSide === 'east' ? envB.halfL : hB.wallSide === 'west' ? -envB.halfL : hB.offsetAlongWall),
        0.95,
        mB.z + (hB.wallSide === 'south' ? envB.halfW : hB.wallSide === 'north' ? -envB.halfW : hB.offsetAlongWall)
      );

      const len = pA.distanceTo(pB);
      if (len > 0.1) {
        const mid = pA.clone().add(pB).multiplyScalar(0.5);
        const tunnel = new THREE.Mesh(
          new THREE.CylinderGeometry(conn.tunnelWidth * 0.55, conn.tunnelWidth * 0.55, len, 16),
          new THREE.MeshStandardMaterial({
            color: conn.status === 'open' ? 0x94a3b8 : 0xef4444,
            metalness: 0.72,
            roughness: 0.35,
            transparent: view3DStyle === 'cutaway',
            opacity: view3DStyle === 'cutaway' ? 0.42 : 1,
          })
        );
        tunnel.position.copy(mid);
        tunnel.quaternion.setFromUnitVectors(
          new THREE.Vector3(0, 1, 0),
          pB.clone().sub(pA).normalize()
        );
        sr.habitatGroup.add(tunnel);
      }
    }
  }, [
    activeDesign,
    view3DStyle,
    selectedZoneId,
    hoveredZoneId,
    isolateConflicts,
    violationZoneIds,
    affectedSimZoneIds,
    affectedSimModIds,
  ]);

  // Camera reset & Inside Walkthrough switch
  useEffect(() => {
    const sr = sceneRefs.current;
    if (!sr) return;

    if (insideMode) {
      const mod =
        activeDesign.modules.find((m) => m.id === selectedModuleId) ??
        activeDesign.modules[0];
      if (mod) {
        sr.camera.position.set(mod.x - 1.4, 1.6, mod.z + 0.2);
        sr.controls.target.set(mod.x + 1.5, 1.45, mod.z);
        sr.controls.update();
      }
    } else {
      const span = Math.max(12, activeDesign.modules.length * 9);
      sr.camera.position.set(span * 0.65, span * 0.52, span * 0.75);
      sr.controls.target.set(0, 0.7, 0);
      sr.controls.update();
    }
  }, [insideMode, cameraResetNonce]);

  // Support drag-and-drop from bottom ZoneTray directly onto 3D viewport
  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    if (readOnly) return;
    const type = e.dataTransfer.getData('application/x-habiforge-zone') as ZoneType;
    if (!type || !ZONE_CATALOG[type]) return;
    e.preventDefault();

    const sr = sceneRefs.current;
    if (!sr) return;
    const rect = sr.renderer.domElement.getBoundingClientRect();
    const ptr = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1
    );
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ptr, sr.camera);
    const hits = ray.intersectObjects(sr.moduleFloorPlanes, false);
    if (hits.length > 0) {
      const modId = hits[0].object.userData.moduleId as string;
      const mod = activeDesign.modules.find((m) => m.id === modId);
      if (mod) {
        addZone(type, modId, {
          x: Math.round((hits[0].point.x - mod.x) * 4) / 4,
          z: Math.round((hits[0].point.z - mod.z) * 4) / 4,
        });
        return;
      }
    }
    addZone(type);
  };

  return (
    <div
      className="relative h-full w-full overflow-hidden bg-[#0B0C10]"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('application/x-habiforge-zone')) {
          e.preventDefault();
        }
      }}
      onDrop={handleDrop}
    >
      <div ref={mountRef} className="h-full w-full" />

      {/* Live drag validation pill */}
      {dragValid && (
        <div
          className={`pointer-events-none absolute top-16 left-1/2 z-30 -translate-x-1/2 border px-3 py-1.5 text-xs font-medium ${
            dragValid.valid
              ? 'border-emerald-500/40 bg-emerald-950/90 text-emerald-200'
              : 'border-rose-500/50 bg-rose-950/90 text-rose-200'
          }`}
        >
          {dragValid.message}
        </div>
      )}

      {/* Projected 3D HTML Zone Labels */}
      <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
        {view3DStyle !== 'exterior' &&
          activeDesign.zones.map((z) => {
            const cat = ZONE_CATALOG[z.type];
            const isSel = selectedZoneId === z.id;
            const hasV = violationZoneIds.has(z.id);
            return (
              <div
                key={z.id}
                ref={(el) => {
                  labelRefs.current[z.id] = el;
                }}
                style={{ opacity: 0 }}
                className={`absolute top-0 left-0 whitespace-nowrap border px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                  hasV
                    ? 'border-rose-500/60 bg-[#140A0E]/92 text-rose-200'
                    : isSel
                      ? 'border-sky-400/70 bg-[#0A1320]/95 text-sky-100'
                      : 'border-zinc-700/80 bg-[#0E1015]/88 text-zinc-200'
                }`}
              >
                <span
                  className="mr-1 inline-block h-1.5 w-1.5"
                  style={{ backgroundColor: cat.color }}
                />
                {z.label}
              </div>
            );
          })}
      </div>
    </div>
  );
};
