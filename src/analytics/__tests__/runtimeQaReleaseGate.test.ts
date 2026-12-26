import { buildRuntimeQaReleaseGateReport } from '@/analytics/runtimeQaReleaseGate';
import type { ObservabilityTrendReport } from '@/analytics/observabilityTrend';
import type { RuntimeQaTrendReport } from '@/analytics/runtimeQaTrend';
import type { SecurityPostureTrendReport } from '@/security/postureTrend';

function mkRuntimeQaTrend(overrides: Partial<RuntimeQaTrendReport>): RuntimeQaTrendReport {
  return {
    snapshots: 2,
    baselineTimestamp: 1,
    latestTimestamp: 2,
    baselineStatus: 'pass',
    latestStatus: 'pass',
    baselineFocusDriftCount: 0,
    latestFocusDriftCount: 0,
    baselineRuntimeErrorLineCount: 0,
    latestRuntimeErrorLineCount: 0,
    baselineMissingArtifactCount: 0,
    latestMissingArtifactCount: 0,
    issues: [],
    status: 'pass',
    ...overrides,
  };
}

function mkObservabilityTrend(overrides: Partial<ObservabilityTrendReport>): ObservabilityTrendReport {
  return {
    snapshots: 2,
    latestTimestamp: 2,
    baselineTimestamp: 1,
    runtimeErrorDelta: 0,
    latestMissingDomains: [],
    baselineMissingDomains: [],
    staleMinutesDelta: 0,
    issues: [],
    status: 'pass',
    ...overrides,
  };
}

function mkSecurityTrend(overrides: Partial<SecurityPostureTrendReport>): SecurityPostureTrendReport {
  return {
    snapshots: 2,
    latestTimestamp: 2,
    baselineTimestamp: 1,
    latestScore: 90,
    baselineScore: 92,
    scoreDelta: -2,
    latestStatus: 'healthy',
    baselineStatus: 'healthy',
    criticalFindingsDelta: 0,
    issues: [],
    status: 'pass',
    ...overrides,
  };
}

describe('analytics/runtimeQaReleaseGate', () => {
  it('returns ship when all supplied trend checks pass', () => {
    const report = buildRuntimeQaReleaseGateReport({
      runtimeQaTrend: mkRuntimeQaTrend({}),
      observabilityTrend: mkObservabilityTrend({}),
      securityPostureTrend: mkSecurityTrend({}),
    });

    expect(report.decision).toBe('ship');
    expect(report.status).toBe('pass');
    expect(report.blockerCount).toBe(0);
    expect(report.warningCount).toBe(0);
  });

  it('holds release on fail/error regressions', () => {
    const report = buildRuntimeQaReleaseGateReport({
      runtimeQaTrend: mkRuntimeQaTrend({
        status: 'fail',
        issues: [{ key: 'runtime_qa_status_regression', severity: 'error', message: 'bad' }],
      }),
      observabilityTrend: mkObservabilityTrend({}),
      securityPostureTrend: mkSecurityTrend({}),
    });

    expect(report.decision).toBe('hold');
    expect(report.status).toBe('fail');
    expect(report.issues.some((i) => i.source === 'runtime_qa' && i.severity === 'error')).toBe(true);
  });

  it('ships with caution for warning-only signals', () => {
    const report = buildRuntimeQaReleaseGateReport({
      runtimeQaTrend: mkRuntimeQaTrend({
        status: 'warn',
        issues: [{ key: 'focus_drift_spike', severity: 'warning', message: 'focus drift' }],
      }),
      observabilityTrend: mkObservabilityTrend({}),
      securityPostureTrend: mkSecurityTrend({}),
    });

    expect(report.decision).toBe('ship_with_caution');
    expect(report.status).toBe('warn');
    expect(report.warningCount).toBeGreaterThan(0);
  });

  it('holds release when critical trend reports are missing', () => {
    const report = buildRuntimeQaReleaseGateReport({
      securityPostureTrend: mkSecurityTrend({}),
    });

    expect(report.decision).toBe('hold');
    expect(report.checks.find((c) => c.key === 'runtime_qa')?.status).toBe('missing');
    expect(report.checks.find((c) => c.key === 'observability')?.status).toBe('missing');
  });
});

