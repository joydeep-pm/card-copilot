import type { ParserPipelineQualityReport } from '@/remote/parsers/parserPipelineQuality';
import type { ParserReplayBatchPlan } from '@/remote/parsers/parserReplayBatches';
import type { RuleVerificationApplyLoopGateReport } from '@/remote/parsers/ruleVerificationApplyLoopGate';
import type { ParserAdaptationWorkflowTrendReport } from '@/remote/parsers/parserAdaptationWorkflowTrend';
import type { ActivationExecutionAuditSummary } from '@/remote/parsers/parserActivationExecution';

export interface ParserDiagnosticsIssue {
  source: 'quality' | 'replay' | 'apply_loop_gate' | 'adaptation_trend' | 'activation_execution_audit';
  severity: 'warning' | 'error';
  message: string;
}

export interface ParserDiagnosticsPacket {
  generatedAt: string;
  status: 'pass' | 'warn' | 'fail' | 'missing';
  decision: 'advance' | 'review_first' | 'hold' | 'missing_inputs';
  checks: {
    quality: 'pass' | 'warn' | 'fail' | 'missing';
    replayPlan: 'pass' | 'warn' | 'fail' | 'missing';
    applyLoopGate: 'pass' | 'warn' | 'fail' | 'missing';
    adaptationTrend: 'pass' | 'warn' | 'fail' | 'missing';
    activationExecutionAudit: 'pass' | 'warn' | 'fail' | 'missing';
  };
  summary: {
    totalEvents: number;
    reviewCoveragePct: number;
    pendingReplayBatches: number;
    topErrorFingerprint?: string;
    latestHighPriorityAdaptations?: number;
  };
  activationExecution?: ActivationExecutionAuditSummary;
  issues: ParserDiagnosticsIssue[];
  recommendedActions: string[];
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

function activationExecutionAuditCheck(
  summary?: ActivationExecutionAuditSummary | null,
): 'pass' | 'warn' | 'fail' | 'missing' {
  if (!summary) return 'missing';
  if (summary.attempted <= 0) return 'warn';
  const applicationRate = summary.applied / summary.attempted;
  if (summary.rejected === summary.attempted) return 'fail';
  if (applicationRate < 0.15) return 'fail';
  if (applicationRate < 0.4) return 'warn';
  return 'pass';
}

export function buildParserDiagnosticsPacket(input: {
  quality?: ParserPipelineQualityReport | null;
  replayPlan?: ParserReplayBatchPlan | null;
  applyLoopGate?: RuleVerificationApplyLoopGateReport | null;
  adaptationTrend?: ParserAdaptationWorkflowTrendReport | null;
  activationExecution?: ActivationExecutionAuditSummary | null;
  now?: Date;
}): ParserDiagnosticsPacket {
  const now = input.now ?? new Date();

  const checks: ParserDiagnosticsPacket['checks'] = {
    quality: input.quality?.status ?? 'missing',
    replayPlan: input.replayPlan
      ? input.replayPlan.status === 'ready'
        ? 'warn'
        : 'pass'
      : 'missing',
    applyLoopGate: input.applyLoopGate?.status ?? 'missing',
    adaptationTrend: input.adaptationTrend?.status ?? 'missing',
    activationExecutionAudit: activationExecutionAuditCheck(input.activationExecution),
  };

  const issues: ParserDiagnosticsIssue[] = [];
  for (const issue of input.quality?.issues ?? []) {
    issues.push({
      source: 'quality',
      severity: issue.severity,
      message: issue.message,
    });
  }
  if (input.replayPlan?.status === 'ready' && input.replayPlan.batches.length > 0) {
    issues.push({
      source: 'replay',
      severity: 'warning',
      message: `${input.replayPlan.batches.length} replay batch(es) pending execution.`,
    });
  }
  for (const issue of input.applyLoopGate?.issues ?? []) {
    issues.push({
      source: 'apply_loop_gate',
      severity: issue.severity,
      message: issue.message,
    });
  }
  for (const issue of input.adaptationTrend?.issues ?? []) {
    issues.push({
      source: 'adaptation_trend',
      severity: issue.severity,
      message: issue.message,
    });
  }
  if (input.activationExecution) {
    if (input.activationExecution.attempted <= 0) {
      issues.push({
        source: 'activation_execution_audit',
        severity: 'warning',
        message: 'Activation execution audit has zero attempted items.',
      });
    } else {
      const applicationRate = Number(
        ((input.activationExecution.applied / input.activationExecution.attempted) * 100).toFixed(1),
      );
      if (input.activationExecution.rejected === input.activationExecution.attempted) {
        issues.push({
          source: 'activation_execution_audit',
          severity: 'error',
          message: 'All activation execution attempts were rejected.',
        });
      } else if (applicationRate < 40) {
        issues.push({
          source: 'activation_execution_audit',
          severity: applicationRate < 15 ? 'error' : 'warning',
          message: `Activation execution application rate is low (${applicationRate}%).`,
        });
      }
    }
  }

  const hasAnyInput = Boolean(
    input.quality || input.replayPlan || input.applyLoopGate || input.adaptationTrend,
  );
  const hasError = issues.some((issue) => issue.severity === 'error');
  const hasWarn = issues.some((issue) => issue.severity === 'warning');

  const status: ParserDiagnosticsPacket['status'] = !hasAnyInput
    ? 'missing'
    : hasError
      ? 'fail'
      : hasWarn
        ? 'warn'
        : 'pass';

  const decision: ParserDiagnosticsPacket['decision'] =
    status === 'missing'
      ? 'missing_inputs'
      : status === 'fail'
        ? 'hold'
        : status === 'warn'
          ? 'review_first'
          : 'advance';

  const recommendedActions = unique([
    ...(input.applyLoopGate?.recommendedActions ?? []),
    ...(input.replayPlan?.status === 'ready'
      ? ['Execute parser replay batches before promoting parser rules.']
      : []),
    ...(input.activationExecution
      ? [
          ...(input.activationExecution.attempted <= 0
            ? ['Run parser activation execution on current adaptation plan before apply-loop promotion.']
            : []),
          ...(input.activationExecution.rejected === input.activationExecution.attempted
            ? ['Resolve apply-loop gate blockers causing full activation rejection.']
            : []),
          ...(input.activationExecution.attempted > 0 &&
          input.activationExecution.applied / input.activationExecution.attempted < 0.4
            ? ['Increase high-confidence activation candidates or relax over-restrictive gate constraints.']
            : []),
        ]
      : []),
    ...((input.adaptationTrend?.issues ?? []).map((issue) => issue.message)),
    ...((input.quality?.issues ?? []).map((issue) => issue.message)),
  ]);

  return {
    generatedAt: now.toISOString(),
    status,
    decision,
    checks,
    summary: {
      totalEvents: input.quality?.totalEvents ?? 0,
      reviewCoveragePct: input.quality?.review.reviewCoveragePct ?? 0,
      pendingReplayBatches: input.replayPlan?.batches.length ?? 0,
      topErrorFingerprint: input.quality?.errorFingerprints[0]?.fingerprint,
      latestHighPriorityAdaptations: input.adaptationTrend?.latestHighPriority ?? undefined,
    },
    activationExecution: input.activationExecution ?? undefined,
    issues,
    recommendedActions,
  };
}
