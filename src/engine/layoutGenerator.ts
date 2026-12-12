import { makeUid, resolveEffectiveProfile } from '../data/rules';
import { ZONE_CATALOG } from '../data/zoneCatalog';
import {
  DesignPriority,
  HabitatDesign,
  HabitatModule,
  HabitatScoreReport,
  Zone,
  ZoneType,
} from '../types/habitat';
import {
  detectHatchObstructions,
  getEffectiveFootprint,
  getModuleUsableEnvelope,
  getZoneBox2D,
} from './geometryEngine';
import { evaluateHabitatDesign } from './scoringEngine';

export interface LayoutCandidate {
  id: string;
  label: string;
  priority: DesignPriority;
  design: HabitatDesign;
  report: HabitatScoreReport;
}

const PRIORITY_ZONE_ORDER: Record<DesignPriority, ZoneType[]> = {
  balanced: [
    'sleep',
    'medical',
    'food',
    'hygiene',
    'work',
    'exercise',
    'life_support',
    'power',
    'storage',
    'airlock',
    'radiation_shelter',
  ],
  crew_comfort: [
    'sleep',
    'food',
    'medical',
    'hygiene',
    'work',
    'radiation_shelter',
    'storage',
    'exercise',
    'life_support',
    'power',
    'airlock',
  ],
  safety_first: [
    'airlock',
    'radiation_shelter',
    'medical',
    'life_support',
    'power',
    'sleep',
    'work',
    'food',
    'hygiene',
    'exercise',
    'storage',
  ],
  compact_efficiency: [
    'sleep',
    'work',
    'food',
    'hygiene',
    'life_support',
    'power',
    'exercise',
    'medical',
    'storage',
    'airlock',
    'radiation_shelter',
  ],
};

function placeZonesDeterministically(
  base: HabitatDesign,
  priority: DesignPriority,
  variantSeed: number
): HabitatDesign {
  const next = structuredClone(base);
  const rules = resolveEffectiveProfile(next.mission.customThresholds);
  const activeModules = next.modules.filter((m) => m.status === 'active');
  if (activeModules.length === 0) return next;

  const isSurface = next.mission.environment !== 'orbit';
  const needShelter =
    next.mission.durationDays >= rules.thresholds.requireRadiationShelterDays ||
    (next.mission.environment === 'moon' && next.mission.durationDays >= 14);

  const requiredTypes = PRIORITY_ZONE_ORDER[priority].filter((t) => {
    if (t === 'airlock' && !isSurface) return false;
    if (t === 'radiation_shelter' && !needShelter && priority !== 'safety_first') return false;
    return true;
  });

  const placed: Zone[] = [];
  const step = 0.25;

  const scoreSlot = (mod: HabitatModule, candidate: Zone): number => {
    let score = 0;
    const isQuiet = candidate.type === 'sleep' || candidate.type === 'medical';
    const isNoisy =
      candidate.type === 'exercise' ||
      candidate.type === 'life_support' ||
      candidate.type === 'power';

    // Prefer perimeter walls leaving central aisle open
    score += Math.abs(candidate.z) * 2.4;
    if (variantSeed % 2 === 1) score += candidate.x * 0.15;
    else score -= candidate.x * 0.15;

    for (const existing of placed) {
      if (existing.moduleId !== mod.id) continue;
      const dist = Math.hypot(existing.x - candidate.x, existing.z - candidate.z);
      const exQuiet = existing.type === 'sleep' || existing.type === 'medical';
      const exNoisy =
        existing.type === 'exercise' ||
        existing.type === 'life_support' ||
        existing.type === 'power';

      if ((isQuiet && exNoisy) || (isNoisy && exQuiet)) {
        score += dist * 5.0;
      }
      if (
        (candidate.type === 'hygiene' && existing.type === 'food') ||
        (candidate.type === 'food' && existing.type === 'hygiene')
      ) {
        score += dist * 3.5;
      }
      if (
        (candidate.type === 'airlock' && (existing.type === 'sleep' || existing.type === 'food')) ||
        (existing.type === 'airlock' && (candidate.type === 'sleep' || candidate.type === 'food'))
      ) {
        score += dist * 3.0;
      }
    }

    // Quiet end preference (-X) vs utility end (+X)
    if (isQuiet) score -= candidate.x * 1.1;
    if (isNoisy) score += candidate.x * 1.1;

    return score;
  };

  for (const type of requiredTypes) {
    const cat = ZONE_CATALOG[type];
    let len = cat.defaultLength;
    let wid = cat.defaultWidth;
    const h = cat.defaultHeight;

    if (type === 'sleep') {
      len = Math.max(2.6, Math.ceil(next.mission.crewSize / 4) * 1.4);
      wid = Math.min(2.4, Math.max(2.0, activeModules[0].width * 0.42));
    }

    let bestZone: Zone | null = null;
    let bestScore = -Infinity;

    // Distribute across active modules
    const orderedMods =
      type === 'exercise' || type === 'life_support' || type === 'power' || type === 'airlock'
        ? [...activeModules].reverse()
        : activeModules;

    for (const mod of orderedMods) {
      const env = getModuleUsableEnvelope(mod);
      const maxWid = Math.min(wid, Math.max(cat.minWidth, env.halfW - 0.55));
      const { effLen, effWid } = getEffectiveFootprint({
        length: len,
        width: maxWid,
        rotationDeg: 0,
      });

      for (
        let z = -env.halfW + effWid / 2 + 0.12;
        z <= env.halfW - effWid / 2 - 0.12;
        z += step
      ) {
        for (
          let x = -env.halfL + effLen / 2 + 0.12;
          x <= env.halfL - effLen / 2 - 0.12;
          x += step
        ) {
          const cand: Zone = {
            id: makeUid('opt-zone'),
            moduleId: mod.id,
            type,
            label: cat.label,
            x: Number(x.toFixed(2)),
            y: 0,
            z: Number(z.toFixed(2)),
            length: Number(effLen.toFixed(2)),
            width: Number(effWid.toFixed(2)),
            height: Math.min(h, env.maxH - 0.1),
            rotationDeg: 0,
            noiseLevel: cat.noiseLevel,
            stackedLevels: type === 'sleep' ? 2 : undefined,
          };

          // Spherical radius guard
          if (mod.shape === 'spherical' && env.radius) {
            const box = getZoneBox2D(cand);
            const yMid = env.deckOffsetY + cand.height * 0.45;
            const allowedR = Math.sqrt(Math.max(0, env.radius * env.radius - yMid * yMid)) + 0.05;
            const corners: Array<[number, number]> = [
              [box.minX, box.minZ],
              [box.maxX, box.minZ],
              [box.minX, box.maxZ],
              [box.maxX, box.maxZ],
            ];
            if (corners.some(([cx, cz]) => Math.hypot(cx, cz) > allowedR)) continue;
          }

          // Collision guard
          const collides = placed.some((p) => {
            if (p.moduleId !== mod.id) return false;
            const a = getZoneBox2D(cand);
            const b = getZoneBox2D(p);
            return (
              Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX) > 0.08 &&
              Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ) > 0.08
            );
          });
          if (collides) continue;

          // Hatch obstruction guard
          const obs = detectHatchObstructions(
            next.hatches,
            [cand],
            mod,
            rules.thresholds.minHatchClearanceMeters
          );
          if (obs.length > 0) continue;

          const s = scoreSlot(mod, cand);
          if (s > bestScore) {
            bestScore = s;
            bestZone = cand;
          }
        }
      }
      if (bestZone) break;
    }

    if (bestZone) {
      placed.push(bestZone);
    }
  }

  next.zones = placed;
  next.updatedAt = new Date().toISOString();
  return next;
}

export function generateLayoutCandidates(
  baseline: HabitatDesign,
  primaryPriority: DesignPriority
): LayoutCandidate[] {
  const priorities: Array<{ priority: DesignPriority; label: string; seed: number }> = [
    { priority: primaryPriority, label: 'Primary Optimized Layout', seed: 0 },
    {
      priority: primaryPriority === 'safety_first' ? 'balanced' : 'safety_first',
      label: 'Safety & Egress Variant',
      seed: 1,
    },
    {
      priority: primaryPriority === 'crew_comfort' ? 'compact_efficiency' : 'crew_comfort',
      label: 'Acoustic & Crew Comfort Variant',
      seed: 2,
    },
  ];

  const candidates: LayoutCandidate[] = priorities.map((item, idx) => {
    const design = placeZonesDeterministically(baseline, item.priority, item.seed);
    design.name = `${baseline.name} (${item.label})`;
    const report = evaluateHabitatDesign(design);
    return {
      id: `cand-${idx}-${item.priority}`,
      label: item.label,
      priority: item.priority,
      design,
      report,
    };
  });

  candidates.sort((a, b) => {
    if (b.report.overallScore !== a.report.overallScore) {
      return b.report.overallScore - a.report.overallScore;
    }
    return b.report.emergencyResilienceScore - a.report.emergencyResilienceScore;
  });

  return candidates;
}
