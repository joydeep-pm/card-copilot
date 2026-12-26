/**
 * Design System Tokens — Premium Fintech Theme
 * Calm navy surfaces with restrained antigravity-inspired accents.
 *
 * Monzo-inspired: clear hierarchy, generous breathing room,
 * confident typography, consistent surfaces.
 *
 * NOTE: Color values have been removed from TYPO so that
 * components apply theme-aware colors via useColors().
 */

import { Platform } from 'react-native';
import type { ThemeColors } from './theme';

// ── Colour Tokens (legacy — prefer useColors()) ──────────────
export const COLORS = {
  background: '#090F1F',
  surface: '#111B31',
  surfaceLight: '#182540',
  primary: '#F7D794', // Replaced orange with Champagne

  accent: {
    burnt: '#192A56', // Mapped burnt to Midnight Navy
    pink: '#E95BB0',
    teal: '#3BC3D0',
    orange: '#F7D794', // Mapped orange to Champagne
    yellow: '#DFAE44',
  },

  status: {
    success: '#2BB673',
    warning: '#DFAE44',
    danger: '#FF5D73',
    info: '#4F83C9',
  },

  metallic: {
    gold: '#D97706',
    silver: '#C0C0C0',
    platinum: '#E5E4E2',
    bronze: '#CD7F32',
  },

  text: {
    primary: '#FFFFFF',
    secondary: 'rgba(255,255,255,0.72)',
    muted: 'rgba(255,255,255,0.48)',
    hint: 'rgba(255,255,255,0.36)',
  },

  white: {
    full: '#FFFFFF',
    70: 'rgba(255,255,255,0.82)',
    60: 'rgba(255,255,255,0.72)',
    40: 'rgba(255,255,255,0.48)',
    15: 'rgba(255,255,255,0.15)',
    '08': 'rgba(255,255,255,0.08)',
    '05': 'rgba(255,255,255,0.05)',
  },

  gray: {
    50: '#F9FAFB',
    100: '#F3F4F6',
    200: '#E5E7EB',
    300: '#D1D5DB',
    400: '#9CA3AF',
    500: '#6B7280',
    600: '#4B5563',
    700: '#374151',
    800: '#1F2937',
    900: '#111827',
  },
} as const;

// ── Typography Scale ───────────────────────────────────────────
// Colors removed — components set color via useColors().
export const TYPO = {
  /** Screen title — 28px bold */
  screenTitle: {
    fontSize: 28,
    fontFamily: 'Satoshi-Black',
    letterSpacing: -0.4,
  },
  /** Hero headline — 32px */
  heroTitle: {
    fontSize: 32,
    fontFamily: 'Satoshi-Black',
    letterSpacing: -0.5,
    lineHeight: 38,
  },
  /** Section header — 11px all-caps tracking */
  sectionHeader: {
    fontSize: 11,
    fontFamily: 'Satoshi-Bold',
    letterSpacing: 1,
    textTransform: 'uppercase' as const,
  },
  /** Card title — 15-16px semi-bold */
  cardTitle: {
    fontSize: 15,
    fontFamily: 'Satoshi-Bold',
  },
  /** Body — 14px regular */
  body: {
    fontSize: 14,
    fontFamily: 'Satoshi-Regular',
    lineHeight: 20,
  },
  /** Body bold — 14px semi-bold */
  bodyBold: {
    fontSize: 14,
    fontFamily: 'Satoshi-Medium',
    lineHeight: 20,
  },
  /** Caption — 12px muted */
  caption: {
    fontSize: 12,
    fontFamily: 'Satoshi-Medium',
    lineHeight: 17,
  },
  /** Tiny label — 11px */
  label: {
    fontSize: 11,
    fontFamily: 'Satoshi-Medium',
  },
  /** Stat value — 20px bold */
  metric: {
    fontSize: 20,
    fontFamily: 'Satoshi-Black',
  },
  /** Button label */
  button: {
    fontSize: 15,
    fontFamily: 'Satoshi-Bold',
  },
} as const;

// ── Spacing Scale ──────────────────────────────────────────────
// 4-point grid for tight areas, 8-point for general layout.
export const SPACING = {
  '2xs': 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  '2xl': 24,
  '3xl': 32,
  '4xl': 40,
  '5xl': 48,
} as const;

// ── Radius Scale ───────────────────────────────────────────────
export const RADIUS = {
  xs: 6,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  full: 999,
} as const;

// ── Elevation / Shadows ────────────────────────────────────────
// Platform-aware shadows for card surfaces.
export const ELEVATION = {
  card: Platform.select({
    ios: {
      shadowColor: '#000',
      shadowOpacity: 0.06,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: 2 },
    },
    android: { elevation: 2 },
    default: {},
  }) as Record<string, unknown>,
  cardElevated: Platform.select({
    ios: {
      shadowColor: '#000',
      shadowOpacity: 0.1,
      shadowRadius: 12,
      shadowOffset: { width: 0, height: 4 },
    },
    android: { elevation: 4 },
    default: {},
  }) as Record<string, unknown>,
  hero: Platform.select({
    ios: {
      shadowColor: COLORS.primary,
      shadowOpacity: 0.14,
      shadowRadius: 16,
      shadowOffset: { width: 0, height: 8 },
    },
    android: { elevation: 8 },
    default: {},
  }) as Record<string, unknown>,
} as const;

// ── Theme-Aware Surface Builders ──────────────────────────────
export function buildSurface(colors: ThemeColors) {
  return {
    card: {
      backgroundColor: colors.surface.card,
      borderRadius: RADIUS.lg,
      borderWidth: 1,
      borderColor: colors.surface.cardBorder,
      ...ELEVATION.card,
    },
    cardElevated: {
      backgroundColor: colors.bg.elevated,
      borderRadius: RADIUS.lg,
      borderWidth: 1,
      borderColor: colors.border.default,
      ...ELEVATION.cardElevated,
    },
  };
}

// ── Legacy SURFACE (kept for existing non-theme-aware imports) ─
export const SURFACE = {
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.white['08'],
    ...ELEVATION.card,
  },
  cardElevated: {
    backgroundColor: COLORS.surfaceLight,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.white['15'],
    ...ELEVATION.cardElevated,
  },
} as const;

// Legacy export kept for existing imports.
export const SHADOWS = {
  card: '0 4px 12px rgba(0, 0, 0, 0.4)',
  cardElevated: '0 8px 24px rgba(247, 215, 148, 0.14)', // Champagne shadow
  hero: '0 8px 24px rgba(247, 215, 148, 0.14)', // Champagne shadow
} as const;
