import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Link2,
  Link2Off,
  Lock,
  Play,
  Plus,
  RotateCw,
  ShieldAlert,
  Trash2,
  Unlock,
  Users,
  Box,
  Calendar,
} from 'lucide-react';
import { ZONE_CATALOG } from '@/src/data/zoneCatalog';
import {
  computeModulePositionForSide,
  findOverlappingModules,
  getDefaultNewModuleDimensions,
} from '@/src/engine/geometryEngine';
import { ModuleAttachSide, useHabitatStore } from '@/src/store/useHabitatStore';
import { HabitatShape, ModuleSpec } from '@/src/types/habitat';

const SIDES: Array<{ id: ModuleAttachSide; label: string }> = [
  { id: 'left', label: 'Left' },
  { id: 'right', label: 'Right' },
  { id: 'front', label: 'Front' },
  { id: 'back', label: 'Back' },
];

export const RightPanel: React.FC = () => {
  const {
    design,
    score,
    activeTab,
    selectedZoneId,
    selectedModuleId,
    selectedHatchId,
    activeSimulation,
    setActiveTab,
    selectZone,
    selectModule,
    selectHatch,
    updateZone,
    duplicateZone,
    deleteZone,
    addConnectedModule,
    repositionModuleRelative,
    updateModule,
    deleteModule,
    updateHatch,
    addExternalExit,
    applyFix,
  } = useHabitatStore();

  const [newModShape, setNewModShape] = useState<Exclude<HabitatShape, 'modular'>>('cylindrical');
  const [newModSide, setNewModSide] = useState<ModuleAttachSide>('right');
  const [newModGap, setNewModGap] = useState<number>(2.0);
  const [newModAttached, setNewModAttached] = useState<boolean>(true);
  const [chosenAnchorId, setChosenAnchorId] = useState<string>('');

  const effectiveDesign = activeSimulation ? activeSimulation.postEventDesign : design;
  const effectiveScore = activeSimulation ? activeSimulation.postEventScore : score;

  const selectedZone = effectiveDesign.zones.find((z) => z.id === selectedZoneId);
  const selectedModule = effectiveDesign.modules.find((m) => m.id === selectedModuleId);
  const selectedHatch = effectiveDesign.hatches.find((h) => h.id === selectedHatchId);

  const showInspector =
    activeTab === 'edit' && Boolean(selectedZone || selectedHatch || selectedModule);

  const relativeRelation = useMemo(() => {
    if (!selectedModule || design.modules.length <= 1) return null;
    const otherModules = design.modules.filter((m) => m.id !== selectedModule.id);
    const conn = design.connections.find(
      (c) => c.fromModuleId === selectedModule.id || c.toModuleId === selectedModule.id
    );
    const defaultAnchorId = conn
      ? conn.fromModuleId === selectedModule.id
        ? conn.toModuleId
        : conn.fromModuleId
      : otherModules[0]?.id;
    const anchor =
      otherModules.find((m) => m.id === chosenAnchorId) ??
      otherModules.find((m) => m.id === defaultAnchorId) ??
      otherModules[0];
    if (!anchor) return null;

    const dx = selectedModule.x - anchor.x;
    const dz = selectedModule.z - anchor.z;
    let side: ModuleAttachSide = 'right';
    let gap = 2.0;
    if (Math.abs(dx) >= Math.abs(dz)) {
      side = dx < 0 ? 'left' : 'right';
      gap = Math.max(0.4, Number((Math.abs(dx) - (selectedModule.length + anchor.length) / 2).toFixed(1)));
    } else {
      side = dz > 0 ? 'front' : 'back';
      gap = Math.max(0.4, Number((Math.abs(dz) - (selectedModule.width + anchor.width) / 2).toFixed(1)));
    }
    const pairConn = design.connections.find(
      (c) =>
        (c.fromModuleId === anchor.id && c.toModuleId === selectedModule.id) ||
        (c.fromModuleId === selectedModule.id && c.toModuleId === anchor.id)
    );
    const attached = pairConn ? pairConn.status !== 'detached' : false;
    return { anchor, otherModules, side, gap: Math.min(8.0, gap), attached };
  }, [selectedModule, design.modules, design.connections, chosenAnchorId]);

  const repositionSideConflicts = useMemo(() => {
    const map: Partial<Record<ModuleAttachSide, ModuleSpec | null>> = {};
    if (!selectedModule || !relativeRelation) return map;
    for (const s of SIDES) {
      const pos = computeModulePositionForSide(
        relativeRelation.anchor,
        selectedModule,
        s.id,
        relativeRelation.gap
      );
      const conflicts = findOverlappingModules(
        {
          id: selectedModule.id,
          x: pos.x,
          z: pos.z,
          length: selectedModule.length,
          width: selectedModule.width,
        },
        design.modules,
        0.2
      );
      map[s.id] = conflicts[0] ?? null;
    }
    return map;
  }, [selectedModule, relativeRelation, design.modules]);

  const addModuleSideConflicts = useMemo(() => {
    const map: Partial<Record<ModuleAttachSide, ModuleSpec | null>> = {};
    if (!selectedModule) return map;
    const dims = getDefaultNewModuleDimensions(newModShape);
    for (const s of SIDES) {
      const pos = computeModulePositionForSide(selectedModule, dims, s.id, newModGap);
      const conflicts = findOverlappingModules(
        {
          x: pos.x,
          z: pos.z,
          length: dims.length,
          width: dims.width,
        },
        design.modules,
        0.2
      );
      map[s.id] = conflicts[0] ?? null;
    }
    return map;
  }, [selectedModule, newModShape, newModGap, design.modules]);

  const selectedAddConflict = addModuleSideConflicts[newModSide] ?? null;

  const statusTone =
    effectiveScore.status === 'Optimal'
      ? 'text-hf-success'
      : effectiveScore.status === 'Caution'
      ? 'text-hf-warning'
      : 'text-hf-danger';

  const statusIcon =
    effectiveScore.status === 'Optimal' ? (
      <CheckCircle2 className="h-4 w-4 text-hf-success shrink-0" />
    ) : effectiveScore.status === 'Caution' ? (
      <AlertTriangle className="h-4 w-4 text-hf-warning shrink-0" />
    ) : (
      <ShieldAlert className="h-4 w-4 text-hf-danger shrink-0" />
    );

  // If in Edit tab and an object is selected, render clean contextual Inspector
  if (showInspector && !activeSimulation) {
    if (selectedZone) {
      const cat = ZONE_CATALOG[selectedZone.type];
      const report = effectiveScore.zoneReports.find((r) => r.zoneId === selectedZone.id);
      return (
        <aside className="flex h-auto lg:h-full w-full lg:w-[340px] shrink-0 flex-col justify-between rounded-[10px] border border-hf-border bg-hf-panel p-4 text-sm">
          <div className="space-y-4 overflow-y-auto pr-1">
            <div className="flex items-start justify-between gap-2 border-b border-hf-border pb-3">
              <div>
                <p className="text-sm font-medium text-hf-primary">Zone Inspector</p>
                <h2 className="font-display text-lg font-semibold text-hf-text">{selectedZone.name}</h2>
              </div>
              <button
                type="button"
                onClick={() => selectZone(null)}
                className="rounded-[7px] px-2.5 py-1 text-sm text-hf-muted hover:bg-hf-elevated hover:text-hf-text whitespace-nowrap"
              >
                Back to Stats
              </button>
            </div>

            {report && (
              <div className="rounded-[10px] border border-hf-border bg-hf-workspace divide-y divide-hf-border text-sm">
                <div className="flex items-center justify-between px-3.5 py-2.5">
                  <span className="text-hf-muted">Room Capacity</span>
                  <span
                    className={`font-mono font-semibold ${
                      report.status === 'fail'
                        ? 'text-hf-danger'
                        : report.status === 'caution'
                        ? 'text-hf-warning'
                        : 'text-hf-success'
                    }`}
                  >
                    {report.capacityLabel}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3 px-3.5 py-2.5">
                  <div>
                    <div className="text-xs text-hf-subtle">Current Size</div>
                    <div className="mt-0.5 font-mono font-semibold text-hf-text tabular-nums">
                      {report.floorAreaM2} m² · {report.usableVolumeM3} m³
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-hf-subtle">Minimum Needed</div>
                    <div
                      className={`mt-0.5 font-mono font-semibold tabular-nums ${
                        report.floorAreaM2 + 0.01 < report.minRequiredAreaM2 ||
                        report.usableVolumeM3 + 0.05 < report.minRequiredVolumeM3 ||
                        Boolean(report.dimensionNote)
                          ? 'text-hf-danger'
                          : 'text-hf-text'
                      }`}
                    >
                      {report.minRequiredAreaM2} m² area · {report.minRequiredVolumeM3} m³ vol
                    </div>
                    {report.minRequiredLengthM !== undefined &&
                      report.minRequiredWidthM !== undefined &&
                      report.minRequiredHeightM !== undefined && (
                        <div className="mt-0.5 font-mono text-[11px] text-hf-subtle tabular-nums">
                          Min L×W×H: {report.minRequiredLengthM}×{report.minRequiredWidthM}×
                          {report.minRequiredHeightM} m
                        </div>
                      )}
                  </div>
                </div>

                {report.supportsCrewCount !== null && (
                  <div className="flex items-center justify-between px-3.5 py-2.5">
                    <span className="text-hf-muted">Supports Crew</span>
                    <span
                      className={`font-mono font-semibold tabular-nums ${
                        report.supportsCrewCount >= effectiveDesign.mission.crewSize
                          ? 'text-hf-success'
                          : 'text-hf-danger'
                      }`}
                    >
                      {report.supportsCrewCount} of {effectiveDesign.mission.crewSize}
                    </span>
                  </div>
                )}

                <div className="px-3.5 py-2.5 space-y-1.5">
                  <p className="text-sm text-hf-muted leading-snug">{report.notes}</p>
                  {report.dimensionNote && (
                    <p className="text-sm font-medium text-hf-danger leading-snug">
                      {report.dimensionNote}
                    </p>
                  )}
                  {effectiveScore.overlappingZoneIds.includes(selectedZone.id) && (
                    <p className="text-sm font-medium text-hf-danger">
                      Overlaps another room — drag to separate.
                    </p>
                  )}
                  {effectiveScore.outOfBoundsZoneIds.includes(selectedZone.id) && (
                    <p className="text-sm font-medium text-hf-danger">
                      Extends outside the module hull.
                    </p>
                  )}
                </div>
              </div>
            )}

            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-sm text-hf-muted">Zone Name</label>
                <input
                  type="text"
                  value={selectedZone.name}
                  onChange={(e) => updateZone(selectedZone.id, { name: e.target.value })}
                  className="w-full rounded-[7px] border border-hf-border bg-hf-workspace px-3 py-2 text-sm text-hf-text focus:border-hf-primary focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-sm text-hf-muted">Located In</label>
                <select
                  value={selectedZone.moduleId}
                  onChange={(e) =>
                    updateZone(selectedZone.id, { moduleId: e.target.value, x: 0, z: 0 })
                  }
                  className="w-full rounded-[7px] border border-hf-border bg-hf-workspace px-3 py-2 text-sm text-hf-text focus:border-hf-primary focus:outline-none"
                >
                  {design.modules.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="mb-1 block text-xs text-hf-subtle">Length (m)</label>
                  <input
                    type="number"
                    step="0.2"
                    min={cat.minLength}
                    max={14}
                    value={selectedZone.length}
                    onChange={(e) =>
                      updateZone(selectedZone.id, {
                        length: Math.max(cat.minLength, Number(e.target.value) || cat.minLength),
                      })
                    }
                    className={`w-full rounded-[7px] border bg-hf-workspace px-2.5 py-2 font-mono text-sm text-hf-text focus:border-hf-primary focus:outline-none ${
                      report?.minRequiredLengthM !== undefined &&
                      Math.max(selectedZone.length, selectedZone.width) + 0.03 <
                        report.minRequiredLengthM
                        ? 'border-hf-danger'
                        : 'border-hf-border'
                    }`}
                  />
                  {report?.minRequiredLengthM !== undefined && (
                    <span className="mt-0.5 block font-mono text-[10px] text-hf-subtle">
                      min ≥ {report.minRequiredLengthM} m
                    </span>
                  )}
                </div>
                <div>
                  <label className="mb-1 block text-xs text-hf-subtle">Width (m)</label>
                  <input
                    type="number"
                    step="0.2"
                    min={cat.minWidth}
                    max={10}
                    value={selectedZone.width}
                    onChange={(e) =>
                      updateZone(selectedZone.id, {
                        width: Math.max(cat.minWidth, Number(e.target.value) || cat.minWidth),
                      })
                    }
                    className={`w-full rounded-[7px] border bg-hf-workspace px-2.5 py-2 font-mono text-sm text-hf-text focus:border-hf-primary focus:outline-none ${
                      report?.minRequiredWidthM !== undefined &&
                      Math.min(selectedZone.length, selectedZone.width) + 0.03 <
                        report.minRequiredWidthM
                        ? 'border-hf-danger'
                        : 'border-hf-border'
                    }`}
                  />
                  {report?.minRequiredWidthM !== undefined && (
                    <span className="mt-0.5 block font-mono text-[10px] text-hf-subtle">
                      min ≥ {report.minRequiredWidthM} m
                    </span>
                  )}
                </div>
                <div>
                  <label className="mb-1 block text-xs text-hf-subtle">Height (m)</label>
                  <input
                    type="number"
                    step="0.1"
                    min={1.6}
                    max={4.5}
                    value={selectedZone.height}
                    onChange={(e) =>
                      updateZone(selectedZone.id, {
                        height: Math.max(1.6, Number(e.target.value) || 2.2),
                      })
                    }
                    className={`w-full rounded-[7px] border bg-hf-workspace px-2.5 py-2 font-mono text-sm text-hf-text focus:border-hf-primary focus:outline-none ${
                      report?.minRequiredHeightM !== undefined &&
                      selectedZone.height + 0.03 < report.minRequiredHeightM
                        ? 'border-hf-danger'
                        : 'border-hf-border'
                    }`}
                  />
                  {report?.minRequiredHeightM !== undefined && (
                    <span className="mt-0.5 block font-mono text-[10px] text-hf-subtle">
                      min ≥ {report.minRequiredHeightM} m
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-xs text-hf-subtle">Position X (m)</label>
                  <input
                    type="number"
                    step="0.25"
                    value={selectedZone.x}
                    onChange={(e) =>
                      updateZone(selectedZone.id, { x: Number(e.target.value) || 0 })
                    }
                    className="w-full rounded-[7px] border border-hf-border bg-hf-workspace px-2.5 py-2 font-mono text-sm text-hf-text focus:border-hf-primary focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-hf-subtle">Position Z (m)</label>
                  <input
                    type="number"
                    step="0.25"
                    value={selectedZone.z}
                    onChange={(e) =>
                      updateZone(selectedZone.id, { z: Number(e.target.value) || 0 })
                    }
                    className="w-full rounded-[7px] border border-hf-border bg-hf-workspace px-2.5 py-2 font-mono text-sm text-hf-text focus:border-hf-primary focus:outline-none"
                  />
                </div>
              </div>

              {selectedZone.type === 'sleep' && (
                <div className="rounded-[10px] border border-hf-border bg-hf-workspace p-3 space-y-2">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-hf-text">2-Tier Stacked Bunks</span>
                    <input
                      type="checkbox"
                      checked={selectedZone.berthConfig?.allowStacking ?? true}
                      onChange={(e) =>
                        updateZone(selectedZone.id, {
                          berthConfig: {
                            berthLength: 2.0,
                            berthWidth: 0.9,
                            berthHeight: 1.0,
                            accessClearance: 0.5,
                            allowStacking: e.target.checked,
                            stackedLevels: e.target.checked ? 2 : 1,
                          },
                        })
                      }
                      className="accent-hf-primary"
                    />
                  </div>
                  <p className="text-xs text-hf-subtle">
                    Needs at least {design.ruleProfile.thresholds.berthStackMinHeightM} m ceiling height.
                  </p>
                </div>
              )}

              {selectedZone.type === 'life_support' && (
                <div>
                  <label className="mb-1 block text-sm text-hf-muted">
                    Life Support Crew Rating
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={24}
                    value={selectedZone.supportedCrewRating ?? ''}
                    placeholder="Optional"
                    onChange={(e) =>
                      updateZone(selectedZone.id, {
                        supportedCrewRating:
                          e.target.value === '' ? undefined : Number(e.target.value),
                      })
                    }
                    className="w-full rounded-[7px] border border-hf-border bg-hf-workspace px-3 py-2 font-mono text-sm text-hf-text focus:border-hf-primary focus:outline-none"
                  />
                </div>
              )}
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2 border-t border-hf-border pt-3">
            <button
              type="button"
              onClick={() =>
                updateZone(selectedZone.id, {
                  rotationDeg: (((selectedZone.rotationDeg + 90) % 360) as 0 | 90 | 180 | 270),
                })
              }
              className="flex items-center justify-center gap-1.5 rounded-[7px] border border-hf-border bg-hf-elevated px-2.5 py-2 text-sm text-hf-text hover:border-hf-subtle"
            >
              <RotateCw className="h-3.5 w-3.5" /> Rotate 90°
            </button>
            <button
              type="button"
              onClick={() =>
                updateZone(selectedZone.id, { locked: !selectedZone.locked })
              }
              className="flex items-center justify-center gap-1.5 rounded-[7px] border border-hf-border bg-hf-elevated px-2.5 py-2 text-sm text-hf-text hover:border-hf-subtle"
            >
              {selectedZone.locked ? (
                <>
                  <Unlock className="h-3.5 w-3.5" /> Unlock
                </>
              ) : (
                <>
                  <Lock className="h-3.5 w-3.5" /> Lock
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => duplicateZone(selectedZone.id)}
              className="flex items-center justify-center gap-1.5 rounded-[7px] border border-hf-border bg-hf-elevated px-2.5 py-2 text-sm text-hf-text hover:border-hf-subtle"
            >
              <Copy className="h-3.5 w-3.5" /> Duplicate
            </button>
            <button
              type="button"
              onClick={() => deleteZone(selectedZone.id)}
              className="flex items-center justify-center gap-1.5 rounded-[7px] border border-hf-danger/60 bg-hf-elevated px-2.5 py-2 text-sm text-hf-danger hover:bg-hf-danger hover:text-hf-on-accent transition-colors"
            >
              <Trash2 className="h-3.5 w-3.5" /> Delete
            </button>
          </div>
        </aside>
      );
    }

    if (selectedHatch) {
      return (
        <aside className="flex h-auto lg:h-full w-full lg:w-[340px] shrink-0 flex-col justify-between rounded-[10px] border border-hf-border bg-hf-panel p-4 text-sm">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-2 border-b border-hf-border pb-3">
              <div>
                <p className="text-sm font-medium text-hf-info">Doorway Inspector</p>
                <h2 className="font-display text-lg font-semibold text-hf-text">{selectedHatch.name}</h2>
              </div>
              <button
                type="button"
                onClick={() => selectHatch(null)}
                className="rounded-[7px] px-2.5 py-1 text-sm text-hf-muted hover:bg-hf-elevated hover:text-hf-text whitespace-nowrap"
              >
                Back to Stats
              </button>
            </div>
            <div>
              <label className="mb-1.5 block text-sm text-hf-muted">Status</label>
              <select
                value={selectedHatch.status}
                onChange={(e) =>
                  updateHatch(selectedHatch.id, {
                    status: e.target.value as typeof selectedHatch.status,
                  })
                }
                className="w-full rounded-[7px] border border-hf-border bg-hf-workspace px-3 py-2 text-sm text-hf-text focus:border-hf-primary focus:outline-none"
              >
                <option value="open">Open</option>
                <option value="closed">Closed</option>
                <option value="blocked">Blocked</option>
                <option value="failed">Failed</option>
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-sm text-hf-muted">Wall Side</label>
              <select
                value={selectedHatch.wall}
                onChange={(e) =>
                  updateHatch(selectedHatch.id, {
                    wall: e.target.value as typeof selectedHatch.wall,
                  })
                }
                className="w-full rounded-[7px] border border-hf-border bg-hf-workspace px-3 py-2 text-sm text-hf-text focus:border-hf-primary focus:outline-none"
              >
                <option value="west">West (-X)</option>
                <option value="east">East (+X)</option>
                <option value="north">North (-Z)</option>
                <option value="south">South (+Z)</option>
              </select>
            </div>
          </div>
        </aside>
      );
    }

    if (selectedModule) {
      return (
        <aside className="flex h-auto lg:h-full w-full lg:w-[340px] shrink-0 flex-col justify-between rounded-[10px] border border-hf-border bg-hf-panel p-4 text-sm">
          <div className="space-y-4 overflow-y-auto pr-1">
            <div className="flex items-start justify-between gap-2 border-b border-hf-border pb-3">
              <div>
                <p className="text-sm font-medium text-hf-primary">Module Properties</p>
                <h2 className="font-display text-lg font-semibold text-hf-text">{selectedModule.name}</h2>
              </div>
              <button
                type="button"
                onClick={() => selectModule(null)}
                className="rounded-[7px] px-2.5 py-1 text-sm text-hf-muted hover:bg-hf-elevated hover:text-hf-text whitespace-nowrap"
              >
                Stats
              </button>
            </div>

            <div>
              <label className="mb-1 block text-sm text-hf-muted">Module Name</label>
              <input
                type="text"
                value={selectedModule.name}
                onChange={(e) => updateModule(selectedModule.id, { name: e.target.value })}
                className="w-full rounded-[7px] border border-hf-border bg-hf-workspace px-3 py-2 text-sm text-hf-text focus:border-hf-primary focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-sm text-hf-muted">Hull Shape</label>
              <select
                value={selectedModule.shape}
                onChange={(e) =>
                  updateModule(selectedModule.id, {
                    shape: e.target.value as Exclude<HabitatShape, 'modular'>,
                  })
                }
                className="w-full rounded-[7px] border border-hf-border bg-hf-workspace px-3 py-2 text-sm text-hf-text focus:border-hf-primary focus:outline-none"
              >
                <option value="cylindrical">Cylindrical</option>
                <option value="rectangular">Rectangular Box</option>
                <option value="square">Square Module</option>
                <option value="spherical">Spherical</option>
              </select>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="mb-1 block text-xs text-hf-subtle">Length (m)</label>
                <input
                  type="number"
                  step="0.5"
                  min={4}
                  max={24}
                  value={selectedModule.length}
                  onChange={(e) =>
                    updateModule(selectedModule.id, {
                      length: Math.max(4, Number(e.target.value) || 8),
                    })
                  }
                  className="w-full rounded-[7px] border border-hf-border bg-hf-workspace px-2.5 py-2 font-mono text-sm text-hf-text focus:border-hf-primary focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-hf-subtle">Width (m)</label>
                <input
                  type="number"
                  step="0.2"
                  min={3}
                  max={14}
                  value={selectedModule.width}
                  onChange={(e) =>
                    updateModule(selectedModule.id, {
                      width: Math.max(3, Number(e.target.value) || 4.6),
                    })
                  }
                  className="w-full rounded-[7px] border border-hf-border bg-hf-workspace px-2.5 py-2 font-mono text-sm text-hf-text focus:border-hf-primary focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-hf-subtle">Height (m)</label>
                <input
                  type="number"
                  step="0.2"
                  min={2.6}
                  max={14}
                  value={selectedModule.height}
                  onChange={(e) =>
                    updateModule(selectedModule.id, {
                      height: Math.max(2.6, Number(e.target.value) || 4.6),
                    })
                  }
                  className="w-full rounded-[7px] border border-hf-border bg-hf-workspace px-2.5 py-2 font-mono text-sm text-hf-text focus:border-hf-primary focus:outline-none"
                />
              </div>
            </div>

            {/* Relative Placement, Gap & Attach/Detach Controls */}
            {relativeRelation && (
              <div className="space-y-3 rounded-[10px] border border-hf-border bg-hf-workspace p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-hf-text">
                    Position &amp; Connection
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      repositionModuleRelative(
                        selectedModule.id,
                        relativeRelation.anchor.id,
                        relativeRelation.side,
                        relativeRelation.gap,
                        !relativeRelation.attached
                      )
                    }
                    className={`flex items-center gap-1 rounded-[7px] px-2.5 py-1 text-xs font-medium border ${
                      relativeRelation.attached
                        ? 'border-hf-success/50 bg-hf-success/10 text-hf-success'
                        : 'border-hf-border bg-hf-elevated text-hf-muted'
                    }`}
                  >
                    {relativeRelation.attached ? (
                      <>
                        <Link2 className="h-3.5 w-3.5" /> Attached
                      </>
                    ) : (
                      <>
                        <Link2Off className="h-3.5 w-3.5" /> Detached
                      </>
                    )}
                  </button>
                </div>

                <div>
                  <label className="mb-1 block text-xs text-hf-subtle">Anchor Module</label>
                  <select
                    value={relativeRelation.anchor.id}
                    onChange={(e) => {
                      setChosenAnchorId(e.target.value);
                      repositionModuleRelative(
                        selectedModule.id,
                        e.target.value,
                        relativeRelation.side,
                        relativeRelation.gap,
                        relativeRelation.attached
                      );
                    }}
                    className="w-full rounded-[7px] border border-hf-border bg-hf-panel px-2.5 py-1.5 text-sm text-hf-text focus:border-hf-primary focus:outline-none"
                  >
                    {relativeRelation.otherModules.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs text-hf-subtle">Placement Side</label>
                  <div className="grid grid-cols-4 gap-1">
                    {SIDES.map((s) => {
                      const conflict = repositionSideConflicts[s.id] ?? null;
                      const isDisabled = Boolean(conflict) && relativeRelation.side !== s.id;
                      return (
                        <button
                          key={s.id}
                          type="button"
                          disabled={isDisabled}
                          title={
                            isDisabled && conflict
                              ? `Position occupied by ${conflict.name}`
                              : `Move to ${s.label} side`
                          }
                          onClick={() =>
                            repositionModuleRelative(
                              selectedModule.id,
                              relativeRelation.anchor.id,
                              s.id,
                              relativeRelation.gap,
                              relativeRelation.attached
                            )
                          }
                          className={`rounded-[7px] border py-1.5 text-xs font-medium ${
                            relativeRelation.side === s.id
                              ? 'border-hf-primary bg-hf-elevated text-hf-primary'
                              : isDisabled
                              ? 'border-hf-border/50 bg-hf-panel text-hf-subtle opacity-45 cursor-not-allowed'
                              : 'border-hf-border bg-hf-panel text-hf-muted hover:text-hf-text'
                          }`}
                        >
                          {s.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between text-sm">
                    <span className="text-hf-muted">Gap Between Modules</span>
                    <span className="font-mono text-hf-primary">{relativeRelation.gap.toFixed(1)} m</span>
                  </div>
                  <input
                    type="range"
                    min={0.4}
                    max={8.0}
                    step={0.2}
                    value={relativeRelation.gap}
                    onChange={(e) =>
                      repositionModuleRelative(
                        selectedModule.id,
                        relativeRelation.anchor.id,
                        relativeRelation.side,
                        Number(e.target.value),
                        relativeRelation.attached
                      )
                    }
                    className="w-full accent-hf-primary"
                  />
                </div>
              </div>
            )}

            {/* Add New Module Builder */}
            <div className="space-y-3 rounded-[10px] border border-hf-border bg-hf-workspace p-3">
              <div className="text-sm font-semibold text-hf-text">Add Another Module</div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-xs text-hf-subtle">Shape</label>
                  <select
                    value={newModShape}
                    onChange={(e) =>
                      setNewModShape(e.target.value as Exclude<HabitatShape, 'modular'>)
                    }
                    className="w-full rounded-[7px] border border-hf-border bg-hf-panel px-2.5 py-1.5 text-sm text-hf-text focus:border-hf-primary focus:outline-none"
                  >
                    <option value="cylindrical">Cylindrical</option>
                    <option value="rectangular">Rectangular</option>
                    <option value="square">Square</option>
                    <option value="spherical">Spherical</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-hf-subtle">Side</label>
                  <select
                    value={newModSide}
                    onChange={(e) => setNewModSide(e.target.value as ModuleAttachSide)}
                    className="w-full rounded-[7px] border border-hf-border bg-hf-panel px-2.5 py-1.5 text-sm text-hf-text focus:border-hf-primary focus:outline-none"
                  >
                    {SIDES.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                        {addModuleSideConflicts[s.id] ? ' (Occupied)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between text-sm">
                  <span className="text-hf-muted">Gap Distance</span>
                  <span className="font-mono text-hf-primary">{newModGap.toFixed(1)} m</span>
                </div>
                <input
                  type="range"
                  min={0.4}
                  max={8.0}
                  step={0.2}
                  value={newModGap}
                  onChange={(e) => setNewModGap(Number(e.target.value))}
                  className="w-full accent-hf-primary"
                />
              </div>

              <label className="flex items-center justify-between text-sm text-hf-muted cursor-pointer">
                <span>Attach with Tunnel</span>
                <input
                  type="checkbox"
                  checked={newModAttached}
                  onChange={(e) => setNewModAttached(e.target.checked)}
                  className="accent-hf-primary"
                />
              </label>

              {selectedAddConflict && (
                <div className="flex items-start gap-2 rounded-[7px] border border-hf-warning-border bg-hf-warning-bg px-2.5 py-2 text-xs text-hf-warning">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    Position occupied by <strong>{selectedAddConflict.name}</strong>. Pick an open side or adjust the gap.
                  </span>
                </div>
              )}

              <button
                type="button"
                disabled={Boolean(selectedAddConflict)}
                onClick={() =>
                  addConnectedModule({
                    shape: newModShape,
                    anchorModuleId: selectedModule.id,
                    side: newModSide,
                    gap: newModGap,
                    attached: newModAttached,
                  })
                }
                className="flex w-full items-center justify-center gap-1.5 rounded-[7px] border border-hf-border bg-hf-elevated px-3 py-2 text-sm font-medium text-hf-primary hover:border-hf-primary transition-colors disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:border-hf-border"
              >
                <Plus className="h-4 w-4" />{' '}
                {selectedAddConflict
                  ? `${SIDES.find((s) => s.id === newModSide)?.label} Side Occupied`
                  : `Add Module on ${SIDES.find((s) => s.id === newModSide)?.label}`}
              </button>
            </div>

            <div className="space-y-2 border-t border-hf-border pt-3">
              <button
                type="button"
                onClick={() => addExternalExit(selectedModule.id, 'south')}
                className="flex w-full items-center justify-center gap-1.5 rounded-[7px] border border-hf-success/50 bg-hf-elevated px-3 py-2 text-sm font-medium text-hf-success hover:border-hf-success transition-colors"
              >
                <Plus className="h-4 w-4" /> Add Emergency Exit
              </button>
              {design.modules.length > 1 && (
                <button
                  type="button"
                  onClick={() => deleteModule(selectedModule.id)}
                  className="flex w-full items-center justify-center gap-1.5 rounded-[7px] border border-hf-danger/60 bg-hf-elevated px-3 py-2 text-sm font-medium text-hf-danger hover:bg-hf-danger hover:text-hf-on-accent transition-colors"
                >
                  <Trash2 className="h-4 w-4" /> Remove Module
                </button>
              )}
            </div>
          </div>

          <div className="border-t border-hf-border pt-3 text-sm text-hf-muted">
            Score: <span className={`font-mono font-bold ${statusTone}`}>{score.overallScore}%</span> ·{' '}
            {score.issues.length} issue{score.issues.length === 1 ? '' : 's'}
          </div>
        </aside>
      );
    }
  }

  // Default Habitat Stats Right Panel
  return (
    <aside className="flex h-auto lg:h-full w-full lg:w-[340px] shrink-0 flex-col justify-between rounded-[10px] border border-hf-border bg-hf-panel p-4 sm:p-5">
      <div className="space-y-4 overflow-y-auto pr-1">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold tracking-tight text-hf-text">
            Habitat Stats
          </h2>
          <button
            type="button"
            onClick={() => setActiveTab('edit')}
            className="font-mono text-sm text-hf-primary hover:text-hf-primary-hover hover:underline"
            title="Switch to Edit Layout mode"
          >
            {effectiveDesign.modules.length} mod · {effectiveDesign.zones.length} zones
          </button>
        </div>

        {selectedZone && !activeSimulation && (
          (() => {
            const r = effectiveScore.zoneReports.find((zr) => zr.zoneId === selectedZone.id);
            return (
              <div className="rounded-[10px] border border-hf-primary bg-hf-elevated p-3 text-sm space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-hf-text truncate">{selectedZone.name}</span>
                  <button
                    type="button"
                    onClick={() => selectZone(null)}
                    className="text-sm text-hf-muted hover:text-hf-text"
                  >
                    Close
                  </button>
                </div>
                {r && (
                  <div className="space-y-1 text-sm text-hf-muted">
                    <div className="flex items-center justify-between gap-2">
                      <span>
                        Now: {r.floorAreaM2} m² · {r.usableVolumeM3} m³
                      </span>
                      <span
                        className={`font-mono font-semibold ${
                          r.status === 'fail'
                            ? 'text-hf-danger'
                            : r.status === 'caution'
                            ? 'text-hf-warning'
                            : 'text-hf-success'
                        }`}
                      >
                        {r.capacityLabel}
                      </span>
                    </div>
                    <div className="font-mono text-xs text-hf-subtle">
                      Min: {r.minRequiredAreaM2} m² area · {r.minRequiredVolumeM3} m³ vol
                      {r.minRequiredLengthM !== undefined &&
                        r.minRequiredWidthM !== undefined &&
                        r.minRequiredHeightM !== undefined &&
                        ` · ≥ ${r.minRequiredLengthM}×${r.minRequiredWidthM}×${r.minRequiredHeightM} m`}
                    </div>
                    {r.dimensionNote && (
                      <div className="text-xs font-medium text-hf-danger leading-snug">
                        {r.dimensionNote}
                      </div>
                    )}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setActiveTab('edit')}
                  className="mt-1 w-full rounded-[7px] bg-hf-primary py-1.5 text-sm font-semibold text-hf-on-accent hover:bg-hf-primary-hover"
                >
                  Open in Edit Mode
                </button>
              </div>
            );
          })()
        )}

        {/* Readiness Score Bar */}
        <div className="rounded-[10px] border border-hf-border bg-hf-workspace p-3.5">
          <div className="flex items-baseline justify-between">
            <span className="text-sm text-hf-muted">Layout Score</span>
            <span className={`font-mono text-2xl font-bold tabular-nums ${statusTone}`}>
              {effectiveScore.overallScore}%
            </span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-hf-elevated">
            <div
              className={`h-full transition-all duration-300 ${
                effectiveScore.status === 'Optimal'
                  ? 'bg-hf-success'
                  : effectiveScore.status === 'Caution'
                  ? 'bg-hf-warning'
                  : 'bg-hf-danger'
              }`}
              style={{ width: `${effectiveScore.overallScore}%` }}
            />
          </div>
          {effectiveScore.scoreCappedByCritical && (
            <p className="mt-2 text-sm text-hf-danger leading-snug">
              Score capped until critical safety issues are fixed.
            </p>
          )}
        </div>

        {/* Key Stats */}
        <div className="space-y-3.5 pt-1">
          <div className="flex items-center gap-3.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-[7px] border border-hf-border bg-hf-elevated text-hf-muted">
              <Users className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm text-hf-subtle">Crew Sleep Berths</div>
              <div
                className={`font-mono text-xl font-bold tabular-nums ${
                  effectiveScore.sleepAvailable < effectiveScore.sleepRequired
                    ? 'text-hf-danger'
                    : 'text-hf-text'
                }`}
              >
                {effectiveScore.sleepAvailable} / {effectiveScore.sleepRequired}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-[7px] border border-hf-border bg-hf-elevated text-hf-muted">
              <Box className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm text-hf-subtle">Usable / Total Volume</div>
              <div className="font-mono text-xl font-bold text-hf-text tabular-nums">
                {effectiveScore.totalUsableVolumeM3}{' '}
                <span className="text-sm font-normal text-hf-muted">
                  / {effectiveScore.totalGrossVolumeM3} m³
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-[7px] border border-hf-border bg-hf-elevated text-hf-muted">
              <Calendar className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm text-hf-subtle">Mission Length</div>
              <div className="font-mono text-xl font-bold text-hf-text tabular-nums">
                {effectiveDesign.mission.durationDays}{' '}
                <span className="text-sm font-normal text-hf-muted">days</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-[7px] border border-hf-border bg-hf-elevated">
              {statusIcon}
            </div>
            <div>
              <div className="text-sm text-hf-subtle">Safety Status</div>
              <div className={`text-base font-semibold ${statusTone}`}>
                {effectiveScore.status}
              </div>
            </div>
          </div>
        </div>

        {/* Needs attention */}
        <div className="border-t border-hf-border pt-3">
          <div className="mb-2 flex items-center justify-between text-sm">
            <span className="font-medium text-hf-text">Needs Attention</span>
            <span className="font-mono text-hf-subtle">
              {effectiveScore.issues.length} item{effectiveScore.issues.length === 1 ? '' : 's'}
            </span>
          </div>
          {effectiveScore.issues.length === 0 ? (
            <p className="text-sm text-hf-success leading-snug">
              All spacing, safety, and capacity checks pass.
            </p>
          ) : (
            <div className="space-y-2">
              {effectiveScore.issues.slice(0, 2).map((issue) => (
                <div
                  key={issue.id}
                  className={`rounded-[10px] border p-3 text-sm ${
                    issue.severity === 'critical'
                      ? 'border-hf-border bg-hf-workspace'
                      : 'border-hf-warning-border bg-hf-warning-bg dark:border-hf-border dark:bg-hf-workspace'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`font-medium ${
                        issue.severity === 'critical'
                          ? 'text-hf-danger'
                          : 'text-hf-warning'
                      }`}
                    >
                      {issue.title}
                    </span>
                  </div>
                  {issue.fix && !activeSimulation && (
                    <button
                      type="button"
                      onClick={() => applyFix(issue.fix!)}
                      className="mt-1.5 text-sm font-medium text-hf-primary hover:text-hf-primary-hover hover:underline"
                    >
                      Quick fix: {issue.fix.label}
                    </button>
                  )}
                </div>
              ))}
              {effectiveScore.issues.length > 2 && (
                <button
                  type="button"
                  onClick={() => setActiveTab('analysis')}
                  className="text-sm font-medium text-hf-primary hover:text-hf-primary-hover hover:underline"
                >
                  View all {effectiveScore.issues.length} findings →
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Primary Action */}
      <button
        type="button"
        onClick={() => setActiveTab('simulate')}
        className="mt-4 flex w-full items-center justify-center gap-2 rounded-[7px] bg-hf-primary px-4 py-2.5 text-sm font-semibold text-hf-on-accent transition-colors hover:bg-hf-primary-hover"
      >
        <Play className="h-4 w-4 fill-current" />
        Run Simulation
      </button>
    </aside>
  );
};
