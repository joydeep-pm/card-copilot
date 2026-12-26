/**
 * Aggregates enforcement audit, posture scorecard, and posture trend
 * into a release-ready security governance evidence report.
 *
 * Output: SecurityGovernanceEvidence JSON + markdown.
 * Reporting only — no UX or callsite changes.
 */

import type { EnforcementCheckAuditSummary } from '@/security/enforcementCheck';
import type { SecurityPostureScorecard, SecurityPostureFinding } from '@/security/posture';
import type { SecurityPostureTrendReport } from '@/security/postureTrend';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface BlockedSurfaceEntry {
  surface: string;
  blockCount: number;
}

export interface RemediationChecklistItem {
  findingKey: string;
  severity: SecurityPostureFinding['severity'];
  title: string;
  remediation: string;
  /** Whether this finding also triggered enforcement blocks */
  enforcementBlocking: boolean;
}

export interface SecurityGovernanceEvidence {
  generatedAt: string;
  status: 'pass' | 'warn' | 'fail';
  enforcementAudit: EnforcementCheckAuditSummary;
  posture: {
    score: number;
    status: SecurityPostureScorecard['status'];
    findingsCount: number;
    criticalCount: number;
  };
  trend: {
    snapshots: number;
    scoreDelta: number | null;
    criticalFindingsDelta: number | null;
    trendStatus: SecurityPostureTrendReport['status'];
  };
  blockedSurfaces: BlockedSurfaceEntry[];
  repeatedBlockers: EnforcementCheckAuditSummary['repeatedBlockerSignatures'];
  remediationChecklist: RemediationChecklistItem[];
}

// ---------------------------------------------------------------------------
// Builder
// ---------------------------------------------------------------------------

export interface SecurityGovernanceEvidenceInput {
  enforcementAudit: EnforcementCheckAuditSummary;
  scorecard: SecurityPostureScorecard;
  trendReport: SecurityPostureTrendReport;
  /** Finding keys that caused enforcement blocks (to flag in checklist) */
  enforcementBlockingKeys?: Set<string>;
  now?: Date;
}

function deriveBlockedSurfaces(
  audit: EnforcementCheckAuditSummary,
): BlockedSurfaceEntry[] {
  const entries: BlockedSurfaceEntry[] = [];
  for (const [surface, counts] of Object.entries(audit.perSurface)) {
    if (counts.block > 0) {
      entries.push({ surface, blockCount: counts.block });
    }
  }
  return entries.sort((a, b) => b.blockCount - a.blockCount);
}

function buildRemediationChecklist(
  scorecard: SecurityPostureScorecard,
  blockingKeys: Set<string>,
): RemediationChecklistItem[] {
  return scorecard.findings.map((f) => ({
    findingKey: f.key,
    severity: f.severity,
    title: f.title,
    remediation: f.remediation,
    enforcementBlocking: blockingKeys.has(f.key),
  }));
}

function aggregateStatus(
  audit: EnforcementCheckAuditSummary,
  scorecard: SecurityPostureScorecard,
  trendReport: SecurityPostureTrendReport,
): SecurityGovernanceEvidence['status'] {
  // Fail if any component is fail or posture is critical
  if (
    audit.status === 'fail' ||
    trendReport.status === 'fail' ||
    scorecard.status === 'critical'
  ) {
    return 'fail';
  }
  // Warn if any component is warn or posture needs attention
  if (
    audit.status === 'warn' ||
    trendReport.status === 'warn' ||
    scorecard.status === 'needs_attention'
  ) {
    return 'warn';
  }
  return 'pass';
}

export function buildSecurityGovernanceEvidence(
  input: SecurityGovernanceEvidenceInput,
): SecurityGovernanceEvidence {
  const now = input.now ?? new Date();
  const blockingKeys = input.enforcementBlockingKeys ?? new Set<string>();
  const blockedSurfaces = deriveBlockedSurfaces(input.enforcementAudit);
  const remediationChecklist = buildRemediationChecklist(
    input.scorecard,
    blockingKeys,
  );
  const criticalCount = input.scorecard.findings.filter(
    (f) => f.severity === 'critical',
  ).length;

  return {
    generatedAt: now.toISOString(),
    status: aggregateStatus(
      input.enforcementAudit,
      input.scorecard,
      input.trendReport,
    ),
    enforcementAudit: input.enforcementAudit,
    posture: {
      score: input.scorecard.score,
      status: input.scorecard.status,
      findingsCount: input.scorecard.findings.length,
      criticalCount,
    },
    trend: {
      snapshots: input.trendReport.snapshots,
      scoreDelta: input.trendReport.scoreDelta,
      criticalFindingsDelta: input.trendReport.criticalFindingsDelta,
      trendStatus: input.trendReport.status,
    },
    blockedSurfaces,
    repeatedBlockers: input.enforcementAudit.repeatedBlockerSignatures,
    remediationChecklist,
  };
}

// ---------------------------------------------------------------------------
// Markdown renderer
// ---------------------------------------------------------------------------

function statusBadge(status: string): string {
  return status.toUpperCase();
}

export function renderSecurityGovernanceEvidenceMarkdown(
  evidence: SecurityGovernanceEvidence,
): string {
  const lines: string[] = [
    `# Security Governance Evidence`,
    ``,
    `Generated: ${evidence.generatedAt}`,
    `Overall status: **${statusBadge(evidence.status)}**`,
    ``,
    `## Posture Summary`,
    ``,
    `| Metric | Value |`,
    `|--------|-------|`,
    `| Score | ${evidence.posture.score} |`,
    `| Status | ${evidence.posture.status} |`,
    `| Findings | ${evidence.posture.findingsCount} |`,
    `| Critical | ${evidence.posture.criticalCount} |`,
    ``,
    `## Enforcement Audit`,
    ``,
    `| Metric | Value |`,
    `|--------|-------|`,
    `| Total checks | ${evidence.enforcementAudit.totalChecks} |`,
    `| Audit status | ${statusBadge(evidence.enforcementAudit.status)} |`,
    ``,
  ];

  // Per-surface table
  const surfaces = Object.entries(evidence.enforcementAudit.perSurface);
  if (surfaces.length > 0) {
    lines.push(`### Per-Surface Verdicts`);
    lines.push(``);
    lines.push(`| Surface | Allow | Warn | Block |`);
    lines.push(`|---------|-------|------|-------|`);
    for (const [surface, counts] of surfaces) {
      lines.push(
        `| ${surface} | ${counts.allow} | ${counts.warn} | ${counts.block} |`,
      );
    }
    lines.push(``);
  }

  // Blocked surfaces
  if (evidence.blockedSurfaces.length > 0) {
    lines.push(`## Blocked Surfaces`);
    lines.push(``);
    for (const bs of evidence.blockedSurfaces) {
      lines.push(`- **${bs.surface}**: ${bs.blockCount} block(s)`);
    }
    lines.push(``);
  }

  // Repeated blockers
  if (evidence.repeatedBlockers.length > 0) {
    lines.push(`## Repeated Blockers`);
    lines.push(``);
    lines.push(`| Reason | Count |`);
    lines.push(`|--------|-------|`);
    for (const rb of evidence.repeatedBlockers) {
      lines.push(`| ${rb.reason} | ${rb.count} |`);
    }
    lines.push(``);
  }

  // Trend
  lines.push(`## Posture Trend`);
  lines.push(``);
  lines.push(`| Metric | Value |`);
  lines.push(`|--------|-------|`);
  lines.push(`| Snapshots | ${evidence.trend.snapshots} |`);
  lines.push(`| Score delta | ${evidence.trend.scoreDelta ?? '-'} |`);
  lines.push(
    `| Critical delta | ${evidence.trend.criticalFindingsDelta ?? '-'} |`,
  );
  lines.push(`| Trend status | ${statusBadge(evidence.trend.trendStatus)} |`);
  lines.push(``);

  // Remediation checklist
  if (evidence.remediationChecklist.length > 0) {
    lines.push(`## Remediation Checklist`);
    lines.push(``);
    lines.push(`| Finding | Severity | Enforcement Blocking | Remediation |`);
    lines.push(`|---------|----------|---------------------|-------------|`);
    for (const item of evidence.remediationChecklist) {
      const blocking = item.enforcementBlocking ? 'Yes' : 'No';
      lines.push(
        `| ${item.title} | ${item.severity} | ${blocking} | ${item.remediation} |`,
      );
    }
    lines.push(``);
  }

  return lines.join('\n');
}
