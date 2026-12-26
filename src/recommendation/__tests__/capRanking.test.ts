import { getRecommendations } from '../engine';
import type { RecommendationInput, UserCardWithDetails } from '../types';
import type { RewardRule } from '@/db/schema';

const mk = (id: number, dbId: number, name: string): UserCardWithDetails => ({
  id, userId: 1, cardDbId: dbId, displayName: name, last4Digits: '0000', network: 'Visa', isActive: true,
  customRewards: null, createdAt: new Date(), updatedAt: new Date(), issuer: 'X', cardName: name, annualFee: 0,
});
const capped = mk(1, 101, 'Capped Card');
const plain = mk(2, 102, 'Plain Card');

const rule = (cardId: number, rate: number, over: Partial<RewardRule> = {}): RewardRule => ({
  id: cardId, cardId, category: 'dining', channels: ['online'], rate, pointValue: 1,
  capType: null, capAmount: null, priority: 0, exclusions: null, ...over,
});
const monthlyCap = rule(101, 0.1, { capType: 'monthly', capAmount: 5000 });
const plainRule = rule(102, 0.02);

const input = (amount: number, usage?: number): RecommendationInput => ({
  merchantCategory: 'dining',
  channel: 'online',
  amount,
  userCards: [capped, plain],
  capUsageByUserCardId: usage === undefined ? undefined : { 1: { monthly: usage, quarterly: usage, annual: usage } },
});
const winner = (r: ReturnType<typeof getRecommendations>) => r.recommendations[0].cardName;

describe('cap-aware ranking', () => {
  it('below the cap: the higher rate wins', () => {
    expect(winner(getRecommendations(input(1000, 0), [monthlyCap, plainRule]))).toBe('Capped Card');
  });

  it('crossing the cap: only the remaining headroom earns the capped rate', () => {
    const r = getRecommendations(input(4000, 3000), [monthlyCap, plainRule]);
    const c = r.recommendations.find((x) => x.cardName === 'Capped Card')!;
    expect(c.reward.cashValue).toBe(200);
  });

  it('exhausted cap: the capped card earns nothing extra and must not outrank an uncapped card', () => {
    const r = getRecommendations(input(1000, 5000), [monthlyCap, plainRule]);
    const c = r.recommendations.find((x) => x.cardName === 'Capped Card')!;
    expect(c.reward.cashValue).toBe(0);
    expect(winner(r)).toBe('Plain Card');
  });

  it('after a reset (usage back to zero) the capped card wins again', () => {
    expect(winner(getRecommendations(input(1000, 0), [monthlyCap, plainRule]))).toBe('Capped Card');
  });

  it('zero spend: no NaN, no crash, stable order', () => {
    const r = getRecommendations(input(0, 0), [monthlyCap, plainRule]);
    for (const rec of r.recommendations) {
      expect(Number.isFinite(rec.reward.cashValue)).toBe(true);
    }
    expect(r.recommendations).toHaveLength(2);
  });

  it('exact tie is broken deterministically by card name', () => {
    const a = rule(101, 0.03);
    const b = rule(102, 0.03);
    const r = getRecommendations(input(1000, 0), [a, b]);
    expect(r.recommendations.map((x) => x.cardName)).toEqual(['Capped Card', 'Plain Card']);
  });

  it('unknown cap usage is flagged as an assumption, not treated as verified headroom', () => {
    const r = getRecommendations(input(1000), [monthlyCap, plainRule]);
    const c = r.recommendations.find((x) => x.cardName === 'Capped Card')!;
    expect(c.explainability.assumptions).toContain('cap_usage_unknown');
    expect(c.confidence.band).not.toBe('high');
  });

  it('spend outside the capped category does not use up its cap', () => {
    const period = (monthly: number) => ({ monthly, quarterly: monthly, annual: monthly });
    const r = getRecommendations({
      ...input(1000),
      capUsageByUserCardId: { 1: { ...period(5000), byCategory: { travel: period(5000) }, byMerchant: {} } },
    }, [monthlyCap, plainRule]);
    expect(winner(r)).toBe('Capped Card');
  });

  it('states that a monthly cap is tracked by calendar month', () => {
    const r = getRecommendations(input(1000, 0), [monthlyCap, plainRule]);
    expect(r.recommendations[0].explainability.assumptions).toContain('calendar_period_assumed');
  });

  it('counts spend logged under an alias towards a merchant cap', () => {
    const period = { monthly: 5000, quarterly: 5000, annual: 5000 };
    const custom = {
      id: 1, userCardId: 1, merchantKey: 'amazon', merchantLabel: 'Amazon', channel: 'any', rate: 0.1, pointValue: 1,
      capType: 'monthly', capAmount: 5000, notes: null, createdAt: new Date(), updatedAt: new Date(),
    };
    const r = getRecommendations({
      ...input(1000),
      merchantName: 'Amazon India',
      capUsageByUserCardId: { 1: { ...period, byCategory: {}, byMerchant: { 'amazon india': period } } },
    }, [plainRule], [], [custom]);
    expect(winner(r)).toBe('Plain Card');
  });
});
