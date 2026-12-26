import type { AnalyticsEvent } from '@/analytics/events';
import {
  buildRecommendationConfidenceFeedbackLoopReportFromAnalytics,
  buildRecommendationConfidenceOutcomeSamplesFromAnalytics,
} from '@/recommendation/confidenceOutcomeFeedback';

function event(
  name: AnalyticsEvent['name'],
  timestamp: number,
  payload: Record<string, unknown>
): AnalyticsEvent {
  return { name, timestamp, payload };
}

describe('recommendation/confidenceOutcomeFeedback', () => {
  it('derives success/failure/unknown samples from recommendation funnel events', () => {
    const events: AnalyticsEvent[] = [
      event('recommendation_funnel_viewed', 1000, {
        stage: 'results_visible',
        userId: 7,
        merchantName: 'Swiggy',
        channel: 'online',
        amount: 500,
        topConfidenceBand: 'high',
        topConfidenceScore: 0.88,
      }),
      event('recommendation_funnel_viewed', 1200, {
        stage: 'log_transaction_attempted',
        userId: 7,
        merchantName: 'Swiggy',
        channel: 'online',
        amount: 500,
      }),
      event('recommendation_funnel_viewed', 2000, {
        stage: 'results_visible',
        userId: 7,
        merchantName: 'Fuel',
        channel: 'offline',
        amount: 2000,
        topConfidenceBand: 'low',
        topConfidenceScore: 0.35,
      }),
      event('recommendation_funnel_viewed', 2200, {
        stage: 'parser_review_opened_from_confidence_notice',
        userId: 7,
        merchantName: 'Fuel',
        channel: 'offline',
        amount: 2000,
      }),
      event('recommendation_funnel_viewed', 3000, {
        stage: 'results_visible',
        userId: 7,
        merchantName: 'Uber',
        channel: 'online',
        amount: 900,
        topConfidenceBand: 'medium',
        topConfidenceScore: 0.62,
      }),
    ];

    const samples = buildRecommendationConfidenceOutcomeSamplesFromAnalytics(events, {
      userId: 7,
      resolutionWindowMs: 10_000,
    });

    expect(samples).toHaveLength(3);
    expect(samples[0]?.outcome).toBe('success');
    expect(samples[1]?.outcome).toBe('failure');
    expect(samples[2]?.outcome).toBe('unknown');
  });

  it('builds calibration-backed feedback report from analytics events', () => {
    const events: AnalyticsEvent[] = [
      event('recommendation_funnel_viewed', 1000, {
        stage: 'results_visible',
        userId: 1,
        merchantName: 'A',
        channel: 'online',
        amount: 100,
        topConfidenceBand: 'high',
        topConfidenceScore: 0.9,
      }),
      event('recommendation_funnel_viewed', 1100, {
        stage: 'compare_opened',
        userId: 1,
        merchantName: 'A',
        channel: 'online',
        amount: 100,
      }),
      event('recommendation_funnel_viewed', 2000, {
        stage: 'results_visible',
        userId: 1,
        merchantName: 'B',
        channel: 'offline',
        amount: 200,
        topConfidenceBand: 'medium',
        topConfidenceScore: 0.6,
      }),
      event('recommendation_funnel_viewed', 2100, {
        stage: 'parser_review_opened_from_missing_rules',
        userId: 1,
        merchantName: 'B',
        channel: 'offline',
        amount: 200,
      }),
    ];

    const report = buildRecommendationConfidenceFeedbackLoopReportFromAnalytics({
      events,
      userId: 1,
      resolutionWindowMs: 10_000,
    });

    expect(report.sampleCount).toBe(2);
    expect(report.resolvedSamples).toBe(2);
    expect(report.unresolvedSamples).toBe(0);
    expect(report.calibration.samples).toBe(2);
    expect(['pass', 'warn', 'fail']).toContain(report.status);
  });
});
