import { listIngestionEvents } from '@/db/operations/ingestionEvents';
import {
  buildRuleVerificationCandidates,
  type RuleVerificationCandidate,
} from '@/remote/parsers/ruleVerificationCandidates';
import {
  buildRuleVerificationInboxSummary,
  type RuleVerificationInboxSummary,
} from '@/remote/parsers/ruleVerificationInboxPlanner';

export interface ListRuleVerificationCandidatesOptions {
  from?: Date;
  to?: Date;
  limit?: number;
}

export async function listRuleVerificationCandidates(
  userId: number,
  options: ListRuleVerificationCandidatesOptions = {}
): Promise<RuleVerificationCandidate[]> {
  const events = await listIngestionEvents(userId, {
    from: options.from,
    to: options.to,
    limit: options.limit ?? 300,
  });

  const reviewedEvents = events.filter((event) => {
    if (!event.metadata || typeof event.metadata !== 'object' || Array.isArray(event.metadata)) return false;
    const meta = event.metadata as Record<string, unknown>;
    return Array.isArray(meta.reviewHistory) || typeof meta.reviewLastAction === 'string';
  });

  return buildRuleVerificationCandidates(
    reviewedEvents.map((event) => ({
      id: event.id,
      source: event.source,
      eventKind:
        event.parsedPayload && typeof event.parsedPayload === 'object'
          ? ((event.parsedPayload as { eventKind?: string }).eventKind ?? null)
          : null,
      parseStatus: event.parseStatus,
      merchantLabel: event.merchantLabel,
      merchantKey: event.merchantKey,
      channel: event.channel,
      amount: event.amount,
      metadata: event.metadata,
      parseError: event.parseError,
    }))
  );
}

export async function getRuleVerificationInboxSummary(
  userId: number,
  options: ListRuleVerificationCandidatesOptions & { summaryLimit?: number } = {}
): Promise<RuleVerificationInboxSummary> {
  const candidates = await listRuleVerificationCandidates(userId, options);
  return buildRuleVerificationInboxSummary(candidates, {
    limit: options.summaryLimit ?? 20,
  });
}
