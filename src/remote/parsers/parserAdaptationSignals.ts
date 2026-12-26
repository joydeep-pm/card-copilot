import { normalizeMerchantKey } from '@/recommendation/merchantKey';

type ReviewAction = 'accept' | 'edit' | 'reject';

export interface ParserAdaptationSignalEvent {
  id: number;
  source: string;
  parseStatus: string;
  merchantLabel?: string | null;
  merchantKey?: string | null;
  channel?: string | null;
  metadata?: unknown;
  parsedPayload?: unknown;
  parseNotes?: string | null;
  parseError?: string | null;
  updatedAt?: Date | string | number | null;
}

export interface ParserAdaptationCandidate {
  key: string;
  merchantKey: string;
  merchantLabel: string;
  source: string;
  eventKind: string;
  totalReviewed: number;
  accepted: number;
  edited: number;
  rejected: number;
  ambiguousSeen: number;
  failedSeen: number;
  recentExamples: number[];
  commonParseNotes: string[];
  suggestedWorkflowAction: 'review_rule' | 'improve_parser' | 'watch';
  score: number;
}

function safeObj(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function extractReviewActions(metadata: unknown): ReviewAction[] {
  const meta = safeObj(metadata);
  if (!meta) return [];
  const history = Array.isArray(meta.reviewHistory) ? meta.reviewHistory : [];
  const actions = history
    .map((entry) => (safeObj(entry)?.action ?? null))
    .filter((action): action is ReviewAction => action === 'accept' || action === 'edit' || action === 'reject');

  if (actions.length === 0) {
    const last = meta.reviewLastAction;
    if (last === 'accept' || last === 'edit' || last === 'reject') {
      return [last];
    }
  }
  return actions;
}

function extractEventKind(parsedPayload: unknown): string {
  const payload = safeObj(parsedPayload);
  const eventKind = typeof payload?.eventKind === 'string' ? payload.eventKind.trim().toLowerCase() : '';
  if (eventKind === 'transaction' || eventKind === 'statement' || eventKind === 'promo') return eventKind;
  return 'unknown';
}

function normalizeNote(note: string | null | undefined): string | null {
  if (!note) return null;
  const trimmed = note.trim();
  return trimmed ? trimmed.slice(0, 100) : null;
}

export function buildParserAdaptationCandidatesFromEvents(
  events: ParserAdaptationSignalEvent[]
): ParserAdaptationCandidate[] {
  const grouped = new Map<string, ParserAdaptationCandidate>();

  for (const event of events) {
    const merchantLabel = (event.merchantLabel ?? '').trim() || 'Unknown merchant';
    const merchantKey = (event.merchantKey ?? '').trim() || normalizeMerchantKey(merchantLabel);
    const source = (event.source ?? 'unknown').trim().toLowerCase() || 'unknown';
    const eventKind = extractEventKind(event.parsedPayload);
    const key = `${source}|${merchantKey}|${eventKind}`;

    if (!grouped.has(key)) {
      grouped.set(key, {
        key,
        merchantKey,
        merchantLabel,
        source,
        eventKind,
        totalReviewed: 0,
        accepted: 0,
        edited: 0,
        rejected: 0,
        ambiguousSeen: 0,
        failedSeen: 0,
        recentExamples: [],
        commonParseNotes: [],
        suggestedWorkflowAction: 'watch',
        score: 0,
      });
    }

    const candidate = grouped.get(key)!;
    if (candidate.recentExamples.length < 8) {
      candidate.recentExamples.push(event.id);
    }
    if (event.parseStatus === 'ambiguous') candidate.ambiguousSeen += 1;
    if (event.parseStatus === 'failed') candidate.failedSeen += 1;

    const note = normalizeNote(event.parseNotes);
    if (note) {
      candidate.commonParseNotes.push(note);
    }

    const actions = extractReviewActions(event.metadata);
    if (actions.length > 0) {
      candidate.totalReviewed += 1;
      const uniqueActions = new Set(actions);
      if (uniqueActions.has('accept')) candidate.accepted += 1;
      if (uniqueActions.has('edit')) candidate.edited += 1;
      if (uniqueActions.has('reject')) candidate.rejected += 1;
    }
  }

  const candidates = Array.from(grouped.values()).map((candidate) => {
    const noteCounts = new Map<string, number>();
    candidate.commonParseNotes.forEach((note) => {
      noteCounts.set(note, (noteCounts.get(note) ?? 0) + 1);
    });
    candidate.commonParseNotes = Array.from(noteCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([note]) => note);

    const parserPain = candidate.failedSeen * 3 + candidate.ambiguousSeen * 2 + candidate.rejected * 2;
    const rulePain = candidate.edited * 2 + candidate.accepted;
    candidate.score = parserPain + rulePain + candidate.totalReviewed;

    if (
      candidate.failedSeen >= 2 ||
      candidate.rejected >= 2 ||
      candidate.failedSeen + candidate.rejected >= 2
    ) {
      candidate.suggestedWorkflowAction = 'improve_parser';
    } else if (candidate.edited >= 2 || candidate.accepted >= 3) {
      candidate.suggestedWorkflowAction = 'review_rule';
    } else {
      candidate.suggestedWorkflowAction = 'watch';
    }

    return candidate;
  });

  return candidates
    .filter((candidate) => candidate.totalReviewed > 0 || candidate.ambiguousSeen > 0 || candidate.failedSeen > 0)
    .sort((a, b) => b.score - a.score || b.totalReviewed - a.totalReviewed || a.merchantLabel.localeCompare(b.merchantLabel));
}
