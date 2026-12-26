import {
  scoreAttachmentOcrCandidate,
  shouldAttemptAttachmentOcr,
} from '@/remote/parsers/attachmentOcrIntake';

describe('attachmentOcrIntake', () => {
  it('flags statement-like pdf attachments for OCR', () => {
    const result = scoreAttachmentOcrCandidate({
      filename: 'HDFC_statement_feb.pdf',
      mimeType: 'application/pdf',
      subject: 'Your monthly credit card statement',
      from: 'alerts@hdfcbank.com',
      sizeBytes: 180_000,
    });
    expect(result.decision).toBe('ocr_statement');
    expect(shouldAttemptAttachmentOcr({
      filename: 'HDFC_statement_feb.pdf',
      mimeType: 'application/pdf',
      subject: 'Your monthly credit card statement',
    })).toBe(true);
  });

  it('skips unsupported attachment types', () => {
    const result = scoreAttachmentOcrCandidate({
      filename: 'promo.zip',
      mimeType: 'application/zip',
    });
    expect(result.decision).toBe('skip_unsupported');
  });
});

