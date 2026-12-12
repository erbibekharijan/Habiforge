import { makeUid } from '../data/rules';
import {
  HabitatDesign,
  MitigationAction,
  RecoveryOption,
  SimulationConfig,
  SimulationResult,
  SimulationScenarioType,
} from '../types/habitat';
import { evaluateHabitatDesign } from './scoringEngine';

const SCENARIO_TITLES: Record<SimulationScenarioType, string> = {
  module_detachment: 'Module Detachment / Isolation',
  module_fire: 'Internal Compartment Fire',
  hatch_failure: 'Primary Hatch Jam / Seal Failure',
  evacuation_egress: 'Emergency Evacuation Sequence',
  oxygen_failure: 'Primary O2 Generator Failure',
  power_failure: 'Primary Power Bus / Solar Loss',
  water_failure: 'Water Recovery Loop Failure',
  radiation_storm: 'Solar Particle Radiation Storm',
  hull_breach: 'Micrometeoroid Hull Breach',
  crew_mission_increase: 'Crew Surge / Mission Extension',
  multi_failure: 'Compound Fire + Egress Lockout',
};

export function runSimulation(
  baseline: HabitatDesign,
  config: SimulationConfig,
  activeMitigations: Set<MitigationAction['id']> = new Set()
): SimulationResult {
  const baselineReport = evaluateHabitatDesign(baseline);
  const sim = structuredClone(baseline);
  const targetMod =
    sim.modules.find((m) => m.id === config.targetModuleId) ?? sim.modules[0];
  const targetHatch =
    sim.hatches.find((h) => h.id === config.targetHatchId) ??
    sim.hatches.find((h) => h.kind === 'external_exit') ??
    sim.hatches[0];

  const affectedModuleIds: string[] = [];
  const affectedZoneIds: string[] = [];
  const affectedHatchIds: string[] = [];
  const isolatedZones: string[] = [];
  const blockedRoutes: string[] = [];
  const failureCascade: SimulationResult['failureCascade'] = [];
  const recommendations: string[] = [];
  let summary = '';
  let radiationExposureRisk: 'low' | 'moderate' | 'high' = 'low';

  const markModuleAffected = (modId: string, newStatus: 'isolated' | 'damaged') => {
    const mod = sim.modules.find((m) => m.id === modId);
    if (!mod) return;
    mod.status = newStatus;
    if (!affectedModuleIds.includes(mod.id)) affectedModuleIds.push(mod.id);
    sim.zones
      .filter((z) => z.moduleId === mod.id)
      .forEach((z) => {
        if (!affectedZoneIds.includes(z.id)) affectedZoneIds.push(z.id);
        isolatedZones.push(z.label);
      });
    sim.connections
      .filter((c) => c.fromModuleId === mod.id || c.toModuleId === mod.id)
      .forEach((c) => {
        c.status = 'sealed';
        blockedRoutes.push(c.id);
      });
  };

  switch (config.scenario) {
    case 'module_detachment': {
      if (targetMod) {
        markModuleAffected(targetMod.id, 'isolated');
        summary = `${targetMod.name} physically detached and bulkhead sealed from habitat network.`;
        failureCascade.push(
          { step: 'T+00:00', detail: `${targetMod.name} structural separation initiated.`, severity: 'critical' },
          { step: 'T+00:12', detail: 'Inter-module pressure bulkheads sealed automatically.', severity: 'major' }
        );
        recommendations.push('Verify remaining active modules carry redundant sleep, ECLSS, and exit hatches.');
      }
      break;
    }
    case 'module_fire': {
      if (targetMod) {
        markModuleAffected(targetMod.id, 'damaged');
        summary = `Thermal smoke event in ${targetMod.name}; crew must evacuate module and isolate ventilation.`;
        failureCascade.push(
          { step: 'T+00:00', detail: `Particulate & CO alarm triggered in ${targetMod.name}.`, severity: 'critical' },
          { step: 'T+00:45', detail: 'HVAC circulation shut down; module sealed.', severity: 'major' }
        );
        recommendations.push('Isolate atmosphere and confirm all crew can reach an unobstructed external exit.');
      }
      break;
    }
    case 'hatch_failure': {
      if (targetHatch) {
        targetHatch.status = 'blocked';
        affectedHatchIds.push(targetHatch.id);
        sim.connections.forEach((c) => {
          if (c.fromHatchId === targetHatch.id || c.toHatchId === targetHatch.id) {
            c.status = 'sealed';
            blockedRoutes.push(c.id);
          }
        });
        summary = `${targetHatch.wallSide.toUpperCase()} hatch jammed closed, removing that path from emergency egress.`;
        failureCascade.push({
          step: 'T+00:00',
          detail: `Hatch seal lock fault on ${targetHatch.wallSide} bulkhead.`,
          severity: 'major',
        });
        recommendations.push('Maintain >= 2 independent external exit hatches on separate modules.');
      }
      break;
    }
    case 'evacuation_egress': {
      const exits = sim.hatches.filter((h) => h.kind === 'external_exit');
      if (exits.length > 0) {
        exits[0].status = 'blocked';
        affectedHatchIds.push(exits[0].id);
      }
      summary = 'Rapid crew evacuation drill with primary exit unavailable.';
      failureCascade.push({
        step: 'T+00:00',
        detail: 'Primary evacuation hatch obstructed; crew rerouting to secondary exit.',
        severity: 'major',
      });
      recommendations.push('Eliminate aisle bottlenecks (<0.78m) and keep all exit clearances open.');
      break;
    }
    case 'oxygen_failure': {
      const eclss = sim.zones.filter((z) => z.type === 'life_support');
      eclss.forEach((z) => affectedZoneIds.push(z.id));
      if (typeof sim.mission.oxygenReserveKg === 'number') {
        sim.mission.oxygenReserveKg = Math.round(sim.mission.oxygenReserveKg * 0.35);
      }
      summary = 'Primary O2 electrolysis rack offline; habitat running on bottled reserve manifold.';
      failureCascade.push(
        { step: 'T+00:00', detail: 'O2 partial pressure generation dropped to 0 kg/hr.', severity: 'critical' },
        { step: 'T+04:00', detail: 'High-pressure emergency O2 manifold feeding cabin.', severity: 'major' }
      );
      recommendations.push('Engage emergency O2 reserve manifold and verify ECLSS redundancy.');
      break;
    }
    case 'power_failure': {
      const pwr = sim.zones.filter((z) => z.type === 'power');
      pwr.forEach((z) => affectedZoneIds.push(z.id));
      if (typeof sim.mission.powerGenerationKw === 'number') {
        sim.mission.powerGenerationKw = Number((sim.mission.powerGenerationKw * 0.25).toFixed(1));
      }
      summary = 'Primary solar array / power bus fault reduces generation by 75%.';
      failureCascade.push({
        step: 'T+00:00',
        detail: 'Main power bus voltage collapse; battery bank carrying baseline load.',
        severity: 'critical',
      });
      recommendations.push('Shed non-essential loads (exercise, galley heaters, science racks) immediately.');
      break;
    }
    case 'water_failure': {
      if (typeof sim.mission.waterReserveLiters === 'number') {
        sim.mission.waterReserveLiters = Math.round(sim.mission.waterReserveLiters * 0.3);
      }
      summary = 'Urine/condensate water processor offline; potable reserve limited to contingency tanks.';
      failureCascade.push({
        step: 'T+00:00',
        detail: 'Water recovery loop fault; switching to contingency potable tank.',
        severity: 'major',
      });
      recommendations.push('Restrict hygiene water usage and verify backup ECLSS cartridge stowage.');
      break;
    }
    case 'radiation_storm': {
      const hasShelter = sim.zones.some((z) => z.type === 'radiation_shelter');
      radiationExposureRisk = hasShelter ? 'moderate' : 'high';
      summary = hasShelter
        ? 'Solar Particle Event incoming; crew sheltering inside shielded Radiation Shelter.'
        : 'Solar Particle Event incoming with NO dedicated Radiation Shelter inside habitat.';
      failureCascade.push({
        step: 'T+00:00',
        detail: hasShelter
          ? 'Crew directed to Radiation Shelter for 18-hour storm peak.'
          : 'Unshielded crew exposed to elevated proton flux.',
        severity: hasShelter ? 'moderate' : 'critical',
      });
      recommendations.push('Ensure a Radiation Shelter >= 0.65 m² per crew is installed.');
      break;
    }
    case 'hull_breach': {
      if (targetMod) {
        markModuleAffected(targetMod.id, 'damaged');
        summary = `Rapid depressurization in ${targetMod.name}; bulkhead doors slammed shut.`;
        failureCascade.push(
          { step: 'T+00:00', detail: `Pressure drop > 0.5 kPa/s in ${targetMod.name}.`, severity: 'critical' },
          { step: 'T+00:18', detail: 'Module isolated to protect remaining pressurized hull.', severity: 'major' }
        );
        recommendations.push('Preserve independent escape routes across undamaged modules.');
      }
      break;
    }
    case 'crew_mission_increase': {
      const addCrew = config.crewIncreaseCount ?? 2;
      const addDays = config.durationExtensionDays ?? 60;
      sim.mission.crewSize = Math.min(16, sim.mission.crewSize + addCrew);
      sim.mission.durationDays += addDays;
      summary = `Contingency crew rescue adds +${addCrew} crew and extends mission by +${addDays} days.`;
      failureCascade.push({
        step: 'T+00:00',
        detail: `Total crew rises to ${sim.mission.crewSize}; NHV and berth demand surge.`,
        severity: 'major',
      });
      recommendations.push('Enable 2-tier stacked bunks or attach an expansion habitation module.');
      break;
    }
    case 'multi_failure': {
      if (targetMod) {
        markModuleAffected(targetMod.id, 'damaged');
      }
      if (targetHatch) {
        targetHatch.status = 'blocked';
        affectedHatchIds.push(targetHatch.id);
      }
      if (typeof sim.mission.powerGenerationKw === 'number') {
        sim.mission.powerGenerationKw = Number((sim.mission.powerGenerationKw * 0.5).toFixed(1));
      }
      summary = 'Compound anomaly: compartment fire + primary hatch jam + 50% power loss.';
      failureCascade.push(
        { step: 'T+00:00', detail: 'Simultaneous fire alarm and bus fault.', severity: 'critical' },
        { step: 'T+00:25', detail: 'Primary exit hatch jammed; emergency bypass required.', severity: 'critical' }
      );
      recommendations.push('Deploy auxiliary exit hatch and shed non-essential electrical loads.');
      break;
    }
  }

  // Apply active interactive mitigations
  if (activeMitigations.has('mit-detach-module') && targetMod) {
    markModuleAffected(targetMod.id, 'isolated');
  }
  if (activeMitigations.has('mit-vent-seal') && targetMod) {
    targetMod.pressurized = false;
    markModuleAffected(targetMod.id, 'isolated');
  }
  if (activeMitigations.has('mit-deploy-aux-exit')) {
    const survivingMod =
      sim.modules.find((m) => m.status === 'active') ?? sim.modules[0];
    if (survivingMod) {
      sim.hatches.push({
        id: makeUid('aux-exit'),
        moduleId: survivingMod.id,
        wallSide: 'north',
        offsetAlongWall: 0,
        width: 1.2,
        height: 2.0,
        clearanceDepth: 1.4,
        kind: 'external_exit',
        status: 'open',
      });
    }
  }
  if (activeMitigations.has('mit-shed-loads') && typeof sim.mission.baselinePowerLoadKw === 'number') {
    sim.mission.baselinePowerLoadKw = Number((sim.mission.baselinePowerLoadKw * 0.45).toFixed(1));
  }
  if (activeMitigations.has('mit-backup-o2') && typeof sim.mission.oxygenReserveKg === 'number') {
    sim.mission.oxygenReserveKg = Math.round(
      sim.mission.oxygenReserveKg + sim.mission.crewSize * 12 * 0.84
    );
  }
  if (activeMitigations.has('mit-evac-all')) {
    recommendations.unshift('Full crew evacuation sequence initiated via all open external exits.');
  }

  const simulatedReport = evaluateHabitatDesign(sim);
  const deltaScore = simulatedReport.overallScore - baselineReport.overallScore;

  // Telemetry calculations
  const crew = sim.mission.crewSize;
  const o2Rate = sim.mission.oxygenConsumptionPerCrewDayKg;
  const oxygenHoursRemaining =
    typeof sim.mission.oxygenReserveKg === 'number' && typeof o2Rate === 'number' && o2Rate > 0
      ? Math.round((sim.mission.oxygenReserveKg / (crew * o2Rate)) * 24)
      : null;

  const h2oRate = sim.mission.waterConsumptionPerCrewDayL;
  const waterHoursRemaining =
    typeof sim.mission.waterReserveLiters === 'number' && typeof h2oRate === 'number' && h2oRate > 0
      ? Math.round((sim.mission.waterReserveLiters / (crew * h2oRate)) * 24)
      : null;

  const powerMarginKw =
    typeof sim.mission.powerGenerationKw === 'number' &&
    typeof sim.mission.baselinePowerLoadKw === 'number'
      ? Number((sim.mission.powerGenerationKw - sim.mission.baselinePowerLoadKw).toFixed(1))
      : null;

  const batteryBackupHours =
    typeof sim.mission.batteryReserveKwh === 'number' &&
    typeof sim.mission.baselinePowerLoadKw === 'number' &&
    sim.mission.baselinePowerLoadKw > 0
      ? Number((sim.mission.batteryReserveKwh / sim.mission.baselinePowerLoadKw).toFixed(1))
      : null;

  const volLossPct =
    baselineReport.netHabitableVolumeM3 > 0
      ? Math.max(
          0,
          Math.round(
            ((baselineReport.netHabitableVolumeM3 - simulatedReport.netHabitableVolumeM3) /
              baselineReport.netHabitableVolumeM3) *
              100
          )
        )
      : 0;

  const mitigationActions: MitigationAction[] = [
    {
      id: 'mit-detach-module',
      label: 'Emergency Detach & Seal Bulkheads',
      description: 'Seal inter-module hatches and isolate affected structural node.',
      active: activeMitigations.has('mit-detach-module'),
    },
    {
      id: 'mit-vent-seal',
      label: 'Isolate Atmosphere & Depressurize Module',
      description: 'Vent contaminated module to vacuum to halt fire or toxic spread.',
      active: activeMitigations.has('mit-vent-seal'),
    },
    {
      id: 'mit-deploy-aux-exit',
      label: 'Deploy Auxiliary Emergency Exit',
      description: 'Open auxiliary rescue hatch on surviving active hull.',
      active: activeMitigations.has('mit-deploy-aux-exit'),
    },
    {
      id: 'mit-shed-loads',
      label: 'Shed Non-Essential Loads',
      description: 'Power down exercise, galley heaters, and science racks (-55% load).',
      active: activeMitigations.has('mit-shed-loads'),
    },
    {
      id: 'mit-backup-o2',
      label: 'Engage Emergency O2 Reserve Manifold',
      description: 'Open high-pressure contingency oxygen tanks (+12 crew-days).',
      active: activeMitigations.has('mit-backup-o2'),
    },
    {
      id: 'mit-evac-all',
      label: 'Full Crew Evacuation Sequence',
      description: 'Direct all crew to EVA suits and nearest unobstructed exit.',
      active: activeMitigations.has('mit-evac-all'),
    },
  ];

  const recoveryOptions: RecoveryOption[] = [
    {
      id: 'rec-distribute-sleep',
      label: 'Distribute Berths Across Modules',
      description: 'Add a secondary sleeping alcove in an undamaged module so no single hull holds all berths.',
    },
    {
      id: 'rec-add-exit',
      label: 'Install Backup External Exit Hatch',
      description: 'Add an independent external exit on an alternate bulkhead to raise egress resilience.',
    },
  ];

  return {
    scenario: config.scenario,
    scenarioTitle: SCENARIO_TITLES[config.scenario],
    summary,
    baselineScore: baselineReport.overallScore,
    postEventScore: simulatedReport.overallScore,
    deltaScore,
    affectedModuleIds,
    affectedZoneIds,
    affectedHatchIds,
    isolatedZones,
    blockedRoutes,
    telemetry: {
      oxygenHoursRemaining,
      waterHoursRemaining,
      powerMarginKw,
      batteryBackupHours,
      reachableExits: simulatedReport.reachableExitCount,
      survivingBerths: simulatedReport.totalBerths,
    },
    crewImpact: {
      affectedCrew:
        simulatedReport.reachableExitCount === 0 || simulatedReport.totalBerths < crew
          ? crew
          : Math.min(crew, Math.ceil(affectedZoneIds.length / 2)),
      evacuationRequired:
        simulatedReport.reachableExitCount === 0 ||
        config.scenario === 'module_fire' ||
        config.scenario === 'hull_breach',
      radiationExposureRisk,
      habitableVolumeLossPct: volLossPct,
    },
    failureCascade,
    recommendations,
    mitigationActions,
    recoveryOptions,
    simulatedDesign: sim,
    simulatedReport,
  };
}
