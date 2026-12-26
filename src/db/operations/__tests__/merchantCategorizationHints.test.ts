import { deriveMerchantCategorizationHints } from '@/db/operations/merchantCategorizationHints';

describe('merchantCategorizationHints', () => {
  it('derives keyword-driven hints from merchant/context text', () => {
    const hints = deriveMerchantCategorizationHints({
      merchantLabel: 'Swiggy',
      contextText: 'Food order cashback offer',
    });

    expect(hints.externalCategoryHints).toContain('dining');
    expect(hints.llmCategoryHints).toContain('dining');
  });

  it('falls back promo-only context to online shopping hint', () => {
    const hints = deriveMerchantCategorizationHints({
      merchantLabel: 'Unknown Merchant',
      contextText: 'Limited period offer expires soon',
      eventKind: 'promo',
    });

    expect(hints.externalCategoryHints).toContain('online-shopping');
  });
});
