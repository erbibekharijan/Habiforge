import { CORE_ZONE_TYPES, ZONE_CATALOG } from '@/src/data/zoneCatalog';
import { evaluateAdjacencyAndNoise } from '@/src/engine/adjacencyEngine';
import {
  auditZoneDimensions,
  evaluateRadiationShelterCrewCapacity,
  evaluateZoneCapacities,
  getZoneMinimumRequirements,
} from '@/src/engine/capacityEngine';
import { buildDependencyGraph } from '@/src/engine/dependencyEngine';
import {
  boxesOverlap3D,
  computeModuleGrossVolumeM3,
  detectHatchObstructions,
  getModuleUsableEnvelope,
  getZoneLocalBounds3D,
  isZoneInsideModule,
} from '@/src/engine/geometryEngine';
import {
  evaluateEgressRoutes,
  evaluateModuleInteriorConnectivity,
} from '@/src/engine/routeEngine';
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
 * avoiding other zones, hatch clearance boxes, and central walkways while
 * guaranteeing the module's 2D interior walkable path stays unblocked.
 */
export function findValidPlacementInModule(
  design: HabitatDesign,
  moduleId: string,
  zoneLength: number,
  zoneWidth: number,
  zoneHeight: number,
  excludeZoneId?: string,
  rotationDeg: ZoneSpec['rotationDeg'] = 0
): { x: number; z: number } | null {
  const mod = design.modules.find((m) => m.id === moduleId);
  if (!mod) return null;
  const env = getModuleUsableEnvelope(mod);
  const step = 0.25;
  const rotated = rotationDeg === 90 || rotationDeg === 270;
  const effLen = rotated ? zoneWidth : zoneLength;
  const effWid = rotated ? zoneLength : zoneWidth;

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
    rotationDeg,
  };

  const candidates: { x: number; z: number; penalty: number }[] = [];

  for (let x = -env.halfLength + effLen / 2; x <= env.halfLength - effLen / 2 + 0.01; x += step) {
    for (let z = -env.halfWidth + effWid / 2; z <= env.halfWidth - effWid / 2 + 0.01; z += step) {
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
      let aislePenalty = 0;
      for (const other of design.zones) {
        if (other.moduleId !== moduleId || other.id === excludeZoneId) continue;
        const ob = getZoneLocalBounds3D(other);
        if (boxesOverlap3D(paddedProbeBounds, ob, 0.0)) {
          collides = true;
          break;
        }
        const overlapX = Math.min(probeBounds.maxX, ob.maxX) - Math.max(probeBounds.minX, ob.minX);
        const gapZ = Math.max(probeBounds.minZ - ob.maxZ, ob.minZ - probeBounds.maxZ);
        if (overlapX >= 0.35 && gapZ >= 0 && gapZ < 0.78) {
          aislePenalty += 40 + (0.78 - gapZ) * 30;
        }
      }
      if (collides) continue;

      const testDesign: HabitatDesign = {
        ...design,
        zones: [...design.zones.filter((z2) => z2.id !== excludeZoneId), candidateProbe],
      };

      // Check hatch clearance inside this module
      const obstructions = detectHatchObstructions(testDesign);
      if (obstructions.some((o) => o.obstructingZoneIds.includes(candidateProbe.id))) {
        continue;
      }

      // Strongly prefer side-wall alignment (away from central z=0 walkway)
      const distFromWall = Math.max(0, env.halfWidth - effWid / 2 - Math.abs(candidateProbe.z));
      const corridorPenalty = distFromWall * 8 + (Math.abs(candidateProbe.z) < 0.45 ? 18 : 0);
      candidates.push({
        x: candidateProbe.x,
        z: candidateProbe.z,
        penalty: aislePenalty + corridorPenalty,
      });
    }
  }

  candidates.sort((a, b) => a.penalty - b.penalty);
  const baseZones = design.zones.filter((z2) => z2.id !== excludeZoneId);

  for (const cand of candidates) {
    const testProbe = { ...candidateProbe, x: cand.x, z: cand.z };
    const walk = evaluateModuleInteriorConnectivity(
      { ...design, zones: [...baseZones, testProbe] },
      moduleId
    );
    if (!walk || walk.fullyConnected) {
      return { x: cand.x, z: cand.z };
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

  // 2. Volume & Space (continuous concave NHV curve + floor saturation penalty)
  const totalGrossVolumeM3 = activeModules.reduce(
    (sum, m) => sum + computeModuleGrossVolumeM3(m),
    0
  );
  const totalUsableVolumeM3 = totalGrossVolumeM3 * t.usableVolumeFraction;
  const nhvPerCrewM3 = totalUsableVolumeM3 / crew;
  const requiredNhvPerCrewM3 = getRequiredNhvPerCrewM3(design);

  const totalUsableFloorAreaM2 = activeModules.reduce((sum, m) => {
    const env = getModuleUsableEnvelope(m);
    return sum + env.halfLength * 2 * (env.halfWidth * 2);
  }, 0);
  const totalActiveZoneAreaM2 = activeZones.reduce((sum, z) => sum + z.length * z.width, 0);
  const floorUtilization =
    totalUsableFloorAreaM2 > 0 ? totalActiveZoneAreaM2 / totalUsableFloorAreaM2 : 0;
  const crowdingPenalty =
    floorUtilization > 0.82 ? Math.min(12, ((floorUtilization - 0.82) / 0.18) * 12) : 0;

  let spaceScore = 100;
  let spacePassed = 0;
  let spaceFailed = 0;

  if (activeModules.length === 0 || nhvPerCrewM3 < requiredNhvPerCrewM3) {
    const ratio = activeModules.length === 0 ? 0 : Math.max(0, nhvPerCrewM3 / requiredNhvPerCrewM3);
    spaceScore =
      activeModules.length === 0
        ? 0
        : Math.max(0, Math.round(92 * Math.pow(ratio, 1.3) - crowdingPenalty));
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
    const ratio = nhvPerCrewM3 / Math.max(1, requiredNhvPerCrewM3);
    const marginBonus = 5 * Math.min(1, (ratio - 1) / 0.35);
    spaceScore = Math.max(0, Math.min(100, Math.round(95 + marginBonus - crowdingPenalty)));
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

  // Check ALL placed zones for minimum floor area, usable volume, AND length/width/height dimensions
  let undersizedCoreCount = 0;
  for (const rep of cap.zoneReports) {
    if (rep.grossVolumeM3 <= 0) continue; // damaged or isolated already flagged
    if (rep.type === 'sleep' || rep.type === 'radiation_shelter') continue; // sleep & radiation shelter have dedicated authoritative checks
    const zoneSpec = activeZones.find((z) => z.id === rep.zoneId);
    if (!zoneSpec) continue;
    const minReq = getZoneMinimumRequirements(
      rep.type,
      crew,
      design.mission.durationDays,
      t.usableVolumeFraction
    );
    const dimAudit = auditZoneDimensions(zoneSpec, minReq, t.usableVolumeFraction);

    if (!dimAudit.valid) {
      capFailed++;
      undersizedCoreCount++;
      const isCriticalDim =
        !dimAudit.heightOk && zoneSpec.height < minReq.minHeightM - 0.25;
      issues.push({
        id: `issue-min-size-${rep.zoneId}`,
        ruleId: 'CAP-003',
        category: 'crewCapacity',
        severity: isCriticalDim ? 'major' : 'moderate',
        title: `${rep.name} undersized for ${crew} crew (${design.mission.durationDays}d)`,
        affectedIds: [rep.zoneId],
        affectedLabels: [rep.name],
        measuredValue: `${zoneSpec.length.toFixed(1)}×${zoneSpec.width.toFixed(1)}×${zoneSpec.height.toFixed(1)} m (${rep.floorAreaM2} m² · ${rep.usableVolumeM3} m³ usable)`,
        expectedValue: `>= ${minReq.minAreaM2} m² · ${minReq.minVolumeM3} m³ usable · >= ${minReq.minLengthM}×${minReq.minWidthM}×${minReq.minHeightM} m`,
        explanation: `${dimAudit.summary ?? ''} ${rep.notes}`.trim(),
        whyItMatters: `Physical dimensions or usable volume cannot safely support ${crew} crew (${dimAudit.deficits.join('; ')}).`,
        recommendedAction: `Expand ${rep.name} to at least ${minReq.minLengthM}×${minReq.minWidthM}×${minReq.minHeightM} m (${minReq.minAreaM2} m² · ${minReq.minVolumeM3} m³ usable).`,
        sourceType: 'project_rule',
        sourceCitation: 'Crew, Duration & Physical Dimension Sizing Rule',
        limitations: 'Checks floor area, usable volume (72% net), and minimum length/width/height.',
        blocking: false,
      });
    }
  }

  // Flag completely empty habitat (modules exist, 0 interior zones placed)
  if (activeModules.length > 0 && activeZones.length === 0) {
    issues.push({
      id: 'issue-empty-habitat',
      ruleId: 'CAP-003',
      category: 'crewCapacity',
      severity: 'critical',
      title: 'Empty habitat hull — no functional zones placed',
      affectedIds: activeModules.map((m) => m.id),
      affectedLabels: activeModules.map((m) => m.name),
      measuredValue: '0 interior zones',
      expectedValue: '>= 7 core functional zones',
      explanation:
        'Habitat modules contain zero interior compartments (no sleeping quarters, galley, hygiene, medical, storage, or life support).',
      whyItMatters: 'An empty pressurized shell cannot sustain crew life, rest, food, or emergency survival.',
      recommendedAction: 'Place core functional zones from the bottom tray or run Auto-Design.',
      sourceType: 'project_rule',
      sourceCitation: 'Minimum Habitable Outfitting Invariant',
      limitations: 'Checks presence of outfitted functional zones inside active modules.',
      blocking: true,
    });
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

  for (const block of egress.interiorBlockages) {
    egressFailed++;
    const blockerId = block.blockingZoneIds[0];
    const blocker = blockerId ? design.zones.find((z) => z.id === blockerId) : undefined;
    const relocation = blocker
      ? findValidPlacementInModule(
          design,
          block.moduleId,
          blocker.length,
          blocker.width,
          blocker.height,
          blocker.id,
          blocker.rotationDeg
        )
      : null;

    const cutTargets = [...block.unreachableZoneNames, ...block.severedHatchNames];
    issues.push({
      id: `issue-path-blocked-${block.moduleId}`,
      ruleId: 'EGR-004',
      category: 'egressRoutes',
      severity: 'critical',
      title: `Path blocked inside ${block.moduleName} by ${block.blockingZoneNames.join(', ')}`,
      affectedIds: [
        block.moduleId,
        ...block.blockingZoneIds,
        ...block.unreachableZoneIds,
        ...block.severedHatchIds,
      ],
      affectedLabels: [
        block.moduleName,
        ...block.blockingZoneNames,
        ...cutTargets,
      ],
      measuredValue: '0 clear path',
      expectedValue: '>= 0.65 m continuous walkable corridor',
      explanation: `${block.summary} Crew cannot traverse past ${block.blockingZoneNames.join(', ') || 'center obstacle'} to reach ${cutTargets.join(', ') || 'opposite side'}.`,
      whyItMatters:
        'A compartment placed across the middle walkway isolates crew from essential rooms, transfer hatches, and emergency exits.',
      recommendedAction: blocker
        ? `Shift ${blocker.name} toward a side wall (left/right of central aisle) so crew can walk past freely.`
        : `Rearrange zones inside ${block.moduleName} to open a continuous >= 0.65 m corridor.`,
      sourceType: 'project_rule',
      sourceCitation: '2D Interior Walkway BFS Reachability',
      limitations: 'Checks 2D deck circulation around zone footprints with 0.58 m minimum body clearance.',
      blocking: true,
      fix:
        blocker && relocation
          ? {
              label: `Move ${blocker.name} to side`,
              description: `Shift ${blocker.name} to (${relocation.x}, ${relocation.z}) to clear the central walkway inside ${block.moduleName}.`,
              actionType: 'relocate_zone',
              payload: { zoneId: blocker.id, x: relocation.x, z: relocation.z },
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
      explanation: `Route check found no open walkable path from ${unreachableZones.map((u) => u.zoneName).join(', ')} to any external exit.`,
      whyItMatters: 'Crew in isolated or blocked compartments cannot evacuate during a hazard.',
      recommendedAction: 'Clear blocked walkways or hatches, open isolated connections, or add an external exit.',
      sourceType: 'project_rule',
      sourceCitation: 'Deterministic 2D + Inter-Module BFS Reachability',
      limitations: 'Walkable deck + hatch graph reachability; evacuation transit time is not calculated.',
      blocking: true,
    });
  } else if (activeZones.length > 0) {
    egressPassed += activeZones.length;
  }

  if (
    (crew > t.requireDualEgressAboveCrew || activeModules.length > 1) &&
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

  if (egress.internalPartitionCount > 1) {
    egressFailed++;
    issues.push({
      id: 'issue-egress-partitioned',
      ruleId: 'EGR-003',
      category: 'egressRoutes',
      severity: 'major',
      title: `Pressurized habitat split into ${egress.internalPartitionCount} isolated sections`,
      affectedIds: activeModules.map((m) => m.id),
      affectedLabels: activeModules.map((m) => m.name),
      measuredValue: `${egress.internalPartitionCount} disconnected pressurized islands`,
      expectedValue: '1 unified pressurized network',
      explanation: `An internal transfer hatch or tunnel between active modules is closed or failed, cutting crew off from zones in adjacent modules without external EVA.`,
      whyItMatters: 'Crew trapped on one side lose indoor access to sleep, medical, sanitation, galley, or ECLSS compartments in other modules.',
      recommendedAction: 'Restore internal hatch passage or verify both isolated sections hold redundant life support and exits.',
      sourceType: 'project_rule',
      sourceCitation: 'Inter-Module Pressurized Continuity Check',
      limitations: 'Topological module-graph connectivity.',
      blocking: false,
    });
  }

  // 5. Adjacency & Noise
  const adjConflicts = evaluateAdjacencyAndNoise(design);
  const adjPassed = Math.max(0, activeZones.length - adjConflicts.length);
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

  // 6. Dependency & Resilience (Multi-Module Capability Entropy & Survival)
  const blockedSet = new Set(egress.blockedHatchIds);
  const disconnectedSet = new Set(egress.disconnectedModuleIds);
  const depGraph = buildDependencyGraph(design, blockedSet, disconnectedSet);

  const hasDamagedOrIsolatedMod = design.modules.some((m) => m.damaged || m.isolated);
  const damagedOrIsolatedCount = design.modules.filter((m) => m.damaged || m.isolated).length;

  const criticalCaps: {
    key: string;
    weight: number;
    hasInModule: (modId: string) => boolean;
  }[] = [
    {
      key: 'sleep',
      weight: 0.24,
      hasInModule: (modId) => activeZones.some((z) => z.moduleId === modId && z.type === 'sleep'),
    },
    {
      key: 'life_support',
      weight: 0.22,
      hasInModule: (modId) =>
        activeZones.some(
          (z) =>
            z.moduleId === modId &&
            z.type === 'life_support' &&
            (z.supportedCrewRating === undefined || z.supportedCrewRating > 0)
        ),
    },
    {
      key: 'power',
      weight: 0.18,
      hasInModule: (modId) =>
        activeZones.some(
          (z) =>
            z.moduleId === modId &&
            z.type === 'power' &&
            (z.powerOutputKw === undefined || z.powerOutputKw > 0)
        ),
    },
    {
      key: 'medical',
      weight: 0.14,
      hasInModule: (modId) => activeZones.some((z) => z.moduleId === modId && z.type === 'medical'),
    },
    {
      key: 'food',
      weight: 0.12,
      hasInModule: (modId) => activeZones.some((z) => z.moduleId === modId && z.type === 'food'),
    },
    {
      key: 'external_exit',
      weight: 0.1,
      hasInModule: (modId) =>
        design.hatches.some(
          (h) =>
            h.moduleId === modId &&
            h.kind === 'external_exit' &&
            h.status === 'open' &&
            !blockedSet.has(h.id)
        ),
    },
  ];

  let resilienceWeightedSum = 0;
  for (const fn of criticalCaps) {
    const hostCount = activeModules.filter((m) => fn.hasInModule(m.id)).length;
    if (hostCount === 0) {
      resilienceWeightedSum += 0;
    } else if (hostCount === 1) {
      resilienceWeightedSum += fn.weight * (design.modules.length > 1 ? 0.45 : 0.65);
    } else {
      resilienceWeightedSum += fn.weight * 1.0;
    }
  }

  const structuralSurvivalFactor =
    design.modules.length > 0
      ? Math.pow(activeModules.length / design.modules.length, 0.35)
      : 0;

  let resilienceScore =
    activeModules.length === 0
      ? 0
      : Math.round(
          Math.max(
            0,
            Math.min(100, resilienceWeightedSum * 100 * structuralSurvivalFactor)
          )
        );
  let resiliencePassed = 0;
  let resilienceFailed = 0;

  if (activeModules.length === 0) {
    resilienceScore = 0;
    resilienceFailed = Math.max(1, design.modules.length);
  } else if (hasDamagedOrIsolatedMod) {
    const spofCount = depGraph.singlePointsOfFailure.length;
    resilienceFailed = Math.max(1, spofCount);
  } else if (design.modules.length > 1) {
    const spofCount = depGraph.singlePointsOfFailure.length;
    if (spofCount > 0) {
      resilienceFailed = spofCount;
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
    resilienceScore = Math.max(40, Math.min(72, resilienceScore));
  }

  // 7. Life Support, Power Bus & Consumable Endurance (Coupled Physical Subsystems)
  const activeLsZones = activeZones.filter((z) => z.type === 'life_support');
  const activePowerZones = activeZones.filter((z) => z.type === 'power');
  const hasLifeSupportZone = activeLsZones.length > 0;
  const hasPowerZone = activePowerZones.length > 0;
  const hazards = design.activeHazards;

  const lsMissingInputs: string[] = [];
  if (design.mission.oxygenReserveKg === undefined) lsMissingInputs.push('O₂ reserve (kg)');
  if (design.mission.waterReserveLiters === undefined) lsMissingInputs.push('Water reserve (L)');
  if (design.mission.powerGenerationKw === undefined) lsMissingInputs.push('Power generation (kW)');

  // 7a. Atmosphere / ECLSS + O2 Reserve Endurance
  let eclssRatio = 0;
  if (activeModules.length > 0) {
    if (!hasLifeSupportZone) {
      eclssRatio = hasDamagedOrIsolatedMod ? 0 : 0.45;
    } else if (cap.lifeSupportCrewSupported !== null) {
      eclssRatio = Math.min(1, cap.lifeSupportCrewSupported / crew);
    } else {
      eclssRatio = 0.72;
    }
  }

  let o2BridgeCoverage = 1;
  let o2DaysRemaining: number | null = null;
  if (
    design.mission.oxygenReserveKg !== undefined &&
    design.mission.oxygenConsumptionKgPerCrewDay !== undefined &&
    design.mission.oxygenConsumptionKgPerCrewDay > 0
  ) {
    o2DaysRemaining =
      design.mission.oxygenReserveKg /
      (crew * design.mission.oxygenConsumptionKgPerCrewDay);
    if (hazards?.oxygenLoopFailed) {
      const emergencyBridgeTargetDays = Math.max(
        10,
        Math.min(35, design.mission.durationDays * 0.25)
      );
      o2BridgeCoverage = Math.min(1, o2DaysRemaining / emergencyBridgeTargetDays);
    } else {
      o2BridgeCoverage = Math.min(
        1,
        o2DaysRemaining / Math.max(1, design.mission.durationDays)
      );
    }
  }

  let atmoIndex = eclssRatio;
  if (hazards?.oxygenLoopFailed) {
    atmoIndex =
      eclssRatio === 0
        ? Math.min(0.42, o2BridgeCoverage * 0.25)
        : Math.min(0.78, eclssRatio * 0.5 + o2BridgeCoverage * 0.28);
    const isZero = eclssRatio === 0 && o2BridgeCoverage < 0.35;
    issues.push({
      id: 'issue-ls-o2-loop',
      ruleId: 'CAP-003',
      category: 'lifeSupportSystems',
      severity: isZero ? 'critical' : 'major',
      title: 'Primary O₂ regeneration loop offline',
      affectedIds: activeLsZones.map((z) => z.id),
      affectedLabels: ['Life Support (ECLSS)'],
      measuredValue:
        o2DaysRemaining !== null
          ? `${o2DaysRemaining.toFixed(1)}d reserve (${cap.lifeSupportCrewSupported ?? 0}/${crew} ECLSS)`
          : `${cap.lifeSupportCrewSupported ?? 0}/${crew} crew ECLSS`,
      expectedValue: `${crew} crew closed-loop O₂`,
      explanation:
        o2DaysRemaining !== null
          ? `Closed-loop O₂ generation failed; emergency reserves cover ~${o2DaysRemaining.toFixed(1)} days for ${crew} crew.`
          : 'Closed-loop O₂ generation failed; crew relies on chemical/tank backup.',
      whyItMatters: 'Crew survival depends on continuous CO₂ scrubbing and oxygen supply.',
      recommendedAction: 'Switch to backup O₂ canisters / LiOH scrubbers or add redundant ECLSS module.',
      sourceType: 'project_rule',
      sourceCitation: 'ECLSS O₂ Loop & Reserve Endurance Model',
      limitations: 'Assumes steady-state metabolic O₂ consumption rate.',
      blocking: isZero,
    });
  } else if (o2DaysRemaining !== null && o2BridgeCoverage < 0.92) {
    atmoIndex = eclssRatio * (0.5 + 0.5 * o2BridgeCoverage);
    issues.push({
      id: 'issue-ls-o2-reserve',
      ruleId: 'CAP-003',
      category: 'lifeSupportSystems',
      severity: o2BridgeCoverage < 0.6 ? 'major' : 'moderate',
      title: `O₂ reserve short for ${crew} crew · ${design.mission.durationDays}d`,
      affectedIds: [],
      affectedLabels: ['O₂ Reserves'],
      measuredValue: `${o2DaysRemaining.toFixed(1)} days`,
      expectedValue: `${design.mission.durationDays} days`,
      explanation: `Configured oxygen reserves (${design.mission.oxygenReserveKg} kg) last ~${o2DaysRemaining.toFixed(1)} days at ${crew} crew consumption, below the ${design.mission.durationDays}-day target.`,
      whyItMatters: 'Increased crew size or extended mission duration depletes contingency O₂ buffers early.',
      recommendedAction: 'Increase O₂ reserve mass or reduce mission duration/crew overlap.',
      sourceType: 'project_rule',
      sourceCitation: 'Crew Metabolic Oxygen Balance',
      limitations: 'Deterministic tank depletion calculation.',
      blocking: false,
    });
  }

  if (activeModules.length > 0 && cap.lifeSupportCrewSupported !== null && hasLifeSupportZone && cap.lifeSupportCrewSupported < crew && !hazards?.oxygenLoopFailed) {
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
  } else if (activeModules.length > 0 && !hasLifeSupportZone && hasDamagedOrIsolatedMod) {
    issues.push({
      id: 'issue-ls-lost-module',
      ruleId: 'CAP-003',
      category: 'lifeSupportSystems',
      severity: 'critical',
      title: 'All active ECLSS life support lost in isolated module',
      affectedIds: [],
      affectedLabels: ['Life Support (ECLSS)'],
      measuredValue: '0 active ECLSS bays',
      expectedValue: `>= ${crew} crew capacity`,
      explanation: 'The module containing the habitat Life Support (ECLSS) rack was lost or sealed off.',
      whyItMatters: 'Surviving compartments have no active CO₂ scrubbing or atmospheric revitalization.',
      recommendedAction: 'Install a redundant ECLSS rack in another module.',
      sourceType: 'project_rule',
      sourceCitation: 'Active Module ECLSS Availability',
      limitations: 'Topological subsystem presence check.',
      blocking: true,
    });
  }

  // 7b. Power Generation, Load Demand & Battery Endurance
  const requiredLoadKw = design.mission.powerLoadKw ?? crew * 1.6;
  const activePowerKw = !hasPowerZone
    ? 0
    : activePowerZones.reduce((sum, z) => {
        if (z.powerOutputKw !== undefined) return sum + Math.max(0, z.powerOutputKw);
        return sum + (design.mission.powerGenerationKw ?? crew * 2.0) / activePowerZones.length;
      }, 0);
  const powerRatio =
    requiredLoadKw > 0 ? Math.min(1, activePowerKw / requiredLoadKw) : activePowerKw > 0 ? 1 : 0;

  const batteryHours =
    requiredLoadKw > 0 && design.mission.batteryReserveKwh !== undefined
      ? design.mission.batteryReserveKwh / requiredLoadKw
      : 10;
  const targetBatteryBridgeHours =
    design.mission.environment === 'moon'
      ? 120
      : design.mission.environment === 'mars'
      ? 48
      : 12;
  const batteryCoverage = Math.min(1, batteryHours / targetBatteryBridgeHours);

  let powerIndex = 0;
  if (activeModules.length > 0) {
    if (!hasPowerZone) {
      powerIndex = hasDamagedOrIsolatedMod ? 0 : 0.4;
    } else if (hazards?.powerBusFailed) {
      powerIndex = Math.min(0.72, powerRatio * 0.65 + batteryCoverage * 0.35);
    } else {
      powerIndex = powerRatio * 0.85 + batteryCoverage * 0.15;
    }
  }

  if (activeModules.length > 0 && (hazards?.powerBusFailed || (hasPowerZone && powerRatio < 0.95) || (!hasPowerZone && hasDamagedOrIsolatedMod))) {
    const severity: ValidationIssue['severity'] =
      activePowerKw <= 0 && (!hazards?.powerBusFailed || batteryCoverage < 0.25)
        ? 'critical'
        : powerRatio < 0.5
        ? 'major'
        : 'moderate';
    issues.push({
      id: 'issue-ls-power-deficit',
      ruleId: 'CAP-003',
      category: 'lifeSupportSystems',
      severity,
      title:
        activePowerKw <= 0
          ? 'Primary Power Bus Offline (Battery / Load-Shedding Mode)'
          : `Power deficit (${activePowerKw.toFixed(1)} / ${requiredLoadKw.toFixed(1)} kW)`,
      affectedIds: activePowerZones.map((z) => z.id),
      affectedLabels: ['Power Distribution'],
      measuredValue: `${activePowerKw.toFixed(1)} kW (${batteryHours.toFixed(1)}h battery)`,
      expectedValue: `${requiredLoadKw.toFixed(1)} kW continuous load`,
      explanation: `Active electrical bus supplies ${activePowerKw.toFixed(1)} kW against ${requiredLoadKw.toFixed(1)} kW habitat demand.`,
      whyItMatters: 'ECLSS scrubbers, thermal loops, and medical equipment require uninterrupted bus power.',
      recommendedAction: 'Engage emergency load-shedding / fuel-cell backup or distribute redundant power bays across modules.',
      sourceType: 'project_rule',
      sourceCitation: 'Power Bus Supply vs Load Balance',
      limitations: 'Steady-state kW bus balance and battery hours estimate.',
      blocking: severity === 'critical',
    });
  }

  // 7c. Potable Water & Closed-Loop Recovery
  const waterEff = hazards?.waterLoopFailed ? hazards.waterLoopEfficiency ?? 0 : 0.9;
  let waterCoverage = 1;
  let waterDaysRemaining: number | null = null;
  if (
    design.mission.waterReserveLiters !== undefined &&
    design.mission.waterConsumptionLitersPerCrewDay !== undefined &&
    design.mission.waterConsumptionLitersPerCrewDay > 0
  ) {
    const netLossPerCrewDay = Math.max(
      0.08,
      design.mission.waterConsumptionLitersPerCrewDay * (1 - waterEff)
    );
    waterDaysRemaining = design.mission.waterReserveLiters / (crew * netLossPerCrewDay);
    waterCoverage = Math.min(
      1,
      waterDaysRemaining / Math.max(1, design.mission.durationDays)
    );
  }

  const waterIndex =
    activeModules.length === 0
      ? 0
      : hazards?.waterLoopFailed
      ? Math.min(0.68, waterCoverage * 0.85 + (waterEff > 0 ? 0.15 : 0))
      : 0.25 + 0.75 * waterCoverage;

  if (activeModules.length > 0 && (hazards?.waterLoopFailed || waterCoverage < 0.85)) {
    const sev: ValidationIssue['severity'] =
      waterCoverage < 0.2 ? 'critical' : waterCoverage < 0.65 || hazards?.waterLoopFailed ? 'major' : 'moderate';
    issues.push({
      id: 'issue-ls-water',
      ruleId: 'CAP-003',
      category: 'lifeSupportSystems',
      severity: sev,
      title: hazards?.waterLoopFailed
        ? 'Water Recycling Loop Offline / Leaking'
        : `Potable water margin low (${waterDaysRemaining?.toFixed(1) ?? '?'}d)`,
      affectedIds: [],
      affectedLabels: ['Water Recovery Loop'],
      measuredValue:
        waterDaysRemaining !== null
          ? `${waterDaysRemaining.toFixed(1)}d (${Math.round(waterEff * 100)}% recovery)`
          : `${Math.round(waterEff * 100)}% recovery`,
      expectedValue: `${design.mission.durationDays}d endurance`,
      explanation:
        waterDaysRemaining !== null
          ? `At ${Math.round(waterEff * 100)}% water recovery, ${design.mission.waterReserveLiters} L lasts ~${waterDaysRemaining.toFixed(1)} days for ${crew} crew (mission ${design.mission.durationDays}d).`
          : 'Water recovery loop failed, accelerating potable reserve depletion.',
      whyItMatters: 'Crew hydration, hygiene, and O₂ electrolysis depend on continuous water recovery.',
      recommendedAction: 'Engage water rationing & condensate capture or increase potable water reserve.',
      sourceType: 'project_rule',
      sourceCitation: 'Closed-Loop Water Mass Balance',
      limitations: 'Deterministic recovery efficiency balance.',
      blocking: sev === 'critical',
    });
  }

  let lifeSupportScore = 0;
  let lsStatus: CategoryAssessment['status'] = 'fail';
  if (activeModules.length > 0) {
    lifeSupportScore = Math.max(
      0,
      Math.min(100, Math.round((atmoIndex * 0.42 + powerIndex * 0.34 + waterIndex * 0.24) * 100))
    );
    lsStatus =
      lifeSupportScore < 45
        ? 'fail'
        : lifeSupportScore < 80 || hazards?.oxygenLoopFailed || hazards?.powerBusFailed || hazards?.waterLoopFailed
        ? 'caution'
        : lsMissingInputs.length > 0 || !hasLifeSupportZone
        ? 'partial'
        : 'pass';
  }

  // 8. Environment Preparedness (Distinct Orbit vs Moon vs Mars + Radiation Storm Physics)
  let envScore = 100;
  let envPassed = 0;
  let envFailed = 0;
  const envMissing: string[] = [];
  const envNotModelled: string[] = ['Radiation dose transport (mSv)', 'Thermal radiator heat balance (W)'];

  if (design.mission.environment === 'orbit') {
    if (crew >= 3 && egress.reachableExitCount < 2) {
      envFailed++;
      envScore -= 26;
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
    const airlocks = activeZones.filter((z) => z.type === 'airlock');
    if (airlocks.length === 0) {
      envFailed++;
      envScore -= 42;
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
            envScore -= 18;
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

  // 8b. Radiation Storm Shelter Presence, Crew Sizing & Active Solar Particle Event Response
  const activeShelters = activeZones.filter((z) => z.type === 'radiation_shelter');
  const stormReinforced = Boolean(hazards?.stormShelterReinforced && activeModules.length > 0);
  const minShelterReq = getZoneMinimumRequirements(
    'radiation_shelter',
    crew,
    design.mission.durationDays,
    t.usableVolumeFraction
  );
  const rawShelterCap = activeShelters.reduce(
    (sum, z) => sum + evaluateRadiationShelterCrewCapacity(z, t.usableVolumeFraction, false, crew),
    0
  );
  const shelterCrewCap = stormReinforced ? Math.max(crew, rawShelterCap) : rawShelterCap;
  const hasAnyStormShelter = activeShelters.length > 0 || stormReinforced;
  const shelterCoverage = !hasAnyStormShelter ? 0 : Math.min(1, shelterCrewCap / crew);
  const stormActive = Boolean(hazards?.radiationStormActive);

  const shelterDimIssues = activeShelters
    .map((s) => ({
      shelter: s,
      audit: auditZoneDimensions(s, minShelterReq, t.usableVolumeFraction),
    }))
    .filter((item) => !item.audit.valid);

  if (
    design.mission.durationDays >= t.requireRadiationShelterDays ||
    design.mission.environment !== 'orbit' ||
    stormActive ||
    activeShelters.length > 0
  ) {
    if (!hasAnyStormShelter) {
      envFailed++;
      const penalty = stormActive
        ? 72
        : design.mission.environment !== 'orbit' || design.mission.durationDays >= 120
        ? 42
        : 28;
      envScore -= penalty;
      const targetMod = activeModules[0];
      const spot = targetMod
        ? findValidPlacementInModule(
            design,
            targetMod.id,
            minShelterReq.minLengthM,
            minShelterReq.minWidthM,
            minShelterReq.minHeightM
          )
        : null;
      issues.push({
        id: stormActive ? 'issue-env-storm-unshielded' : 'issue-env-shelter',
        ruleId: 'ENV-002',
        category: 'environmentPreparedness',
        severity: stormActive ? 'critical' : design.mission.durationDays >= 120 ? 'major' : 'moderate',
        title: stormActive
          ? 'Unshielded Crew During Active Radiation Storm'
          : 'No designated Radiation Storm Shelter',
        affectedIds: [],
        affectedLabels: ['Radiation Shelter'],
        measuredValue: '0 shelters',
        expectedValue: `>= ${crew}-crew shelter (${minShelterReq.minAreaM2} m² · ${minShelterReq.minVolumeM3} m³ usable)`,
        explanation: stormActive
          ? `An active Solar Particle Event hits this ${design.mission.environment} habitat with zero active radiation shelter capacity.`
          : `This ${design.mission.durationDays}-day ${design.mission.environment} mission lacks a dedicated radiation-shielded storm shelter for solar particle events.`,
        whyItMatters: 'Deep-space, lunar, and Martian crews require water/polyethylene-shielded shelter volume during solar radiation storms.',
        recommendedAction: stormActive
          ? 'Convert central stowage / water-wall bay into an emergency radiation refuge or add a Radiation Shelter.'
          : 'Add a Radiation Shelter zone from "More" in the bottom zone tray.',
        sourceType: 'project_rule',
        sourceCitation: 'Qualitative SPE Shelter Readiness Check',
        limitations: 'Qualitative shelter presence & capacity check; radiation dose (mSv) transport is not calculated.',
        blocking: stormActive,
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
    } else if (shelterCrewCap < crew || shelterDimIssues.length > 0) {
      envFailed++;
      const deficitRatio = Math.max(0.15, 1 - shelterCoverage);
      envScore -= stormActive
        ? Math.round(14 + deficitRatio * 48)
        : Math.round(10 + deficitRatio * 24);
      const firstShelter = activeShelters[0];
      const firstDimSummary = shelterDimIssues[0]?.audit.summary;
      const measuredDim = firstShelter
        ? `${firstShelter.length.toFixed(1)}×${firstShelter.width.toFixed(1)}×${firstShelter.height.toFixed(1)} m (${(firstShelter.length * firstShelter.width).toFixed(1)} m² · ${(firstShelter.length * firstShelter.width * firstShelter.height * t.usableVolumeFraction).toFixed(1)} m³ usable)`
        : `${shelterCrewCap} crew refuge`;
      issues.push({
        id: 'issue-env-shelter-undersized',
        ruleId: 'ENV-002',
        category: 'environmentPreparedness',
        severity: stormActive && shelterCoverage < 0.6 ? 'critical' : 'major',
        title: stormActive
          ? `Radiation Shelter Overcrowded During Storm (${shelterCrewCap} / ${crew} crew)`
          : `Radiation Shelter undersized (${shelterCrewCap} / ${crew} crew)`,
        affectedIds: activeShelters.map((s) => s.id),
        affectedLabels: activeShelters.map((s) => s.name),
        measuredValue: `${shelterCrewCap} crew · ${measuredDim}`,
        expectedValue: `${crew} crew refuge (>= ${minShelterReq.minAreaM2} m² · ${minShelterReq.minVolumeM3} m³ usable · >= ${minShelterReq.minLengthM}×${minShelterReq.minWidthM}×${minShelterReq.minHeightM} m)`,
        explanation: stormActive
          ? `During the active radiation storm, shelter capacity only fits ${shelterCrewCap} of ${crew} crew (${crew - shelterCrewCap} exposed without shielded refuge). ${firstDimSummary ?? ''}`.trim()
          : `Radiation shelter floor area, usable volume, and dimensions only safely hold ${shelterCrewCap} of ${crew} crew. ${firstDimSummary ?? ''}`.trim(),
        whyItMatters: 'All crew members must fit inside shielded volume simultaneously during Solar Particle Events without unsafe crowding or insufficient headroom/width.',
        recommendedAction: `Expand Radiation Shelter to at least ${minShelterReq.minLengthM}×${minShelterReq.minWidthM}×${minShelterReq.minHeightM} m (${minShelterReq.minAreaM2} m² · ${minShelterReq.minVolumeM3} m³ usable).`,
        sourceType: 'project_rule',
        sourceCitation: 'SPE Shelter Volume, Area & Dimension Sizing Rule',
        limitations: 'Uses 1.1 m²/crew floor & 1.58 m³ usable volume/crew refuge model.',
        blocking: stormActive && shelterCoverage < 0.6,
      });
    } else {
      if (stormActive) {
        envScore -= 6;
      }
      envPassed++;
    }
  }

  // Category score calculations (continuous, responsive across every subsystem)
  const corePresentCount = CORE_ZONE_TYPES.filter((zt) => activeZoneTypes.has(zt)).length;
  const isEmptyHabitat = activeModules.length > 0 && activeZones.length === 0;
  const outfittingScale = isEmptyHabitat
    ? 0
    : Math.min(1, (corePresentCount + Math.min(2, Math.max(0, activeZones.length - corePresentCount)) * 0.2) / 4);

  if (isEmptyHabitat) {
    spaceScore = 0;
    lifeSupportScore = 0;
    lsStatus = 'fail';
    resilienceScore = 0;
    envScore = 0;
  } else if (outfittingScale < 1) {
    spaceScore = Math.round(spaceScore * (0.25 + 0.75 * outfittingScale));
  }

  const geoScore =
    activeModules.length === 0 || isEmptyHabitat
      ? 0
      : geometryFailed === 0
      ? Math.round(100 * outfittingScale)
      : Math.max(
          0,
          Math.round(
            100 * outfittingScale * Math.max(0, 1 - (geometryFailed / Math.max(1, activeZones.length)) * 1.35)
          )
        );

  const sleepRatio = Math.min(1, cap.sleepAvailable / cap.sleepRequired);
  const workRatio = Math.min(1, cap.workAvailable / cap.workRequired);
  const hygieneRatio = Math.min(1, cap.hygieneAvailable / cap.hygieneRequired);
  const exerciseRatio = Math.min(1, cap.exerciseAvailable / cap.exerciseRequired);
  const medicalRatio = cap.medicalAvailable >= 1 ? 1 : 0;

  const foodReq = getZoneMinimumRequirements('food', crew, design.mission.durationDays, t.usableVolumeFraction);
  const foodReports = cap.zoneReports.filter((r) => r.type === 'food' && r.grossVolumeM3 > 0);
  const foodCrewCovered = foodReports.reduce((sum, r) => sum + (r.supportsCrewCount ?? 0), 0);
  const foodTotalArea = activeZones
    .filter((z) => z.type === 'food')
    .reduce((sum, z) => sum + z.length * z.width, 0);
  const foodRatio = activeZoneTypes.has('food')
    ? Math.min(1, foodTotalArea / Math.max(1, foodReq.minAreaM2), foodCrewCovered / crew)
    : 0;

  const storageReq = getZoneMinimumRequirements('storage', crew, design.mission.durationDays, t.usableVolumeFraction);
  const storageTotalUsable = activeZones
    .filter((z) => z.type === 'storage')
    .reduce((sum, z) => sum + z.length * z.width * z.height * t.usableVolumeFraction, 0);
  const storageRatio = activeZoneTypes.has('storage')
    ? Math.min(1, storageTotalUsable / Math.max(1, storageReq.minVolumeM3))
    : 0;

  const equipAdequacy =
    (workRatio + hygieneRatio + exerciseRatio + medicalRatio + foodRatio + storageRatio) / 6;
  const sizingPenalty = Math.min(25, undersizedCoreCount * 5);

  const capScore =
    activeModules.length === 0 || isEmptyHabitat
      ? 0
      : Math.max(
          0,
          Math.min(
            100,
            Math.round(
              sleepRatio * 34 +
                (corePresentCount / CORE_ZONE_TYPES.length) * 34 +
                equipAdequacy * 32 -
                sizingPenalty
            )
          )
        );

  const congestionCount = adjConflicts.filter((c) => c.ruleId === 'CON-001').length;

  const activeReachableCount = egress.routeResults.filter((r) => r.isReachable).length;
  const activeRouteTotal = egress.routeResults.length;
  const reachableFraction = activeRouteTotal > 0 ? activeReachableCount / activeRouteTotal : 0;
  const dualEgressNeeded = crew > t.requireDualEgressAboveCrew || activeModules.length > 1;
  const redundancyPts = dualEgressNeeded ? (egress.reachableExitCount >= 2 ? 20 : 6) : 20;
  const obstructionPenalty = Math.min(25, egress.obstructions.length * 14);
  const interiorBlockagePenalty = Math.min(45, egress.interiorBlockages.length * 24);
  const congestionPenalty = Math.min(15, congestionCount * 7);
  const partitionPenalty =
    egress.internalPartitionCount > 1 ? Math.min(34, (egress.internalPartitionCount - 1) * 26) : 0;

  const egressScore =
    activeModules.length === 0 || isEmptyHabitat || egress.reachableExitCount === 0
      ? 0
      : Math.max(
          0,
          Math.min(
            100,
            Math.round(
              outfittingScale *
                (reachableFraction * 65 +
                  redundancyPts +
                  15 -
                  obstructionPenalty -
                  interiorBlockagePenalty -
                  congestionPenalty -
                  partitionPenalty)
            )
          )
        );

  const adjTotalPenalty = adjConflicts.reduce((sum, c) => {
    const deficitRatio = Math.max(
      0.15,
      (c.requiredMeters - c.distanceMeters) / Math.max(0.5, c.requiredMeters)
    );
    const base = c.severity === 'critical' ? 28 : c.severity === 'major' ? 18 : 11;
    return sum + base * (0.6 + 0.65 * deficitRatio);
  }, 0);

  const adjScore =
    activeModules.length === 0 || isEmptyHabitat
      ? 0
      : adjConflicts.length === 0
      ? Math.round(100 * outfittingScale)
      : Math.max(5, Math.round(outfittingScale * (100 - adjTotalPenalty)));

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
        unreachableZones.length > 0 || egress.obstructions.length > 0 || egress.reachableExitCount === 0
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
      checksPassed:
        (eclssRatio >= 1 ? 1 : 0) + (powerRatio >= 0.95 ? 1 : 0) + (waterCoverage >= 0.85 ? 1 : 0),
      checksFailed:
        (eclssRatio < 1 ? 1 : 0) + (powerRatio < 0.95 ? 1 : 0) + (waterCoverage < 0.85 ? 1 : 0),
      missingInputs: lsMissingInputs,
      notModelled: ['Closed-loop Sabatier / urine processor chemistry'],
      evidence: [
        hasLifeSupportZone
          ? cap.lifeSupportCrewSupported !== null
            ? `ECLSS rated ${cap.lifeSupportCrewSupported}/${crew} crew`
            : 'ECLSS present (rating not configured)'
          : 'No active ECLSS zone',
        `Power bus: ${activePowerKw.toFixed(1)} / ${requiredLoadKw.toFixed(1)} kW`,
        waterDaysRemaining !== null
          ? `Water endurance: ${waterDaysRemaining.toFixed(1)}d (${Math.round(waterEff * 100)}% loop)`
          : 'Water reserve not configured',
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
          ? [`${activeModules.length}/${design.modules.length} module(s) active after incident.`]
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
      status:
        activeModules.length === 0 || (stormActive && shelterCoverage < 0.6)
          ? 'fail'
          : envFailed > 0
          ? 'caution'
          : 'pass',
      checksPassed: envPassed,
      checksFailed: envFailed,
      missingInputs: envMissing,
      notModelled: envNotModelled,
      evidence: [
        `Environment: ${design.mission.environment.toUpperCase()}`,
        hasAnyStormShelter
          ? `Storm shelter capacity: ${shelterCrewCap}/${crew} crew${stormActive ? ' (ACTIVE SPE)' : ''}`
          : 'No active radiation storm shelter',
      ],
    },
  ];

  const totalWeight = categories.reduce((s, c) => s + c.weight, 0) || 100;
  const uncappedRaw = categories.reduce((s, c) => s + c.score * c.weight, 0) / totalWeight;
  const uncappedScore = Math.round(uncappedRaw);

  const criticalIssues = issues.filter((i) => i.severity === 'critical');
  const majorIssues = issues.filter((i) => i.severity === 'major');
  const hasCollisions = overlappingZoneIds.size > 0 || outOfBoundsZoneIds.size > 0;

  // Risk-Informed Non-Linear Coupling & Continuous Physical Deficit Aggregation
  let overallScore: number;
  if (activeModules.length === 0 || isEmptyHabitat) {
    overallScore = 0;
  } else if (egress.reachableExitCount === 0) {
    overallScore = Math.round(Math.min(18, Math.max(4, uncappedRaw * 0.22)));
  } else if (hasCollisions) {
    const invalidCount = overlappingZoneIds.size + outOfBoundsZoneIds.size;
    const collisionCap = Math.max(14, 36 - invalidCount * 6);
    overallScore = Math.round(Math.min(collisionCap, uncappedRaw * 0.48));
  } else {
    const clampedEnv = Math.max(0, envScore);
    const minCriticalDomain = Math.min(
      spaceScore,
      capScore,
      egressScore,
      lifeSupportScore,
      clampedEnv
    );
    // Weighted arithmetic-geometric bottleneck coupling
    const coupledBase =
      0.72 * uncappedRaw +
      0.28 * Math.sqrt(Math.max(0, uncappedRaw * Math.max(5, minCriticalDomain)));

    // Continuous physical deficit deductions (proportional to failure magnitude)
    const sleepDeficitFrac = Math.max(0, (cap.sleepRequired - cap.sleepAvailable) / cap.sleepRequired);
    const sleepDeficitPenalty = 16 * Math.pow(sleepDeficitFrac, 0.85);

    const trappedFrac =
      activeRouteTotal > 0 ? unreachableZones.length / activeRouteTotal : 0;
    const trappedPenalty = 22 * trappedFrac;

    const lostModFrac =
      design.modules.length > 0 ? damagedOrIsolatedCount / design.modules.length : 0;
    const lostModulePenalty = 12 * lostModFrac;

    const singleExitPenalty = dualEgressNeeded && egress.reachableExitCount < 2 ? 4 : 0;
    const partitionOverallPenalty =
      egress.internalPartitionCount > 1 ? Math.min(14, (egress.internalPartitionCount - 1) * 9) : 0;

    let hazardPenalty = 0;
    if (stormActive) {
      hazardPenalty += !hasAnyStormShelter ? 18 : 14 * (1 - shelterCoverage) + 4;
    }
    if (hazards?.waterLoopFailed) {
      hazardPenalty += 10 * (1 - waterCoverage);
    }
    if (hazards?.oxygenLoopFailed) {
      hazardPenalty += 14 * (1 - atmoIndex);
    }
    if (hazards?.powerBusFailed) {
      hazardPenalty += 12 * (1 - powerRatio);
    }

    const undersizedZonePenalty = Math.min(9, undersizedCoreCount * 1.1);

    overallScore = Math.max(
      0,
      Math.min(
        99,
        Math.round(
          coupledBase -
            sleepDeficitPenalty -
            trappedPenalty -
            lostModulePenalty -
            singleExitPenalty -
            partitionOverallPenalty -
            hazardPenalty -
            undersizedZonePenalty
        )
      )
    );
  }

  const scoreCappedByCritical = criticalIssues.length > 0 && overallScore < uncappedScore;

  const status: ScoreSummary['status'] =
    criticalIssues.length > 0 || overallScore < 55
      ? 'Critical'
      : majorIssues.length > 0 || overallScore < 85
      ? 'Caution'
      : 'Optimal';

  const normalOpsScore = Math.round(
    spaceScore * 0.25 + capScore * 0.3 + geoScore * 0.25 + adjScore * 0.2
  );
  const emergencyResilienceScore = Math.round(
    egressScore * 0.55 + resilienceScore * 0.3 + Math.max(0, envScore) * 0.15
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
    issues.length > 0
      ? issues.slice(0, 3).map((i) => `${i.title}: ${i.explanation}`)
      : ['All implemented deterministic checks passed (max achievable score capped at 99% because nothing can be 100% perfect; coverage partial, not flight-certified).'];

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
