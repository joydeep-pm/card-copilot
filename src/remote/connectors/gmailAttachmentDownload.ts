export interface GmailAttachmentDownloadResult {
  messageId: string;
  attachmentId: string;
  encoding: 'base64url';
  data: string;
  sizeBytes: number | null;
}

interface GmailAttachmentResponse {
  data?: unknown;
  size?: unknown;
}
const GMAIL_ATTACHMENT_REQUEST_TIMEOUT_MS = 15_000;

function safeToken(value: string, field: string): string {
  const normalized = value.trim();
  if (!normalized) {
    throw new Error(`${field}_missing`);
  }
  return normalized;
}

function toNullableSize(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return Math.floor(value);
}

function normalizeBase64UrlData(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim();
  return normalized.length > 0 ? normalized : null;
}

export async function downloadGmailAttachment(
  accessToken: string,
  messageId: string,
  attachmentId: string
): Promise<GmailAttachmentDownloadResult> {
  const token = safeToken(accessToken, 'access_token');
  const safeMessageId = safeToken(messageId, 'message_id');
  const safeAttachmentId = safeToken(attachmentId, 'attachment_id');

  const url = `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(safeMessageId)}/attachments/${encodeURIComponent(safeAttachmentId)}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), GMAIL_ATTACHMENT_REQUEST_TIMEOUT_MS);
  let response: Response;

  try {
    response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('gmail_attachment_download_timeout');
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }

  const rawBody = await response.text();
  if (!response.ok) {
    const detail = rawBody.slice(0, 240) || `HTTP ${response.status}`;
    throw new Error(`gmail_attachment_download_${response.status}:${detail}`);
  }

  const payload = JSON.parse(rawBody) as GmailAttachmentResponse;
  const data = normalizeBase64UrlData(payload.data);
  if (!data) {
    throw new Error('gmail_attachment_download_missing_data');
  }

  return {
    messageId: safeMessageId,
    attachmentId: safeAttachmentId,
    encoding: 'base64url',
    data,
    sizeBytes: toNullableSize(payload.size),
  };
}
