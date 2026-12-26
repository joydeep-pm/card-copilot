import type {
  AttachmentKind,
  OcrRoutingDecision,
  AttachmentOcrCandidate,
  AttachmentOcrCandidateInput,
} from '@/remote/parsers/attachmentOcrIntake';
import { scoreAttachmentOcrCandidate } from '@/remote/parsers/attachmentOcrIntake';

// ---------------------------------------------------------------------------
// Queue payload types
// ---------------------------------------------------------------------------

export type OcrQueueSource = 'gmail' | 'outlook' | 'file_picker' | 'sms' | 'unknown';
export type OcrQueuePriority = 'critical' | 'high' | 'medium' | 'low';

export interface OcrQueueParserHints {
  /** Suspected issuer (bank / card network) from email metadata */
  issuerHint?: string;
  /** ISO-8601 date the statement likely covers */
  periodHint?: string;
  /** Free-form tags from upstream intake */
  tags?: string[];
}

export interface OcrQueuePayload {
  /** Unique attachment identifier (opaque, caller-supplied) */
  attachmentId: string;
  /** Normalized source channel */
  source: OcrQueueSource;
  /** Queue priority bucket */
  priority: OcrQueuePriority;
  /** Attachment kind detected by intake */
  attachmentKind: AttachmentKind;
  /** Routing decision from intake scoring */
  decision: OcrRoutingDecision;
  /** Intake score (composite of heuristic + freshness) */
  score: number;
  /** Human-readable reasons from intake */
  reasons: string[];
  /** Normalized filename */
  normalizedFilename: string;
  /** Optional upstream parser hints */
  parserHints: OcrQueueParserHints;
  /** ISO-8601 timestamp when the payload was created */
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Builder input
// ---------------------------------------------------------------------------

export interface OcrQueuePayloadInput extends AttachmentOcrCandidateInput {
  /** Required attachment id */
  attachmentId: string;
  /** Source channel string — will be normalized */
  source?: string | null;
  /** Optional parser hints */
  parserHints?: Partial<OcrQueueParserHints> | null;
}

// ---------------------------------------------------------------------------
// Normalizers
// ---------------------------------------------------------------------------

const KNOWN_SOURCES: OcrQueueSource[] = ['gmail', 'outlook', 'file_picker', 'sms'];

function normalizeSource(raw: string | null | undefined): OcrQueueSource {
  const cleaned = (raw ?? '').trim().toLowerCase().replace(/[\s-]/g, '_');
  return (KNOWN_SOURCES as string[]).includes(cleaned)
    ? (cleaned as OcrQueueSource)
    : 'unknown';
}

function priorityFromScore(score: number): OcrQueuePriority {
  if (score >= 10) return 'critical';
  if (score >= 8) return 'high';
  if (score >= 6) return 'medium';
  return 'low';
}

function normalizeHints(raw: Partial<OcrQueueParserHints> | null | undefined): OcrQueueParserHints {
  return {
    ...(raw?.issuerHint ? { issuerHint: raw.issuerHint.trim() } : {}),
    ...(raw?.periodHint ? { periodHint: raw.periodHint.trim() } : {}),
    ...(raw?.tags && raw.tags.length > 0 ? { tags: [...raw.tags] } : {}),
  };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Convert a single intake-scored input into a normalized OCR queue payload.
 * Returns `null` when the intake decision is not `ocr_statement`.
 */
export function buildOcrQueuePayload(
  input: OcrQueuePayloadInput,
  options?: { now?: Date }
): OcrQueuePayload | null {
  const candidate: AttachmentOcrCandidate = scoreAttachmentOcrCandidate(input);

  if (candidate.decision !== 'ocr_statement') {
    return null;
  }

  return {
    attachmentId: input.attachmentId,
    source: normalizeSource(input.source),
    priority: priorityFromScore(candidate.score),
    attachmentKind: candidate.attachmentKind,
    decision: candidate.decision,
    score: candidate.score,
    reasons: [...candidate.reasons],
    normalizedFilename: candidate.normalizedFilename,
    parserHints: normalizeHints(input.parserHints),
    createdAt: (options?.now ?? new Date()).toISOString(),
  };
}

/**
 * Batch-convert multiple inputs into queue payloads.
 * Non-OCR candidates are silently dropped.
 */
export function buildOcrQueuePayloads(
  inputs: OcrQueuePayloadInput[],
  options?: { now?: Date }
): OcrQueuePayload[] {
  const payloads: OcrQueuePayload[] = [];
  for (const input of inputs) {
    const payload = buildOcrQueuePayload(input, options);
    if (payload) payloads.push(payload);
  }
  return payloads;
}
