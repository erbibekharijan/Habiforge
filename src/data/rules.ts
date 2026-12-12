import {
  CustomThresholdOverrides,
  HabitatDesign,
  HabitatModule,
  HabitatShape,
  Hatch,
  MissionEnvironment,
  RuleProfile,
  Zone,
  ZoneType,
} from '../types/habitat';
import { ZONE_CATALOG } from './zoneCatalog';

export const BASELINE_RULE_PROFILE: RuleProfile = {
  id: 'habiforge-sw4-v1',
  version: '1.0.0',
  thresholds: {
    minNhvPerCrewShortM3: 10,
    minNhvPerCrewMediumM3: 14,
    minNhvPerCrewLongM3: 20,
    usableVolumeFraction: 0.72,
    acousticSeparationMeters: 2.2,
    hygieneFoodMinMeters: 1.5,
    minHatchClearanceMeters: 1.4,
    requireDualEgressAboveCrew: 4,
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

export interface EnvironmentPreset {
  id: MissionEnvironment;
  title: string;
  badge: string;
  gravityLabel: string;
  defaultCrew: number;
  defaultDurationDays: number;
  isSurface: boolean;
  summary: string;
}

export const ENVIRONMENT_PRESETS: Record<MissionEnvironment, EnvironmentPreset> = {
  orbit: {
    id: 'orbit',
    title: 'Orbit Station',
    badge: 'Orbital · 0g',
    gravityLabel: 'Microgravity (0g)',
    defaultCrew: 4,
    defaultDurationDays: 90,
    isSurface: false,
    summary: 'Free-fall orbital habitat with dual-axis restraints and thermal radiator wings.',
  },
  moon: {
    id: 'moon',
    title: 'Moon Base',
    badge: 'Lunar · 1/6g',
    gravityLabel: 'Lunar Gravity (0.16g)',
    defaultCrew: 4,
    defaultDurationDays: 60,
    isSurface: true,
    summary: 'South-pole surface outpost requiring lunar dust isolation and EVA airlock.',
  },
  mars: {
    id: 'mars',
    title: 'Mars Base',
    badge: 'Martian · 0.38g',
    gravityLabel: 'Martian Gravity (0.38g)',
    defaultCrew: 6,
    defaultDurationDays: 365,
    isSurface: true,
    summary: 'Long-duration surface habitat with storm shelter and perchlorate dust lock.',
  },
};

export function resolveEffectiveProfile(
  overrides?: CustomThresholdOverrides,
  base: RuleProfile = BASELINE_RULE_PROFILE
): RuleProfile {
  if (!overrides) return base;
  return {
    ...base,
    thresholds: {
      ...base.thresholds,
      ...Object.fromEntries(
        Object.entries(overrides).filter(([, v]) => typeof v === 'number' && !Number.isNaN(v))
      ),
    },
  };
}

let uidCounter = 1;
export function makeUid(prefix: string): string {
  uidCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${uidCounter.toString(36)}`;
}

function makeZone(
  id: string,
  moduleId: string,
  type: ZoneType,
  x: number,
  z: number,
  length?: number,
  width?: number,
  height?: number,
  extra?: Partial<Zone>
): Zone {
  const cat = ZONE_CATALOG[type];
  return {
    id,
    moduleId,
    type,
    label: cat.label,
    x: Number(x.toFixed(2)),
    y: 0,
    z: Number(z.toFixed(2)),
    length: length ?? cat.defaultLength,
    width: width ?? cat.defaultWidth,
    height: height ?? cat.defaultHeight,
    rotationDeg: 0,
    noiseLevel: cat.noiseLevel,
    ...extra,
  };
}

export function createStarterHabitat(
  env: MissionEnvironment,
  shape: HabitatShape,
  crewSize: number,
  durationDays: number,
  options?: { empty?: boolean; name?: string }
): HabitatDesign {
  const safeCrew = Math.max(1, Math.min(16, Math.round(crewSize)));
  const safeDays = Math.max(1, Math.min(2000, Math.round(durationDays)));
  const isSurface = ENVIRONMENT_PRESETS[env].isSurface;
  const isEmpty = Boolean(options?.empty);

  const mission = {
    environment: env,
    shape,
    crewSize: safeCrew,
    durationDays: safeDays,
    radiationShieldingMm: env === 'mars' ? 45 : env === 'moon' ? 35 : 22,
    oxygenConsumptionPerCrewDayKg: 0.84,
    oxygenReserveKg: Math.round(safeCrew * safeDays * 0.84 * 1.15),
    waterConsumptionPerCrewDayL: 2.5,
    waterReserveLiters: Math.round(safeCrew * 45),
    powerGenerationKw: Number((safeCrew * 2.2).toFixed(1)),
    batteryReserveKwh: Math.round(safeCrew * 12),
    baselinePowerLoadKw: Number((safeCrew * 1.6).toFixed(1)),
  };

  if (shape === 'modular') {
    const modALength = Math.max(12.4, 10.2 + Math.ceil(safeCrew / 2) * 0.8);
    const modBLength = 12.6;
    const modA: HabitatModule = {
      id: 'mod-a',
      name: 'Core Habitation',
      shape: 'modular',
      length: modALength,
      width: 5.2,
      height: 5.2,
      x: -(modALength / 2 + 1.0),
      y: 0,
      z: 0,
      rotationDeg: 0,
      status: 'active',
      pressurized: true,
      thermalIsolationM: env === 'mars' ? 0.14 : 0.08,
    };
    const modB: HabitatModule = {
      id: 'mod-b',
      name: 'Operations & Utility',
      shape: 'modular',
      length: modBLength,
      width: 5.2,
      height: 5.2,
      x: modBLength / 2 + 1.0,
      y: 0,
      z: 0,
      rotationDeg: 0,
      status: 'active',
      pressurized: true,
      thermalIsolationM: env === 'mars' ? 0.14 : 0.08,
    };

    const hatches: Hatch[] = [
      {
        id: 'hatch-a-west',
        moduleId: 'mod-a',
        wallSide: 'west',
        offsetAlongWall: 0,
        width: 1.2,
        height: 2.0,
        clearanceDepth: 1.4,
        kind: 'external_exit',
        status: 'open',
      },
      {
        id: 'hatch-a-east',
        moduleId: 'mod-a',
        wallSide: 'east',
        offsetAlongWall: 0,
        width: 1.4,
        height: 2.0,
        clearanceDepth: 1.4,
        kind: 'module_connector',
        status: 'open',
      },
      {
        id: 'hatch-b-west',
        moduleId: 'mod-b',
        wallSide: 'west',
        offsetAlongWall: 0,
        width: 1.4,
        height: 2.0,
        clearanceDepth: 1.4,
        kind: 'module_connector',
        status: 'open',
      },
      {
        id: 'hatch-b-east',
        moduleId: 'mod-b',
        wallSide: 'east',
        offsetAlongWall: 0,
        width: 1.2,
        height: 2.0,
        clearanceDepth: 1.4,
        kind: 'external_exit',
        status: 'open',
      },
    ];

    const connections = [
      {
        id: 'conn-ab',
        fromModuleId: 'mod-a',
        fromHatchId: 'hatch-a-east',
        toModuleId: 'mod-b',
        toHatchId: 'hatch-b-west',
        tunnelLength: 2.0,
        tunnelWidth: 1.6,
        status: 'open' as const,
      },
    ];

    const sleepLen = Math.max(2.6, Math.ceil(safeCrew / 4) * 1.4);
    const zones: Zone[] = isEmpty
      ? []
      : [
          makeZone('zone-sleep', 'mod-a', 'sleep', -modALength / 2 + 2.7, -1.25, sleepLen, 2.3, 2.4, {
            stackedLevels: 2,
          }),
          makeZone('zone-med', 'mod-a', 'medical', -modALength / 2 + 2.7, 1.35, 2.6, 2.1, 2.2),
          makeZone('zone-hyg', 'mod-a', 'hygiene', modALength / 2 - 3.3, -1.45, 2.4, 1.9, 2.2),
          makeZone('zone-food', 'mod-a', 'food', modALength / 2 - 3.3, 1.3, 2.8, 2.1, 2.2),
          makeZone('zone-work', 'mod-b', 'work', -2.4, -1.3, 3.2, 2.2, 2.2),
          makeZone('zone-store', 'mod-b', 'storage', -2.4, 1.3, 2.6, 2.1, 2.2),
          makeZone('zone-ex', 'mod-b', 'exercise', 1.35, -1.3, 2.7, 2.1, 2.3),
          makeZone('zone-eclss', 'mod-b', 'life_support', 1.35, 1.4, 2.0, 1.6, 2.1),
          makeZone('zone-pwr', 'mod-b', 'power', 3.65, 1.45, 1.8, 1.5, 2.0),
          ...(isSurface || safeDays >= 60
            ? [
                makeZone(
                  isSurface ? 'zone-airlock' : 'zone-shelter',
                  'mod-b',
                  isSurface ? 'airlock' : 'radiation_shelter',
                  4.85,
                  -1.25,
                  2.2,
                  2.0,
                  2.2
                ),
              ]
            : []),
        ];

    return {
      id: makeUid('hab'),
      name: options?.name ?? `${ENVIRONMENT_PRESETS[env].title} · Modular`,
      updatedAt: new Date().toISOString(),
      mission,
      modules: [modA, modB],
      zones,
      hatches,
      connections,
      ruleProfileVersion: BASELINE_RULE_PROFILE.version,
    };
  }

  // Single-hull presets
  const dimsByShape: Record<
    Exclude<HabitatShape, 'modular'>,
    { length: number; width: number; height: number }
  > = {
    spherical: { length: 9.8, width: 9.8, height: 9.8 },
    square: { length: 9.8, width: 9.6, height: 3.8 },
    cylindrical: { length: 14.8, width: 5.4, height: 5.4 },
    rectangular: { length: 14.0, width: 6.4, height: 3.6 },
  };
  const dims = dimsByShape[shape];

  const mainMod: HabitatModule = {
    id: 'mod-main',
    name: 'Primary Habitat Hull',
    shape,
    length: dims.length,
    width: dims.width,
    height: dims.height,
    x: 0,
    y: 0,
    z: 0,
    rotationDeg: 0,
    status: 'active',
    pressurized: true,
    thermalIsolationM: env === 'mars' ? 0.14 : 0.08,
  };

  const hatches: Hatch[] = [
    {
      id: 'hatch-west',
      moduleId: 'mod-main',
      wallSide: 'west',
      offsetAlongWall: 0,
      width: 1.2,
      height: 2.0,
      clearanceDepth: 1.4,
      kind: 'external_exit',
      status: 'open',
    },
    {
      id: 'hatch-east',
      moduleId: 'mod-main',
      wallSide: 'east',
      offsetAlongWall: 0,
      width: 1.2,
      height: 2.0,
      clearanceDepth: 1.4,
      kind: 'external_exit',
      status: 'open',
    },
  ];

  let zones: Zone[] = [];
  if (!isEmpty) {
    if (shape === 'spherical' || shape === 'square') {
      const sideX = shape === 'spherical' ? 2.2 : 2.55;
      const sideZ = shape === 'spherical' ? 2.15 : 2.75;
      zones = [
        makeZone('zone-sleep', 'mod-main', 'sleep', -sideX, -sideZ, 2.7, 2.2, 2.4, {
          stackedLevels: 2,
        }),
        makeZone('zone-med', 'mod-main', 'medical', -sideX, sideZ, 2.4, 2.0, 2.2),
        makeZone('zone-food', 'mod-main', 'food', 0.15, sideZ, 2.5, 2.0, 2.2),
        makeZone('zone-work', 'mod-main', 'work', 0.15, -sideZ, 2.6, 2.1, 2.2),
        makeZone('zone-hyg', 'mod-main', 'hygiene', sideX + 0.35, -sideZ + 0.1, 2.0, 1.8, 2.2),
        makeZone('zone-ex', 'mod-main', 'exercise', sideX + 0.3, sideZ - 0.1, 2.4, 2.0, 2.3),
        makeZone('zone-eclss', 'mod-main', 'life_support', -0.4, 0, 1.8, 1.5, 2.1),
      ];
      if (isSurface) {
        zones.push(makeZone('zone-airlock', 'mod-main', 'airlock', 2.95, 0, 1.8, 1.8, 2.2));
      }
    } else {
      const sleepLen = Math.max(2.6, Math.ceil(safeCrew / 4) * 1.4);
      const zOff = shape === 'cylindrical' ? 1.35 : 1.75;
      zones = [
        makeZone('zone-sleep', 'mod-main', 'sleep', -4.2, -zOff, sleepLen, 2.1, 2.4, {
          stackedLevels: 2,
        }),
        makeZone('zone-med', 'mod-main', 'medical', -4.2, zOff, 2.4, 1.9, 2.2),
        makeZone('zone-hyg', 'mod-main', 'hygiene', -1.2, -zOff - 0.05, 2.0, 1.8, 2.2),
        makeZone('zone-food', 'mod-main', 'food', -1.1, zOff, 2.6, 2.0, 2.2),
        makeZone('zone-work', 'mod-main', 'work', 1.8, -zOff, 2.7, 2.0, 2.2),
        makeZone('zone-store', 'mod-main', 'storage', 1.7, zOff, 2.1, 1.9, 2.2),
        makeZone('zone-ex', 'mod-main', 'exercise', 4.35, -zOff, 2.4, 2.0, 2.3),
        makeZone('zone-eclss', 'mod-main', 'life_support', 4.35, zOff, 1.9, 1.6, 2.1),
      ];
      if (isSurface) {
        zones.push(makeZone('zone-airlock', 'mod-main', 'airlock', 5.85, 0, 1.9, 1.8, 2.2));
      }
    }
  }

  return {
    id: makeUid('hab'),
    name:
      options?.name ??
      `${ENVIRONMENT_PRESETS[env].title} · ${shape.charAt(0).toUpperCase() + shape.slice(1)}`,
    updatedAt: new Date().toISOString(),
    mission,
    modules: [mainMod],
    zones,
    hatches,
    connections: [],
    ruleProfileVersion: BASELINE_RULE_PROFILE.version,
  };
}
