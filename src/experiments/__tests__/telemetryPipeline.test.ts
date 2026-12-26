import { ICO_EXPERIMENT_DEFINITIONS } from '@/experiments/assignment';
import type { AnalyticsEvent } from '@/analytics/events';
import {
  buildExperimentTelemetryPortfolioReport,
  buildExperimentTelemetryPortfolioReportFromAnalytics,
  extractExperimentTelemetryEventsFromAnalytics,
} from '@/experiments/telemetryPipeline';

type AnalyticsExperimentFixtureEvent = Pick<
  AnalyticsEvent,
  'name' | 'timestamp' | 'payload'
>;

describe('experiments/telemetryPipeline', () => {
  it('extracts exposure and success telemetry from analytics events', () => {
    const definition = ICO_EXPERIMENT_DEFINITIONS[0];
    const analyticsEvents: AnalyticsExperimentFixtureEvent[] = [
      {
        name: 'experiment_assignment_resolved',
        timestamp: 1000,
        payload: {
          experimentKey: definition.key,
          variant: definition.variants[0].key,
          source: 'default',
        },
      },
      {
        name: 'experiment_primary_success',
        timestamp: 1100,
        payload: { experimentKey: definition.key, variant: definition.variants[0].key },
      },
      {
        name: 'experiment_secondary_success',
        timestamp: 1200,
        payload: { experimentKey: definition.key, variant: definition.variants[0].key },
      },
      {
        name: 'experiment_assignment_resolved',
        timestamp: 1300,
        payload: { experimentKey: definition.key },
      },
      {
        name: 'recommendation_loaded',
        timestamp: 1400,
        payload: { ignored: true },
      },
    ];
    const events = extractExperimentTelemetryEventsFromAnalytics({
      events: analyticsEvents,
    });

    expect(events).toHaveLength(3);
    expect(events.map((event) => event.type)).toEqual([
      'exposure',
      'primary_success',
      'secondary_success',
    ]);
  });

  it('dedupes repeated exposure events in a short window', () => {
    const definition = ICO_EXPERIMENT_DEFINITIONS[1];
    const analyticsEvents: AnalyticsExperimentFixtureEvent[] = [
      {
        name: 'experiment_assignment_resolved',
        timestamp: 1000,
        payload: {
          experimentKey: definition.key,
          variant: 'urgency_then_card',
          source: 'allocation',
        },
      },
      {
        name: 'experiment_assignment_resolved',
        timestamp: 1500,
        payload: {
          experimentKey: definition.key,
          variant: 'urgency_then_card',
          source: 'allocation',
        },
      },
      {
        name: 'experiment_assignment_resolved',
        timestamp: 2600,
        payload: {
          experimentKey: definition.key,
          variant: 'urgency_then_card',
          source: 'allocation',
        },
      },
    ];
    const events = extractExperimentTelemetryEventsFromAnalytics({
      events: analyticsEvents,
      dedupeExposureWindowMs: 1000,
    });

    expect(events).toHaveLength(2);
    expect(events.every((event) => event.type === 'exposure')).toBe(true);
  });

  it('builds portfolio summary from analytics-derived events', () => {
    const definition = ICO_EXPERIMENT_DEFINITIONS.find(
      (item) => item.key === 'post_tx_feedback_copy_v1',
    )!;
    const analyticsEvents: AnalyticsExperimentFixtureEvent[] = [
      {
        name: 'experiment_assignment_resolved',
        timestamp: 1000,
        payload: { experimentKey: definition.key, variant: 'compact', source: 'default' },
      },
      {
        name: 'experiment_assignment_resolved',
        timestamp: 2200,
        payload: { experimentKey: definition.key, variant: 'delta_first', source: 'default' },
      },
      {
        name: 'experiment_primary_success',
        timestamp: 2300,
        payload: { experimentKey: definition.key, variant: 'delta_first' },
      },
    ];
    const report = buildExperimentTelemetryPortfolioReportFromAnalytics({
      analyticsEvents,
      definitions: [definition],
      minExposureSample: 1,
      skewTolerancePct: 100,
      now: new Date('2026-02-28T18:00:00.000Z'),
    });

    expect(report.generatedAt).toBe('2026-02-28T18:00:00.000Z');
    expect(report.summary.experiments).toBe(1);
    expect(report.summary.totalExposures).toBe(2);
    expect(report.summary.totalEvents).toBe(3);
    expect(report.summary.pass).toBe(1);
    expect(report.summary.noExposure).toBe(0);
  });

  it('counts no-exposure experiments in portfolio summaries', () => {
    const definition = ICO_EXPERIMENT_DEFINITIONS.find(
      (item) => item.key === 'milestone_nudge_order_v1',
    )!;
    const report = buildExperimentTelemetryPortfolioReport({
      definitions: [definition],
      events: [],
      minExposureSample: 5,
    });

    expect(report.summary.noExposure).toBe(1);
    expect(report.summary.pass).toBe(1);
    expect(report.reports[0].totalExposures).toBe(0);
  });
});
