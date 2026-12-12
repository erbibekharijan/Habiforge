import {
  DependencyEdge,
  DependencyNode,
  HabitatDesign,
  ZoneType,
} from '@/src/types/habitat';

export function buildDependencyGraph(
  design: HabitatDesign,
  blockedHatchIds: Set<string>,
  disconnectedModuleIds: Set<string>
): {
  nodes: DependencyNode[];
  edges: DependencyEdge[];
  singlePointsOfFailure: {
    functionName: string;
    moduleId: string;
    moduleName: string;
    impact: string;
  }[];
} {
  const nodes: DependencyNode[] = [];
  const edges: DependencyEdge[] = [];

  for (const mod of design.modules) {
    const modFailed = Boolean(mod.damaged || mod.isolated);
    const modDegraded = disconnectedModuleIds.has(mod.id);
    nodes.push({
      id: `mod:${mod.id}`,
      label: mod.name,
      kind: 'module',
      moduleId: mod.id,
      status: modFailed ? 'failed' : modDegraded ? 'degraded' : 'healthy',
    });
  }

  for (const zone of design.zones) {
    const mod = design.modules.find((m) => m.id === zone.moduleId);
    const modFailed = Boolean(mod?.damaged || mod?.isolated);
    const isSub =
      zone.type === 'life_support' ||
      zone.type === 'power' ||
      zone.type === 'radiation_shelter' ||
      zone.type === 'airlock';

    nodes.push({
      id: `zone:${zone.id}`,
      label: zone.name,
      kind: isSub ? 'subsystem' : 'zone',
      moduleId: zone.moduleId,
      status: modFailed ? 'failed' : disconnectedModuleIds.has(zone.moduleId) ? 'degraded' : 'healthy',
    });

    if (mod) {
      edges.push({
        from: `zone:${zone.id}`,
        to: `mod:${mod.id}`,
        relation: 'located_in',
      });
    }
  }

  for (const hatch of design.hatches) {
    const isBlocked = blockedHatchIds.has(hatch.id);
    const mod = design.modules.find((m) => m.id === hatch.moduleId);
    const modFailed = Boolean(mod?.damaged || mod?.isolated);
    nodes.push({
      id: `hatch:${hatch.id}`,
      label: hatch.name,
      kind: hatch.kind === 'external_exit' ? 'exit' : 'hatch',
      moduleId: hatch.moduleId,
      status: hatch.status === 'failed' || modFailed ? 'failed' : isBlocked ? 'degraded' : 'healthy',
    });
    if (mod) {
      edges.push({
        from: `mod:${mod.id}`,
        to: `hatch:${hatch.id}`,
        relation: hatch.kind === 'external_exit' ? 'egress_via' : 'connects_to',
      });
    }
  }

  for (const conn of design.connections) {
    if (conn.status === 'detached') continue;
    edges.push({
      from: `mod:${conn.fromModuleId}`,
      to: `mod:${conn.toModuleId}`,
      relation: 'connects_to',
    });
  }

  // Detect Single Points of Failure in multi-module habitats
  const singlePointsOfFailure: {
    functionName: string;
    moduleId: string;
    moduleName: string;
    impact: string;
  }[] = [];

  if (design.modules.length > 1) {
    const criticalFunctions: { type: ZoneType; label: string }[] = [
      { type: 'sleep', label: 'Sleeping Quarters' },
      { type: 'medical', label: 'Medical Bay' },
      { type: 'life_support', label: 'Life Support (ECLSS)' },
      { type: 'power', label: 'Power Distribution' },
      { type: 'food', label: 'Food & Galley' },
    ];

    for (const fn of criticalFunctions) {
      const matchingZones = design.zones.filter((z) => {
        const mod = design.modules.find((m) => m.id === z.moduleId);
        return z.type === fn.type && mod && !mod.damaged && !mod.isolated;
      });
      const distinctModules = Array.from(new Set(matchingZones.map((z) => z.moduleId)));
      if (distinctModules.length === 1) {
        const mod = design.modules.find((m) => m.id === distinctModules[0]);
        if (mod) {
          singlePointsOfFailure.push({
            functionName: fn.label,
            moduleId: mod.id,
            moduleName: mod.name,
            impact: `100% of ${fn.label} is concentrated in ${mod.name}. Loss or isolation of ${mod.name} eliminates this capability.`,
          });
          const node = nodes.find((n) => n.id === `mod:${mod.id}`);
          if (node) node.isSinglePointOfFailure = true;
        }
      }
    }

    // External exits concentrated in one module
    const activeExitModules = Array.from(
      new Set(
        design.hatches
          .filter((h) => h.kind === 'external_exit' && !blockedHatchIds.has(h.id))
          .map((h) => h.moduleId)
      )
    );
    if (activeExitModules.length === 1) {
      const mod = design.modules.find((m) => m.id === activeExitModules[0]);
      if (mod) {
        singlePointsOfFailure.push({
          functionName: 'External Egress Exits',
          moduleId: mod.id,
          moduleName: mod.name,
          impact: `All active external exits reside in ${mod.name}.`,
        });
      }
    }
  }

  return { nodes, edges, singlePointsOfFailure };
}
