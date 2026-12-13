import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BookmarkPlus,
  Box,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  GitCompare,
  Layers,
  RefreshCw,
  Save,
  Sparkles,
} from 'lucide-react';
import { AiLoadingBar } from '@/src/components/AiLoadingBar';
import { Viewport2D } from '@/src/components/Viewport2D';
import { Viewport3D } from '@/src/components/Viewport3D';
import { generateCandidateLayouts } from '@/src/engine/layoutGenerator';
import { evaluateHabitatDesign } from '@/src/engine/scoringEngine';
import {
  AiCompareAnalysis,
  getCachedCompareAi,
  LayoutActionGuide,
  setCachedCompareAi,
} from '@/src/store/aiResultCache';
import { getDesignFeatureFingerprint, useHabitatStore } from '@/src/store/useHabitatStore';
import { HabitatDesign, SavedComparison, ScoreSummary } from '@/src/types/habitat';

function buildLayoutDigest(label: string, d: HabitatDesign, s: ScoreSummary) {
  return {
    label,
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
      (spof) => `${spof.functionName} (all inside ${spof.moduleName})`
    ),
    topIssues: s.issues.slice(0, 6).map((i) => ({
      severity: i.severity,
      title: i.title,
      explanation: i.explanation,
    })),
    blockedHatchesCount: s.blockedHatchIds.length,
    overlappingZonesCount: s.overlappingZoneIds.length,
    outOfBoundsZonesCount: s.outOfBoundsZoneIds.length,
  };
}

/**
 * Simple, plain-English fallback inspection that tells the user directly:
 * what is important to fix, what can wait, and what to leave alone.
 */
function buildSimpleActionGuide(d: HabitatDesign, s: ScoreSummary): LayoutActionGuide {
  const mustFix: string[] = [];
  const optionalFixes: string[] = [];
  const keepAsIs: string[] = [];

  if (s.overlappingZoneIds.length > 0) {
    mustFix.push(`${s.overlappingZoneIds.length} rooms overlap — separate them so doors open cleanly.`);
  }
  if (s.outOfBoundsZoneIds.length > 0) {
    mustFix.push(`${s.outOfBoundsZoneIds.length} room sticks past the outer wall — resize or shift it.`);
  }
  if (s.sleepAvailable < s.sleepRequired) {
    mustFix.push(
      `Add ${s.sleepRequired - s.sleepAvailable} more bed(s) — only ${s.sleepAvailable} of ${s.sleepRequired} crew fit.`
    );
  }
  if (s.blockedHatchIds.length > 0) {
    mustFix.push(`${s.blockedHatchIds.length} exit door is blocked — clear a walking path.`);
  }

  const spofs = s.dependencyGraph.singlePointsOfFailure;
  if (spofs.length > 0) {
    const first = spofs[0];
    if (d.modules.length > 1) {
      mustFix.push(`${first.functionName} is only in ${first.moduleName} — add a backup elsewhere.`);
    } else {
      optionalFixes.push(`All key systems sit in 1 hull — fine for simple builds, less backup.`);
    }
  }

  if (s.nhvPerCrewM3 < s.requiredNhvPerCrewM3) {
    const gap = Math.round(s.requiredNhvPerCrewM3 - s.nhvPerCrewM3);
    if (gap >= 8) {
      mustFix.push(`Too cramped (${s.nhvPerCrewM3} m³ per person; aim for ${s.requiredNhvPerCrewM3} m³).`);
    } else {
      optionalFixes.push(`Living space is slightly tight (${s.nhvPerCrewM3} m³ per person) — okay for now.`);
    }
  }

  const noiseIssues = s.issues.filter((i) => i.category === 'adjacencyNoise');
  if (noiseIssues.length > 0) {
    optionalFixes.push(`Sleep room sits near noisy gear — move later if comfort matters.`);
  }

  const sizingIssues = s.issues.filter((i) => i.id.startsWith('issue-min-size-'));
  if (sizingIssues.length > 0) {
    optionalFixes.push(`${sizingIssues[0].affectedLabels[0]} is a bit small — safe to leave if space is tight.`);
  }

  // What is already good — do not touch
  if (s.overlappingZoneIds.length === 0 && s.outOfBoundsZoneIds.length === 0) {
    keepAsIs.push(`All ${d.zones.length} rooms fit cleanly inside the hull — keep as is.`);
  }
  if (s.sleepAvailable >= s.sleepRequired) {
    keepAsIs.push(`Enough beds for all ${d.mission.crewSize} crew (${s.sleepAvailable}/${s.sleepRequired}).`);
  }
  if (s.blockedHatchIds.length === 0 && s.routeResults.every((r) => r.isReachable)) {
    keepAsIs.push(`Exit paths are open from every room — don't change.`);
  }
  if (s.nhvPerCrewM3 >= s.requiredNhvPerCrewM3) {
    keepAsIs.push(`Plenty of living space (${s.nhvPerCrewM3} m³ per person).`);
  }
  if (spofs.length === 0 && d.modules.length > 1) {
    keepAsIs.push(`Systems are safely spread across ${d.modules.length} rooms.`);
  }

  if (optionalFixes.length === 0) {
    optionalFixes.push(`No extra minor tweaks needed.`);
  }
  if (keepAsIs.length === 0) {
    keepAsIs.push(`Main shell shape fits your ${d.mission.environment} mission.`);
  }

  return {
    mustFix: mustFix.slice(0, 3),
    optionalFixes: optionalFixes.slice(0, 2),
    keepAsIs: keepAsIs.slice(0, 3),
  };
}

const snapshotScoreCache = new WeakMap<HabitatDesign, ScoreSummary>();
function getCachedSnapshotScore(snapDesign: HabitatDesign): ScoreSummary {
  let cached = snapshotScoreCache.get(snapDesign);
  if (!cached) {
    cached = evaluateHabitatDesign(snapDesign);
    snapshotScoreCache.set(snapDesign, cached);
  }
  return cached;
}

export const CompareView: React.FC<{ isActive?: boolean }> = ({ isActive = true }) => {
  const {
    design,
    score,
    showGrid,
    theme,
    snapshots,
    savedComparisons,
    activeComparisonPair,
    setActiveComparisonPair,
    saveComparison,
    saveNamedSnapshot,
    setActiveTab,
  } = useHabitatStore();

  const [comparisonName, setComparisonName] = useState('');
  const [sameProjectOnly, setSameProjectOnly] = useState(true);
  const [aiAnalysis, setAiAnalysis] = useState<AiCompareAnalysis | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiUnconfiguredMsg, setAiUnconfiguredMsg] = useState<string | null>(null);
  const [compareSaveModal, setCompareSaveModal] = useState<{
    open: boolean;
    existing: SavedComparison | null;
    copyName: string;
  }>({ open: false, existing: null, copyName: '' });
  const requestSeqRef = useRef(0);

  const { leftId, rightId, viewMode } = activeComparisonPair;
  const [mountedViewModes, setMountedViewModes] = useState<{ '2d': boolean; '3d': boolean }>(() => ({
    '2d': viewMode === '2d',
    '3d': viewMode === '3d',
  }));

  useEffect(() => {
    setMountedViewModes((prev) => (prev[viewMode] ? prev : { ...prev, [viewMode]: true }));
  }, [viewMode]);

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
      return { label: design.name || 'Current Layout', d: design, s: score };
    }
    if (id === '__auto_variant__' && autoVariant) {
      return {
        label: `Auto-Optimized (${autoVariant.label})`,
        d: autoVariant.design,
        s: autoVariant.score,
      };
    }
    const snap = snapshots.find((item) => item.id === id);
    if (snap) {
      return { label: snap.name, d: snap.design, s: getCachedSnapshotScore(snap.design) };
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

  const leftFingerprint = useMemo(() => getDesignFeatureFingerprint(left.d), [left.d]);
  const rightFingerprint = useMemo(() => getDesignFeatureFingerprint(right.d), [right.d]);
  const compareCacheKey = useMemo(
    () =>
      `${effectiveLeftId}|${effectiveRightId}|${leftFingerprint}|${rightFingerprint}|${left.label}|${right.label}`,
    [effectiveLeftId, effectiveRightId, leftFingerprint, rightFingerprint, left.label, right.label]
  );

  const runAiComparison = useCallback(
    async (signal?: AbortSignal, forceRefresh = false) => {
      if (!forceRefresh) {
        const cached = getCachedCompareAi(compareCacheKey);
        if (cached) {
          setAiAnalysis(cached);
          setAiError(null);
          setAiUnconfiguredMsg(null);
          setAiLoading(false);
          return;
        }
      }

      const seq = ++requestSeqRef.current;
      setAiAnalysis(null);
      setAiLoading(true);
      setAiError(null);
      setAiUnconfiguredMsg(null);
      try {
        const resp = await fetch('/api/compare-analyze', {
          method: 'POST',
          signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            left: buildLayoutDigest(left.label, left.d, left.s),
            right: buildLayoutDigest(right.label, right.d, right.s),
            preferredProvider: 'auto',
          }),
        });
        const data = (await resp.json()) as {
          mode?: string;
          analysis?: AiCompareAnalysis;
          message?: string;
          error?: string;
        };
        if (seq !== requestSeqRef.current || signal?.aborted) return;

        if (data.mode === 'ai' && data.analysis) {
          setCachedCompareAi(compareCacheKey, data.analysis);
          setAiAnalysis(data.analysis);
        } else if (data.mode === 'unconfigured') {
          setAiAnalysis(null);
          setAiUnconfiguredMsg(data.message ?? 'Using instant local check.');
        } else {
          setAiAnalysis(null);
          setAiError(data.error ?? 'AI check unavailable right now.');
        }
      } catch (err) {
        if (signal?.aborted || (err instanceof Error && err.name === 'AbortError')) return;
        if (seq !== requestSeqRef.current) return;
        setAiAnalysis(null);
        setAiError('Could not reach AI comparison server.');
      } finally {
        if (seq === requestSeqRef.current && !signal?.aborted) {
          setAiLoading(false);
        }
      }
    },
    [left, right, compareCacheKey]
  );

  useEffect(() => {
    if (!isActive) return;
    const cached = getCachedCompareAi(compareCacheKey);
    if (cached) {
      setAiAnalysis(cached);
      setAiError(null);
      setAiUnconfiguredMsg(null);
      setAiLoading(false);
      return;
    }
    const controller = new AbortController();
    runAiComparison(controller.signal, false);
    return () => controller.abort();
  }, [isActive, compareCacheKey, runAiComparison]);

  const activeAiAnalysis =
    aiAnalysis ?? (!aiLoading ? getCachedCompareAi(compareCacheKey) : null);

  const fallbackLeftGuide = useMemo(() => buildSimpleActionGuide(left.d, left.s), [left]);
  const fallbackRightGuide = useMemo(() => buildSimpleActionGuide(right.d, right.s), [right]);

  const leftGuide: LayoutActionGuide = activeAiAnalysis ? activeAiAnalysis.left : fallbackLeftGuide;
  const rightGuide: LayoutActionGuide = activeAiAnalysis ? activeAiAnalysis.right : fallbackRightGuide;

  const verdict = useMemo(() => {
    const scoreDiff = right.s.overallScore - left.s.overallScore;
    const resDiff = right.s.emergencyResilienceScore - left.s.emergencyResilienceScore;
    const critLeft = left.s.issues.filter((i) => i.severity === 'critical').length;
    const critRight = right.s.issues.filter((i) => i.severity === 'critical').length;

    if (scoreDiff === 0 && resDiff === 0 && critLeft === critRight) {
      return {
        winner: 'tie' as const,
        headline: 'Both layouts are tied overall.',
        detail: `Both score ${left.s.overallScore}% with similar safety and living space.`,
      };
    }

    const rightWins =
      scoreDiff > 0 ||
      (scoreDiff === 0 && critRight < critLeft) ||
      (scoreDiff === 0 && critRight === critLeft && resDiff > 0);

    const winnerSide = rightWins ? right : left;
    const loserSide = rightWins ? left : right;
    const absScoreDelta = Math.abs(scoreDiff);

    return {
      winner: rightWins ? ('right' as const) : ('left' as const),
      headline: `${winnerSide.label} is the better pick.`,
      detail:
        absScoreDelta > 0
          ? `Scores ${absScoreDelta}% higher (${winnerSide.s.overallScore}% vs ${loserSide.s.overallScore}%) with fewer safety risks.`
          : `Handles emergencies better (${winnerSide.s.emergencyResilienceScore}% vs ${loserSide.s.emergencyResilienceScore}%).`,
    };
  }, [left, right]);

  const activeHeadline = activeAiAnalysis ? activeAiAnalysis.winnerHeadline : verdict.headline;
  const activeDetail = activeAiAnalysis ? activeAiAnalysis.winnerReason : verdict.detail;

  const exactSavedMatch = useMemo(
    () =>
      savedComparisons.find(
        (c) =>
          c.leftLabel.trim().toLowerCase() === left.label.trim().toLowerCase() &&
          c.rightLabel.trim().toLowerCase() === right.label.trim().toLowerCase() &&
          c.leftFingerprint === leftFingerprint &&
          c.rightFingerprint === rightFingerprint &&
          c.viewMode === viewMode
      ) ?? null,
    [savedComparisons, left.label, right.label, leftFingerprint, rightFingerprint, viewMode]
  );

  const samePairDiffFeaturesMatch = useMemo(
    () =>
      exactSavedMatch
        ? null
        : savedComparisons.find(
            (c) =>
              (c.leftLabel.trim().toLowerCase() === left.label.trim().toLowerCase() &&
                c.rightLabel.trim().toLowerCase() === right.label.trim().toLowerCase()) ||
              (c.leftId === effectiveLeftId && c.rightId === effectiveRightId)
          ) ?? null,
    [exactSavedMatch, savedComparisons, left.label, right.label, effectiveLeftId, effectiveRightId]
  );

  const handleSaveComparisonClick = () => {
    const proposedName = comparisonName.trim() || `${left.label} vs ${right.label}`;
    if (exactSavedMatch) {
      saveComparison(
        {
          name: comparisonName.trim() || exactSavedMatch.name,
          leftId: effectiveLeftId,
          rightId: effectiveRightId,
          leftLabel: left.label,
          rightLabel: right.label,
          leftFingerprint,
          rightFingerprint,
          viewMode,
          verdictSummary: activeHeadline,
        },
        { replaceId: exactSavedMatch.id }
      );
      return;
    }

    if (samePairDiffFeaturesMatch) {
      setCompareSaveModal({
        open: true,
        existing: samePairDiffFeaturesMatch,
        copyName:
          comparisonName.trim() || `${left.label} vs ${right.label} (Updated Features)`,
      });
      return;
    }

    saveComparison({
      name: proposedName,
      leftId: effectiveLeftId,
      rightId: effectiveRightId,
      leftLabel: left.label,
      rightLabel: right.label,
      leftFingerprint,
      rightFingerprint,
      viewMode,
      verdictSummary: activeHeadline,
    });
    setComparisonName('');
  };

  return (
    <div className="flex h-full flex-col gap-6 overflow-y-auto rounded-xl border border-hf-border bg-hf-panel dark:bg-[#0D131C] p-6 sm:p-7">
      {/* Top Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-hf-border pb-5">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-hf-text">
            Compare Layouts
          </h1>
          <p className="mt-1.5 text-lg text-hf-muted">
            See which design is better, what to fix first, and what to leave alone.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center rounded-lg border border-hf-border bg-hf-workspace dark:bg-[#131B26] p-1">
            <button
              type="button"
              onClick={() => setActiveComparisonPair({ viewMode: '2d' })}
              className={`flex h-10 items-center gap-1.5 rounded-md px-4 text-base font-medium transition-colors whitespace-nowrap shrink-0 ${
                viewMode === '2d'
                  ? 'bg-hf-primary text-hf-on-accent font-semibold'
                  : 'text-hf-muted hover:text-hf-text'
              }`}
            >
              <Layers className="h-4 w-4" /> 2D Plan
            </button>
            <button
              type="button"
              onClick={() => setActiveComparisonPair({ viewMode: '3d' })}
              className={`flex h-10 items-center gap-1.5 rounded-md px-4 text-base font-medium transition-colors whitespace-nowrap shrink-0 ${
                viewMode === '3d'
                  ? 'bg-hf-primary text-hf-on-accent font-semibold'
                  : 'text-hf-muted hover:text-hf-text'
              }`}
            >
              <Box className="h-4 w-4" /> 3D View
            </button>
          </div>

          <input
            type="text"
            value={comparisonName}
            onChange={(e) => setComparisonName(e.target.value)}
            placeholder="Comparison name..."
            className="h-11 rounded-lg border border-hf-border bg-hf-workspace dark:bg-[#131B26] px-4 text-base text-hf-text placeholder:text-hf-subtle focus:border-hf-primary focus:outline-none"
          />
          <button
            type="button"
            onClick={handleSaveComparisonClick}
            className={`flex h-11 items-center gap-2 rounded-lg px-5 text-base font-bold transition-colors whitespace-nowrap shrink-0 ${
              exactSavedMatch
                ? 'border border-hf-success/60 bg-hf-success/15 text-hf-success hover:bg-hf-success/25'
                : 'bg-hf-primary text-hf-on-accent hover:bg-hf-primary-hover'
            }`}
          >
            {exactSavedMatch ? (
              <>
                <Check className="h-5 w-5" /> Saved in Saved
              </>
            ) : (
              <>
                <BookmarkPlus className="h-5 w-5" /> Save Comparison
              </>
            )}
          </button>
        </div>
      </div>

      {/* Model Selector Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-hf-border bg-hf-workspace dark:bg-[#121A25] px-5 py-4">
        <div className="flex flex-wrap items-center gap-2.5 text-lg font-bold text-hf-text">
          <GitCompare className="h-5 w-5 text-hf-primary" />
          <span>Models</span>
          <span className="text-hf-subtle" aria-hidden="true">·</span>
          <span className="text-base font-medium text-hf-muted">
            {design.mission.crewSize} crew · {design.mission.environment}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Layout A model"
            value={effectiveLeftId}
            onChange={(e) => setActiveComparisonPair({ leftId: e.target.value })}
            className="h-11 rounded-lg border border-hf-border bg-hf-panel dark:bg-[#0D131C] px-3.5 text-base font-semibold text-hf-text focus:border-hf-primary focus:outline-none"
          >
            <option value="__current__">Current Design</option>
            {autoVariant && (
              <option value="__auto_variant__">
                Auto-Optimized ({autoVariant.score.overallScore}%)
              </option>
            )}
            {selectableSnapshots.map((sn) => (
              <option key={sn.id} value={sn.id}>
                {sn.name} ({sn.score}%)
              </option>
            ))}
          </select>

          <span className="text-base font-bold text-hf-subtle px-1">vs</span>

          <select
            aria-label="Layout B model"
            value={effectiveRightId}
            onChange={(e) => setActiveComparisonPair({ rightId: e.target.value })}
            className="h-11 rounded-lg border border-hf-border bg-hf-panel dark:bg-[#0D131C] px-3.5 text-base font-semibold text-hf-text focus:border-hf-primary focus:outline-none"
          >
            <option value="__current__">Current Design</option>
            {autoVariant && (
              <option value="__auto_variant__">
                Auto-Optimized ({autoVariant.score.overallScore}%)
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
            onClick={() => {
              const currentFp = getDesignFeatureFingerprint(design);
              const existingSnap = snapshots.find(
                (sn) => getDesignFeatureFingerprint(sn.design) === currentFp
              );
              if (existingSnap) {
                useHabitatStore.getState().showToast(
                  `Already saved as "${existingSnap.name}" in Saved tab.`,
                  'info'
                );
                return;
              }
              saveNamedSnapshot(
                `${design.name} (${score.overallScore}%)`,
                'Saved from Compare view.'
              );
            }}
            className="h-11 rounded-lg border border-hf-border bg-hf-elevated dark:bg-[#192331] px-4 text-base font-semibold text-hf-text hover:border-hf-primary transition-colors whitespace-nowrap shrink-0"
          >
            + Snapshot
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('saved')}
            className="text-base font-semibold text-hf-primary hover:text-hf-primary-hover hover:underline whitespace-nowrap shrink-0 px-1"
          >
            View in Saved →
          </button>
        </div>

        {snapshots.length > matchingSnapshots.length && (
          <label className="flex w-full items-center gap-2 border-t border-hf-border/60 pt-3 text-base text-hf-muted cursor-pointer hover:text-hf-text">
            <input
              type="checkbox"
              checked={!sameProjectOnly}
              onChange={(e) => setSameProjectOnly(!e.target.checked)}
              className="accent-hf-primary"
            />
            <span>Show other missions ({snapshots.length - matchingSnapshots.length})</span>
          </label>
        )}
      </div>

      {/* YouTube-Style Skeleton + Ring Loader vs. Live Verdict & Side-by-Side Comparison */}
      {aiLoading && (
        <AiLoadingBar
          variant="compare"
          title={`Comparing "${left.label}" vs "${right.label}"...`}
        />
      )}
      <div className={aiLoading ? 'hidden' : 'flex flex-col gap-6'}>
          {/* Winner Verdict Banner */}
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-hf-success/45 bg-hf-workspace/75 dark:bg-[#101A24] px-6 py-5">
            <div className="flex items-start gap-4 min-w-0 flex-1">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-hf-success/12 text-hf-success">
                {activeAiAnalysis ? <Sparkles className="h-6 w-6" /> : <Award className="h-6 w-6" />}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-lg font-bold text-hf-success">
                  <span>Quick Verdict</span>
                  <span className="text-hf-subtle" aria-hidden="true">·</span>
                  <span className="font-medium text-hf-muted">
                    {activeAiAnalysis ? 'Groq AI Guide' : 'Instant Check'}
                  </span>
                </div>
                <h2 className="mt-1 font-display text-2xl sm:text-3xl font-bold text-hf-text leading-snug">
                  {activeHeadline}
                </h2>
                <p className="mt-1.5 text-lg text-hf-muted leading-relaxed">{activeDetail}</p>
                {(aiError || aiUnconfiguredMsg) && (
                  <p className="mt-1.5 text-base text-hf-subtle">
                    {aiError ? `${aiError} Showing built-in guide.` : aiUnconfiguredMsg}
                  </p>
                )}
              </div>
            </div>

            <button
              type="button"
              disabled={aiLoading}
              onClick={() => runAiComparison(undefined, true)}
              className="inline-flex h-11 items-center gap-2 rounded-lg border border-hf-primary/60 bg-hf-panel dark:bg-[#162231] px-5 text-base font-semibold text-hf-primary hover:bg-hf-primary hover:text-hf-on-accent disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className="h-5 w-5" />
              <span>Re-Analyze</span>
            </button>
          </div>

          {/* Side-by-Side Layout Columns */}
          <div className="grid grid-cols-1 gap-7 lg:grid-cols-2">
            {[
              { side: left, guide: leftGuide, isWinner: verdict.winner === 'left', tag: 'Layout A' },
              { side: right, guide: rightGuide, isWinner: verdict.winner === 'right', tag: 'Layout B' },
            ].map(({ side, guide, isWinner, tag }, idx) => {
              const scoreTone =
                side.s.status === 'Optimal'
                  ? 'text-hf-success'
                  : side.s.status === 'Caution'
                  ? 'text-hf-warning'
                  : 'text-hf-danger';

              return (
                <div
                  key={idx}
                  className={`flex flex-col overflow-hidden rounded-xl border bg-hf-workspace/70 dark:bg-[#121A24] ${
                    isWinner
                      ? 'border-hf-success/60 dark:border-emerald-400/50'
                      : 'border-hf-border'
                  }`}
                >
                  {/* Clean Header */}
                  <div className="flex items-center justify-between gap-3 border-b border-hf-border px-6 py-4">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="text-base font-semibold text-hf-muted shrink-0">{tag}</span>
                      <span className="text-hf-subtle" aria-hidden="true">·</span>
                      <span className="truncate font-display text-xl font-bold text-hf-text">
                        {side.label}
                      </span>
                      {isWinner && (
                        <>
                          <span className="text-hf-subtle" aria-hidden="true">·</span>
                          <span className="text-base font-bold text-hf-success shrink-0">
                            Better Choice
                          </span>
                        </>
                      )}
                    </div>
                    <span className={`font-mono text-2xl font-extrabold shrink-0 tabular-nums ${scoreTone}`}>
                      {side.s.overallScore}%
                    </span>
                  </div>

                  {/* 2D / 3D Preview (kept mounted once opened for instant 2D/3D switching) */}
                  <div className="relative h-72 w-full bg-hf-main dark:bg-[#090D14]">
                    {mountedViewModes['2d'] && (
                      <div className={viewMode === '2d' ? 'h-full w-full' : 'hidden'}>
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
                      </div>
                    )}
                    {mountedViewModes['3d'] && (
                      <div className={viewMode === '3d' ? 'h-full w-full' : 'hidden'}>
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
                          isActive={isActive && !aiLoading && viewMode === '3d'}
                          onSelectModule={() => {}}
                          onSelectZone={() => {}}
                          onSelectHatch={() => {}}
                          onUpdateZone={() => {}}
                        />
                      </div>
                    )}
                  </div>

                  {/* Open Inline Stats Row */}
                  <div className="grid grid-cols-4 gap-2 border-t border-hf-border px-5 py-4 text-center">
                    <div>
                      <div className="text-base font-semibold text-hf-muted">Beds</div>
                      <div className="mt-1 font-mono text-2xl font-extrabold text-hf-text tabular-nums">
                        {side.s.sleepAvailable}/{side.s.sleepRequired}
                      </div>
                    </div>
                    <div>
                      <div className="text-base font-semibold text-hf-muted">Space</div>
                      <div className="mt-1 font-mono text-2xl font-extrabold text-hf-text tabular-nums">
                        {side.s.totalUsableVolumeM3} m³
                      </div>
                    </div>
                    <div>
                      <div className="text-base font-semibold text-hf-muted">Problems</div>
                      <div className="mt-1 font-mono text-2xl font-extrabold text-hf-text tabular-nums">
                        {side.s.issues.length}
                      </div>
                    </div>
                    <div>
                      <div className="text-base font-semibold text-hf-muted">No Backup</div>
                      <div className="mt-1 font-mono text-2xl font-extrabold text-hf-text tabular-nums">
                        {side.s.dependencyGraph.singlePointsOfFailure.length}
                      </div>
                    </div>
                  </div>

                  {/* Action Guidance Sections */}
                  <div className="flex flex-col gap-4 border-t border-hf-border px-6 py-6">
                    {/* 1. Must Fix */}
                    <div className="rounded-xl border border-hf-danger/35 bg-hf-danger/6 p-4">
                      <div className="flex items-center gap-2.5 text-xl font-bold text-hf-danger">
                        <AlertTriangle className="h-6 w-6 shrink-0" />
                        <span>Fix First — Important</span>
                      </div>
                      {guide.mustFix.length > 0 ? (
                        <ul className="mt-2.5 space-y-2">
                          {guide.mustFix.map((item, i) => (
                            <li
                              key={i}
                              className="text-lg font-medium text-hf-text leading-relaxed"
                            >
                              {item}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="mt-2 text-lg font-medium text-hf-muted">
                          Nothing urgent to fix.
                        </p>
                      )}
                    </div>

                    {/* 2. Can Wait */}
                    {guide.optionalFixes.length > 0 && (
                      <div className="rounded-xl border border-hf-warning/35 bg-hf-warning/6 p-4">
                        <div className="flex items-center gap-2.5 text-xl font-bold text-hf-warning">
                          <Clock className="h-6 w-6 shrink-0" />
                          <span>Can Wait — Not Urgent</span>
                        </div>
                        <ul className="mt-2.5 space-y-2">
                          {guide.optionalFixes.map((item, i) => (
                            <li
                              key={i}
                              className="text-lg font-medium text-hf-muted leading-relaxed"
                            >
                              {item}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* 3. Keep As-Is */}
                    <div className="rounded-xl border border-hf-success/35 bg-hf-success/6 p-4">
                      <div className="flex items-center gap-2.5 text-xl font-bold text-hf-success">
                        <CheckCircle2 className="h-6 w-6 shrink-0" />
                        <span>Good — Do Not Change</span>
                      </div>
                      <ul className="mt-2.5 space-y-2">
                        {guide.keepAsIs.map((item, i) => (
                          <li
                            key={i}
                            className="text-lg font-medium text-hf-text/95 leading-relaxed"
                          >
                            {item}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
      </div>

      {/* Replace vs Copy Modal When Same Pair Has Changed Features */}
      {compareSaveModal.open && compareSaveModal.existing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-hf-main/80 p-4">
          <div className="w-full max-w-lg rounded-xl border border-hf-border bg-hf-panel p-6 sm:p-7">
            <div className="flex items-start gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-hf-border bg-hf-elevated text-hf-primary">
                <BookmarkPlus className="h-6 w-6" />
              </div>
              <div>
                <h2 className="font-display text-xl font-bold text-hf-text">
                  Replace Existing or Save as Copy?
                </h2>
                <p className="mt-1.5 text-base text-hf-muted leading-relaxed">
                  You already saved <span className="font-semibold text-hf-text">"{compareSaveModal.existing.name}"</span>,
                  but one or both layouts now have updated features.
                </p>
              </div>
            </div>

            <div className="mt-5 space-y-3.5">
              <button
                type="button"
                onClick={() => {
                  saveComparison(
                    {
                      name: comparisonName.trim() || compareSaveModal.existing!.name,
                      leftId: effectiveLeftId,
                      rightId: effectiveRightId,
                      leftLabel: left.label,
                      rightLabel: right.label,
                      leftFingerprint,
                      rightFingerprint,
                      viewMode,
                      verdictSummary: activeHeadline,
                    },
                    { replaceId: compareSaveModal.existing!.id }
                  );
                  setCompareSaveModal({ open: false, existing: null, copyName: '' });
                  setComparisonName('');
                }}
                className="flex w-full items-center justify-between rounded-xl border border-hf-primary bg-hf-elevated px-4 py-3.5 text-left transition-colors hover:bg-hf-primary/15"
              >
                <div>
                  <div className="text-base font-bold text-hf-text">
                    Replace Previous Comparison
                  </div>
                  <div className="text-sm text-hf-muted">
                    Update "{compareSaveModal.existing.name}" with these new features
                  </div>
                </div>
                <Save className="h-5 w-5 shrink-0 text-hf-primary" />
              </button>

              <div className="rounded-xl border border-hf-border bg-hf-workspace p-4 space-y-3">
                <label className="block text-sm font-semibold text-hf-muted">
                  Or Save as New Copy (Different Features)
                </label>
                <input
                  type="text"
                  value={compareSaveModal.copyName}
                  onChange={(e) =>
                    setCompareSaveModal((prev) => ({ ...prev, copyName: e.target.value }))
                  }
                  placeholder="Enter new comparison name..."
                  className="w-full rounded-lg border border-hf-border bg-hf-panel px-3.5 py-2.5 text-base text-hf-text placeholder:text-hf-subtle focus:border-hf-primary focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    saveComparison({
                      name:
                        compareSaveModal.copyName.trim() ||
                        `${left.label} vs ${right.label} Copy`,
                      leftId: effectiveLeftId,
                      rightId: effectiveRightId,
                      leftLabel: left.label,
                      rightLabel: right.label,
                      leftFingerprint,
                      rightFingerprint,
                      viewMode,
                      verdictSummary: activeHeadline,
                    });
                    setCompareSaveModal({ open: false, existing: null, copyName: '' });
                    setComparisonName('');
                  }}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-hf-border bg-hf-elevated px-4 py-2.5 text-base font-semibold text-hf-text hover:border-hf-primary"
                >
                  <Copy className="h-4 w-4 text-hf-primary" />
                  Save as Copy
                </button>
              </div>
            </div>

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() =>
                  setCompareSaveModal({ open: false, existing: null, copyName: '' })
                }
                className="rounded-lg border border-hf-border bg-hf-elevated px-4 py-2 text-base font-medium text-hf-muted hover:text-hf-text"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
