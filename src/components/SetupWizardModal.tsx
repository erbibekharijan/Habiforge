import React, { useMemo, useState } from 'react';
import { ArrowRight, Check, Compass, Globe, Moon, Orbit, X } from 'lucide-react';
import { createStarterHabitat } from '@/src/data/presets';
import { generateCandidateLayouts } from '@/src/engine/layoutGenerator';
import { useHabitatStore } from '@/src/store/useHabitatStore';
import {
  DesignPriority,
  EnvironmentType,
  HabitatShape,
} from '@/src/types/habitat';

const ENVIRONMENTS: Array<{
  id: EnvironmentType;
  title: string;
  caption: string;
  imagePath: string;
  icon: React.ReactNode;
}> = [
  {
    id: 'orbit',
    title: 'Orbit',
    caption: 'Microgravity',
    imagePath: '/src/assets/images/env_orbit_station_1796984017601.jpg',
    icon: <Orbit className="h-4 w-4 text-hf-primary" />,
  },
  {
    id: 'moon',
    title: 'Moon',
    caption: 'Lunar surface',
    imagePath: '/src/assets/images/env_moon_base_1796984019221.jpg',
    icon: <Moon className="h-4 w-4 text-[#E6EDF3]" />,
  },
  {
    id: 'mars',
    title: 'Mars',
    caption: 'Martian surface',
    imagePath: '/src/assets/images/env_mars_base_1796984017837.jpg',
    icon: <Globe className="h-4 w-4 text-hf-info" />,
  },
];

const SHAPES: Array<{ id: HabitatShape; label: string }> = [
  { id: 'cylindrical', label: 'Cylinder' },
  { id: 'rectangular', label: 'Rectangular' },
  { id: 'square', label: 'Square' },
  { id: 'spherical', label: 'Sphere' },
  { id: 'modular', label: 'Modular' },
];

function ShapeGlyph({
  shape,
  active,
  isLight,
}: {
  shape: HabitatShape;
  active: boolean;
  isLight: boolean;
}) {
  const stroke = active ? (isLight ? '#2B82D9' : '#6B9FE8') : isLight ? '#94A3B8' : '#657181';
  const fill = active
    ? isLight
      ? 'rgba(43, 130, 217, 0.14)'
      : 'rgba(107, 159, 232, 0.14)'
    : isLight
    ? 'rgba(43, 130, 217, 0.04)'
    : 'rgba(255, 255, 255, 0.02)';

  if (shape === 'cylindrical') {
    return (
      <svg viewBox="0 0 80 40" className="h-9 w-16">
        <rect x="10" y="9" width="60" height="22" rx="11" fill={fill} stroke={stroke} strokeWidth="1.8" />
        <ellipse cx="18" cy="20" rx="4" ry="11" fill="none" stroke={stroke} strokeWidth="1.2" opacity="0.65" />
        <ellipse cx="62" cy="20" rx="4" ry="11" fill="none" stroke={stroke} strokeWidth="1.2" strokeDasharray="2 2" opacity="0.55" />
      </svg>
    );
  }
  if (shape === 'rectangular') {
    return (
      <svg viewBox="0 0 80 40" className="h-9 w-16">
        <rect x="10" y="9" width="60" height="22" rx="3" fill={fill} stroke={stroke} strokeWidth="1.8" />
        <line x1="30" y1="9" x2="30" y2="31" stroke={stroke} strokeWidth="1.1" opacity="0.45" />
        <line x1="50" y1="9" x2="50" y2="31" stroke={stroke} strokeWidth="1.1" opacity="0.45" />
      </svg>
    );
  }
  if (shape === 'square') {
    return (
      <svg viewBox="0 0 80 40" className="h-9 w-16">
        <rect x="24" y="5" width="32" height="30" rx="3.5" fill={fill} stroke={stroke} strokeWidth="1.8" />
        <rect x="30" y="11" width="20" height="18" rx="1.5" fill="none" stroke={stroke} strokeWidth="1.1" opacity="0.45" />
      </svg>
    );
  }
  if (shape === 'spherical') {
    return (
      <svg viewBox="0 0 80 40" className="h-9 w-16">
        <circle cx="40" cy="20" r="15" fill={fill} stroke={stroke} strokeWidth="1.8" />
        <ellipse cx="40" cy="20" rx="15" ry="5.5" fill="none" stroke={stroke} strokeWidth="1.1" opacity="0.6" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 80 40" className="h-9 w-16">
      <rect x="6" y="11" width="26" height="18" rx="7" fill={fill} stroke={stroke} strokeWidth="1.8" />
      <line x1="32" y1="20" x2="48" y2="20" stroke={stroke} strokeWidth="3" />
      <rect x="48" y="11" width="26" height="18" rx="7" fill={fill} stroke={stroke} strokeWidth="1.8" />
    </svg>
  );
}

interface SetupWizardModalProps {
  forceShow?: boolean;
  onCancelToHome?: () => void;
  onCreated?: () => void;
}

export const SetupWizardModal: React.FC<SetupWizardModalProps> = ({
  forceShow = false,
  onCancelToHome,
  onCreated,
}) => {
  const {
    design,
    theme,
    hasConfiguredMission,
    setupWizardOpen,
    setSetupWizardOpen,
    markSetupDone,
    replaceDesign,
    showToast,
  } = useHabitatStore();
  const isLight = theme === 'light';

  const [environment, setEnvironment] = useState<EnvironmentType>(design.mission.environment);
  const [shape, setShape] = useState<HabitatShape>(design.mission.shape);
  const [crewSize, setCrewSize] = useState(design.mission.crewSize);
  const [durationDays, setDurationDays] = useState(design.mission.durationDays);
  const [priority, setPriority] = useState<DesignPriority>('balanced');
  const [startMethod, setStartMethod] = useState<'template' | 'auto' | 'empty'>('template');
  const [name, setName] = useState('');
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const isBlockingSetup = !hasConfiguredMission && !onCancelToHome;
  const safeCrew = Math.max(1, Math.min(24, crewSize));
  const safeDays = Math.max(7, Math.min(1200, durationDays));

  const previewHabitat = useMemo(
    () =>
      createStarterHabitat({
        name: name.trim() || undefined,
        environment,
        shape,
        crewSize: safeCrew,
        durationDays: safeDays,
        empty: startMethod === 'empty',
      }),
    [name, environment, shape, safeCrew, safeDays, startMethod]
  );

  if (!forceShow && !setupWizardOpen && !isBlockingSetup) return null;

  const totalEstimatedVol = previewHabitat.modules.reduce((sum, m) => {
    if (m.shape === 'cylindrical') {
      const r = Math.min(m.width, m.height) / 2;
      return sum + Math.PI * r * r * m.length;
    }
    if (m.shape === 'spherical') {
      const r = Math.min(m.length, m.width, m.height) / 2;
      return sum + (4 / 3) * Math.PI * r * r * r;
    }
    return sum + m.length * m.width * m.height;
  }, 0);

  const handleClose = () => {
    if (onCancelToHome) {
      onCancelToHome();
      return;
    }
    if (isBlockingSetup) return;
    markSetupDone();
    setSetupWizardOpen(false);
  };

  const handleCreate = () => {
    const base = createStarterHabitat({
      name: name.trim() || undefined,
      environment,
      shape,
      crewSize: safeCrew,
      durationDays: safeDays,
      empty: startMethod === 'empty',
    });
    base.mission.priority = startMethod === 'empty' ? 'balanced' : priority;

    markSetupDone();

    if (startMethod === 'auto') {
      const candidates = generateCandidateLayouts(base, priority);
      if (candidates.length > 0) {
        replaceDesign(candidates[0].design, false, {
          markUnsaved: true,
          clearSnapshot: true,
        });
        setSetupWizardOpen(false);
        showToast(
          `Created ${candidates[0].label} layout (${candidates[0].score.overallScore}%).`,
          'success'
        );
        onCreated?.();
        return;
      }
    }

    replaceDesign(base, false, { markUnsaved: true, clearSnapshot: true });
    setSetupWizardOpen(false);
    showToast(`Created ${base.name}.`, 'success');
    onCreated?.();
  };

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center overflow-y-auto p-4 sm:p-6 ${
        isBlockingSetup && !forceShow ? 'bg-hf-main' : 'bg-hf-main/80'
      }`}
    >
      <div className="w-full max-w-3xl overflow-hidden rounded-[10px] border border-hf-border bg-hf-panel">
        {/* Clean Header */}
        <div className="flex items-center justify-between border-b border-hf-border px-6 py-5 sm:px-8">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-[7px] border border-hf-border bg-hf-elevated text-hf-primary">
              <Compass className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-display text-xl font-bold tracking-tight text-hf-text">
                New Habitat
              </h1>
              <p className="text-sm text-hf-muted">
                Choose your location, hull shape, and crew size.
              </p>
            </div>
          </div>
          {!isBlockingSetup && (
            <button
              type="button"
              onClick={handleClose}
              aria-label="Close setup"
              className="rounded-[7px] p-2 text-hf-muted hover:bg-hf-elevated hover:text-hf-text transition-colors"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        {/* Clean Essential Form */}
        <div className="space-y-6 px-6 py-6 sm:px-8">
          {/* Location */}
          <div>
            <label className="mb-2.5 block text-sm font-medium text-hf-text">
              Location
            </label>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {ENVIRONMENTS.map((item) => {
                const selected = environment === item.id;
                const imgBroken = Boolean(failedImages[item.id]);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setEnvironment(item.id)}
                    className={`group relative overflow-hidden rounded-[10px] border text-left transition-colors ${
                      selected
                        ? 'border-hf-primary bg-hf-elevated'
                        : 'border-hf-border bg-hf-workspace hover:border-hf-subtle'
                    }`}
                  >
                    <div className="relative h-24 w-full overflow-hidden bg-[#111820]">
                      {!imgBroken ? (
                        <img
                          src={item.imagePath}
                          alt={item.title}
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setFailedImages((prev) => ({ ...prev, [item.id]: true }))
                          }
                          className="h-full w-full object-cover opacity-80 transition-transform duration-300 group-hover:scale-105"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center bg-[#111820]">
                          {item.icon}
                        </div>
                      )}
                      <div className="absolute inset-0 bg-[#0D1117]/45" />
                      {selected && (
                        <span className="absolute top-2.5 right-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-hf-primary text-hf-on-accent">
                          <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                        </span>
                      )}
                      <div className="absolute bottom-2.5 left-3.5 flex items-center gap-2">
                        {item.icon}
                        <span className="font-display text-base font-semibold text-white">
                          {item.title}
                        </span>
                      </div>
                    </div>
                    <div className="px-3.5 py-2.5 text-sm text-hf-muted">
                      {item.caption}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Hull Shape */}
          <div>
            <label className="mb-2.5 block text-sm font-medium text-hf-text">
              Hull Shape
            </label>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
              {SHAPES.map((s) => {
                const selected = shape === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setShape(s.id)}
                    className={`flex flex-col items-center justify-center gap-2 rounded-[10px] border px-3 py-3.5 text-center transition-colors ${
                      selected
                        ? 'border-hf-primary bg-hf-elevated text-hf-text'
                        : 'border-hf-border bg-hf-workspace text-hf-muted hover:border-hf-subtle'
                    }`}
                  >
                    <ShapeGlyph shape={s.id} active={selected} isLight={isLight} />
                    <span className="text-sm font-medium">{s.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Crew, Days & Optional Name */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-hf-text">
                Crew Size
              </label>
              <input
                type="number"
                min={1}
                max={24}
                value={safeCrew}
                onChange={(e) =>
                  setCrewSize(Math.max(1, Math.min(24, Number(e.target.value) || 1)))
                }
                className="w-full rounded-[7px] border border-hf-border bg-hf-workspace px-3.5 py-2.5 font-mono text-base font-semibold text-hf-text focus:border-hf-primary focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-hf-text">
                Mission Days
              </label>
              <input
                type="number"
                min={7}
                max={1200}
                value={safeDays}
                onChange={(e) =>
                  setDurationDays(Math.max(7, Math.min(1200, Number(e.target.value) || 30)))
                }
                className="w-full rounded-[7px] border border-hf-border bg-hf-workspace px-3.5 py-2.5 font-mono text-base font-semibold text-hf-text focus:border-hf-primary focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-hf-text">
                Name (optional)
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Horizon-1"
                className="w-full rounded-[7px] border border-hf-border bg-hf-workspace px-3.5 py-2.5 text-sm text-hf-text placeholder:text-hf-subtle focus:border-hf-primary focus:outline-none"
              />
            </div>
          </div>

          {/* Starting Layout */}
          <div className="space-y-3">
            <label className="block text-sm font-medium text-hf-text">
              Starting Layout
            </label>
            <div className="grid grid-cols-3 gap-2 rounded-[10px] border border-hf-border bg-hf-workspace p-1">
              {[
                { id: 'template' as const, label: 'Starter Layout' },
                { id: 'auto' as const, label: 'Auto-Optimized' },
                { id: 'empty' as const, label: 'Empty Hull' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStartMethod(opt.id)}
                  className={`rounded-[7px] py-2 px-3 text-sm font-medium transition-colors whitespace-nowrap ${
                    startMethod === opt.id
                      ? 'bg-hf-primary text-hf-on-accent font-semibold'
                      : 'text-hf-muted hover:text-hf-text'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {startMethod === 'auto' && (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 pt-1">
                {[
                  { id: 'balanced' as const, label: 'Balanced' },
                  { id: 'space_efficiency' as const, label: 'Compact' },
                  { id: 'crew_comfort' as const, label: 'Quiet & Comfort' },
                  { id: 'safety_redundancy' as const, label: 'Redundant' },
                ].map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPriority(p.id)}
                    className={`rounded-[7px] border px-3 py-2 text-sm font-medium transition-colors ${
                      priority === p.id
                        ? 'border-hf-primary bg-hf-elevated text-hf-primary'
                        : 'border-hf-border bg-hf-workspace text-hf-muted hover:border-hf-subtle'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Clean Footer */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-hf-border bg-hf-workspace px-6 py-4 sm:px-8">
          <span className="font-mono text-sm text-hf-muted tabular-nums">
            ~{Math.round(totalEstimatedVol)} m³ enclosed volume
          </span>
          <div className="flex items-center gap-3">
            {!isBlockingSetup && (
              <button
                type="button"
                onClick={handleClose}
                className="rounded-[7px] border border-hf-border bg-hf-elevated px-4 py-2.5 text-sm font-medium text-hf-muted hover:text-hf-text transition-colors"
              >
                Cancel
              </button>
            )}
            <button
              type="button"
              onClick={handleCreate}
              className="flex items-center gap-2 rounded-[7px] bg-hf-primary px-6 py-2.5 text-sm font-semibold text-hf-on-accent hover:bg-hf-primary-hover transition-colors whitespace-nowrap"
            >
              <span>Create Habitat</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
