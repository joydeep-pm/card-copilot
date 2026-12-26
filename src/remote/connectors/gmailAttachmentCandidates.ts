import {
  scoreAttachmentOcrCandidate,
  type OcrRoutingDecision,
} from '@/remote/parsers/attachmentOcrIntake';

export interface GmailPayloadBody {
  attachmentId?: string;
  size?: number;
}

export interface GmailPayloadPart {
  partId?: string;
  filename?: string;
  mimeType?: string;
  body?: GmailPayloadBody;
  parts?: GmailPayloadPart[];
}

export interface GmailAttachmentCandidateSummary {
  totalAttachments: number;
  ocrStatementCandidates: number;
  byDecision: Record<OcrRoutingDecision, number>;
  topCandidates: {
    attachmentId: string;
    filename: string;
    mimeType: string;
    sizeBytes: number | null;
    decision: OcrRoutingDecision;
    score: number;
    reasons: string[];
    attachmentKind: 'pdf' | 'image' | 'other';
  }[];
}

const MAX_CANDIDATES = 6;

function normalizeText(value: string | null | undefined): string {
  return (value ?? '').trim();
}

function collectAttachmentParts(
  part: GmailPayloadPart | null | undefined,
  sink: GmailPayloadPart[],
): void {
  if (!part) return;

  const attachmentId = normalizeText(part.body?.attachmentId);
  const filename = normalizeText(part.filename);
  if (attachmentId || filename) {
    sink.push(part);
  }

  if (Array.isArray(part.parts)) {
    for (const child of part.parts) {
      collectAttachmentParts(child, sink);
    }
  }
}

export function buildGmailAttachmentCandidateSummary(input: {
  messageId: string;
  payload?: GmailPayloadPart | null;
  subject?: string | null;
  from?: string | null;
}): GmailAttachmentCandidateSummary {
  const parts: GmailPayloadPart[] = [];
  collectAttachmentParts(input.payload, parts);

  const scored = parts.map((part, index) => {
    const filename = normalizeText(part.filename) || `attachment-${index + 1}`;
    const mimeType = normalizeText(part.mimeType) || 'application/octet-stream';
    const sizeBytes =
      typeof part.body?.size === 'number' && Number.isFinite(part.body.size)
        ? Math.max(0, Math.floor(part.body.size))
        : null;
    const scoredCandidate = scoreAttachmentOcrCandidate({
      filename,
      mimeType,
      sizeBytes,
      subject: input.subject,
      from: input.from,
    });
    const attachmentId =
      normalizeText(part.body?.attachmentId) ||
      normalizeText(part.partId) ||
      `${input.messageId}:part-${index + 1}`;

    return {
      attachmentId,
      filename,
      mimeType,
      sizeBytes,
      decision: scoredCandidate.decision,
      score: scoredCandidate.score,
      reasons: scoredCandidate.reasons,
      attachmentKind: scoredCandidate.attachmentKind,
    };
  });

  const byDecision: Record<OcrRoutingDecision, number> = {
    ocr_statement: 0,
    skip_non_statement: 0,
    skip_unsupported: 0,
  };
  for (const candidate of scored) {
    byDecision[candidate.decision] += 1;
  }

  const topCandidates = scored
    .sort((a, b) => b.score - a.score || a.filename.localeCompare(b.filename))
    .slice(0, MAX_CANDIDATES);

  return {
    totalAttachments: scored.length,
    ocrStatementCandidates: byDecision.ocr_statement,
    byDecision,
    topCandidates,
  };
}
