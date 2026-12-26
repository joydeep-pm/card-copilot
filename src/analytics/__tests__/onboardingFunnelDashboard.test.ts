import type { AnalyticsEvent } from '@/analytics/events';
import { buildOnboardingFunnelDashboardReport } from '@/analytics/onboardingFunnelDashboard';

function event(
  name: AnalyticsEvent['name'],
  payload: Record<string, unknown> = {}
): AnalyticsEvent {
  return {
    name,
    timestamp: Date.now(),
    payload,
  };
}

describe('analytics/onboardingFunnelDashboard', () => {
  it('passes when funnel volumes and completion are healthy', () => {
    const events: AnalyticsEvent[] = [
      ...Array.from({ length: 8 }, () => event('onboarding_step_viewed', { step: 1 })),
      ...Array.from({ length: 8 }, () => event('onboarding_step_cta_clicked', { step: 1 })),
      ...Array.from({ length: 6 }, () => event('onboarding_step_viewed', { step: 2 })),
      ...Array.from({ length: 5 }, () => event('onboarding_step_cta_clicked', { step: 2 })),
      ...Array.from({ length: 6 }, () => event('onboarding_step_viewed', { step: 3 })),
      ...Array.from({ length: 5 }, () => event('onboarding_step_cta_clicked', { step: 3 })),
      ...Array.from({ length: 6 }, () => event('onboarding_step_viewed', { step: 4 })),
      ...Array.from({ length: 5 }, () => event('onboarding_step_cta_clicked', { step: 4 })),
      ...Array.from({ length: 6 }, () => event('onboarding_completed', { completionSource: 'tutorial_finish_cta' })),
    ];

    const report = buildOnboardingFunnelDashboardReport({ events });
    expect(report.status).toBe('pass');
    expect(report.totals.stepViews).toBeGreaterThan(0);
    expect(report.completionRatePct).not.toBeNull();
    expect(report.issues).toHaveLength(0);
  });

  it('warns/fails for low volume and high skip/dropoff patterns', () => {
    const events: AnalyticsEvent[] = [
      event('onboarding_step_viewed', { step: 1 }),
      event('onboarding_step_skipped', { step: 1 }),
      event('onboarding_step_viewed', { step: 2 }),
      event('onboarding_step_skipped', { step: 2 }),
      event('onboarding_step_viewed', { step: 3 }),
      event('onboarding_step_skipped', { step: 3 }),
      event('onboarding_step_viewed', { step: 4 }),
      event('onboarding_step_skipped', { step: 4 }),
    ];

    const report = buildOnboardingFunnelDashboardReport({ events, minViewsForSignal: 5 });
    expect(report.status).toBe('fail');
    expect(report.issues.some((issue) => issue.message.includes('Low onboarding funnel event volume'))).toBe(true);
    expect(report.issues.some((issue) => issue.message.includes('skip rate is high'))).toBe(true);
    expect(report.recommendedActions.length).toBeGreaterThan(0);
  });
});
