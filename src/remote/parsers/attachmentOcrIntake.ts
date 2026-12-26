export type AttachmentKind = 'pdf' | 'image' | 'other';
export type OcrRoutingDecision = 'ocr_statement' | 'skip_non_statement' | 'skip_unsupported';

export interface AttachmentOcrCandidateInput {
  filename?: string | null;
  mimeType?: string | null;
  sizeBytes?: number | null;
  subject?: string | null;
  from?: string | null;
}

export interface AttachmentOcrCandidate {
  attachmentKind: AttachmentKind;
  decision: OcrRoutingDecision;
  score: number;
  reasons: string[];
  normalizedFilename: string;
}

const IMAGE_MIME_PREFIXES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
const PDF_MIME_TYPES = ['application/pdf'];

function normalizeString(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase();
}

function detectAttachmentKind(filename: string, mimeType: string): AttachmentKind {
  if (PDF_MIME_TYPES.includes(mimeType) || filename.endsWith('.pdf')) return 'pdf';
  if (IMAGE_MIME_PREFIXES.some((prefix) => mimeType.startsWith(prefix))) return 'image';
  if (/\.(png|jpe?g|webp)$/i.test(filename)) return 'image';
  return 'other';
}

export function scoreAttachmentOcrCandidate(
  input: AttachmentOcrCandidateInput
): AttachmentOcrCandidate {
  const filename = normalizeString(input.filename);
  const mimeType = normalizeString(input.mimeType);
  const subject = normalizeString(input.subject);
  const from = normalizeString(input.from);
  const attachmentKind = detectAttachmentKind(filename, mimeType);
  const reasons: string[] = [];
  let score = 0;

  if (attachmentKind === 'pdf') {
    score += 4;
    reasons.push('pdf_attachment');
  } else if (attachmentKind === 'image') {
    score += 3;
    reasons.push('image_attachment');
  } else {
    return {
      attachmentKind,
      decision: 'skip_unsupported',
      score: 0,
      reasons: ['unsupported_attachment_type'],
      normalizedFilename: filename,
    };
  }

  if (filename.includes('statement') || filename.includes('stmt')) {
    score += 3;
    reasons.push('filename_statement_hint');
  }
  if (subject.includes('statement') || subject.includes('bill') || subject.includes('outstanding')) {
    score += 2;
    reasons.push('subject_statement_hint');
  }
  if (from.includes('bank') || from.includes('card') || from.includes('credit')) {
    score += 1;
    reasons.push('sender_financial_hint');
  }
  if (typeof input.sizeBytes === 'number' && Number.isFinite(input.sizeBytes) && input.sizeBytes > 0) {
    if (input.sizeBytes > 25 * 1024 * 1024) {
      reasons.push('oversize_attachment');
      return {
        attachmentKind,
        decision: 'skip_unsupported',
        score,
        reasons,
        normalizedFilename: filename,
      };
    }
    if (input.sizeBytes > 50 * 1024) {
      score += 1;
      reasons.push('non_trivial_size');
    }
  }

  return {
    attachmentKind,
    decision: score >= 6 ? 'ocr_statement' : 'skip_non_statement',
    score,
    reasons,
    normalizedFilename: filename,
  };
}

export function shouldAttemptAttachmentOcr(input: AttachmentOcrCandidateInput): boolean {
  return scoreAttachmentOcrCandidate(input).decision === 'ocr_statement';
}

