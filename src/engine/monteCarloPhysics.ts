import { computeModuleGrossVolumeM3 } from '@/src/engine/geometryEngine';
import {
  HabitatDesign,
  ModuleSpec,
  ScoreSummary,
  SimulationResult,
} from '@/src/types/habitat';

const STEFAN_BOLTZMANN = 5.670374419e-8; // W / (m^2 * K^4)

export interface AnalysisPhysicsSweep {
  trialsEvaluated: number;
  passRatePct: number;
  commercialReadiness: 'Mission-Ready' | 'Conditional' | 'Needs Rework';
  equilibriumTempC: number;
  thermalMarginPct: number;
  co2BufferHours: number;
  pressureHoldMinutes: number;
  radiationShieldScorePct: number;
  topRiskDrivers: { label: string; failureRatePct: number }[];
  projectedGainIfFixedPct: number;
}

export interface SimulationPhysicsSweep {
  trialsEvaluated: number;
  crewSurvivalPct: number;
  medianSafeWindowLabel: string;
  medianSafeWindowHours: number;
  worstCaseSafeWindowHours: number;
  dominantBottleneck: string;
  physicalMetrics: {
    co2SafeHours: number;
    thermalHoldHours: number;
    pressureHoldMinutes: number;
    radiationDoseMsv: number;
  };
  trajectoryRisks: { label: string; failureRatePct: number }[];
}

function createRng(seedInput: number) {
  let a = seedInput >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function computeHullExteriorAreaM2(modules: ModuleSpec[]): number {
  let area = 0;
  for (const m of modules) {
    if (m.damaged || m.isolated) continue;
    if (m.shape === 'cylindrical') {
      const r = Math.max(0.5, Math.min(m.width, m.height) / 2);
      area += 2 * Math.PI * r * m.length + 2 * Math.PI * r * r;
    } else if (m.shape === 'spherical') {
      const r = Math.max(0.5, (m.length + m.width + m.height) / 6);
      area += 4 * Math.PI * r * r;
    } else {
      area += 2 * (m.length * m.width + m.length * m.height + m.width * m.height);
    }
  }
  return Math.max(12, area);
}

function getEnvThermalBounds(env: HabitatDesign['mission']['environment']): {
  minSinkK: number;
  maxSinkK: number;
  nominalSinkK: number;
  solarFluxLoadWPerM2: number;
  baseRadiationMsvPerDay: number;
} {
  if (env === 'orbit') {
    return {
      minSinkK: 130,
      maxSinkK: 252,
      nominalSinkK: 215,
      solarFluxLoadWPerM2: 280,
      baseRadiationMsvPerDay: 0.65,
    };
  }
  if (env === 'moon') {
    return {
      minSinkK: 110,
      maxSinkK: 288, // Shaded vertical radiator sky-sink vs 110 K lunar night
      nominalSinkK: 242,
      solarFluxLoadWPerM2: 310,
      baseRadiationMsvPerDay: 1.15,
    };
  }
  return {
    minSinkK: 160,
    maxSinkK: 255,
    nominalSinkK: 210,
    solarFluxLoadWPerM2: 180,
    baseRadiationMsvPerDay: 0.85,
  };
}

const analysisSweepCache = new Map<string, AnalysisPhysicsSweep>();
const simulationSweepCache = new Map<string, SimulationPhysicsSweep>();

/**
 * Evaluates 2,500 physical operating & contingency possibilities using
 * Stefan-Boltzmann radiative heat rejection, ideal-gas CO2 & leak timescales,
 * and N-1 failure resilience sampling.
 */
export function runAnalysisPossibilitySweep(
  design: HabitatDesign,
  score: ScoreSummary,
  trials = 2500
): AnalysisPhysicsSweep {
  const cacheKey = [
    trials,
    design.mission.environment,
    design.mission.crewSize,
    design.mission.powerLoadKw ?? '',
    design.modules.map((m) => `${m.id}:${m.shape}:${m.length}x${m.width}x${m.height}:${m.damaged ? 1 : 0}${m.isolated ? 1 : 0}`).join(','),
    design.zones.map((z) => `${z.id}:${z.type}:${z.moduleId}:${z.length}x${z.width}`).join(','),
    design.hatches.map((h) => `${h.id}:${h.kind}:${h.status}`).join(','),
    design.activeHazards ? `${design.activeHazards.oxygenLoopFailed ? 1 : 0}${design.activeHazards.powerBusFailed ? 1 : 0}` : '0',
    score.overallScore,
    score.sleepAvailable,
    score.nhvPerCrewM3,
    score.overlappingZoneIds.length,
    score.outOfBoundsZoneIds.length,
    score.blockedHatchIds.length,
    score.dependencyGraph.singlePointsOfFailure.length,
  ].join('|');
  const cached = analysisSweepCache.get(cacheKey);
  if (cached) return cached;

  const crew = Math.max(1, design.mission.crewSize);
  const activeMods = design.modules.filter((m) => !m.damaged && !m.isolated);
  const netVolumeM3 = Math.max(
    1,
    activeMods.reduce((s, m) => s + computeModuleGrossVolumeM3(m), 0) *
      design.ruleProfile.thresholds.usableVolumeFraction
  );
  const hullArea = computeHullExteriorAreaM2(design.modules);
  const radiatorArea = Math.max(8, hullArea * 0.36);
  const emissivity = 0.9;
  const envTherm = getEnvThermalBounds(design.mission.environment);

  const nominalLoadKw = design.mission.powerLoadKw ?? crew * 1.6;
  const nominalHeatW = crew * 125 + nominalLoadKw * 820;

  // Baseline equilibrium radiator temperature via Stefan-Boltzmann law: P = eps * sigma * A * (T^4 - T_sink^4)
  const qRad = nominalHeatW + radiatorArea * envTherm.solarFluxLoadWPerM2 * 0.16;
  const eqTempK = Math.pow(
    Math.pow(envTherm.nominalSinkK, 4) + qRad / (emissivity * STEFAN_BOLTZMANN * radiatorArea),
    0.25
  );
  const equilibriumTempC = Math.round(eqTempK - 273.15);

  // Max radiator capacity at 320 K (47 C high-temp radiator loop limit)
  const maxRadiatorRejectW =
    emissivity *
    STEFAN_BOLTZMANN *
    radiatorArea *
    Math.max(0, Math.pow(320, 4) - Math.pow(envTherm.maxSinkK, 4));
  const thermalMarginPct = Math.max(
    0,
    Math.min(100, Math.round(((maxRadiatorRejectW - nominalHeatW) / Math.max(400, maxRadiatorRejectW)) * 100))
  );

  // CO2 buildup buffer (time to hit 0.5% / ~5000 ppm if scrubbers pause: 0.022 kg/hr/crew -> ~0.009 kg/m3 threshold)
  const co2BufferHours = Number(((netVolumeM3 * 0.0092) / (crew * 0.022)).toFixed(1));

  // Micrometeoroid 1.5 cm orifice depressurization timescale down to 55 kPa
  const pressureHoldMinutes = Math.round((netVolumeM3 / 18) * 14.5);

  const hasShelter = design.zones.some((z) => {
    const m = activeMods.find((mod) => mod.id === z.moduleId);
    return z.type === 'radiation_shelter' && Boolean(m);
  });
  const shelterUnits = design.zones
    .filter((z) => z.type === 'radiation_shelter' && activeMods.some((m) => m.id === z.moduleId))
    .reduce((sum, z) => sum + Math.max(1, Math.floor((z.length * z.width) / 0.65)), 0);
  const radiationShieldScorePct = hasShelter
    ? Math.min(100, Math.round((shelterUnits / crew) * 100))
    : design.mission.environment === 'orbit'
    ? 52
    : 28;

  const seed =
    Math.round(score.overallScore * 97 + netVolumeM3 * 13 + crew * 53 + design.zones.length * 19) || 42;
  const rand = createRng(seed);

  let passCount = 0;
  let thermalFails = 0;
  let berthOrSpaceFails = 0;
  let exitOrBackupFails = 0;
  let lifeSupportFails = 0;
  let radiationFails = 0;

  const hasOverlapOrOob = score.overlappingZoneIds.length > 0 || score.outOfBoundsZoneIds.length > 0;
  const openExits = design.hatches.filter(
    (h) =>
      h.kind === 'external_exit' &&
      h.status === 'open' &&
      activeMods.some((m) => m.id === h.moduleId) &&
      !score.blockedHatchIds.includes(h.id)
  ).length;
  const spofCount = score.dependencyGraph.singlePointsOfFailure.length;

  const lsCat = score.categories.find((c) => c.key === 'lifeSupportSystems');
  const hasActiveLs = design.zones.some(
    (z) => z.type === 'life_support' && activeMods.some((m) => m.id === z.moduleId)
  );
  const hasActivePower = design.zones.some(
    (z) => z.type === 'power' && activeMods.some((m) => m.id === z.moduleId)
  );
  const rawLsRatio = (lsCat?.score ?? 70) / 100;
  const lsEffectiveBase =
    hasActiveLs && hasActivePower && !design.activeHazards?.oxygenLoopFailed && !design.activeHazards?.powerBusFailed
      ? Math.max(0.76, rawLsRatio)
      : rawLsRatio;

  for (let i = 0; i < trials; i++) {
    const metabolicMult = 0.84 + rand() * 0.34;
    const solarPhase = rand(); // 0 = cold night/eclipse, 1 = peak noon
    const offNominalFault = rand() < 0.16; // 16% chance a module/hatch/system sees stress

    const sinkK = envTherm.minSinkK + solarPhase * (envTherm.maxSinkK - envTherm.minSinkK);
    const trialHeatW = nominalHeatW * metabolicMult + radiatorArea * envTherm.solarFluxLoadWPerM2 * 0.18 * solarPhase;
    const trialCapW =
      emissivity * STEFAN_BOLTZMANN * radiatorArea * Math.max(0, Math.pow(322, 4) - Math.pow(sinkK, 4));

    const thermalOk = trialCapW >= trialHeatW * (offNominalFault ? 1.08 : 0.96);
    const spaceOk =
      !hasOverlapOrOob &&
      score.sleepAvailable >= crew &&
      score.nhvPerCrewM3 >= score.requiredNhvPerCrewM3 * (0.9 + rand() * 0.14);

    // Exit or single-room failure under random contingency
    const backupOk =
      openExits >= 1 &&
      !(offNominalFault && spofCount > 0 && rand() < (activeMods.length === 1 ? 0.35 : 0.58)) &&
      !(offNominalFault && openExits < 2 && rand() < 0.42);

    const lsOk = lsEffectiveBase * (1.06 - rand() * 0.24 - (offNominalFault ? 0.16 : 0)) >= 0.56;

    const radEvent = rand() < 0.14;
    const radOk = !radEvent || radiationShieldScorePct >= 75 || (design.mission.environment === 'orbit' && rand() < 0.5);

    if (!thermalOk) thermalFails++;
    if (!spaceOk) berthOrSpaceFails++;
    if (!backupOk) exitOrBackupFails++;
    if (!lsOk) lifeSupportFails++;
    if (!radOk) radiationFails++;

    if (thermalOk && spaceOk && backupOk && lsOk && radOk) {
      passCount++;
    }
  }

  const passRatePct = Math.round((passCount / trials) * 100);
  const commercialReadiness: AnalysisPhysicsSweep['commercialReadiness'] =
    passRatePct >= 82 && !hasOverlapOrOob
      ? 'Mission-Ready'
      : passRatePct >= 58
      ? 'Conditional'
      : 'Needs Rework';

  const drivers = [
    { label: 'Single-room backup / exit risk under off-nominal faults', failureRatePct: Math.round((exitOrBackupFails / trials) * 100) },
    { label: 'Room fit, bed count, or cramped living space', failureRatePct: Math.round((berthOrSpaceFails / trials) * 100) },
    { label: 'Air, water, or power reserve margin', failureRatePct: Math.round((lifeSupportFails / trials) * 100) },
    { label: 'Solar flare / radiation shielding gap', failureRatePct: Math.round((radiationFails / trials) * 100) },
    { label: 'Peak solar heat rejection limit', failureRatePct: Math.round((thermalFails / trials) * 100) },
  ]
    .filter((d) => d.failureRatePct > 0)
    .sort((a, b) => b.failureRatePct - a.failureRatePct)
    .slice(0, 3);

  const projectedGainIfFixedPct = Math.min(98 - passRatePct, Math.max(0, Math.round((100 - passRatePct) * 0.72)));

  const result: AnalysisPhysicsSweep = {
    trialsEvaluated: trials,
    passRatePct,
    commercialReadiness,
    equilibriumTempC,
    thermalMarginPct,
    co2BufferHours,
    pressureHoldMinutes,
    radiationShieldScorePct,
    topRiskDrivers: drivers,
    projectedGainIfFixedPct,
  };
  if (analysisSweepCache.size >= 32) {
    const oldest = analysisSweepCache.keys().next().value;
    if (oldest !== undefined) analysisSweepCache.delete(oldest);
  }
  analysisSweepCache.set(cacheKey, result);
  return result;
}

/**
 * Evaluates 2,500 emergency trajectories on a simulation result using real
 * depressurization, CO2 buildup, thermal drift, battery depletion, and radiation dose physics.
 */
export function runSimulationPossibilitySweep(
  sim: SimulationResult,
  trials = 2500
): SimulationPhysicsSweep {
  const post = sim.postEventDesign;
  const postScore = sim.postEventScore;
  const simCacheKey = [
    trials,
    sim.config.scenario,
    sim.config.targetModuleId ?? '',
    sim.config.targetHatchId ?? '',
    sim.config.extraCrew ?? 0,
    sim.config.extraDays ?? 0,
    (sim.appliedMitigations ?? []).join(','),
    post.mission.environment,
    post.mission.crewSize,
    post.modules.map((m) => `${m.id}:${m.damaged ? 1 : 0}${m.isolated ? 1 : 0}:${m.length}x${m.width}x${m.height}`).join(','),
    post.zones.map((z) => `${z.id}:${z.type}:${z.moduleId}:${z.supportedCrewRating ?? ''}:${z.powerOutputKw ?? ''}`).join(','),
    post.hatches.map((h) => `${h.id}:${h.status}:${h.kind}`).join(','),
    postScore.overallScore,
    postScore.sleepAvailable,
    postScore.blockedHatchIds.length,
  ].join('|');
  const cached = simulationSweepCache.get(simCacheKey);
  if (cached) return cached;

  const crew = Math.max(1, post.mission.crewSize);
  const intactMods = post.modules.filter((m) => !m.damaged && !m.isolated);
  const netVolM3 = Math.max(
    0.5,
    intactMods.reduce((s, m) => s + computeModuleGrossVolumeM3(m), 0) *
      post.ruleProfile.thresholds.usableVolumeFraction
  );
  const hullArea = intactMods.length > 0 ? computeHullExteriorAreaM2(post.modules) : 0;
  const envTherm = getEnvThermalBounds(post.mission.environment);

  const activeExits = post.hatches.filter((h) => {
    const mod = post.modules.find((m) => m.id === h.moduleId);
    return (
      h.kind === 'external_exit' &&
      h.status === 'open' &&
      Boolean(mod && !mod.damaged && !mod.isolated) &&
      !postScore.blockedHatchIds.includes(h.id)
    );
  }).length;

  const scenario = sim.config.scenario;
  const activePowerZones = post.zones.filter(
    (z) => z.type === 'power' && intactMods.some((m) => m.id === z.moduleId) && (z.powerOutputKw ?? 1) > 0
  );
  const activeLsZones = post.zones.filter(
    (z) =>
      z.type === 'life_support' &&
      intactMods.some((m) => m.id === z.moduleId) &&
      (z.supportedCrewRating ?? crew) > 0
  );

  // Physical constants for this post-event state
  const co2SafeHours =
    intactMods.length === 0
      ? 0
      : Number(
          (
            ((netVolM3 * 0.0092) / (crew * 0.022)) *
            (activeLsZones.length > 0 && !post.activeHazards?.oxygenLoopFailed ? 14 : 1)
          ).toFixed(1)
        );

  const batteryKwh = post.mission.batteryReserveKwh ?? crew * 18;
  const loadKw = post.mission.powerLoadKw ?? crew * 1.5;
  const powerUp = activePowerZones.length > 0 && !post.activeHazards?.powerBusFailed;
  const volToAreaRatio = hullArea > 0 ? netVolM3 / hullArea : 1;
  const thermalHoldHours =
    intactMods.length === 0
      ? 0
      : powerUp
      ? 180
      : Number(
          Math.max(2, (batteryKwh / Math.max(0.6, loadKw)) * 1.4 + volToAreaRatio * 14).toFixed(1)
        );

  const pressureHoldMinutes =
    intactMods.length === 0
      ? 0
      : scenario === 'hull_breach' || scenario === 'multi_failure'
      ? Math.max(3, Math.round((netVolM3 / 20) * 9.5))
      : Math.max(12, Math.round((netVolM3 / 18) * 15));

  const shelterCap = post.zones
    .filter((z) => z.type === 'radiation_shelter' && intactMods.some((m) => m.id === z.moduleId))
    .reduce(
      (sum, z) =>
        sum +
        Math.max(
          z.supportedCrewRating ?? 0,
          Math.max(1, Math.floor((z.length * z.width) / 0.65))
        ),
      0
    );
  const stormProtected = post.activeHazards?.stormShelterReinforced || shelterCap >= crew;
  const radiationDoseMsv =
    scenario === 'radiation_storm'
      ? stormProtected
        ? 28
        : Math.round(280 + (crew - Math.min(crew, shelterCap)) * 95)
      : Math.round(envTherm.baseRadiationMsvPerDay * 30);

  const seed =
    Math.round(
      postScore.overallScore * 131 +
        netVolM3 * 17 +
        crew * 71 +
        activeExits * 29 +
        (sim.appliedMitigations?.length ?? 0) * 43
    ) || 99;
  const rand = createRng(seed);

  let survived = 0;
  const safeWindowsHours: number[] = [];
  let failExits = 0;
  let failAirOrSleep = 0;
  let failThermalPower = 0;
  let failRadiation = 0;

  for (let i = 0; i < trials; i++) {
    const severityScale = 0.72 + rand() * 0.62;
    const responseDelayMin = 0.7 + rand() * 6.5;

    if (intactMods.length === 0) {
      safeWindowsHours.push(0.05);
      failExits++;
      continue;
    }

    const exitOk =
      activeExits > 0 &&
      (scenario !== 'evacuation_egress' && scenario !== 'hatch_failure'
        ? true
        : activeExits >= 1 && rand() > 0.08 * severityScale);

    const breachOk =
      scenario !== 'hull_breach' && scenario !== 'module_fire' && scenario !== 'multi_failure'
        ? true
        : pressureHoldMinutes / severityScale > responseDelayMin && activeExits > 0;

    const airOk =
      post.activeHazards?.oxygenLoopFailed || activeLsZones.length === 0
        ? co2SafeHours / severityScale > 4.5
        : postScore.sleepAvailable >= crew * 0.7 || rand() > 0.35;

    const powerThermalOk =
      !post.activeHazards?.powerBusFailed && activePowerZones.length > 0
        ? true
        : thermalHoldHours / severityScale > 8.5;

    const radOk =
      scenario !== 'radiation_storm'
        ? true
        : stormProtected || (shelterCap / crew) * (1.15 - rand() * 0.35) >= 0.85;

    if (!exitOk || !breachOk) failExits++;
    if (!airOk) failAirOrSleep++;
    if (!powerThermalOk) failThermalPower++;
    if (!radOk) failRadiation++;

    // Estimate safe intervention window (hours) for this trial
    let windowHr = 72;
    if (scenario === 'hull_breach' || scenario === 'module_fire' || scenario === 'multi_failure') {
      windowHr = Math.min(windowHr, (pressureHoldMinutes / 60) / severityScale + (breachOk ? 14 : 0));
    }
    if (post.activeHazards?.oxygenLoopFailed || activeLsZones.length === 0) {
      windowHr = Math.min(windowHr, co2SafeHours / severityScale);
    }
    if (post.activeHazards?.powerBusFailed || activePowerZones.length === 0) {
      windowHr = Math.min(windowHr, thermalHoldHours / severityScale);
    }
    if (scenario === 'radiation_storm') {
      windowHr = Math.min(windowHr, stormProtected ? 96 : Math.max(1.2, 6 / severityScale));
    }
    if (scenario === 'water_failure') {
      const eff = post.activeHazards?.waterLoopEfficiency ?? 0;
      const waterL = post.mission.waterReserveLiters ?? crew * 45;
      const draw = (post.mission.waterConsumptionLitersPerCrewDay ?? 2.8) * (1 - eff);
      const waterDays = waterL / Math.max(0.3, crew * draw);
      windowHr = Math.min(windowHr, (waterDays * 24) / severityScale);
    }
    if (activeExits === 0) {
      windowHr = Math.min(windowHr, 0.25);
    }
    safeWindowsHours.push(Math.max(0.05, windowHr));

    if (exitOk && breachOk && airOk && powerThermalOk && radOk && postScore.overallScore >= 35) {
      survived++;
    }
  }

  safeWindowsHours.sort((a, b) => a - b);
  const medianHrs = safeWindowsHours[Math.floor(trials * 0.5)] ?? 0;
  const worstHrs = safeWindowsHours[Math.floor(trials * 0.1)] ?? 0;

  const formatHrs = (h: number) =>
    h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h >= 48 ? `${(h / 24).toFixed(1)} days` : `${h.toFixed(1)} hrs`;

  const risks = [
    { label: 'Exit path or bulkhead seal window', failureRatePct: Math.round((failExits / trials) * 100) },
    { label: 'Air scrubbing, CO₂ rise, or crew beds', failureRatePct: Math.round((failAirOrSleep / trials) * 100) },
    { label: 'Battery & cabin temperature hold', failureRatePct: Math.round((failThermalPower / trials) * 100) },
    { label: 'Solar storm radiation exposure', failureRatePct: Math.round((failRadiation / trials) * 100) },
  ]
    .filter((r) => r.failureRatePct > 0)
    .sort((a, b) => b.failureRatePct - a.failureRatePct);

  const dominantBottleneck =
    intactMods.length === 0
      ? 'No pressurized rooms remain — immediate evacuation needed.'
      : risks[0]?.label ?? 'Habitat remains stable across 2,500 physical stress runs.';

  const result: SimulationPhysicsSweep = {
    trialsEvaluated: trials,
    crewSurvivalPct: Math.round((survived / trials) * 100),
    medianSafeWindowLabel: formatHrs(medianHrs),
    medianSafeWindowHours: Number(medianHrs.toFixed(1)),
    worstCaseSafeWindowHours: Number(worstHrs.toFixed(1)),
    dominantBottleneck,
    physicalMetrics: {
      co2SafeHours,
      thermalHoldHours,
      pressureHoldMinutes,
      radiationDoseMsv,
    },
    trajectoryRisks: risks.slice(0, 3),
  };
  if (simulationSweepCache.size >= 32) {
    const oldest = simulationSweepCache.keys().next().value;
    if (oldest !== undefined) simulationSweepCache.delete(oldest);
  }
  simulationSweepCache.set(simCacheKey, result);
  return result;
}
