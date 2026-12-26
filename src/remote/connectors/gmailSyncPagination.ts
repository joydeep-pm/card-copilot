export interface GmailMessageRef {
  id: string;
  threadId: string;
}

export interface GmailMessageListPage {
  messages?: GmailMessageRef[];
  nextPageToken?: string;
  historyId?: string;
}

export interface GmailSyncPaginationOptions {
  maxPages: number;
  maxMessages: number;
}

export interface GmailSyncPaginationResult {
  messages: GmailMessageRef[];
  pagesFetched: number;
  historyId: string | null;
  truncated: boolean;
}

const DIGITS_ONLY = /^\d+$/;

export function pickLatestNumericString(current: string | null, candidate?: string): string | null {
  const normalizedCandidate = (candidate ?? '').trim();
  if (!DIGITS_ONLY.test(normalizedCandidate)) return current;

  if (!current || !DIGITS_ONLY.test(current)) return normalizedCandidate;
  if (normalizedCandidate.length > current.length) return normalizedCandidate;
  if (normalizedCandidate.length < current.length) return current;
  return normalizedCandidate > current ? normalizedCandidate : current;
}

export async function collectPagedGmailMessageRefs(
  loadPage: (pageToken?: string) => Promise<GmailMessageListPage>,
  options: GmailSyncPaginationOptions
): Promise<GmailSyncPaginationResult> {
  const messages: GmailMessageRef[] = [];
  const seenIds = new Set<string>();
  let pageToken: string | undefined;
  let pagesFetched = 0;
  let historyId: string | null = null;
  let truncated = false;

  while (pagesFetched < options.maxPages && messages.length < options.maxMessages) {
    const page = await loadPage(pageToken);
    pagesFetched += 1;
    historyId = pickLatestNumericString(historyId, page.historyId);

    const refs = page.messages ?? [];
    for (const ref of refs) {
      if (!ref.id || seenIds.has(ref.id)) continue;
      seenIds.add(ref.id);
      messages.push(ref);
      if (messages.length >= options.maxMessages) {
        truncated = Boolean(page.nextPageToken) || pagesFetched >= options.maxPages;
        break;
      }
    }

    if (messages.length >= options.maxMessages) break;
    if (!page.nextPageToken) break;
    pageToken = page.nextPageToken;
  }

  if (!truncated) {
    truncated = pagesFetched >= options.maxPages && Boolean(pageToken);
  }

  return {
    messages,
    pagesFetched,
    historyId,
    truncated,
  };
}
