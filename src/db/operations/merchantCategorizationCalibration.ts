import type { MerchantCategoryMethod, MerchantCategorySource } from '@/db/operations/merchantCategorization';

export interface MerchantCategorizationCalibrationSample {
  merchantLabel: string;
  predictedCategory: string;
  expectedCategory: string;
  confidence: number;
  method: MerchantCategoryMethod;
  categorySource: MerchantCategorySource;
}

export interface MerchantCategorizationCalibrationBucket {
  bucket: 'high' | 'medium' | 'low';
  samples: number;
  correct: number;
  accuracy: number;
}

export interface MerchantCategorizationCalibrationReport {
  samples: number;
  correct: number;
  overallAccuracy: number;
  byMethod: Record<string, { samples: number; correct: number; accuracy: number }>;
  bySource: Record<string, { samples: number; correct: number; accuracy: number }>;
  confidenceBuckets: MerchantCategorizationCalibrationBucket[];
  fallbackShare: number;
  topMismatches: {
    merchantLabel: string;
    predictedCategory: string;
    expectedCategory: string;
    method: MerchantCategoryMethod;
    confidence: number;
  }[];
  status: 'pass' | 'warn' | 'fail';
  issues: string[];
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function pct(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0;
  return Math.round((numerator / denominator) * 100) / 100;
}

function confidenceBucket(confidence: number): MerchantCategorizationCalibrationBucket['bucket'] {
  if (confidence >= 0.8) return 'high';
  if (confidence >= 0.5) return 'medium';
  return 'low';
}

export function buildMerchantCategorizationCalibrationReport(
  samples: MerchantCategorizationCalibrationSample[],
  options?: {
    overallWarnBelow?: number;
    overallFailBelow?: number;
    highConfidenceWarnBelow?: number;
    fallbackShareWarnAbove?: number;
    topMismatchLimit?: number;
  }
): MerchantCategorizationCalibrationReport {
  const overallWarnBelow = clamp01(options?.overallWarnBelow ?? 0.75);
  const overallFailBelow = clamp01(options?.overallFailBelow ?? 0.55);
  const highConfidenceWarnBelow = clamp01(options?.highConfidenceWarnBelow ?? 0.7);
  const fallbackShareWarnAbove = clamp01(options?.fallbackShareWarnAbove ?? 0.35);
  const topMismatchLimit = Math.max(1, Math.min(options?.topMismatchLimit ?? 5, 20));

  const byMethod: MerchantCategorizationCalibrationReport['byMethod'] = {};
  const bySource: MerchantCategorizationCalibrationReport['bySource'] = {};
  const bucketCounts: Record<MerchantCategorizationCalibrationBucket['bucket'], { samples: number; correct: number }> = {
    high: { samples: 0, correct: 0 },
    medium: { samples: 0, correct: 0 },
    low: { samples: 0, correct: 0 },
  };
  let correct = 0;
  let fallbackCount = 0;

  for (const sample of samples) {
    const isCorrect = sample.predictedCategory === sample.expectedCategory;
    if (isCorrect) correct += 1;
    if (sample.method === 'fallback' || sample.categorySource === 'fallback') fallbackCount += 1;

    byMethod[sample.method] ??= { samples: 0, correct: 0, accuracy: 0 };
    byMethod[sample.method].samples += 1;
    if (isCorrect) byMethod[sample.method].correct += 1;

    bySource[sample.categorySource] ??= { samples: 0, correct: 0, accuracy: 0 };
    bySource[sample.categorySource].samples += 1;
    if (isCorrect) bySource[sample.categorySource].correct += 1;

    const bucket = confidenceBucket(clamp01(sample.confidence));
    bucketCounts[bucket].samples += 1;
    if (isCorrect) bucketCounts[bucket].correct += 1;
  }

  Object.values(byMethod).forEach((row) => {
    row.accuracy = pct(row.correct, row.samples);
  });
  Object.values(bySource).forEach((row) => {
    row.accuracy = pct(row.correct, row.samples);
  });

  const confidenceBuckets: MerchantCategorizationCalibrationBucket[] = (['high', 'medium', 'low'] as const).map((bucket) => ({
    bucket,
    samples: bucketCounts[bucket].samples,
    correct: bucketCounts[bucket].correct,
    accuracy: pct(bucketCounts[bucket].correct, bucketCounts[bucket].samples),
  }));

  const mismatches = samples
    .filter((sample) => sample.predictedCategory !== sample.expectedCategory)
    .sort((a, b) => clamp01(b.confidence) - clamp01(a.confidence))
    .slice(0, topMismatchLimit)
    .map((sample) => ({
      merchantLabel: sample.merchantLabel,
      predictedCategory: sample.predictedCategory,
      expectedCategory: sample.expectedCategory,
      method: sample.method,
      confidence: Math.round(clamp01(sample.confidence) * 100) / 100,
    }));

  const overallAccuracy = pct(correct, samples.length);
  const fallbackShare = pct(fallbackCount, samples.length);
  const highConfidence = confidenceBuckets.find((row) => row.bucket === 'high')!;
  const issues: string[] = [];

  if (samples.length === 0) {
    issues.push('No categorization calibration samples available.');
  } else {
    if (overallAccuracy < overallFailBelow) {
      issues.push(`Merchant categorization accuracy is critically low (${Math.round(overallAccuracy * 100)}%).`);
    } else if (overallAccuracy < overallWarnBelow) {
      issues.push(`Merchant categorization accuracy is below target (${Math.round(overallAccuracy * 100)}%).`);
    }
    if (highConfidence.samples >= 3 && highConfidence.accuracy < highConfidenceWarnBelow) {
      issues.push(
        `High-confidence categorization accuracy is low (${Math.round(highConfidence.accuracy * 100)}% across ${highConfidence.samples} samples).`
      );
    }
    if (fallbackShare > fallbackShareWarnAbove) {
      issues.push(`Fallback categorization share is high (${Math.round(fallbackShare * 100)}%).`);
    }
  }

  const status: MerchantCategorizationCalibrationReport['status'] =
    issues.some((issue) => issue.includes('critically low')) ? 'fail' : issues.length > 0 ? 'warn' : 'pass';

  return {
    samples: samples.length,
    correct,
    overallAccuracy,
    byMethod,
    bySource,
    confidenceBuckets,
    fallbackShare,
    topMismatches: mismatches,
    status,
    issues,
  };
}
