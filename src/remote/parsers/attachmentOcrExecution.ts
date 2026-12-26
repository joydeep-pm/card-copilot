import type { AttachmentOcrBacklogItem, AttachmentOcrBacklogPlan } from '@/remote/parsers/attachmentOcrBacklog';

export type AttachmentOcrExecutionBatch = 'immediate' | 'next' | 'backlog';

export interface AttachmentOcrExecutionTarget {
  queueId: string;
  source: string;
  sourceEventId: string;
  attachmentId: string;
  normalizedFilename: string;
  attachmentKind: AttachmentOcrBacklogItem['attachmentKind'];
  queuePriority: AttachmentOcrBacklogItem['queuePriority'];
  score: number;
}

export interface AttachmentOcrDownloadedBlob {
  encoding: 'base64url';
  data: string;
  sizeBytes: number | null;
}

export interface AttachmentOcrWorkerResult {
  status: 'processed' | 'skipped' | 'failed';
  reason?: string;
  extractedTextPreview?: string;
  confidence?: number | null;
}

export interface AttachmentOcrExecutionWorker {
  download(target: AttachmentOcrExecutionTarget): Promise<AttachmentOcrDownloadedBlob>;
  runOcr(target: AttachmentOcrExecutionTarget, blob: AttachmentOcrDownloadedBlob): Promise<AttachmentOcrWorkerResult>;
}

export interface AttachmentOcrExecutionRecord {
  queueId: string;
  sourceEventId: string;
  attachmentId: string;
  status: AttachmentOcrWorkerResult['status'];
  reason: string | null;
  confidence: number | null;
  extractedTextPreview: string | null;
  elapsedMs: number;
}

export interface AttachmentOcrExecutionReport {
  generatedAt: string;
  status: 'pass' | 'warn' | 'fail';
  batch: AttachmentOcrExecutionBatch;
  totals: {
    targets: number;
    processed: number;
    skipped: number;
    failed: number;
  };
  records: AttachmentOcrExecutionRecord[];
  issues: string[];
  recommendedActions: string[];
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

function clampConfidence(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.max(0, Math.min(1, Math.round(value * 1000) / 1000));
}

function trimPreview(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim();
  if (!normalized) return null;
  return normalized.length > 220 ? `${normalized.slice(0, 220)}…` : normalized;
}

function resolveStatus(totals: AttachmentOcrExecutionReport['totals']): AttachmentOcrExecutionReport['status'] {
  if (totals.targets === 0) return 'warn';
  if (totals.failed >= totals.targets) return 'fail';
  if (totals.failed > 0 || totals.skipped > totals.processed) return 'warn';
  return 'pass';
}

function parseQueueCompositeId(queueId: string): { sourceEventId: string; attachmentId: string } | null {
  const separatorIndex = queueId.indexOf(':');
  if (separatorIndex <= 0 || separatorIndex >= queueId.length - 1) return null;
  const sourceEventId = queueId.slice(0, separatorIndex).trim();
  const attachmentId = queueId.slice(separatorIndex + 1).trim();
  if (!sourceEventId || !attachmentId) return null;
  return { sourceEventId, attachmentId };
}

export function buildAttachmentOcrExecutionTargets(input: {
  backlogPlan: AttachmentOcrBacklogPlan;
  batch?: AttachmentOcrExecutionBatch;
  limit?: number;
}): AttachmentOcrExecutionTarget[] {
  const batch = input.batch ?? 'immediate';
  const limit = Math.max(1, Math.min(input.limit ?? 20, 100));
  const queueById = new Map(input.backlogPlan.queue.map((item) => [item.id, item]));
  const batchQueueIds = input.backlogPlan.batches[batch].slice(0, limit);

  const targets: AttachmentOcrExecutionTarget[] = [];
  for (const queueId of batchQueueIds) {
    const queueItem = queueById.get(queueId);
    if (!queueItem) continue;

    const parsed = parseQueueCompositeId(queueId);
    if (!parsed) continue;

    targets.push({
      queueId,
      source: queueItem.source,
      sourceEventId: parsed.sourceEventId,
      attachmentId: parsed.attachmentId,
      normalizedFilename: queueItem.normalizedFilename,
      attachmentKind: queueItem.attachmentKind,
      queuePriority: queueItem.queuePriority,
      score: queueItem.score,
    });
  }

  return targets;
}

export async function executeAttachmentOcrBatch(input: {
  backlogPlan: AttachmentOcrBacklogPlan;
  worker: AttachmentOcrExecutionWorker;
  batch?: AttachmentOcrExecutionBatch;
  limit?: number;
  now?: Date;
}): Promise<AttachmentOcrExecutionReport> {
  const now = input.now ?? new Date();
  const batch = input.batch ?? 'immediate';
  const targets = buildAttachmentOcrExecutionTargets({
    backlogPlan: input.backlogPlan,
    batch,
    limit: input.limit,
  });

  const records: AttachmentOcrExecutionRecord[] = [];

  for (const target of targets) {
    const startedAt = Date.now();
    try {
      const blob = await input.worker.download(target);
      const ocrResult = await input.worker.runOcr(target, blob);

      records.push({
        queueId: target.queueId,
        sourceEventId: target.sourceEventId,
        attachmentId: target.attachmentId,
        status: ocrResult.status,
        reason: ocrResult.reason?.trim() || null,
        confidence: clampConfidence(ocrResult.confidence),
        extractedTextPreview: trimPreview(ocrResult.extractedTextPreview),
        elapsedMs: Math.max(1, Date.now() - startedAt),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      records.push({
        queueId: target.queueId,
        sourceEventId: target.sourceEventId,
        attachmentId: target.attachmentId,
        status: 'failed',
        reason: `download_or_worker_error:${message.slice(0, 180)}`,
        confidence: null,
        extractedTextPreview: null,
        elapsedMs: Math.max(1, Date.now() - startedAt),
      });
    }
  }

  const totals = {
    targets: targets.length,
    processed: records.filter((record) => record.status === 'processed').length,
    skipped: records.filter((record) => record.status === 'skipped').length,
    failed: records.filter((record) => record.status === 'failed').length,
  };

  const issues = unique([
    ...(totals.targets === 0 ? ['No OCR targets available in selected batch.'] : []),
    ...(totals.failed > 0 ? [`OCR execution failed for ${totals.failed} target(s).`] : []),
    ...(totals.skipped > totals.processed && totals.targets > 0
      ? ['OCR skipped more targets than processed; review worker coverage for current attachment mix.']
      : []),
  ]);

  const recommendedActions = unique([
    ...(totals.targets === 0
      ? ['Increase OCR batch size or refresh ingestion to populate immediate OCR statement candidates.']
      : []),
    ...(totals.failed > 0
      ? ['Review attachment download auth/token state and worker runtime failures before widening OCR automation.']
      : []),
    ...(totals.skipped > totals.processed
      ? ['Extend OCR worker support for current attachment kinds (pdf/image) and low-confidence edge cases.']
      : []),
  ]);

  return {
    generatedAt: now.toISOString(),
    status: resolveStatus(totals),
    batch,
    totals,
    records,
    issues,
    recommendedActions,
  };
}
