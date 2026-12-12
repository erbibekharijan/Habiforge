import {
  computeZoneGrossVolumeM3,
  getEffectiveDimensions,
  isZoneInsideModule,
} from '@/src/engine/geometryEngine';
import {
  HabitatDesign,
  ModuleSpec,
  RuleProfile,
  ZoneCapacityReport,
  ZoneSpec,
} from '@/src/types/habitat';

export interface SleepBerthGridResult {
  validBerths: number;
  attemptedBerths: number;
  cols: number;
  rows: number;
  levels: number;
  orientation: 'longitudinalX' | 'transverseAlcoveX' | 'transverseAlcoveZ';
  rejectedReason?: string;
}

export function computeSleepBerthGrid(
  effLength: number,
  effWidth: number,
  effHeight: number,
  berthConfig?: ZoneSpec['berthConfig'],
  thresholds?: {
    berthLengthM?: number;
    berthWidthM?: number;
    berthStackMinHeightM?: number;
  },
  moduleHeight?: number
): SleepBerthGridResult {
  const berthLen = berthConfig?.berthLength ?? thresholds?.berthLengthM ?? 2.0;
  const berthWid = berthConfig?.berthWidth ?? thresholds?.berthWidthM ?? 0.9;
  const access = berthConfig?.accessClearance ?? 0.5;
  const allowStack = berthConfig?.allowStacking ?? true;
  const requestedLevels = berthConfig?.stackedLevels ?? 2;
  const stackHeightNeeded = thresholds?.berthStackMinHeightM ?? 2.3;

  // 1) Longitudinal bunks oriented along X
  const colsA = Math.max(0, Math.floor((effLength + 0.05) / berthLen));
  const rowsA = Math.max(0, Math.floor((effWidth + 0.05) / (berthWid + access * 0.5)));
  const countA = colsA * rowsA;

  // 2) Transverse crew sleep alcoves along X opening onto corridor (1.20m pitch, >=1.80m deep)
  const alcovePitch = Math.max(1.2, berthWid + access * 0.6);
  const alcoveDepth = Math.min(berthLen, 1.8);
  const colsB = Math.max(0, Math.floor((effLength + 0.05) / alcovePitch));
  const rowsB = Math.max(0, Math.floor((effWidth + 0.05) / alcoveDepth));
  const countB = colsB * rowsB;

  // 3) Transverse crew sleep alcoves rotated along Z
  const colsC = Math.max(0, Math.floor((effWidth + 0.05) / alcovePitch));
  const rowsC = Math.max(0, Math.floor((effLength + 0.05) / alcoveDepth));
  const countC = colsC * rowsC;

  let orientation: SleepBerthGridResult['orientation'] = 'transverseAlcoveX';
  let cols = colsB;
  let rows = rowsB;
  let perLevel = countB;

  if (countA > perLevel) {
    orientation = 'longitudinalX';
    cols = colsA;
    rows = rowsA;
    perLevel = countA;
  }
  if (countC > perLevel) {
    orientation = 'transverseAlcoveZ';
    cols = colsC;
    rows = rowsC;
    perLevel = countC;
  }

  if (perLevel === 0) {
    return {
      validBerths: 0,
      attemptedBerths: 0,
      cols: 0,
      rows: 0,
      levels: 1,
      orientation,
      rejectedReason: `Zone footprint (${effLength.toFixed(1)}×${effWidth.toFixed(1)} m) cannot fit a sleep berth with access clearance.`,
    };
  }

  const effectiveLevels =
    allowStack &&
    requestedLevels === 2 &&
    effHeight >= stackHeightNeeded &&
    (moduleHeight === undefined || moduleHeight >= stackHeightNeeded)
      ? 2
      : 1;

  const rejectedReason =
    allowStack && requestedLevels === 2 && effectiveLevels === 1
      ? `2-tier berth stacking requires at least ${stackHeightNeeded.toFixed(1)} m vertical clearance (zone has ${effHeight.toFixed(1)} m).`
      : undefined;

  return {
    validBerths: perLevel * effectiveLevels,
    attemptedBerths: perLevel * requestedLevels,
    cols,
    rows,
    levels: effectiveLevels,
    orientation,
    rejectedReason,
  };
}

export interface BerthCountResult {
  validBerths: number;
  attemptedBerths: number;
  rejectedReason?: string;
}

/**
 * Deterministic explicit berth-placement model:
 * Uses the exact same grid layout helper as 2D footprints and 3D bunk geometry.
 */
export function calculateValidBerthsForZone(
  zone: ZoneSpec,
  mod: ModuleSpec | undefined,
  profile: RuleProfile
): BerthCountResult {
  if (!mod) {
    return { validBerths: 0, attemptedBerths: 0, rejectedReason: 'Parent module not found.' };
  }
  const inside = isZoneInsideModule(zone, mod);
  if (!inside.valid) {
    return {
      validBerths: 0,
      attemptedBerths: 0,
      rejectedReason: inside.reason ?? 'Sleep zone is outside module bounds.',
    };
  }

  const { effLength, effWidth, effHeight } = getEffectiveDimensions(zone);
  const grid = computeSleepBerthGrid(
    effLength,
    effWidth,
    effHeight,
    zone.berthConfig,
    profile.thresholds,
    mod.height
  );

  return {
    validBerths: grid.validBerths,
    attemptedBerths: grid.attemptedBerths,
    rejectedReason: grid.rejectedReason,
  };
}

export function getZoneMinimumRequirements(
  type: ZoneSpec['type'],
  crewSize: number,
  durationDays: number
): { minAreaM2: number; minVolumeM3: number; benchmarkLabel: string } {
  const crew = Math.max(1, crewSize);
  const days = Math.max(7, durationDays);

  switch (type) {
    case 'sleep': {
      // Stacked berths allow ~2 crew per 2.2m^2 footprint with 2.3m height
      const cols = Math.ceil(crew / 2);
      const minAreaM2 = Number(Math.max(2.2, cols * 2.1).toFixed(1));
      const minVolumeM3 = Number((minAreaM2 * 2.3).toFixed(1));
      return {
        minAreaM2,
        minVolumeM3,
        benchmarkLabel: `~2.1 m² / 2-tier berth pair (${minAreaM2} m² / ${minVolumeM3} m³ for ${crew} crew)`,
      };
    }
    case 'food': {
      // Galley + prep + dining scales at 1.4 m2 base + 0.35 m2 per crew
      const minAreaM2 = Number((1.4 + crew * 0.35).toFixed(1));
      const minVolumeM3 = Number((minAreaM2 * 2.1).toFixed(1));
      return {
        minAreaM2,
        minVolumeM3,
        benchmarkLabel: `1.4 m² galley + 0.35 m²/crew (${minAreaM2} m² / ${minVolumeM3} m³ min for ${crew} crew)`,
      };
    }
    case 'exercise': {
      const units = Math.max(1, Math.ceil(crew / 4));
      const minAreaM2 = Number((units * 3.5).toFixed(1));
      const minVolumeM3 = Number((minAreaM2 * 2.2).toFixed(1));
      return {
        minAreaM2,
        minVolumeM3,
        benchmarkLabel: `3.5 m² & >=2.2 m ceiling per station (1 per 4 crew = ${minAreaM2} m² / ${minVolumeM3} m³)`,
      };
    }
    case 'hygiene': {
      const units = Math.max(1, Math.ceil(crew / 4));
      const minAreaM2 = Number((units * 2.2).toFixed(1));
      const minVolumeM3 = Number((minAreaM2 * 2.1).toFixed(1));
      return {
        minAreaM2,
        minVolumeM3,
        benchmarkLabel: `2.2 m² per sanitation unit (1 per 4 crew = ${minAreaM2} m² / ${minVolumeM3} m³)`,
      };
    }
    case 'work': {
      const stations = Math.max(1, Math.ceil(crew * 0.5));
      const minAreaM2 = Number((stations * 2.2).toFixed(1));
      const minVolumeM3 = Number((minAreaM2 * 2.1).toFixed(1));
      return {
        minAreaM2,
        minVolumeM3,
        benchmarkLabel: `2.2 m² per workstation (>= half crew = ${minAreaM2} m² / ${minVolumeM3} m³)`,
      };
    }
    case 'medical': {
      return {
        minAreaM2: 3.2,
        minVolumeM3: 6.8,
        benchmarkLabel: '3.2 m² / 6.8 m³ minimum for restrained patient + caregiver clearance',
      };
    }
    case 'storage': {
      // Usable stowage requirement scales with crew & duration (0.012 m3/crew-day usable -> gross / 0.72)
      const usableNeeded = Math.max(2.0, crew * days * 0.011);
      const minVolumeM3 = Number(Math.min(28, usableNeeded / 0.72).toFixed(1));
      const minAreaM2 = Number(Math.max(1.5, minVolumeM3 / 2.1).toFixed(1));
      return {
        minAreaM2,
        minVolumeM3,
        benchmarkLabel: `Scales by crew × days (${minVolumeM3} m³ gross / ${usableNeeded.toFixed(1)} m³ usable for ${crew} crew · ${days}d)`,
      };
    }
    case 'life_support': {
      const minAreaM2 = Number((1.6 + crew * 0.18).toFixed(1));
      const minVolumeM3 = Number((minAreaM2 * 2.1).toFixed(1));
      return {
        minAreaM2,
        minVolumeM3,
        benchmarkLabel: `ECLSS hardware bay (${minAreaM2} m² / ${minVolumeM3} m³ for ${crew} crew)`,
      };
    }
    case 'power': {
      const minAreaM2 = Number((1.4 + crew * 0.14).toFixed(1));
      const minVolumeM3 = Number((minAreaM2 * 2.0).toFixed(1));
      return {
        minAreaM2,
        minVolumeM3,
        benchmarkLabel: `Power bus & batteries (${minAreaM2} m² / ${minVolumeM3} m³)`,
      };
    }
    case 'airlock':
      return {
        minAreaM2: 3.2,
        minVolumeM3: 7.0,
        benchmarkLabel: '3.2 m² / 7.0 m³ minimum suitport & dust lock vestibule',
      };
    case 'radiation_shelter': {
      const minAreaM2 = Number(Math.max(2.8, crew * 0.65).toFixed(1));
      const minVolumeM3 = Number((minAreaM2 * 2.1).toFixed(1));
      return {
        minAreaM2,
        minVolumeM3,
        benchmarkLabel: `>=0.65 m²/crew storm refuge (${minAreaM2} m² / ${minVolumeM3} m³ for ${crew} crew)`,
      };
    }
  }
}

export function evaluateZoneCapacities(
  design: HabitatDesign,
  overlappingZoneIds: Set<string> = new Set(),
  outOfBoundsZoneIds: Set<string> = new Set()
): {
  zoneReports: ZoneCapacityReport[];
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
} {
  const crew = Math.max(1, design.mission.crewSize);
  const days = Math.max(7, design.mission.durationDays);
  const usableFrac = design.ruleProfile.thresholds.usableVolumeFraction;

  const sleepRequired = crew;
  const workRequired = Math.max(1, Math.ceil(crew * 0.5));
  const hygieneRequired = Math.max(1, Math.ceil(crew / 4));
  const medicalRequired = 1;
  const exerciseRequired = Math.max(1, Math.ceil(crew / 4));

  let sleepAvailable = 0;
  let workAvailable = 0;
  let hygieneAvailable = 0;
  let medicalAvailable = 0;
  let exerciseAvailable = 0;
  let lifeSupportSum = 0;
  let hasConfiguredLifeSupport = false;

  const zoneReports: ZoneCapacityReport[] = [];

  for (const zone of design.zones) {
    const mod = design.modules.find((m) => m.id === zone.moduleId);
    const modDestroyedOrIsolated = !mod || Boolean(mod.damaged || mod.isolated);
    const grossVol = modDestroyedOrIsolated ? 0 : computeZoneGrossVolumeM3(zone);
    const usableVol = grossVol * usableFrac;
    const isGeometryInvalid =
      overlappingZoneIds.has(zone.id) || outOfBoundsZoneIds.has(zone.id);
    const isUnusable = modDestroyedOrIsolated || isGeometryInvalid;
    const area = modDestroyedOrIsolated ? 0 : zone.length * zone.width;
    const minReq = getZoneMinimumRequirements(zone.type, crew, days);

    if (modDestroyedOrIsolated) {
      zoneReports.push({
        zoneId: zone.id,
        type: zone.type,
        name: zone.name,
        moduleId: zone.moduleId,
        grossVolumeM3: 0,
        usableVolumeM3: 0,
        floorAreaM2: 0,
        minRequiredVolumeM3: minReq.minVolumeM3,
        minRequiredAreaM2: minReq.minAreaM2,
        supportsCrewCount: 0,
        capacityLabel: 'LOST (Module damaged / isolated)',
        availableCount: 0,
        requiredCount: zone.type === 'sleep' ? sleepRequired : null,
        status: 'fail',
        notes: `${mod?.name ?? 'Parent module'} is compromised/isolated — 0 usable capacity.`,
      });
      continue;
    }

    if (zone.type === 'sleep') {
      const berthRes = isUnusable
        ? { validBerths: 0, attemptedBerths: 0, rejectedReason: 'Invalid overlap or boundary violation.' }
        : calculateValidBerthsForZone(zone, mod, design.ruleProfile);
      const effectiveCrewSupported =
        design.activeHazards?.hotBunkingActive && berthRes.validBerths > 0
          ? Math.floor(berthRes.validBerths * 1.75)
          : berthRes.validBerths;
      sleepAvailable += effectiveCrewSupported;
      zoneReports.push({
        zoneId: zone.id,
        type: zone.type,
        name: zone.name,
        moduleId: zone.moduleId,
        grossVolumeM3: Number(grossVol.toFixed(1)),
        usableVolumeM3: Number(usableVol.toFixed(1)),
        floorAreaM2: Number(area.toFixed(1)),
        minRequiredVolumeM3: minReq.minVolumeM3,
        minRequiredAreaM2: minReq.minAreaM2,
        supportsCrewCount: effectiveCrewSupported,
        capacityLabel: design.activeHazards?.hotBunkingActive
          ? `${berthRes.validBerths} berths · hot-bunking (${effectiveCrewSupported} crew)`
          : `${berthRes.validBerths} berths (supports ${berthRes.validBerths} crew)`,
        availableCount: effectiveCrewSupported,
        requiredCount: sleepRequired,
        status: isUnusable || berthRes.validBerths === 0 ? 'fail' : berthRes.rejectedReason ? 'caution' : 'pass',
        notes: design.activeHazards?.hotBunkingActive
          ? `2-shift alternating berth schedule supports ${effectiveCrewSupported} crew across ${berthRes.validBerths} physical berths.`
          : berthRes.rejectedReason ?? `${berthRes.validBerths} crew berths verified. ${minReq.benchmarkLabel}.`,
      });
    } else if (zone.type === 'food') {
      const supportsCrew = isUnusable ? 0 : Math.max(0, Math.floor((area - 1.0) / 0.35));
      const underMin = area + 0.05 < minReq.minAreaM2;
      zoneReports.push({
        zoneId: zone.id,
        type: zone.type,
        name: zone.name,
        moduleId: zone.moduleId,
        grossVolumeM3: Number(grossVol.toFixed(1)),
        usableVolumeM3: Number(usableVol.toFixed(1)),
        floorAreaM2: Number(area.toFixed(1)),
        minRequiredVolumeM3: minReq.minVolumeM3,
        minRequiredAreaM2: minReq.minAreaM2,
        supportsCrewCount: supportsCrew,
        capacityLabel: isUnusable
          ? '0 crew (invalid geometry)'
          : `Supports up to ${supportsCrew} crew`,
        availableCount: supportsCrew,
        requiredCount: crew,
        status: isUnusable ? 'fail' : underMin || supportsCrew < crew ? 'caution' : 'pass',
        notes: `${minReq.benchmarkLabel}. Current floor area ${area.toFixed(1)} m² (${usableVol.toFixed(1)} m³ usable) supports ~${supportsCrew} crew.`,
      });
    } else if (zone.type === 'work') {
      const stations = isUnusable
        ? 0
        : zone.workstations ?? Math.max(1, Math.floor(area / 2.2));
      workAvailable += stations;
      const supportsCrew = stations * 2;
      zoneReports.push({
        zoneId: zone.id,
        type: zone.type,
        name: zone.name,
        moduleId: zone.moduleId,
        grossVolumeM3: Number(grossVol.toFixed(1)),
        usableVolumeM3: Number(usableVol.toFixed(1)),
        floorAreaM2: Number(area.toFixed(1)),
        minRequiredVolumeM3: minReq.minVolumeM3,
        minRequiredAreaM2: minReq.minAreaM2,
        supportsCrewCount: supportsCrew,
        capacityLabel: `${stations} workstations (supports ${supportsCrew} crew)`,
        availableCount: stations,
        requiredCount: workRequired,
        status: isUnusable || stations === 0 ? 'fail' : stations < workRequired ? 'caution' : 'pass',
        notes: `${minReq.benchmarkLabel}. Current ${area.toFixed(1)} m² fits ${stations} stations.`,
      });
    } else if (zone.type === 'exercise') {
      const stations = isUnusable
        ? 0
        : zone.exerciseStations ?? Math.max(0, Math.floor((area + 0.05) / 3.5));
      exerciseAvailable += stations;
      const supportsCrew = stations * 4;
      zoneReports.push({
        zoneId: zone.id,
        type: zone.type,
        name: zone.name,
        moduleId: zone.moduleId,
        grossVolumeM3: Number(grossVol.toFixed(1)),
        usableVolumeM3: Number(usableVol.toFixed(1)),
        floorAreaM2: Number(area.toFixed(1)),
        minRequiredVolumeM3: minReq.minVolumeM3,
        minRequiredAreaM2: minReq.minAreaM2,
        supportsCrewCount: supportsCrew,
        capacityLabel: `${stations} station${stations === 1 ? '' : 's'} (for ${supportsCrew} crew)`,
        availableCount: stations,
        requiredCount: exerciseRequired,
        status: isUnusable || stations === 0 ? 'fail' : stations < exerciseRequired ? 'caution' : 'pass',
        notes: `${minReq.benchmarkLabel}. Current ${area.toFixed(1)} m² covers up to ${supportsCrew} rotating crew.`,
      });
    } else if (zone.type === 'hygiene') {
      const units = isUnusable
        ? 0
        : zone.hygieneUnits ?? Math.max(1, Math.floor(area / 2.2));
      hygieneAvailable += units;
      const supportsCrew = units * 4;
      zoneReports.push({
        zoneId: zone.id,
        type: zone.type,
        name: zone.name,
        moduleId: zone.moduleId,
        grossVolumeM3: Number(grossVol.toFixed(1)),
        usableVolumeM3: Number(usableVol.toFixed(1)),
        floorAreaM2: Number(area.toFixed(1)),
        minRequiredVolumeM3: minReq.minVolumeM3,
        minRequiredAreaM2: minReq.minAreaM2,
        supportsCrewCount: supportsCrew,
        capacityLabel: `${units} unit${units === 1 ? '' : 's'} (for ${supportsCrew} crew)`,
        availableCount: units,
        requiredCount: hygieneRequired,
        status: isUnusable || units === 0 ? 'fail' : units < hygieneRequired ? 'caution' : 'pass',
        notes: `${minReq.benchmarkLabel}.`,
      });
    } else if (zone.type === 'medical') {
      const pos = isUnusable
        ? 0
        : zone.medicalPositions ?? (area >= 3.2 ? 1 : 0);
      medicalAvailable += pos;
      zoneReports.push({
        zoneId: zone.id,
        type: zone.type,
        name: zone.name,
        moduleId: zone.moduleId,
        grossVolumeM3: Number(grossVol.toFixed(1)),
        usableVolumeM3: Number(usableVol.toFixed(1)),
        floorAreaM2: Number(area.toFixed(1)),
        minRequiredVolumeM3: minReq.minVolumeM3,
        minRequiredAreaM2: minReq.minAreaM2,
        supportsCrewCount: pos > 0 ? crew : 0,
        capacityLabel: pos > 0 ? `${pos} treatment bay (supports crew)` : 'Undersized (< 3.2 m²)',
        availableCount: pos,
        requiredCount: medicalRequired,
        status: isUnusable || pos === 0 ? 'fail' : 'pass',
        notes: `${minReq.benchmarkLabel}.`,
      });
    } else if (zone.type === 'storage') {
      const supportsCrewForDuration = isUnusable
        ? 0
        : Math.max(0, Math.floor(usableVol / Math.max(0.4, days * 0.011)));
      const underMin = grossVol + 0.05 < minReq.minVolumeM3;
      zoneReports.push({
        zoneId: zone.id,
        type: zone.type,
        name: zone.name,
        moduleId: zone.moduleId,
        grossVolumeM3: Number(grossVol.toFixed(1)),
        usableVolumeM3: Number(usableVol.toFixed(1)),
        floorAreaM2: Number(area.toFixed(1)),
        minRequiredVolumeM3: minReq.minVolumeM3,
        minRequiredAreaM2: minReq.minAreaM2,
        supportsCrewCount: supportsCrewForDuration,
        capacityLabel: isUnusable
          ? '0 m³ (invalid geometry)'
          : `${usableVol.toFixed(1)} m³ usable (for ${supportsCrewForDuration} crew · ${days}d)`,
        availableCount: Number(usableVol.toFixed(1)),
        requiredCount: Number((minReq.minVolumeM3 * usableFrac).toFixed(1)),
        status: isUnusable ? 'fail' : underMin ? 'caution' : 'pass',
        notes: `${minReq.benchmarkLabel}. Current usable volume ${usableVol.toFixed(1)} m³ covers supplies for ~${supportsCrewForDuration} crew over ${days} days.`,
      });
    } else if (zone.type === 'life_support') {
      if (zone.supportedCrewRating !== undefined && !isUnusable) {
        hasConfiguredLifeSupport = true;
        lifeSupportSum += zone.supportedCrewRating;
      }
      zoneReports.push({
        zoneId: zone.id,
        type: zone.type,
        name: zone.name,
        moduleId: zone.moduleId,
        grossVolumeM3: Number(grossVol.toFixed(1)),
        usableVolumeM3: Number(usableVol.toFixed(1)),
        floorAreaM2: Number(area.toFixed(1)),
        minRequiredVolumeM3: minReq.minVolumeM3,
        minRequiredAreaM2: minReq.minAreaM2,
        supportsCrewCount: zone.supportedCrewRating ?? null,
        capacityLabel:
          zone.supportedCrewRating !== undefined
            ? `${zone.supportedCrewRating} / ${crew} crew rated`
            : 'Not configured',
        availableCount: zone.supportedCrewRating ?? null,
        requiredCount: crew,
        status:
          zone.supportedCrewRating === undefined
            ? 'not_configured'
            : isUnusable || zone.supportedCrewRating < crew
            ? 'caution'
            : 'pass',
        notes:
          zone.supportedCrewRating === undefined
            ? `Configure subsystem crew rating in zone properties. ${minReq.benchmarkLabel}.`
            : `Based on user-configured ECLSS subsystem rating. ${minReq.benchmarkLabel}.`,
      });
    } else {
      const shelterCrew =
        zone.type === 'radiation_shelter' && !isUnusable
          ? Math.floor(area / 0.65)
          : zone.type === 'airlock' && !isUnusable
          ? crew
          : null;
      zoneReports.push({
        zoneId: zone.id,
        type: zone.type,
        name: zone.name,
        moduleId: zone.moduleId,
        grossVolumeM3: Number(grossVol.toFixed(1)),
        usableVolumeM3: Number(usableVol.toFixed(1)),
        floorAreaM2: Number(area.toFixed(1)),
        minRequiredVolumeM3: minReq.minVolumeM3,
        minRequiredAreaM2: minReq.minAreaM2,
        supportsCrewCount: shelterCrew,
        capacityLabel:
          shelterCrew !== null
            ? `${usableVol.toFixed(1)} m³ usable (for ${shelterCrew} crew)`
            : `${usableVol.toFixed(1)} m³ usable`,
        availableCount: shelterCrew,
        requiredCount: zone.type === 'radiation_shelter' ? crew : null,
        status: isUnusable ? 'fail' : area + 0.05 < minReq.minAreaM2 ? 'caution' : 'pass',
        notes: `${minReq.benchmarkLabel}.`,
      });
    }
  }

  return {
    zoneReports,
    sleepAvailable,
    sleepRequired,
    workAvailable,
    workRequired,
    hygieneAvailable,
    hygieneRequired,
    medicalAvailable,
    medicalRequired,
    exerciseAvailable,
    exerciseRequired,
    lifeSupportCrewSupported: hasConfiguredLifeSupport ? lifeSupportSum : null,
  };
}
