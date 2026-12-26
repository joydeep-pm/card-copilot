import type { SecurityPostureScorecard } from '@/security/posture';
import type { SecurityEnforcementDecision, SecurityEnforcementSurface } from '@/security/enforcementGate';
import { buildSecurityEnforcementDecision } from '@/security/enforcementGate';

// ---------------------------------------------------------------------------
// Enforcement check wrapper — reusable across multiple guarded surfaces
// ---------------------------------------------------------------------------

export type EnforcementVerdict = 'allow' | 'warn' | 'block';

export interface EnforcementCheckResult {
  surface: SecurityEnforcementSurface;
  verdict: EnforcementVerdict;
  reasons: string[];
  requiredActions: string[];
  telemetry: {
    surface: SecurityEnforcementSurface;
    verdict: EnforcementVerdict;
    blocked: boolean;
    warned: boolean;
    findingKeys: string[];
    timestamp: string;
  };
}

export interface EnforcementCheckOptions {
  now?: Date;
}

function verdictFromDecision(decision: SecurityEnforcementDecision): EnforcementVerdict {
  if (!decision.allowed) return 'block';
  if (decision.severity === 'warning') return 'warn';
  return 'allow';
}

/**
 * Reusable enforcement-check wrapper.
 * Consumes a security posture scorecard and a target surface,
 * returns allow/warn/block with structured telemetry for logging.
 */
export function checkEnforcement(
  surface: SecurityEnforcementSurface,
  scorecard: SecurityPostureScorecard,
  options?: EnforcementCheckOptions
): EnforcementCheckResult {
  const now = options?.now ?? new Date();
  const decision = buildSecurityEnforcementDecision(surface, scorecard);
  const verdict = verdictFromDecision(decision);

  return {
    surface,
    verdict,
    reasons: decision.reasons,
    requiredActions: decision.requiredActions,
    telemetry: {
      surface,
      verdict,
      blocked: verdict === 'block',
      warned: verdict === 'warn',
      findingKeys: scorecard.findings.map((f) => f.key),
      timestamp: now.toISOString(),
    },
  };
}

// ---------------------------------------------------------------------------
// Convenience wrappers for the two high-risk surfaces
// ---------------------------------------------------------------------------

/** Gmail OAuth/connect enforcement check with telemetry. */
export function checkGmailConnectEnforcement(
  scorecard: SecurityPostureScorecard,
  options?: EnforcementCheckOptions
): EnforcementCheckResult {
  return checkEnforcement('gmail_connect', scorecard, options);
}

/** Gmail sync ingestion enforcement check with telemetry. */
export function checkGmailSyncEnforcement(
  scorecard: SecurityPostureScorecard,
  options?: EnforcementCheckOptions
): EnforcementCheckResult {
  return checkEnforcement('gmail_sync', scorecard, options);
}

/**
 * Backward-compatible alias retained while callsites migrate
 * to explicit connect/sync wrappers.
 */
export function checkGmailEnforcement(
  scorecard: SecurityPostureScorecard,
  options?: EnforcementCheckOptions
): EnforcementCheckResult {
  return checkGmailConnectEnforcement(scorecard, options);
}

/** Raw data export enforcement check with telemetry. */
export function checkExportEnforcement(
  scorecard: SecurityPostureScorecard,
  options?: EnforcementCheckOptions
): EnforcementCheckResult {
  return checkEnforcement('export_raw_payloads', scorecard, options);
}

/** SMS auto-mode ingestion enforcement check with telemetry. */
export function checkSmsEnforcement(
  scorecard: SecurityPostureScorecard,
  options?: EnforcementCheckOptions
): EnforcementCheckResult {
  return checkEnforcement('sms_auto_mode', scorecard, options);
}

// ---------------------------------------------------------------------------
// Enforcement audit extension — per-surface decision counts + repeated blocker list
// ---------------------------------------------------------------------------

export interface EnforcementCheckAuditSummary {
  totalChecks: number;
  perSurface: Record<string, { allow: number; warn: number; block: number }>;
  repeatedBlockerSignatures: { reason: string; count: number }[];
  status: 'pass' | 'warn' | 'fail';
}

export function buildEnforcementCheckAuditSummary(
  results: EnforcementCheckResult[],
  options?: { blockFailThreshold?: number; repeatedBlockerThreshold?: number }
): EnforcementCheckAuditSummary {
  const blockFailThreshold = options?.blockFailThreshold ?? 3;
  const repeatedBlockerThreshold = options?.repeatedBlockerThreshold ?? 2;

  const perSurface: EnforcementCheckAuditSummary['perSurface'] = {};
  const reasonCounts = new Map<string, number>();
  let totalBlocks = 0;

  for (const result of results) {
    if (!perSurface[result.surface]) {
      perSurface[result.surface] = { allow: 0, warn: 0, block: 0 };
    }
    perSurface[result.surface][result.verdict] += 1;
    if (result.verdict === 'block') {
      totalBlocks += 1;
      for (const reason of result.reasons) {
        reasonCounts.set(reason, (reasonCounts.get(reason) ?? 0) + 1);
      }
    }
  }

  const repeatedBlockerSignatures = [...reasonCounts.entries()]
    .filter(([, count]) => count >= repeatedBlockerThreshold)
    .sort((a, b) => b[1] - a[1])
    .map(([reason, count]) => ({ reason, count }));

  const status: EnforcementCheckAuditSummary['status'] =
    totalBlocks >= blockFailThreshold
      ? 'fail'
      : totalBlocks > 0 || repeatedBlockerSignatures.length > 0
        ? 'warn'
        : 'pass';

  return {
    totalChecks: results.length,
    perSurface,
    repeatedBlockerSignatures,
    status,
  };
}
