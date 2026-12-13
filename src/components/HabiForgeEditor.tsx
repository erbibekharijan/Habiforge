import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  BookmarkCheck,
  Box,
  ChevronDown,
  ChevronUp,
  Copy,
  Cpu,
  DoorOpen,
  Edit3,
  Eye,
  EyeOff,
  GitCompare,
  GripHorizontal,
  Grid3X3,
  Hand,
  Home,
  Layers,
  Lock,
  LogOut,
  Magnet,
  Maximize2,
  Minimize2,
  Moon,
  Move,
  Orbit,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  RotateCw,
  Ruler,
  Save,
  ScanEye,
  Settings,
  Sparkles,
  Sun,
  Tag,
  Trash2,
  Undo2,
  Unlock,
  Wrench,
} from 'lucide-react';
import { AnalysisView } from '@/src/components/AnalysisView';
import { AutoDesignModal } from '@/src/components/AutoDesignModal';
import { CompareView } from '@/src/components/CompareView';
import { HabitatAiAssistant } from '@/src/components/HabitatAiAssistant';
import { RightPanel } from '@/src/components/RightPanel';
import { SavedView } from '@/src/components/SavedView';
import { SettingsModal } from '@/src/components/SettingsModal';
import { SetupWizardModal } from '@/src/components/SetupWizardModal';
import { SimulateView } from '@/src/components/SimulateView';
import { Viewport2D } from '@/src/components/Viewport2D';
import { Viewport3D, ViewportContextMenuRequest } from '@/src/components/Viewport3D';
import { ZoneTray } from '@/src/components/ZoneTray';
import { ZONE_CATALOG } from '@/src/data/zoneCatalog';
import { getDesignFeatureFingerprint, useHabitatStore } from '@/src/store/useHabitatStore';
import { ZoneType } from '@/src/types/habitat';

const QUICK_ZONE_TYPES: ZoneType[] = [
  'sleep',
  'food',
  'hygiene',
  'work',
  'exercise',
  'medical',
  'storage',
];

interface HabiForgeEditorProps {
  onExitToHome?: () => void;
}

export default function HabiForgeEditor({ onExitToHome }: HabiForgeEditorProps) {
  const {
    design,
    score,
    rulerLines,
    past,
    future,
    hasConfiguredMission,
    activeTab,
    viewportMode,
    view3DStyle,
    viewportTool,
    showLabels3D,
    insideMode,
    conflictFocusOnly,
    gridSnap,
    showGrid,
    theme,
    selectedModuleId,
    selectedZoneId,
    selectedHatchId,
    cameraResetNonce,
    savedStatus,
    activeSnapshotId,
    snapshots,
    activeSimulation,
    viewportHeaderMinimized,
    newMissionConfirmOpen,
    resetConfirmOpen,
    toastMessage,
    setActiveTab,
    setViewportMode,
    setView3DStyle,
    setViewportTool,
    setShowLabels3D,
    setInsideMode,
    setConflictFocusOnly,
    setGridSnap,
    setShowGrid,
    setTheme,
    setViewportHeaderMinimized,
    triggerCameraReset,
    setNewMissionConfirmOpen,
    startFreshSetup,
    setSettingsModalOpen,
    setAutoDesignOpen,
    setResetConfirmOpen,
    selectModule,
    selectZone,
    selectHatch,
    addZone,
    updateZone,
    duplicateZone,
    deleteZone,
    updateModule,
    applyFix,
    addRulerLine,
    updateRulerLine,
    deleteRulerLine,
    clearRulerLines,
    undo,
    redo,
    clearSimulation,
    saveNamedSnapshot,
    overwriteActiveSnapshot,
    resetToDemoPreset,
    clearToast,
  } = useHabitatStore();

  const [contextMenu, setContextMenu] = useState<ViewportContextMenuRequest | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [mountedViewportModes, setMountedViewportModes] = useState<{ '3d': boolean; '2d': boolean }>(() => ({
    '3d': viewportMode === '3d',
    '2d': viewportMode === '2d',
  }));
  const [visitedTabs, setVisitedTabs] = useState<{
    analysis: boolean;
    compare: boolean;
    saved: boolean;
    simulate: boolean;
  }>(() => ({
    analysis: activeTab === 'analysis',
    compare: activeTab === 'compare',
    saved: activeTab === 'saved',
    simulate: activeTab === 'simulate',
  }));
  const [simViewportHeight, setSimViewportHeight] = useState(320);
  const [simViewportCollapsed, setSimViewportCollapsed] = useState(false);
  const simResizeDragRef = useRef<{ startY: number; startHeight: number } | null>(null);
  const [pendingLeaveAction, setPendingLeaveAction] = useState<'home' | 'reload' | null>(null);
  const [saveDialogState, setSaveDialogState] = useState<{
    open: boolean;
    copyName: string;
    afterSave: 'home' | 'reload' | 'new_mission' | null;
  }>({ open: false, copyName: '', afterSave: null });
  const bypassUnloadRef = useRef(false);
  const viewportStageRef = useRef<HTMLDivElement | null>(null);
  const viewportToolRef = useRef(viewportTool);
  viewportToolRef.current = viewportTool;
  const holdToolRef = useRef<{
    key: 'z' | 'x' | 'c';
    prevTool: typeof viewportTool;
    usedPointer: boolean;
  } | null>(null);

  const activeSnapshot = activeSnapshotId
    ? snapshots.find((s) => s.id === activeSnapshotId) ?? null
    : null;

  const completeAfterSaveAction = useCallback(
    (action: 'home' | 'reload' | 'new_mission' | null) => {
      if (action === 'home') {
        onExitToHome?.();
      } else if (action === 'reload') {
        bypassUnloadRef.current = true;
        window.location.reload();
      } else if (action === 'new_mission') {
        startFreshSetup();
      }
    },
    [onExitToHome, startFreshSetup]
  );

  const currentDesignFingerprint = getDesignFeatureFingerprint(design);

  const matchingSnapshot = activeSnapshot
    ? snapshots.find((s) => s.id === activeSnapshot.id) ?? null
    : snapshots.find(
        (s) =>
          s.design.name.trim().toLowerCase() === design.name.trim().toLowerCase() ||
          getDesignFeatureFingerprint(s.design) === currentDesignFingerprint
      ) ?? null;

  const openSaveFlow = useCallback(
    (afterSave: 'home' | 'reload' | 'new_mission' | null = null) => {
      setSaveDialogState({
        open: true,
        copyName: matchingSnapshot
          ? `${design.name} (${score.overallScore}%) Copy`
          : `${design.name} (${score.overallScore}%)`,
        afterSave,
      });
    },
    [matchingSnapshot, design.name, score.overallScore]
  );

  const requestLeaveWorkspace = useCallback(
    (action: 'home' | 'reload') => {
      if (savedStatus === 'unsaved') {
        setPendingLeaveAction(action);
        return;
      }
      if (action === 'home') {
        onExitToHome?.();
      } else {
        bypassUnloadRef.current = true;
        window.location.reload();
      }
    },
    [savedStatus, onExitToHome]
  );

  const enterFullscreen = useCallback(() => {
    setIsFullscreen(true);
    try {
      const el = viewportStageRef.current;
      if (el && typeof el.requestFullscreen === 'function' && !document.fullscreenElement) {
        el.requestFullscreen().catch(() => {});
      }
    } catch {
      // Fallback CSS fixed fullscreen works inside restricted iframes
    }
  }, []);

  const exitFullscreen = useCallback(() => {
    setIsFullscreen(false);
    try {
      if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
        document.exitFullscreen().catch(() => {});
      }
    } catch {
      // Ignore
    }
  }, []);

  useEffect(() => {
    const onFullscreenChange = () => {
      if (!document.fullscreenElement) {
        setIsFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const t = window.setTimeout(clearToast, 4000);
    return () => window.clearTimeout(t);
  }, [toastMessage, clearToast]);

  useEffect(() => {
    setMountedViewportModes((prev) =>
      prev[viewportMode] ? prev : { ...prev, [viewportMode]: true }
    );
  }, [viewportMode]);

  useEffect(() => {
    if (
      activeTab === 'analysis' ||
      activeTab === 'compare' ||
      activeTab === 'saved' ||
      activeTab === 'simulate'
    ) {
      setVisitedTabs((prev) =>
        prev[activeTab] ? prev : { ...prev, [activeTab]: true }
      );
    }
  }, [activeTab]);

  useEffect(() => {
    if (!hasConfiguredMission) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (savedStatus === 'unsaved' && !bypassUnloadRef.current) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [hasConfiguredMission, savedStatus]);

  const selectedZone = design.zones.find((z) => z.id === selectedZoneId) ?? null;

  // Global keyboard shortcuts for fast CAD-style editing
  useEffect(() => {
    if (!hasConfiguredMission) return;

    const onKeyDown = (e: KeyboardEvent) => {
      const modKey = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if ((modKey && key === 'r') || e.key === 'F5') {
        if (savedStatus === 'unsaved') {
          e.preventDefault();
          setPendingLeaveAction('reload');
        }
        return;
      }

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (modKey && key === 's') {
        e.preventDefault();
        openSaveFlow(null);
        return;
      }
      if (modKey && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (modKey && key === 'y') {
        e.preventDefault();
        redo();
        return;
      }
      if (modKey && key === 'd') {
        if (selectedZoneId && !activeSimulation) {
          e.preventDefault();
          duplicateZone(selectedZoneId);
        }
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (viewportMode === '2d' && viewportToolRef.current === 'ruler') {
          return;
        }
        if (selectedZoneId && !activeSimulation) {
          e.preventDefault();
          deleteZone(selectedZoneId);
          return;
        }
      }
      if (!modKey && key === 'r' && selectedZone && !selectedZone.locked && !activeSimulation) {
        e.preventDefault();
        updateZone(selectedZone.id, {
          rotationDeg: (((selectedZone.rotationDeg + 90) % 360) as 0 | 90 | 180 | 270),
        });
        return;
      }
      if (!modKey && key === 'l' && selectedZone && !activeSimulation) {
        e.preventDefault();
        updateZone(selectedZone.id, { locked: !selectedZone.locked });
        return;
      }
      if (!modKey && key === 'i') {
        e.preventDefault();
        if (!insideMode) {
          setView3DStyle('cutaway');
          setInsideMode(true);
        } else {
          triggerCameraReset();
        }
        return;
      }
      if (!modKey && !e.altKey && (key === 'z' || key === 'x' || key === 'c')) {
        if (e.repeat) return;
        if (key === 'z') {
          if (activeTab === 'edit' && !activeSimulation) {
            e.preventDefault();
            if (!holdToolRef.current) {
              holdToolRef.current = {
                key: 'z',
                prevTool: viewportToolRef.current,
                usedPointer: false,
              };
            }
            setViewportTool('move');
          }
          return;
        }
        if (key === 'x') {
          e.preventDefault();
          if (!holdToolRef.current) {
            holdToolRef.current = {
              key: 'x',
              prevTool: viewportToolRef.current,
              usedPointer: false,
            };
          }
          setViewportTool('rotate');
          return;
        }
        if (key === 'c') {
          e.preventDefault();
          if (!holdToolRef.current) {
            holdToolRef.current = {
              key: 'c',
              prevTool: viewportToolRef.current,
              usedPointer: false,
            };
          }
          setViewportTool('hand');
          return;
        }
      }
      if (!modKey && !e.altKey && key === 'm' && viewportMode === '2d') {
        e.preventDefault();
        const canMove = activeTab === 'edit' && !activeSimulation;
        setViewportTool(viewportToolRef.current === 'ruler' ? (canMove ? 'move' : 'rotate') : 'ruler');
        return;
      }
      if (!modKey && key === 'f') {
        e.preventDefault();
        if (isFullscreen) exitFullscreen();
        else enterFullscreen();
        return;
      }
      if (e.key === 'Escape') {
        if (contextMenu) {
          setContextMenu(null);
        } else if (isFullscreen) {
          exitFullscreen();
        } else if (insideMode) {
          triggerCameraReset();
        } else if (selectedZoneId || selectedModuleId) {
          selectModule(null);
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const held = holdToolRef.current;
      if (!held) return;
      if (e.key.toLowerCase() === held.key) {
        holdToolRef.current = null;
        if (held.usedPointer) {
          setViewportTool(held.prevTool);
        }
      }
    };

    const onWindowPointerDown = () => {
      if (holdToolRef.current) {
        holdToolRef.current.usedPointer = true;
      }
    };

    const onWindowBlur = () => {
      holdToolRef.current = null;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('pointerdown', onWindowPointerDown, true);
    window.addEventListener('blur', onWindowBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('pointerdown', onWindowPointerDown, true);
      window.removeEventListener('blur', onWindowBlur);
    };
  }, [
    hasConfiguredMission,
    savedStatus,
    activeTab,
    viewportMode,
    isFullscreen,
    selectedZoneId,
    selectedModuleId,
    selectedZone,
    insideMode,
    activeSimulation,
    contextMenu,
    duplicateZone,
    deleteZone,
    updateZone,
    undo,
    redo,
    openSaveFlow,
    setInsideMode,
    setView3DStyle,
    setViewportTool,
    enterFullscreen,
    exitFullscreen,
    triggerCameraReset,
    selectZone,
    selectModule,
  ]);

  const handleSimPullPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      const startingHeight = simViewportCollapsed ? 220 : simViewportHeight;
      if (simViewportCollapsed) {
        setSimViewportCollapsed(false);
        setSimViewportHeight(220);
      }
      simResizeDragRef.current = { startY: e.clientY, startHeight: startingHeight };
      let latestHeight = startingHeight;
      let dragRafId = 0;

      const applyDomHeight = () => {
        dragRafId = 0;
        if (viewportStageRef.current && !isFullscreen) {
          viewportStageRef.current.style.height = `${latestHeight}px`;
        }
      };

      const onMove = (ev: PointerEvent) => {
        if (!simResizeDragRef.current) return;
        const deltaY = ev.clientY - simResizeDragRef.current.startY;
        const maxH =
          typeof window !== 'undefined'
            ? Math.max(420, Math.round(window.innerHeight * 0.78))
            : 720;
        latestHeight = Math.max(
          150,
          Math.min(maxH, simResizeDragRef.current.startHeight + deltaY)
        );
        if (!dragRafId) {
          dragRafId = window.requestAnimationFrame(applyDomHeight);
        }
      };

      const onUp = () => {
        if (dragRafId) {
          window.cancelAnimationFrame(dragRafId);
          dragRafId = 0;
        }
        applyDomHeight();
        simResizeDragRef.current = null;
        setSimViewportHeight(latestHeight);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [simViewportCollapsed, simViewportHeight, isFullscreen]
  );

  // Always start directly in Mission Setup until the user creates their habitat
  if (!hasConfiguredMission) {
    return (
      <div className="flex h-screen w-screen flex-col overflow-hidden bg-hf-main text-hf-text">
        <SetupWizardModal onCancelToHome={onExitToHome} />
      </div>
    );
  }

  const effectiveDesign = activeSimulation ? activeSimulation.postEventDesign : design;
  const effectiveScore = activeSimulation ? activeSimulation.postEventScore : score;

  const envBadge =
    effectiveDesign.mission.environment === 'orbit'
      ? 'Orbit · Space'
      : effectiveDesign.mission.environment === 'moon'
      ? 'Moon Surface'
      : 'Mars Surface';

  // Top-level safety alert detection (Blocked Doorways -> Overlaps -> Congestion)
  const blockedDoorIssue = effectiveScore.issues.find((i) => i.ruleId === 'EGR-001');
  const overlapIssue = effectiveScore.issues.find((i) => i.ruleId === 'GEO-001' || i.ruleId === 'GEO-002');
  const congestionIssue = effectiveScore.issues.find((i) => i.ruleId === 'CON-001');

  const topAlert =
    effectiveScore.blockedHatchIds.length > 0
      ? {
          tone: 'crit' as const,
          headline:
            'Warning: Doorway blocked — crew cannot open the hatch or exit cleanly!',
          detail:
            blockedDoorIssue?.explanation ??
            'A compartment sits inside a hatch swing/egress zone. Move it clear in 2D Plan.',
          fix: blockedDoorIssue?.fix,
          focusId: blockedDoorIssue?.affectedIds[0],
        }
      : effectiveScore.overlappingZoneIds.length > 0 || effectiveScore.outOfBoundsZoneIds.length > 0
      ? {
          tone: 'crit' as const,
          headline: 'Warning: Overlapping or out-of-bounds compartments detected!',
          detail:
            overlapIssue?.explanation ??
            'Compartments intersect or extend outside the pressure hull.',
          fix: overlapIssue?.fix,
          focusId:
            effectiveScore.overlappingZoneIds[0] ?? effectiveScore.outOfBoundsZoneIds[0],
        }
      : congestionIssue
      ? {
          tone: congestionIssue.severity === 'critical' ? ('crit' as const) : ('warn' as const),
          headline: `Warning: Congested aisle (${congestionIssue.measuredValue ?? 'tight walkway'})`,
          detail: congestionIssue.explanation,
          fix: congestionIssue.fix,
          focusId: congestionIssue.affectedIds[0],
        }
      : null;

  const isStageTab =
    activeTab === 'overview' || activeTab === 'edit' || activeTab === 'simulate';
  const is3DStageActive =
    isStageTab &&
    viewportMode === '3d' &&
    !(activeTab === 'simulate' && simViewportCollapsed && !isFullscreen);

  const isEditActive = activeTab === 'edit' && !activeSimulation;
  const effectiveTool =
    viewportMode === '3d' && viewportTool === 'ruler'
      ? 'rotate'
      : isEditActive
      ? viewportTool
      : viewportTool === 'move'
      ? 'rotate'
      : viewportTool;

  const viewportStageElement = (
    <div
      ref={viewportStageRef}
      style={
        !isFullscreen && activeTab === 'simulate'
          ? { height: `${simViewportHeight}px` }
          : undefined
      }
      className={
        isFullscreen
          ? 'fixed inset-0 z-50 h-screen w-screen overflow-hidden bg-hf-main'
          : `relative overflow-hidden rounded-[10px] border border-hf-border bg-hf-main ${
              activeTab === 'simulate'
                ? 'shrink-0 w-full'
                : 'flex-1 min-w-0 min-h-[260px] sm:min-h-[300px]'
            }`
      }
    >
      {/* Minimizable Viewport Header Card */}
      {viewportHeaderMinimized ? (
        <div className="pointer-events-auto absolute top-2.5 left-2.5 sm:top-3.5 sm:left-4 z-10 flex max-w-[calc(100%-1.25rem)] items-center gap-1.5 sm:gap-2.5 rounded-[10px] border border-hf-border bg-hf-panel/95 px-2.5 py-1.5 sm:px-3.5 sm:py-2">
          <span className="font-display text-xs sm:text-sm font-semibold text-hf-text whitespace-nowrap">
            {envBadge}
          </span>
          <span className="text-hf-subtle" aria-hidden="true">·</span>
          <span
            className={`text-xs sm:text-sm font-medium whitespace-nowrap ${
              activeSimulation
                ? 'text-hf-danger'
                : isEditActive
                ? 'text-hf-primary'
                : 'text-hf-success'
            }`}
          >
            {activeSimulation ? 'Simulation' : isEditActive ? 'Editing' : 'View'}
          </span>
          <button
            type="button"
            onClick={() => setViewportHeaderMinimized(false)}
            title="Show mission figures"
            className="ml-0.5 flex items-center gap-1 rounded-[7px] border border-hf-border bg-hf-elevated px-2 py-0.5 sm:px-2.5 sm:py-1 text-xs sm:text-sm font-medium text-hf-text hover:border-hf-primary transition-colors"
          >
            <ChevronDown className="h-3.5 w-3.5 text-hf-primary" />
            <span className="hidden sm:inline">Expand</span>
          </button>
        </div>
      ) : (
        <div className="pointer-events-auto absolute top-2.5 left-2.5 sm:top-3.5 sm:left-4 z-10 max-w-[calc(100%-1.25rem)] rounded-[10px] border border-hf-border bg-hf-panel/95 px-3 py-2 sm:px-4 sm:py-3">
          <div className="flex items-start justify-between gap-2.5 sm:gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <h1 className="font-display text-sm sm:text-base font-bold tracking-tight text-hf-text">
                  {envBadge}
                </h1>
                <span className="text-hf-subtle" aria-hidden="true">·</span>
                <span
                  className={`text-xs sm:text-sm font-medium ${
                    activeSimulation
                      ? 'text-hf-danger'
                      : isEditActive
                      ? 'text-hf-primary'
                      : 'text-hf-success'
                  }`}
                >
                  {activeSimulation
                    ? 'Simulation'
                    : isEditActive
                    ? 'Editing'
                    : 'Overview'}
                </span>
              </div>
              <p className="mt-0.5 sm:mt-1 font-mono text-xs sm:text-sm text-hf-muted tabular-nums">
                {effectiveDesign.mission.crewSize} Crew · {effectiveDesign.mission.durationDays} Days ·{' '}
                {effectiveDesign.modules.length} Module{effectiveDesign.modules.length === 1 ? '' : 's'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setViewportHeaderMinimized(true)}
              title="Minimize info overlay"
              className="flex shrink-0 items-center gap-1 rounded-[7px] border border-hf-border bg-hf-elevated px-1.5 py-1 sm:px-2 sm:py-1.5 text-xs sm:text-sm font-medium text-hf-muted hover:border-hf-primary hover:text-hf-text transition-colors"
            >
              <EyeOff className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              <ChevronUp className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Fullscreen Top-Center Mode Switcher & Exit Fullscreen (Esc) */}
      {isFullscreen && (
        <div className="absolute top-3.5 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-[10px] border border-hf-border bg-hf-panel px-2.5 py-1.5 text-sm">
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className={`flex items-center gap-1.5 rounded-[7px] px-3 py-1 font-medium whitespace-nowrap transition-colors ${
              activeTab === 'overview'
                ? 'bg-hf-primary text-hf-on-accent font-semibold'
                : 'text-hf-muted hover:bg-hf-elevated hover:text-hf-text'
            }`}
          >
            <Home className="h-4 w-4" /> Overview
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('edit')}
            className={`flex items-center gap-1.5 rounded-[7px] px-3 py-1 font-medium whitespace-nowrap transition-colors ${
              activeTab === 'edit'
                ? 'bg-hf-primary text-hf-on-accent font-semibold'
                : 'text-hf-muted hover:bg-hf-elevated hover:text-hf-text'
            }`}
          >
            <Edit3 className="h-4 w-4" /> Edit
          </button>
          <span className="h-4 w-px bg-hf-border" />
          <button
            type="button"
            onClick={exitFullscreen}
            title="Exit Fullscreen (Esc)"
            className="flex items-center gap-1.5 rounded-[7px] bg-hf-danger px-3 py-1 font-semibold text-hf-on-accent hover:opacity-90 whitespace-nowrap"
          >
            <Minimize2 className="h-4 w-4" /> Exit Fullscreen (Esc)
          </button>
        </div>
      )}

      {/* Simulation Snapshot Banner */}
      {activeSimulation && (
        <div
          className={`absolute left-1/2 z-20 flex -translate-x-1/2 items-center gap-3 rounded-[10px] border border-hf-danger bg-hf-panel px-3.5 py-2 text-sm text-hf-text ${
            isFullscreen ? 'top-16' : 'top-3.5'
          }`}
        >
          <AlertOctagon className="h-4 w-4 text-hf-danger shrink-0" />
          <span className="whitespace-nowrap font-medium">
            Simulation Snapshot: {activeSimulation.scenarioTitle}
          </span>
          <button
            type="button"
            onClick={clearSimulation}
            className="rounded-[7px] bg-hf-danger px-2.5 py-1 text-sm font-semibold text-hf-on-accent hover:opacity-90 whitespace-nowrap"
          >
            Restore Baseline
          </button>
        </div>
      )}

      {/* Centered Bottom Viewport Dock (Edit/History Actions + Mode & Camera Toolbar) */}
      <div className="pointer-events-none absolute bottom-2 sm:bottom-3.5 left-1/2 z-10 flex w-max max-w-[96%] -translate-x-1/2 flex-col items-center gap-1.5 sm:gap-2">
        {(isEditActive || past.length > 0 || future.length > 0 || effectiveTool === 'ruler') && (
          <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-1 rounded-[10px] border border-hf-border bg-hf-panel px-1.5 py-1 sm:px-2 text-xs sm:text-sm">
            <button
              type="button"
              disabled={past.length === 0}
              onClick={undo}
              title="Undo (Ctrl+Z)"
              aria-label="Undo"
              className="rounded-[7px] p-1.5 text-hf-muted hover:bg-hf-elevated hover:text-hf-text disabled:opacity-35"
            >
              <Undo2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              disabled={future.length === 0}
              onClick={redo}
              title="Redo (Ctrl+Y)"
              aria-label="Redo"
              className="rounded-[7px] p-1.5 text-hf-muted hover:bg-hf-elevated hover:text-hf-text disabled:opacity-35"
            >
              <Redo2 className="h-4 w-4" />
            </button>

            {isEditActive && selectedZone && (
              <>
                <span className="mx-1 h-4 w-px bg-hf-border" />
                <span className="px-1.5 text-sm font-semibold text-hf-primary whitespace-nowrap">
                  {selectedZone.name}
                </span>
                <span className="mx-0.5 h-4 w-px bg-hf-border" />
                <button
                  type="button"
                  onClick={() => duplicateZone(selectedZone.id)}
                  title="Duplicate selected compartment (Ctrl+D)"
                  aria-label="Duplicate"
                  className="rounded-[7px] p-1.5 text-hf-muted hover:bg-hf-primary hover:text-hf-on-accent"
                >
                  <Copy className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  disabled={Boolean(selectedZone.locked)}
                  onClick={() =>
                    updateZone(selectedZone.id, {
                      rotationDeg: (((selectedZone.rotationDeg + 90) % 360) as 0 | 90 | 180 | 270),
                    })
                  }
                  title="Rotate 90° (R)"
                  aria-label="Rotate 90 degrees"
                  className="rounded-[7px] p-1.5 text-hf-muted hover:bg-hf-elevated hover:text-hf-text disabled:opacity-40"
                >
                  <RotateCw className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => updateZone(selectedZone.id, { locked: !selectedZone.locked })}
                  title={selectedZone.locked ? 'Unlock compartment (L)' : 'Lock compartment (L)'}
                  aria-label={selectedZone.locked ? 'Unlock compartment' : 'Lock compartment'}
                  className="rounded-[7px] p-1.5 text-hf-muted hover:bg-hf-elevated hover:text-hf-text"
                >
                  {selectedZone.locked ? (
                    <Unlock className="h-4 w-4 text-hf-warning" />
                  ) : (
                    <Lock className="h-4 w-4" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => deleteZone(selectedZone.id)}
                  title="Delete compartment (Del)"
                  aria-label="Delete"
                  className="rounded-[7px] p-1.5 text-hf-danger hover:bg-hf-danger/15"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </>
            )}
          </div>
        )}

        {/* Viewport Mode & Camera Toolbar */}
        <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-1 sm:gap-1.5 rounded-[10px] border border-hf-border bg-hf-panel p-1 sm:p-1.5 text-xs sm:text-sm">
        {/* Move (Z) / Rotate (X) / Hand (C) Navigation Tools */}
        {isEditActive && (
          <button
            type="button"
            onClick={() => setViewportTool('move')}
            title="Move & drag compartments — tap or hold Z while dragging"
            className={`flex items-center gap-1 sm:gap-1.5 rounded-[7px] px-1.5 py-1 sm:px-2.5 font-medium whitespace-nowrap transition-colors ${
              effectiveTool === 'move'
                ? 'bg-hf-primary text-hf-on-accent font-semibold'
                : 'text-hf-muted hover:bg-hf-elevated hover:text-hf-text'
            }`}
          >
            <Move className="h-3.5 w-3.5" /> Move
            <span className="hidden sm:inline font-mono text-[11px] opacity-70">Z</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => setViewportTool('rotate')}
          title="Rotate & orbit view without moving compartments — tap or hold X"
          className={`flex items-center gap-1 sm:gap-1.5 rounded-[7px] px-1.5 py-1 sm:px-2.5 font-medium whitespace-nowrap transition-colors ${
            effectiveTool === 'rotate'
              ? 'bg-hf-primary text-hf-on-accent font-semibold'
              : 'text-hf-muted hover:bg-hf-elevated hover:text-hf-text'
          }`}
        >
          <Orbit className="h-3.5 w-3.5" /> Rotate
          <span className="hidden sm:inline font-mono text-[11px] opacity-70">X</span>
        </button>
        <button
          type="button"
          onClick={() => setViewportTool('hand')}
          title="Hand tool — pan across the screen without touching compartments — tap or hold C"
          className={`flex items-center gap-1 sm:gap-1.5 rounded-[7px] px-1.5 py-1 sm:px-2.5 font-medium whitespace-nowrap transition-colors ${
            effectiveTool === 'hand'
              ? 'bg-hf-primary text-hf-on-accent font-semibold'
              : 'text-hf-muted hover:bg-hf-elevated hover:text-hf-text'
          }`}
        >
          <Hand className="h-3.5 w-3.5" /> Hand
          <span className="hidden sm:inline font-mono text-[11px] opacity-70">C</span>
        </button>

        <span className="mx-0.5 h-4 w-px bg-hf-border" />

        <button
          type="button"
          onClick={() => setViewportMode('3d')}
          className={`flex items-center gap-1 sm:gap-1.5 rounded-[7px] px-1.5 py-1 sm:px-2.5 font-medium whitespace-nowrap transition-colors ${
            viewportMode === '3d'
              ? 'bg-hf-primary text-hf-on-accent font-semibold'
              : 'text-hf-muted hover:bg-hf-elevated hover:text-hf-text'
          }`}
        >
          <Box className="h-3.5 w-3.5" /> 3D
        </button>
        <button
          type="button"
          onClick={() => setViewportMode('2d')}
          className={`flex items-center gap-1 sm:gap-1.5 rounded-[7px] px-1.5 py-1 sm:px-2.5 font-medium whitespace-nowrap transition-colors ${
            viewportMode === '2d'
              ? 'bg-hf-primary text-hf-on-accent font-semibold'
              : 'text-hf-muted hover:bg-hf-elevated hover:text-hf-text'
          }`}
        >
          <Layers className="h-3.5 w-3.5" /> 2D Plan
        </button>

        {viewportMode === '3d' ? (
          <>
            <span className="mx-0.5 h-4 w-px bg-hf-border" />
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                if (!insideMode) {
                  setView3DStyle('cutaway');
                  setInsideMode(true);
                } else {
                  triggerCameraReset();
                }
              }}
              title="Step inside the active module (Shortcut: I)"
              className={`flex items-center gap-1 sm:gap-1.5 rounded-[7px] px-1.5 py-1 sm:px-2.5 font-medium whitespace-nowrap transition-colors ${
                insideMode
                  ? 'bg-hf-primary text-hf-on-accent font-semibold'
                  : 'border border-hf-border bg-hf-elevated text-hf-text hover:border-hf-primary'
              }`}
            >
              {insideMode ? (
                <>
                  <LogOut className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Exit Inside</span><span className="sm:hidden">Exit</span>
                </>
              ) : (
                <>
                  <DoorOpen className="h-3.5 w-3.5 text-hf-primary" /> <span className="hidden sm:inline">Enter Inside</span><span className="sm:hidden">Inside</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => setShowLabels3D(!showLabels3D)}
              title="Toggle compartment callout labels"
              className={`flex items-center gap-1 sm:gap-1.5 rounded-[7px] px-1.5 py-1 sm:px-2.5 whitespace-nowrap transition-colors ${
                showLabels3D
                  ? 'bg-hf-elevated text-hf-primary border border-hf-primary/50 font-medium'
                  : 'text-hf-muted hover:bg-hf-elevated hover:text-hf-text'
              }`}
            >
              <Tag className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Labels</span>
            </button>
            <button
              type="button"
              onClick={triggerCameraReset}
              title="Reset 3D camera"
              className="rounded-[7px] p-1 sm:p-1.5 text-hf-muted hover:bg-hf-elevated hover:text-hf-text"
            >
              <RotateCcw className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
            </button>
          </>
        ) : (
          <>
            <span className="mx-0.5 h-4 w-px bg-hf-border" />
            <button
              type="button"
              onClick={() => setGridSnap(!gridSnap)}
              className={`flex items-center gap-1 sm:gap-1.5 rounded-[7px] px-1.5 py-1 sm:px-2.5 whitespace-nowrap transition-colors ${
                gridSnap
                  ? 'bg-hf-elevated text-hf-primary border border-hf-primary/50 font-medium'
                  : 'text-hf-muted hover:bg-hf-elevated hover:text-hf-text'
              }`}
            >
              <Magnet className="h-3.5 w-3.5" /> Snap
            </button>
            <button
              type="button"
              onClick={() =>
                setViewportTool(effectiveTool === 'ruler' ? (isEditActive ? 'move' : 'rotate') : 'ruler')
              }
              title="2D Ruler — click or drag to draw measurement lines (M)"
              className={`flex items-center gap-1 sm:gap-1.5 rounded-[7px] px-1.5 py-1 sm:px-2.5 whitespace-nowrap transition-colors ${
                effectiveTool === 'ruler'
                  ? 'bg-hf-primary text-hf-on-accent font-semibold'
                  : 'text-hf-muted hover:bg-hf-elevated hover:text-hf-text'
              }`}
            >
              <Ruler className="h-3.5 w-3.5" /> Ruler
              <span className="hidden sm:inline font-mono text-[11px] opacity-70">M</span>
            </button>
          </>
        )}

        <span className="mx-0.5 h-4 w-px bg-hf-border" />
        <button
          type="button"
          onClick={() => setConflictFocusOnly(!conflictFocusOnly)}
          title="Highlight only issues and conflicts"
          className={`flex items-center gap-1 sm:gap-1.5 rounded-[7px] px-1.5 py-1 sm:px-2.5 whitespace-nowrap transition-colors ${
            conflictFocusOnly
              ? 'bg-hf-warning/15 text-hf-warning border border-hf-warning/50 font-medium'
              : 'text-hf-muted hover:bg-hf-elevated hover:text-hf-text'
          }`}
        >
          <Eye className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Conflicts</span>
        </button>
        </div>
      </div>

      {/* Actual 3D and 2D Viewports (kept mounted across switches) */}
      {mountedViewportModes['3d'] && (
        <div className={viewportMode === '3d' ? 'absolute inset-0 h-full w-full' : 'hidden'}>
          <Viewport3D
            design={effectiveDesign}
            score={effectiveScore}
            view3DStyle={view3DStyle}
            showLabels3D={showLabels3D}
            conflictFocusOnly={conflictFocusOnly}
            isEditMode={isEditActive}
            toolMode={effectiveTool}
            insideMode={insideMode}
            gridSnap={gridSnap}
            showGrid={showGrid}
            theme={theme}
            isActive={is3DStageActive}
            selectedModuleId={selectedModuleId}
            selectedZoneId={selectedZoneId}
            cameraResetNonce={cameraResetNonce}
            onSelectModule={selectModule}
            onSelectZone={selectZone}
            onSelectHatch={selectHatch}
            onUpdateZone={updateZone}
            onDropNewZone={(type, modId, coords) => {
              addZone(type, modId, coords);
              setActiveTab('edit');
            }}
            onRequestContextMenu={isEditActive ? setContextMenu : undefined}
          />
        </div>
      )}
      {mountedViewportModes['2d'] && (
        <div className={viewportMode === '2d' ? 'absolute inset-0 h-full w-full' : 'hidden'}>
          <Viewport2D
            design={effectiveDesign}
            score={effectiveScore}
            gridSnap={gridSnap}
            showGrid={showGrid}
            theme={theme}
            conflictFocusOnly={conflictFocusOnly}
            selectedModuleId={selectedModuleId}
            selectedZoneId={selectedZoneId}
            selectedHatchId={selectedHatchId}
            readOnly={!isEditActive}
            toolMode={effectiveTool}
            onSelectModule={selectModule}
            onSelectZone={selectZone}
            onSelectHatch={selectHatch}
            onUpdateZone={updateZone}
            onUpdateModule={updateModule}
            rulerLines={rulerLines}
            onAddRulerLine={addRulerLine}
            onUpdateRulerLine={updateRulerLine}
            onDeleteRulerLine={deleteRulerLine}
            onClearRulerLines={clearRulerLines}
            onDropNewZone={(type, modId, coords) => {
              addZone(type, modId, coords);
              setActiveTab('edit');
            }}
            onRequestContextMenu={isEditActive ? setContextMenu : undefined}
          />
        </div>
      )}
    </div>
  );

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-hf-main text-hf-text">
      {/* Top Bar */}
      <header className="no-print flex min-h-12 sm:min-h-14 shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-1.5 border-b border-hf-border bg-hf-panel px-2.5 py-1.5 sm:px-4 lg:px-6">
        {/* Zone 1: Brand & Active Mission */}
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2.5 min-w-0">
          {onExitToHome && (
            <button
              type="button"
              onClick={() => requestLeaveWorkspace('home')}
              title="Back to Home"
              aria-label="Back to Home"
              className="flex items-center gap-1.5 rounded-[7px] border border-hf-border bg-hf-elevated px-2 py-1 sm:px-2.5 sm:py-1.5 text-xs sm:text-sm font-medium text-hf-muted hover:border-hf-primary hover:text-hf-text whitespace-nowrap shrink-0 transition-colors"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">Home</span>
            </button>
          )}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <img
              src="/assets/habiforge-logo.png"
              alt="HabiForge logo"
              className="h-8 w-8 sm:h-9 sm:w-9 shrink-0 object-contain select-none"
              draggable={false}
            />
            <span className="font-display text-sm sm:text-lg font-bold tracking-tight text-hf-text whitespace-nowrap">
              HabiForge
            </span>
            <span
              title={`Layout Score: ${effectiveScore.overallScore}% (${effectiveScore.status})`}
              className={`rounded-[6px] border px-1.5 py-0.5 font-mono text-[11px] sm:px-2 sm:text-xs font-bold tabular-nums whitespace-nowrap ${
                effectiveScore.status === 'Optimal'
                  ? 'border-hf-success/40 bg-hf-success/15 text-hf-success'
                  : effectiveScore.status === 'Caution'
                  ? 'border-hf-warning/40 bg-hf-warning/15 text-hf-warning'
                  : 'border-hf-danger/40 bg-hf-danger/15 text-hf-danger'
              }`}
            >
              {effectiveScore.overallScore}%
            </span>
          </div>
          <span className="hidden text-hf-border xl:inline" aria-hidden="true">·</span>
          <span className="hidden text-sm font-medium text-hf-muted xl:inline whitespace-nowrap shrink-0">
            {envBadge}
          </span>
          <button
            type="button"
            onClick={() => setNewMissionConfirmOpen(true)}
            title="New Mission"
            aria-label="New Mission"
            className="flex items-center gap-1 sm:gap-1.5 rounded-[7px] border border-hf-border bg-hf-elevated px-2 py-1 sm:px-2.5 sm:py-1.5 text-xs sm:text-sm font-medium text-hf-text hover:border-hf-primary whitespace-nowrap shrink-0 transition-colors"
          >
            <Plus className="h-3.5 w-3.5 text-hf-primary" />
            <span className="hidden sm:inline">New</span>
          </button>
          <button
            type="button"
            aria-pressed={showGrid}
            onClick={() => setShowGrid(!showGrid)}
            title={showGrid ? 'Disable reference grid' : 'Enable reference grid behind satellite'}
            aria-label="Toggle Grid"
            className={`flex items-center gap-1 sm:gap-1.5 rounded-[7px] border px-2 py-1 sm:px-2.5 sm:py-1.5 text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
              showGrid
                ? 'border-hf-info bg-hf-elevated text-hf-text'
                : 'border-hf-border bg-hf-elevated text-hf-muted hover:border-hf-primary hover:text-hf-text'
            }`}
          >
            <Grid3X3 className={`h-3.5 w-3.5 ${showGrid ? 'text-hf-info' : 'text-hf-muted'}`} />
            <span className="hidden md:inline">Grid</span>
          </button>
        </div>

        {/* Zone 2: Quick Actions */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0 ml-auto">
          <span
            className={`hidden text-xs font-medium 2xl:inline whitespace-nowrap mr-1 ${
              savedStatus === 'unsaved' ? 'text-hf-warning' : 'text-hf-success'
            }`}
          >
            {savedStatus === 'unsaved' ? 'Unsaved changes' : 'All changes saved'}
          </span>
          <button
            type="button"
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            title={theme === 'dark' ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
            aria-label={theme === 'dark' ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
            className="flex items-center gap-1 sm:gap-1.5 rounded-[7px] border border-hf-border bg-hf-elevated px-2 py-1 sm:px-2.5 sm:py-1.5 text-xs sm:text-sm font-medium text-hf-text hover:border-hf-primary whitespace-nowrap shrink-0 transition-colors"
          >
            {theme === 'dark' ? (
              <>
                <Sun className="h-3.5 w-3.5 text-hf-warning" />
                <span className="hidden xl:inline">Light</span>
              </>
            ) : (
              <>
                <Moon className="h-3.5 w-3.5 text-hf-primary" />
                <span className="hidden xl:inline">Dark</span>
              </>
            )}
          </button>
          {(activeTab === 'overview' || activeTab === 'edit' || activeTab === 'simulate') && (
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                if (isFullscreen) exitFullscreen();
                else enterFullscreen();
              }}
              title="Fullscreen Habitat View (F)"
              aria-label="Fullscreen Habitat View"
              className="flex items-center gap-1 sm:gap-1.5 rounded-[7px] border border-hf-border bg-hf-elevated px-2 py-1 sm:px-2.5 sm:py-1.5 text-xs sm:text-sm font-medium text-hf-text hover:border-hf-primary whitespace-nowrap shrink-0 transition-colors"
            >
              <Maximize2 className="h-3.5 w-3.5 text-hf-muted" />
              <span className="hidden xl:inline">Fullscreen</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setAutoDesignOpen(true)}
            className="hidden items-center gap-1.5 rounded-[7px] border border-hf-border bg-hf-elevated px-2.5 py-1.5 text-sm font-medium text-hf-text hover:border-hf-primary xl:flex whitespace-nowrap shrink-0 transition-colors"
          >
            <Sparkles className="h-3.5 w-3.5 text-hf-primary" /> Auto Design
          </button>

          <button
            type="button"
            onClick={() => setResetConfirmOpen(true)}
            title="Reset all moved compartments and modules back to starter layout"
            aria-label="Reset Layout"
            className="flex items-center gap-1 sm:gap-1.5 rounded-[7px] border border-hf-border bg-hf-elevated px-2 py-1 sm:px-2.5 sm:py-1.5 text-xs sm:text-sm font-medium text-hf-muted hover:border-hf-danger hover:text-hf-danger whitespace-nowrap shrink-0 transition-colors"
          >
            <RotateCcw className="h-3.5 w-3.5 text-hf-danger" />
            <span className="hidden lg:inline">Reset</span>
            <span className="hidden 2xl:inline">Layout</span>
          </button>

          <button
            type="button"
            onClick={() => openSaveFlow(null)}
            className="flex items-center gap-1 sm:gap-1.5 rounded-[7px] bg-hf-primary px-2.5 py-1 sm:px-3.5 sm:py-1.5 text-xs sm:text-sm font-semibold text-hf-on-accent hover:bg-hf-primary-hover whitespace-nowrap shrink-0 transition-colors"
          >
            <Save className="h-3.5 w-3.5" /> Save
          </button>

          {(activeTab === 'edit' || activeTab === 'analysis' || activeTab === 'overview') && (
            <HabitatAiAssistant />
          )}
        </div>
      </header>

      {/* Main Body */}
      <div className="flex flex-1 min-h-0 gap-2 p-2 sm:gap-3 sm:p-3">
        {/* Left Navigation Rail */}
        <aside className="no-print flex w-14 sm:w-20 shrink-0 flex-col items-center justify-between rounded-[10px] border border-hf-border bg-hf-panel py-2 px-1 sm:py-3 sm:px-1.5">
          <div className="flex w-full flex-col items-center gap-1 sm:gap-1.5">
            {[
              { id: 'overview' as const, label: 'Overview', icon: <Home className="h-[17px] w-[17px] sm:h-[18px] sm:w-[18px]" /> },
              { id: 'edit' as const, label: 'Edit', icon: <Edit3 className="h-[17px] w-[17px] sm:h-[18px] sm:w-[18px]" /> },
              { id: 'analysis' as const, label: 'Analysis', icon: <BarChart3 className="h-[17px] w-[17px] sm:h-[18px] sm:w-[18px]" /> },
              { id: 'simulate' as const, label: 'Simulate', icon: <Play className="h-[17px] w-[17px] sm:h-[18px] sm:w-[18px]" /> },
              { id: 'compare' as const, label: 'Compare', icon: <GitCompare className="h-[17px] w-[17px] sm:h-[18px] sm:w-[18px]" /> },
              { id: 'saved' as const, label: 'Saved', icon: <BookmarkCheck className="h-[17px] w-[17px] sm:h-[18px] sm:w-[18px]" /> },
            ].map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={item.label}
                  onClick={() => setActiveTab(item.id)}
                  className={`flex w-full flex-col items-center justify-center gap-1 rounded-[7px] py-1.5 sm:py-2 transition-colors ${
                    active
                      ? 'bg-hf-primary text-hf-on-accent font-semibold'
                      : 'text-hf-muted hover:bg-hf-elevated hover:text-hf-text'
                  }`}
                >
                  {item.icon}
                  <span className="text-[10px] sm:text-xs font-medium leading-none">{item.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex w-full flex-col items-center gap-1 sm:gap-1.5 border-t border-hf-border pt-2">
            {/* Single cycling button for Cutaway -> Exterior -> Exploded */}
            <button
              type="button"
              title="Click to cycle 3D view: Cutaway, Exterior, Exploded"
              onClick={() => {
                const order = ['cutaway', 'exterior', 'exploded'] as const;
                const next = order[(order.indexOf(view3DStyle) + 1) % order.length];
                setView3DStyle(next);
                if (viewportMode !== '3d') {
                  setViewportMode('3d');
                }
              }}
              className="flex w-full flex-col items-center justify-center gap-1 rounded-[7px] border border-hf-border bg-hf-elevated py-1.5 sm:py-2 text-hf-text hover:border-hf-primary transition-colors"
            >
              <ScanEye className="h-[17px] w-[17px] sm:h-[18px] sm:w-[18px] text-hf-primary" />
              <span className="text-[10px] sm:text-xs font-medium capitalize leading-none">
                {view3DStyle}
              </span>
            </button>

            <button
              type="button"
              title="Mission & Rule Settings"
              onClick={() => setSettingsModalOpen(true)}
              className="flex w-full flex-col items-center justify-center gap-1 rounded-[7px] py-1.5 sm:py-2 text-hf-muted hover:bg-hf-elevated hover:text-hf-text transition-colors"
            >
              <Settings className="h-[17px] w-[17px] sm:h-[18px] sm:w-[18px]" />
              <span className="text-[10px] sm:text-xs font-medium leading-none">Rules</span>
            </button>
          </div>
        </aside>

        {/* Central Workspace */}
        <main className="flex flex-1 min-w-0 min-h-0 flex-col gap-3">
          {visitedTabs.analysis && (
            <div className={activeTab === 'analysis' ? 'flex flex-1 min-h-0 flex-col' : 'hidden'}>
              <AnalysisView isActive={activeTab === 'analysis'} />
            </div>
          )}

          {visitedTabs.compare && (
            <div className={activeTab === 'compare' ? 'flex flex-1 min-h-0 flex-col' : 'hidden'}>
              <CompareView isActive={activeTab === 'compare'} />
            </div>
          )}

          {visitedTabs.saved && (
            <div className={activeTab === 'saved' ? 'flex flex-1 min-h-0 flex-col' : 'hidden'}>
              <SavedView />
            </div>
          )}

          {/* Persistent Viewport Stage Shell shared across Overview, Edit, and Simulate */}
          <div
            className={
              !isStageTab
                ? 'hidden'
                : activeTab === 'simulate'
                ? 'flex flex-1 min-h-0 flex-col gap-3 overflow-y-auto pr-1'
                : 'flex flex-1 min-h-0 flex-col gap-3'
            }
          >
            {/* Prominent Top Warning Banner for Blocked Doors / Overlaps / Congestion */}
            {activeTab !== 'simulate' && topAlert && (
              <div
                className={`flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-[10px] border px-4 py-3 text-sm text-hf-text ${
                  topAlert.tone === 'crit'
                    ? 'border-hf-danger bg-hf-panel'
                    : 'border-hf-warning-border bg-hf-warning-bg'
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <AlertTriangle
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      topAlert.tone === 'crit' ? 'text-hf-danger' : 'text-hf-warning'
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="font-semibold text-hf-text">{topAlert.headline}</div>
                    <div className="text-sm text-hf-muted">{topAlert.detail}</div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {topAlert.focusId && (
                    <button
                      type="button"
                      onClick={() => {
                        selectZone(topAlert.focusId!);
                        setActiveTab('edit');
                        setViewportMode('2d');
                      }}
                      className="rounded-[7px] border border-hf-border bg-hf-elevated px-3 py-1.5 text-sm font-medium text-hf-text hover:border-hf-primary whitespace-nowrap"
                    >
                      Inspect in 2D
                    </button>
                  )}
                  {topAlert.fix && !activeSimulation && (
                    <button
                      type="button"
                      onClick={() => applyFix(topAlert.fix!)}
                      className="flex items-center gap-1.5 rounded-[7px] bg-hf-primary px-3 py-1.5 text-sm font-semibold text-hf-on-accent hover:bg-hf-primary-hover whitespace-nowrap"
                    >
                      <Wrench className="h-3.5 w-3.5" /> {topAlert.fix.label}
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Upper Stage: Persistent Viewport + Right Panel (never unmounted between Overview/Edit/Simulate) */}
            <div
              className={
                activeTab === 'simulate'
                  ? simViewportCollapsed && !isFullscreen
                    ? 'hidden'
                    : 'shrink-0 w-full'
                  : 'flex flex-1 min-h-0 flex-col gap-2 sm:gap-3 overflow-y-auto lg:overflow-hidden lg:flex-row'
              }
            >
              {viewportStageElement}
              {activeTab !== 'simulate' && <RightPanel />}
            </div>

            {/* Bottom Module/Zone Tray (Edit mode only) */}
            {activeTab === 'edit' && <ZoneTray />}

            {/* Simulation Controls & Scenario Results (kept alive once visited) */}
            {visitedTabs.simulate && (
              <div className={activeTab === 'simulate' ? 'flex flex-col gap-3' : 'hidden'}>
                {/* Draggable Pull-Down / Pull-Up Handle + Workspace Quick Buttons */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-hf-border bg-hf-panel px-3 py-1.5 shrink-0">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveTab('overview')}
                      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-hf-border bg-hf-elevated px-3 text-sm font-semibold text-hf-text hover:border-hf-primary transition-colors whitespace-nowrap"
                    >
                      <Home className="h-3.5 w-3.5 text-hf-primary" />
                      <span>Open Workspace</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (simViewportCollapsed) {
                          setSimViewportCollapsed(false);
                          setSimViewportHeight(340);
                        } else if (simViewportHeight < 500) {
                          setSimViewportHeight(560);
                        } else {
                          setSimViewportHeight(320);
                        }
                      }}
                      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-hf-border bg-hf-workspace px-3 text-sm font-medium text-hf-text hover:border-hf-primary transition-colors whitespace-nowrap"
                    >
                      {simViewportCollapsed || simViewportHeight < 500 ? (
                        <>
                          <Maximize2 className="h-3.5 w-3.5 text-hf-primary" />
                          <span>Expand Satellite</span>
                        </>
                      ) : (
                        <>
                          <Minimize2 className="h-3.5 w-3.5 text-hf-primary" />
                          <span>Compact Satellite</span>
                        </>
                      )}
                    </button>
                  </div>

                  {/* Tactile Drag Bar to Pull Down / Pull Up */}
                  <div
                    role="separator"
                    aria-orientation="horizontal"
                    title="Drag down or up to resize satellite window"
                    onPointerDown={handleSimPullPointerDown}
                    className="flex flex-1 min-w-[160px] cursor-ns-resize touch-none select-none items-center justify-center gap-2 rounded-md py-1.5 text-xs font-semibold text-hf-muted hover:bg-hf-elevated hover:text-hf-text transition-colors"
                  >
                    <GripHorizontal className="h-4 w-4 text-hf-primary shrink-0" />
                    <span className="hidden sm:inline">Pull down or up to resize satellite view</span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setSimViewportCollapsed((v) => !v)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-hf-border bg-hf-workspace px-3 text-sm font-medium text-hf-muted hover:text-hf-text transition-colors whitespace-nowrap"
                  >
                    {simViewportCollapsed ? (
                      <>
                        <ChevronDown className="h-4 w-4" />
                        <span>Show Satellite</span>
                      </>
                    ) : (
                      <>
                        <ChevronUp className="h-4 w-4" />
                        <span>Hide Satellite</span>
                      </>
                    )}
                  </button>
                </div>

                <SimulateView />
              </div>
            )}
          </div>
        </main>
      </div>

      {/* Modals */}
      <SetupWizardModal />
      <AutoDesignModal />
      <SettingsModal />

      {/* New Mission Unsaved Progress Prompt */}
      {newMissionConfirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-hf-main/80 p-4">
          <div className="w-full max-w-md rounded-[10px] border border-hf-border bg-hf-panel p-6">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[7px] border border-hf-border bg-hf-elevated text-hf-primary">
                <Save className="h-5 w-5" />
              </div>
              <div>
                <h2 className="font-display text-lg font-bold text-hf-text">
                  Save current progress before starting a new mission?
                </h2>
                <p className="mt-1.5 text-sm text-hf-muted leading-relaxed">
                  You are currently editing <span className="font-semibold text-hf-text">{design.name}</span>.
                  Save a snapshot first, or discard your unsaved edits and open a new setup.
                </p>
              </div>
            </div>

            <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setNewMissionConfirmOpen(false)}
                className="rounded-[7px] border border-hf-border bg-hf-elevated px-4 py-2 text-sm font-medium text-hf-muted hover:text-hf-text"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setNewMissionConfirmOpen(false);
                  startFreshSetup();
                }}
                className="rounded-[7px] border border-hf-danger/60 bg-hf-elevated px-4 py-2 text-sm font-medium text-hf-danger hover:bg-hf-danger hover:text-hf-on-accent transition-colors"
              >
                Discard &amp; Start New
              </button>
              <button
                type="button"
                onClick={() => {
                  setNewMissionConfirmOpen(false);
                  openSaveFlow('new_mission');
                }}
                className="rounded-[7px] bg-hf-primary px-4 py-2 text-sm font-semibold text-hf-on-accent hover:bg-hf-primary-hover"
              >
                Save &amp; Start New
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Unsaved Changes Warning Modal (Home Button / Browser Reload) */}
      {pendingLeaveAction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-hf-main/80 p-4">
          <div className="w-full max-w-lg rounded-[10px] border border-hf-border bg-hf-panel p-6">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[7px] border border-hf-border bg-hf-elevated text-hf-warning">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h2 className="font-display text-lg font-bold text-hf-text">
                  You have unsaved changes
                </h2>
                <p className="mt-1.5 text-sm text-hf-muted leading-relaxed">
                  {activeSnapshot
                    ? `You modified "${activeSnapshot.name}" since your last save.`
                    : `Your current habitat "${design.name}" has not been saved yet.`}
                  {' '}
                  {pendingLeaveAction === 'reload'
                    ? 'Reloading now will discard your unsaved edits unless you save first.'
                    : 'Leaving to Home now will discard your unsaved edits unless you save first.'}
                </p>
                <div className="mt-3 rounded-[10px] border border-hf-border bg-hf-workspace px-3.5 py-2.5 text-xs text-hf-muted space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-hf-text truncate">{design.name}</span>
                    <span
                      className={`font-mono tabular-nums font-semibold ${
                        score.status === 'Optimal'
                          ? 'text-hf-success'
                          : score.status === 'Caution'
                          ? 'text-hf-warning'
                          : 'text-hf-danger'
                      }`}
                    >
                      {score.overallScore}% ({score.status})
                    </span>
                  </div>
                  <div className="font-mono text-hf-subtle tabular-nums">
                    {envBadge} · {design.mission.crewSize} Crew · {design.mission.durationDays} Days ·{' '}
                    {design.modules.length} Module{design.modules.length === 1 ? '' : 's'} ·{' '}
                    {design.zones.length} Compartment{design.zones.length === 1 ? '' : 's'}
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setPendingLeaveAction(null)}
                className="rounded-[7px] border border-hf-border bg-hf-elevated px-4 py-2 text-sm font-medium text-hf-muted hover:text-hf-text"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const act = pendingLeaveAction;
                  setPendingLeaveAction(null);
                  if (act === 'home') {
                    onExitToHome?.();
                  } else {
                    bypassUnloadRef.current = true;
                    window.location.reload();
                  }
                }}
                className="rounded-[7px] border border-hf-danger/60 bg-hf-elevated px-4 py-2 text-sm font-medium text-hf-danger hover:bg-hf-danger hover:text-hf-on-accent transition-colors"
              >
                {pendingLeaveAction === 'reload' ? 'Discard & Reload' : 'Discard & Leave'}
              </button>
              <button
                type="button"
                onClick={() => {
                  const act = pendingLeaveAction;
                  setPendingLeaveAction(null);
                  openSaveFlow(act);
                }}
                className="flex items-center justify-center gap-1.5 rounded-[7px] bg-hf-primary px-4 py-2 text-sm font-semibold text-hf-on-accent hover:bg-hf-primary-hover"
              >
                <Save className="h-4 w-4" />
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Save Options Modal (Opens on Single Click; Replace Existing Save vs Save New/Copy) */}
      {saveDialogState.open && (() => {
        const hasExactMatch = Boolean(
          matchingSnapshot &&
            getDesignFeatureFingerprint(matchingSnapshot.design) === currentDesignFingerprint
        );

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-hf-main/80 p-4">
            <div className="w-full max-w-md rounded-[10px] border border-hf-border bg-hf-panel p-6">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[7px] border border-hf-border bg-hf-elevated text-hf-primary">
                  <Save className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="font-display text-xl font-bold text-hf-text">
                    {matchingSnapshot ? 'Save Changes' : 'Save Layout to Saved Tab'}
                  </h2>
                  <p className="mt-1 text-base text-hf-muted leading-relaxed">
                    {matchingSnapshot ? (
                      hasExactMatch ? (
                        <>
                          <span className="font-semibold text-hf-text">"{matchingSnapshot.name}"</span> already has these exact same features. Replace it instead of creating a duplicate.
                        </>
                      ) : (
                        <>
                          You already saved <span className="font-semibold text-hf-text">"{matchingSnapshot.name}"</span>, and features have changed. Choose to replace or save as a new copy.
                        </>
                      )
                    ) : (
                      'Name this habitat snapshot so you can reopen or compare it later in the Saved tab.'
                    )}
                  </p>
                </div>
              </div>

              <div className="mt-5 space-y-3">
                {matchingSnapshot ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const after = saveDialogState.afterSave;
                        useHabitatStore.setState({ activeSnapshotId: matchingSnapshot.id });
                        overwriteActiveSnapshot(matchingSnapshot.name, 'Updated with latest edits.');
                        setSaveDialogState({ open: false, copyName: '', afterSave: null });
                        completeAfterSaveAction(after);
                      }}
                      className="flex w-full items-center justify-between rounded-[10px] border border-hf-primary bg-hf-elevated px-4 py-3 text-left transition-colors hover:bg-hf-primary/15"
                    >
                      <div>
                        <div className="text-base font-semibold text-hf-text">
                          {hasExactMatch ? 'Update Existing Save' : 'Replace Existing Save'}
                        </div>
                        <div className="text-sm text-hf-muted">
                          Keep one clean entry for "{matchingSnapshot.name}"
                        </div>
                      </div>
                      <Save className="h-4 w-4 shrink-0 text-hf-primary" />
                    </button>

                    {!hasExactMatch && (
                      <div className="rounded-[10px] border border-hf-border bg-hf-workspace p-3.5 space-y-2.5">
                        <label className="block text-sm font-medium text-hf-muted">
                          Or Save as a New Copy
                        </label>
                        <input
                          type="text"
                          value={saveDialogState.copyName}
                          onChange={(e) =>
                            setSaveDialogState((prev) => ({ ...prev, copyName: e.target.value }))
                          }
                          placeholder="Enter copy name..."
                          className="w-full rounded-[7px] border border-hf-border bg-hf-panel px-3 py-2 text-base text-hf-text placeholder:text-hf-subtle focus:border-hf-primary focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const after = saveDialogState.afterSave;
                            saveNamedSnapshot(
                              saveDialogState.copyName.trim() || `${design.name} (Copy)`,
                              `Copy branched from "${matchingSnapshot.name}".`
                            );
                            setSaveDialogState({ open: false, copyName: '', afterSave: null });
                            completeAfterSaveAction(after);
                          }}
                          className="flex w-full items-center justify-center gap-1.5 rounded-[7px] border border-hf-border bg-hf-elevated px-4 py-2.5 text-base font-semibold text-hf-text hover:border-hf-primary"
                        >
                          <Copy className="h-4 w-4 text-hf-primary" />
                          Create Copy
                        </button>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="rounded-[10px] border border-hf-border bg-hf-workspace p-4 space-y-3">
                    <label className="block text-sm font-medium text-hf-muted">
                      Layout Snapshot Name
                    </label>
                    <input
                      type="text"
                      value={saveDialogState.copyName}
                      onChange={(e) =>
                        setSaveDialogState((prev) => ({ ...prev, copyName: e.target.value }))
                      }
                      placeholder="Enter snapshot name..."
                      className="w-full rounded-[7px] border border-hf-border bg-hf-panel px-3.5 py-2.5 text-base text-hf-text placeholder:text-hf-subtle focus:border-hf-primary focus:outline-none"
                      autoFocus
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const after = saveDialogState.afterSave;
                        saveNamedSnapshot(
                          saveDialogState.copyName.trim() || `${design.name} (${score.overallScore}%)`,
                          after ? 'Saved before leaving workspace.' : 'Saved from top toolbar.'
                        );
                        setSaveDialogState({ open: false, copyName: '', afterSave: null });
                        completeAfterSaveAction(after);
                      }}
                      className="flex w-full items-center justify-center gap-2 rounded-[7px] bg-hf-primary px-4 py-2.5 text-base font-semibold text-hf-on-accent hover:bg-hf-primary-hover"
                    >
                      <Save className="h-4 w-4" />
                      Save to Saved Tab
                    </button>
                  </div>
                )}
              </div>

              <div className="mt-5 flex justify-end">
                <button
                  type="button"
                  onClick={() =>
                    setSaveDialogState({ open: false, copyName: '', afterSave: null })
                  }
                  className="rounded-[7px] border border-hf-border bg-hf-elevated px-4 py-2 text-base font-medium text-hf-muted hover:text-hf-text"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Reset Confirmation Modal */}
      {resetConfirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-hf-main/80 p-4">
          <div className="w-full max-w-md rounded-[10px] border border-hf-border bg-hf-panel p-6">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[7px] border border-hf-border bg-hf-elevated text-hf-danger">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h2 className="font-display text-lg font-bold text-hf-text">
                  Reset entire habitat layout?
                </h2>
                <p className="mt-1.5 text-sm text-hf-muted leading-relaxed">
                  Warning: every compartment you moved, resized, or added and any custom module
                  changes will be reset back to the default starter template.
                </p>
                <p className="mt-1.5 text-xs text-hf-subtle">
                  Saved snapshots in your Saved tab are unaffected.
                </p>
              </div>
            </div>

            <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setResetConfirmOpen(false)}
                className="rounded-[7px] border border-hf-border bg-hf-elevated px-4 py-2 text-sm font-medium text-hf-muted hover:text-hf-text"
              >
                Keep Current Layout
              </button>
              <button
                type="button"
                onClick={startFreshSetup}
                className="rounded-[7px] border border-hf-border bg-hf-elevated px-4 py-2 text-sm font-medium text-hf-primary hover:border-hf-primary"
              >
                New Mission Setup
              </button>
              <button
                type="button"
                onClick={() => resetToDemoPreset()}
                className="rounded-[7px] bg-hf-danger px-4 py-2 text-sm font-semibold text-hf-on-accent hover:opacity-90"
              >
                Reset All Changes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Right-Click Context Menu */}
      {contextMenu && (
        <div
          className="fixed inset-0 z-[60]"
          onClick={() => setContextMenu(null)}
          onContextMenu={(e) => {
            e.preventDefault();
            setContextMenu(null);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              left: Math.min(
                contextMenu.x,
                typeof window !== 'undefined' ? window.innerWidth - 260 : contextMenu.x
              ),
              top: Math.min(
                contextMenu.y,
                typeof window !== 'undefined' ? window.innerHeight - 380 : contextMenu.y
              ),
            }}
            className="fixed w-60 rounded-[10px] border border-hf-border bg-hf-panel p-1.5 text-sm text-hf-text"
          >
            {contextMenu.zoneId ? (
              (() => {
                const cz = design.zones.find((z) => z.id === contextMenu.zoneId);
                if (!cz) return null;
                return (
                  <div className="space-y-0.5">
                    <div className="border-b border-hf-border px-2.5 py-1.5 text-sm font-semibold text-hf-primary truncate">
                      {cz.name}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        duplicateZone(cz.id);
                        setContextMenu(null);
                      }}
                      className="flex w-full items-center justify-between rounded-[7px] px-2.5 py-1.5 hover:bg-hf-elevated"
                    >
                      <span className="flex items-center gap-2">
                        <Copy className="h-3.5 w-3.5 text-hf-primary" /> Duplicate
                      </span>
                      <span className="font-mono text-xs text-hf-subtle">Ctrl+D</span>
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(cz.locked)}
                      onClick={() => {
                        updateZone(cz.id, {
                          rotationDeg: (((cz.rotationDeg + 90) % 360) as 0 | 90 | 180 | 270),
                        });
                        setContextMenu(null);
                      }}
                      className="flex w-full items-center justify-between rounded-[7px] px-2.5 py-1.5 hover:bg-hf-elevated disabled:opacity-40"
                    >
                      <span className="flex items-center gap-2">
                        <RotateCw className="h-3.5 w-3.5 text-hf-muted" /> Rotate 90°
                      </span>
                      <span className="font-mono text-xs text-hf-subtle">R</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        updateZone(cz.id, { locked: !cz.locked });
                        setContextMenu(null);
                      }}
                      className="flex w-full items-center justify-between rounded-[7px] px-2.5 py-1.5 hover:bg-hf-elevated"
                    >
                      <span className="flex items-center gap-2">
                        {cz.locked ? <Unlock className="h-3.5 w-3.5 text-hf-warning" /> : <Lock className="h-3.5 w-3.5 text-hf-muted" />}
                        {cz.locked ? 'Unlock' : 'Lock Position'}
                      </span>
                      <span className="font-mono text-xs text-hf-subtle">L</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        selectModule(cz.moduleId);
                        setView3DStyle('cutaway');
                        setInsideMode(true);
                        setContextMenu(null);
                      }}
                      className="flex w-full items-center justify-between rounded-[7px] px-2.5 py-1.5 hover:bg-hf-elevated"
                    >
                      <span className="flex items-center gap-2">
                        <DoorOpen className="h-3.5 w-3.5 text-hf-primary" /> Enter Inside Module
                      </span>
                      <span className="font-mono text-xs text-hf-subtle">I</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setViewportMode(viewportMode === '3d' ? '2d' : '3d');
                        setContextMenu(null);
                      }}
                      className="flex w-full items-center gap-2 rounded-[7px] px-2.5 py-1.5 hover:bg-hf-elevated"
                    >
                      <Layers className="h-3.5 w-3.5 text-hf-muted" />
                      Switch to {viewportMode === '3d' ? '2D Plan' : '3D View'}
                    </button>
                    <div className="my-1 border-t border-hf-border" />
                    <button
                      type="button"
                      onClick={() => {
                        deleteZone(cz.id);
                        setContextMenu(null);
                      }}
                      className="flex w-full items-center justify-between rounded-[7px] px-2.5 py-1.5 text-hf-danger hover:bg-hf-danger/15"
                    >
                      <span className="flex items-center gap-2">
                        <Trash2 className="h-3.5 w-3.5" /> Delete Compartment
                      </span>
                      <span className="font-mono text-xs text-hf-danger/70">Del</span>
                    </button>
                  </div>
                );
              })()
            ) : (
              <div className="space-y-0.5">
                <div className="border-b border-hf-border px-2.5 py-1.5 text-sm font-semibold text-hf-muted">
                  Add Compartment Here
                </div>
                <div className="grid grid-cols-2 gap-1 p-1">
                  {QUICK_ZONE_TYPES.map((zt) => (
                    <button
                      key={zt}
                      type="button"
                      onClick={() => {
                        addZone(zt, contextMenu.moduleId, contextMenu.worldCoords);
                        setContextMenu(null);
                      }}
                      className="flex items-center gap-1.5 rounded-[7px] border border-hf-border bg-hf-workspace px-2.5 py-1.5 text-sm text-hf-text hover:border-hf-primary"
                    >
                      <span
                        className="h-2 w-2 rounded-full shrink-0"
                        style={{ backgroundColor: ZONE_CATALOG[zt].color }}
                      />
                      <span className="truncate">{ZONE_CATALOG[zt].shortLabel}</span>
                    </button>
                  ))}
                </div>
                <div className="my-1 border-t border-hf-border" />
                <button
                  type="button"
                  onClick={() => {
                    if (!insideMode) {
                      setView3DStyle('cutaway');
                      setInsideMode(true);
                    } else {
                      triggerCameraReset();
                    }
                    setContextMenu(null);
                  }}
                  className="flex w-full items-center justify-between rounded-[7px] px-2.5 py-1.5 hover:bg-hf-elevated"
                >
                  <span className="flex items-center gap-2">
                    <DoorOpen className="h-3.5 w-3.5 text-hf-primary" />
                    {insideMode ? 'Exit Inside View' : 'Enter Inside Module'}
                  </span>
                  <span className="font-mono text-xs text-hf-subtle">I</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setViewportMode(viewportMode === '3d' ? '2d' : '3d');
                    setContextMenu(null);
                  }}
                  className="flex w-full items-center gap-2 rounded-[7px] px-2.5 py-1.5 hover:bg-hf-elevated"
                >
                  <Layers className="h-3.5 w-3.5 text-hf-muted" />
                  Switch to {viewportMode === '3d' ? '2D Plan' : '3D View'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    triggerCameraReset();
                    setContextMenu(null);
                  }}
                  className="flex w-full items-center gap-2 rounded-[7px] px-2.5 py-1.5 hover:bg-hf-elevated"
                >
                  <RotateCcw className="h-3.5 w-3.5 text-hf-muted" /> Reset Camera View
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toastMessage && (
        <div
          className={`fixed right-5 bottom-5 z-[60] flex items-center gap-2 rounded-[10px] border bg-hf-panel px-4 py-2.5 text-sm font-medium ${
            toastMessage.tone === 'success'
              ? 'border-hf-success text-hf-success'
              : toastMessage.tone === 'error'
              ? 'border-hf-danger text-hf-danger'
              : 'border-hf-primary text-hf-text'
          }`}
        >
          <Cpu className="h-4 w-4 shrink-0" />
          <span className="text-hf-text">{toastMessage.text}</span>
        </div>
      )}
    </div>
  );
}
