import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, ShoppingBag, Trash2, X } from 'lucide-react';
import { formatKes } from '../shared/validation';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { KLADI_EASE, KLADI_SPRINGS } from '../lib/motion';
import { KLADI_LOGO_URL } from './Layout';

export type GlassTier = 'light' | 'medium' | 'deep' | 'rail' | 'dark-deep' | 'wheat';
export type GlassDepth = 'rest' | 'lifted' | 'expanded';
export type GlassTone = 'light' | 'wheat' | 'feldgrau';

const TIER_CLASS: Record<GlassTier, string> = {
  light: 'kladi-glass-light kladi-refract',
  medium: 'kladi-glass-medium kladi-refract',
  deep: 'kladi-glass-deep kladi-refract',
  rail: 'kladi-glass-rail',
  'dark-deep': 'kladi-glass-dark-deep kladi-refract',
  wheat: 'kladi-glass-wheat kladi-refract',
};

const GLASS_SELECTOR =
  '.kladi-glass-light, .kladi-glass-medium, .kladi-glass-deep, .kladi-glass-rail, .kladi-glass-dark-deep, .kladi-glass-wheat';

// Spherical convex edge-lens displacement map (neutral rgb(128,128,128) center keeps text sharp;
// red/green ramps along the outer perimeter bend background light around the curved rim).
const LENS_MAP_URI =
  'data:image/svg+xml,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" preserveAspectRatio="none">
      <defs>
        <linearGradient id="rx" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stop-color="rgb(255,128,128)"/>
          <stop offset="18%" stop-color="rgb(128,128,128)"/>
          <stop offset="82%" stop-color="rgb(128,128,128)"/>
          <stop offset="100%" stop-color="rgb(0,128,128)"/>
        </linearGradient>
        <linearGradient id="gy" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="rgb(128,255,128)"/>
          <stop offset="18%" stop-color="rgb(128,128,128)"/>
          <stop offset="82%" stop-color="rgb(128,128,128)"/>
          <stop offset="100%" stop-color="rgb(128,0,128)"/>
        </linearGradient>
        <radialGradient id="centerMask" cx="50%" cy="50%" r="54%">
          <stop offset="0%" stop-color="rgb(128,128,128)" stop-opacity="0.96"/>
          <stop offset="72%" stop-color="rgb(128,128,128)" stop-opacity="0.82"/>
          <stop offset="100%" stop-color="rgb(128,128,128)" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="200" height="200" fill="url(#rx)"/>
      <rect width="200" height="200" fill="url(#gy)" style="mix-blend-mode:overlay"/>
      <rect x="8" y="8" width="184" height="184" rx="28" fill="url(#centerMask)"/>
    </svg>`
  );

/**
 * Mounts once at the app root to supply:
 *  - Inline SVG rim-refraction filters (#kladi-refract-soft, #kladi-refract-lens)
 *  - rAF-throttled specular light reflection & radial touch-illumination tracking
 */
export function LiquidGlassOptics() {
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let rafId = 0;
    let activePressEl: HTMLElement | null = null;
    let pendingEvent: PointerEvent | null = null;

    const applyPointerLight = () => {
      rafId = 0;
      const e = pendingEvent;
      if (!e) return;
      const target = (e.target as HTMLElement | null)?.closest?.(GLASS_SELECTOR) as HTMLElement | null;
      if (!target) return;
      const rect = target.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const px = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
      const py = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
      const dx = e.clientX - (rect.left + rect.width / 2);
      const dy = e.clientY - (rect.top + rect.height / 2);
      const angle = Math.round((Math.atan2(dy, dx) * 180) / Math.PI + 90);
      target.style.setProperty('--pointer-x', `${px.toFixed(1)}%`);
      target.style.setProperty('--pointer-y', `${py.toFixed(1)}%`);
      target.style.setProperty('--glass-angle', `${angle}deg`);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (reducedMotion) return;
      pendingEvent = e;
      if (!rafId) rafId = window.requestAnimationFrame(applyPointerLight);
    };

    const onPointerDown = (e: PointerEvent) => {
      const target = (e.target as HTMLElement | null)?.closest?.(GLASS_SELECTOR) as HTMLElement | null;
      if (!target) return;
      const rect = target.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const px = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
        const py = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
        target.style.setProperty('--press-x', `${px.toFixed(1)}%`);
        target.style.setProperty('--press-y', `${py.toFixed(1)}%`);
      }
      target.dataset.glassPressed = 'true';
      activePressEl = target;
    };

    const clearPress = () => {
      if (activePressEl) {
        delete activePressEl.dataset.glassPressed;
        activePressEl = null;
      }
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointerup', clearPress, { passive: true });
    window.addEventListener('pointercancel', clearPress, { passive: true });

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', clearPress);
      window.removeEventListener('pointercancel', clearPress);
    };
  }, []);

  return (
    <svg
      aria-hidden="true"
      focusable="false"
      className="fixed w-0 h-0 overflow-hidden pointer-events-none"
      style={{ position: 'fixed', width: 0, height: 0, overflow: 'hidden' }}
    >
      <defs>
        <filter id="kladi-refract-soft" x="-5%" y="-5%" width="110%" height="110%" colorInterpolationFilters="sRGB">
          <feImage href={LENS_MAP_URI} result="lensMap" preserveAspectRatio="none" />
          <feDisplacementMap
            in="SourceGraphic"
            in2="lensMap"
            scale="12"
            xChannelSelector="R"
            yChannelSelector="G"
            result="displaced"
          />
          <feGaussianBlur in="displaced" stdDeviation="0.22" />
        </filter>

        <filter id="kladi-refract-lens" x="-8%" y="-8%" width="116%" height="116%" colorInterpolationFilters="sRGB">
          <feImage href={LENS_MAP_URI} result="lensMap" preserveAspectRatio="none" />
          <feDisplacementMap
            in="SourceGraphic"
            in2="lensMap"
            scale="22"
            xChannelSelector="R"
            yChannelSelector="G"
            result="displaced"
          />
          <feTurbulence type="fractalNoise" baseFrequency="0.012" numOctaves="1" seed="3" result="microNoise" />
          <feDisplacementMap in="displaced" in2="microNoise" scale="1.15" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </defs>
    </svg>
  );
}

export function GlassSurface({
  tier = 'medium',
  depth = 'rest',
  tone,
  className = '',
  children,
}: {
  tier?: GlassTier;
  depth?: GlassDepth;
  tone?: GlassTone;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      data-glass-depth={depth}
      data-glass-tone={tone}
      className={`${TIER_CLASS[tier]} ${className}`}
    >
      {children}
    </div>
  );
}

// Single-active coordinator so opening one morphing menu automatically closes any other.
let activeMorphMenuId: string | null = null;
const morphMenuListeners = new Set<(id: string | null) => void>();

function setActiveMorphMenu(id: string | null) {
  activeMorphMenuId = id;
  morphMenuListeners.forEach((listener) => listener(activeMorphMenuId));
}

interface PortalPlacement {
  top: number;
  left: number;
  originX: string;
  originY: string;
  maxWidth: number;
  maxHeight: number;
}

/**
 * Non-disruptive floating Liquid Glass morphing menu.
 * - Trigger remains permanently mounted in flow at its exact position and size.
 * - Expanded panel renders inside a position: fixed portal on document.body,
 *   clamped within viewport bounds so neighbouring icons never move or clip.
 * - Only one morphing menu can stay open at a time across the app.
 */
export function MorphingGlassPopover({
  open,
  onOpenChange,
  layoutId,
  trigger,
  triggerAriaLabel,
  triggerClassName = '',
  popoverClassName = '',
  align = 'left',
  tier = 'deep',
  tone,
  title,
  children,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  layoutId: string;
  trigger: React.ReactNode;
  triggerAriaLabel: string;
  triggerClassName?: string;
  popoverClassName?: string;
  align?: 'left' | 'right';
  tier?: GlassTier;
  tone?: GlassTone;
  title?: string;
  children: React.ReactNode;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [placement, setPlacement] = useState<PortalPlacement | null>(null);

  const computePlacement = useCallback(() => {
    const btn = triggerRef.current;
    if (!btn || typeof window === 'undefined') return;
    const rect = btn.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const pad = 12;
    const gap = 8;

    const popEl = popoverRef.current;
    const popW = popEl ? Math.min(popEl.offsetWidth || 280, vw - pad * 2) : Math.min(280, vw - pad * 2);
    const popH = popEl ? popEl.offsetHeight || 220 : 220;

    let left = align === 'right' ? rect.right - popW : rect.left;
    if (left + popW > vw - pad) left = vw - pad - popW;
    if (left < pad) left = pad;

    const spaceBelow = vh - rect.bottom - gap - pad;
    const spaceAbove = rect.top - gap - pad;
    const openUp = spaceBelow < Math.min(popH, 240) && spaceAbove > spaceBelow;

    let top = openUp ? Math.max(pad, rect.top - gap - popH) : rect.bottom + gap;
    if (!openUp && top + popH > vh - pad) {
      top = Math.max(pad, vh - pad - popH);
    }

    const triggerCenterX = rect.left + rect.width / 2;
    const originX = `${Math.max(8, Math.min(popW - 8, triggerCenterX - left))}px`;
    const originY = openUp ? 'bottom' : 'top';

    setPlacement({
      top: Math.round(top),
      left: Math.round(left),
      originX,
      originY,
      maxWidth: Math.max(160, vw - pad * 2),
      maxHeight: Math.max(180, openUp ? spaceAbove : Math.max(spaceBelow, vh - pad * 2 - 48)),
    });
  }, [align]);

  // Register with single-active coordinator
  useEffect(() => {
    const listener = (currentId: string | null) => {
      if (open && currentId !== layoutId) {
        onOpenChange(false);
      }
    };
    morphMenuListeners.add(listener);
    return () => {
      morphMenuListeners.delete(listener);
      if (activeMorphMenuId === layoutId) {
        activeMorphMenuId = null;
      }
    };
  }, [open, layoutId, onOpenChange]);

  useEffect(() => {
    if (open) {
      setActiveMorphMenu(layoutId);
    } else if (activeMorphMenuId === layoutId) {
      setActiveMorphMenu(null);
    }
  }, [open, layoutId]);

  useLayoutEffect(() => {
    if (!open) return;
    computePlacement();
    const raf = window.requestAnimationFrame(computePlacement);
    return () => window.cancelAnimationFrame(raf);
  }, [open, computePlacement]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onOpenChange(false);
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
      onOpenChange(false);
    };
    const onReposition = () => computePlacement();

    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('resize', onReposition);
    window.addEventListener('scroll', onReposition, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('resize', onReposition);
      window.removeEventListener('scroll', onReposition, true);
    };
  }, [open, onOpenChange, computePlacement]);

  const canPortal = typeof document !== 'undefined';

  return (
    <>
      <motion.button
        ref={triggerRef}
        type="button"
        whileTap={{ scale: 0.95 }}
        transition={KLADI_SPRINGS.snappy}
        aria-label={triggerAriaLabel}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => onOpenChange(!open)}
        data-glass-tone={tone}
        className={`${TIER_CLASS.light} shrink-0 cursor-pointer ${triggerClassName}`}
      >
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          {trigger}
        </span>
      </motion.button>

      {canPortal &&
        createPortal(
          <AnimatePresence>
            {open && (
              <motion.div
                ref={popoverRef}
                role="dialog"
                aria-label={title || triggerAriaLabel}
                data-glass-depth="expanded"
                data-glass-tone={tone}
                initial={{
                  opacity: 0,
                  scale: 0.86,
                  y: placement?.originY === 'bottom' ? 6 : -6,
                }}
                animate={{
                  opacity: 1,
                  scale: 1,
                  y: 0,
                }}
                exit={{
                  opacity: 0,
                  scale: 0.9,
                  y: placement?.originY === 'bottom' ? 4 : -4,
                }}
                transition={KLADI_SPRINGS.snappy}
                style={{
                  position: 'fixed',
                  top: placement ? `${placement.top}px` : '-9999px',
                  left: placement ? `${placement.left}px` : '-9999px',
                  maxWidth: placement ? `${placement.maxWidth}px` : 'calc(100vw - 24px)',
                  maxHeight: placement ? `${placement.maxHeight}px` : 'calc(100vh - 48px)',
                  transformOrigin: placement ? `${placement.originX} ${placement.originY}` : 'top right',
                  zIndex: 90,
                }}
                className={`rounded-2xl overflow-y-auto kladi-scroll ${TIER_CLASS[tier]} ${popoverClassName}`}
              >
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.16, ease: KLADI_EASE }}
                >
                  {children}
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  );
}

export interface GlassTabItem<T extends string> {
  id: T;
  label: string;
  shortLabel?: string;
  icon?: React.ComponentType<{ className?: string }>;
  count?: number;
}

export function GlassTabBar<T extends string>({
  items,
  activeId,
  onChange,
  layoutGroupId,
  variant = 'light',
  className = '',
  ariaLabel,
}: {
  items: ReadonlyArray<GlassTabItem<T>>;
  activeId: T;
  onChange: (id: T) => void;
  layoutGroupId: string;
  variant?: 'light' | 'dark';
  className?: string;
  ariaLabel?: string;
}) {
  const isDark = variant === 'dark';
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`inline-flex items-center gap-0.5 p-1 rounded-xl ${
        isDark ? 'bg-[#1F2923]/55 border border-[#E6CFA7]/20' : 'kladi-glass-light'
      } ${className}`}
    >
      {items.map((item) => {
        const Icon = item.icon;
        const active = activeId === item.id;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.id)}
            className={`relative px-3 py-1.5 rounded-lg text-[11.5px] font-medium whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              active
                ? isDark
                  ? 'text-[#222B26]'
                  : 'text-[#F7F5EF]'
                : isDark
                ? 'text-[#F7F5EF]/75 hover:text-[#F7F5EF]'
                : 'text-[#4A534E] hover:text-[#222B26]'
            }`}
          >
            {active && (
              <motion.span
                layoutId={layoutGroupId}
                transition={KLADI_SPRINGS.tab}
                className={`absolute inset-0 rounded-lg ${
                  isDark ? 'bg-[#E6CFA7] shadow-sm' : 'bg-[#3A4B41] shadow-sm'
                }`}
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              {Icon && <Icon className="w-3.5 h-3.5 shrink-0" />}
              <span className={item.shortLabel ? 'hidden sm:inline' : ''}>{item.label}</span>
              {item.shortLabel && <span className="sm:hidden">{item.shortLabel}</span>}
              {typeof item.count === 'number' && (
                <span className="tabular-nums opacity-80 text-[10.5px]">({item.count})</span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function GlassDrawer({
  open,
  onClose,
  title,
  subtitle,
  side = 'right',
  widthClass = 'w-full max-w-[420px]',
  children,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  side?: 'left' | 'right';
  widthClass?: string;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const offsetX = side === 'right' ? '100%' : '-100%';

  return (
    <AnimatePresence>
      {open && (
        <div
          className={`fixed inset-0 z-50 flex ${side === 'right' ? 'justify-end' : 'justify-start'}`}
          role="dialog"
          aria-modal="true"
          aria-label={title || 'Drawer'}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22, ease: KLADI_EASE }}
            onClick={onClose}
            className="absolute inset-0 bg-[#1B241F]/35 backdrop-blur-[4px]"
          />
          <motion.div
            initial={{ x: offsetX }}
            animate={{ x: 0 }}
            exit={{ x: offsetX }}
            transition={KLADI_SPRINGS.sheet}
            data-glass-depth="expanded"
            className={`relative z-10 h-full ${widthClass} kladi-glass-deep kladi-refract flex flex-col overflow-hidden ${
              side === 'right' ? 'rounded-l-2xl' : 'rounded-r-2xl'
            }`}
          >
            {title && (
              <div className="px-5 py-4 border-b border-[#DDD8CB]/70 flex items-center justify-between gap-3 shrink-0">
                <div className="min-w-0">
                  <h2 className="font-display text-2xl text-[#3A4B41] leading-tight truncate">{title}</h2>
                  {subtitle && <p className="text-[11.5px] text-[#5C655F] mt-0.5">{subtitle}</p>}
                </div>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.92 }}
                  onClick={onClose}
                  aria-label="Close panel"
                  className="w-8 h-8 rounded-full kladi-glass-light flex items-center justify-center text-[#3A4B41] hover:bg-white cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </motion.button>
              </div>
            )}
            <div className="flex-1 min-h-0 overflow-y-auto kladi-scroll">{children}</div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

export function GlassModal({
  open,
  onClose,
  title,
  maxWidthClass = 'max-w-lg',
  children,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  maxWidthClass?: string;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={title || 'Modal'}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            className="absolute inset-0 bg-[#1B241F]/40 backdrop-blur-[6px]"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 6 }}
            transition={KLADI_SPRINGS.gentle}
            data-glass-depth="expanded"
            className={`relative z-10 w-full ${maxWidthClass} kladi-glass-deep kladi-refract rounded-2xl overflow-hidden`}
          >
            {title && (
              <div className="px-5 py-4 border-b border-[#DDD8CB]/70 flex items-center justify-between">
                <h2 className="font-display text-2xl text-[#3A4B41]">{title}</h2>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close dialog"
                  className="w-8 h-8 rounded-full kladi-glass-light flex items-center justify-center text-[#3A4B41]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}
            <div className="p-5">{children}</div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

const WAVE_HEIGHTS = [16, 28, 42, 24, 52, 34, 46, 22, 38, 28, 18];

export function VoiceWaveform({
  status,
  className = '',
}: {
  status: 'idle' | 'listening' | 'thinking' | 'speaking';
  className?: string;
}) {
  return (
    <div
      className={`flex items-center justify-center gap-1.5 h-14 ${className}`}
      aria-label={`Voice state: ${status}`}
    >
      {WAVE_HEIGHTS.map((peak, idx) => {
        const isActive = status === 'listening' || status === 'speaking';
        const isThinking = status === 'thinking';
        const duration = status === 'speaking' ? 0.58 + (idx % 4) * 0.14 : 0.85 + (idx % 5) * 0.12;
        const delay = idx * 0.065;
        return (
          <motion.span
            key={idx}
            initial={false}
            animate={
              isActive
                ? {
                    height: [10, peak, 14, peak * 0.72, 10],
                    opacity: [0.65, 1, 0.75, 0.95, 0.65],
                  }
                : isThinking
                ? {
                    height: [10, 18, 10],
                    opacity: [0.38, 0.82, 0.38],
                  }
                : { height: 8, opacity: 0.32 }
            }
            transition={
              isActive || isThinking
                ? {
                    duration: isThinking ? 1.15 : duration,
                    repeat: Infinity,
                    ease: 'easeInOut',
                    delay,
                  }
                : { duration: 0.3, ease: KLADI_EASE }
            }
            className={`w-1.5 rounded-full ${
              status === 'speaking'
                ? 'bg-[#E6CFA7]'
                : status === 'listening'
                ? 'bg-[#F7F5EF]'
                : 'bg-[#E6CFA7]/70'
            }`}
          />
        );
      })}
    </div>
  );
}

export function TypingDots({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1 ${className}`} aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="w-1.5 h-1.5 rounded-full bg-[#3A4B41] kladi-typing-dot"
          style={{ animationDelay: `${i * 0.16}s` }}
        />
      ))}
    </span>
  );
}

function DrawerImage({ src, alt }: { src?: string | null; alt: string }) {
  if (!src) {
    return (
      <div className="w-20 h-24 rounded-xl bg-[#EFECE3] flex items-center justify-center shrink-0">
        <img src={KLADI_LOGO_URL} alt="" className="w-7 h-7 object-contain opacity-60" />
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      className="w-20 h-24 object-cover rounded-xl bg-[#EFECE3] shrink-0"
    />
  );
}

export function BagDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user } = useAuth();
  const { items, subtotalKes, count, updateQuantity, removeItem, toast } = useCart();

  return (
    <GlassDrawer
      open={open}
      onClose={onClose}
      title="Shopping Bag"
      subtitle={user ? `${count} ${count === 1 ? 'item' : 'items'} · Buyer protection included` : 'Sign in to save your bag'}
      side="right"
      widthClass="w-full max-w-[410px]"
    >
      {!user ? (
        <div className="h-full flex flex-col items-center justify-center px-6 py-12 text-center">
          <div className="w-12 h-12 rounded-2xl kladi-glass-light flex items-center justify-center mb-4 text-[#3A4B41]">
            <ShoppingBag className="w-5 h-5" />
          </div>
          <p className="font-display text-2xl text-[#3A4B41] mb-1.5">Your KLADI Bag</p>
          <p className="text-xs text-[#5C655F] mb-6 leading-relaxed max-w-[260px]">
            Sign in to sync pieces across devices and check out securely with M-Pesa escrow protection.
          </p>
          <Link
            to="/auth"
            onClick={onClose}
            className="bg-[#3A4B41] text-[#F7F5EF] px-6 py-2.5 rounded-xl text-xs font-medium hover:bg-[#2B3830] transition-colors"
          >
            Sign In
          </Link>
        </div>
      ) : items.length === 0 ? (
        <div className="h-full flex flex-col items-center justify-center px-6 py-12 text-center">
          <div className="w-12 h-12 rounded-2xl kladi-glass-light flex items-center justify-center mb-4 text-[#3A4B41]">
            <ShoppingBag className="w-5 h-5" />
          </div>
          <p className="font-display text-2xl text-[#3A4B41] mb-1.5">Your bag is empty</p>
          <p className="text-xs text-[#5C655F] mb-6">Explore curated Kenyan ateliers and independent designers.</p>
          <Link
            to="/marketplace"
            onClick={onClose}
            className="bg-[#3A4B41] text-[#F7F5EF] px-6 py-2.5 rounded-xl text-xs font-medium hover:bg-[#2B3830] transition-colors"
          >
            Browse Marketplace
          </Link>
        </div>
      ) : (
        <div className="flex flex-col h-full">
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3 kladi-scroll">
            <AnimatePresence initial={false}>
              {items.map((item) => (
                <motion.div
                  key={item.id}
                  layout
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, x: 24, transition: { duration: 0.18 } }}
                  transition={KLADI_SPRINGS.snappy}
                  className="bg-white/90 border border-[#DDD8CB]/80 rounded-xl p-3 flex gap-3.5 items-start shadow-[0_2px_10px_rgba(34,43,38,0.03)]"
                >
                  <Link to={`/product/${item.productId}`} onClick={onClose} className="shrink-0">
                    <DrawerImage src={item.image} alt={item.title} />
                  </Link>
                  <div className="flex-1 min-w-0">
                    <p className="text-[10.5px] text-[#5C655F] truncate">{item.sellerShopName}</p>
                    <Link
                      to={`/product/${item.productId}`}
                      onClick={onClose}
                      className="font-display text-lg text-[#222B26] hover:text-[#3A4B41] leading-snug block truncate"
                    >
                      {item.title}
                    </Link>
                    <p className="text-[11px] text-[#5C655F] mt-0.5">
                      Size {item.size} · {item.color}
                    </p>
                    <div className="flex items-center justify-between gap-2 mt-2.5">
                      <div className="inline-flex items-center rounded-lg border border-[#DDD8CB] bg-[#F7F5EF]/80">
                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.88 }}
                          onClick={() =>
                            updateQuantity(item.id, Math.max(0, item.quantity - 1)).catch((e) =>
                              toast(e.message, 'error')
                            )
                          }
                          className="w-7 h-7 text-xs text-[#3A4B41] hover:bg-[#EFECE3] rounded-l-lg cursor-pointer"
                          aria-label="Decrease quantity"
                        >
                          −
                        </motion.button>
                        <span className="px-2.5 text-xs tabular-nums font-medium">{item.quantity}</span>
                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.88 }}
                          onClick={() =>
                            updateQuantity(item.id, item.quantity + 1).catch((e) =>
                              toast(e.message, 'error')
                            )
                          }
                          className="w-7 h-7 text-xs text-[#3A4B41] hover:bg-[#EFECE3] rounded-r-lg cursor-pointer"
                          aria-label="Increase quantity"
                        >
                          +
                        </motion.button>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold tabular-nums text-[#3A4B41]">
                          {formatKes(item.lineTotalKes)}
                        </span>
                        <button
                          type="button"
                          onClick={() => removeItem(item.id)}
                          aria-label="Remove item"
                          className="text-[#5C655F] hover:text-[#6F2929] transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </motion.div>
              ))}
            </AnimatePresence>
          </div>

          <div className="px-5 py-4 border-t border-[#DDD8CB]/80 bg-[#FAF7F0]/85 space-y-3 shrink-0">
            <div className="flex items-center justify-between text-sm">
              <span className="text-[#5C655F]">Subtotal</span>
              <span className="font-semibold tabular-nums text-[#222B26]">{formatKes(subtotalKes)}</span>
            </div>
            <p className="text-[11px] text-[#5C655F]">
              Delivery fee calculated at checkout · No hidden fees.
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <Link
                to="/cart"
                onClick={onClose}
                className="py-2.5 rounded-xl border border-[#3A4B41]/30 bg-white/80 text-center text-xs font-medium text-[#3A4B41] hover:bg-white transition-colors"
              >
                View Full Bag
              </Link>
              <Link
                to="/checkout"
                onClick={onClose}
                className="py-2.5 rounded-xl bg-[#3A4B41] text-[#F7F5EF] text-center text-xs font-medium hover:bg-[#2B3830] transition-colors inline-flex items-center justify-center gap-1.5"
              >
                Checkout <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        </div>
      )}
    </GlassDrawer>
  );
}
