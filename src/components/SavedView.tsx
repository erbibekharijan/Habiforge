import React, { useRef, useState } from 'react';
import {
  Check,
  Download,
  Edit2,
  FolderOpen,
  GitCompare,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { ZONE_CATALOG } from '@/src/data/zoneCatalog';
import { getEffectiveDimensions } from '@/src/engine/geometryEngine';
import { useHabitatStore } from '@/src/store/useHabitatStore';
import { HabitatDesign } from '@/src/types/habitat';

const MiniBlueprint2D: React.FC<{ design: HabitatDesign; isLight: boolean }> = ({
  design,
  isLight,
}) => {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (const m of design.modules) {
    minX = Math.min(minX, m.x - m.length / 2);
    maxX = Math.max(maxX, m.x + m.length / 2);
    minZ = Math.min(minZ, m.z - m.width / 2);
    maxZ = Math.max(maxZ, m.z + m.width / 2);
  }
  if (!Number.isFinite(minX)) {
    minX = -6;
    maxX = 6;
    minZ = -3;
    maxZ = 3;
  }
  const pad = 1.6;
  const vbX = minX - pad;
  const vbY = minZ - pad;
  const vbW = Math.max(8, maxX - minX + pad * 2);
  const vbH = Math.max(6, maxZ - minZ + pad * 2);

  const hullFill = isLight ? '#F4F8FB' : '#171E27';
  const hullStroke = isLight ? '#2B82D9' : '#6B9FE8';
  const tunnelStroke = isLight ? '#94A3B8' : '#657181';

  return (
    <div className="mt-2.5 overflow-hidden rounded-[7px] border border-hf-border bg-hf-main">
      <svg
        viewBox={`${vbX} ${vbY} ${vbW} ${vbH}`}
        className="h-28 w-full"
        preserveAspectRatio="xMidYMid meet"
        aria-label={`${design.name} 2D blueprint preview`}
      >
        {/* Connecting tunnels */}
        {design.connections.map((c) => {
          if (c.status === 'detached') return null;
          const a = design.modules.find((m) => m.id === c.fromModuleId);
          const b = design.modules.find((m) => m.id === c.toModuleId);
          if (!a || !b) return null;
          return (
            <line
              key={c.id}
              x1={a.x}
              y1={a.z}
              x2={b.x}
              y2={b.z}
              stroke={tunnelStroke}
              strokeWidth={1.1}
              strokeLinecap="round"
            />
          );
        })}

        {/* Module hulls */}
        {design.modules.map((m) =>
          m.shape === 'spherical' ? (
            <circle
              key={m.id}
              cx={m.x}
              cy={m.z}
              r={Math.min(m.length, m.width) / 2}
              fill={hullFill}
              stroke={hullStroke}
              strokeWidth={0.22}
            />
          ) : (
            <rect
              key={m.id}
              x={m.x - m.length / 2}
              y={m.z - m.width / 2}
              width={m.length}
              height={m.width}
              rx={m.shape === 'cylindrical' ? 0.8 : 0.25}
              fill={hullFill}
              stroke={hullStroke}
              strokeWidth={0.22}
            />
          )
        )}

        {/* Color-coded compartments */}
        {design.zones.map((z) => {
          const m = design.modules.find((mod) => mod.id === z.moduleId);
          if (!m) return null;
          const { effLength, effWidth } = getEffectiveDimensions(z);
          const color = ZONE_CATALOG[z.type]?.color ?? hullStroke;
          return (
            <rect
              key={z.id}
              x={m.x + z.x - effLength / 2}
              y={m.z + z.z - effWidth / 2}
              width={effLength}
              height={effWidth}
              rx={0.14}
              fill={color}
              fillOpacity={0.34}
              stroke={color}
              strokeWidth={0.14}
            />
          );
        })}

        {/* External Exit Markers */}
        {design.hatches
          .filter((h) => h.kind === 'external_exit')
          .map((h) => {
            const m = design.modules.find((mod) => mod.id === h.moduleId);
            if (!m) return null;
            const hx =
              h.wall === 'west'
                ? m.x - m.length / 2
                : h.wall === 'east'
                ? m.x + m.length / 2
                : m.x + h.offset;
            const hz =
              h.wall === 'north'
                ? m.z - m.width / 2
                : h.wall === 'south'
                ? m.z + m.width / 2
                : m.z + h.offset;
            return (
              <circle
                key={h.id}
                cx={hx}
                cy={hz}
                r={0.32}
                fill={
                  h.status === 'blocked' || h.status === 'failed'
                    ? isLight
                      ? '#DC2626'
                      : '#DC6262'
                    : isLight
                    ? '#10B981'
                    : '#36B58A'
                }
              />
            );
          })}
      </svg>
    </div>
  );
};

export const SavedView: React.FC = () => {
  const {
    design,
    score,
    theme,
    snapshots,
    savedComparisons,
    saveNamedSnapshot,
    renameSnapshot,
    loadSnapshot,
    deleteSnapshot,
    loadComparisonIntoView,
    deleteComparison,
    importDesignJson,
    setActiveTab,
    showToast,
  } = useHabitatStore();
  const isLight = theme === 'light';

  const [newSnapName, setNewSnapName] = useState('');
  const [editingSnapId, setEditingSnapId] = useState<string | null>(null);
  const [editingSnapName, setEditingSnapName] = useState('');
  const [confirmDeleteSnapId, setConfirmDeleteSnapId] = useState<string | null>(null);
  const [confirmDeleteCmpId, setConfirmDeleteCmpId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleExportJson = () => {
    const payload = JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        assessmentCoverage: score.coverage,
        ruleProfileVersion: design.ruleProfile.version,
        design,
      },
      null,
      2
    );
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${design.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.habiforge.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported habitat layout JSON.', 'success');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    try {
      const parsed = JSON.parse(text);
      const rawDesign = parsed.design ? JSON.stringify(parsed.design) : text;
      const res = importDesignJson(rawDesign);
      if (res.ok) {
        showToast(`Imported layout from ${file.name}.`, 'success');
      } else {
        showToast(res.error ?? 'Import failed.', 'error');
      }
    } catch {
      showToast('Invalid JSON file.', 'error');
    }
    e.target.value = '';
  };

  return (
    <div className="flex h-full flex-col gap-6 overflow-y-auto rounded-[10px] border border-hf-border bg-hf-panel p-6 sm:p-7 text-base">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-hf-border pb-5">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-hf-text">
            Saved Layouts &amp; Comparisons
          </h1>
          <p className="mt-1 text-base text-hf-muted">
            Manage saved habitat snapshots, export or import JSON files, or reopen saved comparisons.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="text"
            value={newSnapName}
            onChange={(e) => setNewSnapName(e.target.value)}
            placeholder="Snapshot name..."
            className="h-11 rounded-[7px] border border-hf-border bg-hf-workspace px-3.5 text-base text-hf-text placeholder:text-hf-subtle focus:border-hf-primary focus:outline-none"
          />
          <button
            type="button"
            onClick={() => {
              saveNamedSnapshot(newSnapName || `${design.name} (${score.overallScore}%)`);
              setNewSnapName('');
            }}
            className="flex h-11 items-center gap-2 rounded-[7px] bg-hf-primary px-4 text-base font-semibold text-hf-on-accent hover:bg-hf-primary-hover whitespace-nowrap"
          >
            <Plus className="h-4 w-4" /> Save Snapshot
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            className="flex h-11 items-center gap-2 rounded-[7px] border border-hf-border bg-hf-elevated px-4 text-base font-medium text-hf-text hover:border-hf-subtle whitespace-nowrap"
          >
            <Download className="h-4 w-4 text-hf-primary" /> Export JSON
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex h-11 items-center gap-2 rounded-[7px] border border-hf-border bg-hf-elevated px-4 text-base font-medium text-hf-text hover:border-hf-subtle whitespace-nowrap"
          >
            <Upload className="h-4 w-4 text-hf-success" /> Import JSON
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={handleImportFile}
          />
        </div>
      </div>

      {/* Saved Snapshots Section */}
      <div>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-display text-xl font-semibold text-hf-text">
            Saved Layouts ({snapshots.length})
          </h2>
          <button
            type="button"
            onClick={() => setActiveTab('compare')}
            className="flex items-center gap-1.5 text-base font-semibold text-hf-primary hover:text-hf-primary-hover hover:underline"
          >
            <GitCompare className="h-4 w-4" /> Go to Compare →
          </button>
        </div>

        {snapshots.length === 0 ? (
          <div className="rounded-[10px] border border-hf-border bg-hf-workspace p-7 text-center text-base text-hf-muted">
            No saved layouts yet. Save your active layout above to keep a version.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {snapshots.map((snap) => (
              <div
                key={snap.id}
                className="flex flex-col justify-between rounded-[10px] border border-hf-border bg-hf-workspace p-5"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    {editingSnapId === snap.id ? (
                      <div className="flex flex-1 items-center gap-1.5">
                        <input
                          type="text"
                          value={editingSnapName}
                          onChange={(e) => setEditingSnapName(e.target.value)}
                          className="w-full rounded-[7px] border border-hf-primary bg-hf-main px-3 py-2 text-base text-hf-text focus:outline-none"
                          autoFocus
                        />
                        <button
                          type="button"
                          onClick={() => {
                            renameSnapshot(snap.id, editingSnapName);
                            setEditingSnapId(null);
                          }}
                          className="rounded-[7px] bg-hf-primary p-2 text-hf-on-accent hover:bg-hf-primary-hover"
                        >
                          <Check className="h-4 w-4" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5 min-w-0">
                        <h3 className="truncate font-display text-lg font-bold text-hf-text">
                          {snap.name}
                        </h3>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingSnapId(snap.id);
                            setEditingSnapName(snap.name);
                          }}
                          title="Rename layout"
                          className="rounded-[7px] p-1.5 text-hf-muted hover:bg-hf-elevated hover:text-hf-text shrink-0"
                        >
                          <Edit2 className="h-4 w-4" />
                        </button>
                      </div>
                    )}
                    <span
                      className={`font-mono text-xl font-bold shrink-0 tabular-nums ${
                        snap.status === 'Optimal'
                          ? 'text-hf-success'
                          : snap.status === 'Caution'
                          ? 'text-hf-warning'
                          : 'text-hf-danger'
                      }`}
                    >
                      {snap.score}%
                    </span>
                  </div>
                  <p className="mt-1.5 text-base text-hf-muted">
                    {snap.design.mission.environment.toUpperCase()} · {snap.design.mission.shape} ·{' '}
                    {snap.design.mission.crewSize} crew · {snap.design.modules.length} module(s)
                  </p>
                  <MiniBlueprint2D design={snap.design} isLight={isLight} />
                  {snap.note && <p className="mt-2.5 text-base text-hf-muted">{snap.note}</p>}
                </div>

                <div className="mt-4 flex items-center justify-between gap-2 border-t border-hf-border pt-3.5">
                  <button
                    type="button"
                    onClick={() => {
                      loadSnapshot(snap.id);
                      setActiveTab('overview');
                    }}
                    className="flex items-center gap-2 rounded-[7px] border border-hf-border bg-hf-elevated px-4 py-2 text-base font-semibold text-hf-primary hover:border-hf-primary"
                  >
                    <FolderOpen className="h-4 w-4" /> Open
                  </button>
                  {confirmDeleteSnapId === snap.id ? (
                    <button
                      type="button"
                      onClick={() => {
                        deleteSnapshot(snap.id);
                        setConfirmDeleteSnapId(null);
                      }}
                      className="flex items-center gap-1.5 rounded-[7px] bg-hf-danger px-3.5 py-2 text-base font-semibold text-hf-on-accent"
                    >
                      <Check className="h-4 w-4" /> Confirm Delete
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteSnapId(snap.id)}
                      className="rounded-[7px] p-2 text-hf-muted hover:bg-hf-elevated hover:text-hf-danger"
                      title="Delete snapshot"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Saved Comparisons Section */}
      <div className="border-t border-hf-border pt-5">
        <h2 className="mb-4 font-display text-xl font-semibold text-hf-text">
          Saved Comparisons ({savedComparisons.length})
        </h2>
        {savedComparisons.length === 0 ? (
          <div className="rounded-[10px] border border-hf-border bg-hf-workspace p-6 text-center text-base text-hf-muted">
            No saved comparisons yet. Open Compare to check two layouts side by side and save them here.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {savedComparisons.map((cmp) => (
              <div
                key={cmp.id}
                className="flex flex-col justify-between rounded-[10px] border border-hf-border bg-hf-workspace p-5"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-display text-lg font-bold text-hf-text">{cmp.name}</h3>
                    <span className="font-mono text-sm font-semibold uppercase text-hf-info shrink-0">
                      {cmp.viewMode} view
                    </span>
                  </div>
                  <p className="mt-1.5 text-base text-hf-muted">
                    {cmp.leftLabel} <span className="text-hf-subtle">vs</span> {cmp.rightLabel}
                  </p>
                  <p className="mt-2 text-base font-medium text-hf-success">{cmp.verdictSummary}</p>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-hf-border pt-3.5">
                  <button
                    type="button"
                    onClick={() => loadComparisonIntoView(cmp.id)}
                    className="flex items-center gap-2 rounded-[7px] border border-hf-border bg-hf-elevated px-4 py-2 text-base font-semibold text-hf-primary hover:border-hf-primary"
                  >
                    <GitCompare className="h-4 w-4" /> Open Comparison
                  </button>
                  {confirmDeleteCmpId === cmp.id ? (
                    <button
                      type="button"
                      onClick={() => {
                        deleteComparison(cmp.id);
                        setConfirmDeleteCmpId(null);
                      }}
                      className="flex items-center gap-1.5 rounded-[7px] bg-hf-danger px-3.5 py-2 text-base font-semibold text-hf-on-accent"
                    >
                      <Check className="h-4 w-4" /> Confirm
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteCmpId(cmp.id)}
                      className="rounded-[7px] p-2 text-hf-muted hover:bg-hf-elevated hover:text-hf-danger"
                      title="Delete comparison"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
