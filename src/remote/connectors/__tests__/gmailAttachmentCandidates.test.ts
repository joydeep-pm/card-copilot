import { buildGmailAttachmentCandidateSummary } from '@/remote/connectors/gmailAttachmentCandidates';

describe('remote/connectors/gmailAttachmentCandidates', () => {
  it('scores statement-like pdf attachments as OCR candidates', () => {
    const summary = buildGmailAttachmentCandidateSummary({
      messageId: 'msg-1',
      subject: 'Your monthly statement is ready',
      from: 'alerts@bank.example',
      payload: {
        mimeType: 'multipart/mixed',
        parts: [
          {
            partId: '1',
            filename: 'card_statement_feb.pdf',
            mimeType: 'application/pdf',
            body: { attachmentId: 'a-1', size: 120_000 },
          },
        ],
      },
    });

    expect(summary.totalAttachments).toBe(1);
    expect(summary.ocrStatementCandidates).toBe(1);
    expect(summary.byDecision.ocr_statement).toBe(1);
    expect(summary.topCandidates[0].decision).toBe('ocr_statement');
    expect(summary.topCandidates[0].reasons).toEqual(
      expect.arrayContaining(['pdf_attachment', 'filename_statement_hint']),
    );
  });

  it('walks nested MIME parts and tracks mixed decisions', () => {
    const summary = buildGmailAttachmentCandidateSummary({
      messageId: 'msg-2',
      subject: 'Your account update',
      from: 'noreply@example.com',
      payload: {
        mimeType: 'multipart/mixed',
        parts: [
          {
            mimeType: 'multipart/alternative',
            parts: [
              {
                partId: '1.1',
                filename: 'offer-banner.png',
                mimeType: 'image/png',
                body: { attachmentId: 'img-1', size: 20_000 },
              },
            ],
          },
          {
            partId: '2',
            filename: 'notes.txt',
            mimeType: 'text/plain',
            body: { attachmentId: 'txt-1', size: 2048 },
          },
        ],
      },
    });

    expect(summary.totalAttachments).toBe(2);
    expect(summary.byDecision.skip_non_statement).toBe(1);
    expect(summary.byDecision.skip_unsupported).toBe(1);
    expect(summary.ocrStatementCandidates).toBe(0);
  });

  it('uses fallback attachment id when body attachment id is missing', () => {
    const summary = buildGmailAttachmentCandidateSummary({
      messageId: 'msg-3',
      subject: 'Statement',
      from: 'bank@example.com',
      payload: {
        filename: 'statement.pdf',
        mimeType: 'application/pdf',
      },
    });

    expect(summary.totalAttachments).toBe(1);
    expect(summary.topCandidates[0].attachmentId).toBe('msg-3:part-1');
    expect(summary.topCandidates[0].decision).toBe('ocr_statement');
  });
});
