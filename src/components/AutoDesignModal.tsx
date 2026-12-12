import React, { useMemo, useState } from 'react';
import { Check, Cpu, X } from 'lucide-react';
import { generateCandidateLayouts } from '@/src/engine/layoutGenerator';
import { useHabitatStore } from '@/src/store/useHabitatStore';
import { DesignPriority } from '@/src/types/habitat';

export const AutoDesignModal: React.FC = () => {
  const {
    design,
    score,
    autoDesignOpen,
    setAutoDesignOpen,
    replaceDesign,
    saveNamedSnapshot,
    showToast,
  } = useHabitatStore();

  const [priority, setPriority] = useState<DesignPriority>(design.mission.priority);

  const candidates = useMemo(() => {
    if (!autoDesignOpen) return [];
    return generateCandidateLayouts(design, priority);
  }, [autoDesignOpen, design, priority]);

  if (!autoDesignOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-hf-main/80 p-4">
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-[10px] border border-hf-border bg-hf-panel">
        <div className="flex items-center justify-between border-b border-hf-border px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-[7px] border border-hf-border bg-hf-elevated text-hf-primary">
              <Cpu className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-lg font-semibold text-hf-text">
                Layout Optimizer
              </h2>
              <p className="text-sm text-hf-muted">
                Generates candidate layouts scored with the same rules. Your current layout stays unchanged until you apply one.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setAutoDesignOpen(false)}
            className="rounded-[7px] p-1.5 text-hf-muted hover:bg-hf-elevated hover:text-hf-text"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-b border-hf-border bg-hf-workspace px-6 py-3">
          <span className="text-sm text-hf-muted mr-2">Priority:</span>
          {(
            [
              { id: 'balanced', label: 'Balanced' },
              { id: 'space_efficiency', label: 'Space Efficiency' },
              { id: 'crew_comfort', label: 'Crew Comfort' },
              { id: 'safety_redundancy', label: 'Safety & Redundancy' },
            ] as const
          ).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPriority(p.id)}
              className={`rounded-[7px] px-3 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
                priority === p.id
                  ? 'bg-hf-primary text-hf-on-accent font-semibold'
                  : 'border border-hf-border bg-hf-elevated text-hf-muted hover:text-hf-text'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-4 overflow-y-auto p-6 md:grid-cols-3">
          {candidates.map((cand, idx) => {
            const delta = cand.score.overallScore - score.overallScore;
            return (
              <div
                key={cand.id}
                className={`flex flex-col justify-between rounded-[10px] border p-4 ${
                  idx === 0
                    ? 'border-hf-primary bg-hf-elevated'
                    : 'border-hf-border bg-hf-workspace'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className={`text-sm font-medium ${idx === 0 ? 'text-hf-primary' : 'text-hf-muted'}`}>
                        {idx === 0 ? 'Best Option' : `Option ${idx + 1}`}
                      </div>
                      <h3 className="font-display text-base font-semibold text-hf-text">{cand.label}</h3>
                    </div>
                    <div className="text-right">
                      <div className="font-mono text-xl font-bold text-hf-text tabular-nums">
                        {cand.score.overallScore}%
                      </div>
                      <div
                        className={`font-mono text-xs tabular-nums ${
                          delta >= 0 ? 'text-hf-success' : 'text-hf-warning'
                        }`}
                      >
                        {delta >= 0 ? `+${delta}%` : `${delta}%`} vs current
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 rounded-[7px] border border-hf-border bg-hf-main p-3 text-sm">
                    <div>
                      <div className="text-xs text-hf-subtle">Sleep Berths</div>
                      <div className="font-mono font-semibold text-hf-text">
                        {cand.score.sleepAvailable} / {cand.score.sleepRequired}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-hf-subtle">Issues</div>
                      <div className="font-mono font-semibold text-hf-text">
                        {cand.score.issues.length}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-hf-subtle">Resilience</div>
                      <div className="font-mono font-semibold text-hf-text">
                        {cand.score.emergencyResilienceScore}%
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-hf-subtle">Single Points</div>
                      <div className="font-mono font-semibold text-hf-text">
                        {cand.score.dependencyGraph.singlePointsOfFailure.length}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1.5 text-sm text-hf-muted">
                    <div className="font-medium text-hf-text">Changes &amp; Trade-offs</div>
                    {cand.changesSummary.map((c, i) => (
                      <p key={i} className="text-sm text-hf-muted leading-snug">
                        • {c}
                      </p>
                    ))}
                    {cand.tradeOffs.map((t, i) => (
                      <p key={i} className="text-sm text-hf-warning leading-snug">
                        Trade-off: {t}
                      </p>
                    ))}
                  </div>
                </div>

                <div className="mt-4 flex flex-col gap-2 pt-3 border-t border-hf-border">
                  <button
                    type="button"
                    onClick={() => {
                      saveNamedSnapshot(
                        `${design.name} (Pre-Optimize Backup)`,
                        'Backup saved before applying optimizer option.'
                      );
                      replaceDesign(cand.design);
                      setAutoDesignOpen(false);
                      showToast(`Applied ${cand.label} (previous layout saved).`, 'success');
                    }}
                    className="flex w-full items-center justify-center gap-1.5 rounded-[7px] bg-hf-primary px-3 py-2 text-sm font-semibold text-hf-on-accent hover:bg-hf-primary-hover transition-colors"
                  >
                    <Check className="h-4 w-4" /> Apply Layout
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
