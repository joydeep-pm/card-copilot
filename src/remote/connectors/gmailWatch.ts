export interface GmailWatchRegistrationResult {
  historyId: string | null;
  expirationMs: number | null;
  topicName: string;
}

const DEFAULT_WATCH_REFRESH_BUFFER_MS = 10 * 60 * 1000;
const GMAIL_WATCH_REQUEST_TIMEOUT_MS = 15_000;

function toPositiveNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value;
  if (typeof value !== 'string') return null;
  const parsed = Number(value.trim());
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return parsed;
}

function toNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim();
  return normalized.length > 0 ? normalized : null;
}

export function getConfiguredGmailWatchTopic(): string | null {
  const fromEnv = process.env.EXPO_PUBLIC_GMAIL_PUBSUB_TOPIC;
  return toNonEmptyString(fromEnv);
}

export function shouldRefreshGmailWatch(
  expirationMs: number | null,
  options?: { nowMs?: number; refreshBufferMs?: number }
): boolean {
  if (expirationMs == null || !Number.isFinite(expirationMs)) return true;
  const nowMs = options?.nowMs ?? Date.now();
  const refreshBufferMs = Math.max(0, options?.refreshBufferMs ?? DEFAULT_WATCH_REFRESH_BUFFER_MS);
  return expirationMs - nowMs <= refreshBufferMs;
}

export function normalizeGmailWatchResponse(
  payload: unknown,
  topicName: string
): GmailWatchRegistrationResult {
  const base: GmailWatchRegistrationResult = {
    historyId: null,
    expirationMs: null,
    topicName,
  };
  if (!payload || typeof payload !== 'object') return base;
  const candidate = payload as Record<string, unknown>;
  return {
    historyId: toNonEmptyString(candidate.historyId),
    expirationMs: toPositiveNumber(candidate.expiration),
    topicName,
  };
}

export async function registerGmailPushWatch(
  accessToken: string,
  topicName: string
): Promise<GmailWatchRegistrationResult> {
  const topic = toNonEmptyString(topicName);
  if (!topic) {
    throw new Error('gmail_watch_topic_missing');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), GMAIL_WATCH_REQUEST_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/watch', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        topicName: topic,
        labelIds: ['INBOX'],
        labelFilterAction: 'include',
      }),
      signal: controller.signal,
    });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('gmail_watch_timeout');
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }

  const payloadText = await response.text();
  if (!response.ok) {
    const detail = payloadText.slice(0, 180) || `HTTP ${response.status}`;
    throw new Error(`gmail_watch_error_${response.status}:${detail}`);
  }

  let parsedPayload: unknown = {};
  try {
    parsedPayload = payloadText ? JSON.parse(payloadText) : {};
  } catch {
    parsedPayload = {};
  }
  return normalizeGmailWatchResponse(parsedPayload, topic);
}
