import type { GmailSyncRunPlan } from '@/remote/connectors/gmailSyncRunPlanner';
import { buildGmailSyncRunPlannerTrendReport } from '@/remote/connectors/gmailSyncRunPlannerTrend';

function plan(overrides: Partial<GmailSyncRunPlan> = {}): GmailSyncRunPlan {
  return {
    shouldRunNow: false,
    nextRunAtMs: 1000,
    priority: 'background',
    reason: 'healthy_interval',
    recommendedActions: [],
    ...overrides,
  };
}

describe('remote/connectors/gmailSyncRunPlannerTrend', () => {
  it('passes for stable healthy plans', () => {
    const report = buildGmailSyncRunPlannerTrendReport([
      { timestamp: 1, plan: plan() },
      { timestamp: 2, plan: plan({ nextRunAtMs: 2000 }) },
    ]);

    expect(report.status).toBe('pass');
    expect(report.blockedCount).toBe(0);
    expect(report.immediateCount).toBe(0);
  });

  it('flags priority regression and repeated blocked states', () => {
    const report = buildGmailSyncRunPlannerTrendReport([
      { timestamp: 1, plan: plan({ priority: 'immediate', reason: 'initial_sync', shouldRunNow: true }) },
      { timestamp: 2, plan: plan({ priority: 'blocked', reason: 'consent_or_connect_required' }) },
      { timestamp: 3, plan: plan({ priority: 'blocked', reason: 'provider_unavailable' }) },
      { timestamp: 4, plan: plan({ priority: 'blocked', reason: 'consent_or_connect_required' }) },
    ], { blockedRepeatWarn: 3 });

    expect(report.status).toBe('fail');
    expect(report.issues.map((i) => i.key)).toEqual(expect.arrayContaining(['priority_regression', 'blocked_repeat']));
    expect(report.blockedCount).toBe(3);
  });
});

