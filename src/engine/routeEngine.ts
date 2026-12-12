import {
  detectHatchObstructions,
  edgeDistance2D,
  getHatchLocalClearanceBox,
  getModuleUsableEnvelope,
  getZoneLocalBounds3D,
} from '@/src/engine/geometryEngine';
import { HabitatDesign, HatchSpec, ModuleSpec, RouteCheckResult, ZoneSpec } from '@/src/types/habitat';

export interface ModuleInteriorBlockage {
  moduleId: string;
  moduleName: string;
  blockingZoneIds: string[];
  blockingZoneNames: string[];
  unreachableZoneIds: string[];
  unreachableZoneNames: string[];
  severedHatchIds: string[];
  severedHatchNames: string[];
  summary: string;
}

interface ModuleWalkabilityResult {
  /** For each open hatch id -> set of walkable component IDs touching its interior entry */
  hatchComps: Map<string, Set<number>>;
  /** For each zone id in this module -> set of walkable component IDs touching its perimeter */
  zoneComps: Map<string, Set<number>>;
  /** True if all open hatches and all zones in this module share a single connected walkable region */
  fullyConnected: boolean;
  unreachableZoneIds: string[];
  severedHatchIds: string[];
}

function analyzeModuleWalkability(
  mod: ModuleSpec,
  zones: ZoneSpec[],
  hatches: HatchSpec[],
  blockedHatchIds: Set<string>,
  minHatchClearance: number
): ModuleWalkabilityResult {
  const env = getModuleUsableEnvelope(mod);
  const step = 0.22;
  const crewRadius = 0.29;
  const wallMargin = 0.22;

  const minX = -env.halfLength + 0.08;
  const maxX = env.halfLength - 0.08;
  const minZ = -env.halfWidth + 0.08;
  const maxZ = env.halfWidth - 0.08;

  const xs: number[] = [];
  const zs: number[] = [];
  // Build symmetric grid around 0 so x=0 and z=0 lie cleanly on cell centers
  const nxHalf = Math.max(1, Math.floor((maxX - 0.01) / step));
  const nzHalf = Math.max(1, Math.floor((maxZ - 0.01) / step));
  for (let i = -nxHalf; i <= nxHalf; i++) {
    const val = Number((i * step).toFixed(3));
    if (val >= minX && val <= maxX) xs.push(val);
  }
  for (let j = -nzHalf; j <= nzHalf; j++) {
    const val = Number((j * step).toFixed(3));
    if (val >= minZ && val <= maxZ) zs.push(val);
  }

  const nx = xs.length;
  const nz = zs.length;

  const openHatches = hatches.filter((h) => h.moduleId === mod.id && !blockedHatchIds.has(h.id));

  // Entry anchor point just inside each open hatch
  const hatchAnchors = openHatches.map((h) => {
    let ax = h.offset;
    let az = 0;
    if (h.wall === 'west') {
      ax = -env.halfLength + 0.45;
      az = h.offset;
    } else if (h.wall === 'east') {
      ax = env.halfLength - 0.45;
      az = h.offset;
    } else if (h.wall === 'north') {
      ax = h.offset;
      az = -env.halfWidth + 0.45;
    } else {
      ax = h.offset;
      az = env.halfWidth - 0.45;
    }
    return { hatch: h, ax, az };
  });

  // Identify external_exit hatches directly serviced by an airlock vestibule zone
  const airlockExitMap = new Map<string, ZoneSpec>();
  for (const h of openHatches) {
    if (h.kind !== 'external_exit') continue;
    const hBox = getHatchLocalClearanceBox(h, mod, minHatchClearance);
    const matchingAirlock = zones.find(
      (z) => z.type === 'airlock' && edgeDistance2D(getZoneLocalBounds3D(z), hBox) < 0.35
    );
    if (matchingAirlock) {
      airlockExitMap.set(h.id, matchingAirlock);
    }
  }

  const zoneBounds = zones.map((z) => ({
    zone: z,
    bounds: getZoneLocalBounds3D(z),
  }));

  const walkable = new Uint8Array(nx * nz);
  for (let ix = 0; ix < nx; ix++) {
    const x = xs[ix];
    for (let iz = 0; iz < nz; iz++) {
      const z = zs[iz];
      const nearAnyHatch = hatchAnchors.some(
        (ha) => Math.hypot(x - ha.ax, z - ha.az) <= 0.85
      );

      // Respect hull perimeter margin (except near hatch portals)
      if (!nearAnyHatch) {
        if (
          x < -env.halfLength + wallMargin ||
          x > env.halfLength - wallMargin ||
          z < -env.halfWidth + wallMargin ||
          z > env.halfWidth - wallMargin
        ) {
          continue;
        }
        if (mod.shape === 'spherical') {
          if (Math.hypot(x, z) > env.halfWidth - wallMargin) continue;
        }
      }

      // Blocked by any zone footprint + crew shoulder radius
      let hitZone = false;
      for (let k = 0; k < zoneBounds.length; k++) {
        const b = zoneBounds[k].bounds;
        if (
          x > b.minX - crewRadius &&
          x < b.maxX + crewRadius &&
          z > b.minZ - crewRadius &&
          z < b.maxZ + crewRadius
        ) {
          hitZone = true;
          break;
        }
      }
      if (!hitZone) {
        walkable[ix * nz + iz] = 1;
      }
    }
  }

  // Connected component labeling via 4-way BFS
  const compId = new Int32Array(nx * nz).fill(-1);
  let nextComp = 0;
  const qx = new Int32Array(nx * nz);
  const qz = new Int32Array(nx * nz);

  for (let ix = 0; ix < nx; ix++) {
    for (let iz = 0; iz < nz; iz++) {
      const idx = ix * nz + iz;
      if (walkable[idx] === 1 && compId[idx] === -1) {
        const cid = nextComp++;
        compId[idx] = cid;
        let head = 0;
        let tail = 0;
        qx[tail] = ix;
        qz[tail] = iz;
        tail++;
        while (head < tail) {
          const cx = qx[head];
          const cz = qz[head];
          head++;
          const neighbors = [
            [cx - 1, cz],
            [cx + 1, cz],
            [cx, cz - 1],
            [cx, cz + 1],
          ];
          for (let n = 0; n < 4; n++) {
            const nxIdx = neighbors[n][0];
            const nzIdx = neighbors[n][1];
            if (nxIdx < 0 || nxIdx >= nx || nzIdx < 0 || nzIdx >= nz) continue;
            const nFlat = nxIdx * nz + nzIdx;
            if (walkable[nFlat] === 1 && compId[nFlat] === -1) {
              compId[nFlat] = cid;
              qx[tail] = nxIdx;
              qz[tail] = nzIdx;
              tail++;
            }
          }
        }
      }
    }
  }

  // Map each open hatch to walkable component IDs
  const hatchComps = new Map<string, Set<number>>();
  for (const ha of hatchAnchors) {
    const set = new Set<number>();
    const airlockZone = airlockExitMap.get(ha.hatch.id);
    const alBounds = airlockZone ? getZoneLocalBounds3D(airlockZone) : null;

    for (let ix = 0; ix < nx; ix++) {
      const x = xs[ix];
      for (let iz = 0; iz < nz; iz++) {
        const cid = compId[ix * nz + iz];
        if (cid < 0) continue;
        const z = zs[iz];
        if (Math.hypot(x - ha.ax, z - ha.az) <= 0.95) {
          set.add(cid);
        } else if (alBounds) {
          const dx = Math.max(0, alBounds.minX - x, x - alBounds.maxX);
          const dz = Math.max(0, alBounds.minZ - z, z - alBounds.maxZ);
          if (Math.hypot(dx, dz) <= 0.56) {
            set.add(cid);
          }
        }
      }
    }
    hatchComps.set(ha.hatch.id, set);
  }

  // Map each zone to walkable component IDs touching its access perimeter
  const zoneComps = new Map<string, Set<number>>();
  for (const zb of zoneBounds) {
    const set = new Set<number>();
    const b = zb.bounds;
    for (let ix = 0; ix < nx; ix++) {
      const x = xs[ix];
      if (x < b.minX - 0.56 || x > b.maxX + 0.56) continue;
      for (let iz = 0; iz < nz; iz++) {
        const cid = compId[ix * nz + iz];
        if (cid < 0) continue;
        const z = zs[iz];
        if (z < b.minZ - 0.56 || z > b.maxZ + 0.56) continue;
        const dx = Math.max(0, b.minX - x, x - b.maxX);
        const dz = Math.max(0, b.minZ - z, z - b.maxZ);
        if (Math.hypot(dx, dz) <= 0.56) {
          set.add(cid);
        }
      }
    }
    zoneComps.set(zb.zone.id, set);
  }

  // Check whether all open hatches and all zones belong to one shared walkable component
  const allHatchUnion = new Set<number>();
  for (const s of hatchComps.values()) {
    s.forEach((c) => allHatchUnion.add(c));
  }

  // Primary component = component touching the most hatches (and zones as tiebreaker)
  let primaryComp = -1;
  if (allHatchUnion.size > 0) {
    let bestScore = -1;
    for (const cid of allHatchUnion) {
      let score = 0;
      for (const s of hatchComps.values()) {
        if (s.has(cid)) score += 10;
      }
      for (const s of zoneComps.values()) {
        if (s.has(cid)) score += 1;
      }
      if (score > bestScore) {
        bestScore = score;
        primaryComp = cid;
      }
    }
  }

  const severedHatchIds: string[] = [];
  if (primaryComp >= 0) {
    for (const [hId, comps] of hatchComps.entries()) {
      if (!comps.has(primaryComp)) {
        severedHatchIds.push(hId);
      }
    }
  }

  const unreachableZoneIds: string[] = [];
  if (openHatches.length > 0) {
    for (const z of zones) {
      const comps = zoneComps.get(z.id) ?? new Set<number>();
      if (comps.size === 0) {
        unreachableZoneIds.push(z.id);
      } else if (primaryComp >= 0 && !comps.has(primaryComp)) {
        unreachableZoneIds.push(z.id);
      }
    }
  }

  return {
    hatchComps,
    zoneComps,
    fullyConnected: severedHatchIds.length === 0 && unreachableZoneIds.length === 0,
    unreachableZoneIds,
    severedHatchIds,
  };
}

/**
 * Checks whether a single module's interior walkable path is intact (no zones blocking
 * hatch-to-hatch or hatch-to-zone circulation). Used both for validation and placement search.
 */
export function evaluateModuleInteriorConnectivity(
  design: HabitatDesign,
  moduleId: string
): ModuleWalkabilityResult | null {
  const mod = design.modules.find((m) => m.id === moduleId);
  if (!mod || mod.isolated || mod.damaged) return null;
  const obstructions = detectHatchObstructions(design);
  const obstructedSet = new Set(obstructions.map((o) => o.hatchId));
  const blocked = new Set<string>(obstructedSet);
  for (const h of design.hatches) {
    if (h.moduleId !== moduleId) continue;
    if (h.status === 'blocked' || h.status === 'failed' || h.status === 'closed') {
      blocked.add(h.id);
    }
  }
  const modZones = design.zones.filter((z) => z.moduleId === moduleId);
  return analyzeModuleWalkability(
    mod,
    modZones,
    design.hatches,
    blocked,
    design.ruleProfile.thresholds.minHatchClearanceMeters
  );
}

/**
 * Deterministic BFS route connectivity engine:
 * Combines 2D interior walkable-path connectivity inside every module with
 * inter-module hatch/tunnel topology to detect blocked corridors, trapped zones,
 * and unreachable exits.
 */
export function evaluateEgressRoutes(design: HabitatDesign): {
  routeResults: RouteCheckResult[];
  blockedHatchIds: string[];
  obstructions: ReturnType<typeof detectHatchObstructions>;
  interiorBlockages: ModuleInteriorBlockage[];
  reachableExitCount: number;
  disconnectedModuleIds: string[];
  internalPartitionCount: number;
} {
  const obstructions = detectHatchObstructions(design);
  const obstructedSet = new Set(obstructions.map((o) => o.hatchId));

  const blockedHatchIds = new Set<string>(obstructedSet);
  for (const hatch of design.hatches) {
    const parentMod = design.modules.find((m) => m.id === hatch.moduleId);
    if (
      hatch.status === 'blocked' ||
      hatch.status === 'failed' ||
      hatch.status === 'closed' ||
      !parentMod ||
      parentMod.isolated ||
      parentMod.damaged
    ) {
      blockedHatchIds.add(hatch.id);
    }
  }

  // Analyze 2D interior walkability for every active module
  const walkabilityByModule = new Map<string, ModuleWalkabilityResult>();
  const interiorBlockages: ModuleInteriorBlockage[] = [];
  const minClearance = design.ruleProfile.thresholds.minHatchClearanceMeters;

  for (const mod of design.modules) {
    if (mod.isolated || mod.damaged) continue;
    const modZones = design.zones.filter((z) => z.moduleId === mod.id);
    const res = analyzeModuleWalkability(mod, modZones, design.hatches, blockedHatchIds, minClearance);
    walkabilityByModule.set(mod.id, res);

    if (!res.fullyConnected && modZones.length > 0) {
      // Identify which zone(s) cause the blockage by testing individual removal
      const scoredCulprits: { zone: ZoneSpec; resolved: number; fullyRestored: boolean }[] = [];
      for (const candidate of modZones) {
        const withoutCandidate = modZones.filter((z) => z.id !== candidate.id);
        const testRes = analyzeModuleWalkability(
          mod,
          withoutCandidate,
          design.hatches,
          blockedHatchIds,
          minClearance
        );
        const baselineWithoutSelf =
          res.unreachableZoneIds.filter((id) => id !== candidate.id).length +
          res.severedHatchIds.length;
        const testCutCount =
          testRes.unreachableZoneIds.filter((id) => id !== candidate.id).length +
          testRes.severedHatchIds.length;
        const resolved = baselineWithoutSelf - testCutCount;
        if (resolved > 0 || (baselineWithoutSelf > 0 && testRes.fullyConnected)) {
          scoredCulprits.push({
            zone: candidate,
            resolved,
            fullyRestored: testRes.fullyConnected,
          });
        }
      }

      scoredCulprits.sort((a, b) => {
        if (a.fullyRestored !== b.fullyRestored) return a.fullyRestored ? -1 : 1;
        if (b.resolved !== a.resolved) return b.resolved - a.resolved;
        return Math.abs(a.zone.z) - Math.abs(b.zone.z); // prefer center-corridor culprit on ties
      });

      const bestCulprits = scoredCulprits
        .filter(
          (c) =>
            c.fullyRestored ||
            c.resolved >= Math.max(1, (scoredCulprits[0]?.resolved ?? 1) - 1)
        )
        .slice(0, 2)
        .map((c) => c.zone);

      // Fallback if multiple zones combine or zone is boxed in by center aisle obstacles
      const effectiveCulprits =
        bestCulprits.length > 0
          ? bestCulprits
          : modZones
              .filter((z) => Math.abs(z.z) < 0.85 || res.unreachableZoneIds.includes(z.id))
              .slice(0, 2);

      const unreachableZones = modZones.filter((z) => res.unreachableZoneIds.includes(z.id));
      const severedHatches = design.hatches.filter((h) => res.severedHatchIds.includes(h.id));

      const culpritLabel =
        effectiveCulprits.length > 0
          ? effectiveCulprits.map((c) => c.name).join(', ')
          : 'interior compartment layout';
      const cutParts: string[] = [];
      if (unreachableZones.length > 0) {
        cutParts.push(`zones (${unreachableZones.map((z) => z.name).join(', ')})`);
      }
      if (severedHatches.length > 0) {
        cutParts.push(`hatch/exit (${severedHatches.map((h) => h.name).join(', ')})`);
      }

      interiorBlockages.push({
        moduleId: mod.id,
        moduleName: mod.name,
        blockingZoneIds: effectiveCulprits.map((c) => c.id),
        blockingZoneNames: effectiveCulprits.map((c) => c.name),
        unreachableZoneIds: unreachableZones.map((z) => z.id),
        unreachableZoneNames: unreachableZones.map((z) => z.name),
        severedHatchIds: severedHatches.map((h) => h.id),
        severedHatchNames: severedHatches.map((h) => h.name),
        summary: `Walkway inside ${mod.name} is blocked by ${culpritLabel}, cutting off ${
          cutParts.join(' and ') || 'internal passage'
        }.`,
      });
    }
  }

  // Component-level graph: node key = `${moduleId}::${compId}`
  const compNodeKey = (modId: string, cid: number) => `${modId}::${cid}`;
  const compAdj = new Map<
    string,
    { nextNode: string; nextModuleId: string; viaHatchId: string }[]
  >();
  const ensureNode = (key: string) => {
    if (!compAdj.has(key)) compAdj.set(key, []);
  };

  for (const [modId, walk] of walkabilityByModule.entries()) {
    for (const s of walk.hatchComps.values()) {
      s.forEach((cid) => ensureNode(compNodeKey(modId, cid)));
    }
    for (const s of walk.zoneComps.values()) {
      s.forEach((cid) => ensureNode(compNodeKey(modId, cid)));
    }
  }

  // Module-level adjacency (for inter-module topology & partition check)
  const modAdj = new Map<string, { nextModuleId: string; viaHatchId: string }[]>();
  for (const mod of design.modules) {
    modAdj.set(mod.id, []);
  }

  for (const conn of design.connections) {
    if (conn.status !== 'open') continue;
    if (blockedHatchIds.has(conn.fromHatchId) || blockedHatchIds.has(conn.toHatchId)) continue;
    const mA = design.modules.find((m) => m.id === conn.fromModuleId);
    const mB = design.modules.find((m) => m.id === conn.toModuleId);
    if (!mA || !mB || mA.isolated || mB.isolated || mA.damaged || mB.damaged) continue;

    modAdj.get(mA.id)?.push({ nextModuleId: mB.id, viaHatchId: conn.fromHatchId });
    modAdj.get(mB.id)?.push({ nextModuleId: mA.id, viaHatchId: conn.toHatchId });

    const compsA = walkabilityByModule.get(mA.id)?.hatchComps.get(conn.fromHatchId);
    const compsB = walkabilityByModule.get(mB.id)?.hatchComps.get(conn.toHatchId);
    if (compsA && compsB) {
      for (const cA of compsA) {
        for (const cB of compsB) {
          const kA = compNodeKey(mA.id, cA);
          const kB = compNodeKey(mB.id, cB);
          ensureNode(kA);
          ensureNode(kB);
          compAdj.get(kA)!.push({ nextNode: kB, nextModuleId: mB.id, viaHatchId: conn.fromHatchId });
          compAdj.get(kB)!.push({ nextNode: kA, nextModuleId: mA.id, viaHatchId: conn.toHatchId });
        }
      }
    }
  }

  // External exits available per component node
  const nodeExits = new Map<string, { hatchId: string; name: string }[]>();
  for (const hatch of design.hatches) {
    if (hatch.kind !== 'external_exit') continue;
    if (blockedHatchIds.has(hatch.id)) continue;
    const mod = design.modules.find((m) => m.id === hatch.moduleId);
    if (!mod || mod.isolated || mod.damaged) continue;
    const comps = walkabilityByModule.get(mod.id)?.hatchComps.get(hatch.id);
    if (!comps) continue;
    for (const cid of comps) {
      const k = compNodeKey(mod.id, cid);
      if (!nodeExits.has(k)) nodeExits.set(k, []);
      nodeExits.get(k)!.push({ hatchId: hatch.id, name: hatch.name });
    }
  }

  function bfsFromNodes(
    startNodes: string[],
    avoidModuleId?: string
  ): {
    exits: { hatchId: string; name: string }[];
    firstPathModules: string[];
    firstPathHatches: string[];
  } {
    if (startNodes.length === 0) {
      return { exits: [], firstPathModules: [], firstPathHatches: [] };
    }
    const queue: {
      nodeKey: string;
      pathModules: string[];
      pathHatches: string[];
    }[] = [];
    const visited = new Set<string>();
    for (const nk of startNodes) {
      const modId = nk.split('::')[0];
      visited.add(nk);
      queue.push({ nodeKey: nk, pathModules: [modId], pathHatches: [] });
    }

    const foundExits: { hatchId: string; name: string }[] = [];
    const seenExitIds = new Set<string>();
    let firstPathModules: string[] = [];
    let firstPathHatches: string[] = [];

    while (queue.length > 0) {
      const curr = queue.shift()!;
      const exitsHere = nodeExits.get(curr.nodeKey) ?? [];
      for (const ex of exitsHere) {
        if (!seenExitIds.has(ex.hatchId)) {
          seenExitIds.add(ex.hatchId);
          foundExits.push(ex);
        }
        if (firstPathModules.length === 0) {
          firstPathModules = curr.pathModules;
          firstPathHatches = [...curr.pathHatches, ex.hatchId];
        }
      }

      for (const edge of compAdj.get(curr.nodeKey) ?? []) {
        if (edge.nextModuleId === avoidModuleId) continue;
        if (!visited.has(edge.nextNode)) {
          visited.add(edge.nextNode);
          const nextMods =
            curr.pathModules[curr.pathModules.length - 1] === edge.nextModuleId
              ? curr.pathModules
              : [...curr.pathModules, edge.nextModuleId];
          queue.push({
            nodeKey: edge.nextNode,
            pathModules: nextMods,
            pathHatches: [...curr.pathHatches, edge.viaHatchId],
          });
        }
      }
    }

    return {
      exits: foundExits,
      firstPathModules,
      firstPathHatches,
    };
  }

  const routeResults: RouteCheckResult[] = [];
  const allReachableExits = new Set<string>();
  const disconnectedModuleIds: string[] = [];

  for (const mod of design.modules) {
    if (mod.isolated || mod.damaged) continue;
    const walk = walkabilityByModule.get(mod.id);
    const modStartNodes: string[] = [];
    if (walk) {
      const uniqueCids = new Set<number>();
      walk.hatchComps.forEach((s) => s.forEach((c) => uniqueCids.add(c)));
      uniqueCids.forEach((cid) => modStartNodes.push(compNodeKey(mod.id, cid)));
    }
    const res = bfsFromNodes(modStartNodes);
    if (res.exits.length === 0) {
      disconnectedModuleIds.push(mod.id);
    }
    res.exits.forEach((e) => allReachableExits.add(e.hatchId));
  }

  for (const zone of design.zones) {
    const parentMod = design.modules.find((m) => m.id === zone.moduleId);
    if (!parentMod || parentMod.isolated || parentMod.damaged) continue;

    const walk = walkabilityByModule.get(parentMod.id);
    const zoneCids = walk?.zoneComps.get(zone.id);
    const startNodes = zoneCids
      ? Array.from(zoneCids).map((cid) => compNodeKey(parentMod.id, cid))
      : [];

    const res = bfsFromNodes(startNodes);
    let independentPaths = res.exits.length > 0 ? 1 : 0;
    if (res.exits.length >= 2) {
      independentPaths = 2;
      if (res.firstPathModules.length > 1) {
        const intermediate = res.firstPathModules[1];
        const alt = bfsFromNodes(startNodes, intermediate);
        if (alt.exits.length === 0) {
          independentPaths = 1;
        }
      }
    }
    routeResults.push({
      zoneId: zone.id,
      zoneName: zone.name,
      moduleId: zone.moduleId,
      reachableExits: res.exits.map((e) => e.name),
      pathModuleIds: res.firstPathModules,
      pathHatchIds: res.firstPathHatches,
      isReachable: res.exits.length > 0,
      independentPathCount: independentPaths,
    });
  }

  // Count connected pressurized components among active modules
  const seenComp = new Set<string>();
  let internalPartitionCount = 0;
  for (const mod of design.modules) {
    if (mod.isolated || mod.damaged || seenComp.has(mod.id)) continue;
    internalPartitionCount++;
    const stack = [mod.id];
    seenComp.add(mod.id);
    while (stack.length > 0) {
      const curr = stack.pop()!;
      for (const edge of modAdj.get(curr) ?? []) {
        if (!seenComp.has(edge.nextModuleId)) {
          seenComp.add(edge.nextModuleId);
          stack.push(edge.nextModuleId);
        }
      }
    }
  }

  return {
    routeResults,
    blockedHatchIds: Array.from(blockedHatchIds),
    obstructions,
    interiorBlockages,
    reachableExitCount: allReachableExits.size,
    disconnectedModuleIds,
    internalPartitionCount,
  };
}
