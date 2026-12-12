import React from 'react';
import { Sliders, X } from 'lucide-react';
import { useHabitatStore } from '@/src/store/useHabitatStore';
import { EnvironmentType } from '@/src/types/habitat';

export const SettingsModal: React.FC = () => {
  const {
    design,
    settingsModalOpen,
    setSettingsModalOpen,
    updateMission,
    updateRuleProfile,
  } = useHabitatStore();

  if (!settingsModalOpen) return null;

  const t = design.ruleProfile.thresholds;

  const updateThreshold = (key: keyof typeof t, value: number | boolean) => {
    updateRuleProfile({
      ...design.ruleProfile,
      thresholds: {
        ...t,
        [key]: value,
      },
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-hf-main/80 p-4">
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-[10px] border border-hf-border bg-hf-panel">
        <div className="flex items-center justify-between border-b border-hf-border px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-[7px] border border-hf-border bg-hf-elevated text-hf-primary">
              <Sliders className="h-4 w-4" />
            </div>
            <div>
              <h2 className="font-display text-lg font-semibold text-hf-text">
                Mission &amp; Layout Rules
              </h2>
              <p className="text-sm text-hf-muted">
                Adjust crew size, mission length, and safety thresholds.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSettingsModalOpen(false)}
            className="rounded-[7px] p-1.5 text-hf-muted hover:bg-hf-elevated hover:text-hf-text"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-5 overflow-y-auto p-6 text-sm">
          {/* Mission */}
          <div className="space-y-3">
            <h3 className="text-base font-semibold text-hf-text">Mission Setup</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-hf-muted">Location</label>
                <select
                  value={design.mission.environment}
                  onChange={(e) =>
                    updateMission({ environment: e.target.value as EnvironmentType })
                  }
                  className="w-full rounded-[7px] border border-hf-border bg-hf-workspace px-3 py-2 text-sm text-hf-text focus:border-hf-primary focus:outline-none"
                >
                  <option value="orbit">Orbit (Microgravity)</option>
                  <option value="moon">Moon Surface (1/6g)</option>
                  <option value="mars">Mars Surface (0.38g)</option>
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-hf-muted">Crew Size</label>
                <input
                  type="number"
                  min={1}
                  max={24}
                  value={design.mission.crewSize}
                  onChange={(e) =>
                    updateMission({ crewSize: Math.max(1, Number(e.target.value) || 1) })
                  }
                  className="w-full rounded-[7px] border border-hf-border bg-hf-workspace px-3 py-2 font-mono text-sm text-hf-text focus:border-hf-primary focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-hf-muted">Mission Days</label>
                <input
                  type="number"
                  min={7}
                  max={1200}
                  value={design.mission.durationDays}
                  onChange={(e) =>
                    updateMission({ durationDays: Math.max(7, Number(e.target.value) || 30) })
                  }
                  className="w-full rounded-[7px] border border-hf-border bg-hf-workspace px-3 py-2 font-mono text-sm text-hf-text focus:border-hf-primary focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Rule Thresholds */}
          <div className="space-y-3 border-t border-hf-border pt-4">
            <h3 className="text-base font-semibold text-hf-text">
              Engineering Thresholds
            </h3>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-hf-muted">Space / Crew (&lt;=30d) m³</label>
                <input
                  type="number"
                  value={t.minNhvPerCrewShortM3}
                  onChange={(e) =>
                    updateThreshold('minNhvPerCrewShortM3', Number(e.target.value) || 10)
                  }
                  className="w-full rounded-[7px] border border-hf-border bg-hf-workspace px-3 py-2 font-mono text-sm text-hf-text focus:border-hf-primary focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-hf-muted">Space / Crew (31–180d) m³</label>
                <input
                  type="number"
                  value={t.minNhvPerCrewMediumM3}
                  onChange={(e) =>
                    updateThreshold('minNhvPerCrewMediumM3', Number(e.target.value) || 14)
                  }
                  className="w-full rounded-[7px] border border-hf-border bg-hf-workspace px-3 py-2 font-mono text-sm text-hf-text focus:border-hf-primary focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-hf-muted">Space / Crew (&gt;180d) m³</label>
                <input
                  type="number"
                  value={t.minNhvPerCrewLongM3}
                  onChange={(e) =>
                    updateThreshold('minNhvPerCrewLongM3', Number(e.target.value) || 20)
                  }
                  className="w-full rounded-[7px] border border-hf-border bg-hf-workspace px-3 py-2 font-mono text-sm text-hf-text focus:border-hf-primary focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-hf-muted">Noise Distance (m)</label>
                <input
                  type="number"
                  step="0.2"
                  value={t.acousticSeparationMeters}
                  onChange={(e) =>
                    updateThreshold('acousticSeparationMeters', Number(e.target.value) || 2.0)
                  }
                  className="w-full rounded-[7px] border border-hf-border bg-hf-workspace px-3 py-2 font-mono text-sm text-hf-text focus:border-hf-primary focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-hf-muted">Doorway Clearance (m)</label>
                <input
                  type="number"
                  step="0.1"
                  value={t.minHatchClearanceMeters}
                  onChange={(e) =>
                    updateThreshold('minHatchClearanceMeters', Number(e.target.value) || 1.1)
                  }
                  className="w-full rounded-[7px] border border-hf-border bg-hf-workspace px-3 py-2 font-mono text-sm text-hf-text focus:border-hf-primary focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-hf-muted">Bunk Stack Height (m)</label>
                <input
                  type="number"
                  step="0.1"
                  value={t.berthStackMinHeightM}
                  onChange={(e) =>
                    updateThreshold('berthStackMinHeightM', Number(e.target.value) || 2.3)
                  }
                  className="w-full rounded-[7px] border border-hf-border bg-hf-workspace px-3 py-2 font-mono text-sm text-hf-text focus:border-hf-primary focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Optional Resource Assumptions */}
          <div className="space-y-3 border-t border-hf-border pt-4">
            <h3 className="text-base font-semibold text-hf-text">
              Optional Reserves (Leave blank if not tracked)
            </h3>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-hf-muted">Oxygen (kg)</label>
                <input
                  type="number"
                  value={design.mission.oxygenReserveKg ?? ''}
                  placeholder="Optional"
                  onChange={(e) =>
                    updateMission({
                      oxygenReserveKg: e.target.value === '' ? undefined : Number(e.target.value),
                    })
                  }
                  className="w-full rounded-[7px] border border-hf-border bg-hf-workspace px-3 py-2 font-mono text-sm text-hf-text placeholder:text-hf-subtle focus:border-hf-primary focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-hf-muted">Water (L)</label>
                <input
                  type="number"
                  value={design.mission.waterReserveLiters ?? ''}
                  placeholder="Optional"
                  onChange={(e) =>
                    updateMission({
                      waterReserveLiters:
                        e.target.value === '' ? undefined : Number(e.target.value),
                    })
                  }
                  className="w-full rounded-[7px] border border-hf-border bg-hf-workspace px-3 py-2 font-mono text-sm text-hf-text placeholder:text-hf-subtle focus:border-hf-primary focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-hf-muted">Battery (kWh)</label>
                <input
                  type="number"
                  value={design.mission.batteryReserveKwh ?? ''}
                  placeholder="Optional"
                  onChange={(e) =>
                    updateMission({
                      batteryReserveKwh:
                        e.target.value === '' ? undefined : Number(e.target.value),
                    })
                  }
                  className="w-full rounded-[7px] border border-hf-border bg-hf-workspace px-3 py-2 font-mono text-sm text-hf-text placeholder:text-hf-subtle focus:border-hf-primary focus:outline-none"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="flex justify-end border-t border-hf-border bg-hf-workspace px-6 py-4">
          <button
            type="button"
            onClick={() => setSettingsModalOpen(false)}
            className="rounded-[7px] bg-hf-primary px-5 py-2 text-sm font-semibold text-hf-on-accent hover:bg-hf-primary-hover transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
