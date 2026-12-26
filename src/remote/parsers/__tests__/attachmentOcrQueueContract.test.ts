import {
  buildOcrQueuePayload,
  buildOcrQueuePayloads,
} from '@/remote/parsers/attachmentOcrQueueContract';

describe('remote/parsers/attachmentOcrQueueContract', () => {
  it('builds queue payload for OCR statement candidates', () => {
    const payload = buildOcrQueuePayload(
      {
        attachmentId: 'a1',
        source: 'Gmail',
        filename: 'credit-card-statement-jan.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 1024 * 120,
        subject: 'Your monthly statement',
        from: 'alerts@bank.example',
        parserHints: { issuerHint: ' Axis Bank ', tags: ['monthly'] },
      },
      { now: new Date('2026-02-28T12:00:00.000Z') },
    );

    expect(payload).not.toBeNull();
    expect(payload?.attachmentId).toBe('a1');
    expect(payload?.source).toBe('gmail');
    expect(payload?.decision).toBe('ocr_statement');
    expect(payload?.priority).toBe('critical');
    expect(payload?.parserHints.issuerHint).toBe('Axis Bank');
    expect(payload?.createdAt).toBe('2026-02-28T12:00:00.000Z');
  });

  it('drops non-statement candidates in batch conversion', () => {
    const payloads = buildOcrQueuePayloads([
      {
        attachmentId: 'a1',
        filename: 'statement.pdf',
        mimeType: 'application/pdf',
        subject: 'card statement',
      },
      {
        attachmentId: 'a2',
        filename: 'photo.png',
        mimeType: 'image/png',
        subject: 'vacation photo',
      },
    ]);

    expect(payloads).toHaveLength(1);
    expect(payloads[0].attachmentId).toBe('a1');
  });
});
