import type { AnalyticsEvent } from '@/analytics/events';
import { buildAnalyticsEventSchemaAuditReport } from '@/analytics/eventSchemaAudit';

function event(
  name: AnalyticsEvent['name'],
  payload: Record<string, unknown> = {}
): AnalyticsEvent {
  return {
    name,
    timestamp: Date.now(),
    payload,
  };
}

describe('analytics/eventSchemaAudit', () => {
  it('passes when required payload keys are present', () => {
    const report = buildAnalyticsEventSchemaAuditReport([
      event('recommendation_requested', { userId: 'u1' }),
      event('recommendation_merchant_selected', { userId: 'u1', merchantId: 'swiggy' }),
      event('runtime_error', {
        context: 'search',
        errorCategory: 'render',
        errorSeverity: 'warning',
        errorFingerprint: 'search.render.null',
      }),
      event('strategy_opened', { strategyId: 's1' }), // not checked by schema map
    ]);

    expect(report.totalEvents).toBe(4);
    expect(report.checkedEvents).toBe(3);
    expect(report.status).toBe('pass');
    expect(report.issues).toHaveLength(0);
    expect(report.issueCount).toBe(0);
  });

  it('aggregates warning issues for missing keys on non-runtime events', () => {
    const report = buildAnalyticsEventSchemaAuditReport([
      event('share_intake_applied', { userId: 'u1', source: 'share' }),
      event('share_intake_applied', { userId: 'u2', source: 'share' }),
      event('voice_entry_applied', {}),
    ]);

    expect(report.status).toBe('warn');
    expect(report.checkedEvents).toBe(3);
    expect(report.issueCount).toBe(3);
    expect(report.issues[0].severity).toBe('warning');
    expect(report.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          eventName: 'share_intake_applied',
          missingKeys: ['merchantId'],
          count: 2,
        }),
        expect.objectContaining({
          eventName: 'voice_entry_applied',
          missingKeys: ['length', 'userId'],
          count: 1,
        }),
      ])
    );
  });

  it('fails when runtime_error events miss required taxonomy fields', () => {
    const report = buildAnalyticsEventSchemaAuditReport([
      event('runtime_error', { context: 'settings' }),
      event('runtime_error', { context: 'settings', errorCategory: 'render' }),
    ]);

    expect(report.status).toBe('fail');
    expect(report.issues.some((issue) => issue.eventName === 'runtime_error' && issue.severity === 'error')).toBe(true);
    expect(report.issueCount).toBe(2);
  });
});
