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

export interface ZoneMinimumRequirements {
  minAreaM2: number;
  minVolumeM3: number; // minimum USABLE volume (m³) matching report.usableVolumeM3
  minLengthM: number; // minimum long footprint dimension (m)
  minWidthM: number; // minimum short footprint dimension (m)
  minHeightM: number; // minimum vertical headroom (m)
  benchmarkLabel: string;
}

export interface ZoneDimensionAudit {
  valid: boolean;
  areaOk: boolean;
  volumeOk: boolean;
  lengthOk: boolean;
  widthOk: boolean;
  heightOk: boolean;
  effLong: number;
  effShort: number;
  deficits: string[];
  summary: string | null;
}

export function getZoneMinimumRequirements(
  type: ZoneSpec['type'],
  crewSize: number,
  durationDays: number,
  usableFraction = 0.72
): ZoneMinimumRequirements {
  const crew = Math.max(1, crewSize);
  const days = Math.max(7, durationDays);
  const usableFrac = Math.max(0.4, Math.min(0.95, usableFraction));

  switch (type) {
    case 'sleep': {
      // Stacked berths allow ~2 crew per 2.1m^2 footprint with 2.3m height
      const cols = Math.ceil(crew / 2);
      const minAreaM2 = Number(Math.max(2.4, cols * 2.1).toFixed(1));
      const minHeightM = crew > 2 ? 2.3 : 1.9;
      const minWidthM = 1.6;
      const minLengthM = 2.0;
      const minVolumeM3 = Number((minAreaM2 * minHeightM * usableFrac).toFixed(1));
      return {
        minAreaM2,
        minVolumeM3,
        minLengthM,
        minWidthM,
        minHeightM,
        benchmarkLabel: `~2.1 m² / 2-tier berth pair (${minAreaM2} m² · ${minVolumeM3} m³ usable · >=${minLengthM}×${minWidthM}×${minHeightM} m for ${crew} crew)`,
      };
    }
    case 'food': {
      // Shift / turn-by-turn dining: 1.5 m² fixed galley prep + 0.65 m² per simultaneous shift diner
      // For 4-6 crew, 2 crew eat per shift in turns; 7-9 crew => 3 per shift, etc.
      const shiftDiners = Math.min(crew, Math.max(2, Math.ceil(crew / 3)));
      const minAreaM2 = Number((1.5 + shiftDiners * 0.65).toFixed(1));
      const minWidthM = 1.5;
      const minLengthM = 1.8;
      const minHeightM = 2.0;
      const minVolumeM3 = Number((minAreaM2 * minHeightM * usableFrac).toFixed(1));
      return {
        minAreaM2,
        minVolumeM3,
        minLengthM,
        minWidthM,
        minHeightM,
        benchmarkLabel: `1.5 m² galley + ${shiftDiners}-seat turn-by-turn shift dining (${minAreaM2} m² · ${minVolumeM3} m³ usable for ${crew} crew; bulk rations in Storage)`,
      };
    }
    case 'exercise': {
      const units = Math.max(1, Math.ceil(crew / 4));
      const minAreaM2 = Number((units * 3.5).toFixed(1));
      const minWidthM = 1.6;
      const minLengthM = 2.0;
      const minHeightM = 2.2;
      const minVolumeM3 = Number((minAreaM2 * minHeightM * usableFrac).toFixed(1));
      return {
        minAreaM2,
        minVolumeM3,
        minLengthM,
        minWidthM,
        minHeightM,
        benchmarkLabel: `3.5 m² & >=2.2 m ceiling per station (1 per 4 rotating crew = ${minAreaM2} m² · ${minVolumeM3} m³ usable)`,
      };
    }
    case 'hygiene': {
      const units = Math.max(1, Math.ceil(crew / 4));
      const minAreaM2 = Number((units * 2.2).toFixed(1));
      const minWidthM = 1.3;
      const minLengthM = 1.6;
      const minHeightM = 2.0;
      const minVolumeM3 = Number((minAreaM2 * minHeightM * usableFrac).toFixed(1));
      return {
        minAreaM2,
        minVolumeM3,
        minLengthM,
        minWidthM,
        minHeightM,
        benchmarkLabel: `2.2 m² per turn-by-turn sanitation unit (1 per 4 crew = ${minAreaM2} m² · ${minVolumeM3} m³ usable)`,
      };
    }
    case 'work': {
      const stations = Math.max(1, Math.ceil(crew * 0.5));
      const minAreaM2 = Number((stations * 2.2).toFixed(1));
      const minWidthM = 1.5;
      const minLengthM = 1.8;
      const minHeightM = 2.0;
      const minVolumeM3 = Number((minAreaM2 * minHeightM * usableFrac).toFixed(1));
      return {
        minAreaM2,
        minVolumeM3,
        minLengthM,
        minWidthM,
        minHeightM,
        benchmarkLabel: `2.2 m² per workstation (>= half crew = ${minAreaM2} m² · ${minVolumeM3} m³ usable)`,
      };
    }
    case 'medical': {
      const minAreaM2 = 3.2;
      const minWidthM = 1.6;
      const minLengthM = 2.0;
      const minHeightM = 2.0;
      const minVolumeM3 = Number((minAreaM2 * minHeightM * usableFrac).toFixed(1));
      return {
        minAreaM2,
        minVolumeM3,
        minLengthM,
        minWidthM,
        minHeightM,
        benchmarkLabel: `${minAreaM2} m² · ${minVolumeM3} m³ usable (>=${minLengthM}×${minWidthM}×${minHeightM} m) for patient + caregiver clearance`,
      };
    }
    case 'storage': {
      // Food rations (~0.0045 m³/crew-day) + crew consumables & spares (~0.0065 m³/crew-day) = 0.011 m³/crew-day usable
      const usableNeeded = Math.max(2.0, crew * days * 0.011);
      const minVolumeM3 = Number(Math.min(20.0, usableNeeded).toFixed(1));
      const minHeightM = 1.9;
      const minWidthM = 1.2;
      const minLengthM = 1.5;
      const minAreaM2 = Number(Math.max(1.8, minVolumeM3 / (2.35 * usableFrac)).toFixed(1));
      const foodPortion = Number((minVolumeM3 * (0.0045 / 0.011)).toFixed(1));
      const supplyPortion = Number((minVolumeM3 - foodPortion).toFixed(1));
      return {
        minAreaM2,
        minVolumeM3,
        minLengthM,
        minWidthM,
        minHeightM,
        benchmarkLabel: `Food rations (~${foodPortion} m³) + supplies/spares (~${supplyPortion} m³) = ${minVolumeM3} m³ usable (${minAreaM2} m² floor for ${crew} crew · ${days}d)`,
      };
    }
    case 'life_support': {
      const minAreaM2 = Number((1.6 + crew * 0.18).toFixed(1));
      const minWidthM = 1.1;
      const minLengthM = 1.4;
      const minHeightM = 2.0;
      const minVolumeM3 = Number((minAreaM2 * minHeightM * usableFrac).toFixed(1));
      return {
        minAreaM2,
        minVolumeM3,
        minLengthM,
        minWidthM,
        minHeightM,
        benchmarkLabel: `ECLSS hardware bay (${minAreaM2} m² · ${minVolumeM3} m³ usable for ${crew} crew)`,
      };
    }
    case 'power': {
      const minAreaM2 = Number((1.4 + crew * 0.14).toFixed(1));
      const minWidthM = 1.0;
      const minLengthM = 1.2;
      const minHeightM = 1.9;
      const minVolumeM3 = Number((minAreaM2 * minHeightM * usableFrac).toFixed(1));
      return {
        minAreaM2,
        minVolumeM3,
        minLengthM,
        minWidthM,
        minHeightM,
        benchmarkLabel: `Power bus & batteries (${minAreaM2} m² · ${minVolumeM3} m³ usable)`,
      };
    }
    case 'airlock': {
      const minAreaM2 = 3.2;
      const minWidthM = 1.5;
      const minLengthM = 1.8;
      const minHeightM = 2.1;
      const minVolumeM3 = Number((minAreaM2 * minHeightM * usableFrac).toFixed(1));
      return {
        minAreaM2,
        minVolumeM3,
        minLengthM,
        minWidthM,
        minHeightM,
        benchmarkLabel: `${minAreaM2} m² · ${minVolumeM3} m³ usable (>=${minLengthM}×${minWidthM}×${minHeightM} m) suitport & dust lock`,
      };
    }
    case 'radiation_shelter': {
      // Simultaneous crew refuge: >=1.1 m²/crew floor area, >=1.95 m headroom, >=1.65 m short side (for >=4 crew)
      const minAreaM2 = Number(Math.max(2.8, crew * 1.1).toFixed(1));
      const minWidthM = crew >= 4 ? 1.65 : 1.45;
      const minLengthM = crew >= 5 ? 2.8 : 2.0;
      const minHeightM = 1.95;
      const minVolumeM3 = Number((minAreaM2 * 2.0 * usableFrac).toFixed(1));
      return {
        minAreaM2,
        minVolumeM3,
        minLengthM,
        minWidthM,
        minHeightM,
        benchmarkLabel: `>=1.1 m²/crew simultaneous storm refuge (${minAreaM2} m² · ${minVolumeM3} m³ usable · >=${minLengthM}×${minWidthM}×${minHeightM} m for ${crew} crew)`,
      };
    }
  }
}

export function auditZoneDimensions(
  zone: Pick<ZoneSpec, 'length' | 'width' | 'height'>,
  minReq: ZoneMinimumRequirements,
  usableFraction = 0.72
): ZoneDimensionAudit {
  const area = zone.length * zone.width;
  const usableVol = area * zone.height * usableFraction;
  const effLong = Math.max(zone.length, zone.width);
  const effShort = Math.min(zone.length, zone.width);

  const areaOk = area + 0.05 >= minReq.minAreaM2;
  const volumeOk = usableVol + 0.05 >= minReq.minVolumeM3;
  const lengthOk = effLong + 0.03 >= minReq.minLengthM;
  const widthOk = effShort + 0.03 >= minReq.minWidthM;
  const heightOk = zone.height + 0.03 >= minReq.minHeightM;

  const deficits: string[] = [];
  if (!areaOk) {
    deficits.push(`floor area ${area.toFixed(1)} < ${minReq.minAreaM2} m²`);
  }
  if (!volumeOk) {
    deficits.push(`usable volume ${usableVol.toFixed(1)} < ${minReq.minVolumeM3} m³`);
  }
  if (!lengthOk) {
    deficits.push(`length ${effLong.toFixed(2)} < ${Number(minReq.minLengthM.toFixed(2))} m`);
  }
  if (!widthOk) {
    deficits.push(`width ${effShort.toFixed(2)} < ${Number(minReq.minWidthM.toFixed(2))} m`);
  }
  if (!heightOk) {
    deficits.push(`height ${zone.height.toFixed(2)} < ${Number(minReq.minHeightM.toFixed(2))} m`);
  }

  return {
    valid: deficits.length === 0,
    areaOk,
    volumeOk,
    lengthOk,
    widthOk,
    heightOk,
    effLong,
    effShort,
    deficits,
    summary: deficits.length > 0 ? `Too small: ${deficits.join(', ')}.` : null,
  };
}

/**
 * Computes how many crew can safely occupy a Radiation Storm Shelter simultaneously,
 * factoring floor area (1.1 m²/crew), usable volume (~1.58 m³/crew), length, width, and height.
 */
export function evaluateRadiationShelterCrewCapacity(
  zone: Pick<ZoneSpec, 'length' | 'width' | 'height'>,
  usableFraction = 0.72,
  isUnusable = false,
  targetCrew = 6
): number {
  if (isUnusable) return 0;
  const area = zone.length * zone.width;
  const usableVol = area * zone.height * usableFraction;
  const effLong = Math.max(zone.length, zone.width);
  const effShort = Math.min(zone.length, zone.width);

  if (zone.height < 1.65 || effShort < 1.2 || effLong < 1.6) {
    return 0;
  }

  const areaCrew = Math.floor((area + 0.02) / 1.1);
  // 1.1 m² * 2.0 m headroom * usableFraction = ~1.584 m³ usable per sheltered person
  const volPerCrewUsable = 1.1 * 2.0 * usableFraction;
  const volCrew = Math.floor((usableVol + 0.02) / volPerCrewUsable);

  const heightFactor = zone.height >= 1.95 ? 1.0 : Math.max(0.45, (zone.height - 1.35) / 0.6);
  const reqShort = targetCrew >= 4 ? 1.65 : 1.45;
  const widthFactor = effShort >= reqShort ? 1.0 : Math.max(0.55, effShort / reqShort);
  const lengthFactor = effLong >= 2.0 ? 1.0 : Math.max(0.55, effLong / 2.0);

  return Math.max(0, Math.floor(Math.min(areaCrew, volCrew) * heightFactor * widthFactor * lengthFactor));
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
    const minReq = getZoneMinimumRequirements(zone.type, crew, days, usableFrac);
    const dimAudit = modDestroyedOrIsolated
      ? null
      : auditZoneDimensions(zone, minReq, usableFrac);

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
        minRequiredLengthM: minReq.minLengthM,
        minRequiredWidthM: minReq.minWidthM,
        minRequiredHeightM: minReq.minHeightM,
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
        minRequiredLengthM: minReq.minLengthM,
        minRequiredWidthM: minReq.minWidthM,
        minRequiredHeightM: minReq.minHeightM,
        dimensionNote: dimAudit?.summary ?? undefined,
        supportsCrewCount: effectiveCrewSupported,
        capacityLabel: design.activeHazards?.hotBunkingActive
          ? `${berthRes.validBerths} berths · hot-bunking (${effectiveCrewSupported} crew)`
          : `${berthRes.validBerths} berths (supports ${berthRes.validBerths} crew)`,
        availableCount: effectiveCrewSupported,
        requiredCount: sleepRequired,
        status:
          isUnusable || berthRes.validBerths === 0
            ? 'fail'
            : berthRes.rejectedReason || !dimAudit?.valid
            ? 'caution'
            : 'pass',
        notes: design.activeHazards?.hotBunkingActive
          ? `2-shift alternating berth schedule supports ${effectiveCrewSupported} crew across ${berthRes.validBerths} physical berths.`
          : berthRes.rejectedReason ?? `${berthRes.validBerths} crew berths verified. ${minReq.benchmarkLabel}.`,
      });
    } else if (zone.type === 'food') {
      // Turn-by-turn shift dining: each simultaneous dining seat serves up to 3 crew rotating shifts
      const dimBlocked =
        isUnusable ||
        (dimAudit !== null &&
          (dimAudit.effShort < 1.35 || dimAudit.effLong < 1.6 || zone.height < 1.8));
      const effectiveAreaForVol = usableVol / (minReq.minHeightM * usableFrac);
      const effectiveArea = Math.min(area, effectiveAreaForVol);
      const shiftSeats = dimBlocked
        ? 0
        : Math.max(0, Math.floor((effectiveArea - 1.5 + 0.05) / 0.65));
      const supportsCrew = dimBlocked
        ? 0
        : shiftSeats > 0
        ? shiftSeats * 3
        : effectiveArea >= 1.5
        ? 1
        : 0;
      const hasDeficit = !dimAudit?.valid || supportsCrew < crew;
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
        minRequiredLengthM: minReq.minLengthM,
        minRequiredWidthM: minReq.minWidthM,
        minRequiredHeightM: minReq.minHeightM,
        dimensionNote: dimAudit?.summary ?? undefined,
        supportsCrewCount: supportsCrew,
        capacityLabel: isUnusable
          ? '0 crew (invalid geometry)'
          : dimBlocked
          ? `0 crew (${dimAudit?.summary ?? 'dimensions too tight'})`
          : `${shiftSeats} shift seat${shiftSeats === 1 ? '' : 's'} (serves ${supportsCrew} crew in turns)`,
        availableCount: supportsCrew,
        requiredCount: crew,
        status: isUnusable || dimBlocked ? 'fail' : hasDeficit ? 'caution' : 'pass',
        notes: `${minReq.benchmarkLabel}. Current ${zone.length.toFixed(1)}×${zone.width.toFixed(1)}×${zone.height.toFixed(1)} m (${area.toFixed(1)} m² · ${usableVol.toFixed(1)} m³ usable) seats ${shiftSeats} per shift (~${supportsCrew} crew turn-by-turn).`,
      });
    } else if (zone.type === 'work') {
      const dimOk =
        !isUnusable &&
        dimAudit !== null &&
        dimAudit.effShort >= 1.35 &&
        dimAudit.effLong >= 1.6 &&
        zone.height >= 1.85;
      const stations = !dimOk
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
        minRequiredLengthM: minReq.minLengthM,
        minRequiredWidthM: minReq.minWidthM,
        minRequiredHeightM: minReq.minHeightM,
        dimensionNote: dimAudit?.summary ?? undefined,
        supportsCrewCount: supportsCrew,
        capacityLabel: `${stations} workstations (supports ${supportsCrew} crew)`,
        availableCount: stations,
        requiredCount: workRequired,
        status:
          isUnusable || stations === 0
            ? 'fail'
            : stations < workRequired || !dimAudit?.valid
            ? 'caution'
            : 'pass',
        notes: `${minReq.benchmarkLabel}. Current ${area.toFixed(1)} m² (${usableVol.toFixed(1)} m³ usable) fits ${stations} stations.`,
      });
    } else if (zone.type === 'exercise') {
      const dimOk =
        !isUnusable &&
        dimAudit !== null &&
        dimAudit.effShort >= 1.45 &&
        dimAudit.effLong >= 1.8 &&
        zone.height >= 2.05;
      const stations = !dimOk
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
        minRequiredLengthM: minReq.minLengthM,
        minRequiredWidthM: minReq.minWidthM,
        minRequiredHeightM: minReq.minHeightM,
        dimensionNote: dimAudit?.summary ?? undefined,
        supportsCrewCount: supportsCrew,
        capacityLabel: `${stations} station${stations === 1 ? '' : 's'} (for ${supportsCrew} crew)`,
        availableCount: stations,
        requiredCount: exerciseRequired,
        status:
          isUnusable || stations === 0
            ? 'fail'
            : stations < exerciseRequired || !dimAudit?.valid
            ? 'caution'
            : 'pass',
        notes: `${minReq.benchmarkLabel}. Current ${area.toFixed(1)} m² (${usableVol.toFixed(1)} m³ usable) covers up to ${supportsCrew} rotating crew.`,
      });
    } else if (zone.type === 'hygiene') {
      const dimOk =
        !isUnusable &&
        dimAudit !== null &&
        dimAudit.effShort >= 1.2 &&
        dimAudit.effLong >= 1.4 &&
        zone.height >= 1.9;
      const units = !dimOk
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
        minRequiredLengthM: minReq.minLengthM,
        minRequiredWidthM: minReq.minWidthM,
        minRequiredHeightM: minReq.minHeightM,
        dimensionNote: dimAudit?.summary ?? undefined,
        supportsCrewCount: supportsCrew,
        capacityLabel: `${units} unit${units === 1 ? '' : 's'} (for ${supportsCrew} crew)`,
        availableCount: units,
        requiredCount: hygieneRequired,
        status:
          isUnusable || units === 0
            ? 'fail'
            : units < hygieneRequired || !dimAudit?.valid
            ? 'caution'
            : 'pass',
        notes: `${minReq.benchmarkLabel}.`,
      });
    } else if (zone.type === 'medical') {
      const dimOk =
        !isUnusable &&
        dimAudit !== null &&
        dimAudit.effShort >= 1.5 &&
        dimAudit.effLong >= 1.9 &&
        zone.height >= 1.95;
      const pos = !dimOk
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
        minRequiredLengthM: minReq.minLengthM,
        minRequiredWidthM: minReq.minWidthM,
        minRequiredHeightM: minReq.minHeightM,
        dimensionNote: dimAudit?.summary ?? undefined,
        supportsCrewCount: pos > 0 ? crew : 0,
        capacityLabel: pos > 0 ? `${pos} treatment bay (supports crew)` : 'Undersized (< 3.2 m² or dimensions too tight)',
        availableCount: pos,
        requiredCount: medicalRequired,
        status: isUnusable || pos === 0 ? 'fail' : !dimAudit?.valid ? 'caution' : 'pass',
        notes: `${minReq.benchmarkLabel}.`,
      });
    } else if (zone.type === 'storage') {
      const dimBlocked =
        isUnusable ||
        (dimAudit !== null &&
          (dimAudit.effShort < 1.1 || dimAudit.effLong < 1.35 || zone.height < 1.7));
      const supportsCrewForDuration = dimBlocked
        ? 0
        : Math.max(0, Math.floor(usableVol / Math.max(0.4, days * 0.011)));
      const hasDeficit = !dimAudit?.valid;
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
        minRequiredLengthM: minReq.minLengthM,
        minRequiredWidthM: minReq.minWidthM,
        minRequiredHeightM: minReq.minHeightM,
        dimensionNote: dimAudit?.summary ?? undefined,
        supportsCrewCount: supportsCrewForDuration,
        capacityLabel: isUnusable
          ? '0 m³ (invalid geometry)'
          : `${usableVol.toFixed(1)} m³ usable (rations + gear for ${supportsCrewForDuration} crew · ${days}d)`,
        availableCount: Number(usableVol.toFixed(1)),
        requiredCount: minReq.minVolumeM3,
        status: isUnusable || dimBlocked ? 'fail' : hasDeficit ? 'caution' : 'pass',
        notes: `${minReq.benchmarkLabel}. Current usable volume ${usableVol.toFixed(1)} m³ covers dry food rations & supplies for ~${supportsCrewForDuration} crew over ${days} days.`,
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
        minRequiredLengthM: minReq.minLengthM,
        minRequiredWidthM: minReq.minWidthM,
        minRequiredHeightM: minReq.minHeightM,
        dimensionNote: dimAudit?.summary ?? undefined,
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
            : isUnusable || zone.supportedCrewRating < crew || !dimAudit?.valid
            ? 'caution'
            : 'pass',
        notes:
          zone.supportedCrewRating === undefined
            ? `Configure subsystem crew rating in zone properties. ${minReq.benchmarkLabel}.`
            : `Based on user-configured ECLSS subsystem rating. ${minReq.benchmarkLabel}.`,
      });
    } else {
      const shelterCrew =
        zone.type === 'radiation_shelter'
          ? evaluateRadiationShelterCrewCapacity(zone, usableFrac, isUnusable, crew)
          : zone.type === 'airlock' && !isUnusable
          ? crew
          : null;
      const hasDeficit =
        !dimAudit?.valid ||
        (zone.type === 'radiation_shelter' && (shelterCrew ?? 0) < crew);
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
        minRequiredLengthM: minReq.minLengthM,
        minRequiredWidthM: minReq.minWidthM,
        minRequiredHeightM: minReq.minHeightM,
        dimensionNote: dimAudit?.summary ?? undefined,
        supportsCrewCount: shelterCrew,
        capacityLabel:
          shelterCrew !== null
            ? `${usableVol.toFixed(1)} m³ usable (for ${shelterCrew} crew)`
            : `${usableVol.toFixed(1)} m³ usable`,
        availableCount: shelterCrew,
        requiredCount: zone.type === 'radiation_shelter' ? crew : null,
        status:
          isUnusable || (zone.type === 'radiation_shelter' && (shelterCrew ?? 0) === 0)
            ? 'fail'
            : hasDeficit
            ? 'caution'
            : 'pass',
        notes:
          zone.type === 'radiation_shelter'
            ? `${minReq.benchmarkLabel}. Current ${zone.length.toFixed(1)}×${zone.width.toFixed(1)}×${zone.height.toFixed(1)} m (${area.toFixed(1)} m² · ${usableVol.toFixed(1)} m³ usable) safely shelters ${shelterCrew} of ${crew} crew.`
            : `${minReq.benchmarkLabel}.`,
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
