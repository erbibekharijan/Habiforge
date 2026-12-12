import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Volume2, VolumeX } from 'lucide-react';
import { soundEngine } from './audio/soundEngine';
import HabiForgeEditor from './components/HabiForgeEditor';
import { OrbitalViewport } from './components/OrbitalViewport';
import { SetupWizardModal } from './components/SetupWizardModal';
import { useHabitatStore } from './store/useHabitatStore';

type AppRoute = '/' | '/app';

export default function App() {
  const [route, setRoute] = useState<AppRoute>(() =>
    typeof window !== 'undefined' && window.location.pathname === '/app' ? '/app' : '/'
  );
  const [muted, setMuted] = useState<boolean>(() => soundEngine.isMuted());
  const [landingSetupOpen, setLandingSetupOpen] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [irisClosed, setIrisClosed] = useState(false);
  const theme = useHabitatStore((s) => s.theme);
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  const clearTimers = useCallback(() => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  }, []);

  useEffect(() => {
    const onPopState = () => {
      clearTimers();
      setLaunching(false);
      setIrisClosed(false);
      setLandingSetupOpen(false);
      setRoute(window.location.pathname === '/app' ? '/app' : '/');
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
      clearTimers();
      soundEngine.dispose();
    };
  }, [clearTimers]);

  const handleToggleSound = () => {
    const nextMuted = soundEngine.toggleMute();
    setMuted(nextMuted);
  };

  const handleLaunchClick = () => {
    if (launching || route === '/app') return;
    soundEngine.unlock();
    soundEngine.playTick(true);
    setLandingSetupOpen(true);
  };

  const handleSetupCreated = () => {
    if (launching) return;
    clearTimers();
    setLandingSetupOpen(false);
    soundEngine.unlock();
    soundEngine.playLaunchSwell();
    setLaunching(true);
    setIrisClosed(true);

    const switchTimer = window.setTimeout(() => {
      window.history.pushState({}, '', '/app');
      setRoute('/app');
      setLaunching(false);
      setIrisClosed(false);
    }, 680);

    timersRef.current.push(switchTimer);
  };

  const handleBackHome = () => {
    if (route === '/') return;
    clearTimers();
    soundEngine.unlock();
    soundEngine.playTick(true);
    setIrisClosed(true);

    const switchTimer = window.setTimeout(() => {
      window.history.pushState({}, '', '/');
      setRoute('/');
      setIrisClosed(false);
    }, 540);

    timersRef.current.push(switchTimer);
  };

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#04060A] text-[#F1F5F9]">
      {route === '/' ? (
        <>
          <OrbitalViewport launching={launching} />

          {/* Top-Left Brand Lockup */}
          <header className="pointer-events-none fixed top-0 left-0 z-30 px-5 py-5 sm:px-8 sm:py-7">
            <h1 className="font-display text-xl font-semibold tracking-tight text-slate-50 whitespace-nowrap sm:text-2xl">
              HabitForge
            </h1>
            <p className="font-mono-cad mt-0.5 text-[11px] tracking-wide text-slate-400 whitespace-nowrap">
              TeamTritonX.StarForge.26
            </p>
          </header>

          {/* Bottom-Left Borderless Sound Toggle */}
          <div className="fixed bottom-7 left-5 z-30 sm:left-8">
            <button
              type="button"
              onClick={handleToggleSound}
              aria-label={muted ? 'Unmute audio' : 'Mute audio'}
              className="flex h-10 cursor-pointer items-center gap-2 border-0 bg-transparent px-1 text-xs font-medium text-slate-300 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/40 whitespace-nowrap"
            >
              {muted ? (
                <>
                  <VolumeX className="h-4 w-4 text-slate-500" aria-hidden="true" />
                  <span>Sound Off</span>
                </>
              ) : (
                <>
                  <Volume2 className="h-4 w-4 text-sky-300" aria-hidden="true" />
                  <span>Sound On</span>
                </>
              )}
            </button>
          </div>

          {/* Bottom-Center Primary CTA (right-aligned on narrow mobile) */}
          <div className="pointer-events-none fixed inset-x-0 bottom-7 z-30 flex justify-end px-5 sm:justify-center sm:px-6">
            <button
              type="button"
              onClick={handleLaunchClick}
              className="pointer-events-auto flex h-11 cursor-pointer items-center gap-2 border border-white/80 bg-[#F1F5F9] px-6 text-xs font-semibold tracking-wide text-[#04060A] transition-all hover:bg-white active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white whitespace-nowrap"
            >
              <span>Launch HabitForge</span>
              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {landingSetupOpen && (
            <SetupWizardModal
              forceShow
              onCancelToHome={() => setLandingSetupOpen(false)}
              onCreated={handleSetupCreated}
            />
          )}
        </>
      ) : (
        <HabiForgeEditor onExitToHome={handleBackHome} />
      )}

      {/* Spatial Iris Aperture Transition Overlay */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-[70] bg-[#04060A]"
        style={{
          clipPath: irisClosed ? 'circle(150vmax at 50% 50%)' : 'circle(0vmax at 50% 50%)',
          transition: irisClosed
            ? 'clip-path 500ms cubic-bezier(0.16, 1, 0.3, 1)'
            : 'clip-path 520ms cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      />
    </main>
  );
}
