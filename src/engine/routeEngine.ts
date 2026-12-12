import { detectHatchObstructions } from '@/src/engine/geometryEngine';
import { HabitatDesign, RouteCheckResult } from '@/src/types/habitat';

/**
 * Deterministic BFS route connectivity engine:
 * Builds a topological graph of modules -> open hatches -> connections -> external exits.
 * Blocked hatches, failed hatches, isolated modules, or detached connections are excluded
 * from traversable edges.
 */
export function evaluateEgressRoutes(design: HabitatDesign): {
  routeResults: RouteCheckResult[];
  blockedHatchIds: string[];
  obstructions: ReturnType<typeof detectHatchObstructions>;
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

  // Adjacency map: moduleId -> list of { nextModuleId, viaHatchId }
  const adj = new Map<string, { nextModuleId: string; viaHatchId: string }[]>();
  for (const mod of design.modules) {
    adj.set(mod.id, []);
  }

  for (const conn of design.connections) {
    if (conn.status !== 'open') continue;
    if (blockedHatchIds.has(conn.fromHatchId) || blockedHatchIds.has(conn.toHatchId)) continue;
    const mA = design.modules.find((m) => m.id === conn.fromModuleId);
    const mB = design.modules.find((m) => m.id === conn.toModuleId);
    if (!mA || !mB || mA.isolated || mB.isolated || mA.damaged || mB.damaged) continue;

    adj.get(mA.id)?.push({ nextModuleId: mB.id, viaHatchId: conn.fromHatchId });
    adj.get(mB.id)?.push({ nextModuleId: mA.id, viaHatchId: conn.toHatchId });
  }

  // External exits available per module
  const moduleExits = new Map<string, { hatchId: string; name: string }[]>();
  for (const mod of design.modules) {
    moduleExits.set(mod.id, []);
  }
  for (const hatch of design.hatches) {
    if (hatch.kind !== 'external_exit') continue;
    if (blockedHatchIds.has(hatch.id)) continue;
    const mod = design.modules.find((m) => m.id === hatch.moduleId);
    if (!mod || mod.isolated || mod.damaged) continue;
    moduleExits.get(mod.id)?.push({ hatchId: hatch.id, name: hatch.name });
  }

  function bfsFindExits(
    startModuleId: string,
    avoidModuleId?: string
  ): {
    exits: { hatchId: string; name: string }[];
    firstPathModules: string[];
    firstPathHatches: string[];
    visitedModules: Set<string>;
  } {
    const startMod = design.modules.find((m) => m.id === startModuleId);
    if (!startMod || startMod.isolated || startMod.damaged) {
      return { exits: [], firstPathModules: [], firstPathHatches: [], visitedModules: new Set() };
    }

    const queue: {
      moduleId: string;
      pathModules: string[];
      pathHatches: string[];
    }[] = [{ moduleId: startModuleId, pathModules: [startModuleId], pathHatches: [] }];
    const visited = new Set<string>([startModuleId]);
    const foundExits: { hatchId: string; name: string }[] = [];
    let firstPathModules: string[] = [];
    let firstPathHatches: string[] = [];

    while (queue.length > 0) {
      const curr = queue.shift()!;
      const exitsHere = moduleExits.get(curr.moduleId) ?? [];
      for (const ex of exitsHere) {
        foundExits.push(ex);
        if (firstPathModules.length === 0) {
          firstPathModules = curr.pathModules;
          firstPathHatches = [...curr.pathHatches, ex.hatchId];
        }
      }

      for (const edge of adj.get(curr.moduleId) ?? []) {
        if (edge.nextModuleId === avoidModuleId) continue;
        if (!visited.has(edge.nextModuleId)) {
          visited.add(edge.nextModuleId);
          queue.push({
            moduleId: edge.nextModuleId,
            pathModules: [...curr.pathModules, edge.nextModuleId],
            pathHatches: [...curr.pathHatches, edge.viaHatchId],
          });
        }
      }
    }

    return {
      exits: foundExits,
      firstPathModules,
      firstPathHatches,
      visitedModules: visited,
    };
  }

  const routeResults: RouteCheckResult[] = [];
  const allReachableExits = new Set<string>();
  const disconnectedModuleIds: string[] = [];

  for (const mod of design.modules) {
    if (mod.isolated || mod.damaged) continue;
    const res = bfsFindExits(mod.id);
    if (res.exits.length === 0) {
      disconnectedModuleIds.push(mod.id);
    }
    res.exits.forEach((e) => allReachableExits.add(e.hatchId));
  }

  for (const zone of design.zones) {
    const parentMod = design.modules.find((m) => m.id === zone.moduleId);
    if (!parentMod || parentMod.isolated || parentMod.damaged) continue;

    const res = bfsFindExits(zone.moduleId);
    // Check approximate topological independent path count by testing removal of intermediate modules
    let independentPaths = res.exits.length > 0 ? 1 : 0;
    if (res.exits.length >= 2) {
      independentPaths = 2;
      if (res.firstPathModules.length > 1) {
        const intermediate = res.firstPathModules[1];
        const alt = bfsFindExits(zone.moduleId, intermediate);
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
      for (const edge of adj.get(curr) ?? []) {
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
    reachableExitCount: allReachableExits.size,
    disconnectedModuleIds,
    internalPartitionCount,
  };
}
