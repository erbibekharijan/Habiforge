import React, { useMemo, useRef, useState } from 'react';
import { resolveEffectiveProfile } from '../../data/rules';
import { ZONE_CATALOG } from '../../data/zoneCatalog';
import { computeSleepBerthGrid } from '../../engine/capacityEngine';
import {
  getEffectiveFootprint,
  getHatchClearanceBox,
  getModuleUsableEnvelope,
  getZoneBox2D,
} from '../../engine/geometryEngine';
import { useHabitatStore } from '../../store/useHabitatStore';
import { HabitatDesign, ZoneType } from '../../types/habitat';

const PX_PER_METER = 42;

interface Viewport2DProps {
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

export const Viewport2D: React.FC<Viewport2DProps> = ({
  designOverride,
  readOnly = false,
  onContextMenuAction,
}) => {
  const storeDesign = useHabitatStore((s) => s.design);
  const storeReport = useHabitatStore((s) => s.report);
  const gridSnap2D = useHabitatStore((s) => s.gridSnap2D);
  const isolateConflicts = useHabitatStore((s) => s.isolateConflicts);
  const selectedZoneId = useHabitatStore((s) => s.selectedZoneId);
  const selectedHatchId = useHabitatStore((s) => s.selectedHatchId);
  const selectedModuleId = useHabitatStore((s) => s.selectedModuleId);
  const activeSimulation = useHabitatStore((s) => s.activeSimulation);

  const selectZone = useHabitatStore((s) => s.selectZone);
  const selectHatch = useHabitatStore((s) => s.selectHatch);
  const selectModule = useHabitatStore((s) => s.selectModule);
  const updateZone = useHabitatStore((s) => s.updateZone);
  const commitZoneHistorySnapshot = useHabitatStore((s) => s.commitZoneHistorySnapshot);
  const repositionModuleRelative = useHabitatStore((s) => s.repositionModuleRelative);
  const addZone = useHabitatStore((s) => s.addZone);

  const activeDesign =
    designOverride ??
    (activeSimulation ? activeSimulation.simulatedDesign : storeDesign);
  const activeReport =
    activeSimulation && !designOverride ? activeSimulation.simulatedReport : storeReport;

  const rules = useMemo(
    () => resolveEffectiveProfile(activeDesign.mission.customThresholds),
    [activeDesign.mission.customThresholds]
  );

  const svgRef = useRef<SVGSVGElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragBanner, setDragBanner] = useState<{ valid: boolean; text: string } | null>(null);

  const dragRef = useRef<
    | {
        kind: 'pan';
        startClientX: number;
        startClientY: number;
        startPanX: number;
        startPanY: number;
      }
    | {
        kind: 'zone';
        zoneId: string;
        moduleId: string;
        startWorldX: number;
        startWorldZ: number;
        origX: number;
        origZ: number;
        lastValidX: number;
        lastValidZ: number;
        prevDesign: HabitatDesign;
      }
    | {
        kind: 'resize';
        zoneId: string;
        moduleId: string;
        startWorldX: number;
        startWorldZ: number;
        origL: number;
        origW: number;
        prevDesign: HabitatDesign;
      }
    | {
        kind: 'module';
        moduleId: string;
        startClientX: number;
        startClientY: number;
      }
    | null
  >(null);

  const violationIds = useMemo(() => {
    const s = new Set<string>();
    activeReport.violations.forEach((v) => v.affectedIds.forEach((id) => s.add(id)));
    return s;
  }, [activeReport.violations]);

  const toWorldCoords = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return { wx: 0, wz: 0 };
    const rect = svg.getBoundingClientRect();
    const cx = rect.width / 2 + pan.x;
    const cy = rect.height / 2 + pan.y;
    const wx = (clientX - rect.left - cx) / (PX_PER_METER * zoom);
    const wz = (clientY - rect.top - cy) / (PX_PER_METER * zoom);
    return { wx, wz };
  };

  const snapVal = (v: number) => (gridSnap2D ? Math.round(v * 4) / 4 : Number(v.toFixed(2)));

  const checkValidZone = (zoneId: string, modId: string, x: number, z: number, l: number, w: number) => {
    const mod = activeDesign.modules.find((m) => m.id === modId);
    const zone = activeDesign.zones.find((item) => item.id === zoneId);
    if (!mod || !zone) return { valid: false, text: 'Invalid target' };
    const env = getModuleUsableEnvelope(mod);
    const testZ = { ...zone, x, z, length: l, width: w };
    const { effLen, effWid } = getEffectiveFootprint(testZ);
    if (
      x - effLen / 2 < -env.halfL - 0.04 ||
      x + effLen / 2 > env.halfL + 0.04 ||
      z - effWid / 2 < -env.halfW - 0.04 ||
      z + effWid / 2 > env.halfW + 0.04
    ) {
      return { valid: false, text: 'Outside hull wall bounds' };
    }
    const b1 = getZoneBox2D(testZ);
    for (const o of activeDesign.zones) {
      if (o.id === zoneId || o.moduleId !== modId) continue;
      const b2 = getZoneBox2D(o);
      if (
        Math.min(b1.maxX, b2.maxX) - Math.max(b1.minX, b2.minX) > 0.04 &&
        Math.min(b1.maxZ, b2.maxZ) - Math.max(b1.minZ, b2.minZ) > 0.04
      ) {
        return { valid: false, text: `Overlaps ${o.label}` };
      }
    }
    return { valid: true, text: 'Valid placement' };
  };

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.1 : 0.91;
    setZoom((z) => Math.max(0.55, Math.min(2.5, Number((z * factor).toFixed(2)))));
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const dr = dragRef.current;
    if (!dr) return;

    if (dr.kind === 'pan') {
      setPan({
        x: dr.startPanX + (e.clientX - dr.startClientX),
        y: dr.startPanY + (e.clientY - dr.startClientY),
      });
      return;
    }

    const { wx, wz } = toWorldCoords(e.clientX, e.clientY);

    if (dr.kind === 'zone') {
      const nx = snapVal(dr.origX + (wx - dr.startWorldX));
      const nz = snapVal(dr.origZ + (wz - dr.startWorldZ));
      const z = activeDesign.zones.find((item) => item.id === dr.zoneId);
      if (!z) return;
      const check = checkValidZone(z.id, dr.moduleId, nx, nz, z.length, z.width);
      if (check.valid) {
        dr.lastValidX = nx;
        dr.lastValidZ = nz;
      }
      setDragBanner(check);
      updateZone(z.id, { x: nx, z: nz }, true);
    } else if (dr.kind === 'resize') {
      const z = activeDesign.zones.find((item) => item.id === dr.zoneId);
      if (!z) return;
      const cat = ZONE_CATALOG[z.type];
      const nl = Math.max(cat.minLength, snapVal(dr.origL + (wx - dr.startWorldX)));
      const nw = Math.max(cat.minWidth, snapVal(dr.origW + (wz - dr.startWorldZ)));
      const check = checkValidZone(z.id, dr.moduleId, z.x, z.z, nl, nw);
      setDragBanner(check);
      updateZone(z.id, { length: nl, width: nw }, true);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const dr = dragRef.current;
    if (!dr) return;
    if (dr.kind === 'zone') {
      const z = activeDesign.zones.find((item) => item.id === dr.zoneId);
      if (z && !e.altKey) {
        const check = checkValidZone(z.id, dr.moduleId, z.x, z.z, z.length, z.width);
        if (!check.valid) {
          updateZone(z.id, { x: dr.lastValidX, z: dr.lastValidZ }, true);
        }
      }
      commitZoneHistorySnapshot(dr.prevDesign);
    } else if (dr.kind === 'resize') {
      commitZoneHistorySnapshot(dr.prevDesign);
    } else if (dr.kind === 'module') {
      const dx = snapVal((e.clientX - dr.startClientX) / (PX_PER_METER * zoom));
      const dz = snapVal((e.clientY - dr.startClientY) / (PX_PER_METER * zoom));
      if (Math.abs(dx) > 0.1 || Math.abs(dz) > 0.1) {
        repositionModuleRelative(dr.moduleId, dx, dz);
      }
    }
    dragRef.current = null;
    setDragBanner(null);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    if (readOnly) return;
    const type = e.dataTransfer.getData('application/x-habiforge-zone') as ZoneType;
    if (!type || !ZONE_CATALOG[type]) return;
    e.preventDefault();
    const { wx, wz } = toWorldCoords(e.clientX, e.clientY);
    // Find module containing wx, wz
    const mod =
      activeDesign.modules.find((m) => {
        const env = getModuleUsableEnvelope(m);
        return Math.abs(wx - m.x) <= env.halfL && Math.abs(wz - m.z) <= env.halfW;
      }) ?? activeDesign.modules[0];
    if (mod) {
      addZone(type, mod.id, {
        x: snapVal(wx - mod.x),
        z: snapVal(wz - mod.z),
      });
    }
  };

  // Compute external exit route polyline segments from sleep/work zones to open exits
  const exitRoutes = useMemo(() => {
    const paths: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
    const exits = activeDesign.hatches.filter(
      (h) => h.kind === 'external_exit' && h.status === 'open'
    );
    for (const z of activeDesign.zones) {
      if (z.type !== 'sleep' && z.type !== 'work') continue;
      const mod = activeDesign.modules.find((m) => m.id === z.moduleId);
      if (!mod || mod.status !== 'active') continue;
      const sameModExit = exits.find((h) => h.moduleId === mod.id);
      if (sameModExit) {
        const env = getModuleUsableEnvelope(mod);
        const ex =
          mod.x +
          (sameModExit.wallSide === 'east'
            ? env.halfL
            : sameModExit.wallSide === 'west'
              ? -env.halfL
              : sameModExit.offsetAlongWall);
        const ez =
          mod.z +
          (sameModExit.wallSide === 'south'
            ? env.halfW
            : sameModExit.wallSide === 'north'
              ? -env.halfW
              : sameModExit.offsetAlongWall);
        paths.push({
          x1: (mod.x + z.x) * PX_PER_METER,
          y1: (mod.z + z.z) * PX_PER_METER,
          x2: ex * PX_PER_METER,
          y2: ez * PX_PER_METER,
        });
      }
    }
    return paths;
  }, [activeDesign]);

  return (
    <div
      className="relative h-full w-full overflow-hidden bg-[#090B10]"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('application/x-habiforge-zone')) e.preventDefault();
      }}
      onDrop={handleDrop}
    >
      {dragBanner && (
        <div
          className={`pointer-events-none absolute top-16 left-1/2 z-30 -translate-x-1/2 border px-3 py-1.5 text-xs font-medium ${
            dragBanner.valid
              ? 'border-emerald-500/40 bg-emerald-950/90 text-emerald-200'
              : 'border-rose-500/50 bg-rose-950/90 text-rose-200'
          }`}
        >
          {dragBanner.text}
        </div>
      )}

      {/* Zoom indicator */}
      <div className="pointer-events-none absolute top-3 right-3 z-20 border border-zinc-800 bg-[#0E1015]/90 px-2.5 py-1 font-mono text-[11px] text-zinc-400">
        2D CAD · {(zoom * 100).toFixed(0)}% · 1m Grid
      </div>

      <svg
        ref={svgRef}
        className="h-full w-full cursor-crosshair select-none"
        onWheel={handleWheel}
        onPointerDown={(e) => {
          if (e.target === svgRef.current) {
            if (!readOnly) selectZone(null);
            dragRef.current = {
              kind: 'pan',
              startClientX: e.clientX,
              startClientY: e.clientY,
              startPanX: pan.x,
              startPanY: pan.y,
            };
          }
        }}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onContextMenu={(e) => {
          if (readOnly || !onContextMenuAction) return;
          e.preventDefault();
          const { wx, wz } = toWorldCoords(e.clientX, e.clientY);
          const mod =
            activeDesign.modules.find((m) => {
              const env = getModuleUsableEnvelope(m);
              return Math.abs(wx - m.x) <= env.halfL && Math.abs(wz - m.z) <= env.halfW;
            }) ?? activeDesign.modules[0];
          onContextMenuAction({
            clientX: e.clientX,
            clientY: e.clientY,
            zoneId: null,
            moduleId: mod?.id ?? '',
            worldX: mod ? snapVal(wx - mod.x) : 0,
            worldZ: mod ? snapVal(wz - mod.z) : 0,
          });
        }}
      >
        <defs>
          <pattern
            id="cad-grid-1m"
            width={PX_PER_METER}
            height={PX_PER_METER}
            patternUnits="userSpaceOnUse"
          >
            <path
              d={`M ${PX_PER_METER} 0 L 0 0 0 ${PX_PER_METER}`}
              fill="none"
              stroke="rgba(148,163,184,0.09)"
              strokeWidth="1"
            />
          </pattern>
        </defs>

        <g
          transform={`translate(${
            (svgRef.current?.clientWidth ?? 900) / 2 + pan.x
          }, ${(svgRef.current?.clientHeight ?? 600) / 2 + pan.y}) scale(${zoom})`}
        >
          {/* Metric grid background */}
          <rect x={-2000} y={-2000} width={4000} height={4000} fill="url(#cad-grid-1m)" />

          {/* Inter-module tunnels */}
          {activeDesign.connections.map((conn) => {
            const mA = activeDesign.modules.find((m) => m.id === conn.fromModuleId);
            const mB = activeDesign.modules.find((m) => m.id === conn.toModuleId);
            const hA = activeDesign.hatches.find((h) => h.id === conn.fromHatchId);
            const hB = activeDesign.hatches.find((h) => h.id === conn.toHatchId);
            if (!mA || !mB || !hA || !hB) return null;

            const envA = getModuleUsableEnvelope(mA);
            const envB = getModuleUsableEnvelope(mB);
            const x1 =
              (mA.x + (hA.wallSide === 'east' ? envA.halfL : hA.wallSide === 'west' ? -envA.halfL : hA.offsetAlongWall)) *
              PX_PER_METER;
            const y1 =
              (mA.z + (hA.wallSide === 'south' ? envA.halfW : hA.wallSide === 'north' ? -envA.halfW : hA.offsetAlongWall)) *
              PX_PER_METER;
            const x2 =
              (mB.x + (hB.wallSide === 'east' ? envB.halfL : hB.wallSide === 'west' ? -envB.halfL : hB.offsetAlongWall)) *
              PX_PER_METER;
            const y2 =
              (mB.z + (hB.wallSide === 'south' ? envB.halfW : hB.wallSide === 'north' ? -envB.halfW : hB.offsetAlongWall)) *
              PX_PER_METER;

            return (
              <line
                key={conn.id}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={conn.status === 'open' ? '#64748b' : '#ef4444'}
                strokeWidth={conn.tunnelWidth * PX_PER_METER}
                strokeOpacity={0.35}
              />
            );
          })}

          {/* Modules */}
          {activeDesign.modules.map((mod) => {
            const env = getModuleUsableEnvelope(mod);
            const mx = mod.x * PX_PER_METER;
            const mz = mod.z * PX_PER_METER;
            const w = env.halfL * 2 * PX_PER_METER;
            const h = env.halfW * 2 * PX_PER_METER;
            const isSelMod = selectedModuleId === mod.id;
            const modHatches = activeDesign.hatches.filter((item) => item.moduleId === mod.id);

            return (
              <g key={mod.id} transform={`translate(${mx}, ${mz})`}>
                {/* Hull outline */}
                {mod.shape === 'spherical' ? (
                  <circle
                    cx={0}
                    cy={0}
                    r={w / 2}
                    fill="#11151E"
                    stroke={mod.status !== 'active' ? '#ef4444' : isSelMod ? '#f59e0b' : '#64748b'}
                    strokeWidth={2.5}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!readOnly) selectModule(mod.id);
                    }}
                  />
                ) : (
                  <rect
                    x={-w / 2}
                    y={-h / 2}
                    width={w}
                    height={h}
                    rx={mod.shape === 'cylindrical' ? 28 : 6}
                    fill="#11151E"
                    stroke={mod.status !== 'active' ? '#ef4444' : isSelMod ? '#f59e0b' : '#64748b'}
                    strokeWidth={2.5}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!readOnly) selectModule(mod.id);
                    }}
                  />
                )}

                {/* Dimension Callout */}
                <text
                  x={0}
                  y={h / 2 + 18}
                  textAnchor="middle"
                  className="fill-zinc-500 font-mono text-[10px]"
                >
                  {mod.length.toFixed(1)}m × {mod.width.toFixed(1)}m
                </text>

                {/* Draggable Module Header Pill */}
                <g
                  transform={`translate(0, ${-h / 2 - 18})`}
                  className="cursor-grab"
                  onPointerDown={(e) => {
                    if (readOnly) return;
                    e.stopPropagation();
                    selectModule(mod.id);
                    dragRef.current = {
                      kind: 'module',
                      moduleId: mod.id,
                      startClientX: e.clientX,
                      startClientY: e.clientY,
                    };
                  }}
                >
                  <rect
                    x={-84}
                    y={-11}
                    width={168}
                    height={22}
                    rx={4}
                    fill="#181C26"
                    stroke={isSelMod ? '#f59e0b' : '#334155'}
                    strokeWidth={1}
                  />
                  <text
                    x={0}
                    y={4}
                    textAnchor="middle"
                    className="fill-zinc-200 text-[11px] font-medium"
                  >
                    {mod.name}
                  </text>
                </g>

                {/* Hatches + Clearance Exclusion Boxes + Smart Wall Gaps */}
                {modHatches.map((hatch) => {
                  const cBox = getHatchClearanceBox(
                    hatch,
                    mod,
                    rules.thresholds.minHatchClearanceMeters
                  );
                  const cx = cBox.minX * PX_PER_METER;
                  const cy = cBox.minZ * PX_PER_METER;
                  const cw = (cBox.maxX - cBox.minX) * PX_PER_METER;
                  const ch = (cBox.maxZ - cBox.minZ) * PX_PER_METER;
                  const isObs = violationIds.has(hatch.id);
                  const isSelH = selectedHatchId === hatch.id;

                  // Wall break marker
                  const hx =
                    (hatch.wallSide === 'east'
                      ? env.halfL
                      : hatch.wallSide === 'west'
                        ? -env.halfL
                        : hatch.offsetAlongWall) * PX_PER_METER;
                  const hy =
                    (hatch.wallSide === 'south'
                      ? env.halfW
                      : hatch.wallSide === 'north'
                        ? -env.halfW
                        : hatch.offsetAlongWall) * PX_PER_METER;

                  const horiz = hatch.wallSide === 'north' || hatch.wallSide === 'south';
                  const hw = hatch.width * PX_PER_METER;

                  return (
                    <g
                      key={hatch.id}
                      className="cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!readOnly) selectHatch(hatch.id);
                      }}
                    >
                      <rect
                        x={cx}
                        y={cy}
                        width={cw}
                        height={ch}
                        fill={isObs ? 'rgba(239,68,68,0.22)' : 'rgba(16,185,129,0.08)'}
                        stroke={isObs ? '#ef4444' : isSelH ? '#38bdf8' : '#10b981'}
                        strokeDasharray="4 3"
                        strokeWidth={1.2}
                      />
                      {/* Break outer wall stroke */}
                      <rect
                        x={hx - (horiz ? hw / 2 : 4)}
                        y={hy - (horiz ? 4 : hw / 2)}
                        width={horiz ? hw : 8}
                        height={horiz ? 8 : hw}
                        fill="#090B10"
                        stroke={hatch.status !== 'open' ? '#ef4444' : hatch.kind === 'external_exit' ? '#10b981' : '#f59e0b'}
                        strokeWidth={2}
                      />
                    </g>
                  );
                })}

                {/* Zones inside module */}
                {activeDesign.zones
                  .filter((z) => z.moduleId === mod.id)
                  .map((z) => {
                    const cat = ZONE_CATALOG[z.type];
                    const { effLen, effWid } = getEffectiveFootprint(z);
                    const zw = effLen * PX_PER_METER;
                    const zh = effWid * PX_PER_METER;
                    const zx = z.x * PX_PER_METER - zw / 2;
                    const zy = z.z * PX_PER_METER - zh / 2;
                    const isSel = selectedZoneId === z.id;
                    const hasV = violationIds.has(z.id);
                    const dimmed = isolateConflicts && !hasV;

                    const sleepGrid =
                      z.type === 'sleep'
                        ? computeSleepBerthGrid(z, mod.height, true, rules)
                        : null;

                    return (
                      <g
                        key={z.id}
                        transform={`translate(${zx}, ${zy})`}
                        opacity={dimmed ? 0.25 : 1}
                        className={z.locked ? 'cursor-not-allowed' : 'cursor-move'}
                        onPointerDown={(e) => {
                          if (readOnly) return;
                          e.stopPropagation();
                          selectZone(z.id);
                          if (z.locked) return;
                          const { wx, wz } = toWorldCoords(e.clientX, e.clientY);
                          dragRef.current = {
                            kind: 'zone',
                            zoneId: z.id,
                            moduleId: mod.id,
                            startWorldX: wx,
                            startWorldZ: wz,
                            origX: z.x,
                            origZ: z.z,
                            lastValidX: z.x,
                            lastValidZ: z.z,
                            prevDesign: structuredClone(activeDesign),
                          };
                        }}
                        onContextMenu={(e) => {
                          if (readOnly || !onContextMenuAction) return;
                          e.preventDefault();
                          e.stopPropagation();
                          onContextMenuAction({
                            clientX: e.clientX,
                            clientY: e.clientY,
                            zoneId: z.id,
                            moduleId: mod.id,
                            worldX: z.x,
                            worldZ: z.z,
                          });
                        }}
                      >
                        <rect
                          x={0}
                          y={0}
                          width={zw}
                          height={zh}
                          rx={3}
                          fill={cat.color}
                          fillOpacity={isSel ? 0.28 : 0.16}
                          stroke={hasV ? '#f43f5e' : isSel ? '#38bdf8' : cat.color}
                          strokeWidth={isSel || hasV ? 2 : 1.2}
                        />

                        {/* Sleep Berth Exact 1T/2T Blueprint Rectangles */}
                        {sleepGrid &&
                          Array.from({ length: Math.max(1, sleepGrid.rows) }).map((_, r) =>
                            Array.from({ length: Math.max(1, sleepGrid.cols) }).map((__, c) => {
                              const bw = (zw * 0.88) / Math.max(1, sleepGrid.cols);
                              const bh = (zh * 0.84) / Math.max(1, sleepGrid.rows);
                              const bx = zw * 0.06 + c * bw;
                              const by = zh * 0.08 + r * bh;
                              return (
                                <g key={`${r}-${c}`}>
                                  <rect
                                    x={bx + 2}
                                    y={by + 2}
                                    width={Math.max(8, bw - 4)}
                                    height={Math.max(8, bh - 4)}
                                    rx={2}
                                    fill="rgba(56,189,248,0.18)"
                                    stroke="rgba(186,230,253,0.65)"
                                    strokeWidth={0.8}
                                  />
                                  <text
                                    x={bx + bw / 2}
                                    y={by + bh / 2 + 3}
                                    textAnchor="middle"
                                    className="fill-sky-200 font-mono text-[8px]"
                                  >
                                    {sleepGrid.levels === 2 ? '2T' : '1T'}
                                  </text>
                                </g>
                              );
                            })
                          )}

                        {/* CAD Label */}
                        <text
                          x={zw / 2}
                          y={sleepGrid ? 12 : zh / 2 - 2}
                          textAnchor="middle"
                          className="fill-zinc-100 text-[10px] font-semibold"
                        >
                          {cat.shortLabel}
                        </text>
                        {!sleepGrid && (
                          <text
                            x={zw / 2}
                            y={zh / 2 + 11}
                            textAnchor="middle"
                            className="fill-zinc-400 font-mono text-[9px]"
                          >
                            {effLen.toFixed(1)}×{effWid.toFixed(1)}m
                          </text>
                        )}

                        {/* Resize handle when selected */}
                        {isSel && !readOnly && !z.locked && (
                          <rect
                            x={zw - 7}
                            y={zh - 7}
                            width={10}
                            height={10}
                            rx={2}
                            fill="#38bdf8"
                            stroke="#090B10"
                            strokeWidth={1.5}
                            className="cursor-nwse-resize"
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              const { wx, wz } = toWorldCoords(e.clientX, e.clientY);
                              dragRef.current = {
                                kind: 'resize',
                                zoneId: z.id,
                                moduleId: mod.id,
                                startWorldX: wx,
                                startWorldZ: wz,
                                origL: z.length,
                                origW: z.width,
                                prevDesign: structuredClone(activeDesign),
                              };
                            }}
                          />
                        )}
                      </g>
                    );
                  })}
              </g>
            );
          })}

          {/* Egress Route Polylines */}
          {exitRoutes.map((rt, i) => (
            <line
              key={i}
              x1={rt.x1}
              y1={rt.y1}
              x2={rt.x2}
              y2={rt.y2}
              stroke="#10b981"
              strokeWidth={1.5}
              strokeDasharray="5 4"
              strokeOpacity={0.65}
              pointerEvents="none"
            />
          ))}
        </g>
      </svg>
    </div>
  );
};
