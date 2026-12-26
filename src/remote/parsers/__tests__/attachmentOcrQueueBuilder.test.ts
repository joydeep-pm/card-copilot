import type { OcrQueuePayload } from '@/remote/parsers/attachmentOcrQueueContract';
import { buildOcrBatchAssignments } from '@/remote/parsers/attachmentOcrQueueBuilder';

function payload(overrides: Partial<OcrQueuePayload> = {}): OcrQueuePayload {
  return {
    attachmentId: 'id-1',
    source: 'gmail',
    priority: 'medium',
    attachmentKind: 'pdf',
    decision: 'ocr_statement',
    score: 7,
    reasons: ['filename_statement_hint'],
    normalizedFilename: 'statement.pdf',
    parserHints: {},
    createdAt: '2026-02-28T10:00:00.000Z',
    ...overrides,
  };
}

describe('remote/parsers/attachmentOcrQueueBuilder', () => {
  it('assigns payloads into immediate, next, and backlog by rank', () => {
    const result = buildOcrBatchAssignments(
      [
        payload({ attachmentId: 'critical-1', priority: 'critical', score: 10 }),
        payload({ attachmentId: 'high-1', priority: 'high', score: 9 }),
        payload({ attachmentId: 'medium-1', priority: 'medium', score: 7 }),
        payload({ attachmentId: 'low-1', priority: 'low', score: 6 }),
      ],
      { maxImmediate: 1, maxNext: 2, now: new Date('2026-02-28T12:00:00.000Z') },
    );

    expect(result.generatedAt).toBe('2026-02-28T12:00:00.000Z');
    expect(result.buckets.immediate).toEqual(['critical-1']);
    expect(result.buckets.next).toEqual(['high-1', 'medium-1']);
    expect(result.buckets.backlog).toEqual(['low-1']);
    expect(result.summary).toEqual({ total: 4, immediate: 1, next: 2, backlog: 1 });
  });
});
