import type { MerchantCategorizationCalibrationReport } from '@/db/operations/merchantCategorizationCalibration';

export interface MerchantCategorizationOpsHealthReport {
  generatedAt: string;
  status: 'pass' | 'warn' | 'fail';
  decision: 'rollout' | 'rollout_limited' | 'hold';
  summary: {
    samples: number;
    overallAccuracy: number;
    fallbackShare: number;
    highConfidenceAccuracy: number | null;
  };
  issues: { severity: 'warning' | 'error'; message: string }[];
  recommendedActions: string[];
}

export function buildMerchantCategorizationOpsHealthReport(input: {
  calibration?: MerchantCategorizationCalibrationReport | null;
  now?: Date;
}): MerchantCategorizationOpsHealthReport {
  const now = input.now ?? new Date();
  if (!input.calibration) {
    return {
      generatedAt: now.toISOString(),
      status: 'warn',
      decision: 'rollout_limited',
      summary: { samples: 0, overallAccuracy: 0, fallbackShare: 0, highConfidenceAccuracy: null },
      issues: [{ severity: 'warning', message: 'Merchant categorization calibration report missing.' }],
      recommendedActions: ['Generate merchant categorization calibration report before expanding resolver rollout.'],
    };
  }

  const highBucket = input.calibration.confidenceBuckets.find((b) => b.bucket === 'high') ?? null;
  const issues = input.calibration.issues.map((message) => ({
    severity: message.toLowerCase().includes('critically low') ? 'error' as const : 'warning' as const,
    message,
  }));

  const hasError = issues.some((i) => i.severity === 'error') || input.calibration.status === 'fail';
  const hasWarn = issues.some((i) => i.severity === 'warning') || input.calibration.status === 'warn';
  const decision: MerchantCategorizationOpsHealthReport['decision'] = hasError ? 'hold' : hasWarn ? 'rollout_limited' : 'rollout';
  const status: MerchantCategorizationOpsHealthReport['status'] =
    decision === 'hold' ? 'fail' : decision === 'rollout_limited' ? 'warn' : 'pass';

  const recommendedActions = [...new Set([
    ...(input.calibration.fallbackShare > 0.35 ? ['Reduce fallback categorization share before enabling broader auto-categorization decisions.'] : []),
    ...(highBucket && highBucket.samples >= 3 && highBucket.accuracy < 0.8 ? ['Review high-confidence mismatches and adjust category resolver confidence calibration.'] : []),
    ...(input.calibration.topMismatches.length > 0 ? ['Promote repeated merchant mismatches into manual override or alias rules.'] : []),
  ])];

  return {
    generatedAt: now.toISOString(),
    status,
    decision,
    summary: {
      samples: input.calibration.samples,
      overallAccuracy: input.calibration.overallAccuracy,
      fallbackShare: input.calibration.fallbackShare,
      highConfidenceAccuracy: highBucket?.accuracy ?? null,
    },
    issues,
    recommendedActions,
  };
}

