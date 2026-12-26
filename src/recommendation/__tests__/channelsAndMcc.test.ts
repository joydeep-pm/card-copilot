import { canonicalChannel } from '../channels';
import { resolveMerchantMcc } from '../merchantMcc';
import { getRecommendations } from '../engine';
import type { RecommendationInput, UserCardWithDetails } from '../types';
import type { MerchantRewardMatrix, RewardRule } from '@/db/schema';

const card: UserCardWithDetails = {
  id: 1, userId: 1, cardDbId: 101, displayName: 'Test Card', last4Digits: '1234', network: 'Visa',
  isActive: true, customRewards: null, createdAt: new Date(), updatedAt: new Date(),
  issuer: 'HDFC', cardName: 'Test', annualFee: 0,
};
const rule = (over: Partial<RewardRule> = {}): RewardRule => ({
  id: 1, cardId: 101, category: 'base', channels: ['online', 'offline'], rate: 0.01, pointValue: 1,
  capType: null, capAmount: null, priority: 0, exclusions: null, ...over,
});
const matrix = (over: Partial<MerchantRewardMatrix> = {}): MerchantRewardMatrix => ({
  id: 1, source: 'kimi_workbook', issuer: 'HDFC', cardName: 'Test', cardId: 101, merchantKey: 'croma',
  merchantLabel: 'Croma', channel: 'pos', rate: 0.05, pointValue: 1, capText: null, rawEarnRate: '5%',
  parseStatus: 'parsed', isScoreable: true, priority: 999, metadata: null, createdAt: new Date(), ...over,
});
const input = (over: Partial<RecommendationInput> = {}): RecommendationInput => ({
  merchantName: 'Croma', merchantCategory: 'electronics', channel: 'offline', amount: 1000,
  userCards: [card], ...over,
});

describe('channel vocabulary', () => {
  it('treats pos as offline and keeps app, online and upi distinct', () => {
    expect(canonicalChannel('POS')).toBe('offline');
    expect(canonicalChannel(' offline ')).toBe('offline');
    expect(canonicalChannel('app')).toBe('app');
    expect(canonicalChannel('online')).toBe('online');
    expect(canonicalChannel('upi')).toBe('upi');
  });

  it('applies a pos matrix row to an offline transaction', () => {
    const r = getRecommendations(input(), [rule()], [matrix()]);
    expect(r.recommendations[0].explainability.ruleSource).toBe('merchant_matrix');
  });

  it('does not apply an online matrix row to an app transaction', () => {
    const r = getRecommendations(input({ channel: 'app' }), [rule({ channels: ['app', 'online'] })], [matrix({ channel: 'online' })]);
    expect(r.recommendations[0].explainability.ruleSource).toBe('db_base');
  });

  it('gives no boost for an unsupported channel', () => {
    const r = getRecommendations(input({ channel: 'wire' }), [rule()], [matrix()]);
    expect(r.recommendations).toHaveLength(0);
  });

  it('honours a pos exclusion for an offline transaction', () => {
    const r = getRecommendations(input(), [rule({ exclusions: { channels: ['pos'] } })], [matrix()]);
    expect(r.recommendations).toHaveLength(0);
  });
});

describe('merchant MCC', () => {
  it('reads only a single explicit 4-digit merchant MCC', () => {
    expect(resolveMerchantMcc({ mcc: '5732' })).toBe('5732');
    expect(resolveMerchantMcc({ mcc: 5732 })).toBe('5732');
    expect(resolveMerchantMcc('{"mcc":"5732"}')).toBe('5732');
  });

  it('never invents or guesses an MCC', () => {
    expect(resolveMerchantMcc(null)).toBeNull();
    expect(resolveMerchantMcc({})).toBeNull();
    expect(resolveMerchantMcc({ mcc: '57' })).toBeNull();
    expect(resolveMerchantMcc({ mcc: ['5732', '5734'] })).toBeNull();
    expect(resolveMerchantMcc({ commonMccs: ['5732'] })).toBeNull();
    expect(resolveMerchantMcc('not json')).toBeNull();
  });

  it('matching MCC selects the accelerator, excluded MCC removes it, unknown MCC leaves base', () => {
    const rules = [rule(), rule({ id: 2, category: 'mcc:5732', rate: 0.04 })];
    const match = getRecommendations(input({ merchantMcc: '5732' }), rules);
    expect(match.recommendations[0].reward.effectiveRate).toBe(0.04);

    const excluded = getRecommendations(
      input({ merchantMcc: '5732' }),
      [rule(), rule({ id: 2, category: 'mcc:5732', rate: 0.04, exclusions: { mccs: ['5732'] } })]
    );
    expect(excluded.recommendations[0].reward.effectiveRate).toBe(0.01);

    const unknown = getRecommendations(input({ merchantMcc: null }), rules);
    expect(unknown.recommendations[0].reward.effectiveRate).toBe(0.01);
  });
});
