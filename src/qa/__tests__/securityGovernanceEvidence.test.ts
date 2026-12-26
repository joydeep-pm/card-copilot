import type { EnforcementCheckAuditSummary } from '@/security/enforcementCheck';
import type { SecurityPostureScorecard } from '@/security/posture';
import type { SecurityPostureTrendReport } from '@/security/postureTrend';
import {
  buildSecurityGovernanceEvidence,
  renderSecurityGovernanceEvidenceMarkdown,
} from '@/qa/securityGovernanceEvidence';

// ---------------------------------------------------------------------------
// Factories
// ---------------------------------------------------------------------------

function auditSummary(
  overrides: Partial<EnforcementCheckAuditSummary> = {},
): EnforcementCheckAuditSummary {
  return {
    totalChecks: 4,
    perSurface: { gmail_connect: { allow: 2, warn: 0, block: 0 } },
    repeatedBlockerSignatures: [],
    status: 'pass',
    ...overrides,
  };
}

function scorecard(
  overrides: Partial<SecurityPostureScorecard> = {},
): SecurityPostureScorecard {
  return {
    generatedAt: '2026-03-01T00:00:00.000Z',
    score: 100,
    status: 'healthy',
    findings: [],
    ...overrides,
  };
}

function trendReport(
  overrides: Partial<SecurityPostureTrendReport> = {},
): SecurityPostureTrendReport {
  return {
    snapshots: 3,
    latestTimestamp: Date.now(),
    baselineTimestamp: Date.now() - 86400000,
    latestScore: 100,
    baselineScore: 100,
    scoreDelta: 0,
    latestStatus: 'healthy',
    baselineStatus: 'healthy',
    criticalFindingsDelta: 0,
    issues: [],
    status: 'pass',
    ...overrides,
  };
}

const NOW = new Date('2026-03-01T12:00:00.000Z');

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('qa/securityGovernanceEvidence', () => {
  // ---------- overall status transitions ----------

  it('returns pass when all inputs are clean', () => {
    const evidence = buildSecurityGovernanceEvidence({
      enforcementAudit: auditSummary(),
      scorecard: scorecard(),
      trendReport: trendReport(),
      now: NOW,
    });
    expect(evidence.status).toBe('pass');
    expect(evidence.blockedSurfaces).toHaveLength(0);
    expect(evidence.repeatedBlockers).toHaveLength(0);
    expect(evidence.remediationChecklist).toHaveLength(0);
  });

  it('returns warn when audit status is warn', () => {
    const evidence = buildSecurityGovernanceEvidence({
      enforcementAudit: auditSummary({ status: 'warn' }),
      scorecard: scorecard(),
      trendReport: trendReport(),
      now: NOW,
    });
    expect(evidence.status).toBe('warn');
  });

  it('returns warn when posture is needs_attention', () => {
    const evidence = buildSecurityGovernanceEvidence({
      enforcementAudit: auditSummary(),
      scorecard: scorecard({ status: 'needs_attention', score: 75 }),
      trendReport: trendReport(),
      now: NOW,
    });
    expect(evidence.status).toBe('warn');
  });

  it('returns warn when trend status is warn', () => {
    const evidence = buildSecurityGovernanceEvidence({
      enforcementAudit: auditSummary(),
      scorecard: scorecard(),
      trendReport: trendReport({ status: 'warn' }),
      now: NOW,
    });
    expect(evidence.status).toBe('warn');
  });

  it('returns fail when audit status is fail', () => {
    const evidence = buildSecurityGovernanceEvidence({
      enforcementAudit: auditSummary({ status: 'fail' }),
      scorecard: scorecard(),
      trendReport: trendReport(),
      now: NOW,
    });
    expect(evidence.status).toBe('fail');
  });

  it('returns fail when posture is critical', () => {
    const evidence = buildSecurityGovernanceEvidence({
      enforcementAudit: auditSummary(),
      scorecard: scorecard({
        status: 'critical',
        score: 30,
        findings: [
          { key: 'client_service_role_exposed', severity: 'critical', title: 'T', rationale: 'R', remediation: 'Fix' },
        ],
      }),
      trendReport: trendReport(),
      now: NOW,
    });
    expect(evidence.status).toBe('fail');
  });

  it('returns fail when trend status is fail', () => {
    const evidence = buildSecurityGovernanceEvidence({
      enforcementAudit: auditSummary(),
      scorecard: scorecard(),
      trendReport: trendReport({ status: 'fail' }),
      now: NOW,
    });
    expect(evidence.status).toBe('fail');
  });

  // ---------- blocked surfaces ----------

  it('extracts blocked surfaces from per-surface audit counts', () => {
    const evidence = buildSecurityGovernanceEvidence({
      enforcementAudit: auditSummary({
        status: 'warn',
        perSurface: {
          gmail_connect: { allow: 1, warn: 0, block: 2 },
          export_raw_payloads: { allow: 0, warn: 0, block: 1 },
          sms_auto_mode: { allow: 3, warn: 0, block: 0 },
        },
      }),
      scorecard: scorecard(),
      trendReport: trendReport(),
      now: NOW,
    });
    expect(evidence.blockedSurfaces).toHaveLength(2);
    expect(evidence.blockedSurfaces[0].surface).toBe('gmail_connect');
    expect(evidence.blockedSurfaces[0].blockCount).toBe(2);
    expect(evidence.blockedSurfaces[1].surface).toBe('export_raw_payloads');
  });

  // ---------- repeated blockers ----------

  it('forwards repeated blocker signatures from audit', () => {
    const evidence = buildSecurityGovernanceEvidence({
      enforcementAudit: auditSummary({
        status: 'warn',
        repeatedBlockerSignatures: [
          { reason: 'Gmail scopes exceed read-only minimum', count: 4 },
        ],
      }),
      scorecard: scorecard(),
      trendReport: trendReport(),
      now: NOW,
    });
    expect(evidence.repeatedBlockers).toHaveLength(1);
    expect(evidence.repeatedBlockers[0].count).toBe(4);
  });

  // ---------- remediation checklist ----------

  it('builds remediation checklist from scorecard findings', () => {
    const evidence = buildSecurityGovernanceEvidence({
      enforcementAudit: auditSummary(),
      scorecard: scorecard({
        status: 'needs_attention',
        score: 75,
        findings: [
          { key: 'google_oauth_not_configured', severity: 'warning', title: 'OAuth missing', rationale: 'R', remediation: 'Configure OAuth' },
          { key: 'gmail_scope_broader_than_read', severity: 'critical', title: 'Scope too broad', rationale: 'R', remediation: 'Restrict scopes' },
        ],
      }),
      enforcementBlockingKeys: new Set(['gmail_scope_broader_than_read']),
      trendReport: trendReport(),
      now: NOW,
    });
    expect(evidence.remediationChecklist).toHaveLength(2);
    const oauthItem = evidence.remediationChecklist.find((i) => i.findingKey === 'google_oauth_not_configured');
    expect(oauthItem?.enforcementBlocking).toBe(false);
    const scopeItem = evidence.remediationChecklist.find((i) => i.findingKey === 'gmail_scope_broader_than_read');
    expect(scopeItem?.enforcementBlocking).toBe(true);
    expect(scopeItem?.severity).toBe('critical');
  });

  // ---------- posture + trend forwarding ----------

  it('includes posture summary fields', () => {
    const evidence = buildSecurityGovernanceEvidence({
      enforcementAudit: auditSummary(),
      scorecard: scorecard({
        score: 82,
        status: 'needs_attention',
        findings: [
          { key: 'f1', severity: 'warning', title: 'T', rationale: 'R', remediation: 'Fix' },
          { key: 'f2', severity: 'critical', title: 'T', rationale: 'R', remediation: 'Fix' },
        ],
      }),
      trendReport: trendReport(),
      now: NOW,
    });
    expect(evidence.posture.score).toBe(82);
    expect(evidence.posture.findingsCount).toBe(2);
    expect(evidence.posture.criticalCount).toBe(1);
  });

  it('includes trend summary fields', () => {
    const evidence = buildSecurityGovernanceEvidence({
      enforcementAudit: auditSummary(),
      scorecard: scorecard(),
      trendReport: trendReport({ snapshots: 5, scoreDelta: -12, criticalFindingsDelta: 1, status: 'warn' }),
      now: NOW,
    });
    expect(evidence.trend.snapshots).toBe(5);
    expect(evidence.trend.scoreDelta).toBe(-12);
    expect(evidence.trend.criticalFindingsDelta).toBe(1);
    expect(evidence.trend.trendStatus).toBe('warn');
  });

  // ---------- warn→fail transitions with thresholds ----------

  it('transitions pass→warn when a single block exists in audit', () => {
    const evidence = buildSecurityGovernanceEvidence({
      enforcementAudit: auditSummary({
        status: 'warn',
        perSurface: { gmail_connect: { allow: 1, warn: 0, block: 1 } },
      }),
      scorecard: scorecard(),
      trendReport: trendReport(),
      now: NOW,
    });
    expect(evidence.status).toBe('warn');
  });

  it('transitions warn→fail when audit exceeds block threshold', () => {
    const evidence = buildSecurityGovernanceEvidence({
      enforcementAudit: auditSummary({
        status: 'fail',
        perSurface: { gmail_connect: { allow: 0, warn: 0, block: 5 } },
        repeatedBlockerSignatures: [{ reason: 'scope too broad', count: 5 }],
      }),
      scorecard: scorecard(),
      trendReport: trendReport(),
      now: NOW,
    });
    expect(evidence.status).toBe('fail');
    expect(evidence.repeatedBlockers[0].count).toBe(5);
  });

  // ---------- generatedAt ----------

  it('uses provided now for generatedAt timestamp', () => {
    const evidence = buildSecurityGovernanceEvidence({
      enforcementAudit: auditSummary(),
      scorecard: scorecard(),
      trendReport: trendReport(),
      now: NOW,
    });
    expect(evidence.generatedAt).toBe('2026-03-01T12:00:00.000Z');
  });

  // ---------- markdown rendering ----------

  it('renders markdown with all sections', () => {
    const evidence = buildSecurityGovernanceEvidence({
      enforcementAudit: auditSummary({
        status: 'warn',
        perSurface: {
          gmail_connect: { allow: 1, warn: 0, block: 2 },
        },
        repeatedBlockerSignatures: [{ reason: 'broad scopes', count: 2 }],
      }),
      scorecard: scorecard({
        score: 60,
        status: 'needs_attention',
        findings: [
          { key: 'f1', severity: 'critical', title: 'Bad scope', rationale: 'R', remediation: 'Restrict' },
        ],
      }),
      enforcementBlockingKeys: new Set(['f1']),
      trendReport: trendReport({ scoreDelta: -8, status: 'warn' }),
      now: NOW,
    });

    const md = renderSecurityGovernanceEvidenceMarkdown(evidence);
    expect(md).toContain('# Security Governance Evidence');
    expect(md).toContain('**WARN**');
    expect(md).toContain('gmail_connect');
    expect(md).toContain('Blocked Surfaces');
    expect(md).toContain('Repeated Blockers');
    expect(md).toContain('Remediation Checklist');
    expect(md).toContain('Bad scope');
    expect(md).toContain('Yes'); // enforcement blocking
    expect(md).toContain('Score delta | -8');
  });

  it('omits optional markdown sections when empty', () => {
    const evidence = buildSecurityGovernanceEvidence({
      enforcementAudit: auditSummary(),
      scorecard: scorecard(),
      trendReport: trendReport(),
      now: NOW,
    });

    const md = renderSecurityGovernanceEvidenceMarkdown(evidence);
    expect(md).toContain('**PASS**');
    expect(md).not.toContain('Blocked Surfaces');
    expect(md).not.toContain('Repeated Blockers');
    expect(md).not.toContain('Remediation Checklist');
  });
});
