import React, { useMemo, useState } from 'react';
import { ArrowRightLeft, CheckCircle2, Save } from 'lucide-react';
import { generateLayoutCandidates } from '../../engine/layoutGenerator';
import { evaluateHabitatDesign } from '../../engine/scoringEngine';
import { useHabitatStore } from '../../store/useHabitatStore';
import { HabitatDesign, HabitatScoreReport } from '../../types/habitat';
import { Viewport2D } from './Viewport2D';
import { Viewport3D } from './Viewport3D';

interface OptionItem {
  id: string;
  label: string;
  design: HabitatDesign;
  report: HabitatScoreReport;
}

export const CompareView: React.FC = () => {
  const design = useHabitatStore((s) => s.design);
  const report = useHabitatStore((s) => s.report);
  const snapshots = useHabitatStore((s) => s.snapshots);
  const saveComparison = useHabitatStore((s) => s.saveComparison);

  const [viewMode, setViewMode] = useState<'2d' | '3d'>('2d');
  const [includeAllMissions, setIncludeAllMissions] = useState(true);
  const [comparisonName, setComparisonName] = useState('');
  const [savedBanner, setSavedBanner] = useState(false);

  const autoOptimized = useMemo(() => {
    const candidates = generateLayoutCandidates(design, 'balanced');
    return candidates[0];
  }, [design]);

  const options = useMemo<OptionItem[]>(() => {
    const list: OptionItem[] = [
      {
        id: '__current__',
        label: `Current Draft · ${design.name}`,
        design,
        report,
      },
      {
        id: '__auto_opt__',
        label: `Auto-Optimized Variant (${autoOptimized.report.overallScore}%)`,
        design: autoOptimized.design,
        report: autoOptimized.report,
      },
    ];

    snapshots.forEach((snap) => {
      if (
        !includeAllMissions &&
        snap.design.mission.environment !== design.mission.environment
      ) {
        return;
      }
      list.push({
        id: snap.id,
        label: `${snap.name} (${snap.design.mission.environment.toUpperCase()})`,
        design: snap.design,
        report: evaluateHabitatDesign(snap.design),
      });
    });

    return list;
  }, [design, report, autoOptimized, snapshots, includeAllMissions]);

  const [idA, setIdA] = useState<string>('__current__');
  const [idB, setIdB] = useState<string>('__auto_opt__');

  const itemA = options.find((o) => o.id === idA) ?? options[0];
  const itemB = options.find((o) => o.id === idB) ?? options[1] ?? options[0];

  const deltaScore = itemB.report.overallScore - itemA.report.overallScore;
  const deltaComfort = itemB.report.normalOpsScore - itemA.report.normalOpsScore;
  const deltaResilience =
    itemB.report.emergencyResilienceScore - itemA.report.emergencyResilienceScore;
  const deltaNhv = Number(
    (itemB.report.nhvPerCrewM3 - itemA.report.nhvPerCrewM3).toFixed(1)
  );
  const deltaBerths = itemB.report.totalBerths - itemA.report.totalBerths;

  const verdict =
    deltaScore > 0
      ? `Layout B leads by +${deltaScore}% overall score (${itemB.report.overallScore}% vs ${itemA.report.overallScore}%).`
      : deltaScore < 0
        ? `Layout A leads by +${Math.abs(deltaScore)}% overall score (${itemA.report.overallScore}% vs ${itemB.report.overallScore}%).`
        : `Both layouts tie at ${itemA.report.overallScore}% overall score.`;

  const handleSaveComparison = (e: React.FormEvent) => {
    e.preventDefault();
    saveComparison(
      comparisonName || `${itemA.label} vs ${itemB.label}`,
      itemA.id,
      itemB.id,
      itemA.label,
      itemB.label,
      itemA.report.overallScore,
      itemB.report.overallScore
    );
    setComparisonName('');
    setSavedBanner(true);
    window.setTimeout(() => setSavedBanner(false), 2500);
  };

  return (
    <div className="h-full overflow-y-auto bg-[#0B0C10] px-6 py-6">
      <div className="mx-auto flex max-w-6xl flex-col gap-5">
        {/* Top Controls */}
        <div className="flex flex-wrap items-center justify-between gap-4 border border-zinc-800/90 bg-[#14171F] p-5">
          <div>
            <p className="font-mono text-[11px] text-amber-400">Side-by-Side Architecture Diff</p>
            <h1 className="font-display mt-0.5 text-xl font-semibold text-zinc-50">
              Compare Habitat Layouts
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
              <input
                type="checkbox"
                checked={includeAllMissions}
                onChange={(e) => setIncludeAllMissions(e.target.checked)}
                className="accent-amber-500"
              />
              Include other missions
            </label>
            <div className="flex border border-zinc-800 bg-[#0E1015]">
              <button
                type="button"
                onClick={() => setViewMode('2d')}
                className={`cursor-pointer px-3 py-1.5 text-xs font-medium ${
                  viewMode === '2d'
                    ? 'bg-amber-500 text-zinc-950'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                2D Blueprint
              </button>
              <button
                type="button"
                onClick={() => setViewMode('3d')}
                className={`cursor-pointer px-3 py-1.5 text-xs font-medium ${
                  viewMode === '3d'
                    ? 'bg-amber-500 text-zinc-950'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                3D Model
              </button>
            </div>
          </div>
        </div>

        {/* Verdict & Delta Strip */}
        <div className="border border-zinc-800/90 bg-[#14171F] p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-medium text-zinc-100">
              <ArrowRightLeft className="h-4 w-4 text-amber-400" />
              <span>Comparison Verdict: {verdict}</span>
            </div>
            <form onSubmit={handleSaveComparison} className="flex items-center gap-2">
              <input
                type="text"
                value={comparisonName}
                onChange={(e) => setComparisonName(e.target.value)}
                placeholder="Comparison label..."
                className="border border-zinc-800 bg-[#0E1015] px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-amber-500"
              />
              <button
                type="submit"
                className="flex cursor-pointer items-center gap-1.5 bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400"
              >
                <Save className="h-3.5 w-3.5" />
                Save Comparison
              </button>
            </form>
          </div>
          {savedBanner && (
            <div className="mt-2 flex items-center gap-1.5 text-xs text-emerald-400">
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>Saved to Saved Tab</span>
            </div>
          )}

          {/* Difference (B - A) */}
          <div className="mt-4 grid grid-cols-2 gap-3 border-t border-zinc-800 pt-3 sm:grid-cols-5">
            {[
              { label: 'Overall Score (B - A)', val: deltaScore, suffix: '%' },
              { label: 'Daily Comfort', val: deltaComfort, suffix: '%' },
              { label: 'Emergency Backup', val: deltaResilience, suffix: '%' },
              { label: 'NHV / Crew', val: deltaNhv, suffix: ' m³' },
              { label: 'Crew Berths', val: deltaBerths, suffix: '' },
            ].map((d) => (
              <div key={d.label} className="border border-zinc-800 bg-[#0E1015] px-3 py-2">
                <p className="text-[10px] text-zinc-400">{d.label}</p>
                <p
                  className={`font-mono mt-0.5 text-sm font-bold tabular-nums ${
                    d.val > 0
                      ? 'text-emerald-400'
                      : d.val < 0
                        ? 'text-rose-400'
                        : 'text-zinc-300'
                  }`}
                >
                  {d.val > 0 ? '+' : ''}
                  {d.val}
                  {d.suffix}
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* Dual Side-by-Side Cards */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {[
            { tag: 'Layout A', selectedId: idA, setSelectedId: setIdA, item: itemA },
            { tag: 'Layout B', selectedId: idB, setSelectedId: setIdB, item: itemB },
          ].map((side) => (
            <div
              key={side.tag}
              className="flex flex-col border border-zinc-800/90 bg-[#14171F]"
            >
              <div className="flex items-center justify-between gap-3 border-b border-zinc-800 p-4">
                <span className="font-mono text-xs font-semibold text-amber-400">{side.tag}</span>
                <select
                  value={side.selectedId}
                  onChange={(e) => side.setSelectedId(e.target.value)}
                  className="flex-1 border border-zinc-800 bg-[#0E1015] px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-amber-500"
                >
                  {options.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <span className="font-mono text-base font-bold tabular-nums text-zinc-50">
                  {side.item.report.overallScore}%
                </span>
              </div>

              <div className="relative h-[320px] w-full bg-[#0B0C10]">
                {viewMode === '2d' ? (
                  <Viewport2D readOnly designOverride={side.item.design} />
                ) : (
                  <Viewport3D readOnly designOverride={side.item.design} />
                )}
              </div>

              <div className="grid grid-cols-4 gap-2 border-t border-zinc-800 p-4 text-xs">
                <div className="border border-zinc-800 bg-[#0E1015] p-2">
                  <p className="text-[10px] text-zinc-400">Comfort</p>
                  <p className="font-mono font-semibold tabular-nums text-zinc-100">
                    {side.item.report.normalOpsScore}%
                  </p>
                </div>
                <div className="border border-zinc-800 bg-[#0E1015] p-2">
                  <p className="text-[10px] text-zinc-400">Resilience</p>
                  <p className="font-mono font-semibold tabular-nums text-zinc-100">
                    {side.item.report.emergencyResilienceScore}%
                  </p>
                </div>
                <div className="border border-zinc-800 bg-[#0E1015] p-2">
                  <p className="text-[10px] text-zinc-400">Space/Crew</p>
                  <p className="font-mono font-semibold tabular-nums text-zinc-100">
                    {side.item.report.nhvPerCrewM3.toFixed(1)} m³
                  </p>
                </div>
                <div className="border border-zinc-800 bg-[#0E1015] p-2">
                  <p className="text-[10px] text-zinc-400">Issues</p>
                  <p className="font-mono font-semibold tabular-nums text-zinc-100">
                    {side.item.report.violations.length}
                  </p>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
