import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  GitBranch,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import { AiLoadingBar } from '@/src/components/AiLoadingBar';
import { runSimulationPossibilitySweep } from '@/src/engine/monteCarloPhysics';
import {
  getCachedSimulationAi,
  setCachedSimulationAi,
  SimulationAiAssessment,
} from '@/src/store/aiResultCache';
import { getDesignFeatureFingerprint, useHabitatStore } from '@/src/store/useHabitatStore';
import { EnvironmentType, SimulationScenarioType } from '@/src/types/habitat';

function getScenariosForEnv(
  env: EnvironmentType
): { id: SimulationScenarioType; label: string; desc: string }[] {
  if (env === 'orbit') {
    return [
      {
        id: 'hull_breach',
        label: 'Micrometeoroid / Orbital Debris Hull Breach',
        desc: 'Tests hull depressurization and emergency bulkhead sealing.',
      },
      {
        id: 'module_detachment',
        label: 'Module Undocking / Structural Detachment',
        desc: 'Removes a module and checks surviving berths, power, and exits.',
      },
      {
        id: 'power_failure',
        label: 'Solar Wing / Eclipse Power Bus Failure',
        desc: 'Disables primary solar power and checks battery survival.',
      },
      {
        id: 'radiation_storm',
        label: 'Orbital Solar Particle Event (SPE Storm)',
        desc: 'Checks radiation storm shelter protection for the whole crew.',
      },
      {
        id: 'evacuation_egress',
        label: 'Return-Vehicle Hatch Blockage / Evacuation',
        desc: 'Blocks a docking exit and verifies alternate escape routes.',
      },
      {
        id: 'module_fire',
        label: 'Microgravity Fire & Smoke Isolation',
        desc: 'Seals off a burning module and evaluates what stays usable.',
      },
      {
        id: 'oxygen_failure',
        label: 'ECLSS O₂ Loop Breakdown',
        desc: 'Disables primary oxygen recycling and checks backup air reserves.',
      },
      {
        id: 'crew_mission_increase',
        label: 'Crew Rotation Overlap Surge',
        desc: 'Adds extra crew and mission days to stress berths and supplies.',
      },
      {
        id: 'multi_failure',
        label: 'Orbital Cascade (Fire + Hatch + Power)',
        desc: 'Worst-case combined emergency across fire, egress, and power.',
      },
    ];
  }

  if (env === 'moon') {
    return [
      {
        id: 'power_failure',
        label: '14-Day Lunar Night Power Depletion',
        desc: 'Tests 354-hour lunar darkness power switching and batteries.',
      },
      {
        id: 'hull_breach',
        label: 'Lunar Regolith Seal / Airlock Dust Breach',
        desc: 'Seals a breached shell after abrasive lunar dust intrusion.',
      },
      {
        id: 'radiation_storm',
        label: 'Lunar Surface Solar Flare Radiation Alert',
        desc: 'Tests dedicated storm shelter capacity during a solar flare.',
      },
      {
        id: 'evacuation_egress',
        label: 'Airlock / Surface Rover Exit Blockage',
        desc: 'Blocks primary EVA exit and checks alternate escape paths.',
      },
      {
        id: 'module_fire',
        label: 'Surface Module Fire & Seal Isolation',
        desc: 'Seals a burning module while keeping remaining base habitable.',
      },
      {
        id: 'water_failure',
        label: 'Closed-Loop Water Recovery Leak',
        desc: 'Tests potable water survival when recycling drops offline.',
      },
      {
        id: 'crew_mission_increase',
        label: 'Crew Rotation Overlap Surge',
        desc: 'Adds extra crew and mission days to stress berths and supplies.',
      },
      {
        id: 'multi_failure',
        label: 'Lunar Base Multi-System Cascade',
        desc: 'Combines fire isolation, hatch jam, and lunar night power drop.',
      },
    ];
  }

  return [
    {
      id: 'power_failure',
      label: 'Global Martian Dust Storm Solar Drop',
      desc: 'Simulates dust storm solar loss and primary power bus failure.',
    },
    {
      id: 'hull_breach',
      label: 'Perchlorate Dust Intrusion / Airlock Seal Failure',
      desc: 'Seals a breached shell due to toxic Martian dust intrusion.',
    },
    {
      id: 'radiation_storm',
      label: 'Martian GCR & Solar Particle Radiation Event',
      desc: 'Checks storm shelter access during radiation spikes.',
    },
    {
      id: 'oxygen_failure',
      label: 'MOXIE / Sabatier & ECLSS O₂ Breakdown',
      desc: 'Disables primary oxygen generation and checks reserve air.',
    },
    {
      id: 'water_failure',
      label: 'Subsurface Ice / Water Loop Leak',
      desc: 'Tests potable water reserves when recycling goes offline.',
    },
    {
      id: 'evacuation_egress',
      label: 'Dust-Jammed Airlock / Surface Exit Failure',
      desc: 'Blocks an EVA hatch and checks secondary escape paths.',
    },
    {
      id: 'module_fire',
      label: 'Habitat Fire & Bulkhead Isolation',
      desc: 'Seals the affected module and checks surviving crew support.',
    },
    {
      id: 'crew_mission_increase',
      label: 'Crew Rotation Overlap Surge',
      desc: 'Adds extra crew and mission days to stress berths and supplies.',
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
    score,
    activeSimulation,
    executeSimulation,
    executeSimulationMitigation,
    clearSimulation,
    applyRecoveryAsNewVersion,
    selectModule,
    selectZone,
  } = useHabitatStore();

  const envScenarios = getScenariosForEnv(design.mission.environment);
  const [scenario, setScenario] = useState<SimulationScenarioType>(
    () => activeSimulation?.config.scenario ?? envScenarios[0].id
  );
  const [targetModuleId, setTargetModuleId] = useState<string>(
    () => activeSimulation?.config.targetModuleId ?? design.modules[0]?.id ?? ''
  );
  const [targetHatchId, setTargetHatchId] = useState<string>(
    () => activeSimulation?.config.targetHatchId ?? design.hatches[0]?.id ?? ''
  );
  const [extraCrew, setExtraCrew] = useState(() => activeSimulation?.config.extraCrew ?? 2);
  const [extraDays, setExtraDays] = useState(() => activeSimulation?.config.extraDays ?? 90);
  const [showTechnicalDetails, setShowTechnicalDetails] = useState(false);

  const simCacheKey = useMemo(() => {
    if (!activeSimulation) return '';
    return [
      activeSimulation.config.scenario,
      activeSimulation.config.targetModuleId ?? '',
      activeSimulation.config.targetHatchId ?? '',
      activeSimulation.config.extraCrew ?? 0,
      activeSimulation.config.extraDays ?? 0,
      activeSimulation.baselineScore.overallScore,
      activeSimulation.postEventScore.overallScore,
      (activeSimulation.appliedMitigations ?? []).join(','),
      getDesignFeatureFingerprint(activeSimulation.baselineDesign),
    ].join('|');
  }, [activeSimulation]);

  const [simAi, setSimAi] = useState<SimulationAiAssessment | null>(() =>
    simCacheKey ? getCachedSimulationAi(simCacheKey) : null
  );
  const [simAiLoading, setSimAiLoading] = useState(false);
  const [simAiError, setSimAiError] = useState<string | null>(null);
  const simAiSeqRef = useRef(0);

  const selectedScenarioObj =
    envScenarios.find((s) => s.id === scenario) ?? envScenarios[0];

  const resolvedModuleId =
    targetModuleId === '__all__' || design.modules.some((m) => m.id === targetModuleId)
      ? targetModuleId
      : design.modules[0]?.id ?? '';
  const resolvedHatchId = design.hatches.some((h) => h.id === targetHatchId)
    ? targetHatchId
    : design.hatches[0]?.id ?? '';

  const showTargetModule =
    selectedScenarioObj.id === 'module_detachment' ||
    selectedScenarioObj.id === 'module_fire' ||
    selectedScenarioObj.id === 'hull_breach' ||
    selectedScenarioObj.id === 'multi_failure';

  const showTargetHatch =
    selectedScenarioObj.id === 'hatch_failure' ||
    selectedScenarioObj.id === 'evacuation_egress' ||
    selectedScenarioObj.id === 'multi_failure';

  const showCrewInputs = selectedScenarioObj.id === 'crew_mission_increase';

  const handleRun = () => {
    setSimAiError(null);
    executeSimulation({
      scenario: selectedScenarioObj.id,
      targetModuleId: resolvedModuleId,
      targetHatchId: resolvedHatchId,
      extraCrew,
      extraDays,
      cascadeEvents: ['fire', 'hatch_fail', 'power_loss'],
    });
  };

  const simSweep = useMemo(
    () => (activeSimulation ? runSimulationPossibilitySweep(activeSimulation, 2500) : null),
    [activeSimulation]
  );

  const runSimulationAi = useCallback(
    async (signal?: AbortSignal, forceRefresh = false) => {
      if (!activeSimulation || !simSweep || !simCacheKey) {
        setSimAi(null);
        setSimAiLoading(false);
        return;
      }

      if (!forceRefresh) {
        const cached = getCachedSimulationAi(simCacheKey);
        if (cached) {
          setSimAi(cached);
          setSimAiError(null);
          setSimAiLoading(false);
          return;
        }
      }

      const seq = ++simAiSeqRef.current;
      setSimAi(null);
      setSimAiLoading(true);
      setSimAiError(null);
      try {
        const postExitsCount = activeSimulation.postEventDesign.hatches.filter((h) => {
          if (h.kind !== 'external_exit' || h.status === 'failed' || h.status === 'blocked')
            return false;
          const m = activeSimulation.postEventDesign.modules.find((mod) => mod.id === h.moduleId);
          return Boolean(m && !m.damaged && !m.isolated);
        }).length;

        const resp = await fetch('/api/simulation-ai', {
          method: 'POST',
          signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            scenarioTitle: activeSimulation.scenarioTitle,
            environment: activeSimulation.postEventDesign.mission.environment,
            crewSize: activeSimulation.postEventDesign.mission.crewSize,
            scoreBefore: activeSimulation.baselineScore.overallScore,
            scoreAfter: activeSimulation.postEventScore.overallScore,
            intactModules: activeSimulation.postEventDesign.modules
              .filter((m) => !m.damaged && !m.isolated)
              .map((m) => m.name),
            lostModules: activeSimulation.lostModules,
            lostZones: activeSimulation.lostZones.map((z) => z.name),
            sleepAvailable: activeSimulation.postEventScore.sleepAvailable,
            sleepRequired: activeSimulation.postEventScore.sleepRequired,
            openExits: postExitsCount,
            criticalConsequences: activeSimulation.criticalConsequences.slice(0, 4),
            mitigationTitles: activeSimulation.mitigationActions
              .filter((a) => !a.applied)
              .map((a) => a.title),
            appliedMitigations: activeSimulation.appliedMitigations ?? [],
            physicsSweep: {
              crewSurvivalPct: simSweep.crewSurvivalPct,
              medianSafeWindowLabel: simSweep.medianSafeWindowLabel,
              worstCaseSafeWindowHours: simSweep.worstCaseSafeWindowHours,
              dominantBottleneck: simSweep.dominantBottleneck,
              physicalMetrics: simSweep.physicalMetrics,
            },
          }),
        });
        const data = (await resp.json()) as {
          mode?: string;
          analysis?: SimulationAiAssessment;
          error?: string;
        };
        if (seq !== simAiSeqRef.current || signal?.aborted) return;
        if (data.mode === 'ai' && data.analysis) {
          setCachedSimulationAi(simCacheKey, data.analysis);
          setSimAi(data.analysis);
        } else {
          setSimAi(null);
          if (data.error) setSimAiError(data.error);
        }
      } catch (err) {
        if (signal?.aborted || (err instanceof Error && err.name === 'AbortError')) return;
        if (seq !== simAiSeqRef.current) return;
        setSimAi(null);
        setSimAiError('Could not reach simulation AI server.');
      } finally {
        if (seq === simAiSeqRef.current && !signal?.aborted) {
          setSimAiLoading(false);
        }
      }
    },
    [activeSimulation, simSweep, simCacheKey]
  );

  useEffect(() => {
    if (!activeSimulation) {
      setSimAi(null);
      setSimAiLoading(false);
      return;
    }
    const controller = new AbortController();
    runSimulationAi(controller.signal, false);
    return () => controller.abort();
  }, [activeSimulation, runSimulationAi]);

  const activeGraph = activeSimulation
    ? activeSimulation.postEventScore.dependencyGraph
    : undefined;

  return (
    <section className="flex flex-col gap-8 rounded-xl border border-hf-border bg-hf-panel p-6 sm:p-8">
      {/* Clean Header & Simple Control Bar */}
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-hf-text">
            Failure Simulator
          </h2>

          {activeSimulation && (
            <button
              type="button"
              onClick={clearSimulation}
              className="inline-flex h-12 items-center gap-2 rounded-lg border border-hf-border bg-hf-workspace px-5 text-base font-semibold text-hf-text hover:border-hf-warning hover:text-hf-warning transition-colors whitespace-nowrap"
            >
              <RotateCcw className="h-5 w-5" />
              <span>Reset Baseline</span>
            </button>
          )}
        </div>

        {/* Scenario Controls */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-end">
          <div
            className={
              showTargetModule || showTargetHatch || showCrewInputs
                ? 'lg:col-span-5'
                : 'lg:col-span-9'
            }
          >
            <label
              htmlFor="sim-scenario-select"
              className="mb-2 block text-lg font-semibold text-hf-text"
            >
              Scenario
            </label>
            <select
              id="sim-scenario-select"
              value={selectedScenarioObj.id}
              onChange={(e) => setScenario(e.target.value as SimulationScenarioType)}
              className="h-13 w-full rounded-lg border border-hf-border bg-hf-workspace px-4 text-lg font-medium text-hf-text focus:border-hf-primary focus:outline-none"
            >
              {envScenarios.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>

          {showTargetModule && (
            <div className={showTargetHatch ? 'lg:col-span-2' : 'lg:col-span-4'}>
              <label
                htmlFor="sim-module-select"
                className="mb-2 block text-lg font-semibold text-hf-text"
              >
                Target Module
              </label>
              <select
                id="sim-module-select"
                value={resolvedModuleId}
                onChange={(e) => setTargetModuleId(e.target.value)}
                className="h-13 w-full rounded-lg border border-hf-border bg-hf-workspace px-4 text-lg font-medium text-hf-text focus:border-hf-primary focus:outline-none"
              >
                <option value="__all__">All Modules</option>
                {design.modules.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {showTargetHatch && (
            <div className={showTargetModule ? 'lg:col-span-2' : 'lg:col-span-4'}>
              <label
                htmlFor="sim-hatch-select"
                className="mb-2 block text-lg font-semibold text-hf-text"
              >
                Target Hatch
              </label>
              <select
                id="sim-hatch-select"
                value={resolvedHatchId}
                onChange={(e) => setTargetHatchId(e.target.value)}
                className="h-13 w-full rounded-lg border border-hf-border bg-hf-workspace px-4 text-lg font-medium text-hf-text focus:border-hf-primary focus:outline-none"
              >
                {design.hatches.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {showCrewInputs && (
            <div className="grid grid-cols-2 gap-3 lg:col-span-4">
              <div>
                <label
                  htmlFor="sim-extra-crew"
                  className="mb-2 block text-lg font-semibold text-hf-text"
                >
                  + Crew
                </label>
                <input
                  id="sim-extra-crew"
                  type="number"
                  min={1}
                  max={12}
                  value={extraCrew}
                  onChange={(e) => setExtraCrew(Number(e.target.value) || 1)}
                  className="h-13 w-full rounded-lg border border-hf-border bg-hf-workspace px-4 font-mono text-lg font-semibold text-hf-text focus:border-hf-primary focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="sim-extra-days"
                  className="mb-2 block text-lg font-semibold text-hf-text"
                >
                  + Days
                </label>
                <input
                  id="sim-extra-days"
                  type="number"
                  min={10}
                  max={500}
                  value={extraDays}
                  onChange={(e) => setExtraDays(Number(e.target.value) || 30)}
                  className="h-13 w-full rounded-lg border border-hf-border bg-hf-workspace px-4 font-mono text-lg font-semibold text-hf-text focus:border-hf-primary focus:outline-none"
                />
              </div>
            </div>
          )}

          <div className="lg:col-span-3">
            <button
              type="button"
              onClick={handleRun}
              className="flex h-13 w-full items-center justify-center gap-2.5 rounded-lg bg-hf-primary px-6 text-lg font-bold text-hf-on-accent hover:bg-hf-primary-hover transition-colors whitespace-nowrap"
            >
              <Play className="h-5 w-5 fill-current" />
              <span>Run Simulation</span>
            </button>
          </div>
        </div>

        <p className="text-lg text-hf-muted leading-relaxed">
          {selectedScenarioObj.desc}
        </p>
      </div>

      {/* Clean Ready State Before First Run */}
      {!activeSimulation && (
        <div className="flex flex-col justify-between gap-6 border-t border-hf-border pt-7 sm:flex-row sm:items-center">
          <div className="space-y-2">
            <div className="text-lg font-semibold text-hf-muted">Current Baseline</div>
            <div className="flex items-baseline gap-4">
              <span className="font-mono text-6xl font-extrabold text-hf-success tabular-nums">
                {score.overallScore}%
              </span>
              <span className="text-2xl font-bold text-hf-text">
                {score.status}
              </span>
            </div>
            <p className="text-lg text-hf-muted">
              {design.modules.length} module{design.modules.length === 1 ? '' : 's'} · {score.sleepAvailable} sleep berths · {design.mission.crewSize} crew
            </p>
          </div>

          <p className="max-w-lg text-lg text-hf-muted leading-relaxed">
            Choose a scenario above and click <span className="font-bold text-hf-text">Run Simulation</span> to preview score impact, life-support survival, and emergency actions.
          </p>
        </div>
      )}

      {/* Results Area */}
      {activeSimulation && simAiLoading && (
        <div className="border-t border-hf-border pt-7">
          <AiLoadingBar
            variant="simulate"
            title={`Simulating "${activeSimulation.scenarioTitle}"...`}
          />
        </div>
      )}

      {activeSimulation && !simAiLoading && (() => {
        const baseExits = activeSimulation.baselineDesign.hatches.filter((h) => {
          if (h.kind !== 'external_exit' || h.status === 'failed' || h.status === 'blocked') return false;
          const m = activeSimulation.baselineDesign.modules.find((mod) => mod.id === h.moduleId);
          return Boolean(m && !m.damaged && !m.isolated);
        }).length;
        const postExits = activeSimulation.postEventDesign.hatches.filter((h) => {
          if (h.kind !== 'external_exit' || h.status === 'failed' || h.status === 'blocked') return false;
          const m = activeSimulation.postEventDesign.modules.find((mod) => mod.id === h.moduleId);
          return Boolean(m && !m.damaged && !m.isolated);
        }).length;

        const scoreBefore = activeSimulation.baselineScore.overallScore;
        const scoreAfter = activeSimulation.postEventScore.overallScore;
        const scoreDelta = scoreAfter - scoreBefore;
        const scoreDropped = scoreDelta < 0;
        const intactModulesCount = activeSimulation.postEventDesign.modules.filter(
          (m) => !m.damaged && !m.isolated
        ).length;
        const totalBaselineModules = activeSimulation.baselineDesign.modules.length;
        const sleepShort =
          activeSimulation.postEventScore.sleepRequired -
          activeSimulation.postEventScore.sleepAvailable;
        const sleepLost = Math.max(
          0,
          activeSimulation.baselineScore.sleepAvailable -
            activeSimulation.postEventScore.sleepAvailable
        );
        const exitsLost = Math.max(0, baseExits - postExits);

        const isCriticalOrDropped = scoreDropped || scoreAfter < 55;
        const isCaution = !isCriticalOrDropped && scoreAfter < 78;

        const scoreTextClass = isCriticalOrDropped
          ? 'text-hf-danger'
          : isCaution
          ? 'text-hf-warning'
          : 'text-hf-success';

        const barFillClass = isCriticalOrDropped
          ? 'bg-hf-danger'
          : isCaution
          ? 'bg-hf-warning'
          : 'bg-hf-success';

        const outcomeCardClass = isCriticalOrDropped
          ? 'border-hf-danger/55 bg-hf-danger/8'
          : isCaution
          ? 'border-hf-warning/55 bg-hf-warning/8'
          : 'border-hf-success/45 bg-hf-success/8';

        const deltaChipClass = scoreDropped
          ? 'border-hf-danger/50 bg-hf-danger/15 text-hf-danger'
          : scoreDelta > 0
          ? 'border-hf-success/50 bg-hf-success/15 text-hf-success'
          : 'border-hf-border bg-hf-workspace text-hf-text';

        const sleepBad = sleepShort > 0 || sleepLost > 0;
        const exitsBad = postExits === 0 || exitsLost > 0;
        const hullsBad = intactModulesCount < totalBaselineModules;

        const activeSimAi =
          simAi ?? (!simAiLoading && simCacheKey ? getCachedSimulationAi(simCacheKey) : null);

        const headlineSummary =
          activeSimAi?.survivalVerdict ??
          (activeSimulation.lostModules.length === totalBaselineModules && intactModulesCount === 0
            ? `All ${totalBaselineModules} modules lost — evacuate immediately.`
            : activeSimulation.lostModules.length > 0
            ? `${activeSimulation.lostModules.length} module offline (${activeSimulation.lostZones.length} rooms lost). ${
                sleepShort > 0 ? `${sleepShort} crew short on beds.` : 'Remaining beds cover crew.'
              }`
            : activeSimulation.criticalConsequences.length > 0
            ? activeSimulation.criticalConsequences[0]
            : scoreDropped
            ? `Habitat rating dropped by ${Math.abs(scoreDelta)}% under stress.`
            : 'All modules stayed pressurized and safe.');

        const rawTimeline = activeSimAi?.physicalTimeline ?? [
          simSweep ? `Main bottleneck: ${simSweep.dominantBottleneck}` : 'Emergency stress applied to habitat systems.',
          simSweep
            ? `Air stays safe ~${simSweep.physicalMetrics.co2SafeHours} hrs; cabin heat holds ~${simSweep.physicalMetrics.thermalHoldHours} hrs.`
            : 'Life support carries cabin air and temperature reserves.',
          simSweep
            ? `Best action window is ${simSweep.medianSafeWindowLabel} (worst case ${simSweep.worstCaseSafeWindowHours} hrs).`
            : 'Apply an emergency action to stabilize the crew.',
        ];
        const cleanTimeline = rawTimeline.map((line) =>
          line.replace(/^step\s*\d+\s*[:.\-–]\s*/i, '').trim()
        );

        const survivalDanger =
          simSweep ? simSweep.crewSurvivalPct < 85 || (scoreDropped && simSweep.crewSurvivalPct < 95) : false;
        const survivalWarn = simSweep ? !survivalDanger && simSweep.crewSurvivalPct < 95 : false;
        const survivalTone = survivalDanger
          ? 'text-hf-danger'
          : survivalWarn
          ? 'text-hf-warning'
          : 'text-hf-success';

        const windowDanger = simSweep ? simSweep.medianSafeWindowHours < 24 : false;
        const windowWarn = simSweep ? !windowDanger && simSweep.medianSafeWindowHours < 72 : false;
        const windowTone = windowDanger
          ? 'text-hf-danger'
          : windowWarn
          ? 'text-hf-warning'
          : 'text-hf-success';

        const co2Danger = simSweep ? simSweep.physicalMetrics.co2SafeHours < 12 : false;
        const co2Warn = simSweep ? !co2Danger && simSweep.physicalMetrics.co2SafeHours < 36 : false;
        const co2Tone = co2Danger
          ? 'text-hf-danger'
          : co2Warn
          ? 'text-hf-warning'
          : 'text-hf-text';

        const isRadScenario = activeSimulation.config.scenario === 'radiation_storm';
        const pressRadDanger = simSweep
          ? isRadScenario
            ? simSweep.physicalMetrics.radiationDoseMsv > 100
            : simSweep.physicalMetrics.pressureHoldMinutes < 60
          : false;
        const pressRadTone = pressRadDanger ? 'text-hf-danger' : 'text-hf-text';

        return (
          <div className="space-y-8 border-t border-hf-border pt-7">
            {/* 1. Previous Restored Outcome Banner + 5 KPI Stat Cards */}
            <div className="space-y-4">
              <div className={`rounded-xl border p-6 sm:p-7 ${outcomeCardClass}`}>
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-3 flex-1 min-w-[260px]">
                    <div className="flex flex-wrap items-center gap-3.5">
                      <span className="font-mono text-2xl sm:text-3xl font-bold text-hf-muted tabular-nums">
                        {scoreBefore}%
                      </span>
                      <ArrowRight className="h-6 w-6 text-hf-muted" />
                      <span className={`font-mono text-5xl sm:text-6xl font-extrabold tracking-tight tabular-nums ${scoreTextClass}`}>
                        {scoreAfter}%
                      </span>
                      <span
                        className={`rounded-lg border px-3.5 py-1.5 text-lg sm:text-xl font-bold tabular-nums ${deltaChipClass}`}
                      >
                        {scoreDelta < 0
                          ? `${scoreDelta}% Drop`
                          : scoreDelta > 0
                          ? `+${scoreDelta}% · ${activeSimulation.postEventScore.status}`
                          : activeSimulation.postEventScore.status}
                      </span>
                    </div>

                    {/* Health Progress Bar */}
                    <div className="relative h-3 max-w-2xl overflow-hidden rounded-full bg-hf-workspace border border-hf-border">
                      <div
                        className="absolute inset-y-0 left-0 bg-hf-muted/25 transition-all duration-300"
                        style={{ width: `${Math.max(0, Math.min(100, scoreBefore))}%` }}
                      />
                      <div
                        className={`relative h-full rounded-full transition-all duration-300 ${barFillClass}`}
                        style={{ width: `${Math.max(0, Math.min(100, scoreAfter))}%` }}
                      />
                    </div>

                    <h3 className="font-display text-2xl sm:text-3xl font-bold text-hf-text leading-snug max-w-3xl">
                      {headlineSummary}
                    </h3>
                  </div>

                  <button
                    type="button"
                    disabled={simAiLoading}
                    onClick={() => runSimulationAi(undefined, true)}
                    className="inline-flex h-11 items-center gap-2 rounded-lg border border-hf-primary/50 bg-hf-workspace px-4 text-base font-semibold text-hf-primary hover:bg-hf-primary hover:text-hf-on-accent disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
                  >
                    {simAiLoading ? (
                      <Loader2 className="h-5 w-5 animate-spin" />
                    ) : (
                      <RefreshCw className="h-5 w-5" />
                    )}
                    <span>Re-Check AI</span>
                  </button>
                </div>
              </div>

              {/* 5 Restored KPI Cards: Sleep Beds, Open Exits, Intact Hulls, Survival Odds, Action Window */}
              <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-5">
                <div
                  className={`rounded-xl border p-4 sm:p-5 ${
                    sleepBad
                      ? 'border-hf-danger/50 bg-hf-danger/8'
                      : 'border-hf-border bg-hf-workspace'
                  }`}
                >
                  <div className="text-base font-semibold text-hf-muted">Sleep Beds</div>
                  <div
                    className={`mt-1.5 font-mono text-3xl font-extrabold tabular-nums ${
                      sleepBad ? 'text-hf-danger' : 'text-hf-success'
                    }`}
                  >
                    {activeSimulation.postEventScore.sleepAvailable}/{activeSimulation.postEventScore.sleepRequired}
                  </div>
                  <div
                    className={`mt-1 text-base font-semibold ${
                      sleepBad ? 'text-hf-danger' : 'text-hf-success'
                    }`}
                  >
                    {sleepShort > 0
                      ? `${sleepShort} short`
                      : sleepLost > 0
                      ? `${sleepLost} lost`
                      : 'OK for crew'}
                  </div>
                </div>

                <div
                  className={`rounded-xl border p-4 sm:p-5 ${
                    exitsBad
                      ? 'border-hf-danger/50 bg-hf-danger/8'
                      : 'border-hf-border bg-hf-workspace'
                  }`}
                >
                  <div className="text-base font-semibold text-hf-muted">Open Exits</div>
                  <div
                    className={`mt-1.5 font-mono text-3xl font-extrabold tabular-nums ${
                      exitsBad ? 'text-hf-danger' : 'text-hf-success'
                    }`}
                  >
                    {postExits}
                  </div>
                  <div
                    className={`mt-1 text-base font-semibold ${
                      exitsBad ? 'text-hf-danger' : 'text-hf-success'
                    }`}
                  >
                    {postExits === 0 ? 'Blocked' : exitsLost > 0 ? `-${exitsLost} lost` : 'Clear'}
                  </div>
                </div>

                <div
                  className={`rounded-xl border p-4 sm:p-5 ${
                    hullsBad
                      ? 'border-hf-danger/50 bg-hf-danger/8'
                      : 'border-hf-border bg-hf-workspace'
                  }`}
                >
                  <div className="text-base font-semibold text-hf-muted">Intact Hulls</div>
                  <div
                    className={`mt-1.5 font-mono text-3xl font-extrabold tabular-nums ${
                      hullsBad ? 'text-hf-danger' : 'text-hf-success'
                    }`}
                  >
                    {intactModulesCount}/{totalBaselineModules}
                  </div>
                  <div
                    className={`mt-1 text-base font-semibold ${
                      hullsBad ? 'text-hf-danger' : 'text-hf-success'
                    }`}
                  >
                    {hullsBad
                      ? `${totalBaselineModules - intactModulesCount} offline`
                      : 'All pressurized'}
                  </div>
                </div>

                {simSweep && (
                  <>
                    <div
                      className={`rounded-xl border p-4 sm:p-5 ${
                        survivalDanger
                          ? 'border-hf-danger/50 bg-hf-danger/8'
                          : survivalWarn
                          ? 'border-hf-warning/50 bg-hf-warning/8'
                          : 'border-hf-border bg-hf-workspace'
                      }`}
                    >
                      <div className="text-base font-semibold text-hf-muted">Survival Odds</div>
                      <div className={`mt-1.5 font-mono text-3xl font-extrabold tabular-nums ${survivalTone}`}>
                        {simSweep.crewSurvivalPct}%
                      </div>
                      <div className="mt-1 text-base font-medium text-hf-muted">
                        2,500 trials
                      </div>
                    </div>

                    <div
                      className={`rounded-xl border p-4 sm:p-5 ${
                        windowDanger
                          ? 'border-hf-danger/50 bg-hf-danger/8'
                          : windowWarn
                          ? 'border-hf-warning/50 bg-hf-warning/8'
                          : 'border-hf-border bg-hf-workspace'
                      }`}
                    >
                      <div className="text-base font-semibold text-hf-muted">Action Window</div>
                      <div className={`mt-1.5 font-mono text-3xl font-extrabold tabular-nums ${windowTone}`}>
                        {simSweep.medianSafeWindowLabel}
                      </div>
                      <div className="mt-1 text-base font-medium text-hf-muted">
                        Min {simSweep.worstCaseSafeWindowHours} hrs
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* 2. Organic Split Flow: Connected Step-by-Step Timeline + Priority Action */}
            <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
              {/* Left: Connected Vertical Timeline */}
              <div className="lg:col-span-7 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="font-display text-2xl sm:text-3xl font-bold text-hf-text">
                    What Happens Step by Step
                  </h4>
                  {simSweep && (
                    <span className="text-sm font-semibold text-hf-primary">
                      {simSweep.trialsEvaluated.toLocaleString()} physical tests + AI
                    </span>
                  )}
                </div>

                <ol className="relative ml-4 border-l-2 border-hf-border pl-7 space-y-6">
                  {cleanTimeline.slice(0, 3).map((step, i) => (
                    <li key={i} className="relative">
                      <span
                        className={`absolute -left-[43px] top-0.5 flex h-8 w-8 items-center justify-center rounded-full border-2 font-mono text-base font-bold bg-hf-panel ${
                          isCriticalOrDropped
                            ? 'border-hf-danger text-hf-danger'
                            : 'border-hf-primary text-hf-primary'
                        }`}
                      >
                        {i + 1}
                      </span>
                      <p className="text-lg sm:text-xl font-medium text-hf-text leading-relaxed">
                        {step}
                      </p>
                    </li>
                  ))}
                </ol>

                {simSweep && (
                  <div className="flex flex-wrap items-center gap-6 border-t border-hf-border/70 pt-4 text-base font-semibold text-hf-muted">
                    <span>
                      Air / CO₂ Limit:{' '}
                      <strong className={`font-mono text-lg ${co2Tone}`}>
                        {simSweep.physicalMetrics.co2SafeHours} hrs
                      </strong>
                    </span>
                    <span>
                      {isRadScenario ? 'Radiation Dose:' : 'Leak Hold Time:'}{' '}
                      <strong className={`font-mono text-lg ${pressRadTone}`}>
                        {isRadScenario
                          ? `${simSweep.physicalMetrics.radiationDoseMsv} mSv`
                          : `${simSweep.physicalMetrics.pressureHoldMinutes} min`}
                      </strong>
                    </span>
                  </div>
                )}
              </div>

              {/* Right: Do This First + Prevention Note */}
              <div className="lg:col-span-5 space-y-5">
                <div className="rounded-xl border border-hf-success/45 bg-hf-success/8 p-5 space-y-2">
                  <div className="text-xl font-bold text-hf-success">
                    Do This First
                  </div>
                  <p className="text-lg sm:text-xl font-semibold text-hf-text leading-relaxed">
                    {activeSimAi?.bestActionAdvice ??
                      (activeSimulation.mitigationActions.some((a) => !a.applied)
                        ? `Apply "${activeSimulation.mitigationActions.find((a) => !a.applied)?.title}" below to stabilize the habitat.`
                        : 'Emergency fixes applied. Save the upgraded design below if you want to keep these improvements.')}
                  </p>
                </div>

                <div className="rounded-xl border border-hf-border bg-hf-workspace p-5 space-y-2">
                  <div className="text-lg font-bold text-hf-muted">
                    How to Prevent Next Time
                  </div>
                  <p className="text-lg text-hf-text/90 leading-relaxed">
                    {activeSimAi?.longTermFix ??
                      'Spread vital rooms and backup exits across separate modules so one failure never stops everything.'}
                  </p>
                  {simAiError && (
                    <p className="pt-1 text-base text-hf-subtle">
                      {simAiError} Showing built-in 2,500-run physics forecast.
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* 3. Emergency Actions (Open Interactive Strips) */}
            {activeSimulation.mitigationActions && activeSimulation.mitigationActions.length > 0 && (
              <div className="border-t border-hf-border pt-7 space-y-5">
                <div className="flex items-center gap-3">
                  <Zap className="h-7 w-7 text-hf-warning" />
                  <h3 className="font-display text-2xl sm:text-3xl font-bold text-hf-text">
                    Emergency Actions
                  </h3>
                </div>

                <div className="divide-y divide-hf-border rounded-xl bg-hf-workspace/70 px-5 sm:px-6">
                  {activeSimulation.mitigationActions.map((act) => (
                    <div
                      key={act.id}
                      className="flex flex-col justify-between gap-4 py-5 sm:flex-row sm:items-center"
                    >
                      <div className="space-y-1.5 max-w-3xl">
                        <div className="font-display text-xl sm:text-2xl font-bold text-hf-text leading-snug">
                          {act.title}
                        </div>
                        <p className="text-lg text-hf-muted leading-relaxed">
                          {act.impactSummary}
                        </p>
                      </div>

                      <div className="shrink-0">
                        {act.applied ? (
                          <span className="inline-flex h-12 items-center gap-2 text-lg font-bold text-hf-success">
                            <CheckCircle2 className="h-6 w-6" />
                            <span>Applied</span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => executeSimulationMitigation(act.id)}
                            className="inline-flex h-12 items-center gap-2.5 rounded-lg bg-hf-primary px-6 text-lg font-bold text-hf-on-accent hover:bg-hf-primary-hover transition-colors whitespace-nowrap"
                          >
                            <ShieldCheck className="h-5 w-5" />
                            <span>Apply Fix</span>
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 4. Permanent Upgrade Callout */}
            {activeSimulation.recoveryOptions.length > 0 && (
              <div className="border-t border-hf-border pt-7 space-y-4">
                <div className="flex items-center gap-3">
                  <Sparkles className="h-7 w-7 text-hf-primary" />
                  <h3 className="font-display text-2xl sm:text-3xl font-bold text-hf-text">
                    Recommended Design Upgrade
                  </h3>
                </div>

                <div className="space-y-4">
                  {activeSimulation.recoveryOptions.map((rec) => (
                    <div
                      key={rec.id}
                      className="flex flex-col justify-between gap-5 rounded-xl border border-hf-primary/45 bg-hf-primary/8 p-6 sm:flex-row sm:items-center"
                    >
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-3.5">
                          <span className="font-display text-xl sm:text-2xl font-bold text-hf-text">
                            {rec.title}
                          </span>
                          <span className="font-mono text-2xl font-extrabold text-hf-success tabular-nums">
                            {rec.recoveredScore.overallScore}%
                          </span>
                        </div>
                        <p className="text-lg text-hf-muted leading-relaxed">{rec.description}</p>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          applyRecoveryAsNewVersion(rec.recoveredDesign, rec.recoveredDesign.name)
                        }
                        className="inline-flex h-12 shrink-0 items-center gap-2.5 rounded-lg bg-hf-primary px-6 text-lg font-bold text-hf-on-accent hover:bg-hf-primary-hover transition-colors whitespace-nowrap"
                      >
                        <Save className="h-5 w-5" />
                        <span>Save Upgraded Design</span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 5. Collapsible Detailed Breakdown */}
            <div className="border-t border-hf-border pt-6">
              <button
                type="button"
                onClick={() => setShowTechnicalDetails((v) => !v)}
                className="inline-flex h-12 items-center gap-2.5 rounded-lg border border-hf-border bg-hf-workspace px-5 text-lg font-semibold text-hf-text hover:border-hf-primary transition-colors"
              >
                {showTechnicalDetails ? (
                  <ChevronUp className="h-5 w-5 text-hf-primary" />
                ) : (
                  <ChevronDown className="h-5 w-5 text-hf-primary" />
                )}
                <span>
                  {showTechnicalDetails
                    ? 'Hide Detailed Breakdown & System Map'
                    : 'View Detailed Breakdown & System Map'}
                </span>
              </button>

              {showTechnicalDetails && (
                <div className="mt-5 space-y-6 rounded-xl bg-hf-workspace p-6 sm:p-7">
                  <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                    <div className="space-y-3">
                      <h4 className="text-xl font-bold text-hf-text">Impacts</h4>
                      {activeSimulation.criticalConsequences.length === 0 ? (
                        <p className="text-lg text-hf-success">
                          No critical sleep or exit failures detected.
                        </p>
                      ) : (
                        <div className="space-y-2.5">
                          {activeSimulation.criticalConsequences.map((c, idx) => (
                            <div
                              key={idx}
                              className="flex items-start gap-2.5 text-lg text-hf-danger leading-relaxed"
                            >
                              <ShieldAlert className="mt-1 h-5 w-5 shrink-0" />
                              <span>{c}</span>
                            </div>
                          ))}
                        </div>
                      )}

                      {activeSimulation.uncalculableMetrics.map((u, idx) => (
                        <div
                          key={idx}
                          className="flex items-start gap-2.5 text-lg text-hf-warning leading-relaxed"
                        >
                          <AlertTriangle className="mt-1 h-5 w-5 shrink-0" />
                          <span>{u}</span>
                        </div>
                      ))}
                    </div>

                    <div className="space-y-3">
                      <h4 className="text-xl font-bold text-hf-text">
                        Surviving Backups &amp; Notes
                      </h4>
                      <div className="space-y-2">
                        {activeSimulation.remainingBackups.map((b, idx) => (
                          <div key={idx} className="text-lg text-hf-muted leading-relaxed">
                            {b}
                          </div>
                        ))}
                      </div>
                      {activeSimulation.qualitativeNotes.length > 0 && (
                        <div className="border-t border-hf-border pt-3.5 space-y-2">
                          {activeSimulation.qualitativeNotes.map((q, idx) => (
                            <p key={idx} className="text-lg text-hf-muted leading-relaxed">
                              {q}
                            </p>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {activeGraph && (
                    <div className="border-t border-hf-border pt-5 space-y-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 text-xl font-bold text-hf-text">
                          <GitBranch className="h-5 w-5 text-hf-primary" />
                          <span>System Health Map</span>
                        </div>
                        <div className="flex items-center gap-3 text-lg text-hf-muted">
                          <span className="text-hf-success font-semibold">Healthy</span>
                          <span aria-hidden="true">·</span>
                          <span className="text-hf-warning font-semibold">Degraded</span>
                          <span aria-hidden="true">·</span>
                          <span className="text-hf-danger font-semibold">Failed</span>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2.5">
                        {activeGraph.nodes.map((node) => {
                          const tone =
                            node.status === 'failed'
                              ? 'border-hf-danger/60 bg-hf-danger/10 text-hf-danger'
                              : node.status === 'degraded'
                              ? 'border-hf-warning/60 bg-hf-warning/10 text-hf-warning'
                              : 'border-hf-success/50 bg-hf-success/10 text-hf-success';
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
                              className={`rounded-lg border px-4 py-2.5 text-base hover:opacity-85 transition-opacity ${tone}`}
                            >
                              <span className="font-bold text-hf-text">{node.label}</span>
                              {node.isSinglePointOfFailure && (
                                <span className="ml-2 text-base font-bold text-hf-warning">
                                  (SPOF)
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        );
      })()}
    </section>
  );
};
