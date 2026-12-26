import type { MilestoneNudge } from '@/milestone/nudges';
import type { ScheduledMilestoneNudgesResult } from '@/milestone/nudgeScheduler';
import { buildNudgeDispatchAuditSummary } from '@/milestone/nudgeDispatchAudit';

function makeNudge(overrides: Partial<MilestoneNudge> = {}): MilestoneNudge {
  return {
    milestoneId: 1,
    userCardId: 101,
    cardName: 'Live+',
    description: 'Quarterly spend target',
    daysRemaining: 5,
    progressPct: 42,
    riskLevel: 'at_risk',
    projectedGap: 12500,
    reason: 'pace',
    ...overrides,
  };
}

describe('milestone/nudgeDispatchAudit', () => {
  it('summarizes delivered/suppressed nudges by risk, priority bucket, and reason', () => {
    const result: ScheduledMilestoneNudgesResult = {
      deliver: [
        makeNudge({ milestoneId: 1, daysRemaining: 2, riskLevel: 'at_risk', reason: 'deadline' }),
        makeNudge({ milestoneId: 2, userCardId: 202, cardName: 'Atlas', riskLevel: 'watch', projectedGap: 6000 }),
      ],
      suppressed: [
        {
          nudge: makeNudge({ milestoneId: 3, userCardId: 303 }),
          reason: 'cooldown',
          previousShownAt: '2026-02-23T00:00:00.000Z',
        },
        {
          nudge: makeNudge({ milestoneId: 4, userCardId: 404, projectedGap: 3000 }),
          reason: 'not_worsened',
          previousShownAt: '2026-02-23T01:00:00.000Z',
        },
      ],
    };

    const summary = buildNudgeDispatchAuditSummary(result, { topDeliveredLimit: 1, minDeliveredWarn: 0 });

    expect(summary.delivered).toBe(2);
    expect(summary.suppressed).toBe(2);
    expect(summary.deliverByRisk.at_risk).toBe(1);
    expect(summary.deliverByRisk.watch).toBe(1);
    expect(summary.deliverByPriority.high).toBe(1);
    expect(summary.deliverByPriority.low).toBe(1);
    expect(summary.suppressionReasons.cooldown).toBe(1);
    expect(summary.suppressionReasons.not_worsened).toBe(1);
    expect(summary.topDelivered).toHaveLength(1);
    expect(summary.topDelivered[0]).toMatchObject({
      milestoneId: 1,
      userCardId: 101,
      cardName: 'Live+',
      reason: 'deadline',
    });
    expect(summary.status).toBe('pass');
  });

  it('warns when most nudges are suppressed and cooldown dominates', () => {
    const result: ScheduledMilestoneNudgesResult = {
      deliver: [makeNudge({ milestoneId: 99, riskLevel: 'watch' })],
      suppressed: [
        { nudge: makeNudge({ milestoneId: 2 }), reason: 'cooldown', previousShownAt: '2026-02-23T00:00:00.000Z' },
        { nudge: makeNudge({ milestoneId: 3 }), reason: 'cooldown', previousShownAt: '2026-02-23T00:00:00.000Z' },
        { nudge: makeNudge({ milestoneId: 4 }), reason: 'cooldown', previousShownAt: '2026-02-23T00:00:00.000Z' },
      ],
    };

    const summary = buildNudgeDispatchAuditSummary(result, { minDeliveredWarn: 1 });

    expect(summary.status).toBe('warn');
    expect(summary.issues).toEqual(
      expect.arrayContaining([
        'Most milestone nudges were suppressed; review cooldown and escalation thresholds.',
        'Cooldown suppressions exceed delivered nudges; consider dispatch cadence tuning.',
      ])
    );
  });
});
