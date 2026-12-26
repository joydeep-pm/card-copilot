import type { MilestoneNudge } from '@/milestone/nudges';
import type { ScheduledMilestoneNudgesResult } from '@/milestone/nudgeScheduler';
import {
  dispatchScheduledMilestoneNudges,
  mergeMilestoneNudgeDispatchHistory,
  parseMilestoneNudgeDispatchHistory,
} from '@/milestone/nudgeRuntimeDispatch';

function makeNudge(overrides: Partial<MilestoneNudge> = {}): MilestoneNudge {
  return {
    milestoneId: 1,
    userCardId: 11,
    cardName: 'Atlas',
    description: 'Quarterly spend target',
    daysRemaining: 4,
    progressPct: 33,
    riskLevel: 'at_risk',
    projectedGap: 12000,
    reason: 'pace',
    ...overrides,
  };
}

function makeScheduledResult(): ScheduledMilestoneNudgesResult {
  return {
    deliver: [
      makeNudge({ milestoneId: 1 }),
      makeNudge({ milestoneId: 2, userCardId: 22, riskLevel: 'watch', projectedGap: 5000 }),
    ],
    suppressed: [
      {
        nudge: makeNudge({ milestoneId: 3, userCardId: 33 }),
        reason: 'cooldown',
        previousShownAt: '2026-02-28T00:00:00.000Z',
      },
    ],
  };
}

describe('milestone/nudgeRuntimeDispatch', () => {
  it('suppresses deliverable nudges when reminders are disabled', async () => {
    const report = await dispatchScheduledMilestoneNudges({
      scheduled: makeScheduledResult(),
      remindersEnabled: false,
      now: new Date('2026-02-28T12:00:00.000Z'),
    });

    expect(report.delivered).toBe(0);
    expect(report.failed).toBe(0);
    expect(report.suppressed).toBe(3);
    expect(report.records.filter((record) => record.reason === 'reminders_disabled')).toHaveLength(2);
  });

  it('marks dispatch failures when runtime dispatcher throws', async () => {
    const report = await dispatchScheduledMilestoneNudges({
      scheduled: makeScheduledResult(),
      remindersEnabled: true,
      dispatcher: {
        channel: 'system_notification',
        async dispatch(nudge) {
          if (nudge.milestoneId === 2) {
            throw new Error('push unavailable');
          }
        },
      },
      now: new Date('2026-02-28T12:05:00.000Z'),
    });

    expect(report.delivered).toBe(1);
    expect(report.failed).toBe(1);
    expect(report.status).toBe('fail');
    expect(report.issues).toContain('Milestone nudge dispatch failed for 1 nudges.');
    expect(
      report.records.find((record) => record.milestoneId === 2)
    ).toMatchObject({ status: 'failed', reason: 'dispatch_failed', channel: 'system_notification' });
  });

  it('parses and merges dispatch history from persisted preference payload', async () => {
    const existing = parseMilestoneNudgeDispatchHistory(
      JSON.stringify([
        { milestoneId: 1, shownAt: '2026-02-27T10:00:00.000Z', riskLevel: 'watch', projectedGap: 9000 },
        { milestoneId: 9, shownAt: 'invalid', riskLevel: 'watch', projectedGap: 1000 },
      ])
    );
    expect(existing).toHaveLength(1);

    const report = await dispatchScheduledMilestoneNudges({
      scheduled: makeScheduledResult(),
      remindersEnabled: true,
      now: new Date('2026-02-28T12:10:00.000Z'),
    });
    const merged = mergeMilestoneNudgeDispatchHistory({
      existingHistory: existing,
      dispatchReport: report,
      maxEntries: 10,
    });

    expect(merged).toHaveLength(2);
    expect(merged[0].milestoneId).toBe(1);
    expect(merged[1].milestoneId).toBe(2);
  });
});
