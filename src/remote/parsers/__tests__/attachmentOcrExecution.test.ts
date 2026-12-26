import {
  buildAttachmentOcrExecutionTargets,
  executeAttachmentOcrBatch,
  type AttachmentOcrExecutionWorker,
} from '@/remote/parsers/attachmentOcrExecution';
import type { AttachmentOcrBacklogPlan } from '@/remote/parsers/attachmentOcrBacklog';

function makePlan(): AttachmentOcrBacklogPlan {
  return {
    generatedAt: Date.parse('2026-02-28T10:00:00.000Z'),
    totals: {
      total: 3,
      queued: 3,
      skipped: 0,
      byDecision: { ocr_statement: 3, skip_non_statement: 0, skip_unsupported: 0 },
      byKind: { pdf: 2, image: 1, other: 0 },
    },
    queue: [
      {
        id: 'msg1:att1',
        source: 'gmail',
        decision: 'ocr_statement',
        attachmentKind: 'pdf',
        score: 11,
        queuePriority: 'high',
        queueRank: 1,
        ageMinutes: 2,
        reasons: ['statement_keyword'],
        normalizedFilename: 'statement-1.pdf',
      },
      {
        id: 'msg2:att2',
        source: 'gmail',
        decision: 'ocr_statement',
        attachmentKind: 'image',
        score: 8,
        queuePriority: 'medium',
        queueRank: 2,
        ageMinutes: 15,
        reasons: ['pdf_hint'],
        normalizedFilename: 'statement-2.jpg',
      },
      {
        id: 'msg3:att3',
        source: 'gmail',
        decision: 'ocr_statement',
        attachmentKind: 'pdf',
        score: 7,
        queuePriority: 'low',
        queueRank: 3,
        ageMinutes: 80,
        reasons: ['bill_due'],
        normalizedFilename: 'statement-3.pdf',
      },
    ],
    batches: {
      immediate: ['msg1:att1', 'msg2:att2'],
      next: ['msg3:att3'],
      backlog: [],
    },
  };
}

describe('remote/parsers/attachmentOcrExecution', () => {
  it('builds execution targets from batch queue ids', () => {
    const targets = buildAttachmentOcrExecutionTargets({
      backlogPlan: makePlan(),
      batch: 'immediate',
    });

    expect(targets).toHaveLength(2);
    expect(targets[0]).toMatchObject({ sourceEventId: 'msg1', attachmentId: 'att1' });
    expect(targets[1]).toMatchObject({ sourceEventId: 'msg2', attachmentId: 'att2' });
  });

  it('executes OCR batch and reports mixed outcomes', async () => {
    const worker: AttachmentOcrExecutionWorker = {
      async download(target) {
        if (target.attachmentId === 'att2') {
          throw new Error('network timeout');
        }
        return { encoding: 'base64url', data: 'ZmFrZV9kYXRh', sizeBytes: 20 };
      },
      async runOcr(target) {
        if (target.attachmentId === 'att1') {
          return {
            status: 'processed',
            extractedTextPreview: 'Statement total due 17,450.00',
            confidence: 0.89,
          };
        }
        return {
          status: 'skipped',
          reason: 'worker_kind_unsupported',
        };
      },
    };

    const report = await executeAttachmentOcrBatch({
      backlogPlan: makePlan(),
      worker,
      batch: 'immediate',
    });

    expect(report.totals.targets).toBe(2);
    expect(report.totals.processed).toBe(1);
    expect(report.totals.failed).toBe(1);
    expect(report.status).toBe('warn');
    expect(report.issues.some((issue) => issue.includes('failed'))).toBe(true);
  });

  it('reports warn status when all targets skipped', async () => {
    const worker: AttachmentOcrExecutionWorker = {
      async download() {
        return { encoding: 'base64url', data: 'ZmFrZV9kYXRh', sizeBytes: 20 };
      },
      async runOcr() {
        return { status: 'skipped', reason: 'image_quality_too_low' };
      },
    };

    const report = await executeAttachmentOcrBatch({
      backlogPlan: makePlan(),
      worker,
      batch: 'immediate',
    });

    expect(report.totals.processed).toBe(0);
    expect(report.totals.skipped).toBe(2);
    expect(report.status).toBe('warn');
    expect(report.issues.some((issue) => issue.includes('skipped more'))).toBe(true);
  });

  it('reports fail status when all targets fail', async () => {
    const worker: AttachmentOcrExecutionWorker = {
      async download() {
        throw new Error('auth_expired');
      },
      async runOcr() {
        return { status: 'processed' };
      },
    };

    const report = await executeAttachmentOcrBatch({
      backlogPlan: makePlan(),
      worker,
      batch: 'immediate',
    });

    expect(report.totals.failed).toBe(2);
    expect(report.totals.processed).toBe(0);
    expect(report.status).toBe('fail');
    expect(report.records.every((r) => r.reason?.includes('auth_expired'))).toBe(true);
  });

  it('reports warn for empty batch', async () => {
    const emptyPlan: AttachmentOcrBacklogPlan = {
      ...makePlan(),
      batches: { immediate: [], next: [], backlog: [] },
    };

    const worker: AttachmentOcrExecutionWorker = {
      async download() {
        return { encoding: 'base64url', data: '', sizeBytes: 0 };
      },
      async runOcr() {
        return { status: 'processed' };
      },
    };

    const report = await executeAttachmentOcrBatch({
      backlogPlan: emptyPlan,
      worker,
      batch: 'immediate',
    });

    expect(report.totals.targets).toBe(0);
    expect(report.status).toBe('warn');
    expect(report.issues[0]).toContain('No OCR targets available');
    expect(report.recommendedActions[0]).toContain('Increase OCR batch size');
  });

  it('clamps confidence values and trims preview text', async () => {
    const worker: AttachmentOcrExecutionWorker = {
      async download() {
        return { encoding: 'base64url', data: 'ZmFrZV9kYXRh', sizeBytes: 20 };
      },
      async runOcr(target) {
        if (target.attachmentId === 'att1') {
          return {
            status: 'processed',
            extractedTextPreview: 'a'.repeat(300),
            confidence: 1.5,
          };
        }
        return {
          status: 'processed',
          extractedTextPreview: '   whitespace   ',
          confidence: -0.2,
        };
      },
    };

    const report = await executeAttachmentOcrBatch({
      backlogPlan: makePlan(),
      worker,
      batch: 'immediate',
    });

    expect(report.records[0].confidence).toBe(1);
    expect(report.records[0].extractedTextPreview?.length).toBeLessThanOrEqual(221);
    expect(report.records[1].confidence).toBe(0);
    expect(report.records[1].extractedTextPreview).toBe('whitespace');
  });

  it('handles malformed queue composite IDs gracefully', async () => {
    const malformedPlan: AttachmentOcrBacklogPlan = {
      ...makePlan(),
      queue: [
        { ...makePlan().queue[0], id: 'invalid' },
        { ...makePlan().queue[1], id: ':missingmsg' },
        { ...makePlan().queue[2], id: 'missingatt:' },
      ],
      batches: { immediate: ['invalid', ':missingmsg', 'missingatt:'], next: [], backlog: [] },
    };

    const targets = buildAttachmentOcrExecutionTargets({
      backlogPlan: malformedPlan,
      batch: 'immediate',
    });

    expect(targets).toHaveLength(0);
  });

  it('tracks elapsed time for each record', async () => {
    const worker: AttachmentOcrExecutionWorker = {
      async download() {
        await new Promise((resolve) => setTimeout(resolve, 5));
        return { encoding: 'base64url', data: 'ZmFrZV9kYXRh', sizeBytes: 20 };
      },
      async runOcr() {
        await new Promise((resolve) => setTimeout(resolve, 5));
        return { status: 'processed' };
      },
    };

    const report = await executeAttachmentOcrBatch({
      backlogPlan: makePlan(),
      worker,
      batch: 'immediate',
    });

    expect(report.records.every((r) => r.elapsedMs >= 1)).toBe(true);
  });
});
