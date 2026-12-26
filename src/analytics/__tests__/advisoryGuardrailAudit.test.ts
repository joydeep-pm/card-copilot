import type { AnalyticsEvent } from '@/analytics/events';
import { buildAdvisoryGuardrailAuditReport } from '@/analytics/advisoryGuardrailAudit';

function event(payload: Record<string, unknown>): AnalyticsEvent {
  return {
    name: 'advisory_guardrail_blocked',
    timestamp: Date.now(),
    payload,
  };
}

describe('analytics/advisoryGuardrailAudit', () => {
  it('summarizes blocked events by scheme/surface/reason and flags repeat offenders', () => {
    const report = buildAdvisoryGuardrailAuditReport([
      event({ scheme: 'upi', surface: 'post_tx_card', reason: 'transaction_initiation_blocked' }),
      event({ url: 'intent://pay', surface: 'deeplink', reason: 'transaction_initiation_blocked' }),
      event({ targetScheme: 'upi', context: 'search_result', violation: 'transaction_initiation_blocked' }),
      event({ url: 'tel:+911234567890', source: 'support_cta', blockReason: 'call_not_allowed' }),
    ], { repeatOffenderThreshold: 2, criticalSchemeFailThreshold: 10 });

    expect(report.totalBlocked).toBe(4);
    expect(report.byScheme.upi).toBe(2);
    expect(report.byScheme.intent).toBe(1);
    expect(report.bySurface.deeplink).toBe(1);
    expect(report.unsafeSchemes).toEqual(expect.arrayContaining(['intent', 'tel', 'upi']));
    expect(report.repeatOffenders).toEqual(expect.arrayContaining([{ scheme: 'upi', count: 2 }]));
    expect(report.status).toBe('warn');
  });

  it('flags missing payload details and critical block volumes', () => {
    const report = buildAdvisoryGuardrailAuditReport([
      event({}),
      event({ url: 'upi://pay?pa=x' }),
      event({ scheme: 'upi' }),
      event({ scheme: 'upi', surface: 'search', reason: 'blocked' }),
      event({ scheme: 'upi', surface: 'search', reason: 'blocked' }),
      event({ scheme: 'upi', surface: 'search', reason: 'blocked' }),
    ], { criticalSchemeFailThreshold: 4 });

    expect(report.missingPayloadDetails).toBeGreaterThan(0);
    expect(report.status).toBe('fail');
    expect(report.issues.join(' ')).toContain('High volume of blocked transaction-initiation schemes');
    expect(report.issues.join(' ')).toContain('missing scheme/surface/reason details');
  });
});
