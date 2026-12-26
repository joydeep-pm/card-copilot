import type { AnalyticsEvent } from '@/analytics/events';
import { buildObservabilityDigestFromEvents } from '@/analytics/observabilityDigest';

function event(name: AnalyticsEvent['name'], timestamp: number, payload: Record<string, unknown> = {}): AnalyticsEvent {
  return { name, timestamp, payload };
}

describe('analytics/observabilityDigest', () => {
  it('builds combined coverage and runtime error digest', () => {
    const now = new Date('2026-02-24T12:30:00.000Z');
    const events: AnalyticsEvent[] = [
      event('consent_viewed', Date.parse('2026-02-24T12:00:00.000Z')),
      event('recommendation_requested', Date.parse('2026-02-24T12:05:00.000Z')),
      event('milestone_nudge_shown', Date.parse('2026-02-24T12:10:00.000Z')),
      event('runtime_error', Date.parse('2026-02-24T12:15:00.000Z'), {
        context: 'search_results_render',
        errorCategory: 'ui_render',
        errorSeverity: 'error',
        errorFingerprint: 'ui_render|search_results_render|cannot read property x',
      }),
      event('runtime_error', Date.parse('2026-02-24T12:20:00.000Z'), {
        context: 'search_results_render',
        errorCategory: 'ui_render',
        errorSeverity: 'error',
        errorFingerprint: 'ui_render|search_results_render|cannot read property x',
      }),
    ];

    const digest = buildObservabilityDigestFromEvents(events, { now });
    expect(digest.analyticsSummary.total).toBe(5);
    expect(digest.coverage.coveredDomains).toContain('consent');
    expect(digest.coverage.coveredDomains).toContain('recommendation');
    expect(digest.coverage.coveredDomains).toContain('milestones');
    expect(digest.runtimeErrors.total).toBe(2);
    expect(digest.runtimeErrors.byCategory.ui_render).toBe(2);
    expect(digest.runtimeErrors.topFingerprints[0].count).toBe(2);
    expect(digest.dataFreshness.staleMinutes).toBe(10);
  });
});

