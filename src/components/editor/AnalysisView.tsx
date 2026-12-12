import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Printer,
  ShieldAlert,
  Wrench,
} from 'lucide-react';
import { ENVIRONMENT_PRESETS } from '../../data/rules';
import { ZONE_CATALOG } from '../../data/zoneCatalog';
import { useHabitatStore } from '../../store/useHabitatStore';
import { RuleCategoryKey } from '../../types/habitat';
import { Viewport2D } from './Viewport2D';
import { Viewport3D } from './Viewport3D';

const CATEGORY_LABELS: Record<RuleCategoryKey, string> = {
  spaceVolume: 'Habitable Volume',
  crewCapacity: 'Crew Capacity',
  adjacencyNoise: 'Acoustic & Hygiene',
  egressRoutes: 'Egress & Exits',
  geometryCollision: 'Geometry & Fit',
  lifeSupportSystems: 'Life Support & Power',
  resilienceRedundancy: 'Redundancy',
  environmentPreparedness: 'Environment Prep',
};

function ScoreRadialGauge({ score }: { score: number }) {
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, score));
  const offset = circumference - (clamped / 100) * circumference;
  const stroke =
    clamped >= 80 ? '#10B981' : clamped >= 55 ? '#F59E0B' : '#EF4444';

  return (
    <div className="relative flex h-[136px] w-[136px] shrink-0 items-center justify-center">
      <svg width="136" height="136" viewBox="0 0 136 136" className="-rotate-90">
        <circle
          cx="68"
          cy="68"
          r={radius}
          fill="none"
          stroke="#1E2330"
          strokeWidth="10"
        />
        <circle
          cx="68"
          cy="68"
          r={radius}
          fill="none"
          stroke={stroke}
          strokeWidth="10"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          strokeLinecap="butt"
        />
      </svg>
      <div className="absolute flex flex-col items-center">
        <span className="font-mono text-3xl font-bold tabular-nums text-zinc-50">
          {clamped}%
        </span>
        <span className="text-[11px] font-medium text-zinc-400">Overall Score</span>
      </div>
    </div>
  );
}

function CategoryRadarChart({
  scores,
}: {
  scores: Record<RuleCategoryKey, number>;
}) {
  const keys = Object.keys(CATEGORY_LABELS) as RuleCategoryKey[];
  const cx = 150;
  const cy = 135;
  const maxR = 88;
  const rings = [25, 50, 75, 100];

  const polar = (idx: number, value: number) => {
    const angle = (Math.PI * 2 * idx) / keys.length - Math.PI / 2;
    const r = (Math.max(0, Math.min(100, value)) / 100) * maxR;
    return {
      x: cx + Math.cos(angle) * r,
      y: cy + Math.sin(angle) * r,
      lx: cx + Math.cos(angle) * (maxR + 24),
      ly: cy + Math.sin(angle) * (maxR + 18),
    };
  };

  const polygonPoints = keys
    .map((k, idx) => {
      const p = polar(idx, scores[k]);
      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg viewBox="0 0 300 270" className="h-[248px] w-full">
      {rings.map((ring) => {
        const pts = keys
          .map((_, idx) => {
            const p = polar(idx, ring);
            return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
          })
          .join(' ');
        return (
          <polygon
            key={ring}
            points={pts}
            fill="none"
            stroke="#232836"
            strokeWidth="1"
          />
        );
      })}
      {keys.map((k, idx) => {
        const edge = polar(idx, 100);
        return (
          <g key={k}>
            <line
              x1={cx}
              y1={cy}
              x2={edge.x}
              y2={edge.y}
              stroke="#232836"
              strokeWidth="1"
            />
            <text
              x={edge.lx}
              y={edge.ly}
              textAnchor="middle"
              dominantBaseline="middle"
              className="fill-zinc-400 text-[9px] font-medium"
            >
              {CATEGORY_LABELS[k].split(' ')[0]}
            </text>
          </g>
        );
      })}
      <polygon
        points={polygonPoints}
        fill="rgba(245, 158, 11, 0.22)"
        stroke="#F59E0B"
        strokeWidth="2"
      />
      {keys.map((k, idx) => {
        const p = polar(idx, scores[k]);
        return <circle key={k} cx={p.x} cy={p.y} r="3" fill="#F59E0B" />;
      })}
    </svg>
  );
}

function MiniProgressRing({ pct, color }: { pct: number; color: string }) {
  const r = 15;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, pct));
  const offset = c - (clamped / 100) * c;
  return (
    <svg width="38" height="38" viewBox="0 0 38 38" className="-rotate-90 shrink-0">
      <circle cx="19" cy="19" r={r} fill="none" stroke="#1E2330" strokeWidth="3.5" />
      <circle
        cx="19"
        cy="19"
        r={r}
        fill="none"
        stroke={color}
        strokeWidth="3.5"
        strokeDasharray={c}
        strokeDashoffset={offset}
      />
    </svg>
  );
}

export const AnalysisView: React.FC = () => {
  const design = useHabitatStore((s) => s.design);
  const storeReport = useHabitatStore((s) => s.report);
  const activeSimulation = useHabitatStore((s) => s.activeSimulation);
  const applyFix = useHabitatStore((s) => s.applyFix);
  const selectZone = useHabitatStore((s) => s.selectZone);
  const setActiveTab = useHabitatStore((s) => s.setActiveTab);

  const [inspectMode, setInspectMode] = useState<'2d' | '3d'>('2d');
  const [expandedViolations, setExpandedViolations] = useState<Record<string, boolean>>({});

  const activeDesign = activeSimulation ? activeSimulation.simulatedDesign : design;
  const report = activeSimulation ? activeSimulation.simulatedReport : storeReport;
  const envPreset = ENVIRONMENT_PRESETS[activeDesign.mission.environment];

  const strengthsAndRisks = useMemo(() => {
    const entries = (Object.keys(CATEGORY_LABELS) as RuleCategoryKey[]).map((k) => ({
      key: k,
      label: CATEGORY_LABELS[k],
      score: report.categoryScores[k],
    }));
    entries.sort((a, b) => b.score - a.score);
    return {
      top: entries.slice(0, 2),
      weak: entries.slice(-2).reverse(),
    };
  }, [report.categoryScores]);

  const toggleBasis = (id: string) => {
    setExpandedViolations((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="h-full overflow-y-auto bg-[#0B0C10] px-6 py-6">
      <div className="mx-auto flex max-w-6xl flex-col gap-6">
        {/* Printable Report Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border border-zinc-800/90 bg-[#14171F] p-5">
          <div>
            <p className="font-mono text-[11px] text-amber-400">
              Engineering Audit · {envPreset.title}
            </p>
            <h1 className="font-display mt-0.5 text-2xl font-semibold text-zinc-50">
              Habitat Report — {activeDesign.name}
            </h1>
            <p className="mt-1 text-xs text-zinc-400">
              {activeDesign.mission.crewSize} crew · {activeDesign.mission.durationDays} days ·{' '}
              {activeDesign.modules.length} module(s) · Assessment coverage{' '}
              <span className="font-mono text-zinc-200">
                {report.assessmentCoverage.coveragePercent}%
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            className="no-print flex cursor-pointer items-center gap-2 border border-zinc-700 bg-[#0E1015] px-4 py-2 text-xs font-semibold text-zinc-100 hover:border-amber-500/60 hover:text-amber-300"
          >
            <Printer className="h-3.5 w-3.5" />
            Save / Print Report
          </button>
        </div>

        {/* Hero Metrics Row */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Score & Dual Readiness */}
          <div className="flex flex-col justify-between gap-5 border border-zinc-800/90 bg-[#14171F] p-5 lg:col-span-7">
            <div className="flex flex-wrap items-center gap-6">
              <ScoreRadialGauge score={report.overallScore} />
              <div className="flex-1 min-w-[220px] space-y-3.5">
                <div>
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <span className="font-medium text-zinc-200">Daily Comfort (Normal Ops)</span>
                    <span className="font-mono font-semibold tabular-nums text-zinc-100">
                      {report.normalOpsScore}%
                    </span>
                  </div>
                  <div className="h-2 w-full bg-[#0E1015]">
                    <div
                      className="h-full bg-emerald-500 transition-all"
                      style={{ width: `${report.normalOpsScore}%` }}
                    />
                  </div>
                </div>
                <div>
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <span className="font-medium text-zinc-200">
                      Emergency Backup (Resilience)
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-zinc-100">
                      {report.emergencyResilienceScore}%
                    </span>
                  </div>
                  <div className="h-2 w-full bg-[#0E1015]">
                    <div
                      className="h-full bg-sky-400 transition-all"
                      style={{ width: `${report.emergencyResilienceScore}%` }}
                    />
                  </div>
                </div>
                {report.hardCapApplied && (
                  <div className="flex items-start gap-2 border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                    <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{report.hardCapApplied}</span>
                  </div>
                )}
              </div>
            </div>

            {/* 3 KPI Strip */}
            <div className="grid grid-cols-3 gap-3 border-t border-zinc-800 pt-4">
              <div className="border border-zinc-800/80 bg-[#0E1015] p-3">
                <p className="text-[11px] text-zinc-400">Space / Crew</p>
                <p className="font-mono mt-1 text-lg font-bold tabular-nums text-zinc-100">
                  {report.nhvPerCrewM3.toFixed(1)} m³
                </p>
                <p className="font-mono text-[10px] text-zinc-500">
                  Target ≥ {report.requiredNhvPerCrewM3} m³
                </p>
              </div>
              <div className="border border-zinc-800/80 bg-[#0E1015] p-3">
                <p className="text-[11px] text-zinc-400">Crew Berths</p>
                <p className="font-mono mt-1 text-lg font-bold tabular-nums text-zinc-100">
                  {report.totalBerths} / {report.requiredBerths}
                </p>
                <p className="font-mono text-[10px] text-zinc-500">
                  {report.totalBerths >= report.requiredBerths ? 'Capacity met' : 'Berth deficit'}
                </p>
              </div>
              <div className="border border-zinc-800/80 bg-[#0E1015] p-3">
                <p className="text-[11px] text-zinc-400">Escape Exits</p>
                <p className="font-mono mt-1 text-lg font-bold tabular-nums text-zinc-100">
                  {report.reachableExitCount}
                </p>
                <p className="font-mono text-[10px] text-zinc-500">
                  {report.independentPathCount} independent path(s)
                </p>
              </div>
            </div>
          </div>

          {/* 8-Axis Radar */}
          <div className="border border-zinc-800/90 bg-[#14171F] p-5 lg:col-span-5">
            <h2 className="font-display text-sm font-semibold text-zinc-100">
              8-Axis Category Balance
            </h2>
            <CategoryRadarChart scores={report.categoryScores} />
          </div>
        </div>

        {/* What Shapes Your Score + Embedded Inspection */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="flex flex-col gap-4 border border-zinc-800/90 bg-[#14171F] p-5 lg:col-span-5">
            <h2 className="font-display text-sm font-semibold text-zinc-100">
              What Shapes Your Score
            </h2>
            <div className="space-y-2.5">
              {strengthsAndRisks.top.map((item) => (
                <div
                  key={item.key}
                  className="flex items-center justify-between border border-emerald-500/25 bg-emerald-500/5 px-3 py-2.5"
                >
                  <div className="flex items-center gap-2 text-xs text-emerald-200">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                    <span>Strong {item.label}</span>
                  </div>
                  <span className="font-mono text-xs font-semibold tabular-nums text-emerald-300">
                    {item.score}%
                  </span>
                </div>
              ))}
              {strengthsAndRisks.weak.map((item) => (
                <div
                  key={item.key}
                  className="flex items-center justify-between border border-amber-500/25 bg-amber-500/5 px-3 py-2.5"
                >
                  <div className="flex items-center gap-2 text-xs text-amber-200">
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
                    <span>Review {item.label}</span>
                  </div>
                  <span className="font-mono text-xs font-semibold tabular-nums text-amber-300">
                    {item.score}%
                  </span>
                </div>
              ))}
            </div>

            {/* Category Scores Breakdown */}
            <div className="mt-2 space-y-2.5 border-t border-zinc-800 pt-4">
              <p className="text-xs font-medium text-zinc-300">Category Scores</p>
              {(Object.keys(CATEGORY_LABELS) as RuleCategoryKey[]).map((key) => {
                const val = report.categoryScores[key];
                const barColor =
                  val >= 80 ? 'bg-emerald-500' : val >= 55 ? 'bg-amber-500' : 'bg-rose-500';
                return (
                  <div key={key} className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-zinc-300">{CATEGORY_LABELS[key]}</span>
                      <span className="font-mono tabular-nums text-zinc-100">{val}%</span>
                    </div>
                    <div className="h-1.5 w-full bg-[#0E1015]">
                      <div className={`h-full ${barColor}`} style={{ width: `${val}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Embedded Interactive Layout Inspection */}
          <div className="flex flex-col border border-zinc-800/90 bg-[#14171F] lg:col-span-7">
            <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-3">
              <h2 className="font-display text-sm font-semibold text-zinc-100">
                Layout Inspection
              </h2>
              <div className="no-print flex border border-zinc-800 bg-[#0E1015]">
                <button
                  type="button"
                  onClick={() => setInspectMode('2d')}
                  className={`cursor-pointer px-3 py-1 text-[11px] font-medium ${
                    inspectMode === '2d'
                      ? 'bg-amber-500 text-zinc-950'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  2D Blueprint
                </button>
                <button
                  type="button"
                  onClick={() => setInspectMode('3d')}
                  className={`cursor-pointer px-3 py-1 text-[11px] font-medium ${
                    inspectMode === '3d'
                      ? 'bg-amber-500 text-zinc-950'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  3D Cutaway
                </button>
              </div>
            </div>
            <div className="relative h-[380px] w-full bg-[#0B0C10]">
              {inspectMode === '2d' ? (
                <Viewport2D readOnly designOverride={activeDesign} />
              ) : (
                <Viewport3D readOnly designOverride={activeDesign} />
              )}
            </div>
          </div>
        </div>

        {/* Compartment Size & Crew Fit */}
        <div className="border border-zinc-800/90 bg-[#14171F] p-5">
          <h2 className="font-display mb-4 text-sm font-semibold text-zinc-100">
            Compartment Size & Crew Fit
          </h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {report.zoneCapacities.map((zc) => {
              const pct =
                zc.requiredCrew > 0
                  ? Math.min(100, Math.round((zc.supportedCrew / zc.requiredCrew) * 100))
                  : zc.meetsMinimum
                    ? 100
                    : 55;
              const cat = ZONE_CATALOG[zc.zoneType];
              const color = zc.meetsMinimum && pct >= 100 ? '#10B981' : '#F59E0B';
              return (
                <button
                  key={zc.zoneId}
                  type="button"
                  onClick={() => {
                    selectZone(zc.zoneId);
                    setActiveTab('edit');
                  }}
                  className="flex cursor-pointer items-center justify-between gap-3 border border-zinc-800 bg-[#0E1015] p-3 text-left transition-colors hover:border-zinc-600"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="h-2 w-2 shrink-0" style={{ backgroundColor: cat.color }} />
                      <p className="truncate text-xs font-semibold text-zinc-100">{zc.label}</p>
                    </div>
                    <p className="font-mono mt-1 text-[11px] text-zinc-400">
                      {zc.areaM2.toFixed(1)} m² · {zc.summaryText}
                    </p>
                  </div>
                  <MiniProgressRing pct={pct} color={color} />
                </button>
              );
            })}
          </div>
        </div>

        {/* Priority Fixes */}
        <div className="border border-zinc-800/90 bg-[#14171F] p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-zinc-100">
              Priority Fixes ({report.violations.length})
            </h2>
          </div>

          {report.violations.length === 0 ? (
            <div className="flex items-center gap-2 border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs text-emerald-200">
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              <span>All deterministic engineering rules pass for this mission profile.</span>
            </div>
          ) : (
            <div className="space-y-3">
              {report.violations.map((v) => {
                const expanded = Boolean(expandedViolations[v.id]);
                const badgeCls =
                  v.severity === 'critical'
                    ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                    : v.severity === 'major'
                      ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                      : 'border-sky-500/40 bg-sky-500/15 text-sky-300';

                return (
                  <div key={v.id} className="border border-zinc-800 bg-[#0E1015] p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className={`border px-1.5 py-0.5 font-mono text-[10px] uppercase ${badgeCls}`}>
                            {v.severity}
                          </span>
                          <span className="font-mono text-[10px] text-zinc-500">{v.ruleId}</span>
                          <h3 className="text-xs font-semibold text-zinc-100">{v.title}</h3>
                        </div>
                        <p className="text-xs text-zinc-400">{v.description}</p>
                        <p className="text-[11px] text-amber-300/90">Fix: {v.fixSuggestion}</p>
                      </div>

                      <div className="no-print flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => toggleBasis(v.id)}
                          className="flex cursor-pointer items-center gap-1 border border-zinc-700 bg-[#14171F] px-2.5 py-1.5 text-[11px] text-zinc-300 hover:text-zinc-100"
                        >
                          <span>Measurements & rule basis</span>
                          {expanded ? (
                            <ChevronUp className="h-3 w-3" />
                          ) : (
                            <ChevronDown className="h-3 w-3" />
                          )}
                        </button>
                        {v.fixAction && !activeSimulation && (
                          <button
                            type="button"
                            onClick={() => applyFix(v.fixAction!)}
                            className="flex cursor-pointer items-center gap-1 bg-amber-500 px-3 py-1.5 text-[11px] font-semibold text-zinc-950 hover:bg-amber-400"
                          >
                            <Wrench className="h-3 w-3" />
                            Fix
                          </button>
                        )}
                      </div>
                    </div>

                    {expanded && (
                      <div className="mt-3 grid grid-cols-1 gap-2 border-t border-zinc-800 pt-3 text-[11px] sm:grid-cols-3">
                        <div>
                          <span className="text-zinc-500">Measured: </span>
                          <span className="font-mono text-zinc-200">{v.measurement ?? 'N/A'}</span>
                        </div>
                        <div>
                          <span className="text-zinc-500">Threshold: </span>
                          <span className="font-mono text-zinc-200">{v.threshold ?? 'N/A'}</span>
                        </div>
                        <div>
                          <span className="text-zinc-500">Standard: </span>
                          <span className="font-mono text-zinc-300">
                            {v.referenceStandard ?? 'HabiForge Rule Profile'}
                          </span>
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
    </div>
  );
};
