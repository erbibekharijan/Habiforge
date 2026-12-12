import {
  HabitatModule,
  MissionEnvironment,
  RuleProfile,
  RuleViolation,
  Zone,
} from '../types/habitat';
import {
  Box2D,
  getEffectiveFootprint,
  getModuleUsableEnvelope,
  getZoneBox2D,
} from './geometryEngine';

export function edgeDistance2D(a: Box2D, b: Box2D): number {
  const dx = Math.max(0, a.minX - b.maxX, b.minX - a.maxX);
  const dz = Math.max(0, a.minZ - b.maxZ, b.minZ - a.maxZ);
  return Math.hypot(dx, dz);
}

export function centerDistance2D(a: Zone, b: Zone): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

const NOISY_TYPES = new Set(['exercise', 'life_support', 'power']);
const QUIET_TYPES = new Set(['sleep', 'medical']);

export function evaluateAdjacencyRules(
  zones: Zone[],
  modules: HabitatModule[],
  env: MissionEnvironment,
  rules: RuleProfile
): RuleViolation[] {
  const violations: RuleViolation[] = [];
  const modById = new Map(modules.map((m) => [m.id, m]));

  for (let i = 0; i < zones.length; i++) {
    for (let j = i + 1; j < zones.length; j++) {
      const a = zones[i];
      const b = zones[j];
      if (a.moduleId !== b.moduleId) continue;

      const mod = modById.get(a.moduleId);
      if (!mod) continue;

      const boxA = getZoneBox2D(a);
      const boxB = getZoneBox2D(b);
      const dist = edgeDistance2D(boxA, boxB);

      // ADJ-001: Noisy vs Quiet acoustic separation
      const aNoisy = NOISY_TYPES.has(a.type);
      const bNoisy = NOISY_TYPES.has(b.type);
      const aQuiet = QUIET_TYPES.has(a.type);
      const bQuiet = QUIET_TYPES.has(b.type);

      if ((aNoisy && bQuiet) || (bNoisy && aQuiet)) {
        const quietZone = aQuiet ? a : b;
        const noisyZone = aNoisy ? a : b;
        const threshold = rules.thresholds.acousticSeparationMeters;

        if (dist < threshold) {
          const hullEnv = getModuleUsableEnvelope(mod);
          const { effLen } = getEffectiveFootprint(quietZone);
          const targetX =
            noisyZone.x >= 0
              ? -(hullEnv.halfL - effLen / 2 - 0.5)
              : hullEnv.halfL - effLen / 2 - 0.5;

          violations.push({
            id: `adj-001-${quietZone.id}-${noisyZone.id}`,
            ruleId: 'ADJ-001',
            category: 'adjacencyNoise',
            severity: 'major',
            title: 'Quiet sleeping zone too close to loud machinery',
            description: `${quietZone.label} is ${dist.toFixed(2)} m from ${noisyZone.label}, below the ${threshold.toFixed(1)} m acoustic separation buffer.`,
            fixSuggestion: `Move ${quietZone.label} away from ${noisyZone.label} so crew can rest undisturbed.`,
            affectedIds: [quietZone.id, noisyZone.id],
            affectedNames: [quietZone.label, noisyZone.label],
            measurement: `${dist.toFixed(2)} m edge gap`,
            threshold: `>= ${threshold.toFixed(1)} m`,
            delta: `${(dist - threshold).toFixed(2)} m`,
            referenceStandard: 'NASA-STD-3001 Acoustic Isolation',
            evaluationStatus: 'evaluated',
            fixAction: {
              type: 'relocate_zone',
              label: `Move ${quietZone.label}`,
              zoneId: quietZone.id,
              moduleId: mod.id,
              targetX: Number(targetX.toFixed(2)),
              targetZ: quietZone.z,
            },
          });
        }
      }

      // ADJ-001b: Sleep vs Work or Food within 1.4m
      if (
        (a.type === 'sleep' && (b.type === 'work' || b.type === 'food')) ||
        (b.type === 'sleep' && (a.type === 'work' || a.type === 'food'))
      ) {
        if (dist < 1.4) {
          const sleepZone = a.type === 'sleep' ? a : b;
          const otherZone = a.type === 'sleep' ? b : a;
          violations.push({
            id: `adj-001b-${sleepZone.id}-${otherZone.id}`,
            ruleId: 'ADJ-001b',
            category: 'adjacencyNoise',
            severity: 'moderate',
            title: 'Sleep bay adjacent to active crew area',
            description: `${sleepZone.label} is ${dist.toFixed(2)} m from ${otherZone.label}; maintain at least 1.4 m to avoid shift disturbance.`,
            fixSuggestion: `Increase separation between ${sleepZone.label} and ${otherZone.label} to 1.4 m or place storage between them.`,
            affectedIds: [sleepZone.id, otherZone.id],
            affectedNames: [sleepZone.label, otherZone.label],
            measurement: `${dist.toFixed(2)} m edge gap`,
            threshold: '>= 1.4 m',
            delta: `${(dist - 1.4).toFixed(2)} m`,
            evaluationStatus: 'evaluated',
          });
        }
      }

      // ADJ-002: Hygiene vs Food separation
      if (
        (a.type === 'hygiene' && b.type === 'food') ||
        (b.type === 'hygiene' && a.type === 'food')
      ) {
        const threshold = rules.thresholds.hygieneFoodMinMeters;
        if (dist < threshold) {
          const hygZone = a.type === 'hygiene' ? a : b;
          const foodZone = a.type === 'food' ? a : b;
          const hullEnv = getModuleUsableEnvelope(mod);
          const { effWid } = getEffectiveFootprint(hygZone);
          const targetZ =
            foodZone.z >= 0
              ? -(hullEnv.halfW - effWid / 2 - 0.35)
              : hullEnv.halfW - effWid / 2 - 0.35;

          violations.push({
            id: `adj-002-${hygZone.id}-${foodZone.id}`,
            ruleId: 'ADJ-002',
            category: 'adjacencyNoise',
            severity: 'major',
            title: 'Hygiene compartment too close to galley',
            description: `${hygZone.label} is ${dist.toFixed(2)} m from ${foodZone.label}, violating the ${threshold.toFixed(1)} m sanitary separation.`,
            fixSuggestion: `Separate ${hygZone.label} and ${foodZone.label} across the aisle or bulkhead by at least ${threshold.toFixed(1)} m.`,
            affectedIds: [hygZone.id, foodZone.id],
            affectedNames: [hygZone.label, foodZone.label],
            measurement: `${dist.toFixed(2)} m`,
            threshold: `>= ${threshold.toFixed(1)} m`,
            delta: `${(dist - threshold).toFixed(2)} m`,
            referenceStandard: 'Crew Sanitary Separation',
            evaluationStatus: 'evaluated',
            fixAction: {
              type: 'relocate_zone',
              label: `Separate ${hygZone.label}`,
              zoneId: hygZone.id,
              moduleId: mod.id,
              targetX: hygZone.x,
              targetZ: Number(targetZ.toFixed(2)),
            },
          });
        }
      }

      // ENV-001: Surface dust contamination hazard (Moon & Mars)
      if (env === 'moon' || env === 'mars') {
        if (
          (a.type === 'airlock' && (b.type === 'sleep' || b.type === 'food')) ||
          (b.type === 'airlock' && (a.type === 'sleep' || a.type === 'food'))
        ) {
          if (dist < 1.2) {
            const cleanZone = a.type === 'airlock' ? b : a;
            const airlock = a.type === 'airlock' ? a : b;
            violations.push({
              id: `env-001-${airlock.id}-${cleanZone.id}`,
              ruleId: 'ENV-001',
              category: 'environmentPreparedness',
              severity: 'moderate',
              title: 'Planetary dust exposure near airlock',
              description: `${cleanZone.label} is within ${dist.toFixed(2)} m of ${airlock.label}; abrasive regolith/perchlorate dust requires >= 1.2 m buffer.`,
              fixSuggestion: `Keep ${cleanZone.label} away from the ${airlock.label} dust-lock entry.`,
              affectedIds: [airlock.id, cleanZone.id],
              affectedNames: [airlock.label, cleanZone.label],
              measurement: `${dist.toFixed(2)} m`,
              threshold: '>= 1.2 m',
              delta: `${(dist - 1.2).toFixed(2)} m`,
              evaluationStatus: 'evaluated',
            });
          }
        }
      }

      // CON-001: Central aisle congestion check
      const oppositeZ = (a.z > 0.1 && b.z < -0.1) || (b.z > 0.1 && a.z < -0.1);
      const overlapX = Math.min(boxA.maxX, boxB.maxX) - Math.max(boxA.minX, boxB.minX);
      const gapZ = Math.max(boxA.minZ - boxB.maxZ, boxB.minZ - boxA.maxZ);

      let aisleGap: number | null = null;
      if (oppositeZ && overlapX >= 0.45 && gapZ >= 0 && gapZ < 0.78) {
        aisleGap = gapZ;
      } else if (mod.width >= mod.length * 0.75) {
        const oppositeX = (a.x > 0.1 && b.x < -0.1) || (b.x > 0.1 && a.x < -0.1);
        const overlapZ = Math.min(boxA.maxZ, boxB.maxZ) - Math.max(boxA.minZ, boxB.minZ);
        const gapX = Math.max(boxA.minX - boxB.maxX, boxB.minX - boxA.maxX);
        if (oppositeX && overlapZ >= 0.45 && gapX >= 0 && gapX < 0.78) {
          aisleGap = gapX;
        }
      }

      if (aisleGap !== null) {
        const severity =
          aisleGap < 0.35 ? 'critical' : aisleGap < 0.58 ? 'major' : 'moderate';
        violations.push({
          id: `con-001-${a.id}-${b.id}`,
          ruleId: 'CON-001',
          category: 'egressRoutes',
          severity,
          title: 'Narrow central aisle bottleneck',
          description: `Clear corridor width between ${a.label} and ${b.label} is ${aisleGap.toFixed(2)} m (minimum 0.78 m required for suited crew passage).`,
          fixSuggestion: `Pull ${a.label} or ${b.label} closer to the hull wall or reduce width slightly to clear a 0.78 m corridor.`,
          affectedIds: [a.id, b.id],
          affectedNames: [a.label, b.label],
          measurement: `${aisleGap.toFixed(2)} m aisle`,
          threshold: '>= 0.78 m',
          delta: `${(aisleGap - 0.78).toFixed(2)} m`,
          evaluationStatus: 'evaluated',
        });
      }
    }
  }

  return violations;
}
