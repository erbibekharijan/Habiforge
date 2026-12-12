import React, { useMemo, useRef, useState } from 'react';
import { ZONE_CATALOG } from '@/src/data/zoneCatalog';
import { calculateValidBerthsForZone, computeSleepBerthGrid } from '@/src/engine/capacityEngine';
import {
  boxesOverlap3D,
  computeSmartCompartmentFacingDeg,
  getEffectiveDimensions,
  getHatchLocalClearanceBox,
  getHatchWorldPosition,
  getModuleUsableEnvelope,
  getZoneLocalBounds3D,
  isZoneInsideModule,
} from '@/src/engine/geometryEngine';
import { evaluateEgressRoutes } from '@/src/engine/routeEngine';
import { ViewportContextMenuRequest } from '@/src/components/Viewport3D';
import { UITheme, ViewportTool } from '@/src/store/useHabitatStore';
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
  onSelectModule: (id: string | null) => void;
  onSelectZone: (id: string | null) => void;
  onSelectHatch: (id: string | null) => void;
  onUpdateZone: (zoneId: string, patch: Partial<ZoneSpec>, recordHistory?: boolean) => void;
  onUpdateModule?: (moduleId: string, patch: Partial<ModuleSpec>) => void;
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
      const nextX = snapVal(ds.origMod.x + dxM);
      const nextZ = snapVal(ds.origMod.z + dzM);
      onUpdateModule(ds.moduleId, { x: nextX, z: nextZ });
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

    const ds = dragStateRef.current;
    if (ds?.moved && ds.zoneId && ds.origZone) {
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
      {/* Subtle 2D HUD Controls */}
      <div className="absolute top-4 right-4 z-10 flex items-center gap-1.5 rounded-[7px] border border-hf-border bg-hf-panel px-2.5 py-1 text-sm text-hf-text">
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
        className="h-full w-full touch-none cursor-grab active:cursor-grabbing"
        viewBox={`${vbX} ${vbY} ${vbW} ${vbH}`}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={() => handlePointerUp()}
        onContextMenu={(e) => {
          e.preventDefault();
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
          if (e.button === 2) return;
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
              if (e.button === 2) return;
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
                  if (e.button === 2) return;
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
                    if (e.button === 2) return;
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

            const strokeColor = isCrit
              ? isLight
                ? '#DC2626'
                : '#DC6262'
              : isWarn
              ? isLight
                ? '#0369A1'
                : '#D9A441'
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
                    isCrit
                      ? isLight
                        ? 'rgba(220, 38, 38, 0.22)'
                        : 'rgba(220, 98, 98, 0.24)'
                      : cat.color
                  }
                  fillOpacity={isCrit ? 0.3 : isLight ? 0.2 : 0.18}
                  stroke={strokeColor}
                  strokeWidth={isSel || isCrit ? 2.4 : 1.4}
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
                  </g>
                ))}

                <text
                  x={zx + zw / 2}
                  y={zz + zh / 2 - 4}
                  textAnchor="middle"
                  fill={isLight ? '#1E293B' : '#E6EDF3'}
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
        </g>
      </svg>
    </div>
  );
};
