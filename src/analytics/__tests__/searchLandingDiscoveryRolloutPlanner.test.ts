import { buildSearchLandingDiscoveryRolloutPlan } from '@/analytics/searchLandingDiscoveryRolloutPlanner';

describe('buildSearchLandingDiscoveryRolloutPlan', () => {
  it('keeps stabilize decision while runtime QA is missing', () => {
    const plan = buildSearchLandingDiscoveryRolloutPlan({
      health: {
        generatedAt: '',
        status: 'warn',
        decision: 'rollout_limited',
        checks: {
          bentoRecentsNearby: 'pass',
          exploreDiscovery: 'pass',
          premiumTileSystem: 'warn',
          rankingPersonalization: 'pass',
        },
        issues: [],
        recommendedActions: [],
      },
      runtimeQaVerified: false,
      motionPolishVerified: true,
      qaSignoffComplete: false,
    });

    expect(plan.decision).toBe('stabilize');
    expect(plan.runtimeQaRequired).toBe(true);
    expect(plan.signoffReady).toBe(false);
  });

  it('promotes to full rollout when runtime QA, motion polish, and signoff are complete', () => {
    const plan = buildSearchLandingDiscoveryRolloutPlan({
      health: {
        generatedAt: '',
        status: 'pass',
        decision: 'rollout',
        checks: {
          bentoRecentsNearby: 'pass',
          exploreDiscovery: 'pass',
          premiumTileSystem: 'pass',
          rankingPersonalization: 'pass',
        },
        issues: [],
        recommendedActions: [],
      },
      runtimeQaVerified: true,
      motionPolishVerified: true,
      qaSignoffComplete: true,
    });

    expect(plan.decision).toBe('full_rollout');
    expect(plan.runtimeQaRequired).toBe(false);
    expect(plan.signoffReady).toBe(true);
  });
});
