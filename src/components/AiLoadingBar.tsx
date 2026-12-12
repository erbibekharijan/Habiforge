import React from 'react';

export type AiSkeletonVariant = 'simulate' | 'compare' | 'analysis';

interface AiLoadingBarProps {
  title: string;
  subtitle?: string;
  variant?: AiSkeletonVariant;
}

const RingSpinner: React.FC<{ label: string }> = ({ label }) => (
  <div className="flex items-center gap-3">
    <svg
      viewBox="0 0 28 28"
      aria-hidden="true"
      className="h-6 w-6 shrink-0 animate-spin text-hf-primary"
    >
      <circle
        cx="14"
        cy="14"
        r="11"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.2"
        strokeWidth="3"
      />
      <path
        d="M 14 3 A 11 11 0 0 1 25 14"
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
      />
    </svg>
    <span className="text-base sm:text-lg font-semibold text-hf-muted">
      {label}
    </span>
  </div>
);

export const AiLoadingBar: React.FC<AiLoadingBarProps> = ({
  title,
  variant = 'simulate',
}) => {
  if (variant === 'compare') {
    return (
      <div role="status" aria-live="polite" className="space-y-6">
        {/* Compact Verdict Bar Skeleton with Ring Spinner */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-hf-border bg-hf-workspace/75 dark:bg-[#101A24] px-6 py-5">
          <div className="space-y-3 flex-1 min-w-[240px]">
            <RingSpinner label={title} />
            <div className="hf-skeleton h-6 w-72 max-w-full rounded-md" />
            <div className="hf-skeleton h-4 w-96 max-w-full rounded-md" />
          </div>
          <div className="hf-skeleton h-11 w-32 rounded-lg shrink-0" />
        </div>

        {/* YouTube-Style Two-Column Card Skeletons */}
        <div className="grid grid-cols-1 gap-7 lg:grid-cols-2">
          {[0, 1].map((card) => (
            <div
              key={card}
              className="flex flex-col overflow-hidden rounded-xl border border-hf-border bg-hf-workspace/70 dark:bg-[#121A24]"
            >
              {/* Card Header */}
              <div className="flex items-center justify-between gap-3 border-b border-hf-border px-6 py-4">
                <div className="flex items-center gap-3 flex-1">
                  <div className="hf-skeleton h-5 w-16 rounded-md" />
                  <div className="hf-skeleton h-6 w-40 rounded-md" />
                </div>
                <div className="hf-skeleton h-7 w-14 rounded-md" />
              </div>

              {/* Thumbnail / Preview Skeleton */}
              <div className="hf-skeleton h-72 w-full" />

              {/* 4 Stat Tiles */}
              <div className="grid grid-cols-4 gap-3 border-t border-hf-border px-5 py-4">
                {[0, 1, 2, 3].map((stat) => (
                  <div key={stat} className="flex flex-col items-center gap-2">
                    <div className="hf-skeleton h-3.5 w-14 rounded" />
                    <div className="hf-skeleton h-6 w-16 rounded-md" />
                  </div>
                ))}
              </div>

              {/* Checklist Skeleton Rows */}
              <div className="space-y-5 border-t border-hf-border px-6 py-6">
                {[0, 1, 2].map((section) => (
                  <div key={section} className="space-y-2.5">
                    <div className="flex items-center gap-2.5">
                      <div className="hf-skeleton h-5 w-5 rounded-full shrink-0" />
                      <div className="hf-skeleton h-5 w-44 rounded-md" />
                    </div>
                    <div className="hf-skeleton h-4 w-full rounded" />
                    <div className="hf-skeleton h-4 w-4/5 rounded" />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (variant === 'analysis') {
    return (
      <div role="status" aria-live="polite" className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-3 flex-1 min-w-[240px]">
            <RingSpinner label={title} />
            <div className="hf-skeleton h-7 w-72 max-w-full rounded-md" />
            <div className="hf-skeleton h-4 w-[520px] max-w-full rounded" />
          </div>
          <div className="hf-skeleton h-11 w-36 rounded-lg shrink-0" />
        </div>

        <div className="grid grid-cols-2 gap-5 border-t border-hf-border pt-5 sm:grid-cols-4">
          {[0, 1, 2, 3].map((col) => (
            <div key={col} className="space-y-2.5">
              <div className="hf-skeleton h-4 w-28 rounded" />
              <div className="hf-skeleton h-8 w-20 rounded-md" />
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-6 border-t border-hf-border pt-5 lg:grid-cols-2">
          {[0, 1].map((col) => (
            <div key={col} className="space-y-3">
              <div className="hf-skeleton h-6 w-52 rounded-md" />
              <div className="hf-skeleton h-4 w-full rounded" />
              <div className="hf-skeleton h-4 w-11/12 rounded" />
              <div className="hf-skeleton h-4 w-3/4 rounded" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Default: simulate YouTube-style skeleton matching Outcome Card + 5 KPI cards + Step Timeline
  return (
    <div role="status" aria-live="polite" className="space-y-7">
      {/* Outcome Banner + 5 KPI Cards Skeleton */}
      <div className="rounded-xl border border-hf-border bg-hf-workspace/75 p-6 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-3 flex-1 min-w-[260px]">
            <RingSpinner label={title} />
            <div className="flex items-center gap-3 pt-1">
              <div className="hf-skeleton h-8 w-20 rounded-md" />
              <div className="hf-skeleton h-12 w-28 rounded-md" />
              <div className="hf-skeleton h-7 w-24 rounded-md" />
            </div>
            <div className="hf-skeleton h-2.5 max-w-xl rounded-full" />
            <div className="hf-skeleton h-6 w-3/4 max-w-2xl rounded-md" />
          </div>
          <div className="hf-skeleton h-11 w-32 rounded-lg shrink-0" />
        </div>

        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          {[0, 1, 2, 3, 4].map((kpi) => (
            <div
              key={kpi}
              className="rounded-xl border border-hf-border bg-hf-panel/80 p-4 space-y-2.5"
            >
              <div className="hf-skeleton h-4 w-24 rounded" />
              <div className="hf-skeleton h-8 w-20 rounded-md" />
              <div className="hf-skeleton h-3.5 w-16 rounded" />
            </div>
          ))}
        </div>
      </div>

      {/* Step-by-step Video-List Style Skeleton + Advice */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        <div className="lg:col-span-7 space-y-5">
          <div className="hf-skeleton h-7 w-64 rounded-md" />
          <div className="space-y-5 pt-1">
            {[0, 1, 2].map((step) => (
              <div key={step} className="flex items-start gap-4">
                <div className="hf-skeleton h-9 w-9 rounded-full shrink-0" />
                <div className="flex-1 space-y-2 pt-1">
                  <div className="hf-skeleton h-5 w-11/12 rounded" />
                  <div className="hf-skeleton h-4 w-2/3 rounded" />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-5 space-y-5">
          <div className="rounded-xl border border-hf-border bg-hf-workspace/70 p-5 space-y-3">
            <div className="hf-skeleton h-5 w-32 rounded-md" />
            <div className="hf-skeleton h-5 w-full rounded" />
            <div className="hf-skeleton h-5 w-4/5 rounded" />
          </div>
          <div className="rounded-xl border border-hf-border bg-hf-workspace/50 p-5 space-y-2.5">
            <div className="hf-skeleton h-5 w-44 rounded-md" />
            <div className="hf-skeleton h-4 w-full rounded" />
            <div className="hf-skeleton h-4 w-3/4 rounded" />
          </div>
        </div>
      </div>
    </div>
  );
};
