import type { SecurityPostureScorecard } from '@/security/posture';
import { buildSecurityEnforcementDecision } from '@/security/enforcementGate';

function scorecard(overrides: Partial<SecurityPostureScorecard> = {}): SecurityPostureScorecard {
  return {
    generatedAt: '2026-02-24T12:00:00.000Z',
    score: 92,
    status: 'healthy',
    findings: [],
    ...overrides,
  };
}

describe('security/enforcementGate', () => {
  it('blocks gmail surfaces for broad scopes and missing oauth config', () => {
    const decision = buildSecurityEnforcementDecision(
      'gmail_connect',
      scorecard({
        status: 'needs_attention',
        findings: [
          {
            key: 'gmail_scope_broader_than_read',
            severity: 'critical',
            title: 'Scopes too broad',
            rationale: '',
            remediation: '',
          },
          {
            key: 'google_oauth_not_configured',
            severity: 'warning',
            title: 'OAuth missing',
            rationale: '',
            remediation: '',
          },
          {
            key: 'publishable_config_incomplete',
            severity: 'warning',
            title: 'Publishable missing',
            rationale: '',
            remediation: '',
          },
        ],
      })
    );

    expect(decision.allowed).toBe(false);
    expect(decision.severity).toBe('critical');
    expect(decision.reasons.join(' ')).toContain('Gmail OAuth scopes exceed read-only minimum');
    expect(decision.requiredActions).toEqual(
      expect.arrayContaining([
        'Restrict Gmail OAuth scopes to read-only.',
        'Configure Google OAuth client IDs.',
      ])
    );
  });

  it('blocks sms auto mode when local processing guarantees are incomplete', () => {
    const decision = buildSecurityEnforcementDecision(
      'sms_auto_mode',
      scorecard({
        status: 'needs_attention',
        findings: [
          {
            key: 'local_processing_disabled',
            severity: 'warning',
            title: 'Local processing off',
            rationale: '',
            remediation: '',
          },
        ],
      })
    );

    expect(decision.allowed).toBe(false);
    expect(decision.severity).toBe('critical');
    expect(decision.reasons.join(' ')).toContain('Local processing guarantees are incomplete');
  });

  it('warns but allows release candidate when posture needs attention', () => {
    const decision = buildSecurityEnforcementDecision(
      'release_candidate',
      scorecard({ status: 'needs_attention' })
    );

    expect(decision.allowed).toBe(true);
    expect(decision.severity).toBe('warning');
    expect(decision.requiredActions[0]).toMatch(/Review and triage/i);
  });

  it('returns allowed info decision when no findings apply', () => {
    const decision = buildSecurityEnforcementDecision('export_raw_payloads', scorecard());

    expect(decision.allowed).toBe(true);
    expect(decision.severity).toBe('info');
    expect(decision.reasons).toEqual(['No blocking security posture findings for this surface.']);
  });
});
