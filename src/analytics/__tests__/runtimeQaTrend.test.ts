import { buildRuntimeQaTrendReport } from '@/analytics/runtimeQaTrend';
import type { RuntimeQaObservabilityDigest } from '@/analytics/runtimeQaObservability';

function digest(partial: Partial<RuntimeQaObservabilityDigest>): RuntimeQaObservabilityDigest {
  return {
    generatedAt: Date.now(),
    combinedStatus: 'pass',
    recommendedActions: [],
    observability: {
      generatedAt: Date.now(),
      analyticsSummary: { total: 0, byName: {}, latest: null },
      coverage: {
        totalEvents: 0,
        coveredDomains: [],
        missingDomains: [],
        domainCounts: {
          consent: 0,
          ingestion: 0,
          recommendation: 0,
          milestones: 0,
          post_transaction: 0,
          runtime: 0,
        },
      },
      runtimeErrors: { total: 0, bySeverity: {}, byCategory: {}, topFingerprints: [] },
      dataFreshness: { latestEventAt: null, staleMinutes: null },
    } as unknown as RuntimeQaObservabilityDigest['observability'],
    runtimeQa: {
      status: 'pass',
      stepsCaptured: 1,
      focusDriftCount: 0,
      runtimeErrorLineCount: 0,
      missingArtifactCount: 0,
      issueCounts: { error: 0, warning: 0 },
    },
    ...partial,
  };
}

describe('analytics/runtimeQaTrend', () => {
  it('detects regressions in runtime qa status and artifact health', () => {
    const report = buildRuntimeQaTrendReport([
      {
        timestamp: Date.parse('2026-02-24T12:00:00.000Z'),
        digest: digest({ combinedStatus: 'pass', runtimeQa: { status: 'pass', stepsCaptured: 4, focusDriftCount: 0, runtimeErrorLineCount: 0, missingArtifactCount: 0, issueCounts: { error: 0, warning: 0 } } }),
      },
      {
        timestamp: Date.parse('2026-02-24T13:00:00.000Z'),
        digest: digest({
          combinedStatus: 'fail',
          runtimeQa: {
            status: 'fail',
            stepsCaptured: 3,
            focusDriftCount: 4,
            runtimeErrorLineCount: 7,
            missingArtifactCount: 2,
            issueCounts: { error: 2, warning: 1 },
          },
        }),
      },
    ]);

    expect(report.status).toBe('fail');
    expect(report.issues.map((i) => i.key)).toEqual(
      expect.arrayContaining([
        'runtime_qa_status_regression',
        'focus_drift_spike',
        'runtime_error_line_spike',
        'missing_artifact_regression',
      ])
    );
  });

  it('returns pass for empty snapshots', () => {
    const report = buildRuntimeQaTrendReport([]);
    expect(report.status).toBe('pass');
    expect(report.snapshots).toBe(0);
  });
});
