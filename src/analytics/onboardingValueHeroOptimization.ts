import type { AnalyticsEvent } from '@/analytics/events';

export type OnboardingHeroVariant = 'compact' | 'balanced' | 'expanded' | 'unknown';
export type OnboardingViewportClass = 'compact' | 'regular' | 'large' | 'unknown';

export interface OnboardingHeroVariantRow {
  variant: OnboardingHeroVariant;
  viewed: number;
  ctaClicked: number;
  ctaConversionPct: number | null;
  viewportMix: Record<OnboardingViewportClass, number>;
}

export interface OnboardingValueHeroOptimizationReport {
  generatedAt: string;
  status: 'pass' | 'warn' | 'fail';
  totals: {
    viewed: number;
    ctaClicked: number;
  };
  overallCtaConversionPct: number | null;
  variants: OnboardingHeroVariantRow[];
  issues: { severity: 'warning' | 'error'; message: string }[];
  recommendedActions: string[];
}

function pct(n: number, d: number): number | null {
  if (d <= 0) return null;
  return Math.round((n / d) * 1000) / 10;
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

function normalizeVariant(value: unknown): OnboardingHeroVariant {
  if (value === 'compact' || value === 'balanced' || value === 'expanded') return value;
  return 'unknown';
}

function normalizeViewportClass(value: unknown): OnboardingViewportClass {
  if (value === 'compact' || value === 'regular' || value === 'large') return value;
  return 'unknown';
}

function isStepOneEvent(event: AnalyticsEvent): boolean {
  if (event.name !== 'onboarding_step_viewed' && event.name !== 'onboarding_step_cta_clicked') {
    return false;
  }

  const step = typeof event.payload.step === 'number' ? event.payload.step : Number(event.payload.step);
  const screen = typeof event.payload.screen === 'string' ? event.payload.screen : '';

  return step === 1 && screen === 'welcome';
}

function makeViewportMix(): Record<OnboardingViewportClass, number> {
  return {
    compact: 0,
    regular: 0,
    large: 0,
    unknown: 0,
  };
}

export function buildOnboardingValueHeroOptimizationReport(input: {
  events: AnalyticsEvent[];
  minViewsForSignal?: number;
  warnBelowPct?: number;
  failBelowPct?: number;
  minVariantCoverage?: number;
  now?: Date;
}): OnboardingValueHeroOptimizationReport {
  const now = input.now ?? new Date();
  const minViewsForSignal = Math.max(1, input.minViewsForSignal ?? 8);
  const warnBelowPct = Math.max(0, Math.min(100, input.warnBelowPct ?? 45));
  const failBelowPct = Math.max(0, Math.min(100, input.failBelowPct ?? 25));
  const minVariantCoverage = Math.max(1, Math.min(3, input.minVariantCoverage ?? 2));

  const rows = new Map<OnboardingHeroVariant, OnboardingHeroVariantRow>();

  function getRow(variant: OnboardingHeroVariant): OnboardingHeroVariantRow {
    const existing = rows.get(variant);
    if (existing) return existing;
    const created: OnboardingHeroVariantRow = {
      variant,
      viewed: 0,
      ctaClicked: 0,
      ctaConversionPct: null,
      viewportMix: makeViewportMix(),
    };
    rows.set(variant, created);
    return created;
  }

  for (const event of input.events) {
    if (!isStepOneEvent(event)) continue;

    const variant = normalizeVariant(event.payload.heroVariant);
    const viewportClass = normalizeViewportClass(event.payload.viewportClass);
    const row = getRow(variant);

    if (event.name === 'onboarding_step_viewed') {
      row.viewed += 1;
      row.viewportMix[viewportClass] += 1;
    } else if (event.name === 'onboarding_step_cta_clicked') {
      row.ctaClicked += 1;
    }
  }

  const variants = Array.from(rows.values()).map((row) => ({
    ...row,
    ctaConversionPct: pct(row.ctaClicked, row.viewed),
  }));

  const totals = {
    viewed: variants.reduce((sum, row) => sum + row.viewed, 0),
    ctaClicked: variants.reduce((sum, row) => sum + row.ctaClicked, 0),
  };

  const overallCtaConversionPct = pct(totals.ctaClicked, totals.viewed);
  const distinctKnownVariants = variants.filter((row) => row.variant !== 'unknown' && row.viewed > 0).length;

  const issues: OnboardingValueHeroOptimizationReport['issues'] = [];

  if (totals.viewed < minViewsForSignal) {
    issues.push({
      severity: 'warning',
      message: `Step 1 hero sample size is low (${totals.viewed} views).`,
    });
  }

  if (distinctKnownVariants < minVariantCoverage) {
    issues.push({
      severity: 'warning',
      message: `Hero variant coverage is limited (${distinctKnownVariants}/${minVariantCoverage} variants with signal).`,
    });
  }

  if (overallCtaConversionPct != null && overallCtaConversionPct < failBelowPct) {
    issues.push({
      severity: 'error',
      message: `Step 1 CTA conversion is critically low (${overallCtaConversionPct}%).`,
    });
  } else if (overallCtaConversionPct != null && overallCtaConversionPct < warnBelowPct) {
    issues.push({
      severity: 'warning',
      message: `Step 1 CTA conversion is below target (${overallCtaConversionPct}%).`,
    });
  }

  const status: OnboardingValueHeroOptimizationReport['status'] =
    issues.some((issue) => issue.severity === 'error')
      ? 'fail'
      : issues.length > 0
        ? 'warn'
        : 'pass';

  const recommendedActions = unique([
    ...(issues.some((issue) => issue.message.includes('sample size'))
      ? ['Collect more Step 1 onboarding sessions before locking hero variant decisions.']
      : []),
    ...(issues.some((issue) => issue.message.includes('coverage'))
      ? ['Validate compact and large viewport hero variants in runtime QA to broaden conversion signal.']
      : []),
    ...(issues.some((issue) => issue.message.includes('conversion'))
      ? ['Tune Step 1 value proof copy and CTA framing to improve onboarding start conversion.']
      : []),
  ]);

  return {
    generatedAt: now.toISOString(),
    status,
    totals,
    overallCtaConversionPct,
    variants,
    issues,
    recommendedActions,
  };
}
