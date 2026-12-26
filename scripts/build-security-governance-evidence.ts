/**
 * Aggregates enforcement audit, posture scorecard, and posture trend
 * into security-governance-evidence.json + .md under OUT_DIR/validation/.
 *
 * Usage:
 *   npx tsx scripts/build-security-governance-evidence.ts
 *
 * Env:
 *   OUT_DIR — root output dir (default: /tmp/cardcopilot-runtime-qa)
 *
 * Inputs read from OUT_DIR/validation/:
 *   - enforcement-audit.json   (EnforcementCheckAuditSummary)
 *   - security-posture.json    (SecurityPostureScorecard)
 *   - security-posture-trend-report.json (SecurityPostureTrendReport)
 *
 * Outputs written to OUT_DIR/validation/:
 *   - security-governance-evidence.json
 *   - security-governance-evidence.md
 */

import fs from 'node:fs';
import path from 'node:path';
import type { EnforcementCheckAuditSummary } from '../src/security/enforcementCheck';
import type { SecurityPostureScorecard } from '../src/security/posture';
import type { SecurityPostureTrendReport } from '../src/security/postureTrend';
import {
  buildSecurityGovernanceEvidence,
  renderSecurityGovernanceEvidenceMarkdown,
} from '../src/qa/securityGovernanceEvidence';

const OUT_DIR = process.env.OUT_DIR || '/tmp/cardcopilot-runtime-qa';
const VALIDATION_DIR = path.join(OUT_DIR, 'validation');

function readJsonSafe<T>(filePath: string): T | null {
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

/**
 * Derive blocking finding keys: if enforcement audit has per-surface blocks,
 * and scorecard has matching findings, flag those finding keys.
 */
function deriveBlockingKeys(
  audit: EnforcementCheckAuditSummary,
  scorecard: SecurityPostureScorecard,
): Set<string> {
  const hasBlocks = Object.values(audit.perSurface).some((c) => c.block > 0);
  if (!hasBlocks) return new Set();
  // Conservative: flag all critical findings as potentially blocking
  return new Set(
    scorecard.findings
      .filter((f) => f.severity === 'critical')
      .map((f) => f.key),
  );
}

function emptyAudit(): EnforcementCheckAuditSummary {
  return { totalChecks: 0, perSurface: {}, repeatedBlockerSignatures: [], status: 'pass' };
}

function emptyTrend(): SecurityPostureTrendReport {
  return {
    snapshots: 0,
    latestTimestamp: null,
    baselineTimestamp: null,
    latestScore: null,
    baselineScore: null,
    scoreDelta: null,
    latestStatus: 'unknown',
    baselineStatus: 'unknown',
    criticalFindingsDelta: null,
    issues: [],
    status: 'pass',
  };
}

function main() {
  fs.mkdirSync(VALIDATION_DIR, { recursive: true });

  const audit =
    readJsonSafe<EnforcementCheckAuditSummary>(path.join(VALIDATION_DIR, 'enforcement-audit.json'))
    ?? emptyAudit();

  const scorecard =
    readJsonSafe<SecurityPostureScorecard>(path.join(VALIDATION_DIR, 'security-posture.json'));

  if (!scorecard) {
    console.error('ERROR: security-posture.json not found in', VALIDATION_DIR);
    process.exit(1);
  }

  const trend =
    readJsonSafe<SecurityPostureTrendReport>(path.join(VALIDATION_DIR, 'security-posture-trend-report.json'))
    ?? emptyTrend();

  const blockingKeys = deriveBlockingKeys(audit, scorecard);

  const evidence = buildSecurityGovernanceEvidence({
    enforcementAudit: audit,
    scorecard,
    trendReport: trend,
    enforcementBlockingKeys: blockingKeys,
  });

  const jsonPath = path.join(VALIDATION_DIR, 'security-governance-evidence.json');
  fs.writeFileSync(jsonPath, JSON.stringify(evidence, null, 2) + '\n');
  console.log(`Wrote: ${jsonPath}`);

  const mdPath = path.join(VALIDATION_DIR, 'security-governance-evidence.md');
  fs.writeFileSync(mdPath, renderSecurityGovernanceEvidenceMarkdown(evidence));
  console.log(`Wrote: ${mdPath}`);

  console.log(`\nSecurity governance evidence: ${evidence.status.toUpperCase()}`);
  console.log(`  Posture: ${evidence.posture.score}/100 (${evidence.posture.status})`);
  console.log(`  Enforcement audit: ${evidence.enforcementAudit.status}`);
  console.log(`  Blocked surfaces: ${evidence.blockedSurfaces.length}`);
  console.log(`  Repeated blockers: ${evidence.repeatedBlockers.length}`);
  console.log(`  Remediation items: ${evidence.remediationChecklist.length}`);
}

main();
