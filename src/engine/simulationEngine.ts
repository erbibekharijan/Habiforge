import { evaluateHabitatDesign, findValidPlacementInModule } from '@/src/engine/scoringEngine';
import {
  HabitatDesign,
  SimulationConfig,
  SimulationResult,
} from '@/src/types/habitat';

/**
 * Snapshot-based deterministic stress-test simulator.
 * Never mutates the baseline design. Computes exact model consequences and clearly
 * labels unconfigured or qualitative phenomena.
 */
export function runHabitatSimulation(
  baseline: HabitatDesign,
  config: SimulationConfig
): SimulationResult {
  const baselineScore = evaluateHabitatDesign(baseline);
  const post: HabitatDesign = structuredClone(baseline);
  post.updatedAt = new Date().toISOString();

  const lostModules: string[] = [];
  const lostZones: { id: string; name: string; type: HabitatDesign['zones'][number]['type'] }[] = [];
  const remainingBackups: string[] = [];
  const criticalConsequences: string[] = [];
  const uncalculableMetrics: string[] = [];
  const qualitativeNotes: string[] = [];
  const assumptions: string[] = [
    'Simulations execute against a temporary snapshot; baseline layout remains untouched.',
    'Structural damage, fire isolation, and hull breach are evaluated via compartment & dependency graph state, not transient CFD/thermo-chemistry.',
  ];

  const isWholeHabitat = config.targetModuleId === '__all__';
  const targetMod =
    !isWholeHabitat
      ? post.modules.find((m) => m.id === config.targetModuleId) ?? post.modules[0]
      : undefined;
  const affectedModules = isWholeHabitat
    ? [...post.modules]
    : targetMod
    ? [targetMod]
    : [];
  const targetHatch =
    post.hatches.find((h) => h.id === config.targetHatchId) ?? post.hatches[0];

  let scenarioTitle = 'Stress-Test Simulation';

  switch (config.scenario) {
    case 'module_detachment': {
      scenarioTitle = isWholeHabitat
        ? 'Catastrophic Loss of All Modules'
        : `Module Detachment / Loss (${targetMod?.name ?? 'Module'})`;
      const affectedIds = new Set(affectedModules.map((m) => m.id));
      affectedModules.forEach((m) => lostModules.push(m.name));
      post.zones
        .filter((z) => affectedIds.has(z.moduleId))
        .forEach((z) => lostZones.push({ id: z.id, name: z.name, type: z.type }));
      post.modules = post.modules.filter((m) => !affectedIds.has(m.id));
      post.zones = post.zones.filter((z) => !affectedIds.has(z.moduleId));
      post.hatches = post.hatches.filter((h) => !affectedIds.has(h.moduleId));
      post.connections = post.connections.filter(
        (c) => !affectedIds.has(c.fromModuleId) && !affectedIds.has(c.toModuleId)
      );
      post.hatches.forEach((h) => {
        if (h.connectsToModuleId && affectedIds.has(h.connectsToModuleId)) {
          h.status = 'closed';
          h.connectsToModuleId = undefined;
        }
      });
      qualitativeNotes.push(
        isWholeHabitat
          ? 'All habitat modules detached; zero pressurized volume or life support remains.'
          : `${targetMod?.name ?? 'Module'} separated cleanly; surviving bulkhead hatches sealed automatically.`
      );
      break;
    }

    case 'module_fire': {
      scenarioTitle = isWholeHabitat
        ? 'Total Habitat Fire (All Modules)'
        : `Fire & Compartment Isolation (${targetMod?.name ?? 'Module'})`;
      const affectedIds = new Set(affectedModules.map((m) => m.id));
      for (const m of affectedModules) {
        m.isolated = true;
        m.damaged = true;
        lostModules.push(`${m.name} (fire loss)`);
      }
      post.zones
        .filter((z) => affectedIds.has(z.moduleId))
        .forEach((z) => lostZones.push({ id: z.id, name: z.name, type: z.type }));
      post.hatches.forEach((h) => {
        if (affectedIds.has(h.moduleId)) {
          h.status = 'failed';
        }
      });
      post.connections.forEach((c) => {
        if (affectedIds.has(c.fromModuleId) || affectedIds.has(c.toModuleId)) {
          c.status = 'closed';
        }
      });
      qualitativeNotes.push(
        isWholeHabitat
          ? 'Catastrophic habitat-wide fire compromises every pressurized compartment, destroying crew berths and external egress.'
          : `Fire isolation seals inter-module bulkhead hatches and takes all ${lostZones.length} compartment(s) inside ${targetMod?.name ?? 'the module'} offline.`
      );
      break;
    }

    case 'hatch_failure': {
      scenarioTitle = `Hatch / Passage Failure (${targetHatch?.name ?? 'Hatch'})`;
      if (targetHatch) {
        targetHatch.status = 'failed';
        post.connections.forEach((c) => {
          if (c.fromHatchId === targetHatch.id || c.toHatchId === targetHatch.id) {
            c.status = 'failed';
            const otherHatchId =
              c.fromHatchId === targetHatch.id ? c.toHatchId : c.fromHatchId;
            const otherHatch = post.hatches.find((h) => h.id === otherHatchId);
            if (otherHatch) otherHatch.status = 'closed';
          }
        });
        qualitativeNotes.push(
          targetHatch.kind === 'internal_hatch'
            ? `Internal transfer hatch ${targetHatch.name} jammed closed, severing inter-module crew circulation.`
            : `External exit ${targetHatch.name} failed sealed, removing one evacuation path.`
        );
      }
      break;
    }

    case 'evacuation_egress': {
      scenarioTitle =
        post.mission.environment === 'orbit'
          ? `Orbital Return-Vehicle Evacuation (${targetHatch?.name ?? 'Docking Hatch'})`
          : `Surface Habitat Evacuation & Blocked Exit (${targetHatch?.name ?? 'Airlock Exit'})`;
      if (targetHatch) {
        targetHatch.status = 'blocked';
        post.connections.forEach((c) => {
          if (c.fromHatchId === targetHatch.id || c.toHatchId === targetHatch.id) {
            c.status = 'blocked';
          }
        });
      }
      qualitativeNotes.push(
        post.mission.environment === 'orbit'
          ? 'In microgravity orbit, crew must reach an unblocked return-craft docking hatch without floating obstructions.'
          : 'On a planetary surface, suit-donning airlock clearance and rover egress remain reachable only if secondary exits stay clear.'
      );
      break;
    }

    case 'oxygen_failure': {
      scenarioTitle =
        post.mission.environment === 'mars'
          ? 'MOXIE / Sabatier & ECLSS Oxygen Loop Failure'
          : 'Oxygen / Atmosphere Supply Failure';
      post.activeHazards = { ...post.activeHazards, oxygenLoopFailed: true };
      const lsZones = post.zones.filter((z) => z.type === 'life_support');
      if (lsZones.length > 0) {
        const failedList = isWholeHabitat
          ? lsZones
          : [(targetMod && lsZones.find((z) => z.moduleId === targetMod.id)) ?? lsZones[0]];
        for (const failedLs of failedList) {
          failedLs.supportedCrewRating = 0;
          lostZones.push({
            id: failedLs.id,
            name: `${failedLs.name} (failed)`,
            type: failedLs.type,
          });
        }
        const remainingLs = lsZones.filter((z) => !failedList.some((f) => f.id === z.id));
        if (remainingLs.length > 0) {
          qualitativeNotes.push(
            `Backup ECLSS unit (${remainingLs[0].name}) remains online for partial atmosphere scrubbing.`
          );
        }
      }
      if (
        post.mission.oxygenReserveKg !== undefined &&
        post.mission.oxygenConsumptionKgPerCrewDay !== undefined &&
        post.mission.oxygenConsumptionKgPerCrewDay > 0
      ) {
        const reserveDays =
          post.mission.oxygenReserveKg /
          (post.mission.crewSize * post.mission.oxygenConsumptionKgPerCrewDay);
        qualitativeNotes.push(
          `Configured O₂ reserve (${post.mission.oxygenReserveKg} kg at ${post.mission.oxygenConsumptionKgPerCrewDay} kg/crew·day) supports ~${reserveDays.toFixed(1)} days before depletion.`
        );
      } else {
        uncalculableMetrics.push(
          'O₂ reserve countdown: Configure oxygen reserve (kg) and daily rate in Settings to compute exact days remaining.'
        );
      }
      break;
    }

    case 'power_failure': {
      scenarioTitle =
        post.mission.environment === 'moon'
          ? '14-Day Lunar Night Power Bus Depletion'
          : post.mission.environment === 'mars'
          ? 'Global Martian Dust Storm Solar Drop'
          : 'Orbital Solar Wing & Power Bus Failure';
      post.activeHazards = { ...post.activeHazards, powerBusFailed: true };
      const powerZones = post.zones.filter((z) => z.type === 'power');
      if (powerZones.length > 0) {
        const failedList = isWholeHabitat
          ? powerZones
          : [(targetMod && powerZones.find((z) => z.moduleId === targetMod.id)) ?? powerZones[0]];
        for (const failedPower of failedList) {
          failedPower.powerOutputKw = 0;
          lostZones.push({
            id: failedPower.id,
            name: `${failedPower.name} (offline)`,
            type: failedPower.type,
          });
        }
      }
      if (
        post.mission.batteryReserveKwh !== undefined &&
        post.mission.powerLoadKw !== undefined &&
        post.mission.powerLoadKw > 0
      ) {
        const hours = post.mission.batteryReserveKwh / post.mission.powerLoadKw;
        qualitativeNotes.push(
          `Battery bank (${post.mission.batteryReserveKwh} kWh / ${post.mission.powerLoadKw} kW load) yields ~${hours.toFixed(1)} hours reserve before deep-discharge.`
        );
      } else {
        qualitativeNotes.push(
          post.mission.environment === 'moon'
            ? '354-hour lunar night requires high-capacity batteries or nuclear/fuel-cell backup.'
            : post.mission.environment === 'mars'
            ? 'Fine Martian dust coats arrays for weeks during planet-wide storms; load-shedding is required.'
            : 'Thermal heaters and CO₂ scrubbers lose primary bus during orbital eclipse windows.'
        );
      }
      break;
    }

    case 'water_failure': {
      scenarioTitle = 'Water Recycling / Leak Failure';
      post.activeHazards = {
        ...post.activeHazards,
        waterLoopFailed: true,
        waterLoopEfficiency: 0,
      };
      if (
        post.mission.waterReserveLiters !== undefined &&
        post.mission.waterConsumptionLitersPerCrewDay !== undefined &&
        post.mission.waterConsumptionLitersPerCrewDay > 0
      ) {
        const days =
          post.mission.waterReserveLiters /
          (post.mission.crewSize * post.mission.waterConsumptionLitersPerCrewDay);
        qualitativeNotes.push(
          `Open-loop potable reserve (${post.mission.waterReserveLiters} L) covers ~${days.toFixed(1)} days without closed-loop recycling (target ${post.mission.durationDays}d).`
        );
      } else {
        uncalculableMetrics.push(
          'Potable water reserve duration: Configure water reserve (L) and daily consumption in Settings.'
        );
      }
      break;
    }

    case 'radiation_storm': {
      scenarioTitle =
        post.mission.environment === 'orbit'
          ? 'Solar Particle Event (Low-Magnetosphere Orbit)'
          : post.mission.environment === 'moon'
          ? 'Lunar Surface Solar Flare Storm'
          : 'Martian Surface GCR / Solar Particle Event';
      post.activeHazards = {
        ...post.activeHazards,
        radiationStormActive: true,
        stormSeverity: 'severe',
      };
      const shelters = post.zones.filter((z) => {
        const m = post.modules.find((mod) => mod.id === z.moduleId);
        return z.type === 'radiation_shelter' && m && !m.damaged && !m.isolated;
      });
      const shelterCap = shelters.reduce(
        (sum, s) => sum + Math.max(1, Math.floor((s.length * s.width) / 0.65)),
        0
      );
      if (shelters.length === 0) {
        criticalConsequences.push(
          `No designated Radiation Shelter exists for ${post.mission.environment.toUpperCase()} storm protection.`
        );
      } else if (shelterCap < post.mission.crewSize) {
        criticalConsequences.push(
          `Radiation Shelter capacity (${shelterCap} crew) is below crew size (${post.mission.crewSize}); ${post.mission.crewSize - shelterCap} crew exposed during peak SPE flux.`
        );
      } else {
        qualitativeNotes.push(
          `Designated shelter (${shelters[0].name}) accommodates ${shelterCap}/${post.mission.crewSize} crew during the solar storm.`
        );
      }
      break;
    }

    case 'hull_breach': {
      scenarioTitle =
        post.mission.environment === 'orbit'
          ? isWholeHabitat
            ? 'Orbital Debris Swarm Breach (All Modules)'
            : `Micrometeoroid Hull Breach (${targetMod?.name ?? 'Module'})`
          : isWholeHabitat
          ? 'Total Surface Habitat Seal Failure'
          : `${post.mission.environment === 'moon' ? 'Lunar Dust Seal' : 'Perchlorate Airlock'} & Hull Breach (${targetMod?.name ?? 'Module'})`;
      const affectedIds = new Set(affectedModules.map((m) => m.id));
      for (const m of affectedModules) {
        m.damaged = true;
        m.isolated = true;
        lostModules.push(`${m.name} (breached)`);
      }
      post.zones
        .filter((z) => affectedIds.has(z.moduleId))
        .forEach((z) => lostZones.push({ id: z.id, name: z.name, type: z.type }));
      post.hatches.forEach((h) => {
        if (affectedIds.has(h.moduleId)) h.status = 'failed';
      });
      post.connections.forEach((c) => {
        if (affectedIds.has(c.fromModuleId) || affectedIds.has(c.toModuleId)) {
          c.status = 'closed';
        }
      });
      qualitativeNotes.push(
        post.mission.environment === 'orbit'
          ? 'Space vacuum causes instant depressurization; inter-module bulkhead hatches slam shut to save surviving modules.'
          : 'Thin planetary atmosphere breach lets toxic/abrasive regolith enter the compromised shell, requiring full isolation.'
      );
      break;
    }

    case 'crew_mission_increase': {
      const oldCrew = Math.max(1, post.mission.crewSize);
      const extraCrew = Math.max(1, config.extraCrew ?? Math.max(2, Math.ceil(oldCrew * 0.5)));
      const extraDays = Math.max(10, config.extraDays ?? 90);
      const newCrew = oldCrew + extraCrew;
      scenarioTitle = `Crew / Duration Surge (+${extraCrew} crew → ${newCrew}, +${extraDays} days)`;
      post.mission.crewSize = newCrew;
      post.mission.durationDays += extraDays;
      if (post.mission.powerLoadKw !== undefined) {
        post.mission.powerLoadKw = Number(
          (post.mission.powerLoadKw * (newCrew / oldCrew)).toFixed(1)
        );
      }
      qualitativeNotes.push(
        `Crew rotation overlap increases total demand from ${oldCrew} to ${newCrew} crew (+${extraDays} days), straining sleep berths, ECLSS, electrical load, O₂, and potable water reserves.`
      );
      break;
    }

    case 'multi_failure': {
      scenarioTitle = isWholeHabitat ? 'Total Habitat Multi-Failure Cascade' : 'Multi-Failure Cascade';
      const events = config.cascadeEvents ?? ['fire', 'hatch_fail', 'power_loss'];
      const affectedIds = new Set(affectedModules.map((m) => m.id));
      const seenLostZones = new Set<string>();
      if (events.includes('fire')) {
        for (const m of affectedModules) {
          m.isolated = true;
          m.damaged = true;
          lostModules.push(`${m.name} (fire isolated)`);
        }
        post.zones
          .filter((z) => affectedIds.has(z.moduleId))
          .forEach((z) => {
            if (!seenLostZones.has(z.id)) {
              seenLostZones.add(z.id);
              lostZones.push({ id: z.id, name: z.name, type: z.type });
            }
          });
        post.hatches.forEach((h) => {
          if (affectedIds.has(h.moduleId)) h.status = 'failed';
        });
        post.connections.forEach((c) => {
          if (affectedIds.has(c.fromModuleId) || affectedIds.has(c.toModuleId)) {
            c.status = 'closed';
          }
        });
      }
      if (events.includes('detach')) {
        post.zones
          .filter((z) => affectedIds.has(z.moduleId))
          .forEach((z) => {
            if (!seenLostZones.has(z.id)) {
              seenLostZones.add(z.id);
              lostZones.push({ id: z.id, name: z.name, type: z.type });
            }
          });
        post.modules = post.modules.filter((m) => !affectedIds.has(m.id));
        post.zones = post.zones.filter((z) => !affectedIds.has(z.moduleId));
        post.hatches = post.hatches.filter((h) => !affectedIds.has(h.moduleId));
        post.connections = post.connections.filter(
          (c) => !affectedIds.has(c.fromModuleId) && !affectedIds.has(c.toModuleId)
        );
      }
      if (events.includes('hatch_fail') && targetHatch) {
        targetHatch.status = 'failed';
        post.connections.forEach((c) => {
          if (c.fromHatchId === targetHatch.id || c.toHatchId === targetHatch.id) {
            c.status = 'failed';
          }
        });
      }
      if (events.includes('power_loss')) {
        post.activeHazards = { ...post.activeHazards, powerBusFailed: true };
        post.zones
          .filter((z) => z.type === 'power')
          .forEach((z) => {
            z.powerOutputKw = 0;
          });
      }
      break;
    }
  }

  const postEventScore = evaluateHabitatDesign(post);

  // Compute disconnected active modules & true surviving backups (never count damaged/isolated modules!)
  const disconnectedModules = post.modules
    .filter(
      (m) =>
        !m.damaged &&
        !m.isolated &&
        postEventScore.routeResults.some((r) => r.moduleId === m.id && !r.isReachable)
    )
    .map((m) => m.name);

  if (postEventScore.sleepAvailable > 0) {
    remainingBackups.push(
      `Remaining Sleep capacity: ${postEventScore.sleepAvailable} / ${postEventScore.sleepRequired} crew`
    );
  } else {
    remainingBackups.push(`Remaining Sleep capacity: 0 / ${postEventScore.sleepRequired} crew (TOTAL LOSS)`);
  }
  if (postEventScore.medicalAvailable > 0) {
    remainingBackups.push(`Medical bay operational (${postEventScore.medicalAvailable} position)`);
  } else {
    remainingBackups.push('Medical bay: 0 operational');
  }
  const activeExits = post.hatches.filter((h) => {
    const mod = post.modules.find((m) => m.id === h.moduleId);
    return (
      h.kind === 'external_exit' &&
      h.status === 'open' &&
      Boolean(mod && !mod.damaged && !mod.isolated) &&
      !postEventScore.blockedHatchIds.includes(h.id)
    );
  });
  remainingBackups.push(`Reachable external exits: ${activeExits.length}`);

  if (activeExits.length === 0) {
    criticalConsequences.push('NO REACHABLE EXTERNAL EXITS (0) — crew has no evacuation path.');
  }
  if (postEventScore.sleepAvailable < postEventScore.sleepRequired) {
    criticalConsequences.push(
      `Sleep deficit: ${postEventScore.sleepAvailable} valid berths for ${postEventScore.sleepRequired} crew.`
    );
  }
  if (disconnectedModules.length > 0) {
    criticalConsequences.push(
      `Isolated active modules with no reachable exit: ${disconnectedModules.join(', ')}.`
    );
  }
  const hasPartitionedMods = postEventScore.issues.some(
    (i) => i.id === 'issue-egress-partitioned'
  );
  if (hasPartitionedMods) {
    criticalConsequences.push(
      'Internal transfer passage severed — crew cannot circulate between modules without external EVA.'
    );
  }
  if (lostZones.length > 0) {
    criticalConsequences.push(
      `Lost functions: ${lostZones.map((z) => z.name).join(', ')}.`
    );
  }

  // Build deterministic recovery options
  const recoveryOptions: SimulationResult['recoveryOptions'] = [];

  if (
    baseline.modules.length >= 2 &&
    (config.scenario === 'module_detachment' || config.scenario === 'module_fire' || config.scenario === 'hull_breach')
  ) {
    const rebalanced = structuredClone(baseline);
    rebalanced.name = `${baseline.name} (Distributed Recovery)`;
    const survivingMod = rebalanced.modules.find((m) => m.id !== targetMod?.id);
    if (survivingMod) {
      const spot = findValidPlacementInModule(rebalanced, survivingMod.id, 2.6, 2.0, 2.4);
      if (spot) {
        rebalanced.zones.push({
          id: `zone-sleep-backup-${Date.now().toString(36)}`,
          moduleId: survivingMod.id,
          type: 'sleep',
          name: 'Backup Sleep Pods',
          x: spot.x,
          y: 0,
          z: spot.z,
          length: 2.6,
          width: 2.0,
          height: 2.4,
          rotationDeg: 0,
          berthConfig: {
            berthLength: 2.0,
            berthWidth: 0.9,
            berthHeight: 1.0,
            accessClearance: 0.5,
            allowStacking: true,
            stackedLevels: 2,
          },
        });
      }
    }
    recoveryOptions.push({
      id: 'rec-distribute-sleep',
      title: 'Distribute Backup Sleep Pods to Surviving Module',
      description: `Adds contingency sleeping berths inside ${survivingMod?.name ?? 'surviving module'} so module loss does not drop capacity to 0.`,
      recoveredDesign: rebalanced,
      recoveredScore: evaluateHabitatDesign(rebalanced),
    });
  }

  if (config.scenario === 'hatch_failure' || config.scenario === 'evacuation_egress') {
    const dualExitDesign = structuredClone(baseline);
    dualExitDesign.name = `${baseline.name} (Dual-Egress Upgrade)`;
    const otherMod = dualExitDesign.modules.find((m) => m.id !== targetHatch?.moduleId) ?? dualExitDesign.modules[0];
    if (otherMod) {
      dualExitDesign.hatches.push({
        id: `hatch-recovery-${Date.now().toString(36)}`,
        moduleId: otherMod.id,
        name: 'Auxiliary Emergency Hatch',
        kind: 'external_exit',
        wall: 'south',
        offset: 0,
        width: 1.2,
        clearanceDepth: 1.1,
        status: 'open',
      });
    }
    recoveryOptions.push({
      id: 'rec-add-exit',
      title: 'Add Auxiliary External Emergency Hatch',
      description: `Installs an independent external exit on ${otherMod?.name ?? 'habitat'} for redundant egress.`,
      recoveredDesign: dualExitDesign,
      recoveredScore: evaluateHabitatDesign(dualExitDesign),
    });
  }

  if (config.scenario === 'crew_mission_increase') {
    const surgeReady = structuredClone(post);
    delete surgeReady.activeHazards;
    surgeReady.name = `${baseline.name} (Surge-Ready Variant)`;
    for (const mod of surgeReady.modules) {
      const spot = findValidPlacementInModule(surgeReady, mod.id, 2.4, 2.0, 2.4);
      if (spot) {
        surgeReady.zones.push({
          id: `zone-sleep-surge-${Date.now().toString(36)}`,
          moduleId: mod.id,
          type: 'sleep',
          name: 'Surge Crew Berths',
          x: spot.x,
          y: 0,
          z: spot.z,
          length: 2.4,
          width: 2.0,
          height: 2.4,
          rotationDeg: 0,
          berthConfig: {
            berthLength: 2.0,
            berthWidth: 0.9,
            berthHeight: 1.0,
            accessClearance: 0.5,
            allowStacking: true,
            stackedLevels: 2,
          },
        });
        break;
      }
    }
    surgeReady.zones.forEach((z) => {
      if (z.type === 'life_support') {
        z.supportedCrewRating = surgeReady.mission.crewSize;
      }
    });
    recoveryOptions.push({
      id: 'rec-surge-capacity',
      title: 'Add Overflow Sleep Pods & Upgrade ECLSS Rating',
      description: `Installs surge sleeping pods and upgrades ECLSS rating for ${surgeReady.mission.crewSize} crew.`,
      recoveredDesign: surgeReady,
      recoveredScore: evaluateHabitatDesign(surgeReady),
    });
  }

  const mitigationActions: SimulationResult['mitigationActions'] = [];

  if (config.scenario === 'module_fire' || config.scenario === 'hull_breach' || config.scenario === 'multi_failure') {
    if (!isWholeHabitat && targetMod) {
      if (post.modules.length >= 2) {
        mitigationActions.push({
          id: 'mit-detach-module',
          title: `Detach Compromised Module (${targetMod.name})`,
          description:
            config.scenario === 'hull_breach'
              ? `Pyrotechnically sever tunnel locks and jettison ${targetMod.name} so structural strain and regolith/vacuum leak cannot propagate.`
              : `Pyrotechnically undock and jettison ${targetMod.name} from the station stack to stop fire & smoke spread to intact modules.`,
          impactSummary: `Severs ${targetMod.name} & all compartments inside it; seals surviving bulkhead. Station score reflects permanently lost modules.`,
          category: 'detach',
          targetModuleId: targetMod.id,
        });
      }
      mitigationActions.push({
        id: 'mit-vent-seal',
        title: `Seal Bulkhead & Depressurize (${targetMod.name})`,
        description: `Slam inter-module pressure bulkhead shut and vent ${targetMod.name} atmosphere to extinguish microgravity combustion without undocking.`,
        impactSummary: `Isolates smoke/flame inside ${targetMod.name}; all berths and zones in that module remain offline.`,
        category: 'vent',
        targetModuleId: targetMod.id,
      });
      const survivingIntact = post.modules.filter((m) => m.id !== targetMod.id && !m.damaged && !m.isolated);
      const survivingHasExit = post.hatches.some(
        (h) =>
          h.kind === 'external_exit' &&
          h.status === 'open' &&
          survivingIntact.some((m) => m.id === h.moduleId) &&
          !postEventScore.blockedHatchIds.includes(h.id)
      );
      if (survivingIntact.length > 0 && !survivingHasExit) {
        mitigationActions.push({
          id: 'mit-deploy-aux-exit',
          title: `Open Auxiliary Escape Hatch (${survivingIntact[0].name})`,
          description: `Activate emergency bypass exit on surviving ${survivingIntact[0].name} so crew are not trapped behind the sealed fire bulkhead.`,
          impactSummary: `Restores 1 external evacuation exit on ${survivingIntact[0].name}.`,
          category: 'reroute',
          targetModuleId: survivingIntact[0].id,
        });
      }
    } else if (isWholeHabitat) {
      mitigationActions.push({
        id: 'mit-evac-all',
        title: 'Execute Emergency Return-Vehicle Evacuation',
        description:
          'All pressurized modules are compromised. Command immediate crew egress to docked return spacecraft / surface rescue rover.',
        impactSummary: 'Habitat evacuated (0% habitable readiness until ground replacement).',
        category: 'isolate',
      });
    }
  } else if (config.scenario === 'hatch_failure' || config.scenario === 'evacuation_egress') {
    const survivingIntact = post.modules.filter((m) => !m.damaged && !m.isolated);
    if (targetHatch?.kind === 'internal_hatch') {
      mitigationActions.push({
        id: 'mit-bypass-transfer',
        title: `Manual Override on Transfer Hatch (${targetHatch.name})`,
        description: `Engage manual mechanical dogs to unjam ${targetHatch.name} and restore indoor pressurized transit between modules.`,
        impactSummary: 'Re-connects severed habitat modules without requiring EVA transfer.',
        category: 'reroute',
        targetHatchId: targetHatch.id,
      });
    } else if (survivingIntact.length > 0) {
      mitigationActions.push({
        id: 'mit-deploy-aux-exit',
        title: `Seal Failed Hatch & Open Auxiliary Exit`,
        description: `Lock out ${targetHatch?.name ?? 'compromised hatch'} and deploy a secondary emergency egress hatch on ${survivingIntact[0].name}.`,
        impactSummary: 'Restores emergency egress route without touching baseline design.',
        category: 'reroute',
        targetModuleId: survivingIntact[0].id,
      });
    }
  } else if (config.scenario === 'power_failure') {
    mitigationActions.push({
      id: 'mit-shed-loads',
      title: 'Engage Backup Fuel-Cell Bus & Shed Non-Essential Loads',
      description:
        'Isolate faulted power bus, shut down Exercise/Lab payloads, and route emergency fuel-cell power to ECLSS & Medical Bay.',
      impactSummary: 'Restores emergency bus power and reduces electrical load by 25%.',
      category: 'reroute',
    });
  } else if (config.scenario === 'oxygen_failure') {
    mitigationActions.push({
      id: 'mit-backup-o2',
      title: 'Switch to High-Pressure O₂ Reserves & LiOH Scrubbers',
      description:
        'Bypass failed ECLSS rack onto contingency oxygen tanks and portable chemical CO₂ canisters.',
      impactSummary: 'Provides emergency atmosphere scrubbing for crew survival.',
      category: 'reroute',
    });
  } else if (config.scenario === 'water_failure') {
    mitigationActions.push({
      id: 'mit-backup-water',
      title: 'Engage Water Rationing & Condensate Recovery',
      description:
        'Shut down non-essential hygiene water draw and route cabin humidity condensate through emergency filtration.',
      impactSummary: 'Recovers ~60% water efficiency and reduces daily crew draw by 20%.',
      category: 'reroute',
    });
  } else if (config.scenario === 'radiation_storm') {
    const survivingIntact = post.modules.filter((m) => !m.damaged && !m.isolated);
    if (survivingIntact.length > 0) {
      mitigationActions.push({
        id: 'mit-storm-shelter-reconfig',
        title: 'Reinforce Central Stowage / Water-Wall Storm Refuge',
        description:
          'Stack potable water bladders and cargo bags around a central bay to create emergency polyethylene/hydrogen storm shielding for all crew.',
        impactSummary: 'Expands storm shelter refuge capacity to cover full crew during the SPE alert.',
        category: 'reroute',
        targetModuleId: survivingIntact[0].id,
      });
    }
  } else if (config.scenario === 'crew_mission_increase') {
    mitigationActions.push({
      id: 'mit-hot-bunking',
      title: 'Activate 2-Shift Hot-Bunking & Load Rationing',
      description:
        'Schedule alternating 12-hour crew sleep shifts and ration electrical & water consumption during the rotation overlap.',
      impactSummary: 'Increases effective sleep berth scheduling and trims surge load by 15%.',
      category: 'reroute',
    });
  }

  return {
    config,
    scenarioTitle,
    baselineDesign: baseline,
    postEventDesign: post,
    baselineScore,
    postEventScore,
    lostModules,
    lostZones,
    disconnectedModules,
    remainingBackups,
    criticalConsequences,
    uncalculableMetrics,
    qualitativeNotes,
    mitigationActions,
    appliedMitigations: [],
    recoveryOptions,
    assumptions,
  };
}

export function applySimulationMitigation(
  current: SimulationResult,
  actionId: string
): SimulationResult {
  const action = current.mitigationActions.find((a) => a.id === actionId);
  if (!action || action.applied) return current;

  const post: HabitatDesign = structuredClone(current.postEventDesign);
  post.updatedAt = new Date().toISOString();
  const qualitativeNotes = [...current.qualitativeNotes];
  const lostModules = [...current.lostModules];

  if (action.id === 'mit-detach-module' && action.targetModuleId) {
    const target = post.modules.find((m) => m.id === action.targetModuleId);
    if (target) {
      post.modules = post.modules.filter((m) => m.id !== target.id);
      post.zones = post.zones.filter((z) => z.moduleId !== target.id);
      post.hatches = post.hatches.filter((h) => h.moduleId !== target.id);
      post.connections = post.connections.filter(
        (c) => c.fromModuleId !== target.id && c.toModuleId !== target.id
      );
      post.hatches.forEach((h) => {
        if (h.connectsToModuleId === target.id) {
          h.status = 'closed';
          h.connectsToModuleId = undefined;
        }
      });
      if (!lostModules.some((l) => l.includes('detached'))) {
        lostModules.push(`${target.name} (detached & jettisoned)`);
      }
      qualitativeNotes.push(
        `Action Executed: ${target.name} was pyrotechnically detached from the station to stop hazard spread. Surviving bulkhead sealed; habitat score reflects permanently lost modules & compartments.`
      );
    }
  } else if (action.id === 'mit-vent-seal' && action.targetModuleId) {
    const target = post.modules.find((m) => m.id === action.targetModuleId);
    if (target) {
      target.isolated = true;
      target.damaged = true;
      post.connections.forEach((c) => {
        if (c.fromModuleId === target.id || c.toModuleId === target.id) {
          c.status = 'closed';
        }
      });
      qualitativeNotes.push(
        `Action Executed: ${target.name} bulkhead sealed and cabin vented to extinguish fire. Compartments inside remain offline.`
      );
    }
  } else if (action.id === 'mit-deploy-aux-exit' && action.targetModuleId) {
    const targetMod = post.modules.find((m) => m.id === action.targetModuleId && !m.damaged && !m.isolated);
    if (targetMod) {
      post.hatches.push({
        id: `hatch-emergency-${Date.now().toString(36)}`,
        moduleId: targetMod.id,
        name: `${targetMod.name} Emergency Bypass Exit`,
        kind: 'external_exit',
        wall: 'south',
        offset: 0,
        width: 1.2,
        clearanceDepth: 1.2,
        status: 'open',
      });
      qualitativeNotes.push(
        `Action Executed: Auxiliary emergency exit deployed on ${targetMod.name} to restore crew evacuation route.`
      );
    }
  } else if (action.id === 'mit-bypass-transfer' && action.targetHatchId) {
    const th = post.hatches.find((h) => h.id === action.targetHatchId);
    if (th) {
      th.status = 'open';
    }
    post.connections.forEach((c) => {
      if (c.fromHatchId === action.targetHatchId || c.toHatchId === action.targetHatchId) {
        c.status = 'open';
        const other = post.hatches.find(
          (h) => h.id === (c.fromHatchId === action.targetHatchId ? c.toHatchId : c.fromHatchId)
        );
        if (other) other.status = 'open';
      }
    });
    qualitativeNotes.push(
      `Action Executed: Manual mechanical override cleared ${th?.name ?? 'transfer hatch'}, re-establishing unified indoor pressurized circulation.`
    );
  } else if (action.id === 'mit-shed-loads') {
    const pwr = post.zones.find((z) => z.type === 'power');
    if (pwr) {
      pwr.powerOutputKw = Math.max(2, Math.round(post.mission.crewSize * 1.2));
    }
    if (post.mission.powerLoadKw !== undefined) {
      post.mission.powerLoadKw = Number((post.mission.powerLoadKw * 0.75).toFixed(1));
    }
    post.activeHazards = { ...post.activeHazards, powerBusFailed: false };
    qualitativeNotes.push(
      'Action Executed: Non-essential science/exercise loads shed (-25% load); emergency fuel-cell bus keeping ECLSS and Medical online.'
    );
  } else if (action.id === 'mit-backup-o2') {
    const ls = post.zones.find((z) => z.type === 'life_support');
    if (ls) {
      ls.supportedCrewRating = Math.max(1, Math.ceil(post.mission.crewSize * 0.85));
    }
    post.activeHazards = { ...post.activeHazards, oxygenLoopFailed: false };
    qualitativeNotes.push(
      'Action Executed: High-pressure O₂ tanks and portable LiOH CO₂ scrubbers engaged for contingency survival.'
    );
  } else if (action.id === 'mit-backup-water') {
    post.activeHazards = {
      ...post.activeHazards,
      waterLoopFailed: true,
      waterLoopEfficiency: 0.6,
    };
    if (post.mission.waterConsumptionLitersPerCrewDay !== undefined) {
      post.mission.waterConsumptionLitersPerCrewDay = Number(
        (post.mission.waterConsumptionLitersPerCrewDay * 0.8).toFixed(2)
      );
    }
    qualitativeNotes.push(
      'Action Executed: Contingency water rationing (-20% draw) and humidity condensate capture (~60% loop recovery) active.'
    );
  } else if (action.id === 'mit-storm-shelter-reconfig' && action.targetModuleId) {
    post.activeHazards = { ...post.activeHazards, stormShelterReinforced: true };
    const existingShelter = post.zones.find((z) => {
      const m = post.modules.find((mod) => mod.id === z.moduleId);
      return z.type === 'radiation_shelter' && m && !m.damaged && !m.isolated;
    });
    const reqArea = Math.max(2.4, post.mission.crewSize * 0.68);
    if (existingShelter) {
      const candidateLen = Math.max(
        existingShelter.length,
        Number((reqArea / Math.max(1.2, existingShelter.width)).toFixed(1))
      );
      const validSpot = findValidPlacementInModule(
        post,
        existingShelter.moduleId,
        candidateLen,
        existingShelter.width,
        existingShelter.height,
        existingShelter.id
      );
      if (validSpot) {
        existingShelter.length = candidateLen;
        existingShelter.x = validSpot.x;
        existingShelter.z = validSpot.z;
      }
      existingShelter.supportedCrewRating = post.mission.crewSize;
    } else {
      const targetMod = post.modules.find((m) => m.id === action.targetModuleId && !m.damaged && !m.isolated);
      if (targetMod) {
        const spot = findValidPlacementInModule(post, targetMod.id, 2.4, 2.0, 2.2);
        if (spot) {
          post.zones.push({
            id: `zone-storm-refuge-${Date.now().toString(36)}`,
            moduleId: targetMod.id,
            type: 'radiation_shelter',
            name: 'Emergency Water-Wall Storm Refuge',
            x: spot.x,
            y: 0,
            z: spot.z,
            length: 2.4,
            width: 2.0,
            height: 2.2,
            rotationDeg: 0,
            supportedCrewRating: post.mission.crewSize,
          });
        }
      }
    }
    qualitativeNotes.push(
      'Action Executed: Potable water bladders and cargo mass stacked around central bay to shield full crew during the SPE storm.'
    );
  } else if (action.id === 'mit-hot-bunking') {
    post.activeHazards = { ...post.activeHazards, hotBunkingActive: true };
    const sleepZones = post.zones.filter((z) => {
      const m = post.modules.find((mod) => mod.id === z.moduleId);
      return z.type === 'sleep' && m && !m.damaged && !m.isolated;
    });
    if (sleepZones.length === 0) {
      const targetMod = post.modules.find((m) => !m.damaged && !m.isolated);
      if (targetMod) {
        const spot = findValidPlacementInModule(post, targetMod.id, 2.4, 1.85, 2.4);
        if (spot) {
          post.zones.push({
            id: `zone-hotbunk-${Date.now().toString(36)}`,
            moduleId: targetMod.id,
            type: 'sleep',
            name: 'Emergency Hot-Bunk Alcoves',
            x: spot.x,
            y: 0,
            z: spot.z,
            length: 2.4,
            width: 1.85,
            height: 2.4,
            rotationDeg: 0,
            berthConfig: {
              berthLength: 2.0,
              berthWidth: 0.9,
              berthHeight: 1.0,
              accessClearance: 0.5,
              allowStacking: true,
              stackedLevels: 2,
            },
          });
        }
      }
    }
    if (post.mission.powerLoadKw !== undefined) {
      post.mission.powerLoadKw = Number((post.mission.powerLoadKw * 0.85).toFixed(1));
    }
    qualitativeNotes.push(
      'Action Executed: 2-shift hot-bunking & surge load rationing deployed to absorb overlapping crew demand without hull overlap.'
    );
  } else if (action.id === 'mit-evac-all') {
    post.modules = [];
    post.zones = [];
    post.hatches = [];
    post.connections = [];
    qualitativeNotes.push(
      'Action Executed: Crew evacuated via return vehicle; all station modules abandoned (0% habitable readiness).'
    );
  }

  const postEventScore = evaluateHabitatDesign(post);

  const disconnectedModules = post.modules
    .filter(
      (m) =>
        !m.damaged &&
        !m.isolated &&
        postEventScore.routeResults.some((r) => r.moduleId === m.id && !r.isReachable)
    )
    .map((m) => m.name);

  const remainingBackups: string[] = [];
  if (postEventScore.sleepAvailable > 0) {
    remainingBackups.push(
      `Remaining Sleep capacity: ${postEventScore.sleepAvailable} / ${postEventScore.sleepRequired} crew`
    );
  } else {
    remainingBackups.push(`Remaining Sleep capacity: 0 / ${postEventScore.sleepRequired} crew (TOTAL LOSS)`);
  }
  remainingBackups.push(
    postEventScore.medicalAvailable > 0
      ? `Medical bay operational (${postEventScore.medicalAvailable} position)`
      : 'Medical bay: 0 operational'
  );
  const activeExits = post.hatches.filter((h) => {
    const mod = post.modules.find((m) => m.id === h.moduleId);
    return (
      h.kind === 'external_exit' &&
      h.status === 'open' &&
      Boolean(mod && !mod.damaged && !mod.isolated) &&
      !postEventScore.blockedHatchIds.includes(h.id)
    );
  });
  remainingBackups.push(`Reachable external exits: ${activeExits.length}`);

  const criticalConsequences: string[] = [];
  if (activeExits.length === 0) {
    criticalConsequences.push('NO REACHABLE EXTERNAL EXITS (0) — crew has no evacuation path.');
  }
  if (postEventScore.sleepAvailable < postEventScore.sleepRequired) {
    criticalConsequences.push(
      `Sleep deficit: ${postEventScore.sleepAvailable} valid berths for ${postEventScore.sleepRequired} crew.`
    );
  }
  if (disconnectedModules.length > 0) {
    criticalConsequences.push(
      `Isolated active modules with no reachable exit: ${disconnectedModules.join(', ')}.`
    );
  }
  if (current.lostZones.length > 0) {
    criticalConsequences.push(
      `Lost functions: ${current.lostZones.map((z) => z.name).join(', ')}.`
    );
  }

  return {
    ...current,
    postEventDesign: post,
    postEventScore,
    lostModules,
    disconnectedModules,
    remainingBackups,
    criticalConsequences,
    qualitativeNotes,
    appliedMitigations: [...(current.appliedMitigations ?? []), actionId],
    mitigationActions: current.mitigationActions.map((a) =>
      a.id === actionId ? { ...a, applied: true } : a
    ),
  };
}

