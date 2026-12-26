import { addHours, subHours } from 'date-fns';
import type { MilestoneNudge } from '@/milestone/nudges';
import { scheduleMilestoneNudges } from '@/milestone/nudgeScheduler';

function makeNudge(overrides: Partial<MilestoneNudge> = {}): MilestoneNudge {
  return {
    milestoneId: 1,
    userCardId: 101,
    cardName: 'Atlas',
    description: 'Quarterly target',
    daysRemaining: 4,
    progressPct: 30,
    riskLevel: 'at_risk',
    projectedGap: 12000,
    reason: 'pace',
    ...overrides,
  };
}

describe('scheduleMilestoneNudges', () => {
  const now = new Date('2026-02-23T10:00:00.000Z');

  it('suppresses repeated nudges within cooldown when not worsened', () => {
    const result = scheduleMilestoneNudges(
      [makeNudge()],
      {
        now,
        cooldownHours: 12,
        history: [
          {
            milestoneId: 1,
            shownAt: subHours(now, 2),
            riskLevel: 'at_risk',
            projectedGap: 12000,
          },
        ],
      }
    );

    expect(result.deliver).toHaveLength(0);
    expect(result.suppressed).toHaveLength(1);
    expect(result.suppressed[0].reason).toBe('not_worsened');
  });

  it('allows re-delivery when risk escalates inside cooldown', () => {
    const result = scheduleMilestoneNudges(
      [makeNudge({ riskLevel: 'expired' })],
      {
        now,
        cooldownHours: 12,
        history: [
          {
            milestoneId: 1,
            shownAt: subHours(now, 1),
            riskLevel: 'at_risk',
            projectedGap: 13000,
          },
        ],
      }
    );

    expect(result.deliver).toHaveLength(1);
    expect(result.suppressed).toHaveLength(0);
  });

  it('allows re-delivery when projected gap worsens materially inside cooldown', () => {
    const result = scheduleMilestoneNudges(
      [makeNudge({ projectedGap: 20000 })],
      {
        now,
        cooldownHours: 12,
        allowEscalationByProjectedGapDelta: 3000,
        history: [
          {
            milestoneId: 1,
            shownAt: addHours(now, -3),
            riskLevel: 'at_risk',
            projectedGap: 15000,
          },
        ],
      }
    );

    expect(result.deliver).toHaveLength(1);
  });
});
