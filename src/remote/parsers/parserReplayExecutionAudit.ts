import type { ParserReplayBatchPlan } from '@/remote/parsers/parserReplayBatches';

export interface ParserReplayExecutionRun {
  timestamp: number;
  planned: ParserReplayBatchPlan;
  executedBuckets: {
    bucket: 'hot_errors' | 'review_gap' | 'adaptation_candidates';
    sampled: number;
    acceptedPatches?: number;
    rejectedPatches?: number;
    unresolved?: number;
  }[];
}

export interface ParserReplayExecutionAuditReport {
  runs: number;
  totalPlannedBatches: number;
  totalExecutedBatches: number;
  coveragePct: number;
  byBucket: Record<string, { planned: number; executed: number; sampled: number }>;
  patchAcceptanceRatePct: number | null;
  issues: string[];
  status: 'pass' | 'warn' | 'fail';
}

function pct(n: number, d: number): number {
  if (d <= 0) return 0;
  return Number(((n / d) * 100).toFixed(1));
}

export function buildParserReplayExecutionAuditReport(
  runs: ParserReplayExecutionRun[],
  options?: { coverageWarnPct?: number; coverageFailPct?: number }
): ParserReplayExecutionAuditReport {
  const coverageWarnPct = options?.coverageWarnPct ?? 70;
  const coverageFailPct = options?.coverageFailPct ?? 40;
  const byBucket: ParserReplayExecutionAuditReport['byBucket'] = {};
  let totalPlannedBatches = 0;
  let totalExecutedBatches = 0;
  let totalSampled = 0;
  let accepted = 0;
  let reviewed = 0;

  for (const run of runs) {
    for (const batch of run.planned.batches) {
      totalPlannedBatches += 1;
      if (!byBucket[batch.bucket]) byBucket[batch.bucket] = { planned: 0, executed: 0, sampled: 0 };
      byBucket[batch.bucket].planned += 1;
    }
    for (const executed of run.executedBuckets) {
      totalExecutedBatches += 1;
      if (!byBucket[executed.bucket]) byBucket[executed.bucket] = { planned: 0, executed: 0, sampled: 0 };
      byBucket[executed.bucket].executed += 1;
      byBucket[executed.bucket].sampled += executed.sampled;
      totalSampled += executed.sampled;
      const acc = executed.acceptedPatches ?? 0;
      const rej = executed.rejectedPatches ?? 0;
      accepted += acc;
      reviewed += acc + rej;
    }
  }

  const coveragePct = pct(totalExecutedBatches, Math.max(1, totalPlannedBatches));
  const patchAcceptanceRatePct = reviewed > 0 ? pct(accepted, reviewed) : null;
  const issues: string[] = [];
  if (totalPlannedBatches > 0 && coveragePct < coverageWarnPct) {
    issues.push(`Replay execution coverage is low (${coveragePct}%).`);
  }
  if (patchAcceptanceRatePct != null && patchAcceptanceRatePct < 30) {
    issues.push(`Patch acceptance rate is low (${patchAcceptanceRatePct}%).`);
  }
  if (totalSampled === 0 && totalExecutedBatches > 0) {
    issues.push('Executed replay batches recorded zero sampled events.');
  }

  const status: ParserReplayExecutionAuditReport['status'] =
    totalPlannedBatches > 0 && coveragePct < coverageFailPct
      ? 'fail'
      : issues.length > 0
        ? 'warn'
        : 'pass';

  return {
    runs: runs.length,
    totalPlannedBatches,
    totalExecutedBatches,
    coveragePct,
    byBucket,
    patchAcceptanceRatePct,
    issues,
    status,
  };
}

