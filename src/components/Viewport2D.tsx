import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { ZONE_CATALOG } from '@/src/data/zoneCatalog';
import { calculateValidBerthsForZone, computeSleepBerthGrid } from '@/src/engine/capacityEngine';
import {
  boxesOverlap3D,
  computeSmartCompartmentFacingDeg,
  findOverlappingModules,
  getEffectiveDimensions,
  getHatchLocalClearanceBox,
  getHatchWorldPosition,
  getModuleUsableEnvelope,
  getZoneLocalBounds3D,
  isZoneInsideModule,
} from '@/src/engine/geometryEngine';
import { evaluateEgressRoutes } from '@/src/engine/routeEngine';
import { ViewportContextMenuRequest } from '@/src/components/Viewport3D';
import { RulerLine, UITheme, ViewportTool } from '@/src/store/useHabitatStore';
import {
  HabitatDesign,
  ModuleSpec,
  ScoreSummary,
  ZoneSpec,
  ZoneType,
} from '@/src/types/habitat';

interface Viewport2DProps {
  design: HabitatDesign;
  score: ScoreSummary;
  gridSnap: boolean;
  showGrid?: boolean;
  theme?: UITheme;
  conflictFocusOnly: boolean;
  selectedModuleId: string | null;
  selectedZoneId: string | null;
  selectedHatchId: string | null;
  readOnly?: boolean;
  toolMode?: ViewportTool;
  showRoutes?: boolean;
  rulerLines?: RulerLine[];
  onAddRulerLine?: (line: Omit<RulerLine, 'id'>) => void;
  onUpdateRulerLine?: (lineId: string, patch: Partial<Omit<RulerLine, 'id'>>, recordHistory?: boolean) => void;
  onDeleteRulerLine?: (lineId: string) => void;
  onClearRulerLines?: () => void;
  onSelectModule: (id: string | null) => void;
  onSelectZone: (id: string | null) => void;
  onSelectHatch: (id: string | null) => void;
  onUpdateZone: (zoneId: string, patch: Partial<ZoneSpec>, recordHistory?: boolean) => void;
  onUpdateModule?: (moduleId: string, patch: Partial<ModuleSpec>, recordHistory?: boolean) => void;
  onDropNewZone?: (type: ZoneType, moduleId: string, coords: { x: number; z: number }) => void;
  onRequestContextMenu?: (menu: ViewportContextMenuRequest) => void;
}

const PX_PER_METER = 42;

export const Viewport2D: React.FC<Viewport2DProps> = ({
  design,
  score,
  gridSnap,
  showGrid = true,
  theme = 'dark',
  conflictFocusOnly,
  selectedModuleId,
  selectedZoneId,
  selectedHatchId,
  readOnly = false,
  toolMode = 'move',
  showRoutes = true,
  rulerLines: rulerLinesProp,
  onAddRulerLine,
  onUpdateRulerLine,
  onDeleteRulerLine,
  onClearRulerLines,
  onSelectModule,
  onSelectZone,
  onSelectHatch,
  onUpdateZone,
  onUpdateModule,
  onDropNewZone,
  onRequestContextMenu,
}) => {
  const isLight = theme === 'light';
  const svgRef = useRef<SVGSVGElement | null>(null);
  const worldGroupRef = useRef<SVGGElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [localRulerLines, setLocalRulerLines] = useState<RulerLine[]>([]);
  const effectiveRulerLines = rulerLinesProp ?? localRulerLines;
  const [activeRuler, setActiveRuler] = useState<{
    x1: number;
    z1: number;
    x2: number;
    z2: number;
    mode: 'drag' | 'click';
  } | null>(null);
  const [hoverRulerPt, setHoverRulerPt] = useState<{ x: number; z: number } | null>(null);
  const [hoveredRulerId, setHoveredRulerId] = useState<string | null>(null);
  const [editingRuler, setEditingRuler] = useState<{
    id: string;
    handle: 'p1' | 'p2';
    orig: RulerLine;
    current: RulerLine;
  } | null>(null);
  const [clearRulerConfirmOpen, setClearRulerConfirmOpen] = useState(false);

  const commitRulerLine = (line: Omit<RulerLine, 'id'>) => {
    if (onAddRulerLine) {
      onAddRulerLine(line);
    } else {
      setLocalRulerLines((prev) => [
        ...prev,
        {
          id: `ruler-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
          ...line,
        },
      ]);
    }
  };

  const saveUpdatedRulerLine = (lineId: string, patch: Partial<Omit<RulerLine, 'id'>>) => {
    if (onUpdateRulerLine) {
      onUpdateRulerLine(lineId, patch, true);
    } else {
      setLocalRulerLines((prev) =>
        prev.map((l) => (l.id === lineId ? { ...l, ...patch } : l))
      );
    }
  };

  const removeRulerLine = (lineId: string) => {
    setHoveredRulerId((prev) => (prev === lineId ? null : prev));
    if (onDeleteRulerLine) {
      onDeleteRulerLine(lineId);
    } else {
      setLocalRulerLines((prev) => prev.filter((l) => l.id !== lineId));
    }
  };

  const confirmClearRulerLines = () => {
    setClearRulerConfirmOpen(false);
    setActiveRuler(null);
    setHoveredRulerId(null);
    if (onClearRulerLines) {
      onClearRulerLines();
    } else {
      setLocalRulerLines([]);
    }
  };
  const [dragFeedback, setDragFeedback] = useState<{
    zoneId: string;
    status: 'valid' | 'warning' | 'invalid';
    message: string;
  } | null>(null);

  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{ startDist: number; startZoom: number } | null>(null);

  const dragStateRef = useRef<{
    mode: 'move' | 'resize' | 'pan' | 'move_module';
    zoneId?: string;
    moduleId?: string;
    startClientX: number;
    startClientY: number;
    origZone?: ZoneSpec;
    origMod?: ModuleSpec;
    origPan?: { x: number; y: number };
    lastAttemptMove?: { moduleId: string; x: number; z: number };
    lastAttemptModuleMove?: { x: number; z: number };
    lastAttemptSize?: { length: number; width: number };
    isDropValid?: boolean;
    moved?: boolean;
  } | null>(null);

  const bounding = useMemo(() => {
    if (design.modules.length === 0) {
      return { cx: 0, cz: 0, widthM: 18, heightM: 10 };
    }
    let minX = Infinity,
      maxX = -Infinity,
      minZ = Infinity,
      maxZ = -Infinity;
    for (const m of design.modules) {
      minX = Math.min(minX, m.x - m.length / 2);
      maxX = Math.max(maxX, m.x + m.length / 2);
      minZ = Math.min(minZ, m.z - m.width / 2);
      maxZ = Math.max(maxZ, m.z + m.width / 2);
    }
    return {
      cx: (minX + maxX) / 2,
      cz: (minZ + maxZ) / 2,
      widthM: Math.max(16, maxX - minX + 6),
      heightM: Math.max(10, maxZ - minZ + 6),
    };
  }, [design.modules]);

  const criticalIds = useMemo(() => {
    const s = new Set<string>([...score.overlappingZoneIds, ...score.outOfBoundsZoneIds]);
    score.issues.forEach((i) => {
      if (i.severity === 'critical') i.affectedIds.forEach((id) => s.add(id));
    });
    return s;
  }, [score]);

  const warningIds = useMemo(() => {
    const s = new Set<string>();
    score.issues.forEach((i) => {
      if (i.severity !== 'critical') i.affectedIds.forEach((id) => s.add(id));
    });
    return s;
  }, [score]);

  const blockedHatches = useMemo(() => new Set(score.blockedHatchIds), [score.blockedHatchIds]);

  const snapVal = (v: number) => (gridSnap ? Math.round(v * 4) / 4 : Number(v.toFixed(2)));
  const snapRulerVal = (v: number) =>
    gridSnap ? Math.round(v * 4) / 4 : Math.round(v * 20) / 20;

  useEffect(() => {
    if (toolMode !== 'ruler') {
      setActiveRuler(null);
      setHoverRulerPt(null);
    }
  }, [toolMode]);

  useEffect(() => {
    if (hoveredRulerId && !effectiveRulerLines.some((l) => l.id === hoveredRulerId)) {
      setHoveredRulerId(null);
    }
  }, [effectiveRulerLines, hoveredRulerId]);

  useEffect(() => {
    if (!activeRuler && !editingRuler && effectiveRulerLines.length === 0 && !clearRulerConfirmOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (clearRulerConfirmOpen) {
          setClearRulerConfirmOpen(false);
          return;
        }
        if (editingRuler) {
          setEditingRuler(null);
          return;
        }
        if (activeRuler) {
          setActiveRuler(null);
          return;
        }
      }
      if (
        (e.key === 'Backspace' || e.key === 'Delete') &&
        effectiveRulerLines.length > 0 &&
        (toolMode === 'ruler' || (hoveredRulerId && !selectedZoneId)) &&
        !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)
      ) {
        e.preventDefault();
        const targetId = hoveredRulerId ?? effectiveRulerLines[effectiveRulerLines.length - 1].id;
        removeRulerLine(targetId);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeRuler,
    editingRuler,
    effectiveRulerLines,
    toolMode,
    hoveredRulerId,
    selectedZoneId,
    clearRulerConfirmOpen,
    onDeleteRulerLine,
  ]);

  const applyOrthoConstraint = (
    x1: number,
    z1: number,
    rawX2: number,
    rawZ2: number,
    shiftKey: boolean
  ): { x: number; z: number } => {
    if (!shiftKey) {
      return { x: snapRulerVal(rawX2), z: snapRulerVal(rawZ2) };
    }
    const dx = rawX2 - x1;
    const dz = rawZ2 - z1;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.05) return { x: x1, z: z1 };
    const angle = Math.atan2(dz, dx);
    const snappedAngle = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
    return {
      x: snapRulerVal(x1 + Math.cos(snappedAngle) * dist),
      z: snapRulerVal(z1 + Math.sin(snappedAngle) * dist),
    };
  };

  const clientToWorldMeters = (clientX: number, clientY: number): { x: number; z: number } | null => {
    const svg = svgRef.current;
    const g = worldGroupRef.current;
    if (!svg || !g) return null;
    const ctm = g.getScreenCTM();
    if (!ctm) return null;
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const localPt = pt.matrixTransform(ctm.inverse());
    return {
      x: localPt.x / PX_PER_METER,
      z: localPt.y / PX_PER_METER,
    };
  };

  const evaluateCandidateDrag = (candidate: ZoneSpec, mod: ModuleSpec) => {
    const inside = isZoneInsideModule(candidate, mod);
    if (!inside.valid) {
      return {
        status: 'invalid' as const,
        message: `${inside.reason ?? 'Outside module hull'} — release to snap back`,
      };
    }
    const candBounds = getZoneLocalBounds3D(candidate);
    for (const other of design.zones) {
      if (other.id === candidate.id || other.moduleId !== mod.id) continue;
      if (boxesOverlap3D(candBounds, getZoneLocalBounds3D(other))) {
        return {
          status: 'invalid' as const,
          message: `Overlaps ${other.name} — release to snap back, keep dragging to empty spot`,
        };
      }
    }
    const testDesign: HabitatDesign = {
      ...design,
      zones: design.zones.map((z) => (z.id === candidate.id ? candidate : z)),
    };
    const egress = evaluateEgressRoutes(testDesign);
    const blockedByThis = egress.obstructions.find((o) =>
      o.obstructingZoneIds.includes(candidate.id)
    );
    if (blockedByThis) {
      const h = design.hatches.find((item) => item.id === blockedByThis.hatchId);
      return {
        status: 'warning' as const,
        message: `Warning: Obstructs ${h?.name ?? 'hatch doorway clearance'}`,
      };
    }
    if (candidate.type === 'sleep') {
      const berthRes = calculateValidBerthsForZone(candidate, mod, design.ruleProfile);
      return {
        status: berthRes.validBerths > 0 ? ('valid' as const) : ('warning' as const),
        message: `Fits ${berthRes.validBerths} crew berth(s)`,
      };
    }
    return { status: 'valid' as const, message: 'Clear spot — release to place' };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    if (activePointersRef.current.size === 2 && pinchRef.current) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (pinchRef.current.startDist > 5) {
        const nextZoom = Math.max(
          0.55,
          Math.min(2.5, Number((pinchRef.current.startZoom * (dist / pinchRef.current.startDist)).toFixed(2)))
        );
        setZoom(nextZoom);
      }
      return;
    }

    if (editingRuler) {
      const world = clientToWorldMeters(e.clientX, e.clientY);
      if (world) {
        const fixedX = editingRuler.handle === 'p1' ? editingRuler.orig.x2 : editingRuler.orig.x1;
        const fixedZ = editingRuler.handle === 'p1' ? editingRuler.orig.z2 : editingRuler.orig.z1;
        const nextPt = applyOrthoConstraint(fixedX, fixedZ, world.x, world.z, e.shiftKey);
        setEditingRuler((prev) =>
          prev
            ? {
                ...prev,
                current:
                  prev.handle === 'p1'
                    ? { ...prev.current, x1: nextPt.x, z1: nextPt.z }
                    : { ...prev.current, x2: nextPt.x, z2: nextPt.z },
              }
            : null
        );
        setHoverRulerPt(nextPt);
      }
      return;
    }

    if (toolMode === 'ruler') {
      const world = clientToWorldMeters(e.clientX, e.clientY);
      if (world) {
        if (activeRuler) {
          const end = applyOrthoConstraint(
            activeRuler.x1,
            activeRuler.z1,
            world.x,
            world.z,
            e.shiftKey
          );
          setActiveRuler((prev) => (prev ? { ...prev, x2: end.x, z2: end.z } : null));
          setHoverRulerPt(end);
        } else {
          setHoverRulerPt({ x: snapRulerVal(world.x), z: snapRulerVal(world.z) });
        }
      }
      return;
    }

    const ds = dragStateRef.current;
    if (!ds) return;

    const dxPx = e.clientX - ds.startClientX;
    const dyPx = e.clientY - ds.startClientY;
    const dxM = dxPx / (PX_PER_METER * zoom);
    const dzM = dyPx / (PX_PER_METER * zoom);

    if (ds.mode === 'pan' && ds.origPan) {
      setPan({ x: ds.origPan.x + dxPx, y: ds.origPan.y + dyPx });
      return;
    }

    if (ds.mode === 'move_module' && ds.origMod && ds.moduleId && !readOnly && onUpdateModule) {
      ds.moved = true;
      const nextX = snapVal(ds.origMod.x + dxM);
      const nextZ = snapVal(ds.origMod.z + dzM);
      const conflicts = findOverlappingModules(
        { ...ds.origMod, x: nextX, z: nextZ },
        design.modules,
        0.2
      );
      ds.lastAttemptModuleMove = { x: nextX, z: nextZ };
      ds.isDropValid = conflicts.length === 0;
      setDragFeedback(
        conflicts.length > 0
          ? {
              zoneId: ds.moduleId,
              status: 'invalid',
              message: `Overlaps ${conflicts[0].name} — release to snap back, keep dragging to open space`,
            }
          : {
              zoneId: ds.moduleId,
              status: 'valid',
              message: 'Clear spot — release to place module',
            }
      );
      onUpdateModule(ds.moduleId, { x: nextX, z: nextZ }, false);
      return;
    }

    if (!ds.origZone || !ds.origMod || !ds.zoneId || readOnly) return;
    ds.moved = true;

    if (ds.mode === 'move') {
      const worldX = ds.origMod.x + ds.origZone.x + dxM;
      const worldZ = ds.origMod.z + ds.origZone.z + dzM;

      let targetMod = ds.origMod;
      for (const m of design.modules) {
        if (
          worldX >= m.x - m.length / 2 &&
          worldX <= m.x + m.length / 2 &&
          worldZ >= m.z - m.width / 2 &&
          worldZ <= m.z + m.width / 2
        ) {
          targetMod = m;
          break;
        }
      }

      const nextX = snapVal(worldX - targetMod.x);
      const nextZ = snapVal(worldZ - targetMod.z);
      const candidate: ZoneSpec = {
        ...ds.origZone,
        moduleId: targetMod.id,
        x: nextX,
        z: nextZ,
      };
      const evalRes = evaluateCandidateDrag(candidate, targetMod);
      setDragFeedback({ zoneId: ds.zoneId, ...evalRes });
      ds.lastAttemptMove = { moduleId: targetMod.id, x: nextX, z: nextZ };
      ds.isDropValid = evalRes.status !== 'invalid';
      // Always allow moving freely across blocks while holding cursor
      onUpdateZone(ds.zoneId, ds.lastAttemptMove, false);
    } else if (ds.mode === 'resize') {
      const rotated = ds.origZone.rotationDeg === 90 || ds.origZone.rotationDeg === 270;
      const cat = ZONE_CATALOG[ds.origZone.type];
      const nextL = Math.max(
        cat.minLength,
        snapVal(ds.origZone.length + (rotated ? dzM : dxM) * 1.4)
      );
      const nextW = Math.max(
        cat.minWidth,
        snapVal(ds.origZone.width + (rotated ? dxM : dzM) * 1.4)
      );
      const candidate: ZoneSpec = { ...ds.origZone, length: nextL, width: nextW };
      const evalRes = evaluateCandidateDrag(candidate, ds.origMod);
      setDragFeedback({ zoneId: ds.zoneId, ...evalRes });
      ds.lastAttemptSize = { length: nextL, width: nextW };
      ds.isDropValid = evalRes.status !== 'invalid';
      onUpdateZone(ds.zoneId, ds.lastAttemptSize, false);
    }
  };

  const handlePointerUp = (e?: React.PointerEvent<SVGSVGElement>) => {
    if (e) {
      activePointersRef.current.delete(e.pointerId);
      if (activePointersRef.current.size < 2) {
        pinchRef.current = null;
      }
    } else {
      activePointersRef.current.clear();
      pinchRef.current = null;
    }

    if (editingRuler) {
      const { id, orig, current } = editingRuler;
      const dist = Math.hypot(current.x2 - current.x1, current.z2 - current.z1);
      const changed =
        current.x1 !== orig.x1 ||
        current.z1 !== orig.z1 ||
        current.x2 !== orig.x2 ||
        current.z2 !== orig.z2;
      if (dist >= 0.05 && changed) {
        saveUpdatedRulerLine(id, {
          x1: current.x1,
          z1: current.z1,
          x2: current.x2,
          z2: current.z2,
        });
      }
      setEditingRuler(null);
      return;
    }

    if (toolMode === 'ruler' && activeRuler) {
      const dist = Math.hypot(activeRuler.x2 - activeRuler.x1, activeRuler.z2 - activeRuler.z1);
      if (activeRuler.mode === 'drag') {
        if (dist >= 0.1) {
          commitRulerLine({
            x1: activeRuler.x1,
            z1: activeRuler.z1,
            x2: activeRuler.x2,
            z2: activeRuler.z2,
          });
          setActiveRuler(null);
        } else {
          setActiveRuler((prev) => (prev ? { ...prev, mode: 'click' } : null));
        }
      }
      return;
    }

    const ds = dragStateRef.current;
    if (ds?.moved && ds.mode === 'move_module' && ds.moduleId && ds.origMod && onUpdateModule) {
      if (ds.isDropValid && ds.lastAttemptModuleMove) {
        onUpdateModule(ds.moduleId, { x: ds.origMod.x, z: ds.origMod.z }, false);
        onUpdateModule(ds.moduleId, ds.lastAttemptModuleMove, true);
      } else {
        onUpdateModule(
          ds.moduleId,
          { x: ds.origMod.x, z: ds.origMod.z },
          false
        );
      }
    } else if (ds?.moved && ds.zoneId && ds.origZone) {
      if (ds.mode === 'move') {
        if (ds.isDropValid && ds.lastAttemptMove) {
          onUpdateZone(ds.zoneId, ds.lastAttemptMove, true);
        } else {
          onUpdateZone(
            ds.zoneId,
            { moduleId: ds.origZone.moduleId, x: ds.origZone.x, z: ds.origZone.z },
            false
          );
        }
      } else if (ds.mode === 'resize') {
        if (ds.isDropValid && ds.lastAttemptSize) {
          onUpdateZone(ds.zoneId, ds.lastAttemptSize, true);
        } else {
          onUpdateZone(
            ds.zoneId,
            { length: ds.origZone.length, width: ds.origZone.width },
            false
          );
        }
      }
    }
    dragStateRef.current = null;
    setDragFeedback(null);
  };

  const handleDropZone = (e: React.DragEvent<HTMLDivElement>) => {
    if (readOnly || !onDropNewZone) return;
    const zoneType = e.dataTransfer.getData('application/x-habiforge-zone') as ZoneType;
    if (!zoneType || !ZONE_CATALOG[zoneType]) return;
    e.preventDefault();

    const world = clientToWorldMeters(e.clientX, e.clientY);
    let targetMod =
      design.modules.find((m) => m.id === selectedModuleId) ?? design.modules[0];
    if (world) {
      for (const m of design.modules) {
        if (
          world.x >= m.x - m.length / 2 &&
          world.x <= m.x + m.length / 2 &&
          world.z >= m.z - m.width / 2 &&
          world.z <= m.z + m.width / 2
        ) {
          targetMod = m;
          break;
        }
      }
    }
    if (!targetMod) return;
    const env = getModuleUsableEnvelope(targetMod);
    const rawX = world ? world.x - targetMod.x : 0;
    const rawZ = world ? world.z - targetMod.z : 0;
    const clampedX = snapVal(Math.max(-env.halfLength + 0.8, Math.min(env.halfLength - 0.8, rawX)));
    const clampedZ = snapVal(Math.max(-env.halfWidth + 0.6, Math.min(env.halfWidth - 0.6, rawZ)));
    onDropNewZone(zoneType, targetMod.id, { x: clampedX, z: clampedZ });
  };

  const vbW = bounding.widthM * PX_PER_METER;
  const vbH = bounding.heightM * PX_PER_METER;
  const vbX = bounding.cx * PX_PER_METER - vbW / 2;
  const vbY = bounding.cz * PX_PER_METER - vbH / 2;

  return (
    <div
      className="relative h-full w-full overflow-hidden bg-hf-main select-none"
      onDragOver={(e) => {
        if (!readOnly && onDropNewZone) e.preventDefault();
      }}
      onDrop={handleDropZone}
    >
      {/* Top-Right HUD Stack: Zoom Controls + Ruler HUD + Hover/Live Side Dimension Readout */}
      <div className="pointer-events-none absolute top-4 right-4 z-10 flex flex-col items-end gap-2">
        <div className="pointer-events-auto flex items-center gap-1.5 rounded-[7px] border border-hf-border bg-hf-panel px-2.5 py-1 text-sm text-hf-text">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.55, Number((z - 0.15).toFixed(2))))}
            className="rounded px-2 py-0.5 text-hf-muted hover:bg-hf-elevated hover:text-hf-text"
            title="Zoom out"
          >
            -
          </button>
          <span className="font-mono tabular-nums px-1">{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.15).toFixed(2))))}
            className="rounded px-2 py-0.5 text-hf-muted hover:bg-hf-elevated hover:text-hf-text"
            title="Zoom in"
          >
            +
          </button>
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
            className="rounded px-2 py-0.5 text-hf-primary hover:bg-hf-elevated hover:text-hf-primary-hover"
          >
            Fit
          </button>
        </div>

        {/* Ruler Tool HUD (Clear only — Ctrl+Z / Ctrl+Y handle Undo & Redo) */}
        {(toolMode === 'ruler' || effectiveRulerLines.length > 0) && (
          <div className="pointer-events-auto flex items-center gap-2 rounded-[7px] border border-hf-border bg-hf-panel/95 px-2.5 py-1.5 text-xs text-hf-text shadow-sm">
            <span className="font-medium text-hf-primary">
              {activeRuler
                ? `Measuring: ${Math.hypot(activeRuler.x2 - activeRuler.x1, activeRuler.z2 - activeRuler.z1).toFixed(2)} m`
                : toolMode === 'ruler'
                ? 'Ruler (M): drag or click points · Shift ortho'
                : `${effectiveRulerLines.length} ruler line${effectiveRulerLines.length === 1 ? '' : 's'}`}
            </span>
            {effectiveRulerLines.length > 0 && (
              <button
                type="button"
                onClick={() => setClearRulerConfirmOpen(true)}
                className="rounded border border-hf-danger/35 bg-hf-danger/10 px-2 py-0.5 font-semibold text-hf-danger hover:bg-hf-danger/20 transition-colors"
                title="Click to clear all ruler lines (cannot be undone)"
              >
                Clear All
              </button>
            )}
          </div>
        )}

        {/* Large Easy-to-Read Side Dimension Readout when drawing, editing, or hovering a ruler line */}
        {(() => {
          const hoveredLine = hoveredRulerId
            ? effectiveRulerLines.find((l) => l.id === hoveredRulerId) ?? null
            : null;
          const inspectLine = editingRuler
            ? { ...editingRuler.current, isLive: true, label: 'Editing Ruler' }
            : activeRuler && Math.hypot(activeRuler.x2 - activeRuler.x1, activeRuler.z2 - activeRuler.z1) >= 0.05
            ? { ...activeRuler, isLive: true, label: 'Live Measurement' }
            : hoveredLine
            ? { ...hoveredLine, isLive: false, label: 'Ruler Dimensions' }
            : null;
          if (!inspectLine) return null;

          const dx = Math.abs(inspectLine.x2 - inspectLine.x1);
          const dz = Math.abs(inspectLine.z2 - inspectLine.z1);
          const dist = Math.hypot(dx, dz);
          const rawAngle = Math.abs((Math.atan2(inspectLine.z2 - inspectLine.z1, inspectLine.x2 - inspectLine.x1) * 180) / Math.PI);
          const angle = rawAngle > 90 ? 180 - rawAngle : rawAngle;

          return (
            <div className="pointer-events-none w-56 rounded-[10px] border border-hf-border bg-hf-panel/95 p-3 shadow-lg backdrop-blur-sm">
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`text-[11px] font-semibold uppercase tracking-wider ${
                    inspectLine.isLive ? 'text-hf-info' : 'text-hf-warning'
                  }`}
                >
                  {inspectLine.label}
                </span>
                <span className="font-mono text-[11px] text-hf-muted">
                  {angle.toFixed(1)}°
                </span>
              </div>
              <div className="mt-1 font-mono text-2xl font-bold tracking-tight text-hf-text tabular-nums">
                {dist.toFixed(2)} m
              </div>
              <div className="mt-2 grid grid-cols-2 gap-1.5 border-t border-hf-border pt-2 font-mono text-xs tabular-nums">
                <div>
                  <div className="text-[10px] text-hf-muted">Width (ΔX)</div>
                  <div className="font-semibold text-hf-text">{dx.toFixed(2)} m</div>
                </div>
                <div>
                  <div className="text-[10px] text-hf-muted">Depth (ΔZ)</div>
                  <div className="font-semibold text-hf-text">{dz.toFixed(2)} m</div>
                </div>
              </div>
              <div className="mt-1.5 font-mono text-[10px] text-hf-muted tabular-nums">
                ({inspectLine.x1.toFixed(2)}, {inspectLine.z1.toFixed(2)}) → ({inspectLine.x2.toFixed(2)}, {inspectLine.z2.toFixed(2)})
              </div>
              {!inspectLine.isLive && (
                <div className="mt-1.5 border-t border-hf-border pt-1.5 text-[10px] text-hf-muted">
                  Drag endpoints to resize · × or Del to remove · Ctrl+Z undo
                </div>
              )}
            </div>
          );
        })()}
      </div>

      {/* Clear All Ruler Lines Confirmation Dialog */}
      {clearRulerConfirmOpen && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/55 p-4">
          <div className="w-full max-w-sm rounded-[10px] border border-hf-border bg-hf-panel p-5 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-hf-danger/15 text-hf-danger">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-display text-base font-bold text-hf-text">
                  Clear All Ruler Lines?
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-hf-muted">
                  All {effectiveRulerLines.length} measurement line
                  {effectiveRulerLines.length === 1 ? '' : 's'} will be permanently cleared. This
                  cannot be restored because Redo is not available after clearing all lines.
                </p>
              </div>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setClearRulerConfirmOpen(false)}
                className="rounded-[7px] border border-hf-border bg-hf-elevated px-3.5 py-1.5 text-sm font-medium text-hf-text hover:border-hf-primary transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmClearRulerLines}
                className="rounded-[7px] bg-hf-danger px-3.5 py-1.5 text-sm font-semibold text-hf-on-accent hover:opacity-90 transition-opacity"
              >
                Clear All Lines
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Drag feedback */}
      {dragFeedback && (
        <div
          className={`pointer-events-none absolute top-4 left-1/2 z-20 -translate-x-1/2 rounded-[7px] border bg-hf-panel px-3.5 py-2 text-sm font-medium ${
            dragFeedback.status === 'valid'
              ? 'border-hf-success text-hf-success'
              : dragFeedback.status === 'warning'
              ? 'border-hf-warning text-hf-warning'
              : 'border-hf-danger text-hf-danger'
          }`}
        >
          {dragFeedback.message}
        </div>
      )}

      {/* Scale legend */}
      <div className="pointer-events-none absolute bottom-4 left-4 z-10 flex items-center gap-2 rounded-[7px] border border-hf-border bg-hf-panel px-3 py-1.5 text-sm font-mono text-hf-muted">
        <span className="inline-block h-0.5 w-10 bg-hf-primary" />
        <span>{showGrid ? '1.0 m grid' : 'Grid hidden'}</span>
      </div>

      <svg
        ref={svgRef}
        className={`h-full w-full touch-none ${
          toolMode === 'ruler' ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
        }`}
        viewBox={`${vbX} ${vbY} ${vbW} ${vbH}`}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={() => {
          setHoverRulerPt(null);
          handlePointerUp();
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          if (toolMode === 'ruler' && activeRuler) {
            setActiveRuler(null);
            return;
          }
          if (readOnly || !onRequestContextMenu) return;
          const world = clientToWorldMeters(e.clientX, e.clientY);
          const targetMod =
            design.modules.find((m) => m.id === selectedModuleId) ?? design.modules[0];
          onRequestContextMenu({
            x: e.clientX,
            y: e.clientY,
            moduleId: targetMod?.id,
            worldCoords:
              world && targetMod
                ? {
                    x: snapVal(world.x - targetMod.x),
                    z: snapVal(world.z - targetMod.z),
                  }
                : undefined,
          });
        }}
        onWheel={(e) => {
          e.preventDefault();
          const delta = e.deltaY > 0 ? -0.1 : 0.1;
          setZoom((z) => Math.max(0.55, Math.min(2.5, Number((z + delta).toFixed(2)))));
        }}
        onPointerDown={(e) => {
          activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (activePointersRef.current.size === 2) {
            const pts = Array.from(activePointersRef.current.values());
            pinchRef.current = {
              startDist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y),
              startZoom: zoom,
            };
            dragStateRef.current = null;
            return;
          }
          if (e.button === 2) {
            if (toolMode === 'ruler' && activeRuler) {
              setActiveRuler(null);
            }
            return;
          }
          if (toolMode === 'ruler') {
            const world = clientToWorldMeters(e.clientX, e.clientY);
            if (!world) return;
            if (activeRuler && activeRuler.mode === 'click') {
              const end = applyOrthoConstraint(
                activeRuler.x1,
                activeRuler.z1,
                world.x,
                world.z,
                e.shiftKey
              );
              const dist = Math.hypot(end.x - activeRuler.x1, end.z - activeRuler.z1);
              if (dist >= 0.05) {
                commitRulerLine({
                  x1: activeRuler.x1,
                  z1: activeRuler.z1,
                  x2: end.x,
                  z2: end.z,
                });
              }
              setActiveRuler(null);
            } else {
              const sx = snapRulerVal(world.x);
              const sz = snapRulerVal(world.z);
              setActiveRuler({ x1: sx, z1: sz, x2: sx, z2: sz, mode: 'drag' });
            }
            return;
          }
          if (e.target === svgRef.current) {
            onSelectModule(null);
            dragStateRef.current = {
              mode: 'pan',
              startClientX: e.clientX,
              startClientY: e.clientY,
              origPan: { ...pan },
            };
          }
        }}
      >
        <defs>
          <pattern
            id="hf-grid-pattern"
            width={PX_PER_METER}
            height={PX_PER_METER}
            patternUnits="userSpaceOnUse"
          >
            <path
              d={`M ${PX_PER_METER} 0 L 0 0 0 ${PX_PER_METER}`}
              fill="none"
              stroke={isLight ? 'rgba(43, 130, 217, 0.12)' : 'rgba(160, 170, 183, 0.08)'}
              strokeWidth="1"
            />
          </pattern>
          <pattern
            id="hf-grid-overlay"
            width={PX_PER_METER}
            height={PX_PER_METER}
            patternUnits="userSpaceOnUse"
          >
            <path
              d={`M ${PX_PER_METER} 0 L 0 0 0 ${PX_PER_METER}`}
              fill="none"
              stroke={isLight ? 'rgba(43, 130, 217, 0.22)' : 'rgba(160, 170, 183, 0.18)'}
              strokeWidth="1"
            />
          </pattern>
        </defs>

        <g ref={worldGroupRef} transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
          <rect
            x={vbX - 800}
            y={vbY - 800}
            width={vbW + 1600}
            height={vbH + 1600}
            fill={showGrid ? 'url(#hf-grid-pattern)' : 'transparent'}
            onPointerDown={(e) => {
              if (e.button === 2 || toolMode === 'ruler') return;
              onSelectModule(null);
              dragStateRef.current = {
                mode: 'pan',
                startClientX: e.clientX,
                startClientY: e.clientY,
                origPan: { ...pan },
              };
            }}
          />

          {/* Connections / Tunnels */}
          {design.connections.map((conn) => {
            if (conn.status === 'detached') return null;
            const mA = design.modules.find((m) => m.id === conn.fromModuleId);
            const mB = design.modules.find((m) => m.id === conn.toModuleId);
            if (!mA || !mB) return null;
            const hA = design.hatches.find((h) => h.id === conn.fromHatchId);
            const hB = design.hatches.find((h) => h.id === conn.toHatchId);
            const pA = hA ? getHatchWorldPosition(hA, mA) : { x: mA.x, z: mA.z };
            const pB = hB ? getHatchWorldPosition(hB, mB) : { x: mB.x, z: mB.z };
            const color =
              conn.status === 'failed' || conn.status === 'blocked'
                ? isLight
                  ? '#DC2626'
                  : '#DC6262'
                : conn.status === 'closed'
                ? isLight
                  ? '#0369A1'
                  : '#D9A441'
                : isLight
                ? '#2B82D9'
                : '#6B9FE8';

            return (
              <g key={conn.id}>
                <line
                  x1={pA.x * PX_PER_METER}
                  y1={pA.z * PX_PER_METER}
                  x2={pB.x * PX_PER_METER}
                  y2={pB.z * PX_PER_METER}
                  stroke={color}
                  strokeWidth={PX_PER_METER * 1.15}
                  strokeOpacity={0.22}
                />
                <line
                  x1={pA.x * PX_PER_METER}
                  y1={pA.z * PX_PER_METER}
                  x2={pB.x * PX_PER_METER}
                  y2={pB.z * PX_PER_METER}
                  stroke={color}
                  strokeWidth={2}
                  strokeDasharray="6 4"
                />
              </g>
            );
          })}

          {/* Modules */}
          {design.modules.map((mod) => {
            const env = getModuleUsableEnvelope(mod);
            const mx = mod.x * PX_PER_METER;
            const mz = mod.z * PX_PER_METER;
            const outerW = mod.length * PX_PER_METER;
            const outerH = mod.width * PX_PER_METER;
            const usableW = env.halfLength * 2 * PX_PER_METER;
            const usableH = env.halfWidth * 2 * PX_PER_METER;
            const isSel = selectedModuleId === mod.id && !selectedZoneId;
            const isDamaged = Boolean(mod.damaged || mod.isolated);

            return (
              <g
                key={mod.id}
                onPointerDown={(e) => {
                  if (e.button === 2 || toolMode === 'ruler') return;
                  e.stopPropagation();
                  onSelectModule(mod.id);
                  if (readOnly || toolMode !== 'move') {
                    dragStateRef.current = {
                      mode: 'pan',
                      startClientX: e.clientX,
                      startClientY: e.clientY,
                      origPan: { ...pan },
                    };
                  }
                }}
                onContextMenu={(e) => {
                  if (readOnly || !onRequestContextMenu) return;
                  e.stopPropagation();
                  e.preventDefault();
                  onSelectModule(mod.id);
                  const world = clientToWorldMeters(e.clientX, e.clientY);
                  onRequestContextMenu({
                    x: e.clientX,
                    y: e.clientY,
                    moduleId: mod.id,
                    worldCoords: world
                      ? {
                          x: snapVal(world.x - mod.x),
                          z: snapVal(world.z - mod.z),
                        }
                      : undefined,
                  });
                }}
              >
                {mod.shape === 'spherical' ? (
                  <circle
                    cx={mx}
                    cy={mz}
                    r={(mod.length / 2) * PX_PER_METER}
                    fill={
                      isDamaged
                        ? isLight
                          ? 'rgba(220, 38, 38, 0.16)'
                          : 'rgba(220, 98, 98, 0.22)'
                        : isLight
                        ? 'rgba(244, 248, 251, 0.94)'
                        : 'rgba(23, 30, 39, 0.9)'
                    }
                    stroke={
                      isDamaged
                        ? isLight
                          ? '#DC2626'
                          : '#DC6262'
                        : isSel
                        ? isLight
                          ? '#2B82D9'
                          : '#6B9FE8'
                        : isLight
                        ? '#94A3B8'
                        : '#303B49'
                    }
                    strokeWidth={isSel ? 2.5 : 1.8}
                  />
                ) : (
                  <rect
                    x={mx - outerW / 2}
                    y={mz - outerH / 2}
                    width={outerW}
                    height={outerH}
                    rx={mod.shape === 'cylindrical' ? 22 : 6}
                    fill={
                      isDamaged
                        ? isLight
                          ? 'rgba(220, 38, 38, 0.16)'
                          : 'rgba(220, 98, 98, 0.22)'
                        : isLight
                        ? 'rgba(244, 248, 251, 0.94)'
                        : 'rgba(23, 30, 39, 0.9)'
                    }
                    stroke={
                      isDamaged
                        ? isLight
                          ? '#DC2626'
                          : '#DC6262'
                        : isSel
                        ? isLight
                          ? '#2B82D9'
                          : '#6B9FE8'
                        : isLight
                        ? '#94A3B8'
                        : '#303B49'
                    }
                    strokeWidth={isSel ? 2.5 : 1.8}
                  />
                )}

                {/* Usable deck boundary */}
                <rect
                  x={mx - usableW / 2}
                  y={mz - usableH / 2}
                  width={usableW}
                  height={usableH}
                  fill="none"
                  stroke={isLight ? 'rgba(43, 130, 217, 0.3)' : 'rgba(160, 170, 183, 0.22)'}
                  strokeWidth={1}
                  strokeDasharray="4 4"
                />

                <text
                  x={mx - outerW / 2 + 10}
                  y={mz - outerH / 2 - 8}
                  fill={
                    isDamaged
                      ? isLight
                        ? '#DC2626'
                        : '#DC6262'
                      : isSel
                      ? isLight
                        ? '#2B82D9'
                        : '#6B9FE8'
                      : isLight
                      ? '#64748B'
                      : '#A0AAB7'
                  }
                  fontSize="11"
                  fontWeight="600"
                  className={!readOnly && toolMode === 'move' && onUpdateModule ? 'cursor-move' : ''}
                  onPointerDown={(e) => {
                    if (e.button === 2 || toolMode === 'ruler') return;
                    e.stopPropagation();
                    onSelectModule(mod.id);
                    if (readOnly || toolMode !== 'move' || !onUpdateModule) {
                      dragStateRef.current = {
                        mode: 'pan',
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        origPan: { ...pan },
                      };
                      return;
                    }
                    dragStateRef.current = {
                      mode: 'move_module',
                      moduleId: mod.id,
                      startClientX: e.clientX,
                      startClientY: e.clientY,
                      origMod: { ...mod },
                    };
                  }}
                >
                  {mod.name} ({mod.length.toFixed(1)} × {mod.width.toFixed(1)} m)
                </text>
              </g>
            );
          })}

          {/* Hatches & Clearance Boxes */}
          {design.hatches.map((hatch) => {
            const mod = design.modules.find((m) => m.id === hatch.moduleId);
            if (!mod) return null;
            const cb = getHatchLocalClearanceBox(
              hatch,
              mod,
              design.ruleProfile.thresholds.minHatchClearanceMeters
            );
            const cx = (mod.x + cb.minX) * PX_PER_METER;
            const cz = (mod.z + cb.minZ) * PX_PER_METER;
            const cw = (cb.maxX - cb.minX) * PX_PER_METER;
            const ch = (cb.maxZ - cb.minZ) * PX_PER_METER;
            const pos = getHatchWorldPosition(hatch, mod);
            const isBlocked = blockedHatches.has(hatch.id);
            const isSel = selectedHatchId === hatch.id;

            return (
              <g
                key={hatch.id}
                onPointerDown={(e) => {
                  if (toolMode === 'ruler') return;
                  e.stopPropagation();
                  onSelectHatch(hatch.id);
                }}
                className="cursor-pointer"
              >
                <rect
                  x={cx}
                  y={cz}
                  width={cw}
                  height={ch}
                  fill={
                    isBlocked
                      ? isLight
                        ? 'rgba(220, 38, 38, 0.2)'
                        : 'rgba(220, 98, 98, 0.28)'
                      : isLight
                      ? 'rgba(16, 185, 129, 0.12)'
                      : 'rgba(54, 181, 138, 0.1)'
                  }
                  stroke={
                    isBlocked
                      ? isLight
                        ? '#DC2626'
                        : '#DC6262'
                      : isLight
                      ? 'rgba(16, 185, 129, 0.5)'
                      : 'rgba(54, 181, 138, 0.45)'
                  }
                  strokeWidth={isBlocked ? 2 : 1}
                  strokeDasharray="4 3"
                />
                <circle
                  cx={pos.x * PX_PER_METER}
                  cy={pos.z * PX_PER_METER}
                  r={isSel ? 9 : 7}
                  fill={
                    isBlocked
                      ? isLight
                        ? '#DC2626'
                        : '#DC6262'
                      : hatch.kind === 'external_exit'
                      ? isLight
                        ? '#10B981'
                        : '#36B58A'
                      : isLight
                      ? '#4A90E2'
                      : '#6B9FE8'
                  }
                  stroke={isLight ? '#FFFFFF' : '#0D1117'}
                  strokeWidth={2}
                />
                <text
                  x={pos.x * PX_PER_METER}
                  y={pos.z * PX_PER_METER - 12}
                  textAnchor="middle"
                  fill={
                    isBlocked
                      ? isLight
                        ? '#DC2626'
                        : '#DC6262'
                      : isLight
                      ? '#64748B'
                      : '#A0AAB7'
                  }
                  fontSize="9"
                  fontWeight="600"
                >
                  {hatch.kind === 'external_exit' ? 'EXIT' : 'HATCH'}
                </text>
              </g>
            );
          })}

          {/* Egress BFS Route lines */}
          {showRoutes &&
            score.routeResults.map((rr) => {
              const zone = design.zones.find((z) => z.id === rr.zoneId);
              const mod = design.modules.find((m) => m.id === rr.moduleId);
              if (!zone || !mod) return null;
              if (!rr.isReachable) return null;
              const lastHatchId = rr.pathHatchIds[rr.pathHatchIds.length - 1];
              const exitHatch = design.hatches.find((h) => h.id === lastHatchId);
              const exitMod = design.modules.find((m) => m.id === exitHatch?.moduleId);
              if (!exitHatch || !exitMod) return null;
              const exitPos = getHatchWorldPosition(exitHatch, exitMod);
              const zx = (mod.x + zone.x) * PX_PER_METER;
              const zz = (mod.z + zone.z) * PX_PER_METER;

              // If cross-module, draw via module centers
              if (mod.id !== exitMod.id) {
                return (
                  <polyline
                    key={`route-${rr.zoneId}`}
                    points={`${zx},${zz} ${mod.x * PX_PER_METER},${mod.z * PX_PER_METER} ${
                      exitMod.x * PX_PER_METER
                    },${exitMod.z * PX_PER_METER} ${exitPos.x * PX_PER_METER},${
                      exitPos.z * PX_PER_METER
                    }`}
                    fill="none"
                    stroke={isLight ? 'rgba(16, 185, 129, 0.45)' : 'rgba(54, 181, 138, 0.35)'}
                    strokeWidth={1.5}
                    strokeDasharray="3 4"
                    pointerEvents="none"
                  />
                );
              }
              return (
                <line
                  key={`route-${rr.zoneId}`}
                  x1={zx}
                  y1={zz}
                  x2={exitPos.x * PX_PER_METER}
                  y2={exitPos.z * PX_PER_METER}
                  stroke={isLight ? 'rgba(16, 185, 129, 0.45)' : 'rgba(54, 181, 138, 0.35)'}
                  strokeWidth={1.5}
                  strokeDasharray="3 4"
                  pointerEvents="none"
                />
              );
            })}

          {/* Functional Zones */}
          {design.zones.map((zone) => {
            const mod = design.modules.find((m) => m.id === zone.moduleId);
            if (!mod) return null;
            const { effLength, effWidth } = getEffectiveDimensions(zone);
            const cat = ZONE_CATALOG[zone.type];
            const isSel = selectedZoneId === zone.id;
            const isCrit = criticalIds.has(zone.id);
            const isWarn = warningIds.has(zone.id);
            const dimmed = conflictFocusOnly && !isCrit && !isWarn && !isSel;

            const zx = (mod.x + zone.x - effLength / 2) * PX_PER_METER;
            const zz = (mod.z + zone.z - effWidth / 2) * PX_PER_METER;
            const zw = effLength * PX_PER_METER;
            const zh = effWidth * PX_PER_METER;

            const isConflict = isCrit || isWarn;
            const strokeColor = isConflict
              ? isLight
                ? '#DC2626'
                : '#EF4444'
              : isSel
              ? isLight
                ? '#2B82D9'
                : '#6B9FE8'
              : cat.color;

            const zoneReport = score.zoneReports.find((r) => r.zoneId === zone.id);
            const berthInfo =
              zone.type === 'sleep'
                ? calculateValidBerthsForZone(zone, mod, design.ruleProfile)
                : null;

            // Compute visual berth bunk footprints matching 3D & capacityEngine 1:1
            const berthRects: Array<{ bx: number; bz: number; bw: number; bh: number; stacked: boolean }> = [];
            if (zone.type === 'sleep' && berthInfo && berthInfo.validBerths > 0) {
              const grid = computeSleepBerthGrid(
                effLength,
                effWidth,
                zone.height,
                zone.berthConfig,
                design.ruleProfile.thresholds,
                mod.height
              );
              const stacked = grid.levels === 2;
              const padX = 0.08;
              const padZ = 0.08;

              if (grid.orientation === 'longitudinalX') {
                const cellW = (effLength - 0.16) / Math.max(1, grid.cols);
                const cellH = (effWidth - 0.16) / Math.max(1, grid.rows);
                for (let r = 0; r < grid.rows; r++) {
                  for (let c = 0; c < grid.cols; c++) {
                    berthRects.push({
                      bx: zx + (padX + c * cellW + 0.04) * PX_PER_METER,
                      bz: zz + (padZ + r * cellH + 0.04) * PX_PER_METER,
                      bw: Math.max(0.4, cellW - 0.08) * PX_PER_METER,
                      bh: Math.max(0.4, cellH - 0.16) * PX_PER_METER,
                      stacked,
                    });
                  }
                }
              } else if (grid.orientation === 'transverseAlcoveX') {
                const cellW = (effLength - 0.16) / Math.max(1, grid.cols);
                const cellH = (effWidth - 0.16) / Math.max(1, grid.rows);
                for (let r = 0; r < grid.rows; r++) {
                  for (let c = 0; c < grid.cols; c++) {
                    berthRects.push({
                      bx: zx + (padX + c * cellW + 0.04) * PX_PER_METER,
                      bz: zz + (padZ + r * cellH + 0.04) * PX_PER_METER,
                      bw: Math.max(0.4, cellW - 0.08) * PX_PER_METER,
                      bh: Math.max(0.4, cellH - 0.08) * PX_PER_METER,
                      stacked,
                    });
                  }
                }
              } else {
                // transverseAlcoveZ: cols along Z, rows along X
                const cellW = (effLength - 0.16) / Math.max(1, grid.rows);
                const cellH = (effWidth - 0.16) / Math.max(1, grid.cols);
                for (let r = 0; r < grid.rows; r++) {
                  for (let c = 0; c < grid.cols; c++) {
                    berthRects.push({
                      bx: zx + (padX + r * cellW + 0.04) * PX_PER_METER,
                      bz: zz + (padZ + c * cellH + 0.04) * PX_PER_METER,
                      bw: Math.max(0.4, cellW - 0.08) * PX_PER_METER,
                      bh: Math.max(0.4, cellH - 0.08) * PX_PER_METER,
                      stacked,
                    });
                  }
                }
              }
            }

            return (
              <g
                key={zone.id}
                opacity={dimmed ? 0.2 : 1}
                className={
                  readOnly || toolMode !== 'move' || zone.locked
                    ? 'cursor-grab active:cursor-grabbing'
                    : 'cursor-move'
                }
                onPointerDown={(e) => {
                  if (toolMode === 'ruler') return;
                  e.stopPropagation();
                  onSelectZone(zone.id);
                  if (e.button === 2) return;
                  if (readOnly || toolMode !== 'move' || zone.locked) {
                    dragStateRef.current = {
                      mode: 'pan',
                      startClientX: e.clientX,
                      startClientY: e.clientY,
                      origPan: { ...pan },
                    };
                    return;
                  }
                  dragStateRef.current = {
                    mode: 'move',
                    zoneId: zone.id,
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    origZone: { ...zone },
                    origMod: { ...mod },
                  };
                }}
                onContextMenu={(e) => {
                  if (readOnly || !onRequestContextMenu) return;
                  e.stopPropagation();
                  e.preventDefault();
                  onSelectZone(zone.id);
                  onRequestContextMenu({
                    x: e.clientX,
                    y: e.clientY,
                    zoneId: zone.id,
                    moduleId: mod.id,
                  });
                }}
              >
                <rect
                  x={zx}
                  y={zz}
                  width={zw}
                  height={zh}
                  rx={4}
                  fill={
                    isCrit || isWarn
                      ? isLight
                        ? 'rgba(220, 38, 38, 0.2)'
                        : 'rgba(239, 68, 68, 0.22)'
                      : cat.color
                  }
                  fillOpacity={isCrit || isWarn ? 0.28 : isLight ? 0.2 : 0.18}
                  stroke={strokeColor}
                  strokeWidth={isSel || isCrit || isWarn ? 2.4 : 1.4}
                />

                {(() => {
                  const facing = computeSmartCompartmentFacingDeg(zone, mod);
                  const doorW = Math.min(zw * 0.48, 28);
                  const doorH = Math.min(zh * 0.48, 28);
                  const doorStroke = isLight ? '#FFFFFF' : '#0D1117';
                  if (facing === 0) {
                    return (
                      <line
                        x1={zx + zw / 2 - doorW / 2}
                        y1={zz + zh}
                        x2={zx + zw / 2 + doorW / 2}
                        y2={zz + zh}
                        stroke={doorStroke}
                        strokeWidth={3.2}
                        strokeLinecap="round"
                        pointerEvents="none"
                      />
                    );
                  }
                  if (facing === 180) {
                    return (
                      <line
                        x1={zx + zw / 2 - doorW / 2}
                        y1={zz}
                        x2={zx + zw / 2 + doorW / 2}
                        y2={zz}
                        stroke={doorStroke}
                        strokeWidth={3.2}
                        strokeLinecap="round"
                        pointerEvents="none"
                      />
                    );
                  }
                  if (facing === 90) {
                    return (
                      <line
                        x1={zx + zw}
                        y1={zz + zh / 2 - doorH / 2}
                        x2={zx + zw}
                        y2={zz + zh / 2 + doorH / 2}
                        stroke={doorStroke}
                        strokeWidth={3.2}
                        strokeLinecap="round"
                        pointerEvents="none"
                      />
                    );
                  }
                  return (
                    <line
                      x1={zx}
                      y1={zz + zh / 2 - doorH / 2}
                      x2={zx}
                      y2={zz + zh / 2 + doorH / 2}
                      stroke={doorStroke}
                      strokeWidth={3.2}
                      strokeLinecap="round"
                      pointerEvents="none"
                    />
                  );
                })()}

                {/* Visual Berth Footprints inside Sleep zones */}
                {berthRects.map((br, idx) => (
                  <g key={idx} pointerEvents="none">
                    <rect
                      x={br.bx}
                      y={br.bz}
                      width={Math.max(8, br.bw)}
                      height={Math.max(8, br.bh)}
                      rx={3}
                      fill={isLight ? 'rgba(43, 130, 217, 0.14)' : 'rgba(107, 159, 232, 0.16)'}
                      stroke={isLight ? 'rgba(43, 130, 217, 0.45)' : 'rgba(107, 159, 232, 0.5)'}
                      strokeWidth={1}
                    />
                    {(!conflictFocusOnly || isCrit || isWarn) && (
                      <text
                        x={br.bx + br.bw / 2}
                        y={br.bz + br.bh / 2 + 3}
                        textAnchor="middle"
                        fill={isLight ? '#0369A1' : 'rgba(230, 237, 243, 0.85)'}
                        fontSize="8"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {br.stacked ? '2T' : '1T'}
                      </text>
                    )}
                  </g>
                ))}

                {(!conflictFocusOnly || isCrit || isWarn) && (
                  <>
                    <text
                      x={zx + zw / 2}
                      y={zz + zh / 2 - 4}
                      textAnchor="middle"
                      fill={
                        isCrit || isWarn
                          ? isLight
                            ? '#DC2626'
                            : '#F87171'
                          : isLight
                          ? '#1E293B'
                          : '#E6EDF3'
                      }
                      fontSize="11"
                      fontWeight="600"
                      pointerEvents="none"
                    >
                      {cat.shortLabel}
                      {zone.type === 'sleep' && berthInfo ? ` (${berthInfo.validBerths})` : ''}
                    </text>
                    <text
                      x={zx + zw / 2}
                      y={zz + zh / 2 + 11}
                      textAnchor="middle"
                      fill={isLight ? '#64748B' : '#A0AAB7'}
                      fontSize="9.5"
                      fontFamily="JetBrains Mono, monospace"
                      pointerEvents="none"
                    >
                      {effLength.toFixed(1)}×{effWidth.toFixed(1)}m
                      {zoneReport && zone.type !== 'sleep' && zoneReport.availableCount !== null
                        ? ` · ${zoneReport.availableCount}`
                        : ''}
                    </text>
                  </>
                )}

                {/* Resize handle when selected & editable */}
                {isSel && !readOnly && !zone.locked && (
                  <rect
                    x={zx + zw - 9}
                    y={zz + zh - 9}
                    width={12}
                    height={12}
                    rx={2}
                    fill={isLight ? '#2B82D9' : '#6B9FE8'}
                    stroke={isLight ? '#FFFFFF' : '#0D1117'}
                    strokeWidth={1.5}
                    className="cursor-nwse-resize"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      dragStateRef.current = {
                        mode: 'resize',
                        zoneId: zone.id,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        origZone: { ...zone },
                        origMod: { ...mod },
                      };
                    }}
                  />
                )}
              </g>
            );
          })}

          {/* Foreground 1.0 m Grid Overlay rendered above satellite modules & zones when enabled */}
          {showGrid && (
            <rect
              x={vbX - 800}
              y={vbY - 800}
              width={vbW + 1600}
              height={vbH + 1600}
              fill="url(#hf-grid-overlay)"
              pointerEvents="none"
            />
          )}

          {/* 2D Ruler Measurement Lines & End-Positioned Dimensions */}
          {[
            ...effectiveRulerLines.map((l) => {
              const liveEdit = editingRuler && editingRuler.id === l.id ? editingRuler.current : l;
              return { ...liveEdit, isLive: editingRuler?.id === l.id };
            }),
            ...(activeRuler
              ? [{ id: '__live_ruler__', ...activeRuler, isLive: true }]
              : []),
          ].map((line) => {
            const isBeingEdited = editingRuler?.id === line.id;
            const p1x = line.x1 * PX_PER_METER;
            const p1y = line.z1 * PX_PER_METER;
            const p2x = line.x2 * PX_PER_METER;
            const p2y = line.z2 * PX_PER_METER;
            const dxM = line.x2 - line.x1;
            const dzM = line.z2 - line.z1;
            const distM = Math.hypot(dxM, dzM);
            const lenPx = Math.hypot(p2x - p1x, p2y - p1y);
            const ux = lenPx > 0.001 ? (p2x - p1x) / lenPx : 1;
            const uy = lenPx > 0.001 ? (p2y - p1y) / lenPx : 0;
            const nx = -uy;
            const ny = ux;
            const isHovered = !line.isLive && hoveredRulerId === line.id;
            const isAngled = Math.abs(dxM) > 0.12 && Math.abs(dzM) > 0.12;
            const angleDeg = Math.abs((Math.atan2(dzM, dxM) * 180) / Math.PI);
            const displayAngle = angleDeg > 90 ? 180 - angleDeg : angleDeg;
            const strokeCol = line.isLive
              ? isLight
                ? '#0284C7'
                : '#38BDF8'
              : isHovered
              ? isLight
                ? '#B45309'
                : '#FBBF24'
              : isLight
              ? '#D97706'
              : '#F59E0B';
            const badgeBg = isLight ? 'rgba(255, 255, 255, 0.96)' : 'rgba(13, 17, 23, 0.96)';
            const badgeText = isLight ? '#0F172A' : '#F8FAFC';

            // Generate 0.5m and 1.0m ruler ticks along the drawn line
            const ticks: Array<{
              x1: number;
              y1: number;
              x2: number;
              y2: number;
              major: boolean;
            }> = [];
            if (distM >= 0.5) {
              const stepM = 0.5;
              const maxSteps = Math.min(80, Math.floor(distM / stepM));
              for (let s = 1; s <= maxSteps; s++) {
                const m = s * stepM;
                if (m >= distM - 0.12) break;
                const frac = m / distM;
                const tx = p1x + (p2x - p1x) * frac;
                const ty = p1y + (p2y - p1y) * frac;
                const major = s % 2 === 0;
                const tickLen = major ? 6 : 3.5;
                ticks.push({
                  x1: tx - nx * tickLen,
                  y1: ty - ny * tickLen,
                  x2: tx + nx * tickLen,
                  y2: ty + ny * tickLen,
                  major,
                });
              }
            }

            const mainLabel = `${distM.toFixed(2)} m`;
            const subLabel = isAngled
              ? `ΔX ${Math.abs(dxM).toFixed(2)} · ΔZ ${Math.abs(dzM).toFixed(2)} · ${displayAngle.toFixed(0)}°`
              : '';
            const pillW = Math.max(
              72,
              (subLabel ? Math.max(mainLabel.length * 8.2, subLabel.length * 6.0) : mainLabel.length * 8.6) + 18
            );
            const pillH = subLabel ? 33 : 22;

            // Place dimension badge cleanly BEYOND the end endpoint (p2x, p2y) so it never covers the satellite center
            const dirX = ux >= 0 ? 1 : -1;
            const dirY = uy >= 0 ? 1 : -1;
            const badgeX =
              Math.abs(ux) >= 0.35
                ? p2x + dirX * (pillW / 2 + 14)
                : p2x + ux * 14;
            const badgeY =
              Math.abs(ux) >= 0.35
                ? p2y + uy * 14
                : p2y + dirY * (pillH / 2 + 14);

            const isCommittedLine = !line.isLive || isBeingEdited;

            return (
              <g
                key={line.id}
                onPointerEnter={() => {
                  if (isCommittedLine) setHoveredRulerId(line.id);
                }}
                onPointerLeave={() => {
                  if (isCommittedLine) {
                    setHoveredRulerId((prev) => (prev === line.id ? null : prev));
                  }
                }}
              >
                {/* Wide invisible hover hit-target along line (disabled during Move mode so zone dragging underneath is unobstructed) */}
                {isCommittedLine && !(toolMode === 'move' && !readOnly) && (
                  <line
                    x1={p1x}
                    y1={p1y}
                    x2={p2x}
                    y2={p2y}
                    stroke="transparent"
                    strokeWidth={18}
                    pointerEvents="stroke"
                  />
                )}
                {/* Subtle guide shadow */}
                <line
                  x1={p1x}
                  y1={p1y}
                  x2={p2x}
                  y2={p2y}
                  stroke={isLight ? 'rgba(255,255,255,0.75)' : 'rgba(13,17,23,0.75)'}
                  strokeWidth={isHovered ? 6 : 4}
                  strokeLinecap="round"
                  pointerEvents="none"
                />
                {/* Main ruler line */}
                <line
                  x1={p1x}
                  y1={p1y}
                  x2={p2x}
                  y2={p2y}
                  stroke={strokeCol}
                  strokeWidth={isHovered ? 2.8 : 2}
                  strokeDasharray={line.isLive ? '5 3' : undefined}
                  strokeLinecap="round"
                  pointerEvents="none"
                />
                {/* Perpendicular end witness ticks */}
                <line
                  x1={p1x - nx * 8}
                  y1={p1y - ny * 8}
                  x2={p1x + nx * 8}
                  y2={p1y + ny * 8}
                  stroke={strokeCol}
                  strokeWidth={1.8}
                  pointerEvents="none"
                />
                <line
                  x1={p2x - nx * 8}
                  y1={p2y - ny * 8}
                  x2={p2x + nx * 8}
                  y2={p2y + ny * 8}
                  stroke={strokeCol}
                  strokeWidth={1.8}
                  pointerEvents="none"
                />
                {/* Graduated ruler ticks */}
                {ticks.map((tk, i) => (
                  <line
                    key={i}
                    x1={tk.x1}
                    y1={tk.y1}
                    x2={tk.x2}
                    y2={tk.y2}
                    stroke={strokeCol}
                    strokeWidth={tk.major ? 1.4 : 1}
                    strokeOpacity={tk.major ? 0.9 : 0.6}
                    pointerEvents="none"
                  />
                ))}
                {/* Draggable endpoint handles on committed lines (drag either end to resize/edit line) */}
                {isCommittedLine ? (
                  <>
                    <g
                      className="cursor-grab active:cursor-grabbing"
                      onPointerDown={(e) => {
                        if (e.button !== 0) return;
                        e.stopPropagation();
                        setEditingRuler({
                          id: line.id,
                          handle: 'p1',
                          orig: { id: line.id, x1: line.x1, z1: line.z1, x2: line.x2, z2: line.z2 },
                          current: { id: line.id, x1: line.x1, z1: line.z1, x2: line.x2, z2: line.z2 },
                        });
                      }}
                    >
                      <circle cx={p1x} cy={p1y} r={10} fill="transparent" />
                      <circle
                        cx={p1x}
                        cy={p1y}
                        r={isHovered || isBeingEdited ? 5.5 : 4.2}
                        fill={badgeBg}
                        stroke={strokeCol}
                        strokeWidth={2}
                      />
                    </g>
                    <g
                      className="cursor-grab active:cursor-grabbing"
                      onPointerDown={(e) => {
                        if (e.button !== 0) return;
                        e.stopPropagation();
                        setEditingRuler({
                          id: line.id,
                          handle: 'p2',
                          orig: { id: line.id, x1: line.x1, z1: line.z1, x2: line.x2, z2: line.z2 },
                          current: { id: line.id, x1: line.x1, z1: line.z1, x2: line.x2, z2: line.z2 },
                        });
                      }}
                    >
                      <circle cx={p2x} cy={p2y} r={10} fill="transparent" />
                      <circle
                        cx={p2x}
                        cy={p2y}
                        r={isHovered || isBeingEdited ? 5.5 : 4.2}
                        fill={badgeBg}
                        stroke={strokeCol}
                        strokeWidth={2}
                      />
                    </g>
                  </>
                ) : (
                  <>
                    <circle cx={p1x} cy={p1y} r={3.5} fill={strokeCol} pointerEvents="none" />
                    <circle cx={p2x} cy={p2y} r={3.5} fill={strokeCol} pointerEvents="none" />
                  </>
                )}

                {/* End-Positioned Dimension Pill Badge + Corner Delete Button */}
                {distM >= 0.05 && (
                  <g transform={`translate(${badgeX}, ${badgeY})`}>
                    {/* Thin leader connecting endpoint to end pill */}
                    <line
                      x1={p2x - badgeX}
                      y1={p2y - badgeY}
                      x2={0}
                      y2={0}
                      stroke={strokeCol}
                      strokeWidth={1}
                      strokeDasharray="2 2"
                      strokeOpacity={0.75}
                      pointerEvents="none"
                    />
                    <rect
                      x={-pillW / 2}
                      y={-pillH / 2}
                      width={pillW}
                      height={pillH}
                      rx={5}
                      fill={badgeBg}
                      stroke={strokeCol}
                      strokeWidth={isHovered ? 2 : 1.3}
                      className={line.isLive ? '' : 'cursor-pointer'}
                    />
                    <text
                      x={0}
                      y={subLabel ? -2.5 : 4}
                      textAnchor="middle"
                      fill={badgeText}
                      fontSize="11.5"
                      fontWeight="700"
                      fontFamily="JetBrains Mono, monospace"
                      pointerEvents="none"
                    >
                      {mainLabel}
                    </text>
                    {subLabel && (
                      <text
                        x={0}
                        y={10.5}
                        textAnchor="middle"
                        fill={strokeCol}
                        fontSize="8.5"
                        fontWeight="600"
                        fontFamily="JetBrains Mono, monospace"
                        pointerEvents="none"
                      >
                        {subLabel}
                      </text>
                    )}

                    {/* Per-line delete button cleanly anchored at top-right corner of end badge */}
                    {!line.isLive && (
                      <g
                        transform={`translate(${pillW / 2}, ${-pillH / 2})`}
                        className="cursor-pointer"
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          removeRulerLine(line.id);
                        }}
                      >
                        <circle
                          cx={0}
                          cy={0}
                          r={7.5}
                          fill={badgeBg}
                          stroke={strokeCol}
                          strokeWidth={1.3}
                        />
                        <text
                          x={0}
                          y={3.2}
                          textAnchor="middle"
                          fill={strokeCol}
                          fontSize="10.5"
                          fontWeight="700"
                        >
                          ×
                        </text>
                      </g>
                    )}
                  </g>
                )}
              </g>
            );
          })}

          {/* Hover snap reticle when Ruler tool is active */}
          {toolMode === 'ruler' && hoverRulerPt && (
            <g
              transform={`translate(${hoverRulerPt.x * PX_PER_METER}, ${
                hoverRulerPt.z * PX_PER_METER
              })`}
              pointerEvents="none"
            >
              <circle
                cx={0}
                cy={0}
                r={4.5}
                fill="none"
                stroke={isLight ? '#0284C7' : '#38BDF8'}
                strokeWidth={1.5}
              />
              <circle
                cx={0}
                cy={0}
                r={1.6}
                fill={isLight ? '#0284C7' : '#38BDF8'}
              />
            </g>
          )}
        </g>
      </svg>
    </div>
  );
};
