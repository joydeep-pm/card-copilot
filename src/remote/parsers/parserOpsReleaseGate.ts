import type { ParserPipelineQualityTrendReport } from '@/remote/parsers/parserPipelineQualityTrend';
import type { ParserReplayExecutionAuditReport } from '@/remote/parsers/parserReplayExecutionAudit';
import type { ParserAdaptationWorkflowTrendReport } from '@/remote/parsers/parserAdaptationWorkflowTrend';
import type { ParserDiagnosticsPacket } from '@/analytics/parserDiagnosticsPacket';

export interface ParserOpsReleaseGateReport {
  generatedAt: string;
  status: 'pass' | 'warn' | 'fail';
  decision: 'advance' | 'advance_with_caution' | 'hold';
  checks: {
    qualityTrend: 'pass' | 'warn' | 'fail' | 'missing';
    replayExecution: 'pass' | 'warn' | 'fail' | 'missing';
    adaptationTrend: 'pass' | 'warn' | 'fail' | 'missing';
    activationExecutionAudit: 'pass' | 'warn' | 'fail' | 'missing';
  };
  issues: {
    source: 'quality_trend' | 'replay_execution' | 'adaptation_trend' | 'activation_execution_audit';
    severity: 'warning' | 'error';
    message: string;
  }[];
  recommendedActions: string[];
}

export function buildParserOpsReleaseGateReport(input: {
  qualityTrend?: ParserPipelineQualityTrendReport | null;
  replayExecutionAudit?: ParserReplayExecutionAuditReport | null;
  adaptationTrend?: ParserAdaptationWorkflowTrendReport | null;
  parserDiagnostics?: ParserDiagnosticsPacket | null;
  now?: Date;
}): ParserOpsReleaseGateReport {
  const now = input.now ?? new Date();
  const checks: ParserOpsReleaseGateReport['checks'] = {
    qualityTrend: input.qualityTrend?.status ?? 'missing',
    replayExecution: input.replayExecutionAudit?.status ?? 'missing',
    adaptationTrend: input.adaptationTrend?.status ?? 'missing',
    activationExecutionAudit: input.parserDiagnostics?.checks.activationExecutionAudit ?? 'missing',
  };

  const issues: ParserOpsReleaseGateReport['issues'] = [];
  for (const issue of input.qualityTrend?.issues ?? []) {
    issues.push({ source: 'quality_trend', severity: issue.severity, message: issue.message });
  }
  for (const issue of input.adaptationTrend?.issues ?? []) {
    issues.push({ source: 'adaptation_trend', severity: issue.severity, message: issue.message });
  }
  if (!input.parserDiagnostics) {
    issues.push({
      source: 'activation_execution_audit',
      severity: 'warning',
      message: 'Parser diagnostics packet missing (activation execution audit unavailable).',
    });
  } else {
    for (const issue of input.parserDiagnostics.issues) {
      if (issue.source !== 'activation_execution_audit') continue;
      issues.push({
        source: 'activation_execution_audit',
        severity: issue.severity,
        message: issue.message,
      });
    }
  }
  if (!input.replayExecutionAudit) {
    issues.push({ source: 'replay_execution', severity: 'warning', message: 'Parser replay execution audit report missing.' });
  } else {
    for (const message of input.replayExecutionAudit.issues) {
      issues.push({
        source: 'replay_execution',
        severity: input.replayExecutionAudit.status === 'fail' ? 'error' : 'warning',
        message,
      });
    }
  }
  if (!input.qualityTrend) {
    issues.push({ source: 'quality_trend', severity: 'warning', message: 'Parser quality trend report missing.' });
  }
  if (!input.adaptationTrend) {
    issues.push({ source: 'adaptation_trend', severity: 'warning', message: 'Parser adaptation trend report missing.' });
  }

  const hasError = issues.some((i) => i.severity === 'error');
  const hasWarn = issues.some((i) => i.severity === 'warning');
  const decision: ParserOpsReleaseGateReport['decision'] = hasError
    ? 'hold'
    : hasWarn
      ? 'advance_with_caution'
      : 'advance';
  const status: ParserOpsReleaseGateReport['status'] =
    decision === 'hold' ? 'fail' : decision === 'advance_with_caution' ? 'warn' : 'pass';

  const recommendedActions = [...new Set([
    ...issues
      .filter((i) => i.severity === 'error')
      .map((i) => `Fix parser ops blocker (${i.source.replace('_', ' ')}) before rolling adaptation changes.`),
    ...(input.replayExecutionAudit && input.replayExecutionAudit.coveragePct < 70
      ? ['Increase parser replay execution coverage before trusting adaptation metrics.']
      : []),
    ...(input.adaptationTrend && input.adaptationTrend.latestHighPriority != null && input.adaptationTrend.latestHighPriority > 0
      ? ['Review high-priority parser adaptation items and clear urgent queue before broader parser rollout.']
      : []),
    ...(input.parserDiagnostics?.checks.activationExecutionAudit === 'warn'
      ? ['Improve activation execution application rate before broad parser rollout.']
      : []),
    ...(input.parserDiagnostics?.checks.activationExecutionAudit === 'fail'
      ? ['Resolve activation execution blockers causing parser apply-loop rejection failures.']
      : []),
  ])];

  return { generatedAt: now.toISOString(), status, decision, checks, issues, recommendedActions };
}
