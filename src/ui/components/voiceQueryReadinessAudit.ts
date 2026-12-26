import type { VoiceQueryDraftAssessment } from '@/ui/components/voiceQueryPolicy';

export interface VoiceQueryReadinessAuditReport {
  generatedAt: string;
  total: number;
  readinessCounts: Record<'ready' | 'merchant_missing' | 'empty', number>;
  normalizedShare: number;
  amountDetectedShare: number;
  channelDetectedShare: number;
  topReasons: { reason: string; count: number }[];
  status: 'pass' | 'warn' | 'fail';
  issues: string[];
}

function pct(value: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((value / total) * 100) / 100;
}

export function buildVoiceQueryReadinessAuditReport(
  assessments: VoiceQueryDraftAssessment[],
  options?: { now?: Date; topReasonLimit?: number; merchantMissingWarnAbove?: number; merchantMissingFailAbove?: number }
): VoiceQueryReadinessAuditReport {
  const now = options?.now ?? new Date();
  const topReasonLimit = Math.max(1, Math.min(options?.topReasonLimit ?? 8, 20));
  const merchantMissingWarnAbove = Math.max(0, Math.min(1, options?.merchantMissingWarnAbove ?? 0.35));
  const merchantMissingFailAbove = Math.max(merchantMissingWarnAbove, Math.min(1, options?.merchantMissingFailAbove ?? 0.7));

  const readinessCounts: VoiceQueryReadinessAuditReport['readinessCounts'] = {
    ready: 0,
    merchant_missing: 0,
    empty: 0,
  };
  const reasonCounts: Record<string, number> = {};

  let normalizedCount = 0;
  let amountDetected = 0;
  let channelDetected = 0;

  for (const assessment of assessments) {
    readinessCounts[assessment.readiness] += 1;
    if (assessment.normalizedInput !== assessment.rawInput.trim()) normalizedCount += 1;
    if (assessment.parsedIntent.amount != null) amountDetected += 1;
    if (assessment.parsedIntent.channel != null) channelDetected += 1;
    for (const reason of assessment.reasons) {
      reasonCounts[reason] = (reasonCounts[reason] ?? 0) + 1;
    }
  }

  const merchantMissingShare = pct(readinessCounts.merchant_missing, assessments.length);
  const issues: string[] = [];
  if (assessments.length === 0) issues.push('No voice query draft assessments available.');
  if (merchantMissingShare >= merchantMissingFailAbove) {
    issues.push(`Voice merchant extraction failure is high (${Math.round(merchantMissingShare * 100)}% merchant-missing).`);
  } else if (merchantMissingShare >= merchantMissingWarnAbove) {
    issues.push(`Voice merchant extraction needs improvement (${Math.round(merchantMissingShare * 100)}% merchant-missing).`);
  }

  const status: VoiceQueryReadinessAuditReport['status'] =
    issues.some((x) => x.includes('failure')) ? 'fail' : issues.length > 0 ? 'warn' : 'pass';

  return {
    generatedAt: now.toISOString(),
    total: assessments.length,
    readinessCounts,
    normalizedShare: pct(normalizedCount, assessments.length),
    amountDetectedShare: pct(amountDetected, assessments.length),
    channelDetectedShare: pct(channelDetected, assessments.length),
    topReasons: Object.entries(reasonCounts)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, topReasonLimit)
      .map(([reason, count]) => ({ reason, count })),
    status,
    issues,
  };
}

