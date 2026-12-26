import { buildOnboardingActivationRolloutPlan } from '@/analytics/onboardingActivationRolloutPlanner';

describe('buildOnboardingActivationRolloutPlan', () => {
  it('stays in stabilize while runtime QA evidence is pending', () => {
    const plan = buildOnboardingActivationRolloutPlan({
      health: {
        generatedAt: '',
        status: 'warn',
        decision: 'rollout_limited',
        checks: {
          valueHero: 'pass',
          cardArsenal: 'pass',
          trustPermissionPriming: 'pass',
          completionPolish: 'warn',
          stepFunnelInstrumentation: 'pass',
        },
        issues: [],
        recommendedActions: [],
      },
      runtimeQaVerified: false,
      hapticsPolishVerified: true,
      qaSignoffComplete: false,
    });

    expect(plan.decision).toBe('stabilize');
    expect(plan.runtimeQaRequired).toBe(true);
    expect(plan.signoffReady).toBe(false);
  });

  it('promotes to full rollout when checks, runtime QA, and signoff are all ready', () => {
    const plan = buildOnboardingActivationRolloutPlan({
      health: {
        generatedAt: '',
        status: 'pass',
        decision: 'rollout',
        checks: {
          valueHero: 'pass',
          cardArsenal: 'pass',
          trustPermissionPriming: 'pass',
          completionPolish: 'pass',
          stepFunnelInstrumentation: 'pass',
        },
        issues: [],
        recommendedActions: [],
      },
      runtimeQaVerified: true,
      hapticsPolishVerified: true,
      qaSignoffComplete: true,
    });

    expect(plan.decision).toBe('full_rollout');
    expect(plan.runtimeQaRequired).toBe(false);
    expect(plan.signoffReady).toBe(true);
  });
});
