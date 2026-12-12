import { CORE_ZONE_TYPES, ZONE_CATALOG } from '@/src/data/zoneCatalog';
import { evaluateAdjacencyAndNoise } from '@/src/engine/adjacencyEngine';
import {
  auditZoneDimensions,
  evaluateRadiationShelterCrewCapacity,
  getZoneMinimumRequirements,
} from '@/src/engine/capacityEngine';
import {
  boxesOverlap3D,
  detectHatchObstructions,
  edgeDistance2D,
  getEffectiveDimensions,
  getModuleUsableEnvelope,
  getZoneLocalBounds3D,
  isZoneInsideModule,
} from '@/src/engine/geometryEngine';
import { generateCandidateLayouts } from '@/src/engine/layoutGenerator';
import { runAnalysisPossibilitySweep } from '@/src/engine/monteCarloPhysics';
import {
  evaluateEgressRoutes,
  evaluateModuleInteriorConnectivity,
} from '@/src/engine/routeEngine';
import {
  applyDeterministicFix,
  evaluateHabitatDesign,
  findValidPlacementInModule,
} from '@/src/engine/scoringEngine';
import {
  ModuleAttachSide,
  useHabitatStore,
  View3DStyle,
  ViewportRenderMode,
  WorkspaceTab,
} from '@/src/store/useHabitatStore';
import {
  DesignPriority,
  EnvironmentType,
  HabitatDesign,
  HabitatShape,
  HatchSpec,
  ModuleSpec,
  ScoreSummary,
  ZoneSpec,
  ZoneType,
} from '@/src/types/habitat';

export interface AssistantAction {
  type:
    | 'rebuild_around_zone'
    | 'update_zone'
    | 'add_zone'
    | 'delete_zone'
    | 'swap_zones'
    | 'add_module'
    | 'update_module'
    | 'reposition_module'
    | 'rotate_module'
    | 'swap_modules'
    | 'delete_module'
    | 'update_hatch'
    | 'add_external_exit'
    | 'apply_fixes'
    | 'improve_all'
    | 'maximize_score'
    | 'auto_optimize'
    | 'update_mission'
    | 'focus_view';
  [key: string]: unknown;
}

export interface ExecutionSummary {
  executedDescriptions: string[];
  beforeScore: number;
  afterScore: number;
  beforeStatus: ScoreSummary['status'];
  afterStatus: ScoreSummary['status'];
  focusZoneId?: string;
  focusModuleId?: string;
  changedDesign: boolean;
}

export interface ConflictReportItem {
  id: string;
  severity: 'critical' | 'major' | 'moderate' | 'minor';
  category: string;
  title: string;
  detail: string;
  suggestion: string;
}

export interface InformativeMetricsBrief {
  headline: string;
  verdict: string;
  crewLife: string;
  safetyNote: string;
  naturalLanguageMetrics: string;
  conflicts: ConflictReportItem[];
  conflictCount: number;
  recommendations: string[];
}

const VALID_ZONE_TYPES = new Set<ZoneType>([
  'sleep',
  'hygiene',
  'food',
  'exercise',
  'work',
  'medical',
  'storage',
  'life_support',
  'power',
  'airlock',
  'radiation_shelter',
]);

function normalizeZoneType(raw: unknown): ZoneType | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (VALID_ZONE_TYPES.has(s as ZoneType)) return s as ZoneType;
  if (s.includes('sleep') || s.includes('berth') || s.includes('bunk') || s.includes('bed')) return 'sleep';
  if (s.includes('food') || s.includes('galley') || s.includes('kitchen') || s.includes('dining') || s.includes('meal')) return 'food';
  if (s.includes('hygiene') || s.includes('bath') || s.includes('toilet') || s.includes('sanitation') || s.includes('wash')) return 'hygiene';
  if (s.includes('work') || s.includes('lab') || s.includes('research') || s.includes('desk') || s.includes('office')) return 'work';
  if (s.includes('exercise') || s.includes('gym') || s.includes('workout') || s.includes('treadmill')) return 'exercise';
  if (s.includes('med') || s.includes('clinic') || s.includes('hospital') || s.includes('doctor')) return 'medical';
  if (s.includes('stor') || s.includes('cargo') || s.includes('locker')) return 'storage';
  if (s.includes('life_support') || s.includes('eclss') || s.includes('oxygen') || s.includes('scrubber') || s.includes('air_system')) return 'life_support';
  if (s.includes('power') || s.includes('battery') || s.includes('solar') || s.includes('electric')) return 'power';
  if (s.includes('airlock') || s.includes('eva') || s.includes('suit')) return 'airlock';
  if (s.includes('rad') || s.includes('shelter') || s.includes('storm')) return 'radiation_shelter';
  return null;
}

function normalizeAttachSide(raw: unknown): ModuleAttachSide | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim().toLowerCase();
  if (s === 'left' || s === 'west') return 'left';
  if (s === 'right' || s === 'east') return 'right';
  if (s === 'front' || s === 'south' || s === 'below' || s === 'bottom' || s === 'down') return 'front';
  if (s === 'back' || s === 'north' || s === 'above' || s === 'top' || s === 'up') return 'back';
  return null;
}

function wallForSide(side: ModuleAttachSide): {
  anchorWall: HatchSpec['wall'];
  newWall: HatchSpec['wall'];
} {
  switch (side) {
    case 'left':
      return { anchorWall: 'west', newWall: 'east' };
    case 'right':
      return { anchorWall: 'east', newWall: 'west' };
    case 'front':
      return { anchorWall: 'south', newWall: 'north' };
    case 'back':
      return { anchorWall: 'north', newWall: 'south' };
  }
}

function computeModulePositionForSide(
  anchor: ModuleSpec,
  mod: Pick<ModuleSpec, 'length' | 'width'>,
  side: ModuleAttachSide,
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

function modulesOverlap2D(a: ModuleSpec, b: ModuleSpec, minGap = 0.25): boolean {
  const overlapX = Math.min(a.x + a.length / 2, b.x + b.length / 2) - Math.max(a.x - a.length / 2, b.x - b.length / 2);
  const overlapZ = Math.min(a.z + a.width / 2, b.z + b.width / 2) - Math.max(a.z - a.width / 2, b.z - b.width / 2);
  return overlapX > -minGap && overlapZ > -minGap;
}

/**
 * After any module moves directly to (x, z), sync every connected tunnel's length and
 * orient the pair's hatch walls toward whichever axis dominates between the two modules.
 */
function syncModuleConnections(design: HabitatDesign, movedModuleId: string): void {
  for (let i = 0; i < design.connections.length; i++) {
    const conn = design.connections[i];
    if (conn.fromModuleId !== movedModuleId && conn.toModuleId !== movedModuleId) continue;
    const modA = design.modules.find((m) => m.id === conn.fromModuleId);
    const modB = design.modules.find((m) => m.id === conn.toModuleId);
    if (!modA || !modB) continue;

    const dx = modB.x - modA.x;
    const dz = modB.z - modA.z;
    let side: ModuleAttachSide;
    let edgeGap: number;

    if (Math.abs(dx) >= Math.abs(dz)) {
      side = dx < 0 ? 'left' : 'right';
      edgeGap = Math.abs(dx) - (modA.length + modB.length) / 2;
    } else {
      side = dz >= 0 ? 'front' : 'back';
      edgeGap = Math.abs(dz) - (modA.width + modB.width) / 2;
    }

    const walls = wallForSide(side);
    design.hatches = design.hatches.map((h) => {
      if (h.id === conn.fromHatchId) return { ...h, wall: walls.anchorWall };
      if (h.id === conn.toHatchId) return { ...h, wall: walls.newWall };
      return h;
    });
    design.connections[i] = {
      ...conn,
      tunnelLength: Number(Math.max(0.2, edgeGap).toFixed(2)),
    };
  }
}

/**
 * Repositions a module relative to an anchor module (left/right/front/back + gap + attach state),
 * updating connecting tunnel hatches and avoiding collisions with any third module.
 */
function applyRepositionModule(
  design: HabitatDesign,
  moduleId: string,
  anchorModuleId: string,
  side: ModuleAttachSide,
  gap: number,
  attached: boolean
): { ok: boolean; desc: string } {
  const mod = design.modules.find((m) => m.id === moduleId);
  const anchor = design.modules.find((m) => m.id === anchorModuleId);
  if (!mod || !anchor || mod.id === anchor.id) {
    return { ok: false, desc: 'Could not resolve distinct target and anchor modules.' };
  }

  let safeGap = Number(Math.max(0.3, Math.min(12, gap)).toFixed(2));
  let pos = computeModulePositionForSide(anchor, mod, side, safeGap);

  // Prevent overlapping a third module by nudging outward along the requested side if needed
  for (let attempt = 0; attempt < 8; attempt++) {
    const candidateMod: ModuleSpec = { ...mod, x: pos.x, z: pos.z };
    const hitsOther = design.modules.some(
      (other) => other.id !== mod.id && other.id !== anchor.id && modulesOverlap2D(candidateMod, other, 0.35)
    );
    if (!hitsOther) break;
    safeGap = Number((safeGap + 1.5).toFixed(2));
    pos = computeModulePositionForSide(anchor, mod, side, safeGap);
  }

  design.modules = design.modules.map((m) =>
    m.id === mod.id ? { ...m, x: pos.x, z: pos.z } : m
  );

  const walls = wallForSide(side);
  const existingConnIdx = design.connections.findIndex(
    (c) =>
      (c.fromModuleId === anchor.id && c.toModuleId === mod.id) ||
      (c.fromModuleId === mod.id && c.toModuleId === anchor.id)
  );

  if (existingConnIdx >= 0) {
    const existingConn = design.connections[existingConnIdx];
    const anchorIsFrom = existingConn.fromModuleId === anchor.id;
    const anchorHatchId = anchorIsFrom ? existingConn.fromHatchId : existingConn.toHatchId;
    const modHatchId = anchorIsFrom ? existingConn.toHatchId : existingConn.fromHatchId;

    design.hatches = design.hatches.map((h) => {
      if (h.id === anchorHatchId) return { ...h, wall: walls.anchorWall };
      if (h.id === modHatchId) return { ...h, wall: walls.newWall };
      return h;
    });
    design.connections[existingConnIdx] = {
      ...existingConn,
      tunnelLength: safeGap,
      status: attached ? 'open' : 'detached',
    };
  } else if (attached) {
    const suffix = Date.now().toString(36).slice(-3);
    const anchorHatchId = `hatch-${anchor.id}-to-${mod.id}-${suffix}`;
    const modHatchId = `hatch-${mod.id}-to-${anchor.id}-${suffix}`;
    design.hatches.push(
      {
        id: anchorHatchId,
        moduleId: anchor.id,
        name: `Tunnel Hatch (${anchor.name} → ${mod.name})`,
        kind: 'internal_hatch',
        wall: walls.anchorWall,
        offset: 0,
        width: 1.2,
        clearanceDepth: 1.1,
        status: 'open',
        connectsToModuleId: mod.id,
      },
      {
        id: modHatchId,
        moduleId: mod.id,
        name: `Tunnel Hatch (${mod.name} → ${anchor.name})`,
        kind: 'internal_hatch',
        wall: walls.newWall,
        offset: 0,
        width: 1.2,
        clearanceDepth: 1.1,
        status: 'open',
        connectsToModuleId: anchor.id,
      }
    );
    design.connections.push({
      id: `conn-${anchor.id}-${mod.id}`,
      fromModuleId: anchor.id,
      toModuleId: mod.id,
      fromHatchId: anchorHatchId,
      toHatchId: modHatchId,
      status: 'open',
      tunnelLength: safeGap,
    });
  }

  // Re-sync any other modules connected to the moved module
  syncModuleConnections(design, mod.id);

  const sideLabel =
    side === 'left'
      ? 'left (west)'
      : side === 'right'
      ? 'right (east)'
      : side === 'front'
      ? 'front (south)'
      : 'back (north)';
  return {
    ok: true,
    desc: `Moved ${mod.name} to the ${sideLabel} of ${anchor.name} (${safeGap} m gap, ${attached ? 'connected' : 'detached'}) at (${pos.x}, ${pos.z})`,
  };
}

function pickPreferredModuleShape(
  design: HabitatDesign,
  requested?: unknown,
  intendedZones?: ZoneType[]
): Exclude<HabitatShape, 'modular'> {
  if (
    requested === 'cylindrical' ||
    requested === 'rectangular' ||
    requested === 'square' ||
    requested === 'spherical'
  ) {
    return requested;
  }

  const env = design.mission.environment;
  const prio = design.mission.priority;
  const existingShapes = new Set(design.modules.map((m) => m.shape));

  if (env === 'moon' || env === 'mars') {
    if (
      (prio === 'crew_comfort' || existingShapes.has('square')) &&
      intendedZones &&
      intendedZones.length <= 2
    ) {
      return 'square';
    }
    return 'rectangular';
  }

  // Orbital stations: spherical makes a great docking/shelter hub once primary cylindrical hulls exist
  if (
    intendedZones &&
    intendedZones.length <= 2 &&
    intendedZones.some((z) => z === 'airlock' || z === 'radiation_shelter' || z === 'life_support') &&
    design.modules.length >= 2 &&
    !existingShapes.has('spherical')
  ) {
    return 'spherical';
  }
  if (prio === 'space_efficiency' && intendedZones && intendedZones.length >= 2) {
    return 'rectangular';
  }
  return existingShapes.has('rectangular') && !existingShapes.has('cylindrical')
    ? 'rectangular'
    : 'cylindrical';
}

function findClearAttachSide(
  design: HabitatDesign,
  anchor: ModuleSpec,
  modSize: Pick<ModuleSpec, 'length' | 'width'>,
  gap: number,
  preferred?: ModuleAttachSide | null
): ModuleAttachSide {
  const candidates: ModuleAttachSide[] = preferred
    ? [preferred]
    : ['right', 'front', 'back', 'left'];
  for (const side of candidates) {
    const pos = computeModulePositionForSide(anchor, modSize, side, gap);
    const probe: ModuleSpec = {
      ...anchor,
      id: '__probe__',
      length: modSize.length,
      width: modSize.width,
      x: pos.x,
      z: pos.z,
    };
    const overlaps = design.modules.some(
      (other) => other.id !== anchor.id && modulesOverlap2D(probe, other, 0.4)
    );
    if (!overlaps) return side;
  }
  return preferred ?? 'right';
}

function rotateWallClockwise(wall: HatchSpec['wall']): HatchSpec['wall'] {
  switch (wall) {
    case 'north':
      return 'east';
    case 'east':
      return 'south';
    case 'south':
      return 'west';
    case 'west':
      return 'north';
  }
}

function rotateModule90(design: HabitatDesign, moduleId: string): { ok: boolean; desc: string } {
  const mod = design.modules.find((m) => m.id === moduleId);
  if (!mod) return { ok: false, desc: 'Module not found.' };

  const nextMod: ModuleSpec = {
    ...mod,
    length: mod.width,
    width: mod.length,
  };
  design.modules = design.modules.map((m) => (m.id === moduleId ? nextMod : m));

  // Rotate interior zones 90 deg clockwise around module center
  design.zones = design.zones.map((z) => {
    if (z.moduleId !== moduleId) return z;
    return {
      ...z,
      x: Number((-z.z).toFixed(2)),
      z: Number(z.x.toFixed(2)),
      rotationDeg: (((z.rotationDeg + 90) % 360) as 0 | 90 | 180 | 270),
    };
  });

  // Rotate external hatches clockwise
  design.hatches = design.hatches.map((h) =>
    h.moduleId === moduleId && h.kind === 'external_exit'
      ? { ...h, wall: rotateWallClockwise(h.wall) }
      : h
  );

  // Separate any overlapping neighbors and sync connecting tunnels
  for (const other of design.modules) {
    if (other.id === nextMod.id) continue;
    if (modulesOverlap2D(nextMod, other, 0.35)) {
      const conn = design.connections.find(
        (c) =>
          (c.fromModuleId === nextMod.id && c.toModuleId === other.id) ||
          (c.fromModuleId === other.id && c.toModuleId === nextMod.id)
      );
      const dx = other.x - nextMod.x;
      const dz = other.z - nextMod.z;
      const side: ModuleAttachSide =
        Math.abs(dx) >= Math.abs(dz) ? (dx < 0 ? 'left' : 'right') : dz >= 0 ? 'front' : 'back';
      applyRepositionModule(
        design,
        other.id,
        nextMod.id,
        side,
        Math.max(1.5, conn?.tunnelLength ?? 2.0),
        conn ? conn.status === 'open' : true
      );
    }
  }
  syncModuleConnections(design, nextMod.id);

  return {
    ok: true,
    desc: `Rotated ${nextMod.name} 90° (${nextMod.length}×${nextMod.width} m)`,
  };
}

function normalizeZoneSearchName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\b(?:zone|zones|room|rooms|compartment|compartments|area|areas|bay|bays|the)\b/gi, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function findZoneMatch(
  design: HabitatDesign,
  opts: {
    targetZoneId?: unknown;
    targetZoneType?: unknown;
    targetZoneName?: unknown;
    targetModuleId?: unknown;
    targetModuleName?: unknown;
  }
): ZoneSpec | undefined {
  if (typeof opts.targetZoneId === 'string' && opts.targetZoneId.trim()) {
    const byId = design.zones.find((z) => z.id === opts.targetZoneId);
    if (byId) return byId;
  }

  const scopedMod =
    opts.targetModuleId !== undefined || opts.targetModuleName !== undefined
      ? findModuleMatch(design, {
          targetModuleId: opts.targetModuleId,
          targetModuleName: opts.targetModuleName,
        })
      : undefined;
  const scopedZones = scopedMod
    ? design.zones.filter((z) => z.moduleId === scopedMod.id)
    : [];

  const searchPool = (pool: ZoneSpec[]): ZoneSpec | undefined => {
    if (pool.length === 0) return undefined;

    if (typeof opts.targetZoneName === 'string' && opts.targetZoneName.trim()) {
      const rawNeedle = opts.targetZoneName.trim().toLowerCase();
      const normNeedle = normalizeZoneSearchName(opts.targetZoneName);

      const exact = pool.find((z) => {
        const zn = z.name.toLowerCase();
        const normZn = normalizeZoneSearchName(z.name);
        return zn === rawNeedle || (normNeedle.length > 0 && normZn === normNeedle);
      });
      if (exact) return exact;

      const partial = pool.find((z) => {
        const zn = z.name.toLowerCase();
        const normZn = normalizeZoneSearchName(z.name);
        return (
          zn.includes(rawNeedle) ||
          (normNeedle.length > 0 &&
            (normZn.includes(normNeedle) || normNeedle.includes(normZn)))
        );
      });
      if (partial) return partial;

      if (normNeedle.length > 0) {
        const qTokens = normNeedle.split(' ').filter((t) => t.length >= 2);
        if (qTokens.length > 0) {
          let bestTokenMatch: { zone: ZoneSpec; score: number } | null = null;
          for (const z of pool) {
            const zTokens = normalizeZoneSearchName(z.name).split(' ').filter(Boolean);
            const hits = qTokens.filter((qt) =>
              zTokens.some((zt) => zt === qt || zt.includes(qt) || qt.includes(zt))
            ).length;
            if (hits > 0 && hits >= Math.ceil(qTokens.length * 0.6)) {
              const score = hits / Math.max(qTokens.length, zTokens.length);
              if (!bestTokenMatch || score > bestTokenMatch.score) {
                bestTokenMatch = { zone: z, score };
              }
            }
          }
          if (bestTokenMatch) return bestTokenMatch.zone;
        }
      }
    }

    const zType = normalizeZoneType(opts.targetZoneType ?? opts.targetZoneName);
    if (zType) {
      const matches = pool.filter((z) => z.type === zType);
      if (matches.length <= 1) return matches[0];
      // Prefer any undersized or conflicted one first when multiple of same type exist
      const usableFrac = design.ruleProfile.thresholds.usableVolumeFraction;
      const minReq = getZoneMinimumRequirements(
        zType,
        Math.max(1, design.mission.crewSize),
        Math.max(7, design.mission.durationDays),
        usableFrac
      );
      const undersized = matches.find((z) => !auditZoneDimensions(z, minReq, usableFrac).valid);
      if (undersized) return undersized;
      return matches[0];
    }

    return undefined;
  };

  if (scopedZones.length > 0) {
    const scopedHit = searchPool(scopedZones);
    if (scopedHit) return scopedHit;
  }
  return searchPool(design.zones);
}

function findModuleMatch(
  design: HabitatDesign,
  opts: { targetModuleId?: unknown; targetModuleName?: unknown }
): ModuleSpec | undefined {
  if (typeof opts.targetModuleId === 'string') {
    const byId = design.modules.find((m) => m.id === opts.targetModuleId);
    if (byId) return byId;
  }
  if (typeof opts.targetModuleName === 'string' && opts.targetModuleName.trim()) {
    const needle = opts.targetModuleName.trim().toLowerCase();
    const exact = design.modules.find((m) => m.name.toLowerCase() === needle);
    if (exact) return exact;
    const partial = design.modules.find((m) => m.name.toLowerCase().includes(needle));
    if (partial) return partial;
    // Match numeric shorthand ("1" -> modules[0], "2" -> modules[1])
    const numMatch = needle.match(/(?:mod(?:ule)?\s*)?([1-9])$/);
    if (numMatch) {
      const idx = Number(numMatch[1]) - 1;
      if (idx >= 0 && idx < design.modules.length) return design.modules[idx];
    }
    // Match single letter ("a" -> Module A, "b" -> Module B)
    const letterMatch = needle.match(/(?:mod(?:ule)?\s*)?([a-z])$/);
    if (letterMatch) {
      const byLetter = design.modules.find((m) =>
        m.name.toLowerCase().endsWith(` ${letterMatch[1]}`)
      );
      if (byLetter) return byLetter;
      const idx = letterMatch[1].charCodeAt(0) - 97;
      if (idx >= 0 && idx < design.modules.length) return design.modules[idx];
    }
  }
  return undefined;
}

function isPlacementClear(
  design: HabitatDesign,
  mod: ModuleSpec,
  probe: ZoneSpec,
  excludeIds: Set<string>,
  padding = 0.08
): boolean {
  if (!isZoneInsideModule(probe, mod).valid) return false;
  const pb = getZoneLocalBounds3D(probe);
  const padded = {
    minX: pb.minX - padding,
    maxX: pb.maxX + padding,
    minY: pb.minY,
    maxY: pb.maxY,
    minZ: pb.minZ - padding,
    maxZ: pb.maxZ + padding,
  };
  for (const other of design.zones) {
    if (other.moduleId !== mod.id || excludeIds.has(other.id)) continue;
    if (boxesOverlap3D(padded, getZoneLocalBounds3D(other), 0.0)) {
      return false;
    }
  }
  const testDesign: HabitatDesign = {
    ...design,
    zones: [...design.zones.filter((z2) => !excludeIds.has(z2.id)), probe],
  };
  const obstructions = detectHatchObstructions(testDesign);
  return !obstructions.some((o) => o.obstructingZoneIds.includes(probe.id));
}

/**
 * Fine-grid nearest valid placement solver. Checks the exact target coordinates first,
 * then searches outward on a 0.15m grid to land as close as physically possible to (targetX, targetZ).
 */
function findNearestValidPlacement(
  design: HabitatDesign,
  moduleId: string,
  zone: ZoneSpec,
  targetX: number,
  targetZ: number,
  excludeIds?: Set<string>
): { x: number; z: number } | null {
  const mod = design.modules.find((m) => m.id === moduleId);
  if (!mod) return null;
  const excludes = excludeIds ?? new Set([zone.id]);

  const env = getModuleUsableEnvelope(mod);
  const clampedTargetX = Math.max(-env.halfLength + zone.length / 2, Math.min(env.halfLength - zone.length / 2, targetX));
  const clampedTargetZ = Math.max(-env.halfWidth + zone.width / 2, Math.min(env.halfWidth - zone.width / 2, targetZ));

  const exactProbe: ZoneSpec = {
    ...zone,
    moduleId,
    x: Number(clampedTargetX.toFixed(2)),
    z: Number(clampedTargetZ.toFixed(2)),
  };
  if (isPlacementClear(design, mod, exactProbe, excludes, 0.04)) {
    return { x: exactProbe.x, z: exactProbe.z };
  }

  const step = 0.2;
  let best: { x: number; z: number; dist: number } | null = null;
  for (let x = -env.halfLength + zone.length / 2; x <= env.halfLength - zone.length / 2 + 0.01; x += step) {
    for (let z = -env.halfWidth + zone.width / 2; z <= env.halfWidth - zone.width / 2 + 0.01; z += step) {
      const dist = Math.hypot(x - clampedTargetX, z - clampedTargetZ);
      if (best && dist >= best.dist) continue;
      const probe: ZoneSpec = {
        ...zone,
        moduleId,
        x: Number(x.toFixed(2)),
        z: Number(z.toFixed(2)),
      };
      if (isPlacementClear(design, mod, probe, excludes, 0.06)) {
        best = { x: probe.x, z: probe.z, dist };
      }
    }
  }
  return best ? { x: best.x, z: best.z } : null;
}

function findBestPlacementWithScore(
  design: HabitatDesign,
  moduleId: string,
  type: ZoneType,
  l: number,
  w: number,
  h: number,
  excludeZoneId?: string,
  preferDirection?: string,
  nearZone?: ZoneSpec,
  awayFromZone?: ZoneSpec
): { x: number; z: number } | null {
  const mod = design.modules.find((m) => m.id === moduleId);
  if (!mod) return null;
  const env = getModuleUsableEnvelope(mod);
  const step = 0.22;
  const acousticMin = design.ruleProfile.thresholds.acousticSeparationMeters;
  const hygieneFoodMin = design.ruleProfile.thresholds.hygieneFoodMinMeters;
  const cat = ZONE_CATALOG[type];
  const excludes = new Set<string>(excludeZoneId ? [excludeZoneId] : []);

  const probe: ZoneSpec = {
    id: excludeZoneId ?? '__assist_probe__',
    moduleId,
    type,
    name: type,
    x: 0,
    y: 0,
    z: 0,
    length: l,
    width: w,
    height: h,
    rotationDeg: 0,
  };

  const candidates: { x: number; z: number; penalty: number }[] = [];

  for (let x = -env.halfLength + l / 2; x <= env.halfLength - l / 2 + 0.01; x += step) {
    for (let z = -env.halfWidth + w / 2; z <= env.halfWidth - w / 2 + 0.01; z += step) {
      probe.x = Number(x.toFixed(2));
      probe.z = Number(z.toFixed(2));
      if (!isPlacementClear(design, mod, probe, excludes, 0.08)) continue;

      const pb = getZoneLocalBounds3D(probe);
      let penalty = 0;

      for (const other of design.zones) {
        if (other.moduleId !== moduleId || excludes.has(other.id)) continue;
        const ob = getZoneLocalBounds3D(other);
        const dist = edgeDistance2D(pb, ob);
        const otherCat = ZONE_CATALOG[other.type];

        const isNoisyQuiet =
          (cat.noiseLevel === 'noisy' && otherCat.noiseLevel === 'quiet' && other.type !== 'storage') ||
          (otherCat.noiseLevel === 'noisy' && cat.noiseLevel === 'quiet' && type !== 'storage');
        if (isNoisyQuiet && dist < acousticMin) {
          penalty += 240 + (acousticMin - dist) * 40;
        }
        const isActiveNearSleep =
          (type === 'sleep' && (other.type === 'work' || other.type === 'food')) ||
          (other.type === 'sleep' && (type === 'work' || type === 'food'));
        if (isActiveNearSleep && dist < 1.45) {
          penalty += 180 + (1.45 - dist) * 35;
        }
        if (
          ((type === 'hygiene' && other.type === 'food') ||
            (type === 'food' && other.type === 'hygiene')) &&
          dist < hygieneFoodMin
        ) {
          penalty += 190 + (hygieneFoodMin - dist) * 35;
        }
        if (
          (design.mission.environment === 'moon' || design.mission.environment === 'mars') &&
          (((type === 'airlock' && (other.type === 'sleep' || other.type === 'food')) ||
            (other.type === 'airlock' && (type === 'sleep' || type === 'food'))) &&
            dist < 1.25)
        ) {
          penalty += 160 + (1.25 - dist) * 30;
        }

        // Prevent corridor aisle congestion across facing compartments (CON-001 requires >= 0.78 m)
        const overlapX = Math.min(pb.maxX, ob.maxX) - Math.max(pb.minX, ob.minX);
        const overlapZ = Math.min(pb.maxZ, ob.maxZ) - Math.max(pb.minZ, ob.minZ);
        const gapZ = Math.max(pb.minZ - ob.maxZ, ob.minZ - pb.maxZ);
        const gapX = Math.max(pb.minX - ob.maxX, ob.minX - pb.maxX);
        const oppositeZSides =
          (probe.z < 0 && other.z > 0) ||
          (probe.z > 0 && other.z < 0) ||
          Math.abs(probe.z - other.z) > 0.7;
        const oppositeXSides = (probe.x < 0 && other.x > 0) || (probe.x > 0 && other.x < 0);

        if (overlapX >= 0.42 && oppositeZSides && gapZ >= 0 && gapZ < 0.84) {
          penalty += 220 + (0.84 - gapZ) * 45;
        } else if (
          mod.width >= mod.length * 0.75 &&
          overlapZ >= 0.42 &&
          oppositeXSides &&
          gapX >= 0 &&
          gapX < 0.84
        ) {
          penalty += 200 + (0.84 - gapX) * 45;
        }
      }

      if (nearZone && nearZone.moduleId === moduleId) {
        const nb = getZoneLocalBounds3D(nearZone);
        penalty += edgeDistance2D(pb, nb) * 18;
      }
      if (awayFromZone && awayFromZone.moduleId === moduleId) {
        const ab = getZoneLocalBounds3D(awayFromZone);
        penalty -= edgeDistance2D(pb, ab) * 18;
      }

      switch (preferDirection) {
        case 'left':
        case 'west':
          penalty += (probe.x + env.halfLength) * 8;
          break;
        case 'right':
        case 'east':
          penalty += (env.halfLength - probe.x) * 8;
          break;
        case 'front':
        case 'south':
        case 'bottom':
          penalty += (env.halfWidth - probe.z) * 8;
          break;
        case 'back':
        case 'north':
        case 'top':
          penalty += (probe.z + env.halfWidth) * 8;
          break;
        case 'top_left':
          penalty += (probe.x + env.halfLength) * 6 + (probe.z + env.halfWidth) * 6;
          break;
        case 'top_right':
          penalty += (env.halfLength - probe.x) * 6 + (probe.z + env.halfWidth) * 6;
          break;
        case 'bottom_left':
          penalty += (probe.x + env.halfLength) * 6 + (env.halfWidth - probe.z) * 6;
          break;
        case 'bottom_right':
          penalty += (env.halfLength - probe.x) * 6 + (env.halfWidth - probe.z) * 6;
          break;
        case 'center':
          // Middle along module X, but hug outer north/south walls so central walkway stays clear
          penalty += Math.abs(probe.x) * 6 + Math.max(0, 1.5 - Math.abs(probe.z)) * 10;
          break;
        default:
          // Natural acoustic zoning when no direction specified: quiet -> left (-X), noisy -> right (+X), hug outer walls to preserve central aisle
          if (cat.noiseLevel === 'quiet' && type !== 'storage') {
            penalty += (probe.x + env.halfLength) * 2.5;
          } else if (cat.noiseLevel === 'noisy') {
            penalty += (env.halfLength - probe.x) * 2.5;
          }
          penalty += Math.max(0, 1.4 - Math.abs(probe.z)) * 6;
          break;
      }

      candidates.push({ x: probe.x, z: probe.z, penalty });
    }
  }

  candidates.sort((a, b) => a.penalty - b.penalty);
  const baseZones = design.zones.filter((z2) => !excludes.has(z2.id));
  for (const cand of candidates) {
    const testProbe = { ...probe, x: cand.x, z: cand.z };
    const walk = evaluateModuleInteriorConnectivity(
      { ...design, zones: [...baseZones, testProbe] },
      moduleId
    );
    if (!walk || walk.fullyConnected) {
      return { x: cand.x, z: cand.z };
    }
  }

  return candidates[0] ? { x: candidates[0].x, z: candidates[0].z } : null;
}

/**
 * Attempts to place a desired zone at its exact spot by nudging any unlocked overlapping
 * neighbors inside the same module to nearby valid spots.
 */
function nudgeConflictingNeighbors(
  design: HabitatDesign,
  anchorZone: ZoneSpec
): boolean {
  const mod = design.modules.find((m) => m.id === anchorZone.moduleId);
  if (!mod || !isZoneInsideModule(anchorZone, mod).valid) return false;
  const ab = getZoneLocalBounds3D(anchorZone);

  const blockers = design.zones.filter(
    (z) =>
      z.id !== anchorZone.id &&
      z.moduleId === anchorZone.moduleId &&
      boxesOverlap3D(ab, getZoneLocalBounds3D(z), 0.02)
  );
  if (blockers.length === 0) return true;
  if (blockers.some((b) => b.locked)) return false;

  const scratch = structuredClone(design);
  // Put anchorZone at desired spot inside scratch first
  scratch.zones = scratch.zones.map((z) => (z.id === anchorZone.id ? anchorZone : z));

  for (const b of blockers) {
    const newSpot = findNearestValidPlacement(
      scratch,
      mod.id,
      b,
      b.x,
      b.z,
      new Set([b.id])
    );
    if (!newSpot) return false;
    scratch.zones = scratch.zones.map((z) =>
      z.id === b.id ? { ...z, x: newSpot.x, z: newSpot.z } : z
    );
  }
  design.zones = scratch.zones;
  return true;
}

function rebuildAroundAnchorZone(
  baseDesign: HabitatDesign,
  opts: {
    anchorType: ZoneType;
    singleModuleOnly: boolean;
    priority: DesignPriority;
    targetLength?: number;
    targetWidth?: number;
    stackedLevels?: 1 | 2;
    targetModuleId?: string;
  }
): { design: HabitatDesign; anchorZone: ZoneSpec; summary: string } {
  const next = structuredClone(baseDesign);
  next.mission.priority = opts.priority;
  const crew = Math.max(1, next.mission.crewSize);

  const existingAnchor = next.zones.find((z) => z.type === opts.anchorType);
  let anchorMod =
    next.modules.find((m) => m.id === opts.targetModuleId) ??
    next.modules.find((m) => m.id === existingAnchor?.moduleId) ??
    next.modules[0];

  if (!anchorMod) {
    return {
      design: next,
      anchorZone: existingAnchor ?? next.zones[0],
      summary: 'No active module found to rebuild around.',
    };
  }

  if (opts.singleModuleOnly && next.modules.length > 1) {
    next.modules = [
      {
        ...anchorMod,
        x: 0,
        z: 0,
        length: Math.max(anchorMod.length, 11.8),
        width: Math.max(anchorMod.width, 5.2),
        height: Math.max(anchorMod.height, 4.8),
      },
    ];
    anchorMod = next.modules[0];
    next.connections = [];
    const existingExits = next.hatches.filter(
      (h) => h.moduleId === anchorMod.id && h.kind === 'external_exit'
    );
    next.hatches =
      existingExits.length >= 2
        ? existingExits
        : [
            {
              id: `hatch-${anchorMod.id}-exit-west`,
              moduleId: anchorMod.id,
              name: `${anchorMod.name} Primary Exit`,
              kind: 'external_exit',
              wall: 'west',
              offset: 0,
              width: 1.2,
              clearanceDepth: 1.2,
              status: 'open',
            },
            {
              id: `hatch-${anchorMod.id}-exit-east`,
              moduleId: anchorMod.id,
              name: `${anchorMod.name} Backup Exit`,
              kind: 'external_exit',
              wall: 'east',
              offset: 0,
              width: 1.2,
              clearanceDepth: 1.2,
              status: 'open',
            },
          ];
    next.mission.shape = anchorMod.shape;
  }

  const activeModules = next.modules.filter((m) => !m.damaged && !m.isolated);
  const secondaryMod = activeModules.find((m) => m.id !== anchorMod.id) ?? anchorMod;

  const cat = ZONE_CATALOG[opts.anchorType];
  const sleepCols = Math.ceil(crew / 2);
  const defaultSleepLen = Math.max(3.4, sleepCols * 1.3);
  const anchorLen =
    opts.targetLength ??
    (opts.anchorType === 'sleep'
      ? Math.max(existingAnchor?.length ?? 0, defaultSleepLen)
      : existingAnchor?.length ?? cat.defaultLength);
  const anchorWid =
    opts.targetWidth ??
    (opts.anchorType === 'sleep'
      ? Math.max(existingAnchor?.width ?? 0, 2.15)
      : existingAnchor?.width ?? cat.defaultWidth);
  const anchorHei = existingAnchor?.height ?? cat.defaultHeight;

  const anchorZone: ZoneSpec = {
    id: existingAnchor?.id ?? `zone-${opts.anchorType}-${Date.now().toString(36)}`,
    moduleId: anchorMod.id,
    type: opts.anchorType,
    name: existingAnchor?.name ?? cat.label,
    x: 0,
    y: 0,
    z: 0,
    length: Number(Math.min(anchorLen, anchorMod.length - 1.4).toFixed(2)),
    width: Number(Math.min(anchorWid, anchorMod.width - 1.2).toFixed(2)),
    height: Number(Math.min(anchorHei, anchorMod.height - 0.6).toFixed(2)),
    rotationDeg: 0,
    ...(opts.anchorType === 'sleep'
      ? {
          berthConfig: {
            berthLength: 2.0,
            berthWidth: 0.9,
            berthHeight: 1.0,
            accessClearance: 0.5,
            allowStacking: (opts.stackedLevels ?? 2) === 2,
            stackedLevels: opts.stackedLevels ?? 2,
          },
        }
      : {}),
    ...(opts.anchorType === 'life_support'
      ? { supportedCrewRating: existingAnchor?.supportedCrewRating ?? crew }
      : {}),
    ...(opts.anchorType === 'power'
      ? { powerOutputKw: existingAnchor?.powerOutputKw ?? crew * 2.2 }
      : {}),
  };

  next.zones = [];
  const anchorPos =
    findBestPlacementWithScore(
      next,
      anchorMod.id,
      anchorZone.type,
      anchorZone.length,
      anchorZone.width,
      anchorZone.height,
      undefined,
      'left'
    ) ?? { x: 0, z: 0 };
  anchorZone.x = anchorPos.x;
  anchorZone.z = anchorPos.z;
  next.zones.push(anchorZone);

  const companionSpecs: {
    type: ZoneType;
    preferredModId: string;
    name: string;
    l: number;
    w: number;
    h: number;
    extra?: Partial<ZoneSpec>;
  }[] = [
    { type: 'food', preferredModId: anchorMod.id, name: 'Food & Galley', l: 2.2, w: 1.8, h: 2.2 },
    {
      type: 'hygiene',
      preferredModId: anchorMod.id,
      name: 'Hygiene & Sanitation',
      l: 2.0,
      w: 1.5,
      h: 2.2,
      extra: { hygieneUnits: Math.max(2, Math.ceil(crew / 4)) },
    },
    { type: 'storage', preferredModId: anchorMod.id, name: 'Cargo & Storage', l: 1.8, w: 1.5, h: 2.1 },
    {
      type: 'work',
      preferredModId: secondaryMod.id,
      name: 'Work & Research Lab',
      l: 2.8,
      w: 1.9,
      h: 2.2,
      extra: { workstations: Math.max(3, Math.ceil(crew * 0.5)) },
    },
    {
      type: 'medical',
      preferredModId: secondaryMod.id,
      name: 'Medical Bay',
      l: 2.2,
      w: 1.8,
      h: 2.2,
      extra: { medicalPositions: 1 },
    },
    {
      type: 'exercise',
      preferredModId: secondaryMod.id,
      name: 'Exercise Area',
      l: 2.2,
      w: 1.8,
      h: 2.2,
      extra: { exerciseStations: Math.max(1, Math.ceil(crew / 4)) },
    },
    {
      type: 'life_support',
      preferredModId: secondaryMod.id,
      name: 'Life Support (ECLSS)',
      l: 1.4,
      w: 1.3,
      h: 2.1,
      extra: { supportedCrewRating: crew },
    },
    {
      type: 'power',
      preferredModId: secondaryMod.id,
      name: 'Power Bus',
      l: 1.3,
      w: 1.2,
      h: 2.0,
      extra: { powerOutputKw: crew * 2.2 },
    },
  ];

  if (opts.anchorType !== 'sleep') {
    companionSpecs.unshift({
      type: 'sleep',
      preferredModId: anchorMod.id,
      name: 'Sleeping Quarters',
      l: defaultSleepLen,
      w: 2.05,
      h: 2.4,
      extra: {
        berthConfig: {
          berthLength: 2.0,
          berthWidth: 0.9,
          berthHeight: 1.0,
          accessClearance: 0.5,
          allowStacking: true,
          stackedLevels: 2,
        },
      },
    });
  }

  if (next.mission.environment !== 'orbit' && opts.anchorType !== 'airlock') {
    companionSpecs.push({
      type: 'airlock',
      preferredModId: secondaryMod.id,
      name: 'EVA Airlock & Dust Lock',
      l: 1.8,
      w: 1.6,
      h: 2.2,
    });
  }

  if (
    (next.mission.durationDays >= next.ruleProfile.thresholds.requireRadiationShelterDays ||
      next.mission.environment !== 'orbit') &&
    opts.anchorType !== 'radiation_shelter'
  ) {
    companionSpecs.push({
      type: 'radiation_shelter',
      preferredModId: anchorMod.id,
      name: 'Radiation Shelter',
      l: 1.8,
      w: 1.6,
      h: 2.2,
    });
  }

  for (let i = 0; i < companionSpecs.length; i++) {
    const spec = companionSpecs[i];
    if (spec.type === opts.anchorType) continue;
    const modOrder = [
      spec.preferredModId,
      ...activeModules.map((m) => m.id).filter((id) => id !== spec.preferredModId),
    ];

    let placed: { modId: string; x: number; z: number; l: number; w: number } | null = null;
    for (const mId of modOrder) {
      const spot = findBestPlacementWithScore(next, mId, spec.type, spec.l, spec.w, spec.h);
      if (spot) {
        placed = { modId: mId, x: spot.x, z: spot.z, l: spec.l, w: spec.w };
        break;
      }
      const compactL = Number(Math.max(ZONE_CATALOG[spec.type].minLength, spec.l * 0.85).toFixed(2));
      const compactW = Number(Math.max(ZONE_CATALOG[spec.type].minWidth, spec.w * 0.88).toFixed(2));
      const compactSpot = findBestPlacementWithScore(next, mId, spec.type, compactL, compactW, spec.h);
      if (compactSpot) {
        placed = { modId: mId, x: compactSpot.x, z: compactSpot.z, l: compactL, w: compactW };
        break;
      }
    }

    if (placed) {
      next.zones.push({
        id: `zone-${spec.type}-${i}-${Date.now().toString(36).slice(-3)}`,
        moduleId: placed.modId,
        type: spec.type,
        name: spec.name,
        x: placed.x,
        y: 0,
        z: placed.z,
        length: placed.l,
        width: placed.w,
        height: spec.h,
        rotationDeg: 0,
        ...spec.extra,
      });
    }
  }

  return {
    design: next,
    anchorZone,
    summary: opts.singleModuleOnly
      ? `Consolidated into ${anchorMod.name} and rebuilt all supporting rooms around ${anchorZone.name}.`
      : `Rebuilt the station layout around ${anchorZone.name} in ${anchorMod.name}, isolating noisy equipment.`,
  };
}

function findModuleOverlaps(design: HabitatDesign): { modA: ModuleSpec; modB: ModuleSpec }[] {
  const overlaps: { modA: ModuleSpec; modB: ModuleSpec }[] = [];
  for (let i = 0; i < design.modules.length; i++) {
    for (let j = i + 1; j < design.modules.length; j++) {
      const a = design.modules[i];
      const b = design.modules[j];
      if (modulesOverlap2D(a, b, 0.15)) {
        overlaps.push({ modA: a, modB: b });
      }
    }
  }
  return overlaps;
}

/**
 * Audits ALL active conflicts across geometry, module overlaps, egress/hatches,
 * crew capacities, noise/sanitation/corridor adjacency, life support/power, and SPOFs.
 */
export function auditAllHabitatConflicts(
  design: HabitatDesign,
  score: ScoreSummary
): ConflictReportItem[] {
  const conflicts: ConflictReportItem[] = [];

  for (const { modA, modB } of findModuleOverlaps(design)) {
    conflicts.push({
      id: `mod-overlap-${modA.id}-${modB.id}`,
      severity: 'critical',
      category: 'Module Geometry',
      title: `Modules collide: ${modA.name} & ${modB.name}`,
      detail: `${modA.name} and ${modB.name} overlap in world space instead of leaving tunnel clearance.`,
      suggestion: `Separate ${modB.name} away from ${modA.name} with at least a 1.5 m tunnel gap.`,
    });
  }

  for (const iss of score.issues) {
    conflicts.push({
      id: iss.id,
      severity: iss.severity,
      category: iss.category,
      title: iss.title,
      detail: iss.explanation,
      suggestion: iss.recommendedAction,
    });
  }

  const sevRank: Record<ConflictReportItem['severity'], number> = {
    critical: 0,
    major: 1,
    moderate: 2,
    minor: 3,
  };
  conflicts.sort((a, b) => sevRank[a.severity] - sevRank[b.severity]);
  return conflicts;
}

function serializeHabitatState(design: HabitatDesign): string {
  return JSON.stringify({
    mission: design.mission,
    modules: design.modules,
    zones: design.zones,
    hatches: design.hatches,
    connections: design.connections,
  });
}

/**
 * Safely grows a module's hull dimensions while pushing any attached/nearby modules outward
 * so expanding never introduces inter-module collisions.
 */
function expandModuleWithNeighbors(
  design: HabitatDesign,
  moduleId: string,
  targetLength: number,
  targetWidth: number,
  targetHeight?: number
): ModuleSpec | undefined {
  const mod = design.modules.find((m) => m.id === moduleId);
  if (!mod) return undefined;

  let nextL = Number(Math.min(26, Math.max(mod.length, targetLength)).toFixed(2));
  let nextW = Number(Math.min(10.5, Math.max(mod.width, targetWidth)).toFixed(2));
  let nextH = Number(
    Math.min(7.5, Math.max(mod.height, targetHeight ?? mod.height)).toFixed(2)
  );

  if (mod.shape === 'spherical') {
    const d = Number(Math.min(14, Math.max(nextL, nextW, nextH)).toFixed(2));
    nextL = d;
    nextW = d;
    nextH = d;
  } else if (mod.shape === 'square') {
    const s = Number(Math.min(16, Math.max(nextL, nextW)).toFixed(2));
    nextL = s;
    nextW = s;
  }

  const updatedMod: ModuleSpec = { ...mod, length: nextL, width: nextW, height: nextH };
  design.modules = design.modules.map((m) => (m.id === moduleId ? updatedMod : m));

  for (const other of design.modules) {
    if (other.id === updatedMod.id) continue;
    if (modulesOverlap2D(updatedMod, other, 1.4)) {
      const conn = design.connections.find(
        (c) =>
          (c.fromModuleId === updatedMod.id && c.toModuleId === other.id) ||
          (c.fromModuleId === other.id && c.toModuleId === updatedMod.id)
      );
      const dx = other.x - updatedMod.x;
      const dz = other.z - updatedMod.z;
      const side: ModuleAttachSide =
        Math.abs(dx) >= Math.abs(dz) ? (dx < 0 ? 'left' : 'right') : dz >= 0 ? 'front' : 'back';
      applyRepositionModule(
        design,
        other.id,
        updatedMod.id,
        side,
        Math.max(1.8, conn?.tunnelLength ?? 2.0),
        conn ? conn.status === 'open' : true
      );
    }
  }
  syncModuleConnections(design, updatedMod.id);
  return design.modules.find((m) => m.id === moduleId);
}

/**
 * Deterministically repacks unlocked zones inside a module using acoustic & hygiene zoning
 * (Quiet -> left end, Moderate/Buffer -> middle, Noisy -> right end) and automatically widens/lengthens
 * the module if needed until every zone fits without overlap, hatch obstruction, aisle congestion, or noise violation.
 */
function repackModuleZonesCleanly(design: HabitatDesign, moduleId: string): boolean {
  const originalMod = design.modules.find((m) => m.id === moduleId);
  if (!originalMod) return false;

  const lockedZones = design.zones.filter((z) => z.moduleId === moduleId && z.locked);
  const unlockedZones = design.zones.filter((z) => z.moduleId === moduleId && !z.locked);
  if (unlockedZones.length === 0) return false;

  const tierScore = (t: ZoneType): number => {
    if (t === 'sleep') return 0;
    if (t === 'medical' || t === 'radiation_shelter') return 1;
    if (t === 'storage') return 2;
    if (t === 'food' || t === 'work') return 3;
    if (t === 'hygiene' || t === 'airlock') return 4;
    return 5; // noisy: exercise, life_support, power
  };

  const preferDirForZone = (t: ZoneType): string => {
    if (t === 'sleep') return 'top_left';
    if (t === 'medical' || t === 'radiation_shelter') return 'bottom_left';
    if (t === 'food') return 'top';
    if (t === 'hygiene' || t === 'airlock') return 'bottom';
    if (t === 'exercise') return 'top_right';
    if (t === 'life_support' || t === 'power') return 'bottom_right';
    return 'center';
  };

  const ordered = [...unlockedZones].sort((a, b) => {
    const tierDiff = tierScore(a.type) - tierScore(b.type);
    if (tierDiff !== 0) return tierDiff;
    return b.length * b.width - a.length * a.width;
  });

  let working = structuredClone(design);
  for (let expandAttempt = 0; expandAttempt < 5; expandAttempt++) {
    const trial = structuredClone(working);
    const mod = trial.modules.find((m) => m.id === moduleId);
    if (!mod) break;

    trial.zones = [
      ...trial.zones.filter((z) => z.moduleId !== moduleId),
      ...structuredClone(lockedZones),
    ];

    let allPlaced = true;
    for (const z of ordered) {
      const cand = { ...z };
      const env = getModuleUsableEnvelope(mod);
      if (cand.height > env.maxHeight) {
        cand.height = Number(Math.max(1.8, env.maxHeight).toFixed(2));
      }
      const dir = preferDirForZone(cand.type);
      const spot =
        findBestPlacementWithScore(
          trial,
          moduleId,
          cand.type,
          cand.length,
          cand.width,
          cand.height,
          undefined,
          dir
        ) ??
        findBestPlacementWithScore(
          trial,
          moduleId,
          cand.type,
          cand.length,
          cand.width,
          cand.height
        );

      if (!spot) {
        allPlaced = false;
        break;
      }
      trial.zones.push({ ...cand, x: spot.x, z: spot.z });
    }

    if (allPlaced) {
      const modConflicts = evaluateAdjacencyAndNoise(trial).filter((c) => {
        const za = trial.zones.find((z) => z.id === c.zoneAId);
        return za?.moduleId === moduleId;
      });
      if (modConflicts.length === 0 || expandAttempt >= 4) {
        design.modules = trial.modules;
        design.zones = trial.zones;
        design.hatches = trial.hatches;
        design.connections = trial.connections;
        return true;
      }
    }

    const currMod = working.modules.find((m) => m.id === moduleId);
    if (!currMod) break;
    expandModuleWithNeighbors(
      working,
      moduleId,
      currMod.length + 2.4,
      currMod.width + 0.7,
      currMod.height
    );
  }

  return false;
}

/**
 * Multi-pass engineering solver that resolves EVERY solvable conflict automatically:
 * module collisions, isolated sections, dual/SPOF exits, blocked hatches, out-of-bounds/overlapping zones,
 * crew sleep/work/hygiene/medical/exercise/food/storage/shelter footprints & ratings, acoustic/sanitation/corridor
 * spacing, volume shortfall, and ALL 5 multi-module Single Points of Failure (Sleep, Medical, ECLSS, Power, Food).
 */
export function improveAllHabitatConflicts(
  baseDesign: HabitatDesign,
  options?: { scope?: string }
): { design: HabitatDesign; executedSteps: string[]; resolvedCount: number; remainingCount: number } {
  const scope = options?.scope ?? 'all_conflicts';
  let working = structuredClone(baseDesign);
  const beforeSnap = serializeHabitatState(working);
  const steps: string[] = [];
  const beforeScore = evaluateHabitatDesign(working);
  const beforeConflicts = auditAllHabitatConflicts(working, beforeScore);

  // Pass 1: Separate any overlapping modules cleanly
  const overlaps = findModuleOverlaps(working);
  if (overlaps.length > 0) {
    for (const { modA, modB } of overlaps) {
      const dx = modB.x - modA.x;
      const dz = modB.z - modA.z;
      const side: ModuleAttachSide =
        Math.abs(dx) >= Math.abs(dz) ? (dx < 0 ? 'left' : 'right') : dz >= 0 ? 'front' : 'back';
      applyRepositionModule(working, modB.id, modA.id, side, 2.0, true);
    }
    steps.push(`Separated ${overlaps.length} colliding module pair(s) and updated tunnels`);
  }

  // Pass 2: Reconnect partitioned modules & ensure dual / non-SPOF external exits
  let evalNow = evaluateHabitatDesign(working);
  const activeModsNow = working.modules.filter((m) => !m.damaged && !m.isolated);
  if (evalNow.issues.some((i) => i.id === 'issue-egress-partitioned') && activeModsNow.length > 1) {
    const primary = activeModsNow[0];
    for (let i = 1; i < activeModsNow.length; i++) {
      const other = activeModsNow[i];
      const hasOpenConn = working.connections.some(
        (c) =>
          c.status === 'open' &&
          ((c.fromModuleId === primary.id && c.toModuleId === other.id) ||
            (c.fromModuleId === other.id && c.toModuleId === primary.id))
      );
      if (!hasOpenConn) {
        const existingConn = working.connections.find(
          (c) =>
            (c.fromModuleId === primary.id && c.toModuleId === other.id) ||
            (c.fromModuleId === other.id && c.toModuleId === primary.id)
        );
        if (existingConn) {
          existingConn.status = 'open';
          working.hatches = working.hatches.map((h) =>
            h.id === existingConn.fromHatchId || h.id === existingConn.toHatchId
              ? { ...h, status: 'open' }
              : h
          );
        } else {
          const dx = other.x - primary.x;
          const dz = other.z - primary.z;
          const side: ModuleAttachSide =
            Math.abs(dx) >= Math.abs(dz) ? (dx < 0 ? 'left' : 'right') : dz >= 0 ? 'front' : 'back';
          applyRepositionModule(working, other.id, primary.id, side, 2.0, true);
        }
      }
    }
    steps.push('Reconnected isolated module sections with open transfer tunnels');
  }

  // Ensure external exits exist across >= 2 active modules (multi-module) or >= 2 walls (single-module)
  evalNow = evaluateHabitatDesign(working);
  const exitModuleIds = new Set(
    working.hatches
      .filter((h) => h.kind === 'external_exit' && h.status === 'open')
      .map((h) => h.moduleId)
  );
  const needsSecondExitModule =
    activeModsNow.length > 1 && exitModuleIds.size < 2 && scope !== 'critical';
  const needsDualExit =
    evalNow.issues.some((i) => i.id === 'issue-egress-dual' || i.id === 'issue-env-orb-egress') ||
    needsSecondExitModule;

  if (needsDualExit && activeModsNow.length > 0) {
    const hostMod =
      activeModsNow.find((m) => !exitModuleIds.has(m.id)) ?? activeModsNow[0];
    const usedWalls = new Set(
      working.hatches.filter((h) => h.moduleId === hostMod.id).map((h) => h.wall)
    );
    const preferredWall: HatchSpec['wall'] =
      (['east', 'west', 'south', 'north'] as const).find((w) => !usedWalls.has(w)) ?? 'east';
    working.hatches.push({
      id: `hatch-exit-${Date.now().toString(36).slice(-4)}`,
      moduleId: hostMod.id,
      name: `${hostMod.name} Backup Exit`,
      kind: 'external_exit',
      wall: preferredWall,
      offset: 0,
      width: 1.2,
      clearanceDepth: 1.2,
      status: 'open',
    });
    steps.push(`Added backup external exit on ${hostMod.name} (${preferredWall} wall)`);
  }

  // Pass 3: Deterministic core fixes (blocked hatches, out-of-bounds, overlaps, sleep berths, missing core zones)
  let detCount = 0;
  for (let pass = 0; pass < 14; pass++) {
    evalNow = evaluateHabitatDesign(working);
    const fixIssue = evalNow.issues.find((iss) => {
      if (!iss.fix) return false;
      if (scope === 'critical') return iss.severity === 'critical';
      if (scope === 'sleep') return iss.title.toLowerCase().includes('sleep') || iss.category === 'crewCapacity';
      if (scope === 'egress') return iss.category === 'egressRoutes';
      return true;
    });
    if (!fixIssue?.fix) break;
    working = applyDeterministicFix(working, fixIssue.fix);
    detCount++;
  }
  if (detCount > 0) {
    steps.push(`Auto-fixed ${detCount} layout, hatch, and core zone conflict(s)`);
  }

  // Pass 3b: Guarantee zero blocked hatches, overlapping zones, or out-of-bounds zones (repack module if tight)
  evalNow = evaluateHabitatDesign(working);
  if (
    evalNow.overlappingZoneIds.length > 0 ||
    evalNow.outOfBoundsZoneIds.length > 0 ||
    evalNow.blockedHatchIds.length > 0
  ) {
    const affectedModIds = new Set<string>();
    for (const zId of [...evalNow.overlappingZoneIds, ...evalNow.outOfBoundsZoneIds]) {
      const z = working.zones.find((item) => item.id === zId);
      if (z) affectedModIds.add(z.moduleId);
    }
    for (const hId of evalNow.blockedHatchIds) {
      const h = working.hatches.find((item) => item.id === hId);
      if (h) affectedModIds.add(h.moduleId);
    }
    for (const mId of affectedModIds) {
      repackModuleZonesCleanly(working, mId);
    }
    steps.push('Cleared hatch obstructions and snapped overlapping/out-of-bounds rooms cleanly');
  }

  if (scope !== 'critical') {
    const crew = Math.max(1, working.mission.crewSize);
    const days = Math.max(7, working.mission.durationDays);
    const activeMods = working.modules.filter((m) => !m.damaged && !m.isolated);
    const primaryMod = activeMods[0];
    const secondaryMod = activeMods[1] ?? primaryMod;
    const dirtyModuleIds = new Set<string>();

    // Pass 4a: Ensure ALL required core & environment zones exist (expanding a module if full)
    const requiredExtraTypes: ZoneType[] = [...CORE_ZONE_TYPES];
    if (working.mission.environment !== 'orbit') {
      requiredExtraTypes.push('airlock', 'power');
    } else if (working.mission.durationDays > 60) {
      requiredExtraTypes.push('power');
    }
    if (
      working.mission.durationDays >= working.ruleProfile.thresholds.requireRadiationShelterDays ||
      working.mission.environment !== 'orbit' ||
      working.activeHazards?.radiationStormActive
    ) {
      requiredExtraTypes.push('radiation_shelter');
    }
    requiredExtraTypes.push('life_support');

    const addedMissing: string[] = [];
    for (const reqType of requiredExtraTypes) {
      const existsInActive = working.zones.some((z) => {
        const m = activeMods.find((mod) => mod.id === z.moduleId);
        return Boolean(m) && z.type === reqType;
      });
      if (existsInActive || activeMods.length === 0) continue;

      const cat = ZONE_CATALOG[reqType];
      const usableFrac = working.ruleProfile.thresholds.usableVolumeFraction;
      const minReq = getZoneMinimumRequirements(reqType, crew, days, usableFrac);
      const targetH = Number(Math.max(cat.defaultHeight, minReq.minHeightM, reqType === 'sleep' ? 2.4 : 2.25).toFixed(2));
      const reqAreaForVol = minReq.minVolumeM3 / Math.max(0.5, targetH * usableFrac);
      const neededArea = Math.max(minReq.minAreaM2, reqAreaForVol) + 0.25;
      const targetW = Number(Math.max(cat.defaultWidth, minReq.minWidthM, Math.min(2.6, Math.sqrt(neededArea * 0.72))).toFixed(2));
      const targetL = Number(Math.max(cat.defaultLength, minReq.minLengthM, neededArea / targetW).toFixed(2));

      const hostOrder =
        reqType === 'airlock' || reqType === 'power' || reqType === 'life_support' || reqType === 'exercise'
          ? [secondaryMod, primaryMod, ...activeMods]
          : [primaryMod, secondaryMod, ...activeMods];

      let host = hostOrder.find((m) => m && m.length >= targetL + 0.8 && m.width >= targetW + 0.6) ?? hostOrder[0];
      if (!host) continue;

      let spot = findBestPlacementWithScore(working, host.id, reqType, targetL, targetW, targetH);
      if (!spot) {
        expandModuleWithNeighbors(working, host.id, host.length + 2.4, host.width + 0.6, Math.max(host.height, targetH + 0.5));
        repackModuleZonesCleanly(working, host.id);
        spot = findBestPlacementWithScore(working, host.id, reqType, targetL, targetW, targetH);
      }

      working.zones.push({
        id: `zone-${reqType}-${Date.now().toString(36).slice(-4)}`,
        moduleId: host.id,
        type: reqType,
        name: cat.label,
        x: spot?.x ?? 0,
        y: 0,
        z: spot?.z ?? 0,
        length: targetL,
        width: targetW,
        height: targetH,
        rotationDeg: 0,
        ...(reqType === 'sleep'
          ? {
              berthConfig: {
                berthLength: 2.0,
                berthWidth: 0.9,
                berthHeight: 1.0,
                accessClearance: 0.5,
                allowStacking: true,
                stackedLevels: 2,
              },
            }
          : {}),
        ...(reqType === 'life_support' ? { supportedCrewRating: crew } : {}),
        ...(reqType === 'power' ? { powerOutputKw: Number((crew * 2.2).toFixed(1)) } : {}),
      });
      if (!spot) dirtyModuleIds.add(host.id);
      addedMissing.push(`${cat.shortLabel} (${host.name})`);
    }
    if (addedMissing.length > 0) {
      steps.push(`Added missing required compartments: ${addedMissing.join(', ')}`);
    }

    // Pass 4b: Sleep berths (stacked 2-tier height >= 2.35 + length for crew)
    evalNow = evaluateHabitatDesign(working);
    if (evalNow.sleepAvailable < evalNow.sleepRequired) {
      const sleepZone = working.zones.find((z) => z.type === 'sleep');
      const hostMod = working.modules.find((m) => m.id === sleepZone?.moduleId) ?? primaryMod;
      if (sleepZone && hostMod) {
        const cols = Math.ceil(crew / 2);
        const neededL = Number(Math.max(sleepZone.length, cols * 1.32, 2.7).toFixed(2));
        const neededW = Number(Math.max(sleepZone.width, 2.25).toFixed(2));
        const neededH = Number(Math.max(sleepZone.height, 2.4).toFixed(2));

        if (hostMod.height < 2.65 || hostMod.length < neededL + 1.0 || hostMod.width < neededW + 0.8) {
          expandModuleWithNeighbors(working, hostMod.id, Math.max(hostMod.length, neededL + 2.0), Math.max(hostMod.width, neededW + 1.2), Math.max(hostMod.height, 3.0));
        }
        working.zones = working.zones.map((z) =>
          z.id === sleepZone.id
            ? {
                ...z,
                length: neededL,
                width: neededW,
                height: neededH,
                berthConfig: {
                  berthLength: 2.0,
                  berthWidth: 0.9,
                  berthHeight: 1.0,
                  accessClearance: 0.5,
                  allowStacking: true,
                  stackedLevels: 2,
                },
              }
            : z
        );
        dirtyModuleIds.add(hostMod.id);
        steps.push(`Upgraded Sleeping Quarters with 2-tier stacked bunks for ${crew} crew`);
      }
    }

    // Pass 4c: Life Support (ECLSS) & Power Bus ratings
    const lsZones = working.zones.filter((z) => z.type === 'life_support');
    if (lsZones.length > 0) {
      const totalRating = lsZones.reduce((s, z) => s + (z.supportedCrewRating ?? 0), 0);
      if (totalRating < crew || lsZones.some((z) => z.supportedCrewRating === undefined)) {
        const perUnit = Math.max(1, Math.ceil(crew / lsZones.length));
        working.zones = working.zones.map((z) =>
          z.type === 'life_support'
            ? { ...z, supportedCrewRating: Math.max(z.supportedCrewRating ?? 0, perUnit) }
            : z
        );
        steps.push(`Configured ECLSS capacity for ${crew} crew`);
      }
    }

    const reqPowerKw = working.mission.powerLoadKw ?? crew * 1.6;
    const pwrZones = working.zones.filter((z) => z.type === 'power');
    if (pwrZones.length > 0) {
      const totalPower = pwrZones.reduce((s, z) => s + (z.powerOutputKw ?? 0), 0);
      if (totalPower < reqPowerKw * 1.05 || pwrZones.some((z) => z.powerOutputKw === undefined)) {
        const targetPerUnit = Number(Math.max(crew * 1.3, (reqPowerKw * 1.25) / pwrZones.length).toFixed(1));
        working.zones = working.zones.map((z) =>
          z.type === 'power'
            ? { ...z, powerOutputKw: Math.max(z.powerOutputKw ?? 0, targetPerUnit) }
            : z
        );
        steps.push(`Configured Power Bus output above ${reqPowerKw.toFixed(1)} kW demand`);
      }
    }

    // Pass 4d: Resize undersized room footprints, usable volumes, heights, lengths & station counts
    evalNow = evaluateHabitatDesign(working);
    const resizedRooms: string[] = [];
    const usableFracNow = working.ruleProfile.thresholds.usableVolumeFraction;
    for (const z of [...working.zones]) {
      const host = activeMods.find((m) => m.id === z.moduleId);
      if (!host) continue;
      const minReq = getZoneMinimumRequirements(z.type, crew, days, usableFracNow);
      const dimAudit = auditZoneDimensions(z, minReq, usableFracNow);
      const area = z.length * z.width;

      let nextL = z.length;
      let nextW = z.width;
      let nextH = z.height;
      let extraPatch: Partial<ZoneSpec> = {};
      let needsResize = false;

      if (z.type === 'storage' && !dimAudit.valid) {
        nextH = Number(Math.max(z.height, 2.35, minReq.minHeightM).toFixed(2));
        const reqArea = Math.max(minReq.minAreaM2 + 0.25, (minReq.minVolumeM3 + 0.4) / (nextH * usableFracNow));
        nextW = Number(Math.max(z.width, minReq.minWidthM, Math.min(2.4, Math.sqrt(reqArea * 0.65))).toFixed(2));
        nextL = Number(Math.max(z.length, minReq.minLengthM, reqArea / nextW).toFixed(2));
        needsResize = true;
      } else if (z.type === 'exercise') {
        if (!dimAudit.valid) {
          nextH = Number(Math.max(z.height, 2.25, minReq.minHeightM).toFixed(2));
          const reqArea = Math.max(minReq.minAreaM2 + 0.3, (minReq.minVolumeM3 + 0.3) / (nextH * usableFracNow));
          nextW = Number(Math.max(z.width, minReq.minWidthM, Math.min(2.35, Math.sqrt(reqArea * 0.65))).toFixed(2));
          nextL = Number(Math.max(z.length, minReq.minLengthM, reqArea / nextW).toFixed(2));
          needsResize = true;
        }
        if ((z.exerciseStations ?? 0) < evalNow.exerciseRequired) {
          extraPatch.exerciseStations = evalNow.exerciseRequired;
          needsResize = true;
        }
      } else if (z.type === 'food' && !dimAudit.valid) {
        nextH = Number(Math.max(z.height, minReq.minHeightM, 2.15).toFixed(2));
        const reqArea = Math.max(minReq.minAreaM2 + 0.3, (minReq.minVolumeM3 + 0.3) / (nextH * usableFracNow));
        nextW = Number(Math.max(z.width, minReq.minWidthM, 1.85).toFixed(2));
        nextL = Number(Math.max(z.length, minReq.minLengthM, reqArea / nextW).toFixed(2));
        needsResize = true;
      } else if (z.type === 'radiation_shelter') {
        const capNow = evaluateRadiationShelterCrewCapacity(z, usableFracNow, false, crew);
        if (capNow < crew || !dimAudit.valid) {
          nextH = Number(Math.max(z.height, minReq.minHeightM, 2.2).toFixed(2));
          const reqArea = Math.max(
            minReq.minAreaM2 + 0.25,
            crew * 1.1 + 0.25,
            (minReq.minVolumeM3 + 0.3) / (nextH * usableFracNow)
          );
          nextW = Number(Math.max(z.width, minReq.minWidthM, 1.85).toFixed(2));
          nextL = Number(Math.max(z.length, minReq.minLengthM, reqArea / nextW).toFixed(2));
          needsResize = true;
        }
      } else if (z.type === 'medical' && (!dimAudit.valid || (z.medicalPositions ?? 1) < 1)) {
        nextH = Number(Math.max(z.height, minReq.minHeightM, 2.15).toFixed(2));
        nextL = Number(Math.max(z.length, minReq.minLengthM, 2.05).toFixed(2));
        nextW = Number(Math.max(z.width, minReq.minWidthM, 1.7).toFixed(2));
        extraPatch.medicalPositions = 1;
        needsResize = true;
      } else if (z.type === 'work' && ((z.workstations ?? 0) < evalNow.workRequired || !dimAudit.valid)) {
        extraPatch.workstations = Math.max(z.workstations ?? 0, evalNow.workRequired);
        if (!dimAudit.valid) {
          nextH = Number(Math.max(z.height, minReq.minHeightM, 2.15).toFixed(2));
          const reqArea = Math.max(minReq.minAreaM2 + 0.25, (minReq.minVolumeM3 + 0.25) / (nextH * usableFracNow));
          nextW = Number(Math.max(z.width, minReq.minWidthM, 1.85).toFixed(2));
          nextL = Number(Math.max(z.length, minReq.minLengthM, reqArea / nextW).toFixed(2));
        }
        needsResize = true;
      } else if (z.type === 'hygiene' && ((z.hygieneUnits ?? 0) < evalNow.hygieneRequired || !dimAudit.valid)) {
        extraPatch.hygieneUnits = Math.max(z.hygieneUnits ?? 0, evalNow.hygieneRequired);
        if (!dimAudit.valid) {
          nextH = Number(Math.max(z.height, minReq.minHeightM, 2.1).toFixed(2));
          const reqArea = Math.max(minReq.minAreaM2 + 0.25, (minReq.minVolumeM3 + 0.25) / (nextH * usableFracNow));
          nextW = Number(Math.max(z.width, minReq.minWidthM, 1.75).toFixed(2));
          nextL = Number(Math.max(z.length, minReq.minLengthM, reqArea / nextW).toFixed(2));
        }
        needsResize = true;
      } else if (z.type !== 'sleep' && !dimAudit.valid && area > 0) {
        nextH = Number(Math.max(z.height, minReq.minHeightM).toFixed(2));
        const reqArea = Math.max(minReq.minAreaM2 + 0.2, (minReq.minVolumeM3 + 0.25) / (nextH * usableFracNow));
        nextW = Number(Math.max(z.width, minReq.minWidthM).toFixed(2));
        nextL = Number(Math.max(z.length, minReq.minLengthM, reqArea / nextW).toFixed(2));
        needsResize = true;
      }

      if (needsResize) {
        working.zones = working.zones.map((item) =>
          item.id === z.id
            ? { ...item, length: nextL, width: nextW, height: nextH, ...extraPatch }
            : item
        );
        if (nextL !== z.length || nextW !== z.width || nextH !== z.height) {
          dirtyModuleIds.add(host.id);
        }
        resizedRooms.push(z.name);
      }
    }
    if (resizedRooms.length > 0) {
      steps.push(`Resized undersized rooms & capacities (${[...new Set(resizedRooms)].join(', ')})`);
    }

    // Pass 5: Resolve NHV volume shortfall OR tight module packing before placing backups
    evalNow = evaluateHabitatDesign(working);
    if (evalNow.nhvPerCrewM3 + 0.1 < evalNow.requiredNhvPerCrewM3 && primaryMod) {
      const factor = Math.min(1.42, Math.sqrt(evalNow.requiredNhvPerCrewM3 / Math.max(1, evalNow.nhvPerCrewM3)));
      const newLen = Number((primaryMod.length * factor).toFixed(1));
      const newWid = Number((primaryMod.width * Math.min(1.22, factor)).toFixed(1));
      expandModuleWithNeighbors(working, primaryMod.id, newLen, newWid);
      steps.push(`Expanded ${primaryMod.name} to ${newLen}×${newWid} m to lift personal habitable volume`);
    }

    // Pass 6: Eliminate ALL Multi-Module Single Points of Failure (Sleep, Medical, Life Support, Power, Food)
    evalNow = evaluateHabitatDesign(working);
    const activeModsSpof = working.modules.filter((m) => !m.damaged && !m.isolated);
    if (activeModsSpof.length > 1 && evalNow.dependencyGraph.singlePointsOfFailure.length > 0) {
      const backupDimFor = (
        zType: ZoneType,
        minAreaExtra: number,
        minWidthFloor: number,
        minHeightFloor: number
      ) => {
        const minReq = getZoneMinimumRequirements(zType, crew, days, usableFracNow);
        const bh = Number(Math.max(minReq.minHeightM, minHeightFloor).toFixed(2));
        const reqArea = Math.max(
          minReq.minAreaM2 + minAreaExtra,
          (minReq.minVolumeM3 + 0.35) / (bh * usableFracNow)
        );
        const bw = Number(Math.max(minReq.minWidthM, minWidthFloor).toFixed(2));
        const bl = Number(Math.max(minReq.minLengthM, reqArea / bw).toFixed(2));
        return { l: bl, w: bw, h: bh };
      };

      const criticalBackupSpecs: {
        type: ZoneType;
        label: string;
        l: number;
        w: number;
        h: number;
        extra?: Partial<ZoneSpec>;
      }[] = [
        {
          type: 'sleep',
          label: 'Backup Sleep Pods',
          l: 2.5,
          w: 2.1,
          h: 2.35,
          extra: {
            berthConfig: {
              berthLength: 2.0,
              berthWidth: 0.9,
              berthHeight: 1.0,
              accessClearance: 0.5,
              allowStacking: true,
              stackedLevels: 2,
            },
          },
        },
        (() => {
          const d = backupDimFor('medical', 0.3, 1.7, 2.2);
          return {
            type: 'medical' as ZoneType,
            label: 'Backup Medical Station',
            ...d,
            extra: { medicalPositions: 1 },
          };
        })(),
        (() => {
          const d = backupDimFor('life_support', 0.3, 1.5, 2.15);
          return {
            type: 'life_support' as ZoneType,
            label: 'Backup ECLSS Rack',
            ...d,
            extra: { supportedCrewRating: Math.max(2, Math.ceil(crew * 0.5)) },
          };
        })(),
        (() => {
          const d = backupDimFor('power', 0.3, 1.45, 2.15);
          return {
            type: 'power' as ZoneType,
            label: 'Backup Power Bus',
            ...d,
            extra: { powerOutputKw: Number(Math.max(4, reqPowerKw * 0.6).toFixed(1)) },
          };
        })(),
        (() => {
          const d = backupDimFor('food', 0.35, 1.9, 2.2);
          return {
            type: 'food' as ZoneType,
            label: 'Backup Galley Station',
            ...d,
          };
        })(),
      ];

      const spofBackups: string[] = [];
      for (const spec of criticalBackupSpecs) {
        const distinctHosts = new Set(
          working.zones
            .filter((z) => z.type === spec.type && activeModsSpof.some((m) => m.id === z.moduleId))
            .map((z) => z.moduleId)
        );
        if (distinctHosts.size >= 2 || distinctHosts.size === 0) continue;

        // Pick active module lacking this backup with the fewest existing zones
        const targetMod = [...activeModsSpof]
          .filter((m) => !distinctHosts.has(m.id))
          .sort(
            (a, b) =>
              working.zones.filter((z) => z.moduleId === a.id).length -
              working.zones.filter((z) => z.moduleId === b.id).length
          )[0];
        if (!targetMod) continue;

        let spot = findBestPlacementWithScore(working, targetMod.id, spec.type, spec.l, spec.w, spec.h);
        if (!spot) {
          expandModuleWithNeighbors(
            working,
            targetMod.id,
            targetMod.length + 2.4,
            targetMod.width + 0.6,
            Math.max(targetMod.height, spec.h + 0.5)
          );
          repackModuleZonesCleanly(working, targetMod.id);
          spot = findBestPlacementWithScore(working, targetMod.id, spec.type, spec.l, spec.w, spec.h);
        }

        working.zones.push({
          id: `zone-backup-${spec.type}-${Date.now().toString(36).slice(-3)}`,
          moduleId: targetMod.id,
          type: spec.type,
          name: spec.label,
          x: spot?.x ?? 0,
          y: 0,
          z: spot?.z ?? 0,
          length: spec.l,
          width: spec.w,
          height: spec.h,
          rotationDeg: 0,
          ...spec.extra,
        });
        dirtyModuleIds.add(targetMod.id);
        spofBackups.push(`${ZONE_CATALOG[spec.type].shortLabel} in ${targetMod.name}`);
      }
      if (spofBackups.length > 0) {
        steps.push(`Eliminated single points of failure (${spofBackups.join(', ')})`);
      }
    }

    // Pass 7: Clean zoning repack on modified modules & any modules with adjacency/corridor/geometry conflicts
    const adjNow = evaluateAdjacencyAndNoise(working);
    for (const c of adjNow) {
      const za = working.zones.find((z) => z.id === c.zoneAId);
      const zb = working.zones.find((z) => z.id === c.zoneBId);
      if (za) dirtyModuleIds.add(za.moduleId);
      if (zb) dirtyModuleIds.add(zb.moduleId);
    }
    evalNow = evaluateHabitatDesign(working);
    for (const zId of [...evalNow.overlappingZoneIds, ...evalNow.outOfBoundsZoneIds]) {
      const z = working.zones.find((item) => item.id === zId);
      if (z) dirtyModuleIds.add(z.moduleId);
    }
    for (const hId of evalNow.blockedHatchIds) {
      const h = working.hatches.find((item) => item.id === hId);
      if (h) dirtyModuleIds.add(h.moduleId);
    }
    for (const iss of evalNow.issues) {
      if (iss.ruleId === 'EGR-004' && iss.affectedIds[0]) {
        dirtyModuleIds.add(iss.affectedIds[0]);
      }
    }

    if (dirtyModuleIds.size > 0) {
      const repackedNames: string[] = [];
      for (const mId of dirtyModuleIds) {
        if (repackModuleZonesCleanly(working, mId)) {
          const mod = working.modules.find((m) => m.id === mId);
          if (mod) repackedNames.push(mod.name);
        }
      }
      if (repackedNames.length > 0) {
        steps.push(
          `Re-zoned ${[...new Set(repackedNames)].join(', ')} (Quiet -> Buffer -> Noisy) with widened corridors & cleared hatches`
        );
      }
    }

    // Pass 8: Final check — if repeat call OR any geometric/adjacency conflict still persists, expand & re-zone
    const midScore = evaluateHabitatDesign(working);
    const midConflicts = auditAllHabitatConflicts(working, midScore);
    if (midConflicts.length > 0) {
      const hasGeomOrAdj =
        evaluateAdjacencyAndNoise(working).length > 0 ||
        midScore.overlappingZoneIds.length > 0 ||
        midScore.outOfBoundsZoneIds.length > 0 ||
        midScore.blockedHatchIds.length > 0 ||
        midScore.nhvPerCrewM3 < midScore.requiredNhvPerCrewM3;

      if (hasGeomOrAdj) {
        for (const m of working.modules.filter((mod) => !mod.damaged && !mod.isolated)) {
          expandModuleWithNeighbors(working, m.id, m.length + 2.2, m.width + 0.6);
          repackModuleZonesCleanly(working, m.id);
        }
        steps.push('Expanded habitat modules and re-balanced interiors to clear remaining spacing constraints');
      }
    }
  }

  const afterScore = evaluateHabitatDesign(working);
  const afterConflicts = auditAllHabitatConflicts(working, afterScore);
  const resolvedCount = Math.max(0, beforeConflicts.length - afterConflicts.length);
  const afterSnap = serializeHabitatState(working);
  const didMutate = beforeSnap !== afterSnap;

  if (!didMutate) {
    if (afterConflicts.length === 0) {
      steps.push('Verified all habitat rules — 0 conflicts remain and no further changes were needed.');
    } else {
      steps.push(
        `Evaluated remaining ${afterConflicts.length} conflict(s) (e.g. ${afterConflicts[0].title}) — physical hull limits or locked constraints prevented further automatic changes.`
      );
    }
  } else if (steps.length === 0) {
    steps.push('Applied habitat layout refinements.');
  }

  return {
    design: working,
    executedSteps: steps,
    resolvedCount,
    remainingCount: afterConflicts.length,
  };
}

/**
 * Full score-maximization solver: ensures multi-module redundancy (adding a backup module if single-module),
 * resolves all conflicts, eliminates all SPOFs, and ensures generous personal habitable volume (>= 1.25x target).
 */
export function maximizeScoreDesign(
  baseDesign: HabitatDesign
): { design: HabitatDesign; executedSteps: string[] } {
  let working = structuredClone(baseDesign);
  const steps: string[] = [];

  const activeMods = working.modules.filter((m) => !m.damaged && !m.isolated);
  if (activeMods.length === 1) {
    const primary = activeMods[0];
    const backupShape = pickPreferredModuleShape(working);
    const backupLen =
      backupShape === 'spherical'
        ? 7.0
        : backupShape === 'square'
        ? Math.max(6.8, Number((primary.length * 0.72).toFixed(1)))
        : Math.max(8.5, Number((primary.length * 0.85).toFixed(1)));
    const backupWid =
      backupShape === 'spherical' || backupShape === 'square'
        ? backupLen
        : Math.max(4.6, primary.width);
    const backupHei = backupShape === 'spherical' ? backupLen : Math.max(4.6, primary.height);
    const backupMod: ModuleSpec = {
      id: `mod-backup-${Date.now().toString(36).slice(-4)}`,
      name: `Module ${String.fromCharCode(64 + working.modules.length + 1)}`,
      shape: backupShape,
      length: backupLen,
      width: backupWid,
      height: backupHei,
      x: Number((primary.x + primary.length / 2 + backupLen / 2 + 2.0).toFixed(2)),
      y: 0,
      z: primary.z,
    };
    working.modules.push(backupMod);
    working.mission.shape = 'modular';
    applyRepositionModule(working, backupMod.id, primary.id, 'right', 2.0, true);
    working.hatches.push({
      id: `hatch-${backupMod.id}-exit`,
      moduleId: backupMod.id,
      name: `${backupMod.name} External Exit`,
      kind: 'external_exit',
      wall: 'east',
      offset: 0,
      width: 1.2,
      clearanceDepth: 1.2,
      status: 'open',
    });
    steps.push(`Added ${backupMod.name} (${backupShape}) for dual-module resilience`);
  }

  const improved = improveAllHabitatConflicts(working, { scope: 'all_conflicts' });
  working = improved.design;
  steps.push(...improved.executedSteps);

  // Lift NHV margin toward >= 1.38x required and keep floor utilization <= 76% so Space & Volume hits 100%
  let evalNow = evaluateHabitatDesign(working);
  const totalUsableFloor = working.modules
    .filter((m) => !m.damaged && !m.isolated)
    .reduce((s, m) => {
      const env = getModuleUsableEnvelope(m);
      return s + env.halfLength * 2 * (env.halfWidth * 2);
    }, 0);
  const totalZoneFloor = working.zones.reduce((s, z) => s + z.length * z.width, 0);
  const crowdedFloor = totalUsableFloor > 0 && totalZoneFloor / totalUsableFloor > 0.76;

  if (evalNow.nhvPerCrewM3 < evalNow.requiredNhvPerCrewM3 * 1.38 || crowdedFloor) {
    const targetNhvRatio = (evalNow.requiredNhvPerCrewM3 * 1.4) / Math.max(1, evalNow.nhvPerCrewM3);
    const targetFloorRatio = crowdedFloor
      ? (totalZoneFloor / 0.72) / Math.max(1, totalUsableFloor)
      : 1;
    const ratio = Math.min(1.42, Math.max(1.08, Math.sqrt(Math.max(targetNhvRatio, targetFloorRatio))));
    for (const m of working.modules.filter((mod) => !mod.damaged && !mod.isolated)) {
      expandModuleWithNeighbors(
        working,
        m.id,
        Number((m.length * ratio).toFixed(1)),
        Number((m.width * Math.min(1.22, ratio)).toFixed(1)),
        Math.max(m.height, 4.6)
      );
      repackModuleZonesCleanly(working, m.id);
    }
    const postImprove = improveAllHabitatConflicts(working, { scope: 'all_conflicts' });
    working = postImprove.design;
    steps.push('Expanded usable volume margin and re-balanced interiors for peak score');
  }

  return { design: working, executedSteps: steps };
}

export function buildAssistantContext(
  design: HabitatDesign,
  score: ScoreSummary,
  activeTab: WorkspaceTab
) {
  const physicsSweep = runAnalysisPossibilitySweep(design, score, 2500);
  const moduleNameById = new Map(design.modules.map((m) => [m.id, m.name]));
  const allConflicts = auditAllHabitatConflicts(design, score);

  return {
    activeTab,
    mission: design.mission,
    allConflicts,
    metrics: {
      overallScore: score.overallScore,
      totalScoreLimit: 100,
      status: score.status,
      normalOpsScore: score.normalOpsScore,
      emergencyResilienceScore: score.emergencyResilienceScore,
      totalUsableVolumeM3: Number(score.totalUsableVolumeM3.toFixed(1)),
      nhvPerCrewM3: Number(score.nhvPerCrewM3.toFixed(1)),
      requiredNhvPerCrewM3: Number(score.requiredNhvPerCrewM3.toFixed(1)),
      sleepAvailable: score.sleepAvailable,
      sleepRequired: score.sleepRequired,
      workAvailable: score.workAvailable,
      workRequired: score.workRequired,
      hygieneAvailable: score.hygieneAvailable,
      hygieneRequired: score.hygieneRequired,
      exerciseAvailable: score.exerciseAvailable,
      exerciseRequired: score.exerciseRequired,
      medicalAvailable: score.medicalAvailable,
      medicalRequired: score.medicalRequired,
      lifeSupportCrewSupported: score.lifeSupportCrewSupported,
      blockedHatchesCount: score.blockedHatchIds.length,
      overlappingZonesCount: score.overlappingZoneIds.length,
      outOfBoundsZonesCount: score.outOfBoundsZoneIds.length,
      singlePointsOfFailure: score.dependencyGraph.singlePointsOfFailure.map(
        (s) => `${s.functionName} only in ${s.moduleName}`
      ),
      categories: score.categories.map((c) => ({
        key: c.key,
        label: c.label,
        score: c.score,
        status: c.status,
      })),
      physicsSweep: {
        passRatePct: physicsSweep.passRatePct,
        commercialReadiness: physicsSweep.commercialReadiness,
        thermalMarginPct: physicsSweep.thermalMarginPct,
        equilibriumTempC: physicsSweep.equilibriumTempC,
        co2BufferHours: physicsSweep.co2BufferHours,
        pressureHoldMinutes: physicsSweep.pressureHoldMinutes,
        topRiskDrivers: physicsSweep.topRiskDrivers.slice(0, 3),
      },
    },
    modules: design.modules.map((m) => ({
      id: m.id,
      name: m.name,
      shape: m.shape,
      length: m.length,
      width: m.width,
      height: m.height,
      x: m.x,
      z: m.z,
      zoneCount: design.zones.filter((z) => z.moduleId === m.id).length,
    })),
    connections: design.connections.map((c) => ({
      id: c.id,
      fromModuleId: c.fromModuleId,
      toModuleId: c.toModuleId,
      status: c.status,
      tunnelLength: c.tunnelLength,
    })),
    hatches: design.hatches.map((h) => ({
      id: h.id,
      moduleId: h.moduleId,
      kind: h.kind,
      wall: h.wall,
      offset: h.offset,
      status: h.status,
    })),
    zones: design.zones.map((z) => {
      const rep = score.zoneReports.find((r) => r.zoneId === z.id);
      const usableFrac = design.ruleProfile.thresholds.usableVolumeFraction;
      const minReq = getZoneMinimumRequirements(
        z.type,
        Math.max(1, design.mission.crewSize),
        Math.max(7, design.mission.durationDays),
        usableFrac
      );
      const dimAudit = auditZoneDimensions(z, minReq, usableFrac);
      return {
        id: z.id,
        name: z.name,
        type: z.type,
        moduleId: z.moduleId,
        moduleName: moduleNameById.get(z.moduleId) ?? z.moduleId,
        x: z.x,
        z: z.z,
        length: z.length,
        width: z.width,
        height: z.height,
        rotationDeg: z.rotationDeg,
        locked: Boolean(z.locked),
        floorAreaM2: rep?.floorAreaM2 ?? Number((z.length * z.width).toFixed(1)),
        minRequiredAreaM2: rep?.minRequiredAreaM2 ?? minReq.minAreaM2,
        usableVolumeM3:
          rep?.usableVolumeM3 ?? Number((z.length * z.width * z.height * usableFrac).toFixed(1)),
        grossVolumeM3: rep?.grossVolumeM3 ?? Number((z.length * z.width * z.height).toFixed(1)),
        minRequiredVolumeM3: rep?.minRequiredVolumeM3 ?? minReq.minVolumeM3,
        minRequiredLengthM: minReq.minLengthM,
        minRequiredWidthM: minReq.minWidthM,
        minRequiredHeightM: minReq.minHeightM,
        dimensionDeficits: dimAudit.deficits,
        capacityStatus: rep?.status,
        stackedLevels: z.berthConfig?.stackedLevels,
        workstations: z.workstations,
        exerciseStations: z.exerciseStations,
        hygieneUnits: z.hygieneUnits,
        medicalPositions: z.medicalPositions,
        supportedCrewRating: z.supportedCrewRating,
        powerOutputKw: z.powerOutputKw,
      };
    }),
    issues: score.issues.map((i) => ({
      id: i.id,
      ruleId: i.ruleId,
      severity: i.severity,
      title: i.title,
      explanation: i.explanation,
      recommendedAction: i.recommendedAction,
      hasAutoFix: Boolean(i.fix),
    })),
  };
}

/**
 * Generates an insightful, diagnostic briefing explaining ALL detected conflicts,
 * why the habitat behaves the way it does, daily crew living impact, and concrete fixes.
 */
export function buildLocalMetricsNarrative(
  design: HabitatDesign,
  score: ScoreSummary
): InformativeMetricsBrief {
  const physics = runAnalysisPossibilitySweep(design, score, 2500);
  const conflicts = auditAllHabitatConflicts(design, score);
  const crew = design.mission.crewSize;
  const days = design.mission.durationDays;
  const envName =
    design.mission.environment === 'orbit'
      ? 'orbital station'
      : design.mission.environment === 'moon'
      ? 'lunar base'
      : 'Mars habitat';

  const sortedCats = [...score.categories].sort((a, b) => a.score - b.score);
  const weakest = sortedCats[0];
  const spofs = score.dependencyGraph.singlePointsOfFailure;
  const noiseIssue = score.issues.find((i) => i.ruleId === 'ADJ-001');
  const sanitationIssue = score.issues.find((i) => i.ruleId === 'ADJ-002');
  const congestionIssue = score.issues.find((i) => i.ruleId === 'CON-001');

  const headline =
    conflicts.length === 0 && score.overallScore >= 82
      ? `Strong ${envName} with 0 active conflicts`
      : conflicts.length > 0
      ? `${conflicts.length} conflict${conflicts.length === 1 ? '' : 's'} detected — weakest in ${weakest?.label?.toLowerCase() ?? 'key rules'}`
      : `Functional ${envName}, held back by ${weakest?.label?.toLowerCase() ?? 'key bottlenecks'}`;

  // 1. Verdict & Conflicts Summary
  let verdict: string;
  if (score.blockedHatchIds.length > 0) {
    verdict = `Top blocker: ${score.blockedHatchIds.length} obstructed hatch doorway caps your safety score (${conflicts.length} total conflict${conflicts.length === 1 ? '' : 's'}).`;
  } else if (score.overlappingZoneIds.length > 0 || score.outOfBoundsZoneIds.length > 0 || findModuleOverlaps(design).length > 0) {
    verdict = `Geometry collisions are distorting your layout—overlapping modules/rooms or out-of-bounds areas cannot be built physically (${conflicts.length} total conflict${conflicts.length === 1 ? '' : 's'}).`;
  } else if (conflicts.length > 0) {
    verdict = `Found ${conflicts.length} active conflict${conflicts.length === 1 ? '' : 's'} on this ${crew}-person, ${days}-day ${envName}. The steepest drag is ${weakest?.label.toLowerCase() ?? 'layout capacity'} (${weakest?.score ?? score.overallScore}%).`;
  } else {
    verdict = `Your ${crew}-person, ${days}-day ${envName} has 0 active conflicts—no subsystem is blocking operations or safety.`;
  }

  // 2. Daily Crew Living Experience
  const lifeNotes: string[] = [];
  if (score.sleepAvailable < score.sleepRequired) {
    lifeNotes.push(
      `crew would be forced to hot-bunk because only ${score.sleepAvailable} of ${score.sleepRequired} beds fit`
    );
  }
  if (score.nhvPerCrewM3 < score.requiredNhvPerCrewM3) {
    lifeNotes.push(
      `living quarters will feel tight over ${days} days (${score.nhvPerCrewM3.toFixed(1)} vs ${score.requiredNhvPerCrewM3} m³ per person)`
    );
  }
  if (noiseIssue) {
    lifeNotes.push(`noisy gear disturbs rest (${noiseIssue.affectedLabels.join(' next to ')})`);
  }
  if (sanitationIssue) {
    lifeNotes.push(`hygiene and food prep sit too close together`);
  }
  if (congestionIssue) {
    lifeNotes.push(`corridors feel pinched when two astronauts pass`);
  }
  const crewLife =
    lifeNotes.length > 0
      ? `In day-to-day living, ${lifeNotes.slice(0, 3).join('; ')}.`
      : `Day-to-day crew life looks smooth: everyone gets a dedicated berth, noise stays away from sleep areas, and walkways remain comfortable for ${days} days.`;

  // 3. Emergency & Failure Resilience Reality
  let safetyNote: string;
  if (spofs.length > 0) {
    const spofList = spofs.slice(0, 2).map((s) => `${s.functionName} (${s.moduleName})`).join(' and ');
    safetyNote = `In an emergency, losing one module knocks out ${spofList} with no backup elsewhere. Stress tests pass ${physics.passRatePct}% (~${physics.co2BufferHours}h passive air, ~${physics.pressureHoldMinutes} min small-leak hold).`;
  } else if (physics.passRatePct < 75) {
    safetyNote = `Stress tests only pass ${physics.passRatePct}% of 2,500 runs—mostly due to ${physics.topRiskDrivers[0]?.label ?? 'tight emergency margins'} (~${physics.co2BufferHours}h passive air, ~${physics.pressureHoldMinutes} min leak hold).`;
  } else {
    safetyNote = `Emergency resilience is solid across 2,500 simulated missions (${physics.passRatePct}% pass rate, ~${physics.co2BufferHours}h passive air, ~${physics.pressureHoldMinutes} min small-leak hold).`;
  }

  const naturalLanguageMetrics = `${verdict} ${crewLife} ${safetyNote}`;

  const recommendations: string[] = [];
  if (conflicts.length > 1) {
    recommendations.push(`Resolve all ${conflicts.length} conflicts automatically (geometry, exits, capacities, noise & backups).`);
  }
  for (const c of conflicts) {
    if (!recommendations.includes(c.suggestion)) {
      recommendations.push(c.suggestion);
    }
    if (recommendations.length >= 5) break;
  }
  if (recommendations.length === 0) {
    recommendations.push(
      'Try moving Module B to test alternate docking layouts, or run an emergency fire/breach test in Simulate.'
    );
  }

  return {
    headline,
    verdict,
    crewLife,
    safetyNote,
    naturalLanguageMetrics,
    conflicts,
    conflictCount: conflicts.length,
    recommendations: recommendations.slice(0, 5),
  };
}

function extractModuleRefs(text: string, design: HabitatDesign): ModuleSpec[] {
  const lower = text.toLowerCase();
  const hits: { idx: number; mod: ModuleSpec }[] = [];

  for (let i = 0; i < design.modules.length; i++) {
    const mod = design.modules[i];
    const modLower = mod.name.toLowerCase();
    const pos = lower.indexOf(modLower);
    if (pos >= 0) {
      hits.push({ idx: pos, mod });
      continue;
    }
    // Match "mod b", "module 2", etc.
    const letter = String.fromCharCode(97 + i);
    const shortRegex = new RegExp(`\\b(?:mod(?:ule)?\\s*${letter}|module\\s*${i + 1})\\b`);
    const match = shortRegex.exec(lower);
    if (match) {
      hits.push({ idx: match.index, mod });
    }
  }
  hits.sort((a, b) => a.idx - b.idx);
  const unique: ModuleSpec[] = [];
  for (const h of hits) {
    if (!unique.some((u) => u.id === h.mod.id)) unique.push(h.mod);
  }
  return unique;
}

function extractZoneTypesInOrder(text: string): ZoneType[] {
  const lower = text.toLowerCase();
  const patterns: { type: ZoneType; re: RegExp }[] = [
    { type: 'sleep', re: /\b(?:sleep(?:ing)?|berths?|bunks?|beds?|quarters)\b/g },
    { type: 'hygiene', re: /\b(?:hygiene|sanitation|bathroom|toilet|shower|wash)\b/g },
    { type: 'food', re: /\b(?:food|galley|kitchen|dining|mess|meal)\b/g },
    { type: 'exercise', re: /\b(?:exercise|gym|workout|treadmill|fitness)\b/g },
    { type: 'work', re: /\b(?:work(?:stations?)?|lab|research|office|desk)\b/g },
    { type: 'medical', re: /\b(?:medical|clinic|infirmary|hospital|med\s*bay)\b/g },
    { type: 'storage', re: /\b(?:storage|cargo|lockers?|stowage)\b/g },
    { type: 'life_support', re: /\b(?:life\s*support|eclss|scrubber|oxygen\s*rack)\b/g },
    { type: 'power', re: /\b(?:power|battery|batteries|solar\s*bus|electrical)\b/g },
    { type: 'airlock', re: /\b(?:airlock|eva|suitport|dust\s*lock)\b/g },
    { type: 'radiation_shelter', re: /\b(?:radiation\s*shelter|storm\s*shelter|shelter)\b/g },
  ];
  const hits: { idx: number; type: ZoneType }[] = [];
  for (const p of patterns) {
    const m = p.re.exec(lower);
    if (m) hits.push({ idx: m.index, type: p.type });
  }
  hits.sort((a, b) => a.idx - b.idx);
  return hits.map((h) => h.type);
}

function extractDirection(text: string): string | null {
  const lower = text.toLowerCase();
  if (/(top|north|back|upper)[\s-]*(left|west)/.test(lower)) return 'top_left';
  if (/(top|north|back|upper)[\s-]*(right|east)/.test(lower)) return 'top_right';
  if (/(bottom|south|front|lower)[\s-]*(left|west)/.test(lower)) return 'bottom_left';
  if (/(bottom|south|front|lower)[\s-]*(right|east)/.test(lower)) return 'bottom_right';
  if (/\b(?:left|west)\b/.test(lower)) return 'left';
  if (/\b(?:right|east)\b/.test(lower)) return 'right';
  if (/\b(?:front|south|below|bottom|down)\b/.test(lower)) return 'front';
  if (/\b(?:back|north|above|top|up)\b/.test(lower)) return 'back';
  if (/\b(?:center|middle)\b/.test(lower)) return 'center';
  return null;
}

/**
 * Generates direct conversational answers to user questions about conflicts, scores,
 * modules, or individual rooms—without burying the answer in boilerplate recommendations.
 */
function answerHabitatQuestion(
  message: string,
  design: HabitatDesign,
  score: ScoreSummary
): string | null {
  const lower = message.trim().toLowerCase();
  const asksScoreLimit =
    /\b(?:total\s+)?score\s*(?:limit|cap|ceiling)\b|\blimit\s+of\s+(?:the\s+)?score\b|\bmax(?:imum)?\s*(?:possible\s*)?score\b|\bhighest\s*(?:possible\s*)?score\b/.test(
      lower
    ) ||
    (/(?:100\s*%?|99\s*%?)/.test(lower) &&
      /\b(?:score|limit|max|reach|get|hit|achieve|possible|why|cap|perfect)\b/.test(lower) &&
      !/\b(?:crew|day|days|meter|meters|m\b|module|zone|bed|berth)\b/.test(lower));

  if (asksScoreLimit) {
    return 'The total score limit is 100%, though no one can reach 100%—scores are capped at 99% because nothing can be 100% perfect.';
  }

  const isCommandVerb =
    /\b(?:move|put|place|shift|reposition|slide|swap|switch|resize|make|add|create|remove|delete|rotate|set|change|rename|name|call|convert|turn|fix|improve|resolve|resove|reolve|solve|optimize|build|detach|disconnect|attach|connect|expand|shrink|widen|lengthen|isolate|repair|restore|upgrade|clean\s*up)\b/.test(
      lower
    );
  const looksLikeQuestion =
    message.includes('?') ||
    /^(?:what|why|how|which|where|list|show|tell|explain|describe|check|compare|do i|are there|is there|how many|can|could|is it|will|would)\b/.test(
      lower
    );

  if (isCommandVerb || !looksLikeQuestion) return null;

  const conflicts = auditAllHabitatConflicts(design, score);
  const modRefs = extractModuleRefs(message, design);
  const zoneTypes = extractZoneTypesInOrder(message);

  // 1. Questions asking about conflicts / issues / problems / "what are the 7 conflicts?"
  if (/(?:conflict|issue|problem|wrong|error|warning|spof|single point|fail)/.test(lower)) {
    if (conflicts.length === 0) {
      return `0 conflicts (${score.overallScore}% ${score.status}).`;
    }
    const list = conflicts
      .map((c, idx) => `${idx + 1}. ${c.title} (${c.severity})`)
      .join('\n');
    return `${conflicts.length} conflict${conflicts.length === 1 ? '' : 's'}:\n${list}`;
  }

  // 2. Questions asking about a specific module ("tell me about Module B", "what is in Module A?")
  if (modRefs.length > 0 && zoneTypes.length === 0) {
    const mod = modRefs[0];
    const modZones = design.zones.filter((z) => z.moduleId === mod.id);
    return `${mod.name}: ${mod.shape}, ${mod.length}×${mod.width}×${mod.height}m at (${mod.x}, ${mod.z}). Zones: ${
      modZones.map((z) => z.name).join(', ') || 'none'
    }.`;
  }

  // 3. Questions asking about a specific zone/subsystem ("how is sleep?", "check storage")
  if (zoneTypes.length > 0) {
    const zt = zoneTypes[0];
    const zones = design.zones.filter((z) => z.type === zt);
    if (zones.length === 0) {
      return `No ${ZONE_CATALOG[zt].label} placed.`;
    }
    return zones
      .map((z) => {
        const m = design.modules.find((mod) => mod.id === z.moduleId);
        return `${z.name} in ${m?.name ?? 'module'}: ${z.length}×${z.width}m.`;
      })
      .join('\n');
  }

  // 4. Questions about modules list, score, metrics, or why repeats didn't change
  if (/\b(?:score|metric|rating|nhv|volume|pass rate|status|summary|why)\b/.test(lower)) {
    const sorted = [...score.categories].sort((a, b) => a.score - b.score);
    const weak = sorted[0];
    return `Score: ${score.overallScore}% (${score.status}) · ${conflicts.length} conflict(s). Weakest: ${weak?.label ?? 'Capacity'} (${weak?.score ?? 0}%).`;
  }

  if (/\bmodules?\b/.test(lower)) {
    return design.modules
      .map((m) => `${m.name}: ${m.length}×${m.width}×${m.height}m (${m.shape})`)
      .join('\n');
  }

  // General chatbot fallback for unrecognized direct questions
  return `Score: ${score.overallScore}% (${score.status}), ${design.modules.length} module(s), ${conflicts.length} conflict(s).`;
}

/**
 * High-precision local command parser supporting direct Q&A, multi-clause prompts, pronoun carry-forward ("it"),
 * multiple attributes on the same module in one prompt, conflict resolution, and targeted recommendations.
 */
export function parseLocalFallbackActions(
  message: string,
  design: HabitatDesign,
  score?: ScoreSummary
): { actions: AssistantAction[]; reply: string; showDiagnosticCards: boolean } {
  const trimmed = message.trim();
  const lowerAll = trimmed.toLowerCase();
  const wantsFullDiagnosis =
    trimmed.startsWith('Diagnose my current habitat layout') ||
    /\b(?:diagnose|diagnostic|metrics briefing|full briefing|what your numbers mean)\b/.test(lowerAll);

  if (wantsFullDiagnosis) {
    return {
      actions: [],
      reply: 'Updated habitat diagnostic briefing and top engineering recommendations below.',
      showDiagnosticCards: true,
    };
  }

  const evalScore = score ?? evaluateHabitatDesign(design);
  const directAnswer = answerHabitatQuestion(trimmed, design, evalScore);
  if (directAnswer) {
    return {
      actions: [],
      reply: directAnswer,
      showDiagnosticCards: false,
    };
  }

  // Split compound requests across punctuation and conjunctions before distinct action verbs or module refs
  const actionVerbLookahead =
    '(?:move|put|place|shift|reposition|slide|swap|switch|resize|make|add|remove|delete|rotate|set|change|rename|name|call|convert|turn|fix|improve|resolve|resove|reolve|solve|optimize|build|detach|disconnect|attach|connect|open|close|increase|decrease|expand|shrink|widen|lengthen|isolate|repair|restore|upgrade|mod(?:ule)?\\s+[a-z0-9])';
  const splitRegex = new RegExp(
    `\\s*(?:;\\s*|,\\s*(?:and\\s+)?(?:then\\s+)?(?=${actionVerbLookahead}\\b)|\\s+(?:and\\s+then|then|also|plus)\\s+|\\s+and\\s+(?=${actionVerbLookahead}\\b))`,
    'i'
  );
  // Keep "resolve and improve all" / "fix and resolve all" together instead of splitting mid-phrase
  const normalizedForSplit = trimmed.replace(
    /\b(fix|improve|resolve|resove|reolve|solve|repair|upgrade|clean\s*up)\s+and\s+(fix|improve|resolve|resove|reolve|solve|repair|upgrade)\b/gi,
    '$1_$2'
  );
  const clauses = normalizedForSplit
    .split(splitRegex)
    .map((c) => c.replace(/_/g, ' and ').trim())
    .filter(Boolean);

  const actions: AssistantAction[] = [];
  const replies: string[] = [];
  let hasImproveAll = false;
  let lastModule: ModuleSpec | undefined;
  let lastZoneTypes: ZoneType[] = [];
  let lastNamedZones: ZoneSpec[] = [];
  let lastClauseUpdatedMeetReq = false;

  for (const clause of clauses) {
    const lower = clause.toLowerCase();
    let modRefs = extractModuleRefs(clause, design);
    const zoneTypes = extractZoneTypesInOrder(clause);

    // Match explicit zone names in text (e.g. "Backup Power Bus", "Backup ECLSS Rack")
    const zoneSearchPool = modRefs.length > 0
      ? design.zones.filter((z) => modRefs.some((m) => m.id === z.moduleId))
      : design.zones;
    const namedHits: { idx: number; zone: ZoneSpec }[] = [];
    for (const z of zoneSearchPool) {
      const normName = normalizeZoneSearchName(z.name);
      if (!normName) continue;
      const pos = normalizeZoneSearchName(clause).indexOf(normName);
      if (pos >= 0) {
        namedHits.push({ idx: pos, zone: z });
      }
    }
    namedHits.sort((a, b) => a.idx - b.idx);
    const namedZones: ZoneSpec[] = [];
    for (const h of namedHits) {
      if (!namedZones.some((z) => z.id === h.zone.id)) namedZones.push(h.zone);
    }

    // Carry forward pronoun reference ("make it 10x5", "rename it Core", "move it left")
    if (modRefs.length === 0 && zoneTypes.length === 0 && namedZones.length === 0 && lastModule && /\b(?:it|that module|this module|same module)\b/.test(lower)) {
      modRefs = [lastModule];
    }
    if (modRefs.length > 0) lastModule = modRefs[0];
    if (zoneTypes.length > 0) lastZoneTypes = zoneTypes;
    if (namedZones.length > 0) lastNamedZones = namedZones;
    const lastZoneType = lastZoneTypes[0];

    const dir = extractDirection(clause);
    const dimsMatch = lower.match(/(\d+(?:\.\d+)?)\s*(?:m|meter|meters)?\s*[x×]\s*(\d+(?:\.\d+)?)(?:\s*[x×]\s*(\d+(?:\.\d+)?))?/);
    const lenOnlyMatch = lower.match(/\blength\s*(?:of|to|=|:)?\s*(\d+(?:\.\d+)?)\s*m?\b/);
    const widOnlyMatch = lower.match(/\bwidth\s*(?:of|to|=|:)?\s*(\d+(?:\.\d+)?)\s*m?\b/);
    const heiOnlyMatch = lower.match(/\bheight\s*(?:of|to|=|:)?\s*(\d+(?:\.\d+)?)\s*m?\b/);
    const gapMatch = lower.match(/gap\s*(?:of\s*)?(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*m(?:eters?)?\s*(?:gap|apart|away)/);
    const explicitX = lower.match(/\bx\s*[:=]\s*(-?\d+(?:\.\d+)?)/);
    const explicitZ = lower.match(/\bz\s*[:=]\s*(-?\d+(?:\.\d+)?)/);
    const distMatch = lower.match(/(\d+(?:\.\d+)?)\s*m(?:eters?)?\s*(?:to the\s*)?(left|right|west|east|front|back|north|south|up|down|above|below)/);
    const renameMatch = clause.match(/(?:rename\s+(?:[\w\s]+?\s+)?(?:to|as)|(?:call|name)\s+(?:it|[\w\s]+?))\s+["']?([A-Za-z0-9][A-Za-z0-9\s-]{1,28}?)["']?(?=$|,|;|\s+(?:and|with|to)\b)/i);
    const shapeMatch: Exclude<HabitatShape, 'modular'> | null = /\b(?:spher(?:e|ical))\b/.test(lower)
      ? 'spherical'
      : /\b(?:rect(?:angle|angular)?)\b/.test(lower)
      ? 'rectangular'
      : /\b(?:square)\b/.test(lower)
      ? 'square'
      : /\b(?:cylind(?:er|rical))\b/.test(lower)
      ? 'cylindrical'
      : null;

    // 1. Build around a zone
    if (
      lower.includes('build around') ||
      lower.includes('around that') ||
      lower.includes('around it') ||
      lower.includes('center around') ||
      lower.includes('reorganize around')
    ) {
      const anchor = zoneTypes[0] ?? lastZoneType ?? 'sleep';
      const singleModuleOnly =
        lower.includes('only one module') ||
        lower.includes('single module') ||
        lower.includes('one module only') ||
        lower.includes('around that only');
      actions.push({
        type: 'rebuild_around_zone',
        zoneType: anchor,
        singleModuleOnly,
        priority: lower.includes('comfort') || anchor === 'sleep' ? 'crew_comfort' : 'balanced',
        targetLength: dimsMatch ? Number(dimsMatch[1]) : undefined,
        targetWidth: dimsMatch ? Number(dimsMatch[2]) : undefined,
      });
      replies.push(`Rebuilt the habitat around ${ZONE_CATALOG[anchor].label}`);
      continue;
    }

    // 2. Full Conflict Improvement / Recommendation Execution (catches typos like "resove")
    const hasImproveVerb =
      /\b(?:improve|fix|resolve|resove|reolve|solve|repair|clean\s*up|upgrade)\b/.test(lower);
    const hasSpecificModEdit = Boolean(
      dimsMatch ||
        lenOnlyMatch ||
        widOnlyMatch ||
        heiOnlyMatch ||
        shapeMatch ||
        renameMatch ||
        dir ||
        explicitX ||
        explicitZ ||
        distMatch ||
        gapMatch ||
        /\b(?:delete|remove|isolate|detach|disconnect|resize|move|shift|reposition)\b/.test(lower)
    );
    const asksGlobalImprove =
      (hasImproveVerb &&
        (/\b(?:all|conflict|conflicts|issue|issues|everything|habitat|layout|it|them|recommendation|remaining|modules?)\b/.test(
          lower
        ) ||
          (modRefs.length === 0 && zoneTypes.length === 0))) ||
      lower.startsWith('please execute this recommendation');

    // 2b. Explicit score maximization / point boost
    if (
      /\b(?:max(?:imize)?|boost|increase|raise|higher)\b/.test(lower) &&
      /\b(?:score|points?|rating|grade|optimal)\b/.test(lower) &&
      !hasSpecificModEdit
    ) {
      actions.push({ type: 'maximize_score' });
      replies.push('Maximized layout score and module redundancy');
      hasImproveAll = true;
      continue;
    }

    if (asksGlobalImprove && !hasSpecificModEdit && zoneTypes.length === 0) {
      if (!hasImproveAll) {
        actions.push({ type: 'improve_all' });
        replies.push('Resolved conflicts and upgraded modules');
        hasImproveAll = true;
      }
      continue;
    }

    // 3. Swap two modules ("swap Module A and Module B")
    if ((lower.includes('swap') || lower.includes('switch')) && modRefs.length >= 2) {
      actions.push({
        type: 'swap_modules',
        moduleAId: modRefs[0].id,
        moduleBId: modRefs[1].id,
      });
      replies.push(`Swapped ${modRefs[0].name} and ${modRefs[1].name}`);
      continue;
    }

    // 4. Swap two zones ("swap sleep and work")
    if ((lower.includes('swap') || lower.includes('switch')) && zoneTypes.length >= 2 && modRefs.length === 0) {
      actions.push({
        type: 'swap_zones',
        zoneAType: zoneTypes[0],
        zoneBType: zoneTypes[1],
      });
      replies.push(`Swapped ${ZONE_CATALOG[zoneTypes[0]].label} and ${ZONE_CATALOG[zoneTypes[1]].label}`);
      continue;
    }

    // 5. Add a new module (supports dimensions + shape + side + gap + name + zones inside in the same clause)
    if (
      (lower.includes('add') || lower.includes('create') || lower.includes('new')) &&
      /\bmodule\b/.test(lower)
    ) {
      const requestedShape = shapeMatch ?? 'auto';
      const resolvedPreviewShape = pickPreferredModuleShape(design, requestedShape, zoneTypes);
      const explicitSide = normalizeAttachSide(dir);
      const gap = gapMatch ? Number(gapMatch[1] ?? gapMatch[2]) : 2.0;
      const newName = renameMatch ? renameMatch[1].trim() : undefined;
      actions.push({
        type: 'add_module',
        shape: requestedShape,
        ...(explicitSide ? { side: explicitSide } : {}),
        gap,
        attached: !lower.includes('detach') && !lower.includes('standalone') && !lower.includes('unattached'),
        anchorModuleId: modRefs[0]?.id,
        ...(dimsMatch
          ? {
              length: Number(dimsMatch[1]),
              width: Number(dimsMatch[2]),
              ...(dimsMatch[3] ? { height: Number(dimsMatch[3]) } : {}),
            }
          : {
              ...(lenOnlyMatch ? { length: Number(lenOnlyMatch[1]) } : {}),
              ...(widOnlyMatch ? { width: Number(widOnlyMatch[1]) } : {}),
              ...(heiOnlyMatch ? { height: Number(heiOnlyMatch[1]) } : {}),
            }),
        ...(newName ? { name: newName } : {}),
        ...(zoneTypes.length > 0
          ? {
              zones: zoneTypes.map((zt) => ({ zoneType: zt })),
            }
          : {}),
      });
      replies.push(
        `Added ${resolvedPreviewShape} module${explicitSide ? ` on ${explicitSide}` : ''}${zoneTypes.length > 0 ? ` with ${zoneTypes.map((z) => ZONE_CATALOG[z].shortLabel).join(', ')}` : ''}`
      );
      continue;
    }

    // 6. Rotate module 90° ("rotate Module A", "turn Module B sideways")
    if (modRefs.length >= 1 && zoneTypes.length === 0 && /\b(?:rotate|turn sideways|flip orientation)\b/.test(lower)) {
      actions.push({
        type: 'rotate_module',
        targetModuleId: modRefs[0].id,
      });
      replies.push(`Rotated ${modRefs[0].name} 90°`);
      continue;
    }

    // 7. Compound / Multi-attribute Module Modifications (resize + shape + rename + isolate + shift + reposition + add exit)
    if (
      modRefs.length >= 1 &&
      zoneTypes.length === 0 &&
      /(move|put|place|shift|reposition|slide|detach|disconnect|attach|connect|resize|make|change|set|expand|shrink|widen|lengthen|bigger|larger|smaller|position|side|rename|name|call|convert|turn|isolate|repair|restore|delete|remove|exit|hatch|door)/.test(
        lower
      )
    ) {
      const targetMod = modRefs[0];
      if ((lower.includes('delete') || lower.includes('remove')) && !/(exit|hatch|door)/.test(lower)) {
        actions.push({ type: 'delete_module', targetModuleId: targetMod.id });
        replies.push(`Removed ${targetMod.name}`);
        continue;
      }

      const modPatch: Record<string, unknown> = {};
      if (renameMatch) modPatch.name = renameMatch[1].trim();
      if (shapeMatch) modPatch.shape = shapeMatch;
      if (dimsMatch) {
        modPatch.length = Number(dimsMatch[1]);
        modPatch.width = Number(dimsMatch[2]);
        if (dimsMatch[3]) modPatch.height = Number(dimsMatch[3]);
      } else {
        if (lenOnlyMatch) modPatch.length = Number(lenOnlyMatch[1]);
        if (widOnlyMatch) modPatch.width = Number(widOnlyMatch[1]);
        if (heiOnlyMatch) modPatch.height = Number(heiOnlyMatch[1]);
        if (lower.includes('bigger') || lower.includes('larger') || lower.includes('expand')) {
          modPatch.length = Number((targetMod.length + 1.5).toFixed(1));
          modPatch.width = Number((targetMod.width + 0.6).toFixed(1));
        } else if (lower.includes('longer') || lower.includes('lengthen')) {
          modPatch.length = Number((targetMod.length + 1.5).toFixed(1));
        } else if (lower.includes('wider') || lower.includes('widen')) {
          modPatch.width = Number((targetMod.width + 0.6).toFixed(1));
        } else if (lower.includes('smaller') || lower.includes('shrink')) {
          modPatch.length = Number(Math.max(4.5, targetMod.length - 1.2).toFixed(1));
        }
      }

      if (/\bisolate\b/.test(lower)) modPatch.isolated = true;
      if (/\b(?:repair|restore|unisolate|reconnect)\b/.test(lower)) {
        modPatch.isolated = false;
        modPatch.damaged = false;
      }

      const isRelativeMoveToAnchor =
        modRefs.length >= 2 ||
        Boolean(gapMatch) ||
        lower.includes('detach') ||
        lower.includes('disconnect') ||
        lower.includes('attach') ||
        (!explicitX && !explicitZ && !distMatch && Boolean(normalizeAttachSide(dir)));

      if (!isRelativeMoveToAnchor && (explicitX || explicitZ || distMatch)) {
        if (explicitX) modPatch.x = Number(explicitX[1]);
        if (explicitZ) modPatch.z = Number(explicitZ[1]);
        if (distMatch) {
          const amt = Number(distMatch[1]);
          const dStr = distMatch[2];
          if (dStr === 'left' || dStr === 'west') modPatch.dx = -amt;
          else if (dStr === 'right' || dStr === 'east') modPatch.dx = amt;
          else if (dStr === 'front' || dStr === 'south' || dStr === 'down') modPatch.dz = amt;
          else if (dStr === 'back' || dStr === 'north' || dStr === 'up' || dStr === 'above') modPatch.dz = -amt;
        }
      }

      // Emit dimension/shape/rename/shift FIRST so reposition uses updated module dimensions
      if (Object.keys(modPatch).length > 0) {
        actions.push({
          type: 'update_module',
          targetModuleId: targetMod.id,
          patch: modPatch,
        });
        replies.push(`Updated ${targetMod.name}`);
      }

      if (isRelativeMoveToAnchor) {
        const side = normalizeAttachSide(dir);
        const anchorMod =
          modRefs[1] ??
          design.modules.find((m) => m.id !== targetMod.id) ??
          targetMod;
        if (anchorMod && anchorMod.id !== targetMod.id) {
          const currGap = (() => {
            const conn = design.connections.find(
              (c) =>
                (c.fromModuleId === targetMod.id && c.toModuleId === anchorMod.id) ||
                (c.fromModuleId === anchorMod.id && c.toModuleId === targetMod.id)
            );
            return conn ? conn.tunnelLength : 2.0;
          })();
          const nextGap = gapMatch ? Number(gapMatch[1] ?? gapMatch[2]) : currGap;
          const currentSide: ModuleAttachSide = (() => {
            const dx = targetMod.x - anchorMod.x;
            const dz = targetMod.z - anchorMod.z;
            if (Math.abs(dx) >= Math.abs(dz)) return dx < 0 ? 'left' : 'right';
            return dz >= 0 ? 'front' : 'back';
          })();
          actions.push({
            type: 'reposition_module',
            targetModuleId: targetMod.id,
            anchorModuleId: anchorMod.id,
            side: side ?? currentSide,
            gap: nextGap,
            attached: lower.includes('detach') || lower.includes('disconnect') ? false : true,
          });
          replies.push(`Repositioned ${targetMod.name} relative to ${anchorMod.name}`);
        }
      }

      if (/(exit|hatch|door)/.test(lower) && (lower.includes('add') || lower.includes('new'))) {
        const wall = (['north', 'south', 'east', 'west'] as const).find((w) => lower.includes(w)) ?? 'east';
        actions.push({
          type: 'add_external_exit',
          targetModuleId: targetMod.id,
          wall,
        });
        replies.push(`Added an external exit on ${targetMod.name} (${wall})`);
      }

      if (Object.keys(modPatch).length > 0 || isRelativeMoveToAnchor || /(exit|hatch|door)/.test(lower)) {
        continue;
      }
    }

    // 7. Standalone Hatch / Exit updates
    if (/(exit|hatch|door)/.test(lower) && (lower.includes('add') || lower.includes('new'))) {
      const wall = (['north', 'south', 'east', 'west'] as const).find((w) => lower.includes(w)) ?? 'east';
      actions.push({
        type: 'add_external_exit',
        targetModuleId: modRefs[0]?.id,
        wall,
      });
      replies.push(`Added an external exit on the ${wall} wall`);
      continue;
    }

    // 8. Mission updates (crew size, duration, environment)
    const crewMatch = lower.match(/(\d+)\s*crew|crew\s*(?:size|of|to)?\s*(\d+)/);
    const daysMatch = lower.match(/(\d+)\s*days?|duration\s*(?:of|to)?\s*(\d+)/);
    const envMatch: EnvironmentType | null = lower.includes('mars')
      ? 'mars'
      : lower.includes('moon') || lower.includes('lunar')
      ? 'moon'
      : lower.includes('orbit')
      ? 'orbit'
      : null;
    if (crewMatch || daysMatch || (envMatch && /(switch|change|set|move to|make)/.test(lower))) {
      const patch: Record<string, unknown> = {};
      if (crewMatch) patch.crewSize = Number(crewMatch[1] ?? crewMatch[2]);
      if (daysMatch) patch.durationDays = Number(daysMatch[1] ?? daysMatch[2]);
      if (envMatch) patch.environment = envMatch;
      actions.push({ type: 'update_mission', patch });
      replies.push('Updated mission parameters');
      continue;
    }

    // 9. Auto-optimize
    if (lower.includes('optimize') || lower.includes('auto design')) {
      const priority: DesignPriority = lower.includes('comfort')
        ? 'crew_comfort'
        : lower.includes('space')
        ? 'space_efficiency'
        : lower.includes('safe') || lower.includes('backup')
        ? 'safety_redundancy'
        : 'balanced';
      actions.push({ type: 'auto_optimize', priority });
      replies.push(`Optimized layout for ${priority.replace('_', ' ')}`);
      continue;
    }

    // 10. Zone add / delete / move / resize / rotate (supports 1 or multiple zones in a single clause)
    const activeNamedZones: ZoneSpec[] =
      namedZones.length > 0
        ? namedZones
        : zoneTypes.length === 0 && lastNamedZones.length > 0 && /\b(?:it|them|that zone|that room|this room|resize)\b/.test(lower)
        ? lastNamedZones
        : [];
    const activeZoneTypes: ZoneType[] =
      zoneTypes.length > 0
        ? zoneTypes
        : lastZoneTypes.length > 0 && /\b(?:it|them|that zone|that room|this room|resize)\b/.test(lower)
        ? lastZoneTypes
        : [];

    if (activeNamedZones.length > 0 || activeZoneTypes.length > 0) {
      const typesForAddDelete: ZoneType[] =
        activeZoneTypes.length > 0 ? activeZoneTypes : activeNamedZones.map((z) => z.type);

      if (lower.includes('add') || lower.includes('create') || lower.includes('new') || lower.includes('put') || lower.includes('place')) {
        for (const zt of typesForAddDelete) {
          actions.push({
            type: 'add_zone',
            zoneType: zt,
            targetModuleId: modRefs[0]?.id,
            length: typesForAddDelete.length === 1 && dimsMatch ? Number(dimsMatch[1]) : undefined,
            width: typesForAddDelete.length === 1 && dimsMatch ? Number(dimsMatch[2]) : undefined,
            moveDirection: dir ?? undefined,
          });
        }
        replies.push(`Added ${typesForAddDelete.map((z) => ZONE_CATALOG[z].shortLabel).join(', ')}`);
        lastClauseUpdatedMeetReq = false;
        continue;
      }
      if (lower.includes('delete') || lower.includes('remove')) {
        if (activeNamedZones.length > 0) {
          for (const nz of activeNamedZones) {
            actions.push({ type: 'delete_zone', targetZoneId: nz.id, targetZoneName: nz.name, targetModuleId: nz.moduleId });
          }
          replies.push(`Removed ${activeNamedZones.map((z) => z.name).join(', ')}`);
        } else {
          for (const zt of typesForAddDelete) {
            actions.push({ type: 'delete_zone', targetZoneType: zt, targetModuleId: modRefs[0]?.id });
          }
          replies.push(`Removed ${typesForAddDelete.map((z) => ZONE_CATALOG[z].shortLabel).join(', ')}`);
        }
        lastClauseUpdatedMeetReq = false;
        continue;
      }

      const isSingleRelativePlacement =
        activeZoneTypes.length >= 2 &&
        activeNamedZones.length <= 1 &&
        (lower.includes('away') || lower.includes('far') || lower.includes('separate') || lower.includes('near') || lower.includes('next') || lower.includes('close') || lower.includes('beside'));

      // Build explicit target list (either named zones or all mentioned zone types)
      const targetSpecs: { zone?: ZoneSpec; zType: ZoneType }[] =
        activeNamedZones.length > 0
          ? activeNamedZones.map((z) => ({ zone: z, zType: z.type }))
          : isSingleRelativePlacement
          ? [
              {
                zone:
                  findZoneMatch(design, {
                    targetZoneType: activeZoneTypes[0],
                    targetModuleId: modRefs[0]?.id,
                  }) ?? design.zones.find((z) => z.type === activeZoneTypes[0]),
                zType: activeZoneTypes[0],
              },
            ]
          : activeZoneTypes.map((zt) => ({
              zone:
                findZoneMatch(design, {
                  targetZoneType: zt,
                  targetModuleId: modRefs[0]?.id,
                }) ?? design.zones.find((z) => z.type === zt),
              zType: zt,
            }));

      // Avoid double-expanding carry-forward zones when a split ", resize" clause follows an explicit "fix" clause without new dims
      const isBareTrailingResize =
        zoneTypes.length === 0 &&
        namedZones.length === 0 &&
        lower.trim() === 'resize' &&
        lastClauseUpdatedMeetReq;
      if (isBareTrailingResize) {
        continue;
      }

      const updatedLabels: string[] = [];
      let clauseSetMeetReq = false;
      const usableFrac = design.ruleProfile.thresholds.usableVolumeFraction;

      for (const spec of targetSpecs) {
        const existing = spec.zone;
        const zType = spec.zType;
        const patch: Record<string, unknown> = {};
        if (modRefs[0]) patch.targetModuleId = modRefs[0].id;
        if (lower.includes('rotate')) {
          patch.rotationDeg = (((existing?.rotationDeg ?? 0) + 90) % 360) as 0 | 90 | 180 | 270;
        }
        if (dimsMatch) {
          patch.length = Number(dimsMatch[1]);
          patch.width = Number(dimsMatch[2]);
          if (dimsMatch[3]) patch.height = Number(dimsMatch[3]);
        } else {
          if (lenOnlyMatch) patch.length = Number(lenOnlyMatch[1]);
          if (widOnlyMatch) patch.width = Number(widOnlyMatch[1]);
          if (heiOnlyMatch) patch.height = Number(heiOnlyMatch[1]);
          if (/\b(?:requirement|minimum|required|fix|undersized|too small|enough|meet)\b/.test(lower)) {
            patch.meetRequirement = true;
            clauseSetMeetReq = true;
          } else if (/\bresize\b/.test(lower) && !lenOnlyMatch && !widOnlyMatch && !heiOnlyMatch) {
            const minReq = getZoneMinimumRequirements(
              zType,
              Math.max(1, design.mission.crewSize),
              Math.max(7, design.mission.durationDays),
              usableFrac
            );
            if (!existing || !auditZoneDimensions(existing, minReq, usableFrac).valid) {
              patch.meetRequirement = true;
              clauseSetMeetReq = true;
            } else {
              patch.length = Number((existing.length + 0.5).toFixed(2));
              patch.width = Number((existing.width + 0.3).toFixed(2));
            }
          } else if (lower.includes('bigger') || lower.includes('larger') || lower.includes('expand') || lower.includes('increase')) {
            patch.length = Number(((existing?.length ?? 2.6) + 0.8).toFixed(2));
            patch.width = Number(((existing?.width ?? 2.2) + 0.4).toFixed(2));
          } else if (lower.includes('longer') || lower.includes('lengthen')) {
            patch.length = Number(((existing?.length ?? 2.6) + 0.8).toFixed(2));
          } else if (lower.includes('wider') || lower.includes('widen')) {
            patch.width = Number(((existing?.width ?? 2.2) + 0.5).toFixed(2));
          } else if (lower.includes('taller')) {
            patch.height = Number(Math.min(4.2, (existing?.height ?? 2.2) + 0.3).toFixed(2));
          } else if (lower.includes('shorter')) {
            patch.height = Number(Math.max(1.6, (existing?.height ?? 2.2) - 0.3).toFixed(2));
          } else if (lower.includes('smaller') || lower.includes('shrink')) {
            patch.length = Number(Math.max(1.4, (existing?.length ?? 2.6) - 0.5).toFixed(2));
          }
        }
        if (zType === 'sleep' && (lower.includes('stack') || lower.includes('bunk') || lower.includes('bed') || lower.includes('fix'))) {
          patch.stackedLevels = 2;
          patch.length = Math.max(existing?.length ?? 2.6, Math.ceil(design.mission.crewSize / 2) * 1.3);
          patch.width = Math.max(existing?.width ?? 2.0, 2.1);
        }
        if (explicitX) patch.x = Number(explicitX[1]);
        if (explicitZ) patch.z = Number(explicitZ[1]);
        if (distMatch) {
          const amt = Number(distMatch[1]);
          const dStr = distMatch[2];
          if (dStr === 'left' || dStr === 'west') patch.dx = -amt;
          else if (dStr === 'right' || dStr === 'east') patch.dx = amt;
          else if (dStr === 'front' || dStr === 'south' || dStr === 'down') patch.dz = amt;
          else if (dStr === 'back' || dStr === 'north' || dStr === 'up' || dStr === 'above') patch.dz = -amt;
        } else if (dir) {
          patch.moveDirection = dir;
        }
        if (isSingleRelativePlacement) {
          if (lower.includes('away') || lower.includes('far') || lower.includes('separate')) {
            patch.awayFromZoneType = activeZoneTypes[1];
          } else if (lower.includes('near') || lower.includes('next') || lower.includes('close') || lower.includes('beside')) {
            patch.nearZoneType = activeZoneTypes[1];
          }
        }
        if (Object.keys(patch).length > 0) {
          actions.push({
            type: 'update_zone',
            ...(existing ? { targetZoneId: existing.id, targetZoneName: existing.name } : {}),
            targetZoneType: zType,
            ...(modRefs[0] ? { targetModuleId: modRefs[0].id } : {}),
            patch,
          });
          updatedLabels.push(existing?.name ?? ZONE_CATALOG[zType].shortLabel);
        }
      }
      lastClauseUpdatedMeetReq = clauseSetMeetReq;
      if (updatedLabels.length > 0) {
        replies.push(`Updated ${updatedLabels.join(' and ')}`);
        continue;
      }
    }
  }

  if (actions.length === 0) {
    return {
      actions: [],
      reply:
        'Try commands like "add 10x5 module north of Module A", "resize Module B to 9x5", "add medical to Module B", or "boost score".',
      showDiagnosticCards: false,
    };
  }
  return {
    actions,
    reply: `${replies.join('; ')}.`,
    showDiagnosticCards: false,
  };
}

export function executeAssistantActions(actions: AssistantAction[]): ExecutionSummary {
  const store = useHabitatStore.getState();
  const beforeScoreObj = store.score;
  const beforeScore = beforeScoreObj.overallScore;
  const beforeStatus = beforeScoreObj.status;
  const initialSnap = serializeHabitatState(store.design);

  let workingDesign: HabitatDesign = structuredClone(store.design);
  let focusZoneId: string | undefined;
  let focusModuleId: string | undefined;
  const executedDescriptions: string[] = [];

  for (const action of actions) {
    if (action.type === 'rebuild_around_zone') {
      const zType = normalizeZoneType(action.zoneType) ?? 'sleep';
      const singleModuleOnly = Boolean(action.singleModuleOnly);
      const priority: DesignPriority =
        action.priority === 'space_efficiency' ||
        action.priority === 'crew_comfort' ||
        action.priority === 'safety_redundancy' ||
        action.priority === 'balanced'
          ? action.priority
          : 'crew_comfort';
      const res = rebuildAroundAnchorZone(workingDesign, {
        anchorType: zType,
        singleModuleOnly,
        priority,
        targetLength: typeof action.targetLength === 'number' ? action.targetLength : undefined,
        targetWidth: typeof action.targetWidth === 'number' ? action.targetWidth : undefined,
        stackedLevels: action.stackedLevels === 1 || action.stackedLevels === 2 ? action.stackedLevels : undefined,
        targetModuleId: typeof action.targetModuleId === 'string' ? action.targetModuleId : undefined,
      });
      workingDesign = res.design;
      focusZoneId = res.anchorZone?.id;
      focusModuleId = res.anchorZone?.moduleId;
      executedDescriptions.push(res.summary);
    } else if (action.type === 'reposition_module') {
      const targetMod = findModuleMatch(workingDesign, {
        targetModuleId: action.targetModuleId,
        targetModuleName: action.targetModuleName,
      });
      const anchorMod =
        findModuleMatch(workingDesign, {
          targetModuleId: action.anchorModuleId,
          targetModuleName: action.anchorModuleName,
        }) ?? workingDesign.modules.find((m) => m.id !== targetMod?.id);
      const side = normalizeAttachSide(action.side) ?? 'right';
      const gap = typeof action.gap === 'number' ? action.gap : 2.0;
      const attached = action.attached !== false;

      if (targetMod && anchorMod && targetMod.id !== anchorMod.id) {
        const res = applyRepositionModule(workingDesign, targetMod.id, anchorMod.id, side, gap, attached);
        if (res.ok) {
          focusModuleId = targetMod.id;
          executedDescriptions.push(res.desc);
        }
      }
    } else if (action.type === 'rotate_module') {
      const targetMod =
        findModuleMatch(workingDesign, {
          targetModuleId: action.targetModuleId,
          targetModuleName: action.targetModuleName,
        }) ?? workingDesign.modules[0];
      if (targetMod) {
        const res = rotateModule90(workingDesign, targetMod.id);
        if (res.ok) {
          focusModuleId = targetMod.id;
          executedDescriptions.push(res.desc);
        }
      }
    } else if (action.type === 'swap_modules') {
      const modA = findModuleMatch(workingDesign, {
        targetModuleId: action.moduleAId,
        targetModuleName: action.moduleAName,
      });
      const modB = findModuleMatch(workingDesign, {
        targetModuleId: action.moduleBId,
        targetModuleName: action.moduleBName,
      });
      if (modA && modB && modA.id !== modB.id) {
        const ax = modA.x;
        const az = modA.z;
        const bx = modB.x;
        const bz = modB.z;
        workingDesign.modules = workingDesign.modules.map((m) => {
          if (m.id === modA.id) return { ...m, x: bx, z: bz };
          if (m.id === modB.id) return { ...m, x: ax, z: az };
          return m;
        });
        syncModuleConnections(workingDesign, modA.id);
        syncModuleConnections(workingDesign, modB.id);
        focusModuleId = modA.id;
          executedDescriptions.push(`Swapped world positions of ${modA.name} and ${modB.name}`);
      }
    } else if (action.type === 'swap_zones') {
      const zoneA = findZoneMatch(workingDesign, {
        targetZoneId: action.zoneAId,
        targetZoneType: action.zoneAType,
        targetZoneName: action.zoneAName,
      });
      const zoneB = findZoneMatch(workingDesign, {
        targetZoneId: action.zoneBId,
        targetZoneType: action.zoneBType,
        targetZoneName: action.zoneBName,
      });
      if (zoneA && zoneB && zoneA.id !== zoneB.id) {
        const modAId = zoneA.moduleId;
        const modBId = zoneB.moduleId;
        const ax = zoneA.x;
        const az = zoneA.z;
        const bx = zoneB.x;
        const bz = zoneB.z;

        const nextA: ZoneSpec = { ...zoneA, moduleId: modBId, x: bx, z: bz };
        const nextB: ZoneSpec = { ...zoneB, moduleId: modAId, x: ax, z: az };

        const tempDesign: HabitatDesign = {
          ...workingDesign,
          zones: workingDesign.zones.map((z) =>
            z.id === zoneA.id ? nextA : z.id === zoneB.id ? nextB : z
          ),
        };
        // Snap each swapped zone to the nearest valid spot if footprints differ
        const fitA = findNearestValidPlacement(tempDesign, modBId, nextA, bx, bz, new Set([nextA.id]));
        if (fitA) {
          nextA.x = fitA.x;
          nextA.z = fitA.z;
        }
        tempDesign.zones = tempDesign.zones.map((z) => (z.id === nextA.id ? nextA : z));
        const fitB = findNearestValidPlacement(tempDesign, modAId, nextB, ax, az, new Set([nextB.id]));
        if (fitB) {
          nextB.x = fitB.x;
          nextB.z = fitB.z;
        }
        tempDesign.zones = tempDesign.zones.map((z) => (z.id === nextB.id ? nextB : z));
        workingDesign = tempDesign;
        focusZoneId = nextA.id;
        focusModuleId = nextA.moduleId;
          executedDescriptions.push(`Swapped ${zoneA.name} and ${zoneB.name}`);
      }
    } else if (action.type === 'update_zone') {
      const rawPatch: Record<string, unknown> =
        action.patch && typeof action.patch === 'object'
          ? { ...(action.patch as Record<string, unknown>) }
          : {};
      const topPatchFields = [
        'name',
        'length',
        'width',
        'height',
        'meetRequirement',
        'rotationDeg',
        'locked',
        'targetModuleId',
        'targetModuleName',
        'moveDirection',
        'x',
        'z',
        'dx',
        'dz',
        'nearZoneType',
        'awayFromZoneType',
        'stackedLevels',
        'workstations',
        'exerciseStations',
        'hygieneUnits',
        'medicalPositions',
        'supportedCrewRating',
        'powerOutputKw',
      ];
      for (const f of topPatchFields) {
        if (action[f] !== undefined && rawPatch[f] === undefined) {
          rawPatch[f] = action[f];
        }
      }
      const patch = rawPatch;

      const isPureModuleMove =
        (patch.targetModuleId !== undefined || patch.targetModuleName !== undefined) &&
        patch.length === undefined &&
        patch.width === undefined &&
        patch.height === undefined &&
        patch.meetRequirement !== true &&
        action.targetModuleId === undefined &&
        action.targetModuleName === undefined;

      const target = findZoneMatch(workingDesign, {
        targetZoneId: action.targetZoneId,
        targetZoneType: action.targetZoneType,
        targetZoneName: action.targetZoneName,
        targetModuleId: action.targetModuleId ?? (!isPureModuleMove ? patch.targetModuleId : undefined),
        targetModuleName: action.targetModuleName ?? (!isPureModuleMove ? patch.targetModuleName : undefined),
      });

      if (!target) {
        const zType = normalizeZoneType(action.targetZoneType ?? action.targetZoneName);
        if (zType) {
          const mod =
            findModuleMatch(workingDesign, {
              targetModuleId: patch.targetModuleId,
              targetModuleName: patch.targetModuleName,
            }) ?? workingDesign.modules[0];
          if (mod) {
            const cat = ZONE_CATALOG[zType];
            const l = typeof patch.length === 'number' ? Math.max(1.0, patch.length) : cat.defaultLength;
            const w = typeof patch.width === 'number' ? Math.max(1.0, patch.width) : cat.defaultWidth;
            const h = typeof patch.height === 'number' ? Math.max(1.4, patch.height) : cat.defaultHeight;
            const spot =
              findBestPlacementWithScore(
                workingDesign,
                mod.id,
                zType,
                l,
                w,
                h,
                undefined,
                typeof patch.moveDirection === 'string' ? patch.moveDirection : undefined
              ) ?? { x: 0, z: 0 };
            const created: ZoneSpec = {
              id: `zone-${zType}-${Date.now().toString(36)}`,
              moduleId: mod.id,
              type: zType,
              name: typeof patch.name === 'string' && patch.name.trim() ? patch.name.trim() : cat.label,
              x: spot.x,
              y: 0,
              z: spot.z,
              length: l,
              width: w,
              height: h,
              rotationDeg: 0,
              ...(zType === 'sleep'
                ? {
                    berthConfig: {
                      berthLength: 2.0,
                      berthWidth: 0.9,
                      berthHeight: 1.0,
                      accessClearance: 0.5,
                      allowStacking: true,
                      stackedLevels: patch.stackedLevels === 1 ? 1 : 2,
                    },
                  }
                : {}),
            };
            workingDesign.zones.push(created);
            focusZoneId = created.id;
            focusModuleId = mod.id;
                  executedDescriptions.push(`Created ${created.name} inside ${mod.name}`);
          }
        }
        continue;
      }

      let targetMod =
        findModuleMatch(workingDesign, {
          targetModuleId: patch.targetModuleId,
          targetModuleName: patch.targetModuleName,
        }) ?? workingDesign.modules.find((m) => m.id === target.moduleId);
      let nextModId = targetMod?.id ?? target.moduleId;
      const modChanged = nextModId !== target.moduleId;

      const updated: ZoneSpec = {
        ...structuredClone(target),
        moduleId: nextModId,
      };
      if (typeof patch.name === 'string' && patch.name.trim()) updated.name = patch.name.trim();
      if (typeof patch.length === 'number' && patch.length > 0.6) {
        updated.length = Number(Math.min(18, Math.max(0.8, patch.length)).toFixed(2));
      }
      if (typeof patch.width === 'number' && patch.width > 0.6) {
        updated.width = Number(Math.min(12, Math.max(0.8, patch.width)).toFixed(2));
      }
      if (typeof patch.height === 'number' && patch.height > 1.0) {
        const modEnv = targetMod ? getModuleUsableEnvelope(targetMod) : null;
        const maxH = modEnv ? Math.max(1.4, modEnv.maxHeight) : 6;
        updated.height = Number(Math.min(maxH, Math.max(1.4, patch.height)).toFixed(2));
      }
      if (patch.meetRequirement === true) {
        const crew = Math.max(1, workingDesign.mission.crewSize);
        const days = Math.max(7, workingDesign.mission.durationDays);
        const usableFrac = workingDesign.ruleProfile.thresholds.usableVolumeFraction;
        const minReq = getZoneMinimumRequirements(updated.type, crew, days, usableFrac);
        const modEnv = targetMod ? getModuleUsableEnvelope(targetMod) : null;
        const capH = modEnv ? Math.max(1.8, modEnv.maxHeight) : 2.6;
        updated.height = Number(Math.min(capH, Math.max(updated.height, minReq.minHeightM, 2.25)).toFixed(2));
        const reqArea = Math.max(minReq.minAreaM2 + 0.3, (minReq.minVolumeM3 + 0.4) / (updated.height * usableFrac));
        updated.width = Number(Math.max(updated.width, minReq.minWidthM, Math.min(2.4, Math.sqrt(reqArea * 0.72))).toFixed(2));
        updated.length = Number(Math.max(updated.length, minReq.minLengthM, reqArea / updated.width).toFixed(2));
      }
      if (
        patch.rotationDeg === 0 ||
        patch.rotationDeg === 90 ||
        patch.rotationDeg === 180 ||
        patch.rotationDeg === 270
      ) {
        updated.rotationDeg = patch.rotationDeg;
      }
      if (typeof patch.locked === 'boolean') updated.locked = patch.locked;
      if (patch.stackedLevels === 1 || patch.stackedLevels === 2) {
        updated.berthConfig = {
          berthLength: updated.berthConfig?.berthLength ?? 2.0,
          berthWidth: updated.berthConfig?.berthWidth ?? 0.9,
          berthHeight: updated.berthConfig?.berthHeight ?? 1.0,
          accessClearance: updated.berthConfig?.accessClearance ?? 0.5,
          allowStacking: patch.stackedLevels === 2,
          stackedLevels: patch.stackedLevels,
        };
      }
      if (typeof patch.workstations === 'number') updated.workstations = Math.max(1, Math.round(patch.workstations));
      if (typeof patch.exerciseStations === 'number') updated.exerciseStations = Math.max(1, Math.round(patch.exerciseStations));
      if (typeof patch.hygieneUnits === 'number') updated.hygieneUnits = Math.max(1, Math.round(patch.hygieneUnits));
      if (typeof patch.medicalPositions === 'number') updated.medicalPositions = Math.max(1, Math.round(patch.medicalPositions));
      if (typeof patch.supportedCrewRating === 'number') updated.supportedCrewRating = Math.max(1, Math.round(patch.supportedCrewRating));
      if (typeof patch.powerOutputKw === 'number') updated.powerOutputKw = Math.max(0.5, Number(patch.powerOutputKw.toFixed(1)));

      // If requested zone footprint exceeds the parent module envelope, expand the parent module cleanly first
      if (targetMod) {
        const eff = getEffectiveDimensions(updated);
        const env = getModuleUsableEnvelope(targetMod);
        if (eff.effLength > env.halfLength * 2 - 0.12 || eff.effWidth > env.halfWidth * 2 - 0.12) {
          targetMod = expandModuleWithNeighbors(
            workingDesign,
            nextModId,
            Math.max(targetMod.length, eff.effLength + 1.4),
            Math.max(targetMod.width, eff.effWidth + 1.3),
            targetMod.height
          ) ?? targetMod;
        }
      }

      const hasAbsCoords = typeof patch.x === 'number' || typeof patch.z === 'number';
      const hasRelShift = typeof patch.dx === 'number' || typeof patch.dz === 'number';
      const nearZoneType = normalizeZoneType(patch.nearZoneType);
      const awayZoneType = normalizeZoneType(patch.awayFromZoneType);
      const nearZone = nearZoneType
        ? workingDesign.zones.find((z) => z.type === nearZoneType && z.id !== updated.id)
        : undefined;
      const awayZone = awayZoneType
        ? workingDesign.zones.find((z) => z.type === awayZoneType && z.id !== updated.id)
        : undefined;

      let needsModuleRepack = false;

      if (hasAbsCoords || hasRelShift) {
        const wantX =
          typeof patch.x === 'number'
            ? patch.x
            : updated.x + (typeof patch.dx === 'number' ? patch.dx : 0);
        const wantZ =
          typeof patch.z === 'number'
            ? patch.z
            : updated.z + (typeof patch.dz === 'number' ? patch.dz : 0);
        updated.x = Number(wantX.toFixed(2));
        updated.z = Number(wantZ.toFixed(2));

        // First try keeping the exact target by gently nudging conflicting unlocked neighbors
        if (!nudgeConflictingNeighbors(workingDesign, updated)) {
          const nearest = findNearestValidPlacement(workingDesign, nextModId, updated, wantX, wantZ);
          if (nearest) {
            updated.x = nearest.x;
            updated.z = nearest.z;
          } else {
            needsModuleRepack = true;
          }
        }
      } else if (
        modChanged ||
        typeof patch.moveDirection === 'string' ||
        nearZone ||
        awayZone
      ) {
        const spot = findBestPlacementWithScore(
          workingDesign,
          nextModId,
          updated.type,
          updated.length,
          updated.width,
          updated.height,
          updated.id,
          typeof patch.moveDirection === 'string' ? patch.moveDirection : undefined,
          nearZone,
          awayZone
        );
        if (spot) {
          updated.x = spot.x;
          updated.z = spot.z;
        } else {
          needsModuleRepack = true;
        }
      } else if (targetMod) {
        const inside = isZoneInsideModule(updated, targetMod).valid;
        const ub = getZoneLocalBounds3D(updated);
        const overlaps = workingDesign.zones.some(
          (other) =>
            other.id !== updated.id &&
            other.moduleId === updated.moduleId &&
            boxesOverlap3D(ub, getZoneLocalBounds3D(other))
        );
        const testZonesDesign: HabitatDesign = {
          ...workingDesign,
          zones: workingDesign.zones.map((z) => (z.id === updated.id ? updated : z)),
        };
        const blocksHatch = detectHatchObstructions(testZonesDesign).some((o) =>
          o.obstructingZoneIds.includes(updated.id)
        );
        const walkCheck = evaluateModuleInteriorConnectivity(testZonesDesign, nextModId);
        const breaksWalkway = Boolean(walkCheck && !walkCheck.fullyConnected);

        if (!inside || overlaps || blocksHatch || breaksWalkway) {
          if (blocksHatch || breaksWalkway || !nudgeConflictingNeighbors(workingDesign, updated)) {
            const safeSpot = findBestPlacementWithScore(
              workingDesign,
              nextModId,
              updated.type,
              updated.length,
              updated.width,
              updated.height,
              updated.id
            ) ?? findNearestValidPlacement(
              workingDesign,
              nextModId,
              updated,
              updated.x,
              updated.z
            );
            if (safeSpot) {
              updated.x = safeSpot.x;
              updated.z = safeSpot.z;
            } else {
              needsModuleRepack = true;
            }
          }
        }
      }

      workingDesign.zones = workingDesign.zones.map((z) => (z.id === updated.id ? updated : z));

      // If the enlarged/moved zone couldn't fit alongside existing rooms, cleanly repack & expand the module (or add a module if still tight)
      if (needsModuleRepack) {
        const repacked = repackModuleZonesCleanly(workingDesign, nextModId);
        if (!repacked) {
          const fallbackHost = workingDesign.modules.find((m) => m.id !== nextModId && !m.damaged && !m.isolated);
          if (fallbackHost) {
            const altSpot = findBestPlacementWithScore(
              workingDesign,
              fallbackHost.id,
              updated.type,
              updated.length,
              updated.width,
              updated.height,
              updated.id
            );
            if (altSpot) {
              updated.moduleId = fallbackHost.id;
              updated.x = altSpot.x;
              updated.z = altSpot.z;
              nextModId = fallbackHost.id;
              workingDesign.zones = workingDesign.zones.map((z) => (z.id === updated.id ? updated : z));
            }
          }
        }
        const finalMod = workingDesign.modules.find((m) => m.id === nextModId);
        targetMod = finalMod ?? targetMod;
      }

      const finalZone = workingDesign.zones.find((z) => z.id === updated.id) ?? updated;
      focusZoneId = finalZone.id;
      focusModuleId = finalZone.moduleId;
      executedDescriptions.push(
        `Updated ${finalZone.name} (${finalZone.length}×${finalZone.width}×${finalZone.height} m in ${targetMod?.name ?? 'module'})`
      );
    } else if (action.type === 'add_zone') {
      const zType = normalizeZoneType(action.zoneType) ?? 'sleep';
      const cat = ZONE_CATALOG[zType];
      const mod =
        findModuleMatch(workingDesign, {
          targetModuleId: action.targetModuleId,
          targetModuleName: action.targetModuleName,
        }) ?? workingDesign.modules[0];
      if (!mod) continue;

      const l =
        typeof action.length === 'number' && action.length > 0.8
          ? Number(action.length.toFixed(2))
          : cat.defaultLength;
      const w =
        typeof action.width === 'number' && action.width > 0.8
          ? Number(action.width.toFixed(2))
          : cat.defaultWidth;
      const h =
        typeof action.height === 'number' && action.height > 1.2
          ? Number(action.height.toFixed(2))
          : cat.defaultHeight;

      const draftZone: ZoneSpec = {
        id: `zone-${zType}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        moduleId: mod.id,
        type: zType,
        name: typeof action.name === 'string' && action.name.trim() ? action.name.trim() : cat.label,
        x: 0,
        y: 0,
        z: 0,
        length: l,
        width: w,
        height: h,
        rotationDeg:
          action.rotationDeg === 90 || action.rotationDeg === 180 || action.rotationDeg === 270
            ? action.rotationDeg
            : 0,
      };
      let spot =
        typeof action.x === 'number' || typeof action.z === 'number'
          ? findNearestValidPlacement(
              workingDesign,
              mod.id,
              draftZone,
              typeof action.x === 'number' ? action.x : 0,
              typeof action.z === 'number' ? action.z : 0
            )
          : findBestPlacementWithScore(
              workingDesign,
              mod.id,
              zType,
              l,
              w,
              h,
              undefined,
              typeof action.moveDirection === 'string' ? action.moveDirection : undefined
            );

      if (!spot) {
        repackModuleZonesCleanly(workingDesign, mod.id);
        spot = findBestPlacementWithScore(
          workingDesign,
          mod.id,
          zType,
          l,
          w,
          h,
          undefined,
          typeof action.moveDirection === 'string' ? action.moveDirection : undefined
        );
      }
      if (!spot) {
        const currentMod = workingDesign.modules.find((m) => m.id === mod.id) ?? mod;
        expandModuleWithNeighbors(
          workingDesign,
          mod.id,
          currentMod.length + l + 0.8,
          Math.max(currentMod.width, w + 1.4),
          Math.max(currentMod.height, h + 0.5)
        );
        repackModuleZonesCleanly(workingDesign, mod.id);
        spot = findBestPlacementWithScore(workingDesign, mod.id, zType, l, w, h);
      }

      const stackedLvls = action.stackedLevels === 1 ? 1 : 2;
      const newZone: ZoneSpec = {
        ...draftZone,
        x: spot?.x ?? 0,
        z: spot?.z ?? 0,
        ...(zType === 'sleep'
          ? {
              berthConfig: {
                berthLength: 2.0,
                berthWidth: 0.9,
                berthHeight: 1.0,
                accessClearance: 0.5,
                allowStacking: stackedLvls === 2,
                stackedLevels: stackedLvls,
              },
            }
          : {}),
        ...(typeof action.workstations === 'number' ? { workstations: Math.max(1, Math.round(action.workstations)) } : {}),
        ...(typeof action.exerciseStations === 'number' ? { exerciseStations: Math.max(1, Math.round(action.exerciseStations)) } : {}),
        ...(typeof action.hygieneUnits === 'number' ? { hygieneUnits: Math.max(1, Math.round(action.hygieneUnits)) } : {}),
        ...(typeof action.medicalPositions === 'number' ? { medicalPositions: Math.max(1, Math.round(action.medicalPositions)) } : {}),
        ...(zType === 'life_support'
          ? {
              supportedCrewRating:
                typeof action.supportedCrewRating === 'number'
                  ? Math.max(1, Math.round(action.supportedCrewRating))
                  : workingDesign.mission.crewSize,
            }
          : {}),
        ...(zType === 'power'
          ? {
              powerOutputKw:
                typeof action.powerOutputKw === 'number'
                  ? Math.max(0.5, Number(action.powerOutputKw.toFixed(1)))
                  : workingDesign.mission.crewSize * 2,
            }
          : {}),
      };
      workingDesign.zones.push(newZone);
      focusZoneId = newZone.id;
      focusModuleId = mod.id;
      executedDescriptions.push(`Added ${newZone.name} to ${mod.name}`);
    } else if (action.type === 'delete_zone') {
      const target = findZoneMatch(workingDesign, {
        targetZoneId: action.targetZoneId,
        targetZoneType: action.targetZoneType,
        targetZoneName: action.targetZoneName,
        targetModuleId: action.targetModuleId,
        targetModuleName: action.targetModuleName,
      });
      if (!target) continue;
      workingDesign.zones = workingDesign.zones.filter((z) => z.id !== target.id);
      executedDescriptions.push(`Removed ${target.name}`);
    } else if (action.type === 'add_module') {
      const intendedZoneTypes: ZoneType[] = Array.isArray(action.zones)
        ? action.zones
            .map((z) =>
              z && typeof z === 'object'
                ? normalizeZoneType((z as Record<string, unknown>).zoneType ?? (z as Record<string, unknown>).type)
                : null
            )
            .filter((z): z is ZoneType => z !== null)
        : [];
      const shape = pickPreferredModuleShape(workingDesign, action.shape, intendedZoneTypes);
      const requestedSide = normalizeAttachSide(action.side);
      const gap = typeof action.gap === 'number' ? Math.max(0.4, Math.min(10, action.gap)) : 2.0;
      const attached = action.attached !== false;
      const anchor =
        findModuleMatch(workingDesign, {
          targetModuleId: action.anchorModuleId,
          targetModuleName: action.anchorModuleName,
        }) ?? workingDesign.modules[workingDesign.modules.length - 1];
      const modIdx = workingDesign.modules.length + 1;

      let newLen =
        typeof action.length === 'number' && action.length >= 3
          ? Number(Math.min(24, action.length).toFixed(2))
          : shape === 'spherical'
          ? 7.0
          : shape === 'square'
          ? 6.8
          : 8.5;
      let newWid =
        typeof action.width === 'number' && action.width >= 2.5
          ? Number(Math.min(16, action.width).toFixed(2))
          : shape === 'spherical' || shape === 'square'
          ? newLen
          : 4.8;
      let newHei =
        typeof action.height === 'number' && action.height >= 2.5
          ? Number(Math.min(12, action.height).toFixed(2))
          : shape === 'spherical'
          ? newLen
          : 4.8;
      if (shape === 'spherical') {
        newWid = newLen;
        newHei = newLen;
      }

      const side: ModuleAttachSide = anchor
        ? findClearAttachSide(
            workingDesign,
            anchor,
            { length: newLen, width: newWid },
            gap,
            requestedSide
          )
        : requestedSide ?? 'right';

      const pos =
        typeof action.x === 'number' || typeof action.z === 'number'
          ? {
              x: typeof action.x === 'number' ? Number(action.x.toFixed(2)) : 0,
              z: typeof action.z === 'number' ? Number(action.z.toFixed(2)) : 0,
            }
          : anchor
          ? computeModulePositionForSide(anchor, { length: newLen, width: newWid }, side, gap)
          : { x: 0, z: 0 };

      const newMod: ModuleSpec = {
        id: `mod-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 4)}`,
        name:
          typeof action.name === 'string' && action.name.trim()
            ? action.name.trim()
            : `Module ${String.fromCharCode(64 + modIdx)}`,
        shape,
        length: newLen,
        width: newWid,
        height: newHei,
        x: pos.x,
        y: 0,
        z: pos.z,
      };
      workingDesign.modules.push(newMod);
      workingDesign.mission.shape = 'modular';

      if (anchor) {
        applyRepositionModule(workingDesign, newMod.id, anchor.id, side, gap, attached);
      }
      workingDesign.hatches.push({
        id: `hatch-${newMod.id}-exit`,
        moduleId: newMod.id,
        name: `${newMod.name} External Exit`,
        kind: 'external_exit',
        wall: side === 'left' ? 'west' : side === 'back' ? 'north' : side === 'front' ? 'south' : 'east',
        offset: 0,
        width: 1.2,
        clearanceDepth: 1.2,
        status: 'open',
      });

      // Optionally populate initial zones inside the newly added module
      if (Array.isArray(action.zones)) {
        for (const zReq of action.zones) {
          if (!zReq || typeof zReq !== 'object') continue;
          const zr = zReq as Record<string, unknown>;
          const zt = normalizeZoneType(zr.zoneType ?? zr.type);
          if (!zt) continue;
          const cat = ZONE_CATALOG[zt];
          const zl = typeof zr.length === 'number' && zr.length > 0.8 ? zr.length : cat.defaultLength;
          const zw = typeof zr.width === 'number' && zr.width > 0.8 ? zr.width : cat.defaultWidth;
          const zh = typeof zr.height === 'number' && zr.height > 1.2 ? zr.height : cat.defaultHeight;
          let zSpot = findBestPlacementWithScore(
            workingDesign,
            newMod.id,
            zt,
            zl,
            zw,
            zh,
            undefined,
            typeof zr.moveDirection === 'string' ? zr.moveDirection : undefined
          );
          if (!zSpot) {
            const cur = workingDesign.modules.find((m) => m.id === newMod.id) ?? newMod;
            expandModuleWithNeighbors(workingDesign, newMod.id, cur.length + zl + 0.8, Math.max(cur.width, zw + 1.2));
            repackModuleZonesCleanly(workingDesign, newMod.id);
            zSpot = findBestPlacementWithScore(workingDesign, newMod.id, zt, zl, zw, zh);
          }
          workingDesign.zones.push({
            id: `zone-${zt}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
            moduleId: newMod.id,
            type: zt,
            name: typeof zr.name === 'string' && zr.name.trim() ? zr.name.trim() : cat.label,
            x: zSpot?.x ?? 0,
            y: 0,
            z: zSpot?.z ?? 0,
            length: zl,
            width: zw,
            height: zh,
            rotationDeg: 0,
            ...(zt === 'sleep'
              ? {
                  berthConfig: {
                    berthLength: 2.0,
                    berthWidth: 0.9,
                    berthHeight: 1.0,
                    accessClearance: 0.5,
                    allowStacking: true,
                    stackedLevels: 2,
                  },
                }
              : {}),
            ...(zt === 'life_support' ? { supportedCrewRating: workingDesign.mission.crewSize } : {}),
            ...(zt === 'power' ? { powerOutputKw: workingDesign.mission.crewSize * 2 } : {}),
          });
        }
      }

      focusModuleId = newMod.id;
      executedDescriptions.push(`Added ${newMod.name} (${newMod.shape}, ${newMod.length}×${newMod.width}m) on ${side}`);
    } else if (action.type === 'update_module') {
      const mod =
        findModuleMatch(workingDesign, {
          targetModuleId: action.targetModuleId,
          targetModuleName: action.targetModuleName,
        }) ?? workingDesign.modules[0];
      if (!mod) continue;
      const patch =
        action.patch && typeof action.patch === 'object'
          ? (action.patch as Record<string, unknown>)
          : {};
      if (patch.rotate90 === true) {
        const rotRes = rotateModule90(workingDesign, mod.id);
        if (rotRes.ok) {
          focusModuleId = mod.id;
          executedDescriptions.push(rotRes.desc);
        }
        continue;
      }
      const nextMod: ModuleSpec = { ...mod };
      if (typeof patch.name === 'string' && patch.name.trim()) nextMod.name = patch.name.trim();
      if (typeof patch.length === 'number' && patch.length >= 3) nextMod.length = Number(Math.min(26, patch.length).toFixed(2));
      if (typeof patch.width === 'number' && patch.width >= 2.5) nextMod.width = Number(Math.min(16, patch.width).toFixed(2));
      if (typeof patch.height === 'number' && patch.height >= 2.5) nextMod.height = Number(Math.min(12, patch.height).toFixed(2));
      if (
        patch.shape === 'cylindrical' ||
        patch.shape === 'rectangular' ||
        patch.shape === 'square' ||
        patch.shape === 'spherical'
      ) {
        nextMod.shape = patch.shape;
        if (patch.shape === 'square' && typeof patch.width !== 'number') {
          nextMod.width = nextMod.length;
        } else if (patch.shape === 'spherical') {
          const diam = Number(Math.max(4.5, Math.min(14, nextMod.length)).toFixed(2));
          nextMod.length = diam;
          nextMod.width = diam;
          nextMod.height = diam;
        }
      }
      if (typeof patch.isolated === 'boolean') nextMod.isolated = patch.isolated;
      if (typeof patch.damaged === 'boolean') nextMod.damaged = patch.damaged;

      const moved =
        typeof patch.x === 'number' ||
        typeof patch.z === 'number' ||
        typeof patch.dx === 'number' ||
        typeof patch.dz === 'number';
      if (typeof patch.x === 'number') nextMod.x = Number(patch.x.toFixed(2));
      else if (typeof patch.dx === 'number') nextMod.x = Number((mod.x + patch.dx).toFixed(2));
      if (typeof patch.z === 'number') nextMod.z = Number(patch.z.toFixed(2));
      else if (typeof patch.dz === 'number') nextMod.z = Number((mod.z + patch.dz).toFixed(2));

      const resized =
        nextMod.length !== mod.length ||
        nextMod.width !== mod.width ||
        nextMod.height !== mod.height ||
        nextMod.shape !== mod.shape;

      workingDesign.modules = workingDesign.modules.map((m) => (m.id === nextMod.id ? nextMod : m));

      // Keep attached neighbors separated & tunnel lengths accurate if resized or moved
      if (resized) {
        for (const conn of workingDesign.connections) {
          if (conn.fromModuleId !== nextMod.id && conn.toModuleId !== nextMod.id) continue;
          const neighborId = conn.fromModuleId === nextMod.id ? conn.toModuleId : conn.fromModuleId;
          const neighbor = workingDesign.modules.find((m) => m.id === neighborId);
          if (neighbor && modulesOverlap2D(nextMod, neighbor, 0.35)) {
            const dx = neighbor.x - nextMod.x;
            const dz = neighbor.z - nextMod.z;
            const side: ModuleAttachSide =
              Math.abs(dx) >= Math.abs(dz) ? (dx < 0 ? 'left' : 'right') : dz >= 0 ? 'front' : 'back';
            applyRepositionModule(workingDesign, neighbor.id, nextMod.id, side, Math.max(1.2, conn.tunnelLength), conn.status === 'open');
          }
        }
        syncModuleConnections(workingDesign, nextMod.id);

        // Snap any interior zones back inside if module shrank or changed to spherical/square
        let needsRepack = false;
        for (const z of workingDesign.zones.filter((item) => item.moduleId === nextMod.id)) {
          if (!isZoneInsideModule(z, nextMod).valid) {
            const env = getModuleUsableEnvelope(nextMod);
            const fitLen = Math.min(z.length, Math.max(1.2, env.halfLength * 1.6));
            const fitWid = Math.min(z.width, Math.max(1.2, env.halfWidth * 1.5));
            const probe: ZoneSpec = { ...z, length: fitLen, width: fitWid };
            const spot = findNearestValidPlacement(workingDesign, nextMod.id, probe, z.x, z.z);
            if (spot) {
              workingDesign.zones = workingDesign.zones.map((item) =>
                item.id === z.id ? { ...probe, x: spot.x, z: spot.z } : item
              );
            } else {
              needsRepack = true;
            }
          }
        }
        if (needsRepack) {
          repackModuleZonesCleanly(workingDesign, nextMod.id);
        }
      } else if (moved) {
        syncModuleConnections(workingDesign, nextMod.id);
      }

      const relSide = normalizeAttachSide(patch.side);
      if (relSide) {
        const anchorMod =
          findModuleMatch(workingDesign, {
            targetModuleId: patch.anchorModuleId,
            targetModuleName: patch.anchorModuleName,
          }) ?? workingDesign.modules.find((m) => m.id !== nextMod.id);
        if (anchorMod && anchorMod.id !== nextMod.id) {
          applyRepositionModule(
            workingDesign,
            nextMod.id,
            anchorMod.id,
            relSide,
            typeof patch.gap === 'number' ? patch.gap : 2.0,
            patch.attached !== false
          );
        }
      }

      focusModuleId = nextMod.id;
      executedDescriptions.push(
        moved
          ? `Moved ${nextMod.name} to (${nextMod.x}, ${nextMod.z})`
          : `Updated ${nextMod.name} (${nextMod.shape}, ${nextMod.length}×${nextMod.width}×${nextMod.height}m)`
      );
    } else if (action.type === 'delete_module') {
      if (workingDesign.modules.length <= 1) continue;
      const mod = findModuleMatch(workingDesign, {
        targetModuleId: action.targetModuleId,
        targetModuleName: action.targetModuleName,
      });
      if (!mod) continue;
      workingDesign.modules = workingDesign.modules.filter((m) => m.id !== mod.id);
      workingDesign.zones = workingDesign.zones.filter((z) => z.moduleId !== mod.id);
      workingDesign.hatches = workingDesign.hatches.filter((h) => h.moduleId !== mod.id);
      workingDesign.connections = workingDesign.connections.filter(
        (c) => c.fromModuleId !== mod.id && c.toModuleId !== mod.id
      );
      focusModuleId = workingDesign.modules[0]?.id;
      executedDescriptions.push(`Removed ${mod.name}`);
    } else if (action.type === 'update_hatch') {
      const mod = findModuleMatch(workingDesign, {
        targetModuleId: action.targetModuleId,
        targetModuleName: action.targetModuleName,
      });
      const hatch =
        workingDesign.hatches.find((h) => h.id === action.targetHatchId) ??
        workingDesign.hatches.find(
          (h) =>
            (!mod || h.moduleId === mod.id) &&
            (!action.kind || h.kind === action.kind)
        );
      if (!hatch) continue;
      const updatedHatch: HatchSpec = { ...hatch };
      if (
        action.wall === 'north' ||
        action.wall === 'south' ||
        action.wall === 'east' ||
        action.wall === 'west'
      ) {
        updatedHatch.wall = action.wall;
      }
      if (typeof action.offset === 'number') updatedHatch.offset = Number(action.offset.toFixed(2));
      if (action.status === 'open' || action.status === 'closed') {
        updatedHatch.status = action.status;
      }
      workingDesign.hatches = workingDesign.hatches.map((h) =>
        h.id === updatedHatch.id ? updatedHatch : h
      );
      focusModuleId = updatedHatch.moduleId;
      executedDescriptions.push(
        `Updated hatch ${updatedHatch.name} (${updatedHatch.wall} wall, ${updatedHatch.status})`
      );
    } else if (action.type === 'add_external_exit') {
      const mod =
        findModuleMatch(workingDesign, {
          targetModuleId: action.targetModuleId,
          targetModuleName: action.targetModuleName,
        }) ?? workingDesign.modules[0];
      if (!mod) continue;
      const wall: HatchSpec['wall'] =
        action.wall === 'north' || action.wall === 'south' || action.wall === 'east' || action.wall === 'west'
          ? action.wall
          : 'east';
      workingDesign.hatches.push({
        id: `hatch-exit-${Date.now().toString(36)}`,
        moduleId: mod.id,
        name: `External Exit (${wall.toUpperCase()})`,
        kind: 'external_exit',
        wall,
        offset: 0,
        width: 1.2,
        clearanceDepth: 1.2,
        status: 'open',
      });
      focusModuleId = mod.id;
      executedDescriptions.push(`Added external exit on ${mod.name} (${wall} wall)`);
    } else if (action.type === 'apply_fixes' || action.type === 'improve_all') {
      const scope =
        action.type === 'improve_all'
          ? 'all_conflicts'
          : typeof action.fixScope === 'string'
          ? action.fixScope
          : 'all_conflicts';
      const improved = improveAllHabitatConflicts(workingDesign, { scope });
      workingDesign = improved.design;
      executedDescriptions.push(...improved.executedSteps);
    } else if (action.type === 'maximize_score') {
      const maxRes = maximizeScoreDesign(workingDesign);
      workingDesign = maxRes.design;
      executedDescriptions.push(...maxRes.executedSteps);
    } else if (action.type === 'auto_optimize') {
      const priority: DesignPriority =
        action.priority === 'space_efficiency' ||
        action.priority === 'crew_comfort' ||
        action.priority === 'safety_redundancy' ||
        action.priority === 'balanced'
          ? action.priority
          : workingDesign.mission.priority;
      const candidates = generateCandidateLayouts(workingDesign, priority);
      if (candidates[0]) {
        workingDesign = candidates[0].design;
        executedDescriptions.push(
          `Optimized layout (${candidates[0].label} → ${candidates[0].score.overallScore}%)`
        );
      }
    } else if (action.type === 'update_mission') {
      const patch =
        action.patch && typeof action.patch === 'object'
          ? (action.patch as Record<string, unknown>)
          : {};
      const nextMission = { ...workingDesign.mission };
      if (typeof patch.crewSize === 'number' && patch.crewSize >= 1) {
        nextMission.crewSize = Math.min(24, Math.max(1, Math.round(patch.crewSize)));
      }
      if (typeof patch.durationDays === 'number' && patch.durationDays >= 1) {
        nextMission.durationDays = Math.min(1200, Math.max(1, Math.round(patch.durationDays)));
      }
      if (patch.environment === 'orbit' || patch.environment === 'moon' || patch.environment === 'mars') {
        nextMission.environment = patch.environment as EnvironmentType;
      }
      if (
        patch.priority === 'balanced' ||
        patch.priority === 'space_efficiency' ||
        patch.priority === 'crew_comfort' ||
        patch.priority === 'safety_redundancy'
      ) {
        nextMission.priority = patch.priority;
      }
      workingDesign.mission = nextMission;
      executedDescriptions.push(
        `Updated mission (${nextMission.crewSize} crew · ${nextMission.durationDays} days · ${nextMission.environment})`
      );
    }
  }

  const changedDesign = serializeHabitatState(workingDesign) !== initialSnap;
  if (changedDesign) {
    store.replaceDesign(workingDesign, true, { markUnsaved: true });
  }

  for (const action of actions) {
    if (action.type === 'focus_view') {
      if (action.tab === 'edit' || action.tab === 'analysis' || action.tab === 'overview') {
        store.setActiveTab(action.tab as WorkspaceTab);
      }
      if (action.viewportMode === '2d' || action.viewportMode === '3d') {
        store.setViewportMode(action.viewportMode as ViewportRenderMode);
      }
      if (
        action.view3DStyle === 'cutaway' ||
        action.view3DStyle === 'exterior' ||
        action.view3DStyle === 'exploded'
      ) {
        store.setView3DStyle(action.view3DStyle as View3DStyle);
      }
      const zType = normalizeZoneType(action.selectZoneType);
      if (zType) {
        const z = useHabitatStore.getState().design.zones.find((item) => item.type === zType);
        if (z) focusZoneId = z.id;
      }
      if (typeof action.selectModuleId === 'string') {
        focusModuleId = action.selectModuleId;
      }
    }
  }

  if (focusZoneId) {
    store.selectZone(focusZoneId);
  } else if (focusModuleId) {
    store.selectModule(focusModuleId);
  }

  const afterScoreObj = useHabitatStore.getState().score;

  return {
    executedDescriptions,
    beforeScore,
    afterScore: afterScoreObj.overallScore,
    beforeStatus,
    afterStatus: afterScoreObj.status,
    focusZoneId,
    focusModuleId,
    changedDesign,
  };
}
