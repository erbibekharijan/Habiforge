import { ZONE_CATALOG } from '@/src/data/zoneCatalog';
import {
  boxesOverlap2D,
  edgeDistance2D,
  getZoneLocalBounds3D,
  getZoneWorldBounds3D,
} from '@/src/engine/geometryEngine';
import { HabitatDesign } from '@/src/types/habitat';

export interface AdjacencyConflict {
  ruleId: 'ADJ-001' | 'ADJ-002' | 'ENV-001' | 'CON-001';
  zoneAId: string;
  zoneBId: string;
  zoneAName: string;
  zoneBName: string;
  distanceMeters: number;
  requiredMeters: number;
  sameModule: boolean;
  reason: string;
  severity: 'critical' | 'major' | 'moderate';
}

export function evaluateAdjacencyAndNoise(design: HabitatDesign): AdjacencyConflict[] {
  const conflicts: AdjacencyConflict[] = [];
  const acousticMin = design.ruleProfile.thresholds.acousticSeparationMeters;
  const hygieneFoodMin = design.ruleProfile.thresholds.hygieneFoodMinMeters;

  const zones = design.zones;
  for (let i = 0; i < zones.length; i++) {
    for (let j = i + 1; j < zones.length; j++) {
      const a = zones[i];
      const b = zones[j];
      const modA = design.modules.find((m) => m.id === a.moduleId);
      const modB = design.modules.find((m) => m.id === b.moduleId);
      if (!modA || !modB || modA.damaged || modA.isolated || modB.damaged || modB.isolated) continue;

      const sameModule = a.moduleId === b.moduleId;
      const bA = getZoneLocalBounds3D(a);
      const bB = getZoneLocalBounds3D(b);
      const dist = sameModule
        ? edgeDistance2D(bA, bB)
        : edgeDistance2D(getZoneWorldBounds3D(a, modA), getZoneWorldBounds3D(b, modB));

      const catA = ZONE_CATALOG[a.type];
      const catB = ZONE_CATALOG[b.type];

      // ADJ-001: Noisy (Exercise, Life Support, Power) vs Quiet (Sleep, Medical)
      const isNoisyQuiet =
        (catA.noiseLevel === 'noisy' && catB.noiseLevel === 'quiet' && b.type !== 'storage') ||
        (catB.noiseLevel === 'noisy' && catA.noiseLevel === 'quiet' && a.type !== 'storage');

      if (isNoisyQuiet && sameModule && dist < acousticMin) {
        conflicts.push({
          ruleId: 'ADJ-001',
          zoneAId: a.id,
          zoneBId: b.id,
          zoneAName: a.name,
          zoneBName: b.name,
          distanceMeters: Number(dist.toFixed(2)),
          requiredMeters: acousticMin,
          sameModule,
          severity: a.type === 'sleep' || b.type === 'sleep' ? 'major' : 'moderate',
          reason: `${a.name} and ${b.name} share ${modA.name} with only ${dist.toFixed(1)} m separation (threshold ${acousticMin.toFixed(1)} m).`,
        });
      }

      // ADJ-001b: Active Work/Lab or Social Galley right next to Sleep disrupts rest
      const isActiveNearSleep =
        (a.type === 'sleep' && (b.type === 'work' || b.type === 'food')) ||
        (b.type === 'sleep' && (a.type === 'work' || a.type === 'food'));

      const sleepActivityBuffer = 1.4;
      if (isActiveNearSleep && sameModule && dist < sleepActivityBuffer) {
        conflicts.push({
          ruleId: 'ADJ-001',
          zoneAId: a.id,
          zoneBId: b.id,
          zoneAName: a.name,
          zoneBName: b.name,
          distanceMeters: Number(dist.toFixed(2)),
          requiredMeters: sleepActivityBuffer,
          sameModule,
          severity: dist < 0.6 ? 'major' : 'moderate',
          reason: `${a.name} and ${b.name} are only ${dist.toFixed(1)} m apart in ${modA.name}; shift activity and equipment noise interfere with sleep rest (need >= ${sleepActivityBuffer.toFixed(1)} m).`,
        });
      }

      // ADJ-002: Hygiene vs Food
      const isHygieneFood =
        (a.type === 'hygiene' && b.type === 'food') ||
        (a.type === 'food' && b.type === 'hygiene');

      if (isHygieneFood && sameModule && dist < hygieneFoodMin) {
        conflicts.push({
          ruleId: 'ADJ-002',
          zoneAId: a.id,
          zoneBId: b.id,
          zoneAName: a.name,
          zoneBName: b.name,
          distanceMeters: Number(dist.toFixed(2)),
          requiredMeters: hygieneFoodMin,
          sameModule,
          severity: 'moderate',
          reason: `${a.name} and ${b.name} are ${dist.toFixed(1)} m apart in ${modA.name} (recommended sanitary buffer ${hygieneFoodMin.toFixed(1)} m).`,
        });
      }

      // ENV-001: Surface airlock dust buffer vs Sleep/Food
      if (design.mission.environment === 'moon' || design.mission.environment === 'mars') {
        const isAirlockLiving =
          (a.type === 'airlock' && (b.type === 'sleep' || b.type === 'food')) ||
          (b.type === 'airlock' && (a.type === 'sleep' || a.type === 'food'));
        if (isAirlockLiving && sameModule && dist < 1.2) {
          conflicts.push({
            ruleId: 'ENV-001',
            zoneAId: a.id,
            zoneBId: b.id,
            zoneAName: a.name,
            zoneBName: b.name,
            distanceMeters: Number(dist.toFixed(2)),
            requiredMeters: 1.2,
            sameModule,
            severity: 'moderate',
            reason: `Surface dust-control advisory: ${a.name} is directly adjacent (${dist.toFixed(1)} m) to ${b.name}.`,
          });
        }
      }

      // CON-001: Corridor / Aisle Congestion across facing compartments in same module
      if (sameModule && !boxesOverlap2D(bA, bB, 0.04)) {
        const overlapX = Math.min(bA.maxX, bB.maxX) - Math.max(bA.minX, bB.minX);
        const overlapZ = Math.min(bA.maxZ, bB.maxZ) - Math.max(bA.minZ, bB.minZ);
        const gapZ = Math.max(bA.minZ - bB.maxZ, bB.minZ - bA.maxZ);
        const gapX = Math.max(bA.minX - bB.maxX, bB.minX - bA.maxX);
        const minAisle = 0.78;

        const oppositeZSides = (a.z < 0 && b.z > 0) || (a.z > 0 && b.z < 0) || Math.abs(a.z - b.z) > 0.7;
        const oppositeXSides = (a.x < 0 && b.x > 0) || (a.x > 0 && b.x < 0);

        if (overlapX >= 0.45 && oppositeZSides && gapZ >= 0 && gapZ < minAisle) {
          conflicts.push({
            ruleId: 'CON-001',
            zoneAId: a.id,
            zoneBId: b.id,
            zoneAName: a.name,
            zoneBName: b.name,
            distanceMeters: Number(gapZ.toFixed(2)),
            requiredMeters: minAisle,
            sameModule: true,
            severity: gapZ < 0.35 ? 'critical' : gapZ < 0.58 ? 'major' : 'moderate',
            reason: `Congested walkway (${gapZ.toFixed(2)} m aisle) between ${a.name} and ${b.name} in ${modA.name} (minimum ${minAisle.toFixed(2)} m clear passage required).`,
          });
        } else if (
          modA.width >= modA.length * 0.75 &&
          overlapZ >= 0.45 &&
          oppositeXSides &&
          gapX >= 0 &&
          gapX < minAisle
        ) {
          conflicts.push({
            ruleId: 'CON-001',
            zoneAId: a.id,
            zoneBId: b.id,
            zoneAName: a.name,
            zoneBName: b.name,
            distanceMeters: Number(gapX.toFixed(2)),
            requiredMeters: minAisle,
            sameModule: true,
            severity: gapX < 0.35 ? 'critical' : gapX < 0.58 ? 'major' : 'moderate',
            reason: `Congested cross-aisle (${gapX.toFixed(2)} m gap) between ${a.name} and ${b.name} in ${modA.name} (minimum ${minAisle.toFixed(2)} m required).`,
          });
        }
      }
    }
  }

  return conflicts;
}
