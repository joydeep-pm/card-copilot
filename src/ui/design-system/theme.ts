/**
 * Theme System — Light/Dark mode with semantic color tokens.
 *
 * LIGHT_THEME ships first. DARK_THEME maps to the original P palette
 * so `setMode('dark')` restores the previous look.
 */

export type ThemeColors = {
  bg: {
    primary: string;
    secondary: string;
    elevated: string;
  };
  text: {
    primary: string;
    secondary: string;
    muted: string;
    hint: string;
    inverse: string;
  };
  border: {
    default: string;
    subtle: string;
  };
  surface: {
    card: string;
    cardBorder: string;
    overlay: string;
  };
  interactive: {
    secondaryBg: string;
    secondaryBorder: string;
    ghostBg: string;
  };
  accent: {
    primary: string;
    selection: string;
    success: string;
    warning: string;
    danger: string;
    coral: string;
  };
  status: {
    success: string;
    warning: string;
    danger: string;
    info: string;
  };
  tabBar: {
    bg: string;
    border: string;
    active: string;
    inactive: string;
  };
  skeleton: {
    from: string;
    to: string;
  };
  switch: {
    trackOff: string;
    trackOn: string;
    thumb: string;
  };
};

export type ThemeMode = 'light' | 'dark';

export const LIGHT_THEME: ThemeColors = {
  bg: {
    primary: '#0D162D', // Deep Navy base
    secondary: '#111E3E',
    elevated: '#192A56', // Midnight Navy for floating elements
  },
  text: {
    primary: '#FCFBFB', // Pearl White
    secondary: 'rgba(252, 251, 251, 0.72)',
    muted: 'rgba(252, 251, 251, 0.48)',
    hint: 'rgba(252, 251, 251, 0.36)',
    inverse: '#0A0A0A', // True black for max contrast on Champagne buttons
  },
  border: {
    default: 'rgba(252, 251, 251, 0.14)',
    subtle: 'rgba(252, 251, 251, 0.08)',
  },
  surface: {
    card: '#192A56', // Midnight Navy
    cardBorder: 'rgba(252, 251, 251, 0.08)',
    overlay: 'rgba(13, 22, 45, 0.6)',
  },
  interactive: {
    secondaryBg: 'rgba(252, 251, 251, 0.08)',
    secondaryBorder: 'rgba(252, 251, 251, 0.14)',
    ghostBg: 'transparent',
  },
  accent: {
    primary: '#F7D794', // Champagne
    selection: '#4F83C9',
    success: '#2BB673',
    warning: '#DFAE44',
    danger: '#EDA6A3', // Dusty Rose
    coral: '#EDA6A3', // Dusty Rose
  },
  status: {
    success: '#2BB673',
    warning: '#DFAE44',
    danger: '#EDA6A3', // Dusty Rose
    info: '#4F83C9',
  },
  tabBar: {
    bg: '#192A56', // Midnight Navy
    border: 'rgba(252, 251, 251, 0.08)',
    active: '#F7D794', // Champagne
    inactive: 'rgba(252, 251, 251, 0.48)',
  },
  skeleton: {
    from: 'rgba(252, 251, 251, 0.06)',
    to: 'rgba(252, 251, 251, 0.12)',
  },
  switch: {
    trackOff: 'rgba(252, 251, 251, 0.14)',
    trackOn: '#F7D794', // Champagne
    thumb: '#FCFBFB', // Pearl White
  },
};

export const DARK_THEME: ThemeColors = {
  bg: {
    primary: '#0D162D', // Deep Navy base
    secondary: '#111E3E',
    elevated: '#192A56', // Midnight Navy for floating elements
  },
  text: {
    primary: '#FCFBFB', // Pearl White
    secondary: 'rgba(252, 251, 251, 0.72)',
    muted: 'rgba(252, 251, 251, 0.48)',
    hint: 'rgba(252, 251, 251, 0.36)',
    inverse: '#0A0A0A', // True black for max contrast on Champagne buttons
  },
  border: {
    default: 'rgba(252, 251, 251, 0.14)',
    subtle: 'rgba(252, 251, 251, 0.08)',
  },
  surface: {
    card: '#192A56', // Midnight Navy
    cardBorder: 'rgba(252, 251, 251, 0.08)',
    overlay: 'rgba(13, 22, 45, 0.6)',
  },
  interactive: {
    secondaryBg: 'rgba(252, 251, 251, 0.08)',
    secondaryBorder: 'rgba(252, 251, 251, 0.14)',
    ghostBg: 'transparent',
  },
  accent: {
    primary: '#F7D794', // Champagne
    selection: '#4F83C9',
    success: '#2BB673',
    warning: '#DFAE44',
    danger: '#EDA6A3', // Dusty Rose
    coral: '#FF7D45',
  },
  status: {
    success: '#2BB673',
    warning: '#DFAE44',
    danger: '#EDA6A3', // Dusty Rose
    info: '#4F83C9',
  },
  tabBar: {
    bg: '#192A56', // Midnight Navy
    border: 'rgba(252, 251, 251, 0.08)',
    active: '#F7D794', // Champagne highlight
    inactive: 'rgba(252, 251, 251, 0.48)',
  },
  skeleton: {
    from: 'rgba(252, 251, 251, 0.06)',
    to: 'rgba(252, 251, 251, 0.12)',
  },
  switch: {
    trackOff: 'rgba(252, 251, 251, 0.14)',
    trackOn: '#F7D794', // Champagne
    thumb: '#FCFBFB', // Pearl White
  },
};

/** Monzo-style colored icon backgrounds. */
export const ICON_BG_PALETTE = {
  burnt: { bg: '#EAEFF8', icon: '#192A56' }, // Rebadged to Navy
  blue: { bg: '#EAF2FF', icon: '#4B8DFF' },
  teal: { bg: '#E8FBF8', icon: '#1AA59B' },
  green: { bg: '#ECFDF5', icon: '#16A34A' },
  orange: { bg: '#FDF7E8', icon: '#F7D794' }, // Rebadged to Champagne
  pink: { bg: '#FDF0F9', icon: '#D95CC0' },
  yellow: { bg: '#FFF8DC', icon: '#B88712' },
  red: { bg: '#FDF3F3', icon: '#EDA6A3' }, // Rebadged to Dusty Rose
  grey: { bg: '#F2F4F8', icon: '#6A7385' },
} as const;

export type IconBgKey = keyof typeof ICON_BG_PALETTE;
