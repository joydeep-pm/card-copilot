import type { GmailMessageRef } from '@/remote/connectors/gmailSyncPagination';
import { pickLatestNumericString } from '@/remote/connectors/gmailSyncPagination';

export interface GmailHistoryListEntry {
  messages?: GmailMessageRef[];
  messagesAdded?: { message?: GmailMessageRef }[];
}

export interface GmailHistoryListPage {
  history?: GmailHistoryListEntry[];
  historyId?: string;
  nextPageToken?: string;
}

export interface GmailHistorySyncPaginationOptions {
  maxPages: number;
  maxMessages: number;
  maxRetries?: number;
  retryBaseDelayMs?: number;
}

export interface GmailHistorySyncDiagnostics {
  emptyPages: number;
  retriesUsed: number;
  totalHistoryEntries: number;
  cursorAdvancedWithoutMessages: boolean;
}

export interface GmailHistorySyncPaginationResult {
  messages: GmailMessageRef[];
  pagesFetched: number;
  historyId: string | null;
  truncated: boolean;
  diagnostics: GmailHistorySyncDiagnostics;
}

// ---------------------------------------------------------------------------
// Transient error detection + retry
// ---------------------------------------------------------------------------

export function isTransientGmailError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const msg = error.message.toLowerCase();
  return (
    msg.includes('gmail_api_error_500') ||
    msg.includes('gmail_api_error_502') ||
    msg.includes('gmail_api_error_503') ||
    msg.includes('gmail_api_error_429') ||
    msg.includes('network') ||
    msg.includes('timeout') ||
    msg.includes('fetch failed')
  );
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function retryWithBackoff<T>(
  fn: () => Promise<T>,
  maxRetries: number,
  baseDelayMs: number,
): Promise<{ result: T; retriesUsed: number }> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const result = await fn();
      return { result, retriesUsed: attempt };
    } catch (error) {
      lastError = error;
      if (attempt >= maxRetries) break;
      if (!isTransientGmailError(error)) throw error;
      await delay(baseDelayMs * Math.pow(2, attempt));
    }
  }
  throw lastError;
}

// ---------------------------------------------------------------------------
// Ref extraction
// ---------------------------------------------------------------------------

function pushMessageRef(
  refs: GmailMessageRef[],
  seenIds: Set<string>,
  candidate?: GmailMessageRef,
): void {
  if (!candidate?.id) return;
  if (seenIds.has(candidate.id)) return;
  seenIds.add(candidate.id);
  refs.push(candidate);
}

export function extractGmailHistoryMessageRefs(page: GmailHistoryListPage): GmailMessageRef[] {
  const refs: GmailMessageRef[] = [];
  const seenIds = new Set<string>();
  for (const entry of page.history ?? []) {
    for (const message of entry.messages ?? []) {
      pushMessageRef(refs, seenIds, message);
    }
    for (const added of entry.messagesAdded ?? []) {
      pushMessageRef(refs, seenIds, added.message);
    }
  }
  return refs;
}

function countHistoryEntries(page: GmailHistoryListPage): number {
  return (page.history ?? []).length;
}

// ---------------------------------------------------------------------------
// Paginated collection with retry + diagnostics
// ---------------------------------------------------------------------------

export async function collectPagedGmailHistoryMessageRefs(
  loadPage: (pageToken?: string) => Promise<GmailHistoryListPage>,
  options: GmailHistorySyncPaginationOptions,
): Promise<GmailHistorySyncPaginationResult> {
  const maxRetries = options.maxRetries ?? 2;
  const retryBaseDelayMs = options.retryBaseDelayMs ?? 500;

  const messages: GmailMessageRef[] = [];
  const seenIds = new Set<string>();
  let pageToken: string | undefined;
  let pagesFetched = 0;
  let historyId: string | null = null;
  let truncated = false;

  let emptyPages = 0;
  let retriesUsed = 0;
  let totalHistoryEntries = 0;
  const historyIdBeforeSync = historyId;

  while (pagesFetched < options.maxPages && messages.length < options.maxMessages) {
    const fetchResult = await retryWithBackoff(
      () => loadPage(pageToken),
      maxRetries,
      retryBaseDelayMs,
    );
    retriesUsed += fetchResult.retriesUsed;

    const page = fetchResult.result;
    pagesFetched += 1;
    historyId = pickLatestNumericString(historyId, page.historyId);

    const pageEntryCount = countHistoryEntries(page);
    totalHistoryEntries += pageEntryCount;

    const pageRefs = extractGmailHistoryMessageRefs(page);
    if (pageRefs.length === 0) {
      emptyPages += 1;
      // Empty page with nextPageToken = cursor rollover, continue pagination
      if (!page.nextPageToken) break;
      pageToken = page.nextPageToken;
      continue;
    }

    for (const ref of pageRefs) {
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

  const cursorAdvancedWithoutMessages =
    messages.length === 0 && historyId !== null && historyId !== historyIdBeforeSync;

  return {
    messages,
    pagesFetched,
    historyId,
    truncated,
    diagnostics: {
      emptyPages,
      retriesUsed,
      totalHistoryEntries,
      cursorAdvancedWithoutMessages,
    },
  };
}
