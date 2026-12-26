import type { RuleVerificationCandidate } from '@/remote/parsers/ruleVerificationCandidates';

export type RuleVerificationPriority = 'low' | 'medium' | 'high';

export interface RuleVerificationInboxItem {
  candidateKey: string;
  merchantKey: string;
  merchantLabel: string;
  source: string;
  eventKind: string;
  priority: RuleVerificationPriority;
  score: number;
  totalReviewed: number;
  disagreementRate: number;
  editRate: number;
  rejectionRate: number;
  suggestedNextAction:
    | 'promote_alias'
    | 'review_parser_pattern'
    | 'review_event_kind_mapping'
    | 'monitor';
  notesPreview: string[];
}

export interface RuleVerificationInboxSummary {
  generatedAt: string;
  totalCandidates: number;
  queueCounts: Record<RuleVerificationPriority, number>;
  topItems: RuleVerificationInboxItem[];
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function safeRate(numerator: number, denominator: number): number {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) return 0;
  return clamp01(numerator / denominator);
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function inferSuggestedNextAction(
  candidate: RuleVerificationCandidate,
  editRate: number,
  rejectionRate: number
): RuleVerificationInboxItem['suggestedNextAction'] {
  if (candidate.eventKind === 'unknown' || candidate.eventKind === 'promo') {
    return 'review_event_kind_mapping';
  }
  if (rejectionRate >= 0.35) return 'review_parser_pattern';
  if (editRate >= 0.25 && candidate.candidateMerchantAliases.length > 0) return 'promote_alias';
  if (editRate >= 0.2) return 'review_parser_pattern';
  return 'monitor';
}

function computeScore(
  candidate: RuleVerificationCandidate,
  disagreementRate: number,
  editRate: number,
  rejectionRate: number
): number {
  const volumeWeight = Math.min(candidate.totalReviewed / 8, 1.5);
  const disagreementWeight = disagreementRate * 2.5;
  const rejectionWeight = rejectionRate * 2.0;
  const editWeight = editRate * 1.2;
  const unknownKindBoost = candidate.eventKind === 'unknown' ? 0.35 : 0;
  return round2(volumeWeight + disagreementWeight + rejectionWeight + editWeight + unknownKindBoost);
}

function toPriority(score: number): RuleVerificationPriority {
  if (score >= 2.6) return 'high';
  if (score >= 1.4) return 'medium';
  return 'low';
}

export function buildRuleVerificationInboxSummary(
  candidates: RuleVerificationCandidate[],
  options?: { limit?: number; now?: Date }
): RuleVerificationInboxSummary {
  const limit = Math.max(1, Math.min(options?.limit ?? 20, 100));
  const queueCounts: Record<RuleVerificationPriority, number> = { low: 0, medium: 0, high: 0 };

  const ranked = candidates
    .map<RuleVerificationInboxItem>((candidate) => {
      const total = Math.max(candidate.totalReviewed, 1);
      const editRate = safeRate(candidate.edited, total);
      const rejectionRate = safeRate(candidate.rejected, total);
      const disagreementRate = safeRate(candidate.edited + candidate.rejected, total);
      const score = computeScore(candidate, disagreementRate, editRate, rejectionRate);
      const priority = toPriority(score);
      queueCounts[priority] += 1;

      return {
        candidateKey: candidate.key,
        merchantKey: candidate.merchantKey,
        merchantLabel: candidate.merchantLabel,
        source: candidate.source,
        eventKind: candidate.eventKind,
        priority,
        score,
        totalReviewed: candidate.totalReviewed,
        disagreementRate: round2(disagreementRate),
        editRate: round2(editRate),
        rejectionRate: round2(rejectionRate),
        suggestedNextAction: inferSuggestedNextAction(candidate, editRate, rejectionRate),
        notesPreview: candidate.notes.filter(Boolean).slice(0, 3),
      };
    })
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.totalReviewed - a.totalReviewed ||
        a.merchantLabel.localeCompare(b.merchantLabel)
    );

  return {
    generatedAt: (options?.now ?? new Date()).toISOString(),
    totalCandidates: candidates.length,
    queueCounts,
    topItems: ranked.slice(0, limit),
  };
}

