import React from 'react';
import {
  AlertTriangle,
  Copy,
  DoorOpen,
  Lock,
  Plus,
  RotateCw,
  Trash2,
  Unlock,
  Wrench,
} from 'lucide-react';
import { ZONE_CATALOG } from '../../data/zoneCatalog';
import { useHabitatStore } from '../../store/useHabitatStore';
import { RotationDeg, WallSide } from '../../types/habitat';

export const RightPanel: React.FC = () => {
  const activeTab = useHabitatStore((s) => s.activeTab);
  const design = useHabitatStore((s) => s.design);
  const report = useHabitatStore((s) => s.report);
  const selectedZoneId = useHabitatStore((s) => s.selectedZoneId);
  const selectedHatchId = useHabitatStore((s) => s.selectedHatchId);
  const selectedModuleId = useHabitatStore((s) => s.selectedModuleId);

  const updateZone = useHabitatStore((s) => s.updateZone);
  const rotateZone90 = useHabitatStore((s) => s.rotateZone90);
  const duplicateZone = useHabitatStore((s) => s.duplicateZone);
  const deleteZone = useHabitatStore((s) => s.deleteZone);
  const updateHatch = useHabitatStore((s) => s.updateHatch);
  const deleteHatch = useHabitatStore((s) => s.deleteHatch);
  const updateModule = useHabitatStore((s) => s.updateModule);
  const addHatch = useHabitatStore((s) => s.addHatch);
  const addConnectedModule = useHabitatStore((s) => s.addConnectedModule);
  const deleteModule = useHabitatStore((s) => s.deleteModule);
  const applyFix = useHabitatStore((s) => s.applyFix);
  const selectZone = useHabitatStore((s) => s.selectZone);
  const setActiveTab = useHabitatStore((s) => s.setActiveTab);

  const selectedZone = design.zones.find((z) => z.id === selectedZoneId);
  const selectedHatch = design.hatches.find((h) => h.id === selectedHatchId);
  const selectedModule =
    design.modules.find((m) => m.id === selectedModuleId) ?? design.modules[0];

  const isEdit = activeTab === 'edit';

  // 1. Zone Inspector (Edit Mode + Zone Selected)
  if (isEdit && selectedZone) {
    const cat = ZONE_CATALOG[selectedZone.type];
    const cap = report.zoneCapacities.find((c) => c.zoneId === selectedZone.id);

    return (
      <aside className="flex h-full w-[340px] shrink-0 flex-col border-l border-zinc-800/90 bg-[#14171F] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-zinc-800/90 px-4 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="h-2.5 w-2.5" style={{ backgroundColor: cat.color }} />
            <h2 className="font-display text-sm font-semibold text-zinc-100">Zone Inspector</h2>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => updateZone(selectedZone.id, { locked: !selectedZone.locked })}
              title={selectedZone.locked ? 'Unlock zone' : 'Lock zone'}
              className="border border-zinc-700/80 bg-[#0E1015] p-1.5 text-zinc-300 hover:border-zinc-500 hover:text-white cursor-pointer"
            >
              {selectedZone.locked ? <Lock className="h-3.5 w-3.5 text-amber-400" /> : <Unlock className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => duplicateZone(selectedZone.id)}
              title="Duplicate zone"
              className="border border-zinc-700/80 bg-[#0E1015] p-1.5 text-zinc-300 hover:border-zinc-500 hover:text-white cursor-pointer"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => deleteZone(selectedZone.id)}
              title="Delete zone"
              className="border border-zinc-700/80 bg-[#0E1015] p-1.5 text-rose-400 hover:border-rose-500/60 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="space-y-4 p-4 text-xs">
          <div>
            <label className="mb-1.5 block text-[11px] font-medium text-zinc-400">Label</label>
            <input
              type="text"
              value={selectedZone.label}
              disabled={selectedZone.locked}
              onChange={(e) => updateZone(selectedZone.id, { label: e.target.value })}
              className="w-full border border-zinc-700/80 bg-[#0E1015] px-2.5 py-2 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none disabled:opacity-50"
            />
          </div>

          {design.modules.length > 1 && (
            <div>
              <label className="mb-1.5 block text-[11px] font-medium text-zinc-400">Parent Module</label>
              <select
                value={selectedZone.moduleId}
                disabled={selectedZone.locked}
                onChange={(e) => updateZone(selectedZone.id, { moduleId: e.target.value })}
                className="w-full border border-zinc-700/80 bg-[#0E1015] px-2.5 py-2 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
              >
                {design.modules.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[11px] text-zinc-400">X Position (m)</label>
              <input
                type="number"
                step="0.25"
                value={selectedZone.x}
                disabled={selectedZone.locked}
                onChange={(e) => updateZone(selectedZone.id, { x: Number(e.target.value) || 0 })}
                className="w-full border border-zinc-700/80 bg-[#0E1015] px-2.5 py-1.5 font-mono text-zinc-100 focus:border-amber-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-zinc-400">Z Position (m)</label>
              <input
                type="number"
                step="0.25"
                value={selectedZone.z}
                disabled={selectedZone.locked}
                onChange={(e) => updateZone(selectedZone.id, { z: Number(e.target.value) || 0 })}
                className="w-full border border-zinc-700/80 bg-[#0E1015] px-2.5 py-1.5 font-mono text-zinc-100 focus:border-amber-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="mb-1 block text-[11px] text-zinc-400">Length (m)</label>
              <input
                type="number"
                step="0.2"
                min={cat.minLength}
                value={selectedZone.length}
                disabled={selectedZone.locked}
                onChange={(e) =>
                  updateZone(selectedZone.id, {
                    length: Math.max(cat.minLength, Number(e.target.value) || cat.minLength),
                  })
                }
                className="w-full border border-zinc-700/80 bg-[#0E1015] px-2 py-1.5 font-mono text-zinc-100 focus:border-amber-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-zinc-400">Width (m)</label>
              <input
                type="number"
                step="0.2"
                min={cat.minWidth}
                value={selectedZone.width}
                disabled={selectedZone.locked}
                onChange={(e) =>
                  updateZone(selectedZone.id, {
                    width: Math.max(cat.minWidth, Number(e.target.value) || cat.minWidth),
                  })
                }
                className="w-full border border-zinc-700/80 bg-[#0E1015] px-2 py-1.5 font-mono text-zinc-100 focus:border-amber-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-zinc-400">Height (m)</label>
              <input
                type="number"
                step="0.1"
                min={1.8}
                max={4.5}
                value={selectedZone.height}
                disabled={selectedZone.locked}
                onChange={(e) =>
                  updateZone(selectedZone.id, {
                    height: Math.max(1.8, Number(e.target.value) || 2.2),
                  })
                }
                className="w-full border border-zinc-700/80 bg-[#0E1015] px-2 py-1.5 font-mono text-zinc-100 focus:border-amber-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex items-center justify-between border border-zinc-800 bg-[#0E1015] px-3 py-2">
            <span className="text-zinc-400">Orientation</span>
            <div className="flex items-center gap-2">
              <span className="font-mono text-zinc-200">{selectedZone.rotationDeg}°</span>
              <button
                type="button"
                disabled={selectedZone.locked}
                onClick={() => rotateZone90(selectedZone.id)}
                className="flex items-center gap-1 border border-zinc-700/80 bg-[#14171F] px-2 py-1 text-[11px] text-zinc-200 hover:border-amber-500/60 cursor-pointer disabled:opacity-50"
              >
                <RotateCw className="h-3 w-3" />
                Rotate 90°
              </button>
            </div>
          </div>

          {/* Type-specific capacity controls */}
          {selectedZone.type === 'sleep' && (
            <div className="space-y-2 border border-zinc-800 bg-[#0E1015] p-3">
              <div className="flex items-center justify-between">
                <span className="font-medium text-zinc-200">Berth Tier Configuration</span>
                <div className="flex border border-zinc-700/80">
                  {([1, 2] as const).map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => updateZone(selectedZone.id, { stackedLevels: lvl })}
                      className={`px-2.5 py-1 font-mono text-[11px] cursor-pointer ${
                        (selectedZone.stackedLevels ?? 2) === lvl
                          ? 'bg-amber-500 text-zinc-950 font-semibold'
                          : 'bg-[#14171F] text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {lvl}T
                    </button>
                  ))}
                </div>
              </div>
              {cap && (
                <p className="font-mono text-[11px] text-sky-300">{cap.summaryText}</p>
              )}
            </div>
          )}

          {selectedZone.type === 'work' && (
            <div className="flex items-center justify-between border border-zinc-800 bg-[#0E1015] p-3">
              <span className="text-zinc-300">Workstations</span>
              <input
                type="number"
                min={1}
                max={8}
                value={selectedZone.workstations ?? cap?.stationCount ?? 1}
                onChange={(e) =>
                  updateZone(selectedZone.id, { workstations: Math.max(1, Number(e.target.value) || 1) })
                }
                className="w-16 border border-zinc-700 bg-[#14171F] px-2 py-1 text-right font-mono text-zinc-100"
              />
            </div>
          )}

          {selectedZone.type === 'exercise' && (
            <div className="flex items-center justify-between border border-zinc-800 bg-[#0E1015] p-3">
              <span className="text-zinc-300">Exercise Stations</span>
              <input
                type="number"
                min={1}
                max={4}
                value={selectedZone.exerciseStations ?? cap?.stationCount ?? 1}
                onChange={(e) =>
                  updateZone(selectedZone.id, {
                    exerciseStations: Math.max(1, Number(e.target.value) || 1),
                  })
                }
                className="w-16 border border-zinc-700 bg-[#14171F] px-2 py-1 text-right font-mono text-zinc-100"
              />
            </div>
          )}

          {selectedZone.type === 'hygiene' && (
            <div className="flex items-center justify-between border border-zinc-800 bg-[#0E1015] p-3">
              <span className="text-zinc-300">Hygiene Units</span>
              <input
                type="number"
                min={1}
                max={4}
                value={selectedZone.hygieneUnits ?? cap?.stationCount ?? 1}
                onChange={(e) =>
                  updateZone(selectedZone.id, { hygieneUnits: Math.max(1, Number(e.target.value) || 1) })
                }
                className="w-16 border border-zinc-700 bg-[#14171F] px-2 py-1 text-right font-mono text-zinc-100"
              />
            </div>
          )}

          {selectedZone.type === 'medical' && (
            <div className="flex items-center justify-between border border-zinc-800 bg-[#0E1015] p-3">
              <span className="text-zinc-300">Treatment Positions</span>
              <input
                type="number"
                min={1}
                max={4}
                value={selectedZone.medicalPositions ?? cap?.stationCount ?? 1}
                onChange={(e) =>
                  updateZone(selectedZone.id, {
                    medicalPositions: Math.max(1, Number(e.target.value) || 1),
                  })
                }
                className="w-16 border border-zinc-700 bg-[#14171F] px-2 py-1 text-right font-mono text-zinc-100"
              />
            </div>
          )}

          {cap && (
            <div className="border border-zinc-800 bg-[#0E1015] p-3 space-y-1">
              <div className="flex justify-between">
                <span className="text-zinc-400">Footprint Area</span>
                <span className="font-mono text-zinc-100">{cap.areaM2.toFixed(1)} m²</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-400">Minimum Required</span>
                <span className="font-mono text-zinc-300">{cap.minAreaM2.toFixed(1)} m²</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-400">Assessment</span>
                <span className={cap.meetsMinimum ? 'text-emerald-400' : 'text-amber-400'}>
                  {cap.meetsMinimum ? 'Meets spec' : 'Undersized'}
                </span>
              </div>
            </div>
          )}
        </div>
      </aside>
    );
  }

  // 2. Doorway / Hatch Inspector (Edit Mode + Hatch Selected)
  if (isEdit && selectedHatch) {
    return (
      <aside className="flex h-full w-[340px] shrink-0 flex-col border-l border-zinc-800/90 bg-[#14171F] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-zinc-800/90 px-4 py-3.5">
          <div className="flex items-center gap-2">
            <DoorOpen className="h-4 w-4 text-emerald-400" />
            <h2 className="font-display text-sm font-semibold text-zinc-100">Doorway Inspector</h2>
          </div>
          <button
            type="button"
            onClick={() => deleteHatch(selectedHatch.id)}
            className="border border-zinc-700/80 bg-[#0E1015] p-1.5 text-rose-400 hover:border-rose-500/60 cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="space-y-4 p-4 text-xs">
          <div>
            <label className="mb-1.5 block text-[11px] text-zinc-400">Wall Side</label>
            <select
              value={selectedHatch.wallSide}
              onChange={(e) => updateHatch(selectedHatch.id, { wallSide: e.target.value as WallSide })}
              className="w-full border border-zinc-700/80 bg-[#0E1015] px-2.5 py-2 text-zinc-100"
            >
              <option value="north">North (-Z)</option>
              <option value="south">South (+Z)</option>
              <option value="east">East (+X)</option>
              <option value="west">West (-X)</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[11px] text-zinc-400">Width (m)</label>
              <input
                type="number"
                step="0.1"
                min={0.9}
                max={2.4}
                value={selectedHatch.width}
                onChange={(e) => updateHatch(selectedHatch.id, { width: Number(e.target.value) || 1.2 })}
                className="w-full border border-zinc-700/80 bg-[#0E1015] px-2.5 py-1.5 font-mono text-zinc-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-zinc-400">Clearance Depth (m)</label>
              <input
                type="number"
                step="0.1"
                min={1.0}
                max={3.0}
                value={selectedHatch.clearanceDepth}
                onChange={(e) =>
                  updateHatch(selectedHatch.id, { clearanceDepth: Number(e.target.value) || 1.4 })
                }
                className="w-full border border-zinc-700/80 bg-[#0E1015] px-2.5 py-1.5 font-mono text-zinc-100"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-[11px] text-zinc-400">Offset Along Wall (m)</label>
            <input
              type="number"
              step="0.25"
              value={selectedHatch.offsetAlongWall}
              onChange={(e) =>
                updateHatch(selectedHatch.id, { offsetAlongWall: Number(e.target.value) || 0 })
              }
              className="w-full border border-zinc-700/80 bg-[#0E1015] px-2.5 py-1.5 font-mono text-zinc-100"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[11px] text-zinc-400">Kind</label>
              <select
                value={selectedHatch.kind}
                onChange={(e) =>
                  updateHatch(selectedHatch.id, {
                    kind: e.target.value as 'external_exit' | 'module_connector',
                  })
                }
                className="w-full border border-zinc-700/80 bg-[#0E1015] px-2 py-1.5 text-zinc-100"
              >
                <option value="external_exit">External Exit</option>
                <option value="module_connector">Module Connector</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-zinc-400">Hatch Status</label>
              <select
                value={selectedHatch.status}
                onChange={(e) =>
                  updateHatch(selectedHatch.id, {
                    status: e.target.value as 'open' | 'blocked' | 'closed' | 'damaged',
                  })
                }
                className="w-full border border-zinc-700/80 bg-[#0E1015] px-2 py-1.5 text-zinc-100"
              >
                <option value="open">Open</option>
                <option value="blocked">Blocked</option>
                <option value="closed">Closed</option>
              </select>
            </div>
          </div>
        </div>
      </aside>
    );
  }

  // 3. Module Properties (Edit Mode + Module Selected)
  if (isEdit && selectedModule) {
    return (
      <aside className="flex h-full w-[340px] shrink-0 flex-col border-l border-zinc-800/90 bg-[#14171F] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-zinc-800/90 px-4 py-3.5">
          <h2 className="font-display text-sm font-semibold text-zinc-100">Module Properties</h2>
          {design.modules.length > 1 && (
            <button
              type="button"
              onClick={() => deleteModule(selectedModule.id)}
              title="Delete module"
              className="border border-zinc-700/80 bg-[#0E1015] p-1.5 text-rose-400 hover:border-rose-500/60 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="space-y-4 p-4 text-xs">
          <div>
            <label className="mb-1.5 block text-[11px] text-zinc-400">Module Name</label>
            <input
              type="text"
              value={selectedModule.name}
              onChange={(e) => updateModule(selectedModule.id, { name: e.target.value })}
              className="w-full border border-zinc-700/80 bg-[#0E1015] px-2.5 py-2 text-zinc-100 focus:border-amber-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="mb-1 block text-[11px] text-zinc-400">Length (m)</label>
              <input
                type="number"
                step="0.4"
                min={4}
                max={24}
                value={selectedModule.length}
                onChange={(e) =>
                  updateModule(selectedModule.id, { length: Math.max(4, Number(e.target.value) || 8) })
                }
                className="w-full border border-zinc-700/80 bg-[#0E1015] px-2 py-1.5 font-mono text-zinc-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-zinc-400">Width (m)</label>
              <input
                type="number"
                step="0.4"
                min={3.4}
                max={14}
                value={selectedModule.width}
                onChange={(e) =>
                  updateModule(selectedModule.id, { width: Math.max(3.4, Number(e.target.value) || 5) })
                }
                className="w-full border border-zinc-700/80 bg-[#0E1015] px-2 py-1.5 font-mono text-zinc-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-zinc-400">Height (m)</label>
              <input
                type="number"
                step="0.2"
                min={2.6}
                max={12}
                value={selectedModule.height}
                onChange={(e) =>
                  updateModule(selectedModule.id, { height: Math.max(2.6, Number(e.target.value) || 4) })
                }
                className="w-full border border-zinc-700/80 bg-[#0E1015] px-2 py-1.5 font-mono text-zinc-100"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-[11px] text-zinc-400">Module Status</label>
            <select
              value={selectedModule.status}
              onChange={(e) =>
                updateModule(selectedModule.id, {
                  status: e.target.value as 'active' | 'isolated' | 'damaged',
                })
              }
              className="w-full border border-zinc-700/80 bg-[#0E1015] px-2.5 py-2 text-zinc-100"
            >
              <option value="active">Active & Pressurized</option>
              <option value="isolated">Isolated</option>
              <option value="damaged">Damaged</option>
            </select>
          </div>

          <div className="border-t border-zinc-800 pt-3">
            <p className="mb-2 text-[11px] font-medium text-zinc-300">Add External Exit Hatch</p>
            <div className="grid grid-cols-4 gap-1.5">
              {(['north', 'south', 'east', 'west'] as const).map((side) => (
                <button
                  key={side}
                  type="button"
                  onClick={() => addHatch(selectedModule.id, side, 'external_exit')}
                  className="border border-zinc-700/80 bg-[#0E1015] py-1.5 text-[11px] capitalize text-zinc-300 hover:border-emerald-500/50 hover:text-emerald-300 cursor-pointer"
                >
                  {side}
                </button>
              ))}
            </div>
          </div>

          <div className="border-t border-zinc-800 pt-3">
            <p className="mb-2 text-[11px] font-medium text-zinc-300">Attach Connected Module</p>
            <div className="grid grid-cols-2 gap-2">
              {(['north', 'south', 'east', 'west'] as const).map((side) => (
                <button
                  key={side}
                  type="button"
                  onClick={() => addConnectedModule(selectedModule.id, side)}
                  className="flex items-center justify-center gap-1.5 border border-zinc-700/80 bg-[#0E1015] py-1.5 text-[11px] capitalize text-zinc-200 hover:border-amber-500/60 hover:text-amber-300 cursor-pointer"
                >
                  <Plus className="h-3 w-3" />
                  Attach {side}
                </button>
              ))}
            </div>
          </div>
        </div>
      </aside>
    );
  }

  // 4. Habitat Stats (Overview Mode / Default)
  const scoreColor =
    report.overallScore >= 80
      ? 'text-emerald-400 border-emerald-500/40'
      : report.overallScore >= 55
        ? 'text-amber-400 border-amber-500/40'
        : 'text-rose-400 border-rose-500/40';

  return (
    <aside className="flex h-full w-[340px] shrink-0 flex-col border-l border-zinc-800/90 bg-[#14171F] overflow-y-auto">
      <div className="border-b border-zinc-800/90 px-4 py-3.5">
        <h2 className="font-display text-sm font-semibold text-zinc-100">Habitat Stats</h2>
        <p className="mt-0.5 text-[11px] text-zinc-400">
          Deterministic readiness across {report.activeModuleCount} active module(s)
        </p>
      </div>

      <div className="space-y-4 p-4">
        {/* Overall Score Card */}
        <div className="flex items-center justify-between border border-zinc-800 bg-[#0E1015] p-3.5">
          <div>
            <p className="text-xs font-medium text-zinc-400">Overall Readiness</p>
            <p className="mt-1 font-mono text-2xl font-bold text-zinc-50">
              {report.overallScore}%
            </p>
            {report.hardCapApplied && (
              <p className="mt-1 text-[11px] text-rose-400">{report.hardCapApplied}</p>
            )}
          </div>
          <div
            className={`flex h-14 w-14 items-center justify-center border-2 font-mono text-sm font-bold ${scoreColor}`}
          >
            {report.overallScore}
          </div>
        </div>

        {/* Sub-Scores */}
        <div className="grid grid-cols-2 gap-2.5 text-xs">
          <div className="border border-zinc-800 bg-[#0E1015] p-3">
            <p className="text-[11px] text-zinc-400">Normal Ops</p>
            <p className="mt-1 font-mono text-lg font-semibold text-zinc-100">
              {report.normalOpsScore}%
            </p>
          </div>
          <div className="border border-zinc-800 bg-[#0E1015] p-3">
            <p className="text-[11px] text-zinc-400">Emergency Resilience</p>
            <p className="mt-1 font-mono text-lg font-semibold text-zinc-100">
              {report.emergencyResilienceScore}%
            </p>
          </div>
        </div>

        {/* Core Telemetry */}
        <div className="space-y-2 border border-zinc-800 bg-[#0E1015] p-3 text-xs">
          <div className="flex justify-between">
            <span className="text-zinc-400">Crew Berths</span>
            <span
              className={`font-mono font-medium ${
                report.totalBerths >= report.requiredBerths ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {report.totalBerths} / {report.requiredBerths}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-zinc-400">NHV per Crew</span>
            <span className="font-mono text-zinc-100">
              {report.nhvPerCrewM3.toFixed(1)} / {report.requiredNhvPerCrewM3} m³
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-zinc-400">Reachable Exits</span>
            <span
              className={`font-mono font-medium ${
                report.reachableExitCount > 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {report.reachableExitCount} ({report.independentPathCount} paths)
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-zinc-400">Assessment Coverage</span>
            <span className="font-mono text-zinc-200">
              {report.assessmentCoverage.coveragePercent}%
            </span>
          </div>
        </div>

        {/* Top Issues Quick-Fix List */}
        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold text-zinc-200">
              Active Issues ({report.violations.length})
            </span>
            {report.violations.length > 0 && (
              <button
                type="button"
                onClick={() => setActiveTab('analysis')}
                className="text-[11px] text-amber-400 hover:text-amber-300 cursor-pointer"
              >
                Full Report
              </button>
            )}
          </div>

          {report.violations.length === 0 ? (
            <div className="border border-emerald-500/25 bg-emerald-950/20 p-3 text-xs text-emerald-300">
              All evaluated geometric, acoustic, capacity, and egress checks pass.
            </div>
          ) : (
            <div className="space-y-2">
              {report.violations.slice(0, 4).map((v) => (
                <div
                  key={v.id}
                  className="border border-zinc-800 bg-[#0E1015] p-3 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2">
                      <AlertTriangle
                        className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                          v.severity === 'critical'
                            ? 'text-rose-400'
                            : v.severity === 'major'
                              ? 'text-amber-400'
                              : 'text-sky-400'
                        }`}
                      />
                      <div>
                        <p className="font-medium text-zinc-100">{v.title}</p>
                        <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">
                          {v.fixSuggestion}
                        </p>
                      </div>
                    </div>
                  </div>
                  <div className="mt-2.5 flex items-center justify-end gap-2">
                    {v.affectedIds[0] && (
                      <button
                        type="button"
                        onClick={() => {
                          selectZone(v.affectedIds[0]);
                          setActiveTab('edit');
                        }}
                        className="border border-zinc-700/80 px-2 py-1 text-[11px] text-zinc-300 hover:border-zinc-500 cursor-pointer"
                      >
                        Inspect
                      </button>
                    )}
                    {v.fixAction && (
                      <button
                        type="button"
                        onClick={() => applyFix(v.fixAction!)}
                        className="flex items-center gap-1 border border-amber-500/50 bg-amber-500/15 px-2.5 py-1 text-[11px] font-medium text-amber-300 hover:bg-amber-500/25 cursor-pointer"
                      >
                        <Wrench className="h-3 w-3" />
                        Fix
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
};
