import {
  collectPagedGmailHistoryMessageRefs,
  extractGmailHistoryMessageRefs,
  isTransientGmailError,
  type GmailHistoryListPage,
} from '@/remote/connectors/gmailHistorySyncPagination';

describe('remote/connectors/gmailHistorySyncPagination', () => {
  it('extracts refs from both messages and messagesAdded sections', () => {
    const refs = extractGmailHistoryMessageRefs({
      history: [
        {
          messages: [{ id: 'm1', threadId: 't1' }],
          messagesAdded: [{ message: { id: 'm2', threadId: 't2' } }],
        },
        {
          messagesAdded: [{ message: { id: 'm2', threadId: 't2' } }],
        },
      ],
    });

    expect(refs.map((item) => item.id)).toEqual(['m1', 'm2']);
  });

  it('collects paged history refs with dedupe and latest historyId tracking', async () => {
    const pages: GmailHistoryListPage[] = [
      {
        history: [
          { messagesAdded: [{ message: { id: 'm1', threadId: 't1' } }] },
        ],
        historyId: '1001',
        nextPageToken: 'n2',
      },
      {
        history: [
          { messages: [{ id: 'm1', threadId: 't1' }, { id: 'm2', threadId: 't2' }] },
        ],
        historyId: '1002',
      },
    ];
    let cursor = 0;

    const result = await collectPagedGmailHistoryMessageRefs(
      async () => {
        const page = pages[cursor];
        cursor += 1;
        return page;
      },
      { maxPages: 3, maxMessages: 10 },
    );

    expect(result.messages.map((item) => item.id)).toEqual(['m1', 'm2']);
    expect(result.pagesFetched).toBe(2);
    expect(result.historyId).toBe('1002');
    expect(result.truncated).toBe(false);
    expect(result.diagnostics.emptyPages).toBe(0);
    expect(result.diagnostics.retriesUsed).toBe(0);
  });

  it('flags truncation when max message cap is reached', async () => {
    const result = await collectPagedGmailHistoryMessageRefs(
      async (token) => ({
        history: token
          ? [{ messagesAdded: [{ message: { id: 'm3', threadId: 't3' } }] }]
          : [{ messagesAdded: [{ message: { id: 'm1', threadId: 't1' } }, { message: { id: 'm2', threadId: 't2' } }] }],
        nextPageToken: token ? undefined : 'next',
      }),
      { maxPages: 5, maxMessages: 2 },
    );

    expect(result.messages).toHaveLength(2);
    expect(result.truncated).toBe(true);
  });

  // ------- Empty page + cursor rollover -------

  it('handles empty history pages and continues to next page', async () => {
    const pages: GmailHistoryListPage[] = [
      { history: [], historyId: '2001', nextPageToken: 'p2' },
      { history: [], historyId: '2002', nextPageToken: 'p3' },
      {
        history: [{ messagesAdded: [{ message: { id: 'm1', threadId: 't1' } }] }],
        historyId: '2003',
      },
    ];
    let cursor = 0;

    const result = await collectPagedGmailHistoryMessageRefs(
      async () => {
        const page = pages[cursor];
        cursor += 1;
        return page;
      },
      { maxPages: 5, maxMessages: 10 },
    );

    expect(result.messages).toHaveLength(1);
    expect(result.messages[0].id).toBe('m1');
    expect(result.pagesFetched).toBe(3);
    expect(result.historyId).toBe('2003');
    expect(result.diagnostics.emptyPages).toBe(2);
    expect(result.diagnostics.cursorAdvancedWithoutMessages).toBe(false);
  });

  it('tracks cursor rollover when all pages empty but historyId advances', async () => {
    const result = await collectPagedGmailHistoryMessageRefs(
      async () => ({ history: [], historyId: '3001' }),
      { maxPages: 3, maxMessages: 10 },
    );

    expect(result.messages).toHaveLength(0);
    expect(result.historyId).toBe('3001');
    expect(result.diagnostics.cursorAdvancedWithoutMessages).toBe(true);
    expect(result.diagnostics.emptyPages).toBe(1);
  });

  it('handles undefined history field as empty', async () => {
    const result = await collectPagedGmailHistoryMessageRefs(
      async () => ({ historyId: '4001' }),
      { maxPages: 2, maxMessages: 10 },
    );

    expect(result.messages).toHaveLength(0);
    expect(result.diagnostics.emptyPages).toBe(1);
    expect(result.diagnostics.totalHistoryEntries).toBe(0);
  });

  // ------- Transient retry success -------

  it('retries on transient 503 error and succeeds', async () => {
    let callCount = 0;

    const result = await collectPagedGmailHistoryMessageRefs(
      async () => {
        callCount += 1;
        if (callCount === 1) {
          throw new Error('gmail_api_error_503:Service Unavailable');
        }
        return {
          history: [{ messagesAdded: [{ message: { id: 'm1', threadId: 't1' } }] }],
          historyId: '5001',
        };
      },
      { maxPages: 3, maxMessages: 10, maxRetries: 2, retryBaseDelayMs: 1 },
    );

    expect(result.messages).toHaveLength(1);
    expect(result.diagnostics.retriesUsed).toBe(1);
    expect(callCount).toBe(2);
  });

  it('retries on 429 rate limit then succeeds', async () => {
    let callCount = 0;

    const result = await collectPagedGmailHistoryMessageRefs(
      async () => {
        callCount += 1;
        if (callCount <= 2) {
          throw new Error('gmail_api_error_429:Too Many Requests');
        }
        return {
          history: [{ messagesAdded: [{ message: { id: 'm1', threadId: 't1' } }] }],
          historyId: '6001',
        };
      },
      { maxPages: 3, maxMessages: 10, maxRetries: 2, retryBaseDelayMs: 1 },
    );

    expect(result.messages).toHaveLength(1);
    expect(result.diagnostics.retriesUsed).toBe(2);
    expect(callCount).toBe(3);
  });

  // ------- Fallback path (retries exhausted) -------

  it('throws after retries exhausted for transient errors', async () => {
    await expect(
      collectPagedGmailHistoryMessageRefs(
        async () => {
          throw new Error('gmail_api_error_500:Internal Server Error');
        },
        { maxPages: 3, maxMessages: 10, maxRetries: 1, retryBaseDelayMs: 1 },
      ),
    ).rejects.toThrow('gmail_api_error_500');
  });

  it('does not retry non-transient errors', async () => {
    let callCount = 0;

    await expect(
      collectPagedGmailHistoryMessageRefs(
        async () => {
          callCount += 1;
          throw new Error('gmail_api_error_404:startHistoryId invalid');
        },
        { maxPages: 3, maxMessages: 10, maxRetries: 2, retryBaseDelayMs: 1 },
      ),
    ).rejects.toThrow('gmail_api_error_404');

    expect(callCount).toBe(1);
  });

  // ------- Invalid history reset path -------

  it('throws 404 on first call allowing caller to detect history invalidation', async () => {
    const error = new Error('gmail_api_error_404:startHistoryId is no longer valid');

    await expect(
      collectPagedGmailHistoryMessageRefs(
        async () => { throw error; },
        { maxPages: 3, maxMessages: 10, maxRetries: 0, retryBaseDelayMs: 1 },
      ),
    ).rejects.toBe(error);
  });

  // ------- isTransientGmailError -------

  it('classifies 5xx and rate-limit errors as transient', () => {
    expect(isTransientGmailError(new Error('gmail_api_error_500:Internal'))).toBe(true);
    expect(isTransientGmailError(new Error('gmail_api_error_502:Bad Gateway'))).toBe(true);
    expect(isTransientGmailError(new Error('gmail_api_error_503:Unavailable'))).toBe(true);
    expect(isTransientGmailError(new Error('gmail_api_error_429:Rate limit'))).toBe(true);
    expect(isTransientGmailError(new Error('Network error'))).toBe(true);
    expect(isTransientGmailError(new Error('Timeout'))).toBe(true);
    expect(isTransientGmailError(new Error('fetch failed'))).toBe(true);
  });

  it('classifies 4xx and auth errors as non-transient', () => {
    expect(isTransientGmailError(new Error('gmail_api_error_401:Unauthorized'))).toBe(false);
    expect(isTransientGmailError(new Error('gmail_api_error_404:Not Found'))).toBe(false);
    expect(isTransientGmailError(new Error('gmail_api_error_403:Forbidden'))).toBe(false);
    expect(isTransientGmailError('not an error')).toBe(false);
  });

  // ------- Diagnostics totals -------

  it('counts total history entries across all pages', async () => {
    const pages: GmailHistoryListPage[] = [
      {
        history: [
          { messagesAdded: [{ message: { id: 'm1', threadId: 't1' } }] },
          { messagesAdded: [{ message: { id: 'm2', threadId: 't2' } }] },
        ],
        historyId: '7001',
        nextPageToken: 'p2',
      },
      {
        history: [
          { messagesAdded: [{ message: { id: 'm3', threadId: 't3' } }] },
        ],
        historyId: '7002',
      },
    ];
    let cursor = 0;

    const result = await collectPagedGmailHistoryMessageRefs(
      async () => {
        const page = pages[cursor];
        cursor += 1;
        return page;
      },
      { maxPages: 5, maxMessages: 10 },
    );

    expect(result.messages).toHaveLength(3);
    expect(result.diagnostics.totalHistoryEntries).toBe(3);
    expect(result.diagnostics.emptyPages).toBe(0);
    expect(result.diagnostics.retriesUsed).toBe(0);
    expect(result.diagnostics.cursorAdvancedWithoutMessages).toBe(false);
  });
});
