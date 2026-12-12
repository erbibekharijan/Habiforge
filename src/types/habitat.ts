export type MissionEnvironment = 'orbit' | 'moon' | 'mars';

export type HabitatShape = 'cylindrical' | 'rectangular' | 'square' | 'spherical' | 'modular';

export type ZoneType =
  | 'sleep'
  | 'food'
  | 'hygiene'
  | 'work'
  | 'exercise'
  | 'medical'
  | 'storage'
  | 'life_support'
  | 'power'
  | 'airlock'
  | 'radiation_shelter';

export type NoiseLevel = 'quiet' | 'moderate' | 'noisy';
export type ModuleStatus = 'active' | 'isolated' | 'damaged';
export type HatchKind = 'module_connector' | 'external_exit';
export type WallSide = 'north' | 'south' | 'east' | 'west';
export type HatchStatus = 'open' | 'blocked' | 'closed' | 'damaged';
export type RotationDeg = 0 | 90 | 180 | 270;
export type View3DStyle = 'cutaway' | 'exterior' | 'exploded';
export type ViewportMode = '3d' | '2d';
export type ViewportTool = 'move' | 'rotate' | 'pan';
export type AppTab = 'overview' | 'edit' | 'analysis' | 'simulate' | 'compare' | 'saved';
export type DesignPriority = 'balanced' | 'crew_comfort' | 'safety_first' | 'compact_efficiency';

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

export interface HabitatModule {
  id: string;
  name: string;
  shape: HabitatShape;
  length: number;
  width: number;
  height: number;
  x: number;
  y: number;
  z: number;
  rotationDeg: RotationDeg;
  status: ModuleStatus;
  pressurized: boolean;
  thermalIsolationM?: number;
}

export interface Zone {
  id: string;
  moduleId: string;
  type: ZoneType;
  label: string;
  x: number;
  y: number;
  z: number;
  length: number;
  width: number;
  height: number;
  rotationDeg: RotationDeg;
  noiseLevel: NoiseLevel;
  capacityTarget?: number;
  locked?: boolean;
  stackedLevels?: 1 | 2;
  workstations?: number;
  exerciseStations?: number;
  hygieneUnits?: number;
  medicalPositions?: number;
  supportedCrewRating?: number;
}

export interface Hatch {
  id: string;
  moduleId: string;
  wallSide: WallSide;
  offsetAlongWall: number;
  width: number;
  height: number;
  clearanceDepth: number;
  kind: HatchKind;
  status: HatchStatus;
}

export interface Connection {
  id: string;
  fromModuleId: string;
  fromHatchId: string;
  toModuleId: string;
  toHatchId: string;
  tunnelLength: number;
  tunnelWidth: number;
  status: 'open' | 'sealed' | 'damaged';
}

export interface CustomThresholdOverrides {
  minNhvPerCrewShortM3?: number;
  minNhvPerCrewMediumM3?: number;
  minNhvPerCrewLongM3?: number;
  acousticSeparationMeters?: number;
  hygieneFoodMinMeters?: number;
  minHatchClearanceMeters?: number;
  requireDualEgressAboveCrew?: number;
  requireRadiationShelterDays?: number;
}

export interface MissionParameters {
  environment: MissionEnvironment;
  shape: HabitatShape;
  crewSize: number;
  durationDays: number;
  radiationShieldingMm?: number;
  oxygenReserveKg?: number;
  oxygenConsumptionPerCrewDayKg?: number;
  waterReserveLiters?: number;
  waterConsumptionPerCrewDayL?: number;
  powerGenerationKw?: number;
  batteryReserveKwh?: number;
  baselinePowerLoadKw?: number;
  customThresholds?: CustomThresholdOverrides;
}

export interface HabitatDesign {
  id: string;
  name: string;
  updatedAt: string;
  mission: MissionParameters;
  modules: HabitatModule[];
  zones: Zone[];
  hatches: Hatch[];
  connections: Connection[];
  ruleProfileVersion: string;
}

export type RuleCategoryKey =
  | 'spaceVolume'
  | 'crewCapacity'
  | 'adjacencyNoise'
  | 'egressRoutes'
  | 'geometryCollision'
  | 'lifeSupportSystems'
  | 'resilienceRedundancy'
  | 'environmentPreparedness';

export interface RuleThresholds {
  minNhvPerCrewShortM3: number;
  minNhvPerCrewMediumM3: number;
  minNhvPerCrewLongM3: number;
  usableVolumeFraction: number;
  acousticSeparationMeters: number;
  hygieneFoodMinMeters: number;
  minHatchClearanceMeters: number;
  requireDualEgressAboveCrew: number;
  requireRadiationShelterDays: number;
  berthLengthM: number;
  berthWidthM: number;
  berthStackMinHeightM: number;
}

export interface RuleProfile {
  id: string;
  version: string;
  thresholds: RuleThresholds;
  weights: Record<RuleCategoryKey, number>;
}

export interface FixAction {
  type: 'relocate_zone' | 'add_berths' | 'add_zone' | 'resize_zone' | 'add_hatch';
  label: string;
  zoneId?: string;
  moduleId?: string;
  targetX?: number;
  targetZ?: number;
  zoneType?: ZoneType;
  suggestedLength?: number;
  suggestedWidth?: number;
  stackedLevels?: 1 | 2;
  wallSide?: WallSide;
}

export interface RuleViolation {
  id: string;
  ruleId: string;
  category: RuleCategoryKey;
  severity: 'critical' | 'major' | 'moderate' | 'info';
  title: string;
  description: string;
  fixSuggestion: string;
  affectedIds: string[];
  affectedNames: string[];
  measurement?: string;
  threshold?: string;
  delta?: string;
  referenceStandard?: string;
  evaluationStatus?: 'evaluated' | 'missing_input' | 'not_modelled';
  fixAction?: FixAction;
}

export interface ZoneCapacityReport {
  zoneId: string;
  zoneType: ZoneType;
  label: string;
  areaM2: number;
  volumeM3: number;
  minAreaM2: number;
  meetsMinimum: boolean;
  supportedCrew: number;
  requiredCrew: number;
  berthDetails?: {
    berths: number;
    perLevel: number;
    levels: 1 | 2;
    cols: number;
    rows: number;
    orientation: 'longitudinalX' | 'transverseAlcoveX' | 'transverseAlcoveZ';
    cellW: number;
    cellD: number;
  };
  stationCount?: number;
  summaryText: string;
}

export interface HabitatScoreReport {
  overallScore: number;
  normalOpsScore: number;
  emergencyResilienceScore: number;
  categoryScores: Record<RuleCategoryKey, number>;
  violations: RuleViolation[];
  totalGrossVolumeM3: number;
  netHabitableVolumeM3: number;
  nhvPerCrewM3: number;
  requiredNhvPerCrewM3: number;
  totalBerths: number;
  requiredBerths: number;
  activeModuleCount: number;
  reachableExitCount: number;
  independentPathCount: number;
  zoneCapacities: ZoneCapacityReport[];
  assessmentCoverage: {
    evaluatedCount: number;
    missingInputCount: number;
    notModelledCount: number;
    coveragePercent: number;
  };
  hardCapApplied?: string;
}

export interface HabitatSnapshot {
  id: string;
  name: string;
  savedAt: string;
  overallScore: number;
  design: HabitatDesign;
}

export interface SavedComparison {
  id: string;
  name: string;
  createdAt: string;
  snapshotAId: string;
  snapshotBId: string;
  snapshotAName: string;
  snapshotBName: string;
  scoreA: number;
  scoreB: number;
}

export interface SimulationConfig {
  scenario: SimulationScenarioType;
  targetModuleId?: string;
  targetHatchId?: string;
  crewIncreaseCount?: number;
  durationExtensionDays?: number;
}

export interface MitigationAction {
  id:
    | 'mit-detach-module'
    | 'mit-vent-seal'
    | 'mit-deploy-aux-exit'
    | 'mit-shed-loads'
    | 'mit-backup-o2'
    | 'mit-evac-all';
  label: string;
  description: string;
  active: boolean;
}

export interface RecoveryOption {
  id: 'rec-distribute-sleep' | 'rec-add-exit';
  label: string;
  description: string;
}

export interface SimulationResult {
  scenario: SimulationScenarioType;
  scenarioTitle: string;
  summary: string;
  baselineScore: number;
  postEventScore: number;
  deltaScore: number;
  affectedModuleIds: string[];
  affectedZoneIds: string[];
  affectedHatchIds: string[];
  isolatedZones: string[];
  blockedRoutes: string[];
  telemetry: {
    oxygenHoursRemaining: number | null;
    waterHoursRemaining: number | null;
    powerMarginKw: number | null;
    batteryBackupHours: number | null;
    reachableExits: number;
    survivingBerths: number;
  };
  crewImpact: {
    affectedCrew: number;
    evacuationRequired: boolean;
    radiationExposureRisk: 'low' | 'moderate' | 'high';
    habitableVolumeLossPct: number;
  };
  failureCascade: Array<{ step: string; detail: string; severity: 'critical' | 'major' | 'moderate' }>;
  recommendations: string[];
  mitigationActions: MitigationAction[];
  recoveryOptions: RecoveryOption[];
  simulatedDesign: HabitatDesign;
  simulatedReport: HabitatScoreReport;
}
