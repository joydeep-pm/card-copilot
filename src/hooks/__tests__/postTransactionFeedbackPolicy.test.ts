import type { CardRecommendation } from '@/recommendation/types';
import type { PostTransactionContext } from '@/hooks/postTransactionFeedbackUtils';
import { assessPostTransactionFeedbackDecision } from '@/hooks/postTransactionFeedbackPolicy';

function makeContext(overrides: Partial<PostTransactionContext> = {}): PostTransactionContext {
  return {
    eventId: 1,
    merchantId: 10,
    merchantName: 'Swiggy',
    merchantCategory: 'dining',
    channel: 'online',
    amount: 1000,
    source: 'sms',
    eventTimestamp: new Date('2026-02-24T10:00:00.000Z'),
    ...overrides,
  };
}

function makeRecommendation(cashValue: number): CardRecommendation {
  return {
    userCardId: 1,
    cardDbId: 100,
    cardName: 'Test Card',
    issuer: 'Bank',
    network: 'Visa',
    rank: 1,
    reward: {
      baseRate: 0.01,
      categoryRate: 0.05,
      channelMultiplier: 5,
      effectiveRate: 0.05,
      rewardType: 'cashback',
      pointValue: 1,
      nativeReward: cashValue,
      cashValue,
      isNearCap: false,
      isAtCap: false,
      capAmount: null,
      capType: null,
      currentCapUsage: null,
      promoBoostRate: null,
      promoExpiresAt: null,
      promoExpiresInDays: null,
      promoConfidence: null,
      milestoneProximity: 0,
      milestoneProgressPct: 0,
      milestoneRemaining: 0,
      milestoneBonusValue: 0,
      milestoneDescription: null,
    },
    explanation: '',
    expandedDetail: '',
    confidence: { score: 0.8, band: 'high', reasons: [] },
    explainability: {
      ruleSource: 'db_category_channel',
      matchedCategory: 'dining',
      matchedChannel: 'online',
      capApplied: false,
      assumptions: [],
    },
  };
}

describe('postTransactionFeedbackPolicy', () => {
  it('suppresses stale events', () => {
    const decision = assessPostTransactionFeedbackDecision({
      context: makeContext({ eventTimestamp: new Date('2026-02-20T00:00:00.000Z') }),
      topRecommendation: makeRecommendation(120),
      now: new Date('2026-02-24T12:00:00.000Z'),
    });
    expect(decision.shouldShow).toBe(false);
    expect(decision.reason).toBe('stale_event');
  });

  it('suppresses during cooldown', () => {
    const decision = assessPostTransactionFeedbackDecision({
      context: makeContext(),
      topRecommendation: makeRecommendation(120),
      now: new Date('2026-02-24T12:00:00.000Z'),
      lastShownAt: new Date('2026-02-24T11:00:00.000Z'),
      cooldownMinutes: 90,
    });
    expect(decision.shouldShow).toBe(false);
    expect(decision.reason).toBe('cooldown_active');
  });

  it('suppresses low uplift recommendations', () => {
    const decision = assessPostTransactionFeedbackDecision({
      context: makeContext(),
      topRecommendation: makeRecommendation(8),
      now: new Date('2026-02-24T12:00:00.000Z'),
      minUpliftInr: 20,
    });
    expect(decision.shouldShow).toBe(false);
    expect(decision.reason).toBe('low_estimated_uplift');
  });

  it('shows when fresh, outside cooldown, and uplift is meaningful', () => {
    const decision = assessPostTransactionFeedbackDecision({
      context: makeContext(),
      topRecommendation: makeRecommendation(75),
      now: new Date('2026-02-24T12:00:00.000Z'),
      lastShownAt: new Date('2026-02-24T08:00:00.000Z'),
    });
    expect(decision.shouldShow).toBe(true);
    expect(decision.reason).toBe('show');
    expect(decision.estimatedUplift).toBe(75);
    expect(decision.policyVersion).toMatch(/^ico19-/);
  });
});
