import React, { useMemo, useState } from 'react';
import { Check, Sparkles, Sliders, X } from 'lucide-react';
import { BASELINE_RULE_PROFILE, ENVIRONMENT_PRESETS } from '../../data/rules';
import { generateLayoutCandidates } from '../../engine/layoutGenerator';
import { useHabitatStore } from '../../store/useHabitatStore';
import {
  CustomThresholdOverrides,
  DesignPriority,
  HabitatShape,
  MissionEnvironment,
} from '../../types/habitat';

export const SetupWizardModal: React.FC = () => {
  const open = useHabitatStore((s) => s.setupWizardOpen);
  const hasConfiguredMission = useHabitatStore((s) => s.hasConfiguredMission);
  const setOpen = useHabitatStore((s) => s.setSetupWizardOpen);
  const createMission = useHabitatStore((s) => s.createMission);

  const [env, setEnv] = useState<MissionEnvironment>('orbit');
  const [shape, setShape] = useState<HabitatShape>('modular');
  const [crewSize, setCrewSize] = useState(4);
  const [durationDays, setDurationDays] = useState(90);

  if (!open) return null;

  const shapes: Array<{ id: HabitatShape; label: string; desc: string }> = [
    { id: 'modular', label: 'Modular Twin', desc: 'Connected multi-hull core + ops' },
    { id: 'cylindrical', label: 'Cylindrical', desc: 'Classic pressure barrel hull' },
    { id: 'rectangular', label: 'Rectangular', desc: 'Wide flat deck layout' },
    { id: 'square', label: 'Square', desc: 'Compact surface outpost' },
    { id: 'spherical', label: 'Spherical', desc: 'Curved inflatable dome' },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#07090D]/85 p-4">
      <div className="w-full max-w-2xl border border-zinc-800 bg-[#12141B] p-6 shadow-2xl">
        <div className="flex items-start justify-between">
          <div>
            <p className="font-mono text-[11px] text-amber-400">HabiForge Mission Setup</p>
            <h2 className="font-display mt-1 text-2xl font-semibold text-zinc-50">
              Configure Your Space Habitat
            </h2>
            <p className="mt-1 text-xs text-zinc-400">
              Select target gravity environment, structural pressure hull, and crew parameters.
            </p>
          </div>
          {hasConfiguredMission && (
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="border border-zinc-800 bg-[#0E1015] p-1.5 text-zinc-400 hover:text-zinc-100 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Environment Cards */}
        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
          {(['orbit', 'moon', 'mars'] as const).map((id) => {
            const preset = ENVIRONMENT_PRESETS[id];
            const active = env === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setEnv(id);
                  setCrewSize(preset.defaultCrew);
                  setDurationDays(preset.defaultDurationDays);
                }}
                className={`cursor-pointer border p-3.5 text-left transition-colors ${
                  active
                    ? 'border-amber-500 bg-amber-500/10'
                    : 'border-zinc-800 bg-[#0E1015] hover:border-zinc-700'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-display text-sm font-semibold text-zinc-100">
                    {preset.title}
                  </span>
                  {active && <Check className="h-4 w-4 text-amber-400" />}
                </div>
                <p className="mt-1 font-mono text-[11px] text-sky-300">{preset.badge}</p>
                <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-400">{preset.summary}</p>
              </button>
            );
          })}
        </div>

        {/* Hull Shape Picker */}
        <div className="mt-5">
          <p className="mb-2 text-xs font-medium text-zinc-300">Pressure Hull Geometry</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {shapes.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setShape(s.id)}
                className={`cursor-pointer border px-2.5 py-2 text-left transition-colors ${
                  shape === s.id
                    ? 'border-amber-500 bg-amber-500/15 text-amber-200'
                    : 'border-zinc-800 bg-[#0E1015] text-zinc-300 hover:border-zinc-700'
                }`}
              >
                <p className="text-xs font-medium">{s.label}</p>
                <p className="mt-0.5 text-[10px] text-zinc-500">{s.desc}</p>
              </button>
            ))}
          </div>
        </div>

        {/* Crew & Duration Sliders */}
        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="border border-zinc-800 bg-[#0E1015] p-3.5">
            <div className="flex justify-between text-xs">
              <span className="text-zinc-300">Crew Size</span>
              <span className="font-mono font-semibold text-amber-300">{crewSize} crew</span>
            </div>
            <input
              type="range"
              min={1}
              max={16}
              value={crewSize}
              onChange={(e) => setCrewSize(Number(e.target.value))}
              className="mt-2.5 w-full accent-amber-500 cursor-pointer"
            />
          </div>
          <div className="border border-zinc-800 bg-[#0E1015] p-3.5">
            <div className="flex justify-between text-xs">
              <span className="text-zinc-300">Mission Duration</span>
              <span className="font-mono font-semibold text-amber-300">{durationDays} days</span>
            </div>
            <input
              type="range"
              min={7}
              max={1000}
              step={1}
              value={durationDays}
              onChange={(e) => setDurationDays(Number(e.target.value))}
              className="mt-2.5 w-full accent-amber-500 cursor-pointer"
            />
          </div>
        </div>

        {/* Actions */}
        <div className="mt-6 flex flex-wrap items-center justify-end gap-3 border-t border-zinc-800 pt-4">
          <button
            type="button"
            onClick={() => createMission(env, shape, crewSize, durationDays, { empty: true })}
            className="cursor-pointer border border-zinc-700 bg-[#0E1015] px-4 py-2 text-xs font-medium text-zinc-200 hover:border-zinc-500"
          >
            Start Empty Shell
          </button>
          <button
            type="button"
            onClick={() => createMission(env, shape, crewSize, durationDays, { empty: false })}
            className="cursor-pointer border border-amber-400 bg-amber-500 px-5 py-2 text-xs font-semibold text-zinc-950 hover:bg-amber-400"
          >
            Start with Starter Layout
          </button>
        </div>
      </div>
    </div>
  );
};

export const SettingsModal: React.FC = () => {
  const open = useHabitatStore((s) => s.settingsOpen);
  const setOpen = useHabitatStore((s) => s.setSettingsOpen);
  const design = useHabitatStore((s) => s.design);
  const updateMission = useHabitatStore((s) => s.updateMission);
  const applyRuleThresholds = useHabitatStore((s) => s.applyRuleThresholds);

  const [crew, setCrew] = useState(design.mission.crewSize);
  const [days, setDays] = useState(design.mission.durationDays);
  const [o2Kg, setO2Kg] = useState(design.mission.oxygenReserveKg ?? '');
  const [h2oL, setH2oL] = useState(design.mission.waterReserveLiters ?? '');
  const [pwrKw, setPwrKw] = useState(design.mission.powerGenerationKw ?? '');
  const [batKwh, setBatKwh] = useState(design.mission.batteryReserveKwh ?? '');

  const baseT = BASELINE_RULE_PROFILE.thresholds;
  const curT = design.mission.customThresholds ?? {};
  const [acousticM, setAcousticM] = useState(curT.acousticSeparationMeters ?? baseT.acousticSeparationMeters);
  const [hygieneM, setHygieneM] = useState(curT.hygieneFoodMinMeters ?? baseT.hygieneFoodMinMeters);
  const [hatchM, setHatchM] = useState(curT.minHatchClearanceMeters ?? baseT.minHatchClearanceMeters);

  if (!open) return null;

  const handleSave = () => {
    updateMission({
      crewSize: Math.max(1, Math.min(16, Number(crew) || 4)),
      durationDays: Math.max(1, Number(days) || 90),
      oxygenReserveKg: o2Kg === '' ? undefined : Number(o2Kg),
      waterReserveLiters: h2oL === '' ? undefined : Number(h2oL),
      powerGenerationKw: pwrKw === '' ? undefined : Number(pwrKw),
      batteryReserveKwh: batKwh === '' ? undefined : Number(batKwh),
    });
    const overrides: CustomThresholdOverrides = {
      acousticSeparationMeters: Number(acousticM),
      hygieneFoodMinMeters: Number(hygieneM),
      minHatchClearanceMeters: Number(hatchM),
    };
    applyRuleThresholds(overrides);
    setOpen(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#07090D]/80 p-4">
      <div className="w-full max-w-lg border border-zinc-800 bg-[#161922] p-5 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
          <div className="flex items-center gap-2">
            <Sliders className="h-4 w-4 text-amber-400" />
            <h2 className="font-display text-base font-semibold text-zinc-100">
              Mission & Layout Rules
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="text-zinc-400 hover:text-zinc-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-zinc-400">Crew Size</label>
              <input
                type="number"
                min={1}
                max={16}
                value={crew}
                onChange={(e) => setCrew(Number(e.target.value))}
                className="w-full border border-zinc-700 bg-[#0E1015] px-2.5 py-1.5 font-mono text-zinc-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-zinc-400">Duration (days)</label>
              <input
                type="number"
                min={1}
                max={2000}
                value={days}
                onChange={(e) => setDays(Number(e.target.value))}
                className="w-full border border-zinc-700 bg-[#0E1015] px-2.5 py-1.5 font-mono text-zinc-100"
              />
            </div>
          </div>

          <p className="text-[11px] font-semibold text-zinc-300">Consumable Reserves (Leave blank to mark unconfigured)</p>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-zinc-400">O2 Reserve (kg)</label>
              <input
                type="number"
                value={o2Kg}
                placeholder="Not configured"
                onChange={(e) => setO2Kg(e.target.value)}
                className="w-full border border-zinc-700 bg-[#0E1015] px-2.5 py-1.5 font-mono text-zinc-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-zinc-400">Water Reserve (L)</label>
              <input
                type="number"
                value={h2oL}
                placeholder="Not configured"
                onChange={(e) => setH2oL(e.target.value)}
                className="w-full border border-zinc-700 bg-[#0E1015] px-2.5 py-1.5 font-mono text-zinc-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-zinc-400">Power Gen (kW)</label>
              <input
                type="number"
                step="0.5"
                value={pwrKw}
                placeholder="Not configured"
                onChange={(e) => setPwrKw(e.target.value)}
                className="w-full border border-zinc-700 bg-[#0E1015] px-2.5 py-1.5 font-mono text-zinc-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-zinc-400">Battery Reserve (kWh)</label>
              <input
                type="number"
                value={batKwh}
                placeholder="Not configured"
                onChange={(e) => setBatKwh(e.target.value)}
                className="w-full border border-zinc-700 bg-[#0E1015] px-2.5 py-1.5 font-mono text-zinc-100"
              />
            </div>
          </div>

          <p className="text-[11px] font-semibold text-zinc-300">Engineering Thresholds (habiforge-sw4-v1)</p>
          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="mb-1 block text-zinc-400">Acoustic (m)</label>
              <input
                type="number"
                step="0.1"
                value={acousticM}
                onChange={(e) => setAcousticM(Number(e.target.value))}
                className="w-full border border-zinc-700 bg-[#0E1015] px-2 py-1.5 font-mono text-zinc-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-zinc-400">Sanitary (m)</label>
              <input
                type="number"
                step="0.1"
                value={hygieneM}
                onChange={(e) => setHygieneM(Number(e.target.value))}
                className="w-full border border-zinc-700 bg-[#0E1015] px-2 py-1.5 font-mono text-zinc-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-zinc-400">Hatch Clear (m)</label>
              <input
                type="number"
                step="0.1"
                value={hatchM}
                onChange={(e) => setHatchM(Number(e.target.value))}
                className="w-full border border-zinc-700 bg-[#0E1015] px-2 py-1.5 font-mono text-zinc-100"
              />
            </div>
          </div>
        </div>

        <div className="mt-5 flex justify-end gap-2 border-t border-zinc-800 pt-4">
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="cursor-pointer border border-zinc-700 bg-[#0E1015] px-4 py-1.5 text-xs text-zinc-300"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="cursor-pointer bg-amber-500 px-4 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400"
          >
            Apply Rules
          </button>
        </div>
      </div>
    </div>
  );
};

export const AutoDesignModal: React.FC = () => {
  const open = useHabitatStore((s) => s.autoDesignOpen);
  const setOpen = useHabitatStore((s) => s.setAutoDesignOpen);
  const design = useHabitatStore((s) => s.design);
  const report = useHabitatStore((s) => s.report);
  const applyLayoutDesign = useHabitatStore((s) => s.applyLayoutDesign);

  const [priority, setPriority] = useState<DesignPriority>('balanced');

  const candidates = useMemo(() => {
    if (!open) return [];
    return generateLayoutCandidates(design, priority);
  }, [open, design, priority]);

  if (!open) return null;

  const priorities: Array<{ id: DesignPriority; title: string; desc: string }> = [
    { id: 'balanced', title: 'Balanced Mission', desc: 'Even trade-off across comfort, safety, and volume' },
    { id: 'crew_comfort', title: 'Crew Comfort', desc: 'Maximizes acoustic isolation and sleeping separation' },
    { id: 'safety_first', title: 'Safety & Egress', desc: 'Prioritizes storm shelter, airlock, and escape corridors' },
    { id: 'compact_efficiency', title: 'Compact Efficiency', desc: 'Dense utility grouping with clean central aisles' },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#07090D]/80 p-4">
      <div className="w-full max-w-2xl border border-zinc-800 bg-[#161922] p-5 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-amber-400" />
            <h2 className="font-display text-base font-semibold text-zinc-100">
              Deterministic Layout Optimizer
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="text-zinc-400 hover:text-zinc-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-3 text-xs text-zinc-400">
          Evaluates scored 0.25 m grid placements inside your active modules without collisions or blocked hatches. Applying saves a safety backup snapshot automatically.
        </p>

        <div className="mt-4 grid grid-cols-2 gap-2.5">
          {priorities.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPriority(p.id)}
              className={`cursor-pointer border p-3 text-left transition-colors ${
                priority === p.id
                  ? 'border-amber-500 bg-amber-500/12'
                  : 'border-zinc-800 bg-[#0E1015] hover:border-zinc-700'
              }`}
            >
              <p className="text-xs font-semibold text-zinc-100">{p.title}</p>
              <p className="mt-0.5 text-[11px] text-zinc-400">{p.desc}</p>
            </button>
          ))}
        </div>

        <div className="mt-4 space-y-2">
          <p className="text-xs font-medium text-zinc-300">
            Generated Candidates (Current Baseline: <span className="font-mono text-zinc-100">{report.overallScore}%</span>)
          </p>
          {candidates.map((c) => {
            const delta = c.report.overallScore - report.overallScore;
            return (
              <div
                key={c.id}
                className="flex items-center justify-between border border-zinc-800 bg-[#0E1015] px-3.5 py-2.5"
              >
                <div>
                  <p className="text-xs font-semibold text-zinc-100">{c.label}</p>
                  <p className="mt-0.5 font-mono text-[11px] text-zinc-400">
                    {c.design.zones.length} zones · {c.report.totalBerths} berths · {c.report.violations.length} issues
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-right font-mono">
                    <p className="text-sm font-bold text-emerald-400">{c.report.overallScore}%</p>
                    <p className={`text-[10px] ${delta >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {delta >= 0 ? `+${delta}` : delta}%
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      applyLayoutDesign(c.design, `Pre-Optimize Backup (${report.overallScore}%)`);
                      setOpen(false);
                    }}
                    className="cursor-pointer bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400"
                  >
                    Apply
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
