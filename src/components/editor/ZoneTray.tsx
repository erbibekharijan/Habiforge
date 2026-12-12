import React, { useState } from 'react';
import { ChevronUp, Cpu, Plus } from 'lucide-react';
import {
  CORE_ZONE_TYPES,
  INFRASTRUCTURE_ZONE_TYPES,
  ZONE_CATALOG,
} from '../../data/zoneCatalog';
import { useHabitatStore } from '../../store/useHabitatStore';

export const ZoneTray: React.FC = () => {
  const design = useHabitatStore((s) => s.design);
  const report = useHabitatStore((s) => s.report);
  const addZone = useHabitatStore((s) => s.addZone);
  const selectedModuleId = useHabitatStore((s) => s.selectedModuleId);
  const [systemsOpen, setSystemsOpen] = useState(false);

  const topViolation = report.violations[0];
  const tipText = topViolation
    ? topViolation.fixSuggestion
    : design.mission.environment === 'orbit'
      ? 'Keep Sleeping Quarters >= 2.2 m from Exercise Bay and ECLSS Racks for undisturbed crew rest.'
      : 'Maintain at least 1.8 m clean dust-lock separation between EVA Airlock and Sleeping/Galley zones.';

  return (
    <div className="relative flex h-[92px] shrink-0 items-center justify-between border-t border-zinc-800/90 bg-[#14171F] px-3 gap-3">
      {/* 7 Core Zone Cards + Systems Popover Trigger */}
      <div className="flex flex-1 items-center gap-2 overflow-x-auto py-1">
        {CORE_ZONE_TYPES.map((type) => {
          const cat = ZONE_CATALOG[type];
          return (
            <div
              key={type}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData('application/x-habiforge-zone', type);
                e.dataTransfer.effectAllowed = 'copy';
              }}
              onClick={() => addZone(type, selectedModuleId ?? undefined)}
              className="group relative flex h-[64px] min-w-[116px] shrink-0 cursor-pointer flex-col justify-between border border-zinc-800 bg-[#0E1015] px-2.5 py-2 transition-colors hover:border-amber-500/50"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="h-2 w-2 shrink-0" style={{ backgroundColor: cat.color }} />
                <Plus className="h-3.5 w-3.5 text-zinc-500 opacity-0 transition-opacity group-hover:opacity-100 group-hover:text-amber-400" />
              </div>
              <div>
                <p className="truncate text-[11px] font-medium text-zinc-100">{cat.label}</p>
                <p className="font-mono text-[10px] text-zinc-500">
                  {cat.defaultLength.toFixed(1)}×{cat.defaultWidth.toFixed(1)}m
                </p>
              </div>
            </div>
          );
        })}

        {/* Systems trigger opening upward popover */}
        <div className="relative shrink-0">
          <button
            type="button"
            onClick={() => setSystemsOpen((v) => !v)}
            className={`flex h-[64px] min-w-[104px] cursor-pointer flex-col justify-between border px-3 py-2 text-left transition-colors ${
              systemsOpen
                ? 'border-amber-500/60 bg-amber-500/10 text-amber-300'
                : 'border-zinc-800 bg-[#0E1015] text-zinc-200 hover:border-zinc-600'
            }`}
          >
            <div className="flex items-center justify-between">
              <Cpu className="h-3.5 w-3.5 text-cyan-400" />
              <ChevronUp
                className={`h-3.5 w-3.5 transition-transform ${systemsOpen ? 'rotate-180' : ''}`}
              />
            </div>
            <div>
              <p className="text-[11px] font-semibold">Systems</p>
              <p className="text-[10px] text-zinc-400">4 utility bays</p>
            </div>
          </button>

          {systemsOpen && (
            <div className="fixed bottom-[100px] z-50 w-[260px] border border-zinc-700/90 bg-[#12141B] p-2 shadow-2xl">
              <p className="px-2 py-1 text-[11px] font-medium text-zinc-400">
                Infrastructure Systems
              </p>
              <div className="mt-1 space-y-1">
                {INFRASTRUCTURE_ZONE_TYPES.map((type) => {
                  const cat = ZONE_CATALOG[type];
                  return (
                    <button
                      key={type}
                      type="button"
                      onClick={() => {
                        addZone(type, selectedModuleId ?? undefined);
                        setSystemsOpen(false);
                      }}
                      className="flex w-full cursor-pointer items-center justify-between border border-transparent px-2.5 py-2 text-left hover:border-zinc-700 hover:bg-[#191D28]"
                    >
                      <div className="flex items-center gap-2">
                        <span className="h-2 w-2" style={{ backgroundColor: cat.color }} />
                        <div>
                          <p className="text-xs font-medium text-zinc-100">{cat.label}</p>
                          <p className="font-mono text-[10px] text-zinc-500">
                            {cat.defaultLength.toFixed(1)}×{cat.defaultWidth.toFixed(1)}m
                          </p>
                        </div>
                      </div>
                      <Plus className="h-3.5 w-3.5 text-amber-400" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Contextual Engineering Tip Card (340px aligned under RightPanel) */}
      <div className="hidden w-[328px] shrink-0 border border-zinc-800 bg-[#0E1015] px-3 py-2 lg:block">
        <p className="text-[11px] font-semibold text-amber-400">Engineering Tip</p>
        <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-zinc-400">{tipText}</p>
      </div>
    </div>
  );
};
