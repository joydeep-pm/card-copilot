import { buildMilestoneCoachRolloutPlan } from '@/analytics/milestoneCoachRolloutPlanner';

describe('buildMilestoneCoachRolloutPlan', () => {
  it('uses insights-only mode when action plan is not ready', () => {
    const plan = buildMilestoneCoachRolloutPlan({
      gate: { status: 'warn', decision: 'enable_limited', checks: { milestoneProgram: 'pass', experimentsProgram: 'pass', forecastQuality: 'pass', actionPlan: 'warn', nudgeScheduling: 'pass' }, issues: [], recommendedActions: [], generatedAt: '' },
    } as any);
    expect(plan.decision).toBe('insights_only');
    expect(plan.features.forecastInsights).toBe(true);
    expect(plan.features.strategyActions).toBe(false);
  });
});
