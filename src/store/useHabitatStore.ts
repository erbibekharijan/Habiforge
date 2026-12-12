import { create } from 'zustand';
import {
  BASELINE_RULE_PROFILE,
  createStarterHabitat,
  makeUid,
} from '../data/rules';
import { ZONE_CATALOG } from '../data/zoneCatalog';
import { findFreePlacementInModule, applyDeterministicFix, evaluateHabitatDesign } from '../engine/scoringEngine';
import {
  AppTab,
  Connection,
  CustomThresholdOverrides,
  FixAction,
  HabitatDesign,
  HabitatModule,
  HabitatScoreReport,
  HabitatShape,
  HabitatSnapshot,
  Hatch,
  MissionEnvironment,
  MissionParameters,
  RotationDeg,
  SavedComparison,
  SimulationResult,
  View3DStyle,
  ViewportMode,
  ViewportTool,
  WallSide,
  Zone,
  ZoneType,
} from '../types/habitat';

const STORAGE_KEYS = {
  activeDraft: 'habiforge_active_draft_v1',
  snapshots: 'habiforge_snapshots_v1',
  setupDone: 'habiforge_setup_done_v1',
  comparisons: 'habiforge_comparisons_v1',
};

function safeReadStorage<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteStorage(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

function seedComparisonSnapshots(): HabitatSnapshot[] {
  const baseline = createStarterHabitat('orbit', 'modular', 4, 90, {
    name: 'Baseline Orbital',
  });
  const baselineReport = evaluateHabitatDesign(baseline);

  const distributed = createStarterHabitat('orbit', 'modular', 4, 90, {
    name: 'Distributed Sleep Variant',
  });
  // Add secondary sleep alcove in Module B for higher redundancy
  distributed.zones.push({
    id: makeUid('zone-sleep-b'),
    moduleId: 'mod-b',
    type: 'sleep',
    label: 'Backup Sleep Alcove',
    x: -2.4,
    y: 0,
    z: 1.3,
    length: 2.2,
    width: 1.9,
    height: 2.4,
    rotationDeg: 0,
    noiseLevel: 'quiet',
    stackedLevels: 2,
  });
  // Shift storage out of collision
  const storeZone = distributed.zones.find((z) => z.id === 'zone-store');
  if (storeZone) {
    storeZone.x = 4.6;
    storeZone.z = -1.25;
  }
  const distReport = evaluateHabitatDesign(distributed);

  return [
    {
      id: 'snap-seed-baseline',
      name: 'Baseline Orbital',
      savedAt: new Date().toISOString(),
      overallScore: baselineReport.overallScore,
      design: baseline,
    },
    {
      id: 'snap-seed-distributed',
      name: 'Distributed Sleep Variant',
      savedAt: new Date().toISOString(),
      overallScore: distReport.overallScore,
      design: distributed,
    },
  ];
}

export interface HabitatStoreState {
  design: HabitatDesign;
  report: HabitatScoreReport;
  past: HabitatDesign[];
  future: HabitatDesign[];
  snapshots: HabitatSnapshot[];
  comparisons: SavedComparison[];

  hasConfiguredMission: boolean;
  setupWizardOpen: boolean;
  settingsOpen: boolean;
  autoDesignOpen: boolean;
  isDirty: boolean;

  activeTab: AppTab;
  viewportMode: ViewportMode;
  viewportTool: ViewportTool;
  view3DStyle: View3DStyle;
  insideMode: boolean;
  showLabels3D: boolean;
  gridSnap2D: boolean;
  isolateConflicts: boolean;
  cameraResetNonce: number;

  selectedModuleId: string | null;
  selectedZoneId: string | null;
  selectedHatchId: string | null;
  hoveredZoneId: string | null;
  activeSimulation: SimulationResult | null;

  setActiveTab: (tab: AppTab) => void;
  setViewportMode: (mode: ViewportMode) => void;
  setViewportTool: (tool: ViewportTool) => void;
  cycleView3DStyle: () => void;
  setView3DStyle: (style: View3DStyle) => void;
  setInsideMode: (inside: boolean) => void;
  setShowLabels3D: (show: boolean) => void;
  setGridSnap2D: (snap: boolean) => void;
  setIsolateConflicts: (isolate: boolean) => void;
  triggerCameraReset: () => void;

  setSetupWizardOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  setAutoDesignOpen: (open: boolean) => void;

  selectModule: (id: string | null) => void;
  selectZone: (id: string | null) => void;
  selectHatch: (id: string | null) => void;
  setHoveredZoneId: (id: string | null) => void;
  setActiveSimulation: (sim: SimulationResult | null) => void;

  undo: () => void;
  redo: () => void;

  createMission: (
    env: MissionEnvironment,
    shape: HabitatShape,
    crewSize: number,
    durationDays: number,
    options?: { empty?: boolean; name?: string }
  ) => void;
  updateMission: (patch: Partial<MissionParameters>) => void;
  applyRuleThresholds: (overrides: CustomThresholdOverrides) => void;

  addModule: (shape?: HabitatShape) => void;
  addConnectedModule: (sourceModuleId: string, wallSide: WallSide) => void;
  repositionModuleRelative: (moduleId: string, dx: number, dz: number) => void;
  updateModule: (moduleId: string, patch: Partial<HabitatModule>) => void;
  deleteModule: (moduleId: string) => void;

  addZone: (
    type: ZoneType,
    moduleId?: string,
    coords?: { x: number; z: number }
  ) => Zone | null;
  updateZone: (zoneId: string, patch: Partial<Zone>, skipHistory?: boolean) => void;
  commitZoneHistorySnapshot: (prevDesign: HabitatDesign) => void;
  rotateZone90: (zoneId: string) => void;
  duplicateZone: (zoneId: string) => void;
  deleteZone: (zoneId: string) => void;

  addHatch: (moduleId: string, wallSide: WallSide, kind?: Hatch['kind']) => void;
  updateHatch: (hatchId: string, patch: Partial<Hatch>) => void;
  deleteHatch: (hatchId: string) => void;
  toggleConnectionStatus: (connId: string) => void;

  applyFix: (fixAction: FixAction) => void;
  applyLayoutDesign: (newDesign: HabitatDesign, backupLabel?: string) => void;

  saveNamedSnapshot: (name?: string) => HabitatSnapshot;
  loadSnapshot: (snapshotId: string) => void;
  renameSnapshot: (snapshotId: string, newName: string) => void;
  deleteSnapshot: (snapshotId: string) => void;

  saveComparison: (
    name: string,
    snapshotAId: string,
    snapshotBId: string,
    snapshotAName: string,
    snapshotBName: string,
    scoreA: number,
    scoreB: number
  ) => void;
  deleteComparison: (id: string) => void;

  exportDesignJson: () => string;
  importDesignJson: (raw: string) => { ok: boolean; error?: string };
  resetToDemoPreset: () => void;
}

const initialDraft =
  safeReadStorage<HabitatDesign | null>(STORAGE_KEYS.activeDraft, null) ??
  createStarterHabitat('orbit', 'modular', 4, 90);
const initialReport = evaluateHabitatDesign(initialDraft);
const initialSnapshots = (() => {
  const existing = safeReadStorage<HabitatSnapshot[]>(STORAGE_KEYS.snapshots, []);
  if (existing.length > 0) return existing;
  const seeded = seedComparisonSnapshots();
  safeWriteStorage(STORAGE_KEYS.snapshots, seeded);
  return seeded;
})();
const initialComparisons = safeReadStorage<SavedComparison[]>(STORAGE_KEYS.comparisons, []);

export const useHabitatStore = create<HabitatStoreState>((set, get) => {
  const commit = (
    nextDesign: HabitatDesign,
    options?: { skipHistory?: boolean; prevDesign?: HabitatDesign }
  ) => {
    const prev = options?.prevDesign ?? get().design;
    const nextReport = evaluateHabitatDesign(nextDesign);
    safeWriteStorage(STORAGE_KEYS.activeDraft, nextDesign);

    set((state) => ({
      design: nextDesign,
      report: nextReport,
      isDirty: true,
      past: options?.skipHistory
        ? state.past
        : [...state.past.slice(-29), prev],
      future: options?.skipHistory ? state.future : [],
    }));
  };

  return {
    design: initialDraft,
    report: initialReport,
    past: [],
    future: [],
    snapshots: initialSnapshots,
    comparisons: initialComparisons,

    // Always start with Setup Wizard open on first entry to the editor
    hasConfiguredMission: false,
    setupWizardOpen: true,
    settingsOpen: false,
    autoDesignOpen: false,
    isDirty: false,

    activeTab: 'overview',
    viewportMode: '3d',
    viewportTool: 'rotate',
    view3DStyle: 'cutaway',
    insideMode: false,
    showLabels3D: true,
    gridSnap2D: true,
    isolateConflicts: false,
    cameraResetNonce: 0,

    selectedModuleId: initialDraft.modules[0]?.id ?? null,
    selectedZoneId: null,
    selectedHatchId: null,
    hoveredZoneId: null,
    activeSimulation: null,

    setActiveTab: (tab) =>
      set({
        activeTab: tab,
        viewportTool: tab === 'edit' ? 'move' : 'rotate',
      }),

    setViewportMode: (mode) => set({ viewportMode: mode, insideMode: mode === '2d' ? false : get().insideMode }),
    setViewportTool: (tool) => set({ viewportTool: tool }),
    cycleView3DStyle: () =>
      set((state) => {
        const order: View3DStyle[] = ['cutaway', 'exterior', 'exploded'];
        const next = order[(order.indexOf(state.view3DStyle) + 1) % order.length];
        return { view3DStyle: next };
      }),
    setView3DStyle: (style) => set({ view3DStyle: style }),
    setInsideMode: (inside) =>
      set({
        insideMode: inside,
        viewportMode: inside ? '3d' : get().viewportMode,
      }),
    setShowLabels3D: (show) => set({ showLabels3D: show }),
    setGridSnap2D: (snap) => set({ gridSnap2D: snap }),
    setIsolateConflicts: (isolate) => set({ isolateConflicts: isolate }),
    triggerCameraReset: () =>
      set((state) => ({ cameraResetNonce: state.cameraResetNonce + 1, insideMode: false })),

    setSetupWizardOpen: (open) => set({ setupWizardOpen: open }),
    setSettingsOpen: (open) => set({ settingsOpen: open }),
    setAutoDesignOpen: (open) => set({ autoDesignOpen: open }),

    selectModule: (id) => set({ selectedModuleId: id, selectedZoneId: null, selectedHatchId: null }),
    selectZone: (id) => {
      if (!id) {
        set({ selectedZoneId: null });
        return;
      }
      const z = get().design.zones.find((item) => item.id === id);
      set({
        selectedZoneId: id,
        selectedHatchId: null,
        selectedModuleId: z?.moduleId ?? get().selectedModuleId,
      });
    },
    selectHatch: (id) => {
      if (!id) {
        set({ selectedHatchId: null });
        return;
      }
      const h = get().design.hatches.find((item) => item.id === id);
      set({
        selectedHatchId: id,
        selectedZoneId: null,
        selectedModuleId: h?.moduleId ?? get().selectedModuleId,
      });
    },
    setHoveredZoneId: (id) => set({ hoveredZoneId: id }),
    setActiveSimulation: (sim) => set({ activeSimulation: sim }),

    undo: () => {
      const { past, design, future } = get();
      if (past.length === 0) return;
      const previous = past[past.length - 1];
      const nextPast = past.slice(0, -1);
      const nextReport = evaluateHabitatDesign(previous);
      safeWriteStorage(STORAGE_KEYS.activeDraft, previous);
      set({
        design: previous,
        report: nextReport,
        past: nextPast,
        future: [design, ...future.slice(0, 29)],
      });
    },

    redo: () => {
      const { past, design, future } = get();
      if (future.length === 0) return;
      const next = future[0];
      const nextFuture = future.slice(1);
      const nextReport = evaluateHabitatDesign(next);
      safeWriteStorage(STORAGE_KEYS.activeDraft, next);
      set({
        design: next,
        report: nextReport,
        past: [...past.slice(-29), design],
        future: nextFuture,
      });
    },

    createMission: (env, shape, crewSize, durationDays, options) => {
      const next = createStarterHabitat(env, shape, crewSize, durationDays, options);
      const nextReport = evaluateHabitatDesign(next);
      safeWriteStorage(STORAGE_KEYS.activeDraft, next);
      safeWriteStorage(STORAGE_KEYS.setupDone, true);
      set({
        design: next,
        report: nextReport,
        past: [],
        future: [],
        hasConfiguredMission: true,
        setupWizardOpen: false,
        isDirty: false,
        selectedModuleId: next.modules[0]?.id ?? null,
        selectedZoneId: null,
        selectedHatchId: null,
        activeSimulation: null,
        cameraResetNonce: get().cameraResetNonce + 1,
      });
    },

    updateMission: (patch) => {
      const next = structuredClone(get().design);
      next.mission = { ...next.mission, ...patch };
      next.updatedAt = new Date().toISOString();
      commit(next);
    },

    applyRuleThresholds: (overrides) => {
      const next = structuredClone(get().design);
      next.mission.customThresholds = overrides;
      next.updatedAt = new Date().toISOString();
      commit(next);
    },

    addModule: (shape = 'rectangular') => {
      const next = structuredClone(get().design);
      const idx = next.modules.length + 1;
      const maxX = next.modules.reduce((acc, m) => Math.max(acc, m.x + m.length / 2), 0);
      const newMod: HabitatModule = {
        id: makeUid('mod'),
        name: `Expansion Module ${idx}`,
        shape,
        length: 8.4,
        width: 4.8,
        height: shape === 'cylindrical' ? 4.8 : 3.6,
        x: Number((maxX + 6.2).toFixed(2)),
        y: 0,
        z: 0,
        rotationDeg: 0,
        status: 'active',
        pressurized: true,
      };
      next.modules.push(newMod);
      next.hatches.push({
        id: makeUid('hatch'),
        moduleId: newMod.id,
        wallSide: 'east',
        offsetAlongWall: 0,
        width: 1.2,
        height: 2.0,
        clearanceDepth: 1.4,
        kind: 'external_exit',
        status: 'open',
      });
      next.updatedAt = new Date().toISOString();
      commit(next);
      set({ selectedModuleId: newMod.id, selectedZoneId: null, selectedHatchId: null });
    },

    addConnectedModule: (sourceModuleId, wallSide) => {
      const next = structuredClone(get().design);
      const src = next.modules.find((m) => m.id === sourceModuleId);
      if (!src) return;

      const tunnelLen = 2.0;
      const newLen = 8.8;
      const newWid = 4.8;
      const newHeight = src.shape === 'cylindrical' ? 4.8 : 3.8;

      let nx = src.x;
      let nz = src.z;
      let oppWall: WallSide = 'west';

      if (wallSide === 'east') {
        nx = src.x + src.length / 2 + tunnelLen + newLen / 2;
        oppWall = 'west';
      } else if (wallSide === 'west') {
        nx = src.x - src.length / 2 - tunnelLen - newLen / 2;
        oppWall = 'east';
      } else if (wallSide === 'south') {
        nz = src.z + src.width / 2 + tunnelLen + newWid / 2;
        oppWall = 'north';
      } else {
        nz = src.z - src.width / 2 - tunnelLen - newWid / 2;
        oppWall = 'south';
      }

      const newMod: HabitatModule = {
        id: makeUid('mod'),
        name: `Module ${next.modules.length + 1}`,
        shape: 'modular',
        length: newLen,
        width: newWid,
        height: newHeight,
        x: Number(nx.toFixed(2)),
        y: 0,
        z: Number(nz.toFixed(2)),
        rotationDeg: 0,
        status: 'active',
        pressurized: true,
      };
      next.modules.push(newMod);

      const fromHatch: Hatch = {
        id: makeUid('hatch'),
        moduleId: src.id,
        wallSide,
        offsetAlongWall: 0,
        width: 1.4,
        height: 2.0,
        clearanceDepth: 1.4,
        kind: 'module_connector',
        status: 'open',
      };
      const toHatch: Hatch = {
        id: makeUid('hatch'),
        moduleId: newMod.id,
        wallSide: oppWall,
        offsetAlongWall: 0,
        width: 1.4,
        height: 2.0,
        clearanceDepth: 1.4,
        kind: 'module_connector',
        status: 'open',
      };
      const extHatch: Hatch = {
        id: makeUid('hatch'),
        moduleId: newMod.id,
        wallSide,
        offsetAlongWall: 0,
        width: 1.2,
        height: 2.0,
        clearanceDepth: 1.4,
        kind: 'external_exit',
        status: 'open',
      };

      next.hatches.push(fromHatch, toHatch, extHatch);
      next.connections.push({
        id: makeUid('conn'),
        fromModuleId: src.id,
        fromHatchId: fromHatch.id,
        toModuleId: newMod.id,
        toHatchId: toHatch.id,
        tunnelLength: tunnelLen,
        tunnelWidth: 1.6,
        status: 'open',
      });
      next.updatedAt = new Date().toISOString();
      commit(next);
      set({ selectedModuleId: newMod.id, selectedZoneId: null, selectedHatchId: null });
    },

    repositionModuleRelative: (moduleId, dx, dz) => {
      const next = structuredClone(get().design);
      const mod = next.modules.find((m) => m.id === moduleId);
      if (!mod) return;
      mod.x = Number((mod.x + dx).toFixed(2));
      mod.z = Number((mod.z + dz).toFixed(2));
      next.updatedAt = new Date().toISOString();
      commit(next);
    },

    updateModule: (moduleId, patch) => {
      const next = structuredClone(get().design);
      const mod = next.modules.find((m) => m.id === moduleId);
      if (!mod) return;
      Object.assign(mod, patch);
      next.updatedAt = new Date().toISOString();
      commit(next);
    },

    deleteModule: (moduleId) => {
      const current = get().design;
      if (current.modules.length <= 1) return;
      const next = structuredClone(current);
      next.modules = next.modules.filter((m) => m.id !== moduleId);
      next.zones = next.zones.filter((z) => z.moduleId !== moduleId);
      next.hatches = next.hatches.filter((h) => h.moduleId !== moduleId);
      next.connections = next.connections.filter(
        (c) => c.fromModuleId !== moduleId && c.toModuleId !== moduleId
      );
      next.updatedAt = new Date().toISOString();
      commit(next);
      set({
        selectedModuleId: next.modules[0]?.id ?? null,
        selectedZoneId: null,
        selectedHatchId: null,
      });
    },

    addZone: (type, moduleId, coords) => {
      const next = structuredClone(get().design);
      const mod =
        next.modules.find((m) => m.id === (moduleId ?? get().selectedModuleId)) ??
        next.modules.find((m) => m.status === 'active') ??
        next.modules[0];
      if (!mod) return null;

      const cat = ZONE_CATALOG[type];
      const pos =
        coords ??
        findFreePlacementInModule(mod, next.zones, cat.defaultLength, cat.defaultWidth) ??
        { x: 0, z: 0 };

      const newZone: Zone = {
        id: makeUid('zone'),
        moduleId: mod.id,
        type,
        label: cat.label,
        x: Number(pos.x.toFixed(2)),
        y: 0,
        z: Number(pos.z.toFixed(2)),
        length: cat.defaultLength,
        width: cat.defaultWidth,
        height: cat.defaultHeight,
        rotationDeg: 0,
        noiseLevel: cat.noiseLevel,
        stackedLevels: type === 'sleep' ? 2 : undefined,
      };
      next.zones.push(newZone);
      next.updatedAt = new Date().toISOString();
      commit(next);
      set({ selectedZoneId: newZone.id, selectedModuleId: mod.id, selectedHatchId: null });
      return newZone;
    },

    updateZone: (zoneId, patch, skipHistory) => {
      const next = structuredClone(get().design);
      const z = next.zones.find((item) => item.id === zoneId);
      if (!z) return;
      Object.assign(z, patch);
      next.updatedAt = new Date().toISOString();
      commit(next, { skipHistory });
    },

    commitZoneHistorySnapshot: (prevDesign) => {
      const current = get().design;
      const nextReport = evaluateHabitatDesign(current);
      safeWriteStorage(STORAGE_KEYS.activeDraft, current);
      set((state) => ({
        report: nextReport,
        isDirty: true,
        past: [...state.past.slice(-29), prevDesign],
        future: [],
      }));
    },

    rotateZone90: (zoneId) => {
      const next = structuredClone(get().design);
      const z = next.zones.find((item) => item.id === zoneId);
      if (!z || z.locked) return;
      z.rotationDeg = (((z.rotationDeg + 90) % 360) as RotationDeg);
      next.updatedAt = new Date().toISOString();
      commit(next);
    },

    duplicateZone: (zoneId) => {
      const next = structuredClone(get().design);
      const z = next.zones.find((item) => item.id === zoneId);
      if (!z) return;
      const mod = next.modules.find((m) => m.id === z.moduleId);
      const free = mod ? findFreePlacementInModule(mod, next.zones, z.length, z.width) : null;
      const copy: Zone = {
        ...structuredClone(z),
        id: makeUid('zone'),
        label: `${z.label} (Copy)`,
        locked: false,
        x: free ? free.x : Number((z.x + 0.5).toFixed(2)),
        z: free ? free.z : Number((z.z + 0.5).toFixed(2)),
      };
      next.zones.push(copy);
      next.updatedAt = new Date().toISOString();
      commit(next);
      set({ selectedZoneId: copy.id, selectedHatchId: null });
    },

    deleteZone: (zoneId) => {
      const next = structuredClone(get().design);
      next.zones = next.zones.filter((z) => z.id !== zoneId);
      next.updatedAt = new Date().toISOString();
      commit(next);
      set({ selectedZoneId: get().selectedZoneId === zoneId ? null : get().selectedZoneId });
    },

    addHatch: (moduleId, wallSide, kind = 'external_exit') => {
      const next = structuredClone(get().design);
      const newHatch: Hatch = {
        id: makeUid('hatch'),
        moduleId,
        wallSide,
        offsetAlongWall: 0,
        width: 1.2,
        height: 2.0,
        clearanceDepth: 1.4,
        kind,
        status: 'open',
      };
      next.hatches.push(newHatch);
      next.updatedAt = new Date().toISOString();
      commit(next);
      set({ selectedHatchId: newHatch.id, selectedZoneId: null });
    },

    updateHatch: (hatchId, patch) => {
      const next = structuredClone(get().design);
      const h = next.hatches.find((item) => item.id === hatchId);
      if (!h) return;
      Object.assign(h, patch);
      next.updatedAt = new Date().toISOString();
      commit(next);
    },

    deleteHatch: (hatchId) => {
      const next = structuredClone(get().design);
      next.hatches = next.hatches.filter((h) => h.id !== hatchId);
      next.connections = next.connections.filter(
        (c) => c.fromHatchId !== hatchId && c.toHatchId !== hatchId
      );
      next.updatedAt = new Date().toISOString();
      commit(next);
      set({ selectedHatchId: null });
    },

    toggleConnectionStatus: (connId) => {
      const next = structuredClone(get().design);
      const conn = next.connections.find((c) => c.id === connId);
      if (!conn) return;
      conn.status = conn.status === 'open' ? 'sealed' : 'open';
      next.updatedAt = new Date().toISOString();
      commit(next);
    },

    applyFix: (fixAction) => {
      const fixed = applyDeterministicFix(get().design, fixAction);
      commit(fixed);
    },

    applyLayoutDesign: (newDesign, backupLabel) => {
      if (backupLabel) {
        get().saveNamedSnapshot(backupLabel);
      }
      commit(structuredClone(newDesign));
    },

    saveNamedSnapshot: (name) => {
      const { design, report, snapshots } = get();
      const snapName =
        name?.trim() || `${design.name} · ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
      const snap: HabitatSnapshot = {
        id: makeUid('snap'),
        name: snapName,
        savedAt: new Date().toISOString(),
        overallScore: report.overallScore,
        design: structuredClone({ ...design, name: snapName }),
      };
      const updated = [snap, ...snapshots];
      safeWriteStorage(STORAGE_KEYS.snapshots, updated);
      set({ snapshots: updated, isDirty: false });
      return snap;
    },

    loadSnapshot: (snapshotId) => {
      const snap = get().snapshots.find((s) => s.id === snapshotId);
      if (!snap) return;
      const loaded = structuredClone(snap.design);
      const rep = evaluateHabitatDesign(loaded);
      safeWriteStorage(STORAGE_KEYS.activeDraft, loaded);
      set({
        design: loaded,
        report: rep,
        past: [],
        future: [],
        isDirty: false,
        hasConfiguredMission: true,
        setupWizardOpen: false,
        selectedModuleId: loaded.modules[0]?.id ?? null,
        selectedZoneId: null,
        selectedHatchId: null,
        activeSimulation: null,
        activeTab: 'overview',
      });
    },

    renameSnapshot: (snapshotId, newName) => {
      const trimmed = newName.trim();
      if (!trimmed) return;
      const updated = get().snapshots.map((s) =>
        s.id === snapshotId
          ? { ...s, name: trimmed, design: { ...s.design, name: trimmed } }
          : s
      );
      safeWriteStorage(STORAGE_KEYS.snapshots, updated);
      set({ snapshots: updated });
    },

    deleteSnapshot: (snapshotId) => {
      const updated = get().snapshots.filter((s) => s.id !== snapshotId);
      safeWriteStorage(STORAGE_KEYS.snapshots, updated);
      set({ snapshots: updated });
    },

    saveComparison: (
      name,
      snapshotAId,
      snapshotBId,
      snapshotAName,
      snapshotBName,
      scoreA,
      scoreB
    ) => {
      const entry: SavedComparison = {
        id: makeUid('cmp'),
        name: name.trim() || `${snapshotAName} vs ${snapshotBName}`,
        createdAt: new Date().toISOString(),
        snapshotAId,
        snapshotBId,
        snapshotAName,
        snapshotBName,
        scoreA,
        scoreB,
      };
      const updated = [entry, ...get().comparisons];
      safeWriteStorage(STORAGE_KEYS.comparisons, updated);
      set({ comparisons: updated });
    },

    deleteComparison: (id) => {
      const updated = get().comparisons.filter((c) => c.id !== id);
      safeWriteStorage(STORAGE_KEYS.comparisons, updated);
      set({ comparisons: updated });
    },

    exportDesignJson: () => {
      const { design, report } = get();
      return JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          ruleProfileVersion: BASELINE_RULE_PROFILE.version,
          assessmentCoverage: report.assessmentCoverage,
          design,
        },
        null,
        2
      );
    },

    importDesignJson: (raw) => {
      try {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        const candidate = (parsed.design ?? parsed) as Partial<HabitatDesign>;
        if (
          !candidate ||
          typeof candidate !== 'object' ||
          !candidate.mission ||
          typeof candidate.mission.crewSize !== 'number' ||
          candidate.mission.crewSize <= 0 ||
          !Array.isArray(candidate.modules) ||
          candidate.modules.length === 0 ||
          !Array.isArray(candidate.zones) ||
          !Array.isArray(candidate.hatches) ||
          !Array.isArray(candidate.connections)
        ) {
          return { ok: false, error: 'Invalid HabiForge JSON schema: missing mission, modules, zones, hatches, or connections.' };
        }

        const invalidMod = candidate.modules.some(
          (m) => !(m.length > 0 && m.width > 0 && m.height > 0)
        );
        if (invalidMod) {
          return { ok: false, error: 'All modules must have positive length, width, and height.' };
        }

        const imported: HabitatDesign = {
          ...(candidate as HabitatDesign),
          id: candidate.id || makeUid('hab'),
          name: candidate.name || 'Imported Habitat',
          updatedAt: new Date().toISOString(),
          ruleProfileVersion: candidate.ruleProfileVersion || BASELINE_RULE_PROFILE.version,
        };
        const rep = evaluateHabitatDesign(imported);
        safeWriteStorage(STORAGE_KEYS.activeDraft, imported);
        set({
          design: imported,
          report: rep,
          past: [],
          future: [],
          isDirty: false,
          selectedModuleId: imported.modules[0]?.id ?? null,
          selectedZoneId: null,
          selectedHatchId: null,
          activeSimulation: null,
        });
        return { ok: true };
      } catch {
        return { ok: false, error: 'Malformed JSON file.' };
      }
    },

    resetToDemoPreset: () => {
      const { mission } = get().design;
      const fresh = createStarterHabitat(
        mission.environment,
        mission.shape,
        mission.crewSize,
        mission.durationDays
      );
      commit(fresh);
      set({
        isDirty: false,
        selectedModuleId: fresh.modules[0]?.id ?? null,
        selectedZoneId: null,
        selectedHatchId: null,
        activeSimulation: null,
        cameraResetNonce: get().cameraResetNonce + 1,
      });
    },
  };
});
