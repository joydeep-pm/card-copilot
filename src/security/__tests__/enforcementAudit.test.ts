import type { SecurityEnforcementDecision } from '@/security/enforcementGate';
import { buildSecurityEnforcementAuditReport } from '@/security/enforcementAudit';

function decision(overrides: Partial<SecurityEnforcementDecision> = {}): SecurityEnforcementDecision {
  return {
    surface: 'gmail_sync',
    allowed: true,
    severity: 'info',
    reasons: ['No blocking security posture findings for this surface.'],
    requiredActions: [],
    ...overrides,
  };
}

describe('security/enforcementAudit', () => {
  it('summarizes blocked decisions and repeated blockers', () => {
    const report = buildSecurityEnforcementAuditReport([
      decision({ allowed: false, severity: 'critical', reasons: ['Gmail OAuth scopes exceed read-only minimum.'] }),
      decision({ allowed: false, severity: 'critical', reasons: ['Gmail OAuth scopes exceed read-only minimum.'], surface: 'gmail_connect' }),
      decision({ allowed: false, severity: 'critical', reasons: ['Google OAuth is not configured.'], surface: 'gmail_connect' }),
      decision({ severity: 'warning', reasons: ['Security posture needs attention before release sign-off.'], surface: 'release_candidate' }),
    ], { repeatedBlockerThreshold: 2, failBlockedThreshold: 4 });

    expect(report.totalDecisions).toBe(4);
    expect(report.blockedDecisions).toBe(3);
    expect(report.warningDecisions).toBe(1);
    expect(report.bySurface.gmail_connect.blocked).toBe(2);
    expect(report.repeatedBlockers).toEqual(
      expect.arrayContaining([{ reason: 'Gmail OAuth scopes exceed read-only minimum.', count: 2 }])
    );
    expect(report.status).toBe('warn');
  });

  it('fails on high blocked decision volume', () => {
    const report = buildSecurityEnforcementAuditReport(
      Array.from({ length: 5 }, () =>
        decision({ allowed: false, severity: 'critical', reasons: ['Service-role secret appears client-side.'] })
      ),
      { failBlockedThreshold: 5 }
    );

    expect(report.status).toBe('fail');
    expect(report.issues.join(' ')).toContain('High volume of blocked enforcement decisions');
  });
});

