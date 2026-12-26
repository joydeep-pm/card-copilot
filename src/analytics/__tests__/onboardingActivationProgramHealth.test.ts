import { buildOnboardingActivationProgramHealthReport } from '@/analytics/onboardingActivationProgramHealth';
import { buildOnboardingFunnelDashboardReport } from '@/analytics/onboardingFunnelDashboard';

describe('buildOnboardingActivationProgramHealthReport', () => {
  it('rolls out when all onboarding checks pass', () => {
    const report = buildOnboardingActivationProgramHealthReport({
      valueHero: { status: 'pass' },
      cardArsenal: { status: 'pass' },
      trustPermissionPriming: { status: 'pass' },
      completionPolish: { status: 'pass' },
      stepFunnelInstrumentation: { status: 'pass' },
    });

    expect(report.status).toBe('pass');
    expect(report.decision).toBe('rollout');
    expect(report.issues).toHaveLength(0);
  });

  it('holds when onboarding checks include blocking errors', () => {
    const report = buildOnboardingActivationProgramHealthReport({
      valueHero: {
        status: 'fail',
        issues: [{ severity: 'error', message: 'hero CTA crashed on small viewport' }],
      },
      cardArsenal: { status: 'warn' },
    });

    expect(report.status).toBe('fail');
    expect(report.decision).toBe('hold');
    expect(report.recommendedActions.length).toBeGreaterThan(0);
  });

  it('accepts dashboard-derived step funnel health when direct check is not supplied', () => {
    const dashboard = buildOnboardingFunnelDashboardReport({
      events: [
        { name: 'onboarding_step_viewed', timestamp: 1, payload: { step: 1 } },
        { name: 'onboarding_step_skipped', timestamp: 2, payload: { step: 1 } },
      ],
      minViewsForSignal: 1,
    });

    const report = buildOnboardingActivationProgramHealthReport({
      valueHero: { status: 'pass' },
      cardArsenal: { status: 'pass' },
      trustPermissionPriming: { status: 'pass' },
      completionPolish: { status: 'pass' },
      stepFunnelDashboard: dashboard,
    });

    expect(report.checks.stepFunnelInstrumentation).toBe(dashboard.status);
    expect(report.issues.some((issue) => issue.source === 'step_funnel_instrumentation')).toBe(true);
  });

  it('uses value-hero optimization report when direct value-hero check is absent', () => {
    const report = buildOnboardingActivationProgramHealthReport({
      valueHeroOptimization: {
        generatedAt: '2026-02-28T10:00:00.000Z',
        status: 'warn',
        totals: { viewed: 6, ctaClicked: 2 },
        overallCtaConversionPct: 33.3,
        variants: [],
        issues: [{ severity: 'warning', message: 'Step 1 CTA conversion is below target (33.3%).' }],
        recommendedActions: ['Tune Step 1 value proof copy and CTA framing to improve onboarding start conversion.'],
      },
      cardArsenal: { status: 'pass' },
      trustPermissionPriming: { status: 'pass' },
      completionPolish: { status: 'pass' },
      stepFunnelInstrumentation: { status: 'pass' },
    });

    expect(report.checks.valueHero).toBe('warn');
    expect(report.issues.some((issue) => issue.source === 'value_hero')).toBe(true);
  });
});
