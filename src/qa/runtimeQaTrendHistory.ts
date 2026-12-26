import type { RuntimeQaCiGateReport } from '@/qa/runtimeQaCiGate';
import type { RuntimeQaObservabilityDigest } from '@/analytics/runtimeQaObservability';
import type { SecurityPostureScorecard } from '@/security/posture';

// ---------------------------------------------------------------------------
// Snapshot types
// ---------------------------------------------------------------------------

export interface RuntimeQaTrendSnapshot {
  timestamp: string;
  status: RuntimeQaCiGateReport['status'];
  exitCode: 0 | 1;
  blockerCount: number;
  warningCount: number;
  blockers: string[];
  warnings: string[];
}

export interface ObservabilityTrendSnapshot {
  timestamp: string;
  combinedStatus: RuntimeQaObservabilityDigest['combinedStatus'];
  stepsCaptured: number;
  runtimeErrorLineCount: number;
  issueCounts: { error: number; warning: number };
}

export interface SecurityPostureTrendSnapshotEntry {
  timestamp: string;
  score: number;
  status: SecurityPostureScorecard['status'];
  findingsCount: number;
  criticalCount: number;
}

// ---------------------------------------------------------------------------
// History window
// ---------------------------------------------------------------------------

export interface TrendHistoryWindow<T> {
  maxSnapshots: number;
  snapshots: T[];
}

const DEFAULT_MAX_SNAPSHOTS = 10;

export function appendSnapshot<T>(
  window: TrendHistoryWindow<T>,
  snapshot: T,
): TrendHistoryWindow<T> {
  const next = [...window.snapshots, snapshot];
  const trimmed = next.length > window.maxSnapshots
    ? next.slice(next.length - window.maxSnapshots)
    : next;
  return { maxSnapshots: window.maxSnapshots, snapshots: trimmed };
}

export function emptyWindow<T>(maxSnapshots = DEFAULT_MAX_SNAPSHOTS): TrendHistoryWindow<T> {
  return { maxSnapshots, snapshots: [] };
}

// ---------------------------------------------------------------------------
// Snapshot builders (from raw artifacts)
// ---------------------------------------------------------------------------

export function runtimeQaSnapshotFromGateReport(
  report: RuntimeQaCiGateReport,
): RuntimeQaTrendSnapshot {
  return {
    timestamp: report.generatedAt,
    status: report.status,
    exitCode: report.exitCode,
    blockerCount: report.blockers.length,
    warningCount: report.warnings.length,
    blockers: report.blockers,
    warnings: report.warnings,
  };
}

export function observabilitySnapshotFromDigest(
  digest: RuntimeQaObservabilityDigest,
): ObservabilityTrendSnapshot {
  return {
    timestamp: new Date(digest.generatedAt).toISOString(),
    combinedStatus: digest.combinedStatus,
    stepsCaptured: digest.runtimeQa.stepsCaptured,
    runtimeErrorLineCount: digest.runtimeQa.runtimeErrorLineCount,
    issueCounts: { ...digest.runtimeQa.issueCounts },
  };
}

export function securityPostureSnapshotFromScorecard(
  scorecard: SecurityPostureScorecard,
): SecurityPostureTrendSnapshotEntry {
  return {
    timestamp: scorecard.generatedAt,
    score: scorecard.score,
    status: scorecard.status,
    findingsCount: scorecard.findings.length,
    criticalCount: scorecard.findings.filter((f) => f.severity === 'critical').length,
  };
}

// ---------------------------------------------------------------------------
// Regression detection
// ---------------------------------------------------------------------------

export interface TrendIssue {
  key: string;
  severity: 'warning' | 'error';
  message: string;
}

export interface RuntimeQaTrendReport {
  snapshots: number;
  baselineTimestamp: string | null;
  latestTimestamp: string | null;
  baselineStatus: RuntimeQaCiGateReport['status'] | null;
  latestStatus: RuntimeQaCiGateReport['status'] | null;
  blockerDelta: number | null;
  warningDelta: number | null;
  newBlockers: string[];
  issues: TrendIssue[];
  status: 'pass' | 'warn' | 'fail';
}

const GATE_STATUS_RANK: Record<RuntimeQaCiGateReport['status'], number> = {
  pass: 0,
  warn: 1,
  fail: 2,
};

export function buildRuntimeQaTrendReport(
  window: TrendHistoryWindow<RuntimeQaTrendSnapshot>,
): RuntimeQaTrendReport {
  const { snapshots } = window;
  if (snapshots.length === 0) {
    return {
      snapshots: 0, baselineTimestamp: null, latestTimestamp: null,
      baselineStatus: null, latestStatus: null,
      blockerDelta: null, warningDelta: null, newBlockers: [],
      issues: [], status: 'pass',
    };
  }

  const baseline = snapshots[0];
  const latest = snapshots[snapshots.length - 1];
  const blockerDelta = latest.blockerCount - baseline.blockerCount;
  const warningDelta = latest.warningCount - baseline.warningCount;
  const baselineBlockerSet = new Set(baseline.blockers);
  const newBlockers = latest.blockers.filter((b) => !baselineBlockerSet.has(b));
  const issues: TrendIssue[] = [];

  if (GATE_STATUS_RANK[latest.status] > GATE_STATUS_RANK[baseline.status]) {
    issues.push({
      key: 'gate_status_regression',
      severity: latest.status === 'fail' ? 'error' : 'warning',
      message: `CI gate status regressed from ${baseline.status} to ${latest.status}.`,
    });
  }

  if (blockerDelta > 0) {
    issues.push({
      key: 'blocker_increase',
      severity: blockerDelta >= 3 ? 'error' : 'warning',
      message: `Blocker count increased by ${blockerDelta}.`,
    });
  }

  if (newBlockers.length > 0) {
    issues.push({
      key: 'new_blockers',
      severity: 'error',
      message: `New blockers introduced: ${newBlockers.join(', ')}.`,
    });
  }

  const status: RuntimeQaTrendReport['status'] =
    issues.some((i) => i.severity === 'error') ? 'fail'
      : issues.length > 0 ? 'warn'
        : 'pass';

  return {
    snapshots: snapshots.length,
    baselineTimestamp: baseline.timestamp,
    latestTimestamp: latest.timestamp,
    baselineStatus: baseline.status,
    latestStatus: latest.status,
    blockerDelta,
    warningDelta,
    newBlockers,
    issues,
    status,
  };
}

export interface ObservabilityTrendReport {
  snapshots: number;
  baselineTimestamp: string | null;
  latestTimestamp: string | null;
  baselineCombinedStatus: RuntimeQaObservabilityDigest['combinedStatus'] | null;
  latestCombinedStatus: RuntimeQaObservabilityDigest['combinedStatus'] | null;
  errorCountDelta: number | null;
  runtimeErrorDelta: number | null;
  issues: TrendIssue[];
  status: 'pass' | 'warn' | 'fail';
}

const OBS_STATUS_RANK: Record<RuntimeQaObservabilityDigest['combinedStatus'], number> = {
  pass: 0,
  warn: 1,
  fail: 2,
};

export function buildObservabilityTrendReport(
  window: TrendHistoryWindow<ObservabilityTrendSnapshot>,
): ObservabilityTrendReport {
  const { snapshots } = window;
  if (snapshots.length === 0) {
    return {
      snapshots: 0, baselineTimestamp: null, latestTimestamp: null,
      baselineCombinedStatus: null, latestCombinedStatus: null,
      errorCountDelta: null, runtimeErrorDelta: null,
      issues: [], status: 'pass',
    };
  }

  const baseline = snapshots[0];
  const latest = snapshots[snapshots.length - 1];
  const errorCountDelta = latest.issueCounts.error - baseline.issueCounts.error;
  const runtimeErrorDelta = latest.runtimeErrorLineCount - baseline.runtimeErrorLineCount;
  const issues: TrendIssue[] = [];

  if (OBS_STATUS_RANK[latest.combinedStatus] > OBS_STATUS_RANK[baseline.combinedStatus]) {
    issues.push({
      key: 'observability_status_regression',
      severity: latest.combinedStatus === 'fail' ? 'error' : 'warning',
      message: `Observability status regressed from ${baseline.combinedStatus} to ${latest.combinedStatus}.`,
    });
  }

  if (runtimeErrorDelta > 0) {
    issues.push({
      key: 'runtime_error_increase',
      severity: runtimeErrorDelta >= 5 ? 'error' : 'warning',
      message: `Runtime error lines increased by ${runtimeErrorDelta}.`,
    });
  }

  if (errorCountDelta > 0) {
    issues.push({
      key: 'error_issue_increase',
      severity: 'warning',
      message: `Error-level issue count increased by ${errorCountDelta}.`,
    });
  }

  const status: ObservabilityTrendReport['status'] =
    issues.some((i) => i.severity === 'error') ? 'fail'
      : issues.length > 0 ? 'warn'
        : 'pass';

  return {
    snapshots: snapshots.length,
    baselineTimestamp: baseline.timestamp,
    latestTimestamp: latest.timestamp,
    baselineCombinedStatus: baseline.combinedStatus,
    latestCombinedStatus: latest.combinedStatus,
    errorCountDelta,
    runtimeErrorDelta,
    issues,
    status,
  };
}

export interface SecurityPostureHistoryTrendReport {
  snapshots: number;
  baselineTimestamp: string | null;
  latestTimestamp: string | null;
  baselineScore: number | null;
  latestScore: number | null;
  scoreDelta: number | null;
  criticalDelta: number | null;
  issues: TrendIssue[];
  status: 'pass' | 'warn' | 'fail';
}

const POSTURE_STATUS_RANK: Record<SecurityPostureScorecard['status'], number> = {
  healthy: 0,
  needs_attention: 1,
  critical: 2,
};

export function buildSecurityPostureHistoryTrendReport(
  window: TrendHistoryWindow<SecurityPostureTrendSnapshotEntry>,
): SecurityPostureHistoryTrendReport {
  const { snapshots } = window;
  if (snapshots.length === 0) {
    return {
      snapshots: 0, baselineTimestamp: null, latestTimestamp: null,
      baselineScore: null, latestScore: null,
      scoreDelta: null, criticalDelta: null,
      issues: [], status: 'pass',
    };
  }

  const baseline = snapshots[0];
  const latest = snapshots[snapshots.length - 1];
  const scoreDelta = latest.score - baseline.score;
  const criticalDelta = latest.criticalCount - baseline.criticalCount;
  const issues: TrendIssue[] = [];

  if (scoreDelta <= -10) {
    issues.push({
      key: 'posture_score_regression',
      severity: scoreDelta <= -20 ? 'error' : 'warning',
      message: `Security posture score dropped by ${Math.abs(scoreDelta)} points.`,
    });
  }

  if (criticalDelta > 0) {
    issues.push({
      key: 'critical_findings_increase',
      severity: criticalDelta >= 2 ? 'error' : 'warning',
      message: `Critical findings increased by ${criticalDelta}.`,
    });
  }

  if (POSTURE_STATUS_RANK[latest.status] > POSTURE_STATUS_RANK[baseline.status]) {
    issues.push({
      key: 'posture_status_regression',
      severity: latest.status === 'critical' ? 'error' : 'warning',
      message: `Security posture regressed from ${baseline.status} to ${latest.status}.`,
    });
  }

  const status: SecurityPostureHistoryTrendReport['status'] =
    issues.some((i) => i.severity === 'error') ? 'fail'
      : issues.length > 0 ? 'warn'
        : 'pass';

  return {
    snapshots: snapshots.length,
    baselineTimestamp: baseline.timestamp,
    latestTimestamp: latest.timestamp,
    baselineScore: baseline.score,
    latestScore: latest.score,
    scoreDelta,
    criticalDelta,
    issues,
    status,
  };
}

// ---------------------------------------------------------------------------
// Markdown summary
// ---------------------------------------------------------------------------

function issueLines(issues: TrendIssue[]): string {
  if (issues.length === 0) return '  No regressions detected.\n';
  return issues.map((i) =>
    `  - [${i.severity.toUpperCase()}] ${i.message}`
  ).join('\n') + '\n';
}

export function buildTrendRegressionMarkdown(input: {
  runtimeQa: RuntimeQaTrendReport;
  observability: ObservabilityTrendReport;
  securityPosture: SecurityPostureHistoryTrendReport;
  generatedAt?: string;
}): string {
  const ts = input.generatedAt ?? new Date().toISOString();
  const lines: string[] = [
    `# Runtime QA Trend Summary`,
    ``,
    `Generated: ${ts}`,
    ``,
    `## Runtime QA Gate Trend`,
    ``,
    `| Metric | Baseline | Latest | Delta |`,
    `|--------|----------|--------|-------|`,
    `| Status | ${input.runtimeQa.baselineStatus ?? '-'} | ${input.runtimeQa.latestStatus ?? '-'} | - |`,
    `| Blockers | ${input.runtimeQa.blockerDelta !== null ? (input.runtimeQa.blockerDelta - (input.runtimeQa.blockerDelta - (input.runtimeQa.snapshots > 0 ? input.runtimeQa.blockerDelta : 0))) : '-'} | - | ${input.runtimeQa.blockerDelta ?? '-'} |`,
    `| Warnings | - | - | ${input.runtimeQa.warningDelta ?? '-'} |`,
    `| Snapshots | ${input.runtimeQa.snapshots} | | |`,
    ``,
    `### Issues`,
    ``,
    issueLines(input.runtimeQa.issues),
    `## Observability Trend`,
    ``,
    `| Metric | Baseline | Latest | Delta |`,
    `|--------|----------|--------|-------|`,
    `| Status | ${input.observability.baselineCombinedStatus ?? '-'} | ${input.observability.latestCombinedStatus ?? '-'} | - |`,
    `| Runtime errors | - | - | ${input.observability.runtimeErrorDelta ?? '-'} |`,
    `| Error issues | - | - | ${input.observability.errorCountDelta ?? '-'} |`,
    `| Snapshots | ${input.observability.snapshots} | | |`,
    ``,
    `### Issues`,
    ``,
    issueLines(input.observability.issues),
    `## Security Posture Trend`,
    ``,
    `| Metric | Baseline | Latest | Delta |`,
    `|--------|----------|--------|-------|`,
    `| Score | ${input.securityPosture.baselineScore ?? '-'} | ${input.securityPosture.latestScore ?? '-'} | ${input.securityPosture.scoreDelta ?? '-'} |`,
    `| Critical findings | - | - | ${input.securityPosture.criticalDelta ?? '-'} |`,
    `| Snapshots | ${input.securityPosture.snapshots} | | |`,
    ``,
    `### Issues`,
    ``,
    issueLines(input.securityPosture.issues),
  ];

  return lines.join('\n');
}
