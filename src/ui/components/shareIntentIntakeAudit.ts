import type { ShareIntentAssessment } from '@/ui/components/shareIntentPolicy';

export interface ShareIntentIntakeAuditReport {
  generatedAt: string;
  total: number;
  qualityCounts: Record<'high' | 'medium' | 'low' | 'reject', number>;
  hasAmountShare: number;
  hasChannelShare: number;
  topReasonCodes: { reason: string; count: number }[];
  status: 'pass' | 'warn' | 'fail';
  issues: string[];
}

function pct(value: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((value / total) * 100) / 100;
}

export function buildShareIntentIntakeAuditReport(
  assessments: ShareIntentAssessment[],
  options?: { now?: Date; topReasonLimit?: number; rejectWarnAbove?: number; rejectFailAbove?: number }
): ShareIntentIntakeAuditReport {
  const now = options?.now ?? new Date();
  const topReasonLimit = Math.max(1, Math.min(options?.topReasonLimit ?? 8, 20));
  const rejectWarnAbove = Math.max(0, Math.min(1, options?.rejectWarnAbove ?? 0.25));
  const rejectFailAbove = Math.max(rejectWarnAbove, Math.min(1, options?.rejectFailAbove ?? 0.6));

  const qualityCounts: ShareIntentIntakeAuditReport['qualityCounts'] = { high: 0, medium: 0, low: 0, reject: 0 };
  const reasonCounts: Record<string, number> = {};
  let hasAmount = 0;
  let hasChannel = 0;

  for (const assessment of assessments) {
    qualityCounts[assessment.quality] += 1;
    if (assessment.parsedIntent.amount != null) hasAmount += 1;
    if (assessment.parsedIntent.channel != null) hasChannel += 1;
    for (const reason of assessment.reasonCodes) {
      reasonCounts[reason] = (reasonCounts[reason] ?? 0) + 1;
    }
  }

  const rejectShare = pct(qualityCounts.reject, assessments.length);
  const issues: string[] = [];
  if (assessments.length === 0) issues.push('No share-intent assessments available.');
  if (rejectShare >= rejectFailAbove) {
    issues.push(`Share intent rejection rate is high (${Math.round(rejectShare * 100)}%).`);
  } else if (rejectShare >= rejectWarnAbove) {
    issues.push(`Share intent rejection rate is elevated (${Math.round(rejectShare * 100)}%).`);
  }
  if (qualityCounts.high + qualityCounts.medium === 0 && assessments.length > 0) {
    issues.push('No high/medium quality share intents detected.');
  }

  const status: ShareIntentIntakeAuditReport['status'] =
    issues.some((x) => x.includes('high (')) ? 'fail' : issues.length > 0 ? 'warn' : 'pass';

  return {
    generatedAt: now.toISOString(),
    total: assessments.length,
    qualityCounts,
    hasAmountShare: pct(hasAmount, assessments.length),
    hasChannelShare: pct(hasChannel, assessments.length),
    topReasonCodes: Object.entries(reasonCounts)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, topReasonLimit)
      .map(([reason, count]) => ({ reason, count })),
    status,
    issues,
  };
}

