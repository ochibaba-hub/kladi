import type { Transition, Variants } from 'motion/react';

export const KLADI_EASE = [0.16, 1, 0.3, 1] as const;

export const KLADI_SPRINGS = {
  snappy: { type: 'spring', stiffness: 460, damping: 36, mass: 0.8 } as Transition,
  gentle: { type: 'spring', stiffness: 320, damping: 32, mass: 0.9 } as Transition,
  sheet: { type: 'spring', stiffness: 380, damping: 38, mass: 0.95 } as Transition,
  tab: { type: 'spring', stiffness: 520, damping: 38, mass: 0.7 } as Transition,
  press: { type: 'spring', stiffness: 600, damping: 30 } as Transition,
};

export const pageTransitionVariants: Variants = {
  initial: { opacity: 0, y: 8 },
  animate: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.24, ease: KLADI_EASE },
  },
  exit: {
    opacity: 0,
    y: -4,
    transition: { duration: 0.16, ease: KLADI_EASE },
  },
};

export const fadeUpVariants: Variants = {
  initial: { opacity: 0, y: 12 },
  animate: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.32, ease: KLADI_EASE },
  },
};

export const staggerContainer: Variants = {
  initial: {},
  animate: {
    transition: {
      staggerChildren: 0.04,
      delayChildren: 0.02,
    },
  },
};

export const staggerItem: Variants = {
  initial: { opacity: 0, y: 10, scale: 0.985 },
  animate: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { duration: 0.28, ease: KLADI_EASE },
  },
};
