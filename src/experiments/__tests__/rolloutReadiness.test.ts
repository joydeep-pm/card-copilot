import { ICO_EXPERIMENT_DEFINITIONS } from '@/experiments/assignment';
import { buildExperimentPortfolioReadiness, buildExperimentRolloutReadiness } from '@/experiments/rolloutReadiness';
import type { ExperimentTelemetryReport } from '@/experiments/reporting';

function mkReport(experimentKey: string, overrides: Partial<ExperimentTelemetryReport>): ExperimentTelemetryReport {
  return {
    experimentKey,
    totalEvents: 100,
    totalExposures: 100,
    variants: [],
    issues: [],
    status: 'pass',
    ...overrides,
  };
}

describe('experiments/rolloutReadiness', () => {
  it('marks experiments ready when exposure and telemetry are healthy', () => {
    const definition = ICO_EXPERIMENT_DEFINITIONS.find((x) => x.key === 'post_tx_feedback_copy_v1')!;
    const report = mkReport(definition.key, { totalExposures: 120, status: 'pass' });
    const result = buildExperimentRolloutReadiness({ definition, report, minExposuresForReady: 100 });
    expect(result.readiness).toBe('ready');
    expect(result.blockers).toHaveLength(0);
  });

  it('blocks rollout for unknown variants and low sample', () => {
    const definition = ICO_EXPERIMENT_DEFINITIONS.find((x) => x.key === 'milestone_nudge_order_v1')!;
    const report = mkReport(definition.key, {
      totalExposures: 12,
      status: 'warn',
      issues: [
        { key: 'unknown_variant', severity: 'warning', message: 'x' },
        { key: 'low_sample_size', severity: 'warning', message: 'y' },
      ],
    });
    const result = buildExperimentRolloutReadiness({ definition, report, minExposuresForLimited: 25 });
    expect(result.readiness).toBe('not_ready');
    expect(result.blockers.join(' ')).toContain('unknown variants');
  });

  it('summarizes portfolio readiness including missing telemetry', () => {
    const defs = ICO_EXPERIMENT_DEFINITIONS.slice(0, 2);
    const portfolio = buildExperimentPortfolioReadiness({
      definitions: defs,
      reports: [mkReport(defs[0].key, { totalExposures: 150, status: 'pass' })],
    });
    expect(portfolio.totals.total).toBe(2);
    expect(portfolio.totals.notReady).toBe(1);
    expect(portfolio.results.find((x) => x.experimentKey === defs[1].key)?.blockers[0]).toContain('No telemetry report');
  });
});
