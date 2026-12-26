import { describe, expect, it } from '@jest/globals';
import { addDays, subDays } from 'date-fns';
import type { MilestoneWithProgress } from '@/milestone/types';
import { buildMilestoneNudges } from '@/milestone/nudges';

function makeMilestone(overrides: Partial<MilestoneWithProgress>): MilestoneWithProgress {
  const now = new Date('2026-02-21T00:00:00.000Z');
  return {
    id: 1,
    userCardId: 101,
    milestoneDefId: 5001,
    period: '2026-Q1',
    periodStart: subDays(now, 45),
    periodEnd: addDays(now, 20),
    currentValue: 30000,
    thresholdValue: 100000,
    isAchieved: false,
    lastUpdated: now,
    type: 'spend_threshold',
    threshold: 100000,
    bonusType: 'cashback',
    bonusValue: 1000,
    periodType: 'quarterly',
    description: 'Spend 1L this quarter',
    cardId: 11,
    ...overrides,
  };
}

describe('buildMilestoneNudges', () => {
  const now = new Date('2026-02-21T00:00:00.000Z');

  it('prioritizes risk and dedupes to one nudge per card by default', () => {
    const milestones = [
      makeMilestone({
        id: 1,
        userCardId: 101,
        currentValue: 20000,
        thresholdValue: 150000,
        description: 'Card A primary risk',
      }),
      makeMilestone({
        id: 2,
        userCardId: 101,
        currentValue: 95000,
        thresholdValue: 100000,
        description: 'Card A secondary watch',
      }),
      makeMilestone({
        id: 3,
        userCardId: 102,
        currentValue: 10000,
        thresholdValue: 100000,
        periodEnd: addDays(now, 4),
        description: 'Card B at risk',
      }),
    ];

    const nudges = buildMilestoneNudges(
      milestones,
      {
        windowDays: 14,
        limit: 3,
        cardNameByUserCardId: { 101: 'Atlas', 102: 'Infinia' },
      },
      now
    );

    expect(nudges.length).toBe(2);
    expect(nudges[0].userCardId).toBe(102);
    expect(nudges[0].description).toBe('Card B at risk');
    expect(nudges[1].userCardId).toBe(101);
    expect(nudges[1].description).toBe('Card A primary risk');
    expect(nudges.find((item) => item.userCardId === 101)?.cardName).toBe('Atlas');
    expect(nudges.find((item) => item.userCardId === 102)?.cardName).toBe('Infinia');
  });

  it('includes expired milestones and labels reason correctly', () => {
    const milestones = [
      makeMilestone({
        id: 7,
        userCardId: 201,
        periodEnd: subDays(now, 2),
        currentValue: 20000,
        thresholdValue: 100000,
        description: 'Expired target',
      }),
    ];

    const nudges = buildMilestoneNudges(milestones, { windowDays: 7 }, now);
    expect(nudges.length).toBe(1);
    expect(nudges[0].riskLevel).toBe('expired');
    expect(nudges[0].reason).toBe('expired');
  });

  it('can exclude watch nudges by config', () => {
    const milestones = [
      makeMilestone({
        id: 11,
        userCardId: 301,
        currentValue: 80000,
        thresholdValue: 100000,
        periodEnd: addDays(now, 8),
        description: 'Watch-only candidate',
      }),
    ];

    const nudges = buildMilestoneNudges(
      milestones,
      {
        includeWatch: false,
        windowDays: 7,
      },
      now
    );

    expect(nudges.length).toBe(0);
  });

  it('supports experiment tie-break by merchant name', () => {
    const milestones = [
      makeMilestone({
        id: 21,
        userCardId: 401,
        currentValue: 10000,
        thresholdValue: 100000,
        periodEnd: addDays(now, 4),
        description: 'Alpha',
      }),
      makeMilestone({
        id: 22,
        userCardId: 402,
        currentValue: 10000,
        thresholdValue: 100000,
        periodEnd: addDays(now, 4),
        description: 'Zulu',
      }),
    ];

    const nudges = buildMilestoneNudges(
      milestones,
      {
        orderVariant: 'urgency_then_merchant',
        merchantNameByMilestoneId: {
          21: 'Zepto',
          22: 'Amazon',
        },
        cardNameByUserCardId: { 401: 'Card Z', 402: 'Card A' },
        dedupeByCard: false,
        limit: 2,
      },
      now
    );

    expect(nudges.map((item) => item.milestoneId)).toEqual([22, 21]);
  });
});
