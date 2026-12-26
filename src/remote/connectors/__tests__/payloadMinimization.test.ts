import { minimizeIngestionPayloads } from '@/remote/connectors/payloadMinimization';

describe('minimizeIngestionPayloads', () => {
  it('redacts full Gmail snippet by default', () => {
    const result = minimizeIngestionPayloads({
      source: 'gmail',
      rawPayload: {
        id: 'm1',
        threadId: 't1',
        snippet: 'Your HDFC card spent Rs 1234 at Swiggy order #123',
        from: 'alerts@bank.com',
        subject: 'Transaction Alert',
      },
      parsedPayload: { reasons: ['a', 'b', 'c'] },
    });

    expect((result.rawPayload as Record<string, unknown>).snippet).toBeUndefined();
    expect((result.rawPayload as Record<string, unknown>).snippetHash).toBeTruthy();
    expect(result.parsedPayload).toBeTruthy();
  });

  it('redacts SMS body by default and stores preview/hash', () => {
    const result = minimizeIngestionPayloads({
      source: 'sms',
      rawPayload: { id: 's1', sender: 'HDFCBK', body: 'INR 999 spent on card at Amazon' },
      parsedPayload: { reasons: Array.from({ length: 20 }, (_, i) => `r${i}`) },
    });

    const raw = result.rawPayload as Record<string, unknown>;
    expect(raw.body).toBeUndefined();
    expect(raw.bodyPreview).toBeTruthy();
    expect(raw.bodyHash).toBeTruthy();
    expect(Array.isArray((result.parsedPayload as Record<string, unknown>).reasons)).toBe(true);
    expect(((result.parsedPayload as Record<string, unknown>).reasons as unknown[]).length).toBeLessThanOrEqual(8);
  });

  it('keeps sensitive raw payload when explicitly enabled', () => {
    const result = minimizeIngestionPayloads({
      source: 'sms',
      includeSensitiveRaw: true,
      rawPayload: { id: 's1', sender: 'HDFCBK', body: 'INR 999 spent on card at Amazon' },
      parsedPayload: {},
    });

    expect((result.rawPayload as Record<string, unknown>).body).toBe('INR 999 spent on card at Amazon');
  });
});

