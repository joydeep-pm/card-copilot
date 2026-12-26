import type { ParserActivationExecutionResult } from '@/remote/parsers/parserActivationExecution';

export interface ActivationExecutionAuditReport {
  runs: number;
  totalAttempted: number;
  totalApplied: number;
  totalDeferred: number;
  totalRejected: number;
  rejectionReasons: Record<string, number>;
  applicationRatePct: number | null;
  issues: string[];
  status: 'pass' | 'warn' | 'fail';
}

export interface BuildActivationExecutionAuditOptions {
  applicationWarnPct?: number;
  applicationFailPct?: number;
}

function pct(n: number, d: number): number {
  if (d <= 0) return 0;
  return Number(((n / d) * 100).toFixed(1));
}

export function buildActivationExecutionAuditReport(
  runs: ParserActivationExecutionResult[],
  options?: BuildActivationExecutionAuditOptions
): ActivationExecutionAuditReport {
  const applicationWarnPct = options?.applicationWarnPct ?? 40;
  const applicationFailPct = options?.applicationFailPct ?? 15;

  let totalAttempted = 0;
  let totalApplied = 0;
  let totalDeferred = 0;
  let totalRejected = 0;
  const rejectionReasons: Record<string, number> = {};

  for (const run of runs) {
    totalAttempted += run.audit.attempted;
    totalApplied += run.audit.applied;
    totalDeferred += run.audit.deferred;
    totalRejected += run.audit.rejected;

    for (const entry of run.items) {
      if (entry.outcome === 'rejected') {
        const reason = entry.reason || 'unknown';
        rejectionReasons[reason] = (rejectionReasons[reason] ?? 0) + 1;
      }
    }
  }

  const applicationRatePct =
    totalAttempted > 0 ? pct(totalApplied, totalAttempted) : null;

  const issues: string[] = [];
  if (totalAttempted > 0 && applicationRatePct != null && applicationRatePct < applicationWarnPct) {
    issues.push(`Activation application rate is low (${applicationRatePct}%).`);
  }
  if (totalRejected > 0 && totalAttempted > 0 && totalRejected === totalAttempted) {
    issues.push('All activation entries were rejected by the apply-loop gate.');
  }
  if (runs.length > 0 && totalAttempted === 0) {
    issues.push('Execution runs recorded but no activation entries found.');
  }

  const status: ActivationExecutionAuditReport['status'] =
    applicationRatePct != null && applicationRatePct < applicationFailPct
      ? 'fail'
      : issues.length > 0
        ? 'warn'
        : 'pass';

  return {
    runs: runs.length,
    totalAttempted,
    totalApplied,
    totalDeferred,
    totalRejected,
    rejectionReasons,
    applicationRatePct,
    issues,
    status,
  };
}
