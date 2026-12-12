import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  GitBranch,
  Play,
  RotateCcw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import { useHabitatStore } from '@/src/store/useHabitatStore';
import { EnvironmentType, SimulationScenarioType } from '@/src/types/habitat';

function getScenariosForEnv(
  env: EnvironmentType
): { id: SimulationScenarioType; label: string; desc: string }[] {
  if (env === 'orbit') {
    return [
      {
        id: 'hull_breach',
        label: 'Micrometeoroid / Orbital Debris Hull Breach',
        desc: 'Simulates space debris impact depressurization and emergency bulkhead sealing.',
      },
      {
        id: 'module_detachment',
        label: 'Module Undocking / Structural Detachment',
        desc: 'Removes an orbital module and checks surviving berths, power, and egress.',
      },
      {
        id: 'power_failure',
        label: 'Solar Wing / Eclipse Power Bus Failure',
        desc: 'Disables primary solar array bus and evaluates battery endurance during orbit eclipse.',
      },
      {
        id: 'radiation_storm',
        label: 'Orbital Solar Particle Event (SPE Storm)',
        desc: 'Tests storm shelter readiness in high-inclination / deep-space orbit.',
      },
      {
        id: 'evacuation_egress',
        label: 'Return-Vehicle Hatch Blockage / Evacuation',
        desc: 'Blocks an external docking exit and tests remaining return escape paths.',
      },
      {
        id: 'module_fire',
        label: 'Microgravity Fire & Smoke Isolation',
        desc: 'Isolates affected compartment; verifies crew sleep and exits remain safe.',
      },
      {
        id: 'oxygen_failure',
        label: 'ECLSS O₂ Loop Breakdown',
        desc: 'Fails primary oxygen scrubber and checks backup reserves.',
      },
      {
        id: 'multi_failure',
        label: 'Orbital Cascade (Fire + Hatch + Power)',
        desc: 'Combined worst-case orbital anomaly stress test.',
      },
    ];
  }

  if (env === 'moon') {
    return [
      {
        id: 'power_failure',
        label: '14-Day Lunar Night Power Depletion',
        desc: 'Tests 354-hour lunar darkness power switching and battery survival.',
      },
      {
        id: 'hull_breach',
        label: 'Lunar Regolith Seal / Airlock Dust Breach',
        desc: 'Compromises a surface shell/airlock with abrasive lunar dust intrusion.',
      },
      {
        id: 'radiation_storm',
        label: 'Lunar Surface Solar Flare Radiation Alert',
        desc: 'Evaluates dedicated storm shelter coverage during an unshielded solar storm.',
      },
      {
        id: 'evacuation_egress',
        label: 'Airlock / Surface Rover Exit Blockage',
        desc: 'Blocks primary surface EVA exit and tests auxiliary emergency hatch access.',
      },
      {
        id: 'module_fire',
        label: 'Surface Module Fire & Seal Isolation',
        desc: 'Seals compromised bay while keeping remaining lunar base habitable.',
      },
      {
        id: 'water_failure',
        label: 'Closed-Loop Water Recovery Leak',
        desc: 'Tests potable water reserve survival on the lunar surface.',
      },
      {
        id: 'crew_mission_increase',
        label: 'Crew Rotation Overlap Surge',
        desc: 'Doubles surface crew & extends stay to expose tightest constraints.',
      },
      {
        id: 'multi_failure',
        label: 'Lunar Base Multi-System Cascade',
        desc: 'Combines fire isolation, hatch jam, and lunar night power drop.',
      },
    ];
  }

  // Mars surface scenarios
  return [
    {
      id: 'power_failure',
      label: 'Global Martian Dust Storm Solar Drop',
      desc: 'Simulates multi-week dust attenuation and primary power bus failure.',
    },
    {
      id: 'hull_breach',
      label: 'Perchlorate Dust Intrusion / Airlock Seal Failure',
      desc: 'Isolates breached surface shell due to toxic Martian dust contamination.',
    },
    {
      id: 'radiation_storm',
      label: 'Martian GCR & Solar Particle Radiation Event',
      desc: 'Checks storm shelter access during thin-atmosphere radiation spikes.',
    },
    {
      id: 'oxygen_failure',
      label: 'MOXIE / Sabatier & ECLSS O₂ Breakdown',
      desc: 'Disables primary oxygen loop and assesses Martian reserve endurance.',
    },
    {
      id: 'water_failure',
      label: 'Subsurface Ice / Water Loop Leak',
      desc: 'Evaluates crew potable water reserves under recycling loss.',
    },
    {
      id: 'evacuation_egress',
      label: 'Dust-Jammed Airlock / Surface Exit Failure',
      desc: 'Blocks a surface EVA hatch and verifies secondary escape access.',
    },
    {
      id: 'module_fire',
      label: 'Habitat Fire & Bulkhead Isolation',
      desc: 'Isolates affected bay and evaluates surviving crew capacity.',
    },
    {
      id: 'multi_failure',
      label: 'Dust Storm + Hatch + Power Cascade',
      desc: 'Combined Martian surface emergency cascade stress test.',
    },
  ];
}

export const SimulateView: React.FC = () => {
  const {
    design,
    activeSimulation,
    executeSimulation,
    executeSimulationMitigation,
    clearSimulation,
    applyRecoveryAsNewVersion,
    selectModule,
    selectZone,
  } = useHabitatStore();

  const envScenarios = getScenariosForEnv(design.mission.environment);
  const [scenario, setScenario] = useState<SimulationScenarioType>(envScenarios[0].id);
  const [targetModuleId, setTargetModuleId] = useState<string>(design.modules[0]?.id ?? '');
  const [targetHatchId, setTargetHatchId] = useState<string>(design.hatches[0]?.id ?? '');
  const [extraCrew, setExtraCrew] = useState(2);
  const [extraDays, setExtraDays] = useState(90);
  const [showDepGraph, setShowDepGraph] = useState(false);

  const selectedScenarioObj =
    envScenarios.find((s) => s.id === scenario) ?? envScenarios[0];

  const resolvedModuleId =
    targetModuleId === '__all__' || design.modules.some((m) => m.id === targetModuleId)
      ? targetModuleId
      : design.modules[0]?.id ?? '';
  const resolvedHatchId = design.hatches.some((h) => h.id === targetHatchId)
    ? targetHatchId
    : design.hatches[0]?.id ?? '';

  const handleRun = () => {
    executeSimulation({
      scenario: selectedScenarioObj.id,
      targetModuleId: resolvedModuleId,
      targetHatchId: resolvedHatchId,
      extraCrew,
      extraDays,
      cascadeEvents: ['fire', 'hatch_fail', 'power_loss'],
    });
  };

  const activeGraph = activeSimulation
    ? activeSimulation.postEventScore.dependencyGraph
    : undefined;

  return (
    <div className="flex flex-col gap-4 rounded-[10px] border border-hf-border bg-hf-panel p-5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hf-border pb-3.5">
        <div>
          <h2 className="font-display text-lg font-semibold text-hf-text">
            Failure Simulator
          </h2>
          <p className="mt-0.5 text-sm text-hf-muted">
            Tests failures on a temporary copy without changing your layout unless you save a recovery version.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {activeSimulation && (
            <>
              <button
                type="button"
                onClick={() => setShowDepGraph((v) => !v)}
                className="flex items-center gap-1.5 rounded-[7px] border border-hf-border bg-hf-elevated px-3 py-2 text-sm font-medium text-hf-text hover:border-hf-subtle whitespace-nowrap"
              >
                <GitBranch className="h-4 w-4 text-hf-primary" />
                {showDepGraph ? 'Hide Connections' : 'System Connections'}
              </button>
              <button
                type="button"
                onClick={clearSimulation}
                className="flex items-center gap-1.5 rounded-[7px] border border-hf-warning/60 bg-hf-elevated px-3 py-2 text-sm font-medium text-hf-warning hover:border-hf-warning whitespace-nowrap"
              >
                <RotateCcw className="h-4 w-4" /> Restore Baseline
              </button>
            </>
          )}
        </div>
      </div>

      {/* Controls Bar */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
        <div className="md:col-span-2">
          <label className="mb-1.5 block text-sm font-medium text-hf-muted">
            {design.mission.environment === 'orbit'
              ? 'Orbital Failure Scenario'
              : design.mission.environment === 'moon'
              ? 'Lunar Surface Failure Scenario'
              : 'Mars Surface Failure Scenario'}
          </label>
          <select
            value={selectedScenarioObj.id}
            onChange={(e) => setScenario(e.target.value as SimulationScenarioType)}
            className="w-full rounded-[7px] border border-hf-border bg-hf-workspace px-3 py-2.5 text-sm text-hf-text focus:border-hf-primary focus:outline-none"
          >
            {envScenarios.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
          <p className="mt-1.5 text-sm text-hf-subtle">{selectedScenarioObj.desc}</p>
        </div>

        {(selectedScenarioObj.id === 'module_detachment' ||
          selectedScenarioObj.id === 'module_fire' ||
          selectedScenarioObj.id === 'hull_breach' ||
          selectedScenarioObj.id === 'multi_failure') && (
          <div>
            <label className="mb-1.5 block text-sm font-medium text-hf-muted">Target Module</label>
            <select
              value={resolvedModuleId}
              onChange={(e) => setTargetModuleId(e.target.value)}
              className="w-full rounded-[7px] border border-hf-border bg-hf-workspace px-3 py-2.5 text-sm text-hf-text focus:border-hf-primary focus:outline-none"
            >
              <option value="__all__">All Modules (Whole Habitat)</option>
              {design.modules.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {(selectedScenarioObj.id === 'hatch_failure' ||
          selectedScenarioObj.id === 'evacuation_egress' ||
          selectedScenarioObj.id === 'multi_failure') && (
          <div>
            <label className="mb-1.5 block text-sm font-medium text-hf-muted">Target Hatch / Exit</label>
            <select
              value={resolvedHatchId}
              onChange={(e) => setTargetHatchId(e.target.value)}
              className="w-full rounded-[7px] border border-hf-border bg-hf-workspace px-3 py-2.5 text-sm text-hf-text focus:border-hf-primary focus:outline-none"
            >
              {design.hatches.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {selectedScenarioObj.id === 'crew_mission_increase' && (
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-hf-muted">+ Crew</label>
              <input
                type="number"
                min={1}
                max={12}
                value={extraCrew}
                onChange={(e) => setExtraCrew(Number(e.target.value) || 1)}
                className="w-full rounded-[7px] border border-hf-border bg-hf-workspace px-3 py-2.5 font-mono text-sm text-hf-text focus:border-hf-primary focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-medium text-hf-muted">+ Days</label>
              <input
                type="number"
                min={10}
                max={500}
                value={extraDays}
                onChange={(e) => setExtraDays(Number(e.target.value) || 30)}
                className="w-full rounded-[7px] border border-hf-border bg-hf-workspace px-3 py-2.5 font-mono text-sm text-hf-text focus:border-hf-primary focus:outline-none"
              />
            </div>
          </div>
        )}

        <div className="flex items-end">
          <button
            type="button"
            onClick={handleRun}
            className="flex w-full items-center justify-center gap-2 rounded-[7px] bg-hf-primary px-4 py-2.5 text-sm font-semibold text-hf-on-accent hover:bg-hf-primary-hover transition-colors whitespace-nowrap"
          >
            <Play className="h-4 w-4 fill-current" /> Run Stress Test
          </button>
        </div>
      </div>

      {/* Results Summary */}
      {activeSimulation && (() => {
        const postExits = activeSimulation.postEventDesign.hatches.filter((h) => {
          if (h.kind !== 'external_exit' || h.status === 'failed' || h.status === 'blocked') return false;
          const m = activeSimulation.postEventDesign.modules.find((mod) => mod.id === h.moduleId);
          return Boolean(m && !m.damaged && !m.isolated);
        }).length;

        const scoreDelta =
          activeSimulation.postEventScore.overallScore - activeSimulation.baselineScore.overallScore;
        const mitigationsAppliedCount = activeSimulation.appliedMitigations?.length ?? 0;

        return (
          <div className="mt-1 space-y-4 border-t border-hf-border pt-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-[10px] border border-hf-border bg-hf-workspace p-3.5">
                <div className="text-sm text-hf-muted">
                  {mitigationsAppliedCount > 0 ? 'Score (Before → Now)' : 'Score Before → After'}
                </div>
                <div className="mt-1 flex items-center gap-2 font-mono text-xl font-bold tabular-nums">
                  <span className="text-hf-muted">
                    {activeSimulation.baselineScore.overallScore}%
                  </span>
                  <ArrowRight className="h-4 w-4 text-hf-subtle" />
                  <span
                    className={
                      activeSimulation.postEventScore.overallScore < 50
                        ? 'text-hf-danger'
                        : activeSimulation.postEventScore.overallScore < 78
                        ? 'text-hf-warning'
                        : 'text-hf-success'
                    }
                  >
                    {activeSimulation.postEventScore.overallScore}%
                  </span>
                </div>
                <div
                  className={`mt-1 font-mono text-sm tabular-nums ${
                    scoreDelta < 0 ? 'text-hf-danger' : 'text-hf-muted'
                  }`}
                >
                  {scoreDelta < 0 ? `${scoreDelta}% drop` : 'No score loss'}
                </div>
              </div>

              <div className="rounded-[10px] border border-hf-border bg-hf-workspace p-3.5">
                <div className="text-sm text-hf-muted">Remaining Sleep Berths</div>
                <div
                  className={`mt-1 font-mono text-xl font-bold tabular-nums ${
                    activeSimulation.postEventScore.sleepAvailable <
                    activeSimulation.postEventScore.sleepRequired
                      ? 'text-hf-danger'
                      : 'text-hf-success'
                  }`}
                >
                  {activeSimulation.postEventScore.sleepAvailable} /{' '}
                  {activeSimulation.postEventScore.sleepRequired}
                </div>
                <div className="mt-1 text-sm text-hf-subtle">
                  {activeSimulation.postEventScore.sleepAvailable <
                  activeSimulation.postEventScore.sleepRequired
                    ? `${activeSimulation.postEventScore.sleepRequired - activeSimulation.postEventScore.sleepAvailable} crew short`
                    : 'All crew accommodated'}
                </div>
              </div>

              <div className="rounded-[10px] border border-hf-border bg-hf-workspace p-3.5">
                <div className="text-sm text-hf-muted">Reachable Exits</div>
                <div
                  className={`mt-1 font-mono text-xl font-bold tabular-nums ${
                    postExits === 0 ? 'text-hf-danger' : 'text-hf-text'
                  }`}
                >
                  {postExits} active
                </div>
                <div className="mt-1 text-sm text-hf-subtle">
                  {postExits === 0 ? 'No escape hatch left' : 'Clear escape path'}
                </div>
              </div>

              <div className="rounded-[10px] border border-hf-border bg-hf-workspace p-3.5">
                <div className="text-sm text-hf-muted">Lost Sections</div>
                <div className="mt-1 font-mono text-xl font-bold text-hf-danger tabular-nums">
                  {activeSimulation.lostModules.length} mod · {activeSimulation.lostZones.length} zones
                </div>
                <div className="mt-1 text-sm text-hf-subtle">
                  {activeSimulation.postEventDesign.modules.length} module(s) intact
                </div>
              </div>
            </div>

            {/* Plain-English Causal Explanation */}
            <div className="rounded-[10px] border border-hf-warning/60 bg-hf-workspace p-4 text-sm">
              <div className="font-semibold text-hf-warning">Impact Summary</div>
              <p className="mt-1 text-sm text-hf-text leading-relaxed">
                {activeSimulation.lostModules.length === activeSimulation.baselineDesign.modules.length &&
                activeSimulation.postEventDesign.modules.every((m) => m.damaged || m.isolated)
                  ? `The ${activeSimulation.scenarioTitle.toLowerCase()} affected the entire habitat (${activeSimulation.lostModules.length} of ${activeSimulation.baselineDesign.modules.length} modules compromised), removing all pressurized berths, life support, and exits.`
                  : activeSimulation.lostModules.length > 0
                  ? `${activeSimulation.lostModules.length} module(s) and ${activeSimulation.lostZones.length} compartment(s) became unusable during the ${activeSimulation.scenarioTitle.toLowerCase()}. Remaining intact modules hold ${activeSimulation.postEventScore.sleepAvailable} of ${activeSimulation.postEventScore.sleepRequired} crew sleep berths and ${postExits} active exit(s).`
                  : `Structural shells stayed intact, while ${activeSimulation.criticalConsequences.length > 0 ? 'system or exit loss lowered overall safety' : 'reserve margins were checked'} (${activeSimulation.postEventScore.sleepAvailable}/${activeSimulation.postEventScore.sleepRequired} berths · ${postExits} active exit(s)).`}
              </p>
            </div>

            {/* Actionable Emergency Response & Mitigation Actions */}
            {activeSimulation.mitigationActions && activeSimulation.mitigationActions.length > 0 && (
              <div className="rounded-[10px] border border-hf-border bg-hf-workspace p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="flex items-center gap-2 text-base font-semibold text-hf-text">
                      <Zap className="h-4 w-4 text-hf-warning" /> Emergency Actions
                    </h3>
                    <p className="mt-0.5 text-sm text-hf-muted">
                      Run emergency steps—like detaching a damaged module or sealing a bulkhead—to see the updated score.
                    </p>
                  </div>
                  {mitigationsAppliedCount > 0 && (
                    <span className="text-sm font-medium text-hf-success">
                      {mitigationsAppliedCount} action{mitigationsAppliedCount === 1 ? '' : 's'} run
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {activeSimulation.mitigationActions.map((act) => (
                    <div
                      key={act.id}
                      className={`flex flex-col justify-between rounded-[10px] border p-4 transition-colors ${
                        act.applied
                          ? 'border-hf-success bg-hf-panel'
                          : 'border-hf-border bg-hf-panel'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-base font-semibold text-hf-text">{act.title}</span>
                          <span className="text-xs font-mono uppercase text-hf-subtle">
                            {act.category}
                          </span>
                        </div>
                        <p className="mt-1.5 text-sm text-hf-muted leading-relaxed">
                          {act.description}
                        </p>
                        <p className="mt-1.5 text-sm font-medium text-hf-info">
                          Effect: {act.impactSummary}
                        </p>
                      </div>

                      <div className="mt-3 pt-3 border-t border-hf-border flex justify-end">
                        {act.applied ? (
                          <span className="flex items-center gap-1.5 text-sm font-semibold text-hf-success">
                            <CheckCircle2 className="h-4 w-4" /> Completed
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => executeSimulationMitigation(act.id)}
                            className="flex items-center gap-1.5 rounded-[7px] bg-hf-primary px-3.5 py-2 text-sm font-semibold text-hf-on-accent hover:bg-hf-primary-hover transition-colors"
                          >
                            <ShieldCheck className="h-4 w-4" /> Execute Action
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {/* Consequences & Model Notes */}
              <div className="space-y-2 rounded-[10px] border border-hf-border bg-hf-workspace p-4 text-sm">
                <div className="text-base font-semibold text-hf-text">Consequences</div>
                {activeSimulation.criticalConsequences.length === 0 ? (
                  <p className="text-hf-success">No critical sleep or exit failures detected.</p>
                ) : (
                  activeSimulation.criticalConsequences.map((c, idx) => (
                    <div key={idx} className="flex items-start gap-2 text-hf-danger leading-relaxed">
                      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{c}</span>
                    </div>
                  ))
                )}

                {activeSimulation.remainingBackups.map((b, idx) => (
                  <div key={idx} className="text-hf-muted leading-relaxed">
                    • {b}
                  </div>
                ))}

                {activeSimulation.uncalculableMetrics.map((u, idx) => (
                  <div key={idx} className="flex items-start gap-2 text-hf-warning leading-relaxed">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{u}</span>
                  </div>
                ))}

                {activeSimulation.qualitativeNotes.map((q, idx) => (
                  <div key={idx} className="text-hf-warning leading-relaxed">
                    Note: {q}
                  </div>
                ))}
              </div>

              {/* Recovery Options */}
              <div className="space-y-2.5 rounded-[10px] border border-hf-border bg-hf-workspace p-4 text-sm">
                <div className="text-base font-semibold text-hf-text">Recovery Options</div>
                {activeSimulation.recoveryOptions.length === 0 ? (
                  <p className="text-hf-muted leading-relaxed">
                    Adjust your layout in the Edit view or open Auto Design to split critical zones across modules.
                  </p>
                ) : (
                  activeSimulation.recoveryOptions.map((rec) => (
                    <div
                      key={rec.id}
                      className="rounded-[10px] border border-hf-border bg-hf-panel p-3.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-hf-text">{rec.title}</span>
                        <span className="font-mono text-hf-success tabular-nums">
                          {rec.recoveredScore.overallScore}%
                        </span>
                      </div>
                      <p className="mt-1 text-sm text-hf-muted leading-relaxed">{rec.description}</p>
                      <button
                        type="button"
                        onClick={() =>
                          applyRecoveryAsNewVersion(rec.recoveredDesign, rec.recoveredDesign.name)
                        }
                        className="mt-2.5 flex items-center gap-1.5 rounded-[7px] bg-hf-primary px-3.5 py-2 text-sm font-semibold text-hf-on-accent hover:bg-hf-primary-hover transition-colors"
                      >
                        <Save className="h-4 w-4" /> Save Recovery Version
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Interactive Dependency Graph */}
            {showDepGraph && activeGraph && (
              <div className="rounded-[10px] border border-hf-border bg-hf-main p-4">
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="font-semibold text-hf-text">
                    Module &amp; System Connections (click to inspect)
                  </span>
                  <span className="text-hf-muted">
                    Green = Healthy · Amber = Degraded · Red = Failed
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {activeGraph.nodes.map((node) => {
                    const tone =
                      node.status === 'failed'
                        ? 'border-hf-danger bg-hf-workspace text-hf-danger'
                        : node.status === 'degraded'
                        ? 'border-hf-warning bg-hf-workspace text-hf-warning'
                        : 'border-hf-success/60 bg-hf-workspace text-hf-success';
                    return (
                      <button
                        key={node.id}
                        type="button"
                        onClick={() => {
                          if (node.kind === 'module' && node.moduleId) {
                            selectModule(node.moduleId);
                          } else if (node.kind === 'zone' || node.kind === 'subsystem') {
                            selectZone(node.id.replace('zone:', ''));
                          }
                        }}
                        className={`rounded-[7px] border px-3 py-1.5 text-sm hover:bg-hf-elevated ${tone}`}
                      >
                        <span className="opacity-70 mr-1 uppercase">{node.kind}:</span>
                        <span className="font-medium text-hf-text">{node.label}</span>
                        {node.isSinglePointOfFailure && (
                          <span className="ml-1.5 text-hf-warning font-semibold">(SPOF)</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        );
      })()}
    </div>
  );
};

