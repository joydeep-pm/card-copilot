import { buildMilestoneCoachReleaseGateReport } from '@/analytics/milestoneCoachReleaseGate';

describe('buildMilestoneCoachReleaseGateReport', () => {
  it('enables when milestone and experiment programs are healthy', () => {
    const report = buildMilestoneCoachReleaseGateReport({
      milestoneProgram: { status: 'pass', checks: {} as any, headline: { onTrackSignals: 3, warningSignals: 0, blockerSignals: 0 }, issues: [], recommendedActions: [], generatedAt: '' },
      experimentsProgram: { status: 'pass', totals: { experiments: 1, ready: 1, limited: 0, notReady: 0, trendFailing: 0 }, issues: [], recommendedActions: [], generatedAt: '' },
      forecastQuality: { totalForecasts: 3, countsByRisk: { on_track: 2, watch: 1, at_risk: 0, expired: 0 }, avgCompletionProbability: 0.8, avgProjectedGapRatio: 0.2, dueSoonCount: 1, atRiskDueSoonCount: 0, topRiskMilestoneIds: [1] },
      actionPlan: { generatedAt: '', totalCandidates: 2, items: [] },
      nudgeScheduling: { deliver: [{ milestoneId: 1 } as any], suppressed: [] },
    });
    expect(report.status).toBe('pass');
    expect(report.decision).toBe('enable');
  });

  it('warns when action plan is empty and nudges are fully suppressed', () => {
    const report = buildMilestoneCoachReleaseGateReport({
      milestoneProgram: { status: 'warn', checks: {} as any, headline: { onTrackSignals: 1, warningSignals: 1, blockerSignals: 0 }, issues: [{ source: 'nudge_dispatch', severity: 'warning', message: 'suppressed high' }], recommendedActions: [], generatedAt: '' },
      experimentsProgram: { status: 'pass', totals: { experiments: 1, ready: 1, limited: 0, notReady: 0, trendFailing: 0 }, issues: [], recommendedActions: [], generatedAt: '' },
      forecastQuality: { totalForecasts: 1, countsByRisk: { on_track: 0, watch: 1, at_risk: 0, expired: 0 }, avgCompletionProbability: 0.4, avgProjectedGapRatio: 0.6, dueSoonCount: 1, atRiskDueSoonCount: 1, topRiskMilestoneIds: [2] },
      actionPlan: { generatedAt: '', totalCandidates: 0, items: [] },
      nudgeScheduling: { deliver: [], suppressed: [{ nudge: {} as any, reason: 'cooldown', previousShownAt: new Date(0).toISOString() }] },
    });
    expect(report.status).toBe('warn');
    expect(report.decision).toBe('enable_limited');
  });
});
