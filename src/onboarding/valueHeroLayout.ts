export type OnboardingHeroVariant = 'compact' | 'balanced' | 'expanded';
export type OnboardingViewportClass = 'compact' | 'regular' | 'large';

export interface OnboardingValueHeroLayout {
  heroVariant: OnboardingHeroVariant;
  viewportClass: OnboardingViewportClass;
  heroImageHeight: number;
  heroImageMarginBottom: number;
  titleLineHeight: number;
  titleFontSize: number;
}

function clampWidth(width: number): number {
  if (!Number.isFinite(width) || width <= 0) return 390;
  return Math.round(width);
}

export function resolveOnboardingValueHeroLayout(width: number): OnboardingValueHeroLayout {
  const w = clampWidth(width);

  if (w <= 360) {
    return {
      heroVariant: 'compact',
      viewportClass: 'compact',
      heroImageHeight: 206,
      heroImageMarginBottom: 20,
      titleLineHeight: 34,
      titleFontSize: 28,
    };
  }

  if (w >= 430) {
    return {
      heroVariant: 'expanded',
      viewportClass: 'large',
      heroImageHeight: 268,
      heroImageMarginBottom: 36,
      titleLineHeight: 42,
      titleFontSize: 35,
    };
  }

  return {
    heroVariant: 'balanced',
    viewportClass: 'regular',
    heroImageHeight: 240,
    heroImageMarginBottom: 28,
    titleLineHeight: 38,
    titleFontSize: 32,
  };
}
