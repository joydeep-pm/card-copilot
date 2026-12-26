import { buildAdvisoryRuntimeComplianceGateReport } from '@/analytics/advisoryRuntimeComplianceGate';
import type { AdvisoryGuardrailAuditReport } from '@/analytics/advisoryGuardrailAudit';
import type { RuntimeQaReleaseGateReport } from '@/analytics/runtimeQaReleaseGate';

function advisory(overrides?: Partial<AdvisoryGuardrailAuditReport>): AdvisoryGuardrailAuditReport {
  return {
    totalBlocked: 0,
    byScheme: {},
    bySurface: {},
    byReason: {},
    unsafeSchemes: [],
    missingPayloadDetails: 0,
    repeatOffenders: [],
    status: 'pass',
    issues: [],
    ...overrides,
  };
}

function runtimeGate(overrides?: Partial<RuntimeQaReleaseGateReport>): RuntimeQaReleaseGateReport {
  return {
    generatedAt: new Date(0).toISOString(),
    decision: 'ship',
    status: 'pass',
    checks: [],
    blockerCount: 0,
    warningCount: 0,
    issues: [],
    recommendedActions: [],
    ...overrides,
  };
}

describe('analytics/advisoryRuntimeComplianceGate', () => {
  it('ships when advisory + runtime gate are healthy', () => {
    const report = buildAdvisoryRuntimeComplianceGateReport({
      advisoryGuardrailAudit: advisory(),
      runtimeQaReleaseGate: runtimeGate(),
    });
    expect(report.status).toBe('pass');
    expect(report.decision).toBe('ship');
  });

  it('holds when runtime or advisory blockers exist', () => {
    const report = buildAdvisoryRuntimeComplianceGateReport({
      advisoryGuardrailAudit: advisory({
        totalBlocked: 8,
        unsafeSchemes: ['upi'],
        status: 'fail',
        issues: ['High volume of blocked transaction-initiation schemes (8 events).'],
      }),
      runtimeQaReleaseGate: runtimeGate({
        decision: 'hold',
        status: 'fail',
        issues: [{ source: 'runtime_qa', severity: 'error', key: 'focus_drift', message: 'Repeated focus drift' }],
      }),
    });
    expect(report.decision).toBe('hold');
    expect(report.status).toBe('fail');
  });
});

