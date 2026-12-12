import { CORE_ZONE_TYPES, ZONE_CATALOG } from '@/src/data/zoneCatalog';
import { evaluateAdjacencyAndNoise } from '@/src/engine/adjacencyEngine';
import { evaluateZoneCapacities } from '@/src/engine/capacityEngine';
import { buildDependencyGraph } from '@/src/engine/dependencyEngine';
import {
  boxesOverlap3D,
  computeModuleGrossVolumeM3,
  getModuleUsableEnvelope,
  getZoneLocalBounds3D,
  isZoneInsideModule,
} from '@/src/engine/geometryEngine';
import { evaluateEgressRoutes } from '@/src/engine/routeEngine';
import { getRuleById } from '@/src/engine/ruleRegistry';
import {
  CategoryAssessment,
  DeterministicFix,
  HabitatDesign,
  ScoreSummary,
  ValidationIssue,
  ZoneSpec,
} from '@/src/types/habitat';

export function getRequiredNhvPerCrewM3(design: HabitatDesign): number {
  const days = design.mission.durationDays;
  const t = design.ruleProfile.thresholds;
  if (days <= 30) return t.minNhvPerCrewShortM3;
  if (days <= 180) return t.minNhvPerCrewMediumM3;
  return t.minNhvPerCrewLongM3;
}

/**
 * Finds a collision-free candidate (x, z) inside a module for a zone,
 * avoiding other zones and hatch clearance boxes.
 */
export function findValidPlacementInModule(
  design: HabitatDesign,
  moduleId: string,
  zoneLength: number,
  zoneWidth: number,
  zoneHeight: number,
  excludeZoneId?: string
): { x: number; z: number } | null {
  const mod = design.modules.find((m) => m.id === moduleId);
  if (!mod) return null;
  const env = getModuleUsableEnvelope(mod);
  const step = 0.25;

  const candidateProbe: ZoneSpec = {
    id: excludeZoneId ?? '__probe__',
    moduleId,
    type: 'storage',
    name: 'probe',
    x: 0,
    y: 0,
    z: 0,
    length: zoneLength,
    width: zoneWidth,
    height: zoneHeight,
    rotationDeg: 0,
  };

  for (let x = -env.halfLength + zoneLength / 2; x <= env.halfLength - zoneLength / 2 + 0.01; x += step) {
    for (let z = -env.halfWidth + zoneWidth / 2; z <= env.halfWidth - zoneWidth / 2 + 0.01; z += step) {
      candidateProbe.x = Number(x.toFixed(2));
      candidateProbe.z = Number(z.toFixed(2));
      if (!isZoneInsideModule(candidateProbe, mod).valid) continue;

      const probeBounds = getZoneLocalBounds3D(candidateProbe);
      const paddedProbeBounds = {
        minX: probeBounds.minX - 0.12,
        maxX: probeBounds.maxX + 0.12,
        minY: probeBounds.minY,
        maxY: probeBounds.maxY,
        minZ: probeBounds.minZ - 0.12,
        maxZ: probeBounds.maxZ + 0.12,
      };
      let collides = false;
      for (const other of design.zones) {
        if (other.moduleId !== moduleId || other.id === excludeZoneId) continue;
        if (boxesOverlap3D(paddedProbeBounds, getZoneLocalBounds3D(other), 0.0)) {
          collides = true;
          break;
        }
      }
      if (collides) continue;

      // Also check hatch clearance
      const testDesign: HabitatDesign = {
        ...design,
        zones: [...design.zones.filter((z2) => z2.id !== excludeZoneId), candidateProbe],
      };
      const egress = evaluateEgressRoutes(testDesign);
      const blocksAny = egress.obstructions.some((o) =>
        o.obstructingZoneIds.includes(candidateProbe.id)
      );
      if (!blocksAny) {
        return { x: candidateProbe.x, z: candidateProbe.z };
      }
    }
  }
  return null;
}

export function evaluateHabitatDesign(design: HabitatDesign): ScoreSummary {
  const issues: ValidationIssue[] = [];
  const t = design.ruleProfile.thresholds;
  const w = design.ruleProfile.weights;
  const crew = Math.max(1, design.mission.crewSize);

  const activeModules = design.modules.filter((m) => !m.damaged && !m.isolated);
  const activeModuleIds = new Set(activeModules.map((m) => m.id));
  const activeZones = design.zones.filter((z) => activeModuleIds.has(z.moduleId));

  // 1. Geometry & Collision
  const outOfBoundsZoneIds = new Set<string>();
  const overlappingZoneIds = new Set<string>();
  let geometryPassed = 0;
  let geometryFailed = 0;

  for (const zone of activeZones) {
    const mod = design.modules.find((m) => m.id === zone.moduleId);
    if (!mod) {
      outOfBoundsZoneIds.add(zone.id);
      geometryFailed++;
      continue;
    }
    const inside = isZoneInsideModule(zone, mod);
    if (!inside.valid) {
      outOfBoundsZoneIds.add(zone.id);
      geometryFailed++;
      const rule = getRuleById('GEO-001');
      const relocation = findValidPlacementInModule(
        design,
        mod.id,
        zone.length,
        zone.width,
        zone.height,
        zone.id
      );
      issues.push({
        id: `issue-geo-bounds-${zone.id}`,
        ruleId: 'GEO-001',
        category: 'geometryCollision',
        severity: 'critical',
        title: `${zone.name} extends outside ${mod.name}`,
        affectedIds: [zone.id, mod.id],
        affectedLabels: [zone.name, mod.name],
        measuredValue: `${zone.length.toFixed(1)}×${zone.width.toFixed(1)}×${zone.height.toFixed(1)} m`,
        expectedValue: `Inside ${mod.name} hull envelope`,
        explanation: inside.reason ?? 'Zone exceeds module interior hull bounds.',
        whyItMatters: 'Zones extending outside the pressure vessel cannot physically exist in the structure.',
        recommendedAction: `Move or resize ${zone.name} within ${mod.name}.`,
        sourceType: rule?.sourceType ?? 'geometric_invariant',
        sourceCitation: rule?.sourceCitation ?? '3D Containment Check',
        limitations: rule?.limitations ?? '',
        blocking: true,
        fix: relocation
          ? {
              label: 'Snap inside module',
              description: `Move ${zone.name} to (${relocation.x}, ${relocation.z}) inside ${mod.name}.`,
              actionType: 'relocate_zone',
              payload: { zoneId: zone.id, x: relocation.x, z: relocation.z },
            }
          : undefined,
      });
    } else {
      geometryPassed++;
    }
  }

  for (let i = 0; i < activeZones.length; i++) {
    for (let j = i + 1; j < activeZones.length; j++) {
      const a = activeZones[i];
      const b = activeZones[j];
      if (a.moduleId !== b.moduleId) continue;
      if (boxesOverlap3D(getZoneLocalBounds3D(a), getZoneLocalBounds3D(b))) {
        overlappingZoneIds.add(a.id);
        overlappingZoneIds.add(b.id);
        geometryFailed++;
        const mod = design.modules.find((m) => m.id === a.moduleId);
        const relocation = mod
          ? findValidPlacementInModule(design, mod.id, b.length, b.width, b.height, b.id)
          : null;
        issues.push({
          id: `issue-geo-overlap-${a.id}-${b.id}`,
          ruleId: 'GEO-002',
          category: 'geometryCollision',
          severity: 'critical',
          title: `Overlap: ${a.name} & ${b.name}`,
          affectedIds: [a.id, b.id],
          affectedLabels: [a.name, b.name],
          explanation: `${a.name} and ${b.name} intersect inside ${mod?.name ?? 'module'}.`,
          whyItMatters: 'Overlapping zones invalidate capacity counts and create physically impossible interiors.',
          recommendedAction: `Separate or resize ${a.name} and ${b.name}.`,
          sourceType: 'geometric_invariant',
          sourceCitation: '3D Bounding Box Intersection Invariant',
          limitations: 'Evaluated on 3D zone envelopes.',
          blocking: true,
          fix: relocation
            ? {
                label: `Relocate ${b.name}`,
                description: `Move ${b.name} to clear (${relocation.x}, ${relocation.z}).`,
                actionType: 'relocate_zone',
                payload: { zoneId: b.id, x: relocation.x, z: relocation.z },
              }
            : undefined,
        });
      }
    }
  }

  // 2. Volume & Space
  const totalGrossVolumeM3 = activeModules.reduce(
    (sum, m) => sum + computeModuleGrossVolumeM3(m),
    0
  );
  const totalUsableVolumeM3 = totalGrossVolumeM3 * t.usableVolumeFraction;
  const nhvPerCrewM3 = totalUsableVolumeM3 / crew;
  const requiredNhvPerCrewM3 = getRequiredNhvPerCrewM3(design);

  let spaceScore = 100;
  let spacePassed = 0;
  let spaceFailed = 0;

  if (activeModules.length === 0 || nhvPerCrewM3 < requiredNhvPerCrewM3) {
    const ratio = activeModules.length === 0 ? 0 : Math.max(0, nhvPerCrewM3 / requiredNhvPerCrewM3);
    spaceScore = activeModules.length === 0 ? 0 : Math.round(ratio * 90);
    spaceFailed++;
    const severity = ratio < 0.7 ? 'critical' : 'major';
    const rule = getRuleById('VOL-001');
    issues.push({
      id: 'issue-vol-nhv',
      ruleId: 'VOL-001',
      category: 'spaceVolume',
      severity,
      title:
        activeModules.length === 0
          ? 'All habitat modules lost or uninhabitable'
          : 'Insufficient usable volume per crew member',
      affectedIds: activeModules.map((m) => m.id),
      affectedLabels: activeModules.map((m) => m.name),
      measuredValue: `${nhvPerCrewM3.toFixed(1)} m³/crew`,
      expectedValue: `${requiredNhvPerCrewM3.toFixed(1)} m³/crew (${design.mission.durationDays}d)`,
      explanation:
        activeModules.length === 0
          ? 'No intact, pressurized habitat modules remain operational.'
          : `Usable habitat volume is ${totalUsableVolumeM3.toFixed(1)} m³ (${nhvPerCrewM3.toFixed(1)} m³/crew), below the ${requiredNhvPerCrewM3} m³/crew assumption for a ${design.mission.durationDays}-day mission.`,
      whyItMatters: 'Cramped or lost habitable interiors cannot sustain crew life support, rest, and operations.',
      recommendedAction:
        activeModules.length === 0
          ? 'Execute emergency crew evacuation or restore pressurized habitat capacity.'
          : 'Expand module dimensions, add another connected module, or reduce crew size.',
      sourceType: rule?.sourceType ?? 'reference_assumption',
      sourceCitation: rule?.sourceCitation ?? 'NHV Preliminary Assumption',
      limitations: rule?.limitations ?? '',
      blocking: severity === 'critical',
    });
  } else {
    spacePassed++;
  }

  // 3. Capacities (Berths + 7 Core Zones)
  const cap = evaluateZoneCapacities(design, overlappingZoneIds, outOfBoundsZoneIds);
  let capPassed = 0;
  let capFailed = 0;

  if (cap.sleepAvailable < cap.sleepRequired) {
    capFailed++;
    const missing = cap.sleepRequired - cap.sleepAvailable;
    const sleepZone = activeZones.find((z) => z.type === 'sleep');
    issues.push({
      id: 'issue-cap-sleep',
      ruleId: 'CAP-001',
      category: 'crewCapacity',
      severity: 'critical',
      title: `Sleep capacity ${cap.sleepAvailable} / ${cap.sleepRequired}`,
      affectedIds: sleepZone ? [sleepZone.id] : [],
      affectedLabels: sleepZone ? [sleepZone.name] : ['Sleeping Quarters'],
      measuredValue: `${cap.sleepAvailable} berths`,
      expectedValue: `${cap.sleepRequired} berths`,
      explanation: `${missing} additional valid sleeping berth${missing === 1 ? '' : 's'} required for crew of ${cap.sleepRequired}.`,
      whyItMatters: 'Every crew member requires a dedicated restrained sleeping position.',
      recommendedAction: 'Enlarge Sleeping Quarters, enable 2-tier berth stacking (if module height >= 2.3 m), or add another Sleep zone.',
      sourceType: 'project_rule',
      sourceCitation: 'HabiForge Explicit Berth Placement Model',
      limitations: 'Requires valid interior geometry without overlaps.',
      blocking: true,
      fix: sleepZone
        ? {
            label: 'Expand sleep berths',
            description: `Adjust ${sleepZone.name} to accommodate ${cap.sleepRequired} valid berths.`,
            actionType: 'add_berths',
            payload: { zoneId: sleepZone.id, targetCrew: cap.sleepRequired },
          }
        : undefined,
    });
  } else {
    capPassed++;
    if (cap.sleepAvailable > cap.sleepRequired + 2) {
      issues.push({
        id: 'issue-cap-sleep-reserve',
        ruleId: 'CAP-001',
        category: 'crewCapacity',
        severity: 'minor',
        title: `Excess berth reserve (${cap.sleepAvailable} / ${cap.sleepRequired})`,
        affectedIds: [],
        affectedLabels: ['Sleeping Quarters'],
        measuredValue: `${cap.sleepAvailable} berths`,
        expectedValue: `${cap.sleepRequired} crew`,
        explanation: `Layout provides ${cap.sleepAvailable - cap.sleepRequired} extra sleeping berths beyond crew size.`,
        whyItMatters: 'Extra berths consume habitable volume that could support science, medical, or stowage.',
        recommendedAction: 'Keep as guest/contingency reserve or trim Sleep footprint to save volume.',
        sourceType: 'project_rule',
        sourceCitation: 'Volume vs Reserve Trade-off Advisory',
        limitations: 'Advisory only.',
        blocking: false,
      });
    }
  }

  // Check presence of all 7 core functional zones
  const activeZoneTypes = new Set(
    design.zones
      .filter((z) => {
        const mod = design.modules.find((m) => m.id === z.moduleId);
        return mod && !mod.damaged && !mod.isolated;
      })
      .map((z) => z.type)
  );

  for (const coreType of CORE_ZONE_TYPES) {
    if (!activeZoneTypes.has(coreType)) {
      capFailed++;
      const cat = ZONE_CATALOG[coreType];
      const targetMod = activeModules[0];
      const placement = targetMod
        ? findValidPlacementInModule(
            design,
            targetMod.id,
            cat.defaultLength,
            cat.defaultWidth,
            cat.defaultHeight
          )
        : null;
      issues.push({
        id: `issue-missing-zone-${coreType}`,
        ruleId: 'CAP-003',
        category: 'crewCapacity',
        severity: 'major',
        title: `Missing required zone: ${cat.label}`,
        affectedIds: [],
        affectedLabels: [cat.label],
        measuredValue: '0 zones',
        expectedValue: '>= 1 zone',
        explanation: `${cat.label} is not placed in any active habitat module.`,
        whyItMatters: 'All seven functional zones are required by the SW-4 habitat specification.',
        recommendedAction: `Add ${cat.shortLabel} from the bottom zone tray.`,
        sourceType: 'project_rule',
        sourceCitation: 'SW-4 Seven-Zone Functional Requirement',
        limitations: 'Checks presence in active unisolated modules.',
        blocking: false,
        fix:
          targetMod && placement
            ? {
                label: `Add ${cat.shortLabel}`,
                description: `Place ${cat.label} inside ${targetMod.name}.`,
                actionType: 'add_zone',
                payload: {
                  moduleId: targetMod.id,
                  type: coreType,
                  x: placement.x,
                  z: placement.z,
                },
              }
            : undefined,
      });
    } else {
      capPassed++;
    }
  }

  if (cap.workAvailable < cap.workRequired) {
    capFailed++;
    issues.push({
      id: 'issue-cap-work',
      ruleId: 'CAP-003',
      category: 'crewCapacity',
      severity: 'moderate',
      title: `Workstation capacity (${cap.workAvailable} / ${cap.workRequired})`,
      affectedIds: [],
      affectedLabels: ['Work & Research'],
      measuredValue: `${cap.workAvailable} stations`,
      expectedValue: `${cap.workRequired} stations`,
      explanation: 'Simultaneous workstation positions are below half-crew nominal shift ratio.',
      whyItMatters: 'Insufficient lab/ops stations bottleneck mission operations.',
      recommendedAction: 'Increase Work & Research footprint or workstation count.',
      sourceType: 'project_rule',
      sourceCitation: 'SW-4 Work Position Heuristic',
      limitations: 'Uses 2.2 m²/station or explicit user count.',
      blocking: false,
    });
  } else {
    capPassed++;
  }

  if (cap.hygieneAvailable < cap.hygieneRequired) {
    capFailed++;
    issues.push({
      id: 'issue-cap-hygiene',
      ruleId: 'CAP-003',
      category: 'crewCapacity',
      severity: 'moderate',
      title: `Hygiene capacity (${cap.hygieneAvailable} / ${cap.hygieneRequired})`,
      affectedIds: [],
      affectedLabels: ['Hygiene & Sanitation'],
      measuredValue: `${cap.hygieneAvailable} unit(s)`,
      expectedValue: `${cap.hygieneRequired} unit(s)`,
      explanation: 'Sanitation unit count is below 1 per 4 crew guideline.',
      whyItMatters: 'Queueing delays and sanitation load increase on multi-week missions.',
      recommendedAction: 'Expand Hygiene zone or add a second sanitation unit.',
      sourceType: 'project_rule',
      sourceCitation: 'Crew Sanitation Ratio Assumption',
      limitations: 'Does not model water recycling throughput.',
      blocking: false,
    });
  } else {
    capPassed++;
  }

  if (cap.medicalAvailable < cap.medicalRequired) {
    capFailed++;
    issues.push({
      id: 'issue-cap-medical',
      ruleId: 'CAP-003',
      category: 'crewCapacity',
      severity: 'major',
      title: 'Medical bay lacks valid treatment footprint',
      affectedIds: [],
      affectedLabels: ['Medical Bay'],
      measuredValue: `${cap.medicalAvailable} position`,
      expectedValue: '1 treatment position (>= 3.2 m²)',
      explanation: 'Medical Bay requires at least 3.2 m² unobstructed footprint for patient restraint and care.',
      whyItMatters: 'Without caregiver clearance, emergency medical procedures cannot be performed safely.',
      recommendedAction: 'Resize Medical Bay to at least 2.0 × 1.6 m.',
      sourceType: 'project_rule',
      sourceCitation: 'Medical Access Envelope Rule',
      limitations: 'Checks footprint area only.',
      blocking: false,
    });
  } else {
    capPassed++;
  }

  // Check Food, Exercise, and Storage minimum sizing against crew size & duration
  let undersizedCoreCount = 0;
  for (const rep of cap.zoneReports) {
    if (rep.grossVolumeM3 <= 0) continue; // damaged or isolated already flagged
    if (
      (rep.type === 'food' || rep.type === 'exercise' || rep.type === 'storage') &&
      (rep.floorAreaM2 + 0.05 < rep.minRequiredAreaM2 ||
        (rep.type === 'storage' && rep.grossVolumeM3 + 0.1 < rep.minRequiredVolumeM3))
    ) {
      capFailed++;
      undersizedCoreCount++;
      issues.push({
        id: `issue-min-size-${rep.zoneId}`,
        ruleId: 'CAP-003',
        category: 'crewCapacity',
        severity: 'moderate',
        title: `${rep.name} undersized for ${crew} crew (${design.mission.durationDays}d)`,
        affectedIds: [rep.zoneId],
        affectedLabels: [rep.name],
        measuredValue: `${rep.floorAreaM2} m² / ${rep.grossVolumeM3} m³ (supports ${rep.supportsCrewCount ?? 0} crew)`,
        expectedValue: `>= ${rep.minRequiredAreaM2} m² / ${rep.minRequiredVolumeM3} m³`,
        explanation: rep.notes,
        whyItMatters: `Zone only accommodates ~${rep.supportsCrewCount ?? 0} crew, below the ${crew}-crew mission target.`,
        recommendedAction: `Expand ${rep.name} to at least ${rep.minRequiredAreaM2} m² floor area (${rep.minRequiredVolumeM3} m³).`,
        sourceType: 'project_rule',
        sourceCitation: 'Crew & Duration Zone Sizing Rule',
        limitations: 'Assumes deterministic crew-ratio footprint formulas.',
        blocking: false,
      });
    }
  }

  // 4. Egress & Hatch Clearance
  const egress = evaluateEgressRoutes(design);
  let egressPassed = 0;
  let egressFailed = 0;

  for (const obs of egress.obstructions) {
    egressFailed++;
    const hatch = design.hatches.find((h) => h.id === obs.hatchId);
    const mod = design.modules.find((m) => m.id === hatch?.moduleId);
    const firstZoneId = obs.obstructingZoneIds[0];
    const firstZone = design.zones.find((z) => z.id === firstZoneId);
    const relocation =
      mod && firstZone
        ? findValidPlacementInModule(
            design,
            mod.id,
            firstZone.length,
            firstZone.width,
            firstZone.height,
            firstZone.id
          )
        : null;

    issues.push({
      id: `issue-hatch-blocked-${obs.hatchId}`,
      ruleId: 'EGR-001',
      category: 'egressRoutes',
      severity: 'critical',
      title: `${hatch?.name ?? 'Hatch'} blocked by ${obs.obstructingZoneNames.join(', ')}`,
      affectedIds: [obs.hatchId, ...obs.obstructingZoneIds],
      affectedLabels: [hatch?.name ?? 'Hatch', ...obs.obstructingZoneNames],
      measuredValue: '0 m clearance',
      expectedValue: `>= ${(hatch?.clearanceDepth ?? t.minHatchClearanceMeters).toFixed(1)} m clearance`,
      explanation: `${obs.obstructingZoneNames.join(', ')} intrudes into the interior clearance envelope of ${hatch?.name ?? 'hatch'} in ${mod?.name ?? 'module'}.`,
      whyItMatters: 'Obstructed hatches block crew circulation and trap occupants during emergencies.',
      recommendedAction: `Move ${obs.obstructingZoneNames[0]} away from ${hatch?.name ?? 'the hatch'}.`,
      sourceType: 'project_rule',
      sourceCitation: 'HabiForge Hatch & Passage Clearance Rule',
      limitations: 'Uses rectangular inward clearance envelope.',
      blocking: true,
      fix:
        firstZone && relocation
          ? {
              label: `Clear ${hatch?.name ?? 'hatch'}`,
              description: `Move ${firstZone.name} to unobstructed coordinates (${relocation.x}, ${relocation.z}).`,
              actionType: 'relocate_zone',
              payload: { zoneId: firstZone.id, x: relocation.x, z: relocation.z },
            }
          : undefined,
    });
  }

  const unreachableZones = egress.routeResults.filter((r) => !r.isReachable);
  if (unreachableZones.length > 0) {
    egressFailed += unreachableZones.length;
    issues.push({
      id: 'issue-egress-unreachable',
      ruleId: 'EGR-002',
      category: 'egressRoutes',
      severity: 'critical',
      title: `${unreachableZones.length} zone(s) have no reachable exit`,
      affectedIds: unreachableZones.map((u) => u.zoneId),
      affectedLabels: unreachableZones.map((u) => u.zoneName),
      measuredValue: '0 reachable exits',
      expectedValue: '>= 1 reachable exit',
      explanation: `BFS route check found no open path from ${unreachableZones.map((u) => u.zoneName).join(', ')} to any external exit.`,
      whyItMatters: 'Crew in isolated or blocked compartments cannot evacuate during a hazard.',
      recommendedAction: 'Clear blocked hatches, open isolated connections, or add an external exit.',
      sourceType: 'project_rule',
      sourceCitation: 'Deterministic BFS Graph Reachability',
      limitations: 'Topological reachability; evacuation transit time is not calculated.',
      blocking: true,
    });
  } else if (design.zones.length > 0) {
    egressPassed += design.zones.length;
  }

  if (
    (crew > t.requireDualEgressAboveCrew || design.modules.length > 1) &&
    egress.reachableExitCount < 2
  ) {
    egressFailed++;
    issues.push({
      id: 'issue-egress-dual',
      ruleId: 'EGR-003',
      category: 'egressRoutes',
      severity: 'moderate',
      title: 'Single external exit path (no dual egress)',
      affectedIds: [],
      affectedLabels: ['External Exits'],
      measuredValue: `${egress.reachableExitCount} exit`,
      expectedValue: '>= 2 independent exits',
      explanation: `Crew size (${crew}) or multi-module configuration warrants a secondary external exit for fire/hatch contingency.`,
      whyItMatters: 'If the sole exit is blocked by fire or hatch jam, no alternate egress exists.',
      recommendedAction: 'Add a secondary external exit hatch on another module or opposite bulkhead.',
      sourceType: 'project_rule',
      sourceCitation: 'Crew-Scaled Dual-Egress Policy',
      limitations: 'Topological check.',
      blocking: false,
    });
  } else if (egress.reachableExitCount >= 1) {
    egressPassed++;
  }

  // 5. Adjacency & Noise
  const adjConflicts = evaluateAdjacencyAndNoise(design);
  let adjPassed = Math.max(0, design.zones.length - adjConflicts.length);
  const adjFailed = adjConflicts.length;

  for (const c of adjConflicts) {
    const mod = design.modules.find(
      (m) => m.id === design.zones.find((z) => z.id === c.zoneBId)?.moduleId
    );
    const zoneB = design.zones.find((z) => z.id === c.zoneBId);
    const altModule =
      design.modules.length > 1
        ? design.modules.find((m) => m.id !== mod?.id && !m.damaged && !m.isolated)
        : undefined;
    const altSpot =
      altModule && zoneB
        ? findValidPlacementInModule(design, altModule.id, zoneB.length, zoneB.width, zoneB.height)
        : null;

    const issueTitle =
      c.ruleId === 'CON-001'
        ? `Congested walkway (${c.distanceMeters.toFixed(2)} m): ${c.zoneAName} ↔ ${c.zoneBName}`
        : c.ruleId === 'ADJ-001'
        ? `Noise / acoustic conflict: ${c.zoneAName} near ${c.zoneBName}`
        : c.ruleId === 'ADJ-002'
        ? `Sanitation conflict: ${c.zoneAName} near ${c.zoneBName}`
        : `Surface dust buffer: ${c.zoneAName} near ${c.zoneBName}`;

    const issueWhy =
      c.ruleId === 'CON-001'
        ? 'A walkway narrower than 0.78 m restricts crew translation, impairs EVA suit passage, and slows emergency evacuation.'
        : c.ruleId === 'ADJ-001'
        ? 'Equipment vibration, workstation activity, or galley traffic next to sleeping/medical zones degrades crew rest.'
        : 'Proximity between sanitation/airlock dust and food prep increases contamination risk.';

    issues.push({
      id: `issue-${c.ruleId.toLowerCase()}-${c.zoneAId}-${c.zoneBId}`,
      ruleId: c.ruleId,
      category: 'adjacencyNoise',
      severity: c.severity,
      title: issueTitle,
      affectedIds: [c.zoneAId, c.zoneBId],
      affectedLabels: [c.zoneAName, c.zoneBName],
      measuredValue: `${c.distanceMeters.toFixed(2)} m`,
      expectedValue:
        c.ruleId === 'CON-001'
          ? `>= ${c.requiredMeters.toFixed(2)} m aisle`
          : `>= ${c.requiredMeters.toFixed(1)} m or separate module`,
      explanation: c.reason,
      whyItMatters: issueWhy,
      recommendedAction:
        c.ruleId === 'CON-001'
          ? `Shrink width or shift ${c.zoneAName} / ${c.zoneBName} to widen the central aisle to >= 0.80 m.`
          : altModule && altSpot
          ? `Relocate ${c.zoneBName} to ${altModule.name} or increase separation >= ${c.requiredMeters} m.`
          : `Increase separation between ${c.zoneAName} and ${c.zoneBName} to >= ${c.requiredMeters} m.`,
      sourceType: c.ruleId === 'ADJ-001' ? 'reference_assumption' : 'project_rule',
      sourceCitation:
        c.ruleId === 'CON-001'
          ? 'Crew Translation Corridor & Ergonomic Passage Rule'
          : c.ruleId === 'ADJ-001'
          ? 'SW-4 Acoustic Separation Heuristic'
          : 'HabiForge Functional Adjacency Rule',
      limitations: 'Geometric separation & module bulkhead check; no acoustic dB simulation.',
      blocking: c.severity === 'critical',
      fix:
        altModule && altSpot && zoneB
          ? {
              label: `Move ${zoneB.name} to ${altModule.name}`,
              description: `Relocate ${zoneB.name} into ${altModule.name} for bulkhead isolation.`,
              actionType: 'relocate_zone',
              payload: { zoneId: zoneB.id, moduleId: altModule.id, x: altSpot.x, z: altSpot.z },
            }
          : undefined,
    });
  }

  // 6. Dependency & Resilience (SPOF)
  const blockedSet = new Set(egress.blockedHatchIds);
  const disconnectedSet = new Set(egress.disconnectedModuleIds);
  const depGraph = buildDependencyGraph(design, blockedSet, disconnectedSet);

  let resilienceScore = 100;
  let resiliencePassed = 0;
  let resilienceFailed = 0;
  const hasDamagedOrIsolatedMod = design.modules.some((m) => m.damaged || m.isolated);
  if (activeModules.length === 0) {
    resilienceScore = 0;
    resilienceFailed = Math.max(1, design.modules.length);
  } else if (hasDamagedOrIsolatedMod) {
    const spofCount = depGraph.singlePointsOfFailure.length;
    resilienceFailed = Math.max(1, spofCount);
    resilienceScore = Math.max(15, 45 - spofCount * 10);
  } else if (design.modules.length > 1) {
    const spofCount = depGraph.singlePointsOfFailure.length;
    if (spofCount > 0) {
      resilienceFailed = spofCount;
      resilienceScore = Math.max(35, 100 - spofCount * 16);
      for (const spof of depGraph.singlePointsOfFailure.slice(0, 3)) {
        issues.push({
          id: `issue-spof-${spof.functionName.replace(/\s+/g, '-').toLowerCase()}`,
          ruleId: 'RES-001',
          category: 'resilienceRedundancy',
          severity: 'moderate',
          title: `Single point of failure: ${spof.functionName}`,
          affectedIds: [spof.moduleId],
          affectedLabels: [spof.moduleName],
          measuredValue: `100% in ${spof.moduleName}`,
          expectedValue: 'Distributed across >= 2 modules',
          explanation: spof.impact,
          whyItMatters: 'If a single module suffers fire, hull breach, or detachment, all capability is lost.',
          recommendedAction: `Distribute backup ${spof.functionName} capacity into another connected module.`,
          sourceType: 'project_rule',
          sourceCitation: 'HabiForge Module-Loss Resilience Rule',
          limitations: 'Evaluates functional distribution across modules.',
          blocking: false,
        });
      }
    } else {
      resiliencePassed = 1;
    }
  } else {
    // Single-hull configuration carries inherent single-module dependency
    resilienceScore = 65;
  }

  // 7. Life Support & Resources (honest unconfigured handling + active module enforcement!)
  const hasLifeSupportZone = activeZones.some((z) => z.type === 'life_support');
  const hasPowerZone = activeZones.some((z) => z.type === 'power');
  const lsMissingInputs: string[] = [];
  if (design.mission.oxygenReserveKg === undefined) lsMissingInputs.push('O₂ reserve (kg)');
  if (design.mission.waterReserveLiters === undefined) lsMissingInputs.push('Water reserve (L)');
  if (design.mission.powerGenerationKw === undefined) lsMissingInputs.push('Power generation (kW)');

  let lifeSupportScore = 70;
  let lsStatus: CategoryAssessment['status'] = 'partial';
  if (activeModules.length === 0) {
    lifeSupportScore = 0;
    lsStatus = 'fail';
  } else if (cap.lifeSupportCrewSupported !== null && hasLifeSupportZone) {
    if (cap.lifeSupportCrewSupported >= crew && hasPowerZone) {
      lifeSupportScore = 100;
      lsStatus = lsMissingInputs.length === 0 ? 'pass' : 'partial';
    } else if (cap.lifeSupportCrewSupported >= crew && !hasPowerZone) {
      lifeSupportScore = 75;
      lsStatus = 'caution';
    } else if (cap.lifeSupportCrewSupported < crew) {
      lifeSupportScore = Math.max(10, Math.round((cap.lifeSupportCrewSupported / crew) * 75));
      lsStatus = cap.lifeSupportCrewSupported === 0 ? 'fail' : 'caution';
      issues.push({
        id: 'issue-ls-capacity',
        ruleId: 'CAP-003',
        category: 'lifeSupportSystems',
        severity: cap.lifeSupportCrewSupported === 0 ? 'critical' : 'major',
        title: `Life support rated for ${cap.lifeSupportCrewSupported} / ${crew} crew`,
        affectedIds: [],
        affectedLabels: ['Life Support (ECLSS)'],
        measuredValue: `${cap.lifeSupportCrewSupported} crew`,
        expectedValue: `${crew} crew`,
        explanation: 'Active ECLSS capacity is below the mission crew size.',
        whyItMatters: 'Insufficient atmospheric scrubbing or O₂ capacity cannot sustain the full crew.',
        recommendedAction: 'Increase ECLSS rating or add a backup Life Support zone.',
        sourceType: 'project_rule',
        sourceCitation: 'User-Configured Subsystem Rating',
        limitations: 'Requires user-entered subsystem rating.',
        blocking: cap.lifeSupportCrewSupported === 0,
      });
    }
  } else if (!hasLifeSupportZone) {
    lifeSupportScore = hasDamagedOrIsolatedMod ? 10 : 55;
    lsStatus = hasDamagedOrIsolatedMod ? 'fail' : 'not_configured';
  }

  // 8. Environment Preparedness (Distinct Space/Orbit vs Moon vs Mars surface hazards)
  let envScore = 100;
  let envPassed = 0;
  let envFailed = 0;
  const envMissing: string[] = [];
  const envNotModelled: string[] = ['Radiation dose transport (mSv)', 'Thermal radiator heat balance (W)'];

  if (design.mission.environment === 'orbit') {
    // Space / Orbit: Dual-egress return capability + power bus for >60d orbital stays
    if (crew >= 3 && egress.reachableExitCount < 2) {
      envFailed++;
      envScore -= 28;
      issues.push({
        id: 'issue-env-orb-egress',
        ruleId: 'ENV-ORB-01',
        category: 'environmentPreparedness',
        severity: 'major',
        title: 'Orbital Return Redundancy (Single External Exit)',
        affectedIds: activeModules.map((m) => m.id),
        affectedLabels: activeModules.map((m) => m.name),
        measuredValue: `${egress.reachableExitCount} exit(s)`,
        expectedValue: '>= 2 external exits / docking ports',
        explanation: `In microgravity orbit with ${crew} crew, a single docking/exit hatch creates a single-point evacuation trap if debris or fire blocks that end of the hull.`,
        whyItMatters: 'Orbital habitats need at least two independent return/EVA egress hatches.',
        recommendedAction: 'Add an emergency external hatch on another module or opposite wall.',
        sourceType: 'project_rule',
        sourceCitation: 'Orbital Dual-Path Egress Standard',
        limitations: 'Evaluates static external hatch reachability.',
        blocking: false,
      });
    } else {
      envPassed++;
    }

    if (design.mission.durationDays > 60 && !activeZoneTypes.has('power')) {
      envFailed++;
      envScore -= 22;
      const targetMod = activeModules[0];
      const spot = targetMod
        ? findValidPlacementInModule(design, targetMod.id, 1.4, 1.2, 2.0)
        : null;
      issues.push({
        id: 'issue-env-orb-power',
        ruleId: 'ENV-ORB-02',
        category: 'environmentPreparedness',
        severity: 'moderate',
        title: 'Missing Orbital Solar / Power Distribution Bay',
        affectedIds: [],
        affectedLabels: ['Power & Thermal'],
        measuredValue: '0 power bays',
        expectedValue: '>= 1 Power & Avionics bay',
        explanation: `Long orbital stays (${design.mission.durationDays} days) require dedicated internal power-conditioning and battery thermal switchgear.`,
        whyItMatters: 'Eclipse cycles in orbit demand regulated bus switching for ECLSS and heaters.',
        recommendedAction: 'Place a Power & Thermal rack from the More tray.',
        sourceType: 'project_rule',
        sourceCitation: 'Orbital Eclipse Bus Regulation Check',
        limitations: 'Qualitative bus check when kW inputs are omitted.',
        blocking: false,
        fix:
          targetMod && spot
            ? {
                label: 'Add Power Bay',
                description: `Add a Power & Thermal bay inside ${targetMod.name}.`,
                actionType: 'add_zone',
                payload: { moduleId: targetMod.id, type: 'power', x: spot.x, z: spot.z },
              }
            : undefined,
      });
    } else {
      envPassed++;
    }
  } else {
    // Surface Habitats (Moon & Mars): EVA Airlock + Surface Dust Isolation + Surface Power Buffer
    const airlocks = activeZones.filter((z) => z.type === 'airlock');
    if (airlocks.length === 0) {
      envFailed++;
      envScore -= 45;
      const targetMod = activeModules[0];
      const spot = targetMod
        ? findValidPlacementInModule(design, targetMod.id, 2.2, 2.0, 2.3)
        : null;
      issues.push({
        id: 'issue-env-airlock',
        ruleId: 'ENV-001',
        category: 'environmentPreparedness',
        severity: 'major',
        title: `Missing EVA Airlock for ${design.mission.environment.toUpperCase()} surface`,
        affectedIds: [],
        affectedLabels: ['Airlock & Entry'],
        measuredValue: '0 airlocks',
        expectedValue: '>= 1 dedicated Airlock zone',
        explanation:
          design.mission.environment === 'moon'
            ? 'Lunar bases require a dedicated suit-lock / airlock to trap sharp electrostatic lunar regolith dust.'
            : 'Mars habitats require an EVA airlock to block toxic perchlorate dust from entering crew quarters.',
        whyItMatters: 'Prevents abrasive/toxic planetary regolith dust from entering sleeping, medical, and food quarters.',
        recommendedAction: 'Add an Airlock & Entry zone from "More" in the bottom tray.',
        sourceType: 'project_rule',
        sourceCitation: 'Surface EVA Dust-Control Assumption',
        limitations: 'Checks presence and separation; particulate transport physics are not modelled.',
        blocking: false,
        fix:
          targetMod && spot
            ? {
                label: 'Add Airlock',
                description: `Add an Airlock & Entry zone inside ${targetMod.name}.`,
                actionType: 'add_zone',
                payload: { moduleId: targetMod.id, type: 'airlock', x: spot.x, z: spot.z },
              }
            : undefined,
      });
    } else {
      envPassed++;
      // Check surface dust isolation from airlock to clean zones (sleep / food / medical)
      const cleanZones = activeZones.filter(
        (z) => z.type === 'sleep' || z.type === 'food' || z.type === 'medical'
      );
      let dustBreachFound = false;
      for (const al of airlocks) {
        const modAl = design.modules.find((m) => m.id === al.moduleId);
        if (!modAl) continue;
        for (const cz of cleanZones) {
          if (cz.moduleId !== al.moduleId) continue;
          const modCz = modAl;
          const dx = Math.max(0, Math.abs(al.x - cz.x) - (al.length + cz.length) / 2);
          const dz = Math.max(0, Math.abs(al.z - cz.z) - (al.width + cz.width) / 2);
          const edgeDist = Math.hypot(dx, dz);
          const minBuffer = design.mission.environment === 'moon' ? 2.0 : 1.8;
          if (edgeDist < minBuffer) {
            dustBreachFound = true;
            envFailed++;
            envScore -= 20;
            const ruleId = design.mission.environment === 'moon' ? 'ENV-MOON-01' : 'ENV-MARS-01';
            issues.push({
              id: `issue-env-dust-${al.id}-${cz.id}`,
              ruleId,
              category: 'environmentPreparedness',
              severity: 'moderate',
              title: `${design.mission.environment === 'moon' ? 'Lunar Regolith' : 'Martian Perchlorate'} Dust Intrusion Risk`,
              affectedIds: [al.id, cz.id],
              affectedLabels: [al.name, cz.name],
              measuredValue: `${edgeDist.toFixed(2)} m separation`,
              expectedValue: `>= ${minBuffer.toFixed(1)} m buffer or separate module`,
              explanation: `${al.name} is only ${edgeDist.toFixed(2)} m from ${cz.name} inside ${modCz.name}, risking regolith contamination of clean living/galley areas.`,
              whyItMatters:
                design.mission.environment === 'moon'
                  ? 'Electrostatic lunar glass-dust damages crew lungs and seals if not buffered away from sleeping/dining zones.'
                  : 'Martian dust contains perchlorates harmful to thyroid & respiratory health inside clean zones.',
              recommendedAction: `Move ${al.name} away from ${cz.name} or place an EVA vestibule in a separate module.`,
              sourceType: 'project_rule',
              sourceCitation: `${design.mission.environment.toUpperCase()} Dust Containment Protocol`,
              limitations: 'Geometric edge-distance proxy for suit-doffing contamination buffer.',
              blocking: false,
            });
            break;
          }
        }
        if (dustBreachFound) break;
      }
    }

    if (!activeZoneTypes.has('power')) {
      envFailed++;
      envScore -= 20;
      const targetMod = activeModules[0];
      const spot = targetMod
        ? findValidPlacementInModule(design, targetMod.id, 1.4, 1.2, 2.0)
        : null;
      issues.push({
        id: 'issue-env-surf-power',
        ruleId: design.mission.environment === 'moon' ? 'ENV-MOON-02' : 'ENV-MARS-02',
        category: 'environmentPreparedness',
        severity: 'moderate',
        title:
          design.mission.environment === 'moon'
            ? 'Missing Lunar Night Energy Storage Bay'
            : 'Missing Mars Dust-Storm Power Control Bay',
        affectedIds: [],
        affectedLabels: ['Power & Thermal'],
        measuredValue: '0 power zones',
        expectedValue: '>= 1 Power & Thermal bay',
        explanation:
          design.mission.environment === 'moon'
            ? 'Surface bases must endure 14-day lunar nights (~350 hours darkness) requiring dedicated battery/fuel-cell bus switching.'
            : 'Multi-week Martian dust storms attenuate solar output, requiring regulated energy storage and load-shedding switchgear.',
        whyItMatters: 'Without dedicated internal power management, surface heaters and life support cannot survive extended darkness.',
        recommendedAction: 'Add a Power & Thermal compartment from "More" in the bottom tray.',
        sourceType: 'project_rule',
        sourceCitation: `${design.mission.environment.toUpperCase()} Surface Endurance Rule`,
        limitations: 'Qualitative equipment presence check unless kWh reserves are set.',
        blocking: false,
        fix:
          targetMod && spot
            ? {
                label: 'Add Power Bay',
                description: `Add a Power & Thermal bay inside ${targetMod.name}.`,
                actionType: 'add_zone',
                payload: { moduleId: targetMod.id, type: 'power', x: spot.x, z: spot.z },
              }
            : undefined,
      });
    } else {
      envPassed++;
    }
  }

  if (design.mission.durationDays >= t.requireRadiationShelterDays || design.mission.environment !== 'orbit') {
    if (!activeZoneTypes.has('radiation_shelter')) {
      envFailed++;
      envScore -= design.mission.environment !== 'orbit' || design.mission.durationDays >= 120 ? 45 : 30;
      const targetMod = activeModules[0];
      const spot = targetMod
        ? findValidPlacementInModule(design, targetMod.id, 2.0, 1.8, 2.2)
        : null;
      issues.push({
        id: 'issue-env-shelter',
        ruleId: 'ENV-002',
        category: 'environmentPreparedness',
        severity: design.mission.durationDays >= 120 ? 'major' : 'moderate',
        title: 'No designated Radiation Storm Shelter',
        affectedIds: [],
        affectedLabels: ['Radiation Shelter'],
        measuredValue: '0 shelters',
        expectedValue: `>= 1 shelter (${design.mission.durationDays}d ${design.mission.environment})`,
        explanation: `This ${design.mission.durationDays}-day ${design.mission.environment} mission lacks a dedicated radiation-shielded storm shelter for solar particle events.`,
        whyItMatters: 'Deep-space, lunar, and Martian crews require water/polyethylene-shielded shelter volume during solar radiation storms.',
        recommendedAction: 'Add a Radiation Shelter zone from "More" in the bottom zone tray.',
        sourceType: 'project_rule',
        sourceCitation: 'Qualitative SPE Shelter Readiness Check',
        limitations: 'Qualitative shelter presence & capacity check; radiation dose (mSv) transport is not calculated.',
        blocking: false,
        fix:
          targetMod && spot
            ? {
                label: 'Add Radiation Shelter',
                description: `Add a shielded Radiation Shelter inside ${targetMod.name}.`,
                actionType: 'add_zone',
                payload: { moduleId: targetMod.id, type: 'radiation_shelter', x: spot.x, z: spot.z },
              }
            : undefined,
      });
    } else {
      envPassed++;
    }
  }

  // Category score calculations (all 7 core zones + berth, workstation, hygiene, medical, and sizing adequacy)
  const geoScore =
    activeModules.length === 0
      ? 0
      : geometryFailed === 0
      ? 100
      : Math.max(0, 100 - geometryFailed * 35);

  const corePresentCount = CORE_ZONE_TYPES.filter((zt) => activeZoneTypes.has(zt)).length;
  const sleepRatio = Math.min(1, cap.sleepAvailable / cap.sleepRequired);
  const workRatio = Math.min(1, cap.workAvailable / cap.workRequired);
  const hygieneRatio = Math.min(1, cap.hygieneAvailable / cap.hygieneRequired);
  const exerciseRatio = Math.min(1, cap.exerciseAvailable / cap.exerciseRequired);
  const medicalRatio = cap.medicalAvailable >= 1 ? 1 : 0;
  const equipAdequacy = (workRatio + hygieneRatio + exerciseRatio + medicalRatio) / 4;
  const sizingPenalty = Math.min(15, undersizedCoreCount * 5);

  const capScore =
    activeModules.length === 0
      ? 0
      : Math.max(
          0,
          Math.round(
            sleepRatio * 38 +
              (corePresentCount / CORE_ZONE_TYPES.length) * 28 +
              equipAdequacy * 22 +
              12 -
              sizingPenalty
          )
        );

  const congestionCount = adjConflicts.filter((c) => c.ruleId === 'CON-001').length;

  const egressScore =
    activeModules.length === 0 || egress.reachableExitCount === 0
      ? 0
      : unreachableZones.length > 0
      ? 0
      : egress.obstructions.length > 0
      ? Math.max(10, 55 - egress.obstructions.length * 25)
      : congestionCount > 0
      ? Math.max(30, 90 - congestionCount * 18)
      : (crew > t.requireDualEgressAboveCrew || design.modules.length > 1) &&
        egress.reachableExitCount < 2
      ? 80
      : 100;

  const adjScore =
    activeModules.length === 0
      ? 0
      : adjConflicts.length === 0
      ? 100
      : Math.max(
          10,
          100 -
            adjConflicts.reduce(
              (s, c) =>
                s +
                (c.severity === 'critical'
                  ? 34
                  : c.severity === 'major'
                  ? 24
                  : 15),
              0
            )
        );

  const categories: CategoryAssessment[] = [
    {
      key: 'spaceVolume',
      label: 'Space & Habitable Volume',
      weight: w.spaceVolume,
      score: spaceScore,
      status: spaceFailed > 0 ? (spaceScore < 60 ? 'fail' : 'caution') : 'pass',
      checksPassed: spacePassed,
      checksFailed: spaceFailed,
      missingInputs: [],
      notModelled: ['Secondary rack structure volume deduction'],
      evidence: [
        `Gross: ${totalGrossVolumeM3.toFixed(1)} m³, Usable: ${totalUsableVolumeM3.toFixed(1)} m³`,
        `NHV/crew: ${nhvPerCrewM3.toFixed(1)} m³ (target ${requiredNhvPerCrewM3.toFixed(1)} m³)`,
      ],
    },
    {
      key: 'crewCapacity',
      label: 'Crew & Zone Capacity',
      weight: w.crewCapacity,
      score: capScore,
      status: cap.sleepAvailable < cap.sleepRequired ? 'fail' : capFailed > 0 ? 'caution' : 'pass',
      checksPassed: capPassed,
      checksFailed: capFailed,
      missingInputs: [],
      notModelled: ['Crew shift rotation schedule simulation'],
      evidence: [
        `Sleep ${cap.sleepAvailable}/${cap.sleepRequired} berths`,
        `${corePresentCount}/${CORE_ZONE_TYPES.length} core zones active`,
      ],
    },
    {
      key: 'geometryCollision',
      label: 'Geometry & Collisions',
      weight: w.geometryCollision,
      score: geoScore,
      status: geometryFailed > 0 ? 'fail' : 'pass',
      checksPassed: geometryPassed,
      checksFailed: geometryFailed,
      missingInputs: [],
      notModelled: ['Arbitrary curved rack CAD meshes'],
      evidence:
        geometryFailed === 0
          ? ['All zones contained inside modules with 0 overlaps.']
          : [`${outOfBoundsZoneIds.size} out-of-bounds, ${overlappingZoneIds.size} overlapping zone(s).`],
    },
    {
      key: 'egressRoutes',
      label: 'Hatches & Emergency Egress',
      weight: w.egressRoutes,
      score: egressScore,
      status:
        unreachableZones.length > 0 || egress.obstructions.length > 0
          ? 'fail'
          : egressFailed > 0
          ? 'caution'
          : 'pass',
      checksPassed: egressPassed,
      checksFailed: egressFailed,
      missingInputs: [],
      notModelled: ['Evacuation transit time (requires crew speed model)'],
      evidence: [
        `${egress.reachableExitCount} reachable exit(s)`,
        `${egress.obstructions.length} blocked hatch clearance(s)`,
      ],
    },
    {
      key: 'adjacencyNoise',
      label: 'Adjacency & Acoustic Separation',
      weight: w.adjacencyNoise,
      score: adjScore,
      status: adjConflicts.length > 0 ? 'caution' : 'pass',
      checksPassed: adjPassed,
      checksFailed: adjFailed,
      missingInputs: [],
      notModelled: ['Decibel (dBA) acoustic wave propagation'],
      evidence:
        adjConflicts.length === 0
          ? ['Quiet zones separated from noisy equipment.']
          : adjConflicts.map((c) => c.reason),
    },
    {
      key: 'lifeSupportSystems',
      label: 'Life Support & Resource Config',
      weight: w.lifeSupportSystems,
      score: lifeSupportScore,
      status: lsStatus,
      checksPassed: cap.lifeSupportCrewSupported && cap.lifeSupportCrewSupported >= crew ? 1 : 0,
      checksFailed: cap.lifeSupportCrewSupported !== null && cap.lifeSupportCrewSupported < crew ? 1 : 0,
      missingInputs: lsMissingInputs,
      notModelled: ['Closed-loop Sabatier / urine processor chemistry'],
      evidence: [
        hasLifeSupportZone
          ? cap.lifeSupportCrewSupported !== null
            ? `ECLSS rated ${cap.lifeSupportCrewSupported}/${crew} crew`
            : 'ECLSS present (rating not configured)'
          : 'No ECLSS zone placed',
        hasPowerZone ? 'Power distribution zone present' : 'No Power zone placed',
      ],
    },
    {
      key: 'resilienceRedundancy',
      label: 'Resilience & SPOF',
      weight: w.resilienceRedundancy,
      score: resilienceScore,
      status:
        activeModules.length === 0 || hasDamagedOrIsolatedMod
          ? 'fail'
          : design.modules.length <= 1
          ? 'partial'
          : depGraph.singlePointsOfFailure.length > 0
          ? 'caution'
          : 'pass',
      checksPassed: resiliencePassed,
      checksFailed: resilienceFailed,
      missingInputs: [],
      notModelled: ['Micrometeoroid penetration probability'],
      evidence:
        activeModules.length === 0
          ? ['All habitat modules compromised or detached.']
          : hasDamagedOrIsolatedMod
          ? ['Station operating in degraded single-module / isolated state after failure.']
          : design.modules.length <= 1
          ? ['Single-module layout: all functions share one hull.']
          : depGraph.singlePointsOfFailure.length === 0
          ? ['Critical functions distributed across modules.']
          : [`${depGraph.singlePointsOfFailure.length} single point(s) of failure detected.`],
    },
    {
      key: 'environmentPreparedness',
      label: 'Environment Preparedness',
      weight: w.environmentPreparedness,
      score: activeModules.length === 0 ? 0 : Math.max(0, envScore),
      status: activeModules.length === 0 ? 'fail' : envFailed > 0 ? 'caution' : 'pass',
      checksPassed: envPassed,
      checksFailed: envFailed,
      missingInputs: envMissing,
      notModelled: envNotModelled,
      evidence: [
        `Environment: ${design.mission.environment.toUpperCase()}`,
        'Radiation shelter evaluated qualitatively only.',
      ],
    },
  ];

  const totalWeight = categories.reduce((s, c) => s + c.weight, 0) || 100;
  const uncappedScore = Math.round(
    categories.reduce((s, c) => s + c.score * c.weight, 0) / totalWeight
  );

  const criticalIssues = issues.filter((i) => i.severity === 'critical');
  const majorIssues = issues.filter((i) => i.severity === 'major');
  const scoreCappedByCritical = criticalIssues.length > 0;
  const hasCollisions = overlappingZoneIds.size > 0 || outOfBoundsZoneIds.size > 0;
  // Hard-fail rule: total module loss -> 0%, zero exits -> <= 15%, overlap/out-of-bounds -> <= 25%, critical failures -> <= 45%, severe multi-major -> <= 74%
  const overallScore =
    activeModules.length === 0
      ? 0
      : egress.reachableExitCount === 0
      ? Math.min(uncappedScore, 15)
      : hasCollisions
      ? Math.min(uncappedScore, 25)
      : scoreCappedByCritical
      ? Math.min(uncappedScore, 45)
      : majorIssues.length >= 2 || congestionCount >= 2
      ? Math.min(uncappedScore, 74)
      : uncappedScore;

  const status: ScoreSummary['status'] =
    criticalIssues.length > 0
      ? 'Critical'
      : majorIssues.length > 0 || overallScore < 85
      ? 'Caution'
      : 'Optimal';

  const normalOpsScore = Math.round(
    (spaceScore * 0.25 + capScore * 0.3 + geoScore * 0.25 + adjScore * 0.2)
  );
  const emergencyResilienceScore = Math.round(
    (egressScore * 0.55 + resilienceScore * 0.3 + Math.max(0, envScore) * 0.15)
  );

  // Assessment coverage calculation (honest accounting!)
  const evaluatedCount = categories.reduce((s, c) => s + c.checksPassed + c.checksFailed, 0);
  const missingInputCount = categories.reduce((s, c) => s + c.missingInputs.length, 0);
  const notModelledCount = categories.reduce((s, c) => s + c.notModelled.length, 0);
  const qualitativeCount = 1; // radiation preparedness
  const totalTrackedChecks = evaluatedCount + missingInputCount + notModelledCount;
  const coveragePercent =
    totalTrackedChecks > 0 ? Math.round((evaluatedCount / totalTrackedChecks) * 100) : 0;

  // Sort issues by severity
  const sevRank: Record<ValidationIssue['severity'], number> = {
    critical: 0,
    major: 1,
    moderate: 2,
    minor: 3,
  };
  issues.sort((a, b) => sevRank[a.severity] - sevRank[b.severity]);

  const topReasonsBelow100 =
    overallScore < 100
      ? issues.slice(0, 3).map((i) => `${i.title}: ${i.explanation}`)
      : ['All implemented deterministic checks passed (coverage partial; not flight-certified).'];

  const contextTip =
    issues.length > 0
      ? `${issues[0].title} — ${issues[0].recommendedAction}`
      : 'All implemented layout checks pass. Try running a Module Loss simulation or Compare layouts.';

  return {
    overallScore,
    uncappedScore,
    scoreCappedByCritical,
    status,
    normalOpsScore,
    emergencyResilienceScore,
    coverage: {
      evaluatedCount,
      missingInputCount,
      qualitativeCount,
      notModelledCount,
      totalTrackedChecks,
      coveragePercent,
    },
    totalGrossVolumeM3: Number(totalGrossVolumeM3.toFixed(1)),
    totalUsableVolumeM3: Number(totalUsableVolumeM3.toFixed(1)),
    nhvPerCrewM3: Number(nhvPerCrewM3.toFixed(1)),
    requiredNhvPerCrewM3,
    sleepAvailable: cap.sleepAvailable,
    sleepRequired: cap.sleepRequired,
    workAvailable: cap.workAvailable,
    workRequired: cap.workRequired,
    hygieneAvailable: cap.hygieneAvailable,
    hygieneRequired: cap.hygieneRequired,
    medicalAvailable: cap.medicalAvailable,
    medicalRequired: cap.medicalRequired,
    exerciseAvailable: cap.exerciseAvailable,
    exerciseRequired: cap.exerciseRequired,
    lifeSupportCrewSupported: cap.lifeSupportCrewSupported,
    categories,
    zoneReports: cap.zoneReports,
    routeResults: egress.routeResults,
    blockedHatchIds: egress.blockedHatchIds,
    overlappingZoneIds: Array.from(overlappingZoneIds),
    outOfBoundsZoneIds: Array.from(outOfBoundsZoneIds),
    issues,
    topReasonsBelow100,
    contextTip,
    dependencyGraph: depGraph,
    evaluatedAt: new Date().toISOString(),
  };
}

export function applyDeterministicFix(
  design: HabitatDesign,
  fix: DeterministicFix
): HabitatDesign {
  const clone: HabitatDesign = structuredClone(design);
  const now = new Date().toISOString();
  clone.updatedAt = now;

  if (fix.actionType === 'relocate_zone') {
    const zoneId = String(fix.payload.zoneId);
    const z = clone.zones.find((item) => item.id === zoneId);
    if (z) {
      if (typeof fix.payload.moduleId === 'string') z.moduleId = fix.payload.moduleId;
      if (typeof fix.payload.x === 'number') z.x = fix.payload.x;
      if (typeof fix.payload.z === 'number') z.z = fix.payload.z;
    }
  } else if (fix.actionType === 'add_berths') {
    const zoneId = String(fix.payload.zoneId);
    const targetCrew = Number(fix.payload.targetCrew ?? clone.mission.crewSize);
    const z = clone.zones.find((item) => item.id === zoneId);
    const mod = clone.modules.find((m) => m.id === z?.moduleId);
    if (z && mod) {
      const env = getModuleUsableEnvelope(mod);
      z.berthConfig = {
        berthLength: 2.0,
        berthWidth: 0.9,
        accessClearance: 0.55,
        berthHeight: 1.0,
        allowStacking: true,
        stackedLevels: 2,
      };
      z.height = Math.min(env.maxHeight, Math.max(z.height, 2.35));
      const perLevelNeeded = Math.ceil(targetCrew / 2);
      z.length = Math.min(env.halfLength * 2 - 1.2, Math.max(z.length, Math.min(4.2, perLevelNeeded * 2.0)));
      z.width = Math.min(env.halfWidth * 2 - 0.2, Math.max(z.width, perLevelNeeded > 2 ? 2.8 : 2.3));
      const spot = findValidPlacementInModule(clone, mod.id, z.length, z.width, z.height, z.id);
      if (spot) {
        z.x = spot.x;
        z.z = spot.z;
      }
    }
  } else if (fix.actionType === 'add_zone') {
    const moduleId = String(fix.payload.moduleId);
    const type = fix.payload.type as ZoneSpec['type'];
    const cat = ZONE_CATALOG[type];
    const x = Number(fix.payload.x ?? 0);
    const zPos = Number(fix.payload.z ?? 0);
    clone.zones.push({
      id: `zone-${type}-${Date.now().toString(36)}`,
      moduleId,
      type,
      name: cat.label,
      x,
      y: 0,
      z: zPos,
      length: cat.defaultLength,
      width: cat.defaultWidth,
      height: cat.defaultHeight,
      rotationDeg: 0,
      ...(type === 'life_support' ? { supportedCrewRating: clone.mission.crewSize } : {}),
    });
  }

  return clone;
}
