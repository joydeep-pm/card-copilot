import { buildAttachmentOcrProgramHealthReport } from '@/remote/parsers/attachmentOcrProgramHealth';
import type { AttachmentOcrBacklogPlan } from '@/remote/parsers/attachmentOcrBacklog';

function backlog(overrides?: Partial<AttachmentOcrBacklogPlan>): AttachmentOcrBacklogPlan {
  return {
    generatedAt: 0,
    totals: {
      total: 8,
      queued: 6,
      skipped: 2,
      byDecision: { ocr_statement: 6, skip_non_statement: 1, skip_unsupported: 1 },
      byKind: { pdf: 5, image: 1, other: 2 },
    },
    queue: [
      { id: '1', source: 'gmail', decision: 'ocr_statement', attachmentKind: 'pdf', score: 12, queuePriority: 'high', queueRank: 1, ageMinutes: 5, reasons: [], normalizedFilename: 'a.pdf' },
      { id: '2', source: 'gmail', decision: 'ocr_statement', attachmentKind: 'pdf', score: 10, queuePriority: 'high', queueRank: 2, ageMinutes: 10, reasons: [], normalizedFilename: 'b.pdf' },
      { id: '3', source: 'gmail', decision: 'ocr_statement', attachmentKind: 'pdf', score: 8, queuePriority: 'medium', queueRank: 3, ageMinutes: 30, reasons: [], normalizedFilename: 'c.pdf' },
      { id: '4', source: 'gmail', decision: 'ocr_statement', attachmentKind: 'image', score: 7, queuePriority: 'medium', queueRank: 4, ageMinutes: 40, reasons: [], normalizedFilename: 'd.jpg' },
      { id: '5', source: 'gmail', decision: 'ocr_statement', attachmentKind: 'pdf', score: 6, queuePriority: 'low', queueRank: 5, ageMinutes: 60, reasons: [], normalizedFilename: 'e.pdf' },
      { id: '6', source: 'sms', decision: 'ocr_statement', attachmentKind: 'pdf', score: 6, queuePriority: 'low', queueRank: 6, ageMinutes: 80, reasons: [], normalizedFilename: 'f.pdf' },
    ],
    batches: { immediate: ['1', '2'], next: ['3', '4'], backlog: ['5', '6'] },
    ...overrides,
  };
}

describe('remote/parsers/attachmentOcrProgramHealth', () => {
  it('returns pass for balanced OCR backlog plan', () => {
    const report = buildAttachmentOcrProgramHealthReport(backlog());
    expect(report.status).toBe('pass');
    expect(report.totals.queued).toBe(6);
    expect(report.queueMix.high).toBe(2);
    expect(report.batchPressure.level).toBe('balanced');
    expect(report.batchPressure.backlogSharePct).toBe(33.3);
  });

  it('flags deep/low-quality backlog as warn/fail', () => {
    const plan = backlog({
      totals: { ...backlog().totals, queued: 12, skipped: 1 },
      queue: Array.from({ length: 12 }, (_, i) => ({
        id: String(i + 1),
        source: 'gmail',
        decision: 'ocr_statement' as const,
        attachmentKind: 'pdf' as const,
        score: 6,
        queuePriority: 'low' as const,
        queueRank: i + 1,
        ageMinutes: 100 + i,
        reasons: [],
        normalizedFilename: `f${i + 1}.pdf`,
      })),
      batches: { immediate: [], next: ['1'], backlog: Array.from({ length: 11 }, (_, i) => String(i + 2)) },
    });
    const report = buildAttachmentOcrProgramHealthReport(plan, { backlogWarnAbove: 5, backlogFailAbove: 10 });
    expect(report.status).toBe('fail');
    expect(report.issues.join(' ')).toContain('critically deep');
    expect(report.issues.join(' ')).toContain('no immediate batch');
    expect(report.batchPressure.level).toBe('critical');
    expect(report.recommendedActions.join(' ')).toContain('Rebalance OCR batch caps');
  });
});
