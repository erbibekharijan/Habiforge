import React, { useMemo, useState } from 'react';
import {
  Award,
  BookmarkPlus,
  Box,
  CheckCircle2,
  GitCompare,
  Layers,
  XCircle,
} from 'lucide-react';
import { Viewport2D } from '@/src/components/Viewport2D';
import { Viewport3D } from '@/src/components/Viewport3D';
import { generateCandidateLayouts } from '@/src/engine/layoutGenerator';
import { evaluateHabitatDesign } from '@/src/engine/scoringEngine';
import { useHabitatStore } from '@/src/store/useHabitatStore';
import { HabitatDesign, ScoreSummary } from '@/src/types/habitat';

interface LayoutProsCons {
  good: string[];
  bad: string[];
}

function analyzeLayoutProsCons(d: HabitatDesign, s: ScoreSummary): LayoutProsCons {
  const good: string[] = [];
  const bad: string[] = [];

  if (s.overlappingZoneIds.length === 0 && s.outOfBoundsZoneIds.length === 0) {
    good.push('Clean geometry with zero zone overlaps or hull boundary violations.');
  } else {
    if (s.overlappingZoneIds.length > 0) {
      bad.push(`${s.overlappingZoneIds.length} overlapping zone(s) block crew movement and fail physical validation.`);
    }
    if (s.outOfBoundsZoneIds.length > 0) {
      bad.push(`${s.outOfBoundsZoneIds.length} zone(s) protrude outside the usable module shell.`);
    }
  }

  if (s.sleepAvailable >= s.sleepRequired) {
    good.push(`Full sleep berth capacity (${s.sleepAvailable}/${s.sleepRequired} crew accommodated).`);
  } else {
    bad.push(`Sleep berth shortfall (${s.sleepAvailable}/${s.sleepRequired} berths available).`);
  }

  if (s.nhvPerCrewM3 >= s.requiredNhvPerCrewM3) {
    good.push(`Habitable volume meets target (${s.nhvPerCrewM3} vs ${s.requiredNhvPerCrewM3} m³/crew).`);
  } else {
    bad.push(`Cramped habitable volume (${s.nhvPerCrewM3} m³/crew vs ${s.requiredNhvPerCrewM3} m³ required).`);
  }

  const reachableCount = s.routeResults.filter((r) => r.isReachable).length;
  if (s.routeResults.length > 0 && reachableCount === s.routeResults.length && s.blockedHatchIds.length === 0) {
    good.push('Unobstructed emergency egress paths from all compartments to external exits.');
  } else if (s.blockedHatchIds.length > 0 || reachableCount < s.routeResults.length) {
    bad.push(`Egress obstruction (${s.blockedHatchIds.length} blocked hatch(es); ${s.routeResults.length - reachableCount} isolated zone(s)).`);
  }

  const spofCount = s.dependencyGraph.singlePointsOfFailure.length;
  if (spofCount === 0 && d.modules.length > 1) {
    good.push('Distributed multi-module redundancy eliminates critical single points of failure.');
  } else if (spofCount > 0) {
    bad.push(`${spofCount} single point(s) of failure — losing one module compromises essential crew functions.`);
  }

  const noiseIssues = s.issues.filter((i) => i.category === 'adjacencyNoise');
  const congestionIssues = s.issues.filter((i) => i.ruleId === 'CON-001');
  if (noiseIssues.length === 0 && congestionIssues.length === 0 && d.zones.length > 2) {
    good.push('Acoustic & sanitary separation satisfied with unobstructed internal walkways.');
  } else {
    if (noiseIssues.length > 0) {
      bad.push(`${noiseIssues.length} adjacency/noise conflict(s) impact crew rest or hygiene.`);
    }
    if (congestionIssues.length > 0) {
      bad.push(`${congestionIssues.length} congested walkway pinch(es) restrict crew passage.`);
    }
  }

  const sizingIssues = s.issues.filter((i) => i.ruleId.startsWith('ZONE-MIN-'));
  if (sizingIssues.length > 0) {
    bad.push(`${sizingIssues.length} compartment(s) below minimum crew-scaled footprint/volume (e.g. Food, Exercise, or Storage).`);
  }

  if (good.length === 0) {
    good.push('Baseline hull structure established; ready for layout corrections.');
  }
  if (bad.length === 0) {
    bad.push('No major layout issues found.');
  }

  return { good, bad };
}

export const CompareView: React.FC = () => {
  const {
    design,
    score,
    showGrid,
    theme,
    snapshots,
    activeComparisonPair,
    setActiveComparisonPair,
    saveComparison,
    saveNamedSnapshot,
    setActiveTab,
  } = useHabitatStore();

  const [comparisonName, setComparisonName] = useState('');
  const [sameProjectOnly, setSameProjectOnly] = useState(true);

  const { leftId, rightId, viewMode } = activeComparisonPair;

  const matchingSnapshots = useMemo(
    () =>
      snapshots.filter(
        (s) =>
          s.design.mission.environment === design.mission.environment &&
          s.design.mission.crewSize === design.mission.crewSize
      ),
    [snapshots, design.mission.environment, design.mission.crewSize]
  );

  const selectableSnapshots = sameProjectOnly ? matchingSnapshots : snapshots;

  const autoVariant = useMemo(() => {
    const candidates = generateCandidateLayouts(design, 'balanced');
    return candidates[0] ?? null;
  }, [design]);

  const effectiveLeftId = useMemo(() => {
    if (leftId === '__current__' || leftId === '__auto_variant__') return leftId;
    if (selectableSnapshots.some((s) => s.id === leftId)) return leftId;
    return '__current__';
  }, [leftId, selectableSnapshots]);

  const effectiveRightId = useMemo(() => {
    if (rightId === '__current__' || rightId === '__auto_variant__') return rightId;
    if (selectableSnapshots.some((s) => s.id === rightId)) return rightId;
    return selectableSnapshots[0]?.id ?? (autoVariant ? '__auto_variant__' : '__current__');
  }, [rightId, selectableSnapshots, autoVariant]);

  const resolveOption = (
    id: string
  ): { label: string; d: HabitatDesign; s: ReturnType<typeof evaluateHabitatDesign> } => {
    if (id === '__current__') {
      return { label: `Current: ${design.name}`, d: design, s: score };
    }
    if (id === '__auto_variant__' && autoVariant) {
      return {
        label: `Auto-Optimized Variant (${autoVariant.label})`,
        d: autoVariant.design,
        s: autoVariant.score,
      };
    }
    const snap = snapshots.find((item) => item.id === id);
    if (snap) {
      return { label: snap.name, d: snap.design, s: evaluateHabitatDesign(snap.design) };
    }
    return { label: design.name, d: design, s: score };
  };

  const left = useMemo(
    () => resolveOption(effectiveLeftId),
    [effectiveLeftId, design, score, snapshots, autoVariant]
  );
  const right = useMemo(
    () => resolveOption(effectiveRightId),
    [effectiveRightId, design, score, snapshots, autoVariant]
  );

  const leftAnalysis = useMemo(() => analyzeLayoutProsCons(left.d, left.s), [left]);
  const rightAnalysis = useMemo(() => analyzeLayoutProsCons(right.d, right.s), [right]);

  const verdict = useMemo(() => {
    const scoreDiff = right.s.overallScore - left.s.overallScore;
    const resDiff = right.s.emergencyResilienceScore - left.s.emergencyResilienceScore;
    const critLeft = left.s.issues.filter((i) => i.severity === 'critical').length;
    const critRight = right.s.issues.filter((i) => i.severity === 'critical').length;

    if (scoreDiff === 0 && resDiff === 0 && critLeft === critRight) {
      return {
        winner: 'tie' as const,
        headline: 'Both layouts perform equally overall.',
        detail: `Both score ${left.s.overallScore}% overall with ${left.s.emergencyResilienceScore}% emergency resilience.`,
      };
    }

    const rightWins =
      scoreDiff > 0 ||
      (scoreDiff === 0 && critRight < critLeft) ||
      (scoreDiff === 0 && critRight === critLeft && resDiff > 0);

    const winnerSide = rightWins ? right : left;
    const loserSide = rightWins ? left : right;
    const absScoreDelta = Math.abs(scoreDiff);
    const absResDelta = Math.abs(resDiff);

    const reasons: string[] = [];
    if (absScoreDelta > 0) {
      reasons.push(`+${absScoreDelta}% higher overall engineering score (${winnerSide.s.overallScore}% vs ${loserSide.s.overallScore}%)`);
    }
    if (winnerSide.s.emergencyResilienceScore > loserSide.s.emergencyResilienceScore) {
      reasons.push(`+${absResDelta}% stronger emergency resilience`);
    }
    const winCrit = winnerSide.s.issues.filter((i) => i.severity === 'critical').length;
    const loseCrit = loserSide.s.issues.filter((i) => i.severity === 'critical').length;
    if (winCrit < loseCrit) {
      reasons.push(`fewer critical failures (${winCrit} vs ${loseCrit})`);
    }
    if (
      winnerSide.s.dependencyGraph.singlePointsOfFailure.length <
      loserSide.s.dependencyGraph.singlePointsOfFailure.length
    ) {
      reasons.push('better multi-module redundancy against single-point loss');
    }

    return {
      winner: rightWins ? ('right' as const) : ('left' as const),
      headline: `${winnerSide.label} is the stronger habitat design.`,
      detail: reasons.length > 0 ? `Why it wins: ${reasons.join(', ')}.` : `Higher compliance across active rule checks.`,
    };
  }, [left, right]);

  const diffZones = useMemo(() => {
    const leftNames = new Set(left.d.zones.map((z) => `${z.name} (${z.moduleId})`));
    const rightNames = new Set(right.d.zones.map((z) => `${z.name} (${z.moduleId})`));
    const onlyLeft = Array.from(leftNames).filter((x) => !rightNames.has(x));
    const onlyRight = Array.from(rightNames).filter((x) => !leftNames.has(x));
    return { onlyLeft, onlyRight };
  }, [left, right]);

  return (
    <div className="flex h-full flex-col gap-5 overflow-y-auto rounded-[10px] border border-hf-border bg-hf-panel p-6 text-sm">
      {/* Header & Save Comparison Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hf-border pb-4">
        <div>
          <h1 className="font-display text-xl font-bold text-hf-text">
            Side-by-Side Layout Comparison
          </h1>
          <p className="mt-0.5 text-sm text-hf-muted">
            Compare any two habitat layouts in 2D or 3D, inspect strengths &amp; defects, and save comparisons.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-[7px] border border-hf-border bg-hf-workspace p-1 text-sm">
            <button
              type="button"
              onClick={() => setActiveComparisonPair({ viewMode: '2d' })}
              className={`flex items-center gap-1.5 rounded-[5px] px-3 py-1.5 font-medium whitespace-nowrap ${
                viewMode === '2d' ? 'bg-hf-primary text-hf-on-accent font-semibold' : 'text-hf-muted hover:text-hf-text'
              }`}
            >
              <Layers className="h-4 w-4" /> 2D Blueprint
            </button>
            <button
              type="button"
              onClick={() => setActiveComparisonPair({ viewMode: '3d' })}
              className={`flex items-center gap-1.5 rounded-[5px] px-3 py-1.5 font-medium whitespace-nowrap ${
                viewMode === '3d' ? 'bg-hf-primary text-hf-on-accent font-semibold' : 'text-hf-muted hover:text-hf-text'
              }`}
            >
              <Box className="h-4 w-4" /> 3D Model
            </button>
          </div>

          <input
            type="text"
            value={comparisonName}
            onChange={(e) => setComparisonName(e.target.value)}
            placeholder="Name this comparison..."
            className="rounded-[7px] border border-hf-border bg-hf-workspace px-3 py-2 text-sm text-hf-text placeholder:text-hf-subtle focus:border-hf-primary focus:outline-none"
          />
          <button
            type="button"
            onClick={() => {
              saveComparison({
                name: comparisonName || `${left.label} vs ${right.label}`,
                leftId: effectiveLeftId,
                rightId: effectiveRightId,
                leftLabel: left.label,
                rightLabel: right.label,
                viewMode,
                verdictSummary: verdict.headline,
              });
              setComparisonName('');
            }}
            className="flex items-center gap-1.5 rounded-[7px] bg-hf-primary px-3.5 py-2 text-sm font-semibold text-hf-on-accent hover:bg-hf-primary-hover whitespace-nowrap"
          >
            <BookmarkPlus className="h-4 w-4" /> Save Comparison
          </button>
        </div>
      </div>

      {/* Selector Bar (Filtered to same mission environment + crew size by default) */}
      <div className="flex flex-col gap-2.5 rounded-[10px] border border-hf-border bg-hf-workspace px-4 py-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-hf-text">
            <GitCompare className="h-4 w-4 text-hf-primary" />
            <span>Compare Matching Layouts</span>
            <span className="text-hf-subtle" aria-hidden="true">·</span>
            <span className="font-mono text-sm font-medium text-hf-info">
              {design.mission.environment.toUpperCase()} · {design.mission.crewSize} CREW
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-sm">
            <select
              value={effectiveLeftId}
              onChange={(e) => setActiveComparisonPair({ leftId: e.target.value })}
              className="rounded-[7px] border border-hf-border bg-hf-panel px-3 py-1.5 text-sm text-hf-text focus:border-hf-primary focus:outline-none"
            >
              <option value="__current__">Current Working Design</option>
              {autoVariant && (
                <option value="__auto_variant__">
                  Auto-Optimized Variant ({autoVariant.score.overallScore}%)
                </option>
              )}
              {selectableSnapshots.map((sn) => (
                <option key={sn.id} value={sn.id}>
                  {sn.name} ({sn.score}%)
                </option>
              ))}
            </select>
            <span className="text-hf-subtle font-semibold">vs</span>
            <select
              value={effectiveRightId}
              onChange={(e) => setActiveComparisonPair({ rightId: e.target.value })}
              className="rounded-[7px] border border-hf-border bg-hf-panel px-3 py-1.5 text-sm text-hf-text focus:border-hf-primary focus:outline-none"
            >
              <option value="__current__">Current Working Design</option>
              {autoVariant && (
                <option value="__auto_variant__">
                  Auto-Optimized Variant ({autoVariant.score.overallScore}%)
                </option>
              )}
              {selectableSnapshots.map((sn) => (
                <option key={sn.id} value={sn.id}>
                  {sn.name} ({sn.score}%)
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() =>
                saveNamedSnapshot(
                  `${design.name} Variant (${score.overallScore}%)`,
                  'Saved from Compare view.'
                )
              }
              className="rounded-[7px] border border-hf-border bg-hf-elevated px-3 py-1.5 text-sm font-medium text-hf-text hover:border-hf-subtle whitespace-nowrap"
            >
              + Save Snapshot
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('saved')}
              className="ml-1 text-sm text-hf-primary hover:text-hf-primary-hover hover:underline whitespace-nowrap"
            >
              Saved Library →
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hf-border pt-2.5 text-sm text-hf-muted">
          <span>
            {matchingSnapshots.length === 0
              ? 'No saved layouts yet for this mission — comparing against an Auto-Optimized version.'
              : `Showing ${selectableSnapshots.length} saved layout(s) matching ${design.mission.environment} · ${design.mission.crewSize} crew.`}
          </span>
          {snapshots.length > matchingSnapshots.length && (
            <label className="flex items-center gap-2 cursor-pointer text-hf-muted hover:text-hf-text">
              <input
                type="checkbox"
                checked={!sameProjectOnly}
                onChange={(e) => setSameProjectOnly(!e.target.checked)}
                className="accent-hf-primary"
              />
              <span>
                Include other missions ({snapshots.length - matchingSnapshots.length})
              </span>
            </label>
          )}
        </div>
      </div>

      {/* Head-to-Head Winner Banner */}
      <div className="flex items-start gap-3 rounded-[10px] border border-hf-success/60 bg-hf-workspace p-4">
        <Award className="mt-0.5 h-5 w-5 shrink-0 text-hf-success" />
        <div>
          <div className="text-sm font-semibold text-hf-success">
            Comparison Verdict
          </div>
          <div className="mt-0.5 text-base font-bold text-hf-text">{verdict.headline}</div>
          <p className="mt-0.5 text-sm text-hf-muted">{verdict.detail}</p>
        </div>
      </div>

      {/* Dual Side-by-Side Previews (2D or 3D) + Good vs Bad Cards */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {[
          { side: left, analysis: leftAnalysis, isWinner: verdict.winner === 'left', tag: 'Layout A' },
          { side: right, analysis: rightAnalysis, isWinner: verdict.winner === 'right', tag: 'Layout B' },
        ].map(({ side, analysis, isWinner, tag }, idx) => (
          <div
            key={idx}
            className={`flex flex-col overflow-hidden rounded-[10px] border bg-hf-main ${
              isWinner ? 'border-hf-success' : 'border-hf-border'
            }`}
          >
            <div className="flex items-center justify-between border-b border-hf-border bg-hf-workspace px-4 py-3">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-mono text-sm font-medium text-hf-muted shrink-0">
                  {tag}
                </span>
                <span className="text-hf-subtle" aria-hidden="true">·</span>
                <span className="truncate text-base font-semibold text-hf-text">{side.label}</span>
                {isWinner && (
                  <>
                    <span className="text-hf-subtle" aria-hidden="true">·</span>
                    <span className="text-sm font-semibold text-hf-success shrink-0">
                      Recommended
                    </span>
                  </>
                )}
              </div>
              <span
                className={`font-mono text-sm font-bold shrink-0 ${
                  side.s.status === 'Optimal'
                    ? 'text-hf-success'
                    : side.s.status === 'Caution'
                    ? 'text-hf-warning'
                    : 'text-hf-danger'
                }`}
              >
                {side.s.overallScore}% ({side.s.status})
              </span>
            </div>

            <div className="h-72 w-full">
              {viewMode === '2d' ? (
                <Viewport2D
                  design={side.d}
                  score={side.s}
                  gridSnap={true}
                  showGrid={showGrid}
                  theme={theme}
                  conflictFocusOnly={false}
                  selectedModuleId={null}
                  selectedZoneId={null}
                  selectedHatchId={null}
                  readOnly
                  showRoutes={false}
                  onSelectModule={() => {}}
                  onSelectZone={() => {}}
                  onSelectHatch={() => {}}
                  onUpdateZone={() => {}}
                />
              ) : (
                <Viewport3D
                  design={side.d}
                  score={side.s}
                  view3DStyle="cutaway"
                  showLabels3D={false}
                  conflictFocusOnly={false}
                  isEditMode={false}
                  gridSnap={true}
                  showGrid={showGrid}
                  theme={theme}
                  selectedModuleId={null}
                  selectedZoneId={null}
                  cameraResetNonce={0}
                  compact
                  onSelectModule={() => {}}
                  onSelectZone={() => {}}
                  onSelectHatch={() => {}}
                  onUpdateZone={() => {}}
                />
              )}
            </div>

            <div className="grid grid-cols-4 gap-2 border-t border-hf-border bg-hf-workspace p-3 text-center text-sm">
              <div>
                <div className="text-xs text-hf-subtle">Sleep</div>
                <div className="font-mono font-semibold text-hf-text">
                  {side.s.sleepAvailable}/{side.s.sleepRequired}
                </div>
              </div>
              <div>
                <div className="text-xs text-hf-subtle">Usable Vol</div>
                <div className="font-mono font-semibold text-hf-text">
                  {side.s.totalUsableVolumeM3} m³
                </div>
              </div>
              <div>
                <div className="text-xs text-hf-subtle">Issues</div>
                <div className="font-mono font-semibold text-hf-text">
                  {side.s.issues.length}
                </div>
              </div>
              <div>
                <div className="text-xs text-hf-subtle">Single Points</div>
                <div className="font-mono font-semibold text-hf-text">
                  {side.s.dependencyGraph.singlePointsOfFailure.length}
                </div>
              </div>
            </div>

            {/* Why It's Good / Why It's Bad */}
            <div className="grid grid-cols-1 gap-3 border-t border-hf-border bg-hf-panel p-4 text-sm sm:grid-cols-2">
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5 font-semibold text-hf-success">
                  <CheckCircle2 className="h-4 w-4" /> Strengths
                </div>
                {analysis.good.map((g, i) => (
                  <div key={i} className="text-sm text-hf-muted leading-relaxed">
                    • {g}
                  </div>
                ))}
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5 font-semibold text-hf-danger">
                  <XCircle className="h-4 w-4" /> Weaknesses
                </div>
                {analysis.bad.map((b, i) => (
                  <div key={i} className="text-sm text-hf-muted leading-relaxed">
                    • {b}
                  </div>
                ))}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Structural & Inventory Delta */}
      <div className="grid grid-cols-1 gap-3 rounded-[10px] border border-hf-border bg-hf-workspace p-4 text-sm md:grid-cols-2">
        <div>
          <span className="font-semibold text-hf-text">Difference (B − A):</span>{' '}
          <span className="font-mono text-hf-primary">
            {right.s.overallScore - left.s.overallScore >= 0 ? '+' : ''}
            {right.s.overallScore - left.s.overallScore}% overall
          </span>{' '}
          ·{' '}
          <span className="font-mono text-hf-success">
            {right.s.emergencyResilienceScore - left.s.emergencyResilienceScore >= 0 ? '+' : ''}
            {right.s.emergencyResilienceScore - left.s.emergencyResilienceScore}% resilience
          </span>
        </div>
        <div className="text-hf-muted">
          {diffZones.onlyLeft.length === 0 && diffZones.onlyRight.length === 0
            ? 'Same compartments across both layouts.'
            : `Added in B: ${diffZones.onlyRight.join(', ') || 'None'} | Removed vs A: ${
                diffZones.onlyLeft.join(', ') || 'None'
              }`}
        </div>
      </div>
    </div>
  );
};
