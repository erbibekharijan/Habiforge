import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  BedDouble,
  Box,
  Cpu,
  Dumbbell,
  FlaskConical,
  Lightbulb,
  MoreHorizontal,
  Plus,
  Shield,
  ShowerHead,
  Utensils,
  Wind,
  Zap,
  DoorOpen,
} from 'lucide-react';
import {
  CORE_ZONE_TYPES,
  INFRA_ZONE_TYPES,
  ZONE_CATALOG,
} from '@/src/data/zoneCatalog';
import { useHabitatStore } from '@/src/store/useHabitatStore';
import { ZoneType } from '@/src/types/habitat';

const ZONE_ICONS: Record<ZoneType, React.ReactNode> = {
  sleep: <BedDouble className="h-5 w-5" />,
  food: <Utensils className="h-5 w-5" />,
  work: <FlaskConical className="h-5 w-5" />,
  exercise: <Dumbbell className="h-5 w-5" />,
  medical: <Activity className="h-5 w-5" />,
  storage: <Box className="h-5 w-5" />,
  hygiene: <ShowerHead className="h-5 w-5" />,
  life_support: <Wind className="h-4 w-4" />,
  power: <Zap className="h-4 w-4" />,
  airlock: <DoorOpen className="h-4 w-4" />,
  radiation_shelter: <Shield className="h-4 w-4" />,
};

export const ZoneTray: React.FC = () => {
  const {
    design,
    score,
    activeTab,
    selectedZoneId,
    activeSimulation,
    selectZone,
    addZone,
    setActiveTab,
  } = useHabitatStore();

  const [moreOpen, setMoreOpen] = useState(false);
  const systemsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!moreOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (systemsRef.current && !systemsRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [moreOpen]);

  const effectiveDesign = activeSimulation ? activeSimulation.postEventDesign : design;
  const effectiveScore = activeSimulation ? activeSimulation.postEventScore : score;

  const getSummaryForType = (type: ZoneType) => {
    const zones = effectiveDesign.zones.filter((z) => z.type === type);
    const vol = effectiveScore.zoneReports
      .filter((r) => r.type === type)
      .reduce((s, r) => s + r.grossVolumeM3, 0);

    let subText = `${vol.toFixed(0)} m³`;
    let status: 'ok' | 'warn' | 'fail' = zones.length === 0 ? 'warn' : 'ok';

    if (type === 'sleep') {
      subText = `${effectiveScore.sleepAvailable} / ${effectiveScore.sleepRequired} berths`;
      status =
        effectiveScore.sleepAvailable < effectiveScore.sleepRequired ? 'fail' : 'ok';
    } else if (type === 'work') {
      subText = `${effectiveScore.workAvailable} / ${effectiveScore.workRequired} pos`;
      status = effectiveScore.workAvailable < effectiveScore.workRequired ? 'warn' : 'ok';
    } else if (type === 'hygiene') {
      subText = `${effectiveScore.hygieneAvailable} / ${effectiveScore.hygieneRequired} unit`;
      status = effectiveScore.hygieneAvailable < effectiveScore.hygieneRequired ? 'warn' : 'ok';
    } else if (type === 'medical') {
      subText = effectiveScore.medicalAvailable > 0 ? `${vol.toFixed(0)} m³ · Ready` : 'Missing';
      status = effectiveScore.medicalAvailable < 1 ? 'fail' : 'ok';
    }

    const hasCritIssue = effectiveScore.issues.some(
      (i) =>
        i.severity === 'critical' &&
        zones.some((z) => i.affectedIds.includes(z.id))
    );
    if (hasCritIssue) status = 'fail';

    return { zones, vol, subText, status };
  };

  return (
    <div className="relative z-30 flex flex-col gap-2.5 lg:flex-row lg:items-stretch">
      {/* Bottom Module / Zone Cards + Non-Clipped Systems Menu */}
      <div className="relative flex flex-1 min-w-0 items-stretch gap-2 rounded-[10px] border border-hf-border bg-hf-panel p-2">
        <div className="flex flex-1 min-w-0 items-center gap-2 overflow-x-auto">
          {CORE_ZONE_TYPES.map((type) => {
            const cat = ZONE_CATALOG[type];
            const info = getSummaryForType(type);
            const isSelected = info.zones.some((z) => z.id === selectedZoneId);

            const borderTone = isSelected
              ? 'border-hf-primary bg-hf-elevated'
              : info.status === 'fail'
              ? 'border-hf-danger/70 bg-hf-workspace hover:border-hf-danger'
              : info.status === 'warn'
              ? 'border-hf-warning/60 bg-hf-workspace hover:border-hf-warning'
              : 'border-hf-border bg-hf-workspace hover:border-hf-subtle';

            return (
              <div
                key={type}
                draggable={!activeSimulation}
                onDragStart={(e) => {
                  if (activeSimulation) return;
                  e.dataTransfer.setData('application/x-habiforge-zone', type);
                  e.dataTransfer.effectAllowed = 'copy';
                }}
                className={`group relative flex min-w-[112px] flex-1 cursor-pointer flex-col items-center justify-center rounded-[7px] border px-2.5 py-2 text-center transition-colors ${borderTone}`}
                onClick={() => {
                  if (info.zones.length > 0) {
                    selectZone(info.zones[0].id);
                  } else if (!activeSimulation) {
                    addZone(type);
                    setActiveTab('edit');
                  }
                }}
                title={
                  activeTab === 'edit'
                    ? 'Click to select/add, or drag directly into the 3D/2D habitat'
                    : 'Click to highlight compartment · Click + or drag to add in Edit mode'
                }
              >
                <div
                  className="mb-1 flex items-center justify-center"
                  style={{ color: cat.color }}
                >
                  {ZONE_ICONS[type]}
                </div>
                <div className="text-sm font-medium text-hf-text whitespace-nowrap">
                  {cat.shortLabel}
                </div>
                <div
                  className={`mt-0.5 font-mono text-xs whitespace-nowrap ${
                    info.status === 'fail'
                      ? 'text-hf-danger'
                      : info.status === 'warn'
                      ? 'text-hf-warning'
                      : 'text-hf-muted'
                  }`}
                >
                  {info.subText}
                </div>

                {!activeSimulation && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      addZone(type);
                      setActiveTab('edit');
                    }}
                    title={`Add another ${cat.shortLabel} zone`}
                    className="absolute top-1.5 right-1.5 hidden rounded-[5px] bg-hf-elevated p-1 text-hf-muted hover:bg-hf-primary hover:text-hf-on-accent group-hover:block"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {/* More Systems button kept outside overflow-x-auto so popover never clips behind viewport */}
        <div ref={systemsRef} className="relative shrink-0">
          <button
            type="button"
            aria-expanded={moreOpen}
            onClick={() => setMoreOpen((o) => !o)}
            className={`flex h-full min-w-[88px] flex-col items-center justify-center rounded-[7px] border px-3 py-2 transition-colors ${
              moreOpen
                ? 'border-hf-primary bg-hf-elevated text-hf-text'
                : 'border-hf-border bg-hf-workspace text-hf-muted hover:border-hf-subtle hover:text-hf-text'
            }`}
          >
            <Cpu className="mb-1 h-4 w-4 text-hf-primary" />
            <span className="text-sm font-medium whitespace-nowrap">Systems</span>
            <span className="mt-0.5 flex items-center gap-0.5 text-xs text-hf-subtle">
              <MoreHorizontal className="h-3 w-3" /> More
            </span>
          </button>

          {moreOpen && (
            <div className="absolute right-0 bottom-full z-50 mb-3 w-72 rounded-[10px] border border-hf-border bg-hf-panel p-2.5">
              <div className="mb-2 flex items-center justify-between px-2">
                <span className="text-sm font-semibold text-hf-text">
                  Add Support Systems
                </span>
                <span className="text-xs text-hf-subtle">Click or Drag</span>
              </div>
              <div className="space-y-1">
                {INFRA_ZONE_TYPES.map((type) => {
                  const cat = ZONE_CATALOG[type];
                  return (
                    <button
                      key={type}
                      type="button"
                      draggable={!activeSimulation}
                      onDragStart={(e) => {
                        if (activeSimulation) return;
                        e.dataTransfer.setData('application/x-habiforge-zone', type);
                        e.dataTransfer.effectAllowed = 'copy';
                        setMoreOpen(false);
                      }}
                      disabled={Boolean(activeSimulation)}
                      onClick={() => {
                        addZone(type);
                        setActiveTab('edit');
                        setMoreOpen(false);
                      }}
                      className="flex w-full items-center justify-between rounded-[7px] px-2.5 py-2 text-left text-sm text-hf-text hover:bg-hf-elevated disabled:opacity-50"
                    >
                      <span className="flex items-center gap-2">
                        <span style={{ color: cat.color }}>{ZONE_ICONS[type]}</span>
                        {cat.label}
                      </span>
                      <Plus className="h-4 w-4 text-hf-primary" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Context Tip Card */}
      <div className="flex w-full shrink-0 items-center gap-3 rounded-[10px] border border-hf-border bg-hf-panel px-4 py-3 lg:w-[340px]">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[7px] border border-hf-border bg-hf-elevated text-hf-info">
          <Lightbulb className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <div className="text-sm font-semibold text-hf-info">Tip</div>
          <p className="line-clamp-2 text-sm text-hf-muted leading-snug">{effectiveScore.contextTip}</p>
        </div>
      </div>
    </div>
  );
};
