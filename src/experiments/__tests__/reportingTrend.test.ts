import { buildExperimentTelemetryTrendReport } from '@/experiments/reportingTrend';
import type { ExperimentTelemetryReport } from '@/experiments/reporting';

function mkReport(overrides: Partial<ExperimentTelemetryReport>): ExperimentTelemetryReport {
  return {
    experimentKey: 'exp_a',
    totalEvents: 100,
    totalExposures: 100,
    variants: [],
    issues: [],
    status: 'pass',
    ...overrides,
  };
}

describe('experiments/reportingTrend', () => {
  it('flags status regression, exposure drop, and new error issues', () => {
    const trend = buildExperimentTelemetryTrendReport(
      [
        { timestamp: 1, report: mkReport({ totalExposures: 120, status: 'pass', issues: [] }) },
        {
          timestamp: 2,
          report: mkReport({
            totalExposures: 40,
            status: 'fail',
            issues: [{ key: 'exposure_skew', severity: 'error', message: 'skew' }],
          }),
        },
      ],
      { exposureDropWarnPct: 20 }
    );

    expect(trend.status).toBe('fail');
    expect(trend.issues.map((x) => x.key)).toEqual(
      expect.arrayContaining(['status_regression', 'exposure_drop', 'new_error_issues'])
    );
    expect(trend.newErrorIssueKeys).toContain('exposure_skew');
  });

  it('returns pass for empty snapshots', () => {
    expect(buildExperimentTelemetryTrendReport([]).status).toBe('pass');
  });
});

