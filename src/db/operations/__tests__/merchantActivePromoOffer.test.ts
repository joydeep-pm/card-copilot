import { listIngestionEvents } from '@/db/operations/ingestionEvents';
import { getActivePromoOfferForMerchant } from '@/db/operations/merchantActivePromoOffer';

jest.mock('@/db/operations/ingestionEvents', () => ({
  listIngestionEvents: jest.fn(),
}));

const mockedListIngestionEvents = listIngestionEvents as jest.MockedFunction<typeof listIngestionEvents>;

describe('db/operations/merchantActivePromoOffer', () => {
  beforeEach(() => {
    mockedListIngestionEvents.mockReset();
  });

  it('returns the highest active bonus promo for a merchant key', async () => {
    mockedListIngestionEvents.mockResolvedValue([
      {
        source: 'gmail',
        parseStatus: 'parsed',
        merchantKey: 'swiggy',
        eventTimestamp: new Date('2026-02-20T00:00:00.000Z'),
        metadata: {
          normalized: { eventKind: 'promo' },
          promoOffer: {
            hasPromoSignals: true,
            expiresAt: '2026-03-05T00:00:00.000Z',
            confidence: 0.88,
            bonusRate: 0.05,
            reasons: ['promo_keywords', 'promo_rate_pct'],
          },
        },
        parsedPayload: {},
      },
      {
        source: 'sms',
        parseStatus: 'parsed',
        merchantKey: 'swiggy',
        eventTimestamp: new Date('2026-02-19T00:00:00.000Z'),
        metadata: {
          normalized: { eventKind: 'promo' },
          promoOffer: {
            hasPromoSignals: true,
            expiresAt: '2026-03-01T00:00:00.000Z',
            confidence: 0.92,
            bonusRate: 0.07,
            reasons: ['promo_keywords', 'promo_rate_pct'],
          },
        },
        parsedPayload: {},
      },
    ] as never);

    const result = await getActivePromoOfferForMerchant(7, 'Swiggy', {
      now: new Date('2026-02-28T00:00:00.000Z'),
    });

    expect(result).toMatchObject({
      merchantKey: 'swiggy',
      source: 'sms',
      bonusRate: 0.07,
      confidence: 0.92,
    });
    expect(result?.expiresInDays).toBeGreaterThan(0);
  });

  it('filters expired promos and low-confidence entries', async () => {
    mockedListIngestionEvents.mockResolvedValue([
      {
        source: 'gmail',
        parseStatus: 'parsed',
        merchantKey: 'swiggy',
        eventTimestamp: new Date('2026-02-20T00:00:00.000Z'),
        metadata: {
          normalized: { eventKind: 'promo' },
          promoOffer: {
            hasPromoSignals: true,
            expiresAt: '2026-02-25T00:00:00.000Z',
            confidence: 0.95,
            bonusRate: 0.08,
            reasons: ['promo_rate_pct'],
          },
        },
        parsedPayload: {},
      },
      {
        source: 'gmail',
        parseStatus: 'parsed',
        merchantKey: 'swiggy',
        eventTimestamp: new Date('2026-02-22T00:00:00.000Z'),
        metadata: {
          normalized: { eventKind: 'promo' },
          promoOffer: {
            hasPromoSignals: true,
            expiresAt: '2026-03-02T00:00:00.000Z',
            confidence: 0.2,
            bonusRate: 0.06,
            reasons: ['promo_rate_pct'],
          },
        },
        parsedPayload: {},
      },
    ] as never);

    const result = await getActivePromoOfferForMerchant(7, 'swiggy', {
      now: new Date('2026-02-28T00:00:00.000Z'),
      minConfidence: 0.35,
    });

    expect(result).toBeNull();
  });
});
