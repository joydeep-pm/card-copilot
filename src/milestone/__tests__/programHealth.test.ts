import { buildMilestoneProgramHealthReport } from '@/milestone/programHealth';

describe('buildMilestoneProgramHealthReport', () => {
  it('aggregates coverage/forecast/nudge warnings into warn status', () => {
    const report = buildMilestoneProgramHealthReport({
      coverageTrend: { status: 'warn', issues: [{ key: 'coverage_drop', severity: 'warning', message: 'drop' }] } as any,
      forecastBacktestTrend: { status: 'warn', issues: [{ key: 'brier_regression', severity: 'warning', message: 'brier' }] } as any,
      nudgeDispatchAudit: { status: 'warn', delivered: 1, suppressed: 4, issues: ['Most milestone nudges were suppressed; review cooldown and escalation thresholds.'] } as any,
    });

    expect(report.status).toBe('warn');
    expect(report.headline.warningSignals).toBeGreaterThan(0);
    expect(report.recommendedActions.some((x) => x.includes('cooldown/escalation'))).toBe(true);
  });

  it('fails when forecast trend has an error', () => {
    const report = buildMilestoneProgramHealthReport({
      coverageTrend: { status: 'pass', issues: [] } as any,
      forecastBacktestTrend: { status: 'fail', issues: [{ key: 'gap_error_regression', severity: 'error', message: 'mae' }] } as any,
      nudgeDispatchAudit: { status: 'pass', delivered: 2, suppressed: 0, issues: [] } as any,
    });
    expect(report.status).toBe('fail');
    expect(report.headline.blockerSignals).toBe(1);
  });
});
