import { buildPromoOpsReleaseGateReport } from '@/remote/connectors/promoOpsReleaseGate';
import type { PromoLifecycleAuditReport } from '@/remote/connectors/promoLifecycleAudit';

function audit(overrides?: Partial<PromoLifecycleAuditReport>): PromoLifecycleAuditReport {
  return {
    generatedAt: new Date(0).toISOString(),
    totalPromoEvents: 10,
    parsedPromoEvents: 8,
    withPromoMetadata: 8,
    expiryCoveragePct: 80,
    expiredCount: 1,
    expiringSoonCount: 2,
    noExpiryCount: 2,
    avgPromoConfidence: 0.82,
    confidenceBuckets: { low: 1, medium: 2, high: 5 },
    sourceCounts: { gmail: 10 },
    topReasonCounts: [],
    issues: [],
    status: 'pass',
    ...overrides,
  };
}

describe('remote/connectors/promoOpsReleaseGate', () => {
  it('passes when promo audit is healthy', () => {
    const report = buildPromoOpsReleaseGateReport({ promoLifecycleAudit: audit() });
    expect(report.status).toBe('pass');
    expect(report.decision).toBe('advance');
  });

  it('holds when promo audit contains errors', () => {
    const report = buildPromoOpsReleaseGateReport({
      promoLifecycleAudit: audit({
        status: 'fail',
        issues: [{ key: 'low_expiry_coverage', severity: 'error', message: 'coverage too low' }],
        parsedPromoEvents: 2,
      }),
    });
    expect(report.status).toBe('fail');
    expect(report.decision).toBe('hold');
    expect(report.recommendedActions.join(' ')).toContain('Resolve promo lifecycle error');
  });
});

