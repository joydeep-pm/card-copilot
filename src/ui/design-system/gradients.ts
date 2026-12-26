/**
 * Design System Gradients — Premium Fintech Theme
 */

export type GradientConfig = {
  colors: readonly [string, string, ...string[]];
  locations: readonly [number, number, ...number[]];
  start: { x: number; y: number };
  end: { x: number; y: number };
};

/** Brand primary action style — flat champagne (replaces gradient per user preference) */
export const PRIMARY_ACTION_GRADIENT: GradientConfig = {
  colors: ['#F7D794', '#F7D794'],
  locations: [0, 1],
  start: { x: 0, y: 0 },
  end: { x: 1, y: 0 },
};

/** Warm top-edge sheen for elevated cards */
export const METALLIC_GOLD: GradientConfig = {
  colors: [
    'rgba(223, 174, 68, 0.22)',
    'rgba(223, 174, 68, 0.08)',
    'rgba(223, 174, 68, 0.02)',
  ],
  locations: [0, 0.5, 1],
  start: { x: 0, y: 0 },
  end: { x: 1, y: 1 },
};

/** Cool sheen for neutral/silver surfaces */
export const METALLIC_SILVER: GradientConfig = {
  colors: [
    'rgba(47, 140, 255, 0.16)',
    'rgba(47, 140, 255, 0.06)',
    'rgba(47, 140, 255, 0.02)',
  ],
  locations: [0, 0.5, 1],
  start: { x: 0, y: 0 },
  end: { x: 1, y: 1 },
};

/** Warm champagne sheen for premium surfaces (use sparingly) */
export const METALLIC_PLATINUM: GradientConfig = {
  colors: [
    'rgba(247, 215, 148, 0.16)', // Champagne
    'rgba(247, 215, 148, 0.08)',
    'rgba(247, 215, 148, 0.04)',
  ],
  locations: [0, 0.5, 1],
  start: { x: 0, y: 0 },
  end: { x: 1, y: 1 },
};

/** Full-screen canvas — restrained warm-neutral wash (light mode) */
export const CANVAS_BG_GRADIENT: GradientConfig = {
  colors: ['#F5E7CC', '#EDE2CF'],
  locations: [0, 1],
  start: { x: 0.5, y: 0 },
  end: { x: 0.5, y: 1 },
};

/** Full-screen canvas — dark warm to dark cool (dark mode) */
export const CANVAS_BG_GRADIENT_DARK: GradientConfig = {
  colors: ['#1A1210', '#0F1420'],
  locations: [0, 1],
  start: { x: 0.5, y: 0 },
  end: { x: 0.5, y: 1 },
};

/** Subtle surface sheen */
export const SURFACE_SHEEN: GradientConfig = {
  colors: ['rgba(255, 255, 255, 0.05)', 'rgba(255, 255, 255, 0)'],
  locations: [0, 1],
  start: { x: 0, y: 0 },
  end: { x: 0.5, y: 1 },
};
