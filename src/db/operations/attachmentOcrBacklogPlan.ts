import {
  buildAttachmentOcrBacklogPlan,
  type AttachmentOcrBacklogInput,
  type AttachmentOcrBacklogPlan,
} from '@/remote/parsers/attachmentOcrBacklog';
import { listIngestionEvents } from '@/db/operations/ingestionEvents';

interface IngestionAttachmentTopCandidate {
  attachmentId?: unknown;
  filename?: unknown;
  mimeType?: unknown;
  sizeBytes?: unknown;
}

export interface AttachmentOcrBacklogPlanForUser {
  scannedEvents: number;
  extractedCandidates: number;
  plan: AttachmentOcrBacklogPlan;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim();
  return normalized.length > 0 ? normalized : null;
}

function asFinitePositiveNumber(value: unknown): number | null {
  if (typeof value !== 'number') return null;
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.floor(value);
}

function extractAttachmentCandidatesFromMetadata(
  metadata: unknown,
): IngestionAttachmentTopCandidate[] {
  if (!isRecord(metadata)) return [];
  const attachments = metadata.attachments;
  if (!isRecord(attachments)) return [];
  const topCandidates = attachments.topCandidates;
  if (!Array.isArray(topCandidates)) return [];
  return topCandidates.filter(isRecord);
}

export async function getAttachmentOcrBacklogPlanForUser(
  userId: number,
  options?: {
    now?: Date;
    eventLimit?: number;
    maxImmediate?: number;
    maxNext?: number;
  },
): Promise<AttachmentOcrBacklogPlanForUser> {
  const eventLimit = Math.max(1, Math.min(options?.eventLimit ?? 250, 1000));
  const events = await listIngestionEvents(userId, {
    source: 'gmail',
    limit: eventLimit,
  });
  const inputs: AttachmentOcrBacklogInput[] = [];
  const seenIds = new Set<string>();

  for (const row of events) {
    const rawPayload = isRecord(row.rawPayload) ? row.rawPayload : {};
    const subject = asNonEmptyString(rawPayload.subject);
    const from = asNonEmptyString(rawPayload.from);
    const sourceEventId = asNonEmptyString(row.sourceEventId) ?? `event-${row.id}`;
    const receivedAt = row.eventTimestamp ?? row.createdAt;
    const topCandidates = extractAttachmentCandidatesFromMetadata(row.metadata);

    topCandidates.forEach((candidate, index) => {
      const filename = asNonEmptyString(candidate.filename);
      const mimeType = asNonEmptyString(candidate.mimeType);
      if (!filename && !mimeType) return;

      const attachmentId =
        asNonEmptyString(candidate.attachmentId) ?? `${sourceEventId}-attachment-${index + 1}`;
      const uniqueId = `${sourceEventId}:${attachmentId}`;
      if (seenIds.has(uniqueId)) return;
      seenIds.add(uniqueId);

      inputs.push({
        id: uniqueId,
        source: 'gmail',
        filename,
        mimeType,
        sizeBytes: asFinitePositiveNumber(candidate.sizeBytes),
        subject,
        from,
        receivedAt,
      });
    });
  }

  const plan = buildAttachmentOcrBacklogPlan(inputs, {
    now: options?.now,
    maxImmediate: options?.maxImmediate,
    maxNext: options?.maxNext,
  });
  return {
    scannedEvents: events.length,
    extractedCandidates: inputs.length,
    plan,
  };
}
