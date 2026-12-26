import type { OcrQueuePayload, OcrQueuePriority } from '@/remote/parsers/attachmentOcrQueueContract';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type BatchBucket = 'immediate' | 'next' | 'backlog';

export interface OcrBatchAssignment {
  attachmentId: string;
  bucket: BatchBucket;
  reason: string;
}

export interface OcrBatchResult {
  generatedAt: string;
  thresholds: {
    maxImmediate: number;
    maxNext: number;
  };
  assignments: OcrBatchAssignment[];
  buckets: {
    immediate: string[];
    next: string[];
    backlog: string[];
  };
  summary: {
    total: number;
    immediate: number;
    next: number;
    backlog: number;
  };
}

// ---------------------------------------------------------------------------
// Defaults
// ---------------------------------------------------------------------------

export const DEFAULT_MAX_IMMEDIATE = 10;
export const DEFAULT_MAX_NEXT = 20;

export interface OcrBatchOptions {
  maxImmediate?: number;
  maxNext?: number;
  now?: Date;
}

// ---------------------------------------------------------------------------
// Priority ordering (for deterministic sort)
// ---------------------------------------------------------------------------

const PRIORITY_WEIGHT: Record<OcrQueuePriority, number> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
};

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Sorts queue payloads by priority + score and assigns them to
 * `immediate`, `next`, or `backlog` buckets with deterministic limits.
 */
export function buildOcrBatchAssignments(
  payloads: OcrQueuePayload[],
  options?: OcrBatchOptions
): OcrBatchResult {
  const maxImmediate = clamp(options?.maxImmediate ?? DEFAULT_MAX_IMMEDIATE, 1, 100);
  const maxNext = clamp(options?.maxNext ?? DEFAULT_MAX_NEXT, 1, 200);
  const now = options?.now ?? new Date();

  // Stable sort: priority desc -> score desc -> createdAt asc (older first)
  const sorted = [...payloads].sort((a, b) => {
    const pw = PRIORITY_WEIGHT[b.priority] - PRIORITY_WEIGHT[a.priority];
    if (pw !== 0) return pw;
    const sd = b.score - a.score;
    if (sd !== 0) return sd;
    return a.createdAt.localeCompare(b.createdAt);
  });

  const assignments: OcrBatchAssignment[] = [];
  const buckets: OcrBatchResult['buckets'] = { immediate: [], next: [], backlog: [] };

  for (let i = 0; i < sorted.length; i++) {
    const payload = sorted[i];
    let bucket: BatchBucket;
    let reason: string;

    if (i < maxImmediate) {
      bucket = 'immediate';
      reason = `Rank ${i + 1} within immediate limit (${maxImmediate})`;
    } else if (i < maxImmediate + maxNext) {
      bucket = 'next';
      reason = `Rank ${i + 1} within next limit (${maxImmediate + maxNext})`;
    } else {
      bucket = 'backlog';
      reason = `Rank ${i + 1} exceeds combined immediate+next limit`;
    }

    assignments.push({ attachmentId: payload.attachmentId, bucket, reason });
    buckets[bucket].push(payload.attachmentId);
  }

  return {
    generatedAt: now.toISOString(),
    thresholds: { maxImmediate, maxNext },
    assignments,
    buckets,
    summary: {
      total: sorted.length,
      immediate: buckets.immediate.length,
      next: buckets.next.length,
      backlog: buckets.backlog.length,
    },
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
