import type { ParserAdaptationCandidate } from './parserAdaptationSignals';

export type ParserAdaptationPlanAction =
  | 'merchant_alias_expansion'
  | 'parser_pattern_review'
  | 'channel_normalization_review'
  | 'event_kind_review'
  | 'observe_only';

export interface ParserAdaptationPlanItem {
  id: string;
  candidateKey: string;
  merchantKey: string;
  merchantLabel: string;
  source: string;
  eventKind: string;
  action: ParserAdaptationPlanAction;
  priority: 'high' | 'medium' | 'low';
  score: number;
  confidence: number;
  rationale: string;
  sampleEventIds: number[];
  patchTemplate: Record<string, unknown> | null;
}

export interface BuildParserAdaptationPlanOptions {
  limit?: number;
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function containsAny(texts: string[], terms: string[]) {
  const joined = texts.join(' ').toLowerCase();
  return terms.some((term) => joined.includes(term));
}

function buildActionId(candidate: ParserAdaptationCandidate, action: ParserAdaptationPlanAction) {
  return `${candidate.source}|${candidate.merchantKey}|${candidate.eventKind}|${action}`;
}

function inferAction(candidate: ParserAdaptationCandidate): ParserAdaptationPlanAction {
  const notes = candidate.commonParseNotes ?? [];

  if (
    containsAny(notes, ['merchant', 'alias', 'uncertain', 'brand']) &&
    (candidate.edited > 0 || candidate.ambiguousSeen > 0)
  ) {
    return 'merchant_alias_expansion';
  }

  if (containsAny(notes, ['channel', 'pos', 'upi', 'online', 'offline']) && candidate.edited > 0) {
    return 'channel_normalization_review';
  }

  if (containsAny(notes, ['event', 'kind', 'statement', 'promo', 'transaction']) && candidate.failedSeen > 0) {
    return 'event_kind_review';
  }

  if (candidate.suggestedWorkflowAction === 'improve_parser') {
    return 'parser_pattern_review';
  }

  return 'observe_only';
}

function buildPriority(candidate: ParserAdaptationCandidate, action: ParserAdaptationPlanAction) {
  if (action === 'observe_only') return 'low' as const;
  if (candidate.failedSeen >= 2 || candidate.rejected >= 2 || candidate.score >= 10) return 'high' as const;
  return 'medium' as const;
}

function buildConfidence(candidate: ParserAdaptationCandidate, action: ParserAdaptationPlanAction) {
  const reviewedBase = clamp(candidate.totalReviewed / 6, 0, 1) * 0.5;
  const signalBase = clamp((candidate.edited + candidate.rejected + candidate.failedSeen) / 6, 0, 1) * 0.35;
  const actionBonus = action === 'observe_only' ? 0 : 0.1;
  const noteBonus = candidate.commonParseNotes.length > 0 ? 0.05 : 0;
  return clamp(Number((reviewedBase + signalBase + actionBonus + noteBonus).toFixed(2)), 0.1, 0.99);
}

function buildPatchTemplate(
  candidate: ParserAdaptationCandidate,
  action: ParserAdaptationPlanAction
): Record<string, unknown> | null {
  if (action === 'merchant_alias_expansion') {
    return {
      type: 'merchant_alias_expansion',
      merchantKey: candidate.merchantKey,
      aliasesToAdd: [candidate.merchantLabel],
      source: candidate.source,
      evidenceEventIds: candidate.recentExamples.slice(0, 5),
    };
  }

  if (action === 'channel_normalization_review') {
    return {
      type: 'channel_normalization_review',
      merchantKey: candidate.merchantKey,
      source: candidate.source,
      eventKind: candidate.eventKind,
      candidateChannelMappings: ['online', 'app', 'pos', 'upi'],
      evidenceEventIds: candidate.recentExamples.slice(0, 5),
    };
  }

  if (action === 'event_kind_review') {
    return {
      type: 'event_kind_review',
      merchantKey: candidate.merchantKey,
      source: candidate.source,
      currentEventKind: candidate.eventKind,
      evidenceEventIds: candidate.recentExamples.slice(0, 5),
    };
  }

  if (action === 'parser_pattern_review') {
    return {
      type: 'parser_pattern_review',
      merchantKey: candidate.merchantKey,
      source: candidate.source,
      targetEventKind: candidate.eventKind,
      parseNotes: candidate.commonParseNotes,
      evidenceEventIds: candidate.recentExamples.slice(0, 5),
    };
  }

  return null;
}

function buildRationale(candidate: ParserAdaptationCandidate, action: ParserAdaptationPlanAction): string {
  const parts = [
    `${candidate.totalReviewed} reviewed`,
    `${candidate.failedSeen} failed`,
    `${candidate.ambiguousSeen} ambiguous`,
    `${candidate.edited} edited`,
    `${candidate.rejected} rejected`,
  ];

  if (action === 'merchant_alias_expansion') {
    return `Repeated merchant uncertainty/editing suggests alias coverage gap (${parts.join(', ')}).`;
  }
  if (action === 'channel_normalization_review') {
    return `Repeated edits with channel-related notes suggest channel normalization mismatch (${parts.join(', ')}).`;
  }
  if (action === 'event_kind_review') {
    return `Failed parses with event-kind hints suggest classifier drift (${parts.join(', ')}).`;
  }
  if (action === 'parser_pattern_review') {
    return `Parser failures/rejections exceed comfort threshold and need parser-rule review (${parts.join(', ')}).`;
  }
  return `Signal is below activation threshold; keep observing (${parts.join(', ')}).`;
}

export function buildParserAdaptationPlan(
  candidates: ParserAdaptationCandidate[],
  options: BuildParserAdaptationPlanOptions = {}
): ParserAdaptationPlanItem[] {
  const limit = Math.max(1, Math.min(options.limit ?? 50, 200));

  return candidates
    .map((candidate) => {
      const action = inferAction(candidate);
      const priority = buildPriority(candidate, action);
      const confidence = buildConfidence(candidate, action);
      return {
        id: buildActionId(candidate, action),
        candidateKey: candidate.key,
        merchantKey: candidate.merchantKey,
        merchantLabel: candidate.merchantLabel,
        source: candidate.source,
        eventKind: candidate.eventKind,
        action,
        priority,
        score: candidate.score,
        confidence,
        rationale: buildRationale(candidate, action),
        sampleEventIds: candidate.recentExamples.slice(0, 8),
        patchTemplate: buildPatchTemplate(candidate, action),
      } satisfies ParserAdaptationPlanItem;
    })
    .sort((a, b) => {
      const priorityWeight = { high: 3, medium: 2, low: 1 };
      const byPriority = priorityWeight[b.priority] - priorityWeight[a.priority];
      if (byPriority !== 0) return byPriority;
      const byScore = b.score - a.score;
      if (byScore !== 0) return byScore;
      return b.confidence - a.confidence;
    })
    .slice(0, limit);
}

