import {
  HabitatModule,
  MissionParameters,
  RuleProfile,
  Zone,
  ZoneCapacityReport,
} from '../types/habitat';
import { getEffectiveFootprint } from './geometryEngine';

export interface SleepBerthGridResult {
  berths: number;
  perLevel: number;
  levels: 1 | 2;
  cols: number;
  rows: number;
  orientation: 'longitudinalX' | 'transverseAlcoveX' | 'transverseAlcoveZ';
  cellW: number;
  cellD: number;
}

export function computeSleepBerthGrid(
  zone: Zone,
  modHeight: number,
  allowStacking: boolean,
  rules: RuleProfile
): SleepBerthGridResult {
  const { effLen, effWid } = getEffectiveFootprint(zone);
  const berthLen = rules.thresholds.berthLengthM;
  const berthWid = rules.thresholds.berthWidthM;
  const accessGap = 0.55;

  const candidates: Array<{
    orientation: SleepBerthGridResult['orientation'];
    cols: number;
    rows: number;
    cellW: number;
    cellD: number;
  }> = [];

  // 1. Longitudinal along X
  {
    const cols = Math.max(0, Math.floor((effLen + 0.05) / berthLen));
    const cellD = berthWid + accessGap * 0.5;
    const rows = Math.max(0, Math.floor((effWid + 0.05) / cellD));
    candidates.push({
      orientation: 'longitudinalX',
      cols,
      rows,
      cellW: berthLen,
      cellD,
    });
  }

  // 2. Transverse alcove along X
  {
    const alcovePitch = Math.max(1.2, berthWid + accessGap * 0.6);
    const alcoveDepth = Math.min(berthLen, 1.8);
    const cols = Math.max(0, Math.floor((effLen + 0.05) / alcovePitch));
    const rows = Math.max(0, Math.floor((effWid + 0.05) / alcoveDepth));
    candidates.push({
      orientation: 'transverseAlcoveX',
      cols,
      rows,
      cellW: alcovePitch,
      cellD: alcoveDepth,
    });
  }

  // 3. Transverse alcove along Z
  {
    const alcovePitch = Math.max(1.2, berthWid + accessGap * 0.6);
    const alcoveDepth = Math.min(berthLen, 1.8);
    const cols = Math.max(0, Math.floor((effLen + 0.05) / alcoveDepth));
    const rows = Math.max(0, Math.floor((effWid + 0.05) / alcovePitch));
    candidates.push({
      orientation: 'transverseAlcoveZ',
      cols,
      rows,
      cellW: alcoveDepth,
      cellD: alcovePitch,
    });
  }

  let best = candidates[0];
  let bestPerLevel = best.cols * best.rows;

  for (let i = 1; i < candidates.length; i++) {
    const count = candidates[i].cols * candidates[i].rows;
    if (count > bestPerLevel) {
      best = candidates[i];
      bestPerLevel = count;
    }
  }

  // Fallback for compact single berth if footprint meets minimum berth bounds
  if (
    bestPerLevel === 0 &&
    Math.max(effLen, effWid) >= 1.75 &&
    Math.min(effLen, effWid) >= 0.85
  ) {
    best = {
      orientation: effLen >= effWid ? 'longitudinalX' : 'transverseAlcoveZ',
      cols: 1,
      rows: 1,
      cellW: effLen,
      cellD: effWid,
    };
    bestPerLevel = 1;
  }

  const canStack =
    allowStacking &&
    (zone.stackedLevels ?? 2) === 2 &&
    zone.height >= rules.thresholds.berthStackMinHeightM &&
    modHeight >= rules.thresholds.berthStackMinHeightM;
  const levels: 1 | 2 = canStack ? 2 : 1;

  return {
    berths: bestPerLevel * levels,
    perLevel: bestPerLevel,
    levels,
    cols: best.cols,
    rows: best.rows,
    orientation: best.orientation,
    cellW: best.cellW,
    cellD: best.cellD,
  };
}

export function evaluateZoneCapacity(
  zone: Zone,
  mod: HabitatModule,
  mission: MissionParameters,
  rules: RuleProfile
): ZoneCapacityReport {
  const { effLen, effWid } = getEffectiveFootprint(zone);
  const area = Number((effLen * effWid).toFixed(2));
  const volume = Number((area * zone.height).toFixed(2));
  const crew = mission.crewSize;
  const days = mission.durationDays;

  switch (zone.type) {
    case 'sleep': {
      const grid = computeSleepBerthGrid(zone, mod.height, true, rules);
      const minArea = Number((rules.thresholds.berthLengthM * rules.thresholds.berthWidthM).toFixed(2));
      return {
        zoneId: zone.id,
        zoneType: zone.type,
        label: zone.label,
        areaM2: area,
        volumeM3: volume,
        minAreaM2: minArea,
        meetsMinimum: grid.berths > 0 && area >= minArea,
        supportedCrew: grid.berths,
        requiredCrew: crew,
        berthDetails: grid,
        stationCount: grid.berths,
        summaryText: `${grid.berths} ${grid.levels === 2 ? 'stacked ' : ''}berths (${grid.perLevel}/level)`,
      };
    }
    case 'food': {
      const minArea = Number((1.4 + crew * 0.35).toFixed(2));
      const supportsCrew = Math.max(0, Math.floor((area - 1.0) / 0.35));
      return {
        zoneId: zone.id,
        zoneType: zone.type,
        label: zone.label,
        areaM2: area,
        volumeM3: volume,
        minAreaM2: minArea,
        meetsMinimum: area >= minArea,
        supportedCrew: supportsCrew,
        requiredCrew: crew,
        summaryText: `Supports ${supportsCrew}/${crew} crew dining`,
      };
    }
    case 'work': {
      const req = Math.ceil(crew * 0.5);
      const minArea = Number((req * 2.2).toFixed(2));
      const stations = zone.workstations ?? Math.max(1, Math.floor(area / 2.2));
      return {
        zoneId: zone.id,
        zoneType: zone.type,
        label: zone.label,
        areaM2: area,
        volumeM3: volume,
        minAreaM2: minArea,
        meetsMinimum: area >= minArea && stations >= req,
        supportedCrew: stations * 2,
        requiredCrew: crew,
        stationCount: stations,
        summaryText: `${stations}/${req} command workstations`,
      };
    }
    case 'exercise': {
      const req = Math.ceil(crew / 4);
      const minArea = Number((req * 3.5).toFixed(2));
      const stations = zone.exerciseStations ?? Math.floor((area + 0.05) / 3.5);
      return {
        zoneId: zone.id,
        zoneType: zone.type,
        label: zone.label,
        areaM2: area,
        volumeM3: volume,
        minAreaM2: minArea,
        meetsMinimum: area >= minArea && stations >= req,
        supportedCrew: stations * 4,
        requiredCrew: crew,
        stationCount: stations,
        summaryText: `${stations}/${req} resistive conditioning bays`,
      };
    }
    case 'hygiene': {
      const req = Math.ceil(crew / 4);
      const minArea = Number((req * 2.2).toFixed(2));
      const units = zone.hygieneUnits ?? Math.max(1, Math.floor(area / 2.2));
      return {
        zoneId: zone.id,
        zoneType: zone.type,
        label: zone.label,
        areaM2: area,
        volumeM3: volume,
        minAreaM2: minArea,
        meetsMinimum: area >= minArea && units >= req,
        supportedCrew: units * 4,
        requiredCrew: crew,
        stationCount: units,
        summaryText: `${units}/${req} enclosed hygiene stalls`,
      };
    }
    case 'medical': {
      const minArea = 3.2;
      const minVol = 6.8;
      const positions = zone.medicalPositions ?? (area >= 3.2 ? 1 : 0);
      return {
        zoneId: zone.id,
        zoneType: zone.type,
        label: zone.label,
        areaM2: area,
        volumeM3: volume,
        minAreaM2: minArea,
        meetsMinimum: area >= minArea && volume >= minVol && positions >= 1,
        supportedCrew: positions > 0 ? crew : 0,
        requiredCrew: crew,
        stationCount: positions,
        summaryText: `${positions} medical treatment bay (${volume.toFixed(1)} m³)`,
      };
    }
    case 'storage': {
      const usableReq = Math.max(2.0, crew * days * 0.011);
      const minVol = Math.min(28, usableReq / 0.72);
      const minArea = Number(Math.max(1.5, minVol / 2.1).toFixed(2));
      const supportedDays = Math.floor((volume * 0.72) / Math.max(0.01, crew * 0.011));
      return {
        zoneId: zone.id,
        zoneType: zone.type,
        label: zone.label,
        areaM2: area,
        volumeM3: volume,
        minAreaM2: minArea,
        meetsMinimum: area >= minArea,
        supportedCrew: area >= minArea ? crew : Math.max(1, Math.floor((area / minArea) * crew)),
        requiredCrew: crew,
        summaryText: `~${supportedDays}d dry stowage (${volume.toFixed(1)} m³)`,
      };
    }
    case 'life_support': {
      const minArea = Number((1.6 + crew * 0.18).toFixed(2));
      const rating = zone.supportedCrewRating ?? Math.floor((area - 1.2) / 0.18);
      return {
        zoneId: zone.id,
        zoneType: zone.type,
        label: zone.label,
        areaM2: area,
        volumeM3: volume,
        minAreaM2: minArea,
        meetsMinimum: area >= minArea,
        supportedCrew: Math.max(0, rating),
        requiredCrew: crew,
        summaryText: `ECLSS loop rated for ${Math.max(0, rating)}/${crew} crew`,
      };
    }
    case 'power': {
      const minArea = Number((1.4 + crew * 0.14).toFixed(2));
      const rating = zone.supportedCrewRating ?? Math.floor((area - 1.0) / 0.14);
      return {
        zoneId: zone.id,
        zoneType: zone.type,
        label: zone.label,
        areaM2: area,
        volumeM3: volume,
        minAreaM2: minArea,
        meetsMinimum: area >= minArea,
        supportedCrew: Math.max(0, rating),
        requiredCrew: crew,
        summaryText: `Power bus rated for ${Math.max(0, rating)}/${crew} crew`,
      };
    }
    case 'airlock': {
      const minArea = 3.2;
      const minVol = 7.0;
      return {
        zoneId: zone.id,
        zoneType: zone.type,
        label: zone.label,
        areaM2: area,
        volumeM3: volume,
        minAreaM2: minArea,
        meetsMinimum: area >= minArea && volume >= minVol,
        supportedCrew: area >= minArea && volume >= minVol ? crew : 0,
        requiredCrew: crew,
        summaryText: `EVA lock (${area.toFixed(1)} m², ${volume.toFixed(1)} m³)`,
      };
    }
    case 'radiation_shelter': {
      const minArea = Number(Math.max(2.8, crew * 0.65).toFixed(2));
      const capacity = Math.floor(area / 0.65);
      return {
        zoneId: zone.id,
        zoneType: zone.type,
        label: zone.label,
        areaM2: area,
        volumeM3: volume,
        minAreaM2: minArea,
        meetsMinimum: area >= minArea,
        supportedCrew: capacity,
        requiredCrew: crew,
        summaryText: `Storm shelter capacity ${capacity}/${crew} crew`,
      };
    }
  }
}
