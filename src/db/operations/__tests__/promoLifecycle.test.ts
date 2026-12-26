import { getPromoLifecycleAuditForUser } from '@/db/operations/promoLifecycle';
import { listIngestionEvents } from '@/db/operations/ingestionEvents';

jest.mock('@/db/operations/ingestionEvents', () => ({
  listIngestionEvents: jest.fn(),
}));

const mockedListIngestionEvents = listIngestionEvents as jest.MockedFunction<typeof listIngestionEvents>;

describe('db/operations/promoLifecycle', () => {
  beforeEach(() => {
    mockedListIngestionEvents.mockReset();
  });

  it('loads ingestion events with clamped filters and builds promo audit report', async () => {
    mockedListIngestionEvents.mockResolvedValue([
      {
        source: 'gmail',
        eventKind: 'promo',
        parseStatus: 'parsed',
        eventTimestamp: new Date('2026-02-20T00:00:00.000Z'),
        metadata: {
          normalized: { eventKind: 'promo' },
          promoOffer: { expiresAt: '2026-02-28T00:00:00.000Z', confidence: 0.9, reasons: ['explicit_date'] },
        },
        parsedPayload: { eventKind: 'promo' },
      },
    ] as never);

    const report = await getPromoLifecycleAuditForUser(42, {
      source: 'gmail',
      from: new Date('2026-02-01T00:00:00.000Z'),
      to: new Date('2026-02-29T00:00:00.000Z'),
      limit: 5000,
      now: new Date('2026-02-24T00:00:00.000Z'),
    });

    expect(mockedListIngestionEvents).toHaveBeenCalledWith(
      42,
      expect.objectContaining({
        source: 'gmail',
        limit: 2000,
      })
    );
    expect(report.totalPromoEvents).toBe(1);
    expect(report.expiryCoveragePct).toBe(100);
    expect(report.status).toBe('pass');
  });

  it('applies lower limit clamp', async () => {
    mockedListIngestionEvents.mockResolvedValue([] as never);
    await getPromoLifecycleAuditForUser(7, { limit: 0 });
    expect(mockedListIngestionEvents).toHaveBeenCalledWith(7, expect.objectContaining({ limit: 1 }));
  });
});
