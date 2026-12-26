import type { SecurityPostureScorecard } from '@/security/posture';
import {
  checkEnforcement,
  checkGmailConnectEnforcement,
  checkGmailSyncEnforcement,
  checkGmailEnforcement,
  checkExportEnforcement,
  buildEnforcementCheckAuditSummary,
} from '@/security/enforcementCheck';

function scorecard(overrides: Partial<SecurityPostureScorecard> = {}): SecurityPostureScorecard {
  return {
    generatedAt: '2026-02-28T12:00:00.000Z',
    score: 100,
    status: 'healthy',
    findings: [],
    ...overrides,
  };
}

describe('security/enforcementCheck', () => {
  // ---------- allow / warn / block ----------

  it('returns allow verdict when posture is healthy', () => {
    const result = checkEnforcement('gmail_connect', scorecard());
    expect(result.verdict).toBe('allow');
    expect(result.telemetry.blocked).toBe(false);
    expect(result.telemetry.warned).toBe(false);
  });

  it('returns block verdict for gmail when scopes are too broad', () => {
    const result = checkGmailConnectEnforcement(
      scorecard({
        status: 'needs_attention',
        findings: [
          { key: 'gmail_scope_broader_than_read', severity: 'critical', title: '', rationale: '', remediation: '' },
        ],
      })
    );
    expect(result.verdict).toBe('block');
    expect(result.telemetry.blocked).toBe(true);
    expect(result.reasons.join(' ')).toContain('scopes exceed read-only');
  });

  it('uses gmail_sync surface for sync-specific enforcement wrapper', () => {
    const result = checkGmailSyncEnforcement(scorecard());
    expect(result.surface).toBe('gmail_sync');
    expect(result.telemetry.surface).toBe('gmail_sync');
  });

  it('retains backward-compatible gmail enforcement alias behavior', () => {
    const result = checkGmailEnforcement(scorecard());
    expect(result.surface).toBe('gmail_connect');
    expect(result.telemetry.surface).toBe('gmail_connect');
  });

  it('returns block verdict for export when raw payloads default enabled', () => {
    const result = checkExportEnforcement(
      scorecard({
        status: 'needs_attention',
        findings: [
          { key: 'raw_payload_export_default', severity: 'warning', title: '', rationale: '', remediation: '' },
        ],
      })
    );
    expect(result.verdict).toBe('block');
  });

  it('returns warn verdict for release_candidate with needs_attention posture', () => {
    const result = checkEnforcement('release_candidate', scorecard({ status: 'needs_attention' }));
    expect(result.verdict).toBe('warn');
    expect(result.telemetry.warned).toBe(true);
  });

  it('telemetry includes finding keys from scorecard', () => {
    const result = checkEnforcement(
      'gmail_connect',
      scorecard({
        findings: [
          { key: 'google_oauth_not_configured', severity: 'warning', title: '', rationale: '', remediation: '' },
        ],
      })
    );
    expect(result.telemetry.findingKeys).toContain('google_oauth_not_configured');
  });

  // ---------- audit summary ----------

  it('aggregates per-surface counts in audit summary', () => {
    const results = [
      checkEnforcement('gmail_connect', scorecard()),
      checkEnforcement('gmail_connect', scorecard({
        status: 'needs_attention',
        findings: [{ key: 'gmail_scope_broader_than_read', severity: 'critical', title: '', rationale: '', remediation: '' }],
      })),
      checkEnforcement('export_raw_payloads', scorecard()),
    ];

    const audit = buildEnforcementCheckAuditSummary(results);
    expect(audit.totalChecks).toBe(3);
    expect(audit.perSurface.gmail_connect.allow).toBe(1);
    expect(audit.perSurface.gmail_connect.block).toBe(1);
    expect(audit.perSurface.export_raw_payloads.allow).toBe(1);
    expect(audit.status).toBe('warn');
  });

  it('fails audit when block count exceeds threshold', () => {
    const blocked = checkEnforcement('gmail_connect', scorecard({
      status: 'needs_attention',
      findings: [{ key: 'gmail_scope_broader_than_read', severity: 'critical', title: '', rationale: '', remediation: '' }],
    }));

    const audit = buildEnforcementCheckAuditSummary(
      [blocked, blocked, blocked],
      { blockFailThreshold: 3 }
    );
    expect(audit.status).toBe('fail');
  });

  it('tracks repeated blocker signatures', () => {
    const blocked = checkEnforcement('gmail_sync', scorecard({
      status: 'critical',
      findings: [
        { key: 'client_service_role_exposed', severity: 'critical', title: '', rationale: '', remediation: '' },
      ],
    }));

    const audit = buildEnforcementCheckAuditSummary(
      [blocked, blocked, blocked],
      { repeatedBlockerThreshold: 2 }
    );
    expect(audit.repeatedBlockerSignatures.length).toBeGreaterThan(0);
    expect(audit.repeatedBlockerSignatures[0].count).toBeGreaterThanOrEqual(2);
  });

  it('returns pass for all-allow results', () => {
    const results = [
      checkEnforcement('gmail_connect', scorecard()),
      checkEnforcement('export_raw_payloads', scorecard()),
    ];
    const audit = buildEnforcementCheckAuditSummary(results);
    expect(audit.status).toBe('pass');
  });
});
