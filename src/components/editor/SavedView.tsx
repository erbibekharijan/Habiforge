import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Download,
  FolderOpen,
  Pencil,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { ZONE_CATALOG } from '../../data/zoneCatalog';
import { useHabitatStore } from '../../store/useHabitatStore';
import { HabitatDesign } from '../../types/habitat';

function MiniBlueprint2D({ design }: { design: HabitatDesign }) {
  const minX = Math.min(...design.modules.map((m) => m.x - m.length / 2), -6);
  const maxX = Math.max(...design.modules.map((m) => m.x + m.length / 2), 6);
  const minZ = Math.min(...design.modules.map((m) => m.z - m.width / 2), -4);
  const maxZ = Math.max(...design.modules.map((m) => m.z + m.width / 2), 4);
  const pad = 1.2;
  const vb = `${minX - pad} ${minZ - pad} ${maxX - minX + pad * 2} ${maxZ - minZ + pad * 2}`;

  return (
    <svg viewBox={vb} className="h-36 w-full border border-zinc-800 bg-[#0B0C10]">
      {design.modules.map((m) => (
        <rect
          key={m.id}
          x={m.x - m.length / 2}
          y={m.z - m.width / 2}
          width={m.length}
          height={m.width}
          rx={m.shape === 'cylindrical' || m.shape === 'spherical' ? 0.8 : 0.1}
          fill="#14171F"
          stroke="#475569"
          strokeWidth={0.14}
        />
      ))}
      {design.zones.map((z) => {
        const mod = design.modules.find((m) => m.id === z.moduleId);
        if (!mod) return null;
        const rot = z.rotationDeg === 90 || z.rotationDeg === 270;
        const w = rot ? z.width : z.length;
        const h = rot ? z.length : z.width;
        const cat = ZONE_CATALOG[z.type];
        return (
          <rect
            key={z.id}
            x={mod.x + z.x - w / 2}
            y={mod.z + z.z - h / 2}
            width={w}
            height={h}
            fill={cat.color}
            fillOpacity={0.28}
            stroke={cat.color}
            strokeWidth={0.1}
          />
        );
      })}
    </svg>
  );
}

export const SavedView: React.FC = () => {
  const snapshots = useHabitatStore((s) => s.snapshots);
  const comparisons = useHabitatStore((s) => s.comparisons);
  const saveNamedSnapshot = useHabitatStore((s) => s.saveNamedSnapshot);
  const loadSnapshot = useHabitatStore((s) => s.loadSnapshot);
  const renameSnapshot = useHabitatStore((s) => s.renameSnapshot);
  const deleteSnapshot = useHabitatStore((s) => s.deleteSnapshot);
  const deleteComparison = useHabitatStore((s) => s.deleteComparison);
  const exportDesignJson = useHabitatStore((s) => s.exportDesignJson);
  const importDesignJson = useHabitatStore((s) => s.importDesignJson);

  const [newName, setNewName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handleSaveCurrent = (e: React.FormEvent) => {
    e.preventDefault();
    saveNamedSnapshot(newName);
    setNewName('');
  };

  const handleExport = () => {
    const raw = exportDesignJson();
    const blob = new Blob([raw], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `habiforge-design-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const res = importDesignJson(text);
    setImportError(res.ok ? null : res.error ?? 'Failed to import design JSON.');
    e.target.value = '';
  };

  return (
    <div className="h-full overflow-y-auto bg-[#0B0C10] px-6 py-6">
      <div className="mx-auto flex max-w-6xl flex-col gap-6">
        {/* Top Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 border border-zinc-800/90 bg-[#14171F] p-5">
          <div>
            <p className="font-mono text-[11px] text-amber-400">Local Blueprint Archive</p>
            <h1 className="font-display mt-0.5 text-xl font-semibold text-zinc-50">
              Saved Snapshots & JSON Transfer
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <form onSubmit={handleSaveCurrent} className="flex items-center gap-2">
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Snapshot name..."
                className="border border-zinc-800 bg-[#0E1015] px-3 py-2 text-xs text-zinc-100 outline-none focus:border-amber-500"
              />
              <button
                type="submit"
                className="flex cursor-pointer items-center gap-1.5 bg-amber-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-amber-400"
              >
                <Plus className="h-3.5 w-3.5" />
                Save Current
              </button>
            </form>

            <button
              type="button"
              onClick={handleExport}
              className="flex cursor-pointer items-center gap-1.5 border border-zinc-700 bg-[#0E1015] px-3 py-2 text-xs font-medium text-zinc-200 hover:border-zinc-500"
            >
              <Download className="h-3.5 w-3.5" />
              Export JSON
            </button>

            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportFile}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="flex cursor-pointer items-center gap-1.5 border border-zinc-700 bg-[#0E1015] px-3 py-2 text-xs font-medium text-zinc-200 hover:border-zinc-500"
            >
              <Upload className="h-3.5 w-3.5" />
              Import JSON
            </button>
          </div>
        </div>

        {importError && (
          <div className="flex items-center gap-2 border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{importError}</span>
          </div>
        )}

        {/* Saved Snapshots Grid */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {snapshots.map((snap) => {
            const isRenaming = renamingId === snap.id;
            const isConfirmingDelete = confirmDeleteId === snap.id;

            return (
              <div
                key={snap.id}
                className="flex flex-col justify-between border border-zinc-800/90 bg-[#14171F] p-4"
              >
                <div>
                  <MiniBlueprint2D design={snap.design} />

                  <div className="mt-3 flex items-start justify-between gap-2">
                    {isRenaming ? (
                      <div className="flex flex-1 items-center gap-1.5">
                        <input
                          type="text"
                          value={renameText}
                          onChange={(e) => setRenameText(e.target.value)}
                          className="flex-1 border border-amber-500 bg-[#0E1015] px-2 py-1 text-xs text-zinc-100 outline-none"
                          autoFocus
                        />
                        <button
                          type="button"
                          onClick={() => {
                            renameSnapshot(snap.id, renameText);
                            setRenamingId(null);
                          }}
                          className="cursor-pointer bg-amber-500 p-1 text-zinc-950"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-semibold text-zinc-100">
                          {snap.name}
                        </h3>
                        <p className="font-mono mt-0.5 text-[11px] text-zinc-400">
                          {snap.design.mission.environment.toUpperCase()} ·{' '}
                          {snap.design.mission.crewSize} crew · {snap.design.mission.durationDays}d
                        </p>
                      </div>
                    )}
                    <span className="font-mono shrink-0 border border-zinc-700 bg-[#0E1015] px-2 py-0.5 text-xs font-bold tabular-nums text-amber-400">
                      {snap.overallScore}%
                    </span>
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between gap-2 border-t border-zinc-800 pt-3">
                  <button
                    type="button"
                    onClick={() => loadSnapshot(snap.id)}
                    className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    Load
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRenamingId(snap.id);
                      setRenameText(snap.name);
                    }}
                    title="Rename snapshot"
                    className="cursor-pointer border border-zinc-700 bg-[#0E1015] p-1.5 text-zinc-300 hover:text-white"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  {isConfirmingDelete ? (
                    <button
                      type="button"
                      onClick={() => {
                        deleteSnapshot(snap.id);
                        setConfirmDeleteId(null);
                      }}
                      className="cursor-pointer border border-rose-500 bg-rose-500/20 px-2 py-1 text-[11px] font-semibold text-rose-300"
                    >
                      Confirm
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(snap.id)}
                      title="Delete snapshot"
                      className="cursor-pointer border border-zinc-700 bg-[#0E1015] p-1.5 text-rose-400 hover:border-rose-500/60"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Saved Comparisons */}
        {comparisons.length > 0 && (
          <div className="border border-zinc-800/90 bg-[#14171F] p-5">
            <h2 className="font-display mb-3 text-sm font-semibold text-zinc-100">
              Saved Comparisons
            </h2>
            <div className="space-y-2">
              {comparisons.map((c) => (
                <div
                  key={c.id}
                  className="flex items-center justify-between gap-3 border border-zinc-800 bg-[#0E1015] px-4 py-3 text-xs"
                >
                  <div>
                    <p className="font-semibold text-zinc-100">{c.name}</p>
                    <p className="font-mono mt-0.5 text-[11px] text-zinc-400">
                      {c.snapshotAName} ({c.scoreA}%) vs {c.snapshotBName} ({c.scoreB}%)
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteComparison(c.id)}
                    className="cursor-pointer border border-zinc-700 p-1.5 text-rose-400 hover:border-rose-500/60"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
