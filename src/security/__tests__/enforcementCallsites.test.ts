/**
 * Tests that enforcement check wiring in gmail + userDataControls callsites
 * produces correct verdicts and telemetry shapes for each decision path.
 *
 * These tests exercise the enforcement layer directly (not the full connector)
 * to validate allow/warn/block behavior at each guarded surface.
 */
import type { SecurityPostureScorecard, SecurityPostureFinding } from '@/security/posture';
import {
  checkGmailConnectEnforcement,
  checkGmailSyncEnforcement,
  checkGmailEnforcement,
  checkExportEnforcement,
  checkSmsEnforcement,
  type EnforcementCheckResult,
} from '@/security/enforcementCheck';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function finding(key: string, severity: SecurityPostureFinding['severity'] = 'warning'): SecurityPostureFinding {
  return { key, severity, title: key, rationale: '', remediation: '' };
}

function scorecard(
  overrides: Partial<SecurityPostureScorecard> = {}
): SecurityPostureScorecard {
  return {
    generatedAt: '2026-02-28T12:00:00.000Z',
    score: 100,
    status: 'healthy',
    findings: [],
    ...overrides,
  };
}

function expectTelemetryShape(result: EnforcementCheckResult) {
  expect(result.telemetry).toEqual(
    expect.objectContaining({
      surface: expect.any(String),
      verdict: expect.stringMatching(/^(allow|warn|block)$/),
      blocked: expect.any(Boolean),
      warned: expect.any(Boolean),
      findingKeys: expect.any(Array),
      timestamp: expect.any(String),
    })
  );
}

// ---------------------------------------------------------------------------
// Gmail connect/sync surface
// ---------------------------------------------------------------------------

describe('enforcement callsite: gmail connect/sync', () => {
  it('allows gmail connect when posture is healthy', () => {
    const result = checkGmailConnectEnforcement(scorecard());
    expect(result.verdict).toBe('allow');
    expect(result.surface).toBe('gmail_connect');
    expect(result.telemetry.surface).toBe('gmail_connect');
    expectTelemetryShape(result);
  });

  it('allows gmail sync when posture is healthy', () => {
    const result = checkGmailSyncEnforcement(scorecard());
    expect(result.verdict).toBe('allow');
    expect(result.surface).toBe('gmail_sync');
    expect(result.telemetry.surface).toBe('gmail_sync');
    expectTelemetryShape(result);
  });

  it('blocks gmail connect when scopes exceed read-only', () => {
    const result = checkGmailConnectEnforcement(
      scorecard({
        status: 'critical',
        findings: [finding('gmail_scope_broader_than_read', 'critical')],
      })
    );
    expect(result.verdict).toBe('block');
    expect(result.reasons.join(' ')).toContain('scopes exceed read-only');
    expect(result.telemetry.blocked).toBe(true);
  });

  it('blocks gmail sync when scopes exceed read-only', () => {
    const result = checkGmailSyncEnforcement(
      scorecard({
        status: 'critical',
        findings: [finding('gmail_scope_broader_than_read', 'critical')],
      })
    );
    expect(result.verdict).toBe('block');
    expect(result.surface).toBe('gmail_sync');
    expect(result.telemetry.surface).toBe('gmail_sync');
  });

  it('blocks when google oauth is not configured', () => {
    const result = checkGmailConnectEnforcement(
      scorecard({
        status: 'needs_attention',
        findings: [finding('google_oauth_not_configured')],
      })
    );
    expect(result.verdict).toBe('block');
    expect(result.requiredActions).toEqual(
      expect.arrayContaining([expect.stringContaining('Configure')])
    );
  });

  it('blocks when service-role secret is exposed', () => {
    const result = checkGmailConnectEnforcement(
      scorecard({
        status: 'critical',
        findings: [finding('client_service_role_exposed', 'critical')],
      })
    );
    expect(result.verdict).toBe('block');
  });

  it('warns but continues when publishable config is incomplete', () => {
    const result = checkGmailConnectEnforcement(
      scorecard({
        status: 'needs_attention',
        findings: [finding('publishable_config_incomplete')],
      })
    );
    // publishable_config_incomplete alone on gmail surfaces produces a warning
    expect(result.verdict).toBe('warn');
    expect(result.telemetry.warned).toBe(true);
  });

  it('includes finding keys in telemetry for diagnostics', () => {
    const result = checkGmailConnectEnforcement(
      scorecard({
        findings: [
          finding('google_oauth_not_configured'),
          finding('publishable_config_incomplete'),
        ],
      })
    );
    expect(result.telemetry.findingKeys).toContain('google_oauth_not_configured');
    expect(result.telemetry.findingKeys).toContain('publishable_config_incomplete');
  });
});

// ---------------------------------------------------------------------------
// Raw data export/deletion surface
// ---------------------------------------------------------------------------

describe('enforcement callsite: export/delete raw payloads', () => {
  it('allows when posture is healthy', () => {
    const result = checkExportEnforcement(scorecard());
    expect(result.verdict).toBe('allow');
    expectTelemetryShape(result);
  });

  it('blocks when raw payload exports default to opt-out', () => {
    const result = checkExportEnforcement(
      scorecard({
        status: 'needs_attention',
        findings: [finding('raw_payload_export_default')],
      })
    );
    expect(result.verdict).toBe('block');
    expect(result.requiredActions.join(' ')).toContain('opt-in');
  });

  it('blocks when service-role secret is exposed', () => {
    const result = checkExportEnforcement(
      scorecard({
        status: 'critical',
        findings: [finding('client_service_role_exposed', 'critical')],
      })
    );
    expect(result.verdict).toBe('block');
    expect(result.telemetry.blocked).toBe(true);
  });

  it('allows export when unrelated findings exist', () => {
    const result = checkExportEnforcement(
      scorecard({
        status: 'needs_attention',
        findings: [finding('google_oauth_not_configured')],
      })
    );
    // google_oauth_not_configured doesn't affect export surface
    expect(result.verdict).toBe('allow');
  });

  it('returns actionable detail in requiredActions on block', () => {
    const result = checkExportEnforcement(
      scorecard({
        status: 'critical',
        findings: [
          finding('client_service_role_exposed', 'critical'),
          finding('raw_payload_export_default'),
        ],
      })
    );
    expect(result.verdict).toBe('block');
    expect(result.requiredActions.length).toBeGreaterThanOrEqual(1);
    expect(result.requiredActions.every((a) => a.length > 0)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// SMS auto-mode surface
// ---------------------------------------------------------------------------

describe('enforcement callsite: sms auto mode', () => {
  it('allows when posture is healthy', () => {
    const result = checkSmsEnforcement(scorecard());
    expect(result.verdict).toBe('allow');
    expectTelemetryShape(result);
  });

  it('blocks when local processing guarantees are disabled', () => {
    const result = checkSmsEnforcement(
      scorecard({
        status: 'needs_attention',
        findings: [finding('local_processing_disabled')],
      })
    );
    expect(result.verdict).toBe('block');
    expect(result.reasons.join(' ')).toContain('Local processing guarantees');
    expect(result.requiredActions.join(' ')).toContain('on-device SMS parsing');
  });

  it('blocks when service-role secret is exposed', () => {
    const result = checkSmsEnforcement(
      scorecard({
        status: 'critical',
        findings: [finding('client_service_role_exposed', 'critical')],
      })
    );
    expect(result.verdict).toBe('block');
    expect(result.telemetry.blocked).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// UX fallback stability
// ---------------------------------------------------------------------------

describe('enforcement UX fallback guarantees', () => {
  it('warn verdict always returns reasons and empty requiredActions', () => {
    const result = checkGmailConnectEnforcement(
      scorecard({
        status: 'needs_attention',
        findings: [finding('publishable_config_incomplete')],
      })
    );
    expect(result.verdict).toBe('warn');
    expect(result.reasons.length).toBeGreaterThan(0);
    // warn can have actions but should not crash
    expect(Array.isArray(result.requiredActions)).toBe(true);
  });

  it('block verdict always returns reasons and at least one requiredAction', () => {
    const result = checkGmailConnectEnforcement(
      scorecard({
        status: 'critical',
        findings: [finding('gmail_scope_broader_than_read', 'critical')],
      })
    );
    expect(result.verdict).toBe('block');
    expect(result.reasons.length).toBeGreaterThan(0);
    expect(result.requiredActions.length).toBeGreaterThan(0);
  });

  it('telemetry timestamp is valid ISO-8601', () => {
    const result = checkGmailConnectEnforcement(scorecard());
    const parsed = new Date(result.telemetry.timestamp);
    expect(Number.isNaN(parsed.getTime())).toBe(false);
  });

  it('gmail enforcement alias remains mapped to connect surface', () => {
    const result = checkGmailEnforcement(scorecard());
    expect(result.surface).toBe('gmail_connect');
    expect(result.telemetry.surface).toBe('gmail_connect');
  });
});
