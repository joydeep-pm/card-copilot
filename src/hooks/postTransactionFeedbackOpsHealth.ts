import type { PostTransactionFeedbackDecision } from '@/hooks/postTransactionFeedbackPolicy';

export interface PostTransactionFeedbackDecisionSnapshot {
  decision: PostTransactionFeedbackDecision;
  observedAt: string;
}

export interface PostTransactionFeedbackOpsHealthReport {
  generatedAt: string;
  status: 'pass' | 'warn' | 'fail';
  sampleCount: number;
  showRate: number;
  reasonCounts: Record<PostTransactionFeedbackDecision['reason'], number>;
  policyVersions: string[];
  issues: { severity: 'warning' | 'error'; message: string }[];
  recommendedActions: string[];
}

const REASONS: PostTransactionFeedbackDecision['reason'][] = [
  'show',
  'missing_context',
  'missing_recommendation',
  'stale_event',
  'cooldown_active',
  'low_estimated_uplift',
];

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function buildPostTransactionFeedbackOpsHealthReport(
  snapshots: PostTransactionFeedbackDecisionSnapshot[],
  options?: { minSamples?: number; staleWarnAbove?: number; missingInputFailAbove?: number; now?: Date }
): PostTransactionFeedbackOpsHealthReport {
  const now = options?.now ?? new Date();
  const minSamples = Math.max(1, options?.minSamples ?? 20);
  const staleWarnAbove = Math.max(0, Math.min(options?.staleWarnAbove ?? 0.35, 1));
  const missingInputFailAbove = Math.max(0, Math.min(options?.missingInputFailAbove ?? 0.6, 1));

  const reasonCounts = Object.fromEntries(REASONS.map((reason) => [reason, 0])) as Record<PostTransactionFeedbackDecision['reason'], number>;

  for (const snapshot of snapshots) {
    reasonCounts[snapshot.decision.reason] += 1;
  }

  const sampleCount = snapshots.length;
  const showRate = sampleCount > 0 ? round2(reasonCounts.show / sampleCount) : 0;
  const staleShare = sampleCount > 0 ? reasonCounts.stale_event / sampleCount : 0;
  const missingInputShare = sampleCount > 0 ? (reasonCounts.missing_context + reasonCounts.missing_recommendation) / sampleCount : 0;
  const policyVersions = unique(snapshots.map((s) => s.decision.policyVersion));

  const issues: PostTransactionFeedbackOpsHealthReport['issues'] = [];
  if (sampleCount < minSamples) {
    issues.push({ severity: 'warning', message: `Low feedback decision sample size (${sampleCount}/${minSamples}).` });
  }
  if (staleShare >= staleWarnAbove) {
    issues.push({ severity: 'warning', message: `Stale-event suppressions are elevated (${Math.round(staleShare * 100)}%).` });
  }
  if (missingInputShare >= missingInputFailAbove) {
    issues.push({ severity: 'error', message: `Missing-context/recommendation suppressions dominate (${Math.round(missingInputShare * 100)}%).` });
  }
  if (policyVersions.length > 1) {
    issues.push({ severity: 'warning', message: `Multiple feedback policy versions observed (${policyVersions.join(', ')}).` });
  }

  const status: PostTransactionFeedbackOpsHealthReport['status'] =
    issues.some((i) => i.severity === 'error') ? 'fail' : issues.length > 0 ? 'warn' : 'pass';

  const recommendedActions = unique([
    ...(sampleCount < minSamples ? ['Increase post-transaction feedback telemetry sample coverage before tuning thresholds.'] : []),
    ...(staleShare >= staleWarnAbove ? ['Reduce ingestion-to-feedback latency or tighten event freshness sourcing.'] : []),
    ...(missingInputShare >= missingInputFailAbove ? ['Inspect ingestion context derivation and recommendation retrieval path before enabling alerts.'] : []),
    ...(policyVersions.length > 1 ? ['Normalize post-transaction feedback policy version rollout before comparing performance.'] : []),
  ]);

  return {
    generatedAt: now.toISOString(),
    status,
    sampleCount,
    showRate,
    reasonCounts,
    policyVersions,
    issues,
    recommendedActions,
  };
}
