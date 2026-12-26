import {
  buildAnalyticsCoverageReport,
  getRecentAnalyticsEvents,
  summarizeRecentAnalyticsEvents,
  trackAnalyticsEvent,
  trackRuntimeError,
} from '@/analytics/events';

describe('analytics/events', () => {
  it('redacts sensitive payload keys', () => {
    trackAnalyticsEvent('oauth_connect_failed', {
      accessToken: 'secret-token',
      nested: { rawPayload: { html: '<body>x</body>' } },
      ok: true,
    });

    const [event] = getRecentAnalyticsEvents(1);
    expect(event.payload.accessToken).toBe('[redacted]');
    expect((event.payload.nested as Record<string, unknown>).rawPayload).toBe('[redacted]');
    expect(event.payload.ok).toBe(true);
  });

  it('adds runtime error classification metadata', () => {
    trackRuntimeError('recommendation_error_boundary', new Error('Cannot read property x of undefined'));
    const [event] = getRecentAnalyticsEvents(1);
    expect(event.name).toBe('runtime_error');
    expect(event.payload.errorCategory).toBeTruthy();
    expect(event.payload.errorSeverity).toBeTruthy();
    expect(event.payload.errorFingerprint).toBeTruthy();
  });

  it('summarizes recent analytics events', () => {
    trackAnalyticsEvent('recommendation_requested', { a: 1 });
    trackAnalyticsEvent('recommendation_loaded', { a: 1 });
    const summary = summarizeRecentAnalyticsEvents(10);
    expect(summary.total).toBeGreaterThan(0);
    expect(summary.byName).toBeDefined();
  });

  it('builds analytics coverage report across ICO domains', () => {
    trackAnalyticsEvent('consent_viewed', {});
    trackAnalyticsEvent('recommendation_requested', {});
    trackAnalyticsEvent('milestone_nudge_shown', {});

    const report = buildAnalyticsCoverageReport(50);
    expect(report.totalEvents).toBeGreaterThan(0);
    expect(report.coveredDomains).toContain('consent');
    expect(report.coveredDomains).toContain('recommendation');
    expect(report.coveredDomains).toContain('milestones');
    expect(report.domainCounts.consent).toBeGreaterThan(0);
  });
});
