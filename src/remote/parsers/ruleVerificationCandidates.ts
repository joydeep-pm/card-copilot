import { normalizeMerchantKey } from '@/recommendation/merchantKey';

type ReviewAction = 'accept' | 'edit' | 'reject';

export interface RuleVerificationSourceEvent {
  id: number;
  source: string;
  eventKind?: string | null;
  parseStatus: string;
  merchantLabel?: string | null;
  merchantKey?: string | null;
  channel?: string | null;
  amount?: number | null;
  metadata?: unknown;
  parseError?: string | null;
}

export interface RuleVerificationCandidate {
  key: string;
  source: string;
  merchantKey: string;
  merchantLabel: string;
  eventKind: string;
  totalReviewed: number;
  accepted: number;
  edited: number;
  rejected: number;
  lastReviewedAt: string | null;
  candidateMerchantAliases: string[];
  candidateChannels: string[];
  notes: string[];
}

type ReviewEntry = {
  at: string | null;
  action: ReviewAction;
  merchantLabel: string | null;
  merchantKey: string | null;
  channel: string | null;
  notes: string | null;
};

function parseReviewEntries(metadata: unknown): ReviewEntry[] {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return [];
  const meta = metadata as Record<string, unknown>;
  const history = Array.isArray(meta.reviewHistory) ? meta.reviewHistory : [];

  return history
    .map((row) => {
      if (!row || typeof row !== 'object' || Array.isArray(row)) return null;
      const item = row as Record<string, unknown>;
      const action = item.action;
      if (action !== 'accept' && action !== 'edit' && action !== 'reject') return null;
      return {
        at: typeof item.at === 'string' ? item.at : null,
        action,
        merchantLabel: typeof item.merchantLabel === 'string' ? item.merchantLabel : null,
        merchantKey: typeof item.merchantKey === 'string' ? item.merchantKey : null,
        channel: typeof item.channel === 'string' ? item.channel : null,
        notes: typeof item.notes === 'string' ? item.notes : null,
      } satisfies ReviewEntry;
    })
    .filter((row): row is ReviewEntry => !!row);
}

function inferEventKind(event: RuleVerificationSourceEvent): string {
  if (typeof event.eventKind === 'string' && event.eventKind.trim()) return event.eventKind.trim().toLowerCase();
  if (event.metadata && typeof event.metadata === 'object' && !Array.isArray(event.metadata)) {
    const normalized = (event.metadata as { normalized?: unknown }).normalized;
    if (normalized && typeof normalized === 'object' && !Array.isArray(normalized)) {
      const kind = (normalized as { eventKind?: unknown }).eventKind;
      if (typeof kind === 'string' && kind.trim()) return kind.trim().toLowerCase();
    }
  }
  return 'unknown';
}

function pushUnique(target: string[], value: string | null | undefined, normalize = true) {
  if (!value) return;
  const next = normalize ? value.trim() : value;
  if (!next) return;
  if (!target.includes(next)) target.push(next);
}

export function buildRuleVerificationCandidates(
  events: RuleVerificationSourceEvent[]
): RuleVerificationCandidate[] {
  const map = new Map<string, RuleVerificationCandidate>();

  for (const event of events) {
    const reviewEntries = parseReviewEntries(event.metadata);
    if (reviewEntries.length === 0) continue;

    const merchantLabel = (event.merchantLabel ?? '').trim() || 'Unknown merchant';
    const merchantKey =
      (event.merchantKey ?? '').trim() || normalizeMerchantKey(merchantLabel) || 'unknown_merchant';
    const eventKind = inferEventKind(event);
    const source = (event.source ?? 'unknown').trim().toLowerCase() || 'unknown';
    const key = `${source}:${merchantKey}:${eventKind}`;

    let candidate = map.get(key);
    if (!candidate) {
      candidate = {
        key,
        source,
        merchantKey,
        merchantLabel,
        eventKind,
        totalReviewed: 0,
        accepted: 0,
        edited: 0,
        rejected: 0,
        lastReviewedAt: null,
        candidateMerchantAliases: [],
        candidateChannels: [],
        notes: [],
      };
      map.set(key, candidate);
    }

    for (const review of reviewEntries) {
      candidate.totalReviewed += 1;
      if (review.action === 'accept') candidate.accepted += 1;
      if (review.action === 'edit') candidate.edited += 1;
      if (review.action === 'reject') candidate.rejected += 1;
      if (review.at && (!candidate.lastReviewedAt || review.at > candidate.lastReviewedAt)) {
        candidate.lastReviewedAt = review.at;
      }
      pushUnique(candidate.candidateMerchantAliases, review.merchantLabel);
      pushUnique(candidate.candidateMerchantAliases, review.merchantKey);
      pushUnique(candidate.candidateChannels, review.channel);
      pushUnique(candidate.notes, review.notes, false);
    }
  }

  return [...map.values()].sort(
    (a, b) =>
      b.totalReviewed - a.totalReviewed ||
      b.edited - a.edited ||
      b.rejected - a.rejected ||
      a.merchantLabel.localeCompare(b.merchantLabel)
  );
}

