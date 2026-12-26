import {
  scoreAttachmentOcrCandidate,
  type AttachmentOcrCandidateInput,
  type AttachmentKind,
  type OcrRoutingDecision,
} from '@/remote/parsers/attachmentOcrIntake';
import { buildOcrBatchAssignments } from '@/remote/parsers/attachmentOcrQueueBuilder';
import type { OcrQueuePayload } from '@/remote/parsers/attachmentOcrQueueContract';

export interface AttachmentOcrBacklogInput extends AttachmentOcrCandidateInput {
  id: string;
  source?: string | null;
  receivedAt?: string | number | Date | null;
}

export interface AttachmentOcrBacklogItem {
  id: string;
  source: string;
  decision: OcrRoutingDecision;
  attachmentKind: AttachmentKind;
  score: number;
  queuePriority: 'high' | 'medium' | 'low' | 'skip';
  queueRank: number;
  ageMinutes: number | null;
  reasons: string[];
  normalizedFilename: string;
}

export interface AttachmentOcrBacklogPlan {
  generatedAt: number;
  totals: {
    total: number;
    queued: number;
    skipped: number;
    byDecision: Record<OcrRoutingDecision, number>;
    byKind: Record<AttachmentKind, number>;
  };
  queue: AttachmentOcrBacklogItem[];
  batches: {
    immediate: string[];
    next: string[];
    backlog: string[];
  };
}

function toMillis(value: string | number | Date | null | undefined): number | null {
  if (value == null) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.getTime();
  const numeric = typeof value === 'number' ? value : Date.parse(String(value));
  return Number.isFinite(numeric) ? numeric : null;
}

function queuePriorityFromScore(score: number): AttachmentOcrBacklogItem['queuePriority'] {
  if (score >= 9) return 'high';
  if (score >= 7) return 'medium';
  if (score >= 6) return 'low';
  return 'skip';
}

function normalizeQueueSource(raw: string): OcrQueuePayload['source'] {
  const value = raw.trim().toLowerCase().replace(/[\s-]/g, '_');
  if (value === 'gmail' || value === 'outlook' || value === 'file_picker' || value === 'sms') {
    return value;
  }
  return 'unknown';
}

function toQueuePriority(priority: AttachmentOcrBacklogItem['queuePriority']): OcrQueuePayload['priority'] {
  if (priority === 'high') return 'high';
  if (priority === 'medium') return 'medium';
  return 'low';
}

export function buildAttachmentOcrBacklogPlan(
  inputs: AttachmentOcrBacklogInput[],
  options?: { now?: Date; maxImmediate?: number; maxNext?: number }
): AttachmentOcrBacklogPlan {
  const nowMs = (options?.now ?? new Date()).getTime();
  const maxImmediate = Math.max(1, Math.min(options?.maxImmediate ?? 10, 100));
  const maxNext = Math.max(1, Math.min(options?.maxNext ?? 20, 200));
  const byDecision: AttachmentOcrBacklogPlan['totals']['byDecision'] = {
    ocr_statement: 0,
    skip_non_statement: 0,
    skip_unsupported: 0,
  };
  const byKind: AttachmentOcrBacklogPlan['totals']['byKind'] = {
    pdf: 0,
    image: 0,
    other: 0,
  };

  const scored = inputs.map((input) => {
    const candidate = scoreAttachmentOcrCandidate(input);
    const receivedAtMs = toMillis(input.receivedAt);
    const ageMinutes = receivedAtMs == null ? null : Math.max(0, Math.round((nowMs - receivedAtMs) / 60000));
    const freshnessBoost = ageMinutes == null ? 0 : ageMinutes <= 60 ? 2 : ageMinutes <= 24 * 60 ? 1 : 0;
    const queueScore = candidate.score + freshnessBoost;
    const queuePriority =
      candidate.decision === 'ocr_statement' ? queuePriorityFromScore(queueScore) : 'skip';
    const source = (input.source ?? 'unknown').trim().toLowerCase() || 'unknown';

    byDecision[candidate.decision] += 1;
    byKind[candidate.attachmentKind] += 1;

    return {
      id: input.id,
      source,
      decision: candidate.decision,
      attachmentKind: candidate.attachmentKind,
      score: queueScore,
      queuePriority,
      queueRank: 0,
      ageMinutes,
      reasons: candidate.reasons,
      normalizedFilename: candidate.normalizedFilename,
    } satisfies AttachmentOcrBacklogItem;
  });

  const queue = scored
    .filter((item) => item.decision === 'ocr_statement')
    .sort((a, b) => {
      const priorityWeight = { high: 3, medium: 2, low: 1, skip: 0 };
      const byPriority = priorityWeight[b.queuePriority] - priorityWeight[a.queuePriority];
      if (byPriority !== 0) return byPriority;
      const byScore = b.score - a.score;
      if (byScore !== 0) return byScore;
      const aAge = a.ageMinutes ?? Number.MAX_SAFE_INTEGER;
      const bAge = b.ageMinutes ?? Number.MAX_SAFE_INTEGER;
      return aAge - bAge;
    })
    .map((item, index) => ({ ...item, queueRank: index + 1 }));

  return {
    generatedAt: nowMs,
    totals: {
      total: inputs.length,
      queued: queue.length,
      skipped: inputs.length - queue.length,
      byDecision,
      byKind,
    },
    queue,
    batches: {
      ...(() => {
        const queuePayloads: OcrQueuePayload[] = queue.map((item) => {
          const minutesToMs = (item.ageMinutes ?? -60 * 24 * 365 * 10) * 60 * 1000;
          return {
            attachmentId: item.id,
            source: normalizeQueueSource(item.source),
            priority: toQueuePriority(item.queuePriority),
            attachmentKind: item.attachmentKind,
            decision: item.decision,
            score: item.score,
            reasons: item.reasons,
            normalizedFilename: item.normalizedFilename,
            parserHints: {},
            createdAt: new Date(nowMs - minutesToMs).toISOString(),
          };
        });
        const batchPlan = buildOcrBatchAssignments(queuePayloads, {
          maxImmediate,
          maxNext,
          now: new Date(nowMs),
        });
        return batchPlan.buckets;
      })(),
    },
  };
}
