import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRightLeft,
  BarChart3,
  Bookmark,
  Box,
  Compass,
  Copy,
  Eye,
  FolderPlus,
  Grid,
  Hand,
  Home,
  Layers,
  Lock,
  Maximize2,
  Minimize2,
  Move,
  Pencil,
  Redo2,
  RotateCcw,
  RotateCw,
  Save,
  Sliders,
  Sparkles,
  Tag,
  Trash2,
  Undo2,
  Unlock,
  Wrench,
  X,
} from 'lucide-react';
import { ENVIRONMENT_PRESETS } from '../../data/rules';
import { ZONE_CATALOG } from '../../data/zoneCatalog';
import { useHabitatStore } from '../../store/useHabitatStore';
import { AppTab, ViewportTool, ZoneType } from '../../types/habitat';
import { AnalysisView } from './AnalysisView';
import { CompareView } from './CompareView';
import { AutoDesignModal, SettingsModal, SetupWizardModal } from './Modals';
import { RightPanel } from './RightPanel';
import { SavedView } from './SavedView';
import { SimulateView } from './SimulateView';
import { Viewport2D } from './Viewport2D';
import { Viewport3D } from './Viewport3D';
import { ZoneTray } from './ZoneTray';

interface HabiForgeEditorProps {
  onExitToHome: () => void;
}

interface ContextMenuState {
  clientX: number;
  clientY: number;
  zoneId: string | null;
  moduleId: string;
  worldX: number;
  worldZ: number;
}

const RAIL_ITEMS: Array<{
  id: AppTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Overview', icon: Compass },
  { id: 'edit', label: 'Edit', icon: Pencil },
  { id: 'analysis', label: 'Analysis', icon: BarChart3 },
  { id: 'simulate', label: 'Simulate', icon: Activity },
  { id: 'compare', label: 'Compare', icon: ArrowRightLeft },
  { id: 'saved', label: 'Saved', icon: Bookmark },
];

const QUICK_ADD_TYPES: ZoneType[] = [
  'sleep',
  'food',
  'work',
  'exercise',
  'medical',
  'life_support',
];

export const HabiForgeEditor: React.FC<HabiForgeEditorProps> = ({ onExitToHome }) => {
  const design = useHabitatStore((s) => s.design);
  const report = useHabitatStore((s) => s.report);
  const past = useHabitatStore((s) => s.past);
  const future = useHabitatStore((s) => s.future);
  const isDirty = useHabitatStore((s) => s.isDirty);

  const activeTab = useHabitatStore((s) => s.activeTab);
  const viewportMode = useHabitatStore((s) => s.viewportMode);
  const viewportTool = useHabitatStore((s) => s.viewportTool);
  const view3DStyle = useHabitatStore((s) => s.view3DStyle);
  const insideMode = useHabitatStore((s) => s.insideMode);
  const showLabels3D = useHabitatStore((s) => s.showLabels3D);
  const gridSnap2D = useHabitatStore((s) => s.gridSnap2D);
  const isolateConflicts = useHabitatStore((s) => s.isolateConflicts);

  const selectedZoneId = useHabitatStore((s) => s.selectedZoneId);
  const selectedHatchId = useHabitatStore((s) => s.selectedHatchId);
  const activeSimulation = useHabitatStore((s) => s.activeSimulation);

  const setActiveTab = useHabitatStore((s) => s.setActiveTab);
  const setViewportMode = useHabitatStore((s) => s.setViewportMode);
  const setViewportTool = useHabitatStore((s) => s.setViewportTool);
  const cycleView3DStyle = useHabitatStore((s) => s.cycleView3DStyle);
  const setInsideMode = useHabitatStore((s) => s.setInsideMode);
  const setShowLabels3D = useHabitatStore((s) => s.setShowLabels3D);
  const setGridSnap2D = useHabitatStore((s) => s.setGridSnap2D);
  const setIsolateConflicts = useHabitatStore((s) => s.setIsolateConflicts);
  const triggerCameraReset = useHabitatStore((s) => s.triggerCameraReset);

  const setSetupWizardOpen = useHabitatStore((s) => s.setSetupWizardOpen);
  const setSettingsOpen = useHabitatStore((s) => s.setSettingsOpen);
  const setAutoDesignOpen = useHabitatStore((s) => s.setAutoDesignOpen);

  const selectZone = useHabitatStore((s) => s.selectZone);
  const selectHatch = useHabitatStore((s) => s.selectHatch);
  const setActiveSimulation = useHabitatStore((s) => s.setActiveSimulation);

  const undo = useHabitatStore((s) => s.undo);
  const redo = useHabitatStore((s) => s.redo);
  const addZone = useHabitatStore((s) => s.addZone);
  const updateZone = useHabitatStore((s) => s.updateZone);
  const rotateZone90 = useHabitatStore((s) => s.rotateZone90);
  const duplicateZone = useHabitatStore((s) => s.duplicateZone);
  const deleteZone = useHabitatStore((s) => s.deleteZone);
  const deleteHatch = useHabitatStore((s) => s.deleteHatch);
  const applyFix = useHabitatStore((s) => s.applyFix);
  const saveNamedSnapshot = useHabitatStore((s) => s.saveNamedSnapshot);
  const resetToDemoPreset = useHabitatStore((s) => s.resetToDemoPreset);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [confirmNewOpen, setConfirmNewOpen] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [saveToast, setSaveToast] = useState<string | null>(null);

  const tempToolRef = useRef<{ key: string; prevTool: ViewportTool; timestamp: number } | null>(
    null
  );

  const toggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) {
      rootRef.current?.requestFullscreen?.().catch(() => undefined);
    } else {
      document.exitFullscreen?.().catch(() => undefined);
    }
  }, []);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const isInputFocused = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName.toLowerCase();
      return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isInputFocused(e.target)) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        if (selectedZoneId) {
          e.preventDefault();
          duplicateZone(selectedZoneId);
        }
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedZoneId) {
          e.preventDefault();
          deleteZone(selectedZoneId);
        } else if (selectedHatchId) {
          e.preventDefault();
          deleteHatch(selectedHatchId);
        }
        return;
      }

      const lower = e.key.toLowerCase();
      if (lower === 'r' && selectedZoneId) {
        e.preventDefault();
        rotateZone90(selectedZoneId);
        return;
      }
      if (lower === 'l') {
        setShowLabels3D(!showLabels3D);
        return;
      }
      if (lower === 'i') {
        setInsideMode(!insideMode);
        return;
      }
      if (lower === 'f') {
        e.preventDefault();
        toggleFullscreen();
        return;
      }
      if (e.key === 'Escape') {
        if (contextMenu) {
          setContextMenu(null);
          return;
        }
        if (document.fullscreenElement) {
          document.exitFullscreen?.().catch(() => undefined);
          return;
        }
        if (insideMode) {
          setInsideMode(false);
          return;
        }
        selectZone(null);
        selectHatch(null);
        return;
      }

      if ((lower === 'z' || lower === 'x' || lower === 'c') && !e.repeat) {
        const nextTool: ViewportTool =
          lower === 'z' ? 'move' : lower === 'x' ? 'rotate' : 'pan';
        if (!tempToolRef.current) {
          tempToolRef.current = {
            key: lower,
            prevTool: viewportTool,
            timestamp: performance.now(),
          };
        }
        setViewportTool(nextTool);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const lower = e.key.toLowerCase();
      if (tempToolRef.current && tempToolRef.current.key === lower) {
        const heldMs = performance.now() - tempToolRef.current.timestamp;
        if (heldMs > 240) {
          setViewportTool(tempToolRef.current.prevTool);
        }
        tempToolRef.current = null;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [
    contextMenu,
    deleteHatch,
    deleteZone,
    duplicateZone,
    insideMode,
    redo,
    rotateZone90,
    selectHatch,
    selectZone,
    selectedHatchId,
    selectedZoneId,
    setInsideMode,
    setShowLabels3D,
    setViewportTool,
    showLabels3D,
    toggleFullscreen,
    undo,
    viewportTool,
  ]);

  // Priority warning banner logic (EGR-001 -> GEO-001/GEO-002 -> CON-001 -> top critical/major)
  const priorityWarning = useMemo(() => {
    const activeRep = activeSimulation ? activeSimulation.simulatedReport : report;
    const serious = activeRep.violations.filter(
      (v) => v.severity === 'critical' || v.severity === 'major'
    );
    if (serious.length === 0) return null;
    const order = ['EGR-001', 'GEO-001', 'GEO-002', 'CON-001'];
    for (const rid of order) {
      const match = serious.find((v) => v.ruleId === rid);
      if (match) return match;
    }
    return serious[0];
  }, [activeSimulation, report.violations]);

  const envPreset = ENVIRONMENT_PRESETS[design.mission.environment];
  const isWorkspaceTab = activeTab === 'overview' || activeTab === 'edit';
  const ctxZone = contextMenu?.zoneId
    ? design.zones.find((z) => z.id === contextMenu.zoneId) ?? null
    : null;

  const handleSaveSnapshot = () => {
    const snap = saveNamedSnapshot();
    setSaveToast(`Saved "${snap.name}"`);
    window.setTimeout(() => setSaveToast(null), 2400);
  };

  return (
    <div
      ref={rootRef}
      onClick={() => contextMenu && setContextMenu(null)}
      className="flex h-screen w-screen flex-col overflow-hidden bg-[#0B0C10] text-zinc-100 select-none"
    >
      {/* Top Header Bar (56px, #0E1015) */}
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-zinc-800/90 bg-[#0E1015] px-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onExitToHome}
            title="Return to HabitForge Home"
            className="flex cursor-pointer items-center gap-1.5 border border-zinc-800 bg-[#14171F] px-2.5 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-600 hover:text-white"
          >
            <Home className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Home</span>
          </button>

          <div className="h-5 w-px bg-zinc-800" />

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-display text-sm font-semibold tracking-tight text-zinc-50">
                HabiForge
              </span>
              <span className="border border-zinc-800 bg-[#14171F] px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-amber-400">
                {report.overallScore}%
              </span>
              {saveToast && (
                <span className="font-mono text-[11px] text-emerald-400">{saveToast}</span>
              )}
            </div>
            <p className="truncate font-mono text-[11px] text-zinc-400">
              {envPreset.title} · {design.mission.crewSize} crew · {design.mission.durationDays}d
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (isDirty) setConfirmNewOpen(true);
              else setSetupWizardOpen(true);
            }}
            className="flex cursor-pointer items-center gap-1.5 border border-zinc-800 bg-[#14171F] px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:border-zinc-600"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            <span>New</span>
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            title="Toggle Fullscreen (F)"
            className="hidden cursor-pointer items-center gap-1.5 border border-zinc-800 bg-[#14171F] px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:border-zinc-600 md:flex"
          >
            {isFullscreen ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
            <span>Fullscreen</span>
          </button>

          <button
            type="button"
            onClick={() => setAutoDesignOpen(true)}
            className="flex cursor-pointer items-center gap-1.5 border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs font-medium text-amber-300 hover:border-amber-500/70"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Auto Design</span>
          </button>

          <button
            type="button"
            onClick={() => setConfirmResetOpen(true)}
            className="hidden cursor-pointer items-center gap-1.5 border border-zinc-800 bg-[#14171F] px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:border-zinc-600 sm:flex"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset</span>
          </button>

          <button
            type="button"
            onClick={handleSaveSnapshot}
            className="flex cursor-pointer items-center gap-1.5 bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400"
          >
            <Save className="h-3.5 w-3.5" />
            <span>Save</span>
          </button>
        </div>
      </header>

      {/* Body */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Left Icon Rail (80px, #14171F) */}
        <nav className="flex w-[80px] shrink-0 flex-col justify-between border-r border-zinc-800/90 bg-[#14171F] py-2">
          <div className="flex flex-col gap-1 px-1.5">
            {RAIL_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex cursor-pointer flex-col items-center justify-center gap-1 border py-2.5 transition-colors ${
                    active
                      ? 'border-amber-500/60 bg-amber-500/10 text-amber-300'
                      : 'border-transparent text-zinc-400 hover:bg-[#0E1015] hover:text-zinc-100'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span className="text-[10px] font-medium">{item.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-col gap-1 border-t border-zinc-800/90 px-1.5 pt-2">
            <button
              type="button"
              onClick={cycleView3DStyle}
              title="Cycle 3D hull style"
              className="flex cursor-pointer flex-col items-center justify-center gap-1 border border-zinc-800 bg-[#0E1015] py-2 text-zinc-300 hover:border-zinc-600 hover:text-white"
            >
              <Layers className="h-4 w-4 text-sky-400" />
              <span className="text-[10px] font-medium capitalize">{view3DStyle}</span>
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              title="Rules & Mission Thresholds"
              className="flex cursor-pointer flex-col items-center justify-center gap-1 border border-transparent py-2 text-zinc-400 hover:bg-[#0E1015] hover:text-zinc-100"
            >
              <Sliders className="h-4 w-4" />
              <span className="text-[10px] font-medium">Rules</span>
            </button>
          </div>
        </nav>

        {/* Workspace Area */}
        <div className="flex flex-1 min-w-0 flex-col overflow-hidden">
          {/* Active Simulation Banner */}
          {activeSimulation && (
            <div className="flex shrink-0 items-center justify-between border-b border-rose-500/40 bg-rose-950/50 px-4 py-2 text-xs">
              <div className="flex items-center gap-2 text-rose-200">
                <Activity className="h-3.5 w-3.5 text-rose-400" />
                <span className="font-semibold">
                  Simulation Active: {activeSimulation.scenarioTitle}
                </span>
                <span className="font-mono text-rose-300">
                  ({activeSimulation.postEventScore}% post-event)
                </span>
              </div>
              <button
                type="button"
                onClick={() => setActiveSimulation(null)}
                className="cursor-pointer border border-rose-500/50 bg-[#0E1015] px-2.5 py-1 text-[11px] font-medium text-rose-200 hover:bg-rose-500/20"
              >
                Clear Simulation
              </button>
            </div>
          )}

          {/* Priority Warning Banner */}
          {isWorkspaceTab && priorityWarning && !activeSimulation && (
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-amber-500/30 bg-[#161310] px-4 py-2 text-xs">
              <div className="flex items-center gap-2 text-amber-200 min-w-0">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                <span className="font-mono text-[10px] text-amber-400">
                  {priorityWarning.ruleId}
                </span>
                <span className="truncate font-medium">{priorityWarning.title}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setViewportMode('2d');
                    if (priorityWarning.affectedIds[0]) {
                      const zExists = design.zones.some(
                        (z) => z.id === priorityWarning.affectedIds[0]
                      );
                      if (zExists) selectZone(priorityWarning.affectedIds[0]);
                    }
                  }}
                  className="cursor-pointer border border-zinc-700 bg-[#0E1015] px-2.5 py-1 text-[11px] text-zinc-200 hover:border-zinc-500"
                >
                  Inspect in 2D
                </button>
                {priorityWarning.fixAction && (
                  <button
                    type="button"
                    onClick={() => applyFix(priorityWarning.fixAction!)}
                    className="flex cursor-pointer items-center gap-1 bg-amber-500 px-2.5 py-1 text-[11px] font-semibold text-zinc-950 hover:bg-amber-400"
                  >
                    <Wrench className="h-3 w-3" />
                    Fix
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Main Tab Content */}
          {activeTab === 'analysis' ? (
            <AnalysisView />
          ) : activeTab === 'simulate' ? (
            <SimulateView />
          ) : activeTab === 'compare' ? (
            <CompareView />
          ) : activeTab === 'saved' ? (
            <SavedView />
          ) : (
            <div className="flex flex-1 min-h-0 overflow-hidden">
              {/* Viewport Column */}
              <div className="flex flex-1 min-w-0 flex-col overflow-hidden">
                <div className="relative flex-1 min-h-0 bg-[#0B0C10]">
                  {viewportMode === '3d' ? (
                    <Viewport3D
                      readOnly={activeTab === 'overview'}
                      onContextMenuAction={(payload) => setContextMenu(payload)}
                    />
                  ) : (
                    <Viewport2D
                      readOnly={activeTab === 'overview'}
                      onContextMenuAction={(payload) => setContextMenu(payload)}
                    />
                  )}

                  {/* Floating Bottom Dock (solid dark surface, zero backdrop-blur) */}
                  <div className="pointer-events-auto absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5 border border-zinc-800 bg-[#12141B] px-2 py-1.5 shadow-xl">
                    {/* 3D / 2D Toggle */}
                    <div className="flex border border-zinc-800 bg-[#0E1015]">
                      <button
                        type="button"
                        onClick={() => setViewportMode('3d')}
                        className={`flex cursor-pointer items-center gap-1 px-2.5 py-1 text-[11px] font-semibold ${
                          viewportMode === '3d'
                            ? 'bg-amber-500 text-zinc-950'
                            : 'text-zinc-400 hover:text-zinc-100'
                        }`}
                      >
                        <Box className="h-3 w-3" />
                        3D
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewportMode('2d')}
                        className={`flex cursor-pointer items-center gap-1 px-2.5 py-1 text-[11px] font-semibold ${
                          viewportMode === '2d'
                            ? 'bg-amber-500 text-zinc-950'
                            : 'text-zinc-400 hover:text-zinc-100'
                        }`}
                      >
                        <Grid className="h-3 w-3" />
                        2D
                      </button>
                    </div>

                    <div className="h-4 w-px bg-zinc-800" />

                    {/* Tool buttons */}
                    {viewportMode === '3d' ? (
                      <>
                        <button
                          type="button"
                          onClick={() => setViewportTool('move')}
                          title="Move Zones (Z)"
                          className={`flex cursor-pointer items-center gap-1 px-2 py-1 text-[11px] ${
                            viewportTool === 'move'
                              ? 'bg-zinc-800 text-amber-300'
                              : 'text-zinc-400 hover:text-zinc-100'
                          }`}
                        >
                          <Move className="h-3.5 w-3.5" />
                          <span className="hidden md:inline">Move</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setViewportTool('rotate')}
                          title="Orbit Camera (X)"
                          className={`flex cursor-pointer items-center gap-1 px-2 py-1 text-[11px] ${
                            viewportTool === 'rotate'
                              ? 'bg-zinc-800 text-amber-300'
                              : 'text-zinc-400 hover:text-zinc-100'
                          }`}
                        >
                          <RotateCw className="h-3.5 w-3.5" />
                          <span className="hidden md:inline">Orbit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setViewportTool('pan')}
                          title="Pan Camera (C)"
                          className={`flex cursor-pointer items-center gap-1 px-2 py-1 text-[11px] ${
                            viewportTool === 'pan'
                              ? 'bg-zinc-800 text-amber-300'
                              : 'text-zinc-400 hover:text-zinc-100'
                          }`}
                        >
                          <Hand className="h-3.5 w-3.5" />
                          <span className="hidden md:inline">Pan</span>
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setGridSnap2D(!gridSnap2D)}
                        className={`cursor-pointer px-2 py-1 text-[11px] ${
                          gridSnap2D ? 'bg-zinc-800 text-amber-300' : 'text-zinc-400'
                        }`}
                      >
                        Snap 0.25m
                      </button>
                    )}

                    <div className="h-4 w-px bg-zinc-800" />

                    {/* Undo / Redo */}
                    <button
                      type="button"
                      onClick={undo}
                      disabled={past.length === 0}
                      title="Undo (Ctrl+Z)"
                      className="cursor-pointer p-1 text-zinc-300 hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
                    >
                      <Undo2 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={redo}
                      disabled={future.length === 0}
                      title="Redo (Ctrl+Y)"
                      className="cursor-pointer p-1 text-zinc-300 hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
                    >
                      <Redo2 className="h-3.5 w-3.5" />
                    </button>

                    <div className="h-4 w-px bg-zinc-800" />

                    {/* Labels / Inside / Conflicts / Reset View */}
                    {viewportMode === '3d' && (
                      <>
                        <button
                          type="button"
                          onClick={() => setShowLabels3D(!showLabels3D)}
                          title="Toggle Labels (L)"
                          className={`cursor-pointer p-1 ${
                            showLabels3D ? 'text-amber-300' : 'text-zinc-500 hover:text-zinc-200'
                          }`}
                        >
                          <Tag className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setInsideMode(!insideMode)}
                          title="Inside Walkthrough (I)"
                          className={`flex cursor-pointer items-center gap-1 px-2 py-1 text-[11px] ${
                            insideMode
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'text-zinc-400 hover:text-zinc-100'
                          }`}
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">Walk</span>
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => setIsolateConflicts(!isolateConflicts)}
                      title="Highlight Rule Conflicts"
                      className={`cursor-pointer p-1 ${
                        isolateConflicts
                          ? 'text-rose-400'
                          : 'text-zinc-500 hover:text-zinc-200'
                      }`}
                    >
                      <AlertTriangle className="h-3.5 w-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={triggerCameraReset}
                      title="Reset View"
                      className="cursor-pointer p-1 text-zinc-400 hover:text-zinc-100"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Bottom Zone Tray in Edit Mode */}
                {activeTab === 'edit' && <ZoneTray />}
              </div>

              {/* Right Context Inspector / Stats Panel */}
              <RightPanel />
            </div>
          )}
        </div>
      </div>

      {/* Right-Click Canvas Context Menu */}
      {contextMenu && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            left: Math.min(contextMenu.clientX, window.innerWidth - 220),
            top: Math.min(contextMenu.clientY, window.innerHeight - 240),
          }}
          className="fixed z-50 w-52 border border-zinc-700 bg-[#12141B] py-1.5 shadow-2xl"
        >
          {ctxZone ? (
            <>
              <div className="border-b border-zinc-800 px-3 py-1.5">
                <p className="truncate text-xs font-semibold text-zinc-100">{ctxZone.label}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  rotateZone90(ctxZone.id);
                  setContextMenu(null);
                }}
                className="flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800"
              >
                <RotateCw className="h-3.5 w-3.5" />
                Rotate 90° (R)
              </button>
              <button
                type="button"
                onClick={() => {
                  duplicateZone(ctxZone.id);
                  setContextMenu(null);
                }}
                className="flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800"
              >
                <Copy className="h-3.5 w-3.5" />
                Duplicate
              </button>
              <button
                type="button"
                onClick={() => {
                  updateZone(ctxZone.id, { locked: !ctxZone.locked });
                  setContextMenu(null);
                }}
                className="flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800"
              >
                {ctxZone.locked ? (
                  <Unlock className="h-3.5 w-3.5" />
                ) : (
                  <Lock className="h-3.5 w-3.5" />
                )}
                {ctxZone.locked ? 'Unlock' : 'Lock'}
              </button>
              <button
                type="button"
                onClick={() => {
                  deleteZone(ctxZone.id);
                  setContextMenu(null);
                }}
                className="flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left text-xs text-rose-400 hover:bg-rose-500/10"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete (Del)
              </button>
            </>
          ) : (
            <>
              <div className="border-b border-zinc-800 px-3 py-1.5">
                <p className="text-[11px] font-medium text-zinc-400">Add Compartment Here</p>
              </div>
              {QUICK_ADD_TYPES.map((type) => {
                const cat = ZONE_CATALOG[type];
                return (
                  <button
                    key={type}
                    type="button"
                    onClick={() => {
                      addZone(type, contextMenu.moduleId, {
                        x: contextMenu.worldX,
                        z: contextMenu.worldZ,
                      });
                      setContextMenu(null);
                    }}
                    className="flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800"
                  >
                    <span className="h-2 w-2 shrink-0" style={{ backgroundColor: cat.color }} />
                    <span>{cat.label}</span>
                  </button>
                );
              })}
            </>
          )}
        </div>
      )}

      {/* Unsaved Changes Confirmation Dialog for "New" */}
      {confirmNewOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#07090D]/80 p-4">
          <div className="w-full max-w-sm border border-zinc-800 bg-[#12141B] p-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-zinc-100">
                Start New Mission?
              </h3>
              <button
                type="button"
                onClick={() => setConfirmNewOpen(false)}
                className="cursor-pointer text-zinc-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2 text-xs text-zinc-400">
              You have unsaved changes in the active layout. Save a snapshot first or continue to
              the Mission Setup Wizard.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  saveNamedSnapshot();
                  setConfirmNewOpen(false);
                  setSetupWizardOpen(true);
                }}
                className="cursor-pointer border border-zinc-700 bg-[#0E1015] px-3 py-1.5 text-xs text-zinc-200 hover:border-zinc-500"
              >
                Save & Continue
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmNewOpen(false);
                  setSetupWizardOpen(true);
                }}
                className="cursor-pointer bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400"
              >
                Continue
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reset Confirmation Dialog */}
      {confirmResetOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#07090D]/80 p-4">
          <div className="w-full max-w-sm border border-zinc-800 bg-[#12141B] p-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-zinc-100">
                Reset Starter Layout?
              </h3>
              <button
                type="button"
                onClick={() => setConfirmResetOpen(false)}
                className="cursor-pointer text-zinc-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2 text-xs text-zinc-400">
              This restores the default compartments and hatches for your current mission
              parameters.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmResetOpen(false)}
                className="cursor-pointer border border-zinc-700 bg-[#0E1015] px-3 py-1.5 text-xs text-zinc-200"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  resetToDemoPreset();
                  setConfirmResetOpen(false);
                }}
                className="cursor-pointer bg-rose-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-400"
              >
                Reset Layout
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Core Modals */}
      <SetupWizardModal />
      <SettingsModal />
      <AutoDesignModal />
    </div>
  );
};
