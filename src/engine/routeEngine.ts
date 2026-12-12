import { Connection, HabitatModule, Hatch } from '../types/habitat';
import { HatchObstruction } from './geometryEngine';

export interface RouteEvaluation {
  activeModuleIds: Set<string>;
  reachableModuleIds: Set<string>;
  reachableExitHatches: Hatch[];
  reachableExitCount: number;
  independentPathCount: number;
  adjacencyList: Map<string, string[]>;
  blockedConnections: string[];
}

export function evaluateEgressRoutes(
  modules: HabitatModule[],
  hatches: Hatch[],
  connections: Connection[],
  obstructions: HatchObstruction[]
): RouteEvaluation {
  const obstructedHatchIds = new Set(obstructions.map((o) => o.hatch.id));
  const activeModuleIds = new Set(
    modules.filter((m) => m.status === 'active').map((m) => m.id)
  );
  const hatchById = new Map(hatches.map((h) => [h.id, h]));

  const adjacencyList = new Map<string, string[]>();
  activeModuleIds.forEach((id) => adjacencyList.set(id, []));

  const blockedConnections: string[] = [];

  for (const conn of connections) {
    const fromOpen =
      activeModuleIds.has(conn.fromModuleId) &&
      hatchById.get(conn.fromHatchId)?.status === 'open' &&
      !obstructedHatchIds.has(conn.fromHatchId);
    const toOpen =
      activeModuleIds.has(conn.toModuleId) &&
      hatchById.get(conn.toHatchId)?.status === 'open' &&
      !obstructedHatchIds.has(conn.toHatchId);

    if (conn.status === 'open' && fromOpen && toOpen) {
      adjacencyList.get(conn.fromModuleId)?.push(conn.toModuleId);
      adjacencyList.get(conn.toModuleId)?.push(conn.fromModuleId);
    } else {
      blockedConnections.push(conn.id);
    }
  }

  const reachableExitHatches = hatches.filter(
    (h) =>
      h.kind === 'external_exit' &&
      h.status === 'open' &&
      activeModuleIds.has(h.moduleId) &&
      !obstructedHatchIds.has(h.id)
  );

  // BFS from all valid external exit modules
  const reachableModuleIds = new Set<string>();
  const queue: string[] = [];
  for (const exit of reachableExitHatches) {
    if (!reachableModuleIds.has(exit.moduleId)) {
      reachableModuleIds.add(exit.moduleId);
      queue.push(exit.moduleId);
    }
  }

  while (queue.length > 0) {
    const curr = queue.shift()!;
    const neighbors = adjacencyList.get(curr) ?? [];
    for (const n of neighbors) {
      if (!reachableModuleIds.has(n)) {
        reachableModuleIds.add(n);
        queue.push(n);
      }
    }
  }

  // Compute independent path count across multi-module graph
  let independentPathCount = reachableExitHatches.length > 0 ? 1 : 0;
  if (activeModuleIds.size > 1 && reachableExitHatches.length >= 2) {
    const distinctExitModules = new Set(reachableExitHatches.map((h) => h.moduleId));
    if (distinctExitModules.size >= 2) {
      independentPathCount = 2;
    } else {
      // Check if an intermediate node can be bypassed
      const activeIds = Array.from(activeModuleIds);
      const hasCycle = activeIds.some((skipId) => {
        const visited = new Set<string>();
        const start = activeIds.find((id) => id !== skipId);
        if (!start) return false;
        const q = [start];
        visited.add(start);
        while (q.length > 0) {
          const cur = q.shift()!;
          for (const nxt of adjacencyList.get(cur) ?? []) {
            if (nxt !== skipId && !visited.has(nxt)) {
              visited.add(nxt);
              q.push(nxt);
            }
          }
        }
        return visited.size === activeIds.length - 1 && activeIds.length >= 3;
      });
      if (hasCycle) independentPathCount = 2;
    }
  } else if (reachableExitHatches.length >= 2) {
    independentPathCount = 2;
  }

  return {
    activeModuleIds,
    reachableModuleIds,
    reachableExitHatches,
    reachableExitCount: reachableExitHatches.length,
    independentPathCount,
    adjacencyList,
    blockedConnections,
  };
}
