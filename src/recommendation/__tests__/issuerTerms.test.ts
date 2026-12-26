import fs from 'node:fs';
import path from 'node:path';
import { resolveMerchantSpend, TAGGED_MERCHANT_KEYS, UNCLEAR_MERCHANTS } from '@/catalogue/merchantSpend';
import { findPilotTerms, PILOT_TERMS } from '@/catalogue/pilotTerms';
import type { TransactionLog } from '@/db/operations/transactions';
import type { RewardRule, UserCustomRewardRule } from '@/db/schema';
import { getRecommendations } from '../engine';
import { normalizeMerchantKey } from '../merchantKey';
import type { RecommendationInput, UserCardWithDetails } from '../types';

const dataDir = path.join(__dirname, '../../../assets/data');
const read = (file: string) => JSON.parse(fs.readFileSync(path.join(dataDir, file), 'utf8'));
const merchants = read('merchants.json').merchants as { name: string; primary_category: string }[];
const catalogue = read('cards.json').cards as { issuer: string; card_name: string }[];

const CARDS = {
  premier: ['HSBC', 'HSBC Premier'],
  travelone: ['HSBC', 'TravelOne'],
  atlas: ['Axis Bank', 'Atlas'],
  emeralde: ['ICICI Bank', 'Emeralde Private Metal'],
  plain: ['Other Bank', 'Plain'],
} as const;
type CardKey = keyof typeof CARDS;
const IDS = Object.keys(CARDS) as CardKey[];
const card = (key: CardKey): UserCardWithDetails => ({
  id: IDS.indexOf(key) + 1, userId: 1, cardDbId: 100 + IDS.indexOf(key), displayName: key, last4Digits: null, network: 'Visa',
  isActive: true, customRewards: null, createdAt: new Date(), updatedAt: new Date(), issuer: CARDS[key][0], cardName: CARDS[key][1], annualFee: 0,
});
const flatRule = (key: CardKey, rate: number): RewardRule => ({
  id: 1, cardId: 100 + IDS.indexOf(key), category: 'all', channels: ['online', 'offline', 'app', 'upi', 'pos'], rate, pointValue: 1,
  capType: null, capAmount: null, priority: 1, exclusions: null,
});
const categoryOf = (name: string) => merchants.find((merchant) => merchant.name === name)!.primary_category;
const paid = (key: CardKey, merchantName: string, amount: number, loggedAt = Date.now()): TransactionLog => ({
  id: `${merchantName}-${amount}-${loggedAt}`, userId: 1, merchantId: null, merchantName, merchantCategory: categoryOf(merchantName),
  channel: 'online', amount, recommendedUserCardId: null, recommendedCardName: '', usedUserCardId: IDS.indexOf(key) + 1,
  usedCardName: key, expectedRewardValue: 0, expectedRewardRate: 0, loggedAt,
});
function recommend(keys: CardKey[], merchantName: string, amount: number, over: Partial<RecommendationInput> = {}, rules: RewardRule[] = [], custom: UserCustomRewardRule[] = []) {
  return getRecommendations({
    merchantName, merchantCategory: categoryOf(merchantName), channel: 'online', amount, userCards: keys.map(card), ...over,
  }, rules, [], custom);
}
const points = (key: CardKey, merchantName: string, amount: number, over: Partial<RecommendationInput> = {}) =>
  recommend([key], merchantName, amount, over).recommendations[0]?.reward.nativeReward;

describe('merchant spend types', () => {
  it('types every shipped merchant except the ones listed as unclear', () => {
    const untyped = merchants.filter((m) => !resolveMerchantSpend(m.name)).map((m) => m.name);
    expect(untyped.sort()).toEqual([...UNCLEAR_MERCHANTS].sort());
    expect(merchants).toHaveLength(207);
  });

  it('gives no type to a merchant it does not know, whatever category came with it', () => {
    expect(resolveMerchantSpend('RAMESH PROPERTY SERVICES')).toBeNull();
    const r = getRecommendations({
      merchantName: 'RAMESH PROPERTY SERVICES', merchantCategory: 'online-shopping', channel: 'online', amount: 1000, userCards: [card('atlas')],
    }, []);
    expect(r.recommendations).toHaveLength(0);
  });

  it('ignores a wrong category left over from parsing', () => {
    expect(points('atlas', 'Tata Power', 1000, { merchantCategory: 'online-shopping' })).toBe(0);
  });

  it('names only merchants that exist', () => {
    const known = new Set(merchants.map((m) => normalizeMerchantKey(m.name)));
    expect(TAGGED_MERCHANT_KEYS.filter((key) => !known.has(key))).toEqual([]);
  });
});

describe('connected cards', () => {
  it('connects exactly the eight catalogue entries for the four products', () => {
    const connected = catalogue.filter((c) => findPilotTerms(c.issuer, c.card_name)).map((c) => `${c.issuer}|${c.card_name}`);
    expect(connected.sort()).toEqual(PILOT_TERMS.flatMap((t) => t.catalogueNames.map((name) => `${t.issuer}|${name}`)).sort());
    expect(connected).toHaveLength(8);
  });

  it.each<[CardKey, string, number, number]>([
    ['premier', 'Swiggy', 1000, 30],
    ['premier', 'Indian Oil', 1000, 0],
    ['travelone', 'Swiggy', 1000, 20],
    ['travelone', 'MakeMyTrip', 1000, 40],
    ['travelone', 'Tanishq', 1000, 0],
    ['atlas', 'Swiggy', 1000, 20],
    ['atlas', 'IndiGo', 1000, 50],
    ['atlas', 'MakeMyTrip', 1000, 20],
    ['atlas', 'Airtel', 1000, 0],
    ['emeralde', 'Swiggy', 1000, 30],
    ['emeralde', 'NoBroker', 1000, 0],
    ['premier', 'Swiggy', 190, 5.7],
    ['atlas', 'Swiggy', 190, 2],
    ['emeralde', 'Netflix', 100000, 1000],
    ['emeralde', 'BigBasket', 100000, 1000],
    ['emeralde', 'Airtel', 100000, 1000],
  ])('%s at %s: spend %d earns %d', (key, merchant, amount, expected) => {
    expect(points(key, merchant, amount)).toBeCloseTo(expected, 6);
  });

  it('gives no estimate when the merchant type or channel is not covered, even with a shipped rate', () => {
    for (const [merchant, channel] of [['Paytm', 'online'], ['Swiggy', 'upi']]) {
      const r = recommend(['emeralde'], merchant, 1000, { channel }, [flatRule('emeralde', 0.03)]);
      expect(r.recommendations).toHaveLength(0);
      expect(r.missingRuleCards).toHaveLength(1);
    }
    expect(points('emeralde', 'IRCTC', 1000)).toBeUndefined();
    expect(points('atlas', 'Netflix', 1000)).toBeUndefined();
  });

  it('uses the terms instead of the unsourced shipped rate', () => {
    const r = recommend(['atlas'], 'Airtel', 1000, {}, [flatRule('atlas', 0.1)]);
    expect(r.recommendations[0]).toMatchObject({
      explanation: 'The bank gives no reward on this kind of spend.',
      explainability: { ruleSource: 'issuer_terms' },
      reward: { cashValue: 0 },
    });
  });

  it('ranks by the value earned and sends excluded cards last', () => {
    expect(recommend(['atlas', 'premier', 'travelone'], 'IndiGo', 10000).recommendations.map((r) => r.reward.cashValue))
      .toEqual([500, 400, 300]);
    const fuel = recommend(['atlas', 'plain'], 'Indian Oil', 1000, {}, [flatRule('plain', 0.005)]);
    expect(fuel.recommendations.map((r) => r.cardName)).toEqual(['Plain', 'Atlas']);
  });

  it('does not let a milestone or promo lift an excluded card', () => {
    const milestone = {
      id: 1, userCardId: 3, milestoneDefId: 1, period: 'x', periodStart: new Date(Date.now() - 1e9), periodEnd: new Date(Date.now() + 1e9),
      currentValue: 280000, thresholdValue: 300000, isAchieved: false, lastUpdated: new Date(), type: 'spend_threshold', threshold: 300000,
      bonusType: 'points', bonusValue: 7500, periodType: 'annual', description: 'x', cardId: 102,
    } as NonNullable<RecommendationInput['milestones']>[number];
    const promo = { bonusRate: 0.05, confidence: 1, expiresAt: new Date(Date.now() + 1e9).toISOString(), expiresInDays: 5, reasons: [] };
    const r = recommend(['atlas', 'plain'], 'Indian Oil', 2000, { milestones: [milestone], activePromoOffer: promo }, [flatRule('plain', 0.005)]);
    expect(r.recommendations.map((x) => x.cardName)).toEqual(['Plain', 'Atlas']);
    expect(r.recommendations[1].reward).toMatchObject({ cashValue: 0, promoBoostRate: null, milestoneProximity: 0 });
  });

  it('does not nudge towards a bank milestone the spend will not count for', () => {
    const saved = {
      id: 1, userCardId: 3, merchantKey: 'indian oil', merchantLabel: 'Indian Oil', channel: 'any', rate: 0.01, pointValue: 1,
      capType: null, capAmount: null, notes: null, createdAt: new Date(), updatedAt: new Date(),
    };
    const milestone = (bonusType: string) => ({
      id: 1, userCardId: 3, milestoneDefId: 1, period: 'x', periodStart: new Date(Date.now() - 1e9), periodEnd: new Date(Date.now() + 1e9),
      currentValue: 280000, thresholdValue: 300000, isAchieved: false, lastUpdated: new Date(), type: 'spend_threshold', threshold: 300000,
      bonusType, bonusValue: 1, periodType: 'annual' as const, description: 'x', cardId: 102,
    });
    const proximity = (bonusType: string) =>
      recommend(['atlas'], 'Indian Oil', 2000, { milestones: [milestone(bonusType)] }, [], [saved]).recommendations[0].reward.milestoneProximity;
    expect(proximity('points')).toBe(0);
    expect(proximity('tracking_goal')).toBeGreaterThan(0);
  });

  it('lets a saved rate win', () => {
    const saved: UserCustomRewardRule = {
      id: 1, userCardId: 3, merchantKey: 'swiggy', merchantLabel: 'Swiggy', channel: 'any', rate: 0.07, pointValue: 1,
      capType: null, capAmount: null, notes: null, createdAt: new Date(), updatedAt: new Date(),
    };
    expect(recommend(['atlas'], 'Swiggy', 1000, {}, [], [saved]).recommendations[0].explainability.ruleSource).toBe('custom_fallback');
  });

  it('says what it assumes', () => {
    const assumed = (key: CardKey, merchant = 'Swiggy') => recommend([key], merchant, 1000).recommendations[0];
    expect(assumed('atlas').explainability.assumptions).not.toContain('point_value_assumed');
    expect(assumed('travelone').explainability.assumptions).toContain('point_value_assumed');
    expect(assumed('atlas').explanation).toContain('2 miles/₹100');
    expect(assumed('atlas').confidence.band).toBe('medium');
    expect(assumed('atlas', 'IndiGo').explainability.assumptions).toContain('cap_usage_unknown');
  });
});

describe('caps from logged spend', () => {
  const now = new Date();
  const lastMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime() - 1;

  it('counts this month only, on this card only', () => {
    const spent = (key: CardKey, loggedAt?: number) => ({ transactions: [paid(key, 'IndiGo', 200000, loggedAt)] });
    expect(points('atlas', 'IndiGo', 10000, spent('atlas'))).toBeCloseTo(200, 6);
    expect(points('atlas', 'IndiGo', 10000, spent('atlas', lastMonth))).toBeCloseTo(500, 6);
    expect(points('atlas', 'IndiGo', 10000, spent('premier'))).toBeCloseTo(500, 6);
  });

  it('pools Premier restricted spend but keeps ICICI categories apart', () => {
    expect(points('premier', 'LIC', 20000, { transactions: [paid('premier', 'Tata Power', 90000)] })).toBeCloseTo(300, 6);
    const icici = { transactions: [paid('emeralde', 'BigBasket', 100000)] };
    expect(points('emeralde', 'BigBasket', 10000, icici)).toBeCloseTo(0, 6);
    expect(points('emeralde', 'Airtel', 10000, icici)).toBeCloseTo(300, 6);
  });

  it('says usage is unknown when some logged spend could not be typed', () => {
    const r = recommend(['premier'], 'LIC', 20000, { transactions: [paid('premier', 'Paytm', 90000)] });
    expect(r.recommendations[0].explainability.assumptions).toContain('cap_usage_unknown');
  });

  it('counts only bonus points towards the TravelOne cap', () => {
    // 24,95,000 earns 49,900 bonus points, leaving 100.
    const r = points('travelone', 'IndiGo', 10000, { transactions: [paid('travelone', 'IndiGo', 2495000)] });
    expect(r).toBeCloseTo(300, 6);
  });
});
