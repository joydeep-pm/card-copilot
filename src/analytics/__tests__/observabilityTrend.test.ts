import { buildObservabilityTrendReport } from '@/analytics/observabilityTrend';
import type { ObservabilityDigest } from '@/analytics/observabilityDigest';

function mkDigest(overrides: Partial<ObservabilityDigest>): ObservabilityDigest {
  return {
    generatedAt: 1,
    analyticsSummary: { total: 10, byName: {}, latest: 1 },
    coverage: {
      totalEvents: 10,
      coveredDomains: ['consent', 'recommendation'],
      missingDomains: ['milestones', 'post_transaction', 'runtime', 'ingestion'],
      domainCounts: { consent: 1, ingestion: 0, recommendation: 1, milestones: 0, post_transaction: 0, runtime: 0 },
    },
    runtimeErrors: { total: 0, bySeverity: {}, byCategory: {}, topFingerprints: [] },
    dataFreshness: { latestEventAt: 1, staleMinutes: 5 },
    ...overrides,
  };
}

describe('analytics/observabilityTrend', () => {
  it('flags runtime spikes, coverage regression, and freshness regression', () => {
    const baseline = mkDigest({
      coverage: { totalEvents: 10, coveredDomains: ['consent', 'recommendation', 'runtime'], missingDomains: ['ingestion', 'milestones', 'post_transaction'], domainCounts: { consent: 1, ingestion: 0, recommendation: 1, milestones: 0, post_transaction: 0, runtime: 1 } },
      runtimeErrors: { total: 1, bySeverity: {}, byCategory: {}, topFingerprints: [] },
      dataFreshness: { latestEventAt: 1, staleMinutes: 5 },
    });
    const latest = mkDigest({
      coverage: { totalEvents: 10, coveredDomains: ['consent'], missingDomains: ['ingestion', 'recommendation', 'milestones', 'post_transaction', 'runtime'], domainCounts: { consent: 1, ingestion: 0, recommendation: 0, milestones: 0, post_transaction: 0, runtime: 0 } },
      runtimeErrors: { total: 15, bySeverity: {}, byCategory: {}, topFingerprints: [] },
      dataFreshness: { latestEventAt: 1, staleMinutes: 80 },
    });
    const report = buildObservabilityTrendReport([
      { timestamp: 1, digest: baseline },
      { timestamp: 2, digest: latest },
    ]);
    expect(report.status).toBe('fail');
    expect(report.issues.map((x) => x.key)).toEqual(expect.arrayContaining(['runtime_error_spike', 'coverage_regression', 'freshness_regression']));
  });
});
