import { create } from 'zustand';
import { createStarterHabitat } from '@/src/data/presets';
import { ZONE_CATALOG } from '@/src/data/zoneCatalog';
import {
  applyDeterministicFix,
  evaluateHabitatDesign,
  findValidPlacementInModule,
} from '@/src/engine/scoringEngine';
import {
  computeModulePositionForSide,
  findOverlappingModules,
  getDefaultNewModuleDimensions,
} from '@/src/engine/geometryEngine';
import {
  applySimulationMitigation,
  runHabitatSimulation,
} from '@/src/engine/simulationEngine';
import {
  DeterministicFix,
  EnvironmentType,
  HabitatDesign,
  HabitatShape,
  HatchSpec,
  MissionConfig,
  ModuleSpec,
  RuleProfile,
  SavedComparison,
  SavedSnapshot,
  ScoreSummary,
  SimulationConfig,
  SimulationResult,
  ZoneSpec,
  ZoneType,
} from '@/src/types/habitat';

const STORAGE_DRAFT_KEY = 'habiforge_active_draft_v1';
const STORAGE_SNAPSHOTS_KEY = 'habiforge_snapshots_v1';
const STORAGE_SETUP_DONE_KEY = 'habiforge_setup_done_v1';
const STORAGE_COMPARISONS_KEY = 'habiforge_comparisons_v1';
const STORAGE_THEME_KEY = 'habiforge_theme_v1';

export type WorkspaceTab = 'overview' | 'edit' | 'simulate' | 'analysis' | 'compare' | 'saved';
export type ViewportRenderMode = '3d' | '2d';
export type View3DStyle = 'cutaway' | 'exterior' | 'exploded';
export type ViewportTool = 'move' | 'rotate' | 'hand' | 'ruler';
export type ModuleAttachSide = 'left' | 'right' | 'front' | 'back';
export type UITheme = 'dark' | 'light';

export interface RulerLine {
  id: string;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
}

export interface HistoryEntry {
  design: HabitatDesign;
  rulerLines: RulerLine[];
}

interface HabitatStoreState {
  design: HabitatDesign;
  score: ScoreSummary;
  rulerLines: RulerLine[];
  past: HistoryEntry[];
  future: HistoryEntry[];
  hasConfiguredMission: boolean;
  activeTab: WorkspaceTab;
  viewportMode: ViewportRenderMode;
  view3DStyle: View3DStyle;
  viewportTool: ViewportTool;
  showLabels3D: boolean;
  insideMode: boolean;
  conflictFocusOnly: boolean;
  gridSnap: boolean;
  showGrid: boolean;
  theme: UITheme;
  selectedModuleId: string | null;
  selectedZoneId: string | null;
  selectedHatchId: string | null;
  cameraResetNonce: number;
  savedStatus: 'saved' | 'unsaved';
  activeSnapshotId: string | null;
  snapshots: SavedSnapshot[];
  savedComparisons: SavedComparison[];
  activeComparisonPair: {
    leftId: string;
    rightId: string;
    viewMode: '2d' | '3d';
  };
  activeSimulation: SimulationResult | null;
  viewportHeaderMinimized: boolean;
  setupWizardOpen: boolean;
  newMissionConfirmOpen: boolean;
  settingsModalOpen: boolean;
  autoDesignOpen: boolean;
  resetConfirmOpen: boolean;
  toastMessage: { text: string; tone: 'info' | 'success' | 'warning' | 'error' } | null;

  // Navigation & View actions
  setActiveTab: (tab: WorkspaceTab) => void;
  setViewportMode: (mode: ViewportRenderMode) => void;
  setView3DStyle: (style: View3DStyle) => void;
  setViewportTool: (tool: ViewportTool) => void;
  setShowLabels3D: (show: boolean) => void;
  setInsideMode: (val: boolean) => void;
  setConflictFocusOnly: (val: boolean) => void;
  setGridSnap: (val: boolean) => void;
  setShowGrid: (val: boolean) => void;
  setTheme: (theme: UITheme) => void;
  setViewportHeaderMinimized: (val: boolean) => void;
  triggerCameraReset: () => void;
  setSetupWizardOpen: (open: boolean) => void;
  setNewMissionConfirmOpen: (open: boolean) => void;
  markSetupDone: () => void;
  startFreshSetup: () => void;
  setSettingsModalOpen: (open: boolean) => void;
  setAutoDesignOpen: (open: boolean) => void;
  setResetConfirmOpen: (open: boolean) => void;
  showToast: (text: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
  clearToast: () => void;

  // Selection
  selectModule: (moduleId: string | null) => void;
  selectZone: (zoneId: string | null) => void;
  selectHatch: (hatchId: string | null) => void;

  // Design mutations
  replaceDesign: (
    nextDesign: HabitatDesign,
    pushHistory?: boolean,
    options?: { markUnsaved?: boolean; clearSnapshot?: boolean }
  ) => void;
  renameDesign: (name: string) => void;
  updateMission: (patch: Partial<MissionConfig>) => void;
  updateRuleProfile: (profile: RuleProfile) => void;
  addZone: (type: ZoneType, moduleId?: string, coords?: { x: number; z: number }) => void;
  updateZone: (zoneId: string, patch: Partial<ZoneSpec>, recordHistory?: boolean) => void;
  duplicateZone: (zoneId: string) => void;
  deleteZone: (zoneId: string) => void;
  addConnectedModule: (opts?: {
    shape?: Exclude<HabitatShape, 'modular'>;
    anchorModuleId?: string;
    side?: ModuleAttachSide;
    gap?: number;
    attached?: boolean;
  }) => void;
  repositionModuleRelative: (
    moduleId: string,
    anchorModuleId: string,
    side: ModuleAttachSide,
    gap: number,
    attached: boolean
  ) => void;
  updateModule: (moduleId: string, patch: Partial<ModuleSpec>, recordHistory?: boolean) => void;
  deleteModule: (moduleId: string) => void;
  updateHatch: (hatchId: string, patch: Partial<HatchSpec>) => void;
  addExternalExit: (moduleId: string, wall: HatchSpec['wall']) => void;
  applyFix: (fix: DeterministicFix) => void;

  // 2D Ruler measurements (integrated with unified Undo / Redo)
  addRulerLine: (line: Omit<RulerLine, 'id'>) => void;
  updateRulerLine: (lineId: string, patch: Partial<Omit<RulerLine, 'id'>>, recordHistory?: boolean) => void;
  deleteRulerLine: (lineId: string) => void;
  clearRulerLines: () => void;

  // Undo / Redo
  undo: () => void;
  redo: () => void;

  // Simulation (non-destructive)
  executeSimulation: (config: SimulationConfig) => void;
  executeSimulationMitigation: (actionId: string) => void;
  clearSimulation: () => void;
  applyRecoveryAsNewVersion: (recoveredDesign: HabitatDesign, label: string) => void;

  // Persistence, Snapshots & Comparisons
  saveNamedSnapshot: (name: string, note?: string, kind?: SavedSnapshot['kind']) => void;
  overwriteActiveSnapshot: (name?: string, note?: string) => void;
  renameSnapshot: (snapshotId: string, name: string) => void;
  loadSnapshot: (snapshotId: string) => void;
  deleteSnapshot: (snapshotId: string) => void;
  setActiveComparisonPair: (patch: Partial<{ leftId: string; rightId: string; viewMode: '2d' | '3d' }>) => void;
  saveComparison: (
    entry: Omit<SavedComparison, 'id' | 'createdAt'>,
    options?: { replaceId?: string }
  ) => { comparison: SavedComparison; action: 'created' | 'replaced' | 'unchanged' };
  deleteComparison: (comparisonId: string) => void;
  loadComparisonIntoView: (comparisonId: string) => void;
  importDesignJson: (rawJson: string) => { ok: boolean; error?: string };
  resetToDemoPreset: (env?: EnvironmentType) => void;
}

function safeStorageGet(key: string): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeStorageSet(key: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, value);
    }
  } catch {
    // ignore
  }
}

function safeStorageRemove(key: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(key);
    }
  } catch {
    // ignore
  }
}

function loadInitialDesign(): HabitatDesign {
  return createStarterHabitat({
    name: 'Orbital Modular Station',
    environment: 'orbit',
    shape: 'modular',
    crewSize: 6,
    durationDays: 180,
  });
}

function loadInitialSnapshots(defaultDesign: HabitatDesign): SavedSnapshot[] {
  try {
    const raw = safeStorageGet(STORAGE_SNAPSHOTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as SavedSnapshot[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // ignore
  }
  const distributedDemo = createStarterHabitat({
    name: 'Orbital Habitat · Distributed Resilience',
    environment: 'orbit',
    shape: 'modular',
    crewSize: 6,
    durationDays: 180,
  });
  const modB = distributedDemo.modules[1];
  if (modB) {
    modB.length = 15.2;
    modB.x = modB.length / 2 + 1.0 + (distributedDemo.modules[0].length - 12.6) * 0;
    const spot = findValidPlacementInModule(distributedDemo, modB.id, 2.4, 1.85, 2.4) ?? {
      x: 5.1,
      z: -1.45,
    };
    distributedDemo.zones.push({
      id: 'zone-sleep-backup-demo',
      moduleId: modB.id,
      type: 'sleep',
      name: 'Contingency Sleep Pods',
      x: spot.x,
      y: 0,
      z: spot.z,
      length: 2.4,
      width: 1.85,
      height: 2.4,
      rotationDeg: 0,
      berthConfig: {
        berthLength: 2.0,
        berthWidth: 0.9,
        berthHeight: 1.0,
        accessClearance: 0.5,
        allowStacking: true,
        stackedLevels: 2,
      },
    });
  }
  const baseScore = evaluateHabitatDesign(defaultDesign);
  const distScore = evaluateHabitatDesign(distributedDemo);
  return [
    {
      id: 'snap-baseline-orbital',
      name: 'Baseline Orbital (6 Crew · 180d)',
      note: 'Reference modular station with consolidated sleeping quarters in Module A.',
      savedAt: defaultDesign.createdAt,
      kind: 'manual',
      design: defaultDesign,
      score: baseScore.overallScore,
      status: baseScore.status,
    },
    {
      id: 'snap-distributed-orbital',
      name: 'Distributed Sleep Variant',
      note: 'Splits contingency berths into Module B to survive single-module loss.',
      savedAt: distributedDemo.createdAt,
      kind: 'manual',
      design: distributedDemo,
      score: distScore.overallScore,
      status: distScore.status,
    },
  ];
}

function loadInitialComparisons(): SavedComparison[] {
  try {
    const raw = safeStorageGet(STORAGE_COMPARISONS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as SavedComparison[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [];
}

function persistDraft(design: HabitatDesign) {
  safeStorageSet(STORAGE_DRAFT_KEY, JSON.stringify(design));
}

function persistSnapshots(snapshots: SavedSnapshot[]) {
  safeStorageSet(STORAGE_SNAPSHOTS_KEY, JSON.stringify(snapshots));
}

function persistComparisons(comparisons: SavedComparison[]) {
  safeStorageSet(STORAGE_COMPARISONS_KEY, JSON.stringify(comparisons));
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

export function getDesignFeatureFingerprint(design: HabitatDesign): string {
  const normalized = {
    mission: {
      crewSize: design.mission.crewSize,
      durationDays: design.mission.durationDays,
      environment: design.mission.environment,
      shape: design.mission.shape,
      priority: design.mission.priority,
      oxygenReserveKg: design.mission.oxygenReserveKg ?? null,
      waterReserveLiters: design.mission.waterReserveLiters ?? null,
      powerGenerationKw: design.mission.powerGenerationKw ?? null,
      batteryReserveKwh: design.mission.batteryReserveKwh ?? null,
      powerLoadKw: design.mission.powerLoadKw ?? null,
    },
    modules: [...design.modules]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((m) => ({
        name: m.name,
        shape: m.shape,
        length: Number(m.length.toFixed(2)),
        width: Number(m.width.toFixed(2)),
        height: Number(m.height.toFixed(2)),
        x: Number(m.x.toFixed(2)),
        y: Number(m.y.toFixed(2)),
        z: Number(m.z.toFixed(2)),
        isolated: Boolean(m.isolated),
        damaged: Boolean(m.damaged),
      })),
    zones: [...design.zones]
      .sort((a, b) => `${a.moduleId}:${a.type}:${a.name}`.localeCompare(`${b.moduleId}:${b.type}:${b.name}`))
      .map((z) => ({
        moduleId: z.moduleId,
        type: z.type,
        name: z.name,
        x: Number(z.x.toFixed(2)),
        y: Number(z.y.toFixed(2)),
        z: Number(z.z.toFixed(2)),
        length: Number(z.length.toFixed(2)),
        width: Number(z.width.toFixed(2)),
        height: Number(z.height.toFixed(2)),
        rotationDeg: z.rotationDeg,
        berthConfig: z.berthConfig ?? null,
        workstations: z.workstations ?? null,
        exerciseStations: z.exerciseStations ?? null,
        hygieneUnits: z.hygieneUnits ?? null,
        medicalPositions: z.medicalPositions ?? null,
        supportedCrewRating: z.supportedCrewRating ?? null,
        powerOutputKw: z.powerOutputKw ?? null,
      })),
    hatches: [...design.hatches]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((h) => ({
        moduleId: h.moduleId,
        kind: h.kind,
        wall: h.wall,
        offset: Number(h.offset.toFixed(2)),
        status: h.status,
      })),
    connections: [...design.connections]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((c) => ({
        fromModuleId: c.fromModuleId,
        toModuleId: c.toModuleId,
        status: c.status,
        tunnelLength: Number(c.tunnelLength.toFixed(2)),
      })),
    ruleProfileId: design.ruleProfile.id,
    activeHazards: design.activeHazards ?? null,
  };
  return JSON.stringify(normalized);
}

const initialDesign = loadInitialDesign();
const initialScore = evaluateHabitatDesign(initialDesign);
const initialSnapshots = loadInitialSnapshots(initialDesign);
const initialComparisons = loadInitialComparisons();

export const useHabitatStore = create<HabitatStoreState>((set, get) => {
  const commitDesign = (next: HabitatDesign, pushHistory = true) => {
    const prev = get().design;
    const prevRuler = get().rulerLines;
    const stamped: HabitatDesign = { ...next, updatedAt: new Date().toISOString() };
    const nextScore = evaluateHabitatDesign(stamped);
    persistDraft(stamped);
    set((state) => ({
      design: stamped,
      score: nextScore,
      past: pushHistory
        ? [...state.past.slice(-39), { design: prev, rulerLines: prevRuler }]
        : state.past,
      future: pushHistory ? [] : state.future,
      savedStatus: pushHistory ? 'unsaved' : state.savedStatus,
    }));
  };

  return {
    design: initialDesign,
    score: initialScore,
    rulerLines: [],
    past: [],
    future: [],
    // Always open directly into Mission Configurator on initial website load
    hasConfiguredMission: false,
    activeTab: 'overview',
    viewportMode: '3d',
    view3DStyle: 'cutaway',
    viewportTool: 'move',
    showLabels3D: true,
    insideMode: false,
    conflictFocusOnly: false,
    gridSnap: true,
    showGrid: true,
    theme: (safeStorageGet(STORAGE_THEME_KEY) === 'light' ? 'light' : 'dark') as UITheme,
    selectedModuleId: initialDesign.modules[0]?.id ?? null,
    selectedZoneId: null,
    selectedHatchId: null,
    cameraResetNonce: 0,
    savedStatus: 'unsaved',
    activeSnapshotId: null,
    snapshots: initialSnapshots,
    savedComparisons: initialComparisons,
    activeComparisonPair: {
      leftId: '__current__',
      rightId: initialSnapshots[1]?.id ?? initialSnapshots[0]?.id ?? '__current__',
      viewMode: '2d',
    },
    activeSimulation: null,
    viewportHeaderMinimized: false,
    setupWizardOpen: true,
    newMissionConfirmOpen: false,
    settingsModalOpen: false,
    autoDesignOpen: false,
    resetConfirmOpen: false,
    toastMessage: null,

    setActiveTab: (tab) =>
      set((s) => ({
        activeTab: tab,
        selectedZoneId: tab === 'overview' ? null : s.selectedZoneId,
        selectedHatchId: tab === 'overview' ? null : s.selectedHatchId,
        viewportTool:
          tab === s.activeTab
            ? s.viewportTool
            : tab === 'edit'
            ? 'move'
            : 'rotate',
      })),
    setViewportMode: (mode) =>
      set((s) => ({
        viewportMode: mode,
        viewportTool: mode === '3d' && s.viewportTool === 'ruler' ? (s.activeTab === 'edit' ? 'move' : 'rotate') : s.viewportTool,
      })),
    setView3DStyle: (style) => set({ view3DStyle: style }),
    setViewportTool: (tool) => set({ viewportTool: tool }),
    setShowLabels3D: (show) => set({ showLabels3D: show }),
    setInsideMode: (val) => set({ insideMode: val, viewportMode: '3d' }),
    setConflictFocusOnly: (val) => set({ conflictFocusOnly: val }),
    setGridSnap: (val) => set({ gridSnap: val }),
    setShowGrid: (val) => set({ showGrid: val }),
    setTheme: (theme) => {
      safeStorageSet(STORAGE_THEME_KEY, theme);
      set({ theme });
    },
    setViewportHeaderMinimized: (val) => set({ viewportHeaderMinimized: val }),
    triggerCameraReset: () =>
      set((s) => ({ insideMode: false, cameraResetNonce: s.cameraResetNonce + 1 })),
    setSetupWizardOpen: (open) => set({ setupWizardOpen: open }),
    setNewMissionConfirmOpen: (open) => set({ newMissionConfirmOpen: open }),
    markSetupDone: () => {
      safeStorageSet(STORAGE_SETUP_DONE_KEY, 'true');
      set({ hasConfiguredMission: true });
    },
    startFreshSetup: () => {
      safeStorageRemove(STORAGE_SETUP_DONE_KEY);
      set({
        hasConfiguredMission: false,
        setupWizardOpen: true,
        newMissionConfirmOpen: false,
        resetConfirmOpen: false,
        activeSimulation: null,
        activeSnapshotId: null,
        savedStatus: 'unsaved',
      });
    },
    setSettingsModalOpen: (open) => set({ settingsModalOpen: open }),
    setAutoDesignOpen: (open) => set({ autoDesignOpen: open }),
    setResetConfirmOpen: (open) => set({ resetConfirmOpen: open }),
    showToast: (text, tone = 'info') => set({ toastMessage: { text, tone } }),
    clearToast: () => set({ toastMessage: null }),

    selectModule: (moduleId) =>
      set({ selectedModuleId: moduleId, selectedZoneId: null, selectedHatchId: null }),
    selectZone: (zoneId) => {
      const z = get().design.zones.find((item) => item.id === zoneId);
      set({
        selectedZoneId: zoneId,
        selectedModuleId: z?.moduleId ?? get().selectedModuleId,
        selectedHatchId: null,
      });
    },
    selectHatch: (hatchId) => {
      const h = get().design.hatches.find((item) => item.id === hatchId);
      set({
        selectedHatchId: hatchId,
        selectedModuleId: h?.moduleId ?? get().selectedModuleId,
        selectedZoneId: null,
      });
    },

    replaceDesign: (nextDesign, pushHistory = true, options) => {
      commitDesign(nextDesign, pushHistory);
      set((state) => ({
        selectedModuleId: nextDesign.modules[0]?.id ?? null,
        selectedZoneId: null,
        selectedHatchId: null,
        activeSimulation: null,
        savedStatus: options?.markUnsaved ? 'unsaved' : state.savedStatus,
        activeSnapshotId: options?.clearSnapshot ? null : state.activeSnapshotId,
      }));
    },

    renameDesign: (name) => {
      commitDesign({ ...get().design, name });
    },

    updateMission: (patch) => {
      const curr = get().design;
      commitDesign({
        ...curr,
        mission: { ...curr.mission, ...patch },
      });
    },

    updateRuleProfile: (profile) => {
      const curr = get().design;
      commitDesign({
        ...curr,
        ruleProfile: profile,
      });
    },

    addZone: (type, moduleId, coords) => {
      const curr = get().design;
      const targetMod =
        curr.modules.find((m) => m.id === moduleId) ??
        curr.modules.find((m) => m.id === get().selectedModuleId) ??
        curr.modules[0];
      if (!targetMod) return;

      const cat = ZONE_CATALOG[type];
      const spot =
        coords ??
        findValidPlacementInModule(
          curr,
          targetMod.id,
          cat.defaultLength,
          cat.defaultWidth,
          cat.defaultHeight
        ) ?? { x: 0, z: 0 };

      const newZone: ZoneSpec = {
        id: `zone-${type}-${Date.now().toString(36)}`,
        moduleId: targetMod.id,
        type,
        name: cat.label,
        x: spot.x,
        y: 0,
        z: spot.z,
        length: cat.defaultLength,
        width: cat.defaultWidth,
        height: cat.defaultHeight,
        rotationDeg: 0,
        ...(type === 'sleep'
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
        ...(type === 'life_support' ? { supportedCrewRating: curr.mission.crewSize } : {}),
        ...(type === 'power' ? { powerOutputKw: curr.mission.crewSize * 2 } : {}),
      };

      commitDesign({
        ...curr,
        zones: [...curr.zones, newZone],
      });
      set({ selectedZoneId: newZone.id, selectedModuleId: targetMod.id });
    },

    updateZone: (zoneId, patch, recordHistory = true) => {
      const curr = get().design;
      const nextZones = curr.zones.map((z) => (z.id === zoneId ? { ...z, ...patch } : z));
      commitDesign({ ...curr, zones: nextZones }, recordHistory);
    },

    duplicateZone: (zoneId) => {
      const curr = get().design;
      const src = curr.zones.find((z) => z.id === zoneId);
      if (!src) return;
      const spot =
        findValidPlacementInModule(curr, src.moduleId, src.length, src.width, src.height) ?? {
          x: src.x + 0.5,
          z: src.z + 0.5,
        };
      const dup: ZoneSpec = {
        ...structuredClone(src),
        id: `zone-${src.type}-${Date.now().toString(36)}`,
        name: `${src.name} (Copy)`,
        x: spot.x,
        z: spot.z,
        locked: false,
      };
      commitDesign({ ...curr, zones: [...curr.zones, dup] });
      set({ selectedZoneId: dup.id });
    },

    deleteZone: (zoneId) => {
      const curr = get().design;
      commitDesign({
        ...curr,
        zones: curr.zones.filter((z) => z.id !== zoneId),
      });
      if (get().selectedZoneId === zoneId) {
        set({ selectedZoneId: null });
      }
    },

    addConnectedModule: (opts) => {
      const curr = get().design;
      const shape = opts?.shape ?? 'cylindrical';
      const side = opts?.side ?? 'right';
      const gap = Math.max(0.4, Math.min(8.0, opts?.gap ?? 2.0));
      const attached = opts?.attached ?? true;
      const anchor =
        curr.modules.find((m) => m.id === opts?.anchorModuleId) ??
        curr.modules.find((m) => m.id === get().selectedModuleId) ??
        curr.modules[curr.modules.length - 1];

      const modIdx = curr.modules.length + 1;
      const { length: newLen, width: newWid, height: newHei } = getDefaultNewModuleDimensions(shape);

      const pos = anchor
        ? computeModulePositionForSide(anchor, { length: newLen, width: newWid }, side, gap)
        : { x: 0, z: 0 };

      const newMod: ModuleSpec = {
        id: `mod-${Date.now().toString(36)}`,
        name: `Module ${String.fromCharCode(64 + modIdx)}`,
        shape,
        length: newLen,
        width: newWid,
        height: newHei,
        x: pos.x,
        y: 0,
        z: pos.z,
      };

      const overlapping = findOverlappingModules(newMod, curr.modules, 0.2);
      if (overlapping.length > 0) {
        set({
          toastMessage: {
            text: `Cannot add module on ${side} of ${anchor?.name ?? 'selected module'} — position overlaps ${overlapping[0].name}. Choose an open side or adjust the gap.`,
            tone: 'warning',
          },
        });
        return;
      }

      const newHatches = [...curr.hatches];
      const newConnections = [...curr.connections];

      if (anchor && attached) {
        const walls = wallForSide(side);
        const anchorHatchId = `hatch-${anchor.id}-to-${newMod.id}`;
        const newHatchId = `hatch-${newMod.id}-to-${anchor.id}`;
        const exitWall: HatchSpec['wall'] = side === 'left' ? 'west' : side === 'right' ? 'east' : side === 'front' ? 'south' : 'north';

        newHatches.push(
          {
            id: anchorHatchId,
            moduleId: anchor.id,
            name: `Tunnel Hatch (${anchor.name} → ${newMod.name})`,
            kind: 'internal_hatch',
            wall: walls.anchorWall,
            offset: 0,
            width: 1.2,
            clearanceDepth: 1.1,
            status: 'open',
            connectsToModuleId: newMod.id,
          },
          {
            id: newHatchId,
            moduleId: newMod.id,
            name: `Tunnel Hatch (${newMod.name} → ${anchor.name})`,
            kind: 'internal_hatch',
            wall: walls.newWall,
            offset: 0,
            width: 1.2,
            clearanceDepth: 1.1,
            status: 'open',
            connectsToModuleId: anchor.id,
          },
          {
            id: `hatch-${newMod.id}-exit`,
            moduleId: newMod.id,
            name: `${newMod.name} External Exit`,
            kind: 'external_exit',
            wall: exitWall,
            offset: 0,
            width: 1.2,
            clearanceDepth: 1.2,
            status: 'open',
          }
        );

        newConnections.push({
          id: `conn-${anchor.id}-${newMod.id}`,
          fromModuleId: anchor.id,
          toModuleId: newMod.id,
          fromHatchId: anchorHatchId,
          toHatchId: newHatchId,
          status: 'open',
          tunnelLength: gap,
        });
      } else {
        // Standalone unattached module still gets an external exit so user can inspect reachability
        newHatches.push({
          id: `hatch-${newMod.id}-exit`,
          moduleId: newMod.id,
          name: `${newMod.name} External Exit`,
          kind: 'external_exit',
          wall: 'east',
          offset: 0,
          width: 1.2,
          clearanceDepth: 1.2,
          status: 'open',
        });
      }

      commitDesign({
        ...curr,
        mission: { ...curr.mission, shape: 'modular' },
        modules: [...curr.modules, newMod],
        hatches: newHatches,
        connections: newConnections,
      });
      set({ selectedModuleId: newMod.id, selectedZoneId: null });
    },

    repositionModuleRelative: (moduleId, anchorModuleId, side, gap, attached) => {
      const curr = get().design;
      const mod = curr.modules.find((m) => m.id === moduleId);
      const anchor = curr.modules.find((m) => m.id === anchorModuleId);
      if (!mod || !anchor || mod.id === anchor.id) return;

      const safeGap = Math.max(0.3, Math.min(10, gap));
      const pos = computeModulePositionForSide(anchor, mod, side, safeGap);
      const overlapping = findOverlappingModules(
        { id: mod.id, x: pos.x, z: pos.z, length: mod.length, width: mod.width },
        curr.modules,
        0.2
      );
      if (overlapping.length > 0) {
        set({
          toastMessage: {
            text: `Cannot move ${mod.name} to ${side} of ${anchor.name} — position overlaps ${overlapping[0].name}.`,
            tone: 'warning',
          },
        });
        return;
      }
      const walls = wallForSide(side);

      const nextModules = curr.modules.map((m) =>
        m.id === moduleId ? { ...m, x: pos.x, z: pos.z } : m
      );

      // Find or create connection between moduleId and anchorModuleId
      const existingConn = curr.connections.find(
        (c) =>
          (c.fromModuleId === anchorModuleId && c.toModuleId === moduleId) ||
          (c.fromModuleId === moduleId && c.toModuleId === anchorModuleId)
      );

      let nextHatches = [...curr.hatches];
      let nextConnections = [...curr.connections];

      if (existingConn) {
        const anchorIsFrom = existingConn.fromModuleId === anchorModuleId;
        const anchorHatchId = anchorIsFrom ? existingConn.fromHatchId : existingConn.toHatchId;
        const modHatchId = anchorIsFrom ? existingConn.toHatchId : existingConn.fromHatchId;

        nextHatches = nextHatches.map((h) => {
          if (h.id === anchorHatchId) return { ...h, wall: walls.anchorWall };
          if (h.id === modHatchId) return { ...h, wall: walls.newWall };
          return h;
        });
        nextConnections = nextConnections.map((c) =>
          c.id === existingConn.id
            ? {
                ...c,
                tunnelLength: safeGap,
                status: attached ? 'open' : 'detached',
              }
            : c
        );
      } else if (attached) {
        const anchorHatchId = `hatch-${anchor.id}-to-${mod.id}-${Date.now().toString(36).slice(-3)}`;
        const modHatchId = `hatch-${mod.id}-to-${anchor.id}-${Date.now().toString(36).slice(-3)}`;
        nextHatches.push(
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
        nextConnections.push({
          id: `conn-${anchor.id}-${mod.id}`,
          fromModuleId: anchor.id,
          toModuleId: mod.id,
          fromHatchId: anchorHatchId,
          toHatchId: modHatchId,
          status: 'open',
          tunnelLength: safeGap,
        });
      }

      commitDesign({
        ...curr,
        modules: nextModules,
        hatches: nextHatches,
        connections: nextConnections,
      });
    },

    updateModule: (moduleId, patch, recordHistory = true) => {
      const curr = get().design;
      const existing = curr.modules.find((m) => m.id === moduleId);
      if (!existing) return;
      const candidate: ModuleSpec = { ...existing, ...patch };
      const footprintChanged =
        patch.x !== undefined ||
        patch.z !== undefined ||
        patch.length !== undefined ||
        patch.width !== undefined;
      if (footprintChanged && recordHistory) {
        const prevOverlaps = new Set(
          findOverlappingModules(existing, curr.modules, 0.2).map((m) => m.id)
        );
        const newOverlaps = findOverlappingModules(candidate, curr.modules, 0.2).filter(
          (m) => !prevOverlaps.has(m.id)
        );
        if (newOverlaps.length > 0) {
          set({
            toastMessage: {
              text: `Cannot resize or move ${existing.name} — overlaps ${newOverlaps[0].name}.`,
              tone: 'warning',
            },
          });
          return;
        }
      }
      commitDesign(
        {
          ...curr,
          modules: curr.modules.map((m) => (m.id === moduleId ? candidate : m)),
        },
        recordHistory
      );
    },

    deleteModule: (moduleId) => {
      const curr = get().design;
      if (curr.modules.length <= 1) return;
      const remaining = curr.modules.filter((m) => m.id !== moduleId);
      commitDesign({
        ...curr,
        modules: remaining,
        zones: curr.zones.filter((z) => z.moduleId !== moduleId),
        hatches: curr.hatches.filter((h) => h.moduleId !== moduleId),
        connections: curr.connections.filter(
          (c) => c.fromModuleId !== moduleId && c.toModuleId !== moduleId
        ),
      });
      set({ selectedModuleId: remaining[0]?.id ?? null, selectedZoneId: null });
    },

    updateHatch: (hatchId, patch) => {
      const curr = get().design;
      commitDesign({
        ...curr,
        hatches: curr.hatches.map((h) => (h.id === hatchId ? { ...h, ...patch } : h)),
      });
    },

    addExternalExit: (moduleId, wall) => {
      const curr = get().design;
      const newHatch: HatchSpec = {
        id: `hatch-exit-${Date.now().toString(36)}`,
        moduleId,
        name: `External Exit (${wall.toUpperCase()})`,
        kind: 'external_exit',
        wall,
        offset: 0,
        width: 1.2,
        clearanceDepth: 1.2,
        status: 'open',
      };
      commitDesign({
        ...curr,
        hatches: [...curr.hatches, newHatch],
      });
      set({ selectedHatchId: newHatch.id });
    },

    applyFix: (fix) => {
      const fixed = applyDeterministicFix(get().design, fix);
      commitDesign(fixed);
      set({ toastMessage: { text: `Applied fix: ${fix.label}`, tone: 'success' } });
    },

    addRulerLine: (line) => {
      const nextLine: RulerLine = {
        id: `ruler-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        ...line,
      };
      set((state) => ({
        rulerLines: [...state.rulerLines, nextLine],
        past: [...state.past.slice(-39), { design: state.design, rulerLines: state.rulerLines }],
        future: [],
      }));
    },

    updateRulerLine: (lineId, patch, recordHistory = true) => {
      const curr = get().rulerLines;
      if (!curr.some((l) => l.id === lineId)) return;
      set((state) => ({
        rulerLines: state.rulerLines.map((l) => (l.id === lineId ? { ...l, ...patch } : l)),
        past: recordHistory
          ? [...state.past.slice(-39), { design: state.design, rulerLines: state.rulerLines }]
          : state.past,
        future: recordHistory ? [] : state.future,
      }));
    },

    deleteRulerLine: (lineId) => {
      const curr = get().rulerLines;
      if (!curr.some((l) => l.id === lineId)) return;
      set((state) => ({
        rulerLines: state.rulerLines.filter((l) => l.id !== lineId),
        past: [...state.past.slice(-39), { design: state.design, rulerLines: state.rulerLines }],
        future: [],
      }));
    },

    clearRulerLines: () => {
      set((state) => {
        // Strip ruler-only history steps and clear rulerLines from remaining snapshots
        // so Clear cannot be undone/redone while preserving satellite Undo/Redo intact.
        const filteredPast: HistoryEntry[] = [];
        let nextDesignRef = state.design;
        for (let i = state.past.length - 1; i >= 0; i--) {
          const entry = state.past[i];
          if (entry.design !== nextDesignRef) {
            filteredPast.unshift({ design: entry.design, rulerLines: [] });
            nextDesignRef = entry.design;
          }
        }
        const filteredFuture: HistoryEntry[] = [];
        let prevDesignRef = state.design;
        for (let i = 0; i < state.future.length; i++) {
          const entry = state.future[i];
          if (entry.design !== prevDesignRef) {
            filteredFuture.push({ design: entry.design, rulerLines: [] });
            prevDesignRef = entry.design;
          }
        }
        return {
          rulerLines: [],
          past: filteredPast,
          future: filteredFuture,
        };
      });
    },

    undo: () => {
      const { past, design, rulerLines, future, savedStatus } = get();
      if (past.length === 0) return;
      const previous = past[past.length - 1];
      const designChanged = previous.design !== design;
      const nextScore = designChanged ? evaluateHabitatDesign(previous.design) : get().score;
      if (designChanged) {
        persistDraft(previous.design);
      }
      set({
        design: previous.design,
        score: nextScore,
        rulerLines: previous.rulerLines,
        past: past.slice(0, -1),
        future: [{ design, rulerLines }, ...future],
        savedStatus: designChanged ? 'unsaved' : savedStatus,
      });
    },

    redo: () => {
      const { past, design, rulerLines, future, savedStatus } = get();
      if (future.length === 0) return;
      const next = future[0];
      const designChanged = next.design !== design;
      const nextScore = designChanged ? evaluateHabitatDesign(next.design) : get().score;
      if (designChanged) {
        persistDraft(next.design);
      }
      set({
        design: next.design,
        score: nextScore,
        rulerLines: next.rulerLines,
        past: [...past, { design, rulerLines }],
        future: future.slice(1),
        savedStatus: designChanged ? 'unsaved' : savedStatus,
      });
    },

    executeSimulation: (config) => {
      const res = runHabitatSimulation(get().design, config);
      set({ activeSimulation: res });
    },

    executeSimulationMitigation: (actionId) => {
      const curr = get().activeSimulation;
      if (!curr) return;
      const updated = applySimulationMitigation(curr, actionId);
      set({
        activeSimulation: updated,
        toastMessage: {
          text: `Executed emergency action — score updated to ${updated.postEventScore.overallScore}%.`,
          tone: updated.postEventScore.overallScore < 50 ? 'warning' : 'info',
        },
      });
    },

    clearSimulation: () => set({ activeSimulation: null }),

    applyRecoveryAsNewVersion: (recoveredDesign, label) => {
      const score = evaluateHabitatDesign(recoveredDesign);
      const snap: SavedSnapshot = {
        id: `snap-${Date.now().toString(36)}`,
        name: label,
        note: 'Created from Simulation Recovery option.',
        savedAt: new Date().toISOString(),
        kind: 'simulation_recovery',
        design: recoveredDesign,
        score: score.overallScore,
        status: score.status,
      };
      const nextSnaps = [snap, ...get().snapshots];
      persistSnapshots(nextSnaps);
      commitDesign(recoveredDesign);
      set({
        snapshots: nextSnaps,
        activeSimulation: null,
        toastMessage: { text: `Saved recovery version "${label}".`, tone: 'success' },
      });
    },

    saveNamedSnapshot: (name, note = '', kind = 'manual') => {
      const { design, score, snapshots } = get();
      const snap: SavedSnapshot = {
        id: `snap-${Date.now().toString(36)}`,
        name: name.trim() || `${design.name} Snapshot`,
        note,
        savedAt: new Date().toISOString(),
        kind,
        design: structuredClone(design),
        score: score.overallScore,
        status: score.status,
      };
      const nextSnaps = [snap, ...snapshots];
      persistSnapshots(nextSnaps);
      set({
        snapshots: nextSnaps,
        savedStatus: 'saved',
        activeSnapshotId: snap.id,
        toastMessage: { text: `Saved layout snapshot "${snap.name}".`, tone: 'success' },
      });
    },

    overwriteActiveSnapshot: (name, note) => {
      const { activeSnapshotId, snapshots, design, score } = get();
      const existing = activeSnapshotId
        ? snapshots.find((s) => s.id === activeSnapshotId)
        : undefined;
      if (!existing) {
        get().saveNamedSnapshot(
          name?.trim() || `${design.name} (${score.overallScore}%)`,
          note ?? 'Saved from toolbar.'
        );
        return;
      }
      const nextName = name?.trim() || existing.name;
      const updatedSnap: SavedSnapshot = {
        ...existing,
        name: nextName,
        note: note ?? existing.note,
        savedAt: new Date().toISOString(),
        design: structuredClone(design),
        score: score.overallScore,
        status: score.status,
      };
      const nextSnaps = snapshots.map((s) => (s.id === existing.id ? updatedSnap : s));
      persistSnapshots(nextSnaps);
      set({
        snapshots: nextSnaps,
        savedStatus: 'saved',
        activeSnapshotId: existing.id,
        toastMessage: { text: `Replaced saved layout "${updatedSnap.name}".`, tone: 'success' },
      });
    },

    renameSnapshot: (snapshotId, name) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      const nextSnaps = get().snapshots.map((s) =>
        s.id === snapshotId ? { ...s, name: trimmed } : s
      );
      persistSnapshots(nextSnaps);
      set({ snapshots: nextSnaps, toastMessage: { text: `Renamed layout to "${trimmed}".`, tone: 'info' } });
    },

    loadSnapshot: (snapshotId) => {
      const snap = get().snapshots.find((s) => s.id === snapshotId);
      if (!snap) return;
      const cloned = structuredClone(snap.design);
      commitDesign(cloned, false);
      set({
        hasConfiguredMission: true,
        setupWizardOpen: false,
        savedStatus: 'saved',
        activeSnapshotId: snap.id,
        selectedModuleId: cloned.modules[0]?.id ?? null,
        selectedZoneId: null,
        activeSimulation: null,
        toastMessage: { text: `Loaded "${snap.name}".`, tone: 'info' },
      });
    },

    deleteSnapshot: (snapshotId) => {
      const nextSnaps = get().snapshots.filter((s) => s.id !== snapshotId);
      persistSnapshots(nextSnaps);
      set((state) => ({
        snapshots: nextSnaps,
        activeSnapshotId: state.activeSnapshotId === snapshotId ? null : state.activeSnapshotId,
        savedStatus: state.activeSnapshotId === snapshotId ? 'unsaved' : state.savedStatus,
      }));
    },

    setActiveComparisonPair: (patch) =>
      set((state) => ({
        activeComparisonPair: { ...state.activeComparisonPair, ...patch },
      })),

    saveComparison: (entry, options) => {
      const existingList = get().savedComparisons;
      const cleanName = entry.name.trim() || `${entry.leftLabel} vs ${entry.rightLabel}`;
      const nowIso = new Date().toISOString();

      if (options?.replaceId) {
        const target = existingList.find((c) => c.id === options.replaceId);
        if (target) {
          const updated: SavedComparison = {
            ...target,
            ...entry,
            id: target.id,
            name: cleanName,
            createdAt: nowIso,
          };
          const next = [updated, ...existingList.filter((c) => c.id !== target.id)];
          persistComparisons(next);
          set({
            savedComparisons: next,
            toastMessage: { text: `Updated "${updated.name}" in Saved tab.`, tone: 'success' },
          });
          return { comparison: updated, action: 'replaced' };
        }
      }

      // Guard against duplicate spam if exact same pair & exact same habitat features already saved
      const identical = existingList.find(
        (c) =>
          c.leftLabel.trim().toLowerCase() === entry.leftLabel.trim().toLowerCase() &&
          c.rightLabel.trim().toLowerCase() === entry.rightLabel.trim().toLowerCase() &&
          Boolean(entry.leftFingerprint) &&
          c.leftFingerprint === entry.leftFingerprint &&
          c.rightFingerprint === entry.rightFingerprint &&
          c.viewMode === entry.viewMode
      );

      if (identical) {
        const refreshed: SavedComparison = {
          ...identical,
          ...entry,
          id: identical.id,
          name: cleanName,
          createdAt: nowIso,
        };
        const next = [refreshed, ...existingList.filter((c) => c.id !== identical.id)];
        persistComparisons(next);
        set({
          savedComparisons: next,
          toastMessage: {
            text: `Already saved in Saved tab — updated existing entry (no duplicate).`,
            tone: 'info',
          },
        });
        return { comparison: refreshed, action: 'unchanged' };
      }

      const item: SavedComparison = {
        ...entry,
        id: `cmp-${Date.now().toString(36)}`,
        name: cleanName,
        createdAt: nowIso,
      };
      const next = [item, ...existingList];
      persistComparisons(next);
      set({
        savedComparisons: next,
        toastMessage: { text: `Saved "${item.name}" to Saved tab.`, tone: 'success' },
      });
      return { comparison: item, action: 'created' };
    },

    deleteComparison: (comparisonId) => {
      const next = get().savedComparisons.filter((c) => c.id !== comparisonId);
      persistComparisons(next);
      set({ savedComparisons: next });
    },

    loadComparisonIntoView: (comparisonId) => {
      const found = get().savedComparisons.find((c) => c.id === comparisonId);
      if (!found) return;
      set({
        activeComparisonPair: {
          leftId: found.leftId,
          rightId: found.rightId,
          viewMode: found.viewMode,
        },
        activeTab: 'compare',
        toastMessage: { text: `Loaded comparison "${found.name}".`, tone: 'info' },
      });
    },

    importDesignJson: (rawJson) => {
      try {
        const parsed = JSON.parse(rawJson) as HabitatDesign;
        if (
          !parsed ||
          typeof parsed.name !== 'string' ||
          !parsed.mission ||
          typeof parsed.mission.crewSize !== 'number' ||
          parsed.mission.crewSize <= 0 ||
          !Array.isArray(parsed.modules) ||
          parsed.modules.length === 0 ||
          !Array.isArray(parsed.zones)
        ) {
          return { ok: false, error: 'Invalid HabiForge JSON schema or non-positive crew/modules.' };
        }
        for (const m of parsed.modules) {
          if (m.length <= 0 || m.width <= 0 || m.height <= 0) {
            return { ok: false, error: `Module "${m.name}" has invalid non-positive dimensions.` };
          }
        }
        commitDesign(parsed);
        set({
          selectedModuleId: parsed.modules[0]?.id ?? null,
          selectedZoneId: null,
          activeSimulation: null,
        });
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to parse JSON file.',
        };
      }
    },

    resetToDemoPreset: (env) => {
      const curr = get().design;
      const fresh = createStarterHabitat({
        environment: env ?? curr.mission.environment,
        shape: curr.mission.shape,
        crewSize: curr.mission.crewSize,
        durationDays: curr.mission.durationDays,
      });
      commitDesign(fresh);
      set({
        selectedModuleId: fresh.modules[0]?.id ?? null,
        selectedZoneId: null,
        selectedHatchId: null,
        activeSimulation: null,
        resetConfirmOpen: false,
        toastMessage: { text: 'Reset habitat layout to clean template.', tone: 'info' },
      });
    },
  };
});
