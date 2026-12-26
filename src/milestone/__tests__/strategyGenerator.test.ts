import type { Merchant } from '@/db/schema';
import {
  buildMilestoneStrategyActions,
  buildStrategyMerchantSearchRoute,
} from '@/milestone/strategyGenerator';
import type { MilestoneForecast } from '@/milestone/forecast';

function makeForecast(overrides: Partial<MilestoneForecast>): MilestoneForecast {
  return {
    milestoneId: 1,
    userCardId: 10,
    description: 'Spend on dining this month',
    currentValue: 15000,
    thresholdValue: 60000,
    remainingValue: 45000,
    daysRemaining: 10,
    elapsedDays: 20,
    totalDays: 30,
    paceRequiredPerDay: 4500,
    paceCurrentPerDay: 750,
    projectedFinalValue: 22500,
    projectedGap: 37500,
    completionProbability: 0.35,
    riskLevel: 'at_risk',
    ...overrides,
  };
}

function makeMerchant(overrides: Partial<Merchant>): Merchant {
  return {
    id: 1,
    name: 'Swiggy',
    searchAliases: ['swiggy'],
    primaryCategory: 'dining',
    secondaryCategories: null,
    defaultChannel: 'online',
    channelSupport: { online: true, upi: true },
    metadata: null,
    ...overrides,
  };
}

describe('buildMilestoneStrategyActions', () => {
  it('uses a matching recent merchant when category is detected', () => {
    const forecasts = [
      makeForecast({ description: 'Spend on dining this month', userCardId: 100 }),
    ];
    const recents = [
      makeMerchant({ id: 77, name: 'Swiggy', primaryCategory: 'dining', defaultChannel: 'online' }),
      makeMerchant({ id: 55, name: 'Instamart', primaryCategory: 'groceries', defaultChannel: 'online' }),
    ];

    const actions = buildMilestoneStrategyActions({
      forecasts,
      recents,
      cardNameByUserCardId: { 100: 'HDFC Infinia' },
      limit: 2,
    });

    expect(actions).toHaveLength(1);
    expect(actions[0].merchantName).toBe('Swiggy');
    expect(actions[0].merchantId).toBe(77);
    expect(actions[0].cardName).toBe('HDFC Infinia');
    expect(actions[0].searchQuery).toContain('Swiggy');
    expect(actions[0].searchQuery).toContain('Online');
  });

  it('falls back to default merchant names when recents are empty', () => {
    const forecasts = [
      makeForecast({
        milestoneId: 2,
        description: 'Travel spend target for this quarter',
        riskLevel: 'watch',
        remainingValue: 24000,
      }),
    ];

    const actions = buildMilestoneStrategyActions({
      forecasts,
      recents: [],
      cardNameByUserCardId: {},
    });

    expect(actions).toHaveLength(1);
    expect(actions[0].merchantName).toBe('MakeMyTrip');
    expect(actions[0].merchantId).toBeNull();
    expect(actions[0].merchantCategory).toBe('travel');
  });
});

describe('buildStrategyMerchantSearchRoute', () => {
  it('includes q, source, and merchant id when available', () => {
    const strategy = buildMilestoneStrategyActions({
      forecasts: [makeForecast({ milestoneId: 99 })],
      recents: [makeMerchant({ id: 123 })],
      limit: 1,
    })[0];

    const route = buildStrategyMerchantSearchRoute(strategy);
    expect(route).toContain('/(tabs)/merchant-search?q=');
    expect(route).toContain('source=strategy');
    expect(route).toContain('merchantId=123');
  });
});
