import rulesData from '@/src/data/rules.json';
import { EnvironmentType, RuleProfile } from '@/src/types/habitat';

export interface RuleDefinition {
  id: string;
  name: string;
  category: string;
  appliesTo: EnvironmentType[];
  method: string;
  severity: 'critical' | 'major' | 'moderate' | 'minor';
  sourceType: 'reference_assumption' | 'project_rule' | 'geometric_invariant';
  sourceCitation: string;
  units: string;
  description: string;
  limitations: string;
}

export const RULE_DEFINITIONS: RuleDefinition[] = rulesData.rules as RuleDefinition[];

export function getRuleById(id: string): RuleDefinition | undefined {
  return RULE_DEFINITIONS.find((r) => r.id === id);
}

export function createDefaultRuleProfile(environment: EnvironmentType = 'orbit'): RuleProfile {
  const isSurface = environment === 'moon' || environment === 'mars';
  return {
    id: rulesData.profileId,
    name: rulesData.name,
    version: rulesData.version,
    sourceNote: rulesData.sourceNote,
    thresholds: {
      minNhvPerCrewShortM3: 10,
      minNhvPerCrewMediumM3: 14,
      minNhvPerCrewLongM3: 20,
      usableVolumeFraction: 0.72,
      acousticSeparationMeters: 2.2,
      hygieneFoodMinMeters: 1.5,
      minHatchClearanceMeters: 1.4,
      requireDualEgressAboveCrew: 4,
      requireAirlockOnSurface: isSurface,
      requireRadiationShelterDays: 60,
      berthLengthM: 2.0,
      berthWidthM: 0.9,
      berthStackMinHeightM: 2.3,
    },
    weights: {
      spaceVolume: 14,
      crewCapacity: 19,
      adjacencyNoise: 15,
      egressRoutes: 18,
      geometryCollision: 14,
      lifeSupportSystems: 6,
      resilienceRedundancy: 6,
      environmentPreparedness: 8,
    },
  };
}
