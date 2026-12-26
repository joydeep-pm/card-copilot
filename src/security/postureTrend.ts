import type { SecurityPostureScorecard } from '@/security/posture';

export interface SecurityPostureTrendSnapshot {
  timestamp: number;
  scorecard: SecurityPostureScorecard;
}

export interface SecurityPostureTrendIssue {
  key: 'score_regression' | 'critical_findings_increase' | 'status_regression';
  severity: 'warning' | 'error';
  message: string;
}

export interface SecurityPostureTrendReport {
  snapshots: number;
  latestTimestamp: number | null;
  baselineTimestamp: number | null;
  latestScore: number | null;
  baselineScore: number | null;
  scoreDelta: number | null;
  latestStatus: SecurityPostureScorecard['status'] | 'unknown';
  baselineStatus: SecurityPostureScorecard['status'] | 'unknown';
  criticalFindingsDelta: number | null;
  issues: SecurityPostureTrendIssue[];
  status: 'pass' | 'warn' | 'fail';
}

function countCritical(scorecard: SecurityPostureScorecard): number {
  return scorecard.findings.filter((f) => f.severity === 'critical').length;
}

const statusRank: Record<SecurityPostureScorecard['status'], number> = {
  healthy: 3,
  needs_attention: 2,
  critical: 1,
};

export function buildSecurityPostureTrendReport(
  snapshots: SecurityPostureTrendSnapshot[],
  options?: { scoreRegressionWarn?: number; scoreRegressionError?: number }
): SecurityPostureTrendReport {
  const sorted = [...snapshots].sort((a, b) => a.timestamp - b.timestamp);
  const issues: SecurityPostureTrendIssue[] = [];
  if (sorted.length === 0) {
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
      issues,
      status: 'pass',
    };
  }

  const baseline = sorted[0].scorecard;
  const latest = sorted[sorted.length - 1].scorecard;
  const scoreDelta = latest.score - baseline.score;
  const criticalDelta = countCritical(latest) - countCritical(baseline);

  const scoreWarn = options?.scoreRegressionWarn ?? 8;
  const scoreError = options?.scoreRegressionError ?? 20;
  if (scoreDelta <= -scoreWarn) {
    issues.push({
      key: 'score_regression',
      severity: Math.abs(scoreDelta) >= scoreError ? 'error' : 'warning',
      message: `Security posture score dropped by ${Math.abs(scoreDelta)} points.`,
    });
  }

  if (criticalDelta > 0) {
    issues.push({
      key: 'critical_findings_increase',
      severity: criticalDelta >= 2 ? 'error' : 'warning',
      message: `Critical security findings increased by ${criticalDelta}.`,
    });
  }

  if (statusRank[latest.status] < statusRank[baseline.status]) {
    issues.push({
      key: 'status_regression',
      severity: latest.status === 'critical' ? 'error' : 'warning',
      message: `Security posture status regressed from ${baseline.status} to ${latest.status}.`,
    });
  }

  const status: SecurityPostureTrendReport['status'] =
    issues.some((x) => x.severity === 'error')
      ? 'fail'
      : issues.length > 0
        ? 'warn'
        : 'pass';

  return {
    snapshots: sorted.length,
    latestTimestamp: sorted[sorted.length - 1].timestamp,
    baselineTimestamp: sorted[0].timestamp,
    latestScore: latest.score,
    baselineScore: baseline.score,
    scoreDelta,
    latestStatus: latest.status,
    baselineStatus: baseline.status,
    criticalFindingsDelta: criticalDelta,
    issues,
    status,
  };
}
