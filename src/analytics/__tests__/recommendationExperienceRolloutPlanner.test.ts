import { buildRecommendationExperienceRolloutPlan } from '@/analytics/recommendationExperienceRolloutPlanner';

describe('buildRecommendationExperienceRolloutPlan', () => {
  it('returns broad rollout for healthy recommendation experience', () => {
    const report = buildRecommendationExperienceRolloutPlan({
      health: { status: 'pass', decision: 'promote', checks: {} as any, issues: [], recommendedActions: [], generatedAt: '' },
      currentTrafficPct: 10,
    } as any);
    expect(report.phase).toBe('broad_rollout');
    expect(report.canIncreaseTraffic).toBe(true);
  });
});
