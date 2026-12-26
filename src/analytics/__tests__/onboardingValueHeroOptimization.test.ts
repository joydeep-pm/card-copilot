import { buildOnboardingValueHeroOptimizationReport } from '@/analytics/onboardingValueHeroOptimization';
import type { AnalyticsEvent } from '@/analytics/events';

function event(name: AnalyticsEvent['name'], payload: Record<string, unknown>, timestamp: number): AnalyticsEvent {
  return { name, payload, timestamp };
}

describe('analytics/onboardingValueHeroOptimization', () => {
  it('returns pass with healthy variant coverage and conversion', () => {
    const events: AnalyticsEvent[] = [
      ...Array.from({ length: 8 }, (_, i) => event('onboarding_step_viewed', { step: 1, screen: 'welcome', heroVariant: 'balanced', viewportClass: 'regular' }, i + 1)),
      ...Array.from({ length: 5 }, (_, i) => event('onboarding_step_cta_clicked', { step: 1, screen: 'welcome', heroVariant: 'balanced' }, i + 10)),
      ...Array.from({ length: 6 }, (_, i) => event('onboarding_step_viewed', { step: 1, screen: 'welcome', heroVariant: 'compact', viewportClass: 'compact' }, i + 20)),
      ...Array.from({ length: 3 }, (_, i) => event('onboarding_step_cta_clicked', { step: 1, screen: 'welcome', heroVariant: 'compact' }, i + 30)),
    ];

    const report = buildOnboardingValueHeroOptimizationReport({ events, now: new Date('2026-02-28T10:00:00Z') });

    expect(report.status).toBe('pass');
    expect(report.overallCtaConversionPct).toBeGreaterThan(45);
    expect(report.variants.length).toBeGreaterThanOrEqual(2);
  });

  it('warns when sample and variant coverage are limited', () => {
    const events: AnalyticsEvent[] = [
      event('onboarding_step_viewed', { step: 1, screen: 'welcome', heroVariant: 'balanced', viewportClass: 'regular' }, 1),
      event('onboarding_step_cta_clicked', { step: 1, screen: 'welcome', heroVariant: 'balanced' }, 2),
    ];

    const report = buildOnboardingValueHeroOptimizationReport({ events, minViewsForSignal: 5, minVariantCoverage: 2 });

    expect(report.status).toBe('warn');
    expect(report.issues.some((issue) => issue.message.includes('sample size'))).toBe(true);
    expect(report.issues.some((issue) => issue.message.includes('coverage'))).toBe(true);
  });

  it('fails when conversion drops below failure threshold', () => {
    const events: AnalyticsEvent[] = [
      ...Array.from({ length: 20 }, (_, i) => event('onboarding_step_viewed', { step: 1, screen: 'welcome', heroVariant: 'balanced', viewportClass: 'regular' }, i + 1)),
      ...Array.from({ length: 2 }, (_, i) => event('onboarding_step_cta_clicked', { step: 1, screen: 'welcome', heroVariant: 'balanced' }, i + 100)),
    ];

    const report = buildOnboardingValueHeroOptimizationReport({
      events,
      warnBelowPct: 35,
      failBelowPct: 15,
    });

    expect(report.status).toBe('fail');
    expect(report.issues.some((issue) => issue.severity === 'error')).toBe(true);
  });
});
