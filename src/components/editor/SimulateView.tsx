import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  GitBranch,
  Play,
  RotateCcw,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import { runSimulation } from '../../engine/simulationEngine';
import { useHabitatStore } from '../../store/useHabitatStore';
import {
  MissionEnvironment,
  MitigationAction,
  SimulationScenarioType,
} from '../../types/habitat';

const ENV_SCENARIOS: Record<
  MissionEnvironment,
  Array<{ id: SimulationScenarioType; label: string; summary: string }>
> = {
  orbit: [
    { id: 'module_detachment', label: 'Module Detachment', summary: 'Bulkhead separation & isolation' },
    { id: 'module_fire', label: 'Module Fire', summary: 'Smoke contamination & vent seal' },
    { id: 'hatch_failure', label: 'Hatch Jam', summary: 'Primary hatch seal lockout' },
    { id: 'evacuation_egress', label: 'Emergency Evacuation', summary: 'Primary exit blocked drill' },
    { id: 'oxygen_failure', label: 'O2 Loop Failure', summary: 'Primary oxygen generator offline' },
    { id: 'power_failure', label: 'Solar Bus Loss', summary: 'Primary power generation drop' },
    { id: 'hull_breach', label: 'Micrometeoroid Breach', summary: 'Sudden depressurization event' },
    { id: 'multi_failure', label: 'Compound Fire + Lockout', summary: 'Fire plus exit unavailability' },
  ],
  moon: [
    { id: 'module_fire', label: 'Compartment Fire', summary: 'Thermal smoke & seal' },
    { id: 'radiation_storm', label: 'Solar Particle Storm', summary: 'High-flux SPE radiation shelter test' },
    { id: 'power_failure', label: 'Lunar Night Battery Drain', summary: 'Solar loss / battery endurance' },
    { id: 'hatch_failure', label: 'Dust Seal Jam', summary: 'Regolith contamination hatch lock' },
    { id: 'oxygen_failure', label: 'O2 Generator Fault', summary: 'ECLSS O2 supply outage' },
    { id: 'water_failure', label: 'Water Loop Fault', summary: 'Recovery loop shutdown' },
    { id: 'evacuation_egress', label: 'EVA Egress Block', summary: 'Primary exit obstructed' },
    { id: 'multi_failure', label: 'Compound Storm + Outage', summary: 'Simultaneous fire & lockout' },
  ],
  mars: [
    { id: 'radiation_storm', label: 'Martian Solar Storm', summary: 'Extended radiation event shelter check' },
    { id: 'power_failure', label: 'Global Dust Storm Power Drop', summary: 'Solar array output collapse' },
    { id: 'module_fire', label: 'Habitat Fire', summary: 'Compartment smoke isolation' },
    { id: 'water_failure', label: 'Water Recovery Fault', summary: 'Long-duration closed loop drop' },
    { id: 'oxygen_failure', label: 'O2 Sabatier Outage', summary: 'Reserve O2 depletion timeline' },
    { id: 'hull_breach', label: 'Pressure Seal Breach', summary: 'Hull structural depressurization' },
    { id: 'crew_mission_increase', label: 'Crew Surge (+2 Crew)', summary: 'Resupply delay + extra crew' },
    { id: 'multi_failure', label: 'Compound Fire + Lockout', summary: 'Fire with blocked escape route' },
  ],
};

export const SimulateView: React.FC = () => {
  const design = useHabitatStore((s) => s.design);
  const activeSimulation = useHabitatStore((s) => s.activeSimulation);
  const setActiveSimulation = useHabitatStore((s) => s.setActiveSimulation);
  const addZone = useHabitatStore((s) => s.addZone);
  const addHatch = useHabitatStore((s) => s.addHatch);
  const setActiveTab = useHabitatStore((s) => s.setActiveTab);

  const scenarios = ENV_SCENARIOS[design.mission.environment];
  const [scenario, setScenario] = useState<SimulationScenarioType>(scenarios[0].id);
  const [targetModuleId, setTargetModuleId] = useState<string>(
    design.modules[0]?.id ?? 'habitat-wide'
  );
  const [targetHatchId, setTargetHatchId] = useState<string>(design.hatches[0]?.id ?? '');
  const [activeMitigations, setActiveMitigations] = useState<Set<MitigationAction['id']>>(
    () => new Set()
  );
  const [showGraph, setShowGraph] = useState(false);

  const executeRun = (nextMitigations: Set<MitigationAction['id']>) => {
    const resolvedModId =
      targetModuleId === 'habitat-wide' ? design.modules[0]?.id : targetModuleId;
    const result = runSimulation(
      design,
      {
        scenario,
        targetModuleId: resolvedModId,
        targetHatchId: targetHatchId || design.hatches[0]?.id,
        crewIncreaseCount: 2,
      },
      nextMitigations
    );
    setActiveSimulation(result);
  };

  const handleToggleMitigation = (id: MitigationAction['id']) => {
    const next = new Set(activeMitigations);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setActiveMitigations(next);
    if (activeSimulation) {
      executeRun(next);
    }
  };

  const handleApplyRecovery = (id: 'rec-distribute-sleep' | 'rec-add-exit') => {
    if (id === 'rec-distribute-sleep') {
      const target =
        design.modules.find((m) => !design.zones.some((z) => z.moduleId === m.id && z.type === 'sleep')) ??
        design.modules[0];
      if (target) addZone('sleep', target.id);
    } else {
      const target =
        design.modules.find(
          (m) => !design.hatches.some((h) => h.moduleId === m.id && h.kind === 'external_exit')
        ) ?? design.modules[design.modules.length - 1];
      if (target) addHatch(target.id, 'east', 'external_exit');
    }
    setActiveSimulation(null);
    setActiveMitigations(new Set());
  };

  const graphData = useMemo(() => {
    const mods = design.modules;
    const minX = Math.min(...mods.map((m) => m.x), 0);
    const maxX = Math.max(...mods.map((m) => m.x), 0);
    const span = Math.max(12, maxX - minX + 10);
    return { mods, minX, span };
  }, [design.modules]);

  return (
    <div className="h-full overflow-y-auto bg-[#0B0C10] px-6 py-6">
      <div className="mx-auto flex max-w-6xl flex-col gap-6">
        {/* Controls Header */}
        <div className="border border-zinc-800/90 bg-[#14171F] p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="font-mono text-[11px] text-amber-400">
                Deterministic Failure & Survival Stress Test
              </p>
              <h1 className="font-display mt-0.5 text-xl font-semibold text-zinc-50">
                Failure Simulation Console
              </h1>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowGraph((v) => !v)}
                className={`flex cursor-pointer items-center gap-1.5 border px-3 py-2 text-xs font-medium ${
                  showGraph
                    ? 'border-sky-500/60 bg-sky-500/10 text-sky-300'
                    : 'border-zinc-700 bg-[#0E1015] text-zinc-300 hover:text-white'
                }`}
              >
                <GitBranch className="h-3.5 w-3.5" />
                Dependency Graph
              </button>
              {activeSimulation && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveSimulation(null);
                    setActiveMitigations(new Set());
                  }}
                  className="flex cursor-pointer items-center gap-1.5 border border-zinc-700 bg-[#0E1015] px-3 py-2 text-xs font-medium text-zinc-300 hover:text-white"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Clear Simulation
                </button>
              )}
              <button
                type="button"
                onClick={() => executeRun(activeMitigations)}
                className="flex cursor-pointer items-center gap-1.5 bg-amber-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-amber-400"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                Run Stress Test
              </button>
            </div>
          </div>

          {/* 8 Scenario Grid */}
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {scenarios.map((item) => {
              const active = scenario === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setScenario(item.id)}
                  className={`cursor-pointer border p-2.5 text-left transition-colors ${
                    active
                      ? 'border-amber-500 bg-amber-500/10'
                      : 'border-zinc-800 bg-[#0E1015] hover:border-zinc-700'
                  }`}
                >
                  <p className="text-xs font-semibold text-zinc-100">{item.label}</p>
                  <p className="mt-0.5 text-[10px] text-zinc-400">{item.summary}</p>
                </button>
              );
            })}
          </div>

          {/* Target Selectors */}
          <div className="mt-4 grid grid-cols-1 gap-3 border-t border-zinc-800 pt-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-400">
                Target Module
              </label>
              <select
                value={targetModuleId}
                onChange={(e) => setTargetModuleId(e.target.value)}
                className="w-full border border-zinc-800 bg-[#0E1015] px-3 py-2 text-xs text-zinc-100 outline-none focus:border-amber-500"
              >
                <option value="habitat-wide">Habitat-Wide (Primary Node)</option>
                {design.modules.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.shape})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-400">
                Target Hatch
              </label>
              <select
                value={targetHatchId}
                onChange={(e) => setTargetHatchId(e.target.value)}
                className="w-full border border-zinc-800 bg-[#0E1015] px-3 py-2 text-xs text-zinc-100 outline-none focus:border-amber-500"
              >
                {design.hatches.map((h) => {
                  const modName = design.modules.find((m) => m.id === h.moduleId)?.name ?? h.moduleId;
                  return (
                    <option key={h.id} value={h.id}>
                      {modName} · {h.wallSide.toUpperCase()} ({h.kind.replace('_', ' ')})
                    </option>
                  );
                })}
              </select>
            </div>
          </div>
        </div>

        {/* Interactive Dependency Graph Drawer */}
        {showGraph && (
          <div className="border border-zinc-800/90 bg-[#14171F] p-5">
            <h2 className="font-display mb-3 text-sm font-semibold text-zinc-100">
              Module & Route Dependency Graph
            </h2>
            <svg viewBox="0 0 640 160" className="h-40 w-full border border-zinc-800 bg-[#0B0C10]">
              {design.connections.map((c) => {
                const a = graphData.mods.find((m) => m.id === c.fromModuleId);
                const b = graphData.mods.find((m) => m.id === c.toModuleId);
                if (!a || !b) return null;
                const ax = 80 + ((a.x - graphData.minX) / graphData.span) * 480;
                const bx = 80 + ((b.x - graphData.minX) / graphData.span) * 480;
                const sealed = activeSimulation?.blockedRoutes.includes(c.id) || c.status !== 'open';
                return (
                  <line
                    key={c.id}
                    x1={ax}
                    y1={80}
                    x2={bx}
                    y2={80}
                    stroke={sealed ? '#EF4444' : '#10B981'}
                    strokeWidth="3"
                    strokeDasharray={sealed ? '6 4' : undefined}
                  />
                );
              })}
              {graphData.mods.map((m) => {
                const cx = 80 + ((m.x - graphData.minX) / graphData.span) * 480;
                const affected = activeSimulation?.affectedModuleIds.includes(m.id);
                const exitCount = design.hatches.filter(
                  (h) => h.moduleId === m.id && h.kind === 'external_exit'
                ).length;
                return (
                  <g key={m.id}>
                    <rect
                      x={cx - 64}
                      y={44}
                      width="128"
                      height="72"
                      fill={affected ? '#2B1418' : '#14171F'}
                      stroke={affected ? '#EF4444' : '#38BDF8'}
                      strokeWidth="1.5"
                    />
                    <text
                      x={cx}
                      y={74}
                      textAnchor="middle"
                      className="fill-zinc-100 text-[11px] font-semibold"
                    >
                      {m.name}
                    </text>
                    <text
                      x={cx}
                      y={94}
                      textAnchor="middle"
                      className="fill-zinc-400 font-mono text-[10px]"
                    >
                      {exitCount} exit(s) · {design.zones.filter((z) => z.moduleId === m.id).length} zones
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        )}

        {/* Simulation Results */}
        {activeSimulation ? (
          <>
            {/* Score Impact Banner */}
            <div className="grid grid-cols-1 gap-4 border border-rose-500/40 bg-[#14171F] p-5 lg:grid-cols-12">
              <div className="lg:col-span-7">
                <div className="flex items-center gap-2 text-rose-400">
                  <AlertOctagon className="h-4 w-4" />
                  <span className="font-mono text-xs font-semibold uppercase">
                    {activeSimulation.scenarioTitle}
                  </span>
                </div>
                <p className="mt-2 text-sm text-zinc-200">{activeSimulation.summary}</p>
                <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setActiveTab('edit')}
                    className="cursor-pointer border border-zinc-700 bg-[#0E1015] px-3 py-1 text-zinc-200 hover:border-amber-500/60"
                  >
                    Inspect Damaged Hull in 3D/2D
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3 lg:col-span-5">
                <div className="border border-zinc-800 bg-[#0E1015] p-3">
                  <p className="text-[11px] text-zinc-400">Baseline</p>
                  <p className="font-mono mt-1 text-xl font-bold tabular-nums text-zinc-100">
                    {activeSimulation.baselineScore}%
                  </p>
                </div>
                <div className="border border-zinc-800 bg-[#0E1015] p-3">
                  <p className="text-[11px] text-zinc-400">Post-Event</p>
                  <p className="font-mono mt-1 text-xl font-bold tabular-nums text-rose-400">
                    {activeSimulation.postEventScore}%
                  </p>
                </div>
                <div className="border border-zinc-800 bg-[#0E1015] p-3">
                  <p className="text-[11px] text-zinc-400">Delta</p>
                  <p
                    className={`font-mono mt-1 text-xl font-bold tabular-nums ${
                      activeSimulation.deltaScore < 0 ? 'text-rose-400' : 'text-emerald-400'
                    }`}
                  >
                    {activeSimulation.deltaScore > 0 ? '+' : ''}
                    {activeSimulation.deltaScore}%
                  </p>
                </div>
              </div>
            </div>

            {/* Crew Impact & Telemetry + Cascade Timeline */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="border border-zinc-800/90 bg-[#14171F] p-5 lg:col-span-6">
                <h2 className="font-display mb-3 text-sm font-semibold text-zinc-100">
                  Crew Impact & Survival Telemetry
                </h2>
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="border border-zinc-800 bg-[#0E1015] p-3">
                    <p className="text-zinc-400">Affected Crew</p>
                    <p className="font-mono mt-1 text-base font-bold tabular-nums text-zinc-100">
                      {activeSimulation.crewImpact.affectedCrew} / {design.mission.crewSize}
                    </p>
                  </div>
                  <div className="border border-zinc-800 bg-[#0E1015] p-3">
                    <p className="text-zinc-400">Reachable Exits</p>
                    <p className="font-mono mt-1 text-base font-bold tabular-nums text-zinc-100">
                      {activeSimulation.telemetry.reachableExits}
                    </p>
                  </div>
                  <div className="border border-zinc-800 bg-[#0E1015] p-3">
                    <p className="text-zinc-400">O2 Reserve Endurance</p>
                    <p className="font-mono mt-1 text-base font-bold tabular-nums text-cyan-300">
                      {activeSimulation.telemetry.oxygenHoursRemaining !== null
                        ? `${activeSimulation.telemetry.oxygenHoursRemaining} hrs`
                        : 'Not modeled'}
                    </p>
                  </div>
                  <div className="border border-zinc-800 bg-[#0E1015] p-3">
                    <p className="text-zinc-400">Battery Backup</p>
                    <p className="font-mono mt-1 text-base font-bold tabular-nums text-amber-300">
                      {activeSimulation.telemetry.batteryBackupHours !== null
                        ? `${activeSimulation.telemetry.batteryBackupHours} hrs`
                        : 'Not modeled'}
                    </p>
                  </div>
                </div>

                {/* Cascade Timeline */}
                <div className="mt-4 border-t border-zinc-800 pt-4">
                  <p className="mb-2.5 text-xs font-medium text-zinc-300">Failure Cascade Timeline</p>
                  <div className="space-y-2">
                    {activeSimulation.failureCascade.map((step, i) => (
                      <div
                        key={i}
                        className="flex items-start gap-3 border border-zinc-800 bg-[#0E1015] px-3 py-2 text-xs"
                      >
                        <span className="font-mono shrink-0 text-[11px] font-semibold text-amber-400">
                          {step.step}
                        </span>
                        <span className="text-zinc-300">{step.detail}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Interactive Mitigations & Permanent Recovery */}
              <div className="flex flex-col gap-4 border border-zinc-800/90 bg-[#14171F] p-5 lg:col-span-6">
                <div>
                  <h2 className="font-display mb-3 text-sm font-semibold text-zinc-100">
                    Interactive Mitigation Toggles
                  </h2>
                  <div className="space-y-2">
                    {activeSimulation.mitigationActions.map((mit) => (
                      <button
                        key={mit.id}
                        type="button"
                        onClick={() => handleToggleMitigation(mit.id)}
                        className={`flex w-full cursor-pointer items-center justify-between border px-3 py-2.5 text-left transition-colors ${
                          mit.active
                            ? 'border-emerald-500/60 bg-emerald-500/10'
                            : 'border-zinc-800 bg-[#0E1015] hover:border-zinc-700'
                        }`}
                      >
                        <div className="pr-3">
                          <p className="text-xs font-medium text-zinc-100">{mit.label}</p>
                          <p className="text-[11px] text-zinc-400">{mit.description}</p>
                        </div>
                        <span
                          className={`font-mono shrink-0 border px-2 py-0.5 text-[10px] ${
                            mit.active
                              ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-300'
                              : 'border-zinc-700 text-zinc-400'
                          }`}
                        >
                          {mit.active ? 'ACTIVE' : 'OFF'}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="border-t border-zinc-800 pt-4">
                  <h2 className="font-display mb-2.5 text-sm font-semibold text-zinc-100">
                    Permanent Design Recovery Options
                  </h2>
                  <div className="space-y-2">
                    {activeSimulation.recoveryOptions.map((rec) => (
                      <div
                        key={rec.id}
                        className="flex items-center justify-between gap-3 border border-zinc-800 bg-[#0E1015] p-3"
                      >
                        <div>
                          <p className="text-xs font-medium text-zinc-100">{rec.label}</p>
                          <p className="text-[11px] text-zinc-400">{rec.description}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleApplyRecovery(rec.id)}
                          className="flex shrink-0 cursor-pointer items-center gap-1 bg-amber-500 px-3 py-1.5 text-[11px] font-semibold text-zinc-950 hover:bg-amber-400"
                        >
                          <Wrench className="h-3 w-3" />
                          Apply
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </>
        ) : (
          <div className="flex flex-col items-center justify-center border border-zinc-800/90 bg-[#14171F] py-14 text-center">
            <Activity className="h-8 w-8 text-amber-400" />
            <h2 className="font-display mt-3 text-base font-semibold text-zinc-100">
              Select a Failure Scenario & Run Stress Test
            </h2>
            <p className="mt-1 max-w-md text-xs text-zinc-400">
              Simulations clone your current habitat non-destructively so you can inspect damaged
              modules, blocked escape routes, and mitigation responses before altering your baseline.
            </p>
            <div className="mt-4 flex items-center gap-2 text-xs text-emerald-400">
              <ShieldCheck className="h-4 w-4" />
              <span>Your baseline layout remains untouched during stress tests</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
