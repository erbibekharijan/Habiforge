import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowUpRight, Volume2, VolumeX } from 'lucide-react';
import { soundEngine } from './audio/soundEngine';
import { OrbitalViewport } from './components/OrbitalViewport';

type AppRoute = '/' | '/app';

export default function App() {
  const [route, setRoute] = useState<AppRoute>(() =>
    typeof window !== 'undefined' && window.location.pathname === '/app' ? '/app' : '/'
  );
  const [muted, setMuted] = useState<boolean>(() => soundEngine.isMuted());
  const [launching, setLaunching] = useState(false);
  const [irisClosed, setIrisClosed] = useState(false);
  const timersRef = useRef<number[]>([]);

  const clearTimers = useCallback(() => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  }, []);

  useEffect(() => {
    const onPopState = () => {
      clearTimers();
      setLaunching(false);
      setIrisClosed(false);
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

  const handleLaunch = () => {
    if (launching || route === '/app') return;
    clearTimers();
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
              TeamTitanX.StarForge.26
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
              onClick={handleLaunch}
              className="pointer-events-auto flex h-11 cursor-pointer items-center gap-2 border border-white/80 bg-[#F1F5F9] px-6 text-xs font-semibold tracking-wide text-[#04060A] transition-all hover:bg-white active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white whitespace-nowrap"
            >
              <span>Launch HabitForge</span>
              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </>
      ) : (
        <section className="relative flex h-screen w-screen flex-col items-center justify-center overflow-hidden bg-[#04060A] px-6 text-center">
          {/* Subtle Hairline Geometric Reticle Rings */}
          <div
            className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-20"
            aria-hidden="true"
          >
            <div className="h-[420px] w-[420px] rounded-full border border-slate-500/40" />
            <div className="absolute h-[640px] w-[640px] rounded-full border border-slate-600/30" />
            <div className="absolute h-px w-full bg-slate-700/35" />
            <div className="absolute h-full w-px bg-slate-700/35" />
          </div>

          <div className="relative z-10 flex max-w-md flex-col items-center">
            <p className="font-mono-cad text-xs tracking-wide text-slate-400">
              HabitForge · TeamTitanX.StarForge.26
            </p>
            <h1 className="font-display mt-3 text-4xl font-semibold tracking-tight text-slate-50 sm:text-5xl">
              Coming Soon
            </h1>
            <p className="mt-4 text-sm leading-relaxed text-slate-400">
              The HabitForge orbital habitat workspace is currently in final assembly.
            </p>
            <button
              type="button"
              onClick={handleBackHome}
              className="mt-8 flex h-11 cursor-pointer items-center gap-2 border border-white/25 bg-[#080C14] px-6 text-xs font-semibold tracking-wide text-slate-100 transition-colors hover:border-white/50 hover:bg-[#0D1320] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/50 whitespace-nowrap"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Back to Home</span>
            </button>
          </div>
        </section>
      )}

      {/* Spatial Iris Aperture Transition Overlay */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-50 bg-[#04060A]"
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
