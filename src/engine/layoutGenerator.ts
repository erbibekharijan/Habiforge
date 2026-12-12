import { ZONE_CATALOG } from '@/src/data/zoneCatalog';
import {
  boxesOverlap3D,
  edgeDistance2D,
  getModuleUsableEnvelope,
  getZoneLocalBounds3D,
  isZoneInsideModule,
} from '@/src/engine/geometryEngine';
import { evaluateEgressRoutes } from '@/src/engine/routeEngine';
import { evaluateHabitatDesign } from '@/src/engine/scoringEngine';
import {
  DesignPriority,
  HabitatDesign,
  ScoreSummary,
  ZoneSpec,
  ZoneType,
} from '@/src/types/habitat';

export interface CandidateLayoutResult {
  id: string;
  label: string;
  priority: DesignPriority;
  design: HabitatDesign;
  score: ScoreSummary;
  tradeOffs: string[];
  changesSummary: string[];
}

/**
 * Finds the best constraint-valid placement (x, z) inside a module for a zone,
 * maximizing separation from conflicting zones (acoustic & sanitation rules) and
 * guaranteeing zero overlap or hatch clearance intrusion.
 */
function findBestPlacementForSpec(
  design: HabitatDesign,
  moduleId: string,
  type: ZoneType,
  l: number,
  w: number,
  h: number
): { x: number; z: number; penalty: number } | null {
  const mod = design.modules.find((m) => m.id === moduleId);
  if (!mod) return null;
  const env = getModuleUsableEnvelope(mod);
  const step = 0.25;
  const acousticMin = design.ruleProfile.thresholds.acousticSeparationMeters;
  const hygieneFoodMin = design.ruleProfile.thresholds.hygieneFoodMinMeters;
  const cat = ZONE_CATALOG[type];

  const probe: ZoneSpec = {
    id: '__opt_probe__',
    moduleId,
    type,
    name: type,
    x: 0,
    y: 0,
    z: 0,
    length: l,
    width: w,
    height: h,
    rotationDeg: 0,
  };

  let best: { x: number; z: number; penalty: number } | null = null;

  for (let x = -env.halfLength + l / 2; x <= env.halfLength - l / 2 + 0.01; x += step) {
    for (let z = -env.halfWidth + w / 2; z <= env.halfWidth - w / 2 + 0.01; z += step) {
      probe.x = Number(x.toFixed(2));
      probe.z = Number(z.toFixed(2));
      if (!isZoneInsideModule(probe, mod).valid) continue;

      const pb = getZoneLocalBounds3D(probe);
      const paddedPb = {
        minX: pb.minX - 0.14,
        maxX: pb.maxX + 0.14,
        minY: pb.minY,
        maxY: pb.maxY,
        minZ: pb.minZ - 0.14,
        maxZ: pb.maxZ + 0.14,
      };

      let collides = false;
      let penalty = 0;

      for (const other of design.zones) {
        if (other.moduleId !== moduleId) continue;
        const ob = getZoneLocalBounds3D(other);
        if (boxesOverlap3D(paddedPb, ob, 0.0)) {
          collides = true;
          break;
        }
        const dist = edgeDistance2D(pb, ob);
        const otherCat = ZONE_CATALOG[other.type];

        // Acoustic penalty
        const isNoisyQuiet =
          (cat.noiseLevel === 'noisy' && otherCat.noiseLevel === 'quiet' && other.type !== 'storage') ||
          (otherCat.noiseLevel === 'noisy' && cat.noiseLevel === 'quiet' && type !== 'storage');
        if (isNoisyQuiet && dist < acousticMin) {
          penalty += 100 + (acousticMin - dist) * 20;
        }

        // Hygiene vs Food penalty
        if (
          ((type === 'hygiene' && other.type === 'food') ||
            (type === 'food' && other.type === 'hygiene')) &&
          dist < hygieneFoodMin
        ) {
          penalty += 80 + (hygieneFoodMin - dist) * 20;
        }
      }
      if (collides) continue;

      // Hatch clearance check
      const testDesign: HabitatDesign = {
        ...design,
        zones: [...design.zones, probe],
      };
      const egress = evaluateEgressRoutes(testDesign);
      if (egress.obstructions.some((o) => o.obstructingZoneIds.includes(probe.id))) {
        continue;
      }

      // Slight preference for neat wall alignment (away from central corridor z=0)
      penalty += Math.max(0, 1.2 - Math.abs(probe.z)) * 2;

      if (!best || penalty < best.penalty) {
        best = { x: probe.x, z: probe.z, penalty };
      }
    }
  }

  return best;
}

export function generateCandidateLayouts(
  baseDesign: HabitatDesign,
  priority: DesignPriority
): CandidateLayoutResult[] {
  const prioritiesToCompare: { p: DesignPriority; label: string }[] = [
    { p: priority, label: `Primary: ${formatPriorityLabel(priority)}` },
    ...(
      ['balanced', 'space_efficiency', 'crew_comfort', 'safety_redundancy'] as DesignPriority[]
    )
      .filter((p) => p !== priority)
      .slice(0, 2)
      .map((p) => ({ p, label: `Alternative: ${formatPriorityLabel(p)}` })),
  ];

  const candidates: CandidateLayoutResult[] = [];

  for (const item of prioritiesToCompare) {
    const built = buildDeterministicCandidate(baseDesign, item.p);
    const score = evaluateHabitatDesign(built.design);
    candidates.push({
      id: `cand-${item.p}`,
      label: item.label,
      priority: item.p,
      design: built.design,
      score,
      tradeOffs: built.tradeOffs,
      changesSummary: built.changesSummary,
    });
  }

  candidates.sort((a, b) => {
    if (b.score.overallScore !== a.score.overallScore) {
      return b.score.overallScore - a.score.overallScore;
    }
    return b.score.emergencyResilienceScore - a.score.emergencyResilienceScore;
  });

  return candidates;
}

function formatPriorityLabel(p: DesignPriority): string {
  switch (p) {
    case 'balanced':
      return 'Balanced Engineering';
    case 'space_efficiency':
      return 'Space Efficiency';
    case 'crew_comfort':
      return 'Crew Comfort & Acoustics';
    case 'safety_redundancy':
      return 'Safety & Module Redundancy';
  }
}

function buildDeterministicCandidate(
  base: HabitatDesign,
  priority: DesignPriority
): {
  design: HabitatDesign;
  tradeOffs: string[];
  changesSummary: string[];
} {
  const clone: HabitatDesign = structuredClone(base);
  clone.mission.priority = priority;
  clone.updatedAt = new Date().toISOString();
  clone.zones = [];

  const crew = clone.mission.crewSize;
  const modules = clone.modules.filter((m) => !m.damaged && !m.isolated);
  const hasMultipleModules = modules.length >= 2;
  const modA = modules[0];
  const modB = hasMultipleModules ? modules[1] : modules[0];

  const changesSummary: string[] = [];
  const tradeOffs: string[] = [];

  // Calculate exact compact length needed for target berths using 2-tier stacking
  const sleepCols = Math.ceil(crew / 2);
  const sleepLen =
    priority === 'space_efficiency'
      ? Math.max(2.2, sleepCols * 1.2)
      : Math.max(3.6, sleepCols * 1.35);
  const sleepWid = priority === 'crew_comfort' ? 2.2 : 2.05;

  const specsToPlace: {
    targetModuleId: string;
    type: ZoneType;
    name: string;
    l: number;
    w: number;
    h: number;
    extra?: Partial<ZoneSpec>;
  }[] = [];

  if (priority === 'safety_redundancy' && hasMultipleModules) {
    const halfA = Math.ceil(crew / 2);
    const halfB = Math.max(2, crew - halfA);
    specsToPlace.push(
      {
        targetModuleId: modA.id,
        type: 'sleep',
        name: 'Sleeping Pod Cluster A',
        l: Math.max(2.2, Math.ceil(halfA / 2) * 1.25),
        w: 2.05,
        h: 2.4,
        extra: {
          berthConfig: {
            berthLength: 2.0,
            berthWidth: 0.9,
            berthHeight: 1.0,
            accessClearance: 0.5,
            allowStacking: true,
            stackedLevels: 2,
          },
        },
      },
      {
        targetModuleId: modB.id,
        type: 'sleep',
        name: 'Sleeping Pod Cluster B',
        l: Math.max(2.2, Math.ceil(halfB / 2) * 1.25),
        w: 2.05,
        h: 2.4,
        extra: {
          berthConfig: {
            berthLength: 2.0,
            berthWidth: 0.9,
            berthHeight: 1.0,
            accessClearance: 0.5,
            allowStacking: true,
            stackedLevels: 2,
          },
        },
      },
      {
        targetModuleId: modA.id,
        type: 'life_support',
        name: 'Primary ECLSS A',
        l: 1.3,
        w: 1.2,
        h: 2.1,
        extra: { supportedCrewRating: crew },
      },
      {
        targetModuleId: modB.id,
        type: 'life_support',
        name: 'Backup ECLSS B',
        l: 1.3,
        w: 1.2,
        h: 2.1,
        extra: { supportedCrewRating: crew },
      }
    );
    changesSummary.push('Distributed sleeping pods and ECLSS across Module A and Module B.');
    tradeOffs.push('Eliminates single-module sleep/ECLSS concentration at the cost of tighter floor space.');
  } else {
    specsToPlace.push({
      targetModuleId: modA.id,
      type: 'sleep',
      name: 'Sleeping Quarters',
      l: sleepLen,
      w: sleepWid,
      h: 2.4,
      extra: {
        berthConfig: {
          berthLength: 2.0,
          berthWidth: 0.9,
          berthHeight: 1.0,
          accessClearance: 0.5,
          allowStacking: true,
          stackedLevels: 2,
        },
      },
    });
    specsToPlace.push({
      targetModuleId: modB.id,
      type: 'life_support',
      name: 'Life Support (ECLSS)',
      l: 1.4,
      w: 1.4,
      h: 2.2,
      extra: { supportedCrewRating: crew },
    });
  }

  // Place core zones with quiet-in-A / active-in-B separation when multi-module
  specsToPlace.push(
    {
      targetModuleId: modA.id,
      type: 'food',
      name: 'Food & Galley',
      l: priority === 'space_efficiency' ? 2.0 : 2.3,
      w: 1.8,
      h: 2.2,
    },
    {
      targetModuleId: modA.id,
      type: 'hygiene',
      name: 'Hygiene & Sanitation',
      l: 2.2,
      w: 1.5,
      h: 2.2,
      extra: { hygieneUnits: Math.max(2, Math.ceil(crew / 4)) },
    },
    {
      targetModuleId: modA.id,
      type: 'storage',
      name: 'Cargo & Storage',
      l: priority === 'space_efficiency' ? 1.6 : 2.0,
      w: 1.5,
      h: 2.1,
    },
    {
      targetModuleId: modB.id,
      type: 'work',
      name: 'Work & Research Lab',
      l: priority === 'crew_comfort' ? 3.2 : 2.8,
      w: 1.9,
      h: 2.2,
      extra: { workstations: Math.max(3, Math.ceil(crew * 0.5)) },
    },
    {
      targetModuleId: modB.id,
      type: 'medical',
      name: 'Medical Bay',
      l: 2.2,
      w: 1.8,
      h: 2.2,
      extra: { medicalPositions: 1 },
    },
    {
      targetModuleId: modB.id,
      type: 'exercise',
      name: 'Exercise Area',
      l: priority === 'crew_comfort' ? 2.4 : 2.1,
      w: 1.8,
      h: 2.2,
      extra: { exerciseStations: Math.max(1, Math.ceil(crew / 4)) },
    },
    {
      targetModuleId: modB.id,
      type: 'power',
      name: 'Power Bus',
      l: 1.2,
      w: 1.2,
      h: 2.1,
      extra: { powerOutputKw: crew * 2.2 },
    }
  );

  if (clone.mission.environment === 'moon' || clone.mission.environment === 'mars') {
    specsToPlace.push({
      targetModuleId: modB.id,
      type: 'airlock',
      name: 'EVA Airlock & Dust Lock',
      l: 1.7,
      w: 1.7,
      h: 2.2,
    });
  }

  if (clone.mission.durationDays >= clone.ruleProfile.thresholds.requireRadiationShelterDays) {
    specsToPlace.push({
      targetModuleId: modA.id,
      type: 'radiation_shelter',
      name: 'Radiation Shelter',
      l: 1.8,
      w: 1.6,
      h: 2.2,
    });
  }

  for (let idx = 0; idx < specsToPlace.length; idx++) {
    const spec = specsToPlace[idx];
    const tryModules = [
      spec.targetModuleId,
      ...modules.map((m) => m.id).filter((id) => id !== spec.targetModuleId),
    ];

    let chosen: { modId: string; x: number; z: number; penalty: number } | null = null;
    for (const mId of tryModules) {
      const candidate = findBestPlacementForSpec(
        clone,
        mId,
        spec.type,
        spec.l,
        spec.w,
        spec.h
      );
      if (candidate) {
        if (!chosen || candidate.penalty < chosen.penalty) {
          chosen = { modId: mId, ...candidate };
        }
        if (candidate.penalty <= 5) break; // clean zero-conflict placement found
      }
    }

    if (chosen) {
      clone.zones.push({
        id: `zone-${spec.type}-${idx}-${Date.now().toString(36).slice(-3)}`,
        moduleId: chosen.modId,
        type: spec.type,
        name: spec.name,
        x: chosen.x,
        y: 0,
        z: chosen.z,
        length: spec.l,
        width: spec.w,
        height: spec.h,
        rotationDeg: 0,
        ...spec.extra,
      });
    }
  }

  if (priority === 'space_efficiency') {
    changesSummary.push('Compacted zone footprints while preserving valid berth count and clear hatches.');
    tradeOffs.push('Maximizes circulation/stowage margin with tighter crew elbow room.');
  } else if (priority === 'crew_comfort') {
    changesSummary.push('Enlarged sleep & research footprints and enforced acoustic separation.');
    tradeOffs.push('Prioritizes habitability and quiet rest over spare floor corridor width.');
  } else if (priority === 'balanced') {
    changesSummary.push('Balanced functional distribution with conflict-minimized placement.');
    tradeOffs.push('Even trade-off across acoustics, egress clearance, and crew capacity.');
  }

  return { design: clone, tradeOffs, changesSummary };
}
