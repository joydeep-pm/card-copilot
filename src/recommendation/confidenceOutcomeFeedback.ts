import type { AnalyticsEvent } from '@/analytics/events';
import {
  buildRecommendationConfidenceCalibrationReport,
  type RecommendationConfidenceCalibrationReport,
  type RecommendationConfidenceOutcomeSample,
} from '@/recommendation/confidenceCalibration';
import type { RecommendationConfidenceBand } from '@/recommendation/types';

const SUCCESS_STAGES = new Set([
  'log_transaction_attempted',
  'compare_opened',
  'compare_opened_from_confidence_notice',
  'card_details_opened',
  'explainability_snapshot_opened',
]);

const FAILURE_STAGES = new Set([
  'parser_review_opened_from_confidence_notice',
  'parser_review_opened_from_missing_rules',
]);

function toFiniteNumber(value: unknown): number | null {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) return null;
  return parsed;
}

function normalizePredictedScore(value: unknown): number {
  const parsed = toFiniteNumber(value);
  if (parsed == null) return 0.5;
  const normalized = parsed > 1 ? parsed / 100 : parsed;
  if (normalized <= 0) return 0.01;
  if (normalized >= 1) return 0.99;
  return normalized;
}

function normalizeBand(value: unknown, fallbackScore: number): RecommendationConfidenceBand {
  if (value === 'high' || value === 'medium' || value === 'low') return value;
  if (fallbackScore >= 0.8) return 'high';
  if (fallbackScore >= 0.5) return 'medium';
  return 'low';
}

function normalizeContextValue(value: unknown): string {
  if (typeof value === 'string') return value.trim().toLowerCase();
  const parsed = toFiniteNumber(value);
  return parsed == null ? '' : String(parsed);
}

function buildContextKey(event: AnalyticsEvent): string {
  const payload = event.payload;
  const userId = normalizeContextValue(payload.userId);
  const merchantId = normalizeContextValue(payload.merchantId);
  const merchantName = normalizeContextValue(payload.merchantName);
  const channel = normalizeContextValue(payload.channel);
  const amount = normalizeContextValue(payload.amount ? Math.round(Number(payload.amount)) : '');
  return [userId, merchantId, merchantName, channel, amount].join('|');
}

function getStage(event: AnalyticsEvent): string {
  return normalizeContextValue(event.payload.stage);
}

export function buildRecommendationConfidenceOutcomeSamplesFromAnalytics(
  events: AnalyticsEvent[],
  options?: { userId?: number; resolutionWindowMs?: number }
): RecommendationConfidenceOutcomeSample[] {
  const resolutionWindowMs = Math.max(60_000, options?.resolutionWindowMs ?? 2 * 60 * 60 * 1000);
  const userIdFilter =
    options?.userId != null && Number.isFinite(options.userId) ? String(options.userId) : null;

  const sorted = [...events]
    .filter((event) => event.name === 'recommendation_funnel_viewed')
    .sort((a, b) => a.timestamp - b.timestamp);

  const baselines = sorted.filter((event) => getStage(event) === 'results_visible');

  return baselines.map((baseline) => {
    const baselineUserId = normalizeContextValue(baseline.payload.userId);
    if (userIdFilter && baselineUserId !== userIdFilter) {
      return {
        predictedScore: normalizePredictedScore(baseline.payload.topConfidenceScore),
        predictedBand: normalizeBand(
          baseline.payload.topConfidenceBand,
          normalizePredictedScore(baseline.payload.topConfidenceScore)
        ),
        outcome: 'unknown',
        merchantCategory: undefined,
        channel: normalizeContextValue(baseline.payload.channel) || undefined,
      } satisfies RecommendationConfidenceOutcomeSample;
    }

    const baselineContext = buildContextKey(baseline);
    const baselineScore = normalizePredictedScore(baseline.payload.topConfidenceScore);
    const baselineBand = normalizeBand(baseline.payload.topConfidenceBand, baselineScore);

    let outcome: RecommendationConfidenceOutcomeSample['outcome'] = 'unknown';
    for (const candidate of sorted) {
      if (candidate.timestamp <= baseline.timestamp) continue;
      if (candidate.timestamp - baseline.timestamp > resolutionWindowMs) break;
      if (buildContextKey(candidate) !== baselineContext) continue;

      const stage = getStage(candidate);
      if (SUCCESS_STAGES.has(stage)) {
        outcome = 'success';
        break;
      }
      if (FAILURE_STAGES.has(stage)) {
        outcome = 'failure';
        break;
      }
    }

    return {
      predictedScore: baselineScore,
      predictedBand: baselineBand,
      outcome,
      channel: normalizeContextValue(baseline.payload.channel) || undefined,
      merchantCategory: normalizeContextValue(baseline.payload.merchantCategory) || undefined,
    } satisfies RecommendationConfidenceOutcomeSample;
  });
}

export interface RecommendationConfidenceFeedbackLoopReport {
  generatedAt: number;
  sampleCount: number;
  resolvedSamples: number;
  unresolvedSamples: number;
  calibration: RecommendationConfidenceCalibrationReport;
  status: 'pass' | 'warn' | 'fail';
  issues: string[];
}

export function buildRecommendationConfidenceFeedbackLoopReportFromAnalytics(input: {
  events: AnalyticsEvent[];
  userId?: number;
  resolutionWindowMs?: number;
}): RecommendationConfidenceFeedbackLoopReport {
  const samples = buildRecommendationConfidenceOutcomeSamplesFromAnalytics(input.events, {
    userId: input.userId,
    resolutionWindowMs: input.resolutionWindowMs,
  });
  const calibration = buildRecommendationConfidenceCalibrationReport(samples);

  return {
    generatedAt: Date.now(),
    sampleCount: samples.length,
    resolvedSamples: calibration.resolvedSamples,
    unresolvedSamples: calibration.unknownOutcomeSamples,
    calibration,
    status: calibration.status,
    issues: calibration.issues,
  };
}
