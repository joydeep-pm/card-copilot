import { getGmailAccessToken } from '@/auth/google';
import { getAttachmentOcrBacklogPlanForUser } from '@/db/operations/attachmentOcrBacklogPlan';
import { downloadGmailAttachment } from '@/remote/connectors/gmailAttachmentDownload';
import {
  buildAttachmentOcrExecutionTargets,
  executeAttachmentOcrBatch,
  type AttachmentOcrDownloadedBlob,
  type AttachmentOcrExecutionBatch,
  type AttachmentOcrExecutionReport,
  type AttachmentOcrExecutionTarget,
  type AttachmentOcrWorkerResult,
} from '@/remote/parsers/attachmentOcrExecution';

export interface ExecuteAttachmentOcrPipelineForUserResult {
  scannedEvents: number;
  extractedCandidates: number;
  execution: AttachmentOcrExecutionReport;
}

export interface ExecuteAttachmentOcrPipelineForUserOptions {
  now?: Date;
  eventLimit?: number;
  maxImmediate?: number;
  maxNext?: number;
  batch?: AttachmentOcrExecutionBatch;
  limit?: number;
  downloadAttachment?: (target: AttachmentOcrExecutionTarget) => Promise<AttachmentOcrDownloadedBlob>;
  runOcrWorker?: (input: {
    target: AttachmentOcrExecutionTarget;
    blob: AttachmentOcrDownloadedBlob;
  }) => Promise<AttachmentOcrWorkerResult>;
}

function buildUnconfiguredWorkerReport(input: {
  generatedAt: Date;
  batch: AttachmentOcrExecutionBatch;
  targetCount: number;
}): AttachmentOcrExecutionReport {
  return {
    generatedAt: input.generatedAt.toISOString(),
    batch: input.batch,
    status: input.targetCount > 0 ? 'warn' : 'pass',
    totals: {
      targets: input.targetCount,
      processed: 0,
      skipped: input.targetCount,
      failed: 0,
    },
    records: [],
    issues:
      input.targetCount > 0
        ? ['OCR worker is not configured; queued attachments were not processed.']
        : ['No OCR targets available in selected batch.'],
    recommendedActions:
      input.targetCount > 0
        ? ['Provide a runOcrWorker adapter to execute OCR on queued statement attachments.']
        : ['Refresh ingestion and OCR backlog plan when new statement attachments arrive.'],
  };
}

export async function executeAttachmentOcrPipelineForUser(
  userId: number,
  options: ExecuteAttachmentOcrPipelineForUserOptions = {}
): Promise<ExecuteAttachmentOcrPipelineForUserResult> {
  const now = options.now ?? new Date();
  const batch = options.batch ?? 'immediate';

  const backlog = await getAttachmentOcrBacklogPlanForUser(userId, {
    now,
    eventLimit: options.eventLimit,
    maxImmediate: options.maxImmediate,
    maxNext: options.maxNext,
  });

  const targets = buildAttachmentOcrExecutionTargets({
    backlogPlan: backlog.plan,
    batch,
    limit: options.limit,
  });

  if (!options.runOcrWorker) {
    return {
      scannedEvents: backlog.scannedEvents,
      extractedCandidates: backlog.extractedCandidates,
      execution: buildUnconfiguredWorkerReport({
        generatedAt: now,
        batch,
        targetCount: targets.length,
      }),
    };
  }

  let cachedAccessToken: string | null | undefined;
  const downloader = options.downloadAttachment ?? (async (target: AttachmentOcrExecutionTarget) => {
    if (cachedAccessToken === undefined) {
      cachedAccessToken = await getGmailAccessToken();
    }
    if (!cachedAccessToken) {
      throw new Error('gmail_token_unavailable');
    }

    const payload = await downloadGmailAttachment(
      cachedAccessToken,
      target.sourceEventId,
      target.attachmentId
    );
    return {
      encoding: 'base64url',
      data: payload.data,
      sizeBytes: payload.sizeBytes,
    };
  });

  const execution = await executeAttachmentOcrBatch({
    now,
    backlogPlan: backlog.plan,
    batch,
    limit: options.limit,
    worker: {
      download: downloader,
      runOcr: (target, blob) => options.runOcrWorker!({ target, blob }),
    },
  });

  return {
    scannedEvents: backlog.scannedEvents,
    extractedCandidates: backlog.extractedCandidates,
    execution,
  };
}
