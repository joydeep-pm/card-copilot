import type { Merchant } from '@/db/schema';
import { categorizeMerchantHybrid } from '@/db/operations/merchantCategorization';

function fixtureMerchant(input: {
  id: number;
  name: string;
  primaryCategory: string;
  aliases?: string[];
}): Merchant {
  return {
    id: input.id,
    name: input.name,
    searchAliases: input.aliases ?? [],
    primaryCategory: input.primaryCategory,
    secondaryCategories: [],
    defaultChannel: 'any',
    channelSupport: {},
    metadata: null,
  };
}

describe('categorizeMerchantHybrid', () => {
  const merchants: Merchant[] = [
    fixtureMerchant({
      id: 1,
      name: 'Swiggy',
      primaryCategory: 'dining',
      aliases: ['swiggy app', 'swiggy instamart'],
    }),
    fixtureMerchant({
      id: 2,
      name: 'Amazon',
      primaryCategory: 'online-shopping',
      aliases: ['amazon pay', 'amazon shopping'],
    }),
    fixtureMerchant({
      id: 3,
      name: 'BookMyShow',
      primaryCategory: 'entertainment',
      aliases: ['bms'],
    }),
  ];

  it('returns exact name match with high confidence', () => {
    const result = categorizeMerchantHybrid({
      merchantLabel: 'Swiggy',
      merchantsList: merchants,
    });

    expect(result.merchantId).toBe(1);
    expect(result.merchantName).toBe('Swiggy');
    expect(result.merchantCategory).toBe('dining');
    expect(result.method).toBe('exact_name');
    expect(result.categorySource).toBe('merchant_db');
    expect(result.confidence).toBeGreaterThanOrEqual(0.95);
  });

  it('returns exact alias match when alias is provided', () => {
    const result = categorizeMerchantHybrid({
      merchantLabel: 'amazon pay',
      merchantsList: merchants,
    });

    expect(result.merchantId).toBe(2);
    expect(result.merchantName).toBe('Amazon');
    expect(result.merchantCategory).toBe('online-shopping');
    expect(result.method).toBe('exact_alias');
  });

  it('returns fuzzy match for near-typo merchant labels', () => {
    const result = categorizeMerchantHybrid({
      merchantLabel: 'swigy',
      merchantsList: merchants,
    });

    expect(result.merchantId).toBe(1);
    expect(result.method).toBe('fuzzy');
    expect(result.confidence).toBeGreaterThan(0.5);
  });

  it('falls back to keyword category when merchant is unknown', () => {
    const result = categorizeMerchantHybrid({
      merchantLabel: 'random merchant',
      contextText: 'paid electricity bill via app',
      merchantsList: merchants,
    });

    expect(result.merchantId).toBeNull();
    expect(result.merchantCategory).toBe('utilities');
    expect(result.method).toBe('keyword');
  });

  it('uses default fallback category when no signals are present', () => {
    const result = categorizeMerchantHybrid({
      merchantLabel: '',
      contextText: 'hello world',
      merchantsList: merchants,
    });

    expect(result.merchantId).toBeNull();
    expect(result.merchantCategory).toBe('online-shopping');
    expect(result.method).toBe('fallback');
    expect(result.categorySource).toBe('fallback');
  });

  it('supports manual category override as highest priority', () => {
    const result = categorizeMerchantHybrid({
      merchantLabel: 'Swiggy',
      merchantsList: merchants,
      manualCategoryOverride: 'groceries',
    });

    expect(result.merchantId).toBeNull();
    expect(result.merchantCategory).toBe('groceries');
    expect(result.method).toBe('manual_override');
    expect(result.categorySource).toBe('manual_override');
  });

  it('uses MCC mapping before fuzzy/keyword fallback when provided', () => {
    const result = categorizeMerchantHybrid({
      merchantLabel: 'Unknown',
      contextText: 'merchant charge',
      merchantsList: merchants,
      merchantMcc: '5812',
      mccCategoryMap: { '5812': 'dining' },
    });

    expect(result.merchantCategory).toBe('dining');
    expect(result.method).toBe('mcc');
    expect(result.categorySource).toBe('mcc');
  });

  it('uses external category hints when merchant database matching fails', () => {
    const result = categorizeMerchantHybrid({
      merchantLabel: 'merchant x',
      merchantsList: merchants,
      externalCategoryHints: ['fuel', 'utilities'],
    });

    expect(result.merchantCategory).toBe('fuel');
    expect(result.method).toBe('external_hint');
    expect(result.categorySource).toBe('external_hint');
  });
});
