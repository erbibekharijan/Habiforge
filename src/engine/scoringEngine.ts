import { makeUid, resolveEffectiveProfile } from '../data/rules';
import { ZONE_CATALOG } from '../data/zoneCatalog';
import {
  FixAction,
  HabitatDesign,
  HabitatModule,
  HabitatScoreReport,
  RuleCategoryKey,
  RuleProfile,
  RuleViolation,
  Zone,
  ZoneCapacityReport,
} from '../types/habitat';
import { edgeDistance2D, evaluateAdjacencyRules } from './adjacencyEngine';
import { evaluateZoneCapacity } from './capacityEngine';
import { evaluateSinglePointOfFailure } from './dependencyEngine';
import {
  detectBoundaryViolations,
  detectHatchObstructions,
  detectZoneCollisions,
  getEffectiveFootprint,
  getModuleGrossVolumeM3,
  getModuleUsableEnvelope,
  getZoneBox2D,
} from './geometryEngine';
import { evaluateEgressRoutes } from './routeEngine';

function clampScore(v: number): number {
  return Math.max(0, Math.min(100, Math.round(v)));
}

export function evaluateHabitatDesign(
  design: HabitatDesign,
  baseProfile?: RuleProfile
): HabitatScoreReport {
  const rules = resolveEffectiveProfile(design.mission.customThresholds, baseProfile);
  const { mission, modules, zones, hatches, connections } = design;
  const crew = Math.max(1, mission.crewSize);
  const days = Math.max(1, mission.durationDays);

  const activeModules = modules.filter((m) => m.status === 'active');
  const activeModIds = new Set(activeModules.map((m) => m.id));
  const activeZones = zones.filter((z) => activeModIds.has(z.moduleId));

  const violations: RuleViolation[] = [];
  let evaluatedCount = 0;
  let missingInputCount = 0;
  const notModelledCount = 0;

  // 1. Space & Volume
  const totalGrossVolumeM3 = Number(
    activeModules.reduce((acc, m) => acc + getModuleGrossVolumeM3(m), 0).toFixed(1)
  );
  const netHabitableVolumeM3 = Number(
    (totalGrossVolumeM3 * rules.thresholds.usableVolumeFraction).toFixed(1)
  );
  const nhvPerCrewM3 = Number((netHabitableVolumeM3 / crew).toFixed(1));
  const requiredNhvPerCrewM3 =
    days <= 30
      ? rules.thresholds.minNhvPerCrewShortM3
      : days <= 180
        ? rules.thresholds.minNhvPerCrewMediumM3
        : rules.thresholds.minNhvPerCrewLongM3;

  evaluatedCount += 1;
  let spaceScore =
    requiredNhvPerCrewM3 > 0 ? Math.min(100, (nhvPerCrewM3 / requiredNhvPerCrewM3) * 100) : 100;

  if (nhvPerCrewM3 < requiredNhvPerCrewM3) {
    const sev = nhvPerCrewM3 < requiredNhvPerCrewM3 * 0.7 ? 'major' : 'moderate';
    violations.push({
      id: 'vol-001',
      ruleId: 'VOL-001',
      category: 'spaceVolume',
      severity: sev,
      title: 'Net habitable volume below mission duration target',
      description: `Available NHV is ${nhvPerCrewM3.toFixed(1)} m³/crew versus ${requiredNhvPerCrewM3} m³/crew recommended for a ${days}-day mission.`,
      fixSuggestion: 'Expand hull dimensions, attach an additional module, or reduce crew size.',
      affectedIds: activeModules.map((m) => m.id),
      affectedNames: activeModules.map((m) => m.name),
      measurement: `${nhvPerCrewM3.toFixed(1)} m³/crew`,
      threshold: `>= ${requiredNhvPerCrewM3} m³/crew`,
      delta: `${(nhvPerCrewM3 - requiredNhvPerCrewM3).toFixed(1)} m³/crew`,
      referenceStandard: 'NASA-STD-3001 NHV Envelope',
      evaluationStatus: 'evaluated',
    });
  }

  // 2. Geometry & Collisions
  const collisions = detectZoneCollisions(activeZones);
  const boundaryViolations = activeModules.flatMap((m) =>
    detectBoundaryViolations(activeZones, m)
  );
  const obstructions = activeModules.flatMap((m) =>
    detectHatchObstructions(
      hatches,
      activeZones,
      m,
      rules.thresholds.minHatchClearanceMeters
    )
  );

  evaluatedCount += 2;
  let geometryScore = 100;

  for (const col of collisions) {
    geometryScore -= 35;
    violations.push({
      id: `geo-001-${col.a.id}-${col.b.id}`,
      ruleId: 'GEO-001',
      category: 'geometryCollision',
      severity: 'critical',
      title: 'Compartment footprint overlap detected',
      description: `${col.a.label} and ${col.b.label} overlap by ${col.overlapArea.toFixed(2)} m².`,
      fixSuggestion: `Move or resize ${col.a.label} or ${col.b.label} so footprints no longer intersect.`,
      affectedIds: [col.a.id, col.b.id],
      affectedNames: [col.a.label, col.b.label],
      measurement: `${col.overlapArea.toFixed(2)} m² overlap`,
      threshold: '0.00 m² overlap',
      evaluationStatus: 'evaluated',
    });
  }

  for (const bv of boundaryViolations) {
    geometryScore -= 30;
    violations.push({
      id: `geo-002-${bv.zone.id}`,
      ruleId: 'GEO-002',
      category: 'geometryCollision',
      severity: 'critical',
      title: 'Zone exceeds usable pressure hull envelope',
      description: bv.reason,
      fixSuggestion: `Reposition or shrink ${bv.zone.label} inward inside the module wall clearance.`,
      affectedIds: [bv.zone.id],
      affectedNames: [bv.zone.label],
      evaluationStatus: 'evaluated',
    });
  }

  // 3. Egress Routes & Hatch Obstructions
  const routes = evaluateEgressRoutes(modules, hatches, connections, obstructions);
  evaluatedCount += 2;
  let egressScore = 100;

  for (const obs of obstructions) {
    egressScore -= 35;
    const mod = modules.find((m) => m.id === obs.hatch.moduleId);
    const env = mod ? getModuleUsableEnvelope(mod) : null;
    const safeX = env ? Math.max(-env.halfL + 1.5, Math.min(env.halfL - 1.5, 0)) : 0;
    const safeZ = env ? (obs.zone.z >= 0 ? Math.min(env.halfW - 1.2, 1.3) : Math.max(-env.halfW + 1.2, -1.3)) : 0;

    violations.push({
      id: `egr-001-obs-${obs.hatch.id}-${obs.zone.id}`,
      ruleId: 'EGR-001',
      category: 'egressRoutes',
      severity: 'critical',
      title: 'Escape hatch clearance path blocked',
      description: `${obs.zone.label} intrudes into the ${obs.hatch.clearanceDepth.toFixed(1)} m clearance zone of the ${obs.hatch.wallSide} ${obs.hatch.kind === 'external_exit' ? 'exit hatch' : 'module tunnel'}.`,
      fixSuggestion: `Move ${obs.zone.label} out of the ${obs.hatch.wallSide} doorway clearance zone.`,
      affectedIds: [obs.zone.id, obs.hatch.id],
      affectedNames: [obs.zone.label, `${obs.hatch.wallSide} hatch`],
      measurement: 'Blocked',
      threshold: `${rules.thresholds.minHatchClearanceMeters.toFixed(1)} m clear`,
      evaluationStatus: 'evaluated',
      fixAction: {
        type: 'relocate_zone',
        label: `Clear ${obs.hatch.wallSide} hatch`,
        zoneId: obs.zone.id,
        moduleId: obs.hatch.moduleId,
        targetX: Number(safeX.toFixed(2)),
        targetZ: Number(safeZ.toFixed(2)),
      },
    });
  }

  if (routes.reachableExitCount === 0) {
    egressScore = 0;
    const firstActive = activeModules[0];
    violations.push({
      id: 'egr-001-no-exit',
      ruleId: 'EGR-001',
      category: 'egressRoutes',
      severity: 'critical',
      title: 'No reachable external evacuation exit',
      description: 'Crew has zero open, unobstructed paths to an external exit hatch.',
      fixSuggestion: 'Open a blocked external hatch or add an unobstructed exit hatch on an active module.',
      affectedIds: activeModules.map((m) => m.id),
      affectedNames: activeModules.map((m) => m.name),
      measurement: '0 open exits',
      threshold: '>= 1 open exit',
      evaluationStatus: 'evaluated',
      fixAction: firstActive
        ? {
            type: 'add_hatch',
            label: 'Add External Exit',
            moduleId: firstActive.id,
            wallSide: 'east',
          }
        : undefined,
    });
  } else {
    const unreachableMods = activeModules.filter((m) => !routes.reachableModuleIds.has(m.id));
    if (unreachableMods.length > 0) {
      egressScore -= 40;
      violations.push({
        id: 'egr-001-isolated-mod',
        ruleId: 'EGR-001',
        category: 'egressRoutes',
        severity: 'critical',
        title: 'Module cut off from evacuation exit',
        description: `${unreachableMods.map((m) => m.name).join(', ')} cannot reach an open external exit via open tunnels.`,
        fixSuggestion: 'Re-open sealed connector hatches or add a direct external exit on isolated modules.',
        affectedIds: unreachableMods.map((m) => m.id),
        affectedNames: unreachableMods.map((m) => m.name),
        evaluationStatus: 'evaluated',
      });
    }

    if (crew > rules.thresholds.requireDualEgressAboveCrew && routes.independentPathCount < 2) {
      egressScore -= 25;
      violations.push({
        id: 'egr-002-dual',
        ruleId: 'EGR-002',
        category: 'egressRoutes',
        severity: 'major',
        title: 'Dual independent egress paths recommended',
        description: `Crew of ${crew} exceeds ${rules.thresholds.requireDualEgressAboveCrew}; provide at least 2 independent external exits.`,
        fixSuggestion: 'Add a second open external exit hatch on the opposite end of the habitat.',
        affectedIds: activeModules.map((m) => m.id),
        affectedNames: activeModules.map((m) => m.name),
        measurement: `${routes.independentPathCount} path`,
        threshold: '>= 2 independent paths',
        evaluationStatus: 'evaluated',
      });
    }
  }

  // 4. Capacity & Crew Fit
  const modMap = new Map(modules.map((m) => [m.id, m]));
  const zoneCapacities: ZoneCapacityReport[] = activeZones.map((z) =>
    evaluateZoneCapacity(z, modMap.get(z.moduleId)!, mission, rules)
  );

  evaluatedCount += 3;
  let totalBerths = 0;
  for (const cap of zoneCapacities) {
    if (cap.zoneType === 'sleep') {
      totalBerths += cap.supportedCrew;
    }
  }

  let capacityScore = 100;
  const sleepZones = activeZones.filter((z) => z.type === 'sleep');
  if (sleepZones.length === 0) {
    capacityScore -= 45;
    const targetMod = activeModules[0];
    violations.push({
      id: 'cap-001-missing-sleep',
      ruleId: 'CAP-001',
      category: 'crewCapacity',
      severity: 'critical',
      title: 'No sleeping quarters configured',
      description: `Crew of ${crew} has 0 sleeping berths.`,
      fixSuggestion: 'Add a Sleeping Quarters compartment sized for all crew members.',
      affectedIds: targetMod ? [targetMod.id] : [],
      affectedNames: targetMod ? [targetMod.name] : [],
      measurement: '0 berths',
      threshold: `${crew} berths`,
      evaluationStatus: 'evaluated',
      fixAction: targetMod
        ? {
            type: 'add_zone',
            label: 'Add Sleeping Quarters',
            moduleId: targetMod.id,
            zoneType: 'sleep',
          }
        : undefined,
    });
  } else if (totalBerths < crew) {
    const deficit = crew - totalBerths;
    capacityScore -= Math.min(45, deficit * 14);
    const primarySleep = sleepZones[0];
    violations.push({
      id: 'cap-001-berth-deficit',
      ruleId: 'CAP-001',
      category: 'crewCapacity',
      severity: totalBerths === 0 ? 'critical' : 'major',
      title: 'Insufficient crew sleeping berths',
      description: `Layout provides ${totalBerths} berth(s) for ${crew} crew members (short by ${deficit}).`,
      fixSuggestion: 'Enable 2-tier stacked bunks or widen Sleeping Quarters footprint.',
      affectedIds: sleepZones.map((z) => z.id),
      affectedNames: sleepZones.map((z) => z.label),
      measurement: `${totalBerths} berths`,
      threshold: `${crew} berths`,
      delta: `${-deficit} berths`,
      evaluationStatus: 'evaluated',
      fixAction: {
        type: 'add_berths',
        label: 'Expand / Stack Berths',
        zoneId: primarySleep.id,
        moduleId: primarySleep.moduleId,
        stackedLevels: 2,
      },
    });
  }

  // Check core zone coverage
  const essentialCore: Array<{ type: Zone['type']; label: string }> = [
    { type: 'food', label: 'Galley & Dining' },
    { type: 'hygiene', label: 'Hygiene & WC' },
    { type: 'work', label: 'Science & Command' },
    { type: 'medical', label: 'Medical Bay' },
  ];
  for (const req of essentialCore) {
    const matching = zoneCapacities.filter((c) => c.zoneType === req.type);
    if (matching.length === 0) {
      capacityScore -= 12;
      const targetMod = activeModules[0];
      violations.push({
        id: `cap-missing-${req.type}`,
        ruleId: 'CAP-002',
        category: 'crewCapacity',
        severity: 'moderate',
        title: `Missing ${req.label} compartment`,
        description: `Habitat has no active ${req.label} zone for a ${days}-day mission.`,
        fixSuggestion: `Place a ${req.label} zone inside an active module.`,
        affectedIds: targetMod ? [targetMod.id] : [],
        affectedNames: targetMod ? [targetMod.name] : [],
        evaluationStatus: 'evaluated',
        fixAction: targetMod
          ? {
              type: 'add_zone',
              label: `Add ${req.label}`,
              moduleId: targetMod.id,
              zoneType: req.type,
            }
          : undefined,
      });
    } else {
      const underSized = matching.filter((c) => !c.meetsMinimum);
      if (underSized.length > 0 && matching.every((c) => !c.meetsMinimum)) {
        capacityScore -= 8;
        const c = underSized[0];
        violations.push({
          id: `cap-size-${c.zoneId}`,
          ruleId: 'CAP-003',
          category: 'crewCapacity',
          severity: 'moderate',
          title: `${c.label} below recommended area`,
          description: `${c.label} measures ${c.areaM2.toFixed(1)} m² (recommended >= ${c.minAreaM2.toFixed(1)} m² for ${crew} crew).`,
          fixSuggestion: `Expand ${c.label} footprint to at least ${c.minAreaM2.toFixed(1)} m².`,
          affectedIds: [c.zoneId],
          affectedNames: [c.label],
          measurement: `${c.areaM2.toFixed(1)} m²`,
          threshold: `>= ${c.minAreaM2.toFixed(1)} m²`,
          evaluationStatus: 'evaluated',
        });
      }
    }
  }

  // 5. Adjacency & Noise + Aisle Congestion
  const adjViolations = evaluateAdjacencyRules(
    activeZones,
    activeModules,
    mission.environment,
    rules
  );
  evaluatedCount += 2;
  let adjacencyScore = 100;
  let congestionCount = 0;

  for (const v of adjViolations) {
    if (v.ruleId === 'CON-001') {
      congestionCount += 1;
      egressScore -= v.severity === 'critical' ? 30 : v.severity === 'major' ? 18 : 10;
    } else if (v.category === 'adjacencyNoise') {
      adjacencyScore -= v.severity === 'major' ? 25 : 12;
    }
    violations.push(v);
  }

  // 6. Life Support & Power Systems (Honest missing-input evaluation)
  let lifeSupportScore = 100;
  const eclssZones = activeZones.filter((z) => z.type === 'life_support');
  const powerZones = activeZones.filter((z) => z.type === 'power');

  evaluatedCount += 1;
  if (eclssZones.length === 0) {
    lifeSupportScore -= 35;
    violations.push({
      id: 'lss-001-eclss',
      ruleId: 'LSS-001',
      category: 'lifeSupportSystems',
      severity: 'major',
      title: 'No ECLSS rack installed',
      description: 'Atmosphere scrubbing and water recovery loops require an active ECLSS Rack.',
      fixSuggestion: 'Install an ECLSS Rack inside an active module.',
      affectedIds: activeModules[0] ? [activeModules[0].id] : [],
      affectedNames: activeModules[0] ? [activeModules[0].name] : [],
      evaluationStatus: 'evaluated',
      fixAction: activeModules[0]
        ? {
            type: 'add_zone',
            label: 'Add ECLSS Rack',
            moduleId: activeModules[0].id,
            zoneType: 'life_support',
          }
        : undefined,
    });
  }
  if (powerZones.length === 0) {
    lifeSupportScore -= 20;
  }

  if (typeof mission.oxygenReserveKg === 'number' && typeof mission.oxygenConsumptionPerCrewDayKg === 'number') {
    evaluatedCount += 1;
    const reqO2 = crew * days * mission.oxygenConsumptionPerCrewDayKg;
    if (mission.oxygenReserveKg < reqO2) {
      lifeSupportScore -= 25;
      violations.push({
        id: 'lss-002-o2',
        ruleId: 'LSS-002',
        category: 'lifeSupportSystems',
        severity: 'major',
        title: 'Oxygen reserve below mission duration demand',
        description: `Configured ${mission.oxygenReserveKg} kg O2 is below ${reqO2.toFixed(0)} kg required for ${crew} crew over ${days} days.`,
        fixSuggestion: 'Increase O2 reserve mass or enable closed-loop Sabatier/electrolysis recovery.',
        affectedIds: [],
        affectedNames: ['Mission Reserves'],
        measurement: `${mission.oxygenReserveKg} kg`,
        threshold: `>= ${reqO2.toFixed(0)} kg`,
        evaluationStatus: 'evaluated',
      });
    }
  } else {
    missingInputCount += 1;
  }

  if (typeof mission.waterReserveLiters === 'number' && typeof mission.waterConsumptionPerCrewDayL === 'number') {
    evaluatedCount += 1;
    const minBufferL = crew * 20;
    if (mission.waterReserveLiters < minBufferL) {
      lifeSupportScore -= 15;
    }
  } else {
    missingInputCount += 1;
  }

  if (
    typeof mission.powerGenerationKw === 'number' &&
    typeof mission.baselinePowerLoadKw === 'number' &&
    typeof mission.batteryReserveKwh === 'number'
  ) {
    evaluatedCount += 1;
    if (mission.powerGenerationKw < mission.baselinePowerLoadKw) {
      lifeSupportScore -= 25;
      violations.push({
        id: 'lss-003-power',
        ruleId: 'LSS-003',
        category: 'lifeSupportSystems',
        severity: 'major',
        title: 'Power generation deficit',
        description: `Solar/reactor generation (${mission.powerGenerationKw} kW) is below baseline load (${mission.baselinePowerLoadKw} kW).`,
        fixSuggestion: 'Increase power generation capacity or reduce baseline load.',
        affectedIds: [],
        affectedNames: ['Power Budget'],
        evaluationStatus: 'evaluated',
      });
    }
  } else {
    missingInputCount += 1;
  }

  // 7. Resilience & Redundancy (SPOF)
  const spofViolations = evaluateSinglePointOfFailure(modules, zones, hatches);
  evaluatedCount += 1;
  let resilienceScore = 100 - spofViolations.length * 18;
  if (routes.independentPathCount >= 2) {
    resilienceScore = Math.min(100, resilienceScore + 5);
  } else if (activeModules.length > 1) {
    resilienceScore -= 15;
  }
  violations.push(...spofViolations);

  // 8. Environment Preparedness
  evaluatedCount += 2;
  let envScore = 100;
  const airlocks = activeZones.filter((z) => z.type === 'airlock');
  const shelters = activeZones.filter((z) => z.type === 'radiation_shelter');

  if (mission.environment === 'orbit') {
    // ENV-ORB-01: microgravity dual-axis restraints / sleeping restraint check
    if (sleepZones.length === 0) {
      envScore -= 20;
    }
    // ENV-ORB-02: radiation shelter for duration >= 60 days
    if (days >= rules.thresholds.requireRadiationShelterDays && shelters.length === 0) {
      envScore -= 30;
      violations.push({
        id: 'env-orb-02',
        ruleId: 'ENV-ORB-02',
        category: 'environmentPreparedness',
        severity: 'moderate',
        title: 'Orbital storm shelter missing for long mission',
        description: `Missions >= ${rules.thresholds.requireRadiationShelterDays} days in orbit require a shielded Radiation Shelter for solar particle events.`,
        fixSuggestion: 'Add a Radiation Shelter or water-wall shielded compartment.',
        affectedIds: activeModules[0] ? [activeModules[0].id] : [],
        affectedNames: activeModules[0] ? [activeModules[0].name] : [],
        evaluationStatus: 'evaluated',
        fixAction: activeModules[0]
          ? {
              type: 'add_zone',
              label: 'Add Radiation Shelter',
              moduleId: activeModules[0].id,
              zoneType: 'radiation_shelter',
            }
          : undefined,
      });
    }
  } else if (mission.environment === 'moon') {
    // ENV-MOON-01: airlock present + dust-buffer >= 2.0m
    if (airlocks.length === 0) {
      envScore -= 40;
      violations.push({
        id: 'env-moon-01-missing',
        ruleId: 'ENV-MOON-01',
        category: 'environmentPreparedness',
        severity: 'major',
        title: 'Lunar EVA airlock required',
        description: 'Lunar surface operations require an EVA Airlock with regolith dust-lock containment.',
        fixSuggestion: 'Install an EVA Airlock near an external exit hatch.',
        affectedIds: activeModules[0] ? [activeModules[0].id] : [],
        affectedNames: activeModules[0] ? [activeModules[0].name] : [],
        evaluationStatus: 'evaluated',
        fixAction: activeModules[0]
          ? {
              type: 'add_zone',
              label: 'Add EVA Airlock',
              moduleId: activeModules[0].id,
              zoneType: 'airlock',
            }
          : undefined,
      });
    } else {
      for (const lock of airlocks) {
        const lockBox = getZoneBox2D(lock);
        const cleanZones = activeZones.filter(
          (z) =>
            z.moduleId === lock.moduleId &&
            (z.type === 'sleep' || z.type === 'food' || z.type === 'medical')
        );
        for (const cz of cleanZones) {
          const d = edgeDistance2D(lockBox, getZoneBox2D(cz));
          if (d < 2.0) {
            envScore -= 18;
            violations.push({
              id: `env-moon-01-buf-${lock.id}-${cz.id}`,
              ruleId: 'ENV-MOON-01',
              category: 'environmentPreparedness',
              severity: 'moderate',
              title: 'Lunar dust buffer below 2.0 m',
              description: `${cz.label} is ${d.toFixed(2)} m from ${lock.label}; lunar regolith dust requires >= 2.0 m separation.`,
              fixSuggestion: `Increase buffer between ${lock.label} and ${cz.label} to >= 2.0 m.`,
              affectedIds: [lock.id, cz.id],
              affectedNames: [lock.label, cz.label],
              measurement: `${d.toFixed(2)} m`,
              threshold: '>= 2.0 m',
              evaluationStatus: 'evaluated',
            });
          }
        }
      }
    }
    if (days >= 14 && shelters.length === 0) {
      envScore -= 25;
      violations.push({
        id: 'env-moon-02',
        ruleId: 'ENV-MOON-02',
        category: 'environmentPreparedness',
        severity: 'moderate',
        title: 'Lunar radiation shelter recommended',
        description: `Surface stays >= 14 days lack magnetosphere protection; include a Radiation Shelter.`,
        fixSuggestion: 'Add a Radiation Shelter compartment.',
        affectedIds: activeModules[0] ? [activeModules[0].id] : [],
        affectedNames: activeModules[0] ? [activeModules[0].name] : [],
        evaluationStatus: 'evaluated',
        fixAction: activeModules[0]
          ? {
              type: 'add_zone',
              label: 'Add Radiation Shelter',
              moduleId: activeModules[0].id,
              zoneType: 'radiation_shelter',
            }
          : undefined,
      });
    }
  } else if (mission.environment === 'mars') {
    if (airlocks.length === 0) {
      envScore -= 40;
      violations.push({
        id: 'env-mars-01-missing',
        ruleId: 'ENV-MARS-01',
        category: 'environmentPreparedness',
        severity: 'major',
        title: 'Martian EVA airlock required',
        description: 'Martian surface habitats require a suitport/airlock for perchlorate dust mitigation.',
        fixSuggestion: 'Install an EVA Airlock compartment.',
        affectedIds: activeModules[0] ? [activeModules[0].id] : [],
        affectedNames: activeModules[0] ? [activeModules[0].name] : [],
        evaluationStatus: 'evaluated',
        fixAction: activeModules[0]
          ? {
              type: 'add_zone',
              label: 'Add EVA Airlock',
              moduleId: activeModules[0].id,
              zoneType: 'airlock',
            }
          : undefined,
      });
    } else {
      for (const lock of airlocks) {
        const lockBox = getZoneBox2D(lock);
        const cleanZones = activeZones.filter(
          (z) =>
            z.moduleId === lock.moduleId &&
            (z.type === 'sleep' || z.type === 'food' || z.type === 'medical')
        );
        for (const cz of cleanZones) {
          const d = edgeDistance2D(lockBox, getZoneBox2D(cz));
          if (d < 1.8) {
            envScore -= 18;
            violations.push({
              id: `env-mars-01-buf-${lock.id}-${cz.id}`,
              ruleId: 'ENV-MARS-01',
              category: 'environmentPreparedness',
              severity: 'moderate',
              title: 'Martian perchlorate dust buffer below 1.8 m',
              description: `${cz.label} is ${d.toFixed(2)} m from ${lock.label}; maintain >= 1.8 m clean separation.`,
              fixSuggestion: `Separate ${lock.label} and ${cz.label} by at least 1.8 m.`,
              affectedIds: [lock.id, cz.id],
              affectedNames: [lock.label, cz.label],
              measurement: `${d.toFixed(2)} m`,
              threshold: '>= 1.8 m',
              evaluationStatus: 'evaluated',
            });
          }
        }
      }
    }
    if (days >= rules.thresholds.requireRadiationShelterDays && shelters.length === 0) {
      envScore -= 28;
      violations.push({
        id: 'env-mars-02',
        ruleId: 'ENV-MARS-02',
        category: 'environmentPreparedness',
        severity: 'moderate',
        title: 'Martian radiation shelter missing',
        description: `Long-duration Mars stays (>= ${rules.thresholds.requireRadiationShelterDays} days) require a storm shelter.`,
        fixSuggestion: 'Install a Radiation Shelter compartment.',
        affectedIds: activeModules[0] ? [activeModules[0].id] : [],
        affectedNames: activeModules[0] ? [activeModules[0].name] : [],
        evaluationStatus: 'evaluated',
        fixAction: activeModules[0]
          ? {
              type: 'add_zone',
              label: 'Add Radiation Shelter',
              moduleId: activeModules[0].id,
              zoneType: 'radiation_shelter',
            }
          : undefined,
      });
    }
  }

  const categoryScores: Record<RuleCategoryKey, number> = {
    spaceVolume: clampScore(spaceScore),
    crewCapacity: clampScore(capacityScore),
    adjacencyNoise: clampScore(adjacencyScore),
    egressRoutes: clampScore(egressScore),
    geometryCollision: clampScore(geometryScore),
    lifeSupportSystems: clampScore(lifeSupportScore),
    resilienceRedundancy: clampScore(resilienceScore),
    environmentPreparedness: clampScore(envScore),
  };

  // Weighted sum
  const w = rules.weights;
  const totalWeight = Object.values(w).reduce((a, b) => a + b, 0) || 100;
  let overallScore = Math.round(
    (categoryScores.spaceVolume * w.spaceVolume +
      categoryScores.crewCapacity * w.crewCapacity +
      categoryScores.adjacencyNoise * w.adjacencyNoise +
      categoryScores.egressRoutes * w.egressRoutes +
      categoryScores.geometryCollision * w.geometryCollision +
      categoryScores.lifeSupportSystems * w.lifeSupportSystems +
      categoryScores.resilienceRedundancy * w.resilienceRedundancy +
      categoryScores.environmentPreparedness * w.environmentPreparedness) /
      totalWeight
  );

  // Hard-fail score caps in strict order
  let hardCapApplied: string | undefined;
  const hasGeoFail = violations.some(
    (v) => v.ruleId === 'GEO-001' || v.ruleId === 'GEO-002'
  );
  const criticalCount = violations.filter((v) => v.severity === 'critical').length;
  const majorCount = violations.filter((v) => v.severity === 'major').length;

  if (activeModules.length === 0) {
    overallScore = 0;
    hardCapApplied = 'No active pressurized modules';
  } else if (routes.reachableExitCount === 0) {
    overallScore = Math.min(overallScore, 15);
    hardCapApplied = 'Capped at 15% (0 reachable exits)';
  } else if (hasGeoFail) {
    overallScore = Math.min(overallScore, 25);
    hardCapApplied = 'Capped at 25% (collision or hull breach)';
  } else if (criticalCount > 0) {
    overallScore = Math.min(overallScore, 45);
    hardCapApplied = 'Capped at 45% (critical violation)';
  } else if (majorCount >= 2 || congestionCount >= 2) {
    overallScore = Math.min(overallScore, 74);
    hardCapApplied = 'Capped at 74% (multiple major/congestion issues)';
  }

  const normalOpsScore = clampScore(
    categoryScores.spaceVolume * 0.25 +
      categoryScores.crewCapacity * 0.3 +
      categoryScores.geometryCollision * 0.25 +
      categoryScores.adjacencyNoise * 0.2
  );

  const emergencyResilienceScore = clampScore(
    categoryScores.egressRoutes * 0.55 +
      categoryScores.resilienceRedundancy * 0.3 +
      Math.max(0, categoryScores.environmentPreparedness) * 0.15
  );

  const totalChecks = evaluatedCount + missingInputCount + notModelledCount;
  const coveragePercent =
    totalChecks > 0 ? Math.round((evaluatedCount / totalChecks) * 100) : 100;

  // Sort violations by severity: critical > major > moderate > info
  const sevRank: Record<RuleViolation['severity'], number> = {
    critical: 0,
    major: 1,
    moderate: 2,
    info: 3,
  };
  violations.sort((a, b) => sevRank[a.severity] - sevRank[b.severity]);

  return {
    overallScore: clampScore(overallScore),
    normalOpsScore,
    emergencyResilienceScore,
    categoryScores,
    violations,
    totalGrossVolumeM3,
    netHabitableVolumeM3,
    nhvPerCrewM3,
    requiredNhvPerCrewM3,
    totalBerths,
    requiredBerths: crew,
    activeModuleCount: activeModules.length,
    reachableExitCount: routes.reachableExitCount,
    independentPathCount: routes.independentPathCount,
    zoneCapacities,
    assessmentCoverage: {
      evaluatedCount,
      missingInputCount,
      notModelledCount,
      coveragePercent,
    },
    hardCapApplied,
  };
}

export function findFreePlacementInModule(
  mod: HabitatModule,
  existingZones: Zone[],
  length: number,
  width: number
): { x: number; z: number } | null {
  const env = getModuleUsableEnvelope(mod);
  const modZones = existingZones.filter((z) => z.moduleId === mod.id);
  const step = 0.25;

  for (let z = -env.halfW + width / 2 + 0.15; z <= env.halfW - width / 2 - 0.15; z += step) {
    for (let x = -env.halfL + length / 2 + 0.15; x <= env.halfL - length / 2 - 0.15; x += step) {
      const candidate: Zone = {
        id: 'probe',
        moduleId: mod.id,
        type: 'storage',
        label: 'probe',
        x,
        y: 0,
        z,
        length,
        width,
        height: 2.0,
        rotationDeg: 0,
        noiseLevel: 'quiet',
      };
      const overlaps = modZones.some((other) => {
        const a = getZoneBox2D(candidate);
        const b = getZoneBox2D(other);
        const ox = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
        const oz = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ);
        return ox > 0.05 && oz > 0.05;
      });
      if (!overlaps) {
        return { x: Number(x.toFixed(2)), z: Number(z.toFixed(2)) };
      }
    }
  }
  return { x: 0, z: 0 };
}

export function applyDeterministicFix(
  design: HabitatDesign,
  fixAction: FixAction
): HabitatDesign {
  const next = structuredClone(design);
  next.updatedAt = new Date().toISOString();

  if (fixAction.type === 'relocate_zone' && fixAction.zoneId) {
    const z = next.zones.find((item) => item.id === fixAction.zoneId);
    const mod = next.modules.find((m) => m.id === (fixAction.moduleId ?? z?.moduleId));
    if (z && mod) {
      const env = getModuleUsableEnvelope(mod);
      const { effLen, effWid } = getEffectiveFootprint(z);
      const tx = fixAction.targetX ?? z.x;
      const tz = fixAction.targetZ ?? z.z;

      const candidateX = Math.max(-env.halfL + effLen / 2 + 0.1, Math.min(env.halfL - effLen / 2 - 0.1, tx));
      const candidateZ = Math.max(-env.halfW + effWid / 2 + 0.1, Math.min(env.halfW - effWid / 2 - 0.1, tz));

      // Check if candidate spot collides; if so, find clean slot
      const others = next.zones.filter((o) => o.id !== z.id);
      const testZone = { ...z, x: candidateX, z: candidateZ };
      const collides = others.some((o) => {
        if (o.moduleId !== z.moduleId) return false;
        const a = getZoneBox2D(testZone);
        const b = getZoneBox2D(o);
        return (
          Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX) > 0.04 &&
          Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ) > 0.04
        );
      });

      if (!collides) {
        z.x = Number(candidateX.toFixed(2));
        z.z = Number(candidateZ.toFixed(2));
      } else {
        const free = findFreePlacementInModule(mod, others, effLen, effWid);
        if (free) {
          z.x = free.x;
          z.z = free.z;
        }
      }
    }
  } else if (fixAction.type === 'add_berths' && fixAction.zoneId) {
    const z = next.zones.find((item) => item.id === fixAction.zoneId);
    const mod = next.modules.find((m) => m.id === z?.moduleId);
    if (z && mod) {
      z.stackedLevels = 2;
      z.height = Math.max(z.height, 2.4);
      const env = getModuleUsableEnvelope(mod);
      const neededCols = Math.ceil(next.mission.crewSize / 2);
      const targetLen = Math.min(env.halfL * 1.4, Math.max(z.length, neededCols * 1.3));
      z.length = Number(targetLen.toFixed(2));
      z.x = Number(
        Math.max(-env.halfL + z.length / 2 + 0.15, Math.min(env.halfL - z.length / 2 - 0.15, z.x)).toFixed(2)
      );
    }
  } else if (fixAction.type === 'add_zone' && fixAction.zoneType) {
    const mod =
      next.modules.find((m) => m.id === fixAction.moduleId) ??
      next.modules.find((m) => m.status === 'active');
    if (mod) {
      const cat = ZONE_CATALOG[fixAction.zoneType];
      const free = findFreePlacementInModule(
        mod,
        next.zones,
        cat.defaultLength,
        cat.defaultWidth
      );
      next.zones.push({
        id: makeUid('zone'),
        moduleId: mod.id,
        type: fixAction.zoneType,
        label: cat.label,
        x: free?.x ?? 0,
        y: 0,
        z: free?.z ?? 0,
        length: cat.defaultLength,
        width: cat.defaultWidth,
        height: cat.defaultHeight,
        rotationDeg: 0,
        noiseLevel: cat.noiseLevel,
      });
    }
  } else if (fixAction.type === 'add_hatch' && fixAction.moduleId) {
    const mod = next.modules.find((m) => m.id === fixAction.moduleId);
    if (mod) {
      next.hatches.push({
        id: makeUid('hatch'),
        moduleId: mod.id,
        wallSide: fixAction.wallSide ?? 'east',
        offsetAlongWall: 0,
        width: 1.2,
        height: 2.0,
        clearanceDepth: 1.4,
        kind: 'external_exit',
        status: 'open',
      });
    }
  }

  return next;
}
