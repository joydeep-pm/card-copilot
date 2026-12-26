import { buildPromoLifecycleAuditReport } from '@/remote/connectors/promoLifecycleAudit';

describe('remote/connectors/promoLifecycleAudit', () => {
  it('summarizes promo expiry coverage, confidence, and issues', () => {
    const now = new Date('2026-02-24T00:00:00.000Z');
    const report = buildPromoLifecycleAuditReport(
      [
        {
          source: 'gmail',
          eventKind: 'promo',
          parseStatus: 'parsed',
          metadata: {
            promoOffer: {
              expiresAt: '2026-02-26T00:00:00.000Z',
              confidence: 0.88,
              reasons: ['promo_keywords', 'explicit_date_numeric'],
            },
          },
        },
        {
          source: 'sms',
          eventKind: 'promo',
          parseStatus: 'ambiguous',
          parsedPayload: {
            promoOffer: {
              expiresAt: '2026-02-20T00:00:00.000Z',
              confidence: 0.42,
              reasons: ['promo_keywords'],
            },
          },
        },
        {
          source: 'gmail',
          eventKind: 'promo',
          parseStatus: 'parsed',
          metadata: {
            promoOffer: {
              confidence: 0.35,
              reasons: ['promo_keywords'],
            },
          },
        },
        { source: 'gmail', eventKind: 'transaction', parseStatus: 'parsed' },
      ],
      { now }
    );

    expect(report.totalPromoEvents).toBe(3);
    expect(report.parsedPromoEvents).toBe(2);
    expect(report.withPromoMetadata).toBe(3);
    expect(report.expiryCoveragePct).toBeCloseTo(66.67, 1);
    expect(report.expiredCount).toBe(1);
    expect(report.expiringSoonCount).toBe(1);
    expect(report.noExpiryCount).toBe(1);
    expect(report.confidenceBuckets.high).toBe(1);
    expect(report.confidenceBuckets.low).toBe(2);
    expect(report.sourceCounts.gmail).toBe(2);
    expect(report.sourceCounts.sms).toBe(1);
    expect(report.topReasonCounts[0]).toEqual({ reason: 'promo_keywords', count: 3 });
    expect(report.issues.map((i) => i.key)).toContain('low_confidence_promos');
  });

  it('returns pass for empty input', () => {
    const report = buildPromoLifecycleAuditReport([]);
    expect(report.status).toBe('pass');
    expect(report.totalPromoEvents).toBe(0);
    expect(report.issues).toHaveLength(0);
  });
});

