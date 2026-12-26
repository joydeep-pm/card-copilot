import { getRecommendations } from '@/recommendation/engine';
import type { RecommendationInput, UserCardWithDetails } from '@/recommendation/types';
import type { RewardRule } from '@/db/schema';

function makeCard(cardDbId: number, cardName: string): UserCardWithDetails {
  const now = new Date();
  return {
    id: cardDbId,
    userId: 1,
    cardDbId,
    displayName: cardName,
    last4Digits: null,
    network: 'Visa',
    isActive: true,
    customRewards: null,
    createdAt: now,
    updatedAt: now,
    issuer: 'Test Bank',
    cardName,
    annualFee: 0,
  };
}

describe('recommendation engine MCC exclusions', () => {
  it('skips category rule when MCC exclusion matches and falls back to base rule', () => {
    const input: RecommendationInput = {
      merchantName: 'Swiggy',
      merchantCategory: 'dining',
      merchantMcc: '5812',
      channel: 'online',
      amount: 1000,
      userCards: [makeCard(101, 'Card A')],
      milestones: [],
    };

    const rules = [
      {
        id: 1,
        cardId: 101,
        category: 'base',
        channels: ['online', 'offline'],
        rate: 0.01,
        pointValue: 1,
        capType: null,
        capAmount: null,
        priority: 0,
        exclusions: null,
      },
      {
        id: 2,
        cardId: 101,
        category: 'dining',
        channels: ['online'],
        rate: 0.05,
        pointValue: 1,
        capType: null,
        capAmount: null,
        priority: 10,
        exclusions: { mccs: ['5812'] },
      },
    ] as unknown as RewardRule[];

    const result = getRecommendations(input, rules, [], []);
    expect(result.recommendations).toHaveLength(1);
    expect(result.recommendations[0].reward.effectiveRate).toBe(0.01);
    expect(result.recommendations[0].explainability.matchedCategory).toBe('base');
  });
});

