export type EnvironmentType = 'orbit' | 'moon' | 'mars';

export type HabitatShape =
  | 'cylindrical'
  | 'rectangular'
  | 'square'
  | 'spherical'
  | 'modular';

export type DesignPriority =
  | 'balanced'
  | 'space_efficiency'
  | 'crew_comfort'
  | 'safety_redundancy';

export type ZoneType =
  | 'sleep'
  | 'hygiene'
  | 'food'
  | 'exercise'
  | 'work'
  | 'medical'
  | 'storage'
  | 'life_support'
  | 'power'
  | 'airlock'
  | 'radiation_shelter';

export type ZoneCategory = 'core' | 'infrastructure';

export interface MissionConfig {
  crewSize: number;
  durationDays: number;
  environment: EnvironmentType;
  shape: HabitatShape;
  priority: DesignPriority;
  // Optional configurable resource assumptions (undefined = not configured)
  oxygenReserveKg?: number;
  oxygenConsumptionKgPerCrewDay?: number;
  waterReserveLiters?: number;
  waterConsumptionLitersPerCrewDay?: number;
  powerGenerationKw?: number;
  batteryReserveKwh?: number;
  powerLoadKw?: number;
}

export interface ModuleSpec {
  id: string;
  name: string;
  shape: Exclude<HabitatShape, 'modular'>;
  // Dimensions in meters
  length: number; // X axis
  width: number;  // Z axis (or diameter for cylinder/sphere)
  height: number; // Y axis (or diameter for cylinder/sphere)
  // World coordinates of module center (meters)
  x: number;
  y: number;
  z: number;
  isolated?: boolean;
  damaged?: boolean;
}

export interface BerthConfig {
  berthLength: number; // m
  berthWidth: number;  // m
  berthHeight: number; // m
  accessClearance: number; // m
  allowStacking: boolean;
  stackedLevels: 1 | 2;
}

export interface ZoneSpec {
  id: string;
  moduleId: string;
  type: ZoneType;
  name: string;
  // Module-local coordinates of zone center (meters, relative to module center)
  x: number;
  y: number; // elevation offset from module floor/deck bottom
  z: number;
  // Dimensions in meters
  length: number; // local X
  width: number;  // local Z
  height: number; // local Y
  rotationDeg: 0 | 90 | 180 | 270;
  locked?: boolean;
  // Optional explicit equipment/system ratings
  berthConfig?: BerthConfig;
  workstations?: number;
  exerciseStations?: number;
  hygieneUnits?: number;
  medicalPositions?: number;
  supportedCrewRating?: number; // for life_support / radiation_shelter
  powerOutputKw?: number; // for power zone
}

export interface HatchSpec {
  id: string;
  moduleId: string;
  name: string;
  kind: 'external_exit' | 'internal_hatch';
  wall: 'north' | 'south' | 'east' | 'west';
  offset: number; // offset along that wall in meters
  width: number;  // clearance opening width (m)
  clearanceDepth: number; // required interior clearance depth (m)
  status: 'open' | 'closed' | 'blocked' | 'failed';
  connectsToModuleId?: string;
}

export interface ConnectionSpec {
  id: string;
  fromModuleId: string;
  toModuleId: string;
  fromHatchId: string;
  toHatchId: string;
  status: 'open' | 'closed' | 'blocked' | 'failed' | 'detached';
  tunnelLength: number;
}

export interface RuleThresholds {
  minNhvPerCrewShortM3: number;   // <= 30 days
  minNhvPerCrewMediumM3: number;  // 31-180 days
  minNhvPerCrewLongM3: number;    // > 180 days
  usableVolumeFraction: number;   // fraction of gross volume that is net habitable
  acousticSeparationMeters: number; // min distance between noisy & quiet zones
  hygieneFoodMinMeters: number;   // min separation between hygiene & galley
  minHatchClearanceMeters: number;
  requireDualEgressAboveCrew: number;
  requireAirlockOnSurface: boolean;
  requireRadiationShelterDays: number;
  berthLengthM: number;
  berthWidthM: number;
  berthStackMinHeightM: number;
}

export interface CategoryWeights {
  spaceVolume: number;
  crewCapacity: number;
  adjacencyNoise: number;
  egressRoutes: number;
  geometryCollision: number;
  lifeSupportSystems: number;
  resilienceRedundancy: number;
  environmentPreparedness: number;
}

export interface RuleProfile {
  id: string;
  name: string;
  version: string;
  sourceNote: string;
  thresholds: RuleThresholds;
  weights: CategoryWeights;
}

export interface ActiveHazardState {
  radiationStormActive?: boolean;
  stormShelterReinforced?: boolean;
  waterLoopFailed?: boolean;
  waterLoopEfficiency?: number;
  oxygenLoopFailed?: boolean;
  powerBusFailed?: boolean;
  hotBunkingActive?: boolean;
  stormSeverity?: 'moderate' | 'severe';
}

export interface HabitatDesign {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  mission: MissionConfig;
  modules: ModuleSpec[];
  zones: ZoneSpec[];
  hatches: HatchSpec[];
  connections: ConnectionSpec[];
  ruleProfile: RuleProfile;
  activeHazards?: ActiveHazardState;
}

export type IssueSeverity = 'critical' | 'major' | 'moderate' | 'minor';

export type ScoreCategoryKey =
  | 'spaceVolume'
  | 'crewCapacity'
  | 'adjacencyNoise'
  | 'egressRoutes'
  | 'geometryCollision'
  | 'lifeSupportSystems'
  | 'resilienceRedundancy'
  | 'environmentPreparedness';

export interface DeterministicFix {
  label: string;
  description: string;
  actionType:
    | 'relocate_zone'
    | 'add_berths'
    | 'add_zone'
    | 'separate_zones'
    | 'clear_hatch';
  payload: Record<string, unknown>;
}

export interface ValidationIssue {
  id: string;
  ruleId: string;
  category: ScoreCategoryKey;
  severity: IssueSeverity;
  title: string;
  affectedIds: string[];
  affectedLabels: string[];
  measuredValue?: string;
  expectedValue?: string;
  explanation: string;
  whyItMatters: string;
  recommendedAction: string;
  sourceType: 'reference_assumption' | 'project_rule' | 'geometric_invariant';
  sourceCitation: string;
  limitations: string;
  blocking: boolean;
  fix?: DeterministicFix;
}

export interface CategoryAssessment {
  key: ScoreCategoryKey;
  label: string;
  weight: number;
  score: number; // 0-100
  status: 'pass' | 'caution' | 'fail' | 'partial' | 'not_configured';
  checksPassed: number;
  checksFailed: number;
  missingInputs: string[];
  notModelled: string[];
  evidence: string[];
}

export interface ZoneCapacityReport {
  zoneId: string;
  type: ZoneType;
  name: string;
  moduleId: string;
  grossVolumeM3: number;
  usableVolumeM3: number;
  floorAreaM2: number;
  minRequiredVolumeM3: number;
  minRequiredAreaM2: number;
  minRequiredLengthM?: number;
  minRequiredWidthM?: number;
  minRequiredHeightM?: number;
  dimensionNote?: string;
  supportsCrewCount: number | null;
  capacityLabel: string;
  availableCount: number | null;
  requiredCount: number | null;
  status: 'pass' | 'caution' | 'fail' | 'not_configured';
  notes: string;
}

export interface RouteCheckResult {
  zoneId: string;
  zoneName: string;
  moduleId: string;
  reachableExits: string[];
  pathModuleIds: string[];
  pathHatchIds: string[];
  isReachable: boolean;
  independentPathCount: number;
}

export interface DependencyNode {
  id: string;
  label: string;
  kind: 'module' | 'zone' | 'hatch' | 'exit' | 'subsystem';
  moduleId?: string;
  status: 'healthy' | 'degraded' | 'failed' | 'unknown';
  isSinglePointOfFailure?: boolean;
}

export interface DependencyEdge {
  from: string;
  to: string;
  relation: 'located_in' | 'connects_to' | 'egress_via' | 'supports' | 'depends_on';
}

export interface AssessmentCoverage {
  evaluatedCount: number;
  missingInputCount: number;
  qualitativeCount: number;
  notModelledCount: number;
  totalTrackedChecks: number;
  coveragePercent: number;
}

export interface ScoreSummary {
  overallScore: number; // 0-100
  uncappedScore: number;
  scoreCappedByCritical: boolean;
  status: 'Optimal' | 'Caution' | 'Critical';
  normalOpsScore: number;
  emergencyResilienceScore: number;
  coverage: AssessmentCoverage;
  totalGrossVolumeM3: number;
  totalUsableVolumeM3: number;
  nhvPerCrewM3: number;
  requiredNhvPerCrewM3: number;
  sleepAvailable: number;
  sleepRequired: number;
  workAvailable: number;
  workRequired: number;
  hygieneAvailable: number;
  hygieneRequired: number;
  medicalAvailable: number;
  medicalRequired: number;
  exerciseAvailable: number;
  exerciseRequired: number;
  lifeSupportCrewSupported: number | null;
  categories: CategoryAssessment[];
  zoneReports: ZoneCapacityReport[];
  routeResults: RouteCheckResult[];
  blockedHatchIds: string[];
  overlappingZoneIds: string[];
  outOfBoundsZoneIds: string[];
  issues: ValidationIssue[];
  topReasonsBelow100: string[];
  contextTip: string;
  dependencyGraph: {
    nodes: DependencyNode[];
    edges: DependencyEdge[];
    singlePointsOfFailure: {
      functionName: string;
      moduleId: string;
      moduleName: string;
      impact: string;
    }[];
  };
  evaluatedAt: string;
}

export type SimulationScenarioType =
  | 'module_detachment'
  | 'module_fire'
  | 'hatch_failure'
  | 'evacuation_egress'
  | 'oxygen_failure'
  | 'power_failure'
  | 'water_failure'
  | 'radiation_storm'
  | 'hull_breach'
  | 'crew_mission_increase'
  | 'multi_failure';

export interface SimulationConfig {
  scenario: SimulationScenarioType;
  targetModuleId?: string;
  targetHatchId?: string;
  secondaryModuleId?: string;
  secondaryHatchId?: string;
  extraCrew?: number;
  extraDays?: number;
  cascadeEvents?: ('fire' | 'detach' | 'hatch_fail' | 'power_loss')[];
}

export interface SimulationMitigationAction {
  id: string;
  title: string;
  description: string;
  impactSummary: string;
  category: 'detach' | 'isolate' | 'seal' | 'reroute' | 'vent';
  applied?: boolean;
  targetModuleId?: string;
  targetHatchId?: string;
}

export interface SimulationResult {
  config: SimulationConfig;
  scenarioTitle: string;
  baselineDesign: HabitatDesign;
  postEventDesign: HabitatDesign;
  baselineScore: ScoreSummary;
  postEventScore: ScoreSummary;
  lostModules: string[];
  lostZones: { id: string; name: string; type: ZoneType }[];
  disconnectedModules: string[];
  remainingBackups: string[];
  criticalConsequences: string[];
  uncalculableMetrics: string[];
  qualitativeNotes: string[];
  mitigationActions: SimulationMitigationAction[];
  appliedMitigations?: string[];
  recoveryOptions: {
    id: string;
    title: string;
    description: string;
    recoveredDesign: HabitatDesign;
    recoveredScore: ScoreSummary;
  }[];
  assumptions: string[];
}

export interface SavedSnapshot {
  id: string;
  name: string;
  note: string;
  savedAt: string;
  kind: 'manual' | 'autosave' | 'simulation_recovery' | 'optimizer_candidate';
  design: HabitatDesign;
  score: number;
  status: ScoreSummary['status'];
}

export interface SavedComparison {
  id: string;
  name: string;
  leftId: string;
  rightId: string;
  leftLabel: string;
  rightLabel: string;
  leftFingerprint?: string;
  rightFingerprint?: string;
  viewMode: '2d' | '3d';
  verdictSummary: string;
  createdAt: string;
}
