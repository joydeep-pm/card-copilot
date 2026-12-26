import { parsePromoOfferDetails } from '@/remote/parsers/promoOfferParser';

describe('promoOfferParser', () => {
  it('extracts explicit numeric expiry dates', () => {
    const result = parsePromoOfferDetails({
      subject: 'Limited period cashback offer valid till 25/02/2026',
      body: 'Get 5% cashback',
      from: 'offers@bank.example',
    });
    expect(result.hasPromoSignals).toBe(true);
    expect(result.expiresAt).toContain('2026-02-25');
    expect(result.bonusRate).toBe(0.05);
  });

  it('extracts relative expiry windows', () => {
    const result = parsePromoOfferDetails({
      body: 'Bonus points offer expires in 7 days',
    });
    expect(result.hasPromoSignals).toBe(true);
    expect(result.expiresInDays).toBe(7);
    expect(result.expiresAt).toBeTruthy();
  });

  it('returns null bonus rate when no percentage is present', () => {
    const result = parsePromoOfferDetails({
      body: 'Limited period bonus points offer expires in 5 days',
    });
    expect(result.bonusRate).toBeNull();
  });
});
