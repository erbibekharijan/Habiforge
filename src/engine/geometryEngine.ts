import {
  HabitatDesign,
  HatchSpec,
  ModuleSpec,
  ZoneSpec,
} from '@/src/types/habitat';

export interface BoxBounds2D {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface BoxBounds3D extends BoxBounds2D {
  minY: number;
  maxY: number;
}

export function getEffectiveDimensions(zone: ZoneSpec): {
  effLength: number;
  effWidth: number;
  effHeight: number;
} {
  const rotated = zone.rotationDeg === 90 || zone.rotationDeg === 270;
  return {
    effLength: rotated ? zone.width : zone.length,
    effWidth: rotated ? zone.length : zone.width,
    effHeight: zone.height,
  };
}

/**
 * Determines the inward/aisle-facing orientation (0=+Z, 90=+X, 180=-Z, 270=-X)
 * so compartments backed against a hull wall always open toward the central walkway,
 * while still honoring explicit manual zone.rotationDeg offsets.
 */
export function computeSmartCompartmentFacingDeg(
  zone: ZoneSpec,
  mod?: ModuleSpec
): 0 | 90 | 180 | 270 {
  if (!mod) return zone.rotationDeg;
  const { effLength, effWidth } = getEffectiveDimensions(zone);
  const env = getModuleUsableEnvelope(mod);

  const gapNorth = env.halfWidth + (zone.z - effWidth / 2);
  const gapSouth = env.halfWidth - (zone.z + effWidth / 2);
  const gapWest = env.halfLength + (zone.x - effLength / 2);
  const gapEast = env.halfLength - (zone.x + effLength / 2);

  let baseFacing: 0 | 90 | 180 | 270 = 0;
  // Near-center rooms default to facing +Z (front cutaway); otherwise face away from nearest wall
  const minGap = Math.min(gapNorth, gapSouth, gapWest, gapEast);
  if (Math.abs(zone.x) > 0.25 || Math.abs(zone.z) > 0.25) {
    if (gapSouth === minGap && gapSouth < gapNorth - 0.15) {
      baseFacing = 180;
    } else if (gapNorth === minGap && gapNorth < gapSouth - 0.15) {
      baseFacing = 0;
    } else if (gapWest === minGap && gapWest < gapEast - 0.15) {
      baseFacing = 90;
    } else if (gapEast === minGap && gapEast < gapWest - 0.15) {
      baseFacing = 270;
    }
  }

  return (((baseFacing + zone.rotationDeg) % 360) as 0 | 90 | 180 | 270);
}

export function getZoneLocalBounds3D(zone: ZoneSpec): BoxBounds3D {
  const { effLength, effWidth, effHeight } = getEffectiveDimensions(zone);
  return {
    minX: zone.x - effLength / 2,
    maxX: zone.x + effLength / 2,
    minZ: zone.z - effWidth / 2,
    maxZ: zone.z + effWidth / 2,
    minY: zone.y,
    maxY: zone.y + effHeight,
  };
}

export function getZoneWorldBounds3D(zone: ZoneSpec, mod: ModuleSpec): BoxBounds3D {
  const local = getZoneLocalBounds3D(zone);
  return {
    minX: mod.x + local.minX,
    maxX: mod.x + local.maxX,
    minZ: mod.z + local.minZ,
    maxZ: mod.z + local.maxZ,
    minY: mod.y + local.minY,
    maxY: mod.y + local.maxY,
  };
}

export function computeModuleGrossVolumeM3(mod: ModuleSpec): number {
  if (mod.length <= 0 || mod.width <= 0 || mod.height <= 0) return 0;
  switch (mod.shape) {
    case 'cylindrical': {
      const r = Math.min(mod.width, mod.height) / 2;
      return Math.PI * r * r * mod.length;
    }
    case 'spherical': {
      const r = Math.min(mod.length, mod.width, mod.height) / 2;
      return (4 / 3) * Math.PI * r * r * r;
    }
    case 'rectangular':
    case 'square':
    default:
      return mod.length * mod.width * mod.height;
  }
}

export function computeZoneGrossVolumeM3(zone: ZoneSpec): number {
  if (zone.length <= 0 || zone.width <= 0 || zone.height <= 0) return 0;
  return zone.length * zone.width * zone.height;
}

/**
 * Returns usable floor half-width (Z) and usable ceiling height (Y from deck=0)
 * for a given module shape. Cylinders and spheres have curved walls, so usable
 * floor width is narrower than outer diameter.
 */
export function getModuleUsableEnvelope(mod: ModuleSpec): {
  halfLength: number;
  halfWidth: number;
  maxHeight: number;
  deckOffsetFromCenterY: number;
} {
  if (mod.shape === 'cylindrical') {
    const r = Math.min(mod.width, mod.height) / 2;
    const deckOffsetFromCenterY = -r * 0.35; // lower utility bay below deck
    const usableHalfWidth = Math.sqrt(Math.max(0, r * r - deckOffsetFromCenterY * deckOffsetFromCenterY));
    const maxHeight = r - deckOffsetFromCenterY;
    return {
      halfLength: mod.length / 2,
      halfWidth: Number(usableHalfWidth.toFixed(2)),
      maxHeight: Number(maxHeight.toFixed(2)),
      deckOffsetFromCenterY,
    };
  }
  if (mod.shape === 'spherical') {
    const r = Math.min(mod.length, mod.width, mod.height) / 2;
    const deckOffsetFromCenterY = -r * 0.3;
    const usableRadiusAtDeck = Math.sqrt(Math.max(0, r * r - deckOffsetFromCenterY * deckOffsetFromCenterY));
    return {
      halfLength: Number(usableRadiusAtDeck.toFixed(2)),
      halfWidth: Number(usableRadiusAtDeck.toFixed(2)),
      maxHeight: Number((r - deckOffsetFromCenterY).toFixed(2)),
      deckOffsetFromCenterY,
    };
  }
  return {
    halfLength: mod.length / 2,
    halfWidth: mod.width / 2,
    maxHeight: mod.height,
    deckOffsetFromCenterY: -mod.height / 2,
  };
}

export function isZoneInsideModule(
  zone: ZoneSpec,
  mod: ModuleSpec
): { valid: boolean; reason?: string } {
  if (zone.length <= 0 || zone.width <= 0 || zone.height <= 0) {
    return { valid: false, reason: 'Zone dimensions must be positive.' };
  }
  const b = getZoneLocalBounds3D(zone);
  const env = getModuleUsableEnvelope(mod);
  const eps = 0.04;

  if (b.minX < -env.halfLength - eps || b.maxX > env.halfLength + eps) {
    return {
      valid: false,
      reason: `Exceeds ${mod.name} X-length boundary (±${env.halfLength.toFixed(1)} m).`,
    };
  }
  if (b.minZ < -env.halfWidth - eps || b.maxZ > env.halfWidth + eps) {
    return {
      valid: false,
      reason: `Exceeds ${mod.name} Z-width boundary (±${env.halfWidth.toFixed(1)} m).`,
    };
  }
  if (b.minY < -eps || b.maxY > env.maxHeight + eps) {
    return {
      valid: false,
      reason: `Exceeds ${mod.name} vertical envelope (0–${env.maxHeight.toFixed(1)} m).`,
    };
  }

  // Spherical radial envelope check at zone corners
  if (mod.shape === 'spherical') {
    const r = Math.min(mod.length, mod.width, mod.height) / 2;
    const yMid = env.deckOffsetFromCenterY + (b.minY + b.maxY) * 0.5;
    const maxAllowedR = Math.sqrt(Math.max(0.2, r * r - yMid * yMid)) + 0.12;
    const corners = [
      [b.minX, b.minZ],
      [b.maxX, b.minZ],
      [b.minX, b.maxZ],
      [b.maxX, b.maxZ],
    ];
    for (const [cx, cz] of corners) {
      if (Math.hypot(cx, cz) > maxAllowedR) {
        return {
          valid: false,
          reason: `Corner (${cx.toFixed(1)}, ${cz.toFixed(1)}) extends outside spherical hull radius.`,
        };
      }
    }
  }

  return { valid: true };
}

export function boxesOverlap3D(a: BoxBounds3D, b: BoxBounds3D, tolerance = 0.04): boolean {
  const overlapX = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
  const overlapY = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
  const overlapZ = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ);
  return overlapX > tolerance && overlapY > tolerance && overlapZ > tolerance;
}

export function boxesOverlap2D(a: BoxBounds2D, b: BoxBounds2D, tolerance = 0.04): boolean {
  const overlapX = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
  const overlapZ = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ);
  return overlapX > tolerance && overlapZ > tolerance;
}

export function getHatchLocalClearanceBox(
  hatch: HatchSpec,
  mod: ModuleSpec,
  minClearanceOverride?: number
): BoxBounds2D {
  const env = getModuleUsableEnvelope(mod);
  const depth = Math.max(hatch.clearanceDepth, minClearanceOverride ?? 0);
  const halfW = hatch.width / 2;

  switch (hatch.wall) {
    case 'west':
      return {
        minX: -env.halfLength,
        maxX: -env.halfLength + depth,
        minZ: hatch.offset - halfW,
        maxZ: hatch.offset + halfW,
      };
    case 'east':
      return {
        minX: env.halfLength - depth,
        maxX: env.halfLength,
        minZ: hatch.offset - halfW,
        maxZ: hatch.offset + halfW,
      };
    case 'north':
      return {
        minX: hatch.offset - halfW,
        maxX: hatch.offset + halfW,
        minZ: -env.halfWidth,
        maxZ: -env.halfWidth + depth,
      };
    case 'south':
    default:
      return {
        minX: hatch.offset - halfW,
        maxX: hatch.offset + halfW,
        minZ: env.halfWidth - depth,
        maxZ: env.halfWidth,
      };
  }
}

export function getHatchWorldPosition(
  hatch: HatchSpec,
  mod: ModuleSpec
): { x: number; z: number } {
  const env = getModuleUsableEnvelope(mod);
  switch (hatch.wall) {
    case 'west':
      return { x: mod.x - env.halfLength, z: mod.z + hatch.offset };
    case 'east':
      return { x: mod.x + env.halfLength, z: mod.z + hatch.offset };
    case 'north':
      return { x: mod.x + hatch.offset, z: mod.z - env.halfWidth };
    case 'south':
    default:
      return { x: mod.x + hatch.offset, z: mod.z + env.halfWidth };
  }
}

export function detectHatchObstructions(design: HabitatDesign): {
  hatchId: string;
  obstructingZoneIds: string[];
  obstructingZoneNames: string[];
}[] {
  const results: {
    hatchId: string;
    obstructingZoneIds: string[];
    obstructingZoneNames: string[];
  }[] = [];

  for (const hatch of design.hatches) {
    const mod = design.modules.find((m) => m.id === hatch.moduleId);
    if (!mod) continue;
    const clearanceBox = getHatchLocalClearanceBox(
      hatch,
      mod,
      design.ruleProfile.thresholds.minHatchClearanceMeters
    );
    const modZones = design.zones.filter((z) => z.moduleId === mod.id);
    const blockingZones = modZones.filter((z) => {
      if (z.type === 'airlock' && hatch.kind === 'external_exit') {
        // Airlock zone can interface with external exit if configured as airlock vestibule,
        // unless it extends deep over internal passage — still allow airlock at its own external hatch.
        return false;
      }
      const zb = getZoneLocalBounds3D(z);
      return boxesOverlap2D(zb, clearanceBox, 0.05);
    });
    if (blockingZones.length > 0) {
      results.push({
        hatchId: hatch.id,
        obstructingZoneIds: blockingZones.map((z) => z.id),
        obstructingZoneNames: blockingZones.map((z) => z.name),
      });
    }
  }
  return results;
}

export function edgeDistance2D(a: BoxBounds2D, b: BoxBounds2D): number {
  const dx = Math.max(0, a.minX - b.maxX, b.minX - a.maxX);
  const dz = Math.max(0, a.minZ - b.maxZ, b.minZ - a.maxZ);
  return Math.hypot(dx, dz);
}

export type ModulePlacementSide = 'left' | 'right' | 'front' | 'back';

export function getDefaultNewModuleDimensions(
  shape: ModuleSpec['shape']
): { length: number; width: number; height: number } {
  if (shape === 'spherical') {
    return { length: 7.0, width: 7.0, height: 7.0 };
  }
  return { length: 8.5, width: 4.6, height: 4.6 };
}

export function computeModulePositionForSide(
  anchor: Pick<ModuleSpec, 'x' | 'z' | 'length' | 'width'>,
  mod: Pick<ModuleSpec, 'length' | 'width'>,
  side: ModulePlacementSide,
  gap: number
): { x: number; z: number } {
  switch (side) {
    case 'left':
      return {
        x: Number((anchor.x - anchor.length / 2 - mod.length / 2 - gap).toFixed(2)),
        z: anchor.z,
      };
    case 'right':
      return {
        x: Number((anchor.x + anchor.length / 2 + mod.length / 2 + gap).toFixed(2)),
        z: anchor.z,
      };
    case 'front':
      return {
        x: anchor.x,
        z: Number((anchor.z + anchor.width / 2 + mod.width / 2 + gap).toFixed(2)),
      };
    case 'back':
      return {
        x: anchor.x,
        z: Number((anchor.z - anchor.width / 2 - mod.width / 2 - gap).toFixed(2)),
      };
  }
}

export function modulesOverlap2D(
  a: Pick<ModuleSpec, 'x' | 'z' | 'length' | 'width'>,
  b: Pick<ModuleSpec, 'x' | 'z' | 'length' | 'width'>,
  minClearance = 0.2
): boolean {
  const overlapX =
    Math.min(a.x + a.length / 2, b.x + b.length / 2) -
    Math.max(a.x - a.length / 2, b.x - b.length / 2);
  const overlapZ =
    Math.min(a.z + a.width / 2, b.z + b.width / 2) -
    Math.max(a.z - a.width / 2, b.z - b.width / 2);
  return overlapX > -minClearance && overlapZ > -minClearance;
}

export function findOverlappingModules(
  candidate: Pick<ModuleSpec, 'x' | 'z' | 'length' | 'width'> & { id?: string },
  modules: ModuleSpec[],
  minClearance = 0.2
): ModuleSpec[] {
  return modules.filter(
    (other) => other.id !== candidate.id && modulesOverlap2D(candidate, other, minClearance)
  );
}

