import { buildMilestoneCoachRolloutRunbook } from '@/analytics/milestoneCoachRolloutRunbook';

describe('buildMilestoneCoachRolloutRunbook', () => {
  it('expands QA scenarios when nudges and experiments are enabled', () => {
    const report = buildMilestoneCoachRolloutRunbook({
      plan: {
        decision: 'full_coach',
        features: { forecastInsights: true, strategyActions: true, nudges: true, experiments: true },
        blockers: [],
        actionItems: ['Monitor'],
        generatedAt: '',
      },
    } as any);
    expect(report.rolloutTrack).toBe('full_coach');
    expect(report.qaScenarios.some((s) => s.toLowerCase().includes('nudge'))).toBe(true);
    expect(report.featureChecklist.find((f) => f.key === 'experiments')?.enabled).toBe(true);
  });
});
