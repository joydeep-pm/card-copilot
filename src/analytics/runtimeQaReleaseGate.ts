import type { ObservabilityTrendReport } from '@/analytics/observabilityTrend';
import type { RuntimeQaTrendReport } from '@/analytics/runtimeQaTrend';
import type { SecurityPostureTrendReport } from '@/security/postureTrend';

type CheckStatus = 'pass' | 'warn' | 'fail' | 'missing';
type GateDecision = 'ship' | 'ship_with_caution' | 'hold';

export interface RuntimeQaReleaseGateCheck {
  key: 'runtime_qa' | 'observability' | 'security_posture';
  status: CheckStatus;
  summary: string;
  issueKeys: string[];
}

export interface RuntimeQaReleaseGateIssue {
  source: RuntimeQaReleaseGateCheck['key'];
  severity: 'warning' | 'error';
  key: string;
  message: string;
}

export interface RuntimeQaReleaseGateReport {
  generatedAt: string;
  decision: GateDecision;
  status: 'pass' | 'warn' | 'fail';
  checks: RuntimeQaReleaseGateCheck[];
  blockerCount: number;
  warningCount: number;
  issues: RuntimeQaReleaseGateIssue[];
  recommendedActions: string[];
}

function summarizeCheck(
  key: RuntimeQaReleaseGateCheck['key'],
  input: { status: 'pass' | 'warn' | 'fail'; issues: { key: string; severity: 'warning' | 'error'; message: string }[] } | null
): { check: RuntimeQaReleaseGateCheck; issues: RuntimeQaReleaseGateIssue[] } {
  if (!input) {
    return {
      check: {
        key,
        status: 'missing',
        summary: 'No trend report provided.',
        issueKeys: [],
      },
      issues: [],
    };
  }

  const issues: RuntimeQaReleaseGateIssue[] = input.issues.map((issue) => ({
    source: key,
    severity: issue.severity,
    key: issue.key,
    message: issue.message,
  }));

  return {
    check: {
      key,
      status: input.status,
      summary:
        input.issues.length === 0
          ? 'No regressions detected.'
          : `${input.issues.length} issue(s): ${input.issues.map((i) => i.key).join(', ')}`,
      issueKeys: input.issues.map((i) => i.key),
    },
    issues,
  };
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

export function buildRuntimeQaReleaseGateReport(input: {
  runtimeQaTrend?: RuntimeQaTrendReport | null;
  observabilityTrend?: ObservabilityTrendReport | null;
  securityPostureTrend?: SecurityPostureTrendReport | null;
  now?: Date;
}): RuntimeQaReleaseGateReport {
  const now = input.now ?? new Date();

  const runtimeQa = summarizeCheck(
    'runtime_qa',
    input.runtimeQaTrend
      ? {
          status: input.runtimeQaTrend.status,
          issues: input.runtimeQaTrend.issues,
        }
      : null
  );
  const observability = summarizeCheck(
    'observability',
    input.observabilityTrend
      ? {
          status: input.observabilityTrend.status,
          issues: input.observabilityTrend.issues,
        }
      : null
  );
  const security = summarizeCheck(
    'security_posture',
    input.securityPostureTrend
      ? {
          status: input.securityPostureTrend.status,
          issues: input.securityPostureTrend.issues,
        }
      : null
  );

  const checks = [runtimeQa.check, observability.check, security.check];
  const issues = [...runtimeQa.issues, ...observability.issues, ...security.issues];
  const blockerCount = issues.filter((issue) => issue.severity === 'error').length;
  const warningCount = issues.filter((issue) => issue.severity === 'warning').length + checks.filter((c) => c.status === 'missing').length;

  const hasMissingCriticalCheck = checks.some((c) => c.key === 'runtime_qa' || c.key === 'observability' ? c.status === 'missing' : false);
  const hasFail = checks.some((c) => c.status === 'fail');
  const hasWarnOrMissing = checks.some((c) => c.status === 'warn' || c.status === 'missing');

  const decision: GateDecision = hasFail || blockerCount > 0 || hasMissingCriticalCheck
    ? 'hold'
    : hasWarnOrMissing || warningCount > 0
      ? 'ship_with_caution'
      : 'ship';

  const status: RuntimeQaReleaseGateReport['status'] =
    decision === 'hold' ? 'fail' : decision === 'ship_with_caution' ? 'warn' : 'pass';

  const recommendedActions = uniqueStrings([
    ...checks
      .filter((c) => c.status === 'missing')
      .map((c) => `Generate ${c.key.replaceAll('_', ' ')} trend report before release gating.`),
    ...issues
      .filter((issue) => issue.severity === 'error')
      .map((issue) => `Resolve ${issue.source.replaceAll('_', ' ')} error: ${issue.key}.`),
    ...issues
      .filter((issue) => issue.severity === 'warning')
      .slice(0, 4)
      .map((issue) => `Review ${issue.source.replaceAll('_', ' ')} warning: ${issue.key}.`),
  ]);

  return {
    generatedAt: now.toISOString(),
    decision,
    status,
    checks,
    blockerCount,
    warningCount,
    issues,
    recommendedActions,
  };
}

