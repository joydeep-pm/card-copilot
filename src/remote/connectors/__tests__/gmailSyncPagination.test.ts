import {
  collectPagedGmailMessageRefs,
  pickLatestNumericString,
  type GmailMessageListPage,
} from '@/remote/connectors/gmailSyncPagination';

describe('remote/connectors/gmailSyncPagination', () => {
  it('picks latest numeric id string', () => {
    expect(pickLatestNumericString(null, '101')).toBe('101');
    expect(pickLatestNumericString('101', '100')).toBe('101');
    expect(pickLatestNumericString('101', '202')).toBe('202');
    expect(pickLatestNumericString('999', '1000')).toBe('1000');
    expect(pickLatestNumericString('999', 'invalid')).toBe('999');
  });

  it('collects paged message refs with dedupe and history tracking', async () => {
    const pages: GmailMessageListPage[] = [
      {
        messages: [
          { id: 'm1', threadId: 't1' },
          { id: 'm2', threadId: 't2' },
        ],
        historyId: '900',
        nextPageToken: 'page-2',
      },
      {
        messages: [
          { id: 'm2', threadId: 't2' },
          { id: 'm3', threadId: 't3' },
        ],
        historyId: '901',
      },
    ];

    let cursor = 0;
    const result = await collectPagedGmailMessageRefs(
      async () => {
        const page = pages[cursor];
        cursor += 1;
        return page;
      },
      { maxPages: 4, maxMessages: 10 }
    );

    expect(result.messages.map((item) => item.id)).toEqual(['m1', 'm2', 'm3']);
    expect(result.pagesFetched).toBe(2);
    expect(result.historyId).toBe('901');
    expect(result.truncated).toBe(false);
  });

  it('flags truncation when max message cap is hit', async () => {
    const result = await collectPagedGmailMessageRefs(
      async (token) => ({
        messages:
          token == null
            ? [
                { id: 'm1', threadId: 't1' },
                { id: 'm2', threadId: 't2' },
              ]
            : [{ id: 'm3', threadId: 't3' }],
        nextPageToken: token == null ? 'next' : undefined,
      }),
      { maxPages: 5, maxMessages: 2 }
    );

    expect(result.messages).toHaveLength(2);
    expect(result.truncated).toBe(true);
  });
});
