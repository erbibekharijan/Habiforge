import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Box,
  CheckCircle2,
  ChevronDown,
  Crosshair,
  ExternalLink,
  Layers,
  Maximize2,
  Minimize2,
  Printer,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Tag,
  Wrench,
} from 'lucide-react';
import { AiLoadingBar } from '@/src/components/AiLoadingBar';
import { Viewport2D } from '@/src/components/Viewport2D';
import { Viewport3D } from '@/src/components/Viewport3D';
import { CORE_ZONE_TYPES, ZONE_CATALOG } from '@/src/data/zoneCatalog';
import { runAnalysisPossibilitySweep } from '@/src/engine/monteCarloPhysics';
import {
  AnalysisAiAssessment,
  getCachedAnalysisAi,
  setCachedAnalysisAi,
} from '@/src/store/aiResultCache';
import { getDesignFeatureFingerprint, useHabitatStore, View3DStyle } from '@/src/store/useHabitatStore';
import { CategoryAssessment, HabitatDesign, ScoreCategoryKey, ScoreSummary } from '@/src/types/habitat';

function ScoreRadialGauge({
  score,
  status,
  isLight,
}: {
  score: number;
  status: 'Optimal' | 'Caution' | 'Critical';
  isLight: boolean;
}) {
  const radius = 60;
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

  return (
    <div className="relative flex h-44 w-44 shrink-0 items-center justify-center">
      <svg viewBox="0 0 148 148" className="h-full w-full -rotate-90">
        <circle
          cx="74"
          cy="74"
          r={radius}
          fill="none"
          stroke={isLight ? '#E6F2FA' : '#202A36'}
          strokeWidth="12"
        />
        <circle
          cx="74"
          cy="74"
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth="12"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          style={{ transition: 'stroke-dashoffset 450ms ease' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="font-display text-4xl font-semibold tracking-tight text-hf-text tabular-nums">
          {clamped}%
        </span>
        <span className={`mt-1 text-base font-medium ${textTone}`}>{status}</span>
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
  const r = 22;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, pct));
  const offset = c - (clamped / 100) * c;
  return (
    <div className="relative flex h-16 w-16 shrink-0 items-center justify-center">
      <svg viewBox="0 0 56 56" className="h-full w-full -rotate-90">
        <circle
          cx="28"
          cy="28"
          r={r}
          fill="none"
          stroke={isLight ? '#E6F2FA' : '#202A36'}
          strokeWidth="5"
        />
        <circle
          cx="28"
          cy="28"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
        />
      </svg>
      <span className="absolute font-display text-sm font-medium text-hf-text tabular-nums">
        {clamped}%
      </span>
    </div>
  );
}

const FRIENDLY_CAT_NAMES: Record<ScoreCategoryKey, string> = {
  spaceVolume: 'Living Space',
  crewCapacity: 'Crew Capacity',
  adjacencyNoise: 'Quietness',
  egressRoutes: 'Emergency Exits',
  geometryCollision: 'Room Fit',
  lifeSupportSystems: 'Life Support',
  resilienceRedundancy: 'Backup Systems',
  environmentPreparedness: 'Safety Readiness',
};

const RADAR_CAT_LABELS: Record<ScoreCategoryKey, string> = {
  spaceVolume: 'Space',
  crewCapacity: 'Crew Fit',
  adjacencyNoise: 'Quiet',
  egressRoutes: 'Exits',
  geometryCollision: 'Room Fit',
  lifeSupportSystems: 'Air & Power',
  resilienceRedundancy: 'Backup',
  environmentPreparedness: 'Safety',
};

interface CategoryBreakdownPoint {
  title: string;
  detail: string;
  severity: 'critical' | 'major' | 'moderate' | 'info';
}

function buildCategoryBreakdownPoints(
  cat: CategoryAssessment,
  design: HabitatDesign,
  score: ScoreSummary
): CategoryBreakdownPoint[] {
  const points: CategoryBreakdownPoint[] = [];
  const catIssues = score.issues.filter((i) => i.category === cat.key);
  const activeModules = design.modules.filter((m) => !m.damaged && !m.isolated);
  const activeModuleIds = new Set(activeModules.map((m) => m.id));
  const activeZones = design.zones.filter((z) => activeModuleIds.has(z.moduleId));
  const activeZoneTypes = new Set(activeZones.map((z) => z.type));
  const corePresentCount = CORE_ZONE_TYPES.filter((zt) => activeZoneTypes.has(zt)).length;

  for (const iss of catIssues) {
    const metricsPart =
      iss.measuredValue && iss.expectedValue
        ? `${iss.measuredValue} (need ${iss.expectedValue})`
        : iss.explanation;
    points.push({
      title: iss.title,
      detail: `${metricsPart}${iss.recommendedAction ? ` — ${iss.recommendedAction}` : ''}`,
      severity:
        iss.severity === 'critical'
          ? 'critical'
          : iss.severity === 'major'
          ? 'major'
          : 'moderate',
    });
  }

  if (activeModules.length > 0 && activeZones.length === 0) {
    points.push({
      title: 'No rooms placed yet',
      detail: 'Modules are empty shells; place core functional rooms to score this area.',
      severity: 'critical',
    });
    return points;
  }

  if (cat.key === 'resilienceRedundancy') {
    if (design.modules.length <= 1) {
      points.push({
        title: 'Single-module hull cap (max 72%)',
        detail:
          'All critical compartments share one hull. Add a second connected module with backup rooms to lift this cap.',
        severity: 'major',
      });
    } else if (design.modules.some((m) => m.damaged || m.isolated)) {
      points.push({
        title: 'Module offline / isolated',
        detail: `${activeModules.length}/${design.modules.length} modules remain active, reducing structural redundancy.`,
        severity: 'critical',
      });
    }

    const criticalSystems: { label: string; presentInMods: number }[] = [
      {
        label: 'Sleep Quarters',
        presentInMods: activeModules.filter((m) =>
          activeZones.some((z) => z.moduleId === m.id && z.type === 'sleep')
        ).length,
      },
      {
        label: 'Life Support (ECLSS)',
        presentInMods: activeModules.filter((m) =>
          activeZones.some(
            (z) =>
              z.moduleId === m.id &&
              z.type === 'life_support' &&
              (z.supportedCrewRating === undefined || z.supportedCrewRating > 0)
          )
        ).length,
      },
      {
        label: 'Power Bus',
        presentInMods: activeModules.filter((m) =>
          activeZones.some(
            (z) =>
              z.moduleId === m.id &&
              z.type === 'power' &&
              (z.powerOutputKw === undefined || z.powerOutputKw > 0)
          )
        ).length,
      },
      {
        label: 'Medical Bay',
        presentInMods: activeModules.filter((m) =>
          activeZones.some((z) => z.moduleId === m.id && z.type === 'medical')
        ).length,
      },
      {
        label: 'Food / Galley',
        presentInMods: activeModules.filter((m) =>
          activeZones.some((z) => z.moduleId === m.id && z.type === 'food')
        ).length,
      },
      {
        label: 'External Exit',
        presentInMods: activeModules.filter((m) =>
          design.hatches.some(
            (h) =>
              h.moduleId === m.id &&
              h.kind === 'external_exit' &&
              h.status === 'open' &&
              !score.blockedHatchIds.includes(h.id)
          )
        ).length,
      },
    ];

    for (const sys of criticalSystems) {
      if (sys.presentInMods === 0) {
        points.push({
          title: `Missing ${sys.label}`,
          detail: `No active ${sys.label.toLowerCase()} exists in any module, reducing backup resilience.`,
          severity: 'major',
        });
      } else if (design.modules.length > 1 && sys.presentInMods === 1) {
        const alreadyListed = catIssues.some((i) =>
          i.title.toLowerCase().includes(sys.label.split(' ')[0].toLowerCase())
        );
        if (!alreadyListed) {
          points.push({
            title: `No backup ${sys.label}`,
            detail: `Only present in 1 module — duplicate it in another module to prevent single-point loss.`,
            severity: 'moderate',
          });
        }
      }
    }
  } else if (cat.key === 'spaceVolume' && cat.score < 100) {
    if (score.nhvPerCrewM3 < score.requiredNhvPerCrewM3 * 1.15 && catIssues.length === 0) {
      points.push({
        title: 'Tight net habitable volume margin',
        detail: `${score.nhvPerCrewM3} m³/crew vs ${score.requiredNhvPerCrewM3} m³ target (expand module dimensions for comfortable margin).`,
        severity: 'moderate',
      });
    }
    if (corePresentCount < 4) {
      points.push({
        title: `Partial room outfitting (${corePresentCount}/7 core rooms)`,
        detail: 'Space readiness scales down until at least 4 core functional room types are placed.',
        severity: 'moderate',
      });
    }
  } else if (cat.key === 'crewCapacity' && cat.score < 100) {
    const missingCore = CORE_ZONE_TYPES.filter((zt) => !activeZoneTypes.has(zt));
    if (missingCore.length > 0 && !catIssues.some((i) => i.title.toLowerCase().includes('missing'))) {
      points.push({
        title: `Missing core room types (${missingCore.length})`,
        detail: `Add ${missingCore.map((zt) => ZONE_CATALOG[zt].shortLabel).join(', ')} to complete crew support.`,
        severity: 'moderate',
      });
    }
  } else if (cat.key === 'lifeSupportSystems' && cat.score < 100) {
    if (!activeZoneTypes.has('life_support')) {
      points.push({
        title: 'No Life Support (ECLSS) room',
        detail: 'Add a Life Support zone so atmospheric scrubbing and O₂ capacity reach full score.',
        severity: 'major',
      });
    }
    if (!activeZoneTypes.has('power')) {
      points.push({
        title: 'No Power Bus room',
        detail: 'Add a Power & Thermal zone to supply continuous electrical bus capacity.',
        severity: 'major',
      });
    }
    if (cat.missingInputs.length > 0) {
      points.push({
        title: 'Default reserve estimates in use',
        detail: `Missing custom values for ${cat.missingInputs.join(', ')}.`,
        severity: 'info',
      });
    }
  } else if (cat.key === 'environmentPreparedness' && cat.score < 100) {
    if (design.activeHazards?.radiationStormActive && catIssues.length === 0) {
      points.push({
        title: 'Active Solar Radiation Storm (-6%)',
        detail: 'Emergency radiation storm condition deducts a small readiness margin even with shelter active.',
        severity: 'info',
      });
    }
  }

  if (
    (cat.key === 'adjacencyNoise' || cat.key === 'geometryCollision' || cat.key === 'egressRoutes') &&
    cat.score < 100 &&
    points.length === 0 &&
    corePresentCount < 4
  ) {
    points.push({
      title: `Partial outfitting (${corePresentCount}/7 core rooms)`,
      detail: 'Score scales proportionally until at least 4 core room types are placed in the layout.',
      severity: 'info',
    });
  }

  if (points.length === 0 && cat.score < 100 && cat.evidence.length > 0) {
    points.push({
      title: 'Score breakdown',
      detail: cat.evidence.join(' · '),
      severity: 'info',
    });
  }

  return points;
}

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

  const cx = 190;
  const cy = 136;
  const maxR = 84;
  const rings = [0.25, 0.5, 0.75, 1];
  const gridStroke = isLight ? '#DCE8F2' : '#303B49';
  const polyFill = isLight ? 'rgba(43, 130, 217, 0.2)' : 'rgba(107, 159, 232, 0.24)';
  const polyStroke = isLight ? '#2B82D9' : '#6B9FE8';
  const dotOutline = isLight ? '#FFFFFF' : '#111820';
  const labelFill = isLight ? '#334155' : '#E2E8F0';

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
    <svg viewBox="0 0 380 280" className="h-64 w-full max-w-[400px]">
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
        strokeWidth="2.5"
        strokeLinejoin="round"
      />

      {items.map((cat, idx) => {
        const pt = getPoint(idx, Math.max(0.08, Math.min(1, cat.score / 100)));
        const lbl = getPoint(idx, 1.26);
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
            <circle cx={pt.x} cy={pt.y} r="4.5" fill={dotColor} stroke={dotOutline} strokeWidth="1.5" />
            <text
              x={lbl.x}
              y={lbl.y - 5}
              textAnchor={anchor}
              dominantBaseline="middle"
              fill={labelFill}
              fontSize="13"
              fontFamily="Plus Jakarta Sans, sans-serif"
              fontWeight="500"
            >
              {RADAR_CAT_LABELS[cat.key] ?? cat.label}
            </text>
            <text
              x={lbl.x}
              y={lbl.y + 12}
              textAnchor={anchor}
              dominantBaseline="middle"
              fill={dotColor}
              fontSize="12.5"
              fontFamily="Outfit, sans-serif"
              fontWeight="600"
            >
              {cat.score}%
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export const AnalysisView: React.FC<{ isActive?: boolean }> = ({ isActive = true }) => {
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
    setView3DStyle,
  } = useHabitatStore();
  const isLight = theme === 'light';

  const [previewMode, setPreviewMode] = useState<'3d' | '2d'>('3d');
  const [mountedPreviewModes, setMountedPreviewModes] = useState<{ '3d': boolean; '2d': boolean }>({
    '3d': true,
    '2d': false,
  });
  const [previewStyle3D, setPreviewStyle3D] = useState<View3DStyle>('cutaway');
  const [showPreviewLabels, setShowPreviewLabels] = useState(false);
  const [previewExpanded, setPreviewExpanded] = useState(false);

  useEffect(() => {
    setMountedPreviewModes((prev) => (prev[previewMode] ? prev : { ...prev, [previewMode]: true }));
  }, [previewMode]);
  const [selectedCategoryKey, setSelectedCategoryKey] = useState<ScoreCategoryKey | null>(null);
  const [hoveredCategoryKey, setHoveredCategoryKey] = useState<ScoreCategoryKey | null>(null);
  const [tooltipPos, setTooltipPos] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  } | null>(null);
  const [fixFilter, setFixFilter] = useState<'all' | 'critical' | 'auto'>('all');
  const [openTips, setOpenTips] = useState<Record<string, boolean>>({});
  const [aiAnalysis, setAiAnalysis] = useState<AnalysisAiAssessment | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const aiSeqRef = useRef(0);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const categoryCardRefs = useRef<Partial<Record<ScoreCategoryKey, HTMLDivElement | null>>>({});
  const tooltipRef = useRef<HTMLDivElement | null>(null);

  const d = activeSimulation ? activeSimulation.postEventDesign : design;
  const s = activeSimulation ? activeSimulation.postEventScore : score;

  const physicsSweep = useMemo(() => runAnalysisPossibilitySweep(d, s, 2500), [d, s]);
  const designFp = useMemo(() => getDesignFeatureFingerprint(d), [d]);
  const analysisCacheKey = useMemo(
    () =>
      [
        activeSimulation
          ? `${activeSimulation.config.scenario}:${(activeSimulation.appliedMitigations ?? []).join(',')}`
          : 'baseline',
        designFp,
        s.overallScore,
        s.issues.length,
      ].join('|'),
    [activeSimulation, designFp, s.overallScore, s.issues.length]
  );

  const runAnalysisAi = useCallback(
    async (signal?: AbortSignal, forceRefresh = false) => {
      if (!forceRefresh) {
        const cached = getCachedAnalysisAi(analysisCacheKey);
        if (cached) {
          setAiAnalysis(cached);
          setAiError(null);
          setAiLoading(false);
          return;
        }
      }

      const seq = ++aiSeqRef.current;
      setAiAnalysis(null);
      setAiLoading(true);
      setAiError(null);
      try {
        const layoutDigest = {
          label: d.name,
          environment: d.mission.environment,
          crewSize: d.mission.crewSize,
          durationDays: d.mission.durationDays,
          overallScore: s.overallScore,
          status: s.status,
          emergencyResilienceScore: s.emergencyResilienceScore,
          normalOpsScore: s.normalOpsScore,
          totalUsableVolumeM3: s.totalUsableVolumeM3,
          nhvPerCrewM3: s.nhvPerCrewM3,
          requiredNhvPerCrewM3: s.requiredNhvPerCrewM3,
          sleepAvailable: s.sleepAvailable,
          sleepRequired: s.sleepRequired,
          workAvailable: s.workAvailable,
          workRequired: s.workRequired,
          hygieneAvailable: s.hygieneAvailable,
          hygieneRequired: s.hygieneRequired,
          medicalAvailable: s.medicalAvailable,
          exerciseAvailable: s.exerciseAvailable,
          lifeSupportCrewSupported: s.lifeSupportCrewSupported,
          modules: d.modules.map((m) => ({
            id: m.id,
            name: m.name,
            shape: m.shape,
            dimensionsM: `${m.length}×${m.width}×${m.height}m`,
            zoneCount: d.zones.filter((z) => z.moduleId === m.id).length,
          })),
          zones: d.zones.map((z) => ({
            name: z.name,
            type: z.type,
            moduleId: z.moduleId,
            floorAreaM2: Number((z.length * z.width).toFixed(1)),
          })),
          spofs: s.dependencyGraph.singlePointsOfFailure.map(
            (spof) => `${spof.functionName} (100% in ${spof.moduleName})`
          ),
          topIssues: s.issues.slice(0, 5).map((i) => ({
            severity: i.severity,
            title: i.title,
            explanation: i.explanation,
          })),
          blockedHatchesCount: s.blockedHatchIds.length,
          overlappingZonesCount: s.overlappingZoneIds.length,
          outOfBoundsZonesCount: s.outOfBoundsZoneIds.length,
        };

        const resp = await fetch('/api/analysis-ai', {
          method: 'POST',
          signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            layout: layoutDigest,
            physicsSweep: {
              passRatePct: physicsSweep.passRatePct,
              commercialReadiness: physicsSweep.commercialReadiness,
              thermalMarginPct: physicsSweep.thermalMarginPct,
              equilibriumTempC: physicsSweep.equilibriumTempC,
              co2BufferHours: physicsSweep.co2BufferHours,
              pressureHoldMinutes: physicsSweep.pressureHoldMinutes,
              topRiskDrivers: physicsSweep.topRiskDrivers.slice(0, 3),
            },
          }),
        });
        const data = (await resp.json()) as {
          mode?: string;
          analysis?: AnalysisAiAssessment;
          error?: string;
        };
        if (seq !== aiSeqRef.current || signal?.aborted) return;
        if (data.mode === 'ai' && data.analysis) {
          setCachedAnalysisAi(analysisCacheKey, data.analysis);
          setAiAnalysis(data.analysis);
        } else {
          setAiAnalysis(null);
          if (data.error) setAiError(data.error);
        }
      } catch (err) {
        if (signal?.aborted || (err instanceof Error && err.name === 'AbortError')) return;
        if (seq !== aiSeqRef.current) return;
        setAiAnalysis(null);
        setAiError('Could not reach AI analysis server.');
      } finally {
        if (seq === aiSeqRef.current && !signal?.aborted) {
          setAiLoading(false);
        }
      }
    },
    [d, s, physicsSweep, analysisCacheKey]
  );

  useEffect(() => {
    if (!isActive) return;
    const cached = getCachedAnalysisAi(analysisCacheKey);
    if (cached) {
      setAiAnalysis(cached);
      setAiError(null);
      setAiLoading(false);
      return;
    }
    const controller = new AbortController();
    runAnalysisAi(controller.signal, false);
    return () => controller.abort();
  }, [isActive, analysisCacheKey, runAnalysisAi]);

  const activeAiAnalysis =
    aiAnalysis ?? (!aiLoading ? getCachedAnalysisAi(analysisCacheKey) : null);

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

  const openFull3DOverview = () => {
    setView3DStyle(previewStyle3D);
    setViewportMode('3d');
    setActiveTab('overview');
  };

  const envLabel =
    d.mission.environment === 'orbit'
      ? 'Orbit'
      : d.mission.environment === 'moon'
      ? 'Moon Surface'
      : 'Mars Surface';

  const reachableCount = s.routeResults.filter((r) => r.isReachable).length;
  const nhvPct = Math.min(
    100,
    Math.round((s.nhvPerCrewM3 / Math.max(1, s.requiredNhvPerCrewM3)) * 100)
  );

  const visibleIssues = useMemo(() => {
    return s.issues.filter((issue) => {
      if (selectedCategoryKey && issue.category !== selectedCategoryKey) return false;
      if (fixFilter === 'critical') return issue.severity === 'critical';
      if (fixFilter === 'auto') return Boolean(issue.fix);
      return true;
    });
  }, [s.issues, selectedCategoryKey, fixFilter]);

  const criticalCount = s.issues.filter((i) => i.severity === 'critical').length;
  const autoFixableCount = s.issues.filter((i) => Boolean(i.fix)).length;

  const handleApplyNextFix = () => {
    const firstFixable = visibleIssues.find((i) => i.fix) ?? s.issues.find((i) => i.fix);
    if (firstFixable?.fix) {
      applyFix(firstFixable.fix);
    }
  };

  const hoveredCategory = useMemo(
    () => (hoveredCategoryKey ? s.categories.find((c) => c.key === hoveredCategoryKey) ?? null : null),
    [hoveredCategoryKey, s.categories]
  );

  const hoveredBreakdownPoints = useMemo(
    () => (hoveredCategory ? buildCategoryBreakdownPoints(hoveredCategory, d, s) : []),
    [hoveredCategory, d, s]
  );

  const updateTooltipPosition = useCallback(() => {
    if (!hoveredCategoryKey) {
      setTooltipPos(null);
      return;
    }
    const cardEl = categoryCardRefs.current[hoveredCategoryKey];
    const tipEl = tooltipRef.current;
    if (!cardEl || !tipEl) return;

    const frameRect = scrollContainerRef.current?.getBoundingClientRect();
    const safeTop = Math.max(10, (frameRect?.top ?? 0) + 10);
    const safeBottom = Math.min(
      window.innerHeight - 10,
      (frameRect?.bottom ?? window.innerHeight) - 10
    );
    const safeLeft = Math.max(12, (frameRect?.left ?? 0) + 12);
    const safeRight = Math.min(
      window.innerWidth - 12,
      (frameRect?.right ?? window.innerWidth) - 12
    );

    const frameWidth = Math.max(280, safeRight - safeLeft);
    const frameHeight = Math.max(180, safeBottom - safeTop);
    const usesTwoColumns =
      hoveredBreakdownPoints.length > 1 ||
      (hoveredBreakdownPoints.length === 0 && (hoveredCategory?.evidence.length ?? 0) > 1);
    const width = Math.min(usesTwoColumns ? 760 : 460, frameWidth);

    const cardRect = cardEl.getBoundingClientRect();
    if (cardRect.bottom < safeTop - 40 || cardRect.top > safeBottom + 40) {
      setHoveredCategoryKey(null);
      setTooltipPos(null);
      return;
    }

    tipEl.style.width = `${width}px`;
    const measuredHeight = Math.min(tipEl.scrollHeight || 220, frameHeight);
    const gap = 10;
    const spaceBelow = safeBottom - (cardRect.bottom + gap);
    const spaceAbove = cardRect.top - gap - safeTop;

    let top: number;
    if (spaceBelow >= measuredHeight) {
      top = cardRect.bottom + gap;
    } else if (spaceAbove >= measuredHeight) {
      top = cardRect.top - gap - measuredHeight;
    } else {
      const preferredTop =
        spaceBelow >= spaceAbove
          ? cardRect.bottom + gap
          : cardRect.top - gap - measuredHeight;
      top = Math.max(safeTop, Math.min(safeBottom - measuredHeight, preferredTop));
    }

    const left = Math.max(safeLeft, Math.min(safeRight - width, cardRect.left));

    setTooltipPos((prev) =>
      prev &&
      Math.abs(prev.top - top) < 1 &&
      Math.abs(prev.left - left) < 1 &&
      Math.abs(prev.width - width) < 1 &&
      Math.abs(prev.maxHeight - frameHeight) < 1
        ? prev
        : { top, left, width, maxHeight: frameHeight }
    );
  }, [hoveredCategoryKey, hoveredBreakdownPoints.length, hoveredCategory]);

  useLayoutEffect(() => {
    if (!hoveredCategoryKey) {
      setTooltipPos(null);
      return;
    }
    updateTooltipPosition();
  }, [hoveredCategoryKey, hoveredBreakdownPoints, updateTooltipPosition]);

  useEffect(() => {
    if (!hoveredCategoryKey) return;
    const scrollEl = scrollContainerRef.current;
    const onViewportChange = () => updateTooltipPosition();
    scrollEl?.addEventListener('scroll', onViewportChange, { passive: true });
    window.addEventListener('resize', onViewportChange, { passive: true });
    return () => {
      scrollEl?.removeEventListener('scroll', onViewportChange);
      window.removeEventListener('resize', onViewportChange);
    };
  }, [hoveredCategoryKey, updateTooltipPosition]);

  return (
    <div
      ref={scrollContainerRef}
      className="flex h-full flex-col gap-8 overflow-y-auto rounded-[10px] border border-hf-border bg-hf-panel p-6 sm:p-8 lg:p-10 text-base text-hf-text"
    >
      {/* 1. Clean Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-hf-border pb-6">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-hf-text">
            Habitat Analysis
          </h1>
          <p className="mt-1.5 text-lg text-hf-muted">
            {envLabel} · {d.mission.crewSize} Crew · {d.mission.durationDays} Days ·{' '}
            {d.modules.length} Module{d.modules.length === 1 ? '' : 's'}
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={openFull3DOverview}
            className="flex items-center gap-2 rounded-[7px] border border-hf-border bg-hf-elevated px-4 py-2.5 text-base font-medium text-hf-text hover:border-hf-primary transition-colors whitespace-nowrap shrink-0"
          >
            <ExternalLink className="h-4 w-4 text-hf-primary" /> Open 3D View
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="flex items-center gap-2 rounded-[7px] border border-hf-border bg-hf-elevated px-4 py-2.5 text-base font-medium text-hf-text hover:border-hf-subtle transition-colors whitespace-nowrap shrink-0"
          >
            <Printer className="h-4 w-4 text-hf-primary" /> Print Report
          </button>
        </div>
      </div>

      {/* 2. Start Here: Big Score, Balance Graph, Crew Summary */}
      <section aria-label="Overall summary" className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="xl:col-span-5 flex flex-col justify-between rounded-[10px] border border-hf-border bg-hf-workspace p-6">
          <div>
            <h2 className="font-display text-2xl font-medium text-hf-text">
              Overall Readiness
            </h2>
            <p className="mt-1 text-base text-hf-muted">
              {s.issues.length === 0
                ? 'All core safety and comfort checks pass.'
                : `${s.issues.length} item${s.issues.length === 1 ? '' : 's'} to improve below.`}
            </p>
          </div>

          <div className="my-5 flex flex-wrap items-center gap-6">
            <ScoreRadialGauge score={s.overallScore} status={s.status} isLight={isLight} />
            <div className="min-w-[180px] flex-1 space-y-5">
              <div>
                <div className="flex items-center justify-between text-base text-hf-muted">
                  <span>Daily Comfort</span>
                  <span className="font-display text-lg font-medium text-hf-text tabular-nums">
                    {s.normalOpsScore}%
                  </span>
                </div>
                <div className="mt-2 h-3 w-full overflow-hidden rounded-full bg-hf-elevated">
                  <div
                    className="h-full rounded-full bg-hf-primary"
                    style={{ width: `${s.normalOpsScore}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-base text-hf-muted">
                  <span>Emergency Backup</span>
                  <span className="font-display text-lg font-medium text-hf-info tabular-nums">
                    {s.emergencyResilienceScore}%
                  </span>
                </div>
                <div className="mt-2 h-3 w-full overflow-hidden rounded-full bg-hf-elevated">
                  <div
                    className="h-full rounded-full bg-hf-info"
                    style={{ width: `${s.emergencyResilienceScore}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-4 border-t border-hf-border pt-5">
            <div>
              <div className="text-sm font-normal text-hf-muted">Space / Crew</div>
              <div
                className={`mt-1 font-display text-2xl font-semibold tabular-nums ${
                  s.nhvPerCrewM3 >= s.requiredNhvPerCrewM3 ? 'text-hf-text' : 'text-hf-danger'
                }`}
              >
                {s.nhvPerCrewM3} m³
              </div>
            </div>
            <div>
              <div className="text-sm font-normal text-hf-muted">Sleep Beds</div>
              <div
                className={`mt-1 font-display text-2xl font-semibold tabular-nums ${
                  s.sleepAvailable >= s.sleepRequired ? 'text-hf-success' : 'text-hf-danger'
                }`}
              >
                {s.sleepAvailable} / {s.sleepRequired}
              </div>
            </div>
            <div>
              <div className="text-sm font-normal text-hf-muted">Clear Exits</div>
              <div
                className={`mt-1 font-display text-2xl font-semibold tabular-nums ${
                  reachableCount === s.routeResults.length && s.blockedHatchIds.length === 0
                    ? 'text-hf-success'
                    : 'text-hf-danger'
                }`}
              >
                {reachableCount} / {s.routeResults.length}
              </div>
            </div>
          </div>
        </div>

        <div className="xl:col-span-4 flex flex-col justify-between rounded-[10px] border border-hf-border bg-hf-workspace p-6">
          <div>
            <h2 className="font-display text-2xl font-medium text-hf-text">
              Balance Graph
            </h2>
            <p className="mt-1 text-base text-hf-muted">
              Performance across all 8 habitat areas.
            </p>
          </div>
          <div className="mt-2 flex flex-1 items-center justify-center">
            <CategoryRadarChart categories={s.categories} isLight={isLight} />
          </div>
        </div>

        <div className="xl:col-span-3 flex flex-col justify-between rounded-[10px] border border-hf-border bg-hf-workspace p-6">
          <div>
            <h2 className="font-display text-2xl font-medium text-hf-text">
              Crew Capacity
            </h2>
            <p className="mt-1 text-base text-hf-muted">
              Key facilities for {d.mission.crewSize} crew.
            </p>
          </div>

          <div className="my-4 space-y-5">
            <div>
              <div className="flex items-center justify-between text-base">
                <span className="text-hf-muted">Space Target</span>
                <span className="font-display font-medium text-hf-text tabular-nums">
                  {s.nhvPerCrewM3} / {s.requiredNhvPerCrewM3} m³
                </span>
              </div>
              <div className="mt-2 h-3 w-full overflow-hidden rounded-full bg-hf-elevated">
                <div
                  className={`h-full rounded-full ${
                    s.nhvPerCrewM3 >= s.requiredNhvPerCrewM3 ? 'bg-hf-success' : 'bg-hf-danger'
                  }`}
                  style={{ width: `${nhvPct}%` }}
                />
              </div>
            </div>

            <div className="space-y-3 border-t border-hf-border pt-4 text-lg">
              <div className="flex items-center justify-between">
                <span className="text-hf-muted">Workstations</span>
                <span className="font-display font-medium text-hf-text tabular-nums">
                  {s.workAvailable} / {s.workRequired}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-hf-muted">Hygiene</span>
                <span className="font-display font-medium text-hf-text tabular-nums">
                  {s.hygieneAvailable} / {s.hygieneRequired}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-hf-muted">Exercise</span>
                <span className="font-display font-medium text-hf-text tabular-nums">
                  {s.exerciseAvailable} / {s.exerciseRequired}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-hf-muted">Medical Bay</span>
                <span className="font-display font-medium text-hf-text tabular-nums">
                  {s.medicalAvailable} / {s.medicalRequired}
                </span>
              </div>
            </div>
          </div>

          <div className="border-t border-hf-border pt-3.5 text-base font-normal text-hf-muted">
            {s.blockedHatchIds.length > 0
              ? `${s.blockedHatchIds.length} doorway blocked`
              : 'All exterior exits clear'}
          </div>
        </div>
      </section>

      {/* 2B. 2,500-Trial Physics Sweep & Commercial AI Review */}
      <section
        aria-label="Physics and AI Commercial Review"
        className="rounded-[10px] border border-hf-border bg-hf-workspace p-6 space-y-5"
      >
        {aiLoading ? (
          <AiLoadingBar
            variant="analysis"
            title="Running 2,500 Physics Trials & AI Review..."
          />
        ) : (
          <>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2.5 text-base font-medium text-hf-primary">
                  <Sparkles className="h-5 w-5" />
                  <span>AI &amp; {physicsSweep.trialsEvaluated.toLocaleString()}-Trial Physics Check</span>
                  <span className="text-hf-subtle" aria-hidden="true">·</span>
                  <span
                    className={
                      (activeAiAnalysis?.commercialGrade ?? physicsSweep.commercialReadiness) === 'Mission-Ready'
                        ? 'text-hf-success'
                        : (activeAiAnalysis?.commercialGrade ?? physicsSweep.commercialReadiness) === 'Conditional'
                        ? 'text-hf-warning'
                        : 'text-hf-danger'
                    }
                  >
                    {activeAiAnalysis?.commercialGrade ?? physicsSweep.commercialReadiness}
                  </span>
                </div>
                <h2 className="font-display text-2xl sm:text-3xl font-semibold text-hf-text">
                  Commercial Viability &amp; Physical Margin
                </h2>
                <p className="text-lg text-hf-muted max-w-3xl leading-relaxed">
                  {activeAiAnalysis
                    ? activeAiAnalysis.executiveSummary
                    : `Tested across ${physicsSweep.trialsEvaluated.toLocaleString()} thermal, air, and single-fault variations: ${physicsSweep.passRatePct}% pass rate.`}
                </p>
              </div>

              <button
                type="button"
                disabled={aiLoading}
                onClick={() => runAnalysisAi(undefined, true)}
                className="no-print inline-flex h-11 items-center gap-2 rounded-[7px] border border-hf-primary/60 bg-hf-panel px-5 text-base font-medium text-hf-primary hover:bg-hf-primary hover:text-hf-on-accent disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
              >
                <RefreshCw className="h-5 w-5" />
                <span>Re-Run AI Check</span>
              </button>
            </div>

            {/* 4 Clean Physics Metrics */}
            <div className="grid grid-cols-2 gap-5 border-t border-hf-border pt-5 sm:grid-cols-4">
              <div>
                <div className="text-base font-normal text-hf-muted">2,500-Run Pass Rate</div>
                <div
                  className={`mt-1.5 font-mono text-3xl font-semibold tabular-nums ${
                    physicsSweep.passRatePct >= 80
                      ? 'text-hf-success'
                      : physicsSweep.passRatePct >= 55
                      ? 'text-hf-warning'
                      : 'text-hf-danger'
                  }`}
                >
                  {physicsSweep.passRatePct}%
                </div>
              </div>
              <div>
                <div className="text-base font-normal text-hf-muted">Heat Cooling Margin</div>
                <div className="mt-1.5 font-mono text-3xl font-semibold text-hf-text tabular-nums">
                  {physicsSweep.thermalMarginPct}%
                  <span className="ml-1.5 text-base font-normal text-hf-muted">
                    ({physicsSweep.equilibriumTempC}°C)
                  </span>
                </div>
              </div>
              <div>
                <div className="text-base font-normal text-hf-muted">Air Buffer (No Scrubber)</div>
                <div className="mt-1.5 font-mono text-3xl font-semibold text-hf-text tabular-nums">
                  {physicsSweep.co2BufferHours} hrs
                </div>
              </div>
              <div>
                <div className="text-base font-normal text-hf-muted">Small Leak Window</div>
                <div className="mt-1.5 font-mono text-3xl font-semibold text-hf-text tabular-nums">
                  {physicsSweep.pressureHoldMinutes} min
                </div>
              </div>
            </div>

            {/* Priority Fixes vs Keep As-Is */}
            <div className="grid grid-cols-1 gap-6 border-t border-hf-border pt-5 lg:grid-cols-2">
              <div>
                <h3 className="text-xl font-medium text-hf-danger">What to Fix First (Highest Impact)</h3>
                <ul className="mt-3 space-y-3">
                  {(activeAiAnalysis && activeAiAnalysis.priorityFixes.length > 0
                    ? activeAiAnalysis.priorityFixes
                    : physicsSweep.topRiskDrivers.map((r) => ({
                        title: r.label,
                        why: `Caused failures in ${r.failureRatePct}% of 2,500 physical test runs.`,
                        impact: `Could raise pass rate by +${physicsSweep.projectedGainIfFixedPct}%`,
                      }))
                  ).map((fix, idx) => (
                    <li key={idx} className="text-lg leading-relaxed">
                      <span className="font-medium text-hf-text">{fix.title}</span>
                      <span className="text-hf-muted"> — {fix.why} </span>
                      <span className="font-medium text-hf-success">({fix.impact})</span>
                    </li>
                  ))}
                  {(!activeAiAnalysis || activeAiAnalysis.priorityFixes.length === 0) &&
                    physicsSweep.topRiskDrivers.length === 0 && (
                      <li className="text-lg font-normal text-hf-success">
                        All major physical limits held steady across 2,500 runs.
                      </li>
                    )}
                </ul>
              </div>

              <div>
                <h3 className="text-xl font-medium text-hf-success">Working Well — Do Not Change</h3>
                <ul className="mt-3 space-y-2.5">
                  {(activeAiAnalysis?.keepAsIs ?? [
                    `Hull geometry supports ${physicsSweep.co2BufferHours}h passive CO₂ safety buffer.`,
                    `Thermal rejection holds ${physicsSweep.thermalMarginPct}% margin at ${physicsSweep.equilibriumTempC}°C.`,
                  ]).map((item, idx) => (
                    <li key={idx} className="flex items-start gap-2.5 text-lg text-hf-text/95 leading-relaxed">
                      <span className="text-hf-success font-medium shrink-0" aria-hidden="true">–</span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
                {(activeAiAnalysis?.commercialInsight || aiError) && (
                  <p className="mt-3.5 border-t border-hf-border/60 pt-3 text-base text-hf-muted leading-relaxed">
                    {activeAiAnalysis ? activeAiAnalysis.commercialInsight : `${aiError} Showing 2,500-trial physics sweep.`}
                  </p>
                )}
              </div>
            </div>
          </>
        )}
      </section>

      {/* 3. Live 3D / 2D Habitat Preview */}
      <section aria-label="Habitat preview" className="overflow-hidden rounded-[10px] border border-hf-border bg-hf-main">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hf-border bg-hf-workspace px-5 py-4">
          <div>
            <h2 className="font-display text-2xl font-medium text-hf-text">
              {previewMode === '3d' ? '3D Habitat Preview' : '2D Floorplan'}
            </h2>
            <p className="text-base text-hf-muted">
              {previewMode === '3d'
                ? 'Drag to rotate and inspect the habitat.'
                : 'Top-down room layout and exit paths.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-base">
            <button
              type="button"
              onClick={() => setPreviewMode('3d')}
              className={`flex items-center gap-1.5 rounded-[7px] px-4 py-2 font-medium whitespace-nowrap transition-colors ${
                previewMode === '3d'
                  ? 'bg-hf-primary text-hf-on-accent'
                  : 'border border-hf-border bg-hf-elevated text-hf-muted hover:text-hf-text'
              }`}
            >
              <Box className="h-4 w-4" /> 3D View
            </button>
            <button
              type="button"
              onClick={() => setPreviewMode('2d')}
              className={`flex items-center gap-1.5 rounded-[7px] px-4 py-2 font-medium whitespace-nowrap transition-colors ${
                previewMode === '2d'
                  ? 'bg-hf-primary text-hf-on-accent'
                  : 'border border-hf-border bg-hf-elevated text-hf-muted hover:text-hf-text'
              }`}
            >
              <Layers className="h-4 w-4" /> 2D Plan
            </button>
            {previewMode === '3d' && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const order: View3DStyle[] = ['cutaway', 'exterior', 'exploded'];
                    setPreviewStyle3D(order[(order.indexOf(previewStyle3D) + 1) % order.length]);
                  }}
                  className="rounded-[7px] border border-hf-border bg-hf-elevated px-4 py-2 capitalize text-hf-text hover:border-hf-subtle whitespace-nowrap"
                >
                  {previewStyle3D}
                </button>
                <button
                  type="button"
                  onClick={() => setShowPreviewLabels((prev) => !prev)}
                  className={`flex items-center gap-1.5 rounded-[7px] border px-3.5 py-2 whitespace-nowrap transition-colors ${
                    showPreviewLabels
                      ? 'border-hf-primary/60 bg-hf-elevated text-hf-primary'
                      : 'border-hf-border bg-hf-elevated text-hf-muted hover:text-hf-text'
                  }`}
                >
                  <Tag className="h-4 w-4" /> Labels
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setPreviewExpanded((prev) => !prev)}
              className="flex items-center gap-1.5 rounded-[7px] border border-hf-border bg-hf-elevated px-3.5 py-2 text-hf-text hover:border-hf-subtle whitespace-nowrap"
            >
              {previewExpanded ? (
                <>
                  <Minimize2 className="h-4 w-4" /> Smaller
                </>
              ) : (
                <>
                  <Maximize2 className="h-4 w-4" /> Larger
                </>
              )}
            </button>
          </div>
        </div>

        <div className={`${previewExpanded ? 'h-[520px]' : 'h-[390px]'} relative w-full`}>
          {mountedPreviewModes['3d'] && (
            <div className={previewMode === '3d' ? 'h-full w-full' : 'hidden'}>
              <Viewport3D
                design={d}
                score={s}
                view3DStyle={previewStyle3D}
                showLabels3D={showPreviewLabels}
                conflictFocusOnly={false}
                isEditMode={false}
                gridSnap={true}
                showGrid={showGrid}
                theme={theme}
                selectedModuleId={selectedModuleId}
                selectedZoneId={selectedZoneId}
                cameraResetNonce={0}
                isActive={isActive && previewMode === '3d'}
                onSelectModule={selectModule}
                onSelectZone={selectZone}
                onSelectHatch={selectHatch}
                onUpdateZone={() => {}}
              />
            </div>
          )}
          {mountedPreviewModes['2d'] && (
            <div className={previewMode === '2d' ? 'h-full w-full' : 'hidden'}>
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
            </div>
          )}
        </div>
      </section>

      {/* 4. Interactive Category Scores */}
      <section aria-label="Category scores">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-display text-2xl font-medium text-hf-text">
              Category Scores
            </h2>
            <p className="mt-1 text-base text-hf-muted">
              Hover any area to see point-by-point score reasons, or click to filter fixes below.
            </p>
          </div>
          {selectedCategoryKey && (
            <button
              type="button"
              onClick={() => setSelectedCategoryKey(null)}
              className="rounded-[7px] border border-hf-border bg-hf-elevated px-3.5 py-2 text-sm font-medium text-hf-primary hover:border-hf-primary"
            >
              Show All Categories
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {s.categories.map((cat) => {
            const isSelected = selectedCategoryKey === cat.key;
            const catIssuesCount = s.issues.filter((i) => i.category === cat.key).length;
            const catTone =
              cat.status === 'pass'
                ? { text: 'text-hf-success', label: 'Good', bar: 'bg-hf-success' }
                : cat.status === 'fail'
                ? { text: 'text-hf-danger', label: 'Needs Fix', bar: 'bg-hf-danger' }
                : { text: 'text-hf-warning', label: 'Caution', bar: 'bg-hf-warning' };

            return (
              <div
                key={cat.key}
                ref={(el) => {
                  categoryCardRefs.current[cat.key] = el;
                }}
                onMouseEnter={() => setHoveredCategoryKey(cat.key)}
                onMouseLeave={() =>
                  setHoveredCategoryKey((prev) => (prev === cat.key ? null : prev))
                }
              >
                <button
                  type="button"
                  onFocus={() => setHoveredCategoryKey(cat.key)}
                  onBlur={() =>
                    setHoveredCategoryKey((prev) => (prev === cat.key ? null : prev))
                  }
                  onClick={() =>
                    setSelectedCategoryKey((prev) => (prev === cat.key ? null : cat.key))
                  }
                  className={`w-full text-left rounded-[10px] border p-5 transition-all duration-150 hover:-translate-y-0.5 ${
                    isSelected
                      ? 'border-hf-primary bg-hf-elevated'
                      : 'border-hf-border bg-hf-workspace hover:border-hf-primary/70'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-xl font-medium text-hf-text">
                      {FRIENDLY_CAT_NAMES[cat.key] ?? cat.label}
                    </span>
                    {cat.status === 'pass' ? (
                      <CheckCircle2 className="h-5 w-5 text-hf-success shrink-0" />
                    ) : cat.status === 'fail' ? (
                      <ShieldAlert className="h-5 w-5 text-hf-danger shrink-0" />
                    ) : (
                      <AlertTriangle className="h-5 w-5 text-hf-warning shrink-0" />
                    )}
                  </div>

                  <div className="mt-3 flex items-baseline justify-between">
                    <span className="font-display text-3xl font-semibold text-hf-text tabular-nums">
                      {cat.score}%
                    </span>
                    <span className={`text-base font-medium ${catTone.text}`}>
                      {catIssuesCount > 0
                        ? `${catIssuesCount} fix${catIssuesCount === 1 ? '' : 'es'}`
                        : catTone.label}
                    </span>
                  </div>

                  <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-hf-elevated">
                    <div
                      className={`h-full rounded-full ${catTone.bar}`}
                      style={{ width: `${cat.score}%` }}
                    />
                  </div>
                </button>
              </div>
            );
          })}
        </div>

        {hoveredCategory && (
          <div
            ref={tooltipRef}
            role="tooltip"
            style={
              tooltipPos
                ? {
                    position: 'fixed',
                    top: tooltipPos.top,
                    left: tooltipPos.left,
                    width: tooltipPos.width,
                    maxHeight: tooltipPos.maxHeight,
                  }
                : {
                    position: 'fixed',
                    top: -9999,
                    left: -9999,
                    width: 'min(760px, calc(100vw - 24px))',
                    visibility: 'hidden',
                  }
            }
            className="pointer-events-none z-50 overflow-y-auto rounded-[10px] border border-hf-primary/50 bg-hf-panel p-4 shadow-2xl"
          >
            {(() => {
              const hoveredIssuesCount = s.issues.filter(
                (i) => i.category === hoveredCategory.key
              ).length;
              return (
                <>
                  <div className="flex items-center justify-between gap-3 border-b border-hf-border pb-2.5">
                    <div className="min-w-0">
                      <div className="font-display text-base font-medium text-hf-text">
                        {FRIENDLY_CAT_NAMES[hoveredCategory.key] ?? hoveredCategory.label}
                      </div>
                      <div className="text-xs text-hf-muted">
                        Weight: {hoveredCategory.weight}% of total score ·{' '}
                        {hoveredCategory.checksPassed} passed, {hoveredCategory.checksFailed} failed
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded px-2.5 py-0.5 font-mono text-sm font-medium tabular-nums ${
                        hoveredCategory.status === 'pass'
                          ? 'bg-hf-success/15 text-hf-success'
                          : hoveredCategory.status === 'fail'
                          ? 'bg-hf-danger/15 text-hf-danger'
                          : 'bg-hf-warning/15 text-hf-warning'
                      }`}
                    >
                      {hoveredCategory.score}%
                    </span>
                  </div>

                  {hoveredBreakdownPoints.length > 0 ? (
                    <div className="mt-2.5 space-y-2">
                      <div className="text-xs font-medium text-hf-muted">
                        {hoveredCategory.score < 100
                          ? 'What is reducing this score:'
                          : 'Details:'}
                      </div>
                      <ul
                        className={`grid grid-cols-1 gap-x-5 gap-y-2 ${
                          hoveredBreakdownPoints.length > 1 ? 'md:grid-cols-2' : ''
                        }`}
                      >
                        {hoveredBreakdownPoints.slice(0, 8).map((pt, pIdx) => (
                          <li key={pIdx} className="flex items-start gap-2 text-xs leading-snug">
                            <span
                              className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                                pt.severity === 'critical'
                                  ? 'bg-hf-danger'
                                  : pt.severity === 'major'
                                  ? 'bg-hf-warning'
                                  : pt.severity === 'moderate'
                                  ? 'bg-hf-primary'
                                  : 'bg-hf-muted'
                              }`}
                            />
                            <div className="min-w-0">
                              <div className="font-medium text-hf-text">{pt.title}</div>
                              <div className="text-hf-muted">{pt.detail}</div>
                            </div>
                          </li>
                        ))}
                      </ul>
                      {hoveredBreakdownPoints.length > 8 && (
                        <div className="text-xs text-hf-subtle">
                          +{hoveredBreakdownPoints.length - 8} more issue(s) — click card to filter all below.
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="mt-2.5 space-y-1.5">
                      <div className="text-xs font-medium text-hf-success">
                        All checks in this area passed with no deductions.
                      </div>
                      {hoveredCategory.evidence.length > 0 && (
                        <ul className="grid grid-cols-1 gap-x-5 gap-y-1 md:grid-cols-2">
                          {hoveredCategory.evidence.map((ev, eIdx) => (
                            <li key={eIdx} className="flex items-start gap-2 text-xs text-hf-muted">
                              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-hf-success" />
                              <span>{ev}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}

                  {hoveredIssuesCount > 0 && (
                    <div className="mt-2.5 border-t border-hf-border/70 pt-2 text-[11px] text-hf-primary">
                      Click card to filter {hoveredIssuesCount} matching fix
                      {hoveredIssuesCount === 1 ? '' : 'es'} below
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        )}
      </section>

      {/* 5. Room Sizes — Large, Clear, Interactive Cards */}
      <section aria-label="Room sizing">
        <div className="mb-4">
          <h2 className="font-display text-2xl font-medium text-hf-text">
            Room Sizes
          </h2>
          <p className="mt-1 text-base text-hf-muted">
            Click any room to edit or resize it.
          </p>
        </div>

        {s.zoneReports.length === 0 ? (
          <div className="rounded-[10px] border border-hf-border bg-hf-workspace p-6 text-lg text-hf-muted">
            No rooms added yet. Open Edit to place rooms inside your habitat.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {s.zoneReports.map((rep) => {
              const undersized =
                rep.floorAreaM2 + 0.01 < rep.minRequiredAreaM2 ||
                rep.usableVolumeM3 + 0.05 < rep.minRequiredVolumeM3 ||
                Boolean(rep.dimensionNote);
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
                <button
                  key={rep.zoneId}
                  type="button"
                  onClick={() => focusAffected([rep.zoneId])}
                  className="group text-left rounded-[10px] border border-hf-border bg-hf-workspace p-6 transition-all duration-150 hover:-translate-y-0.5 hover:border-hf-primary"
                >
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className="h-4 w-4 shrink-0 rounded-sm"
                        style={{ backgroundColor: cat?.color ?? (isLight ? '#2B82D9' : '#6B9FE8') }}
                      />
                      <div className="min-w-0">
                        <div className="truncate font-display text-2xl font-medium text-hf-text">
                          {rep.name}
                        </div>
                        <div className="mt-1 text-lg font-normal text-hf-muted">
                          {rep.capacityLabel}
                        </div>
                      </div>
                    </div>
                    <MiniProgressRing pct={pct} color={ringColor} isLight={isLight} />
                  </div>

                  <div className="mt-5 grid grid-cols-2 gap-4 border-t border-hf-border pt-4">
                    <div>
                      <div className="text-base font-normal text-hf-muted">Current Size</div>
                      <div className="mt-1 font-display text-xl font-medium text-hf-text tabular-nums">
                        {rep.floorAreaM2} m² · {rep.usableVolumeM3} m³
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-base font-normal text-hf-muted">Target Min</div>
                      <div
                        className={`mt-1 font-display text-xl font-medium tabular-nums ${
                          undersized ? 'text-hf-danger' : 'text-hf-muted'
                        }`}
                      >
                        {rep.minRequiredAreaM2} m² area · {rep.minRequiredVolumeM3} m³ vol
                      </div>
                      {rep.minRequiredLengthM !== undefined &&
                        rep.minRequiredWidthM !== undefined &&
                        rep.minRequiredHeightM !== undefined && (
                          <div className="mt-0.5 font-mono text-xs text-hf-muted tabular-nums">
                            Min L×W×H: {rep.minRequiredLengthM}×{rep.minRequiredWidthM}×{rep.minRequiredHeightM} m
                          </div>
                        )}
                    </div>
                  </div>

                  {rep.dimensionNote && (
                    <div className="mt-3 rounded-md border border-hf-danger/30 bg-hf-danger/10 px-3 py-2 text-xs font-medium text-hf-danger">
                      {rep.dimensionNote}
                    </div>
                  )}

                  <div className="mt-4 flex items-center justify-end gap-1.5 text-base font-medium text-hf-primary opacity-90 group-hover:opacity-100">
                    <span>Edit Room</span>
                    <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* 6. Interactive Quick-Fix Action Deck */}
      <section aria-label="Recommended fixes">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold text-hf-text">
              {s.issues.length === 0
                ? 'All Checks Passed'
                : `Quick Fixes (${visibleIssues.length})`}
            </h2>
            <p className="mt-1.5 text-lg text-hf-muted">
              {s.issues.length === 0
                ? 'Your habitat layout meets all requirements.'
                : selectedCategoryKey
                ? `Showing fixes for ${FRIENDLY_CAT_NAMES[selectedCategoryKey]}.`
                : 'Apply a fix directly or jump straight to the room.'}
            </p>
          </div>

          {s.issues.length > 0 && (
            <div className="no-print flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-1 rounded-[8px] border border-hf-border bg-hf-workspace p-1 text-base">
                <button
                  type="button"
                  onClick={() => setFixFilter('all')}
                  className={`rounded-[6px] px-4 py-2 font-medium transition-colors ${
                    fixFilter === 'all'
                      ? 'bg-hf-primary text-hf-on-accent'
                      : 'text-hf-muted hover:text-hf-text'
                  }`}
                >
                  All ({s.issues.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFixFilter('critical')}
                  className={`rounded-[6px] px-4 py-2 font-medium transition-colors ${
                    fixFilter === 'critical'
                      ? 'bg-hf-primary text-hf-on-accent'
                      : 'text-hf-muted hover:text-hf-text'
                  }`}
                >
                  Critical ({criticalCount})
                </button>
                <button
                  type="button"
                  onClick={() => setFixFilter('auto')}
                  className={`rounded-[6px] px-4 py-2 font-medium transition-colors ${
                    fixFilter === 'auto'
                      ? 'bg-hf-primary text-hf-on-accent'
                      : 'text-hf-muted hover:text-hf-text'
                  }`}
                >
                  One-Click ({autoFixableCount})
                </button>
              </div>

              {autoFixableCount > 0 && !activeSimulation && (
                <button
                  type="button"
                  onClick={handleApplyNextFix}
                  className="flex items-center gap-2 rounded-[7px] bg-hf-primary px-5 py-3 text-base font-medium text-hf-on-accent hover:bg-hf-primary-hover transition-colors whitespace-nowrap"
                >
                  <Sparkles className="h-5 w-5" /> Apply Next Fix
                </button>
              )}
            </div>
          )}
        </div>

        {s.issues.length === 0 ? (
          <div className="rounded-[10px] border border-hf-success/50 bg-hf-workspace p-6 text-xl font-normal text-hf-success">
            Everything looks balanced and ready.
          </div>
        ) : visibleIssues.length === 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-hf-border bg-hf-workspace p-6 text-lg text-hf-muted">
            <span>No fixes match this filter.</span>
            <button
              type="button"
              onClick={() => {
                setSelectedCategoryKey(null);
                setFixFilter('all');
              }}
              className="rounded-[7px] border border-hf-border bg-hf-elevated px-5 py-2.5 text-base font-medium text-hf-text hover:border-hf-primary"
            >
              Show All Fixes
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {visibleIssues.map((issue) => {
              const badgeTone =
                issue.severity === 'critical'
                  ? 'text-hf-danger'
                  : 'text-hf-warning';
              const tipOpen = Boolean(openTips[issue.id]);
              return (
                <div
                  key={issue.id}
                  className="flex flex-col justify-between gap-5 rounded-[10px] border border-hf-border bg-hf-workspace p-6 transition-colors hover:border-hf-primary/70"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-base font-medium">
                        <span className={`capitalize ${badgeTone}`}>{issue.severity}</span>
                        {issue.affectedLabels.length > 0 && (
                          <>
                            <span className="text-hf-subtle" aria-hidden="true">·</span>
                            <span className="text-hf-muted font-normal">
                              {issue.affectedLabels.join(', ')}
                            </span>
                          </>
                        )}
                      </div>
                      <h3 className="mt-2 font-display text-2xl font-medium text-hf-text leading-snug">
                        {issue.title}
                      </h3>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        setOpenTips((prev) => ({ ...prev, [issue.id]: !prev[issue.id] }))
                      }
                      aria-expanded={tipOpen}
                      className="no-print flex shrink-0 items-center gap-1.5 rounded-[7px] border border-hf-border bg-hf-elevated px-3.5 py-2 text-base font-medium text-hf-muted hover:text-hf-text"
                    >
                      <span>Tip</span>
                      <ChevronDown
                        className={`h-4 w-4 transition-transform ${tipOpen ? 'rotate-180' : ''}`}
                      />
                    </button>
                  </div>

                  {tipOpen && (
                    <p className="text-lg text-hf-muted leading-relaxed">
                      {issue.recommendedAction}
                    </p>
                  )}

                  <div className="no-print flex flex-wrap items-center gap-3 border-t border-hf-border pt-4">
                    {issue.fix && !activeSimulation && (
                      <button
                        type="button"
                        onClick={() => applyFix(issue.fix!)}
                        className="flex items-center gap-2 rounded-[7px] bg-hf-primary px-5 py-3 text-lg font-medium text-hf-on-accent hover:bg-hf-primary-hover transition-colors whitespace-nowrap"
                      >
                        <Wrench className="h-5 w-5" /> {issue.fix.label}
                      </button>
                    )}
                    {issue.affectedIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => focusAffected(issue.affectedIds)}
                        className="flex items-center gap-2 rounded-[7px] border border-hf-border bg-hf-elevated px-5 py-3 text-lg font-medium text-hf-text hover:border-hf-primary transition-colors whitespace-nowrap"
                      >
                        <Crosshair className="h-5 w-5 text-hf-primary" /> Open Room
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
