import { HabitatModule, Hatch, Zone } from '../types/habitat';

export interface Box2D {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface ModuleEnvelope {
  halfL: number;
  halfW: number;
  maxH: number;
  deckOffsetY: number;
  radius?: number;
}

export interface ZoneCollision {
  a: Zone;
  b: Zone;
  overlapArea: number;
}

export interface BoundaryViolation {
  zone: Zone;
  reason: string;
}

export interface HatchObstruction {
  hatch: Hatch;
  zone: Zone;
  clearanceBox: Box2D;
}

export function getEffectiveFootprint(zone: Pick<Zone, 'length' | 'width' | 'rotationDeg'>): {
  effLen: number;
  effWid: number;
} {
  const swapped = zone.rotationDeg === 90 || zone.rotationDeg === 270;
  return {
    effLen: swapped ? zone.width : zone.length,
    effWid: swapped ? zone.length : zone.width,
  };
}

export function getZoneBox2D(zone: Zone): Box2D {
  const { effLen, effWid } = getEffectiveFootprint(zone);
  return {
    minX: zone.x - effLen / 2,
    maxX: zone.x + effLen / 2,
    minZ: zone.z - effWid / 2,
    maxZ: zone.z + effWid / 2,
  };
}

export function getModuleUsableEnvelope(mod: HabitatModule): ModuleEnvelope {
  if (mod.shape === 'cylindrical') {
    const radius = Math.min(mod.width, mod.height) / 2;
    const deckOffsetY = -radius * 0.35;
    const halfW = Math.sqrt(Math.max(0, radius * radius - deckOffsetY * deckOffsetY));
    const maxH = radius - deckOffsetY;
    return {
      halfL: mod.length / 2,
      halfW,
      maxH,
      deckOffsetY,
      radius,
    };
  }
  if (mod.shape === 'spherical') {
    const radius = Math.min(mod.length, mod.width, mod.height) / 2;
    const deckOffsetY = -radius * 0.3;
    const span = Math.sqrt(Math.max(0, radius * radius - deckOffsetY * deckOffsetY));
    const maxH = radius - deckOffsetY;
    return {
      halfL: span,
      halfW: span,
      maxH,
      deckOffsetY,
      radius,
    };
  }
  return {
    halfL: mod.length / 2,
    halfW: mod.width / 2,
    maxH: mod.height,
    deckOffsetY: 0,
  };
}

export function getModuleGrossVolumeM3(mod: HabitatModule): number {
  if (mod.shape === 'cylindrical') {
    const r = Math.min(mod.width, mod.height) / 2;
    return Math.PI * r * r * mod.length;
  }
  if (mod.shape === 'spherical') {
    const r = Math.min(mod.length, mod.width, mod.height) / 2;
    return (4 / 3) * Math.PI * r * r * r;
  }
  return mod.length * mod.width * mod.height;
}

/**
 * Automatically orients compartment doorways toward the central interior aisle
 * when positioned near a hull wall.
 */
export function computeSmartCompartmentFacingDeg(zone: Zone, mod: HabitatModule): number {
  const env = getModuleUsableEnvelope(mod);
  const { effLen, effWid } = getEffectiveFootprint(zone);
  let autoFacing = 0;

  if (Math.abs(zone.x) > 0.25 || Math.abs(zone.z) > 0.25) {
    const gapWest = zone.x - effLen / 2 - -env.halfL;
    const gapEast = env.halfL - (zone.x + effLen / 2);
    const gapNorth = zone.z - effWid / 2 - -env.halfW;
    const gapSouth = env.halfW - (zone.z + effWid / 2);

    const minZGap = Math.min(gapNorth, gapSouth);
    const maxZGap = Math.max(gapNorth, gapSouth);
    const minXGap = Math.min(gapWest, gapEast);
    const maxXGap = Math.max(gapWest, gapEast);

    if (minZGap <= minXGap && minZGap < maxZGap - 0.15) {
      // Closer to North (-Z) or South (+Z) wall -> face toward Z=0 aisle
      autoFacing = gapNorth < gapSouth ? 0 : 180;
    } else if (minXGap < maxXGap - 0.15) {
      // Closer to West (-X) or East (+X) wall -> face toward X=0 aisle
      autoFacing = gapWest < gapEast ? 90 : 270;
    }
  }

  return (autoFacing + zone.rotationDeg) % 360;
}

export function detectZoneCollisions(zones: Zone[]): ZoneCollision[] {
  const collisions: ZoneCollision[] = [];
  const tol = 0.03;

  for (let i = 0; i < zones.length; i++) {
    for (let j = i + 1; j < zones.length; j++) {
      const a = zones[i];
      const b = zones[j];
      if (a.moduleId !== b.moduleId) continue;

      const ba = getZoneBox2D(a);
      const bb = getZoneBox2D(b);

      const ox = Math.min(ba.maxX, bb.maxX) - Math.max(ba.minX, bb.minX);
      const oz = Math.min(ba.maxZ, bb.maxZ) - Math.max(ba.minZ, bb.minZ);
      const oy = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);

      if (ox > tol && oz > tol && oy > tol) {
        collisions.push({
          a,
          b,
          overlapArea: Number((ox * oz).toFixed(2)),
        });
      }
    }
  }
  return collisions;
}

export function detectBoundaryViolations(zones: Zone[], mod: HabitatModule): BoundaryViolation[] {
  const env = getModuleUsableEnvelope(mod);
  const violations: BoundaryViolation[] = [];
  const tol = 0.04;

  for (const z of zones) {
    if (z.moduleId !== mod.id) continue;
    const box = getZoneBox2D(z);

    if (box.minX < -env.halfL - tol || box.maxX > env.halfL + tol) {
      violations.push({
        zone: z,
        reason: `${z.label} extends past the ${mod.name} X hull wall.`,
      });
      continue;
    }

    if (box.minZ < -env.halfW - tol || box.maxZ > env.halfW + tol) {
      violations.push({
        zone: z,
        reason: `${z.label} extends past the ${mod.name} Z hull wall.`,
      });
      continue;
    }

    if (z.y + z.height > env.maxH + 0.08) {
      violations.push({
        zone: z,
        reason: `${z.label} (${z.height.toFixed(1)}m) exceeds ${mod.name} ceiling height (${env.maxH.toFixed(1)}m).`,
      });
      continue;
    }

    if (mod.shape === 'spherical' && env.radius) {
      const yMid = env.deckOffsetY + z.height * 0.45;
      const allowedR = Math.sqrt(Math.max(0, env.radius * env.radius - yMid * yMid)) + 0.12;
      const corners: Array<[number, number]> = [
        [box.minX, box.minZ],
        [box.maxX, box.minZ],
        [box.minX, box.maxZ],
        [box.maxX, box.maxZ],
      ];
      const exceedsSphere = corners.some(([cx, cz]) => Math.hypot(cx, cz) > allowedR);
      if (exceedsSphere) {
        violations.push({
          zone: z,
          reason: `${z.label} corner exceeds the curved spherical pressure hull.`,
        });
      }
    }
  }

  return violations;
}

export function getHatchClearanceBox(
  hatch: Hatch,
  mod: HabitatModule,
  minClearance: number
): Box2D {
  const env = getModuleUsableEnvelope(mod);
  const depth = Math.max(hatch.clearanceDepth, minClearance);
  const halfW = hatch.width / 2;
  const off = hatch.offsetAlongWall;

  switch (hatch.wallSide) {
    case 'north':
      return {
        minX: off - halfW,
        maxX: off + halfW,
        minZ: -env.halfW,
        maxZ: -env.halfW + depth,
      };
    case 'south':
      return {
        minX: off - halfW,
        maxX: off + halfW,
        minZ: env.halfW - depth,
        maxZ: env.halfW,
      };
    case 'west':
      return {
        minX: -env.halfL,
        maxX: -env.halfL + depth,
        minZ: off - halfW,
        maxZ: off + halfW,
      };
    case 'east':
    default:
      return {
        minX: env.halfL - depth,
        maxX: env.halfL,
        minZ: off - halfW,
        maxZ: off + halfW,
      };
  }
}

export function detectHatchObstructions(
  hatches: Hatch[],
  zones: Zone[],
  mod: HabitatModule,
  minClearance: number
): HatchObstruction[] {
  const obstructions: HatchObstruction[] = [];
  const tol = 0.05;

  for (const hatch of hatches) {
    if (hatch.moduleId !== mod.id) continue;
    const cBox = getHatchClearanceBox(hatch, mod, minClearance);

    for (const z of zones) {
      if (z.moduleId !== mod.id) continue;
      // EVA Airlock is explicitly exempt from blocking external_exit
      if (z.type === 'airlock' && hatch.kind === 'external_exit') continue;

      const zBox = getZoneBox2D(z);
      const ox = Math.min(cBox.maxX, zBox.maxX) - Math.max(cBox.minX, zBox.minX);
      const oz = Math.min(cBox.maxZ, zBox.maxZ) - Math.max(cBox.minZ, zBox.minZ);
      if (ox > tol && oz > tol) {
        obstructions.push({ hatch, zone: z, clearanceBox: cBox });
      }
    }
  }

  return obstructions;
}
