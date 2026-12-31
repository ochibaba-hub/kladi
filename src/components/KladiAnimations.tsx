import { useEffect, useRef, useState } from 'react';

export type StylePulseState = 'listening' | 'thinking' | 'speaking' | 'your_look';

/**
 * Optional extensible cue payload so future garment keywords, weather,
 * and occasion visualisations can plug directly into StylePulsePlayer.
 */
export interface StylePulseVisualCue {
  keywords?: string[];
  weather?: string;
  occasion?: string;
}

interface TimeRange {
  start: number;
  end: number;
  stillFrame: number;
}

const STYLE_PULSE_RANGES: Record<StylePulseState, TimeRange> = {
  listening: { start: 0, end: 2.6, stillFrame: 1.1 },
  thinking: { start: 3.5, end: 5.6, stillFrame: 4.5 },
  speaking: { start: 6.5, end: 9.0, stillFrame: 7.7 },
  your_look: { start: 9.8, end: 13.9, stillFrame: 11.8 },
};

let weavingPulseCache: string | null = null;
let fabricScanCache: string | null = null;
let stylePulseCache: string | null = null;

function useLazySvg(
  getCached: () => string | null,
  loader: () => Promise<{ default: string }>,
  setCached: (val: string) => void
): string | null {
  const [svg, setSvg] = useState<string | null>(getCached);

  useEffect(() => {
    if (svg) return;
    let cancelled = false;
    loader()
      .then((mod) => {
        const markup = mod.default;
        setCached(markup);
        if (!cancelled) setSvg(markup);
      })
      .catch(() => {
        // Leave null so callers can keep fallback state without crashing
      });
    return () => {
      cancelled = true;
    };
  }, [svg, loader, setCached]);

  return svg;
}

/**
 * KLADI Weaving Pulse inline SMIL typing indicator.
 * Lazy-loaded from src/animations/weavingPulse.ts without modifying the original asset.
 */
export function WeavingPulse({
  size = 44,
  className = '',
  label = 'KLADI is styling your response',
}: {
  size?: number;
  className?: string;
  label?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const svgMarkup = useLazySvg(
    () => weavingPulseCache,
    () => import('../animations/weavingPulse'),
    (val) => {
      weavingPulseCache = val;
    }
  );

  useEffect(() => {
    const svg = containerRef.current?.querySelector('svg') as SVGSVGElement | null;
    if (!svg) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const syncVisibility = () => {
      try {
        if (prefersReduced || document.hidden) {
          svg.pauseAnimations?.();
          if (prefersReduced) svg.setCurrentTime?.(1.2);
        } else {
          svg.unpauseAnimations?.();
        }
      } catch {
        // Ignore browsers without SVG SMIL timeline methods
      }
    };

    syncVisibility();
    document.addEventListener('visibilitychange', syncVisibility);
    return () => {
      document.removeEventListener('visibilitychange', syncVisibility);
      try {
        svg.pauseAnimations?.();
      } catch {
        // ignore
      }
    };
  }, [svgMarkup]);

  return (
    <div
      ref={containerRef}
      role="status"
      aria-label={label}
      style={{ width: size, height: size }}
      className={`kladi-weaving-pulse-stage shrink-0 rounded-xl overflow-hidden bg-[#F6F1E7] ${className}`}
      dangerouslySetInnerHTML={svgMarkup ? { __html: svgMarkup } : undefined}
    />
  );
}

/**
 * KLADI Fabric Scan inline SMIL camera-scan animation.
 * Fixed demo detail cards/text inside src/animations/fabricScan.ts are hidden via
 * .kladi-fabric-scan-stage CSS so demo values are never shown as real scan results.
 */
export function FabricScanAnimation({
  active = true,
  className = '',
  label = 'Scanning outfit',
}: {
  active?: boolean;
  className?: string;
  label?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const svgMarkup = useLazySvg(
    () => fabricScanCache,
    () => import('../animations/fabricScan'),
    (val) => {
      fabricScanCache = val;
    }
  );

  useEffect(() => {
    const svg = containerRef.current?.querySelector('svg') as SVGSVGElement | null;
    if (!svg) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const syncPlayback = () => {
      try {
        if (!active || prefersReduced || document.hidden) {
          svg.pauseAnimations?.();
          if (prefersReduced) svg.setCurrentTime?.(1.1);
        } else {
          svg.unpauseAnimations?.();
        }
      } catch {
        // ignore
      }
    };

    syncPlayback();
    document.addEventListener('visibilitychange', syncPlayback);
    return () => {
      document.removeEventListener('visibilitychange', syncPlayback);
      try {
        svg.pauseAnimations?.();
      } catch {
        // ignore
      }
    };
  }, [svgMarkup, active]);

  return (
    <div
      ref={containerRef}
      role="status"
      aria-label={label}
      className={`kladi-fabric-scan-stage overflow-hidden rounded-xl bg-[#F6F1E7] ${className}`}
      dangerouslySetInnerHTML={svgMarkup ? { __html: svgMarkup } : undefined}
    />
  );
}

/**
 * KLADI Style Pulse inline SMIL voice-screen player.
 * Drives exact state loops via SVGSVGElement.setCurrentTime():
 * - Listening: 0.0–2.6s
 * - Thinking:  3.5–5.6s
 * - Speaking:  6.5–9.0s
 * - Your look: 9.8–13.9s
 *
 * Keeps a real accessible button aligned directly over the SVG's drawn back arrow
 * (center 42,42 inside 500x500 viewBox -> 8.4%, 8.4%) so it closes the voice screen.
 */
export function StylePulsePlayer({
  state,
  onBack,
  visualCue,
  className = '',
}: {
  state: StylePulseState;
  onBack: () => void;
  visualCue?: StylePulseVisualCue;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef<StylePulseState>(state);
  const cueRef = useRef<StylePulseVisualCue | undefined>(visualCue);
  const rafRef = useRef<number | null>(null);
  const simTimeRef = useRef<number>(STYLE_PULSE_RANGES[state].start);
  const lastFrameRef = useRef<number>(0);

  stateRef.current = state;
  cueRef.current = visualCue;

  const svgMarkup = useLazySvg(
    () => stylePulseCache,
    () => import('../animations/stylePulse'),
    (val) => {
      stylePulseCache = val;
    }
  );

  // Seek immediately when state changes so transitions snap cleanly into the target window
  useEffect(() => {
    const range = STYLE_PULSE_RANGES[state];
    simTimeRef.current = range.start;
    lastFrameRef.current = performance.now();
    const svg = containerRef.current?.querySelector('svg') as SVGSVGElement | null;
    if (!svg) return;
    try {
      svg.pauseAnimations?.();
      svg.setCurrentTime?.(
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
          ? range.stillFrame
          : range.start
      );
    } catch {
      // ignore
    }
  }, [state, svgMarkup]);

  // Loop the active state window via requestAnimationFrame + setCurrentTime()
  useEffect(() => {
    const svg = containerRef.current?.querySelector('svg') as SVGSVGElement | null;
    if (!svg) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    try {
      svg.pauseAnimations?.();
    } catch {
      // ignore
    }

    if (prefersReduced) {
      try {
        svg.setCurrentTime?.(STYLE_PULSE_RANGES[stateRef.current].stillFrame);
      } catch {
        // ignore
      }
      return;
    }

    const stopLoop = () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };

    const tick = (now: number) => {
      if (document.hidden) {
        rafRef.current = null;
        return;
      }
      const activeRange = STYLE_PULSE_RANGES[stateRef.current];
      const dt = Math.min(0.1, Math.max(0, (now - lastFrameRef.current) / 1000));
      lastFrameRef.current = now;

      let nextTime = simTimeRef.current + dt;
      if (nextTime < activeRange.start || nextTime > activeRange.end) {
        nextTime = activeRange.start;
      }
      simTimeRef.current = nextTime;

      try {
        svg.setCurrentTime?.(nextTime);
      } catch {
        // ignore
      }

      rafRef.current = window.requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (document.hidden || rafRef.current !== null) return;
      lastFrameRef.current = performance.now();
      rafRef.current = window.requestAnimationFrame(tick);
    };

    const onVisibility = () => {
      if (document.hidden) stopLoop();
      else startLoop();
    };

    startLoop();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stopLoop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [svgMarkup]);

  const cueSummary = cueRef.current?.occasion || cueRef.current?.weather || '';

  return (
    <div
      className={`relative aspect-square w-full max-w-[360px] rounded-3xl overflow-hidden shadow-2xl border border-[#E6CFA7]/25 bg-[#2B3830] ${className}`}
      data-pulse-state={state}
      data-pulse-cue={cueSummary || undefined}
    >
      <div
        ref={containerRef}
        className="kladi-style-pulse-stage w-full h-full"
        aria-label={`Voice stylist state: ${state.replace('_', ' ')}`}
        dangerouslySetInnerHTML={svgMarkup ? { __html: svgMarkup } : undefined}
      />

      {/* Real interactive hitbox positioned directly over Style Pulse's drawn back arrow (42,42 in 500x500) */}
      <button
        type="button"
        onClick={onBack}
        aria-label="Close voice stylist"
        title="Back to chat"
        style={{ left: '8.4%', top: '8.4%' }}
        className="absolute -translate-x-1/2 -translate-y-1/2 w-[11%] h-[11%] min-w-[40px] min-h-[40px] rounded-full bg-transparent hover:bg-[#E6CFA7]/12 active:bg-[#E6CFA7]/22 focus-visible:outline-2 focus-visible:outline-[#E6CFA7] focus-visible:outline-offset-2 transition-colors cursor-pointer z-10"
      />
    </div>
  );
}
