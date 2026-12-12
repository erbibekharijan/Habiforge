import React, { useState } from 'react';
import {
  AlertTriangle,
  Box,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Crosshair,
  Layers,
  Printer,
  ShieldAlert,
  Wrench,
} from 'lucide-react';
import { Viewport2D } from '@/src/components/Viewport2D';
import { Viewport3D } from '@/src/components/Viewport3D';
import { ZONE_CATALOG } from '@/src/data/zoneCatalog';
import { useHabitatStore } from '@/src/store/useHabitatStore';
import { CategoryAssessment } from '@/src/types/habitat';

function ScoreRadialGauge({
  score,
  status,
  isLight,
}: {
  score: number;
  status: 'Optimal' | 'Caution' | 'Critical';
  isLight: boolean;
}) {
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, score));
  const strokeDashoffset = circumference - (clamped / 100) * circumference;

  const strokeColor =
    status === 'Optimal'
      ? isLight
        ? '#10B981'
        : '#36B58A'
      : status === 'Caution'
      ? isLight
        ? '#0369A1'
        : '#D9A441'
      : isLight
      ? '#DC2626'
      : '#DC6262';
  const textTone =
    status === 'Optimal'
      ? 'text-hf-success'
      : status === 'Caution'
      ? 'text-hf-warning'
      : 'text-hf-danger';
  const glyph = status === 'Optimal' ? '● Optimal' : status === 'Caution' ? '▲ Caution' : '✖ Critical';

  return (
    <div className="relative flex h-36 w-36 shrink-0 items-center justify-center">
      <svg viewBox="0 0 128 128" className="h-full w-full -rotate-90">
        <circle
          cx="64"
          cy="64"
          r={radius}
          fill="none"
          stroke={isLight ? '#E6F2FA' : '#202A36'}
          strokeWidth="10"
        />
        <circle
          cx="64"
          cy="64"
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          style={{ transition: 'stroke-dashoffset 450ms ease' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="font-mono text-3xl font-bold tracking-tight text-hf-text tabular-nums">
          {clamped}%
        </span>
        <span className={`mt-0.5 text-xs font-semibold ${textTone}`}>{glyph}</span>
      </div>
    </div>
  );
}

function MiniProgressRing({
  pct,
  color,
  isLight,
}: {
  pct: number;
  color: string;
  isLight: boolean;
}) {
  const r = 15;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, pct));
  const offset = c - (clamped / 100) * c;
  return (
    <div className="relative flex h-10 w-10 shrink-0 items-center justify-center">
      <svg viewBox="0 0 40 40" className="h-full w-full -rotate-90">
        <circle
          cx="20"
          cy="20"
          r={r}
          fill="none"
          stroke={isLight ? '#E6F2FA' : '#202A36'}
          strokeWidth="4"
        />
        <circle
          cx="20"
          cy="20"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="4"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
        />
      </svg>
      <span className="absolute font-mono text-[10px] font-bold text-hf-text tabular-nums">
        {clamped}%
      </span>
    </div>
  );
}

const SHORT_CAT_LABELS: Record<string, string> = {
  spaceVolume: 'VOLUME',
  crewCapacity: 'CREW',
  adjacencyNoise: 'QUIET',
  egressRoutes: 'EXITS',
  geometryCollision: 'FIT',
  lifeSupportSystems: 'ECLSS',
  resilienceRedundancy: 'BACKUP',
  environmentPreparedness: 'SAFETY',
};

function CategoryRadarChart({
  categories,
  isLight,
}: {
  categories: CategoryAssessment[];
  isLight: boolean;
}) {
  const items = categories.slice(0, 8);
  const count = items.length;
  if (count < 3) return null;

  const cx = 150;
  const cy = 112;
  const maxR = 72;
  const rings = [0.25, 0.5, 0.75, 1];
  const gridStroke = isLight ? '#DCE8F2' : '#303B49';
  const polyFill = isLight ? 'rgba(43, 130, 217, 0.2)' : 'rgba(107, 159, 232, 0.2)';
  const polyStroke = isLight ? '#2B82D9' : '#6B9FE8';
  const dotOutline = isLight ? '#FFFFFF' : '#111820';
  const labelFill = isLight ? '#64748B' : '#A0AAB7';

  const getPoint = (idx: number, frac: number) => {
    const angle = -Math.PI / 2 + (idx * Math.PI * 2) / count;
    return {
      x: cx + Math.cos(angle) * maxR * frac,
      y: cy + Math.sin(angle) * maxR * frac,
      angle,
    };
  };

  const valuePoints = items
    .map((cat, idx) => {
      const p = getPoint(idx, Math.max(0.08, Math.min(1, cat.score / 100)));
      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg viewBox="0 0 300 224" className="h-52 w-full">
      {rings.map((r) => {
        const pts = items
          .map((_, idx) => {
            const p = getPoint(idx, r);
            return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
          })
          .join(' ');
        return (
          <polygon
            key={r}
            points={pts}
            fill="none"
            stroke={gridStroke}
            strokeWidth="1"
          />
        );
      })}

      {items.map((_, idx) => {
        const outer = getPoint(idx, 1);
        return (
          <line
            key={idx}
            x1={cx}
            y1={cy}
            x2={outer.x}
            y2={outer.y}
            stroke={gridStroke}
            strokeWidth="1"
          />
        );
      })}

      <polygon
        points={valuePoints}
        fill={polyFill}
        stroke={polyStroke}
        strokeWidth="2"
        strokeLinejoin="round"
      />

      {items.map((cat, idx) => {
        const pt = getPoint(idx, Math.max(0.08, Math.min(1, cat.score / 100)));
        const lbl = getPoint(idx, 1.24);
        const dotColor =
          cat.status === 'pass'
            ? isLight
              ? '#10B981'
              : '#36B58A'
            : cat.status === 'fail'
            ? isLight
              ? '#DC2626'
              : '#DC6262'
            : isLight
            ? '#0369A1'
            : '#D9A441';
        const anchor =
          Math.abs(Math.cos(lbl.angle)) < 0.2
            ? 'middle'
            : Math.cos(lbl.angle) > 0
            ? 'start'
            : 'end';

        return (
          <g key={cat.key}>
            <circle cx={pt.x} cy={pt.y} r="3.5" fill={dotColor} stroke={dotOutline} strokeWidth="1.5" />
            <text
              x={lbl.x}
              y={lbl.y}
              textAnchor={anchor}
              dominantBaseline="middle"
              fill={labelFill}
              fontSize="9"
              fontFamily="JetBrains Mono, monospace"
              fontWeight="600"
            >
              {SHORT_CAT_LABELS[cat.key] ?? cat.label.slice(0, 6).toUpperCase()}
            </text>
            <text
              x={lbl.x}
              y={lbl.y + 10}
              textAnchor={anchor}
              dominantBaseline="middle"
              fill={dotColor}
              fontSize="9"
              fontFamily="JetBrains Mono, monospace"
              fontWeight="700"
            >
              {cat.score}%
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export const AnalysisView: React.FC = () => {
  const {
    design,
    score,
    showGrid,
    theme,
    activeSimulation,
    selectedModuleId,
    selectedZoneId,
    selectedHatchId,
    applyFix,
    selectZone,
    selectModule,
    selectHatch,
    setActiveTab,
    setViewportMode,
  } = useHabitatStore();
  const isLight = theme === 'light';

  const [expandedIssueIds, setExpandedIssueIds] = useState<Record<string, boolean>>({});
  const [previewMode, setPreviewMode] = useState<'3d' | '2d'>('2d');
  const [previewStyle3D, setPreviewStyle3D] = useState<'cutaway' | 'exterior'>('cutaway');

  const d = activeSimulation ? activeSimulation.postEventDesign : design;
  const s = activeSimulation ? activeSimulation.postEventScore : score;

  const toggleExpand = (id: string) =>
    setExpandedIssueIds((prev) => ({ ...prev, [id]: !prev[id] }));

  const focusAffected = (affectedIds: string[]) => {
    for (const id of affectedIds) {
      if (d.zones.some((z) => z.id === id)) {
        selectZone(id);
        setActiveTab('edit');
        setViewportMode('2d');
        return;
      }
      if (d.modules.some((m) => m.id === id)) {
        selectModule(id);
        setActiveTab('edit');
        return;
      }
    }
  };

  const envLabel =
    d.mission.environment === 'orbit'
      ? 'Orbit · Space'
      : d.mission.environment === 'moon'
      ? 'Moon Surface'
      : 'Mars Surface';

  const reachableCount = s.routeResults.filter((r) => r.isReachable).length;
  const nhvPct = Math.min(
    100,
    Math.round((s.nhvPerCrewM3 / Math.max(1, s.requiredNhvPerCrewM3)) * 100)
  );
  const usableRatioPct =
    s.totalGrossVolumeM3 > 0
      ? Math.round((s.totalUsableVolumeM3 / s.totalGrossVolumeM3) * 100)
      : 0;

  return (
    <div className="flex h-full flex-col gap-6 overflow-y-auto rounded-[10px] border border-hf-border bg-hf-panel p-6 lg:p-8 text-base text-hf-text">
      {/* Header & Print Action */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-hf-border pb-5">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono uppercase tracking-wider text-hf-info">
            <span>{envLabel}</span>
            <span className="text-hf-subtle" aria-hidden="true">·</span>
            <span className="capitalize">{d.mission.shape} Hull</span>
          </div>
          <h1 className="mt-1 font-display text-2xl sm:text-3xl font-bold tracking-tight text-hf-text">
            Habitat Report
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-3 font-mono text-sm text-hf-muted tabular-nums">
            <span>{d.mission.crewSize} Crew</span>
            <span className="text-hf-subtle" aria-hidden="true">·</span>
            <span>{d.mission.durationDays} Days</span>
            <span className="text-hf-subtle" aria-hidden="true">·</span>
            <span>
              {d.modules.length} Module{d.modules.length === 1 ? '' : 's'}
            </span>
            <span className="text-hf-subtle" aria-hidden="true">·</span>
            <span>{d.zones.length} Rooms</span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => window.print()}
          className="no-print flex items-center gap-2 rounded-[7px] border border-hf-border bg-hf-elevated px-4 py-2.5 text-sm font-medium text-hf-text hover:border-hf-subtle transition-colors whitespace-nowrap shrink-0"
        >
          <Printer className="h-4 w-4 text-hf-primary" /> Save / Print Report
        </button>
      </div>

      {/* Visual Telemetry Hero Strip */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Radial Score Ring + Ops Split */}
        <div className="lg:col-span-4 flex flex-col justify-between rounded-[10px] border border-hf-border bg-hf-workspace p-5">
          <div className="text-xs font-mono uppercase tracking-wider text-hf-muted">
            Overall Readiness
          </div>
          <div className="my-3 flex items-center gap-5">
            <ScoreRadialGauge score={s.overallScore} status={s.status} isLight={isLight} />
            <div className="flex-1 space-y-3">
              <div>
                <div className="flex items-center justify-between text-xs text-hf-muted">
                  <span>Daily Comfort</span>
                  <span className="font-mono font-semibold text-hf-text tabular-nums">
                    {s.normalOpsScore}%
                  </span>
                </div>
                <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-hf-elevated">
                  <div
                    className="h-full rounded-full bg-hf-primary"
                    style={{ width: `${s.normalOpsScore}%` }}
                  />
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between text-xs text-hf-muted">
                  <span>Emergency Backup</span>
                  <span className="font-mono font-semibold text-hf-info tabular-nums">
                    {s.emergencyResilienceScore}%
                  </span>
                </div>
                <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-hf-elevated">
                  <div
                    className="h-full rounded-full bg-hf-info"
                    style={{ width: `${s.emergencyResilienceScore}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
          <p className="text-xs text-hf-muted">
            {s.scoreCappedByCritical
              ? 'Capped until critical safety issues are cleared.'
              : 'Balanced across living space, exits, noise, and backup systems.'}
          </p>
        </div>

        {/* Subsystem Radar / Spider Chart */}
        <div className="lg:col-span-4 flex flex-col justify-between rounded-[10px] border border-hf-border bg-hf-workspace p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono uppercase tracking-wider text-hf-muted">
              Subsystem Balance
            </span>
            <span className="font-mono text-xs text-hf-subtle">0–100%</span>
          </div>
          <div className="my-1 flex items-center justify-center">
            <CategoryRadarChart categories={s.categories} isLight={isLight} />
          </div>
        </div>

        {/* Visual Crew & Exit Readiness Gauges */}
        <div className="lg:col-span-4 flex flex-col justify-between gap-4 rounded-[10px] border border-hf-border bg-hf-workspace p-5">
          <div>
            <div className="flex items-baseline justify-between">
              <span className="text-xs font-mono uppercase tracking-wider text-hf-muted">
                Space Per Crew
              </span>
              <span className="font-mono text-xs text-hf-muted tabular-nums">
                Target {s.requiredNhvPerCrewM3} m³
              </span>
            </div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span
                className={`font-mono text-2xl font-bold tabular-nums ${
                  s.nhvPerCrewM3 >= s.requiredNhvPerCrewM3 ? 'text-hf-text' : 'text-hf-danger'
                }`}
              >
                {s.nhvPerCrewM3}
              </span>
              <span className="font-mono text-xs uppercase text-hf-muted">m³/crew</span>
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-hf-elevated">
              <div
                className={`h-full rounded-full ${
                  s.nhvPerCrewM3 >= s.requiredNhvPerCrewM3 ? 'bg-hf-success' : 'bg-hf-danger'
                }`}
                style={{ width: `${nhvPct}%` }}
              />
            </div>
          </div>

          <div className="border-t border-hf-border pt-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-mono uppercase tracking-wider text-hf-muted">
                Sleep Berths
              </span>
              <span
                className={`font-mono text-sm font-bold tabular-nums ${
                  s.sleepAvailable >= s.sleepRequired ? 'text-hf-success' : 'text-hf-danger'
                }`}
              >
                {s.sleepAvailable} / {s.sleepRequired}
              </span>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {Array.from({ length: Math.max(s.sleepRequired, s.sleepAvailable) }).map((_, i) => {
                const filled = i < s.sleepAvailable;
                const extra = i >= s.sleepRequired;
                return (
                  <span
                    key={i}
                    className={`h-3 flex-1 min-w-[16px] max-w-[28px] rounded-sm ${
                      filled
                        ? extra
                          ? 'bg-hf-info'
                          : 'bg-hf-success'
                        : 'border border-hf-danger/60 bg-hf-danger/15'
                    }`}
                  />
                );
              })}
            </div>
          </div>

          <div className="border-t border-hf-border pt-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-mono uppercase tracking-wider text-hf-muted">
                Clear Escape Paths
              </span>
              <span
                className={`font-mono text-sm font-bold tabular-nums ${
                  reachableCount === s.routeResults.length && s.blockedHatchIds.length === 0
                    ? 'text-hf-success'
                    : 'text-hf-danger'
                }`}
              >
                {reachableCount} / {s.routeResults.length} rooms
              </span>
            </div>
            <p className="mt-1 text-xs text-hf-muted">
              {s.blockedHatchIds.length > 0
                ? `${s.blockedHatchIds.length} doorway(s) blocked.`
                : 'All exterior hatches clear.'}
            </p>
          </div>
        </div>
      </div>

      {/* Key Takeaways + Interactive Layout Inspection */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-5 flex flex-col justify-between rounded-[10px] border border-hf-border bg-hf-workspace p-5">
          <div>
            <h2 className="font-display text-lg font-semibold text-hf-text">
              What Shapes Your Score
            </h2>
            <div className="mt-4 space-y-2.5">
              {s.topReasonsBelow100.map((r, i) => (
                <div
                  key={i}
                  className="flex items-start gap-3 rounded-[7px] border border-hf-border bg-hf-panel p-3 text-sm text-hf-text leading-snug"
                >
                  <span className="font-mono text-xs font-bold text-hf-primary tabular-nums pt-0.5">
                    0{i + 1}
                  </span>
                  <span>{r}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-5 border-t border-hf-border pt-4">
            <div className="flex items-center justify-between text-xs text-hf-muted">
              <span>Usable Interior Share</span>
              <span className="font-mono text-hf-text tabular-nums">
                {s.totalUsableVolumeM3} / {s.totalGrossVolumeM3} m³ ({usableRatioPct}%)
              </span>
            </div>
            <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-hf-elevated">
              <div
                className="h-full rounded-full bg-hf-primary"
                style={{ width: `${Math.min(100, usableRatioPct)}%` }}
              />
            </div>
          </div>
        </div>

        <div className="lg:col-span-7 flex flex-col overflow-hidden rounded-[10px] border border-hf-border bg-hf-main">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hf-border bg-hf-workspace px-4 py-3">
            <div>
              <h2 className="font-display text-base font-semibold text-hf-text">
                Layout Inspection
              </h2>
              <p className="text-xs text-hf-muted">
                {previewMode === '3d' ? 'Interactive 3D cutaway model' : '2D floorplan with exit routes'}
              </p>
            </div>
            <div className="flex items-center gap-1.5 text-sm">
              <button
                type="button"
                onClick={() => setPreviewMode('2d')}
                className={`flex items-center gap-1.5 rounded-[7px] px-3 py-1.5 font-medium whitespace-nowrap transition-colors ${
                  previewMode === '2d'
                    ? 'bg-hf-primary text-hf-on-accent font-semibold'
                    : 'border border-hf-border bg-hf-elevated text-hf-muted hover:text-hf-text'
                }`}
              >
                <Layers className="h-4 w-4" /> 2D Plan
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode('3d')}
                className={`flex items-center gap-1.5 rounded-[7px] px-3 py-1.5 font-medium whitespace-nowrap transition-colors ${
                  previewMode === '3d'
                    ? 'bg-hf-primary text-hf-on-accent font-semibold'
                    : 'border border-hf-border bg-hf-elevated text-hf-muted hover:text-hf-text'
                }`}
              >
                <Box className="h-4 w-4" /> 3D View
              </button>
              {previewMode === '3d' && (
                <button
                  type="button"
                  onClick={() =>
                    setPreviewStyle3D((prev) => (prev === 'cutaway' ? 'exterior' : 'cutaway'))
                  }
                  className="rounded-[7px] border border-hf-border bg-hf-elevated px-3 py-1.5 text-hf-text hover:border-hf-subtle whitespace-nowrap"
                >
                  {previewStyle3D === 'cutaway' ? 'Cutaway' : 'Exterior'}
                </button>
              )}
            </div>
          </div>
          <div className="h-[320px] w-full flex-1">
            {previewMode === '3d' ? (
              <Viewport3D
                design={d}
                score={s}
                view3DStyle={previewStyle3D}
                showLabels3D={true}
                conflictFocusOnly={false}
                isEditMode={false}
                gridSnap={true}
                showGrid={showGrid}
                theme={theme}
                selectedModuleId={selectedModuleId}
                selectedZoneId={selectedZoneId}
                cameraResetNonce={0}
                compact
                onSelectModule={selectModule}
                onSelectZone={selectZone}
                onSelectHatch={selectHatch}
                onUpdateZone={() => {}}
              />
            ) : (
              <Viewport2D
                design={d}
                score={s}
                gridSnap={true}
                showGrid={showGrid}
                theme={theme}
                conflictFocusOnly={false}
                selectedModuleId={selectedModuleId}
                selectedZoneId={selectedZoneId}
                selectedHatchId={selectedHatchId}
                readOnly={true}
                showRoutes={true}
                onSelectModule={selectModule}
                onSelectZone={selectZone}
                onSelectHatch={selectHatch}
                onUpdateZone={() => {}}
              />
            )}
          </div>
        </div>
      </div>

      {/* Visual Compartment Sizing & Capacity Cards */}
      <div>
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-semibold text-hf-text">
              Compartment Size &amp; Crew Fit
            </h2>
            <p className="text-sm text-hf-muted">
              How each room compares against the minimum space needed for {d.mission.crewSize} crew.
            </p>
          </div>
        </div>

        {s.zoneReports.length === 0 ? (
          <div className="rounded-[10px] border border-hf-border bg-hf-workspace p-6 text-sm text-hf-muted">
            No interior compartments placed yet. Open Edit to drag rooms into your habitat.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {s.zoneReports.map((rep) => {
              const undersized =
                rep.floorAreaM2 + 0.01 < rep.minRequiredAreaM2 ||
                rep.usableVolumeM3 + 0.05 < rep.minRequiredVolumeM3;
              const pct =
                rep.minRequiredVolumeM3 > 0
                  ? Math.min(100, Math.round((rep.usableVolumeM3 / rep.minRequiredVolumeM3) * 100))
                  : 100;
              const ringColor =
                rep.status === 'fail'
                  ? isLight
                    ? '#DC2626'
                    : '#DC6262'
                  : undersized
                  ? isLight
                    ? '#0369A1'
                    : '#D9A441'
                  : isLight
                  ? '#10B981'
                  : '#36B58A';
              const cat = ZONE_CATALOG[rep.type];

              return (
                <div
                  key={rep.zoneId}
                  onClick={() => focusAffected([rep.zoneId])}
                  className="cursor-pointer rounded-[10px] border border-hf-border bg-hf-workspace p-4 hover:border-hf-primary transition-colors"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="h-3 w-3 shrink-0 rounded-sm"
                        style={{ backgroundColor: cat?.color ?? (isLight ? '#2B82D9' : '#6B9FE8') }}
                      />
                      <div className="min-w-0">
                        <div className="truncate font-display text-base font-semibold text-hf-text">
                          {rep.name}
                        </div>
                        <div className="text-xs font-mono text-hf-muted">
                          {rep.capacityLabel}
                        </div>
                      </div>
                    </div>
                    <MiniProgressRing pct={pct} color={ringColor} isLight={isLight} />
                  </div>

                  <div className="mt-3.5 grid grid-cols-3 gap-2 border-t border-hf-border pt-3 text-xs">
                    <div>
                      <div className="text-hf-subtle">Current</div>
                      <div className="mt-0.5 font-mono font-semibold text-hf-text tabular-nums">
                        {rep.floorAreaM2}m² · {rep.usableVolumeM3}m³
                      </div>
                    </div>
                    <div>
                      <div className="text-hf-subtle">Minimum</div>
                      <div
                        className={`mt-0.5 font-mono font-semibold tabular-nums ${
                          undersized ? 'text-hf-danger' : 'text-hf-muted'
                        }`}
                      >
                        {rep.minRequiredAreaM2}m² · {rep.minRequiredVolumeM3}m³
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-hf-subtle">Crew</div>
                      <div
                        className={`mt-0.5 font-mono font-semibold tabular-nums ${
                          rep.supportsCrewCount === null
                            ? 'text-hf-subtle'
                            : rep.supportsCrewCount >= d.mission.crewSize
                            ? 'text-hf-success'
                            : 'text-hf-danger'
                        }`}
                      >
                        {rep.supportsCrewCount === null ? '—' : `${rep.supportsCrewCount} crew`}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Visual Category Score Bars */}
      <div>
        <div className="mb-3">
          <h2 className="font-display text-lg font-semibold text-hf-text">
            Category Scores
          </h2>
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {s.categories.map((cat) => {
            const catTone =
              cat.status === 'pass'
                ? { text: 'text-hf-success', label: 'Pass', bar: 'bg-hf-success' }
                : cat.status === 'fail'
                ? { text: 'text-hf-danger', label: 'Needs Fix', bar: 'bg-hf-danger' }
                : { text: 'text-hf-warning', label: 'Caution', bar: 'bg-hf-warning' };

            return (
              <div
                key={cat.key}
                className="rounded-[10px] border border-hf-border bg-hf-workspace p-4"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    {cat.status === 'pass' ? (
                      <CheckCircle2 className="h-4 w-4 text-hf-success shrink-0" />
                    ) : cat.status === 'fail' ? (
                      <ShieldAlert className="h-4 w-4 text-hf-danger shrink-0" />
                    ) : (
                      <AlertTriangle className="h-4 w-4 text-hf-warning shrink-0" />
                    )}
                    <span className="font-display text-sm font-semibold text-hf-text">
                      {cat.label}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 font-mono text-sm tabular-nums">
                    <span className={`font-sans text-xs font-semibold ${catTone.text}`}>
                      {catTone.label}
                    </span>
                    <span className="font-bold text-hf-text">{cat.score}%</span>
                  </div>
                </div>

                <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-hf-elevated">
                  <div
                    className={`h-full rounded-full ${catTone.bar}`}
                    style={{ width: `${cat.score}%` }}
                  />
                </div>

                {cat.evidence.length > 0 && (
                  <p className="mt-2.5 text-xs text-hf-muted leading-relaxed">
                    {cat.evidence[0]}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Prioritized Improvements & Fixes */}
      <div>
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-semibold text-hf-text">
              Priority Fixes ({s.issues.length})
            </h2>
            <p className="text-sm text-hf-muted">
              Apply recommended fixes or inspect any flagged compartment in 2D.
            </p>
          </div>
        </div>

        {s.issues.length === 0 ? (
          <div className="rounded-[10px] border border-hf-success/50 bg-hf-workspace p-5 text-sm text-hf-success">
            All spacing, doorway clearance, acoustic separation, and crew capacity checks currently pass.
          </div>
        ) : (
          <div className="space-y-3">
            {s.issues.map((issue) => {
              const isOpen = Boolean(expandedIssueIds[issue.id]);
              const badgeTone =
                issue.severity === 'critical'
                  ? 'text-hf-danger'
                  : 'text-hf-warning';
              return (
                <div
                  key={issue.id}
                  className="rounded-[10px] border border-hf-border bg-hf-workspace p-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="max-w-3xl">
                      <div className="flex flex-wrap items-center gap-2 text-xs font-mono uppercase tracking-wider">
                        <span className={`font-semibold ${badgeTone}`}>
                          {issue.severity}
                        </span>
                        {issue.affectedLabels.length > 0 && (
                          <>
                            <span className="text-hf-subtle" aria-hidden="true">·</span>
                            <span className="text-hf-muted normal-case font-sans">
                              {issue.affectedLabels.join(', ')}
                            </span>
                          </>
                        )}
                      </div>
                      <h3 className="mt-1 font-display text-base font-semibold text-hf-text">
                        {issue.title}
                      </h3>
                      <p className="mt-1 text-sm text-hf-muted leading-relaxed">
                        {issue.explanation}
                      </p>
                      <p className="mt-1.5 text-sm font-medium text-hf-primary leading-relaxed">
                        {issue.recommendedAction}
                      </p>
                    </div>

                    <div className="no-print flex items-center gap-2 shrink-0">
                      {issue.affectedIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => focusAffected(issue.affectedIds)}
                          className="flex items-center gap-1.5 rounded-[7px] border border-hf-border bg-hf-elevated px-3.5 py-2 text-sm font-medium text-hf-text hover:border-hf-subtle whitespace-nowrap"
                        >
                          <Crosshair className="h-4 w-4 text-hf-primary" /> Inspect in 2D
                        </button>
                      )}
                      {issue.fix && !activeSimulation && (
                        <button
                          type="button"
                          onClick={() => applyFix(issue.fix!)}
                          className="flex items-center gap-1.5 rounded-[7px] bg-hf-primary px-3.5 py-2 text-sm font-semibold text-hf-on-accent hover:bg-hf-primary-hover transition-colors whitespace-nowrap"
                        >
                          <Wrench className="h-4 w-4" /> {issue.fix.label}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Collapsible Technical Reasoning */}
                  <button
                    type="button"
                    onClick={() => toggleExpand(issue.id)}
                    className="no-print mt-3 flex items-center gap-1.5 text-xs font-medium text-hf-muted hover:text-hf-text transition-colors"
                  >
                    {isOpen ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" />
                    )}
                    Measurements &amp; rule basis
                  </button>
                  {isOpen && (
                    <div className="mt-2.5 grid grid-cols-1 gap-2 rounded-[7px] border border-hf-border bg-hf-main p-3.5 text-xs text-hf-muted sm:grid-cols-2">
                      <div>
                        <span className="font-medium text-hf-text">Measured vs. Target:</span>{' '}
                        <span className="font-mono text-hf-text">
                          {issue.measuredValue ?? 'N/A'} vs {issue.expectedValue ?? 'N/A'}
                        </span>
                      </div>
                      <div>
                        <span className="font-medium text-hf-text">Basis:</span>{' '}
                        {issue.sourceCitation}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
