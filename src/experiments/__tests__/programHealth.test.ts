import {
  buildExperimentProgramHealthFromAnalytics,
  buildExperimentProgramHealthReport,
} from '@/experiments/programHealth';

describe('buildExperimentProgramHealthReport', () => {
  it('fails when any experiment is not ready and telemetry trends fail', () => {
    const report = buildExperimentProgramHealthReport({
      readinessResults: [
        {
          experimentKey: 'nudge_ordering_v1',
          readiness: 'not_ready',
          status: 'fail',
          blockers: ['Resolve error-severity telemetry issues before rollout.'],
          warnings: [],
          recommendation: 'Do not roll out yet',
        },
      ],
      telemetryTrends: [
        {
          experimentKey: 'nudge_ordering_v1',
          status: 'fail',
          issues: [{ key: 'new_error_issues', severity: 'error', message: 'new errors' }],
        } as any,
      ],
    });

    expect(report.status).toBe('fail');
    expect(report.totals.notReady).toBe(1);
    expect(report.totals.trendFailing).toBe(1);
  });

  it('warns when only limited-ready experiments remain', () => {
    const report = buildExperimentProgramHealthReport({
      readinessResults: [
        {
          experimentKey: 'x',
          readiness: 'limited',
          status: 'warn',
          blockers: [],
          warnings: ['small sample'],
          recommendation: 'limited rollout',
        },
      ],
      telemetryTrends: [{ experimentKey: 'x', status: 'pass', issues: [] } as any],
    });

    expect(report.status).toBe('warn');
    expect(report.recommendedActions.some((x) => x.includes('limited-ready experiments'))).toBe(true);
  });

  // ------- rollout config compliance (ICO-35 consumer wiring) -------

  it('includes rollout compliance when configs are provided', () => {
    const report = buildExperimentProgramHealthReport({
      readinessResults: [
        { experimentKey: 'a', readiness: 'ready', status: 'pass', blockers: [], warnings: [], recommendation: 'go' },
      ],
      telemetryTrends: [{ experimentKey: 'a', status: 'pass', issues: [] } as any],
      rolloutConfigs: [
        { experimentKey: 'a', enabled: true, allocationPct: 100 },
      ],
    });

    expect(report.rolloutCompliance).not.toBeNull();
    expect(report.rolloutCompliance!.configs).toBe(1);
    expect(report.rolloutCompliance!.enabledCount).toBe(1);
  });

  it('surfaces disabled config issue in program health', () => {
    const report = buildExperimentProgramHealthReport({
      readinessResults: [
        { experimentKey: 'b', readiness: 'ready', status: 'pass', blockers: [], warnings: [], recommendation: 'go' },
      ],
      telemetryTrends: [{ experimentKey: 'b', status: 'pass', issues: [] } as any],
      rolloutConfigs: [
        { experimentKey: 'b', enabled: false, allocationPct: 0 },
      ],
    });

    expect(report.rolloutCompliance!.disabledCount).toBe(1);
    expect(report.issues.some((i) => i.source === 'rollout_config' && i.message.includes('disabled'))).toBe(true);
    expect(report.recommendedActions.some((a) => a.includes('disabled experiments'))).toBe(true);
  });

  it('surfaces override config issue in program health', () => {
    const report = buildExperimentProgramHealthReport({
      readinessResults: [
        { experimentKey: 'c', readiness: 'ready', status: 'pass', blockers: [], warnings: [], recommendation: 'go' },
      ],
      telemetryTrends: [{ experimentKey: 'c', status: 'pass', issues: [] } as any],
      rolloutConfigs: [
        { experimentKey: 'c', enabled: true, allocationPct: 100, overrideVariant: 'forced' },
      ],
    });

    expect(report.rolloutCompliance!.overrideCount).toBe(1);
    expect(report.issues.some((i) => i.source === 'rollout_config' && i.message.includes('override'))).toBe(true);
    expect(report.recommendedActions.some((a) => a.includes('overrides'))).toBe(true);
  });

  it('omits rollout compliance when no configs provided', () => {
    const report = buildExperimentProgramHealthReport({
      readinessResults: [],
      telemetryTrends: [],
    });

    expect(report.rolloutCompliance).toBeNull();
  });

  it('builds program health directly from analytics events', () => {
    const built = buildExperimentProgramHealthFromAnalytics({
      analyticsEvents: [
        {
          name: 'experiment_assignment_resolved',
          timestamp: Date.parse('2026-02-28T18:00:00.000Z'),
          payload: {
            experimentKey: 'post_tx_feedback_copy_v1',
            variant: 'compact',
            source: 'default',
          },
        },
        {
          name: 'experiment_primary_success',
          timestamp: Date.parse('2026-02-28T18:00:05.000Z'),
          payload: {
            experimentKey: 'post_tx_feedback_copy_v1',
            variant: 'compact',
          },
        },
      ],
      definitions: [
        {
          key: 'post_tx_feedback_copy_v1',
          salt: 's1',
          variants: [
            { key: 'compact', weight: 50 },
            { key: 'delta_first', weight: 50 },
          ],
        },
      ],
      minExposureSample: 1,
      skewTolerancePct: 100,
      now: new Date('2026-02-28T18:10:00.000Z'),
    });

    expect(built.portfolio.summary.totalEvents).toBe(2);
    expect(built.portfolio.summary.totalExposures).toBe(1);
    expect(built.readiness.totals.total).toBe(1);
    expect(built.programHealth.totals.experiments).toBe(1);
    expect(built.telemetryTrends).toHaveLength(1);
  });

  it('detects trend regression when previous telemetry was healthier', () => {
    const built = buildExperimentProgramHealthFromAnalytics({
      analyticsEvents: [
        {
          name: 'experiment_assignment_resolved',
          timestamp: Date.parse('2026-02-28T19:00:00.000Z'),
          payload: {
            experimentKey: 'post_tx_feedback_copy_v1',
            variant: 'unexpected_variant',
            source: 'default',
          },
        },
      ],
      definitions: [
        {
          key: 'post_tx_feedback_copy_v1',
          salt: 's1',
          variants: [
            { key: 'compact', weight: 50 },
            { key: 'delta_first', weight: 50 },
          ],
        },
      ],
      previousPortfolio: {
        generatedAt: '2026-02-28T18:00:00.000Z',
        summary: {
          experiments: 1,
          pass: 1,
          warn: 0,
          fail: 0,
          noExposure: 0,
          totalEvents: 20,
          totalExposures: 20,
        },
        reports: [
          {
            experimentKey: 'post_tx_feedback_copy_v1',
            totalEvents: 20,
            totalExposures: 20,
            variants: [],
            issues: [],
            status: 'pass',
          },
        ],
      },
      minExposureSample: 1,
      skewTolerancePct: 100,
      now: new Date('2026-02-28T19:10:00.000Z'),
    });

    expect(built.telemetryTrends[0].status).toBe('fail');
    expect(
      built.programHealth.issues.some(
        (issue) =>
          issue.source === 'telemetry_trend'
          && issue.message.toLowerCase().includes('regressed'),
      ),
    ).toBe(true);
  });
});
