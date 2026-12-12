import { HabitatModule, Hatch, RuleViolation, Zone, ZoneType } from '../types/habitat';

const CRITICAL_SYSTEMS: Array<{ type: ZoneType; label: string }> = [
  { type: 'sleep', label: 'Sleeping Quarters' },
  { type: 'medical', label: 'Medical Bay' },
  { type: 'life_support', label: 'ECLSS Rack' },
  { type: 'power', label: 'Power Distribution' },
  { type: 'food', label: 'Galley & Dining' },
];

export function evaluateSinglePointOfFailure(
  modules: HabitatModule[],
  zones: Zone[],
  hatches: Hatch[]
): RuleViolation[] {
  const activeModules = modules.filter((m) => m.status === 'active');
  if (activeModules.length <= 1) return [];

  const violations: RuleViolation[] = [];
  const modById = new Map(activeModules.map((m) => [m.id, m]));

  // Check if all external exits are concentrated in a single module
  const externalExits = hatches.filter(
    (h) => h.kind === 'external_exit' && h.status === 'open' && modById.has(h.moduleId)
  );
  const exitModIds = new Set(externalExits.map((h) => h.moduleId));
  if (externalExits.length > 0 && exitModIds.size === 1) {
    const onlyModId = Array.from(exitModIds)[0];
    const modName = modById.get(onlyModId)?.name ?? onlyModId;
    violations.push({
      id: `res-001-exits-${onlyModId}`,
      ruleId: 'RES-001',
      category: 'resilienceRedundancy',
      severity: 'moderate',
      title: 'All external exits inside a single module',
      description: `All ${externalExits.length} external exit hatch(es) are located on ${modName}. Isolation of this module cuts off evacuation.`,
      fixSuggestion: 'Add an external exit hatch on another active module to eliminate single-module egress dependency.',
      affectedIds: [onlyModId],
      affectedNames: [modName],
      measurement: '1 exit module',
      threshold: '>= 2 exit modules',
      evaluationStatus: 'evaluated',
    });
  }

  // Check if any module holds all instances of multiple critical systems
  const spofSystemsByModule = new Map<string, string[]>();
  for (const sys of CRITICAL_SYSTEMS) {
    const matching = zones.filter((z) => z.type === sys.type && modById.has(z.moduleId));
    if (matching.length === 0) continue;
    const mods = new Set(matching.map((z) => z.moduleId));
    if (mods.size === 1) {
      const onlyModId = Array.from(mods)[0];
      const list = spofSystemsByModule.get(onlyModId) ?? [];
      list.push(sys.label);
      spofSystemsByModule.set(onlyModId, list);
    }
  }

  spofSystemsByModule.forEach((systems, modId) => {
    if (systems.length >= 3) {
      const modName = modById.get(modId)?.name ?? modId;
      violations.push({
        id: `res-001-spof-${modId}`,
        ruleId: 'RES-001',
        category: 'resilienceRedundancy',
        severity: 'moderate',
        title: `Critical system concentration in ${modName}`,
        description: `${systems.join(', ')} exist exclusively in ${modName}. A module failure would disable all of these functions simultaneously.`,
        fixSuggestion: `Distribute backup ${systems[0]} or life-support capacity into a secondary module.`,
        affectedIds: [modId],
        affectedNames: [modName],
        measurement: `${systems.length} single-module systems`,
        threshold: 'Distributed across modules',
        evaluationStatus: 'evaluated',
      });
    }
  });

  return violations;
}
