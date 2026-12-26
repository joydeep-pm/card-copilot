import { ICO_EXPERIMENT_DEFINITIONS } from '@/experiments/assignment';
import { buildExperimentTelemetryReport, type ExperimentTelemetryEvent } from '@/experiments/reporting';

describe('experiments/reporting', () => {
  it('builds a telemetry report with conversions per variant', () => {
    const definition = ICO_EXPERIMENT_DEFINITIONS.find((x) => x.key === 'post_tx_feedback_copy_v1')!;
    const events: ExperimentTelemetryEvent[] = [
      { experimentKey: definition.key, variant: 'compact', type: 'exposure' },
      { experimentKey: definition.key, variant: 'compact', type: 'exposure' },
      { experimentKey: definition.key, variant: 'compact', type: 'primary_success' },
      { experimentKey: definition.key, variant: 'delta_first', type: 'exposure' },
      { experimentKey: definition.key, variant: 'delta_first', type: 'secondary_success' },
      { experimentKey: definition.key, variant: 'delta_first', type: 'exposure' },
    ];

    const report = buildExperimentTelemetryReport({ definition, events, minExposureSample: 2, skewTolerancePct: 60 });
    expect(report.totalExposures).toBe(4);
    expect(report.status).toBe('pass');
    const compact = report.variants.find((x) => x.variant === 'compact')!;
    expect(compact.primaryConversionPct).toBe(50);
  });

  it('flags low sample size and unknown variants', () => {
    const definition = ICO_EXPERIMENT_DEFINITIONS.find((x) => x.key === 'milestone_nudge_order_v1')!;
    const report = buildExperimentTelemetryReport({
      definition,
      events: [
        { experimentKey: definition.key, variant: 'urgency_then_card', type: 'exposure' },
        { experimentKey: definition.key, variant: 'weird_variant', type: 'exposure' },
      ],
      minExposureSample: 10,
      skewTolerancePct: 100,
    });

    expect(report.status).toBe('warn');
    expect(report.issues.map((x) => x.key)).toEqual(expect.arrayContaining(['low_sample_size', 'unknown_variant']));
  });
});
