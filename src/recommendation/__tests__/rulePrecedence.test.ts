import { getRecommendations } from '../engine';
import type { RecommendationInput, UserCardWithDetails } from '../types';
import type { MerchantRewardMatrix, RewardRule, UserCustomRewardRule } from '@/db/schema';

const card = (over: Partial<UserCardWithDetails> = {}): UserCardWithDetails => ({
  id: 1,
  userId: 1,
  cardDbId: 101,
  displayName: 'Test Card',
  last4Digits: '1234',
  network: 'Visa',
  isActive: true,
  customRewards: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  issuer: 'HDFC',
  cardName: 'Test',
  annualFee: 0,
  ...over,
});

const baseRule = (over: Partial<RewardRule> = {}): RewardRule => ({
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
  ...over,
});

const matrixRule = (over: Partial<MerchantRewardMatrix> = {}): MerchantRewardMatrix => ({
  id: 1,
  source: 'kimi_workbook',
  issuer: 'HDFC',
  cardName: 'Test',
  cardId: 101,
  merchantKey: 'swiggy',
  merchantLabel: 'Swiggy',
  channel: 'online',
  rate: 0.08,
  pointValue: 1,
  capText: null,
  rawEarnRate: '8%',
  parseStatus: 'parsed',
  isScoreable: true,
  priority: 999,
  metadata: null,
  createdAt: new Date(),
  ...over,
});

const customRule = (over: Partial<UserCustomRewardRule> = {}): UserCustomRewardRule => ({
  id: 1,
  userCardId: 1,
  merchantKey: 'swiggy',
  merchantLabel: 'Swiggy',
  channel: 'any',
  rate: 0.05,
  pointValue: 1,
  capType: null,
  capAmount: null,
  notes: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  ...over,
});

const input = (userCards: UserCardWithDetails[]): RecommendationInput => ({
  merchantName: 'Swiggy',
  merchantCategory: 'dining',
  channel: 'online',
  amount: 1000,
  userCards,
});

const top = (r: ReturnType<typeof getRecommendations>) => r.recommendations[0];

describe('rule precedence and early returns', () => {
  it('base-only: scores from the base rule', () => {
    const r = getRecommendations(input([card()]), [baseRule()]);
    expect(top(r).explainability.ruleSource).toBe('db_base');
    expect(top(r).reward.effectiveRate).toBe(0.01);
  });

  it('matrix-only: a linked card with no DB rules still scores from the matrix', () => {
    const r = getRecommendations(input([card()]), [], [matrixRule()]);
    expect(r.missingRuleCards).toHaveLength(0);
    expect(top(r).explainability.ruleSource).toBe('merchant_matrix');
    expect(top(r).reward.effectiveRate).toBe(0.08);
  });

  it('custom-only: a linked card with no DB rules scores from the saved custom rule', () => {
    const r = getRecommendations(input([card()]), [], [], [customRule()]);
    expect(r.missingRuleCards).toHaveLength(0);
    expect(top(r).explainability.ruleSource).toBe('custom_fallback');
    expect(top(r).reward.effectiveRate).toBe(0.05);
  });

  it('conflict: matrix beats base and is not added to it', () => {
    const r = getRecommendations(input([card()]), [baseRule()], [matrixRule()]);
    expect(top(r).explainability.ruleSource).toBe('merchant_matrix');
    expect(top(r).reward.effectiveRate).toBe(0.08);
  });

  it('conflict: the rate the user saved beats matrix, category and base rates', () => {
    const dining = baseRule({ id: 2, category: 'dining', rate: 0.09 });
    const r = getRecommendations(input([card()]), [baseRule(), dining], [matrixRule()], [customRule()]);
    expect(top(r).explainability.ruleSource).toBe('custom_fallback');
    expect(top(r).reward.effectiveRate).toBe(0.05);
    expect(top(r).confidence).toMatchObject({ band: 'medium', reasons: expect.arrayContaining(['rate you saved']) });
  });

  it('exclusion: an excluded merchant cannot be boosted by matrix or custom rules', () => {
    const excluded = baseRule({ exclusions: { merchantKeys: ['swiggy'] } });
    const r = getRecommendations(input([card()]), [excluded], [matrixRule()], [customRule()]);
    expect(r.recommendations).toHaveLength(0);
    expect(r.missingRuleCards).toHaveLength(1);
  });

  it('exclusion on a category rule blocks matrix but falls back to the base rule', () => {
    const rules = [
      baseRule(),
      baseRule({ id: 2, category: 'dining', rate: 0.03, exclusions: { merchantKeys: ['swiggy'] } }),
    ];
    const r = getRecommendations(input([card()]), rules, [matrixRule()]);
    expect(top(r).explainability.ruleSource).toBe('db_base');
    expect(top(r).reward.effectiveRate).toBe(0.01);
  });

  it('missing link: matrix rows need a linked card; unlinked cards are reported missing', () => {
    const r = getRecommendations(input([card({ cardDbId: null })]), [], [matrixRule()]);
    expect(r.recommendations).toHaveLength(0);
    expect(r.missingRuleCards).toHaveLength(1);
  });

  it('wrong channel: a matrix rule for another channel gives no boost', () => {
    const r = getRecommendations(input([card()]), [baseRule()], [matrixRule({ channel: 'pos' })]);
    expect(top(r).explainability.ruleSource).toBe('db_base');
  });

  it('no rule at all: card is reported missing, never scored', () => {
    const r = getRecommendations(input([card()]), []);
    expect(r.recommendations).toHaveLength(0);
    expect(r.missingRuleCards).toHaveLength(1);
  });

  it('exclusion guard ignores rules that do not apply on this channel', () => {
    const offlineOnlyExcluded = baseRule({
      id: 3, category: 'dining', channels: ['offline'], exclusions: { merchantKeys: ['swiggy'] },
    });
    const r = getRecommendations(input([card()]), [baseRule(), offlineOnlyExcluded], [matrixRule()]);
    expect(top(r).explainability.ruleSource).toBe('merchant_matrix');
  });
});
