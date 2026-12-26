import type { AdvisoryGuardrailAuditReport } from '@/analytics/advisoryGuardrailAudit';
import type { RuntimeQaReleaseGateReport } from '@/analytics/runtimeQaReleaseGate';

type Decision = 'ship' | 'ship_with_caution' | 'hold';

export interface AdvisoryRuntimeComplianceGateReport {
  generatedAt: string;
  status: 'pass' | 'warn' | 'fail';
  decision: Decision;
  checks: {
    advisoryGuardrail: 'pass' | 'warn' | 'fail' | 'missing';
    runtimeQaReleaseGate: 'pass' | 'warn' | 'fail' | 'missing';
  };
  issues: { source: 'advisory_guardrail' | 'runtime_qa_release_gate'; severity: 'warning' | 'error'; message: string }[];
  recommendedActions: string[];
}

export function buildAdvisoryRuntimeComplianceGateReport(input: {
  advisoryGuardrailAudit?: AdvisoryGuardrailAuditReport | null;
  runtimeQaReleaseGate?: RuntimeQaReleaseGateReport | null;
  now?: Date;
  blockedCriticalWarnAbove?: number;
}): AdvisoryRuntimeComplianceGateReport {
  const now = input.now ?? new Date();
  const blockedCriticalWarnAbove = Math.max(1, input.blockedCriticalWarnAbove ?? 3);
  const checks: AdvisoryRuntimeComplianceGateReport['checks'] = {
    advisoryGuardrail: input.advisoryGuardrailAudit?.status ?? 'missing',
    runtimeQaReleaseGate: input.runtimeQaReleaseGate?.status ?? 'missing',
  };
  const issues: AdvisoryRuntimeComplianceGateReport['issues'] = [];

  if (!input.advisoryGuardrailAudit) {
    issues.push({ source: 'advisory_guardrail', severity: 'warning', message: 'Advisory guardrail audit report missing.' });
  } else {
    for (const msg of input.advisoryGuardrailAudit.issues) {
      issues.push({
        source: 'advisory_guardrail',
        severity: msg.toLowerCase().includes('high volume') ? 'error' : 'warning',
        message: msg,
      });
    }
    if (input.advisoryGuardrailAudit.totalBlocked >= blockedCriticalWarnAbove && input.advisoryGuardrailAudit.unsafeSchemes.length > 0) {
      issues.push({
        source: 'advisory_guardrail',
        severity: 'warning',
        message: `Frequent advisory guardrail blocks observed for critical schemes (${input.advisoryGuardrailAudit.totalBlocked} blocked).`,
      });
    }
  }

  if (!input.runtimeQaReleaseGate) {
    issues.push({ source: 'runtime_qa_release_gate', severity: 'warning', message: 'Runtime QA release gate report missing.' });
  } else {
    for (const issue of input.runtimeQaReleaseGate.issues) {
      issues.push({
        source: 'runtime_qa_release_gate',
        severity: issue.severity,
        message: `${issue.source}: ${issue.message}`,
      });
    }
  }

  const hasError =
    issues.some((i) => i.severity === 'error') ||
    input.runtimeQaReleaseGate?.decision === 'hold';
  const hasWarn =
    issues.some((i) => i.severity === 'warning') ||
    input.runtimeQaReleaseGate?.decision === 'ship_with_caution';

  const decision: Decision = hasError ? 'hold' : hasWarn ? 'ship_with_caution' : 'ship';
  const status: AdvisoryRuntimeComplianceGateReport['status'] =
    decision === 'hold' ? 'fail' : decision === 'ship_with_caution' ? 'warn' : 'pass';

  const recommendedActions = [...new Set([
    ...issues.filter((i) => i.source === 'advisory_guardrail' && i.severity === 'error').map(() => 'Resolve advisory guardrail blocking volume before release.'),
    ...issues.filter((i) => i.source === 'runtime_qa_release_gate' && i.severity === 'error').map(() => 'Clear runtime QA release-gate blockers before release.'),
    ...(input.advisoryGuardrailAudit && input.advisoryGuardrailAudit.missingPayloadDetails > 0
      ? ['Fix advisory guardrail analytics payload detail gaps (scheme/surface/reason).']
      : []),
  ])];

  return { generatedAt: now.toISOString(), status, decision, checks, issues, recommendedActions };
}

